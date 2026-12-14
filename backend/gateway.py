"""Bounded free-only inference. No automatic retries or paid fallbacks."""
from __future__ import annotations
import asyncio
import math
import os
from pathlib import Path
import re
import time
import sqlite3
from provenance import now

import httpx
from dotenv import load_dotenv
from errors import ServiceError, unexpected_error
from release_security import reserve_call
import provider_keys

load_dotenv(Path(__file__).with_name('.env'))
API_URL = 'https://openrouter.ai/api/v1/chat/completions'
semaphore = asyncio.Semaphore(2)


def allowed(model: str) -> bool:
    return isinstance(model, str) and len(model) <= 200 and (
        model == 'openrouter/free' or bool(re.fullmatch(r'[A-Za-z0-9._-]+/[A-Za-z0-9._:/-]+:free', model)))


def key_configured() -> bool:
    return provider_keys.configured()


def ensure_ready() -> None:
    if os.getenv("CONSTRAINT_REQUIRE_DATA_RESIDENCY")=="1" or os.getenv("CONSTRAINT_DISABLE_EXTERNAL_INFERENCE")=="1":
        raise ServiceError("external_inference_disabled","External model calls are blocked by the host data policy. Local calculation and imported evidence remain available.",http_status=403)
    if not key_configured():
        raise ServiceError('api_key_missing', 'No OpenRouter API key is configured.',
                           'Set OPENROUTER_API_KEY in backend/.env, then restart the backend.', http_status=503)


def positive_number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value >= 0 else None


def usage_fields(data: dict) -> dict:
    u = data.get('usage') if isinstance(data.get('usage'), dict) else {}
    return {'input_tokens': positive_number(u.get('prompt_tokens')),
            'output_tokens': positive_number(u.get('completion_tokens')),
            'cost': positive_number(u.get('cost'))}


def provider_error(status: int, data: dict | None, retry_after=None) -> ServiceError:
    error = data.get('error') if isinstance(data, dict) else {}
    error = error if isinstance(error, dict) else {}
    message = str(error.get('message', '')).lower()
    # Inspect the provider message only to choose a safe, predefined explanation.
    if 'context' in message or 'max_tokens' in message or 'token limit' in message:
        return ServiceError('context_limit', 'The model cannot fit this prompt and output limit.',
                            'Shorten the prompt or reduce the output-token limit; try a larger-context model.', http_status=400)
    if status == 401:
        return ServiceError('api_key_invalid', 'OpenRouter rejected the API key.',
                            'Check that the key in backend/.env is active and belongs to the intended account.', http_status=401)
    if status == 402:
        return ServiceError('account_limit', 'The provider rejected the request because of an account or credit limit.',
                            'Check the key/account limits. This app will not switch to a paid model.', http_status=402)
    if status == 403:
        return ServiceError('access_denied', 'This model request is not permitted by the provider.',
                            'Check OpenRouter privacy/access settings or choose another free model.', http_status=403)
    if status in (404, 410) or 'no endpoints' in message:
        return ServiceError('model_unavailable', 'No usable endpoint is available for this model.',
                            'Refresh the model list and choose a different free model. A catalog listing is not a health check.', http_status=404)
    if status == 429:
        try:
            delay = float(retry_after)
            delay = delay if math.isfinite(delay) and 0 <= delay <= 86400 else None
        except (ValueError, TypeError):
            delay = None
        return ServiceError('rate_limited', 'The free model or account is rate limited.',
                            'Wait before retrying. Free models may share an account quota; repeated retries can consume it.',
                            http_status=429, retry_after=delay)
    if status in (408, 504):
        return ServiceError('provider_timeout', 'The model provider did not respond in time.',
                            'Try again later or select another model.', http_status=504)
    if status >= 500:
        return ServiceError('provider_unavailable', 'The upstream model service is currently unavailable.',
                            'Wait or choose another free model. No automatic fallback was made.', http_status=502)
    return ServiceError('provider_rejected', 'The model provider rejected the request.',
                        'Try a shorter text prompt and a smaller output limit, or choose another free model.', http_status=400)


async def call_model(model_id, prompt, max_tokens=600, *, system_prompt=None):
    if not allowed(model_id):
        raise ServiceError('paid_model_blocked', 'Only free model IDs are enabled.',
                           'Select a current :free variant or the free router.', http_status=400)
    ensure_ready()
    if not isinstance(prompt, str) or not prompt.strip():
        raise ServiceError('empty_prompt', 'Enter a prompt before running.', http_status=400)
    if not isinstance(max_tokens, int) or not 64 <= max_tokens <= 2000:
        raise ServiceError('invalid_token_limit', 'Output tokens must be between 64 and 2000.', http_status=400)
    messages = []
    if system_prompt:
        messages.append({'role': 'system', 'content': system_prompt})
    messages.append({'role': 'user', 'content': prompt})
    payload = {'model': model_id, 'messages': messages, 'max_tokens': max_tokens,
               'stream': False, 'provider': {'max_price': {'prompt': 0, 'completion': 0}}}
    async with semaphore:
        reserve_call()
        start = time.perf_counter()
        observed_usage = {}
        accounted = False
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(75, connect=10)) as client:
                response = await client.post(API_URL, headers={'Authorization': 'Bearer ' + provider_keys.key_for_request()}, json=payload)
            try:
                data = response.json()
            except ValueError:
                if response.status_code >= 400:
                    raise provider_error(response.status_code, None, response.headers.get('Retry-After'))
                raise ServiceError('invalid_response', 'The provider returned a non-JSON response.', 'Try another free model.')
            if not isinstance(data, dict):
                raise ServiceError('invalid_response', 'The provider returned an unexpected response structure.', 'Try another free model.')
            observed_usage = usage_fields(data)
            if response.status_code >= 400 or data.get('error'):
                code = (data.get('error') or {}).get('code') if isinstance(data.get('error'), dict) else None
                try:
                    code = int(code)
                except (ValueError, TypeError):
                    code = response.status_code if response.status_code >= 400 else 502
                raise provider_error(code, data, response.headers.get('Retry-After'))
            elapsed = time.perf_counter() - start
            usage = usage_fields(data)
            try:
                accounted = True
                provider_keys.record_usage(model_id, usage)
            except (OSError, sqlite3.Error):
                # A ledger failure cannot erase a model answer; expose it with the result.
                usage['accounting_warning'] = 'This request could not be added to observed spend history.'
            choices = data.get('choices')
            if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
                raise ServiceError('invalid_response', 'The provider did not return a candidate answer.', 'Try another model.', usage=usage)
            choice = choices[0]
            # Some providers report an error after starting a completion, inside the
            # first choice even when the HTTP response itself is 200.
            choice_error = choice.get('error')
            if choice_error:
                detail = choice_error if isinstance(choice_error, dict) else {'message': str(choice_error)}
                try:
                    error_status = int(detail.get('code'))
                except (TypeError, ValueError):
                    message_text = str(detail.get('message', '')).lower()
                    error_status = 429 if any(term in message_text for term in ('rate limit', 'rate_limit', 'too many requests')) else 502
                error = provider_error(error_status, {'error': detail}, response.headers.get('Retry-After'))
                error.usage = usage
                raise error
            message = choice.get('message') if isinstance(choice.get('message'), dict) else {}
            answer = message.get('content')
            if isinstance(answer, list):
                answer = '\n'.join(p.get('text', '') for p in answer if isinstance(p, dict) and p.get('type') == 'text' and isinstance(p.get('text'), str))
            finish = choice.get('finish_reason')
            if not isinstance(answer, str) or not answer.strip():
                code = 'no_visible_output'
                hint = 'Try increasing the output-token limit or choose a non-reasoning model. Reasoning may consume the available tokens.'
                if finish == 'content_filter':
                    code, hint = 'content_filtered', 'The provider filtered this answer. Use a different non-sensitive test prompt.'
                raise ServiceError(code, 'The model returned no visible answer.', hint, usage=usage)
            return {'requested_model': model_id, 'model': data.get('model') or model_id,
                    'provider':data['provider'][:300] if isinstance(data.get('provider'),str) else None,
                    'system_fingerprint':data['system_fingerprint'][:300] if isinstance(data.get('system_fingerprint'),str) else None,
                    'answer': answer, 'latency_seconds': elapsed, **usage,
                    'measured_at':now(),'measurement_conditions':{'observer':'backend HTTP client','max_concurrent_requests':2,'streamed':False,'network_included':True,'temperature':'provider default','input_tokens_reported':usage.get('input_tokens')},
                    'measurement':'End-to-end wall time including network and provider queue. Not a production p95, capacity guarantee or pure decoding time.',
                    'finish_reason': finish, 'truncated': finish == 'length',
                    'warning': 'Output reached the token limit; the answer may be incomplete.' if finish == 'length' else None,
                    'success': True}
        except httpx.TimeoutException:
            raise ServiceError('request_timeout', 'The model request timed out after waiting for the provider.',
                               'Choose another free model or try again later.', http_status=504)
        except httpx.RequestError:
            raise ServiceError('network_error', 'The backend could not reach OpenRouter.',
                               'Check the backend computer’s internet/proxy connection.', http_status=503)
        finally:
            if not accounted:
                try:
                    provider_keys.record_usage(model_id, observed_usage)
                except (OSError, sqlite3.Error):
                    pass  # Provider outcome must not be masked by ledger storage failure.


def failed_result(model_id, error):
    if not isinstance(error, ServiceError):
        error = unexpected_error()
    return {'requested_model': model_id, 'model': model_id, 'success': False,
            'answer': None, 'latency_seconds': None,
            'input_tokens': error.usage.get('input_tokens'), 'output_tokens': error.usage.get('output_tokens'),
            'cost': error.usage.get('cost'), 'error': error.message, 'error_details': error.public()}


async def compare_models(model_ids, prompt, max_tokens=600, on_result=None):
    async def one(mid):
        try:
            result = await call_model(mid, prompt, max_tokens=max_tokens)
        except Exception as exc:
            result = failed_result(mid, exc)
        if on_result:
            await on_result(result)
        return result
    return await asyncio.gather(*(one(mid) for mid in model_ids))

"""Bounded, authenticated free-endpoint timing probes; never a production SLA test.

The existing JobManager owns access control, concurrency, cancellation and expiry.
The gateway owns one quota reservation per actual provider attempt.
"""
from __future__ import annotations
import asyncio
import hashlib
import math
import time
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter
from pydantic import Field, field_validator
import accounts
import gateway
import registry
from errors import ServiceError, unexpected_error
from schemas import StrictModel


def now():
    return datetime.now(timezone.utc).isoformat()


class LatencyProbe(StrictModel):
    model_id: str = Field(min_length=1, max_length=200)
    prompt: str = Field(min_length=1, max_length=1500)
    samples: int = Field(default=6, ge=2, le=12, strict=True)
    concurrency: int = Field(default=1, ge=1, le=2, strict=True)
    target_qps: float = Field(default=0.5, ge=0.1, le=2)
    max_tokens: int = Field(default=256, ge=64, le=512, strict=True)

    @field_validator('model_id')
    @classmethod
    def fixed_endpoint(cls, value):
        if value == 'openrouter/free' or not gateway.allowed(value):
            raise ValueError('Choose an exact fixed :free endpoint; a changing router is not a reproducible timing target.')
        return value


def quantile(values, q):
    values = sorted(values)
    if not values:
        return None
    return values[max(0, math.ceil(len(values) * q) - 1)]


def summarize_probe(request, samples, *, started_at, finished_at, duration_seconds, max_observed_concurrency):
    successful = [s for s in samples if s.get('success') is True and isinstance(s.get('latency_seconds'), (int, float)) and not isinstance(s['latency_seconds'], bool) and math.isfinite(s['latency_seconds']) and s['latency_seconds'] > 0]
    latencies = [s['latency_seconds'] for s in successful]
    def token_summary(key):
        values = [s[key] for s in successful if isinstance(s.get(key), (int, float)) and not isinstance(s[key], bool) and s[key] >= 0]
        return {'n': len(values), 'mean': sum(values) / len(values) if values else None, 'p50': quantile(values, .5), 'p95': quantile(values, .95), 'min': min(values) if values else None, 'max': max(values) if values else None}
    attempted = sum(s.get('attempted') is True for s in samples)
    finite_costs = [s['cost'] for s in samples if s.get('attempted') is True and isinstance(s.get('cost'), (int, float)) and not isinstance(s['cost'], bool) and math.isfinite(s['cost']) and s['cost'] >= 0]
    scope = {'prompt_sha256': hashlib.sha256(request.prompt.encode()).hexdigest(), 'prompt_characters': len(request.prompt), 'same_prompt_repeated': True, 'max_output_tokens': request.max_tokens, 'target_qps': request.target_qps, 'concurrency_cap': request.concurrency, 'sampling_note': 'Bounded paced closed-loop; same prompt, no warmup excluded', 'network_included': True, 'local_client_wait_included': True, 'temperature': 'provider default'}
    return {'schema': 'constraint-latency-probe/v1', 'model_id': request.model_id, 'observed_at': finished_at, 'started_at': started_at, 'finished_at': finished_at,
            'requested_samples': request.samples, 'attempted_calls': attempted, 'successful_samples': len(successful), 'failed_samples': sum(s.get('attempted') and not s.get('success') for s in samples), 'not_attempted_samples': request.samples - attempted,
            'response_samples': samples, 'scope': scope, 'empirical_quantiles': {'p50_seconds': quantile(latencies, .5), 'p95_seconds': quantile(latencies, .95), 'mean_seconds': sum(latencies) / len(latencies) if latencies else None, 'n': len(latencies), 'method': 'Empirical nearest-rank successful-response quantiles; no confidence claim'},
            'tokens': {'input': token_summary('input_tokens'), 'output': token_summary('output_tokens')},
            'load': {'duration_seconds': duration_seconds, 'target_qps': request.target_qps, 'observed_attempts_per_second': attempted / duration_seconds if duration_seconds > 0 else None, 'concurrency_cap': request.concurrency, 'max_observed_concurrency': max_observed_concurrency},
            'known_cost_usd': sum(finite_costs), 'unknown_cost_calls': attempted - len(finite_costs),
            'effective_models': sorted({s.get('effective_model') for s in successful if s.get('effective_model')}),
            'observed_providers': sorted({s.get('provider') for s in successful if isinstance(s.get('provider'), str) and s.get('provider')}),
            'unknown_provider_samples': sum(not s.get('provider') for s in successful),
            'run_status': 'completed' if len(successful) == request.samples else 'partial' if successful else 'failed',
            'source': 'Observed by this application backend', 'limitations': ['This small bounded probe does not establish a production P95, concurrency capacity or SLA.', 'Success-only empirical quantiles exclude failed requests; inspect failure and truncation counts.', 'Repeated identical prompts may benefit from provider caching; input distributions and cache policy are not controlled.', 'Target QPS is a pacing ceiling, not proof of sustainable arrival rate. Actual observed attempt rate is reported separately.', 'Total wall time includes network and application/provider waiting; it is not pure decode speed.', 'No quality grade is inferred from timing. Prompts and answers are sent to OpenRouter and the chosen provider; only timing metadata and a prompt hash are retained in this job result.']}


async def run_probe(manager, identifier, request):
    job = manager.records[identifier]
    job['status'], job['started_at'] = 'running', now()
    started = time.perf_counter()
    samples, tasks = [], []
    slots, pace = asyncio.Semaphore(request.concurrency), asyncio.Lock()
    next_start = time.perf_counter()
    stop = asyncio.Event()
    active = 0
    max_active = 0

    async def one(index):
        nonlocal next_start, active, max_active
        async with slots:
            if stop.is_set():
                return
            async with pace:
                wait = max(0, next_start - time.perf_counter())
                if wait:
                    await asyncio.sleep(wait)
                next_start = time.perf_counter() + 1 / request.target_qps
            if stop.is_set():
                return
            active += 1
            max_active = max(max_active, active)
            sample = {'index': index, 'requested_model': request.model_id, 'effective_model': None, 'provider': None, 'system_fingerprint': None, 'started_at': now(), 'finished_at': None, 'success': False, 'attempted': True, 'latency_seconds': None, 'provider_wall_seconds': None, 'input_tokens': None, 'output_tokens': None, 'cost': None, 'concurrency': active, 'concurrency_cap': request.concurrency, 'target_qps': request.target_qps, 'truncated': False}
            start = time.perf_counter()
            try:
                result = await gateway.call_model(request.model_id, request.prompt, max_tokens=request.max_tokens)
                sample.update(success=result.get('success') is True, effective_model=result.get('model'), latency_seconds=time.perf_counter() - start, provider_wall_seconds=result.get('latency_seconds'), input_tokens=result.get('input_tokens'), output_tokens=result.get('output_tokens'), cost=result.get('cost'), truncated=bool(result.get('truncated')))
                for key in ('provider', 'system_fingerprint'):
                    if isinstance(result.get(key), str) and result[key].strip(): sample[key] = result[key].strip()[:200]
            except asyncio.CancelledError:
                sample.update(error_code='cancelled', error='Request cancelled; provider charges may still be reported separately.')
                raise
            except Exception as exc:
                error = exc if isinstance(exc, ServiceError) else unexpected_error()
                sample.update(error_code=error.code, error=error.message, cost=error.usage.get('cost'), input_tokens=error.usage.get('input_tokens'), output_tokens=error.usage.get('output_tokens'))
                if error.code in ('daily_quota', 'guest_quota', 'invalid_call_limit', 'api_key_missing', 'paid_model_blocked'):
                    sample['attempted'] = False
                    stop.set()
            finally:
                sample['finished_at'] = now()
                active -= 1
                samples.append(sample)
                job['results'] = sorted(samples, key=lambda row: row['index'])
                job['completed_calls'] = len(samples)
                job['phase'] = f"Measured {len(samples)} / {request.samples} requests; empirical timings only"

    try:
        tasks = [asyncio.create_task(one(i)) for i in range(request.samples)]
        await asyncio.gather(*tasks)
        job['status'] = 'completed'
        job['phase'] = 'Timing probe finished; review scope and sample limitations'
    except asyncio.CancelledError:
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        job['status'] = 'cancelled'
        job['phase'] = 'Probe stopped; completed sample timings retained'
    except Exception as exc:
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        error = exc if isinstance(exc, ServiceError) else unexpected_error()
        job['status'], job['error'], job['phase'] = 'failed', error.public(), 'Timing probe failed'
    finally:
        job['finished_at'] = now()
        job['result'] = summarize_probe(request, sorted(samples, key=lambda row: row['index']), started_at=job['started_at'], finished_at=job['finished_at'], duration_seconds=max(0, time.perf_counter()-started), max_observed_concurrency=max_active)


def build_router(manager):
    router = APIRouter()

    @router.post('/measurements/latency', status_code=202)
    async def create_probe(request: LatencyProbe):
        if accounts.enabled() and (accounts.owner.get() == 'local' or accounts.owner.get().startswith('guest:')):
            raise ServiceError('account_required', 'Sign in for a repeated timing probe. Guests can import their own observed samples.', http_status=401)
        gateway.ensure_ready()
        rows = await registry.get_cached_models()
        eligible = {r['id'] for r in rows if r.get('executable') is True and r.get('free_to_run') is True and r.get('request_price_usd') == 0}
        if request.model_id not in eligible:
            raise ServiceError('measurement_model_unavailable', 'Choose a current fixed free text endpoint with a confirmed zero request fee.', http_status=400)
        # No await between the busy check and task registration: one global run at a time.
        if manager.busy():
            raise ServiceError('job_busy', 'Another inference operation is running. Finish or cancel it first.', http_status=409)
        manager.prune()
        identifier = uuid.uuid4().hex
        manager.records[identifier] = {'id': identifier, 'kind': 'measurement', 'status': 'queued', 'phase': 'Timing probe queued', 'completed_calls': 0, 'total_calls': request.samples, 'started_at': None, 'finished_at': None, 'results': [], 'result': None, 'error': None, 'cancel_requested': False}
        manager.created[identifier] = time.monotonic()
        manager.owners[identifier] = accounts.owner.get()
        manager.tasks[identifier] = asyncio.create_task(run_probe(manager, identifier, request))
        return manager.snapshot(identifier)

    return router

"""Public listing cache, not a live model availability test."""
import asyncio
import sqlite3
import math
import hashlib
import time
import re
from datetime import datetime, timezone
import httpx
from gateway import allowed
from errors import ServiceError
from advanced import record_prices
from catalog_history import record as record_catalog, restore_latest
from provenance import content_hash

MODELS_URL = 'https://openrouter.ai/api/v1/models'
CACHE_TTL = 300
cached_models = None
last_fetched = 0.0
fetched_at = None
snapshot_id = None
raw_sha256 = None
history_warning = None
last_refresh_error = None
last_refresh_attempt = 0.0
cache_lock = asyncio.Lock()


def convert_price(value, multiplier=1_000_000):
    if isinstance(value, bool) or value in (None, ''):
        return None
    try:
        price = float(value) * multiplier
        return price if math.isfinite(price) and price >= 0 else None
    except (TypeError, ValueError, OverflowError):
        return None


def normalize_model(model):
    identifier = model.get('id')
    if not isinstance(identifier, str) or len(identifier)>200 or not re.fullmatch(r'~?[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:@-]*',identifier):
        return None
    architecture = model.get('architecture') or {}
    output_modalities=architecture.get('output_modalities') if isinstance(architecture,dict) else None
    input_modalities=architecture.get('input_modalities',['text']) if isinstance(architecture,dict) else None
    if not isinstance(output_modalities,list) or 'text' not in output_modalities or not all(isinstance(v,str) for v in output_modalities):
        return None
    if not isinstance(input_modalities,list) or not all(isinstance(v,str) for v in input_modalities):
        return None
    pricing = model.get('pricing') or {}
    if not isinstance(pricing, dict):
        return None
    input_price = convert_price(pricing.get('prompt'))
    output_price = convert_price(pricing.get('completion'))
    text_input = 'text' in input_modalities
    request_price = convert_price(pricing.get("request"), 1)
    free = allowed(identifier) and input_price == 0 and output_price == 0 and request_price in (None, 0)
    top = model.get("top_provider") or {}
    if not isinstance(top, dict):
        top = {}
    context=model.get('context_length');context=context if isinstance(context,int) and not isinstance(context,bool) and context>0 else None
    alias=identifier.startswith('~') or identifier=='openrouter/free'
    return {'id': identifier, 'name': model.get('name') if isinstance(model.get('name'),str) and model['name'].strip() else identifier,
            'provider': identifier.lstrip('~').split('/')[0], 'context_window': context,
            'input_price_per_million': input_price, 'output_price_per_million': output_price,
            'pricing_source': 'OpenRouter public model API', 'pricing_source_url': MODELS_URL,
            'currency': 'USD', 'pricing_unit': 'USD per million tokens (request fees: USD per request)',
            'pricing_scope': 'Model-level list prices returned by the public catalog. A specific serving provider, conditional tier, region, currency conversion or negotiated quote is not established by this listing.',
            'raw_pricing': pricing, 'provider_created_at': model.get('created'),
            'public_benchmarks': model.get('benchmarks'),
            'public_benchmark_note': 'Raw upstream benchmark data; arena ratings and task accuracy are different scales. No automatic conversion to quality/100.',
            'expiration_date': model.get('expiration_date'),
            'canonical_slug': model.get('canonical_slug') if isinstance(model.get('canonical_slug'),str) and model['canonical_slug'] else identifier,
            'provider_record_sha256': content_hash(model),
            'lifecycle_status': 'expiration_announced' if model.get('expiration_date') else 'listed',
            'identity_status':'mutable_alias' if alias else 'catalog_identifier',
            'identity_source_url':MODELS_URL,
            'identity_note':'A catalog label and canonical slug are provider assertions, not independent model verification. A catalog content version is not a model-weights revision.',
            'cached_read_price_per_million': convert_price(pricing.get('input_cache_read')),
            'cached_write_price_per_million': convert_price(pricing.get('input_cache_write')),
            'request_price_usd': request_price,
            'batch_input_price_per_million': None, 'batch_output_price_per_million': None,
            'catalog_metadata': {'max_completion_tokens': top.get('max_completion_tokens'),
                                 'supported_parameters': model.get('supported_parameters'),
                                 'per_request_limits': model.get('per_request_limits'),
                                 'rate_limits': None, 'fine_tuning': None, 'region': None, 'data_residency': None,
                                 'license': None, 'safety': None, 'bias': None, 'red_team_status': None,
                                 'unknown_note': 'Not supplied by this catalog endpoint; verify the specific provider contract.'},
            'quality_score': None, 'ttft_ms': None, 'output_tokens_per_second': None,
            'open_weights': model.get('is_open_weight') if isinstance(model.get('is_open_weight'), bool) else None,
            'input_modalities': input_modalities,
            'output_modalities': output_modalities,
            'free_to_run': free and text_input, 'executable': free and text_input,
            'availability': 'not_tested', 'is_router': alias,
            'note': 'Public catalog listing. Availability is checked only when a prompt is run.'}


def is_cache_valid():
    return cached_models is not None and time.monotonic() - last_fetched < CACHE_TTL


def freshness():
    from endpoint_evidence import age_seconds
    age=age_seconds(fetched_at)
    return {'observed_at':fetched_at,'age_seconds':round(age,3) if age is not None else None,
            'max_age_seconds':CACHE_TTL,'status':'fresh' if age is not None and age<CACHE_TTL else 'stale' if fetched_at else 'unobserved',
            'activation_max_age_seconds':86400,'snapshot_id':snapshot_id,'last_refresh_error':last_refresh_error,
            'policy':'Refresh on demand after five minutes; stale fallback preserves its original timestamp. Activation rejects evidence older than one day.'}


def check_pins(pins,max_age_seconds=86400):
    from endpoint_evidence import age_seconds
    observed={m['id']:m for m in cached_models or []};checks=[]
    age=age_seconds(fetched_at)
    for pin in pins:
        model=observed.get(pin['model_id']);issues=[]
        if model is None:issues.append('not_in_last_observed_catalog')
        if history_warning or snapshot_id is None:issues.append('catalog_history_unavailable')
        if age is None or age>max_age_seconds:issues.append('catalog_evidence_stale')
        if model:
            if model.get('is_router') or model['id'].startswith('~'):issues.append('mutable_model_alias')
            if model.get('catalog_sha256')!=pin.get('catalog_sha256'):issues.append('catalog_content_changed')
            if model.get('catalog_version')!=pin.get('catalog_version'):issues.append('catalog_version_changed')
            expiry=model.get('expiration_date')
            if expiry:
                try:
                    if datetime.fromisoformat(str(expiry).replace('Z','+00:00')).date()<=datetime.now(timezone.utc).date():issues.append('provider_expiration_reached')
                except (ValueError,TypeError):issues.append('expiration_date_unverifiable')
        checks.append({'model_id':pin['model_id'],'valid':not issues,'issues':issues,
                       'expected_version':pin.get('catalog_version'),'current_version':model.get('catalog_version') if model else None,
                       'expected_sha256':pin.get('catalog_sha256'),'current_sha256':model.get('catalog_sha256') if model else None,
                       'observed_at':fetched_at})
    return {'valid':bool(checks) and all(c['valid'] for c in checks),'checks':checks,'checked_at':datetime.now(timezone.utc).isoformat()}


async def get_cached_models(force=False):
    global cached_models, last_fetched, fetched_at, snapshot_id, raw_sha256, history_warning, last_refresh_error, last_refresh_attempt
    if cached_models is None:
        try:
            saved=restore_latest()
            if saved:
                from endpoint_evidence import age_seconds
                meta=saved['snapshot'];cached_models=saved['models'];fetched_at=meta['observed_at']
                snapshot_id=meta['id'];raw_sha256=meta['raw_sha256']
                age=age_seconds(fetched_at);last_fetched=time.monotonic()-(age if age is not None else CACHE_TTL)
        except (OSError,sqlite3.Error,ValueError,TypeError):pass
    def usable():
        return cached_models is not None and time.monotonic()-last_fetched < (30 if force else CACHE_TTL)
    if usable():
        return cached_models
    async with cache_lock:
        if usable():
            return cached_models
        if last_refresh_error and time.monotonic()-last_refresh_attempt<15:
            if cached_models is not None:return cached_models
            raise ServiceError('catalog_refresh_cooldown','The catalog refresh failed recently. Retry after the short cooldown.',http_status=503,retry_after=15)
        last_refresh_attempt=time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(25, connect=10),follow_redirects=False) as client:
                response = await client.get(MODELS_URL)
                response.raise_for_status()
                if len(response.content)>20_000_000:raise ValueError('Catalog response is too large')
                raw = response.json()
            if not isinstance(raw, dict) or not isinstance(raw.get('data'), list):
                raise ValueError('Unexpected model catalog')
            if len(raw['data']) > 10000:
                raise ValueError('Catalog is too large')
            normalized = [normalize_model(model) for model in raw['data'] if isinstance(model, dict)]
            valid_models = [model for model in normalized if model is not None]
            if not valid_models:
                raise ValueError('The source returned no usable text-model listings')
            if len({model['id'] for model in valid_models}) != len(valid_models):
                raise ValueError('Duplicate model IDs in catalog response')
            cached_models = valid_models
            last_fetched = time.monotonic()
            fetched_at = datetime.now(timezone.utc).isoformat()
            raw_sha256 = hashlib.sha256(response.content).hexdigest()
            snapshot_id = None
            last_refresh_error = None
            for row in cached_models:
                row['observed_at'] = fetched_at
                row['source_note'] = 'Public API response observed '+fetched_at+' at '+MODELS_URL+'. Names are copied from that response, not generated. Pricing is catalog-listed; quality and latency are unverified.'
            try:
                record_prices(cached_models, fetched_at)
                snapshot_id = record_catalog(cached_models, raw_sha256, fetched_at, MODELS_URL)
                history_warning = None
            except (OSError, sqlite3.Error):
                history_warning = 'Catalog loaded; persistent observation history could not be saved.'
        except (httpx.HTTPError, ValueError, TypeError):
            last_refresh_error = 'The latest refresh failed; the last successfully observed data, if any, is retained.'
            if cached_models is None:
                raise ServiceError('catalog_unavailable', 'The public model catalog could not be loaded.',
                                   'Check the backend internet connection and refresh. Your saved local models still work.', http_status=503)
        return cached_models

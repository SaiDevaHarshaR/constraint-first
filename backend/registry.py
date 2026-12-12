"""Public listing cache, not a live model availability test."""
import asyncio
import sqlite3
import math
import time
from datetime import datetime, timezone
import httpx
from gateway import allowed
from errors import ServiceError
from advanced import record_prices

MODELS_URL = 'https://openrouter.ai/api/v1/models'
CACHE_TTL = 300
cached_models = None
last_fetched = 0.0
fetched_at = None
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
    if not isinstance(identifier, str) or not identifier:
        return None
    architecture = model.get('architecture') or {}
    if not isinstance(architecture, dict) or 'text' not in (architecture.get('output_modalities') or []):
        return None
    pricing = model.get('pricing') or {}
    if not isinstance(pricing, dict):
        return None
    input_price = convert_price(pricing.get('prompt'))
    output_price = convert_price(pricing.get('completion'))
    text_input = 'text' in (architecture.get('input_modalities') or ['text'])
    request_price = convert_price(pricing.get("request"), 1)
    free = allowed(identifier) and input_price == 0 and output_price == 0 and request_price in (None, 0)
    top = model.get("top_provider") or {}
    if not isinstance(top, dict):
        top = {}
    return {'id': identifier, 'name': model.get('name') or identifier,
            'provider': identifier.split('/')[0], 'context_window': model.get('context_length'),
            'input_price_per_million': input_price, 'output_price_per_million': output_price,
            'pricing_source': 'OpenRouter public model API',
            'cached_read_price_per_million': convert_price(pricing.get('input_cache_read')),
            'cached_write_price_per_million': convert_price(pricing.get('input_cache_write')),
            'request_price_usd': request_price,
            'batch_input_price_per_million': None, 'batch_output_price_per_million': None,
            'catalog_metadata': {'max_completion_tokens': top.get('max_completion_tokens'),
                                 'supported_parameters': model.get('supported_parameters'),
                                 'rate_limits': None, 'fine_tuning': None, 'region': None, 'data_residency': None},
            'quality_score': None, 'ttft_ms': None, 'output_tokens_per_second': None, 'open_weights': None,
            'input_modalities': architecture.get('input_modalities', ['text']),
            'output_modalities': architecture.get('output_modalities', []),
            'free_to_run': free and text_input, 'executable': free and text_input,
            'availability': 'not_tested', 'is_router': identifier == 'openrouter/free',
            'note': 'Public catalog listing. Availability is checked only when a prompt is run.'}


def is_cache_valid():
    return cached_models is not None and time.monotonic() - last_fetched < CACHE_TTL


async def get_cached_models():
    global cached_models, last_fetched, fetched_at
    if is_cache_valid():
        return cached_models
    async with cache_lock:
        if is_cache_valid():
            return cached_models
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(25, connect=10)) as client:
                response = await client.get(MODELS_URL)
                response.raise_for_status()
                raw = response.json()
            if not isinstance(raw, dict) or not isinstance(raw.get('data'), list):
                raise ValueError('Unexpected model catalog')
            normalized = [normalize_model(model) for model in raw['data'] if isinstance(model, dict)]
            cached_models = [model for model in normalized if model is not None]
            last_fetched = time.monotonic()
            fetched_at = datetime.now(timezone.utc).isoformat()
            for row in cached_models:
                row['observed_at'] = fetched_at
                row['source_note'] = 'OpenRouter public listing observed '+fetched_at+'; provider-specific token prices; quality and latency unverified.'
            try:
                record_prices(cached_models, fetched_at)
            except (OSError, sqlite3.Error):
                pass
        except (httpx.HTTPError, ValueError, TypeError):
            if cached_models is None:
                raise ServiceError('catalog_unavailable', 'The public model catalog could not be loaded.',
                                   'Check the backend internet connection and refresh. Your saved local models still work.', http_status=503)
        return cached_models

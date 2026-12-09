import httpx
import time
import asyncio
import math

MODELS_URL = "https://openrouter.ai/api/v1/models"

cached_models = None
last_fetched = 0
CACHE_TTL = 300

cache_lock = asyncio.Lock()


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()

        return response.json()["data"]


def convert_price(value):
    try:
        price = float(value) * 1_000_000

        if math.isfinite(price) and price >= 0:
            return price

    except (TypeError, ValueError, OverflowError):
        pass

    return None


def normalize_model(model):
    pricing = model.get("pricing") or {}

    return {
        "id": model["id"],
        "name": model.get("name") or model["id"],
        "provider": model["id"].split("/")[0],
        "context_window": model.get("context_length"),
        "input_price_per_million": convert_price(
            pricing.get("prompt")
        ),
        "output_price_per_million": convert_price(
            pricing.get("completion")
        ),
        "quality_score": None,
        "ttft_ms": None,
        "output_tokens_per_second": None,
        "open_weights": None
    }


async def get_normalized_models():
    models = await fetch_models()

    return [normalize_model(model) for model in models]


def is_cache_valid():
    return (
        cached_models is not None
        and time.monotonic() - last_fetched < CACHE_TTL
    )


async def get_cached_models():
    global cached_models, last_fetched

    if is_cache_valid():
        return cached_models

    async with cache_lock:

        # Check again after acquiring the lock
        if is_cache_valid():
            return cached_models

        try:
            cached_models = await get_normalized_models()
            last_fetched = time.monotonic()

        except httpx.HTTPError:
            if cached_models is not None:
                return cached_models

            raise

        return cached_models
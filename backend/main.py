from fastapi import FastAPI
import time
from registry import get_normalized_models
app = FastAPI(title="Constraint First API")
@app.get("/health")
def health():
    return {"status": "running"}
@app.get("/models")
async def get_models():
    models = await get_normalized_models()
    return {
        "count": len(models),
        "models": models
    }
cached_models = None
last_fetched = 0
CACHE_TTL = 300

async def get_cached_models():
    global cached_models, last_fetched

    mt = time.monotonic()

    if cached_models is not None and mt - last_fetched < CACHE_TTL:
        return cached_models

    # TODO 1: Try fetching fresh models.
    # TODO 2: Update cache and timestamp on success.
    # TODO 3: Catch httpx.HTTPError.
    # TODO 4: Return old cache if available.
    # TODO 5: Otherwise, re-raise the exception.

async def get_cached_models():
    global cached_models, last_fetched
    mt = time.monotonic()
    if cached_models is not None and mt - last_fetched < CACHE_TTL:
        return cached_models
    cached_models = await get_normalized_models()
    last_fetched = time.monotonic()
    return cached_models
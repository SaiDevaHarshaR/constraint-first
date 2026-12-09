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
    if cached_models and cached_models < CACHE_TTL:
        return cached_models
    # TODO 2: Check if cached data exists
    # and is younger than CACHE_TTL.

    # TODO 3: If valid, return cached data.
    else:
        nm = get_normalized_models()
    # TODO 4: Otherwise, fetch normalized models.
    __cached__ = nm["cache"]
    # TODO 5: Update the cache and timestamp.
    last_fetched = mt
    # TODO 6: Return the cached models.
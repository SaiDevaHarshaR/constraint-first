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
    else:
        nm = await get_normalized_models()
    cached_models = nm["cache"]
    last_fetched = mt
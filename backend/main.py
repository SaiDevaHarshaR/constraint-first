import httpx
import registry

from fastapi import FastAPI, HTTPException

app = FastAPI(
    title="Constraint First API",
    version="1.0.0"
)


@app.get("/health")
def health():
    return {"status": "running"}


@app.get("/models")
async def get_models():
    try:
        models = await registry.get_cached_models()

        return {
            "count": len(models),
            "stale": not registry.is_cache_valid(),
            "models": models
        }

    except httpx.HTTPError:
        raise HTTPException(
            status_code=502,
            detail="Unable to fetch model registry."
        )
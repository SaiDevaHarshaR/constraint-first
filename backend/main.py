from fastapi import FastAPI
from registry import fetch_models,get_normalized_models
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


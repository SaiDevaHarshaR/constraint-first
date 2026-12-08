from fastapi import FastAPI
app = FastAPI(title="Constraint First API")
@app.get("/models")
@app.get("/health")
def health():
    return {"status": "running"}

from registry import fetch_models


async def get_models():
    models = await fetch_models()

    return {
        "count": len(models),
        "models": models
    }
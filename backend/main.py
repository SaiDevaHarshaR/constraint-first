from fastapi import FastAPI
from registry import fetch_models
app = FastAPI(title="Constraint First API")
@app.get("/health")
def health():
    return {"status": "running"}


@app.get("/models")
async def get_models():
    models = await fetch_models()

    return {
        "count": len(models),
        "models": models
    }


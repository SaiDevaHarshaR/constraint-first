import httpx
import registry
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
app = FastAPI(title="Constraint First API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5500",
        "http://127.0.0.1:5500"
    ],
    allow_methods=["GET"],
    allow_headers=["*"]
)
from pydantic import BaseModel, Field
from gateway import compare_models
class CompareRequest(BaseModel):
    model_ids: list[str] = Field(min_length=2, max_length=6)
    prompt: str = Field(min_length=1, max_length=4000)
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
        raise HTTPException(status_code=502, detail="Unable to fetch model registry.")

@app.post("/compare")
async def compare(request: CompareRequest):

    # TODO 1: Call compare_models() using
    # request.model_ids and request.prompt
    cm = await compare_models(request.model_ids, request.prompt)
    # TODO 2: Return a dictionary containing
    # "count" and "results"
    return {"count": len(cm),"results": cm}

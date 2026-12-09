import httpx

MODELS_URL = "https://openrouter.ai/api/v1/models"


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()
        return response.json()["data"]


def normalize_model(model):
    return {
        "id": model["id"],
        "name": model["name"],
        "provider": model["id"].split("/")[0],
        "context_window": model["context_length"],
        "input_price_per_million": float(model["pricing"]["prompt"]) * 1_000_000,
        "output_price_per_million": float(model["pricing"]["completion"]) * 1_000_000,
        "quality_score": None,
        "ttft_ms": None,
        "output_tokens_per_second": None,
        "open_weights": None
    }

async def get_normalized_models():
    idk =await fetch_models()
    # TODO 1: Fetch all models.
    # TODO 2: Normalize each model.
    # TODO 3: Return the normalized list.
    pass
async def get_normalized_models():
    models = await fetch_models()
    return [normalize_model(model) for model in models]
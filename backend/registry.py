import httpx

MODELS_URL = "https://openrouter.ai/api/v1/models"


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()

        return response.json()["data"]

def normalize_model(model):
    # TODO 1: Extract the model name.
    
    context_window = model_name.context_length
    price_per_million = float(model_name.price) * 1_000_000
    price_per_million_o = float(model_name.price) * 1_000_000
    return {price_per_million, price_per_million_o}

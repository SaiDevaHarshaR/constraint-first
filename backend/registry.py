import httpx

MODELS_URL = "https://openrouter.ai/api/v1/models"


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()

        return response.json()["data"]

def normalize_model(model):
    # TODO 1: Extract the model name.
    model_name = model["name"]
    model_id = model["id"]
    context_window = model["context_length"]
    price_per_million = float(model["pricing"]["prompt"]) * 1_000_000
    price_per_million_o = float(model["pricing"]["completion"]) * 1_000_000
    return {"model_id":model_id,"model_name":model_name,"context_window": context_window, "input_price_per_million": price_per_million, "output_price_per_million":price_per_million_o}

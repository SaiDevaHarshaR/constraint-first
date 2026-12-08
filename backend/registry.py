import httpx

MODELS_URL = "https://openrouter.ai/api/v1/models"


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()

        return response.json()["data"]

def normalize_model(model):
    # TODO 1: Extract the model name.
    model_name = fetch_models()
    
    # TODO 2: Rename context_length to context_window.
    # TODO 3: Convert input price to price per million.
    # TODO 4: Do the same for output price.
    # TODO 5: Return the normalized dictionary.
    pass
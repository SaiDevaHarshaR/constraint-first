import httpx

MODELS_URL = "https://openrouter.ai/api/v1/models"


async def fetch_models():
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(MODELS_URL)
        response.raise_for_status()

        return response.json()["data"]
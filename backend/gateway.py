import os
import time
import asyncio
import httpx
from dotenv import load_dotenv

load_dotenv()

API_KEY = os.getenv("OPENROUTER_API_KEY")
API_URL = "https://openrouter.ai/api/v1/chat/completions"

async def call_model(model_id, prompt):

    if not API_KEY:
        raise RuntimeError("API key missing")

    headers = {
        "Authorization": f"Bearer {API_KEY}"
    }

    payload = {
        "model": model_id,
        "messages": [
            {"role": "user", "content": prompt}
        ],
        "max_tokens": 300
    }

    start = time.perf_counter()
    async with httpx.AsyncClient(timeout=60) as client:
        r_post = await client.post( API_URL ,headers={"Authorization": "Bearer YOUR_TOKEN"}, json=payload)
        r_post.raise_for_status()
        date = r_post.json()
        return date
    latency = time.perf_counter() - start
    # TODO 1: Create an httpx.AsyncClient

    # TODO 2: Send POST request with headers
    # and json=payload

    # TODO 3: Check response status

    # TODO 4: Parse response JSON

    # TODO 5: Calculate elapsed latency

    # TODO 6: Return the extracted metrics
import os
import time
import asyncio
import httpx
from dotenv import load_dotenv
load_dotenv()
API_KEY = os.getenv("OPENROUTER_API_KEY")
API_URL = "https://openrouter.ai/api/v1/chat/completions"
async def call_model(model_id, prompt, max_tokens=300):
    if model_id != "openrouter/free" and not model_id.endswith(":free"):
        raise ValueError("Only free models are allowed.")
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
        "max_tokens": max_tokens
    }
    start = time.perf_counter()
    async with httpx.AsyncClient(timeout=60) as client:
        r_post = await client.post( API_URL ,headers= headers, json=payload)
        r_post.raise_for_status()
        data = r_post.json()
    latency = time.perf_counter() - start
    usage = data.get("usage") or {}
    return {
    "model": data["model"],
    "answer": data["choices"][0]["message"]["content"],
    "latency_seconds": latency,
    "input_tokens": usage.get("prompt_tokens"),
    "output_tokens": usage.get("completion_tokens"),
    "cost": usage.get("cost")
}
async def compare_models(model_ids, prompt):
    tasks = [
        call_model(model_id, prompt)
        for model_id in model_ids
    ]
    results = await asyncio.gather(
        *tasks,
        return_exceptions=True)
    formatted_results = []
    for model_id, result in zip(model_ids, results):
        if isinstance(result, Exception):
            error = {'model': model_id, 'success': False, 'error': "Model request failed."}
            formatted_results.append(error)
        else:
            result["success"] = True
            formatted_results.append(result)
    return formatted_results
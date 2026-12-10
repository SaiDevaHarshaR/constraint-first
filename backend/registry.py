import asyncio, time, math, httpx
cached_models = None
last_fetched = 0
cache_lock = asyncio.Lock()
CACHE_TTL = 300

def convert_price(value):
    try:
        p=float(value)*1_000_000
        return p if math.isfinite(p) and p>=0 else None
    except (TypeError,ValueError,OverflowError): return None

def normalize_model(m):
    pricing=m.get('pricing') or {}
    return {'id':m['id'],'name':m.get('name') or m['id'],'provider':m['id'].split('/')[0],'context_window':m.get('context_length'),'input_price_per_million':convert_price(pricing.get('prompt')),'output_price_per_million':convert_price(pricing.get('completion')),'quality_score':None,'ttft_ms':None,'output_tokens_per_second':None,'open_weights':None,'output_modalities':(m.get('architecture') or {}).get('output_modalities',[])}

def is_cache_valid(): return cached_models is not None and time.monotonic()-last_fetched<CACHE_TTL

async def get_cached_models():
    global cached_models,last_fetched
    if is_cache_valid(): return cached_models
    async with cache_lock:
        if is_cache_valid(): return cached_models
        try:
            async with httpx.AsyncClient(timeout=30) as c:
                r=await c.get('https://openrouter.ai/api/v1/models');r.raise_for_status()
                cached_models=[normalize_model(m) for m in r.json()['data'] if 'text' in (m.get('architecture') or {}).get('output_modalities',[])]
                last_fetched=time.monotonic()
        except (httpx.HTTPError,ValueError,KeyError,TypeError):
            if cached_models is None: raise
        return cached_models

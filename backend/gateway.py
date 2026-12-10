import os, time, asyncio, httpx
from dotenv import load_dotenv
from pathlib import Path
load_dotenv(Path(__file__).with_name('.env'))
API_URL = 'https://openrouter.ai/api/v1/chat/completions'
semaphore = asyncio.Semaphore(2)

def allowed(model):
    return model == 'openrouter/free' or model.endswith(':free')

async def call_model(model_id, prompt, max_tokens=300):
    if not allowed(model_id):
        raise ValueError('Only free model IDs are enabled')
    key = os.getenv('OPENROUTER_API_KEY')
    if not key: raise RuntimeError('Set OPENROUTER_API_KEY in backend/.env')
    payload = {'model': model_id, 'messages':[{'role':'user','content':prompt}], 'max_tokens':max_tokens, 'usage':{'include':True}}
    async with semaphore:
        start = time.perf_counter()
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(API_URL, headers={'Authorization':f'Bearer {key}'}, json=payload)
            response.raise_for_status()
            data = response.json()
        elapsed = time.perf_counter()-start
    choice = data['choices'][0]
    answer = choice['message']['content']
    if not isinstance(answer,str) or not answer.strip(): raise ValueError('Empty text response')
    usage = data.get('usage') or {}
    return {'requested_model':model_id,'model':data.get('model',model_id),'answer':answer,'latency_seconds':elapsed,'input_tokens':usage.get('prompt_tokens'),'output_tokens':usage.get('completion_tokens'),'cost':usage.get('cost'),'finish_reason':choice.get('finish_reason'),'success':True}

async def compare_models(model_ids,prompt):
    async def one(mid):
        try: return await call_model(mid,prompt)
        except Exception as exc:
            return {'requested_model':mid,'model':mid,'success':False,'error':f'Model request failed ({type(exc).__name__})'}
    return await asyncio.gather(*(one(mid) for mid in model_ids))

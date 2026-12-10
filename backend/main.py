import asyncio, httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import registry,datasets
from gateway import compare_models
from judge import evaluate_all_responses,rank_evaluated_models
from schemas import CompareRequest,Dataset,BenchmarkRequest,RecommendationRequest,RoutingRequest
from benchmark import run_benchmark
from recommendations import recommend,ai_brief,simulate_routes
app=FastAPI(title='Constraint First API',version='6.0')
app.add_middleware(CORSMiddleware,allow_origins=['http://localhost:5500','http://127.0.0.1:5500'],allow_methods=['GET','POST'],allow_headers=['Content-Type'])
job_lock=asyncio.Lock()
@app.get('/health')
def health(): return {'status':'running','free_only':True}
@app.get('/models')
async def models():
    try:
        rows=await registry.get_cached_models();return {'count':len(rows),'stale':not registry.is_cache_valid(),'models':rows}
    except (httpx.HTTPError,ValueError,KeyError,TypeError): raise HTTPException(502,'Model catalog unavailable')
@app.post('/compare')
async def compare(req:CompareRequest):
    async with job_lock: rows=await compare_models(req.model_ids,req.prompt)
    return {'count':len(rows),'results':rows}
@app.post('/evaluate')
async def evaluate(req:CompareRequest):
    async with job_lock:
        rows=await evaluate_all_responses(req.prompt,await compare_models(req.model_ids,req.prompt))
    ranks=rank_evaluated_models(rows)
    return {'count':len(rows),'evaluated_count':len(ranks),'results':rows,'rankings':ranks,'winner':ranks[0] if ranks else None}
@app.get('/datasets')
def get_datasets(): return datasets.list_datasets()
@app.post('/datasets',status_code=201)
def create_dataset(req:Dataset): return datasets.save_dataset(req)
@app.post('/benchmark')
async def benchmark(req:BenchmarkRequest):
    d=datasets.get_dataset(req.dataset_id)
    if not d: raise HTTPException(404,'Dataset not found')
    if len(d['cases'])*len(req.model_ids)*2>24: raise HTTPException(400,'Maximum 24 generation plus judge calls per run')
    async with job_lock: return await run_benchmark(d,req.model_ids)
@app.post('/recommend')
async def recommendation(req:RecommendationRequest):
    r=recommend(req)
    if req.use_ai:
        try:
            async with job_lock: r['ai_brief']=await ai_brief(r)
        except Exception: r['ai_brief_error']='AI summary unavailable; deterministic result remains valid.'
    return r
@app.post('/routing')
def routing(req:RoutingRequest): return {'routes':simulate_routes(req),'assumption':'Same workload token mix per branch; user-supplied routing share; no classifier overhead; estimated quality is not measured per difficulty.'}

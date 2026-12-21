"""Constraint First V15: attributable evidence, bounded inference and reviewed operations."""
from contextlib import asynccontextmanager
import sqlite3
from fastapi import FastAPI, Request, Query
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError, Field
import registry
import accounts
import billing
import datasets
import guest_access
import scheduler
import integrations
import enterprise_identity
import subscriptions
import platform_api
from errors import ServiceError
from gateway import key_configured
from judge import judge_model
from schemas import CompareRequest, Dataset, BenchmarkRequest, RecommendationRequest, RoutingRequest, JobRequest
from jobs import JobManager
from recommendations import recommend, simulate_routes, ROUTING_ASSUMPTION
# In backend/main.py (or app.py)
from .evidence_grade import router as evidence_router
from .governance import router as governance_router
from .operations import router as operations_router

manager = JobManager()



@asynccontextmanager
async def lifespan(app):
    from release_security import assert_storage_configuration
    assert_storage_configuration()
    if os.getenv("CONSTRAINT_REQUIRE_DATA_RESIDENCY")=="1" and not os.getenv("CONSTRAINT_HOST_REGION", "").strip():raise RuntimeError("Strict data policy requires an operator-declared hosting region.")
    if os.getenv("OIDC_ONLY")=="1" and not enterprise_identity.configured():raise RuntimeError("OIDC_ONLY requires a complete OIDC configuration.")
    if accounts.enabled(): accounts.seed_invite()
    maintenance=asyncio.create_task(platform_api.maintenance_loop()) if any(os.getenv(k)=="1" for k in ("CATALOG_AUTO_REFRESH_ENABLED","ALERT_DELIVERY_ENABLED","SUBSCRIPTION_RECONCILE_ENABLED")) else None
    worker=asyncio.create_task(scheduler.loop(manager)) if scheduler.runtime_enabled() else None
    try:
        yield
    finally:
        if maintenance:
            maintenance.cancel()
            await asyncio.gather(maintenance,return_exceptions=True)
        if worker:
            worker.cancel()
            await asyncio.gather(worker,return_exceptions=True)
        await scheduler.shutdown()
        await manager.shutdown()


app = FastAPI(title='Constraint First API', version='15.0', lifespan=lifespan)
app.add_middleware(CORSMiddleware,
                   allow_origins=['http://localhost:5500', 'http://127.0.0.1:5500'],
                   allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])

app.include_router(evidence_router)
app.include_router(governance_router)
app.include_router(operations_router)
@app.exception_handler(ServiceError)
async def service_error_handler(request: Request, error: ServiceError):
    return JSONResponse(status_code=error.http_status, content={'detail': error.public()})


def validation_detail(errors):
    # Exclude raw input values and validator objects from error responses.
    return [{'field': '.'.join(str(part) for part in error['loc']), 'message': error['msg']} for error in errors]


@app.exception_handler(RequestValidationError)
async def request_validation_error(request: Request, error: RequestValidationError):
    return JSONResponse(status_code=422, content={'detail': {'code': 'validation_error', 'message': 'Check the highlighted request fields.', 'fields': validation_detail(error.errors())}})


@app.exception_handler(ValidationError)
async def model_validation_error(request: Request, error: ValidationError):
    return JSONResponse(status_code=422, content={'detail': {'code': 'validation_error', 'message': 'Check the request fields.', 'fields': validation_detail(error.errors())}})


@app.exception_handler(sqlite3.Error)
async def sqlite_error(request: Request, error: sqlite3.Error):
    return JSONResponse(status_code=503, content={'detail': {'code': 'workspace_storage_error', 'message': 'Workspace storage could not be accessed.', 'hint': 'Check the configured durable storage path, free space and write permissions. Existing records were not intentionally removed.'}})


@app.get('/health')
async def health(request: Request):
    from release_security import benchmark_call_limit
    execution_limits={'benchmark_max_calls':benchmark_call_limit(),'max_benchmark_config':240}
    if accounts.enabled() and not getattr(request.state, 'account', None):
        return {'status':'running','version':'15.0','build_revision':'15.5-validation-first','account_mode':'multi','guest':True,'key_configured':False,
                'execution_limits':execution_limits,'guest_live_enabled':guest_access.enabled(),'guest_live_limits':guest_access.limits(),
                'catalog_freshness':registry.freshness(),'scheduler_enabled':scheduler.runtime_enabled()}
    return {'status': 'running', 'version': '15.0', 'build_revision':'15.5-validation-first', 'free_only': True,'execution_limits':execution_limits,
            'key_configured': key_configured(), 'judge_model': judge_model(),
            'judge_is_router': judge_model() == 'openrouter/free', 'job_active': manager.busy(),
            'catalog_freshness':registry.freshness(),'scheduler_enabled':scheduler.runtime_enabled()}


@app.get('/models')
async def models():
    rows = await registry.get_cached_models()
    return {'count': len(rows), 'stale': not registry.is_cache_valid(), 'fetched_at': registry.fetched_at,
            'source_url':registry.MODELS_URL,'snapshot_id':registry.snapshot_id,'raw_response_sha256':registry.raw_sha256,
            'history_warning':registry.history_warning,'currency':'USD','freshness':registry.freshness(),
            'models': rows, 'availability_note': 'Names and prices are copied from the public API response, not generated. A catalog listing is not a health check or an independent certification.'}


@app.get('/evidence/public')
async def public_quality_evidence(model_id: str | None = Query(default=None, max_length=200), refresh: bool = False):
    """Primary-source benchmark records. Refresh never turns an old run into a new measurement."""
    import public_evidence
    return await public_evidence.get_public_evidence(model_id, refresh)


@app.get('/evidence/library')
async def evidence_library():
    import catalog_benchmarks
    return await catalog_benchmarks.library()


@app.post('/compare')
async def compare(request: CompareRequest):
    return await manager.run_sync('compare', request.model_dump())


class GuestCompareRequest(CompareRequest):
    model_ids: list[str] = Field(min_length=1,max_length=2)
    prompt: str = Field(min_length=1,max_length=1500)
    max_tokens: int = Field(default=256,ge=64,le=512)


@app.post('/guest/compare')
async def guest_compare(request:GuestCompareRequest):
    if not guest_access.enabled():
        raise ServiceError('guest_live_disabled','Live guest trials are disabled on this deployment.',
                           'Use the local calculator and imported evaluation workflow, or sign in for live calls.',http_status=403)
    if request.stream or request.judge_model_ids:
        raise ServiceError('guest_trial_scope','Guest trials support generation only, without judging or streaming jobs.',http_status=400)
    guest_access.assert_remaining(accounts.owner.get())
    rows=await registry.get_cached_models()
    eligible={r['id'] for r in rows if r.get('free_to_run') is True and r.get('executable') is True and r.get('request_price_usd')==0}
    if not set(request.model_ids)<=eligible:
        raise ServiceError('guest_model_unavailable','Choose a current free catalog endpoint with a confirmed zero request fee.',http_status=400)
    result=await manager.run_sync('compare',request.model_dump())
    return {**result,'guest_trial':True,'privacy_note':'Your prompt and selected model responses pass through this server, OpenRouter and the chosen providers. Guest answers are returned to this browser, not stored in a private run archive.'}


@app.post('/evaluate')
async def evaluate(request: CompareRequest):
    return await manager.run_sync('evaluate', request.model_dump())


@app.get('/datasets')
def get_datasets():
    return datasets.list_datasets()


@app.get('/datasets/{identifier}')
def get_dataset(identifier: str):
    dataset = datasets.get_dataset(identifier)
    if dataset is None:
        raise ServiceError('dataset_missing', 'That dataset does not exist.', 'Refresh the saved dataset list.', http_status=404)
    return dataset


@app.post('/datasets', status_code=201)
def create_dataset(request: Dataset):
    return datasets.save_dataset(request)


@app.post('/benchmark')
async def benchmark(request: BenchmarkRequest):
    return await manager.run_sync('benchmark', request.model_dump())


@app.post('/recommend')
async def recommendation(request: RecommendationRequest):
    if not request.use_ai:
        return recommend(request)
    return await manager.run_sync('recommend', request.model_dump())


@app.post('/routing')
def routing(request: RoutingRequest):
    rows = simulate_routes(request)
    return {'routes': rows, 'assumption': ROUTING_ASSUMPTION,
            'empty_reason': 'Add at least two distinct models to simulate a pair.' if not rows else None}


@app.post('/jobs', status_code=202)
async def create_job(request: JobRequest):
    return manager.submit(request.kind, request.payload)


@app.get('/jobs/{identifier}')
async def get_job(identifier: str):
    return manager.snapshot(identifier)


@app.post('/jobs/{identifier}/cancel')
async def cancel_job(identifier: str):
    return await manager.cancel(identifier)

# V10: same-origin deployment and advanced workflows.
import asyncio
import json
import os
import time
from collections import deque
from pathlib import Path
from fastapi.responses import FileResponse, StreamingResponse, HTMLResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool
from fastapi import Body
from advanced import RequirementsRequest, LiveRoute, extract, live_route, price_changes
from release_security import authorized

ROOT = Path(__file__).resolve().parent.parent
REQUEST_TIMES = deque()
AUTH_FAILURES = deque()
PUBLIC = {'index.html', 'methodology.html', 'style.css', 'lab.css', 'app.js', 'charts.js', 'lab.js', 'release.js', 'release.css', 'account.css', 'account.js', 'signin.html', 'signin.js'}

def allowed_asset(asset_path):
    p=(ROOT/asset_path).resolve()
    try: relative=p.relative_to(ROOT)
    except ValueError: return False
    return bool(relative.as_posix() in PUBLIC or (relative.parts and relative.parts[0] in ('assets','engine','data') and p.suffix in ('.js','.css','.json','.svg','.png','.webp','.woff2') and not any(x.startswith('.') for x in relative.parts)))

@app.middleware('http')
async def workspace_guard(request: Request, call_next):
    deployed = os.getenv('CONSTRAINT_DEPLOYMENT') == '1'
    multi = accounts.enabled()
    protected = not multi and (deployed or bool(os.getenv('WORKSPACE_PASSWORD')))
    path=request.url.path
    user=None
    integration=None
    if path.startswith('/integration/'):
        try:integration=await run_in_threadpool(integrations.authenticate,request.headers.get('authorization',''))
        except ServiceError as exc:return JSONResponse({'detail':exc.public()},status_code=exc.http_status,headers={'Cache-Control':'no-store'})
        request.state.integration=integration
    if multi and not integration:
        user=await run_in_threadpool(accounts.user_for,request.cookies.get(accounts.COOKIE))
        public = (request.method in ('GET','HEAD') and (path in ('/','/guest','/signin','/health','/models','/models/history','/models/snapshots','/models/evidence','/models/freshness','/evidence/public','/evidence/library','/prices/changes','/auth/oidc/start','/auth/oidc/callback','/platform/capabilities','/platform/evidence-coverage') or allowed_asset(path.lstrip('/')))) or (request.method=='POST' and path in ('/account/login','/account/register','/guest/compare','/billing/subscription-webhook'))
        if not user and not public:
            return JSONResponse({'detail':{'code':'account_required','message':'Sign in to use live AI or private workspace features.','hint':'The calculator and public model comparison remain available as a guest.'}},status_code=401,headers={'Cache-Control':'no-store'})
        if path in ('/account/login','/account/register','/auth/oidc/start'):
            now=time.monotonic()
            while AUTH_FAILURES and now-AUTH_FAILURES[0]>60: AUTH_FAILURES.popleft()
            if len(AUTH_FAILURES)>=15:return JSONResponse({'detail':{'message':'Too many authentication attempts.'}},status_code=429,headers={'Retry-After':'60'})
            AUTH_FAILURES.append(now)
        request.state.account=user
    if protected and not integration and not authorized(request.headers.get('authorization', '')):
        if request.url.path == '/health':
            return JSONResponse({'status':'running'})
        now=time.monotonic()
        while AUTH_FAILURES and now-AUTH_FAILURES[0]>60: AUTH_FAILURES.popleft()
        if len(AUTH_FAILURES)>=30: return JSONResponse({'detail':{'message':'Too many login attempts.'}}, status_code=429,headers={'Retry-After':'60'})
        AUTH_FAILURES.append(now)
        return JSONResponse({'detail':{'message':'Workspace login required.'}}, status_code=401,
                            headers={'WWW-Authenticate':'Basic realm="Constraint workspace", charset="UTF-8"','Cache-Control':'no-store'})
    if deployed and request.url.path not in ('/','/health') and not request.url.path.endswith(('.js','.css','.svg','.png','.webp','.woff2')):
        now=time.monotonic()
        while REQUEST_TIMES and now-REQUEST_TIMES[0]>60: REQUEST_TIMES.popleft()
        if len(REQUEST_TIMES)>=240: return JSONResponse({'detail':{'message':'Workspace API rate limit reached.'}},status_code=429,headers={'Retry-After':'60'})
        REQUEST_TIMES.append(now)
    if request.method not in ('GET','HEAD','OPTIONS'):
        origin = request.headers.get('origin')
        expected = (os.getenv('WORKSPACE_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL') or str(request.base_url)).rstrip('/')
        local = not deployed and not multi and origin in ('http://localhost:5500','http://127.0.0.1:5500')
        if (origin and origin != expected and not local) or request.headers.get('sec-fetch-site') == 'cross-site' and not local:
            return JSONResponse({'detail':{'message':'Cross-origin write blocked.'}},status_code=403)
        try: length=int(request.headers.get('content-length','0'))
        except ValueError: length=-1
        body_limit = 6500000 if request.url.path in ('/account/workspace','/decisions') else 2000000 if request.url.path in ('/runs','/datasets') or request.url.path.startswith('/datasets/') and request.url.path.endswith('/versions') else 262144
        if request.headers.get('transfer-encoding') or length<0 or length>body_limit:
            return JSONResponse({'detail':{'message':'Request too large.'}},status_code=413)
        if len(await request.body())>body_limit:
            return JSONResponse({'detail':{'message':'Request too large.'}},status_code=413)
    ident=integration['owner'] if integration else guest_access.identity(request.client.host if request.client else None) if path=='/guest/compare' else user['id'] if user else 'local'
    token=accounts.owner.set(ident)
    try: response=await call_next(request)
    finally: accounts.owner.reset(token)
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['X-Frame-Options']='DENY'
    response.headers['Referrer-Policy']='no-referrer'
    response.headers['Cache-Control']='no-store'
    if deployed:
        response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        response.headers['Strict-Transport-Security']='max-age=31536000'
    return response

@app.get('/jobs/{identifier}/events')
async def job_events(identifier: str, request: Request):
    manager.snapshot(identifier)  # Validate before opening stream.
    stream_owner=accounts.owner.get()
    async def events():
        previous=None
        while not await request.is_disconnected():
            token=accounts.owner.set(stream_owner)
            try: job=manager.snapshot(identifier)
            except ServiceError: break
            finally: accounts.owner.reset(token)
            message=json.dumps(job,ensure_ascii=False,separators=(',',':'))
            if message!=previous:
                yield 'data: '+message+'\n\n'; previous=message
            else: yield ': heartbeat\n\n'
            if job['status'] in ('completed','cancelled','failed'): break
            await asyncio.sleep(.35)
    return StreamingResponse(events(), media_type='text/event-stream', headers={'X-Accel-Buffering':'no','Cache-Control':'no-cache'})

async def advanced_run(operation, req):
    if manager.busy(): raise ServiceError('job_busy','Another inference run is active.',http_status=409)
    manager.sync_busy=True
    try: return await operation(req)
    finally: manager.sync_busy=False

@app.post('/requirements/extract')
async def extract_requirements(request: RequirementsRequest):
    return await advanced_run(extract,request)

@app.post('/routing/live')
async def route_live(request: LiveRoute):
    return await advanced_run(live_route,request)

@app.get('/prices/changes')
def pricing_history():
    return {'changes':price_changes(),'note':'Changes between successful catalog refreshes; not continuous monitoring.'}

@app.get('/guest',include_in_schema=False)
def guest_entry():
    # A normal navigation, independent of form validation or JavaScript.
    # Multi-account middleware still denies private APIs to anonymous users.
    return RedirectResponse('/',status_code=303,headers={'Cache-Control':'no-store'})

@app.get('/signin',include_in_schema=False)
def signin(request:Request):
    if not accounts.enabled() or getattr(request.state,'account',None):return RedirectResponse('/',status_code=303)
    html=(ROOT/'signin.html').read_text(encoding='utf-8')
    if enterprise_identity.configured():html=html.replace('id="oidc-signin" hidden','id="oidc-signin"')
    if os.getenv('OIDC_ONLY')=='1':html=html.replace('id="signin-form"','id="signin-form" hidden').replace('id="signin-switch"','id="signin-switch" hidden')
    return HTMLResponse(html)

def account_required(request):
    user=getattr(request.state,'account',None)
    if not accounts.enabled() or not user:raise ServiceError('account_required','Account mode is not active or sign-in is required.',http_status=401)
    return user

@app.post('/account/register',status_code=201)
def register_account(data:accounts.Registration):
    if os.getenv('OIDC_ONLY')=='1':raise ServiceError('oidc_required','Password registration is disabled by the organization.',http_status=403)
    if not accounts.enabled():raise ServiceError('account_disabled','Account mode is not active.',http_status=404)
    accounts.register(data)
    return {'registered':True}

@app.post('/account/login')
def login_account(data:accounts.Credentials):
    if os.getenv('OIDC_ONLY')=='1':raise ServiceError('oidc_required','Use enterprise sign-in.',http_status=403)
    if not accounts.enabled():raise ServiceError('account_disabled','Account mode is not active.',http_status=404)
    token=accounts.login(data)
    response=JSONResponse({'signed_in':True})
    response.set_cookie(accounts.COOKIE,token,max_age=accounts.SESSION_SECONDS,httponly=True,secure=os.getenv('CONSTRAINT_DEPLOYMENT')=='1',samesite='strict',path='/')
    return response

@app.post('/account/logout')
def logout_account(request:Request):
    account_required(request)
    accounts.logout(request.cookies.get(accounts.COOKIE))
    response=JSONResponse({'signed_out':True})
    response.delete_cookie(accounts.COOKIE,path='/',secure=os.getenv('CONSTRAINT_DEPLOYMENT')=='1',httponly=True,samesite='strict')
    return response

@app.get('/account/me')
def account_me(request:Request):
    user=account_required(request)
    return {'username':user['username'],'plan':user['plan'],'id':user['id'],'billing':'Operator-configured recurring subscription or legacy sandbox.','sandbox_billing_enabled':billing.configured() and subscriptions.mode()=='off','subscription_enabled':subscriptions.configured(),'subscription_mode':subscriptions.mode()}

@app.get('/account/workspace')
def load_workspace(request:Request):
    account_required(request)
    return accounts.workspace()

@app.post('/account/workspace')
def save_workspace(request:Request,data:dict=Body(...)):
    account_required(request)
    return accounts.workspace(data)

@app.post('/account/billing/checkout')
async def billing_checkout(request:Request):
    account_required(request)
    if subscriptions.mode()!='off':raise ServiceError('subscription_required','Use recurring subscription controls.',http_status=409)
    origin=(os.getenv('WORKSPACE_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL') or str(request.base_url)).rstrip('/')
    return await billing.start_checkout(origin)

@app.post('/account/billing/reconcile')
async def billing_reconcile(request:Request):
    account_required(request)
    if subscriptions.mode()!='off':raise ServiceError('subscription_required','Use recurring subscription controls.',http_status=409)
    return await billing.reconcile()

@app.get('/account/history')
def account_history(request:Request):
    account_required(request)
    return {'runs':accounts.history()}

@app.get('/', include_in_schema=False)
def frontend(request:Request):
    if accounts.enabled():
        user=getattr(request.state,'account',None)
        html=(ROOT/'index.html').read_text(encoding='utf-8')
        if user:
            html=html.replace('</head>',f'<meta name="workspace-id" content="{user["id"]}"></head>',1)
        else:
            html=html.replace('</head>','<meta name="workspace-mode" content="guest"></head>',1).replace('id="guest-signin" hidden','id="guest-signin"')
        return HTMLResponse(html)
    return FileResponse(ROOT/'index.html')

from research_api import router as research_router
app.include_router(research_router)
from operations_api import build_router as operations_router
app.include_router(operations_router(manager))
from measurement_api import build_router as measurement_router
app.include_router(measurement_router(manager))

app.include_router(enterprise_identity.router)
app.include_router(subscriptions.router)
app.include_router(platform_api.router)

@app.get('/{asset_path:path}', include_in_schema=False)
def frontend_asset(asset_path: str):
    if accounts.enabled() and asset_path=='index.html':return RedirectResponse('/',status_code=303)
    p=(ROOT/asset_path).resolve()
    try: relative=p.relative_to(ROOT)
    except ValueError: return JSONResponse({'detail':'Not found'},status_code=404)
    if not allowed_asset(asset_path) or not p.is_file(): return JSONResponse({'detail':'Not found'},status_code=404)
    return FileResponse(p)

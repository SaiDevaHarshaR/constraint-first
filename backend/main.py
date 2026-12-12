"""Constraint First V7 local development API."""
from contextlib import asynccontextmanager
import sqlite3
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
import registry
import accounts
import billing
import datasets
from errors import ServiceError
from gateway import key_configured
from judge import judge_model
from schemas import CompareRequest, Dataset, BenchmarkRequest, RecommendationRequest, RoutingRequest, JobRequest
from jobs import JobManager
from recommendations import recommend, simulate_routes, ROUTING_ASSUMPTION

manager = JobManager()


@asynccontextmanager
async def lifespan(app):
    if accounts.enabled(): accounts.seed_invite()
    yield
    await manager.shutdown()


app = FastAPI(title='Constraint First API', version='11.7', lifespan=lifespan)
app.add_middleware(CORSMiddleware,
                   allow_origins=['http://localhost:5500', 'http://127.0.0.1:5500'],
                   allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])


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
    return JSONResponse(status_code=503, content={'detail': {'code': 'dataset_storage_error', 'message': 'The local dataset database could not be accessed.', 'hint': 'Check backend folder write permissions and retry. Existing datasets were not intentionally removed.'}})


@app.get('/health')
async def health(request: Request):
    if accounts.enabled() and not getattr(request.state, 'account', None):
        return {'status':'running','version':'11.7','account_mode':'multi','guest':True,'key_configured':False}
    return {'status': 'running', 'version': '11.7', 'free_only': True,
            'key_configured': key_configured(), 'judge_model': judge_model(),
            'judge_is_router': judge_model() == 'openrouter/free', 'job_active': manager.busy()}


@app.get('/models')
async def models():
    rows = await registry.get_cached_models()
    return {'count': len(rows), 'stale': not registry.is_cache_valid(), 'fetched_at': registry.fetched_at,
            'models': rows, 'availability_note': 'Listings are not guaranteed available. Run one prompt to test a model.'}


@app.post('/compare')
async def compare(request: CompareRequest):
    return await manager.run_sync('compare', request.model_dump())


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
PUBLIC = {'index.html', 'style.css', 'lab.css', 'app.js', 'charts.js', 'lab.js', 'release.js', 'release.css', 'account.css', 'account.js', 'signin.html', 'signin.js'}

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
    if multi:
        user=await run_in_threadpool(accounts.user_for,request.cookies.get(accounts.COOKIE))
        public = (request.method in ('GET','HEAD') and (path in ('/','/guest','/signin','/health','/models','/prices/changes') or allowed_asset(path.lstrip('/')))) or (request.method=='POST' and path in ('/account/login','/account/register'))
        if not user and not public:
            return JSONResponse({'detail':{'code':'account_required','message':'Sign in to use live AI or private workspace features.','hint':'The calculator and public model comparison remain available as a guest.'}},status_code=401,headers={'Cache-Control':'no-store'})
        if path in ('/account/login','/account/register'):
            now=time.monotonic()
            while AUTH_FAILURES and now-AUTH_FAILURES[0]>60: AUTH_FAILURES.popleft()
            if len(AUTH_FAILURES)>=15:return JSONResponse({'detail':{'message':'Too many authentication attempts.'}},status_code=429,headers={'Retry-After':'60'})
            AUTH_FAILURES.append(now)
        request.state.account=user
    if protected and not authorized(request.headers.get('authorization', '')):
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
        body_limit = 900000 if request.url.path == '/account/workspace' else 262144
        if request.headers.get('transfer-encoding') or length<0 or length>body_limit:
            return JSONResponse({'detail':{'message':'Request too large.'}},status_code=413)
        if len(await request.body())>body_limit:
            return JSONResponse({'detail':{'message':'Request too large.'}},status_code=413)
    token=accounts.owner.set(user['id'] if user else 'local')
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
    return FileResponse(ROOT/'signin.html')

def account_required(request):
    user=getattr(request.state,'account',None)
    if not accounts.enabled() or not user:raise ServiceError('account_required','Account mode is not active or sign-in is required.',http_status=401)
    return user

@app.post('/account/register',status_code=201)
def register_account(data:accounts.Registration):
    if not accounts.enabled():raise ServiceError('account_disabled','Account mode is not active.',http_status=404)
    accounts.register(data)
    return {'registered':True}

@app.post('/account/login')
def login_account(data:accounts.Credentials):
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
    return {'username':user['username'],'plan':user['plan'],'id':user['id'],'billing':'Sandbox only; no real charges.','sandbox_billing_enabled':billing.configured()}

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
    origin=(os.getenv('WORKSPACE_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL') or str(request.base_url)).rstrip('/')
    return await billing.start_checkout(origin)

@app.post('/account/billing/reconcile')
async def billing_reconcile(request:Request):
    account_required(request)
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

@app.get('/{asset_path:path}', include_in_schema=False)
def frontend_asset(asset_path: str):
    if accounts.enabled() and asset_path=='index.html':return RedirectResponse('/',status_code=303)
    p=(ROOT/asset_path).resolve()
    try: relative=p.relative_to(ROOT)
    except ValueError: return JSONResponse({'detail':'Not found'},status_code=404)
    if not allowed_asset(asset_path) or not p.is_file(): return JSONResponse({'detail':'Not found'},status_code=404)
    return FileResponse(p)

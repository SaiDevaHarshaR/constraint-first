"""Recurring billing adapter: disabled by default; test and live credentials isolated.
Entitlements are server-derived, time-bounded and reconciled from Stripe.
No card data handled by this app. Only an authorized operator may configure live mode.
"""
import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from urllib.parse import urlsplit
import httpx
from fastapi import APIRouter, Request
import accounts
from errors import ServiceError

router=APIRouter()
_lock=asyncio.Lock()

def err(message,status=409):return ServiceError('subscription_error',message,http_status=status)
def mode():return os.getenv('SUBSCRIPTIONS_MODE','off')
def settings():
    m=mode()
    if m=='off':raise err('Recurring subscriptions are disabled.',503)
    if m not in ('test','live') or not accounts.enabled():raise err('Subscriptions need explicit account-mode configuration.',503)
    key=os.getenv('STRIPE_SUBSCRIPTION_SECRET_KEY','');price=os.getenv('STRIPE_SUBSCRIPTION_PRICE_ID','');secret=os.getenv('STRIPE_SUBSCRIPTION_WEBHOOK_SECRET','');origin=os.getenv('SUBSCRIPTION_ORIGIN','').rstrip('/')
    try:u=urlsplit(origin)
    except ValueError:raise err('Invalid billing origin.',503) from None
    if not key.startswith('sk_'+m+'_') or not re.fullmatch(r'price_[A-Za-z0-9]+',price) or not secret.startswith('whsec_') or len(secret)<20 or u.scheme!='https' or not u.hostname or u.username or u.password or u.path or u.query or u.fragment:raise err('Subscription credentials, mode, price and HTTPS origin must match.',503)
    if m=='live' and (os.getenv('SUBSCRIPTIONS_LIVE_OPERATOR_APPROVED')!='1' or os.getenv('CONSTRAINT_REQUIRE_PERSISTENT_STORAGE')!='1'):
        raise err('Live billing requires an authorized operator and durable storage acceptance.',503)
    if m=='live':
        from release_security import assert_storage_configuration
        assert_storage_configuration()
    return {'mode':m,'key':key,'price':price,'secret':secret,'origin':origin,'live':m=='live'}

def configured():
    try:settings();return True
    except (ServiceError,RuntimeError):return False

def ensure(conn):
    conn.executescript('''CREATE TABLE IF NOT EXISTS subscription_checkout(user_id TEXT PRIMARY KEY, mode TEXT NOT NULL, attempt TEXT UNIQUE NOT NULL, session_id TEXT UNIQUE, url TEXT, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS subscription_entitlements(user_id TEXT PRIMARY KEY,mode TEXT NOT NULL, subscription_id TEXT UNIQUE NOT NULL,customer_id TEXT NOT NULL,status TEXT NOT NULL,valid_until INTEGER NOT NULL,verified_at INTEGER NOT NULL,price_id TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS subscription_retry(user_id TEXT PRIMARY KEY, next_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS subscription_events(id TEXT PRIMARY KEY,body_hash TEXT NOT NULL,received INTEGER NOT NULL,mode TEXT NOT NULL);''')

def effective_plan(conn,user_id,legacy):
    if mode()=='off':return legacy
    # Switching off the recurring adapter explicitly restores legacy manual plans;
    # switching between test/live never carries entitlements across modes.
    ensure(conn)
    r=conn.execute('SELECT * FROM subscription_entitlements WHERE user_id=?',(user_id,)).fetchone();now=int(time.time())
    return 'pro' if configured() and r and r['mode']==mode() and r['price_id']==os.getenv('STRIPE_SUBSCRIPTION_PRICE_ID') and r['status']=='active' and r['valid_until']>now and r['verified_at']>=now-86400 else 'free'

def status(uid):
    with accounts.db() as conn:
        ensure(conn);r=conn.execute('SELECT * FROM subscription_entitlements WHERE user_id=?',(uid,)).fetchone()
        plan=effective_plan(conn,uid,'free')
        return {'configured':configured(),'mode':mode(),'plan':plan,'status':r['status'] if r and r['mode']==mode() else 'not_started','valid_until':r['valid_until'] if r and r['mode']==mode() else None,'verified_at':r['verified_at'] if r and r['mode']==mode() else None,'note':'Provider-confirmed active subscription and recent verification required. No access is granted by a redirect or webhook body alone.'}

async def api(c,method,path,form=None,idem=None):
    headers={'Authorization':'Bearer '+c['key'],'Stripe-Version':'2025-03-31.basil'}
    if idem:headers['Idempotency-Key']=idem
    try:
        async with httpx.AsyncClient(timeout=20,follow_redirects=False) as client:
            r=await client.request(method,'https://api.stripe.com/v1'+path,headers=headers,data=form);r.raise_for_status()
            if len(r.content)>1000000:raise ValueError()
            value=r.json()
        if not isinstance(value,dict) or value.get('livemode') is not c['live']:raise ValueError()
        return value
    except (httpx.HTTPError,ValueError):raise err('Billing provider verification failed.',502) from None

def good_id(x,prefix):return isinstance(x,str) and len(x)<200 and re.fullmatch(re.escape(prefix)+r'[A-Za-z0-9_]+',x) is not None

def checkout_url(url):
    try:
        p=urlsplit(url or '');return p.scheme=='https' and p.netloc=='checkout.stripe.com' and p.path.startswith('/c/pay/')
    except ValueError:return False

def account(request):
    u=getattr(request.state,'account',None)
    if not u or not accounts.enabled():raise err('Sign in first.',401)
    return u['id']

async def checkout(uid):
    c=settings()
    async with _lock:
        with accounts.db() as conn:
            ensure(conn);conn.execute('BEGIN IMMEDIATE')
            ent=conn.execute('SELECT * FROM subscription_entitlements WHERE user_id=?',(uid,)).fetchone()
            if ent and ent['mode']==c['mode'] and ent['status'] not in ('canceled','incomplete_expired'):raise err('An existing subscription must be managed with the billing operator. No duplicate checkout is created.')
            row=conn.execute('SELECT * FROM subscription_checkout WHERE user_id=?',(uid,)).fetchone()
            if row and row['mode']==c['mode']:
                attempt=row['attempt'];sid=row['session_id'];old_url=row['url']
                # Never create another subscription on an ambiguous abandoned checkout.
                if row['created']<time.time()-82800:raise err('Existing checkout needs reconciliation or operator review.')
            else:
                attempt=secrets.token_hex(24);sid=old_url=None
                conn.execute('INSERT INTO subscription_checkout VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,attempt=excluded.attempt,session_id=NULL,url=NULL,created=excluded.created',(uid,c['mode'],attempt,None,None,int(time.time())))
        if sid and old_url:return {'url':old_url,'mode':c['mode']}
        data=await api(c,'POST','/checkout/sessions',{'mode':'subscription','line_items[0][price]':c['price'],'line_items[0][quantity]':'1','client_reference_id':uid,'metadata[attempt]':attempt,'subscription_data[metadata][account_id]':uid,'subscription_data[metadata][attempt]':attempt,'success_url':c['origin']+'/?subscription=return','cancel_url':c['origin']+'/?subscription=cancel'},idem=attempt)
        sid=data.get('id');url=data.get('url')
        if not good_id(sid,'cs_'+c['mode']+'_') or not checkout_url(url):raise err('Invalid checkout response.',502)
        with accounts.db() as conn:
            ensure(conn);conn.execute('UPDATE subscription_checkout SET session_id=?,url=? WHERE user_id=? AND attempt=?',(sid,url,uid,attempt))
        return {'url':url,'mode':c['mode']}

async def sync(uid,c,subscription_id=None):
    with accounts.db() as conn:
        ensure(conn);row=conn.execute('SELECT * FROM subscription_checkout WHERE user_id=? AND mode=?',(uid,c['mode'])).fetchone();existing=conn.execute('SELECT * FROM subscription_entitlements WHERE user_id=? AND mode=?',(uid,c['mode'])).fetchone()
    if not row or not row['session_id']:return status(uid)
    session=await api(c,'GET','/checkout/sessions/'+row['session_id'])
    sid=session.get('subscription');customer=session.get('customer')
    if session.get('id')!=row['session_id'] or session.get('mode')!='subscription' or session.get('client_reference_id')!=uid or (session.get('metadata') or {}).get('attempt')!=row['attempt']:raise err('Subscription checkout identity mismatch.')
    if session.get('status')!='complete' or not good_id(sid,'sub_') or not good_id(customer,'cus_'):return status(uid)
    if subscription_id and subscription_id!=sid:raise err('Subscription event does not match the stored checkout.')
    data=await api(c,'GET','/subscriptions/'+sid);metadata=data.get('metadata') or {};items=data.get('items') or {};line=items.get('data') or []
    if data.get('id')!=sid or data.get('customer')!=customer or metadata.get('account_id')!=uid or metadata.get('attempt')!=row['attempt'] or items.get('has_more') is not False:raise err('Subscription identity/line-item verification failed.')
    if len(line)!=1 or (line[0].get('price') or {}).get('id')!=c['price'] or line[0].get('quantity')!=1:state='price_mismatch';end=0
    else:
        state=data.get('status');end=line[0].get('current_period_end',data.get('current_period_end'))
        if state not in ('active','trialing','past_due','unpaid','canceled','incomplete','incomplete_expired','paused') or isinstance(end,bool) or not isinstance(end,int):raise err('Invalid subscription status/period.',502)
        # Only active paid service grants access; trialing and delinquent do not.
        if data.get('pause_collection') is not None:state='paused'
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE');conn.execute('INSERT INTO subscription_entitlements VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,subscription_id=excluded.subscription_id,customer_id=excluded.customer_id,status=excluded.status,valid_until=excluded.valid_until,verified_at=excluded.verified_at,price_id=excluded.price_id',(uid,c['mode'],sid,customer,state,end,int(time.time()),c['price']))
    return status(uid)

def verify_event(raw,header,c,now=None):
    try:
        if not header or len(header)>4096 or len(raw)>262144:raise ValueError()
        parts=[x.split('=',1) for x in header.split(',')];ts=[v for k,v in parts if k=='t'];sigs=[v for k,v in parts if k=='v1'];t=int(ts[0])
        if len(ts)!=1 or abs((time.time() if now is None else now)-t)>300:raise ValueError()
        expected=hmac.new(c['secret'].encode(),str(t).encode()+b'.'+raw,hashlib.sha256).hexdigest()
        if not any(hmac.compare_digest(expected,s) for s in sigs):raise ValueError()
        e=json.loads(raw)
        if not good_id(e.get('id'),'evt_') or e.get('livemode') is not c['live'] or not isinstance(e.get('type'),str):raise ValueError()
        return e
    except (ValueError,TypeError,KeyError,IndexError,AttributeError):raise err('Invalid signed billing event.',400) from None

async def event(raw,header):
    c=settings();e=verify_event(raw,header,c);digest=hashlib.sha256(raw).hexdigest()
    async with _lock:
        with accounts.db() as conn:
            ensure(conn);prior=conn.execute('SELECT * FROM subscription_events WHERE id=?',(e['id'],)).fetchone()
            if prior:
                if prior['body_hash']!=digest:raise err('Conflicting billing event ID.')
                return {'accepted':True,'duplicate':True}
        obj=(e.get('data') or {}).get('object') or {};kind=e['type'];uid=None;sub=None
        if kind.startswith('checkout.session.') and good_id(obj.get('id'),'cs_'+c['mode']+'_'):
            with accounts.db() as conn:
                ensure(conn);r=conn.execute('SELECT user_id FROM subscription_checkout WHERE session_id=? AND mode=?',(obj['id'],c['mode'])).fetchone();uid=r['user_id'] if r else None
        elif kind.startswith('customer.subscription.') and good_id(obj.get('id'),'sub_'):
            sub=obj['id'];meta=obj.get('metadata') or {}
            with accounts.db() as conn:
                ensure(conn);r=conn.execute('SELECT user_id FROM subscription_entitlements WHERE subscription_id=? AND mode=?',(sub,c['mode'])).fetchone()
                if not r:r=conn.execute('SELECT user_id FROM subscription_checkout WHERE user_id=? AND attempt=? AND mode=?',(meta.get('account_id'),meta.get('attempt'),c['mode'])).fetchone()
                uid=r['user_id'] if r else None
        if uid:await sync(uid,c,sub)
        with accounts.db() as conn:
            ensure(conn);conn.execute('INSERT INTO subscription_events VALUES(?,?,?,?)',(e['id'],digest,int(time.time()),c['mode']))
        return {'accepted':True,'matched':bool(uid)}

@router.get('/account/subscriptions')
def account_status(request:Request):return status(account(request))
@router.post('/account/subscriptions/checkout')
async def account_checkout(request:Request):return await checkout(account(request))
@router.post('/account/subscriptions/reconcile')
async def account_sync(request:Request):
    uid=account(request);c=settings()
    async with _lock:return await sync(uid,c)
@router.post('/billing/subscription-webhook')
async def webhook(request:Request):return await event(await request.body(),request.headers.get('stripe-signature',''))


async def reconcile_due():
    if not configured():return False
    c=settings()
    async with _lock:
        with accounts.db() as conn:
            ensure(conn)
            now=int(time.time())
            row=conn.execute("SELECT e.user_id FROM subscription_entitlements e LEFT JOIN subscription_retry r ON r.user_id=e.user_id WHERE e.mode=? AND e.status NOT IN ('canceled','incomplete_expired') AND e.verified_at<? AND COALESCE(r.next_at,0)<=? ORDER BY e.verified_at LIMIT 1",(c['mode'],now-21600,now)).fetchone()
            if row:conn.execute('INSERT INTO subscription_retry VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET next_at=excluded.next_at',(row['user_id'],now+900))
        if not row:return False
        await sync(row['user_id'],c)
        return True

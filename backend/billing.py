"""Optional Stripe sandbox one-time unlock. No live-mode key or charge is accepted."""
import os, secrets, time
from urllib.parse import urlparse
import httpx
from accounts import db, owner
from errors import ServiceError

BASE='https://api.stripe.com/v1'
def configured():
    return os.getenv('BILLING_MODE')=='test' and os.getenv('STRIPE_TEST_SECRET_KEY','').startswith('sk_test_') and os.getenv('STRIPE_TEST_PRICE_ID','').startswith('price_')

def setup():
    if not configured():raise ServiceError('billing_disabled','Sandbox billing is not configured. No real payments are enabled.',http_status=503)
    return os.environ['STRIPE_TEST_SECRET_KEY'],os.environ['STRIPE_TEST_PRICE_ID']

def ensure_table(conn):
    conn.execute('CREATE TABLE IF NOT EXISTS billing_attempts (user_id TEXT PRIMARY KEY, attempt TEXT NOT NULL, session_id TEXT, checkout_url TEXT, created INTEGER NOT NULL, status TEXT NOT NULL)')

async def stripe_request(method,path,*,form=None,idempotency=None):
    key,_=setup();headers={'Authorization':'Bearer '+key}
    if idempotency:headers['Idempotency-Key']=idempotency
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            r=await client.request(method,BASE+path,headers=headers,data=form)
            r.raise_for_status();value=r.json()
    except (httpx.HTTPError,ValueError):raise ServiceError('billing_provider_error','Sandbox payment service is unavailable.',http_status=502)
    if not isinstance(value,dict) or value.get('livemode') is not False:raise ServiceError('billing_mode_invalid','Non-test provider response was blocked.',http_status=502)
    return value

def pending(ident):
    with db() as conn:
        ensure_table(conn);r=conn.execute('SELECT * FROM billing_attempts WHERE user_id=?',(ident,)).fetchone();return dict(r) if r else None

async def start_checkout(origin):
    _,price=setup();ident=owner.get()
    if ident=='local':raise ServiceError('account_required','Sign in first.',http_status=401)
    # Attempt is durable before the provider call, so retries reuse its idempotency key.
    with db() as conn:
        ensure_table(conn);conn.execute('BEGIN IMMEDIATE')
        user=conn.execute('SELECT plan FROM users WHERE id=?',(ident,)).fetchone()
        if not user or user['plan']=='pro':raise ServiceError('already_unlocked','This account is already unlocked.',http_status=409)
        row=conn.execute('SELECT * FROM billing_attempts WHERE user_id=?',(ident,)).fetchone()
        if row and row['status']=='pending' and time.time()-row['created']<82800:
            attempt=row['attempt'];session_id=row['session_id'];checkout_url=row['checkout_url']
        else:
            attempt=secrets.token_hex(24);session_id=None;checkout_url=None
            conn.execute('INSERT INTO billing_attempts VALUES(?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET attempt=excluded.attempt,session_id=NULL,checkout_url=NULL,created=excluded.created,status=excluded.status',(ident,attempt,None,None,int(time.time()),'pending'))
    if session_id and checkout_url:return {'url':checkout_url,'test_mode':True}
    data=await stripe_request('POST','/checkout/sessions',form={'mode':'payment','line_items[0][price]':price,'line_items[0][quantity]':'1','success_url':origin+'/?billing=test-return','cancel_url':origin+'/?billing=test-cancel','client_reference_id':ident,'metadata[attempt]':attempt},idempotency=attempt)
    session_id=data.get('id','');url=data.get('url','');parsed=urlparse(url)
    if not session_id.startswith('cs_test_') or parsed.scheme!='https' or parsed.hostname!='checkout.stripe.com' or parsed.username or parsed.password:raise ServiceError('billing_mode_invalid','Invalid test checkout response.',http_status=502)
    with db() as conn:
        ensure_table(conn);conn.execute('UPDATE billing_attempts SET session_id=?,checkout_url=? WHERE user_id=? AND attempt=?',(session_id,url,ident,attempt))
    return {'url':url,'test_mode':True}

async def reconcile():
    setup();ident=owner.get();row=pending(ident)
    if not row or not row['session_id']:return {'status':'not_started','test_mode':True}
    sid=row['session_id']
    if not sid.startswith('cs_test_') or not sid.replace('_','').isalnum():raise ServiceError('billing_mode_invalid','Invalid sandbox session.',http_status=409)
    data=await stripe_request('GET','/checkout/sessions/'+sid)
    if data.get('id')!=sid or data.get('client_reference_id')!=ident or (data.get('metadata') or {}).get('attempt')!=row['attempt'] or data.get('mode')!='payment':raise ServiceError('billing_mismatch','Checkout could not be matched to this account.',http_status=409)
    paid=data.get('status')=='complete' and data.get('payment_status')=='paid'
    status='paid' if paid else 'expired' if data.get('status')=='expired' else 'pending'
    with db() as conn:
        ensure_table(conn);conn.execute('BEGIN IMMEDIATE')
        updated=conn.execute('UPDATE billing_attempts SET status=? WHERE user_id=? AND session_id=? AND attempt=?',(status,ident,sid,row['attempt'])).rowcount
        if paid and updated:conn.execute("UPDATE users SET plan='pro' WHERE id=?",(ident,))
    return {'status':status,'test_mode':True,'note':'Sandbox only. No real money was charged.'}

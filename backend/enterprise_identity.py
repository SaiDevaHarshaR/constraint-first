"""Opt-in OIDC authorization-code SSO. Subjects are linked by an operator, never by email.

Only an explicitly configured, trusted issuer and RS256 JWKS are accepted. SAML
organizations can use their established SAML-to-OIDC identity broker. This app
is not a SAML service provider and does not parse SAML assertions.
"""
import base64
import hashlib
import hmac
import os
import secrets
import time
from urllib.parse import urlencode, urlsplit
import httpx
import jwt
from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
import accounts
from errors import ServiceError

router=APIRouter()
COOKIE='constraint_oidc_state'
TTL=600

def failure(message='Enterprise sign-in could not be verified.', status=403):
    return ServiceError('oidc_error',message,http_status=status)

def https_url(value, *, origin=False):
    p=urlsplit(value)
    if p.scheme!='https' or not p.hostname or p.username or p.password or p.fragment or p.query or (origin and p.path not in ('','/')):
        raise ValueError('SSO endpoints must be explicit HTTPS URLs without credentials, query strings or fragments.')
    return value.rstrip('/') if origin else value

def settings():
    if os.getenv('OIDC_ENABLED')!='1':return None
    c={k:os.getenv('OIDC_'+k,'').strip() for k in ('ISSUER','CLIENT_ID','CLIENT_SECRET','AUTHORIZATION_URL','TOKEN_URL','JWKS_URL','ORIGIN')}
    if not all(c.values()) or not accounts.enabled():raise failure('OIDC requires multi-account mode and complete operator configuration.',503)
    try:
        for k in ('ISSUER','AUTHORIZATION_URL','TOKEN_URL','JWKS_URL'):https_url(c[k])
        c['ORIGIN']=https_url(c['ORIGIN'],origin=True)
    except ValueError as e:raise failure(str(e),503)
    c['REDIRECT_URI']=c['ORIGIN']+'/auth/oidc/callback'
    return c

def configured():
    try:return settings() is not None
    except ServiceError:return False

def ensure(conn):
    conn.execute('CREATE TABLE IF NOT EXISTS oidc_links(issuer TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(issuer,subject), UNIQUE(issuer,user_id))')
    conn.execute('CREATE TABLE IF NOT EXISTS oidc_states(state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL)')
    conn.execute('CREATE TABLE IF NOT EXISTS oidc_sessions(hash TEXT PRIMARY KEY, issuer TEXT NOT NULL, user_id TEXT NOT NULL, expires INTEGER NOT NULL)')
    conn.execute('CREATE TABLE IF NOT EXISTS oidc_audit(id TEXT PRIMARY KEY, issuer TEXT NOT NULL, user_id TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL)')
    conn.execute("CREATE TRIGGER IF NOT EXISTS oidc_audit_update BEFORE UPDATE ON oidc_audit BEGIN SELECT RAISE(ABORT,'immutable identity audit'); END")
    conn.execute("CREATE TRIGGER IF NOT EXISTS oidc_audit_delete BEFORE DELETE ON oidc_audit BEGIN SELECT RAISE(ABORT,'immutable identity audit'); END")

def audit(conn,issuer,uid,event):
    conn.execute('INSERT INTO oidc_audit VALUES(?,?,?,?,?)',(secrets.token_hex(16),issuer,uid,event,int(time.time())))

def link_subject(issuer,subject,username):
    if not subject or len(subject)>255:raise ValueError('Invalid subject.')
    https_url(issuer)
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE')
        row=conn.execute('SELECT id FROM users WHERE username=?',(accounts.username(username),)).fetchone()
        if not row:raise ValueError('Provision an invited account before linking its IdP subject.')
        conn.execute('INSERT INTO oidc_links VALUES(?,?,?)',(issuer,subject,row['id']))
        audit(conn,issuer,row['id'],'linked')

def unlink_subject(issuer,subject):
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE')
        row=conn.execute('SELECT user_id FROM oidc_links WHERE issuer=? AND subject=?',(issuer,subject)).fetchone()
        if not row:return False
        conn.execute('DELETE FROM oidc_links WHERE issuer=? AND subject=?',(issuer,subject))
        conn.execute('DELETE FROM sessions WHERE user_id=?',(row['user_id'],))
        conn.execute('DELETE FROM oidc_sessions WHERE user_id=?',(row['user_id'],))
        audit(conn,issuer,row['user_id'],'unlinked_sessions_revoked')
        return True

def start(c):
    state,nonce,browser,verifier=(secrets.token_urlsafe(32) for _ in range(4))
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE')
        conn.execute('DELETE FROM oidc_states WHERE expires<=?',(int(time.time()),))
        if conn.execute('SELECT COUNT(*) FROM oidc_states').fetchone()[0]>=1000:raise failure('Too many pending sign-ins.',429)
        conn.execute('INSERT INTO oidc_states VALUES(?,?,?,?,?)',(accounts.digest(state),accounts.digest(browser),nonce,verifier,int(time.time())+TTL))
    query=urlencode({'response_type':'code','client_id':c['CLIENT_ID'],'redirect_uri':c['REDIRECT_URI'],'scope':'openid','state':state,'nonce':nonce,'code_challenge':challenge,'code_challenge_method':'S256'})
    return c['AUTHORIZATION_URL']+'?'+query,browser

def consume(state,browser):
    if not state or not browser or len(state)>128 or len(browser)>128:raise failure()
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE')
        row=conn.execute('SELECT * FROM oidc_states WHERE state_hash=?',(accounts.digest(state),)).fetchone()
        if not row or row['expires']<=time.time() or not hmac.compare_digest(row['browser_hash'],accounts.digest(browser)):raise failure()
        conn.execute('DELETE FROM oidc_states WHERE state_hash=?',(accounts.digest(state),))
        return dict(row)

def validate_id_token(token,jwks,c,nonce):
    try:
        if not isinstance(token,str) or len(token)>24000:raise ValueError()
        header=jwt.get_unverified_header(token)
        if header.get('alg')!='RS256' or not isinstance(header.get('kid'),str) or header.get('crit'):raise ValueError()
        keys=[k for k in jwks['keys'] if k.get('kid')==header['kid'] and k.get('kty')=='RSA' and k.get('use','sig')=='sig' and k.get('alg','RS256')=='RS256']
        if len(keys)!=1:raise ValueError()
        key=jwt.PyJWK.from_dict(keys[0],algorithm='RS256').key
        if key.key_size<2048:raise ValueError()
        claims=jwt.decode(token,key,algorithms=['RS256'],issuer=c['ISSUER'],audience=c['CLIENT_ID'],options={'require':['exp','iat','iss','sub','aud','nonce']},leeway=30)
        if claims['aud'] not in (c['CLIENT_ID'],[c['CLIENT_ID']]) or claims.get('azp',c['CLIENT_ID'])!=c['CLIENT_ID']:raise ValueError()
        if not isinstance(claims['nonce'],str) or not hmac.compare_digest(claims['nonce'],nonce):raise ValueError()
        if not isinstance(claims['sub'],str) or not 1<=len(claims['sub'])<=255 or time.time()-claims['iat']>TTL+30:raise ValueError()
        return claims['sub']
    except (jwt.PyJWTError,ValueError,TypeError,KeyError,AttributeError,OverflowError):raise failure() from None

async def exchange(c,code,record):
    try:
        async with httpx.AsyncClient(timeout=15,follow_redirects=False) as client:
            response=await client.post(c['TOKEN_URL'],auth=(c['CLIENT_ID'],c['CLIENT_SECRET']),data={'grant_type':'authorization_code','code':code,'redirect_uri':c['REDIRECT_URI'],'code_verifier':record['verifier']})
            response.raise_for_status()
            if len(response.content)>100000:raise ValueError()
            token=response.json()['id_token']
            keys=await client.get(c['JWKS_URL']);keys.raise_for_status()
            if len(keys.content)>100000:raise ValueError()
            return validate_id_token(token,keys.json(),c,record['nonce'])
    except (httpx.HTTPError,ValueError,KeyError,TypeError):raise failure('The identity provider could not be verified.',502) from None

def new_session(c,subject):
    with accounts.db() as conn:
        ensure(conn);conn.execute('BEGIN IMMEDIATE')
        row=conn.execute('SELECT u.id FROM oidc_links l JOIN users u ON u.id=l.user_id WHERE l.issuer=? AND l.subject=?',(c['ISSUER'],subject)).fetchone()
        if not row:raise failure('Your organization has not provisioned this identity.')
        token=secrets.token_urlsafe(32)
        conn.execute('DELETE FROM sessions WHERE expires<=?',(int(time.time()),))
        conn.execute('INSERT INTO sessions VALUES(?,?,?)',(accounts.digest(token),row['id'],int(time.time())+accounts.SESSION_SECONDS))
        conn.execute('DELETE FROM oidc_sessions WHERE expires<=?',(int(time.time()),))
        conn.execute('INSERT INTO oidc_sessions VALUES(?,?,?,?)',(accounts.digest(token),c['ISSUER'],row['id'],int(time.time())+accounts.SESSION_SECONDS))
        audit(conn,c['ISSUER'],row['id'],'signed_in')
        return token

@router.get('/auth/oidc/start',include_in_schema=False)
def start_route():
    c=settings()
    if c is None:raise failure('Enterprise sign-in is disabled.',404)
    url,browser=start(c)
    res=RedirectResponse(url,status_code=303);res.set_cookie(COOKIE,browser,max_age=TTL,httponly=True,secure=True,samesite='lax',path='/auth/oidc/callback');return res

@router.get('/auth/oidc/callback',include_in_schema=False)
async def callback(request:Request,state:str='',code:str='',error:str=''):
    c=settings()
    if c is None:raise failure('Enterprise sign-in is disabled.',404)
    if error or not code or len(code)>4096:raise failure()
    record=consume(state,request.cookies.get(COOKIE));subject=await exchange(c,code,record);token=new_session(c,subject)
    res=RedirectResponse('/',status_code=303)
    res.delete_cookie(COOKIE,path='/auth/oidc/callback',secure=True,httponly=True,samesite='lax')
    res.set_cookie(accounts.COOKIE,token,max_age=accounts.SESSION_SECONDS,httponly=True,secure=True,samesite='strict',path='/');return res

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser(description='Operator provisioning. Exact issuer + subject, never email matching.')
    p.add_argument('action',choices=['link','unlink']);p.add_argument('issuer');p.add_argument('subject');p.add_argument('--username')
    a=p.parse_args()
    if a.action=='link':
        if not a.username:p.error('--username is required for link')
        link_subject(a.issuer,a.subject,a.username)
    else:unlink_subject(a.issuer,a.subject)
    print('Identity mapping updated.')

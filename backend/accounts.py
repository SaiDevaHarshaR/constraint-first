"""Invite-only accounts, opaque sessions, and bounded per-account storage."""
import os, re, secrets, hashlib, hmac, sqlite3, time, json
from contextvars import ContextVar
from contextlib import contextmanager
from release_security import storage_dir
from errors import ServiceError
from pydantic import BaseModel, Field, ConfigDict

owner = ContextVar('workspace_owner', default='local')
COOKIE = 'constraint_session'
SESSION_SECONDS = 86400 * 7

def enabled(): return os.getenv('ACCOUNT_MODE') == 'multi'
def digest(value): return hashlib.sha256(value.encode()).hexdigest()
def password_hash(password, salt): return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1, dklen=32).hex()

@contextmanager
def db():
    conn = sqlite3.connect(storage_dir()/'accounts.sqlite3',timeout=10)
    conn.row_factory=sqlite3.Row
    try:
        conn.executescript('''CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL, plan TEXT NOT NULL DEFAULT 'free');
        CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS workspaces(user_id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS history(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,created INTEGER NOT NULL,body TEXT NOT NULL);''')
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback(); raise
    finally: conn.close()

class Credentials(BaseModel):
    model_config=ConfigDict(extra='forbid')
    username:str=Field(min_length=3,max_length=40)
    password:str=Field(min_length=12,max_length=128)

class Registration(Credentials):
    invite:str=Field(min_length=20,max_length=128)

def username(value):
    value=value.lower().strip()
    if not re.fullmatch(r'[a-z0-9][a-z0-9_.-]{2,39}',value): raise ServiceError('username_invalid','Use 3-40 letters, digits, dots, dashes or underscores.',http_status=400)
    return value

def register(req):
    name=username(req.username); salt=secrets.token_hex(16); hashed=password_hash(req.password,salt); ident=secrets.token_hex(16)
    with db() as conn:
        conn.execute('BEGIN IMMEDIATE')
        inv=conn.execute('SELECT expires FROM invites WHERE hash=?',(digest(req.invite),)).fetchone()
        if not inv or inv['expires']<time.time(): raise ServiceError('invite_invalid','Invitation is invalid or expired.',http_status=400)
        try: conn.execute('INSERT INTO users(id,username,salt,password) VALUES(?,?,?,?)',(ident,name,salt,hashed))
        except sqlite3.IntegrityError: raise ServiceError('registration_failed','Choose another username.',http_status=409)
        conn.execute('DELETE FROM invites WHERE hash=?',(digest(req.invite),))
    return ident

def login(req):
    name=username(req.username)
    with db() as conn: row=conn.execute('SELECT * FROM users WHERE username=?',(name,)).fetchone()
    salt=row['salt'] if row else '0'*32
    hashed=password_hash(req.password,salt)
    if not row or not hmac.compare_digest(hashed,row['password']): raise ServiceError('login_invalid','Invalid username or password.',http_status=401)
    token=secrets.token_urlsafe(32)
    with db() as conn:
        conn.execute('DELETE FROM sessions WHERE expires<?',(int(time.time()),))
        conn.execute('INSERT INTO sessions VALUES(?,?,?)',(digest(token),row['id'],int(time.time())+SESSION_SECONDS))
    return token

def user_for(token):
    if not token or len(token)>128:return None
    with db() as conn:
        row=conn.execute('SELECT u.id,u.username,u.plan FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?',(digest(token),int(time.time()))).fetchone()
        if not row:return None
        if os.getenv('OIDC_ONLY')=='1':
            from enterprise_identity import ensure, configured
            if not configured():return None
            ensure(conn)
            if not conn.execute('SELECT 1 FROM oidc_sessions WHERE hash=? AND issuer=? AND user_id=? AND expires>?',(digest(token),os.getenv('OIDC_ISSUER','').strip(),row['id'],int(time.time()))).fetchone():return None
        result=dict(row)
        from subscriptions import effective_plan
        result['plan']=effective_plan(conn,row['id'],row['plan'])
        return result

def logout(token):
    if token:
        with db() as conn: conn.execute('DELETE FROM sessions WHERE hash=?',(digest(token),))

def new_invite():
    token=secrets.token_urlsafe(32)
    with db() as conn:
        conn.execute('DELETE FROM invites WHERE expires<?',(int(time.time()),))
        conn.execute('INSERT INTO invites VALUES(?,?)',(digest(token),int(time.time())+86400))
    return token

def set_plan(name,plan):
    if plan not in ('free','pro'):raise ValueError('Invalid plan')
    with db() as conn:
        if not conn.execute('UPDATE users SET plan=? WHERE username=?',(plan,username(name))).rowcount: raise ValueError('Unknown user')

def workspace(body=None):
    ident=owner.get()
    with db() as conn:
        if body is not None:
            text=json.dumps(body,allow_nan=False)
            if len(text.encode())>6000000: raise ServiceError('workspace_limit','Workspace exceeds the 6 MB private-save limit. Export locally or remove unused cards.',http_status=413)
            conn.execute('INSERT INTO workspaces VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET body=excluded.body',(ident,text))
            return {'saved':True}
        row=conn.execute('SELECT body FROM workspaces WHERE user_id=?',(ident,)).fetchone()
        return {'workspace':json.loads(row['body']) if row else None}

def store_history(result):
    # Keep summary only: no prompts, reference answers or generated responses.
    body={k:result.get(k) for k in ('dataset_id','dataset_name','summary','note')}
    ident=owner.get()
    with db() as conn:
        conn.execute('INSERT INTO history VALUES(?,?,?,?)',(secrets.token_hex(16),ident,int(time.time()),json.dumps(body,allow_nan=False)))
        conn.execute('DELETE FROM history WHERE user_id=? AND id NOT IN (SELECT id FROM history WHERE user_id=? ORDER BY created DESC,rowid DESC LIMIT 50)',(ident,ident))

def history():
    with db() as conn:
        return [{'id':r['id'],'created':r['created'],**json.loads(r['body'])} for r in conn.execute('SELECT * FROM history WHERE user_id=? ORDER BY created DESC,rowid DESC LIMIT 50',(owner.get(),))]

def seed_invite():
    value=os.getenv('BOOTSTRAP_INVITE','')
    if not value:return
    if len(value)<32:raise RuntimeError('BOOTSTRAP_INVITE must have at least 32 characters')
    with db() as conn:
        conn.execute('CREATE TABLE IF NOT EXISTS bootstrap(hash TEXT PRIMARY KEY)')
        conn.execute('BEGIN IMMEDIATE')
        if conn.execute('INSERT OR IGNORE INTO bootstrap VALUES(?)',(digest(value),)).rowcount:
            conn.execute('INSERT OR IGNORE INTO invites VALUES(?,?)',(digest(value),int(time.time())+86400))


def call_cap(ident):
    configured=os.getenv('ACCOUNT_DAILY_CALL_LIMIT')
    if configured is not None:
        try:value=int(configured)
        except ValueError:value=0
        if not 1<=value<=1000:raise ServiceError('invalid_account_call_limit','Set ACCOUNT_DAILY_CALL_LIMIT to 1–1000, or omit it to retain the default account allowance.',http_status=503)
        return value
    with db() as conn:
        row=conn.execute('SELECT plan FROM users WHERE id=?',(ident,)).fetchone()
        from subscriptions import effective_plan
        plan=effective_plan(conn,ident,row['plan']) if row else 'free'
    return 24 if plan=='pro' else 12

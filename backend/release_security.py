"""Single-workspace deployment protection and a persistent UTC daily call cap."""
import os, sqlite3, secrets, base64, time
from contextlib import closing
from pathlib import Path
from datetime import datetime, timezone
from errors import ServiceError


def assert_storage_configuration():
    """An opt-in preflight, not proof that a volume is durable."""
    if os.getenv('CONSTRAINT_REQUIRE_PERSISTENT_STORAGE','0')!='1':return
    raw=os.getenv('CONSTRAINT_STORAGE_DIR','').strip()
    path=Path(raw).expanduser().resolve() if raw else None
    if path is None or any(path==base or base in path.parents for base in (Path('/tmp').resolve(),Path('/var/tmp').resolve(),Path('/dev/shm').resolve())):
        raise RuntimeError('Persistent storage required: set CONSTRAINT_STORAGE_DIR to the mounted, verified durable volume (not a temporary directory).')


def storage_dir():
    path = Path(os.getenv('CONSTRAINT_STORAGE_DIR', str(Path(__file__).parent)))
    path.mkdir(parents=True, exist_ok=True)
    return path


def benchmark_call_limit():
    try:value=int(os.getenv('BENCHMARK_CALL_LIMIT','24'))
    except ValueError:value=0
    if not 1<=value<=240:raise ServiceError('invalid_benchmark_call_limit','Set BENCHMARK_CALL_LIMIT to 1–240.',http_status=503)
    return value


def quota_status():
    from accounts import owner,enabled,call_cap
    ident=owner.get();today=datetime.now(timezone.utc).date().isoformat()
    try:limit=int(os.getenv('DAILY_CALL_LIMIT','40'))
    except ValueError:limit=0
    if not 1<=limit<=1000:raise ServiceError('invalid_call_limit','Set DAILY_CALL_LIMIT to 1–1000.',http_status=503)
    with closing(sqlite3.connect(storage_dir()/'quota.sqlite3',timeout=10)) as db,db:
        db.execute('CREATE TABLE IF NOT EXISTS quota(day TEXT PRIMARY KEY,calls INTEGER NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS user_quota(day TEXT,owner TEXT,calls INTEGER,PRIMARY KEY(day,owner))')
        total=db.execute('SELECT calls FROM quota WHERE day=?',(today,)).fetchone()
        own=db.execute('SELECT calls FROM user_quota WHERE day=? AND owner=?',(today,ident)).fetchone()
        used=total[0] if total else 0;own_used=own[0] if own else 0
        if ident.startswith('guest:'):
            from guest_access import NETWORK_DAILY_CALLS,GLOBAL_DAILY_CALLS
            guest_used=db.execute("SELECT COALESCE(SUM(calls),0) FROM user_quota WHERE day=? AND owner LIKE 'guest:%'",(today,)).fetchone()[0]
            account_cap=NETWORK_DAILY_CALLS;remaining=min(limit-used,account_cap-own_used,GLOBAL_DAILY_CALLS-guest_used)
        elif enabled() and ident!='local':
            account_cap=call_cap(ident);remaining=min(limit-used,account_cap-own_used)
        else:account_cap=limit;own_used=used;remaining=limit-used
    return {'day_utc':today,'account_daily_limit':account_cap,'account_calls_used':own_used,'workspace_daily_limit':limit,
            'remaining_calls':max(0,remaining),'benchmark_max_calls':benchmark_call_limit(),
            'note':'Preflight snapshot. Every attempted call still reserves quota atomically; provider availability and external limits may be lower. No paid fallback.'}


def assert_run_capacity(planned_calls):
    remaining=quota_status()
    if planned_calls>remaining['remaining_calls']:
        raise ServiceError('run_quota_insufficient',f"This run needs up to {planned_calls} calls, but only {remaining['remaining_calls']} remain in the configured account/workspace allowance.",
                           'Use fewer calls or wait for the next UTC day. An operator can deliberately configure bounded account/job limits; no calls have started.',http_status=429)
    return remaining


def reserve_call():
    try: limit = int(os.getenv('DAILY_CALL_LIMIT', '40'))
    except ValueError: limit=0
    if limit < 1 or limit > 1000:
        raise ServiceError('invalid_call_limit', 'Set DAILY_CALL_LIMIT to 1–1000.', http_status=503)
    today = datetime.now(timezone.utc).date().isoformat()
    with closing(sqlite3.connect(storage_dir() / 'quota.sqlite3', timeout=10)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS quota(day TEXT PRIMARY KEY, calls INTEGER NOT NULL)')
        db.execute('BEGIN IMMEDIATE')
        count = db.execute('SELECT calls FROM quota WHERE day=?', (today,)).fetchone()
        if count and count[0] >= limit:
            raise ServiceError('daily_quota', 'Workspace daily inference limit reached.', 'Retry after the next UTC day. No paid fallback.', http_status=429)
        from accounts import owner, enabled, call_cap
        ident=owner.get()
        if ident.startswith('guest:'):
            from guest_access import NETWORK_DAILY_CALLS,GLOBAL_DAILY_CALLS
            db.execute('CREATE TABLE IF NOT EXISTS user_quota (day TEXT, owner TEXT, calls INTEGER, PRIMARY KEY(day,owner))')
            all_guests=db.execute("SELECT COALESCE(SUM(calls),0) FROM user_quota WHERE day=? AND owner LIKE 'guest:%'",(today,)).fetchone()[0]
            own_guest=db.execute('SELECT calls FROM user_quota WHERE day=? AND owner=?',(today,ident)).fetchone()
            if all_guests>=GLOBAL_DAILY_CALLS or own_guest and own_guest[0]>=NETWORK_DAILY_CALLS:
                raise ServiceError('guest_quota','The daily free guest trial allowance is used up.',
                                   'Try after the next UTC day or sign in with your own account. A shared proxy/network may share this limit.',http_status=429)
            db.execute('INSERT INTO user_quota VALUES(?,?,1) ON CONFLICT(day,owner) DO UPDATE SET calls=calls+1',(today,ident))
        elif enabled() and ident!='local':
            db.execute('CREATE TABLE IF NOT EXISTS user_quota (day TEXT, owner TEXT, calls INTEGER, PRIMARY KEY(day,owner))')
            count_user=db.execute('SELECT calls FROM user_quota WHERE day=? AND owner=?',(today,ident)).fetchone()
            cap=min(limit,call_cap(ident))
            if count_user and count_user[0]>=cap:raise ServiceError('daily_quota','Account daily inference limit reached.',http_status=429)
            db.execute('INSERT INTO user_quota VALUES(?,?,1) ON CONFLICT(day,owner) DO UPDATE SET calls=calls+1',(today,ident))
        db.execute('INSERT INTO quota VALUES(?, 1) ON CONFLICT(day) DO UPDATE SET calls=calls+1', (today,))


def authorized(value):
    user = os.getenv('WORKSPACE_USERNAME', 'owner')
    password = os.getenv('WORKSPACE_PASSWORD', '')
    try:
        scheme, raw = value.split(' ', 1)
        if scheme.lower() != 'basic': return False
        u, p = base64.b64decode(raw, validate=True).decode('utf-8').split(':', 1)
        return secrets.compare_digest(u.encode(), user.encode()) & secrets.compare_digest(p.encode(), password.encode()) & bool(password)
    except (ValueError, UnicodeError):
        return False

"""Single-workspace deployment protection and a persistent UTC daily call cap."""
import os, sqlite3, secrets, base64, time
from contextlib import closing
from pathlib import Path
from datetime import datetime, timezone
from errors import ServiceError


def storage_dir():
    path = Path(os.getenv('CONSTRAINT_STORAGE_DIR', str(Path(__file__).parent)))
    path.mkdir(parents=True, exist_ok=True)
    return path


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

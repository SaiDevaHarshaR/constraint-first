"""Optional anonymous inference identity, bounded independently of accounts."""
import hashlib
import hmac
import os
import secrets
import sqlite3
from contextlib import closing
from release_security import storage_dir
from datetime import datetime,timezone
from errors import ServiceError

NETWORK_DAILY_CALLS=3
GLOBAL_DAILY_CALLS=10


def enabled():
    return os.getenv('GUEST_LIVE_ENABLED')=='1' and bool(os.getenv('OPENROUTER_API_KEY','').strip())


def limits():
    return {'max_models':2,'max_tokens':512,'max_prompt_chars':1500,
            'per_network_daily_calls':NETWORK_DAILY_CALLS,'global_daily_calls':GLOBAL_DAILY_CALLS}


def identity(client_host):
    # Do not trust client-controlled X-Forwarded-For or session values. Behind a
    # shared proxy this intentionally groups guests, rather than bypassing caps.
    with closing(sqlite3.connect(storage_dir()/'quota.sqlite3',timeout=10)) as db,db:
        db.execute('CREATE TABLE IF NOT EXISTS guest_settings(name TEXT PRIMARY KEY,value TEXT NOT NULL)')
        db.execute('INSERT OR IGNORE INTO guest_settings VALUES(?,?)',('salt',secrets.token_hex(32)))
        secret=db.execute('SELECT value FROM guest_settings WHERE name=?',('salt',)).fetchone()[0]
    digest=hmac.new(bytes.fromhex(secret),str(client_host or 'unknown-network').encode(),hashlib.sha256).hexdigest()
    return 'guest:'+digest


def assert_remaining(ident):
    today=datetime.now(timezone.utc).date().isoformat()
    with closing(sqlite3.connect(storage_dir()/'quota.sqlite3',timeout=10)) as db,db:
        db.execute('CREATE TABLE IF NOT EXISTS user_quota (day TEXT,owner TEXT,calls INTEGER,PRIMARY KEY(day,owner))')
        total=db.execute("SELECT COALESCE(SUM(calls),0) FROM user_quota WHERE day=? AND owner LIKE 'guest:%'",(today,)).fetchone()[0]
        own=db.execute('SELECT calls FROM user_quota WHERE day=? AND owner=?',(today,ident)).fetchone()
    if total>=GLOBAL_DAILY_CALLS or own and own[0]>=NETWORK_DAILY_CALLS:
        raise ServiceError('guest_quota','The daily free guest trial allowance is used up.',
                           'Try after the next UTC day or sign in. Visitors sharing a proxy/network may share this limit.',http_status=429)

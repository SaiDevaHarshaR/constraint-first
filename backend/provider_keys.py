"""Optional per-account encrypted OpenRouter keys and observed-spend accounting.

Fernet uses an operator-provided secret. Raw keys never appear in API responses,
workspace exports, audit records, or logs. This is not a provider billing ledger.
"""
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from accounts import owner
from errors import ServiceError
from release_security import storage_dir


@contextmanager
def connect():
    db = sqlite3.connect(storage_dir() / 'provider_keys.sqlite3', timeout=10)
    db.row_factory = sqlite3.Row
    try:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS provider_keys(owner TEXT PRIMARY KEY,ciphertext TEXT NOT NULL,last_four TEXT NOT NULL,updated_at TEXT NOT NULL,monthly_alert_usd REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS observed_spend(id TEXT PRIMARY KEY,owner TEXT NOT NULL,created_at TEXT NOT NULL,model TEXT NOT NULL,cost REAL,input_tokens INTEGER,output_tokens INTEGER);
        ''')
        yield db
        db.commit()
    except BaseException:
        db.rollback(); raise
    finally:
        db.close()


def cipher():
    secret = os.getenv('PROVIDER_KEY_ENCRYPTION_KEY', '').strip()
    if not secret:
        raise ServiceError('key_storage_disabled', 'Encrypted key storage is not configured on this server.',
                           'The operator must set PROVIDER_KEY_ENCRYPTION_KEY before users can save personal keys.', http_status=503)
    try:
        from cryptography.fernet import Fernet
        return Fernet(secret.encode())
    except (ValueError, ImportError):
        raise ServiceError('key_storage_unavailable', 'The server encryption configuration is invalid.', http_status=503)


def storage_available():
    try:
        cipher(); return True
    except ServiceError:
        return False


def status():
    with connect() as db:
        row = db.execute('SELECT last_four,updated_at,monthly_alert_usd FROM provider_keys WHERE owner=?', (owner.get(),)).fetchone()
    return {'provider': 'openrouter', 'configured': bool(row), 'storage_available': storage_available(),
            'last_four': row['last_four'] if row else None, 'updated_at': row['updated_at'] if row else None,
            'monthly_alert_usd': row['monthly_alert_usd'] if row else None, 'free_only': True,
            'server_key_configured': bool(os.getenv('OPENROUTER_API_KEY', '').strip()),
            'note': 'Personal keys keep the same free-only models and call caps. Alerts cover costs reported to this app, not charges in other apps. Revocation at the provider is separate from deleting this saved copy.'}


def save(key, threshold):
    encrypted = cipher().encrypt(key.encode()).decode()
    with connect() as db:
        db.execute('INSERT INTO provider_keys VALUES(?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET ciphertext=excluded.ciphertext,last_four=excluded.last_four,updated_at=excluded.updated_at,monthly_alert_usd=excluded.monthly_alert_usd',
                   (owner.get(), encrypted, key[-4:], datetime.now(timezone.utc).isoformat(), threshold))
    return status()


def remove():
    with connect() as db:
        db.execute('DELETE FROM provider_keys WHERE owner=?', (owner.get(),))
    return {'removed': True}


def key_for_request():
    with connect() as db:
        row = db.execute('SELECT ciphertext FROM provider_keys WHERE owner=?', (owner.get(),)).fetchone()
    if row:
        try:
            return cipher().decrypt(row['ciphertext'].encode()).decode()
        except ServiceError:
            raise
        except Exception:
            raise ServiceError('key_decryption_failed', 'The saved provider key could not be decrypted.',
                               'Restore the original server encryption key or replace your saved key.', http_status=503)
    return os.getenv('OPENROUTER_API_KEY', '').strip()


def configured():
    # Health checks disclose configured state, never decrypted material.
    with connect() as db:
        row = db.execute('SELECT 1 FROM provider_keys WHERE owner=?', (owner.get(),)).fetchone()
    return bool(row or os.getenv('OPENROUTER_API_KEY', '').strip())


def record_usage(model, usage):
    with connect() as db:
        db.execute('INSERT INTO observed_spend VALUES(?,?,?,?,?,?,?)',
                   (uuid.uuid4().hex, owner.get(), datetime.now(timezone.utc).isoformat(), model,
                    usage.get('cost'), usage.get('input_tokens'), usage.get('output_tokens')))


def spending():
    month = datetime.now(timezone.utc).strftime('%Y-%m')
    with connect() as db:
        row = db.execute('SELECT COUNT(*) AS calls,COALESCE(SUM(cost),0) AS total,SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknown FROM observed_spend WHERE owner=? AND created_at LIKE ?', (owner.get(), month+'%')).fetchone()
        key = db.execute('SELECT monthly_alert_usd FROM provider_keys WHERE owner=?', (owner.get(),)).fetchone()
        breakdown = [dict(r) for r in db.execute('SELECT model,COUNT(*) AS calls,COALESCE(SUM(cost),0) AS known_cost_usd,SUM(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS missing_cost_calls FROM observed_spend WHERE owner=? AND created_at LIKE ? GROUP BY model', (owner.get(), month+'%'))]
    threshold = key['monthly_alert_usd'] if key else None
    total = row['total']
    return {'month_utc': month, 'known_cost_usd': total, 'calls': row['calls'], 'missing_cost_calls': row['unknown'] or 0,
            'monthly_alert_usd': threshold, 'alert': threshold is not None and total > threshold,
            'models': breakdown, 'complete': not row['unknown'],
            'note': 'Observed provider usage only. Missing usage, failed transport, external requests and provider adjustments can make actual charges higher. This is an alert, not a hard spend cap.'}

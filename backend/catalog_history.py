"""Observed catalog versions. Absence is never treated as confirmed deprecation."""
import json
import sqlite3
from contextlib import contextmanager
from release_security import storage_dir
from provenance import canonical, content_hash


@contextmanager
def connect():
    db = sqlite3.connect(storage_dir() / 'catalog.sqlite3', timeout=10)
    db.row_factory = sqlite3.Row
    try:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS catalog_snapshots(id TEXT PRIMARY KEY, observed_at TEXT, raw_sha256 TEXT, source_url TEXT, count INTEGER);
        CREATE TABLE IF NOT EXISTS model_versions(model_id TEXT, version INTEGER, sha256 TEXT, observed_at TEXT, body TEXT, PRIMARY KEY(model_id,version));
        CREATE TABLE IF NOT EXISTS model_presence(model_id TEXT PRIMARY KEY,last_seen TEXT,present INTEGER);
        ''')
        yield db
        db.commit()
    except BaseException:
        db.rollback(); raise
    finally:
        db.close()


def record(rows, raw_sha256, observed_at, source_url):
    snapshot_id = content_hash({'observed_at': observed_at, 'raw_sha256': raw_sha256})
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('INSERT INTO catalog_snapshots VALUES(?,?,?,?,?)', (snapshot_id, observed_at, raw_sha256, source_url, len(rows)))
        db.execute('UPDATE model_presence SET present=0')
        for row in rows:
            # Ignore observation timestamps in content identity; keep actual provider pricing/evidence fields.
            body = {k:v for k,v in row.items() if k not in ('observed_at', 'source_note', 'catalog_snapshot_id', 'catalog_version', 'catalog_sha256', 'last_seen')}
            digest = content_hash(body)
            previous = db.execute('SELECT version,sha256 FROM model_versions WHERE model_id=? ORDER BY version DESC LIMIT 1',(row['id'],)).fetchone()
            version = previous['version'] if previous and previous['sha256'] == digest else (previous['version']+1 if previous else 1)
            db.execute('INSERT OR IGNORE INTO model_versions VALUES(?,?,?,?,?)', (row['id'], version, digest, observed_at, canonical(body)))
            db.execute('INSERT INTO model_presence VALUES(?,?,1) ON CONFLICT(model_id) DO UPDATE SET last_seen=excluded.last_seen,present=1',(row['id'],observed_at))
            row.update(catalog_snapshot_id=snapshot_id, catalog_version=version, catalog_sha256=digest, last_seen=observed_at)
        db.execute('DELETE FROM catalog_snapshots WHERE id NOT IN (SELECT id FROM catalog_snapshots ORDER BY observed_at DESC LIMIT 100)')
    return snapshot_id


def history(model_id):
    with connect() as db:
        rows = db.execute('SELECT version,sha256,observed_at,body FROM model_versions WHERE model_id=? ORDER BY version DESC LIMIT 50', (model_id,)).fetchall()
        present = db.execute('SELECT * FROM model_presence WHERE model_id=?',(model_id,)).fetchone()
    return {'model_id': model_id, 'versions': [{**dict(r), 'body': json.loads(r['body'])} for r in rows],
            'presence': dict(present) if present else None,
            'note': 'Versions are changes observed during successful refreshes. A missing listing is not proof that the provider deprecated it. Historical gaps remain unknown.'}


def snapshots():
    with connect() as db:
        return [dict(r) for r in db.execute('SELECT * FROM catalog_snapshots ORDER BY observed_at DESC LIMIT 100')]


def restore_latest():
    """Restore only the most recent observed presence set; never reset timestamps."""
    with connect() as db:
        snapshot=db.execute('SELECT * FROM catalog_snapshots ORDER BY observed_at DESC LIMIT 1').fetchone()
        if not snapshot:return None
        rows=db.execute('''SELECT v.*,p.last_seen FROM model_versions v JOIN model_presence p ON p.model_id=v.model_id
                           WHERE p.present=1 AND v.version=(SELECT MAX(v2.version) FROM model_versions v2 WHERE v2.model_id=v.model_id)''').fetchall()
    models=[]
    for row in rows:
        model=json.loads(row['body'])
        model.update(observed_at=row['last_seen'],last_seen=row['last_seen'],catalog_version=row['version'],
                     catalog_sha256=row['sha256'],catalog_snapshot_id=snapshot['id'])
        models.append(model)
    return {'snapshot':dict(snapshot),'models':models}

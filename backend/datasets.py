"""Small local SQLite dataset store; compatible with the V6 database."""
import json
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from schemas import Dataset
from release_security import storage_dir
from accounts import owner
from provenance import content_hash, now
from errors import ServiceError

DB = storage_dir() / 'datasets.sqlite3'


@contextmanager
def connect():
    connection = sqlite3.connect(DB, timeout=10)
    try:
        connection.execute('CREATE TABLE IF NOT EXISTS datasets (id TEXT PRIMARY KEY, body TEXT NOT NULL, owner TEXT NOT NULL DEFAULT "local")')
        connection.execute('BEGIN IMMEDIATE')
        if 'owner' not in [row[1] for row in connection.execute('PRAGMA table_info(datasets)')]:
            connection.execute("ALTER TABLE datasets ADD COLUMN owner TEXT NOT NULL DEFAULT 'local'")
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def with_metadata(identifier, body):
    data = json.loads(body) if isinstance(body, str) else dict(body)
    content = {'name': data['name'], 'cases': data['cases']}
    return {'id': identifier, **data, 'content_sha256': content_hash(content),
            'lineage_id': data.get('lineage_id', identifier), 'version': data.get('version', 1),
            'parent_id': data.get('parent_id'), 'created_at': data.get('created_at')}


def save_dataset(dataset: Dataset, parent_id=None):
    identifier = uuid.uuid4().hex
    with connect() as connection:
        if connection.execute('SELECT COUNT(*) FROM datasets WHERE owner=?',(owner.get(),)).fetchone()[0]>=100:
            raise ServiceError('dataset_limit','Dataset limit reached.',http_status=409)
        parent = None
        if parent_id:
            row = connection.execute('SELECT body FROM datasets WHERE id=? AND owner=?', (parent_id, owner.get())).fetchone()
            if row is None:
                raise ServiceError('dataset_missing', 'Parent dataset is not available.', http_status=404)
            parent = with_metadata(parent_id, row[0])
        body = {**dataset.model_dump(), 'created_at': now(), 'parent_id': parent_id,
                'lineage_id': parent['lineage_id'] if parent else identifier,
                'version': parent['version'] + 1 if parent else 1}
        connection.execute('INSERT INTO datasets(id,body,owner) VALUES (?, ?, ?)', (identifier, json.dumps(body, allow_nan=False),owner.get()))
    return with_metadata(identifier, body)


def list_datasets():
    with connect() as connection:
        rows = connection.execute('SELECT id, body FROM datasets WHERE owner=? ORDER BY rowid DESC',(owner.get(),)).fetchall()
    return [with_metadata(identifier, body) for identifier, body in rows]


def get_dataset(identifier):
    with connect() as connection:
        row = connection.execute('SELECT body FROM datasets WHERE id=? AND owner=?', (identifier,owner.get())).fetchone()
    return with_metadata(identifier, row[0]) if row else None


def versions(identifier):
    item = get_dataset(identifier)
    if not item:
        raise ServiceError('dataset_missing', 'Dataset is not available.', http_status=404)
    return sorted([d for d in list_datasets() if d['lineage_id'] == item['lineage_id']],
                  key=lambda d: (d['version'], d['created_at'] or ''))

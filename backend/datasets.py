"""Small local SQLite dataset store; compatible with the V6 database."""
import json
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from schemas import Dataset
from release_security import storage_dir
from accounts import owner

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


def save_dataset(dataset: Dataset):
    identifier = uuid.uuid4().hex
    with connect() as connection:
        if connection.execute('SELECT COUNT(*) FROM datasets WHERE owner=?',(owner.get(),)).fetchone()[0]>=100:
            from errors import ServiceError
            raise ServiceError('dataset_limit','Dataset limit reached.',http_status=409)
        connection.execute('INSERT INTO datasets(id,body,owner) VALUES (?, ?, ?)', (identifier, dataset.model_dump_json(),owner.get()))
    return {'id': identifier, **dataset.model_dump()}


def list_datasets():
    with connect() as connection:
        rows = connection.execute('SELECT id, body FROM datasets WHERE owner=? ORDER BY rowid DESC',(owner.get(),)).fetchall()
    return [{'id': identifier, **json.loads(body)} for identifier, body in rows]


def get_dataset(identifier):
    with connect() as connection:
        row = connection.execute('SELECT body FROM datasets WHERE id=? AND owner=?', (identifier,owner.get())).fetchone()
    return {'id': identifier, **json.loads(row[0])} if row else None

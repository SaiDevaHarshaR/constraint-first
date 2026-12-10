"""Small local SQLite dataset store; compatible with the V6 database."""
import json
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from schemas import Dataset
from release_security import storage_dir

DB = storage_dir() / 'datasets.sqlite3'


@contextmanager
def connect():
    connection = sqlite3.connect(DB, timeout=10)
    try:
        connection.execute('CREATE TABLE IF NOT EXISTS datasets (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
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
        connection.execute('INSERT INTO datasets VALUES (?, ?)', (identifier, dataset.model_dump_json()))
    return {'id': identifier, **dataset.model_dump()}


def list_datasets():
    with connect() as connection:
        rows = connection.execute('SELECT id, body FROM datasets ORDER BY rowid DESC').fetchall()
    return [{'id': identifier, **json.loads(body)} for identifier, body in rows]


def get_dataset(identifier):
    with connect() as connection:
        row = connection.execute('SELECT body FROM datasets WHERE id=?', (identifier,)).fetchone()
    return {'id': identifier, **json.loads(row[0])} if row else None

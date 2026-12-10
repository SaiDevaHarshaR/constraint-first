import sqlite3,json,uuid
from pathlib import Path
from schemas import Dataset
DB=Path(__file__).with_name('datasets.sqlite3')
def connect():
    c=sqlite3.connect(DB);c.execute('CREATE TABLE IF NOT EXISTS datasets (id TEXT PRIMARY KEY, body TEXT NOT NULL)');return c

def save_dataset(dataset:Dataset):
    mid=uuid.uuid4().hex
    with connect() as c: c.execute('INSERT INTO datasets VALUES (?,?)',(mid,dataset.model_dump_json()))
    return {'id':mid,**dataset.model_dump()}

def list_datasets():
    with connect() as c: return [{'id':i,**json.loads(b)} for i,b in c.execute('SELECT id,body FROM datasets')]

def get_dataset(mid):
    return next((d for d in list_datasets() if d['id']==mid),None)

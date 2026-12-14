"""Durable, operator-enabled alert outbox. At-least-once HTTPS delivery.
No prompts, answers, private alert body, keys or model names in payloads.
Receiver must deduplicate the event ID and verify the HMAC signature.
"""
import asyncio
import hashlib
import hmac
import json
import os
import time
import uuid
from urllib.parse import urlsplit
import httpx
import operations_store as ops


def settings():
    if os.getenv('ALERT_DELIVERY_ENABLED')!='1':return None
    url=os.getenv('ALERT_WEBHOOK_URL','');key=os.getenv('ALERT_WEBHOOK_SECRET','');p=urlsplit(url)
    if p.scheme!='https' or not p.hostname or p.username or p.password or p.fragment or len(key)<32:raise RuntimeError('Alert delivery requires a fixed HTTPS destination and a strong signing secret.')
    return url,key

def ensure(db):
    db.execute('''CREATE TABLE IF NOT EXISTS alert_outbox(event_id TEXT PRIMARY KEY,alert_id TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL,lease TEXT,lease_until INTEGER,delivered INTEGER,last_status TEXT)''')
    db.execute('CREATE INDEX IF NOT EXISTS alert_outbox_pending ON alert_outbox(delivered,next_attempt)')

def collect(db,now):
    # Both transitions are appended. A historical alert is not silently discarded.
    for kind,sql in [('opened','SELECT id,created_at stamp,metric,team_id FROM monitor_alerts a WHERE NOT EXISTS (SELECT 1 FROM alert_outbox o WHERE o.alert_id=a.id AND o.kind=\'opened\') LIMIT 200'),('recovered','SELECT a.id,r.resolved_at stamp,a.metric,a.team_id FROM monitor_alert_resolutions r JOIN monitor_alerts a ON a.id=r.alert_id WHERE NOT EXISTS (SELECT 1 FROM alert_outbox o WHERE o.alert_id=a.id AND o.kind=\'recovered\') LIMIT 200')]:
        for r in db.execute(sql).fetchall():
            event_id=hashlib.sha256((r['id']+':'+kind).encode()).hexdigest()
            body=json.dumps({'schema':'constraint-alert/v1','event_id':event_id,'alert_id':r['id'],'event':kind,'metric':r['metric'],'team_id':r['team_id'],'occurred_at':r['stamp']},sort_keys=True,separators=(',',':'))
            db.execute('INSERT OR IGNORE INTO alert_outbox(event_id,alert_id,kind,body,created,next_attempt) VALUES(?,?,?,?,?,?)',(event_id,r['id'],kind,body,now,now))

def claim():
    with ops.connect() as db:
        ensure(db);db.execute('BEGIN IMMEDIATE');stamp=int(time.time());collect(db,stamp)
        row=db.execute('SELECT * FROM alert_outbox WHERE delivered IS NULL AND attempts<12 AND next_attempt<=? AND (lease_until IS NULL OR lease_until<=?) ORDER BY created,CASE kind WHEN \'opened\' THEN 0 ELSE 1 END,event_id LIMIT 1',(stamp,stamp)).fetchone()
        if not row:return None
        token=uuid.uuid4().hex
        db.execute('UPDATE alert_outbox SET lease=?,lease_until=?,attempts=attempts+1 WHERE event_id=?',(token,stamp+60,row['event_id']))
        return {**dict(row),'lease':token,'attempts':row['attempts']+1}

def finish(row,status,ok):
    with ops.connect() as db:
        ensure(db);stamp=int(time.time())
        db.execute('UPDATE alert_outbox SET lease=NULL,lease_until=NULL,delivered=?,last_status=?,next_attempt=? WHERE event_id=? AND lease=?',(stamp if ok else None,str(status)[:80],stamp+min(3600,15*2**min(row['attempts'],8)),row['event_id'],row['lease']))

def headers(row,key,stamp):
    raw=row['body'].encode();signature=hmac.new(key.encode(),str(stamp).encode()+b'.'+raw,hashlib.sha256).hexdigest()
    return {'Content-Type':'application/json','X-Constraint-Event-Id':row['event_id'],'X-Constraint-Signature':f't={stamp},v1={signature}'}

async def deliver_once():
    config=settings()
    if not config:return False
    row=await asyncio.to_thread(claim)
    if not row:return False
    url,key=config
    try:
        async with httpx.AsyncClient(timeout=12,follow_redirects=False) as client:
            response=await client.post(url,content=row['body'].encode(),headers=headers(row,key,int(time.time())))
        ok=200<=response.status_code<300;status='HTTP '+str(response.status_code)
    except httpx.HTTPError:ok=False;status='transport_failure'
    await asyncio.to_thread(finish,row,status,ok);return ok

def status(actor,team_id=None):
    import review_store as store
    with ops.connect() as db:
        ensure(db)
        if team_id:store.team_role(db,team_id);where='a.team_id=?';value=team_id
        else:where='a.team_id IS NULL AND a.owner=?';value=actor
        r=db.execute('SELECT COUNT(*) total,COALESCE(SUM(o.delivered IS NOT NULL),0) delivered,COALESCE(SUM(o.delivered IS NULL AND o.attempts>=12),0) dead_letter,MAX(o.delivered) last_delivered FROM alert_outbox o JOIN monitor_alerts a ON a.id=o.alert_id WHERE '+where,(value,)).fetchone()
        return {**dict(r),'enabled':os.getenv('ALERT_DELIVERY_ENABLED')=='1','note':'HTTP 2xx means receiver accepted the event, not that a person received a notification. Delivery is at least once; receivers deduplicate the ID.'}

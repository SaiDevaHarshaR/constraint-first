"""Private research records and small-team review with explicit access checks.

SQLite is appropriate for a single instance on durable disk. The append-only API
and hash chain detect edits in exported records; an administrator can alter the
database, so this is not a signed regulatory audit system.
"""
import json
import math
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from statistics import mean
import accounts
from errors import ServiceError
from provenance import canonical, content_hash, now
from release_security import storage_dir
from research_stats import statistics_for, agreement, numeric


@contextmanager
def connect():
    db = sqlite3.connect(storage_dir() / 'research.sqlite3', timeout=10)
    db.row_factory = sqlite3.Row
    try:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,name TEXT NOT NULL,creator TEXT NOT NULL,created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS team_members(team_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(team_id,user_id));
        CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,team_id TEXT,title TEXT,service TEXT,parent_id TEXT,version INTEGER,created_at TEXT,content_sha256 TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,decision_id TEXT,author TEXT,created_at TEXT,model_id TEXT,text TEXT);
        CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY,decision_id TEXT,author TEXT,created_at TEXT,status TEXT,note TEXT);
        CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,scope TEXT,actor TEXT,created_at TEXT,action TEXT,detail TEXT,previous_sha256 TEXT,sha256 TEXT);
        CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,created_at TEXT,source TEXT,content_sha256 TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,run_id TEXT,rater_id TEXT,case_index INTEGER,model_id TEXT,score REAL,label TEXT,note TEXT,revision INTEGER,created_at TEXT,UNIQUE(run_id,rater_id,case_index,model_id,revision));
        CREATE TABLE IF NOT EXISTS observations(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,model_id TEXT,source TEXT,observed_at TEXT,quality REAL,quality_scale TEXT,latency_seconds REAL,cost_usd REAL,external_id TEXT);
        CREATE INDEX IF NOT EXISTS observation_scope ON observations(owner,team_id,model_id,observed_at);
        ''')
        # Application-level append-only enforcement. A database administrator can
        # drop triggers; retain exported checkpoints outside this database.
        for table in ('decisions','comments','approvals','audit','runs','reviews','observations'):
            for operation in ('UPDATE','DELETE'):
                db.execute(f"CREATE TRIGGER IF NOT EXISTS immutable_{table}_{operation.lower()} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT, 'immutable record; append a revision'); END")
        yield db
        db.commit()
    except BaseException:
        db.rollback(); raise
    finally:
        db.close()


def actor():
    return accounts.owner.get()


def fail_missing():
    raise ServiceError('record_missing', 'That record is not available in your workspace.', http_status=404)


def team_role(db, team_id, roles=None):
    row = db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team_id,actor())).fetchone()
    if row is None:
        fail_missing()
    if roles and row['role'] not in roles:
        raise ServiceError('role_required', 'Your team role does not allow this action.', http_status=403)
    return row['role']


def authorize(db, row, roles=None):
    if row is None:
        fail_missing()
    if row['team_id']:
        team_role(db, row['team_id'], roles)
    elif row['owner'] != actor():
        fail_missing()
    return row


def scope_for(team_id=None):
    return 'team:'+team_id if team_id else 'user:'+actor()


def audit_event(db, action, detail, team_id=None):
    scope = scope_for(team_id)
    previous = db.execute('SELECT sha256 FROM audit WHERE scope=? ORDER BY id DESC LIMIT 1',(scope,)).fetchone()
    payload = {'scope': scope, 'actor': actor(), 'created_at': now(), 'action': action,
               'detail': detail, 'previous_sha256': previous['sha256'] if previous else None}
    digest = content_hash(payload)
    db.execute('INSERT INTO audit(scope,actor,created_at,action,detail,previous_sha256,sha256) VALUES(?,?,?,?,?,?,?)',
               (scope, actor(), payload['created_at'], action, canonical(detail), payload['previous_sha256'], digest))


def create_team(name):
    if actor() == 'local':
        raise ServiceError('account_required', 'Sign in to create a shared team.', http_status=401)
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT COUNT(*) FROM teams WHERE creator=?',(actor(),)).fetchone()[0] >= 10:
            raise ServiceError('team_limit','You can create up to ten teams.',http_status=409)
        ident = uuid.uuid4().hex
        db.execute('INSERT INTO teams VALUES(?,?,?,?)',(ident,name,actor(),now()))
        db.execute('INSERT INTO team_members VALUES(?,?,?)',(ident,actor(),'owner'))
        audit_event(db,'team.created',{'team_id':ident,'name':name},ident)
    return {'id':ident,'name':name,'role':'owner'}


def list_teams():
    with connect() as db:
        return [dict(r) for r in db.execute('SELECT t.*,m.role FROM teams t JOIN team_members m ON m.team_id=t.id WHERE m.user_id=? ORDER BY t.created_at DESC',(actor(),))]


def get_team(ident):
    with connect() as db:
        role = team_role(db,ident)
        team = dict(db.execute('SELECT * FROM teams WHERE id=?',(ident,)).fetchone())
        members = [dict(r) for r in db.execute('SELECT user_id,role FROM team_members WHERE team_id=?',(ident,))]
    with accounts.db() as db:
        for member in members:
            user = db.execute('SELECT username FROM users WHERE id=?',(member['user_id'],)).fetchone()
            member['username'] = user['username'] if user else 'Unavailable account'
    return {'team':{**team,'role':role},'members':members}


def add_member(team_id, username, role):
    with accounts.db() as db:
        user = db.execute('SELECT id FROM users WHERE username=?',(accounts.username(username),)).fetchone()
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        team_role(db,team_id,{'owner'})
        if not user:
            raise ServiceError('account_missing','That registered account could not be found.',http_status=404)
        old = db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team_id,user['id'])).fetchone()
        if old and old['role'] == 'owner':
            raise ServiceError('owner_immutable','The team owner cannot be replaced through this action.',http_status=409)
        if not old and db.execute('SELECT COUNT(*) FROM team_members WHERE team_id=?',(team_id,)).fetchone()[0]>=50:
            raise ServiceError('member_limit','A team supports up to 50 members.',http_status=409)
        db.execute('INSERT INTO team_members VALUES(?,?,?) ON CONFLICT(team_id,user_id) DO UPDATE SET role=excluded.role',(team_id,user['id'],role))
        audit_event(db,'team.member_set',{'user_id':user['id'],'role':role},team_id)
    return get_team(team_id)


def remove_member(team_id, user_id):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        team_role(db,team_id,{'owner'})
        old=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team_id,user_id)).fetchone()
        if old and old['role']=='owner':
            raise ServiceError('owner_immutable','The team owner cannot be removed.',http_status=409)
        db.execute('DELETE FROM team_members WHERE team_id=? AND user_id=?',(team_id,user_id))
        audit_event(db,'team.member_removed',{'user_id':user_id},team_id)
    return get_team(team_id)


def reject_secrets(value):
    forbidden={'api_key','apikey','authorization','password','openrouter_api_key','access_token','refresh_token','integration_token','provider_key','secret_key','secret_hash'}
    if isinstance(value,dict):
        if any(str(k).lower() in forbidden for k in value):
            raise ServiceError('secret_in_snapshot','Remove credential fields before saving or sharing evidence.',http_status=400)
        for v in value.values(): reject_secrets(v)
    elif isinstance(value,list):
        for v in value: reject_secrets(v)


def save_decision(data):
    snapshot=data['snapshot']; reject_secrets(snapshot)
    text=canonical(snapshot)
    if len(text.encode())>6000000:
        raise ServiceError('decision_limit','Decision snapshots must be no larger than 6 MB of UTF-8 JSON.',http_status=413)
    ident=uuid.uuid4().hex
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        team=data.get('team_id')
        if team: team_role(db,team,{'owner','editor'})
        if db.execute('SELECT COUNT(*) FROM decisions WHERE owner=?',(actor(),)).fetchone()[0]>=500:
            raise ServiceError('decision_limit','Archive limit of 500 decisions reached.',http_status=409)
        parent_id=data.get('parent_id'); parent=None
        if parent_id:
            parent=authorize(db,db.execute('SELECT * FROM decisions WHERE id=?',(parent_id,)).fetchone(),{'owner','editor'})
            if parent['team_id']!=team:
                raise ServiceError('scope_mismatch','A revision must retain the parent decision workspace.',http_status=400)
        version=parent['version']+1 if parent else 1
        db.execute('INSERT INTO decisions VALUES(?,?,?,?,?,?,?,?,?,?)',
                   (ident,actor(),team,data['title'],data['service'],parent_id,version,now(),content_hash(snapshot),text))
        audit_event(db,'decision.created',{'id':ident,'version':version,'content_sha256':content_hash(snapshot),'parent_id':parent_id},team)
    return get_decision(ident)


def list_decisions(team_id=None):
    with connect() as db:
        if team_id:
            team_role(db,team_id)
            rows=db.execute('SELECT id,owner,team_id,title,service,parent_id,version,created_at,content_sha256 FROM decisions WHERE team_id=? ORDER BY created_at DESC LIMIT 500',(team_id,))
        else:
            rows=db.execute('SELECT id,owner,team_id,title,service,parent_id,version,created_at,content_sha256 FROM decisions WHERE owner=? AND team_id IS NULL ORDER BY created_at DESC LIMIT 500',(actor(),))
        return [dict(r) for r in rows]


def get_decision(ident):
    with connect() as db:
        row=dict(authorize(db,db.execute('SELECT * FROM decisions WHERE id=?',(ident,)).fetchone()))
        row['snapshot']=json.loads(row.pop('body'))
        row['comments']=[dict(r) for r in db.execute('SELECT * FROM comments WHERE decision_id=? ORDER BY created_at',(ident,))]
        row['approvals']=[dict(r) for r in db.execute('SELECT * FROM approvals WHERE decision_id=? ORDER BY created_at',(ident,))]
        row['integrity_valid']=content_hash(row['snapshot'])==row['content_sha256']
        row['effective_approval']=row['approvals'][-1] if row['approvals'] else None
        row['audit_note']='Immutable through this API; checksum is not an identity signature. Approval applies only to this version.'
    return row


def comment(ident, text, model_id=None):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row=authorize(db,db.execute('SELECT * FROM decisions WHERE id=?',(ident,)).fetchone(),{'owner','editor','reviewer'})
        if db.execute('SELECT COUNT(*) FROM comments WHERE decision_id=?',(ident,)).fetchone()[0]>=1000:
            raise ServiceError('comment_limit','Decision comment limit reached.',http_status=409)
        db.execute('INSERT INTO comments VALUES(?,?,?,?,?,?)',(uuid.uuid4().hex,ident,actor(),now(),model_id,text))
        audit_event(db,'decision.comment',{'decision_id':ident,'model_id':model_id},row['team_id'])
    return get_decision(ident)


def approve(ident, status, note):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row=authorize(db,db.execute('SELECT * FROM decisions WHERE id=?',(ident,)).fetchone(),{'owner','reviewer'})
        if row['owner']==actor():
            raise ServiceError('independent_review_required','Ask another team reviewer to approve this decision. Authors cannot approve their own snapshot.',http_status=409)
        db.execute('INSERT INTO approvals VALUES(?,?,?,?,?,?)',(uuid.uuid4().hex,ident,actor(),now(),status,note))
        audit_event(db,'decision.'+status,{'decision_id':ident,'content_sha256':row['content_sha256']},row['team_id'])
    return get_decision(ident)


def audit(team_id=None):
    with connect() as db:
        if team_id: team_role(db,team_id)
        rows=[dict(r) for r in db.execute('SELECT * FROM audit WHERE scope=? ORDER BY id DESC LIMIT 1000',(scope_for(team_id),))]
    for row in rows: row['detail']=json.loads(row['detail'])
    return {'events':rows,'note':'Hash-linked append-only application events. An administrator can alter the database; retain external signed archives for regulated approval workflows.'}



def audit_integrity(db,team_id=None,expected_head=None,expected_count=None):
    rows=db.execute('SELECT * FROM audit WHERE scope=? ORDER BY id',(scope_for(team_id),)).fetchall()
    previous=None;issues=[];heads=[]
    for row in rows:
        try:
            payload={key:row[key] for key in ('scope','actor','created_at','action','previous_sha256')}
            payload['detail']=json.loads(row['detail'])
            if row['previous_sha256']!=previous:issues.append({'event_id':row['id'],'code':'broken_link'})
            if content_hash(payload)!=row['sha256']:issues.append({'event_id':row['id'],'code':'content_changed'})
        except (TypeError,ValueError):issues.append({'event_id':row['id'],'code':'invalid_event'})
        previous=row['sha256'];heads.append(previous)
    checkpoint_valid=None
    if expected_head is not None:
        checkpoint_valid=(expected_count is not None and 1<=expected_count<=len(heads) and heads[expected_count-1]==expected_head)
        if not checkpoint_valid:issues.append({'code':'external_checkpoint_mismatch'})
    return {'valid':not issues,'event_count':len(rows),'head_sha256':previous,'last_event_id':rows[-1]['id'] if rows else None,
            'checked_at':now(),'issues':issues[:100],'issue_count':len(issues),'checkpoint_valid':checkpoint_valid,
            'note':'Hash linkage and append-only SQL triggers detect application edits. This is not a signature. A database administrator can rewrite the chain; retain an external checkpoint to detect deletion or replacement.'}


def verify_audit(team_id=None,expected_head=None,expected_count=None):
    with connect() as db:
        if team_id:team_role(db,team_id)
        return audit_integrity(db,team_id,expected_head,expected_count)


def export_audit(team_id=None):
    with connect() as db:
        if team_id:team_role(db,team_id)
        integrity=audit_integrity(db,team_id)
        rows=[dict(r) for r in db.execute('SELECT * FROM audit WHERE scope=? ORDER BY id',(scope_for(team_id),))]
    for row in rows:row['detail']=json.loads(row['detail'])
    artifact={'schema':'constraint-audit-archive/v1','scope':scope_for(team_id),'exported_at':now(),'integrity':integrity,'events':rows}
    return {**artifact,'archive_sha256':content_hash(artifact),'checkpoint':{'event_count':integrity['event_count'],'head_sha256':integrity['head_sha256']}}


def validate_result(result):
    reject_secrets(result)
    if len(canonical(result).encode())>1500000:
        raise ServiceError('run_limit','Imported results exceed 1.5 MB.',http_status=413)
    cases=result.get('cases')
    if not isinstance(cases,list) or not 1<=len(cases)<=2000:
        raise ServiceError('invalid_run','Provide 1–2000 cases with model results.',http_status=422)
    for c in cases:
        if not isinstance(c,dict) or not isinstance(c.get('results'),list) or len(c['results'])>6:
            raise ServiceError('invalid_run','Each case needs up to six model results.',http_status=422)
        ids=set()
        for r in c['results']:
            if not isinstance(r,dict) or not isinstance(r.get('requested_model'),str) or not 1<=len(r['requested_model'])<=200 or r['requested_model'] in ids:
                raise ServiceError('invalid_run','Each case needs distinct model identifiers.',http_status=422)
            ids.add(r['requested_model'])
            if r.get('quality_score') is not None and (not numeric(r['quality_score']) or not 0<=r['quality_score']<=100):
                raise ServiceError('invalid_score','Scores must be finite numbers from 0 to 100 or null.',http_status=422)
            for key in ('latency_seconds','cost','ttft_ms'):
                if r.get(key) is not None and (not numeric(r[key]) or r[key]<0):
                    raise ServiceError('invalid_metric','Costs and timing metrics must be non-negative numbers or null.',http_status=422)
            if r.get('success') not in (True,False,None):
                raise ServiceError('invalid_run','Result success must be boolean or null.',http_status=422)
    return result


def save_run(result, team_id=None, source='imported'):
    validate_result(result)
    ident=uuid.uuid4().hex
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team_id: team_role(db,team_id,{'owner','editor'})
        if db.execute('SELECT COUNT(*) FROM runs WHERE owner=?',(actor(),)).fetchone()[0]>=200:
            raise ServiceError('run_limit','Archive limit of 200 runs reached.',http_status=409)
        db.execute('INSERT INTO runs VALUES(?,?,?,?,?,?,?)',(ident,actor(),team_id,now(),source,content_hash(result),canonical(result)))
        audit_event(db,'run.saved',{'id':ident,'source':source,'content_sha256':content_hash(result)},team_id)
    return get_run(ident)


def get_run(ident):
    with connect() as db:
        row=dict(authorize(db,db.execute('SELECT * FROM runs WHERE id=?',(ident,)).fetchone()))
    row['result']=json.loads(row.pop('body'))
    return row


def list_runs(team_id=None):
    with connect() as db:
        if team_id:
            team_role(db,team_id)
            rows=db.execute('SELECT id,owner,team_id,created_at,source,content_sha256 FROM runs WHERE team_id=? ORDER BY created_at DESC LIMIT 200',(team_id,))
        else:
            rows=db.execute('SELECT id,owner,team_id,created_at,source,content_sha256 FROM runs WHERE owner=? AND team_id IS NULL ORDER BY created_at DESC LIMIT 200',(actor(),))
        return [dict(r) for r in rows]


def add_review(ident, data):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        run=authorize(db,db.execute('SELECT * FROM runs WHERE id=?',(ident,)).fetchone(),{'owner','editor','reviewer'})
        cases=json.loads(run['body'])['cases']; idx=data['case_index']
        if idx>=len(cases) or not any(r.get('requested_model')==data['model_id'] and r.get('success') is True for r in cases[idx]['results']):
            raise ServiceError('result_missing','That successful model response is not in this run.',http_status=400)
        old=db.execute('SELECT MAX(revision) FROM reviews WHERE run_id=? AND rater_id=? AND case_index=? AND model_id=?',(ident,actor(),idx,data['model_id'])).fetchone()[0] or 0
        if old!=data['expected_revision']:
            raise ServiceError('review_conflict','This rating changed. Refresh and retry with its latest revision.',http_status=409)
        db.execute('INSERT INTO reviews VALUES(?,?,?,?,?,?,?,?,?,?)',(uuid.uuid4().hex,ident,actor(),idx,data['model_id'],data['score'],data.get('label'),data.get('note',''),old+1,now()))
        audit_event(db,'run.reviewed',{'run_id':ident,'case_index':idx,'model_id':data['model_id'],'revision':old+1},run['team_id'])
    return reviews(ident)


def reviews(ident):
    run=get_run(ident)
    with connect() as db:
        rows=[dict(r) for r in db.execute('SELECT * FROM reviews WHERE run_id=? ORDER BY created_at',(ident,))]
    a=agreement(rows,run['result'])
    return {'reviews':rows,'agreement':a,'calibration':a['calibration'],'current_rater_id':actor()}


def run_statistics(ident):
    run=get_run(ident); review=reviews(ident)
    return {**statistics_for(run['result'],review['reviews']),'agreement':review['agreement'],'run_id':ident,'content_sha256':run['content_sha256']}


def observe(data):
    ident=uuid.uuid4().hex; team=data.get('team_id')
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team: team_role(db,team,{'owner','editor'})
        external=data.get('external_id')
        if external:
            old=db.execute('SELECT id FROM observations WHERE owner=? AND team_id IS ? AND external_id=?',(actor(),team,external)).fetchone()
            if old:return {'id':old['id'],'duplicate':True}
        if db.execute('SELECT COUNT(*) FROM observations WHERE owner=?',(actor(),)).fetchone()[0]>=20000:
            raise ServiceError('observation_limit','Observation archive limit of 20,000 reached.',http_status=409)
        db.execute('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?)',(ident,actor(),team,data['model_id'],data['source'],data.get('observed_at') or now(),data.get('quality'),data.get('quality_scale'),data.get('latency_seconds'),data.get('cost_usd'),external))
    result={'id':ident,'duplicate':False}
    try:
        import monitor_store
        result['new_alert_ids']=monitor_store.evaluate_rules(team)
    except (OSError,sqlite3.Error):
        result['monitoring_warning']='Observation saved, but alert evaluation could not complete. Check durable storage and retry rule evaluation.'
    return result


def monitor_report(team_id=None):
    with connect() as db:
        if team_id:
            team_role(db,team_id)
            rows=[dict(r) for r in db.execute('SELECT * FROM observations WHERE team_id=? ORDER BY observed_at DESC LIMIT 2000',(team_id,))]
        else:
            rows=[dict(r) for r in db.execute('SELECT * FROM observations WHERE owner=? AND team_id IS NULL ORDER BY observed_at DESC LIMIT 2000',(actor(),))]
    groups={}
    for row in rows: groups.setdefault((row['model_id'],row['quality_scale'] or '',row['source']),[]).append(row)
    summaries=[];alerts=[]
    for (mid,scale,source),items in groups.items():
        items=sorted(items,key=lambda r:r['observed_at']); fields={}
        for metric in ('quality','latency_seconds','cost_usd'):
            values=[r[metric] for r in items if numeric(r[metric])]
            if len(values)<4:
                fields[metric]={'n':len(values),'baseline':None,'recent':None,'change_pct':None,'status':'insufficient_samples'};continue
            half=min(20,len(values)//2); before=mean(values[:half]); after=mean(values[-half:]); delta=(after-before)/abs(before)*100 if before else None
            fields[metric]={'n':len(values),'baseline_n':half,'recent_n':half,'baseline':before,'recent':after,'change_pct':delta,'status':'descriptive_change'}
            bad=(metric=='quality' and after<before-5) or (metric!='quality' and delta is not None and delta>20)
            if bad:alerts.append({'model_id':mid,'metric':metric,'quality_scale':scale,'source':source,'baseline':before,'recent':after,'change_pct':delta,'rule':'quality drop >5 points or latency/cost rise >20%','note':'Descriptive threshold only; inspect workload and provider changes before attributing drift.'})
        summaries.append({'model_id':mid,'quality_scale':scale,'source':source,'observations':len(items),'first_seen':items[0]['observed_at'],'last_seen':items[-1]['observed_at'],'metrics':fields})
    return {'observations':rows[:200],'summaries':summaries,'alerts':alerts,'total_considered':len(rows),'note':'No hidden polling or inference. Results describe measurements submitted to this app; earliest and latest disjoint windows up to 20 observations are compared within model/quality scale/source. Workload shifts can explain changes.'}

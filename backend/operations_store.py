"""Single-instance service ownership and immutable reviewed policy publication."""
import json
import uuid
from contextlib import contextmanager

import registry
import governance
import review_store as store
from errors import ServiceError
from provenance import canonical, content_hash, now


@contextmanager
def connect():
    with store.connect() as db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY,team_id TEXT NOT NULL,owner TEXT NOT NULL,name TEXT NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL,active_policy_id TEXT);
        CREATE TABLE IF NOT EXISTS service_governance(id TEXT PRIMARY KEY,service_id TEXT,version INTEGER,created_by TEXT,created_at TEXT,content_sha256 TEXT,body TEXT,UNIQUE(service_id,version));
        CREATE TABLE IF NOT EXISTS service_policies(id TEXT PRIMARY KEY,service_id TEXT,owner TEXT,team_id TEXT,version INTEGER,decision_id TEXT,run_id TEXT,created_at TEXT,content_sha256 TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS policy_reviews(id TEXT PRIMARY KEY,policy_id TEXT,author TEXT,created_at TEXT,status TEXT,note TEXT,policy_sha256 TEXT);
        CREATE TABLE IF NOT EXISTS monitor_rules(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,name TEXT,created_at TEXT,enabled INTEGER,body TEXT);
        CREATE TABLE IF NOT EXISTS monitor_alerts(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,rule_id TEXT,model_id TEXT,metric TEXT,created_at TEXT,fingerprint TEXT UNIQUE,body TEXT,acknowledged_at TEXT,acknowledged_by TEXT,acknowledgement_note TEXT);
        CREATE TABLE IF NOT EXISTS monitor_rule_states(state_key TEXT PRIMARY KEY,rule_id TEXT,owner TEXT,team_id TEXT,status TEXT,active INTEGER,last_alert_id TEXT,updated_at TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS monitor_alert_resolutions(alert_id TEXT PRIMARY KEY,resolved_at TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS monitor_schedules(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,name TEXT,kind TEXT,interval_minutes INTEGER,enabled INTEGER,payload TEXT,created_at TEXT,next_run_at TEXT,last_started_at TEXT,last_finished_at TEXT,last_status TEXT,last_error TEXT,lease_until TEXT,lease_id TEXT,last_run_id TEXT);
        CREATE TABLE IF NOT EXISTS schedule_runs(id TEXT PRIMARY KEY,schedule_id TEXT,owner TEXT,team_id TEXT,started_at TEXT,finished_at TEXT,status TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS integration_tokens(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,name TEXT,secret_hash TEXT UNIQUE,scopes TEXT,created_at TEXT,expires_at TEXT,revoked_at TEXT,last_used_at TEXT);
        CREATE TABLE IF NOT EXISTS integration_receipts(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,token_id TEXT,created_at TEXT,batch_sha256 TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS integration_events(event_key TEXT PRIMARY KEY,owner TEXT,team_id TEXT,token_id TEXT,payload_sha256 TEXT,observation_id TEXT,created_at TEXT);
        CREATE TABLE IF NOT EXISTS monitor_baselines(id TEXT PRIMARY KEY,owner TEXT,team_id TEXT,name TEXT,created_at TEXT,content_sha256 TEXT,body TEXT);
        CREATE TABLE IF NOT EXISTS schedule_runtime(schedule_id TEXT PRIMARY KEY,body TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS policies_by_service ON service_policies(service_id,version);
        CREATE INDEX IF NOT EXISTS alerts_by_scope ON monitor_alerts(team_id,owner,acknowledged_at);
        CREATE INDEX IF NOT EXISTS observations_by_series ON observations(team_id,owner,model_id,source,quality_scale,observed_at);
        ''')
        for table in ('service_governance','service_policies','policy_reviews','integration_receipts','integration_events','monitor_baselines'):
            for operation in ('UPDATE','DELETE'):
                db.execute(f"CREATE TRIGGER IF NOT EXISTS immutable_{table}_{operation.lower()} BEFORE {operation} ON {table} BEGIN SELECT RAISE(ABORT, 'immutable record; append a revision'); END")
        legacy=db.execute('SELECT * FROM services WHERE id NOT IN (SELECT service_id FROM service_governance)').fetchall()
        for service in legacy:
            governance.insert(db,service['id'],governance.LEGACY,'V13 compatibility requirements. Review and replace with your current organizational policy.',legacy=True,creator=service['created_by'])
        if legacy:db.commit()
        yield db


def list_scoped(db,table,team_id=None,limit=500):
    if table not in {'monitor_rules','monitor_schedules','monitor_alerts','integration_tokens'}:raise ValueError('Unknown scope table')
    if team_id:
        store.team_role(db,team_id)
        return db.execute(f'SELECT * FROM {table} WHERE team_id=? ORDER BY created_at DESC LIMIT ?', (team_id,limit)).fetchall()
    return db.execute(f'SELECT * FROM {table} WHERE owner=? AND team_id IS NULL ORDER BY created_at DESC LIMIT ?', (store.actor(),limit)).fetchall()


def writable_service(db,identifier):
    service=store.authorize(db,db.execute('SELECT * FROM services WHERE id=?',(identifier,)).fetchone())
    role=store.team_role(db,service['team_id'])
    if role!='owner' and (service['owner']!=store.actor() or role!='editor'):
        raise ServiceError('service_owner_required','Only the service owner or team owner can change this service.',http_status=403)
    return service


def create_service(data):
    ident=uuid.uuid4().hex;team=data['team_id'];owner=data.get('owner_user_id') or store.actor()
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        role=store.team_role(db,team,{'owner','editor'})
        if owner!=store.actor() and role!='owner':raise ServiceError('team_owner_required','Only the team owner can assign another service owner.',http_status=403)
        member=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team,owner)).fetchone()
        if not member or member['role'] not in {'owner','editor'}:
            raise ServiceError('invalid_service_owner','Choose an existing team owner or editor.',http_status=400)
        if db.execute('SELECT COUNT(*) FROM services WHERE team_id=?',(team,)).fetchone()[0]>=100:
            raise ServiceError('service_limit','This team has reached its 100-service limit.',http_status=409)
        db.execute('INSERT INTO services VALUES(?,?,?,?,?,?,NULL)',(ident,team,owner,data['name'],store.actor(),now()))
        governance.insert(db,ident,data.get('governance') or governance.Governance().model_dump(),'Initial service requirements.')
        store.audit_event(db,'service.created',{'service_id':ident,'owner':owner,'name':data['name']},team)
    return get_service(ident)


def list_services(team_id=None):
    if not team_id:return []
    with connect() as db:
        store.team_role(db,team_id)
        return [dict(r) for r in db.execute('SELECT * FROM services WHERE team_id=? ORDER BY created_at DESC',(team_id,))]


def decode_policy(db,row,with_gates=True):
    p=dict(row);p['configuration']=json.loads(p.pop('body'))
    p['reviews']=[dict(r) for r in db.execute('SELECT * FROM policy_reviews WHERE policy_id=? ORDER BY rowid',(p['id'],))]
    p['integrity_valid']=content_hash(p['configuration'])==p['content_sha256']
    if with_gates:p['gates']=policy_gates(db,p)
    return p


def get_service(identifier):
    with connect() as db:
        service=dict(store.authorize(db,db.execute('SELECT * FROM services WHERE id=?',(identifier,)).fetchone()))
        service['policies']=[decode_policy(db,r) for r in db.execute('SELECT * FROM service_policies WHERE service_id=? ORDER BY version DESC LIMIT 100',(identifier,))]
        service['governance']=governance.current(db,identifier)
        service['governance_history']=governance.history(db,identifier)
        service['publication_note']='An approved pull configuration, not a traffic switch. Downstream applications must fetch, validate and enforce it.'
    return service


def model_rows(snapshot):
    if isinstance(snapshot.get('snapshot'),dict):snapshot=snapshot['snapshot']
    rows=snapshot.get('models')
    if not isinstance(rows,list):return {}
    return {r.get('id'):r for r in rows if isinstance(r,dict) and isinstance(r.get('id'),str)}


def pin_binding_issues(data,decision,run):
    models=model_rows(json.loads(decision['body']))
    result=json.loads(run['body'])
    evidence={r.get('id'):r for r in result.get('model_catalog_evidence',[]) if isinstance(r,dict)}
    issues=[]
    for p in data['model_pins']:
        mid=p['model_id'];snap=models.get(mid);measured=evidence.get(mid)
        if not snap or any(snap.get(k)!=p[k] for k in ('catalog_version','catalog_sha256')):issues.append('Decision snapshot does not contain this exact catalog pin: '+mid)
        if not measured or any(measured.get(k)!=p[k] for k in ('catalog_version','catalog_sha256')):issues.append('Run does not contain this exact model catalog evidence: '+mid)
    return issues


def current_human_reviews(db,run_id):
    rows=db.execute('''SELECT r.* FROM reviews r WHERE run_id=? AND revision=(SELECT MAX(revision) FROM reviews q
                       WHERE q.run_id=r.run_id AND q.rater_id=r.rater_id AND q.case_index=r.case_index AND q.model_id=r.model_id)
                       ORDER BY case_index,model_id,rater_id''',(run_id,)).fetchall()
    return [dict(r) for r in rows]


def create_policy(service_id,data):
    ident=uuid.uuid4().hex
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        service=writable_service(db,service_id)
        decision=store.authorize(db,db.execute('SELECT * FROM decisions WHERE id=?',(data['decision_id'],)).fetchone())
        run=store.authorize(db,db.execute('SELECT * FROM runs WHERE id=?',(data['run_id'],)).fetchone())
        if decision['team_id']!=service['team_id'] or run['team_id']!=service['team_id']:
            raise ServiceError('scope_mismatch','The service, decision and benchmark must belong to the same team.',http_status=400)
        problems=pin_binding_issues(data,decision,run)
        if problems:raise ServiceError('evidence_pin_mismatch','Decision and run evidence must match every requested model pin. '+ '; '.join(problems),http_status=409)
        version=(db.execute('SELECT MAX(version) FROM service_policies WHERE service_id=?',(service_id,)).fetchone()[0] or 0)+1
        if version>100:raise ServiceError('policy_limit','A service supports 100 policy revisions.',http_status=409)
        body={**data,'schema':'constraint-service-policy','schema_version':1,'service_id':service_id,'version':version,
              'decision_sha256':decision['content_sha256'],'run_sha256':run['content_sha256'],
              'run_origin':run['source'],'created_at':now(),
              'pin_note':'Pins identify observed catalog metadata, not immutable vendor model weights or a provider SLA.'}
        requirements=governance.current(db,service_id)
        body['governance_id']=requirements['id']
        body['governance_sha256']=requirements['content_sha256']
        body['governance_requirements']=requirements['requirements']
        reviews=current_human_reviews(db,run['id'])
        body['human_review_ids']=[r['id'] for r in reviews]
        body['human_review_sha256']=content_hash(reviews)
        db.execute('INSERT INTO service_policies VALUES(?,?,?,?,?,?,?,?,?,?)',(ident,service_id,store.actor(),service['team_id'],version,data['decision_id'],data['run_id'],now(),content_hash(body),canonical(body)))
        store.audit_event(db,'policy.created',{'service_id':service_id,'policy_id':ident,'version':version,'content_sha256':content_hash(body)},service['team_id'])
    return get_service(service_id)


def valid_reviewer(db,team,author,creator):
    member=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team,author)).fetchone()
    return bool(member and member['role'] in {'owner','reviewer'} and author!=creator)


def policy_gates(db,policy):
    body=policy['configuration'];gates=[]
    def gate(code,passed,message):gates.append({'code':code,'passed':bool(passed),'message':message})
    gate('policy_integrity',policy['integrity_valid'],'Immutable policy checksum matches its stored content.')
    service=db.execute('SELECT * FROM services WHERE id=?',(policy['service_id'],)).fetchone()
    responsible=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(policy['team_id'],service['owner'])).fetchone() if service else None
    gate('service_owner_current',responsible and responsible['role'] in {'owner','editor'},'The service owner must remain an eligible member of this team.')
    decision=db.execute('SELECT * FROM decisions WHERE id=?',(policy['decision_id'],)).fetchone()
    run=db.execute('SELECT * FROM runs WHERE id=?',(policy['run_id'],)).fetchone()
    same=decision and run and decision['team_id']==policy['team_id']==run['team_id']
    gate('same_workspace',same,'Decision and benchmark remain in this service team.')
    if not same:return {'valid':False,'checks':gates,'checked_at':now()}
    gate('decision_integrity',content_hash(json.loads(decision['body']))==decision['content_sha256']==body['decision_sha256'],'Exact frozen decision content is intact.')
    gate('run_integrity',content_hash(json.loads(run['body']))==run['content_sha256']==body['run_sha256'],'Exact frozen benchmark content is intact.')
    current=governance.current(db,policy['service_id'])
    frozen=body.get('governance_requirements') or governance.LEGACY
    legacy=not body.get('governance_id') and current and current['legacy_compatibility']
    gate('governance_version',legacy or (current and current['integrity_valid'] and current['id']==body.get('governance_id') and current['content_sha256']==body.get('governance_sha256')),
         'The policy must bind the current immutable governance revision; changing requirements requires a newly reviewed policy.')
    decision_votes=[dict(r) for r in db.execute('SELECT * FROM approvals WHERE decision_id=? ORDER BY rowid',(decision['id'],))]
    decision_quorum=governance.approvals(db,decision_votes,policy['team_id'],decision['owner'],frozen['decision_approvals'])
    policy_quorum=governance.approvals(db,policy['reviews'],policy['team_id'],policy['owner'],frozen['policy_approvals'],policy['content_sha256'])
    gate('decision_independent_approval',decision_quorum['valid'],
         'Decision approval quorum: '+str(decision_quorum['approved_count'])+'/'+str(decision_quorum['required'])+' current independent people, with no active objections.')
    gate('policy_independent_approval',policy_quorum['valid'],
         'Policy approval quorum: '+str(policy_quorum['approved_count'])+'/'+str(policy_quorum['required'])+' current independent people, with no active objections.')
    audit=store.audit_integrity(db,policy['team_id'])
    gate('audit_integrity',audit['valid'],'The complete scoped audit chain must verify before publication.')
    problems=pin_binding_issues(body,decision,run)
    gate('evidence_binding',not problems,'Each model pin matches both the decision and the run evidence.' if not problems else '; '.join(problems))
    result=json.loads(run['body']);cases=result.get('cases') or [];mids={p['model_id'] for p in body['model_pins']}
    human=current_human_reviews(db,run['id'])
    gate('human_review_version',content_hash(human)==body.get('human_review_sha256'),'Human grade revisions must match the evidence frozen with this policy; new ratings require a policy revision.')
    graded={(r['case_index'],r['model_id']) for r in human}
    completed=bool(cases) and result.get('run_status') in ('completed','awaiting_review')
    exact_identity=True
    for case_index,case in enumerate(cases):
        rows={r.get('requested_model'):r for r in case.get('results',[]) if isinstance(r,dict)}
        for mid in mids:
            r=rows.get(mid) or {}
            effective=r.get('model')
            exact_identity=exact_identity and isinstance(effective,str) and effective.removesuffix(':free')==mid.removesuffix(':free')
            has_grade=((case_index,mid) in graded) if case.get('grading')=='human' else r.get('evaluation_status')=='completed' and isinstance(r.get('quality_score'),(float,int)) and not isinstance(r.get('quality_score'),bool)
            completed=completed and r.get('success') is True and not r.get('truncated') and has_grade
    gate('complete_benchmark',completed,'All pinned models need successful, non-truncated, graded responses for every case. Human runs must have frozen ratings for every response.')
    gate('effective_model_identity',exact_identity,'Every successful response must report the exact pinned model identity; only the documented free endpoint suffix is equivalent.')
    gate('fixed_model_ids','openrouter/free' not in mids,'Router aliases cannot serve as a fixed model version.')
    assessment=governance.evidence_gates(frozen,result,run,human,mids,legacy=bool(legacy or current and current['legacy_compatibility']))
    gates.extend(assessment['checks'])
    pins=registry.check_pins(body['model_pins'],frozen.get('maximum_catalog_age_seconds',86400))
    gate('current_model_pins',pins['valid'],'Current model versions/hashes must match, remain listed, not expired, and have catalog observations no older than one day.')
    return {'valid':all(g['passed'] for g in gates),'checks':gates,'pin_checks':pins,'checked_at':now(),
            'decision_quorum':decision_quorum,'policy_quorum':policy_quorum,'evidence_assessment':assessment,
            'governance':current,'audit_integrity':audit}


def review_policy(service_id,policy_id,status,note):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        policy=store.authorize(db,db.execute('SELECT * FROM service_policies WHERE id=? AND service_id=?',(policy_id,service_id)).fetchone(),{'owner','reviewer'})
        if policy['owner']==store.actor():raise ServiceError('independent_review_required','Policy authors cannot approve their own configuration.',http_status=409)
        db.execute('INSERT INTO policy_reviews VALUES(?,?,?,?,?,?,?)',(uuid.uuid4().hex,policy_id,store.actor(),now(),status,note,policy['content_sha256']))
        store.audit_event(db,'policy.'+status,{'policy_id':policy_id,'content_sha256':policy['content_sha256']},policy['team_id'])
    return get_service(service_id)


def activate(service_id,policy_id):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE');service=writable_service(db,service_id)
        row=db.execute('SELECT * FROM service_policies WHERE id=? AND service_id=?',(policy_id,service_id)).fetchone()
        if not row:store.fail_missing()
        policy=decode_policy(db,row)
        if not policy['gates']['valid']:
            failed=[g for g in policy['gates']['checks'] if not g['passed']]
            raise ServiceError('activation_gates_failed','Policy activation blocked: '+ '; '.join(g['message'] for g in failed)+' The previous active policy was retained.',', '.join(g['code'] for g in failed),http_status=409)
        db.execute('UPDATE services SET active_policy_id=? WHERE id=?',(policy_id,service_id))
        store.audit_event(db,'policy.activated',{'service_id':service_id,'policy_id':policy_id,'content_sha256':policy['content_sha256']},service['team_id'])
    return get_service(service_id)


def deactivate(service_id,note):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE');service=writable_service(db,service_id)
        db.execute('UPDATE services SET active_policy_id=NULL WHERE id=?',(service_id,))
        store.audit_event(db,'policy.deactivated',{'service_id':service_id,'previous_policy_id':service['active_policy_id'],'note':note},service['team_id'])
    return get_service(service_id)


def transfer_service(service_id,user_id):
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        service=store.authorize(db,db.execute('SELECT * FROM services WHERE id=?',(service_id,)).fetchone(),{'owner'})
        candidate=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(service['team_id'],user_id)).fetchone()
        if not candidate or candidate['role'] not in {'owner','editor'}:raise ServiceError('invalid_service_owner','Choose a current team owner or editor.',http_status=400)
        db.execute('UPDATE services SET owner=? WHERE id=?',(user_id,service_id))
        store.audit_event(db,'service.owner_changed',{'service_id':service_id,'previous_owner':service['owner'],'new_owner':user_id},service['team_id'])
    return get_service(service_id)


def active_policies(team_id):
    if not team_id:return []
    with connect() as db:
        store.team_role(db,team_id)
        rows=db.execute('SELECT p.* FROM services s JOIN service_policies p ON p.id=s.active_policy_id WHERE s.team_id=?',(team_id,)).fetchall()
        return [decode_policy(db,r) for r in rows]

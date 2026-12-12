"""Durable, explicitly enabled schedules for one application process.

No wall-clock work starts unless SCHEDULER_ENABLED=1 and a stored schedule has
been enabled. Missed ticks coalesce. SQLite leases survive process restarts;
they provide at-most-one local claimant, not exactly-once upstream inference.
"""
import asyncio
import json
import os
import uuid
import logging
import time
from datetime import datetime, timezone, timedelta

import accounts
import datasets
import registry
import endpoint_evidence
import operations_store as ops
import review_store as store
import monitor_store
from errors import ServiceError
from provenance import canonical, now
from jobs import prepare

LEASE_SECONDS=1800
_tasks=set()
last_tick_at=None
last_error=None
_last_rule_tick=0.0
MAX_CONSECUTIVE_FAILURES=5


def runtime_enabled():return os.getenv('SCHEDULER_ENABLED','0')=='1'


def later(seconds):return (datetime.now(timezone.utc)+timedelta(seconds=seconds)).isoformat()


def runtime_state(db,identifier):
    row=db.execute('SELECT body FROM schedule_runtime WHERE schedule_id=?',(identifier,)).fetchone()
    return {'consecutive_failures':0,'backoff_seconds':0,'last_success_at':None,'failure_alert_id':None,
            'paused_after_failures':False,**(json.loads(row['body']) if row else {})}


def save_runtime(db,identifier,state):
    db.execute('INSERT INTO schedule_runtime VALUES(?,?) ON CONFLICT(schedule_id) DO UPDATE SET body=excluded.body',
               (identifier,canonical(state)))


def decode(row,db=None):
    item=dict(row);payload=json.loads(item.pop('payload'));item['enabled']=bool(item['enabled'])
    item['payload']=payload.get('request',payload);item['dataset_pin']=payload.get('dataset_pin')
    item['runtime_enabled']=runtime_enabled()
    if db is not None:
        state=runtime_state(db,item['id'])
        item['reliability']={k:v for k,v in state.items() if k!='catalog_baseline'}
        item['reliability']['maximum_consecutive_failures']=MAX_CONSECUTIVE_FAILURES
    return item


def schedules(team_id=None):
    with ops.connect() as db:return [decode(r,db) for r in ops.list_scoped(db,'monitor_schedules',team_id)]


def create(data):
    team=data.get('team_id');kind=data['kind'];payload=data['payload']
    if kind=='benchmark':
        request,dataset,total=prepare('benchmark',{**payload,'team_id':team},require_key=False)
        if payload.get('team_id') not in (None,team):raise ServiceError('scope_mismatch','Benchmark schedule team must match the request team.',http_status=400)
        payload={'request':request.model_dump(),'dataset_pin':{'id':dataset['id'],'version':dataset['version'],'sha256':dataset['content_sha256']},'maximum_calls':total}
    else:
        if set(payload)-{'model_ids'}:raise ServiceError('invalid_schedule','Metadata schedules accept model_ids only.',http_status=422)
        mids=payload.get('model_ids',[])
        if not isinstance(mids,list) or len(mids)>12 or any(not isinstance(x,str) for x in mids) or len(set(mids))!=len(mids):raise ServiceError('invalid_schedule','Choose up to 12 distinct model IDs.',http_status=422)
        for mid in mids:endpoint_evidence.endpoint_url(mid)
        payload={'model_ids':mids}
    identifier=uuid.uuid4().hex
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team:store.team_role(db,team,{'owner','editor'})
        if len(ops.list_scoped(db,'monitor_schedules',team))>=20:raise ServiceError('schedule_limit','A workspace supports 20 schedules.',http_status=409)
        db.execute('INSERT INTO monitor_schedules VALUES(?,?,?,?,?,?,?,?,?,?,NULL,NULL,?,NULL,NULL,NULL,NULL)',(identifier,store.actor(),team,data['name'],kind,data['interval_minutes'],int(data['enabled']),canonical(payload),now(),later(data['interval_minutes']*60),'scheduled' if data['enabled'] else 'disabled'))
        store.audit_event(db,'monitor.schedule_created',{'schedule_id':identifier,'kind':kind,'enabled':data['enabled'],'interval_minutes':data['interval_minutes']},team)
    return next(r for r in schedules(team) if r['id']==identifier)


def schedule_writer(db,identifier):
    row=store.authorize(db,db.execute('SELECT * FROM monitor_schedules WHERE id=?',(identifier,)).fetchone(),{'owner','editor'})
    if row['owner']!=store.actor() and store.team_role(db,row['team_id'])!='owner':raise ServiceError('schedule_owner_required','Only its creator or the team owner can change or run a schedule.',http_status=403)
    return row


def enable(identifier,enabled):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');row=schedule_writer(db,identifier)
        if enabled and row['kind']=='benchmark' and row['owner']!=store.actor():
            raise ServiceError('schedule_creator_required','Only the creator can enable calls that use their private dataset, provider key and quota. Team owners can pause them.',http_status=403)
        db.execute('UPDATE monitor_schedules SET enabled=?,next_run_at=?,last_status=? WHERE id=?',(int(enabled),later(row['interval_minutes']*60),'scheduled' if enabled else 'disabled',identifier))
        if enabled:
            state=runtime_state(db,identifier)
            state.update(consecutive_failures=0,backoff_seconds=0,paused_after_failures=False)
            save_runtime(db,identifier,state)
        store.audit_event(db,'monitor.schedule_enabled' if enabled else 'monitor.schedule_disabled',{'schedule_id':identifier},row['team_id']);team=row['team_id']
    return next(r for r in schedules(team) if r['id']==identifier)


def claim(identifier=None,manual=False):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');stamp=now()
        if identifier:
            row=schedule_writer(db,identifier) if manual else db.execute('SELECT * FROM monitor_schedules WHERE id=?',(identifier,)).fetchone()
            if not row:return None
            if manual and row['kind']=='benchmark' and row['owner']!=store.actor():
                raise ServiceError('schedule_creator_required','Only the creator can manually run this benchmark using their private dataset, provider key and quota.',http_status=403)
            if row['lease_until'] and row['lease_until']>stamp:raise ServiceError('schedule_busy','This schedule already has an active execution lease.',http_status=409)
            if not manual and (not row['enabled'] or row['next_run_at']>stamp):return None
        else:
            row=db.execute('SELECT * FROM monitor_schedules WHERE enabled=1 AND next_run_at<=? AND (lease_until IS NULL OR lease_until<=?) ORDER BY next_run_at LIMIT 1',(stamp,stamp)).fetchone()
            if not row:return None
        if row['lease_id'] and row['last_run_id']:
            db.execute('UPDATE schedule_runs SET finished_at=?,status=?,body=? WHERE id=? AND status=?',
                       (stamp,'interrupted',canonical({'error':'The prior execution lease expired after a process interruption. Upstream completion is unknown; this record is not counted as a successful run.'}),row['last_run_id'],'running'))
        lease=uuid.uuid4().hex;run_id=uuid.uuid4().hex
        db.execute('UPDATE monitor_schedules SET lease_until=?,lease_id=?,last_started_at=?,last_status=?,last_error=NULL,last_run_id=?,next_run_at=? WHERE id=?',
                   (later(LEASE_SECONDS),lease,stamp,'running',run_id,later(row['interval_minutes']*60),row['id']))
        db.execute('INSERT INTO schedule_runs VALUES(?,?,?,?,?,NULL,?,?)',(run_id,row['id'],row['owner'],row['team_id'],stamp,'running','{}'))
        return {**dict(row),'lease_id':lease,'last_run_id':run_id}


def owner_valid(schedule):
    if schedule['owner']=='local' and accounts.enabled():return False
    if schedule['owner']!='local':
        with accounts.db() as db:
            if not db.execute('SELECT 1 FROM users WHERE id=?',(schedule['owner'],)).fetchone():return False
    if schedule['team_id']:
        with ops.connect() as db:
            row=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(schedule['team_id'],schedule['owner'])).fetchone()
            if not row or row['role'] not in {'owner','editor'}:return False
    return True


def finish(schedule,status,result,error=None,disable=False):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');stamp=now()
        row=db.execute('SELECT lease_id FROM monitor_schedules WHERE id=?',(schedule['id'],)).fetchone()
        if not row or row['lease_id']!=schedule['lease_id']:return
        state=runtime_state(db,schedule['id'])
        if status in ('failed','interrupted'):
            failures=state['consecutive_failures']+1
            base=schedule['interval_minutes']*60
            delay=max(base,min(base*2**min(failures,8),86400))
            paused=failures>=MAX_CONSECUTIVE_FAILURES
            state.update(consecutive_failures=failures,backoff_seconds=delay,paused_after_failures=paused)
            disable=disable or paused
            db.execute('UPDATE monitor_schedules SET next_run_at=? WHERE id=?',(later(delay),schedule['id']))
            if paused:
                error=(error or 'Scheduled operation failed.')+' Paused after five consecutive failures; inspect and explicitly re-enable.'
        elif status=='completed':
            state.update(consecutive_failures=0,backoff_seconds=0,last_success_at=stamp,paused_after_failures=False)
            alert_id=state.get('failure_alert_id')
            if alert_id:
                resolution={'schedule_id':schedule['id'],'run_id':schedule['last_run_id'],
                    'note':'A later execution completed. This records recovery of this schedule, not provider-wide health.'}
                db.execute('INSERT OR IGNORE INTO monitor_alert_resolutions VALUES(?,?,?)',(alert_id,stamp,canonical(resolution)))
                store.audit_event(db,'monitor.schedule_recovered',{'schedule_id':schedule['id'],'alert_id':alert_id,'run_id':schedule['last_run_id']},schedule['team_id'])
                state['failure_alert_id']=None
        save_runtime(db,schedule['id'],state)
        db.execute('UPDATE monitor_schedules SET last_finished_at=?,last_status=?,last_error=?,lease_until=NULL,lease_id=NULL,enabled=CASE WHEN ? THEN 0 ELSE enabled END WHERE id=?',
                   (stamp,status,error,int(disable),schedule['id']))
        db.execute('UPDATE schedule_runs SET finished_at=?,status=?,body=? WHERE id=?',(stamp,status,canonical(result),schedule['last_run_id']))
        db.execute('DELETE FROM schedule_runs WHERE schedule_id=? AND id NOT IN (SELECT id FROM schedule_runs WHERE schedule_id=? ORDER BY started_at DESC LIMIT 100)',(schedule['id'],schedule['id']))
        store.audit_event(db,'monitor.schedule_finished',{'schedule_id':schedule['id'],'run_id':schedule['last_run_id'],'status':status,'disabled':disable},schedule['team_id'])


async def execute_claimed(schedule,manager):
    token=accounts.owner.set(schedule['owner'])
    try:
        if not owner_valid(schedule):
            finish(schedule,'disabled',{},'Creator no longer has an eligible workspace role.',True)
            return {'status':'disabled','reason':'creator_access_revoked'}
        payload=json.loads(schedule['payload']);details={}
        if schedule['kind']=='catalog_refresh':
            with ops.connect() as db:prior=runtime_state(db,schedule['id'])
            before=prior.get('catalog_baseline')
            if before is None:before=list(registry.cached_models or [])
            rows=await registry.get_cached_models(force=True)
            if registry.last_refresh_error:raise ServiceError('catalog_refresh_failed',registry.last_refresh_error,http_status=503)
            details={'snapshot_id':registry.snapshot_id,'observed_at':registry.fetched_at,'count':len(rows),'endpoint_observations':[]}
            for mid in payload.get('model_ids',[]):
                result=await endpoint_evidence.get_evidence(mid,refresh=True)
                if result['stale']:raise ServiceError('endpoint_evidence_stale','A watched provider endpoint refresh returned stale evidence.',http_status=503)
                details['endpoint_observations'].append({'model_id':mid,'version':result['version'],'observed_at':result['observed_at'],'content_sha256':result['content_sha256']})
            monitor_store.catalog_changes_alert(schedule,before,rows,schedule['last_run_id'])
            watched=set(payload.get('model_ids') or [])
            fields=('id','catalog_version','catalog_sha256',*monitor_store.CATALOG_PRICE_FIELDS,'currency')
            baseline=[{k:r.get(k) for k in fields} for r in rows if r['id'] in watched]
            with ops.connect() as db:
                state=runtime_state(db,schedule['id'])
                state.update(catalog_baseline=baseline,catalog_baseline_observed_at=registry.fetched_at)
                save_runtime(db,schedule['id'],state)
        else:
            if manager.busy():
                finish(schedule,'deferred',{},'Another interactive run is active; next interval will retry.')
                return {'status':'deferred'}
            request=payload['request'];dataset=datasets.get_dataset(request['dataset_id']);pin=payload['dataset_pin']
            if not dataset or dataset.get('content_sha256')!=pin['sha256'] or dataset.get('version')!=pin['version']:
                raise ServiceError('dataset_pin_changed','The frozen dataset version is no longer available.',http_status=409)
            await registry.get_cached_models()
            result=await manager.run_sync('benchmark',request)
            details={'benchmark_run_id':result.get('run_id'),'run_status':result.get('run_status'),'dataset_id':request['dataset_id'],'dataset_sha256':pin['sha256'],'model_ids':request['model_ids']}
            for row in result.get('summary',[]):
                metric={'model_id':row['model'],'source':'scheduled-benchmark:'+schedule['id'],
                        'quality':row.get('mean_quality') if row.get('eligible_for_ranking') else None,
                        'quality_scale':'dataset-sha256:'+pin['sha256'],
                        'latency_seconds':row.get('mean_latency'),'cost_usd':row.get('generation_cost'),
                        'observed_at':result.get('created_at') or now(),'team_id':schedule['team_id'],
                        'external_id':'schedule:'+schedule['last_run_id']+':'+row['model']}
                if any(metric[k] is not None for k in ('quality','latency_seconds','cost_usd')):store.observe(metric)
            if result.get('run_status') not in ('completed','awaiting_review'):
                raise ServiceError('scheduled_benchmark_incomplete','The scheduled benchmark completed with missing or failed responses.',http_status=502)
            monitor_store.evaluate_rules(schedule['team_id'])
        finish(schedule,'completed',details)
        return {'status':'completed',**details}
    except asyncio.CancelledError:
        finish(schedule,'interrupted',{},'Server stopped while this run was active. An upstream request may have completed; the interval is not replayed immediately.')
        monitor_store.record_schedule_alert(schedule,'Server stopped during execution; upstream completion is unknown.',schedule['last_run_id'])
        raise
    except Exception as exc:
        message=exc.message if isinstance(exc,ServiceError) else 'Scheduled operation failed; inspect server logs and configuration.'
        finish(schedule,'failed',{'error':message},message)
        monitor_store.record_schedule_alert(schedule,message,schedule['last_run_id'])
        return {'status':'failed','error':message}
    finally:accounts.owner.reset(token)


async def run_now(identifier,manager):
    schedule=claim(identifier,manual=True)
    # Inference requires creator authorization. Team owners can run shared public
    # metadata checks or pause a benchmark, but cannot spend another member's quota.
    task=asyncio.create_task(execute_claimed(schedule,manager));_tasks.add(task);task.add_done_callback(_tasks.discard)
    return {'schedule_id':identifier,'run_id':schedule['last_run_id'],'status':'running','poll_url':'/monitor/schedules/'+identifier+'/runs'}


def history(identifier):
    with ops.connect() as db:
        store.authorize(db,db.execute('SELECT * FROM monitor_schedules WHERE id=?',(identifier,)).fetchone())
        rows=[]
        for r in db.execute('SELECT * FROM schedule_runs WHERE schedule_id=? ORDER BY started_at DESC LIMIT 100',(identifier,)):
            row=dict(r);row['result']=json.loads(row.pop('body'));rows.append(row)
        return rows


async def loop(manager):
    global last_tick_at,last_error,_last_rule_tick
    while True:
        if runtime_enabled():
            try:
                if time.monotonic()-_last_rule_tick>=60:
                    await asyncio.to_thread(monitor_store.tick_all_scopes)
                    _last_rule_tick=time.monotonic()
                claimed=claim()
                if claimed:await execute_claimed(claimed,manager)
                last_tick_at=now();last_error=None
            except asyncio.CancelledError:raise
            except Exception as exc:
                last_error='The scheduler could not complete this tick. Check storage and worker configuration.'
                logging.getLogger(__name__).warning('Scheduler tick failed: %s',type(exc).__name__)
        await asyncio.sleep(10)


async def shutdown():
    for task in list(_tasks):task.cancel()
    if _tasks:await asyncio.gather(*list(_tasks),return_exceptions=True)

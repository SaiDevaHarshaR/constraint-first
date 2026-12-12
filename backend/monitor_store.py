"""Scoped persisted alert rules and acknowledgements over submitted observations."""
import json
import uuid
from statistics import mean
from datetime import datetime,timezone,timedelta
import operations_store as ops
import review_store as store
from errors import ServiceError
from provenance import canonical, content_hash, now


def decode_rule(row):
    item=dict(row);item.update(json.loads(item.pop('body')));item['enabled']=bool(item['enabled']);return item


def rules(team_id=None):
    with ops.connect() as db:return [decode_rule(r) for r in ops.list_scoped(db,'monitor_rules',team_id)]


def create_rule(data):
    team=data.get('team_id');identifier=uuid.uuid4().hex
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team:store.team_role(db,team,{'owner','editor'})
        if len(ops.list_scoped(db,'monitor_rules',team))>=100:raise ServiceError('rule_limit','A workspace supports 100 monitoring rules.',http_status=409)
        body={k:v for k,v in data.items() if k not in ('team_id','name','enabled')}
        db.execute('INSERT INTO monitor_rules VALUES(?,?,?,?,?,?,?)',(identifier,store.actor(),team,data['name'],now(),int(data['enabled']),canonical(body)))
        store.audit_event(db,'monitor.rule_created',{'rule_id':identifier,'name':data['name'],'enabled':data['enabled']},team)
    evaluate_rules(team)
    return {'rule':next(r for r in rules(team) if r['id']==identifier)}


def set_enabled(identifier,enabled):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row=store.authorize(db,db.execute('SELECT * FROM monitor_rules WHERE id=?',(identifier,)).fetchone(),{'owner','editor'})
        db.execute('UPDATE monitor_rules SET enabled=? WHERE id=?',(int(enabled),identifier))
        store.audit_event(db,'monitor.rule_enabled' if enabled else 'monitor.rule_disabled',{'rule_id':identifier},row['team_id']);team=row['team_id']
    if enabled:evaluate_rules(team)
    return {'rule':next(r for r in rules(team) if r['id']==identifier)}


def _record_state(db,rule,team_id,group,detail,crossed,status='ok'):
    key=content_hash({'rule_id':rule['id'],'group':group})
    previous=db.execute('SELECT * FROM monitor_rule_states WHERE state_key=?',(key,)).fetchone()
    active=bool(previous and previous['active']);alert_id=previous['last_alert_id'] if previous else None;created=[]
    if crossed and not active:
        count=db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE team_id IS ? AND (team_id IS NOT NULL OR owner=?)',(team_id,store.actor())).fetchone()[0]
        if count>=5000:
            detail['monitoring_warning']='Alert archive limit reached; this breach is visible in rule state but cannot create another inbox record.'
            db.execute('INSERT INTO monitor_rule_states VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(state_key) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,body=excluded.body',
                       (key,rule['id'],rule['owner'],team_id,'capacity_blocked',0,None,now(),canonical(detail)))
            return []
        alert_id=uuid.uuid4().hex
        fingerprint=content_hash({'state':key,'last_observation':detail.get('last_observation_id'),'previous_alert':previous['last_alert_id'] if previous else None,'period_start':detail.get('period_start')})
        db.execute('INSERT INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',
                   (alert_id,rule['owner'],team_id,rule['id'],detail.get('model_id') or '*',rule['metric'],now(),fingerprint,canonical(detail)))
        store.audit_event(db,'monitor.alert_opened',{'alert_id':alert_id,'rule_id':rule['id'],'metric':rule['metric']},team_id)
        created.append(alert_id);active=True
    elif not crossed and active and status!='insufficient_data':
        resolution={'rule_id':rule['id'],'state_key':key,'value':detail.get('recent'),'threshold':rule['threshold'],
                    'note':'The currently observed window no longer crosses this rule. This is not a guarantee of future recovery.'}
        db.execute('INSERT OR IGNORE INTO monitor_alert_resolutions VALUES(?,?,?)',(alert_id,now(),canonical(resolution)))
        store.audit_event(db,'monitor.alert_recovered',{'alert_id':alert_id,'rule_id':rule['id'],'metric':rule['metric']},team_id)
        active=False
    state='alerting' if crossed else status
    if status=='insufficient_data':detail['note']='Not enough measurements to evaluate this rule. Prior active alerts are not cleared by missing data.'
    db.execute('INSERT INTO monitor_rule_states VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(state_key) DO UPDATE SET status=excluded.status,active=excluded.active,last_alert_id=excluded.last_alert_id,updated_at=excluded.updated_at,body=excluded.body',
               (key,rule['id'],rule['owner'],team_id,state,int(active),alert_id,now(),canonical(detail)))
    return created


def _spend(db,rule,team_id):
    stamp=datetime.now(timezone.utc)
    start=stamp.replace(day=1,hour=0,minute=0,second=0,microsecond=0) if rule.get('period','calendar_month')=='calendar_month' else stamp-timedelta(hours=24)
    where=['team_id=?'] if team_id else ['team_id IS NULL','owner=?'];params=[team_id or store.actor()]
    where+=['observed_at>=?','observed_at<=?'];params += [start.isoformat(),stamp.isoformat()]
    for key in ('model_id','source'):
        if rule.get(key):where.append(key+'=?');params.append(rule[key])
    row=db.execute('SELECT COUNT(*) n,COUNT(cost_usd) known_costs,SUM(cost_usd) total,MAX(observed_at) last_at FROM observations WHERE '+' AND '.join(where),params).fetchone()
    total=row['total'];known=row['known_costs'];unknown=row['n']-known
    detail={'rule_name':rule['name'],'model_id':rule.get('model_id') or '*','metric':'cumulative_cost_usd',
            'source':rule.get('source') or 'all submitted sources in this workspace','quality_scale':None,
            'period':rule.get('period','calendar_month'),'period_start':start.isoformat(),'period_end':stamp.isoformat(),
            'recent':total,'observed_spend_usd':total,'known_cost_observations':known,'unknown_cost_observations':unknown,
            'threshold':rule['threshold'],'direction':'above','last_observed_at':row['last_at'],
            'last_observation_id':content_hash({'n':row['n'],'total':total,'last':row['last_at']}),
            'coverage':'partial' if unknown else 'submitted_known_costs_only',
            'note':'Sum of individually submitted cost events in this UTC window. Missing cost is unknown; unreported provider charges are not included. Use idempotent event IDs and avoid sending both summaries and their underlying events.'}
    # A conservative lower bound may breach budget even with unknown charges. It
    # cannot establish recovery while missing charges remain in the window.
    crossed=known>0 and total>=rule['threshold']
    status='insufficient_data' if not known or (unknown and not crossed) else 'ok'
    return _record_state(db,rule,team_id,{'aggregate':'spend'},detail,crossed,status)


def evaluate_rules(team_id=None):
    """Persist threshold episodes and recoveries; cumulative spend uses the full scoped window."""
    created=[]
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        configured=[decode_rule(r) for r in ops.list_scoped(db,'monitor_rules',team_id) if r['enabled']]
        if team_id:
            store.team_role(db,team_id)
            observations=[dict(r) for r in db.execute('SELECT * FROM observations WHERE team_id=? ORDER BY observed_at DESC,id DESC LIMIT 5000',(team_id,))]
        else:
            observations=[dict(r) for r in db.execute('SELECT * FROM observations WHERE owner=? AND team_id IS NULL ORDER BY observed_at DESC,id DESC LIMIT 5000',(store.actor(),))]
        for rule in configured:
            if rule['metric']=='cumulative_cost_usd':
                created+=_spend(db,rule,team_id);continue
            groups={};metric=rule['metric']
            for row in reversed(observations):
                if row.get(metric) is None:continue
                if rule.get('model_id') and row['model_id']!=rule['model_id']:continue
                if rule.get('source') and row['source']!=rule['source']:continue
                if metric=='quality' and row['quality_scale']!=rule['quality_scale']:continue
                groups.setdefault((row['model_id'],row['source'],row['quality_scale'] or ''),[]).append(row)
            for (model,source,scale),rows in groups.items():
                group={'model_id':model,'source':source,'quality_scale':scale}
                if len(rows)<rule['minimum_samples']:
                    detail={'model_id':model,'source':source,'quality_scale':scale,'samples':len(rows),'required':rule['minimum_samples'],'recent':None}
                    created+=_record_state(db,rule,team_id,group,detail,False,'insufficient_data');continue
                width=min(rule['window_size'],len(rows)//2)
                recent=rows[-width:];baseline=rows[-2*width:-width]
                before=mean(r[metric] for r in baseline);after=mean(r[metric] for r in recent)
                change_pct=(after-before)/abs(before)*100 if before else None
                direction=rule['direction'];threshold=rule['threshold']
                crossed=(direction=='increase_percent' and change_pct is not None and change_pct>threshold) or (direction=='decrease_points' and before-after>threshold) or (direction=='above' and after>threshold) or (direction=='below' and after<threshold)
                detail={'rule_name':rule['name'],'model_id':model,'metric':metric,'source':source,'quality_scale':scale or None,
                        'baseline':before,'recent':after,'change_pct':change_pct,'direction':direction,'threshold':threshold,
                        'baseline_n':len(baseline),'recent_n':len(recent),'first_baseline_at':baseline[0]['observed_at'],
                        'last_observed_at':rows[-1]['observed_at'],'last_observation_id':rows[-1]['id'],'observation_ids':[r['id'] for r in baseline+recent],
                        'note':'Descriptive threshold crossing in adjacent disjoint windows. This does not establish causality or statistical significance; workload changes can explain it.'}
                created+=_record_state(db,rule,team_id,group,detail,crossed)
    return created


def status(team_id=None):
    import scheduler
    with ops.connect() as db:
        configured=[decode_rule(r) for r in ops.list_scoped(db,'monitor_rules',team_id)]
        if team_id:store.team_role(db,team_id)
        where='team_id=?' if team_id else 'team_id IS NULL AND owner=?';param=team_id or store.actor()
        rows=db.execute('SELECT * FROM monitor_rule_states WHERE '+where+' ORDER BY updated_at DESC',(param,)).fetchall()
        states=[]
        for r in rows:
            entry=dict(r);entry['active']=bool(entry['active']);entry['details']=json.loads(entry.pop('body'));states.append(entry)
        schedules=[scheduler.decode(r) for r in ops.list_scoped(db,'monitor_schedules',team_id)]
        observed=db.execute('SELECT MAX(observed_at) stamp,COUNT(*) n FROM observations WHERE '+where,(param,)).fetchone()
    return {'runtime_enabled':scheduler.runtime_enabled(),'worker_last_tick_at':scheduler.last_tick_at,'worker_last_error':scheduler.last_error,'rules':configured,'states':states,'schedules':schedules,
            'observations':{'count':observed['n'],'last_observed_at':observed['stamp']},
            'summary':{'configured_rules':len(configured),'enabled_rules':sum(r['enabled'] for r in configured),
                       'alerting_groups':sum(r['active'] for r in states),'insufficient_groups':sum(r['status']=='insufficient_data' for r in states),
                       'enabled_schedules':sum(r['enabled'] for r in schedules),'failed_schedules':sum(r['last_status'] in ('failed','interrupted','disabled') and r.get('last_error') is not None for r in schedules)},
            'note':'Persisted observations, rule episodes and schedule outcomes. An enabled setting is not proof that an external endpoint or sleeping host is healthy.'}


def alerts(team_id=None,include_acknowledged=False,include_resolved=False):
    with ops.connect() as db:
        rows=ops.list_scoped(db,'monitor_alerts',team_id,1000)
        result=[]
        for r in rows:
            if not include_acknowledged and r['acknowledged_at']:continue
            resolution=db.execute('SELECT * FROM monitor_alert_resolutions WHERE alert_id=?',(r['id'],)).fetchone()
            if resolution and not include_resolved:continue
            item=dict(r);item['details']=json.loads(item.pop('body'));item['resolution']={**dict(resolution),'details':json.loads(resolution['body'])} if resolution else None
            if item['resolution']:item['resolution'].pop('body',None)
            item['state']='recovered' if resolution else 'acknowledged' if r['acknowledged_at'] else 'open';result.append(item)
        return result


def acknowledge(identifier,note):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row=store.authorize(db,db.execute('SELECT * FROM monitor_alerts WHERE id=?',(identifier,)).fetchone(),{'owner','editor','reviewer'})
        if not row['acknowledged_at']:
            db.execute('UPDATE monitor_alerts SET acknowledged_at=?,acknowledged_by=?,acknowledgement_note=? WHERE id=?',(now(),store.actor(),note,identifier))
            store.audit_event(db,'monitor.alert_acknowledged',{'alert_id':identifier,'note':note},row['team_id'])
        row=dict(db.execute('SELECT * FROM monitor_alerts WHERE id=?',(identifier,)).fetchone());row['details']=json.loads(row.pop('body'))
    return row


def record_schedule_alert(schedule,message,run_id):
    """Persist failed scheduled operations in the same inbox without outbound messaging."""
    ident=uuid.uuid4().hex
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        details={'schedule_id':schedule['id'],'schedule_name':schedule['name'],'run_id':run_id,'message':message,
                 'note':'No automatic notification was sent. Inspect the schedule record before enabling another run.'}
        digest=content_hash({'schedule_run':run_id})
        db.execute('INSERT OR IGNORE INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',(ident,schedule['owner'],schedule['team_id'],None,'','schedule_failure',now(),digest,canonical(details)))
        store.audit_event(db,'monitor.schedule_alert',{'alert_id':ident,'schedule_id':schedule['id'],'run_id':run_id},schedule['team_id'])


def catalog_changes_alert(schedule,before,after,run_id):
    old={m['id']:m for m in before};new={m['id']:m for m in after}
    watched=json.loads(schedule['payload']).get('model_ids') or []
    changes=[]
    for mid in watched:
        a=old.get(mid);b=new.get(mid)
        if a and (b is None or a.get('catalog_sha256')!=b.get('catalog_sha256')):
            changes.append({'model_id':mid,'before_version':a.get('catalog_version'),'after_version':b.get('catalog_version') if b else None,
                            'before_sha256':a.get('catalog_sha256'),'after_sha256':b.get('catalog_sha256') if b else None,
                            'change':'metadata_changed' if b else 'absent_from_observed_catalog'})
    if not changes:return
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');ident=uuid.uuid4().hex
        details={'schedule_id':schedule['id'],'run_id':run_id,'changes':changes,
                 'note':'Observed metadata changed. Missing listing is not a confirmed deprecation. Review active policy pins before consuming the new record.'}
        db.execute('INSERT OR IGNORE INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',(ident,schedule['owner'],schedule['team_id'],None,'','catalog_change',now(),content_hash({'catalog_schedule_run':run_id}),canonical(details)))
        store.audit_event(db,'monitor.catalog_changed',{'alert_id':ident,'schedule_id':schedule['id'],'changed_models':[c['model_id'] for c in changes]},schedule['team_id'])


def tick_all_scopes():
    """Recheck time windows without inference; used only by the enabled scheduler."""
    import accounts
    with ops.connect() as db:
        scopes=db.execute('SELECT DISTINCT owner,team_id FROM monitor_rules WHERE enabled=1').fetchall()
        identities=[];seen=set()
        for row in scopes:
            team=row['team_id'];owner=row['owner']
            if team:
                member=db.execute("SELECT user_id FROM team_members WHERE team_id=? AND role='owner' LIMIT 1",(team,)).fetchone()
                if not member:continue
                owner=member['user_id']
            if (owner,team) in seen:continue
            seen.add((owner,team));identities.append((owner,team))
    completed=0
    for owner,team in identities:
        if owner=='local' and accounts.enabled():continue
        if owner!='local':
            with accounts.db() as db:
                if not db.execute('SELECT 1 FROM users WHERE id=?',(owner,)).fetchone():continue
        token=accounts.owner.set(owner)
        try:evaluate_rules(team);completed+=1
        finally:accounts.owner.reset(token)
    return completed

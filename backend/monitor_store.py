"""Scoped persisted alert rules and acknowledgements over submitted observations."""
import json
import uuid
from statistics import mean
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


def evaluate_rules(team_id=None):
    """Evaluate disjoint adjacent windows; mixed sources/scales are never pooled."""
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
            groups={};metric=rule['metric']
            for row in reversed(observations):
                if row.get(metric) is None:continue
                if rule.get('model_id') and row['model_id']!=rule['model_id']:continue
                if rule.get('source') and row['source']!=rule['source']:continue
                if metric=='quality' and row['quality_scale']!=rule['quality_scale']:continue
                groups.setdefault((row['model_id'],row['source'],row['quality_scale'] or ''),[]).append(row)
            for (model,source,scale),rows in groups.items():
                if len(rows)<rule['minimum_samples']:continue
                width=min(rule['window_size'],len(rows)//2)
                if not width:continue
                recent=rows[-width:];baseline=rows[-2*width:-width]
                before=mean(r[metric] for r in baseline);after=mean(r[metric] for r in recent)
                change_pct=(after-before)/abs(before)*100 if before else None
                direction=rule['direction'];threshold=rule['threshold']
                crossed=(direction=='increase_percent' and change_pct is not None and change_pct>threshold) or (direction=='decrease_points' and before-after>threshold) or (direction=='above' and after>threshold) or (direction=='below' and after<threshold)
                if not crossed:continue
                fingerprint=content_hash({'rule':rule['id'],'model':model,'source':source,'scale':scale,'last_observation':rows[-1]['id']})
                if db.execute('SELECT 1 FROM monitor_alerts WHERE fingerprint=?',(fingerprint,)).fetchone():continue
                count=db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE team_id IS ? AND (team_id IS NOT NULL OR owner=?)',(team_id,store.actor())).fetchone()[0]
                if count>=5000:continue
                ident=uuid.uuid4().hex
                detail={'rule_name':rule['name'],'model_id':model,'metric':metric,'source':source,'quality_scale':scale or None,
                        'baseline':before,'recent':after,'change_pct':change_pct,'direction':direction,'threshold':threshold,
                        'baseline_n':len(baseline),'recent_n':len(recent),'first_baseline_at':baseline[0]['observed_at'],
                        'last_observed_at':rows[-1]['observed_at'],'observation_ids':[r['id'] for r in baseline+recent],
                        'note':'Descriptive threshold crossing in adjacent disjoint windows. This does not establish causality or statistical significance; workload changes can explain it.'}
                db.execute('INSERT INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',(ident,rule['owner'],team_id,rule['id'],model,metric,now(),fingerprint,canonical(detail)))
                store.audit_event(db,'monitor.alert_opened',{'alert_id':ident,'rule_id':rule['id'],'model_id':model,'metric':metric},team_id)
                created.append(ident)
    return created


def alerts(team_id=None,include_acknowledged=False):
    with ops.connect() as db:
        rows=ops.list_scoped(db,'monitor_alerts',team_id,1000)
        result=[]
        for r in rows:
            if not include_acknowledged and r['acknowledged_at']:continue
            item=dict(r);item['details']=json.loads(item.pop('body'));result.append(item)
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

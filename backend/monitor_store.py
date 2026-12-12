"""Scoped persisted alert rules and acknowledgements over submitted observations."""
import json
import uuid
from statistics import mean
from datetime import datetime,timezone,timedelta
import operations_store as ops
import review_store as store
import monitor_baselines
from errors import ServiceError
from provenance import canonical, content_hash, now

CATALOG_PRICE_FIELDS = ('input_price_per_million', 'output_price_per_million',
                        'cached_read_price_per_million', 'cached_write_price_per_million',
                        'batch_input_price_per_million', 'batch_output_price_per_million',
                        'request_price_usd')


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
        if data.get('baseline_id'):
            baseline=monitor_baselines.get_baseline(db,data['baseline_id'],team)
            reference=baseline['evidence']
            for key in ('metric','model_id','source','quality_scale'):
                expected=reference[key]
                if body.get(key) is not None and body[key]!=expected:
                    raise ServiceError('baseline_series_mismatch','Rule metric, model, source and quality scale must match the captured baseline.',http_status=409)
                body[key]=expected
            body['baseline_sha256']=baseline['content_sha256']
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
    elif not crossed and active and status not in ('insufficient_data','stale_data','integrity_error','capacity_blocked'):
        resolution={'rule_id':rule['id'],'state_key':key,'value':detail.get('recent'),'threshold':rule['threshold'],
                    'note':'The currently observed window no longer crosses this rule. This is not a guarantee of future recovery.'}
        db.execute('INSERT OR IGNORE INTO monitor_alert_resolutions VALUES(?,?,?)',(alert_id,now(),canonical(resolution)))
        store.audit_event(db,'monitor.alert_recovered',{'alert_id':alert_id,'rule_id':rule['id'],'metric':rule['metric']},team_id)
        active=False
    state='alerting' if crossed else status
    if status=='insufficient_data':detail['note']='Not enough measurements to evaluate this rule. Prior active alerts are not cleared by missing data.'
    if status=='stale_data':detail['note']='The most recent measurement is older than this rule permits. Prior alerts remain active until fresh observations establish recovery.'
    db.execute('INSERT INTO monitor_rule_states VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(state_key) DO UPDATE SET status=excluded.status,active=excluded.active,last_alert_id=excluded.last_alert_id,updated_at=excluded.updated_at,body=excluded.body',
               (key,rule['id'],rule['owner'],team_id,state,int(active),alert_id,now(),canonical(detail)))
    return created


def _stale(rule,stamp):
    minutes=rule.get('max_observation_age_minutes')
    if not minutes:return False
    try:return (datetime.now(timezone.utc)-datetime.fromisoformat(stamp.replace('Z','+00:00'))).total_seconds()>minutes*60
    except (ValueError,TypeError,AttributeError):return True


def _crossed(rule,before,after):
    pct=(after-before)/abs(before)*100 if before else None
    direction=rule['direction'];threshold=rule['threshold']
    return ((direction=='increase_percent' and pct is not None and pct>threshold) or
            (direction=='decrease_points' and before-after>threshold) or
            (direction=='above' and after>threshold) or (direction=='below' and after<threshold)),pct


def _rolling_groups(db,rule,team_id):
    """Query each exact series; busy series cannot evict quiet ones from a global tail."""
    metric=rule['metric']
    if metric not in monitor_baselines.METRICS:
        raise ServiceError('unsupported_monitor_metric','This rule uses an unsupported metric.',http_status=409)
    where=['team_id=?'] if team_id else ['team_id IS NULL','owner=?'];args=[team_id or store.actor()]
    where.append(metric+' IS NOT NULL')
    for field in ('model_id','source'):
        if rule.get(field):where.append(field+'=?');args.append(rule[field])
    if metric=='quality':where.append('quality_scale=?');args.append(rule['quality_scale'])
    clause=' AND '.join(where)
    found=db.execute('SELECT model_id,source,COALESCE(quality_scale,\'\') series_scale FROM observations WHERE '+clause+
                     ' GROUP BY model_id,source,COALESCE(quality_scale,\'\') LIMIT 1001',args).fetchall()
    if len(found)>1000:return None
    groups={};take=max(2*rule['window_size'],rule['minimum_samples'])
    for group in found:
        key=(group['model_id'],group['source'],group['series_scale'])
        rows=[dict(r) for r in db.execute('SELECT * FROM observations WHERE '+clause+
            ' AND model_id=? AND source=? AND COALESCE(quality_scale,\'\')=? ORDER BY observed_at DESC,rowid DESC LIMIT ?',
            [*args,*key,take])]
        rows.reverse();groups[key]=rows
    return groups


def _fixed_reference(db,rule,team_id):
    baseline=monitor_baselines.get_baseline(db,rule['baseline_id'],team_id)
    ref=baseline['evidence'];metric=rule['metric']
    if rule.get('baseline_sha256')!=baseline['content_sha256']:
        raise ServiceError('baseline_integrity','This rule no longer matches its frozen reference hash.',http_status=409)
    group={'model_id':ref['model_id'],'source':ref['source'],'quality_scale':ref['quality_scale'] or ''}
    where=['team_id=?'] if team_id else ['team_id IS NULL','owner=?'];args=[team_id or store.actor()]
    where+=['model_id=?','source=?','observed_at>?',metric+' IS NOT NULL']
    args+=[ref['model_id'],ref['source'],ref['last_observed_at']]
    if metric=='quality':where.append('quality_scale=?');args.append(ref['quality_scale'])
    rows=[dict(r) for r in db.execute('SELECT * FROM observations WHERE '+' AND '.join(where)+
          ' ORDER BY observed_at DESC,rowid DESC LIMIT ?',[*args,rule['window_size']])]
    rows.reverse()
    detail={'rule_name':rule['name'],'model_id':ref['model_id'],'source':ref['source'],
            'quality_scale':ref['quality_scale'],'metric':metric,'baseline_id':baseline['id'],
            'baseline_sha256':baseline['content_sha256'],'baseline':ref['mean'],'baseline_n':ref['n'],
            'baseline_last_observed_at':ref['last_observed_at'],'recent_n':len(rows),
            'required':rule['minimum_samples'],'recent':mean(r[metric] for r in rows) if rows else None,
            'direction':rule['direction'],'threshold':rule['threshold'],
            'last_observed_at':rows[-1]['observed_at'] if rows else None,
            'last_observation_id':rows[-1]['id'] if rows else None,'observation_ids':[r['id'] for r in rows],
            'note':'Descriptive change from an immutable captured reference to later observations in the same series. It is not a causal or significance test.'}
    if len(rows)<rule['minimum_samples']:
        return _record_state(db,rule,team_id,group,detail,False,'insufficient_data')
    if _stale(rule,rows[-1]['observed_at']):
        return _record_state(db,rule,team_id,group,detail,False,'stale_data')
    if rule['direction']=='increase_percent' and ref['mean']==0:
        detail['calculation_issue']='Percentage increase from a zero baseline is undefined. Use an absolute threshold.'
        return _record_state(db,rule,team_id,group,detail,False,'insufficient_data')
    crossed,pct=_crossed(rule,ref['mean'],detail['recent']);detail['change_pct']=pct
    return _record_state(db,rule,team_id,group,detail,crossed)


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
        if team_id:store.team_role(db,team_id)
        for rule in configured:
            if rule['metric']=='cumulative_cost_usd':
                created+=_spend(db,rule,team_id);continue
            if rule.get('baseline_id'):
                created+=_fixed_reference(db,rule,team_id);continue
            groups=_rolling_groups(db,rule,team_id);metric=rule['metric']
            if groups is None:
                created+=_record_state(db,rule,team_id,{'series_capacity':True},
                    {'rule_name':rule['name'],'model_id':rule.get('model_id'),'recent':None,
                     'note':'This rule matches more than 1,000 separate series. Add an exact model/source filter; no truncated comparison was made.'},False,'capacity_blocked')
                continue
            db.execute('DELETE FROM monitor_rule_states WHERE state_key=? AND active=0',
                       (content_hash({'rule_id':rule['id'],'group':{'series_capacity':True}}),))
            for (model,source,scale),rows in groups.items():
                group={'model_id':model,'source':source,'quality_scale':scale}
                if len(rows)<rule['minimum_samples']:
                    detail={'model_id':model,'source':source,'quality_scale':scale,'samples':len(rows),'required':rule['minimum_samples'],'recent':None}
                    created+=_record_state(db,rule,team_id,group,detail,False,'insufficient_data');continue
                width=min(rule['window_size'],len(rows)//2)
                recent=rows[-width:];baseline=rows[-2*width:-width]
                before=mean(r[metric] for r in baseline);after=mean(r[metric] for r in recent)
                crossed,change_pct=_crossed(rule,before,after)
                direction=rule['direction'];threshold=rule['threshold']
                detail={'rule_name':rule['name'],'model_id':model,'metric':metric,'source':source,'quality_scale':scale or None,
                        'baseline':before,'recent':after,'change_pct':change_pct,'direction':direction,'threshold':threshold,
                        'baseline_n':len(baseline),'recent_n':len(recent),'first_baseline_at':baseline[0]['observed_at'],
                        'last_observed_at':rows[-1]['observed_at'],'last_observation_id':rows[-1]['id'],'observation_ids':[r['id'] for r in baseline+recent],
                        'note':'Descriptive threshold crossing in adjacent disjoint windows. This does not establish causality or statistical significance; workload changes can explain it.'}
                if direction=='increase_percent' and before==0:
                    detail['calculation_issue']='Percentage increase from zero is undefined. Use an absolute threshold.'
                    created+=_record_state(db,rule,team_id,group,detail,False,'insufficient_data')
                elif _stale(rule,rows[-1]['observed_at']):created+=_record_state(db,rule,team_id,group,detail,False,'stale_data')
                else:created+=_record_state(db,rule,team_id,group,detail,crossed)
            pending_group={'pending_series':True}
            if not groups:
                created+=_record_state(db,rule,team_id,pending_group,{'rule_name':rule['name'],
                    'model_id':rule.get('model_id'),'source':rule.get('source'),'recent':None,
                    'required':rule['minimum_samples']},False,'insufficient_data')
            else:
                db.execute('DELETE FROM monitor_rule_states WHERE state_key=? AND active=0',
                    (content_hash({'rule_id':rule['id'],'group':pending_group}),))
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
        schedules=[scheduler.decode(r,db) for r in ops.list_scoped(db,'monitor_schedules',team_id)]
        observed=db.execute('SELECT MAX(observed_at) stamp,COUNT(*) n FROM observations WHERE '+where,(param,)).fetchone()
    return {'runtime_enabled':scheduler.runtime_enabled(),'worker_last_tick_at':scheduler.last_tick_at,'worker_last_error':scheduler.last_error,'rules':configured,'states':states,'schedules':schedules,
            'observations':{'count':observed['n'],'last_observed_at':observed['stamp']},
            'summary':{'configured_rules':len(configured),'enabled_rules':sum(r['enabled'] for r in configured),
                       'alerting_groups':sum(r['active'] for r in states),'insufficient_groups':sum(r['status']=='insufficient_data' for r in states),
                       'stale_groups':sum(r['status']=='stale_data' for r in states),
                       'enabled_schedules':sum(r['enabled'] for r in schedules),'failed_schedules':sum(r['last_status'] in ('failed','interrupted','disabled') and r.get('last_error') is not None for r in schedules)},
            'baselines':monitor_baselines.list_baselines(team_id),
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
    import scheduler
    ident=uuid.uuid4().hex
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        state=scheduler.runtime_state(db,schedule['id'])
        if state.get('failure_alert_id') and not db.execute('SELECT 1 FROM monitor_alert_resolutions WHERE alert_id=?',(state['failure_alert_id'],)).fetchone():return
        count=db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE team_id IS ? AND (team_id IS NOT NULL OR owner=?)',(schedule['team_id'],schedule['owner'])).fetchone()[0]
        if count>=5000:
            state['alert_capacity_blocked']=True;scheduler.save_runtime(db,schedule['id'],state);return
        details={'schedule_id':schedule['id'],'schedule_name':schedule['name'],'run_id':run_id,'message':message,
                 'consecutive_failures':state['consecutive_failures'],'backoff_seconds':state['backoff_seconds'],
                 'note':'One alert per failure episode. Inspect current schedule state for later failed attempts and backoff. No external notification was sent.'}
        digest=content_hash({'schedule_run':run_id})
        db.execute('INSERT OR IGNORE INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',(ident,schedule['owner'],schedule['team_id'],None,'','schedule_failure',now(),digest,canonical(details)))
        state['failure_alert_id']=ident;state['alert_capacity_blocked']=False;scheduler.save_runtime(db,schedule['id'],state)
        store.audit_event(db,'monitor.schedule_alert',{'alert_id':ident,'schedule_id':schedule['id'],'run_id':run_id},schedule['team_id'])


def catalog_changes_alert(schedule,before,after,run_id):
    old={m['id']:m for m in before};new={m['id']:m for m in after}
    watched=json.loads(schedule['payload']).get('model_ids') or []
    changes=[]
    for mid in watched:
        a=old.get(mid);b=new.get(mid)
        if a and (b is None or a.get('catalog_sha256')!=b.get('catalog_sha256')):
            prices={}
            for field in CATALOG_PRICE_FIELDS:
                old_price=a.get(field);new_price=b.get(field) if b else None
                if old_price!=new_price:
                    prices[field]={'before':old_price,'after':new_price,
                         'change_percent':(new_price-old_price)/old_price*100 if isinstance(old_price,(int,float)) and not isinstance(old_price,bool) and old_price>0 and isinstance(new_price,(int,float)) and not isinstance(new_price,bool) else None}
            changes.append({'model_id':mid,'before_version':a.get('catalog_version'),'after_version':b.get('catalog_version') if b else None,
                            'before_sha256':a.get('catalog_sha256'),'after_sha256':b.get('catalog_sha256') if b else None,
                            'price_changes':prices,'currency':(b or a).get('currency') or 'USD',
                            'change':'metadata_changed' if b else 'absent_from_observed_catalog'})
    if not changes:return
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');ident=uuid.uuid4().hex
        if db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE team_id IS ? AND (team_id IS NOT NULL OR owner=?)',(schedule['team_id'],schedule['owner'])).fetchone()[0]>=5000:
            import scheduler
            state=scheduler.runtime_state(db,schedule['id']);state['alert_capacity_blocked']=True
            scheduler.save_runtime(db,schedule['id'],state);return
        details={'schedule_id':schedule['id'],'run_id':run_id,'changes':changes,
                 'note':'Observed metadata changed. Missing listing is not a confirmed deprecation. Review active policy pins before consuming the new record.'}
        inserted=db.execute('INSERT OR IGNORE INTO monitor_alerts VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)',
            (ident,schedule['owner'],schedule['team_id'],None,'','catalog_change',now(),
             content_hash({'catalog_schedule':schedule['id'],'changes':changes}),canonical(details)))
        if not inserted.rowcount:return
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

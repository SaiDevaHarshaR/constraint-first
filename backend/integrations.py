"""Hashed workspace-scoped pull/observation tokens; no arbitrary outbound URLs."""
import hashlib
import json
import re
import secrets
import uuid
from datetime import datetime,timezone,timedelta

import operations_store as ops
import review_store as store
import monitor_store
from errors import ServiceError
from provenance import canonical,now

SCOPES={'policies:read','metrics:read','observations:write'}


def metadata(row):
    item=dict(row);item.pop('secret_hash',None);item['scopes']=json.loads(item['scopes']);return item


def list_tokens(team_id=None):
    with ops.connect() as db:
        rows=ops.list_scoped(db,'integration_tokens',team_id)
        return [metadata(r) for r in rows]


def create_token(data):
    team=data.get('team_id');scopes=set(data['scopes'])
    if not scopes or not scopes<=SCOPES:raise ServiceError('invalid_token_scope','Choose only supported integration scopes.',http_status=422)
    if 'policies:read' in scopes and not team:raise ServiceError('team_scope_required','Approved service policies belong to a team workspace.',http_status=400)
    secret='cf13_'+secrets.token_urlsafe(32);digest=hashlib.sha256(secret.encode()).hexdigest();ident=uuid.uuid4().hex
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team:store.team_role(db,team,{'owner','editor'})
        if len(ops.list_scoped(db,'integration_tokens',team))>=100:raise ServiceError('token_limit','A workspace supports 100 integration token records; revoke unused tokens.',http_status=409)
        db.execute('INSERT INTO integration_tokens VALUES(?,?,?,?,?,?,?,?,NULL,NULL)',(ident,store.actor(),team,data['name'],digest,canonical(sorted(scopes)),now(),(datetime.now(timezone.utc)+timedelta(days=data['expires_in_days'])).isoformat()))
        store.audit_event(db,'integration.token_created',{'token_id':ident,'name':data['name'],'scopes':sorted(scopes)},team)
        row=metadata(db.execute('SELECT * FROM integration_tokens WHERE id=?',(ident,)).fetchone())
    return {'token':secret,'metadata':row,'notice':'Copy this token now. Only its SHA-256 hash is stored, so the secret cannot be retrieved again.'}


def revoke(ident):
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');row=store.authorize(db,db.execute('SELECT * FROM integration_tokens WHERE id=?',(ident,)).fetchone())
        if row['owner']!=store.actor() and store.team_role(db,row['team_id'])!='owner':raise ServiceError('token_owner_required','Only the issuer or team owner can revoke this token.',http_status=403)
        db.execute('UPDATE integration_tokens SET revoked_at=COALESCE(revoked_at,?) WHERE id=?',(now(),ident))
        store.audit_event(db,'integration.token_revoked',{'token_id':ident},row['team_id'])
    return {'revoked':True,'token_id':ident}


def authenticate(authorization):
    import accounts
    value=authorization.removeprefix('Bearer ') if isinstance(authorization,str) and authorization.startswith('Bearer ') else ''
    if not re.fullmatch(r'cf13_[A-Za-z0-9_-]{43}',value):
        raise ServiceError('integration_token_required','Use a valid scoped integration bearer token.',http_status=401)
    digest=hashlib.sha256(value.encode()).hexdigest()
    with ops.connect() as db:
        row=db.execute('SELECT * FROM integration_tokens WHERE secret_hash=?',(digest,)).fetchone()
        if not row or row['revoked_at'] or row['expires_at']<=now():
            raise ServiceError('integration_token_invalid','This integration token is invalid, revoked or expired.',http_status=401)
        if row['owner']=='local' and accounts.enabled():raise ServiceError('integration_token_invalid','Recreate legacy operator tokens under an authenticated account after enabling multi-account mode.',http_status=401)
        if row['team_id']:
            member=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(row['team_id'],row['owner'])).fetchone()
            if not member or member['role'] not in {'owner','editor'}:raise ServiceError('integration_token_revoked','The token issuer no longer has an eligible team role.',http_status=401)
        if row['owner']!='local':
            with accounts.db() as adb:
                if not adb.execute('SELECT 1 FROM users WHERE id=?',(row['owner'],)).fetchone():raise ServiceError('integration_token_invalid','The issuing account is unavailable.',http_status=401)
        db.execute('UPDATE integration_tokens SET last_used_at=? WHERE id=?',(now(),row['id']))
        return metadata(row)


def require_scope(request,scope):
    token=getattr(request.state,'integration',None)
    if not token:raise ServiceError('integration_token_required','Integration routes require their own scoped bearer token.',http_status=401)
    if scope not in token['scopes']:raise ServiceError('integration_scope_required','This token does not grant '+scope+'.',http_status=403)
    return token


def ingest(token,rows):
    from telemetry_store import ingest as atomic_ingest
    return atomic_ingest(token,rows)


def prom_escape(value):return str(value).replace('\\','\\\\').replace('\n','\\n').replace('"','\\"')


def prometheus(team_id=None):
    counts={};latest={};truncated=False
    with ops.connect() as db:
        if team_id:store.team_role(db,team_id)
        where='team_id=?' if team_id else 'team_id IS NULL AND owner=?';params=(team_id or store.actor(),)
        for metric in ('quality','latency_seconds','cost_usd'):
            series=db.execute('SELECT * FROM (SELECT model_id,source,COALESCE(quality_scale,\'\') scale,'+metric+' value,'+
                'COUNT(*) OVER (PARTITION BY model_id,source,COALESCE(quality_scale,\'\')) n,'+
                'ROW_NUMBER() OVER (PARTITION BY model_id,source,COALESCE(quality_scale,\'\') ORDER BY observed_at DESC,rowid DESC) rank '+
                'FROM observations WHERE '+where+' AND '+metric+' IS NOT NULL) WHERE rank=1 ORDER BY model_id,source,scale LIMIT 1001',params).fetchall()
            truncated=truncated or len(series)>1000
            for r in series[:1000]:
                key=(r['model_id'],r['source'],r['scale'],metric)
                counts[key]=r['n'];latest[key]=r['value']
        active_alerts=db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE '+where+' AND acknowledged_at IS NULL AND id NOT IN (SELECT alert_id FROM monitor_alert_resolutions)',params).fetchone()[0]
        unresolved_alerts=db.execute('SELECT COUNT(*) FROM monitor_alerts WHERE '+where+' AND id NOT IN (SELECT alert_id FROM monitor_alert_resolutions)',params).fetchone()[0]
        enabled_schedules=db.execute('SELECT COUNT(*) FROM monitor_schedules WHERE '+where+' AND enabled=1',params).fetchone()[0]
        month=datetime.now(timezone.utc).replace(day=1,hour=0,minute=0,second=0,microsecond=0).isoformat()
        spend=db.execute('SELECT SUM(cost_usd) total,COUNT(cost_usd) known,COUNT(*) n FROM observations WHERE '+where+' AND observed_at>=? AND observed_at<=?',(*params,month,now())).fetchone()
        receipts=db.execute('SELECT COUNT(*) n,MAX(created_at) stamp FROM integration_receipts WHERE '+where,params).fetchone()
    lines=['# HELP constraint_observation_count Stored observation count in this workspace (bounded by archive retention).','# TYPE constraint_observation_count gauge']
    for (model,source,scale,metric),value in counts.items():
        labels=f'model_id="{prom_escape(model)}",source="{prom_escape(source)}",quality_scale="{prom_escape(scale)}",metric="{metric}"'
        lines.append(f'constraint_observation_count{{{labels}}} {value}')
    lines.extend(['# HELP constraint_observed_value Latest caller-submitted value with explicit metric/scale labels.','# TYPE constraint_observed_value gauge'])
    for (model,source,scale,metric),value in latest.items():
        labels=f'model_id="{prom_escape(model)}",source="{prom_escape(source)}",quality_scale="{prom_escape(scale)}",metric="{metric}"'
        lines.append(f'constraint_observed_value{{{labels}}} {value}')
    policies=ops.active_policies(team_id)
    lines.extend(['# TYPE constraint_open_alerts gauge',f'constraint_open_alerts {active_alerts}',
                  '# HELP constraint_active_alerts Unrecovered alert episodes, including acknowledged episodes.',
                  '# TYPE constraint_active_alerts gauge',f'constraint_active_alerts {unresolved_alerts}',
                  '# TYPE constraint_enabled_schedules gauge',f'constraint_enabled_schedules {enabled_schedules}',
                  '# TYPE constraint_published_policies gauge',f'constraint_published_policies {len(policies)}',
                  '# TYPE constraint_invalid_published_policies gauge',f'constraint_invalid_published_policies {sum(not p["gates"]["valid"] for p in policies)}'])
    lines.extend(['# HELP constraint_monthly_known_cost_usd Submitted known cost in the current UTC month; unreported charges are excluded.',
                  '# TYPE constraint_monthly_known_cost_usd gauge',
                  f'constraint_monthly_known_cost_usd {spend["total"] if spend["known"] else "NaN"}',
                  '# TYPE constraint_monthly_unknown_cost_observations gauge',f'constraint_monthly_unknown_cost_observations {spend["n"]-spend["known"]}',
                  '# TYPE constraint_ingestion_receipts gauge',f'constraint_ingestion_receipts {receipts["n"]}',
                  '# HELP constraint_metrics_series_truncated One when a metric has more than the 1000-series export bound; workspace totals still include all rows.',
                  '# TYPE constraint_metrics_series_truncated gauge',f'constraint_metrics_series_truncated {int(truncated)}'])
    return '\n'.join(lines)+'\n'

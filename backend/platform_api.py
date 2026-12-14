"""Platform capabilities and bounded evidence coverage, with explicit non-certification."""
import asyncio
import json
import os
from datetime import datetime,timezone
from pathlib import Path
from fastapi import APIRouter,Request,Body,Query
import accounts
import registry
import endpoint_evidence
import public_evidence
import review_store
import alert_delivery
import enterprise_identity
import subscriptions
import plugin_registry
from errors import ServiceError

router=APIRouter()
DATA=Path(__file__).resolve().parent.parent/'data'

def auth(request):
    u=getattr(request.state,'account',None)
    if not u:raise ServiceError('account_required','Sign in to use private platform features.',http_status=401)
    return u

@router.get('/platform/capabilities')
def capabilities(request:Request):
    u=getattr(request.state,'account',None)
    return {'identity':{'oidc':enterprise_identity.configured(),'saml':'External SAML-to-OIDC broker required','password_allowed':os.getenv('OIDC_ONLY')!='1'},'billing':{'configured':subscriptions.configured(),'mode':subscriptions.mode(),'plan':u['plan'] if u else 'guest'},'build':'15.4-evidence-discovery','data_residency':{'configured_region':os.getenv('CONSTRAINT_HOST_REGION') or None,'provider_regions_verified':False,'external_inference_blocked':os.getenv('CONSTRAINT_REQUIRE_DATA_RESIDENCY')=='1' or os.getenv('CONSTRAINT_DISABLE_EXTERNAL_INFERENCE')=='1'},'production_certified':False}

@router.get('/platform/evidence-coverage')
async def coverage(refresh:bool=False):
    rows=await registry.get_cached_models(force=refresh)
    from catalog_benchmarks import library
    evidence=await library()
    mapped={}
    for r in (record for pack in evidence['payloads'] for record in pack['records']):
        for mid in r.get('catalog_ids',[]):
            mapped.setdefault(mid,[]).append({'id':r.get('id'),'checkpoint':r.get('checkpoint'),'benchmark':r.get('benchmark'),'match_kind':r.get('match_kind'),'reported_at':r.get('reported_at'),'n':r.get('n'),'source_url':(r.get('quality') or {}).get('evidence',{}).get('source_url'),'endpoint_verified':False})
    # Query metadata once instead of N independent database connections; no inference.
    from endpoint_evidence import db_connect
    with db_connect() as db:
        records=db.execute('SELECT e.model_id,e.observed_at,e.body FROM endpoint_observations e JOIN (SELECT model_id,MAX(version) version FROM endpoint_observations GROUP BY model_id) m ON e.model_id=m.model_id AND e.version=m.version').fetchall()
    observations={r['model_id']:dict(r) for r in records}
    result=[]
    for m in rows:
        matches=list(mapped.get(m['id'],[]));canonical=m.get('canonical_slug');
        if isinstance(canonical,str) and canonical!=m['id'] and not m.get('is_router') and not m['id'].startswith('~') and m['id'] not in ('openrouter/free','openrouter/auto'):
            seen={x['id'] for x in matches}
            matches.extend({**x,'matched_by':'provider canonical_slug'} for x in mapped.get(canonical,[]) if x['match_kind']=='provider_permaslug_association' and x['id'] not in seen)
        obs=observations.get(m['id']);age=endpoint_evidence.age_seconds(obs['observed_at']) if obs else None;body=json.loads(obs['body']) if obs else {}
        result.append({'model_id':m['id'],'name':m['name'],'catalog_observed_at':m.get('observed_at'),'catalog_version':m.get('catalog_version'),'lifecycle_status':m.get('lifecycle_status'),'source_url':registry.MODELS_URL,'published_quality_records':matches,'historical_quality_records':[r for r in matches if r['match_kind']!='provider_permaslug_association'],'endpoint_metadata_observed_at':obs['observed_at'] if obs else None,'endpoint_metadata_fresh':age is not None and age<endpoint_evidence.TTL_SECONDS,'provider_endpoints':len(body.get('endpoints') or []),'has_provider_ttft':any(e.get('ttft_seconds') for e in body.get('endpoints') or []),'current_quality_verified':False,'workload_latency_verified':False,'next_action':'Review exact benchmark configuration and measure on a representative golden set.' if matches else 'Measure on your golden set; no matching published benchmark mapping.'})
    return {'source_status':evidence['sources'],'catalog_count':len(rows),'historical_mapped_count':sum(bool(r['historical_quality_records']) for r in result),'published_mapped_count':sum(bool(r['published_quality_records']) for r in result),'feed_mapped_count':sum(any(x['match_kind']=='provider_permaslug_association' for x in r['published_quality_records']) for r in result),'fresh_endpoint_metadata_count':sum(r['endpoint_metadata_fresh'] for r in result),'current_quality_verified_count':0,'workload_latency_verified_count':0,'catalog_freshness':registry.freshness(),'models':result,'note':'This public inventory excludes private measurements. Catalog mappings and upstream TTFT aggregates are not current workload verification. No unsupported evidence is promoted.'}

@router.get('/platform/measured-evidence')
def measured_evidence(request:Request,team_id:str|None=Query(default=None,max_length=100)):
    """Private summary of actual archived runs, not cross-workspace data or certification."""
    auth(request);rows=[]
    for item in review_store.list_runs(team_id):
        if item['source']!='live_benchmark':continue
        run=review_store.get_run(item['id']);r=run['result']
        stats={x['model']:x for x in r.get('statistics',{}).get('models',[])}
        for m in r.get('summary',[]):
            identity=m.get('effective_models') or []
            exact=identity==[m.get('model')] and m.get('model')!='openrouter/free'
            # Do not treat incomplete or routed measurements as endpoint validation.
            row={'model_id':m.get('model'),'effective_models':identity,'exact_identity':exact,'run_id':item['id'],'run_sha256':item['content_sha256'],'observed_at':r.get('created_at'),'dataset_id':r.get('dataset_id'),'dataset_version':r.get('dataset_version'),'dataset_sha256':r.get('dataset_sha256'),'protocol':r.get('methodology_version'),'completed':m.get('completed'),'total':m.get('total'),'quality_statistics':stats.get(m.get('model')),'timing':m.get('latency_measurements'),'judge_models':m.get('judge_models'),'complete_grading':m.get('eligible_for_ranking') is True}
            rows.append(row)
    return {'records':rows,'count':len(rows),'note':'Private archived live-run summaries only. Identity, sample size, representativeness, freshness and workload must be reviewed. No prompts or responses returned. Imported claims are excluded.'}

@router.post('/platform/evidence-plan')
def evidence_plan(request:Request,body:dict=Body(...)):
    """Bounded preflight of the existing golden-set workflow; never starts inference."""
    auth(request)
    from jobs import prepare
    from release_security import quota_status
    try: job,dataset,calls=prepare('benchmark',body,require_key=False)
    except ValueError as e:raise ServiceError('invalid_plan','Select a saved dataset, fixed free model IDs and valid bounded benchmark settings.',http_status=422) from e
    if 'openrouter/free' in job.model_ids:raise ServiceError('fixed_endpoint_required','Choose explicit model IDs for attributable evidence.',http_status=422)
    quota=quota_status()
    return {'request':job.model_dump(),'dataset':{'id':dataset['id'],'version':dataset['version'],'sha256':dataset['content_sha256'],'cases':len(dataset['cases'])},'planned_calls':calls,'quota':quota,'fits_current_quota':calls<=quota['remaining_calls'],'will_execute':False,'note':'Preflight only. Explicitly start validation in Evaluations after reviewing privacy, quota and endpoint identity. Free-only inference remains enforced.'}

@router.post('/platform/plugins/verify')
def verify_plugin(request:Request,envelope:dict=Body(...)):
    u=auth(request)
    # Optional plan enforcement applies to new plugin operation, not historic workspaces.
    if os.getenv('CONSTRAINT_PAID_PLUGIN_GATE')=='1' and u['plan']!='pro':raise ServiceError('plan_required','This operator has restricted signed plugin imports to active Pro accounts.',http_status=403)
    return plugin_registry.verify(envelope)

@router.get('/platform/alert-delivery')
def delivery(request:Request,team_id:str|None=Query(default=None,max_length=100)):
    u=auth(request);return alert_delivery.status(u['id'],team_id)

async def maintenance_loop():
    # Operator-opt-in. Price refresh and webhook delivery are metadata-only.
    while True:
        try:
            if os.getenv('CATALOG_AUTO_REFRESH_ENABLED')=='1':await registry.get_cached_models()
        except asyncio.CancelledError:raise
        except Exception:pass  # registry preserves previous timestamp and error details
        try:
            if os.getenv('ALERT_DELIVERY_ENABLED')=='1':await alert_delivery.deliver_once()
        except asyncio.CancelledError:raise
        except Exception:pass # durable outbox retains lease and retry state
        try:
            if os.getenv("SUBSCRIPTION_RECONCILE_ENABLED")=="1":await subscriptions.reconcile_due()
        except asyncio.CancelledError:raise
        except Exception:pass # expired verification fails closed
        await asyncio.sleep(30)

"""V13 evidence, operational review, monitoring and scoped integration routes."""
from typing import Literal
from datetime import datetime,timezone,timedelta
from fastapi import APIRouter,Query,Request,Body
from fastapi.responses import PlainTextResponse,JSONResponse
from pydantic import Field,model_validator
from schemas import StrictModel
from research_api import Observation,ApprovalCreate
import registry
import endpoint_evidence
import operations_store as ops
import monitor_store
import scheduler
import integrations
import governance as governance_rules
import operations_status
import review_store
import monitor_baselines
import telemetry_store
import otlp_import
from errors import ServiceError


class Pin(StrictModel):
    model_id:str=Field(min_length=1,max_length=200)
    catalog_version:int=Field(ge=1,strict=True)
    catalog_sha256:str=Field(pattern=r'^[0-9a-f]{64}$')


class PinCheck(StrictModel):
    pins:list[Pin]=Field(min_length=1,max_length=100)
    max_age_seconds:int=Field(default=86400,ge=300,le=604800)


class ServiceCreate(StrictModel):
    name:str=Field(min_length=1,max_length=120)
    team_id:str=Field(min_length=1,max_length=100)
    owner_user_id:str|None=Field(default=None,min_length=1,max_length=100)
    governance:governance_rules.Governance|None=None


class ServiceOwner(StrictModel):
    owner_user_id:str=Field(min_length=1,max_length=100)


class Route(StrictModel):
    model_id:str=Field(min_length=1,max_length=200)
    traffic_share:float=Field(gt=0,le=1)


class Policy(StrictModel):
    mode:Literal['single','hybrid']='single'
    routes:list[Route]=Field(min_length=1,max_length=6)
    fallback_model_id:str|None=Field(default=None,min_length=1,max_length=200)

    @model_validator(mode='after')
    def coherent(self):
        if len({r.model_id for r in self.routes})!=len(self.routes):raise ValueError('Each route needs a distinct model.')
        if abs(sum(r.traffic_share for r in self.routes)-1)>1e-8:raise ValueError('Traffic shares must sum to one.')
        if self.mode=='single' and len(self.routes)!=1:raise ValueError('Single-model policy has exactly one primary route.')
        if self.mode=='hybrid' and len(self.routes)<2:raise ValueError('Hybrid policy requires at least two routes.')
        return self


class PolicyCreate(StrictModel):
    decision_id:str=Field(min_length=1,max_length=100)
    run_id:str=Field(min_length=1,max_length=100)
    model_pins:list[Pin]=Field(min_length=1,max_length=7)
    policy:Policy
    notes:str=Field(default='',max_length=4000)

    @model_validator(mode='after')
    def pins_match(self):
        pinned={p.model_id for p in self.model_pins};used={r.model_id for r in self.policy.routes}
        if self.policy.fallback_model_id:used.add(self.policy.fallback_model_id)
        if len(pinned)!=len(self.model_pins) or pinned!=used:raise ValueError('Supply exactly one pin for each primary/fallback model, with no unused pins.')
        return self


class Note(StrictModel):
    note:str=Field(default='',max_length=2000)


class Enabled(StrictModel):
    enabled:bool=Field(strict=True)


class RuleCreate(StrictModel):
    name:str=Field(min_length=1,max_length=120)
    team_id:str|None=Field(default=None,max_length=100)
    model_id:str|None=Field(default=None,min_length=1,max_length=200)
    source:str|None=Field(default=None,min_length=1,max_length=300)
    quality_scale:str|None=Field(default=None,min_length=1,max_length=160)
    metric:Literal['quality','latency_seconds','cost_usd','cumulative_cost_usd']
    period:Literal['calendar_month','rolling_24h']='calendar_month'
    direction:Literal['increase_percent','decrease_points','above','below']
    threshold:float=Field(ge=0,le=1e12)
    minimum_samples:int=Field(default=4,ge=4,le=100)
    window_size:int=Field(default=20,ge=2,le=100)
    baseline_id:str|None=Field(default=None,min_length=1,max_length=100)
    max_observation_age_minutes:int|None=Field(default=1440,ge=1,le=525600,strict=True)
    enabled:bool=True

    @model_validator(mode='after')
    def named_scale(self):
        if self.metric=='cumulative_cost_usd' and self.direction!='above':raise ValueError('Cumulative spend rules use an above threshold.')
        if self.metric=='quality' and not self.quality_scale:raise ValueError('Quality monitoring needs an exact named evaluation scale.')
        if self.direction=='decrease_points' and self.metric!='quality':raise ValueError('Point-drop rules apply only to quality scores.')
        if self.baseline_id and self.metric=='cumulative_cost_usd':raise ValueError('Cumulative spend uses its time window, not a reference baseline.')
        if self.baseline_id and self.window_size<self.minimum_samples:raise ValueError('A fixed-reference window must hold at least minimum_samples recent observations.')
        return self


class BaselineCreate(StrictModel):
    name:str=Field(min_length=1,max_length=120)
    team_id:str|None=Field(default=None,max_length=100)
    model_id:str=Field(min_length=1,max_length=200)
    source:str=Field(min_length=1,max_length=300)
    metric:Literal['quality','latency_seconds','cost_usd']
    quality_scale:str|None=Field(default=None,max_length=160)
    sample_size:int=Field(default=20,ge=4,le=100,strict=True)

    @model_validator(mode='after')
    def scale(self):
        if self.metric=='quality' and not self.quality_scale:raise ValueError('Quality reference windows need the exact scale.')
        return self


class ScheduleCreate(StrictModel):
    name:str=Field(min_length=1,max_length=120)
    team_id:str|None=Field(default=None,max_length=100)
    kind:Literal['catalog_refresh','benchmark']
    interval_minutes:int=Field(ge=15,le=10080)
    enabled:bool=False
    payload:dict=Field(default_factory=dict)


class TokenCreate(StrictModel):
    name:str=Field(min_length=1,max_length=100)
    team_id:str|None=Field(default=None,max_length=100)
    scopes:list[Literal['policies:read','metrics:read','observations:write']]=Field(min_length=1,max_length=3)
    expires_in_days:int=Field(default=30,ge=1,le=90)


class IntegrationObservation(Observation):
    source:str=Field(min_length=1,max_length=200)
    external_id:str|None=Field(default=None,max_length=128)
    team_id:None=None


class ObservationBatch(StrictModel):
    observations:list[IntegrationObservation]=Field(min_length=1,max_length=100)


def catalog_envelope(rows):
    return {'count':len(rows),'models':rows,'stale':not registry.is_cache_valid(),'fetched_at':registry.fetched_at,
            'source_url':registry.MODELS_URL,'snapshot_id':registry.snapshot_id,'raw_response_sha256':registry.raw_sha256,
            'history_warning':registry.history_warning,'currency':'USD','freshness':registry.freshness()}


def build_router(manager):
    router=APIRouter()

    @router.get('/operations/status')
    def operational_status(team_id:str|None=Query(default=None,max_length=100)):return operations_status.report(team_id)

    @router.get('/monitor/status')
    def monitoring_status(team_id:str|None=Query(default=None,max_length=100)):return monitor_store.status(team_id)

    @router.get('/monitor/series')
    def observed_series(team_id:str|None=Query(default=None,max_length=100)):return monitor_baselines.series(team_id)

    @router.get('/monitor/baselines')
    def baselines(team_id:str|None=Query(default=None,max_length=100)):return {'baselines':monitor_baselines.list_baselines(team_id)}

    @router.post('/monitor/baselines',status_code=201)
    def capture_baseline(body:BaselineCreate):return monitor_baselines.capture(body.model_dump())

    @router.post('/monitor/evaluate')
    def evaluate_rules(team_id:str|None=Query(default=None,max_length=100)):
        if team_id:
            with ops.connect() as db:review_store.team_role(db,team_id,{'owner','editor'})
        return {'new_alert_ids':monitor_store.evaluate_rules(team_id),'status':monitor_store.status(team_id)}

    @router.get('/audit/verify')
    def verify_audit(team_id:str|None=Query(default=None,max_length=100),checkpoint_sha256:str|None=Query(default=None,pattern=r'^[0-9a-f]{64}$'),checkpoint_count:int|None=Query(default=None,ge=1)):
        return review_store.verify_audit(team_id,checkpoint_sha256,checkpoint_count)

    @router.get('/audit/export')
    def export_audit(team_id:str|None=Query(default=None,max_length=100)):return review_store.export_audit(team_id)

    @router.get('/models/evidence')
    async def evidence(model_id:str=Query(min_length=3,max_length=200),refresh:bool=False):return await endpoint_evidence.get_evidence(model_id,refresh)

    @router.get('/models/freshness')
    def freshness():return {'catalog':registry.freshness(),'provider_metadata_ttl_seconds':endpoint_evidence.TTL_SECONDS,'scheduler_enabled':scheduler.runtime_enabled()}

    @router.post('/models/refresh')
    async def refresh():return catalog_envelope(await registry.get_cached_models(force=True))

    @router.post('/models/check-pins')
    async def check(body:PinCheck):
        await registry.get_cached_models()
        return registry.check_pins([p.model_dump() for p in body.pins],body.max_age_seconds)

    @router.get('/services')
    def services(team_id:str|None=Query(default=None,max_length=100)):return {'services':ops.list_services(team_id)}

    @router.post('/services',status_code=201)
    def create_service(body:ServiceCreate):return ops.create_service(body.model_dump())

    @router.get('/services/{identifier}')
    def service(identifier:str):return ops.get_service(identifier)

    @router.post('/services/{identifier}/governance',status_code=201)
    def revise_governance(identifier:str,body:governance_rules.GovernanceChange):return governance_rules.change(identifier,body.model_dump())

    @router.post('/services/{identifier}/owner')
    def service_owner(identifier:str,body:ServiceOwner):return ops.transfer_service(identifier,body.owner_user_id)

    @router.post('/services/{identifier}/policies',status_code=201)
    def policy(identifier:str,body:PolicyCreate):return ops.create_policy(identifier,body.model_dump())

    @router.post('/services/{identifier}/policies/{policy_id}/review')
    def review(identifier:str,policy_id:str,body:ApprovalCreate):return ops.review_policy(identifier,policy_id,body.status,body.note)

    @router.post('/services/{identifier}/policies/{policy_id}/activate')
    async def activate(identifier:str,policy_id:str):
        # Check ownership before an outbound metadata refresh.
        with ops.connect() as db:ops.writable_service(db,identifier)
        await registry.get_cached_models()
        return ops.activate(identifier,policy_id)

    @router.post('/services/{identifier}/deactivate')
    def deactivate(identifier:str,body:Note):return ops.deactivate(identifier,body.note)

    @router.get('/monitor/rules')
    def rules(team_id:str|None=Query(default=None,max_length=100)):return {'rules':monitor_store.rules(team_id)}

    @router.post('/monitor/rules',status_code=201)
    def rule(body:RuleCreate):return monitor_store.create_rule(body.model_dump())

    @router.post('/monitor/rules/{identifier}/enabled')
    def enable_rule(identifier:str,body:Enabled):return monitor_store.set_enabled(identifier,body.enabled)

    @router.get('/monitor/alerts')
    def alerts(team_id:str|None=Query(default=None,max_length=100),include_acknowledged:bool=False,include_resolved:bool=False):return {'alerts':monitor_store.alerts(team_id,include_acknowledged,include_resolved)}

    @router.post('/monitor/alerts/{identifier}/ack')
    def acknowledge(identifier:str,body:Note):return monitor_store.acknowledge(identifier,body.note)

    @router.get('/monitor/schedules')
    def schedules(team_id:str|None=Query(default=None,max_length=100)):return {'schedules':scheduler.schedules(team_id),'runtime_enabled':scheduler.runtime_enabled()}

    @router.post('/monitor/schedules',status_code=201)
    def schedule(body:ScheduleCreate):return scheduler.create(body.model_dump())

    @router.post('/monitor/schedules/{identifier}/enabled')
    def enable_schedule(identifier:str,body:Enabled):return scheduler.enable(identifier,body.enabled)

    @router.post('/monitor/schedules/{identifier}/run',status_code=202)
    async def run_schedule(identifier:str):return await scheduler.run_now(identifier,manager)

    @router.get('/monitor/schedules/{identifier}/runs')
    def schedule_runs(identifier:str):return {'runs':scheduler.history(identifier)}

    @router.get('/integrations/tokens')
    def tokens(team_id:str|None=Query(default=None,max_length=100)):return {'tokens':integrations.list_tokens(team_id)}

    @router.get('/integrations/receipts')
    def receipts(team_id:str|None=Query(default=None,max_length=100)):return telemetry_store.receipts(team_id)

    @router.post('/integrations/tokens',status_code=201)
    def token(body:TokenCreate):return integrations.create_token(body.model_dump())

    @router.post('/integrations/tokens/{identifier}/revoke')
    def revoke(identifier:str):return integrations.revoke(identifier)

    @router.get('/integration/policies')
    async def published(request:Request):
        token=integrations.require_scope(request,'policies:read')
        await registry.get_cached_models()
        issued=datetime.now(timezone.utc)
        return {'issued_at':issued.isoformat(),'expires_at':(issued+timedelta(seconds=60)).isoformat(),'policies':ops.active_policies(token['team_id']),'policy_semantics':'Consume only policies with gates.valid=true. No external traffic was switched by publishing this document.'}

    @router.get('/integration/metrics',response_class=PlainTextResponse)
    def metrics(request:Request):
        token=integrations.require_scope(request,'metrics:read')
        return PlainTextResponse(integrations.prometheus(token['team_id']),media_type='text/plain; version=0.0.4; charset=utf-8')

    @router.post('/integration/observations',status_code=201)
    def ingest(request:Request,body:ObservationBatch):
        token=integrations.require_scope(request,'observations:write')
        return integrations.ingest(token,body.observations)

    @router.post('/integration/otlp/v1/traces')
    def ingest_otlp(request:Request,body:dict=Body(...)):
        token=integrations.require_scope(request,'observations:write')
        if request.headers.get('content-encoding') not in (None,'identity') or not request.headers.get('content-type','').lower().startswith('application/json'):
            raise ServiceError('otlp_encoding_unsupported','This bounded adapter accepts uncompressed OTLP/HTTP JSON traces only.',http_status=415)
        rows,summary=otlp_import.convert(body)
        result=telemetry_store.ingest(token,rows,'otlp_json_traces',summary)
        response={}
        if summary['rejected_spans']:
            response['partialSuccess']={'rejectedSpans':str(summary['rejected_spans']),
                'errorMessage':'Non-model spans were not imported. Failed model attempts retain cost coverage, but their durations are not successful latency samples.'}
        return JSONResponse(response,headers={'X-Constraint-Receipt':result['receipt_id'],
                            'X-Constraint-Created':str(result['created']),'X-Constraint-Duplicates':str(result['duplicates'])})

    return router

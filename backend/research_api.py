"""Versioned research, shared review and measured monitoring endpoints."""
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Query
from pydantic import Field, field_validator, model_validator
from schemas import StrictModel, Dataset
from errors import ServiceError
import datasets
import catalog_history
import review_store as store
import provider_keys

router=APIRouter()


class TeamCreate(StrictModel):
    name: str=Field(min_length=1,max_length=100)


class MemberSet(StrictModel):
    username: str=Field(min_length=3,max_length=40)
    role: Literal['editor','reviewer','viewer']


class MemberRemove(StrictModel):
    user_id: str=Field(min_length=1,max_length=100)


class DecisionCreate(StrictModel):
    title: str=Field(min_length=1,max_length=160)
    service: str=Field(default='',max_length=160)
    team_id: str|None=Field(default=None,max_length=100)
    parent_id: str|None=Field(default=None,max_length=100)
    snapshot: dict


class CommentCreate(StrictModel):
    text: str=Field(min_length=1,max_length=4000)
    model_id: str|None=Field(default=None,max_length=200)


class ApprovalCreate(StrictModel):
    status: Literal['approved','rejected','needs_changes']
    note: str=Field(min_length=1,max_length=4000)


class RunCreate(StrictModel):
    result: dict
    team_id: str|None=Field(default=None,max_length=100)
    source: Literal['imported']='imported'


class HumanReview(StrictModel):
    case_index: int=Field(ge=0,le=1999)
    model_id: str=Field(min_length=1,max_length=200)
    score: float=Field(ge=0,le=100,strict=True)
    label: Literal['pass','fail']|None=None
    note: str=Field(default='',max_length=2000)
    expected_revision: int=Field(default=0,ge=0,le=10000)


class ProviderKey(StrictModel):
    key: str=Field(min_length=12,max_length=512)
    monthly_alert_usd: float=Field(default=5,ge=0,le=100000)

    @field_validator('key')
    @classmethod
    def no_whitespace(cls,value):
        if any(ch.isspace() for ch in value): raise ValueError('A provider key cannot contain whitespace.')
        return value


class Observation(StrictModel):
    model_id: str=Field(min_length=1,max_length=200)
    source: str=Field(min_length=1,max_length=300)
    observed_at: str|None=Field(default=None,max_length=50)
    quality: float|None=Field(default=None,ge=0,le=100,strict=True)
    quality_scale: str|None=Field(default=None,max_length=160)
    latency_seconds: float|None=Field(default=None,ge=0,strict=True)
    cost_usd: float|None=Field(default=None,ge=0,strict=True)
    external_id: str|None=Field(default=None,max_length=180)
    team_id: str|None=Field(default=None,max_length=100)

    @model_validator(mode='after')
    def meaningful(self):
        if self.quality is None and self.latency_seconds is None and self.cost_usd is None:
            raise ValueError('Supply at least one observed metric.')
        if self.quality is not None and not self.quality_scale:
            raise ValueError('Quality observations need a named comparable evaluation scale.')
        if self.observed_at:
            try:
                d=datetime.fromisoformat(self.observed_at.replace('Z','+00:00'))
                if d.tzinfo is None or (d-datetime.now(timezone.utc)).total_seconds()>300: raise ValueError()
                self.observed_at=d.astimezone(timezone.utc).isoformat()
            except ValueError:raise ValueError('Observation time must be a valid timestamp with timezone, not a future measurement.')
        return self


@router.post('/datasets/{identifier}/versions',status_code=201)
def create_version(identifier:str,body:Dataset):return datasets.save_dataset(body,identifier)


@router.get('/datasets/{identifier}/versions')
def dataset_versions(identifier:str):return {'versions':datasets.versions(identifier)}


@router.get('/datasets/{identifier}/export')
def dataset_export(identifier:str,format:Literal['jsonl','promptfoo']='jsonl'):
    dataset=datasets.get_dataset(identifier)
    if not dataset:raise ServiceError('dataset_missing','Dataset is not available.',http_status=404)
    if format=='promptfoo':
        return {'description':dataset['name'], 'prompts':['{{question}}'],
                'providers':[], 'tests':[{'vars':{'question':c['prompt']},'assert':[{'type':'equals' if c['grading']=='exact' else 'llm-rubric','value':c['reference']}] if c['grading']!='human' else [],'metadata':{'grading':c['grading'],'dataset_sha256':dataset['content_sha256']}} for c in dataset['cases']],
                'metadata':{'dataset_id':dataset['id'],'dataset_version':dataset['version'],'content_sha256':dataset['content_sha256'],'note':'Review provider configuration and rubric before running. Promptfoo equality differs from this app whitespace-normalized exact matching.'}}
    return {'rows':[{'input':c['prompt'],'expected_output':c['reference'],'grading':c['grading'],'dataset_id':dataset['id'],'dataset_version':dataset['version']} for c in dataset['cases']], 'content_sha256':dataset['content_sha256']}


@router.get('/models/history')
def model_history(model_id:str=Query(min_length=1,max_length=200)):return catalog_history.history(model_id)


@router.get('/models/snapshots')
def snapshots():return {'snapshots':catalog_history.snapshots()}


@router.get('/teams')
def teams():return {'teams':store.list_teams()}


@router.post('/teams',status_code=201)
def create_team(body:TeamCreate):return store.create_team(body.name)


@router.get('/teams/{identifier}')
def team(identifier:str):return store.get_team(identifier)


@router.post('/teams/{identifier}/members')
def member(identifier:str,body:MemberSet):return store.add_member(identifier,body.username,body.role)


@router.post('/teams/{identifier}/members/remove')
def remove_member(identifier:str,body:MemberRemove):return store.remove_member(identifier,body.user_id)


@router.get('/decisions')
def decisions(team_id:str|None=Query(default=None,max_length=100)):return {'decisions':store.list_decisions(team_id)}


@router.post('/decisions',status_code=201)
def create_decision(body:DecisionCreate):return store.save_decision(body.model_dump())


@router.get('/decisions/{identifier}')
def decision(identifier:str):return store.get_decision(identifier)


@router.post('/decisions/{identifier}/comments',status_code=201)
def comment(identifier:str,body:CommentCreate):return store.comment(identifier,body.text,body.model_id)


@router.post('/decisions/{identifier}/approvals',status_code=201)
def approve(identifier:str,body:ApprovalCreate):return store.approve(identifier,body.status,body.note)


@router.get('/audit')
def audit(team_id:str|None=Query(default=None,max_length=100)):return store.audit(team_id)


@router.get('/runs')
def runs(team_id:str|None=Query(default=None,max_length=100)):return {'runs':store.list_runs(team_id)}


@router.post('/runs',status_code=201)
def create_run(body:RunCreate):return store.save_run(body.result,body.team_id,body.source)


@router.get('/runs/{identifier}')
def run(identifier:str):return store.get_run(identifier)


@router.get('/runs/{identifier}/statistics')
def run_statistics(identifier:str):return store.run_statistics(identifier)


@router.get('/runs/{identifier}/reviews')
def run_reviews(identifier:str):return store.reviews(identifier)


@router.post('/runs/{identifier}/reviews',status_code=201)
def review(identifier:str,body:HumanReview):return store.add_review(identifier,body.model_dump())


@router.post('/monitor/observations',status_code=201)
def observe(body:Observation):return store.observe(body.model_dump())


@router.get('/monitor/report')
def monitor(team_id:str|None=Query(default=None,max_length=100)):return store.monitor_report(team_id)


@router.get('/account/provider-key')
def key_status():return provider_keys.status()


@router.post('/account/provider-key')
def save_key(body:ProviderKey):return provider_keys.save(body.key,body.monthly_alert_usd)


@router.post('/account/provider-key/remove')
def remove_key():return provider_keys.remove()


@router.get('/account/spend')
def spend():return provider_keys.spending()

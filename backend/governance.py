"""Versioned service evidence requirements and independent reviewer quorums.

These are organization-selected acceptance thresholds, not a certification.
Server calculations use frozen archive cases and signed-in review revisions.
"""
import json
import math
import uuid
from datetime import datetime, timezone
from functools import lru_cache
from statistics import mean
from pydantic import Field
from schemas import StrictModel
from errors import ServiceError
from provenance import canonical, content_hash, now
import review_store as store
from research_stats import numeric, wilson, bootstrap


class Governance(StrictModel):
    decision_approvals:int=Field(default=2,ge=1,le=10,strict=True)
    policy_approvals:int=Field(default=2,ge=1,le=10,strict=True)
    minimum_cases:int=Field(default=20,ge=1,le=2000,strict=True)
    maximum_run_age_days:int=Field(default=30,ge=1,le=3650,strict=True)
    minimum_quality_lower_bound:float=Field(default=80,ge=0,le=100)
    maximum_quality_interval_width:float=Field(default=25,ge=0,le=100)
    require_confidence_interval:bool=True
    allow_imported_runs:bool=False
    maximum_catalog_age_seconds:int=Field(default=86400,ge=300,le=86400,strict=True)
    max_p95_latency_seconds:float|None=Field(default=None,gt=0,le=86400)
    minimum_latency_samples:int=Field(default=100,ge=2,le=2000,strict=True)
    dataset_sha256:str|None=Field(default=None,pattern=r'^[0-9a-f]{64}$')


class GovernanceChange(StrictModel):
    requirements:Governance
    note:str=Field(min_length=1,max_length=2000)


LEGACY={**Governance().model_dump(),'decision_approvals':1,'policy_approvals':1,
        'minimum_cases':1,'maximum_run_age_days':3650,'minimum_quality_lower_bound':0,
        'maximum_quality_interval_width':100,'require_confidence_interval':False,'allow_imported_runs':True}


def insert(db,service_id,requirements,note,legacy=False,creator=None):
    current=db.execute('SELECT MAX(version) FROM service_governance WHERE service_id=?',(service_id,)).fetchone()[0] or 0
    if current>=100:raise ServiceError('governance_limit','This service supports 100 governance revisions.',http_status=409)
    stamp=now();ident=uuid.uuid4().hex
    body={'requirements':requirements,'note':note,'legacy_compatibility':legacy,'schema_version':1,
          'service_id':service_id,'version':current+1,'created_by':creator or store.actor(),'created_at':stamp}
    db.execute('INSERT INTO service_governance VALUES(?,?,?,?,?,?,?)',
               (ident,service_id,current+1,creator or store.actor(),stamp,content_hash(body),canonical(body)))
    return decode(db.execute('SELECT * FROM service_governance WHERE id=?',(ident,)).fetchone())


def decode(row):
    if not row:return None
    result=dict(row);result['configuration']=json.loads(result.pop('body'))
    result['integrity_valid']=content_hash(result['configuration'])==result['content_sha256']
    result['requirements']=result['configuration']['requirements']
    result['legacy_compatibility']=result['configuration'].get('legacy_compatibility',False)
    return result


def current(db,service_id):
    return decode(db.execute('SELECT * FROM service_governance WHERE service_id=? ORDER BY version DESC LIMIT 1',(service_id,)).fetchone())


def history(db,service_id):
    return [decode(r) for r in db.execute('SELECT * FROM service_governance WHERE service_id=? ORDER BY version DESC',(service_id,))]


def change(service_id,data):
    import operations_store as ops
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE');service=ops.writable_service(db,service_id)
        version=insert(db,service_id,data['requirements'],data['note'])
        store.audit_event(db,'service.governance_revised',{'service_id':service_id,'governance_id':version['id'],
                          'version':version['version'],'content_sha256':version['content_sha256'],'note':data['note']},service['team_id'])
    return ops.get_service(service_id)


def approvals(db,rows,team,creator,required,checksum=None):
    """Each current independent person's latest vote counts once; active objections veto."""
    latest={}
    for row in rows:
        row=dict(row)
        member=db.execute('SELECT role FROM team_members WHERE team_id=? AND user_id=?',(team,row['author'])).fetchone()
        if not member or member['role'] not in {'owner','reviewer'} or row['author']==creator:continue
        if checksum is not None and row.get('policy_sha256')!=checksum:continue
        latest[row['author']]=row
    approved=[r['author'] for r in latest.values() if r['status']=='approved']
    objections=[{'author':r['author'],'status':r['status'],'note':r['note']} for r in latest.values() if r['status'] in {'rejected','needs_changes'}]
    return {'required':required,'approved_count':len(approved),'approved_by':approved,'objections':objections,
            'valid':len(approved)>=required and not objections,
            'rule':'Latest vote per current independent reviewer. Repeated approvals do not add votes; active rejection/change requests block publication.'}


def parse_date(value):
    try:
        date=datetime.fromisoformat(value.replace('Z','+00:00'))
        return date if date.tzinfo else None
    except (TypeError,ValueError,AttributeError):return None


@lru_cache(maxsize=128)
def model_evidence(result_json,human_json,mids_json):
    result=json.loads(result_json);reviews=json.loads(human_json);mids=json.loads(mids_json)
    values={mid:[] for mid in mids};exact={mid:[] for mid in mids};latencies={mid:[] for mid in mids};missing_latency={mid:0 for mid in mids}
    by_case={};seen_quality={mid:set() for mid in mids};duplicate_quality={mid:0 for mid in mids}
    for r in reviews:by_case.setdefault((r['case_index'],r['model_id']),[]).append(r['score'])
    for i,case in enumerate(result.get('cases') or []):
        rows={r.get('requested_model'):r for r in case.get('results',[]) if isinstance(r,dict)}
        for mid in mids:
            row=rows.get(mid,{})
            if row.get('success') is not True or row.get('truncated'):continue
            human=by_case.get((i,mid))
            score=mean(human) if human else row.get('quality_score')
            correct=None
            if not human and case.get('grading')=='exact':
                answer=row.get('answer');reference=case.get('reference')
                correct=' '.join(answer.split())==' '.join(reference.split()) if isinstance(answer,str) and isinstance(reference,str) else None
                score=(100 if correct else 0) if correct is not None else None
            if numeric(score) and (human or row.get('evaluation_status')=='completed'):
                case_key=content_hash({k:case.get(k) for k in ('prompt','reference','grading')})
                if case_key in seen_quality[mid]:duplicate_quality[mid]+=1
                else:
                    seen_quality[mid].add(case_key);values[mid].append(score)
                    if correct is not None:exact[mid].append(correct)
            latency=row.get('latency_seconds')
            if numeric(latency) and latency>=0:latencies[mid].append(latency)
            else:missing_latency[mid]+=1
    models=[]
    for mid in mids:
        scores=values[mid];ex=exact[mid];times=sorted(latencies[mid]);all_exact=bool(scores) and len(ex)==len(scores)
        interval=wilson(sum(ex),len(ex)) if all_exact else bootstrap(scores,iterations=1000)
        models.append({'model_id':mid,'n':len(scores),'duplicate_quality_cases':duplicate_quality[mid],'mean_quality':mean(scores) if scores else None,
                       'quality_interval':interval,'grading_kind':'exact' if all_exact else 'human_or_subjective_or_mixed',
                       'latency_n':len(times),'missing_latency':missing_latency[mid],
                       'p95_latency_seconds':times[math.ceil(.95*len(times))-1] if times else None,
                       'latency_method':'nearest rank of successful archived whole-response latencies'})
    return models


def evidence_gates(requirements,result,run,human,mids,legacy=False):
    checks=[]
    def add(code,passed,message,**extra):checks.append({'code':code,'passed':bool(passed),'message':message,**extra})
    live=run['source']=='live_benchmark'
    add('evidence_run_origin',live or requirements['allow_imported_runs'],
        'Stored run origin is '+run['source']+'. Imported evidence requires explicit governance permission.')
    # Imported-at is not measured-at. No substitution of the archive insertion time.
    date=parse_date(result.get('created_at') if live else result.get('measurement_observed_at'));stamp=datetime.now(timezone.utc)
    age=(stamp-date).total_seconds()/86400 if date else None
    add('evidence_run_age',legacy or (age is not None and -.0035<=age<=requirements['maximum_run_age_days']),
        'Live runs use original server measurement time. Imported runs require measurement_observed_at; archive, import and human-review timestamps do not establish freshness.',age_days=age)
    expected=requirements.get('dataset_sha256')
    add('evidence_dataset',not expected or result.get('dataset_sha256')==expected,
        'The measured dataset must match the configured golden-set hash when one is required.')
    models=model_evidence(canonical(result),canonical(human),canonical(sorted(mids)))
    for row in models:
        mid=row['model_id'];ci=row['quality_interval']
        add('evidence_sample_count',row['n']>=requirements['minimum_cases'],
            mid+': '+str(row['n'])+' graded cases; requires '+str(requirements['minimum_cases'])+'.',model_id=mid)
        width=ci['high']-ci['low'] if ci else None
        interval_ok=ci is not None and ci['confidence']>=.95 and width<=requirements['maximum_quality_interval_width']
        add('evidence_quality_interval',not requirements['require_confidence_interval'] or interval_ok,
            mid+': requires a recomputed 95% interval within the configured width.',model_id=mid,interval=ci)
        basis=ci['low'] if ci and requirements['require_confidence_interval'] else row['mean_quality']
        add('evidence_quality_floor',numeric(basis) and basis>=requirements['minimum_quality_lower_bound'],
            mid+': quality lower bound (or explicitly permitted mean) must meet the configured floor.',model_id=mid,value=basis)
        if requirements.get('max_p95_latency_seconds') is not None:
            add('evidence_latency_samples',row['latency_n']>=requirements['minimum_latency_samples'] and row['missing_latency']==0,
                mid+': the latency gate requires complete archived response timings and the configured sample count.',model_id=mid)
            add('evidence_latency_p95',numeric(row['p95_latency_seconds']) and row['p95_latency_seconds']<=requirements['max_p95_latency_seconds'],
                mid+': observed P95 must be at or below the configured limit.',model_id=mid,value=row['p95_latency_seconds'])
    return {'checks':checks,'models':models,'valid':all(x['passed'] for x in checks),
            'note':'Repeated identical prompt/reference/grading cases count once for quality inference; correlated different tasks can still violate independence. Organization acceptance thresholds over this frozen dataset. Imported evidence is not independently verified. Bootstrap intervals for subjective grades are descriptive; no provider SLA or general accuracy is certified.'}

# backend/governance.py
import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from .models_ext import DecisionRecord, Approval
from .database import get_db

router = APIRouter(prefix="/governance", tags=["governance"])

REQUIRED_APPROVALS = 2   # author cannot count

def canonical_hash(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()

@router.post("/decisions")
def create_decision(payload: Dict[str, Any], db: Session = Depends(get_db)):
    decision_id = str(uuid.uuid4())
    content = {
        "constraints": payload["constraints"],
        "shortlist": payload["shortlist"],
        "ranking_weights": payload.get("ranking_weights"),
        "evidence_snapshot": payload.get("evidence_snapshot"),
        "engine_version": payload.get("engine_version", "15.5"),
    }
    rec = DecisionRecord(
        decision_id=decision_id,
        title=payload.get("title", "Model selection"),
        service=payload.get("service"),
        author_id=payload["author_id"],
        constraints=payload["constraints"],
        shortlist=payload["shortlist"],
        ranking_weights=payload.get("ranking_weights"),
        engine_version=payload.get("engine_version", "15.5"),
        evidence_snapshot=payload.get("evidence_snapshot"),
        status="pending_approval",
        content_hash=canonical_hash(content),
    )
    db.add(rec)
    db.commit()
    return {"decision_id": decision_id, "content_hash": rec.content_hash, "status": rec.status}

@router.post("/decisions/{decision_id}/approve")
def approve_decision(
    decision_id: str,
    reviewer_id: str,
    vote: str = "approve",
    comment: str = "",
    db: Session = Depends(get_db),
):
    decision = db.query(DecisionRecord).filter_by(decision_id=decision_id).first()
    if not decision:
        raise HTTPException(404, "Decision not found")

    if reviewer_id == decision.author_id:
        raise HTTPException(403, "Author cannot approve their own decision")

    existing = db.query(Approval).filter_by(
        decision_id=decision_id, reviewer_id=reviewer_id
    ).first()
    if existing:
        raise HTTPException(400, "Reviewer already voted")

    approval = Approval(
        decision_id=decision_id,
        reviewer_id=reviewer_id,
        vote=vote,
        comment=comment,
    )
    db.add(approval)
    db.commit()

    # Count approvals
    approvals = db.query(Approval).filter_by(
        decision_id=decision_id, vote="approve"
    ).count()

    if approvals >= REQUIRED_APPROVALS:
        decision.status = "approved"
        decision.approved_at = datetime.now(timezone.utc)
        db.commit()

    return {
        "decision_id": decision_id,
        "status": decision.status,
        "approvals": approvals,
        "required": REQUIRED_APPROVALS,
    }
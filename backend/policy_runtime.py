"""Small opt-in policy consumer. Select only current approved configurations.

Callers provide their own provider transport and request identifier. This module
never imports a provider key, starts inference or changes a deployed router.
"""
import hashlib
import math
from datetime import datetime,timezone
from provenance import content_hash


class PolicyUnavailable(ValueError):pass
class RetryableModelFailure(Exception):pass


def _date(value):
    try:
        parsed=datetime.fromisoformat(value.replace('Z','+00:00'))
        if parsed.tzinfo is None:raise ValueError()
        return parsed
    except (TypeError,ValueError,AttributeError):raise PolicyUnavailable('Policy document needs valid timezone-aware issue and expiry timestamps.')


def validate_document(document,at=None):
    at=at or datetime.now(timezone.utc)
    if not isinstance(document,dict):raise PolicyUnavailable('Policy document must be an object.')
    issued=_date(document.get('issued_at'));expires=_date(document.get('expires_at'))
    if issued>at or expires<=at or not 0<(expires-issued).total_seconds()<=300:raise PolicyUnavailable('Policy validity window is absent, future, expired or too long. Refresh before routing.')
    policies=document.get('policies')
    if not isinstance(policies,list) or not policies:raise PolicyUnavailable('No active policy is available.')
    services=set()
    for policy in policies:
        if not isinstance(policy,dict) or policy.get('gates',{}).get('valid') is not True:raise PolicyUnavailable('A current approval or evidence gate is invalid.')
        if policy.get('service_id') in services:raise PolicyUnavailable('A service has multiple active policies.')
        services.add(policy.get('service_id'))
        config=policy.get('configuration')
        if not isinstance(config,dict) or content_hash(config)!=policy.get('content_sha256'):raise PolicyUnavailable('Policy content checksum does not match.')
        rules=config.get('policy') or {};routes=rules.get('routes') or []
        pins={p.get('model_id') for p in config.get('model_pins',[]) if isinstance(p,dict)}
        total=0;models=set()
        for route in routes:
            share=route.get('traffic_share');model=route.get('model_id')
            if model not in pins or model in models or not isinstance(share,(int,float)) or isinstance(share,bool) or not math.isfinite(share) or not 0<share<=1:raise PolicyUnavailable('Routing shares and model pins are invalid.')
            models.add(model);total+=share
        if not routes or abs(total-1)>1e-8:raise PolicyUnavailable('Route shares must sum to one.')
        fallback=rules.get('fallback_model_id')
        if fallback and fallback not in pins:raise PolicyUnavailable('Fallback model is not pinned.')
    return document


def select_route(document,service_id,request_id,at=None):
    validate_document(document,at)
    if not isinstance(request_id,str) or not request_id:raise PolicyUnavailable('Provide a stable nonempty request identifier, not raw prompt text.')
    policy=next((p for p in document['policies'] if p['service_id']==service_id),None)
    if not policy:raise PolicyUnavailable('This service has no valid active policy.')
    rules=policy['configuration']['policy'];routes=rules['routes']
    bucket=int.from_bytes(hashlib.sha256((service_id+'\0'+request_id).encode()).digest()[:8],'big')/2**64
    cumulative=0;selected=routes[-1]['model_id']
    for route in routes:
        cumulative+=route['traffic_share']
        if bucket<cumulative:selected=route['model_id'];break
    fallback=rules.get('fallback_model_id')
    return {'service_id':service_id,'policy_id':policy['id'],'policy_sha256':policy['content_sha256'],
            'primary_model_id':selected,'fallback_model_id':fallback if fallback!=selected else None,
            'valid_until':document['expires_at'],'allocation':'deterministic SHA-256 bucket over service ID and request ID; shares converge over traffic, not guaranteed in small batches'}


def execute(document,service_id,request_id,transport,at=None):
    """Caller-initiated synchronous transport; one explicit retryable fallback only."""
    route=select_route(document,service_id,request_id,at);attempts=[]
    try:
        attempts.append(route['primary_model_id']);answer=transport(route['primary_model_id'])
        return {**route,'used_model_id':route['primary_model_id'],'attempted_models':attempts,'fallback_used':False,'result':answer}
    except RetryableModelFailure:
        fallback=route['fallback_model_id']
        if not fallback:raise
        # Expiry is checked again after primary transport; stale policies cannot
        # authorize a second call. Tests can pass an explicit fixed clock.
        validate_document(document,at)
        attempts.append(fallback);answer=transport(fallback)
        return {**route,'used_model_id':fallback,'attempted_models':attempts,'fallback_used':True,'result':answer}

"""Observed provider-specific metadata, never fabricated decoding performance.

Primary schema: https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model
OpenRouter's aggregate output TPS includes first-token time. It cannot be used as
the decoder rate in TTFT + tokens / decode_rate, nor inverted to predict a request.
"""
import asyncio
import hashlib
import json
import math
import os
import re
import sqlite3
import time
from datetime import datetime, timezone
from urllib.parse import quote

import httpx
from errors import ServiceError
from provenance import content_hash, canonical, now
from release_security import storage_dir

DOC_URL = 'https://openrouter.ai/docs/api/api-reference/endpoints/list-all-endpoints-for-a-model'
PERFORMANCE_DOC_URL = 'https://openrouter.ai/docs/guides/best-practices/latency-and-performance'
TTL_SECONDS = 300
REFRESH_COOLDOWN_SECONDS = 30
_lock = asyncio.Lock()
_attempts = {}


def number(value, maximum=None):
    if isinstance(value, bool): return None
    try: value=float(value)
    except (TypeError, ValueError, OverflowError): return None
    return value if math.isfinite(value) and value >= 0 and (maximum is None or value <= maximum) else None


def safe_text(value, limit=300):
    return value[:limit] if isinstance(value,str) else None


def age_seconds(timestamp):
    try:
        stamp=datetime.fromisoformat(timestamp.replace('Z','+00:00'))
        current=datetime.now(timezone.utc)
        if stamp.tzinfo is None or stamp>current: return None
        return (current-stamp).total_seconds()
    except (TypeError, ValueError, AttributeError): return None


def freshness(observed_at):
    age=age_seconds(observed_at)
    return {'observed_at':observed_at,'age_seconds':round(age,3) if age is not None else None,
            'max_age_seconds':TTL_SECONDS,'status':'fresh' if age is not None and age<TTL_SECONDS else 'stale' if observed_at else 'unobserved',
            'meaning':'Age since this server received the metadata; provider measurement time and sample size may be absent.'}


def percentiles(value):
    if not isinstance(value,dict): return None
    # Only emit percentiles explicitly present upstream. No p95 interpolation.
    result={key:number(value[key]) for key in ('p50','p75','p90','p95','p99') if key in value}
    return result or None


def benchmark_evidence(raw, source_url, observed_at):
    """Whitelist the documented Design Arena schema; no generic score coercion."""
    result=[]
    rows=raw.get('design_arena') if isinstance(raw,dict) else None
    if not isinstance(rows,list): return result
    for row in rows[:200]:
        if not isinstance(row,dict): continue
        for metric,unit,maximum,higher in [('elo','rating',None,True),('win_rate','fraction',1,True),('rank','rank',None,False)]:
            value=number(row.get(metric),maximum)
            if value is None or metric=='rank' and (value<1 or not value.is_integer()): continue
            result.append({'benchmark':'Design Arena','arena':safe_text(row.get('arena'),100),
                           'category':safe_text(row.get('category'),100),'metric':metric,'value':value,
                           'unit':unit,'higher_is_better':higher,'source_url':source_url,'observed_at':observed_at,
                           'measured_at':None,'sample_size':None,'confidence_interval':None,'methodology_url':None,
                           'quality_conversion':None,
                           'note':'Upstream named benchmark metadata. Rating/rank is not task accuracy; no conversion to the calculator quality scale.'})
    return result


def endpoint_url(model_id):
    if not isinstance(model_id,str) or len(model_id)>200 or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:@-]*',model_id):
        raise ServiceError('invalid_model_id','Select a catalog model ID in author/slug form.',http_status=400)
    author,slug=model_id.split('/',1)
    return f'https://openrouter.ai/api/v1/models/{quote(author,safe="")}/{quote(slug,safe="")}/endpoints'


def normalize_endpoint(raw,model_id,source_url,observed_at):
    if not isinstance(raw,dict): return None
    if raw.get('model_id') not in (None,model_id):
        raise ValueError('Provider response model identity mismatch')
    pricing=raw.get('pricing') if isinstance(raw.get('pricing'),dict) else {}
    identity={k:safe_text(raw.get(k)) for k in ('provider_name','tag','name','quantization','region','service_tier')}
    if not identity['provider_name'] and not identity['tag']: return None
    def price(key):
        v=number(pricing.get(key)); return number(v*1_000_000) if v is not None else None
    return {'endpoint_id':content_hash({'model_id':model_id,**identity})[:24], 'model_id':model_id, **identity,
            'record_sha256':content_hash(raw),'source_url':source_url,'schema_source_url':DOC_URL,'observed_at':observed_at,
            'currency':'USD','input_price_per_million':price('prompt'),'output_price_per_million':price('completion'),
            'cached_read_price_per_million':price('input_cache_read'),'cached_write_price_per_million':price('input_cache_write'),
            'request_price_usd':number(pricing.get('request')),'raw_pricing':pricing,
            'pricing_scope':'This exact provider endpoint and returned conditional pricing fields; no cheapest-price/fastest-provider mixing.',
            'context_window':number(raw.get('context_length')),'max_prompt_tokens':number(raw.get('max_prompt_tokens')),
            'max_completion_tokens':number(raw.get('max_completion_tokens')),
            'data_residency':safe_text(raw.get('data_residency')),
            'rate_limits':raw.get('rate_limits') if isinstance(raw.get('rate_limits'),dict) else None,
            'status':raw.get('status') if isinstance(raw.get('status'),(str,int)) and not isinstance(raw.get('status'),bool) else None,
            'supported_parameters':[v[:80] for v in (raw.get('supported_parameters') or [])[:200] if isinstance(v,str)] if isinstance(raw.get('supported_parameters'),list) else None,
            'supports_implicit_caching':raw.get('supports_implicit_caching') if isinstance(raw.get('supports_implicit_caching'),bool) else None,
            'ttft_seconds':percentiles(raw.get('latency_last_30m')),
            'throughput_tokens_per_second':percentiles(raw.get('throughput_last_30m')),
            'measurement_window':'last_30m','measurement_sample_size':None,
            'performance_provenance':{'source_url':source_url,'observed_at':observed_at,
                                      'measured_at':None,'sample_size':None,'confidence_interval':None,
                                      'methodology_url':PERFORMANCE_DOC_URL,'window':'provider-reported last_30m aggregates',
                                      'workload_scope':None,'applies_to_workload':False},
            'throughput_definition':'Provider aggregate whole-response tokens per second, including first-token time. Not decoding speed and not an invertible request-latency predictor.',
            'latency_definition':'Provider-reported first-token latency distribution. Not end-to-end response latency for your workload.',
            'uptime_percent':{k:number(raw.get(k),100) for k in ('uptime_last_5m','uptime_last_30m','uptime_last_1d')},
            'unknown_note':'Region, residency, rate limits, uncertainty and sample counts are unknown when not explicitly supplied. Quantization and provider identity remain separate.'}


def db_connect():
    db=sqlite3.connect(storage_dir()/'catalog.sqlite3',timeout=10);db.row_factory=sqlite3.Row
    db.execute('CREATE TABLE IF NOT EXISTS endpoint_observations(model_id TEXT,version INTEGER,observed_at TEXT,content_sha256 TEXT,body TEXT,PRIMARY KEY(model_id,version))')
    return db


def latest(model_id):
    with db_connect() as db:
        row=db.execute('SELECT body FROM endpoint_observations WHERE model_id=? ORDER BY version DESC LIMIT 1',(model_id,)).fetchone()
    return json.loads(row['body']) if row else None


def public_record(row,warning=None):
    fresh=freshness(row['observed_at'])
    return {**row,'freshness':fresh,'stale':fresh['status']!='fresh',
            'warnings':row.get('warnings',[])+([warning] if warning else [])}


async def get_evidence(model_id,refresh=False):
    url=endpoint_url(model_id)
    cached=latest(model_id)
    age=age_seconds(cached['observed_at']) if cached else None
    if cached and age is not None and age < (REFRESH_COOLDOWN_SECONDS if refresh else TTL_SECONDS):
        return public_record(cached)
    async with _lock:
        cached=latest(model_id)
        age=age_seconds(cached['observed_at']) if cached else None
        if cached and age is not None and age < (REFRESH_COOLDOWN_SECONDS if refresh else TTL_SECONDS):
            return public_record(cached)
        attempt_key=(str(storage_dir()),model_id)
        previous_attempt=_attempts.get(attempt_key)
        if previous_attempt and time.monotonic()-previous_attempt<REFRESH_COOLDOWN_SECONDS:
            if cached:return public_record(cached,'Provider refresh cooldown is active; the last observation timestamp is unchanged.')
            raise ServiceError('endpoint_refresh_cooldown','Provider metadata was just requested. Retry after the short refresh cooldown.',http_status=429,retry_after=REFRESH_COOLDOWN_SECONDS)
        # Restrict public proxy to current known model IDs, as well as fixed host/path.
        import registry
        models=await registry.get_cached_models()
        listed=next((r for r in models if r['id']==model_id),None)
        if listed is None:
            raise ServiceError('model_not_listed','That model is not in the last observed public catalog.',http_status=404)
        if len(_attempts)>=1024:_attempts.pop(next(iter(_attempts)))
        _attempts[attempt_key]=time.monotonic()
        headers={}
        # Both keys go only to the same fixed OpenRouter metadata origin. This
        # read-only request does not perform inference or incur token charges.
        key=(os.getenv('OPENROUTER_METADATA_KEY','') or os.getenv('OPENROUTER_API_KEY','')).strip()
        if key: headers['Authorization']='Bearer '+key
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(20,connect=8),follow_redirects=False) as client:
                response=await client.get(url,headers=headers)
                response.raise_for_status()
                if len(response.content)>4_000_000:raise ValueError('Oversized endpoint metadata')
                raw=response.json()
            data=raw.get('data') if isinstance(raw,dict) else None
            if not isinstance(data,dict) or data.get('id')!=model_id or not isinstance(data.get('endpoints'),list) or len(data['endpoints'])>256:
                raise ValueError('Unexpected endpoint schema')
            observed_at=now()
            endpoints=[normalize_endpoint(e,model_id,url,observed_at) for e in data['endpoints']]
            endpoints=[e for e in endpoints if e is not None]
            ids=[e['endpoint_id'] for e in endpoints]
            if len(ids)!=len(set(ids)):raise ValueError('Duplicate endpoint identities')
            digest=content_hash(data)
            record={'model_id':model_id,'source_url':url,'observed_at':observed_at,
                    'measured_at':None,'sample_size':None,'endpoint_validation':'catalog_metadata_only',
                    'raw_response_sha256':hashlib.sha256(response.content).hexdigest(),'content_sha256':digest,
                    'endpoints':endpoints,'benchmark_evidence':benchmark_evidence(data.get('benchmarks') or listed.get('public_benchmarks'),url if data.get('benchmarks') else registry.MODELS_URL,observed_at if data.get('benchmarks') else listed.get('observed_at')),
                    'warnings':['Percentiles describe mixed upstream requests; workload distribution and measurement sample counts are not supplied.','No quality/100 or pure decoding speed is inferred from these metrics.']}
            with db_connect() as db:
                db.execute('BEGIN IMMEDIATE')
                previous=db.execute('SELECT version,content_sha256 FROM endpoint_observations WHERE model_id=? ORDER BY version DESC LIMIT 1',(model_id,)).fetchone()
                version=previous['version']+1 if previous else 1
                record['version']=version
                db.execute('INSERT INTO endpoint_observations VALUES(?,?,?,?,?)',(model_id,version,observed_at,digest,canonical(record)))
                db.execute('DELETE FROM endpoint_observations WHERE model_id=? AND version NOT IN (SELECT version FROM endpoint_observations WHERE model_id=? ORDER BY version DESC LIMIT 20)',(model_id,model_id))
            return public_record(record)
        except (httpx.HTTPError,ValueError,TypeError) as exc:
            unauthorized=isinstance(exc,httpx.HTTPStatusError) and exc.response.status_code in (401,403)
            message='Provider metadata requires an operator-configured OpenRouter key with metadata access (OPENROUTER_METADATA_KEY or OPENROUTER_API_KEY).' if unauthorized else 'Provider endpoint metadata could not be refreshed.'
            if cached:return public_record(cached,message+' Showing the original observation timestamp.')
            raise ServiceError('endpoint_metadata_auth_required' if unauthorized else 'endpoint_metadata_unavailable',message,
                               'No metrics were synthesized. Retry later or add your own measured evidence.',http_status=503) from None

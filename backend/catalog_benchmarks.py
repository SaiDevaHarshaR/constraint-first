"""Provider-published benchmark discovery, independent of inference and private keys.
The documented OpenRouter benchmark endpoint aggregates Artificial Analysis indices.
A feed snapshot is not an evaluation run, endpoint certification or SLA.
"""
import asyncio
import hashlib
import json
import math
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
import httpx
from provenance import content_hash, now
from release_security import storage_dir

URL = 'https://openrouter.ai/api/v1/benchmarks'
DOC = 'https://openrouter.ai/docs/api/api-reference/benchmarks/get-benchmarks'
METHOD = 'https://artificialanalysis.ai/methodology/intelligence-benchmarking'
DATA = Path(__file__).resolve().parent.parent / 'data'
SOURCES = ('aider-evidence.json','livebench-evidence.json','publisher-cohort.json')
TTL = 21600
MAX_BYTES = 8_000_000
_lock = asyncio.Lock()
_last_attempt = 0.0
_last_error = None


def timestamp(value):
    if not isinstance(value,str) or len(value)>64:return None
    try:
        d=datetime.fromisoformat(value.replace('Z','+00:00'))
        if d.tzinfo is None or d>datetime.now(timezone.utc):return None
        return d.astimezone(timezone.utc).isoformat()
    except ValueError:return None


def normalize(raw, observed_at):
    if not isinstance(raw,dict) or not isinstance(raw.get('data'),list) or len(raw['data'])>10000:raise ValueError('Unexpected benchmark response')
    meta=raw.get('meta')
    if not isinstance(meta,dict):raise ValueError('Missing benchmark metadata')
    as_of=timestamp(meta.get('as_of'))
    if not as_of:raise ValueError('Missing valid upstream snapshot date')
    if meta.get('source') not in (None,'artificial-analysis'):raise ValueError('Unexpected benchmark source')
    revision=content_hash(raw)
    source={'label':'Artificial Analysis indices via OpenRouter','url':'https://openrouter.ai/benchmarks','methodology_url':METHOD,'data_url':URL,'documentation_url':DOC,'attribution':'Artificial Analysis, delivered by OpenRouter. Native index values, not task accuracy.'}
    metrics={'intelligence_index':'intelligence','coding_index':'coding','agentic_index':'agentic_coding'}
    records=[];seen=set()
    for row in raw['data']:
        if not isinstance(row,dict) or row.get('source')!='artificial-analysis':continue
        mid=row.get('model_permaslug')
        if not isinstance(mid,str) or len(mid)>200 or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:@-]*',mid) or mid in ('openrouter/free','openrouter/auto'):continue
        row_hash=content_hash(row)
        # API version is not the version of the index's evaluation protocol.
        # Keep snapshot scope separate, and do not assert a benchmark revision the API did not supply.
        for field,dim in metrics.items():
            v=row.get(field)
            if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or not 0<=v<=100:continue
            key=(mid,field,row_hash)
            if key in seen:continue
            seen.add(key)
            scale=f'AA {field} / feed {as_of[:10]} / {revision[:8]}'
            rid='openrouter-aa/'+row_hash+'/'+field
            evidence={'kind':'public_benchmark','scale':scale,'source':source['label'],'source_url':URL,'method':'Native published index as returned by OpenRouter; no conversion to task accuracy. The feed does not certify a common evaluation version or serving configuration. Exploratory only until independently validated.', 'date':None,'published_at':as_of,'checked_at':observed_at,'n':None,'ci_low':None,'ci_high':None,'confidence_level':None,'ci_method':None,'dataset_id':'AA-feed/'+field,'dataset_version':as_of,'source_revision':revision,'source_snapshot_sha256':revision,'source_record_sha256':row_hash,'metric':field,'unit':'index points','grading':'publisher composite index','protocol_version':'feed snapshot; underlying benchmark protocol unverified','publisher':'Artificial Analysis','checkpoint':mid,'endpoint_verified':False,'source_verified':False,'contamination_notes':'Training overlap, test cases, and configuration not supplied in feed.','catalog_match_kind':'provider_permaslug_association','catalog_mapping_note':'Exact permaslug association, not route/weights or protocol verification.','catalog_version_pinned':False}
            records.append({'id':rid,'checkpoint':mid,'display_name':str(row.get('display_name') or mid)[:300],'benchmark':scale,'catalog_ids':[mid],'match_kind':'provider_permaslug_association','mapping_note':evidence['catalog_mapping_note'],'version_pinned':False,'reported_at':None,'n':None,'settings':{'feed_as_of':as_of,'api_version':str(meta.get('version') or 'unknown')[:80],'metric':field,'original_value':v,'model_permaslug':mid,'source_record_sha256':row_hash},'quality':{'score':v,'dimension':dim,'evidence':evidence},'limitations':['No run date, sample count, CI, protocol revision or workload latency supplied.','Feed scores are not task success probabilities; no endpoint equivalence or inference availability is asserted.']})
    if not records:raise ValueError('No usable named benchmark index records')
    return {'source':source,'snapshot':{'observed_at':observed_at,'as_of':as_of,'origin':'openrouter_benchmark_api','content_sha256':revision,'max_age_seconds':TTL},'records':records,'warnings':['These are upstream index observations, not independently verified endpoint evaluations. Underlying benchmark protocol and reasoning settings may be unspecified.']}


def cache_file():return storage_dir()/'catalog_benchmark_feed.json'

def cached():
    try:
        p=cache_file()
        if p.stat().st_size>MAX_BYTES*8:return None
        return json.loads(p.read_text(encoding='utf-8'))
    except (OSError,ValueError):return None


def age(p):
    try:return (datetime.now(timezone.utc)-datetime.fromisoformat(p['snapshot']['observed_at'].replace('Z','+00:00'))).total_seconds()
    except (KeyError,TypeError,ValueError,AttributeError):return float('inf')


async def fetch_feed():
    global _last_attempt,_last_error
    # Use only the configured host key for the shared public cache. Never use a user's private key.
    key=os.getenv('OPENROUTER_API_KEY','').strip()
    enabled=os.getenv('PUBLIC_BENCHMARK_FEED_ENABLED','1')=='1' and os.getenv('CONSTRAINT_REQUIRE_DATA_RESIDENCY')!='1'
    saved=cached()
    if not enabled or not key:return saved, 'Cached feed; refresh disabled or host key absent' if saved else 'Host OpenRouter key not configured or feed disabled'
    if saved and 0<=age(saved)<TTL:return saved,'Cached feed'
    async with _lock:
        saved=cached()
        if saved and 0<=age(saved)<TTL:return saved,'Cached feed'
        if _last_attempt and time.monotonic()-_last_attempt<300:return saved,_last_error or 'Feed refresh cooldown'
        _last_attempt=time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(8,connect=4),follow_redirects=False) as client:
                async with client.stream('GET',URL,params={'source':'artificial-analysis'},headers={'Authorization':'Bearer '+key,'Accept':'application/json'}) as r:
                    r.raise_for_status();buf=bytearray()
                    async for chunk in r.aiter_bytes():
                        if len(buf)+len(chunk)>MAX_BYTES:raise ValueError('Benchmark response too large')
                        buf.extend(chunk)
            result=normalize(json.loads(buf),now())
            path=cache_file();tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding='utf-8');os.replace(tmp,path)
            _last_error=None
            return result,'Fetched upstream benchmark metadata'
        except (httpx.HTTPError,ValueError,TypeError,OSError,OverflowError):
            _last_error='Upstream benchmark feed unavailable; using last successful snapshot if present'
            return saved,_last_error


async def library():
    packs=[];statuses=[]
    for file in SOURCES:
        try:
            p=json.loads((DATA/file).read_text(encoding='utf-8'));packs.append(p);statuses.append({'source':file,'status':'bundled historical','count':len(p['records'])})
        except (OSError,ValueError,KeyError):statuses.append({'source':file,'status':'unavailable','count':0})
    feed,status=await fetch_feed()
    if feed:
        feed['snapshot']['stale']=not 0<=age(feed)<TTL
        packs.append(feed)
    statuses.append({'source':'OpenRouter / Artificial Analysis','status':status,'count':len(feed['records']) if feed else 0})
    return {'payloads':packs,'sources':statuses,'note':'Historical associations and feed permaslugs are discovery evidence only. No invented latency or endpoint verification.'}

"""Attributed, refreshable public benchmark results; never endpoint certification.

Only the fixed Aider primary-source URL is fetched. A source snapshot ships with
the app so public evidence remains inspectable without an account or network.
No prompts, model calls, paid API, arbitrary URL fetch or inferred API latency.
"""
import asyncio
import copy
import hashlib
import json
import math
import re
import sqlite3
import time
from datetime import date, datetime, timezone
from pathlib import Path

import httpx
import yaml
from errors import ServiceError
from provenance import canonical, content_hash, now
from release_security import storage_dir

DATA_DIR = Path(__file__).resolve().parent.parent / 'data'
SOURCE_ID = 'aider-polyglot'
SOURCE_URL = 'https://raw.githubusercontent.com/Aider-AI/aider/main/aider/website/_data/polyglot_leaderboard.yml'
SOURCE_PAGE = 'https://aider.chat/docs/leaderboards/'
METHODOLOGY_URL = 'https://aider.chat/2024/12/21/polyglot.html'
LICENSE_URL = 'https://github.com/Aider-AI/aider/blob/main/LICENSE.txt'
SCALE = 'aider-polyglot-225/after-two-attempts'
TTL_SECONDS = 86400
COOLDOWN_SECONDS = 60
MAX_BYTES = 2_000_000
_lock = asyncio.Lock()
_last_attempt = {}


class SourceLoader(yaml.SafeLoader):
    """The source uses flat records. Ambiguous duplicate keys are not accepted."""
    def construct_mapping(self,node,deep=False):
        result={}
        for key_node,value_node in node.value:
            key=self.construct_object(key_node,deep=deep)
            if not isinstance(key,str) or key in result:
                raise ValueError('Duplicate or non-string benchmark field')
            result[key]=self.construct_object(value_node,deep=deep)
        return result


def finite(value, minimum=0, maximum=None):
    if isinstance(value, bool) or not isinstance(value, (float, int)):
        return None
    number = float(value)
    return number if math.isfinite(number) and number >= minimum and (maximum is None or number <= maximum) else None


def integer(value, minimum=0, maximum=100000):
    number = finite(value, minimum, maximum)
    return int(number) if number is not None and number.is_integer() else None


def reported_date(value):
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    return None


def wilson(passed, n):
    """Derived interval, explicitly conditional; not a publisher-reported CI."""
    z = 1.959963984540054
    p = passed / n
    divisor = 1 + z*z/n
    center = (p + z*z/(2*n)) / divisor
    half = z * math.sqrt(p*(1-p)/n + z*z/(4*n*n)) / divisor
    return {'low':round(max(0, center-half)*100, 6), 'high':round(min(1, center+half)*100, 6),
            'confidence':0.95, 'method':'Wilson score interval', 'origin':'computed_from_reported_integer_counts',
            'assumptions':'Treats these benchmark case outcomes as independent Bernoulli observations. Does not estimate general task accuracy, repeated-run variability, endpoint equivalence or workload transfer.'}


def source_definition():
    return {'id':SOURCE_ID,'label':'Aider polyglot coding benchmark','url':SOURCE_PAGE,
            'data_url':SOURCE_URL,'methodology_url':METHODOLOGY_URL,'license':'Apache-2.0','license_url':LICENSE_URL,
            'attribution':'Aider / Paul Gauthier and contributors. Source results are adapted with provenance; no endorsement.',
            'scope':'Model plus Aider configuration on 225 difficult Exercism exercises across six languages. Published pass rate after up to two attempts; not universal model quality.'}


def mappings():
    data = json.loads((DATA_DIR / 'aider-checkpoint-map.json').read_text(encoding='utf-8'))
    return data['models']


def normalize_record(row, snapshot, mapping):
    if not isinstance(row, dict):
        raise ValueError('Benchmark row is not an object')
    name = row.get('model')
    if not isinstance(name, str) or not name.strip() or len(name) > 300:
        raise ValueError('Benchmark model identity is missing')
    score = finite(row.get('pass_rate_2'), maximum=100)
    if score is None:
        raise ValueError('Invalid benchmark pass rate')
    date_value = reported_date(row.get('date'))
    test_cases = integer(row.get('test_cases'), 1)
    total_tests = integer(row.get('total_tests'), 1)
    passed = integer(row.get('pass_num_2'))
    # The source has occasional partial runs or conflicting summaries. Never
    # recover an integer success count by multiplying a rounded percentage.
    counts_consistent = bool(test_cases and passed is not None and passed <= test_cases
                             and abs(score - passed/test_cases*100) <= 0.051)
    complete_suite = bool(test_cases == total_tests == 225)
    n = test_cases if counts_consistent else None
    interval = wilson(passed, n) if n and complete_suite else None
    multi_model = bool(row.get('editor_model')) or ' + ' in name or '--architect' in str(row.get('command') or '')
    match = mapping.get(name, {}) if not multi_model else {}
    catalog_ids = list(match.get('catalog_ids') or [])
    match_kind = match.get('match_kind', 'unmapped_configuration' if not multi_model else 'multiple_model_configuration')
    source_url = snapshot.get('pinned_url') or SOURCE_URL
    settings = {key:row.get(key) for key in ('command','edit_format','editor_model','editor_edit_format','reasoning_effort','thinking_tokens','versions','commit_hash') if row.get(key) is not None}
    settings['configuration_label'] = name
    record_sha = content_hash({k:(v.isoformat() if isinstance(v,(date,datetime)) else v) for k,v in row.items()})
    limitations = [
        'Historical model-plus-tool benchmark. Provider routing, model revisions, quantization, prompts and reasoning settings may differ from your endpoint.',
        'No current endpoint validation or task-specific accuracy is established. Run your own golden set before a production decision.',
        'Seconds per case include the benchmark workflow and possible retries. They are not API response latency, TTFT, decoding throughput or an SLA.'
    ]
    if not complete_suite:
        limitations.append('This is a partial or inconsistent suite summary; do not assume it used the same 225-case population as complete runs.')
    if not counts_consistent:
        limitations.append('Reported integer counts do not reproduce the published percentage within its rounding precision. The score is preserved; sample size and interval used for scoring remain unknown.')
    if not date_value:
        limitations.append('The source did not supply a valid run date. The download date is not substituted.')
    if not catalog_ids:
        limitations.append('No reviewed single-model catalog mapping is available. This record is viewable but cannot be attached automatically.')
    if match.get('note'):
        limitations.append(match['note'])
    method = 'Aider polyglot: published pass_rate_2 after up to two attempts on Exercism coding exercises. Model plus edit-format/tool/reasoning configuration; settings and run date are preserved. '
    method += 'Source run '+str(row.get('dirname') or 'not supplied')+'. Configuration: '+json.dumps(settings,sort_keys=True,ensure_ascii=False)+'. '
    if interval:
        method += 'The displayed Wilson interval is computed locally from source integer pass_num_2/test_cases; it was not reported by the publisher. '+interval['assumptions']
    quality = {'score':score,'dimension':'coding','evidence':{
        'kind':'public_benchmark','scale':SCALE if complete_suite else SCALE+'/partial-run',
        'source':'Aider public polyglot leaderboard','source_url':source_url,'method':method,
        'date':date_value,'n':n,'passed':passed,'total':test_cases,
        'ci_low':interval['low'] if interval else None,'ci_high':interval['high'] if interval else None,
        'ci_method':'Computed Wilson 95%; conditional on independent benchmark cases; not publisher-reported' if interval else None,
        'confidence_level':0.95 if interval else None,'checkpoint':name,'endpoint_verified':False,'source_verified':False,
        'publisher':'Aider','checked_at':snapshot['observed_at'],'dataset_id':'aider-polyglot','dataset_version':'2024-12-21',
        'source_snapshot_sha256':snapshot['content_sha256'],'source_record_sha256':record_sha,'source_revision':snapshot.get('source_commit'),
        'run_id':str(row.get('dirname') or '')[:300],'score_type':'case pass proportion after up to two attempts','metric':'pass_rate_2','unit':'percent'
    }}
    return {'id':content_hash({'source':SOURCE_ID,'dirname':row.get('dirname'),'name':name,'settings':settings,'date':date_value})[:24],
            'checkpoint':name,'display_name':name,'benchmark':'Aider polyglot','dimension':'coding','score':score,
            'n':n,'passed':passed,'reported_test_cases':test_cases,'reported_total_tests':total_tests,'counts_consistent':counts_consistent,
            'complete_suite':complete_suite,'reported_at':date_value,'published_interval':None,'computed_interval':interval,
            'catalog_ids':catalog_ids,'match_kind':match_kind,'version_pinned':bool(match.get('version_pinned')),
            'mapping_source_url':match.get('source_url'),'mapping_note':match.get('note'),
            'settings':settings,'source_url':source_url,'source_record_sha256':record_sha,
            'benchmark_runtime_seconds_per_case':finite(row.get('seconds_per_case')),
            'benchmark_total_cost_usd':finite(row.get('total_cost')),
            'quality':quality,'limitations':limitations}


def normalize_source(raw_bytes, observed_at, *, source_commit=None, source_updated_at=None, source_last_modified=None, origin='remote'):
    if not isinstance(raw_bytes, bytes) or not raw_bytes or len(raw_bytes) > MAX_BYTES:
        raise ValueError('Invalid benchmark source size')
    parsed = yaml.load(raw_bytes,Loader=SourceLoader)
    if not isinstance(parsed, list) or not 1 <= len(parsed) <= 1000:
        raise ValueError('Unexpected benchmark source schema')
    if any(not isinstance(row,dict) or len(row)>100 or any(not isinstance(v,(str,int,float,bool,date,type(None))) for v in row.values()) for row in parsed):
        raise ValueError('Benchmark source records must be flat scalar fields')
    if source_commit is not None and not re.fullmatch(r'[0-9a-f]{40}',source_commit):
        raise ValueError('Invalid source revision')
    digest = hashlib.sha256(raw_bytes).hexdigest()
    snapshot = {'observed_at':observed_at,'content_sha256':digest,'source_commit':source_commit,
                'source_updated_at':source_updated_at,'source_last_modified':source_last_modified,'origin':origin,
                'pinned_url':SOURCE_URL.replace('/main/','/'+source_commit+'/') if source_commit else None,
                'measurement_dates_are_download_dates':False}
    mapping = mappings()
    records = [normalize_record(row,snapshot,mapping) for row in parsed]
    if len({row['id'] for row in records}) != len(records):
        raise ValueError('Duplicate benchmark run identity')
    return {'schema':'constraint-public-evidence/v1','source':source_definition(),'snapshot':snapshot,'records':records,
            'warnings':['Publisher benchmark dates, model configurations and endpoint applicability must be reviewed. Refreshing this file does not make the historical runs current.',
                        'No universal quality score, provider service latency or publisher confidence interval is manufactured.']}


def bundled():
    data = json.loads((DATA_DIR / 'aider-evidence.json').read_text(encoding='utf-8'))
    if data.get('schema') != 'constraint-public-evidence/v1' or data.get('source',{}).get('id') != SOURCE_ID:
        raise ValueError('Invalid bundled public evidence')
    return data


def connect():
    db = sqlite3.connect(storage_dir()/'public-evidence.sqlite3',timeout=10)
    db.row_factory = sqlite3.Row
    db.execute('CREATE TABLE IF NOT EXISTS snapshots(version INTEGER PRIMARY KEY, observed_at TEXT, content_sha256 TEXT, body TEXT)')
    return db


def cached():
    try:
        with connect() as db:
            row = db.execute('SELECT body FROM snapshots ORDER BY version DESC LIMIT 1').fetchone()
        if row:
            return json.loads(row['body'])
    except (sqlite3.Error,OSError,ValueError):
        pass
    return bundled()


def age_seconds(value, as_of=None):
    try:
        start = datetime.fromisoformat(value.replace('Z','+00:00'))
        end = datetime.fromisoformat((as_of or now()).replace('Z','+00:00'))
        if start.tzinfo is None or end.tzinfo is None or start > end:
            return None
        return (end-start).total_seconds()
    except (ValueError,AttributeError,TypeError):
        return None


def public_view(data, model_id=None, warning=None):
    result = copy.deepcopy(data)
    all_records = result['records']
    if model_id is not None:
        if not isinstance(model_id,str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:@-]*',model_id) or len(model_id)>200:
            raise ServiceError('invalid_model_id','Use the exact catalog model ID.',http_status=400)
        result['records'] = [r for r in all_records if model_id in r['catalog_ids']]
        result['model_id'] = model_id
    age = age_seconds(data['snapshot']['observed_at'])
    result['snapshot'].update(age_seconds=round(age,3) if age is not None else None,max_age_seconds=TTL_SECONDS,
                              stale=age is None or age>TTL_SECONDS)
    result['coverage'] = {'total_runs':len(all_records),'mapped_runs':sum(bool(r['catalog_ids']) for r in all_records),
                          'mapped_model_ids':sorted({mid for row in all_records for mid in row['catalog_ids']}),
                          'complete_counted_runs':sum(bool(r['complete_suite'] and r['counts_consistent']) for r in all_records),
                          'result_count':len(result['records'])}
    if warning:
        result['warnings'].append(warning)
    if model_id is not None and not result['records']:
        result['warnings'].append('This exact endpoint/checkpoint has no reviewed mapping in this source. Other model-family scores are not substituted. Measure it on your golden set.')
    return result


async def get_public_evidence(model_id=None, refresh=False):
    data = cached()
    # Initial navigation is immediate and free. Refresh is an explicit public
    # metadata action; it never runs inference or sends user content upstream.
    if not refresh:
        return public_view(data,model_id)
    public_view(data,model_id)  # Reject malformed IDs before any network request.
    async with _lock:
        key = str(storage_dir())
        previous = _last_attempt.get(key)
        if previous is not None and time.monotonic()-previous < COOLDOWN_SECONDS:
            return public_view(cached(),model_id,'Refresh cooldown is active. The original source/run timestamps are unchanged.')
        _last_attempt[key] = time.monotonic()
        if len(_last_attempt)>32:
            _last_attempt.pop(next(iter(_last_attempt)))
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(20,connect=8),follow_redirects=False) as client:
                async with client.stream('GET',SOURCE_URL,headers={'Accept':'text/plain'}) as response:
                    response.raise_for_status()
                    chunks=[];size=0
                    async for chunk in response.aiter_bytes():
                        size+=len(chunk)
                        if size>MAX_BYTES:
                            raise ValueError('Oversized benchmark source')
                        chunks.append(chunk)
                    raw = b''.join(chunks)
                    last_modified = response.headers.get('last-modified')
            known = data['snapshot'] if hashlib.sha256(raw).hexdigest()==data['snapshot']['content_sha256'] else {}
            normalized = normalize_source(raw,now(),source_commit=known.get('source_commit'),source_updated_at=known.get('source_updated_at'),source_last_modified=last_modified)
            try:
                with connect() as db:
                    db.execute('BEGIN IMMEDIATE')
                    version = (db.execute('SELECT MAX(version) FROM snapshots').fetchone()[0] or 0)+1
                    normalized['snapshot']['version'] = version
                    db.execute('INSERT INTO snapshots VALUES(?,?,?,?)',(version,normalized['snapshot']['observed_at'],normalized['snapshot']['content_sha256'],canonical(normalized)))
                    db.execute('DELETE FROM snapshots WHERE version NOT IN (SELECT version FROM snapshots ORDER BY version DESC LIMIT 20)')
            except (OSError,sqlite3.Error):
                normalized['warnings'].append('Source was fetched, but durable evidence history could not be saved.')
            return public_view(normalized,model_id)
        except (httpx.HTTPError,ImportError,ValueError,TypeError,yaml.YAMLError,RecursionError):
            return public_view(data,model_id,'Public benchmark refresh failed. The last verified source snapshot is retained with its original observation and run dates.')

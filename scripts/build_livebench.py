"""Reproduce the bundled historical LiveBench evidence. No network or model calls.
Data attribution: LiveBench, https://livebench.ai/ (CC BY 4.0 published results).
Source Git blob verified against the publisher; public score rows do not establish
per-case outcomes, measurement date, or endpoint parity.
"""
import csv, hashlib, json, statistics
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data'
VERSION='2026-06-25'
EXPECTED='17c5d65a7e8a4a3994466becc571026d582caa18'
CSV_URL='https://github.com/LiveBench/livebench.github.io/blob/main/public/table_2026_06_25.csv'
RAW_URL='https://raw.githubusercontent.com/LiveBench/livebench.github.io/main/public/table_2026_06_25.csv'
CATEGORY_URL='https://github.com/LiveBench/livebench.github.io/blob/main/public/categories_2026_06_25.json'
SOURCE='https://livebench.ai/'
# Candidate model-family associations manually reviewed against public OpenRouter cards.
# NO automatic endpoint equivalence, revision or reasoning setting assertions.
MAPPING={'deepseek-v4-flash':'deepseek/deepseek-v4-flash','deepseek-v4-pro':'deepseek/deepseek-v4-pro','gpt-5.2-codex':'openai/gpt-5.2-codex','gemini-3.1-pro-preview-high':'google/gemini-3.1-pro-preview',
         'claude-opus-4-6-thinking-auto-high-effort':'anthropic/claude-opus-4.6',
         'claude-sonnet-4-6-thinking-auto-medium-effort':'anthropic/claude-sonnet-4.6',
         'gpt-5.4-mini-xhigh':'openai/gpt-5.4-mini','gpt-5.4-nano-xhigh':'openai/gpt-5.4-nano',
         'glm-5.2':'z-ai/glm-5.2','qwen3.6-27b':'qwen/qwen3.6-27b',
         'minimax-m3':'minimax/minimax-m3','kimi-k2.6-thinking':'moonshotai/kimi-k2.6'}
DIMENSIONS={'Reasoning':'reasoning','Coding':'coding','Agentic Coding':'agentic_coding','Mathematics':'mathematics','Data Analysis':'data_analysis','Language':'language','IF':'instruction_following'}
def build():
    raw=(DATA/'livebench-2026-06-25.csv').read_bytes()
    blob=hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()
    if blob!=EXPECTED: raise ValueError('LiveBench CSV differs from verified source blob')
    category_bytes=(DATA/'livebench-categories.json').read_bytes()
    if hashlib.sha1(f'blob {len(category_bytes)}\0'.encode()+category_bytes).hexdigest()!='50b5672fe14023f5ba14efc1ce16e221e6573056':raise ValueError('Category definitions differ from verified source blob')
    categories=json.loads(category_bytes)
    if set(categories)!=set(DIMENSIONS):raise ValueError('Category definitions changed')
    digest=hashlib.sha256(raw).hexdigest()
    rows=list(csv.DictReader(raw.decode().splitlines()))
    out=[]
    for row in rows:
        checkpoint=row['model'];values={k:float(v) for k,v in row.items() if k!='model'}
        if any(not 0<=v<=100 for v in values.values()):raise ValueError('Out of range source value')
        for category,fields in categories.items():
            dim=DIMENSIONS[category];score=round(statistics.mean(values[x] for x in fields),8)
            mapping=MAPPING.get(checkpoint)
            scale=f'LiveBench v1 {VERSION} / {category} / equal-subtask mean'
            evidence={'kind':'public_benchmark','scale':scale,'source':'LiveBench (CC BY 4.0)','source_url':CSV_URL,'method':'Unweighted arithmetic mean of the published subtask scores in this named category. Not a binomial accuracy or a newly run evaluation.','published_at':VERSION,'date':None,'n':None,'ci_low':None,'ci_high':None,'ci_method':None,'checkpoint':checkpoint,'publisher':'LiveBench','dataset_id':'LiveBench-v1-release-'+VERSION,'dataset_version':VERSION,'dataset_sha256':None,'metric':'equal-subtask category mean','grading':'published objective subtask scores','source_revision':blob,'source_snapshot_sha256':digest,'endpoint_verified':False,'source_verified':False,'contamination_notes':'LiveBench uses refreshed questions to reduce leakage; contamination freedom for this model/run is not independently established.','protocol_version':'LiveBench v1 / '+VERSION,'benchmark_release_date':VERSION,'unit':'index points','source_record_sha256':hashlib.sha256(json.dumps({'row':row,'category':category,'fields':fields},sort_keys=True,separators=(',',':')).encode()).hexdigest()}
            out.append({'id':f'livebench-{VERSION}/{checkpoint}/{dim}','checkpoint':checkpoint,'display_name':checkpoint,'benchmark':scale,'catalog_ids':[mapping] if mapping else [],'match_kind':'reviewed_model_name_association' if mapping else 'unmapped','mapping_note':'Model card '+('https://openrouter.ai/'+mapping if mapping else 'not mapped')+'; checkpoint, route and inference settings may differ. Do not use as independently verified endpoint quality.','version_pinned':False,'reported_at':None,'n':None,'settings':{'publisher_configuration':checkpoint,'release':VERSION,'category':category,'subtask_scores':{x:values[x] for x in fields},'category_definition':CATEGORY_URL,'raw_source':RAW_URL},'quality':{'score':score,'dimension':dim,'evidence':evidence},'limitations':['Historical category result. Exact measurement date, case count and CI are not reported in this table.','No latency or current provider equivalence is inferred. Category scores are equal-weighted by subtask, not by case.']})
    return {'source':{'label':'LiveBench v1 — 25 June 2026 historical release','url':SOURCE,'methodology_url':'https://github.com/LiveBench/LiveBench','license':'CC BY 4.0 (published scores)','attribution':'LiveBench; https://livebench.ai/; derived category averages, not original aggregate scores.'},'snapshot':{'observed_at':'2026-12-14','origin':'bundled_verified_git_blob','content_sha256':digest,'source_revision':blob,'stale':True,'max_age_seconds':604800},'warnings':['This historical release is not a current endpoint benchmark. Scores from other releases or effort settings are not interchangeable. Sample sizes, intervals and exact run dates are unknown, not zero. Twelve reviewed name associations are included. Exact catalog IDs are checked at runtime; effort settings and routes may differ.'],'records':out,'configuration_count':len(rows),'category_count':len(categories)}
if __name__=='__main__':
    payload=build();(DATA/'livebench-evidence.json').write_text(json.dumps(payload,ensure_ascii=False,indent=2)+'\n');print(f"{payload['configuration_count']} configurations / {len(payload['records'])} category records")

"""Factual scores transcribed from the publisher's two explicitly named tables.
No case counts, timing or confidence are inferred. Different tables stay separate.
Source checked 2026-12-14: https://qwenlm.github.io/blog/qwen2.5-llm/ .
"""
import json, hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
url='https://qwenlm.github.io/blog/qwen2.5-llm/'
metrics=[('HumanEval','coding'),('MATH','mathematics'),('IFeval strict-prompt','instruction_following'),('MMLU-Pro','knowledge'),('LiveCodeBench 2305-2409','coding'),('GPQA','reasoning')]
# The scores below are the published numeric facts, not our own runs.
groups=[('7B',[('Gemma2-9b-IT',['google/gemma-2-9b-it'],[68.9,44.3,70.1,52.1,18.9,32.8]),('Llama3.1-8B-Instruct',['meta-llama/llama-3.1-8b-instruct'],[72.6,51.9,75.9,48.3,8.3,32.8]),('Qwen2-7B-Instruct',['qwen/qwen-2-7b-instruct'],[79.9,52.9,54.7,44.1,23.9,34.3]),('Qwen2.5-7B-Instruct',['qwen/qwen-2.5-7b-instruct','qwen/qwen2.5-7b-instruct'],[84.8,75.5,71.2,56.3,28.7,36.4])]),('3B',[('Gemma2-2B-IT',['google/gemma-2-2b-it'],[68.9,26.6,51.0,26.7,5.8,29.3]),('Phi3.5-mini-Instruct',['microsoft/phi-3.5-mini-128k-instruct'],[72.6,48.5,52.1,47.5,15.8,27.2]),('MiniCPM3-4B',[],[74.4,46.6,68.4,43.0,23.8,31.3]),('Qwen2.5-3B-Instruct',['qwen/qwen-2.5-3b-instruct','qwen/qwen2.5-3b-instruct'],[74.4,65.9,58.2,43.7,19.9,30.3])])]
def sha(x):return hashlib.sha256(json.dumps(x,sort_keys=True,separators=(',',':')).encode()).hexdigest()
raw={'source_url':url,'publication_date':'2024-09-19','metrics':metrics,'groups':groups}
source_hash=sha(raw);records=[]
for group, rows in groups:
 for name,ids,values in rows:
  for (metric,dim),value in zip(metrics,values):
   scale=f'Qwen 2024-09-19 {group} comparison / {metric}'
   recid=f'qwen-report-2024-09-19/{group}/{name}/{metric}'
   method=f'Publisher-reported {metric} score from the instruction-model {group} comparison table. No new run, case weighting, endpoint parity or confidence interval inferred.'
   e={'kind':'public_benchmark','scale':scale,'source':'Qwen Team / Qwen2.5-LLM','source_url':url,'method':method,'date':None,'published_at':'2024-09-19','checked_at':'2026-12-14','n':None,'ci_low':None,'ci_high':None,'ci_method':None,'metric':metric,'unit':'published points','score_type':'publisher-reported benchmark score','publisher':'Qwen Team','checkpoint':name,'dataset_id':f'Qwen-report-{group}/{metric}','dataset_version':'2024-09-19','protocol_version':f'publisher table {group}/2024-09-19','grading':'publisher reported / exact protocol details not reproduced','source_revision':source_hash,'source_snapshot_sha256':source_hash,'source_record_sha256':sha([group,name,metric,value]),'endpoint_verified':False,'source_verified':False,'contamination_notes':'Historical publisher comparison; training overlap, exact evaluation protocol and hosted endpoint equivalence not independently established.'}
   records.append({'id':recid,'checkpoint':name,'display_name':name,'benchmark':scale,'catalog_ids':ids,'match_kind':'reviewed_model_name_association','mapping_note':'Exact catalog-ID allowlist for a named checkpoint family; current endpoint/configuration equivalence unverified.','version_pinned':False,'reported_at':None,'n':None,'settings':{'table':group,'published_metric':metric,'publication_date':'2024-09-19'},'quality':{'score':value,'dimension':dim,'evidence':e},'limitations':['Publisher comparison, not an independent reproduction. Unknown measurement date, case count, CI and current provider equivalence.','Only compare within the same named table and metric.']})
payload={'source':{'label':'Qwen Team published instruction-model comparisons','url':url,'methodology_url':url,'attribution':'Qwen Team; factual table values with attribution'},'snapshot':{'observed_at':'2026-12-14','origin':'bundled reviewed factual transcription','content_sha256':source_hash,'stale':True},'warnings':['Historical published data only; not a current hosted endpoint observation. No sample size, confidence interval or latency inferred.'],'records':records,'configuration_count':8,'category_count':6}
(ROOT/'data/publisher-cohort.json').write_text(json.dumps(payload,indent=2)+'\n')
(ROOT/'data/publisher-cohort-facts.json').write_text(json.dumps(raw,indent=2)+'\n')
print(len(records),'published metric records')

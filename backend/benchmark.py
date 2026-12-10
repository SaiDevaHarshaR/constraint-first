from statistics import mean
from gateway import compare_models
from judge import evaluate_all_responses
async def run_benchmark(dataset,model_ids):
    cases=[]
    for case in dataset['cases']:
        responses=await compare_models(model_ids,case['prompt'])
        evaluated=await evaluate_all_responses(case['prompt'],responses,case['reference'])
        cases.append({'prompt':case['prompt'],'results':evaluated})
    summaries=[]
    for mid in model_ids:
        rows=[r for c in cases for r in c['results'] if r['requested_model']==mid]
        good=[r for r in rows if r.get('evaluation_status')=='completed']
        timings=[r['latency_seconds'] for r in rows if r.get('success')]
        summaries.append({'model':mid,'completed':len(good),'total':len(rows),'mean_quality':round(mean(r['quality_score'] for r in good),2) if good else None,'mean_latency':mean(timings) if timings else None,'generation_cost':sum(r['cost'] for r in rows) if all(isinstance(r.get('cost'),(int,float)) for r in rows) else None,'judge_cost':sum(r['evaluation']['judge_cost'] for r in good) if len(good)==len(rows) and all(isinstance(r['evaluation'].get('judge_cost'),(int,float)) for r in good) else None})
    return {'cases':cases,'summary':summaries,'rankings':sorted([s for s in summaries if s['completed']==len(cases)],key=lambda s:s['mean_quality'],reverse=True)}

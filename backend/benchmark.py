"""Bounded case-by-case benchmark with an explicit completeness denominator."""
from statistics import mean
from gateway import compare_models
from judge import evaluate_all_responses
from streaming import stream_many


def known_total(values):
    return sum(values) if values and all(isinstance(value, (int, float)) and not isinstance(value, bool) for value in values) else None


def summarize_cases(cases, model_ids):
    summaries = []
    for model_id in model_ids:
        rows = [row for case in cases for row in case['results'] if row['requested_model'] == model_id]
        evaluated = [row for row in rows if row.get('evaluation_status') == 'completed']
        timings = [row['latency_seconds'] for row in rows if row.get('success') and isinstance(row.get('latency_seconds'), (float, int))]
        judge_costs = []
        for row in rows:
            if row.get('evaluation_status') == 'completed':
                judge_costs.append(row['evaluation'].get('judge_cost'))
            elif row.get('success'):
                judge_costs.append((row.get('judge_usage') or {}).get('judge_cost'))
            else:
                # No judge request was made for a failed generation.
                judge_costs.append(0)
        ttfts = [row['ttft_ms'] for row in rows if row.get('success') and isinstance(row.get('ttft_ms'), (int,float))]
        exact_rows = [row for case in cases if case.get('grading') == 'exact' for row in case['results'] if row['requested_model'] == model_id]
        correct = sum(row.get('exact_correct') is True for row in exact_rows)
        exact_cost = known_total([row.get('cost') for row in exact_rows])
        throughput = [row['reported_tokens_per_second'] for row in rows if row.get('success') and isinstance(row.get('reported_tokens_per_second'), (int,float))]
        summaries.append({'exact_cases': len(exact_rows), 'exact_correct': correct, 'cost_per_correct': exact_cost/correct if correct and exact_cost is not None else None, 'mean_reported_tokens_per_second': mean(throughput) if throughput else None, 'mean_ttft_ms': mean(ttfts) if ttfts else None, 'ttft_samples': len(ttfts), 'model': model_id, 'completed': len(evaluated), 'total': len(rows),
                          'successful_generations': sum(bool(row.get('success')) for row in rows),
                          'mean_quality': round(mean(row['quality_score'] for row in evaluated), 2) if evaluated else None,
                          'mean_latency': mean(timings) if timings else None,
                          'generation_cost': known_total([row.get('cost') for row in rows]),
                          'judge_cost': known_total(judge_costs),
                          'effective_models': sorted({row['model'] for row in rows if row.get('success')}),
                          'judge_models': sorted({row['evaluation']['judge_model'] for row in evaluated if row.get('evaluation') and row['evaluation'].get('judge_model')}),
                          'eligible_for_ranking': len(evaluated) == len(cases) and bool(cases)})
    rankings = sorted([row for row in summaries if row['eligible_for_ranking']],
                      key=lambda row: row['mean_quality'], reverse=True)
    return {'cases': cases, 'summary': summaries, 'rankings': rankings,
            'winner': rankings[0] if rankings else None,
            'note': 'Only fully graded models are ranked. Exact-match cases measure literal correctness; judge cases are subjective scores. Mixed means are not accuracy.'}


async def run_benchmark(dataset, model_ids, max_tokens=600, on_generation=None, on_evaluation=None, on_case=None, *, stream=False):
    cases = []
    for index, case in enumerate(dataset['cases']):
        async def generation(row, idx=index):
            if on_generation:
                await on_generation(idx, row)
        async def evaluation(row, attempted, idx=index):
            if on_evaluation:
                await on_evaluation(idx, row, attempted)
        if stream:
            async def event(data):
                if data['type'] == 'result': await generation(data['result'])
            responses = await stream_many(model_ids, case['prompt'], max_tokens, event)
        else:
            responses = await compare_models(model_ids, case['prompt'], max_tokens=max_tokens, on_result=generation)
        if case.get('grading') == 'exact':
            evaluated=[]
            for row in responses:
                correct=bool(row.get('success') and not row.get('truncated') and ' '.join(row['answer'].split()) == ' '.join(case['reference'].split()))
                result={**row,'exact_correct':correct,'evaluation_status':'completed' if row.get('success') else 'skipped','quality_score':100 if correct else 0 if row.get('success') else None,'evaluation':{'method':'exact','judge_cost':0,'judge_model':None} if row.get('success') else None}
                evaluated.append(result)
                # Count the judge call as skipped, even when generation succeeded.
                if row.get('success') and on_evaluation: await on_evaluation(index,result,False)
        else:
            evaluated = await evaluate_all_responses(case['prompt'], responses, case['reference'], on_result=evaluation)
        cases.append({'case_index': index, 'prompt': case['prompt'], 'reference': case['reference'], 'grading':case.get('grading','judge'), 'results': evaluated})
        if on_case:
            await on_case(index, cases[-1])
    return {'dataset_id': dataset['id'], 'dataset_name': dataset['name'], **summarize_cases(cases, model_ids)}

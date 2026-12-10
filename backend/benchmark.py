"""Bounded case-by-case benchmark with an explicit completeness denominator."""
from statistics import mean
from gateway import compare_models
from judge import evaluate_all_responses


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
        summaries.append({'model': model_id, 'completed': len(evaluated), 'total': len(rows),
                          'successful_generations': sum(bool(row.get('success')) for row in rows),
                          'mean_quality': round(mean(row['quality_score'] for row in evaluated), 2) if evaluated else None,
                          'mean_latency': mean(timings) if timings else None,
                          'generation_cost': known_total([row.get('cost') for row in rows]),
                          'judge_cost': known_total(judge_costs),
                          'effective_models': sorted({row['model'] for row in rows if row.get('success')}),
                          'judge_models': sorted({row['evaluation']['judge_model'] for row in evaluated}),
                          'eligible_for_ranking': len(evaluated) == len(cases) and bool(cases)})
    rankings = sorted([row for row in summaries if row['eligible_for_ranking']],
                      key=lambda row: row['mean_quality'], reverse=True)
    return {'cases': cases, 'summary': summaries, 'rankings': rankings,
            'winner': rankings[0] if rankings else None,
            'note': 'Only fully judged models are ranked. Scores are subjective evaluator judgments, not measured accuracy.'}


async def run_benchmark(dataset, model_ids, max_tokens=600, on_generation=None, on_evaluation=None, on_case=None):
    cases = []
    for index, case in enumerate(dataset['cases']):
        async def generation(row, idx=index):
            if on_generation:
                await on_generation(idx, row)
        async def evaluation(row, attempted, idx=index):
            if on_evaluation:
                await on_evaluation(idx, row, attempted)
        responses = await compare_models(model_ids, case['prompt'], max_tokens=max_tokens, on_result=generation)
        evaluated = await evaluate_all_responses(case['prompt'], responses, case['reference'], on_result=evaluation)
        cases.append({'case_index': index, 'prompt': case['prompt'], 'reference': case['reference'], 'results': evaluated})
        if on_case:
            await on_case(index, cases[-1])
    return {'dataset_id': dataset['id'], 'dataset_name': dataset['name'], **summarize_cases(cases, model_ids)}

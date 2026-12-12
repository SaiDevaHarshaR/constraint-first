"""Bounded case-by-case benchmark with an explicit completeness denominator."""
from statistics import mean
from gateway import compare_models
from judge import evaluate_all_responses
from streaming import stream_many
from provenance import now
from research_stats import statistics_for, percentile, numeric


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
                judge_costs.append((row.get('evaluation') or {}).get('judge_cost'))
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
        input_samples=[r['input_tokens'] for r in rows if r.get('success') and numeric(r.get('input_tokens'))]
        output_samples=[r['output_tokens'] for r in rows if r.get('success') and numeric(r.get('output_tokens'))]
        providers=sorted({r['provider'] for r in rows if r.get('success') and isinstance(r.get('provider'),str) and r['provider']})
        unknown_provider_samples=sum(r.get('success') is True and not r.get('provider') for r in rows)
        latency_measurements={'method':'backend_observed_end_to_end','n':len(timings),
                              'mean_seconds':mean(timings) if timings else None,
                              'p50_seconds':percentile(timings,.5) if timings else None,
                              'p95_seconds':percentile(timings,.95) if timings else None,
                              'mean_input_tokens':mean(input_samples) if input_samples else None,
                              'mean_output_tokens':mean(output_samples) if output_samples else None,
                              'min_input_tokens':min(input_samples) if input_samples else None,
                              'max_input_tokens':max(input_samples) if input_samples else None,
                              'p50_input_tokens':percentile(input_samples,.5) if input_samples else None,
                              'p95_input_tokens':percentile(input_samples,.95) if input_samples else None,
                              'min_output_tokens':min(output_samples) if output_samples else None,
                              'max_output_tokens':max(output_samples) if output_samples else None,
                              'p50_output_tokens':percentile(output_samples,.5) if output_samples else None,
                              'p95_output_tokens':percentile(output_samples,.95) if output_samples else None,
                              'input_token_samples':len(input_samples),'output_token_samples':len(output_samples),
                              'conditions':{'network_included':True,'concurrency_cap':2,'temperature':'provider default','sampling_unit':'successful case response',
                                            'observed_providers':providers,'unknown_provider_samples':unknown_provider_samples,
                                            'provider_scope':'Providers reported on returned responses. This model summary pools observed routes; it is not one provider endpoint when multiple or unknown providers occur.'},
                              'token_definition':'Provider-reported usage; completion tokens may include hidden reasoning.',
                              'scope_note':'Descriptive percentiles of these successful benchmark responses, not a production p95 or a latency prediction for another workload. Do not convert wall-time throughput into decoding speed.'}
        summaries.append({'exact_cases': len(exact_rows), 'exact_correct': correct, 'cost_per_correct': exact_cost/correct if correct and exact_cost is not None else None, 'mean_reported_tokens_per_second': mean(throughput) if throughput else None, 'mean_ttft_ms': mean(ttfts) if ttfts else None, 'ttft_samples': len(ttfts), 'model': model_id, 'completed': len(evaluated), 'total': len(rows),
                          'latency_measurements':latency_measurements,
                          'successful_generations': sum(bool(row.get('success')) for row in rows),
                          'observed_providers':providers,'unknown_provider_samples':unknown_provider_samples,
                          'mean_quality': round(mean(row['quality_score'] for row in evaluated), 2) if evaluated else None,
                          'mean_latency': mean(timings) if timings else None,
                          'generation_cost': known_total([row.get('cost') for row in rows]),
                          'judge_cost': known_total(judge_costs),
                          'effective_models': sorted({row['model'] for row in rows if row.get('success')}),
                          'judge_models': sorted({mid for row in evaluated for mid in ((row.get('evaluation') or {}).get('judge_models') or [(row.get('evaluation') or {}).get('judge_model')]) if isinstance(mid,str) and mid!='ensemble'}),
                          'eligible_for_ranking': len(evaluated) == len(cases) and bool(cases)})
    rankings = sorted([row for row in summaries if row['eligible_for_ranking']],
                      key=lambda row: row['mean_quality'], reverse=True)
    return {'cases': cases, 'summary': summaries, 'rankings': rankings,
            'winner': rankings[0] if rankings else None,
            'note': 'Only fully graded models are ranked. Exact-match cases measure literal correctness; judge cases are subjective scores. Mixed means are not accuracy.'}


async def run_benchmark(dataset, model_ids, max_tokens=600, on_generation=None, on_evaluation=None, on_case=None, *, stream=False, judge_model_ids=None):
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
        elif case.get('grading') == 'human':
            evaluated=[{**row,'evaluation_status':'awaiting_human' if row.get('success') else 'skipped','quality_score':None,'evaluation':None} for row in responses]
            for row in evaluated:
                if row.get('success') and on_evaluation:await on_evaluation(index,row,0)
        else:
            evaluated = await evaluate_all_responses(case['prompt'], responses, case['reference'], on_result=evaluation,judge_model_ids=judge_model_ids)
        cases.append({'case_index': index, 'prompt': case['prompt'], 'reference': case['reference'], 'grading':case.get('grading','judge'), 'results': evaluated})
        if on_case:
            await on_case(index, cases[-1])
    result={'dataset_id': dataset['id'], 'dataset_name': dataset['name'], 'dataset_version':dataset.get('version',1),
            'dataset_sha256':dataset.get('content_sha256'),'dataset_lineage_id':dataset.get('lineage_id',dataset['id']),
            'created_at':now(),'max_tokens':max_tokens,'streamed':stream,
            'judge_model_ids':judge_model_ids,'methodology_version':'12.0-case-statistics-v1',
            **summarize_cases(cases, model_ids)}
    result['statistics']=statistics_for(result)
    for row in result['summary']:
        row['latency_measurements'].update(dataset_id=dataset['id'],dataset_version=dataset.get('version',1),
                                            dataset_sha256=dataset.get('content_sha256'),observed_at=result['created_at'])
        row['latency_measurements']['conditions'].update(max_parallel_candidate_requests=min(2,len(model_ids)),
                                                        target_qps=None,concurrent_end_users=None,
                                                        note='Case batches run serially. Within a case, candidate requests share a semaphore capped at two. This records a cap, not a measured load test.')
    return result

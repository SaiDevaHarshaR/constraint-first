"""One bounded local run at a time, with observable progress and cancellation."""
from __future__ import annotations
import asyncio
import sqlite3
from copy import deepcopy
from datetime import datetime, timezone
import time
import uuid

import datasets
import accounts
import review_store
import registry
from errors import ServiceError, unexpected_error
from gateway import compare_models, ensure_ready
from judge import evaluate_all_responses, rank_evaluated_models, validate_judge_model
from benchmark import run_benchmark
from streaming import stream_many
from recommendations import recommend, ai_brief
from release_security import benchmark_call_limit,assert_run_capacity
from schemas import CompareRequest, BenchmarkRequest, RecommendationRequest

SCHEMAS = {'compare': CompareRequest, 'evaluate': CompareRequest,
           'benchmark': BenchmarkRequest, 'recommend': RecommendationRequest}


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def prepare(kind, payload, require_key=True):
    request = SCHEMAS[kind].model_validate(payload)
    dataset = None
    if kind == 'benchmark':
        dataset = datasets.get_dataset(request.dataset_id)
        if dataset is None:
            raise ServiceError('dataset_missing', 'The selected dataset no longer exists.',
                               'Refresh datasets and select an existing dataset, or save a new one.', http_status=404)
        judge_count=len(request.judge_model_ids) if request.judge_model_ids else 1
        total = sum(1 if case.get('grading') in ('exact','human') else 1+judge_count for case in dataset['cases']) * len(request.model_ids)
        if request.team_id:
            with review_store.connect() as db:review_store.team_role(db,request.team_id,{'owner','editor'})
        if total > benchmark_call_limit():
            raise ServiceError('benchmark_too_large', f'This benchmark would exceed the configured {benchmark_call_limit()} generation and judge calls.',
                               'Use fewer models or questions, or ask the operator to review the bounded benchmark limit. No calls have started.', http_status=400)
    elif kind == 'recommend':
        total = int(request.use_ai)
    else:
        total = len(request.model_ids) * ((1+(len(request.judge_model_ids) if request.judge_model_ids else 1)) if kind == 'evaluate' else 1)
    if total and require_key:
        ensure_ready()
        assert_run_capacity(total)
    if kind in ('evaluate', 'benchmark') or (kind == 'recommend' and request.use_ai):
        if (kind != 'benchmark' or any(case.get('grading') == 'judge' for case in dataset['cases'])) and not getattr(request,'judge_model_ids',None):
            validate_judge_model()
    return request, dataset, total


def compare_summary(rows):
    success = sum(bool(row.get('success')) for row in rows)
    effective = [row['model'] for row in rows if row.get('success')]
    return {'count': len(rows), 'results': rows, 'success_count': success,
            'failed_count': len(rows) - success,
            'comparison_warning': 'Different selected IDs resolved to the same underlying model.' if len(set(effective)) < len(effective) else None,
            'run_status': 'completed' if success == len(rows) else 'partial' if success else 'failed'}


class JobManager:
    def __init__(self):
        self.records = {}
        self.tasks = {}
        self.created = {}
        self.owners = {}
        self.sync_busy = False

    def busy(self):
        return self.sync_busy or any(not task.done() for task in self.tasks.values())

    def prune(self):
        finished = [identifier for identifier in self.records if self.records[identifier]['status'] in ('completed', 'failed', 'cancelled')]
        for identifier in finished:
            if time.monotonic() - self.created[identifier] > 3600 or len(self.records) >= 100:
                self.records.pop(identifier, None)
                self.tasks.pop(identifier, None)
                self.created.pop(identifier, None)
                self.owners.pop(identifier, None)

    def snapshot(self, identifier):
        if identifier not in self.records or self.owners.get(identifier,'local') != accounts.owner.get():
            raise ServiceError('job_missing', 'This run is no longer available.', 'Run results expire when the backend restarts.', http_status=404)
        return deepcopy(self.records[identifier])

    def submit(self, kind, payload):
        if self.busy():
            raise ServiceError('job_busy', 'Another operation is already running.', 'Wait for it to finish or cancel it first.', http_status=409)
        request, dataset, total = prepare(kind, payload)
        self.prune()
        identifier = uuid.uuid4().hex
        self.records[identifier] = {'id': identifier, 'kind': kind, 'status': 'queued', 'phase': 'Queued',
                                    'completed_calls': 0, 'total_calls': total, 'started_at': None,
                                    'finished_at': None, 'results': [], 'result': None, 'error': None,
                                    'cancel_requested': False}
        self.created[identifier] = time.monotonic()
        self.owners[identifier] = accounts.owner.get()
        self.tasks[identifier] = asyncio.create_task(self._run(identifier, request, dataset))
        return self.snapshot(identifier)

    async def _run(self, identifier, request, dataset):
        job = self.records[identifier]
        job['status'], job['started_at'] = 'running', timestamp()
        try:
            job['result'] = await self.execute(job, request, dataset)
            job['status'] = 'completed'
            status = job['result'].get('run_status')
            if status == 'failed':
                job['phase'] = ('Finished: no evaluations succeeded' if job['kind'] in ('evaluate', 'benchmark') else 'Finished: no model responses succeeded')
            elif status == 'partial':
                job['phase'] = 'Finished with partial results'
            else:
                job['phase'] = 'Finished'
        except asyncio.CancelledError:
            job['status'] = 'cancelled'
            job['phase'] = 'Cancelled; finished responses retained'
        except Exception as exc:
            error = exc if isinstance(exc, ServiceError) else unexpected_error()
            job['status'], job['phase'], job['error'] = 'failed', 'Run failed', error.public()
        finally:
            job['finished_at'] = timestamp()

    async def execute(self, job, request, dataset):
        kind = job['kind']
        def upsert(row, case_index=None):
            wrapped = {**row, **({'case_index': case_index} if case_index is not None else {})}
            for index, old in enumerate(job['results']):
                if old['requested_model'] == row['requested_model'] and old.get('case_index') == case_index:
                    job['results'][index] = wrapped
                    return
            job['results'].append(wrapped)

        async def generated(row):
            job['completed_calls'] += 1
            if kind == 'evaluate' and not row.get('success'):
                job['total_calls'] -= len(request.judge_model_ids) if request.judge_model_ids else 1
            upsert(row)
            job['phase'] = f'Generating responses: {len(job["results"])} of {len(request.model_ids)} returned'

        async def judged(row, attempted):
            if attempted:
                job['completed_calls'] += int(attempted)
            upsert(row)
            job['phase'] = 'Judging completed responses'

        if kind in ('compare', 'evaluate'):
            job['phase'] = 'Generating responses'
            if request.stream:
                partial = {}
                async def event(data):
                    if data['type'] == 'delta':
                        mid = data['model']
                        partial[mid] = partial.get(mid, '') + data['text']
                        upsert({'requested_model': mid, 'model': mid, 'answer': partial[mid], 'streaming': True, 'success': None})
                    else:
                        await generated(data['result'])
                rows = await stream_many(request.model_ids, request.prompt, request.max_tokens, event)
            else:
                rows = await compare_models(request.model_ids, request.prompt, max_tokens=request.max_tokens, on_result=generated)
            if kind == 'compare':
                return compare_summary(rows)
            job['phase'] = 'Evaluating responses with the configured judge'
            rows = await evaluate_all_responses(request.prompt, rows, on_result=judged,judge_model_ids=request.judge_model_ids)
            ranking = rank_evaluated_models(rows)
            result = compare_summary(rows)
            result.update({'evaluated_count': len(ranking), 'rankings': ranking, 'winner': ranking[0] if ranking else None,
                           'run_status': 'completed' if len(ranking) == len(rows) else 'partial' if ranking else 'failed',
                           'evaluation_note': 'Judge scores are subjective. The free router may select different judge models.'})
            return result
        if kind == 'benchmark':
            count = len(dataset['cases'])
            catalog_evidence=[{k:m.get(k) for k in ('id','catalog_version','catalog_sha256','catalog_snapshot_id','observed_at','pricing_source_url')} for m in (registry.cached_models or []) if m['id'] in request.model_ids]
            async def bench_generation(index, row):
                job['completed_calls'] += 1
                if not row.get('success') and dataset['cases'][index].get('grading') == 'judge':
                    job['total_calls'] -= len(request.judge_model_ids) if request.judge_model_ids else 1
                upsert(row, index)
                job['phase'] = f'Case {index + 1}/{count}: generating responses'
            async def bench_evaluation(index, row, attempted):
                if attempted:
                    job['completed_calls'] += int(attempted)
                upsert(row, index)
                job['phase'] = f'Case {index + 1}/{count}: judging responses'
            job['phase'] = f'Case 1/{count}: generating responses'
            result = await run_benchmark(dataset, request.model_ids, request.max_tokens, bench_generation, bench_evaluation, stream=request.stream,judge_model_ids=request.judge_model_ids)
            result['model_catalog_evidence']=catalog_evidence
            result['measurement_note']='Client-observed TTFT and end-to-end wall time. reported_tokens_per_second divides provider output usage (which may include reasoning) by total wall time; it must not be used as decoding speed.'
            # Archive the actual terminal status, not a status-less intermediate.
            complete = len(result['rankings'])
            result['run_status'] = 'completed' if complete == len(request.model_ids) else 'partial' if complete else 'failed'
            if any(c.get('grading')=='human' for c in dataset['cases']):result['run_status']='awaiting_review'
            try:
                saved=review_store.save_run(result,request.team_id,'live_benchmark')
                result['run_id']=saved['id']
                result['run_content_sha256']=saved['content_sha256']
            except (OSError,sqlite3.Error,ServiceError,ValueError):
                result['archive_warning']='Run completed but its private result archive could not be saved. Export it now.'
            if accounts.enabled():
                try: accounts.store_history(result)
                except (OSError, sqlite3.Error, ValueError): result['history_warning']='Run completed; summary could not be saved.'
            return result
        result = recommend(request)
        job['phase'] = 'Deterministic recommendation ready'
        if request.use_ai:
            job['phase'] = 'Writing AI interpretation'
            try:
                result['ai_brief'] = await ai_brief(result)
            except Exception as exc:
                error = exc if isinstance(exc, ServiceError) else unexpected_error()
                result['ai_brief_error'] = error.message
                result['ai_brief_error_details'] = error.public()
                result['run_status'] = 'partial'
            job['completed_calls'] += 1
        return result

    async def cancel(self, identifier):
        job = self.records.get(identifier)
        self.snapshot(identifier)
        if job is None:
            return self.snapshot(identifier)
        if job['status'] in ('queued', 'running'):
            job['cancel_requested'] = True
            task = self.tasks.get(identifier)
            if task and not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    # A task cancelled before its first coroutine step has no finally block yet.
                    job['status'], job['phase'], job['finished_at'] = 'cancelled', 'Cancelled before starting', timestamp()
        return self.snapshot(identifier)

    async def shutdown(self):
        for identifier in list(self.tasks):
            if not self.tasks[identifier].done():
                token=accounts.owner.set(self.owners.get(identifier,'local'))
                try: await self.cancel(identifier)
                finally: accounts.owner.reset(token)

    async def run_sync(self, kind, payload):
        if self.busy():
            raise ServiceError('job_busy', 'Another operation is already running.', 'Wait or cancel the active run.', http_status=409)
        request, dataset, total = prepare(kind, payload)
        self.sync_busy = True
        job = {'kind': kind, 'results': [], 'completed_calls': 0, 'total_calls': total, 'phase': 'Running'}
        try:
            return await self.execute(job, request, dataset)
        finally:
            self.sync_busy = False

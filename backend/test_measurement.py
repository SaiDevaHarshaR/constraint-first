"""Offline probe acceptance; provider responses are mocked."""
import asyncio
import json
import os
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
from fastapi import FastAPI
from fastapi.responses import JSONResponse
import httpx
from pydantic import ValidationError
import accounts
import measurement_api as api
from jobs import JobManager
from errors import ServiceError
from release_security import reserve_call

MODEL = 'test/measured:free'
LISTINGS = [{'id': MODEL, 'executable': True, 'free_to_run': True, 'request_price_usd': 0}]

class ProbeMath(unittest.TestCase):
    def test_request_rejects_router_paid_and_unbounded_profiles(self):
        for extra in [{'model_id': 'openrouter/free'}, {'model_id': 'test/paid'}, {'samples': 13}, {'samples': True}, {'concurrency': 3}, {'target_qps': 3}, {'max_tokens': 513}, {'prompt': '   '}]:
            with self.assertRaises(ValidationError):
                api.LatencyProbe.model_validate({'model_id': MODEL, 'prompt': '2+2?', **extra})

    def test_quantiles_keep_failures_missing_and_do_not_create_decode_speed(self):
        request = api.LatencyProbe(model_id=MODEL, prompt='private prompt', samples=3)
        samples = [{'success': True, 'attempted': True, 'latency_seconds': 2., 'input_tokens': 10, 'output_tokens': 20, 'cost': 0, 'effective_model': MODEL}, {'success': True, 'attempted': True, 'latency_seconds': 6., 'input_tokens': 14, 'output_tokens': 40, 'cost': None, 'effective_model': MODEL}, {'success': False, 'attempted': True, 'latency_seconds': None, 'cost': None}]
        result = api.summarize_probe(request, samples, started_at='2026-12-12T00:00:00Z', finished_at='2026-12-12T00:00:10Z', duration_seconds=10, max_observed_concurrency=1)
        self.assertEqual(result['empirical_quantiles']['p50_seconds'], 2)
        self.assertAlmostEqual(result['empirical_quantiles']['p95_seconds'], 6)
        self.assertEqual(result['empirical_quantiles']['n'], 2)
        self.assertEqual(result['failed_samples'], 1)
        self.assertEqual(result['unknown_cost_calls'], 2)
        self.assertEqual(result['tokens']['output']['mean'], 30)
        self.assertNotIn('private prompt', json.dumps(result))
        self.assertNotIn('output_tokens_per_second', result)
        self.assertEqual(len(result['scope']['prompt_sha256']), 64)
        self.assertTrue(result['scope']['same_prompt_repeated'])
        self.assertEqual(result['unknown_provider_samples'], 2)
        self.assertEqual(result['observed_providers'], [])

class ProbeIntegration(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {'CONSTRAINT_STORAGE_DIR': self.temp.name, 'DAILY_CALL_LIMIT': '40'})
        self.env.start(); self.owner = accounts.owner.set('account-a'); self.manager = JobManager(); self.app = FastAPI(); self.app.include_router(api.build_router(self.manager))
        @self.app.exception_handler(ServiceError)
        async def errors(request, error):
            return JSONResponse(status_code=error.http_status, content={'detail': error.public()})
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url='http://test')
        self.ready = patch('measurement_api.gateway.ensure_ready'); self.registry = patch('measurement_api.registry.get_cached_models', new=AsyncMock(return_value=LISTINGS)); self.enabled = patch('measurement_api.accounts.enabled', return_value=True)
        self.ready.start(); self.registry.start(); self.enabled.start()

    async def asyncTearDown(self):
        await self.manager.shutdown(); await self.client.aclose(); self.enabled.stop(); self.registry.stop(); self.ready.stop(); accounts.owner.reset(self.owner); self.env.stop(); self.temp.cleanup()

    async def submit(self, **extra):
        return await self.client.post('/measurements/latency', json={'model_id': MODEL, 'prompt': 'private sample', 'samples': 2, 'target_qps': 2, **extra})

    async def test_owned_job_measures_actual_samples_and_uses_shared_busy_guard(self):
        async def generated(*args, **kwargs):
            return {'success': True, 'model': MODEL, 'provider': 'Explicit provider fixture', 'system_fingerprint': 'build-fixture', 'answer': 'private answer', 'latency_seconds': .01, 'input_tokens': 9, 'output_tokens': 5, 'cost': 0}
        with patch('measurement_api.gateway.call_model', new=AsyncMock(side_effect=generated)) as call:
            response = await self.submit(); self.assertEqual(response.status_code, 202); job_id = response.json()['id']; self.assertEqual((await self.submit()).status_code, 409)
            await self.manager.tasks[job_id]; result = self.manager.snapshot(job_id)['result']
            self.assertEqual(call.await_count, 2); self.assertEqual(result['successful_samples'], 2)
            self.assertTrue(all(r['latency_seconds'] >= 0 and r['started_at'] and r['finished_at'] for r in result['response_samples']))
            self.assertEqual(result['observed_providers'], ['Explicit provider fixture'])
            self.assertEqual(result['unknown_provider_samples'], 0)
            self.assertEqual(result['response_samples'][0]['system_fingerprint'], 'build-fixture')
            self.assertNotIn('private answer', json.dumps(result)); token = accounts.owner.set('account-b')
            try:
                with self.assertRaises(ServiceError) as caught: self.manager.snapshot(job_id)
                self.assertEqual(caught.exception.http_status, 404)
            finally: accounts.owner.reset(token)

    async def test_quota_failure_stops_undispatched_samples(self):
        async def generated(*args, **kwargs):
            reserve_call(); return {'success': True, 'model': MODEL, 'answer': 'x', 'input_tokens': 1, 'output_tokens': 1, 'cost': 0}
        with patch.dict(os.environ, {'DAILY_CALL_LIMIT': '1'}), patch('measurement_api.accounts.enabled', return_value=False), patch('measurement_api.gateway.call_model', new=AsyncMock(side_effect=generated)):
            response = await self.submit(samples=4); await self.manager.tasks[response.json()['id']]; result = self.manager.snapshot(response.json()['id'])['result']
            self.assertEqual(result['attempted_calls'], 1); self.assertEqual(result['successful_samples'], 1); self.assertEqual(result['not_attempted_samples'], 3); self.assertEqual(result['response_samples'][-1]['error_code'], 'daily_quota')

    async def test_guest_identity_and_unconfirmed_request_fee_are_blocked(self):
        token = accounts.owner.set('guest:fixture')
        try: self.assertEqual((await self.submit()).status_code, 401)
        finally: accounts.owner.reset(token)
        with patch('measurement_api.registry.get_cached_models', new=AsyncMock(return_value=[{**LISTINGS[0], 'request_price_usd': None}])): self.assertEqual((await self.submit()).status_code, 400)
        self.assertFalse(self.manager.tasks)

    async def test_cancellation_retains_real_finished_samples_and_releases_busy(self):
        started = asyncio.Event()
        async def generated(*args, **kwargs):
            started.set(); await asyncio.sleep(30)
        with patch('measurement_api.gateway.call_model', new=AsyncMock(side_effect=generated)):
            response = await self.submit(); identifier = response.json()['id']; await started.wait(); job = await self.manager.cancel(identifier)
            self.assertEqual(job['status'], 'cancelled'); self.assertFalse(self.manager.busy()); self.assertEqual(job['result']['successful_samples'], 0); self.assertEqual(job['result']['response_samples'][0]['error_code'], 'cancelled')

if __name__ == '__main__': unittest.main()

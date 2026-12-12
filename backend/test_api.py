"""Offline regression tests. No provider calls or inference credits are used."""
import asyncio
import json
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
import datasets
import gateway
import judge
import main
import registry
from errors import ServiceError
from jobs import JobManager

def setUpModule():
    global _test_storage, _test_env
    _test_storage = tempfile.TemporaryDirectory()
    _test_env = patch.dict(os.environ, {'CONSTRAINT_STORAGE_DIR': _test_storage.name, 'DAILY_CALL_LIMIT': '1000'})
    _test_env.start()

def tearDownModule():
    _test_env.stop()
    _test_storage.cleanup()

IDS = ['test/fast:free', 'test/strong:free']
VALID_JUDGE = {key: 8 for key in judge.CRITERIA} | {'reasoning': 'Correct and relevant.'}


async def fake_model(model, prompt, max_tokens=600, **kwargs):
    if kwargs.get('system_prompt') and 'evaluator' in kwargs['system_prompt']:
        answer = json.dumps(VALID_JUDGE)
    elif kwargs.get('system_prompt'):
        answer = 'Model B is the qualified option for these constraints.'
    else:
        answer = 'DNS maps domain names to IP addresses.'
    return {'requested_model': model, 'model': model, 'success': True, 'answer': answer,
            'latency_seconds': .2, 'cost': 0, 'input_tokens': 20, 'output_tokens': 15,
            'finish_reason': 'stop', 'truncated': False}


class GatewayTests(unittest.IsolatedAsyncioTestCase):
    async def run_response(self, status, payload, headers=None):
        real = httpx.AsyncClient
        transport = httpx.MockTransport(lambda request: httpx.Response(status, json=payload, headers=headers or {}))
        with patch.dict(os.environ, {'OPENROUTER_API_KEY': 'test-key'}), patch('gateway.httpx.AsyncClient', side_effect=lambda **kwargs: real(transport=transport, **kwargs)):
            return await gateway.call_model(IDS[0], 'Test prompt')

    async def test_missing_key(self):
        with patch.dict(os.environ, {'OPENROUTER_API_KEY': ''}):
            with self.assertRaises(ServiceError) as raised:
                await gateway.call_model(IDS[0], 'Test prompt')
        self.assertEqual(raised.exception.code, 'api_key_missing')

    async def test_paid_model_blocked(self):
        with self.assertRaises(ServiceError) as raised:
            await gateway.call_model('test/paid', 'Test prompt')
        self.assertEqual(raised.exception.code, 'paid_model_blocked')

    async def test_rate_limit_and_no_sensitive_echo(self):
        with self.assertRaises(ServiceError) as raised:
            await self.run_response(429, {'error': {'message': 'Bearer SECRET prompt PRIVATE'}}, {'Retry-After': '30'})
        self.assertEqual(raised.exception.code, 'rate_limited')
        self.assertEqual(raised.exception.retry_after, 30)
        self.assertNotIn('SECRET', json.dumps(raised.exception.public()))
        self.assertNotIn('PRIVATE', json.dumps(raised.exception.public()))

    async def test_http_200_error(self):
        with self.assertRaises(ServiceError) as raised:
            await self.run_response(200, {'error': {'code': 404, 'message': 'No endpoints'}})
        self.assertEqual(raised.exception.code, 'model_unavailable')

    async def test_choice_errors_preserve_diagnostics_and_usage(self):
        cases = [({'code': 429, 'message': 'Bearer SECRET rate limit'}, 'rate_limited'),
                 ('Rate limit exceeded SECRET', 'rate_limited'),
                 ('Provider failed SECRET', 'provider_unavailable')]
        for detail, expected in cases:
            with self.subTest(detail_type=type(detail).__name__, expected=expected):
                with self.assertRaises(ServiceError) as raised:
                    await self.run_response(200, {'choices': [{'error': detail, 'message': {'content': None}}],
                                                  'usage': {'cost': 0, 'prompt_tokens': 17}}, {'Retry-After': '5'})
                self.assertEqual(raised.exception.code, expected)
                self.assertEqual(raised.exception.usage['cost'], 0)
                self.assertEqual(raised.exception.usage['input_tokens'], 17)
                self.assertNotIn('SECRET', json.dumps(raised.exception.public()))

    async def test_missing_choices(self):
        with self.assertRaises(ServiceError) as raised:
            await self.run_response(200, {'model': IDS[0], 'usage': {'cost': 0}})
        self.assertEqual(raised.exception.code, 'invalid_response')

    async def test_no_visible_output(self):
        with self.assertRaises(ServiceError) as raised:
            await self.run_response(200, {'choices': [{'message': {'content': None, 'reasoning': 'hidden'}, 'finish_reason': 'length'}], 'usage': {'cost': 0}})
        self.assertEqual(raised.exception.code, 'no_visible_output')
        self.assertEqual(raised.exception.usage['cost'], 0)

    async def test_truncated_text_is_flagged(self):
        result = await self.run_response(200, {'model': 'actual-model', 'choices': [{'message': {'content': 'Partial text'}, 'finish_reason': 'length'}]})
        self.assertTrue(result['truncated'])
        self.assertEqual(result['model'], 'actual-model')
        self.assertIsNone(result['cost'])

    async def test_reported_provider_identity_is_preserved_not_inferred(self):
        result=await self.run_response(200,{'model':IDS[0],'provider':'Actual route provider','system_fingerprint':'revision-fingerprint','choices':[{'message':{'content':'Answer'},'finish_reason':'stop'}]})
        self.assertEqual(result['provider'],'Actual route provider');self.assertEqual(result['system_fingerprint'],'revision-fingerprint')
        unknown=await self.run_response(200,{'model':IDS[0],'choices':[{'message':{'content':'Answer'},'finish_reason':'stop'}]})
        self.assertIsNone(unknown['provider']);self.assertIsNone(unknown['system_fingerprint'])

    async def test_text_array_is_extracted(self):
        result = await self.run_response(200, {'choices': [{'message': {'content': [{'type': 'text', 'text': 'Answer.'}]}, 'finish_reason': 'stop'}]})
        self.assertEqual(result['answer'], 'Answer.')

    async def test_timeout(self):
        real = httpx.AsyncClient
        def handler(request):
            raise httpx.ReadTimeout('timeout')
        with patch.dict(os.environ, {'OPENROUTER_API_KEY': 'test'}), patch('gateway.httpx.AsyncClient', side_effect=lambda **kwargs: real(transport=httpx.MockTransport(handler), **kwargs)):
            with self.assertRaises(ServiceError) as raised:
                await gateway.call_model(IDS[0], 'Test')
        self.assertEqual(raised.exception.code, 'request_timeout')


class JudgeTests(unittest.TestCase):
    def test_valid_fence(self):
        self.assertEqual(judge.parse_judge_response('```json\n' + json.dumps(VALID_JUDGE) + '\n```')['correctness'], 8)

    def test_invalid_score_boolean_and_nan(self):
        for value in [True, -1, 11, float('nan')]:
            with self.assertRaises(ValueError):
                judge.parse_judge_response(json.dumps(VALID_JUDGE | {'correctness': value}))

    def test_extra_text_does_not_become_score(self):
        with self.assertRaises(ValueError):
            judge.parse_judge_response('Here are scores: ' + json.dumps(VALID_JUDGE))


class APITests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.patches = [patch.object(datasets, 'DB', Path(self.tmp.name) / 'test.sqlite3'),
                        patch.object(main, 'manager', JobManager()),
                        patch.dict(os.environ, {'OPENROUTER_API_KEY': 'test-key', 'JUDGE_MODEL': 'openrouter/free'}),
                        patch('gateway.call_model', fake_model), patch('judge.call_model', fake_model)]
        for item in self.patches:
            item.start()
        self.client = TestClient(main.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        for item in reversed(self.patches):
            item.stop()
        self.tmp.cleanup()

    def done(self, identifier, predicate=lambda result: result['status'] in ('completed', 'failed', 'cancelled')):
        deadline = time.monotonic() + 3
        while time.monotonic() < deadline:
            result = self.client.get('/jobs/' + identifier).json()
            if predicate(result):
                return result
            time.sleep(.01)
        self.fail('Job did not reach expected state')

    def submit(self, kind='compare', **payload):
        request = {'model_ids': IDS, 'prompt': 'What is DNS?'} | payload
        response = self.client.post('/jobs', json={'kind': kind, 'payload': request})
        self.assertEqual(response.status_code, 202, response.text)
        return response.json()['id']

    def evidence(self):
        return {'candidates': [
            {'id': 'model-a', 'name': 'Model A', 'demo': True, 'cost': 2.1, 'quality': 75, 'latency': 2.3, 'context': 128000, 'open_weights': False},
            {'id': 'model-b', 'name': 'Model B', 'demo': True, 'cost': 45, 'quality': 92, 'latency': .8 + 200 / 60, 'context': 200000, 'open_weights': True}],
            'budget': 100, 'min_quality': 80, 'max_latency': 5, 'required_context': 32000, 'requires_open_weights': False}

    def test_health(self):
        result = self.client.get('/health').json()
        self.assertTrue(result['key_configured'])
        self.assertTrue(result['free_only'])

    def test_missing_key_preflight(self):
        with patch.dict(os.environ, {'OPENROUTER_API_KEY': ''}):
            result = self.client.post('/jobs', json={'kind': 'compare', 'payload': {'model_ids': IDS, 'prompt': 'test'}})
        self.assertEqual(result.status_code, 503)
        self.assertEqual(result.json()['detail']['code'], 'api_key_missing')
        self.assertFalse(main.manager.records)

    def test_duplicate_paid_and_blank_rejected(self):
        for payload in [{'model_ids': [IDS[0], IDS[0]], 'prompt': 'test'}, {'model_ids': ['paid/model'], 'prompt': 'test'}, {'model_ids': IDS, 'prompt': '  '}]:
            self.assertEqual(self.client.post('/compare', json=payload).status_code, 422)

    def test_single_model_prompt_test(self):
        result = self.done(self.submit(model_ids=[IDS[0]]))
        self.assertEqual(result['result']['count'], 1)
        self.assertEqual(result['completed_calls'], 1)
        self.assertEqual(result['total_calls'], 1)

    def test_evaluation_job(self):
        result = self.done(self.submit('evaluate'))
        self.assertEqual(result['status'], 'completed')
        self.assertEqual(result['completed_calls'], 4)
        self.assertEqual(result['result']['evaluated_count'], 2)
        self.assertEqual(result['result']['winner']['quality_score'], 80)

    def test_sibling_failure_isolated(self):
        async def one_fails(model, prompt, **kwargs):
            if model == IDS[1]:
                raise ServiceError('rate_limited', 'Rate limited', 'Wait', http_status=429)
            return await fake_model(model, prompt, **kwargs)
        with patch('gateway.call_model', one_fails):
            result = self.done(self.submit('evaluate'))
        self.assertEqual(result['completed_calls'], 3)
        self.assertEqual(result['total_calls'], 3)
        self.assertEqual(result['result']['winner']['requested_model'], IDS[0])
        self.assertEqual(result['result']['results'][1]['evaluation_status'], 'skipped')

    def test_all_judges_fail_no_winner(self):
        async def invalid_judge(*args, **kwargs):
            return {'model': 'badjudge', 'answer': 'not JSON', 'cost': 0, 'latency_seconds': .1}
        with patch('judge.call_model', invalid_judge):
            result = self.done(self.submit('evaluate'))
        self.assertIsNone(result['result']['winner'])
        self.assertEqual(result['result']['run_status'], 'failed')
        self.assertIsNone(result['result']['results'][0]['quality_score'])
        self.assertEqual(result['result']['results'][0]['judge_usage']['judge_cost'], 0)

    def test_cancel_preserves_finished_response_and_rejects_second_run(self):
        async def delayed(model, prompt, **kwargs):
            if model == IDS[1]:
                await asyncio.Event().wait()
            return await fake_model(model, prompt, **kwargs)
        with patch('gateway.call_model', delayed):
            identifier = self.submit()
            partial = self.done(identifier, lambda result: result['completed_calls'] == 1)
            other = self.client.post('/jobs', json={'kind': 'compare', 'payload': {'model_ids': IDS, 'prompt': 'test'}})
            self.assertEqual(other.status_code, 409)
            result = self.client.post('/jobs/' + identifier + '/cancel').json()
        self.assertEqual(result['status'], 'cancelled')
        self.assertEqual(result['completed_calls'], 1)
        self.assertEqual(len(result['results']), 1)
        self.assertTrue(result['cancel_requested'])

    def test_dataset_persistence_and_validation(self):
        result = self.client.post('/datasets', json={'name': '  Network basics ', 'cases': [{'prompt': ' DNS? ', 'reference': ' Names to IPs. '}]})
        self.assertEqual(result.status_code, 201, result.text)
        dataset = result.json()
        self.assertEqual(dataset['name'], 'Network basics')
        self.assertEqual(self.client.get('/datasets/' + dataset['id']).json()['cases'][0]['prompt'], 'DNS?')
        self.assertEqual(len(self.client.get('/datasets').json()), 1)
        self.assertEqual(self.client.post('/datasets', json={'name': 'x', 'cases': [{'prompt': ' ', 'reference': 'x'}]}).status_code, 422)
        self.assertEqual(self.client.get('/datasets/missing').status_code, 404)

    def test_benchmark_job_and_cap(self):
        dataset = self.client.post('/datasets', json={'name': 'Basics', 'cases': [{'prompt': 'DNS?', 'reference': 'Name resolution'}]}).json()
        response = self.client.post('/jobs', json={'kind': 'benchmark', 'payload': {'dataset_id': dataset['id'], 'model_ids': IDS}})
        self.assertEqual(response.status_code, 202, response.text)
        result = self.done(response.json()['id'])
        self.assertEqual(result['result']['summary'][0]['completed'], 1)
        self.assertEqual(result['completed_calls'], 4)
        self.assertEqual(result['result']['winner']['model'], IDS[0])
        big = self.client.post('/datasets', json={'name': 'Big', 'cases': [{'prompt': str(i), 'reference': 'ref'} for i in range(7)]}).json()
        too_large = self.client.post('/jobs', json={'kind': 'benchmark', 'payload': {'dataset_id': big['id'], 'model_ids': IDS}})
        self.assertEqual(too_large.status_code, 400)

    def test_recommendation_matches_engine_filters_before_ranking(self):
        result = self.client.post('/recommend', json=self.evidence()).json()
        self.assertEqual(result['winner']['name'], 'Model B')
        self.assertAlmostEqual(result['winner']['weighted_score'], .585)
        self.assertEqual(result['rejected'][0]['relaxations']['quality'], 5)
        self.assertIn('5 points', result['rejected'][0]['reasons'][0])
        self.assertTrue(result['includes_demo'])

    def test_route_zero_share_ignores_unused_model(self):
        evidence = self.evidence()
        evidence['candidates'][0]['context'] = 1
        evidence['requires_open_weights'] = True
        result = self.client.post('/routing', json=evidence | {'easy_share': 0}).json()['routes'][0]
        self.assertTrue(result['qualified'])
        self.assertEqual(result['cost'], 45)
        result = self.client.post('/routing', json=evidence | {'easy_share': 1}).json()['routes'][0]
        self.assertFalse(result['qualified'])

    def test_ai_failure_retains_deterministic_recommendation(self):
        async def fail(*args, **kwargs):
            raise ServiceError('rate_limited', 'Judge rate limited', 'Wait before retrying', http_status=429)
        with patch('recommendations.call_model', fail):
            result = self.client.post('/recommend', json=self.evidence() | {'use_ai': True}).json()
        self.assertEqual(result['winner']['name'], 'Model B')
        self.assertEqual(result['ai_brief_error_details']['code'], 'rate_limited')


class RegistryTests(unittest.TestCase):
    def test_registry_provenance_and_cache_prices(self):
        base = {'id':'test/model:free', 'pricing':{'prompt':'0','completion':'0','input_cache_read':'0.000001','input_cache_write':'0.000002','request':'0.01'}, 'architecture':{'input_modalities':['text'],'output_modalities':['text']}, 'context_length':64000,'top_provider':{'max_completion_tokens':8000}}
        row=registry.normalize_model(base)
        self.assertEqual(row['pricing_source'],'OpenRouter public model API')
        self.assertEqual(row['cached_read_price_per_million'],1)
        self.assertEqual(row['cached_write_price_per_million'],2)
        self.assertEqual(row['request_price_usd'],.01)
        self.assertFalse(row['free_to_run'])
        self.assertIsNone(row['batch_input_price_per_million'])
        self.assertIsNone(row['quality_score'])
        self.assertEqual(row['catalog_metadata']['max_completion_tokens'],8000)
        self.assertIsNone(row['catalog_metadata']['data_residency'])

    def test_null_price_not_free_and_nontext_excluded(self):
        base = {'id': 'test/model:free', 'pricing': {'prompt': '0', 'completion': '0'}, 'architecture': {'input_modalities': ['text'], 'output_modalities': ['text']}, 'context_length': 32000}
        self.assertTrue(registry.normalize_model(base)['free_to_run'])
        self.assertFalse(registry.normalize_model(base | {'pricing': {'prompt': None, 'completion': '0'}})['free_to_run'])
        self.assertIsNone(registry.normalize_model(base | {'architecture': {'output_modalities': ['image']}}))
        self.assertFalse(registry.normalize_model(base | {'id': 'test/paid'})['free_to_run'])


if __name__ == '__main__':
    unittest.main()

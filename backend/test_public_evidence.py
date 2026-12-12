"""Source snapshot/math, bounded read-only refresh and catalog identity regressions.

Provider responses in these tests are fixtures. The checked-in benchmark source
is the separately downloaded primary artifact, not a generated leaderboard.
"""
import asyncio
import hashlib
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import yaml
from fastapi.testclient import TestClient
import endpoint_evidence
import main
import public_evidence as evidence
import registry
from errors import ServiceError
from provenance import now

STAMP='2026-12-12T10:00:00+00:00'
SOURCE_SHA='85a50b25953512d18ba4bb0c23c0b8e626fcf9a5b52d287644b8a0b44b9535de'


def row(**changes):
    return {'model':'gpt-5 (high)','dirname':'explicit-test-fixture','command':'aider --model openai/gpt-5',
            'date':'2025-08-23','test_cases':225,'total_tests':225,'pass_num_2':198,'pass_rate_2':88.0,
            'edit_format':'diff','reasoning_effort':'high','seconds_per_case':194.0,**changes}


def source_bytes(rows=None):
    return yaml.safe_dump(rows or [row()]).encode()


class PublicSourceTests(unittest.TestCase):
    def test_bundled_results_are_reproduced_from_pinned_primary_bytes(self):
        raw=(evidence.DATA_DIR/'sources/aider-polyglot.yml').read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),SOURCE_SHA)
        shipped=evidence.bundled();snap=shipped['snapshot']
        rebuilt=evidence.normalize_source(raw,snap['observed_at'],source_commit=snap['source_commit'],source_updated_at=snap['source_updated_at'],origin='bundled')
        self.assertEqual(rebuilt['records'],shipped['records'])
        self.assertEqual(len(shipped['records']),69)
        self.assertEqual(shipped['source']['license'],'Apache-2.0')
        self.assertTrue((evidence.DATA_DIR/'sources/LICENSE-aider.txt').is_file())
        self.assertEqual(snap['source_commit'],'cb6a152e5ee27fbc77ac499d5e628ccd74a5fa2a')
        self.assertEqual(len({m for r in shipped['records'] for m in r['catalog_ids']}),26)

    def test_counts_ci_and_dates_are_real_separate_and_explicitly_conditional(self):
        result=evidence.normalize_source(source_bytes(),STAMP)['records'][0]
        self.assertEqual((result['score'],result['passed'],result['n']),(88.0,198,225))
        self.assertEqual(result['reported_at'],'2025-08-23')
        self.assertNotEqual(result['quality']['evidence']['date'],STAMP)
        self.assertIsNone(result['published_interval'])
        self.assertEqual(result['computed_interval']['origin'],'computed_from_reported_integer_counts')
        # Independently cross-checked with scipy.stats.binomtest(...).proportion_ci(method='wilson').
        self.assertAlmostEqual(result['computed_interval']['low'],83.10376629422355,places=5)
        self.assertAlmostEqual(result['computed_interval']['high'],91.62045582934931,places=5)
        self.assertFalse(result['quality']['evidence']['endpoint_verified'])
        self.assertIn('not publisher-reported',result['quality']['evidence']['ci_method'])
        self.assertIn('independent Bernoulli',result['computed_interval']['assumptions'])
        self.assertEqual(result['benchmark_runtime_seconds_per_case'],194.0)
        for forbidden in ['ttft_ms','output_tokens_per_second','estimatedLatency','latency_profiles']:
            self.assertNotIn(forbidden,result)

    def test_missing_or_conflicting_success_counts_are_never_inferred_from_percent(self):
        for changed in [row(pass_num_2=None),row(pass_num_2=True),row(pass_num_2=197),row(test_cases='225')]:
            normalized=evidence.normalize_source(source_bytes([changed]),STAMP)['records'][0]
            self.assertEqual(normalized['score'],88.0)
            self.assertIsNone(normalized['n']);self.assertIsNone(normalized['computed_interval'])
            self.assertIsNone(normalized['quality']['evidence']['ci_low'])
        partial=evidence.normalize_source(source_bytes([row(test_cases=224,pass_num_2=160,pass_rate_2=71.4)]),STAMP)['records'][0]
        self.assertEqual(partial['n'],224);self.assertFalse(partial['complete_suite']);self.assertIsNone(partial['computed_interval'])
        undated=evidence.normalize_source(source_bytes([row(date='not a date')]),STAMP)['records'][0]
        self.assertIsNone(undated['reported_at']);self.assertIsNone(undated['quality']['evidence']['date'])

    def test_exact_identity_only_no_family_free_or_multi_model_substitution(self):
        source=evidence.bundled()
        found=evidence.public_view(source,'openai/gpt-4o-2024-08-06')['records']
        self.assertEqual(len(found),1);self.assertEqual(found[0]['checkpoint'],'gpt-4o-2024-08-06')
        for unsupported in ['openai/gpt-4o','openai/gpt-5-mini','openai/gpt-oss-120b:free','fixture/future-name']:
            self.assertEqual(evidence.public_view(source,unsupported)['records'],[])
        mixed=evidence.normalize_source(source_bytes([row(editor_model='other-model')]),STAMP)['records'][0]
        self.assertEqual(mixed['catalog_ids'],[]);self.assertEqual(mixed['match_kind'],'multiple_model_configuration')
        for unsupported in ['https://evil.example/x','openai/../secret','openai/model?x=1']:
            with self.assertRaises(ServiceError):evidence.public_view(source,unsupported)

    def test_invalid_yaml_scores_duplicates_and_future_observation_fail_closed(self):
        for raw in [b'!!python/object/apply:os.system [echo unsafe]',b'<html>upstream down</html>',source_bytes([row(pass_rate_2=float('nan'))]),source_bytes([row(),row()]),b'- model: test\n  pass_rate_2: 20\n  pass_rate_2: 80\n',b'- model: test\n  pass_rate_2: 80\n  nested: {private: field}\n']:
            with self.assertRaises((ValueError,yaml.YAMLError)):
                evidence.normalize_source(raw,STAMP)
        with patch.object(evidence,'now',return_value=STAMP):
            future=evidence.normalize_source(source_bytes(),'2027-01-01T00:00:00Z')
            self.assertTrue(evidence.public_view(future)['snapshot']['stale'])
        self.assertIsNone(endpoint_evidence.age_seconds('2999-01-01T00:00:00Z'))


class RefreshTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=tempfile.TemporaryDirectory();self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.temp.name});self.env.start();self.calls=[]
    async def asyncTearDown(self):self.env.stop();self.temp.cleanup()
    def transport(self,body=None,status=200,headers=None):
        async def handler(request):
            self.calls.append(request)
            self.assertEqual(str(request.url),evidence.SOURCE_URL)
            self.assertNotIn('authorization',request.headers)
            return httpx.Response(status,content=body if body is not None else source_bytes(),headers=headers)
        original=httpx.AsyncClient
        return patch.object(evidence.httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),trust_env=False,**kw))
    async def test_first_visit_is_immediate_offline_and_guest_route_is_available(self):
        with patch.object(evidence.httpx,'AsyncClient',side_effect=AssertionError('No network on initial visit')):
            result=await evidence.get_public_evidence('openai/gpt-5')
        self.assertEqual(len(result['records']),3);self.assertEqual(result['snapshot']['origin'],'bundled')
        with patch.dict(os.environ,{'ACCOUNT_MODE':'multi'}):
            with TestClient(main.app) as client:
                response=client.get('/evidence/public?model_id=openai%2Fgpt-5')
                self.assertEqual(response.status_code,200);self.assertEqual(len(response.json()['records']),3)
    async def test_refresh_is_bounded_persisted_scoped_and_cooldown_does_not_relabel_runs(self):
        with self.transport(),patch.object(evidence,'now',return_value=STAMP):
            first=await evidence.get_public_evidence('openai/gpt-5',True)
            again=await evidence.get_public_evidence('openai/gpt-5',True)
        self.assertEqual(len(self.calls),1)
        self.assertEqual(first['snapshot']['origin'],'remote');self.assertEqual(first['snapshot']['observed_at'],STAMP)
        self.assertIsNone(first['snapshot']['source_commit'],'A changed source body must not inherit the bundled commit.')
        self.assertEqual(first['records'][0]['reported_at'],'2025-08-23')
        self.assertEqual(again['snapshot']['content_sha256'],first['snapshot']['content_sha256'])
        self.assertIn('cooldown',' '.join(again['warnings']).lower())
        self.assertEqual((await evidence.get_public_evidence())['snapshot']['version'],1)
    async def test_failed_or_redirected_refresh_retains_original_timestamp_and_values(self):
        with self.transport(),patch.object(evidence,'now',return_value=STAMP):first=await evidence.get_public_evidence(refresh=True)
        for bad,status,headers in [(b'<html>broken</html>',200,{}),(b'',302,{'location':'https://evil.example/'}),(b'x'*(evidence.MAX_BYTES+1),200,{})]:
            evidence._last_attempt.clear()
            with self.transport(bad,status,headers),patch.object(evidence,'now',return_value='2026-12-13T10:00:00Z'):
                fallback=await evidence.get_public_evidence(refresh=True)
            self.assertEqual(fallback['snapshot']['observed_at'],first['snapshot']['observed_at'])
            self.assertEqual(fallback['records'],first['records']);self.assertIn('refresh failed',' '.join(fallback['warnings']))
        self.assertEqual(len(self.calls),4)


class CatalogAndProviderTests(unittest.TestCase):
    def base(self,**changes):return {'id':'fixture/model','name':'Source label exactly supplied','architecture':{'input_modalities':['text'],'output_modalities':['text']},'context_length':32000,'pricing':{'prompt':'0.000001','completion':'0.000002'},**changes}
    def test_name_creator_and_alias_identity_are_attributed_not_certified(self):
        normal=registry.normalize_model(self.base())
        self.assertEqual(normal['name'],'Source label exactly supplied');self.assertEqual(normal['identity_status'],'catalog_identifier');self.assertIsNone(normal['quality_score'])
        alias=registry.normalize_model(self.base(id='~openai/gpt-latest'))
        self.assertTrue(alias['is_router']);self.assertEqual(alias['provider'],'openai');self.assertEqual(alias['identity_status'],'mutable_alias')
        alias.update(catalog_version=1,catalog_sha256='a'*64)
        with patch.multiple(registry,cached_models=[alias],fetched_at=now(),snapshot_id='fixture',history_warning=None):
            check=registry.check_pins([{'model_id':alias['id'],'catalog_version':1,'catalog_sha256':'a'*64}])
        self.assertIn('mutable_model_alias',check['checks'][0]['issues'])
        self.assertIsNone(registry.normalize_model(self.base(architecture={'output_modalities':'text'})))
        self.assertIsNone(registry.normalize_model(self.base(context_length=True))['context_window'])
    def test_endpoint_tiers_do_not_collide_and_aggregate_metadata_is_not_workload_evidence(self):
        raw={'model_id':'fixture/model','provider_name':'Same provider','tag':'same','pricing':{'prompt':'0.000001'},'latency_last_30m':{'p50':.1}}
        a=endpoint_evidence.normalize_endpoint({**raw,'service_tier':'standard'},'fixture/model','https://openrouter.ai/api/v1/models/fixture/model/endpoints',STAMP)
        b=endpoint_evidence.normalize_endpoint({**raw,'service_tier':'priority'},'fixture/model',a['source_url'],STAMP)
        self.assertNotEqual(a['endpoint_id'],b['endpoint_id']);self.assertEqual(a['service_tier'],'standard')
        self.assertIsNone(a['performance_provenance']['measured_at']);self.assertIsNone(a['performance_provenance']['sample_size']);self.assertFalse(a['performance_provenance']['applies_to_workload'])
        self.assertNotIn('output_tokens_per_second',a)
    def test_empty_refresh_retains_observed_catalog_instead_of_unlisting_every_model(self):
        with tempfile.TemporaryDirectory() as path,patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':path}),patch.multiple(registry,cached_models=None,last_fetched=0,fetched_at=None,snapshot_id=None,raw_sha256=None,history_warning=None,last_refresh_error=None,last_refresh_attempt=0):
            values=[{'data':[self.base()]},{'data':[]}];original=httpx.AsyncClient
            async def handler(request):return httpx.Response(200,json=values.pop(0))
            with patch.object(registry.httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),trust_env=False,**kw)):
                first=asyncio.run(registry.get_cached_models());stamp=registry.fetched_at;registry.last_fetched=0
                second=asyncio.run(registry.get_cached_models(force=True))
            self.assertEqual(second,first);self.assertEqual(registry.fetched_at,stamp);self.assertIsNotNone(registry.last_refresh_error)

    def test_existing_operator_key_can_read_same_origin_metadata_without_leaking_into_evidence(self):
        with tempfile.TemporaryDirectory() as path,patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':path,'OPENROUTER_METADATA_KEY':'','OPENROUTER_API_KEY':'explicit-fixture-key'}):
            original=httpx.AsyncClient;calls=[]
            async def handler(request):
                calls.append(request)
                self.assertEqual(request.url.host,'openrouter.ai');self.assertEqual(request.headers.get('authorization'),'Bearer explicit-fixture-key')
                return httpx.Response(200,json={'data':{'id':'fixture/model','endpoints':[{'provider_name':'Fixture provider','tag':'fixture','model_id':'fixture/model','pricing':{}}]}})
            with patch.object(registry,'get_cached_models',AsyncMock(return_value=[{'id':'fixture/model'}])),patch.object(endpoint_evidence.httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),trust_env=False,**kw)):
                result=asyncio.run(endpoint_evidence.get_evidence('fixture/model'))
            self.assertEqual(len(calls),1);self.assertNotIn('explicit-fixture-key',json.dumps(result));self.assertIsNone(result['measured_at']);self.assertIsNone(result['endpoints'][0]['ttft_seconds'])


if __name__=='__main__':unittest.main()

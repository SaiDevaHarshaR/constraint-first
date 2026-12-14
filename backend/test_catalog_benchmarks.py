import unittest, json, tempfile, os
from datetime import datetime, timezone
from unittest.mock import patch, AsyncMock
from pathlib import Path
import catalog_benchmarks as c

class CatalogBenchmarks(unittest.IsolatedAsyncioTestCase):
    def fixture(self):
        return {'data':[{'source':'artificial-analysis','model_permaslug':'vendor/model','display_name':'Fixture model','intelligence_index':67.3,'coding_index':80.2,'agentic_index':56.4}], 'meta':{'as_of':'2025-01-01T00:00:00Z','source':'artificial-analysis','version':'v1'}}
    def test_native_indices(self):
        r=c.normalize(self.fixture(),'2026-12-14T00:00:00Z');self.assertEqual(len(r['records']),3)
        q=r['records'][0]['quality'];self.assertEqual(q['score'],67.3);self.assertEqual(q['dimension'],'intelligence');self.assertEqual(q['evidence']['unit'],'index points');self.assertIsNone(q['evidence']['n']);self.assertFalse(q['evidence']['endpoint_verified']);self.assertIn('unverified',q['evidence']['protocol_version'])
    def test_duplicate_exact_records_not_duplicate_configuration(self):
        raw=self.fixture();raw['data']*=2;self.assertEqual(len(c.normalize(raw,'2026-12-14T00:00:00Z')['records']),3)
    def test_ambiguous_configs_preserved(self):
        raw=self.fixture();raw['data'].append({**raw['data'][0],'intelligence_index':42});self.assertEqual(len(c.normalize(raw,'2026-12-14T00:00:00Z')['records']),6)
    def test_invalid_response(self):
        for value in ({}, {'meta':{'as_of':'invalid'},'data':[]}, {'meta':{'as_of':'2025-01-01T00:00:00Z'},'data':[{'source':'design-arena','model_permaslug':'a/b','intelligence_index':95}]}):
            with self.assertRaises(ValueError):c.normalize(value,'2026-12-14T00:00:00Z')
    async def test_library_no_key_preserves_packs(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'OPENROUTER_API_KEY':'','PUBLIC_BENCHMARK_FEED_ENABLED':'0'}),patch.object(c,'cache_file',return_value=Path(d)/'cache.json'):
            p=await c.library();self.assertEqual(len(p['payloads']),3);self.assertIn('disabled',p['sources'][-1]['status']);self.assertGreater(sum(len(p['records']) for p in p['payloads']),250)
    async def test_cache_is_not_relabelled_live(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'OPENROUTER_API_KEY':'','PUBLIC_BENCHMARK_FEED_ENABLED':'0'}),patch.object(c,'cache_file',return_value=Path(d)/'cache.json'):
            p=c.normalize(self.fixture(),'2025-01-01T00:00:00Z');c.cache_file().write_text(json.dumps(p));r=await c.library();self.assertEqual(r['payloads'][-1]['snapshot']['observed_at'],'2025-01-01T00:00:00Z');self.assertTrue(r['payloads'][-1]['snapshot']['stale'])

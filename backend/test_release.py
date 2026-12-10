"""Release-specific offline integration tests."""
import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from fastapi.testclient import TestClient
import main, advanced, streaming, datasets, release_security
from jobs import JobManager
from errors import ServiceError


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.tmp.name,'DAILY_CALL_LIMIT':'40','OPENROUTER_API_KEY':'test','CONSTRAINT_DEPLOYMENT':'0','WORKSPACE_PASSWORD':'','WORKSPACE_ORIGIN':'http://testserver'})
        self.env.start()
        self.manager=patch.object(main,'manager',JobManager());self.manager.start()
        self.dataset=patch.object(datasets,'DB',Path(self.tmp.name)/'datasets.sqlite3');self.dataset.start()
        main.REQUEST_TIMES.clear(); main.AUTH_FAILURES.clear()
        self.client=TestClient(main.app);self.client.__enter__()
    def tearDown(self):
        self.client.__exit__(None,None,None); self.dataset.stop();self.manager.stop();self.env.stop();self.tmp.cleanup()
    def test_static_and_no_private_access(self):
        for path in ['/','/style.css?v=10','/lab.css','/release.css','/assets/theme.js','/app.js','/charts.js','/lab.js','/engine/index.js','/data/models.js']:
            self.assertEqual(self.client.get(path).status_code,200,path)
        for path in ['/backend/.env','/backend/main.py','/backend/datasets.sqlite3','/run.py','/.git/config','/render.yaml','/assets/../backend/.env']:
            self.assertEqual(self.client.get(path).status_code,404,path)
    def test_password_protects_all_workspace_data(self):
        with patch.dict(os.environ,{'CONSTRAINT_DEPLOYMENT':'1','WORKSPACE_PASSWORD':'test-password-very-long','WORKSPACE_USERNAME':'owner'}):
            self.assertEqual(self.client.get('/').status_code,401)
            self.assertEqual(self.client.get('/datasets').status_code,401)
            self.assertEqual(self.client.get('/health').json(),{'status':'running'})
            auth=('owner','test-password-very-long')
            result=self.client.get('/',auth=auth)
            self.assertEqual(result.status_code,200)
            self.assertIn("script-src 'self'",result.headers['Content-Security-Policy'])
            self.assertEqual(self.client.post('/datasets',auth=auth,headers={'Origin':'https://untrusted.invalid'},json={'name':'x','cases':[{'prompt':'a','reference':'b'}]}).status_code,403)
            self.assertEqual(self.client.get('/datasets',auth=auth).status_code,200)
    def test_quota(self):
        with patch.dict(os.environ,{'DAILY_CALL_LIMIT':'2'}):
            release_security.reserve_call();release_security.reserve_call()
            with self.assertRaises(ServiceError) as e: release_security.reserve_call()
            self.assertEqual(e.exception.code,'daily_quota')
    def test_price_changes(self):
        row={'id':'vendor/model','input_price_per_million':1,'output_price_per_million':2}
        advanced.record_prices([row],'2026-12-01')
        self.assertEqual(advanced.price_changes(),[])
        advanced.record_prices([{**row,'output_price_per_million':3}],'2026-12-02')
        self.assertEqual(self.client.get('/prices/changes').json()['changes'][0]['new_output'],3)
    def test_extract_draft(self):
        async def fake(*args,**kwargs): return {'answer':'{"budget":50,"maxLatency":3}', 'model':'test/judge:free'}
        with patch('advanced.call_model',fake):
            response=self.client.post('/requirements/extract',json={'description':'$50 monthly, max 3 seconds'})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['draft']['budget'],50)
        self.assertIsNone(response.json()['draft']['minQuality'])
    def test_live_route(self):
        async def fake(model,*args,**kwargs): return {'answer':'easy' if kwargs.get('system_prompt') else 'Four.','model':model,'cost':0}
        with patch('advanced.call_model',fake):
            response=self.client.post('/routing/live',json={'easy_model':'test/cheap:free','hard_model':'test/strong:free','prompt':'2+2?'})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['selected_model'],'test/cheap:free')
    def test_streaming_job_events(self):
        async def fake_stream(model,prompt,max_tokens,on_delta):
            await on_delta(model,'Four'); await asyncio.sleep(.02); await on_delta(model,'.')
            return {'requested_model':model,'model':model,'answer':'Four.','success':True,'ttft_ms':10,'latency_seconds':.1,'cost':0}
        with patch('streaming.stream_model',fake_stream):
            created=self.client.post('/jobs',json={'kind':'compare','payload':{'model_ids':['test/model:free'],'prompt':'2+2?','stream':True}})
            self.assertEqual(created.status_code,202,created.text)
            response=self.client.get('/jobs/'+created.json()['id']+'/events')
        self.assertEqual(response.status_code,200)
        events=[json.loads(line[6:]) for line in response.text.splitlines() if line.startswith('data: ')]
        self.assertEqual(events[-1]['status'],'completed')
        self.assertEqual(events[-1]['result']['results'][0]['ttft_ms'],10)
    def test_exact_benchmark(self):
        async def fake_compare(ids,prompt,max_tokens=600,on_result=None):
            rows=[{'requested_model':m,'model':m,'answer':'4','success':True,'cost':.02,'latency_seconds':.1} for m in ids]
            for row in rows: await on_result(row)
            return rows
        dataset=self.client.post('/datasets',json={'name':'Math','cases':[{'prompt':'2+2. Output only number.','reference':'4','grading':'exact'}]}).json()
        with patch('benchmark.compare_models',fake_compare):
            response=self.client.post('/benchmark',json={'dataset_id':dataset['id'],'model_ids':['test/model:free']})
        self.assertEqual(response.status_code,200,response.text)
        row=response.json()['summary'][0]
        self.assertEqual(row['exact_correct'],1);self.assertEqual(row['cost_per_correct'],.02)
        self.assertEqual(row['mean_quality'],100);self.assertEqual(row['judge_cost'],0)
    def test_actual_sse_parser_with_mock_transport(self):
        chunks=[{'model':'test/model:free','choices':[{'delta':{'content':'Four'}}]}, {'choices':[{'delta':{'content':'.'},'finish_reason':'stop'}]}, {'choices':[],'usage':{'prompt_tokens':5,'completion_tokens':2,'cost':0}}]
        content=''.join('data: '+json.dumps(x)+'\n\n' for x in chunks)+'data: [DONE]\n\n'
        def handler(request):
            payload=json.loads(request.content)
            self.assertTrue(payload['stream']); self.assertEqual(payload['provider']['max_price']['prompt'],0)
            return httpx.Response(200,text=content,headers={'Content-Type':'text/event-stream'})
        original=httpx.AsyncClient
        async def execute():
            with patch('streaming.httpx.AsyncClient',side_effect=lambda **kw:original(transport=httpx.MockTransport(handler),**kw)):
                return await streaming.stream_model('test/model:free','2+2?')
        row=asyncio.run(execute());self.assertEqual(row['answer'],'Four.');self.assertEqual(row['output_tokens'],2);self.assertGreaterEqual(row['ttft_ms'],0)

if __name__=='__main__': unittest.main()

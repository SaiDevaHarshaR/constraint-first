import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
import main, datasets

async def fake_compare(ids,prompt):
    return [{'requested_model':i,'model':i,'success':True,'answer':'DNS resolves names.','latency_seconds':1,'cost':0} for i in ids]
async def fake_judge(prompt,rows,reference=None):
    return [{**r,'evaluation_status':'completed','quality_score':80+i,'evaluation':{'judge_cost':0}} for i,r in enumerate(rows)]

class API(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.db=patch.object(datasets,'DB',Path(self.tmp.name)/'test.db'); self.db.start();self.client=TestClient(main.app);self.ids=['a/model:free','b/model:free']
    def tearDown(self): self.client.close();self.db.stop();self.tmp.cleanup()
    def test_health(self): self.assertTrue(self.client.get('/health').json()['free_only'])
    def test_paid_blocked(self): self.assertEqual(self.client.post('/compare',json={'model_ids':['paid/model',self.ids[0]],'prompt':'test'}).status_code,422)
    def test_compare_evaluate(self):
        with patch('main.compare_models',fake_compare),patch('main.evaluate_all_responses',fake_judge):
            payload={'model_ids':self.ids,'prompt':'DNS?'}
            self.assertEqual(self.client.post('/compare',json=payload).json()['count'],2)
            self.assertEqual(self.client.post('/evaluate',json=payload).json()['winner']['requested_model'],self.ids[1])
    def test_benchmark(self):
        d=self.client.post('/datasets',json={'name':'test','cases':[{'prompt':'DNS?','reference':'Resolves names'}]}).json()
        with patch('benchmark.compare_models',fake_compare),patch('benchmark.evaluate_all_responses',fake_judge):
            r=self.client.post('/benchmark',json={'dataset_id':d['id'],'model_ids':self.ids});self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()['rankings'][0]['model'],self.ids[1])
    def test_recommend_routing(self):
        p={'candidates':[{'id':'a','cost':10,'quality':80,'latency':1,'context':32000,'open_weights':True},{'id':'b','cost':20,'quality':95,'latency':2,'context':64000,'open_weights':False}], 'budget':30,'min_quality':75,'max_latency':3,'required_context':32000,'requires_open_weights':True}
        self.assertEqual(self.client.post('/recommend',json=p).json()['winner']['id'],'a')
        r=self.client.post('/routing',json={**p,'easy_share':.7});self.assertEqual(r.status_code,200,r.text);self.assertFalse(r.json()['routes'][0]['qualified'])
if __name__=='__main__':unittest.main()

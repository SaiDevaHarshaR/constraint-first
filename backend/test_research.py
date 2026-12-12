"""V12 offline acceptance: evidence, statistical edge cases and team boundaries."""
import asyncio
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
import accounts
import catalog_history
import datasets
import gateway
import judge
import main
import provider_keys
import registry
import guest_access
import release_security
import httpx
import benchmark
import research_stats as stats
import review_store
from provenance import content_hash
from schemas import CompareRequest, BenchmarkRequest, Dataset
from jobs import JobManager


def run_fixture():
    cases=[]
    for i,(a,b) in enumerate([(100,0),(100,100),(0,0),(100,0)]):
        cases.append({'case_index':i,'prompt':'Test '+str(i),'reference':'yes','grading':'exact','results':[
            {'requested_model':mid,'model':mid,'success':True,'answer':'yes' if score else 'no','evaluation_status':'completed','quality_score':score,'exact_correct':score==100}
            for mid,score in [('test/a:free',a),('test/b:free',b)]]})
    return {'dataset_id':'fixture','dataset_version':1,'dataset_sha256':'fixture-sha','cases':cases}


class StatisticsTests(unittest.TestCase):
    def test_wilson_never_claims_certainty_on_tiny_sets(self):
        ci=stats.wilson(1,1)
        self.assertLess(ci['low'],25)
        self.assertAlmostEqual(ci['high'],100)
        self.assertIsNone(stats.wilson(0,0))
    def test_paired_bootstrap_is_reproducible_and_excludes_missing(self):
        run=run_fixture();run['cases'][1]['results'][1]['evaluation_status']='failed';run['cases'][1]['results'][1]['quality_score']=None
        a=stats.statistics_for(run);b=stats.statistics_for(run)
        self.assertEqual(a,b)
        self.assertEqual(a['pairs'][0]['paired_n'],3)
        self.assertEqual(a['pairs'][0]['wins'],2)
        self.assertEqual(a['models'][1]['missing_cases'],1)
        self.assertIsNone(stats.bootstrap([3]))
    def test_exact_p_value_and_holm(self):
        self.assertEqual(stats.paired_exact_p(0,0),1)
        self.assertAlmostEqual(stats.paired_exact_p(10,0),2/1024)
        p=stats.statistics_for(run_fixture())['pairs'][0]
        self.assertEqual(p['exact_p_value'],.5)
        self.assertGreaterEqual(p['exact_p_value_holm'],p['exact_p_value'])
    def test_binary_agreement_and_constant_undefined(self):
        rows=[{'rater_id':r,'case_index':i,'model_id':'m','score':100 if v=='pass' else 0,'label':v,'revision':1} for r,labels in [('a',['pass','fail']),('b',['pass','fail'])] for i,v in enumerate(labels)]
        self.assertEqual(stats.agreement(rows,{'cases':[]})['pairs'][0]['cohen_kappa'],1)
        for r in rows:r['label']='pass'
        self.assertIsNone(stats.agreement(rows,{'cases':[]})['pairs'][0]['cohen_kappa'])
    def test_subjective_judges_do_not_get_exact_p_value(self):
        run=run_fixture()
        for c in run['cases']:c['grading']='judge'
        self.assertIsNone(stats.statistics_for(run)['pairs'][0]['exact_p_value'])


class ResearchApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'ACCOUNT_MODE':'multi','CONSTRAINT_STORAGE_DIR':self.tmp.name,'CONSTRAINT_DEPLOYMENT':'0','WORKSPACE_PASSWORD':'','WORKSPACE_ORIGIN':'http://testserver','OPENROUTER_API_KEY':'','PROVIDER_KEY_ENCRYPTION_KEY':'','BOOTSTRAP_INVITE':''});self.env.start()
        self.d=patch.object(datasets,'DB',Path(self.tmp.name)/'datasets.sqlite3');self.d.start()
        main.AUTH_FAILURES.clear();main.REQUEST_TIMES.clear()
        self.a=TestClient(main.app);self.b=TestClient(main.app);self.c=TestClient(main.app);self.g=TestClient(main.app)
        self.alice=self.register(self.a,'alice');self.bob=self.register(self.b,'bob');self.cara=self.register(self.c,'cara')
    def tearDown(self):
        for c in [self.a,self.b,self.c,self.g]:c.close()
        self.d.stop();self.env.stop();self.tmp.cleanup()
    def register(self,client,name):
        body={'username':name,'password':'a-testing-password-123'}
        self.assertEqual(client.post('/account/register',json={**body,'invite':accounts.new_invite()}).status_code,201)
        self.assertEqual(client.post('/account/login',json=body).status_code,200)
        return client.get('/account/me').json()['id']
    def team(self):
        r=self.a.post('/teams',json={'name':'Engineering'});self.assertEqual(r.status_code,201,r.text)
        return r.json()['id']
    def decision(self,team=None):
        r=self.a.post('/decisions',json={'title':'Support selection','service':'support','team_id':team,'snapshot':{'schema':'constraint-decision','schema_version':1,'inputs':{'budget':100},'models':[]}})
        self.assertEqual(r.status_code,201,r.text);return r.json()
    def test_guest_cannot_access_private_review_or_key_endpoints(self):
        for p in ['/teams','/decisions','/runs','/audit','/monitor/report','/account/provider-key','/account/spend']:
            self.assertEqual(self.g.get(p).status_code,401,p)
        for p in ['/teams','/decisions','/runs','/monitor/observations','/account/provider-key']:
            self.assertEqual(self.g.post(p,json={}).status_code,401,p)
    def test_dataset_versions_are_immutable_and_scoped(self):
        payload={'name':'math','cases':[{'prompt':'2+2','reference':'4','grading':'exact'}]}
        d=self.a.post('/datasets',json=payload).json()
        v=self.a.post('/datasets/'+d['id']+'/versions',json={**payload,'name':'math revision'}).json()
        self.assertEqual(v['version'],2);self.assertEqual(v['parent_id'],d['id']);self.assertEqual(v['lineage_id'],d['id'])
        self.assertNotEqual(v['content_sha256'],d['content_sha256'])
        self.assertEqual(self.a.get('/datasets/'+d['id']).json()['name'],'math')
        self.assertEqual(len(self.a.get('/datasets/'+v['id']+'/versions').json()['versions']),2)
        self.assertEqual(self.b.post('/datasets/'+d['id']+'/versions',json=payload).status_code,404)
        self.assertEqual(self.b.get('/datasets/'+d['id']+'/versions').status_code,404)
    def test_decision_private_snapshot_and_revision(self):
        d=self.decision()
        self.assertTrue(d['integrity_valid']);self.assertEqual(content_hash(d['snapshot']),d['content_sha256'])
        self.assertEqual(self.b.get('/decisions/'+d['id']).status_code,404)
        v=self.a.post('/decisions',json={'title':'Revised','service':'support','parent_id':d['id'],'snapshot':{'inputs':{'budget':40}}}).json()
        self.assertEqual(v['version'],2)
        self.assertEqual(self.a.get('/decisions/'+d['id']).json()['snapshot']['inputs']['budget'],100)
        self.assertEqual(self.a.post('/decisions/'+d['id']+'/approvals',json={'status':'approved','note':'my own'}).status_code,409)
    def test_team_roles_review_and_revocation(self):
        team=self.team();d=self.decision(team)
        self.assertEqual(self.b.get('/decisions/'+d['id']).status_code,404)
        self.assertEqual(self.b.post('/teams/'+team+'/members',json={'username':'cara','role':'editor'}).status_code,404)
        self.assertEqual(self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'reviewer'}).status_code,200)
        self.assertEqual(self.a.post('/teams/'+team+'/members',json={'username':'cara','role':'viewer'}).status_code,200)
        self.assertEqual(self.b.post('/decisions',json={'title':'No edit','team_id':team,'snapshot':{}}).status_code,403)
        self.assertEqual(self.b.post('/decisions/'+d['id']+'/comments',json={'text':'Review cost assumption','model_id':'test/m'}).status_code,201)
        approved=self.b.post('/decisions/'+d['id']+'/approvals',json={'status':'approved','note':'Validated on golden set'})
        self.assertEqual(approved.status_code,201,approved.text)
        self.assertEqual(approved.json()['effective_approval']['author'],self.bob)
        self.assertEqual(self.c.get('/decisions/'+d['id']).status_code,200)
        self.assertEqual(self.c.post('/decisions/'+d['id']+'/comments',json={'text':'No write'}).status_code,403)
        self.assertEqual(self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob}).status_code,200)
        self.assertEqual(self.b.get('/decisions/'+d['id']).status_code,404)
        self.assertEqual(self.b.get('/audit',params={'team_id':team}).status_code,404)
    def test_audit_chain_consistency(self):
        d=self.decision();self.a.post('/decisions/'+d['id']+'/comments',json={'text':'A note'})
        events=self.a.get('/audit').json()['events'][::-1]
        previous=None
        for e in events:
            self.assertEqual(e['previous_sha256'],previous)
            body={k:e[k] for k in ('scope','actor','created_at','action','detail','previous_sha256')}
            self.assertEqual(e['sha256'],content_hash(body));previous=e['sha256']
        self.assertEqual(self.b.get('/audit').json()['events'],[])
    def test_secret_field_rejected_in_snapshots(self):
        r=self.a.post('/decisions',json={'title':'bad','snapshot':{'nested':{'api_key':'secret'}}})
        self.assertEqual(r.status_code,400)
    def test_human_review_revision_access_and_agreement(self):
        team=self.team();self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'reviewer'})
        saved=self.a.post('/runs',json={'result':run_fixture(),'team_id':team}).json();ident=saved['id']
        self.assertEqual(self.c.get('/runs/'+ident).status_code,404)
        for c in [self.a,self.b]:
            for idx,label in enumerate(['pass','fail']):
                r=c.post('/runs/'+ident+'/reviews',json={'case_index':idx,'model_id':'test/a:free','score':100 if label=='pass' else 0,'label':label,'expected_revision':0})
                self.assertEqual(r.status_code,201,r.text)
        self.assertEqual(r.json()['current_rater_id'],self.bob)
        self.assertEqual(r.json()['agreement']['pairs'][0]['cohen_kappa'],1)
        conflict=self.b.post('/runs/'+ident+'/reviews',json={'case_index':0,'model_id':'test/a:free','score':50,'expected_revision':0})
        self.assertEqual(conflict.status_code,409)
        update=self.b.post('/runs/'+ident+'/reviews',json={'case_index':0,'model_id':'test/a:free','score':50,'expected_revision':1})
        self.assertEqual(update.status_code,201)
        self.assertEqual(len(update.json()['reviews']),5)
        report=self.a.get('/runs/'+ident+'/statistics').json()
        self.assertTrue(report['human_reviews_applied']);self.assertEqual(report['pairs'][0]['paired_n'],4)
    def test_keys_fail_closed_encrypt_and_remain_per_user(self):
        self.assertEqual(self.a.post('/account/provider-key',json={'key':'sk-or-user-personal-test-secret'}).status_code,503)
        encryption=Fernet.generate_key().decode()
        with patch.dict(os.environ,{'PROVIDER_KEY_ENCRYPTION_KEY':encryption}):
            r=self.a.post('/account/provider-key',json={'key':'sk-or-user-personal-test-secret','monthly_alert_usd':1})
            self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()['last_four'],'cret')
            self.assertNotIn('personal-test-secret',r.text)
            self.assertFalse(self.b.get('/account/provider-key').json()['configured'])
            token=accounts.owner.set(self.alice)
            try:self.assertEqual(provider_keys.key_for_request(),'sk-or-user-personal-test-secret')
            finally:accounts.owner.reset(token)
            self.assertNotIn(b'sk-or-user-personal-test-secret',(Path(self.tmp.name)/'provider_keys.sqlite3').read_bytes())
            self.assertEqual(self.a.post('/account/provider-key/remove',json={}).status_code,200)
            self.assertFalse(self.a.get('/account/provider-key').json()['configured'])
    def test_spend_missing_usage_is_not_zero_and_alerts(self):
        with patch.dict(os.environ,{'PROVIDER_KEY_ENCRYPTION_KEY':Fernet.generate_key().decode()}):
            self.a.post('/account/provider-key',json={'key':'test-personal-key','monthly_alert_usd':1})
        token=accounts.owner.set(self.alice)
        try:
            provider_keys.record_usage('a',{'cost':1.1});provider_keys.record_usage('a',{'cost':None})
        finally:accounts.owner.reset(token)
        r=self.a.get('/account/spend').json()
        self.assertTrue(r['alert']);self.assertFalse(r['complete']);self.assertEqual(r['missing_cost_calls'],1);self.assertEqual(r['known_cost_usd'],1.1)
        self.assertEqual(self.b.get('/account/spend').json()['calls'],0)
    def test_monitoring_requires_scale_and_keeps_sources_separate(self):
        self.assertEqual(self.a.post('/monitor/observations',json={'model_id':'a','source':'test','quality':90}).status_code,422)
        for i,quality in enumerate([90,90,80,80]):
            payload={'model_id':'a','source':'set-v1','quality':quality,'quality_scale':'exact-test-v1','external_id':str(i)}
            self.assertEqual(self.a.post('/monitor/observations',json=payload).status_code,201)
        self.assertTrue(self.a.post('/monitor/observations',json=payload).json()['duplicate'])
        r=self.a.get('/monitor/report').json()
        self.assertEqual(len(r['alerts']),1);self.assertEqual(r['alerts'][0]['metric'],'quality')
        self.assertEqual(self.b.get('/monitor/report').json()['total_considered'],0)
    def test_guest_generation_is_opt_in_and_has_no_private_access(self):
        payload={'model_ids':['test/a:free'],'prompt':'Small test','max_tokens':64}
        with patch.dict(os.environ,{'GUEST_LIVE_ENABLED':'0'}):
            self.assertFalse(self.g.get('/health').json()['guest_live_enabled'])
            self.assertEqual(self.g.post('/guest/compare',json=payload).status_code,403)
        real=httpx.AsyncClient
        async def catalog():return [{'id':'test/a:free','free_to_run':True,'executable':True,'request_price_usd':0}]
        upstream=httpx.MockTransport(lambda req:httpx.Response(200,json={'model':'test/a:free','choices':[{'message':{'content':'An answer'},'finish_reason':'stop'}],'usage':{'prompt_tokens':4,'completion_tokens':2,'cost':0}}))
        with patch.dict(os.environ,{'GUEST_LIVE_ENABLED':'1','OPENROUTER_API_KEY':'test-server-key','DAILY_CALL_LIMIT':'40'}),patch('registry.get_cached_models',catalog),patch.object(main,'manager',JobManager()),patch('gateway.httpx.AsyncClient',side_effect=lambda **kw:real(transport=upstream,**kw)):
            self.assertTrue(self.g.get('/health').json()['guest_live_enabled'])
            for i in range(3):
                # A forged header must not create a new app quota identity.
                r=self.g.post('/guest/compare',json=payload,headers={'X-Forwarded-For':f'192.0.2.{i}'})
                self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()['success_count'],1);self.assertTrue(r.json()['guest_trial'])
            self.assertEqual(self.g.post('/guest/compare',json=payload).status_code,429)
            self.assertEqual(self.g.post('/jobs',json={'kind':'compare','payload':payload}).status_code,401)
            self.assertEqual(self.g.get('/runs').status_code,401)
            self.assertEqual(self.g.get('/account/provider-key').status_code,401)
        db=sqlite3.connect(Path(self.tmp.name)/'quota.sqlite3')
        try:ids=[r[0] for r in db.execute('SELECT owner FROM user_quota')]
        finally:db.close()
        self.assertEqual(len(ids),1);self.assertTrue(ids[0].startswith('guest:'));self.assertNotIn('testclient',ids[0])
    def test_guest_scope_blocks_paid_judging_unknown_and_large_requests(self):
        async def catalog():return [{'id':'test/a:free','free_to_run':True,'executable':True,'request_price_usd':0}]
        body={'model_ids':['test/a:free'],'prompt':'test','max_tokens':64}
        with patch.dict(os.environ,{'GUEST_LIVE_ENABLED':'1','OPENROUTER_API_KEY':'test-server-key'}),patch('registry.get_cached_models',catalog):
            self.assertEqual(self.g.post('/guest/compare',json={**body,'stream':True}).status_code,400)
            self.assertEqual(self.g.post('/guest/compare',json={**body,'judge_model_ids':['test/judge:free']}).status_code,400)
            self.assertEqual(self.g.post('/guest/compare',json={**body,'model_ids':['test/unknown:free']}).status_code,400)
            self.assertEqual(self.g.post('/guest/compare',json={**body,'model_ids':['test/paid']}).status_code,422)
            self.assertEqual(self.g.post('/guest/compare',json={**body,'max_tokens':600}).status_code,422)
            self.assertEqual(self.g.post('/guest/compare',json={**body,'prompt':'x'*1501}).status_code,422)
            self.assertEqual(self.g.post('/guest/compare',json=body,headers={'Origin':'https://untrusted.example'}).status_code,403)
    def test_guest_global_cap_applies_across_networks(self):
        token=accounts.owner.set('guest:network-0')
        try:
            with patch.dict(os.environ,{'DAILY_CALL_LIMIT':'40'}):
                for i in range(10):
                    accounts.owner.set('guest:network-'+str(i));release_security.reserve_call()
                accounts.owner.set('guest:another')
                with self.assertRaises(Exception) as error:release_security.reserve_call()
                self.assertEqual(error.exception.code,'guest_quota')
        finally:accounts.owner.reset(token)
    def test_observed_latency_is_scoped_and_not_decoding_speed(self):
        run=run_fixture()
        for index,case in enumerate(run['cases']):
            for row in case['results']:
                row.update(latency_seconds=index+1,input_tokens=100+index,output_tokens=20+index)
        summary=benchmark.summarize_cases(run['cases'],['test/a:free','test/b:free'])['summary'][0]
        measure=summary['latency_measurements']
        self.assertEqual(measure['n'],4);self.assertEqual(measure['mean_seconds'],2.5)
        self.assertEqual(measure['p50_input_tokens'],101.5);self.assertAlmostEqual(measure['p95_seconds'],3.85)
        self.assertNotIn('mean_decode_tokens_per_second',summary)


class CatalogHistoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.tmp.name});self.env.start()
    def tearDown(self):self.env.stop();self.tmp.cleanup()
    def test_names_provenance_and_missing_metadata(self):
        raw={'id':'a/future-name','name':'An unusual name copied exactly','architecture':{'output_modalities':['text']},'pricing':{'prompt':'.000001','completion':'.000002','input_cache_read':'.0000001'},'is_open_weight':True,'expiration_date':'2027-01-01'}
        r=registry.normalize_model(raw)
        self.assertEqual(r['name'],raw['name']);self.assertEqual(r['currency'],'USD');self.assertAlmostEqual(r['cached_read_price_per_million'],.1)
        self.assertEqual(r['pricing_source_url'],registry.MODELS_URL);self.assertEqual(r['provider_record_sha256'],content_hash(raw));self.assertIsNone(r['quality_score'])
        self.assertTrue(r['open_weights']);self.assertIsNone(r['catalog_metadata']['region'])
    def test_history_content_changes_and_absence_not_deprecated(self):
        rows=[{'id':'a/model','input_price_per_million':1,'observed_at':'2026-01-01'}]
        catalog_history.record(rows,'raw1','2026-01-01','https://openrouter.ai/api/v1/models')
        self.assertEqual(rows[0]['catalog_version'],1)
        rows=[{'id':'a/model','input_price_per_million':1,'observed_at':'2026-01-02'}]
        catalog_history.record(rows,'raw2','2026-01-02','https://openrouter.ai/api/v1/models')
        self.assertEqual(rows[0]['catalog_version'],1)
        rows=[{'id':'a/model','input_price_per_million':2,'observed_at':'2026-01-03'}]
        catalog_history.record(rows,'raw3','2026-01-03','https://openrouter.ai/api/v1/models')
        self.assertEqual(rows[0]['catalog_version'],2)
        catalog_history.record([],'raw4','2026-01-04','https://openrouter.ai/api/v1/models')
        r=catalog_history.history('a/model');self.assertEqual(len(r['versions']),2);self.assertEqual(r['presence']['present'],0)
        self.assertNotIn('deprecated',r['presence'])


class EnsembleTests(unittest.IsolatedAsyncioTestCase):
    async def test_ensemble_keeps_individual_scores_and_refuses_partial_mean(self):
        async def fake(prompt,answer,reference=None,judge_id=None):
            score=60 if judge_id=='test/a:free' else 80
            return {**{k:score/10 for k in judge.CRITERIA},'quality_score':score,'reasoning':'fixture','judge_model':judge_id,'judge_cost':0}
        row={'success':True,'answer':'answer','model':'candidate','requested_model':'candidate'}
        with patch('judge.evaluate_response',fake):
            r=await judge.evaluate_model_result('q',row,judge_model_ids=['test/a:free','test/b:free'])
        self.assertEqual(r['quality_score'],70);self.assertEqual(len(r['evaluation']['judge_evaluations']),2)
        summary=benchmark.summarize_cases([{'grading':'judge','results':[r]}],['candidate'])['summary'][0]
        self.assertEqual(summary['judge_models'],['test/a:free','test/b:free'])
        async def partial(prompt,answer,reference=None,judge_id=None):
            if judge_id=='test/b:free':raise ValueError('bad')
            return await fake(prompt,answer,reference,judge_id)
        with patch('judge.evaluate_response',partial):
            r=await judge.evaluate_model_result('q',row,judge_model_ids=['test/a:free','test/b:free'])
        self.assertIsNone(r['quality_score']);self.assertEqual(r['evaluation_status'],'failed');self.assertEqual(r['judge_calls_attempted'],2)
    def test_router_ensemble_rejected(self):
        with self.assertRaises(ValueError):CompareRequest(model_ids=['test/m:free'],prompt='test',judge_model_ids=['openrouter/free'])


if __name__=='__main__':unittest.main()

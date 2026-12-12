"""Offline V13 boundaries: no live provider calls, no credentials or deployment."""
import asyncio
import json
import os
import tempfile
import time
import unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from unittest.mock import AsyncMock,patch,Mock

import httpx
from fastapi.testclient import TestClient
import accounts
import catalog_history
import endpoint_evidence as evidence
import integrations
import main
import operations_store as ops
import governance
import monitor_store
import registry
import scheduler
import review_store
import test_research as fixtures
from errors import ServiceError
from provenance import now,content_hash
from jobs import JobManager


def model_fixture():
    return {'id':'test/a:free','name':'Test provider fixture','catalog_version':1,'catalog_sha256':'a'*64,
            'context_window':32000,'input_price_per_million':0,'output_price_per_million':0,
            'free_to_run':True,'request_price_usd':0,'observed_at':now(),'public_benchmarks':None}


class ProviderEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.tmp.name,'OPENROUTER_METADATA_KEY':''});self.env.start()
        self.catalog=patch.object(registry,'get_cached_models',AsyncMock(return_value=[model_fixture()]));self.catalog.start()
    def tearDown(self):self.catalog.stop();self.env.stop();self.tmp.cleanup()
    def payload(self):
        return {'data':{'id':'test/a:free','endpoints':[
            {'model_id':'test/a:free','provider_name':'Provider A','tag':'provider-a','name':'A','pricing':{'prompt':'.000002','completion':'.000003','input_cache_read':'.000001','overrides':[{'min_prompt_tokens':128000,'prompt':'.000004'}]},'latency_last_30m':{'p50':.3,'p90':.8,'p99':1.3},'throughput_last_30m':{'p50':40,'p90':20},'context_length':200000},
            {'model_id':'test/a:free','provider_name':'Provider B','tag':'provider-b','name':'B','pricing':{'prompt':'.000010','completion':'.000020'},'latency_last_30m':{'p50':.1},'throughput_last_30m':{'p50':80},'region':'eu-west'}]}}
    def transport(self,payload=None,status=200):
        async def handler(request):
            self.assertEqual(request.url.host,'openrouter.ai')
            self.assertNotIn('authorization',request.headers)
            return httpx.Response(status,json=payload or self.payload())
        original=httpx.AsyncClient
        return patch.object(evidence.httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(handler),**kw))
    def test_provider_prices_percentiles_provenance_remain_separate(self):
        with self.transport():result=asyncio.run(evidence.get_evidence('test/a:free'))
        a,b=result['endpoints'];self.assertEqual(a['input_price_per_million'],2);self.assertEqual(b['input_price_per_million'],10)
        self.assertNotIn('p95',a['ttft_seconds']);self.assertIsNone(a['region']);self.assertEqual(b['region'],'eu-west')
        self.assertNotIn('output_tokens_per_second',a);self.assertIn('including first-token time',a['throughput_definition'])
        self.assertEqual(len(result['raw_response_sha256']),64);self.assertIn('overrides',a['raw_pricing'])
        self.assertEqual(a['source_url'],result['source_url']);self.assertEqual(a['observed_at'],result['observed_at'])
    def test_fixed_origin_rejects_ssrf_and_path_injection(self):
        for mid in ['https://evil.example/x','foo/../private','foo/bar?url=evil','foo/bar/baz','foo/%2e%2e','foo\\bar']:
            with self.assertRaises(ServiceError):evidence.endpoint_url(mid)
    def test_absent_metrics_and_named_benchmarks_are_not_quality(self):
        p=self.payload();p['data']['endpoints'][0]['latency_last_30m']={'p90':False,'p99':'bad'}
        p['data']['benchmarks']={'design_arena':[{'arena':'web','category':'website','elo':1340,'win_rate':.65,'rank':4}],'unknown_quality':99}
        with self.transport(p):r=asyncio.run(evidence.get_evidence('test/a:free'))
        self.assertEqual(r['endpoints'][0]['ttft_seconds'],{'p90':None,'p99':None})
        self.assertEqual({x['unit'] for x in r['benchmark_evidence']},{'rating','fraction','rank'})
        self.assertTrue(all(x['quality_conversion'] is None for x in r['benchmark_evidence']))
    def test_cached_success_keeps_timestamp_on_failure(self):
        with self.transport():first=asyncio.run(evidence.get_evidence('test/a:free'))
        old=(datetime.now(timezone.utc)-timedelta(hours=2)).isoformat()
        with evidence.db_connect() as db:
            row=dict(first);row['observed_at']=old
            db.execute('UPDATE endpoint_observations SET body=?,observed_at=?',(json.dumps(row),old))
        with self.transport(status=503):stale=asyncio.run(evidence.get_evidence('test/a:free',True))
        self.assertTrue(stale['stale']);self.assertEqual(stale['observed_at'],old);self.assertEqual(stale['version'],first['version'])
    def test_first_auth_failure_is_explicit_not_zero_metrics(self):
        with self.transport(status=401),self.assertRaises(ServiceError) as c:asyncio.run(evidence.get_evidence('test/a:free'))
        self.assertEqual(c.exception.code,'endpoint_metadata_auth_required')
    def test_model_mismatch_is_rejected(self):
        p=self.payload();p['data']['endpoints'][1]['model_id']='other/model'
        with self.transport(p),self.assertRaises(ServiceError):asyncio.run(evidence.get_evidence('test/a:free'))


class OperationsTests(unittest.TestCase):
    setUp_base=fixtures.ResearchApiTests.setUp
    tearDown_base=fixtures.ResearchApiTests.tearDown
    register=fixtures.ResearchApiTests.register
    team=fixtures.ResearchApiTests.team
    def setUp(self):
        self.setUp_base()
        self.extra=patch.dict(os.environ,{'SCHEDULER_ENABLED':'0','OPENROUTER_METADATA_KEY':''});self.extra.start()
        self.m=model_fixture()
        self.catalog=patch.multiple(registry,cached_models=[self.m],fetched_at=now(),last_fetched=time.monotonic(),snapshot_id='fixture',last_refresh_error=None);self.catalog.start()
    def tearDown(self):self.catalog.stop();self.extra.stop();self.tearDown_base()
    def team_with_reviewer(self):
        team=self.team();self.assertEqual(self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'reviewer'}).status_code,200);return team
    def prepared_policy(self,team=None):
        team=team or self.team_with_reviewer()
        decision=self.a.post('/decisions',json={'title':'Pinned selection','service':'support','team_id':team,'snapshot':{'models':[self.m]}}).json()
        result=fixtures.run_fixture()
        result['run_status']='completed';result['model_catalog_evidence']=[self.m];result['created_at']=now();result['measurement_observed_at']=result['created_at']
        run=self.a.post('/runs',json={'result':result,'team_id':team}).json()
        service=self.a.post('/services',json={'name':'Support API','team_id':team,'governance':governance.LEGACY}).json()
        body={'decision_id':decision['id'],'run_id':run['id'],'model_pins':[{'model_id':self.m['id'],'catalog_version':1,'catalog_sha256':'a'*64}],
              'policy':{'mode':'single','routes':[{'model_id':self.m['id'],'traffic_share':1}]}}
        r=self.a.post('/services/'+service['id']+'/policies',json=body);self.assertEqual(r.status_code,201,r.text)
        return team,decision,run,service,r.json()['policies'][0],body
    def approve_both(self,decision,service,policy):
        self.assertEqual(self.b.post('/decisions/'+decision['id']+'/approvals',json={'status':'approved','note':'Reviewed frozen evidence.'}).status_code,201)
        self.assertEqual(self.b.post('/services/'+service['id']+'/policies/'+policy['id']+'/review',json={'status':'approved','note':'Reviewed exact deployment configuration.'}).status_code,200)
    def test_service_requires_independent_reviews_and_fresh_exact_pins(self):
        team,d,r,s,p,_=self.prepared_policy();path='/services/'+s['id']+'/policies/'+p['id']
        self.assertEqual(self.a.post(path+'/activate',json={}).status_code,409)
        self.assertEqual(self.a.post(path+'/review',json={'status':'approved','note':'self'}).status_code,409)
        self.approve_both(d,s,p)
        activated=self.a.post(path+'/activate',json={});self.assertEqual(activated.status_code,200,activated.text)
        self.assertEqual(activated.json()['active_policy_id'],p['id'])
        self.m['catalog_sha256']='b'*64;self.m['catalog_version']=2
        changed=self.a.get('/services/'+s['id']).json()['policies'][0]
        self.assertFalse(changed['gates']['valid'])
        self.assertEqual(self.a.post(path+'/activate',json={}).status_code,409)
    def test_policy_denies_cross_team_incomplete_and_revoked_reviewer(self):
        team,d,r,s,p,body=self.prepared_policy();self.approve_both(d,s,p)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob})
        self.assertFalse(self.a.get('/services/'+s['id']).json()['policies'][0]['gates']['valid'])
        self.assertEqual(self.c.get('/services/'+s['id']).status_code,404)
        bad={**body,'model_pins':[{'model_id':self.m['id'],'catalog_version':2,'catalog_sha256':'b'*64}]}
        self.assertEqual(self.a.post('/services/'+s['id']+'/policies',json=bad).status_code,409)
    def test_activation_rejects_failed_runs_even_with_approval(self):
        team,d,r,s,p,body=self.prepared_policy()
        failed=r['result'].copy();failed['run_status']='partial';failed['cases'][0]['results'][0]['success']=False
        run=self.a.post('/runs',json={'result':failed,'team_id':team}).json()
        p2=self.a.post('/services/'+s['id']+'/policies',json={**body,'run_id':run['id']}).json()['policies'][0]
        self.approve_both(d,s,p2)
        self.assertEqual(self.a.post('/services/'+s['id']+'/policies/'+p2['id']+'/activate',json={}).status_code,409)
    def test_human_grades_are_frozen_and_revision_requires_new_policy(self):
        team,d,r,s,p,body=self.prepared_policy()
        human=r['result'];human['run_status']='awaiting_review'
        for case in human['cases']:
            case['grading']='human'
            for row in case['results']:row.update(evaluation_status='awaiting_human',quality_score=None)
        saved=self.a.post('/runs',json={'result':human,'team_id':team}).json()
        for i in range(4):
            response=self.b.post('/runs/'+saved['id']+'/reviews',json={'case_index':i,'model_id':self.m['id'],'score':90,'expected_revision':0})
            self.assertEqual(response.status_code,201,response.text)
        policy=self.a.post('/services/'+s['id']+'/policies',json={**body,'run_id':saved['id']}).json()['policies'][0]
        self.approve_both(d,s,policy)
        self.assertEqual(self.a.post('/services/'+s['id']+'/policies/'+policy['id']+'/activate',json={}).status_code,200)
        self.b.post('/runs/'+saved['id']+'/reviews',json={'case_index':0,'model_id':self.m['id'],'score':50,'expected_revision':1})
        gates=self.a.get('/services/'+s['id']).json()['policies'][0]['gates']
        self.assertFalse(gates['valid']);self.assertFalse(next(g for g in gates['checks'] if g['code']=='human_review_version')['passed'])
    def test_service_owner_transfer_is_team_owner_only(self):
        team,d,r,s,p,body=self.prepared_policy()
        self.a.post('/teams/'+team+'/members',json={'username':'cara','role':'editor'})
        self.assertEqual(self.c.post('/services/'+s['id']+'/owner',json={'owner_user_id':self.cara}).status_code,403)
        self.assertEqual(self.a.post('/services/'+s['id']+'/owner',json={'owner_user_id':self.bob}).status_code,400)
        moved=self.a.post('/services/'+s['id']+'/owner',json={'owner_user_id':self.cara});self.assertEqual(moved.status_code,200)
        self.assertEqual(moved.json()['owner'],self.cara)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.cara})
        gates=self.a.get('/services/'+s['id']).json()['policies'][0]['gates']
        self.assertFalse(next(g for g in gates['checks'] if g['code']=='service_owner_current')['passed'])
    def test_pin_freshness_and_future_expiry(self):
        pins=[{'model_id':self.m['id'],'catalog_version':1,'catalog_sha256':'a'*64}]
        self.assertTrue(registry.check_pins(pins)['valid'])
        with patch.object(registry,'fetched_at','2020-01-01T00:00:00+00:00'):self.assertFalse(registry.check_pins(pins)['valid'])
        self.m['expiration_date']='2020-01-01'
        self.assertIn('provider_expiration_reached',registry.check_pins(pins)['checks'][0]['issues'])
    def test_tokens_are_hashed_scoped_revocable_and_never_signin_credentials(self):
        created=self.a.post('/integrations/tokens',json={'name':'collector','scopes':['observations:write'],'expires_in_days':2}).json();secret=created['token'];ident=created['metadata']['id']
        headers={'Authorization':'Bearer '+secret}
        self.assertEqual(self.g.get('/integration/metrics',headers=headers).status_code,403)
        self.assertEqual(self.g.get('/teams',headers=headers).status_code,401)
        self.assertEqual(self.a.get('/integration/metrics').status_code,401)
        response=self.g.post('/integration/observations',headers=headers,json={'observations':[{'model_id':'real/model','source':'prod','latency_seconds':.3,'external_id':'one'}]})
        self.assertEqual(response.status_code,201,response.text)
        self.assertEqual(len(self.a.get('/monitor/report').json()['observations']),1)
        self.assertEqual(len(self.b.get('/monitor/report').json()['observations']),0)
        duplicate=self.g.post('/integration/observations',headers=headers,json={'observations':[{'model_id':'real/model','source':'prod','latency_seconds':.3,'external_id':'one'}]}).json()
        self.assertTrue(duplicate['results'][0]['duplicate'])
        with ops.connect() as db:
            row=dict(db.execute('SELECT * FROM integration_tokens WHERE id=?',(ident,)).fetchone())
        self.assertNotIn(secret,json.dumps(row));self.assertNotIn('secret_hash',self.a.get('/integrations/tokens').text)
        self.assertEqual(self.b.post('/integrations/tokens/'+ident+'/revoke',json={}).status_code,404)
        self.a.post('/integrations/tokens/'+ident+'/revoke',json={})
        self.assertEqual(self.g.post('/integration/observations',headers=headers,json={'observations':[]}).status_code,401)
    def test_token_team_membership_revocation_and_metrics_format(self):
        team=self.team();self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'editor'})
        created=self.b.post('/integrations/tokens',json={'name':'scrape','team_id':team,'scopes':['metrics:read'],'expires_in_days':1}).json();headers={'Authorization':'Bearer '+created['token']}
        r=self.g.get('/integration/metrics',headers=headers);self.assertEqual(r.status_code,200);self.assertIn('# TYPE constraint_open_alerts gauge',r.text)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob})
        self.assertEqual(self.g.get('/integration/metrics',headers=headers).status_code,401)
    def test_alert_rules_keep_sources_separate_and_ack_scoped(self):
        rule=self.a.post('/monitor/rules',json={'name':'Latency rise','metric':'latency_seconds','direction':'increase_percent','threshold':20,'minimum_samples':4,'window_size':2}).json()['rule']
        for source,value in [('other',100),('one',1),('one',1),('one',2),('one',2)]:
            r=self.a.post('/monitor/observations',json={'model_id':'real/model','source':source,'latency_seconds':value});self.assertEqual(r.status_code,201,r.text)
        alerts=self.a.get('/monitor/alerts').json()['alerts'];self.assertEqual(len(alerts),1)
        self.assertEqual(alerts[0]['details']['change_pct'],100)
        self.assertEqual(alerts[0]['details']['source'],'one')
        self.assertEqual(self.b.post('/monitor/alerts/'+alerts[0]['id']+'/ack',json={'note':'x'}).status_code,404)
        self.a.post('/monitor/alerts/'+alerts[0]['id']+'/ack',json={'note':'Investigated workload shift.'})
        self.assertEqual(self.a.get('/monitor/alerts').json()['alerts'],[])
        self.assertEqual(len(self.a.get('/monitor/alerts?include_acknowledged=true').json()['alerts']),1)
    def test_schedule_disabled_default_leases_and_revoked_creator(self):
        team=self.team();self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'editor'})
        made=self.b.post('/monitor/schedules',json={'name':'Watch metadata','team_id':team,'kind':'catalog_refresh','interval_minutes':60,'payload':{'model_ids':['test/a:free']}})
        self.assertEqual(made.status_code,201,made.text);schedule=made.json();self.assertFalse(schedule['enabled']);self.assertFalse(schedule['runtime_enabled'])
        self.assertIsNone(scheduler.claim())
        self.assertEqual(self.c.post('/monitor/schedules/'+schedule['id']+'/enabled',json={'enabled':True}).status_code,404)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob})
        owner_token=accounts.owner.set(self.alice)
        try:claimed=scheduler.claim(schedule['id'],manual=True)
        finally:accounts.owner.reset(owner_token)
        with patch.object(registry,'get_cached_models',AsyncMock()) as fetch:
            result=asyncio.run(scheduler.execute_claimed(claimed,JobManager()));fetch.assert_not_called()
        self.assertEqual(result['status'],'disabled')
        self.assertEqual(self.a.get('/monitor/schedules?team_id='+team).json()['schedules'][0]['last_status'],'disabled')
    def test_metadata_schedule_is_bounded_and_has_no_user_urls(self):
        r=self.a.post('/monitor/schedules',json={'name':'bad','kind':'catalog_refresh','interval_minutes':60,'payload':{'url':'http://169.254.169.254'}})
        self.assertEqual(r.status_code,422)
        r=self.a.post('/monitor/schedules',json={'name':'good','kind':'catalog_refresh','interval_minutes':60,'payload':{},'enabled':True});self.assertEqual(r.status_code,201)
        owner_token=accounts.owner.set(self.alice)
        try:
            claim=scheduler.claim(r.json()['id'],manual=True)
            with self.assertRaises(ServiceError):scheduler.claim(r.json()['id'],manual=True)
        finally:accounts.owner.reset(owner_token)
        with patch.object(registry,'get_cached_models',AsyncMock(return_value=[self.m])) as fetch:
            result=asyncio.run(scheduler.execute_claimed(claim,JobManager()));fetch.assert_awaited_once()
        self.assertEqual(result['status'],'completed')
        history=self.a.get('/monitor/schedules/'+r.json()['id']+'/runs').json()['runs'];self.assertEqual(history[0]['status'],'completed')
    def test_scheduled_benchmark_binds_dataset_and_ingests_real_result_fields(self):
        dataset=self.a.post('/datasets',json={'name':'Exact math','cases':[{'prompt':'2+2','reference':'4','grading':'exact'}]}).json()
        made=self.a.post('/monitor/schedules',json={'name':'Daily exact check','kind':'benchmark','interval_minutes':1440,'payload':{'dataset_id':dataset['id'],'model_ids':[self.m['id']],'max_tokens':128}})
        self.assertEqual(made.status_code,201,made.text);self.assertEqual(made.json()['dataset_pin']['sha256'],dataset['content_sha256'])
        fake=Mock();fake.busy.return_value=False;fake.run_sync=AsyncMock(return_value={'run_id':'mocked-run','run_status':'completed','created_at':now(),'summary':[{'model':self.m['id'],'mean_quality':100,'eligible_for_ranking':True,'mean_latency':.8,'generation_cost':0}]})
        owner_token=accounts.owner.set(self.alice)
        try:claimed=scheduler.claim(made.json()['id'],manual=True)
        finally:accounts.owner.reset(owner_token)
        with patch.object(registry,'get_cached_models',AsyncMock(return_value=[self.m])):
            result=asyncio.run(scheduler.execute_claimed(claimed,fake))
        self.assertEqual(result['status'],'completed');fake.run_sync.assert_awaited_once()
        obs=self.a.get('/monitor/report').json()['observations'];self.assertEqual(len(obs),1)
        self.assertEqual(obs[0]['quality'],100);self.assertEqual(obs[0]['latency_seconds'],.8)
        self.assertIn(dataset['content_sha256'],obs[0]['quality_scale'])
        self.assertEqual(self.b.get('/monitor/report').json()['observations'],[])
    def test_team_owner_cannot_run_another_members_private_key_schedule(self):
        team=self.team();self.a.post('/teams/'+team+'/members',json={'username':'bob','role':'editor'})
        data=self.b.post('/datasets',json={'name':'Private exact cases','cases':[{'prompt':'2+2','reference':'4','grading':'exact'}]}).json()
        made=self.b.post('/monitor/schedules',json={'name':'Member benchmark','team_id':team,'kind':'benchmark','interval_minutes':1440,'payload':{'dataset_id':data['id'],'model_ids':[self.m['id']]}}).json()
        self.assertEqual(self.a.post('/monitor/schedules/'+made['id']+'/enabled',json={'enabled':True}).status_code,403)
        self.assertEqual(self.a.post('/monitor/schedules/'+made['id']+'/run',json={}).status_code,403)
        self.assertEqual(self.a.post('/monitor/schedules/'+made['id']+'/enabled',json={'enabled':False}).status_code,200)
    def test_expired_schedule_lease_marks_unknown_previous_execution(self):
        made=self.a.post('/monitor/schedules',json={'name':'Lease check','kind':'catalog_refresh','interval_minutes':15,'payload':{}}).json()
        token=accounts.owner.set(self.alice)
        try:
            old=scheduler.claim(made['id'],manual=True)
            with ops.connect() as db:db.execute('UPDATE monitor_schedules SET lease_until=? WHERE id=?',('2000-01-01T00:00:00+00:00',made['id']))
            new=scheduler.claim(made['id'],manual=True)
            history=scheduler.history(made['id'])
            stale=next(r for r in history if r['id']==old['last_run_id'])
            self.assertEqual(stale['status'],'interrupted');self.assertIn('unknown',stale['result']['error'])
            scheduler.finish(new,'completed',{})
        finally:accounts.owner.reset(token)
    def test_guest_can_read_freshness_but_not_operations_or_tokens(self):
        self.assertEqual(self.g.get('/models/freshness').status_code,200)
        for route in ['/services','/monitor/rules','/monitor/alerts','/monitor/schedules','/integrations/tokens']:
            self.assertEqual(self.g.get(route).status_code,401)
        self.assertEqual(self.g.post('/models/refresh').status_code,401)
        self.assertEqual(self.g.post('/measurements/latency',json={}).status_code,401)
    def test_decision_payload_limit_matches_large_portable_snapshots(self):
        accepted=self.a.post('/decisions',json={'title':'Large reproducibility record','snapshot':{'models':[],'notes':'x'*5_900_000}})
        self.assertEqual(accepted.status_code,201)
        rejected=self.a.post('/decisions',json={'title':'Too large','snapshot':{'notes':'x'*6_000_000}})
        self.assertEqual(rejected.status_code,413)
        self.assertIn('6 MB',rejected.json()['detail']['message'])
        over_request=self.a.post('/decisions',content=b'{}',headers={'Content-Type':'application/json','Content-Length':'6500001'})
        self.assertEqual(over_request.status_code,413)
    def test_nested_engine_and_new_ui_modules_are_public_but_backend_is_not(self):
        for path in ['engine/client.js','engine/worker.js','engine/v12/index.js','assets/operations-ui.js']:
            self.assertTrue(main.allowed_asset(path),path)
        for path in ['backend/operations_store.py','backend/.env','engine/../backend/registry.py']:
            self.assertFalse(main.allowed_asset(path),path)


if __name__=='__main__':unittest.main()

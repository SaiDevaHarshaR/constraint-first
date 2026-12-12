"""V14 organizational workflows with fixture evidence and no provider calls."""
import copy
import json
import sqlite3
import time
import unittest
from datetime import datetime,timezone,timedelta
from unittest.mock import patch
import accounts
import governance
import operations_store as ops
import review_store as store
import monitor_store
import scheduler
import jobs
import release_security
from errors import ServiceError
from provenance import content_hash,now
import test_operations as basefixture
from policy_runtime import validate_document,select_route,execute,PolicyUnavailable,RetryableModelFailure


class GovernanceTests(unittest.TestCase):
    setUp=basefixture.OperationsTests.setUp
    tearDown=basefixture.OperationsTests.tearDown
    setUp_base=basefixture.OperationsTests.setUp_base
    tearDown_base=basefixture.OperationsTests.tearDown_base
    register=basefixture.OperationsTests.register
    team=basefixture.OperationsTests.team

    def fixture(self,n=20,governance_options=None,origin='live_benchmark',score=100,measured_at=None):
        team=self.team()
        for name in ('bob','cara'):
            self.assertEqual(self.a.post('/teams/'+team+'/members',json={'username':name,'role':'reviewer'}).status_code,200)
        decision=self.a.post('/decisions',json={'title':'Measured service','service':'support','team_id':team,'snapshot':{'models':[self.m]}}).json()
        cases=[{'case_index':i,'prompt':'Fixture '+str(i),'reference':'yes','grading':'exact','results':[
            {'requested_model':self.m['id'],'model':self.m['id'],'success':True,'answer':'yes' if score==100 else 'no','evaluation_status':'completed',
             'quality_score':score,'exact_correct':score==100,'latency_seconds':1.0+i/10000}]} for i in range(n)]
        body={'run_status':'completed','cases':cases,'created_at':measured_at or now(),'dataset_id':'test-set','dataset_version':1,'dataset_sha256':'f'*64,'model_catalog_evidence':[self.m]}
        actor=accounts.owner.set(self.alice)
        try:run=store.save_run(body,team,origin)
        finally:accounts.owner.reset(actor)
        req={'name':'Support production','team_id':team}
        if governance_options is not None:req['governance']={**governance.Governance().model_dump(),**governance_options}
        r=self.a.post('/services',json=req);self.assertEqual(r.status_code,201,r.text);service=r.json()
        payload={'decision_id':decision['id'],'run_id':run['id'],'model_pins':[{'model_id':self.m['id'],'catalog_version':1,'catalog_sha256':'a'*64}],
                 'policy':{'mode':'single','routes':[{'model_id':self.m['id'],'traffic_share':1}]}}
        r=self.a.post('/services/'+service['id']+'/policies',json=payload);self.assertEqual(r.status_code,201,r.text)
        policy=r.json()['policies'][0]
        return team,decision,run,service,policy,payload

    def vote(self,client,decision,service,policy,status='approved'):
        a=client.post('/decisions/'+decision['id']+'/approvals',json={'status':status,'note':'Independent exact evidence review.'});self.assertEqual(a.status_code,201,a.text)
        b=client.post('/services/'+service['id']+'/policies/'+policy['id']+'/review',json={'status':status,'note':'Independent exact policy review.'});self.assertEqual(b.status_code,200,b.text)

    def gates(self,service):return self.a.get('/services/'+service['id']).json()['policies'][0]['gates']

    def test_default_two_current_independent_people_not_duplicate_clicks(self):
        team,d,r,s,p,body=self.fixture()
        self.assertEqual(s['governance']['requirements']['decision_approvals'],2)
        self.assertFalse(s['governance']['legacy_compatibility'])
        path='/services/'+s['id']+'/policies/'+p['id']+'/activate'
        self.vote(self.b,d,s,p);self.vote(self.b,d,s,p)
        self.assertEqual(self.gates(s)['decision_quorum']['approved_count'],1)
        self.assertEqual(self.a.post(path,json={}).status_code,409)
        self.vote(self.c,d,s,p)
        passed=self.a.post(path,json={});self.assertEqual(passed.status_code,200,passed.text)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob})
        self.assertFalse(self.gates(s)['valid'])
        self.assertEqual(self.gates(s)['decision_quorum']['approved_count'],1)

    def test_active_objection_vetoes_other_approvals_until_that_person_revises(self):
        team,d,r,s,p,body=self.fixture(governance_options={'decision_approvals':1,'policy_approvals':1})
        self.vote(self.b,d,s,p);self.vote(self.c,d,s,p,'needs_changes')
        self.assertFalse(self.gates(s)['valid']);self.assertEqual(len(self.gates(s)['policy_quorum']['objections']),1)
        self.vote(self.c,d,s,p)
        self.assertTrue(self.gates(s)['valid'])

    def test_quality_origin_sample_size_interval_and_age_are_recomputed(self):
        team,d,r,s,p,body=self.fixture(n=1,origin='imported',measured_at='2020-01-01T00:00:00+00:00')
        self.vote(self.b,d,s,p);self.vote(self.c,d,s,p)
        checks={c['code']:c['passed'] for c in self.gates(s)['checks']}
        for code in ('evidence_run_origin','evidence_run_age','evidence_sample_count','evidence_quality_interval','evidence_quality_floor'):
            self.assertFalse(checks[code],code)
        observed=self.gates(s)['evidence_assessment']['models'][0]
        self.assertEqual(observed['n'],1);self.assertLess(observed['quality_interval']['low'],25)

    def test_client_cannot_forge_a_live_run_or_readiness_flag(self):
        result={'cases':[{'results':[{'requested_model':'test/a:free','success':True,'quality_score':100,'evaluation_status':'completed'}]}],
                'evidenceReadiness':{'ready':True},'statistics':{'models':[{'n':999999}]}}
        self.assertEqual(self.a.post('/runs',json={'result':result,'source':'live_benchmark'}).status_code,422)
        team,d,r,s,p,body=self.fixture(origin='imported')
        observed=self.gates(s)['evidence_assessment'];self.assertFalse(observed['valid'])
        self.assertEqual(observed['models'][0]['n'],20)

    def test_governance_changes_are_immutable_and_invalidate_old_policy(self):
        team,d,r,s,p,body=self.fixture();self.vote(self.b,d,s,p);self.vote(self.c,d,s,p)
        self.assertTrue(self.gates(s)['valid'])
        revision={**s['governance']['requirements'],'minimum_cases':30}
        self.assertEqual(self.b.post('/services/'+s['id']+'/governance',json={'requirements':revision,'note':'Reviewer cannot change owner policy.'}).status_code,403)
        changed=self.a.post('/services/'+s['id']+'/governance',json={'requirements':revision,'note':'Larger evidence set required.'})
        self.assertEqual(changed.status_code,201,changed.text)
        self.assertEqual(len(changed.json()['governance_history']),2)
        self.assertFalse(next(c for c in self.gates(s)['checks'] if c['code']=='governance_version')['passed'])
        with self.assertRaises(sqlite3.IntegrityError):
            with ops.connect() as db:db.execute('UPDATE service_governance SET body=? WHERE id=?',('{}',s['governance']['id']))

    def test_p95_requires_real_response_samples_not_static_claim(self):
        team,d,r,s,p,body=self.fixture(n=20,governance_options={'max_p95_latency_seconds':2})
        self.vote(self.b,d,s,p);self.vote(self.c,d,s,p)
        assessment=self.gates(s)['evidence_assessment']
        self.assertFalse(next(c for c in assessment['checks'] if c['code']=='evidence_latency_samples')['passed'])
        self.assertAlmostEqual(assessment['models'][0]['p95_latency_seconds'],1.0018)
        self.assertFalse(assessment['valid'])

    def test_tamper_evident_export_and_external_checkpoint(self):
        team,d,r,s,p,body=self.fixture()
        exported=self.a.get('/audit/export?team_id='+team).json();checkpoint=exported['checkpoint']
        self.assertTrue(exported['integrity']['valid']);self.assertGreater(checkpoint['event_count'],0)
        checked=self.a.get('/audit/verify',params={'team_id':team,'checkpoint_sha256':checkpoint['head_sha256'],'checkpoint_count':checkpoint['event_count']})
        self.assertTrue(checked.json()['valid'])
        self.assertEqual(self.g.get('/audit/export?team_id='+team).status_code,401)
        other=self.team();self.assertEqual(self.b.get('/audit/export?team_id='+other).status_code,404)
        with self.assertRaises(sqlite3.IntegrityError):
            with store.connect() as db:db.execute('UPDATE audit SET detail=? WHERE scope=?',('{}','team:'+team))
        # Simulate a privileged administrator bypassing the append-only trigger.
        with store.connect() as db:
            db.execute('DROP TRIGGER immutable_audit_update')
            db.execute('UPDATE audit SET detail=? WHERE id=(SELECT MIN(id) FROM audit WHERE scope=?)',('{"tampered":true}','team:'+team))
        integrity=self.a.get('/audit/verify?team_id='+team).json()
        self.assertFalse(integrity['valid']);self.assertIn('content_changed',{i['code'] for i in integrity['issues']})
        self.assertFalse(next(c for c in self.gates(s)['checks'] if c['code']=='audit_integrity')['passed'])

    def test_import_timestamp_is_not_a_measurement_and_exact_scores_are_regraded(self):
        team,d,r,s,p,body=self.fixture(origin='imported',governance_options={'allow_imported_runs':True})
        self.vote(self.b,d,s,p);self.vote(self.c,d,s,p)
        self.assertFalse(next(c for c in self.gates(s)['checks'] if c['code']=='evidence_run_age')['passed'])
        result=copy.deepcopy(r['result']);result['measurement_observed_at']=now()
        for case in result['cases']:
            case['results'][0]['answer']='wrong answer'
            case['results'][0]['quality_score']=100
            case['results'][0]['exact_correct']=True
        imported=self.a.post('/runs',json={'result':result,'team_id':team}).json()
        new=self.a.post('/services/'+s['id']+'/policies',json={**body,'run_id':imported['id']}).json()['policies'][0]
        observed=new['gates']['evidence_assessment']['models'][0]
        self.assertEqual(observed['mean_quality'],0)
        self.assertLess(observed['quality_interval']['high'],20)

    def test_duplicate_prompts_cannot_inflate_quality_sample_size(self):
        team,d,r,s,p,body=self.fixture()
        result=copy.deepcopy(r['result']);result['cases']=[copy.deepcopy(result['cases'][0]) for _ in range(20)]
        result['measurement_observed_at']=now()
        token=accounts.owner.set(self.alice)
        try:saved=store.save_run(result,team,'live_benchmark')
        finally:accounts.owner.reset(token)
        created=self.a.post('/services/'+s['id']+'/policies',json={**body,'run_id':saved['id']}).json()['policies'][0]
        row=created['gates']['evidence_assessment']['models'][0]
        self.assertEqual(row['n'],1);self.assertEqual(row['duplicate_quality_cases'],19)
        self.assertFalse(next(c for c in created['gates']['checks'] if c['code']=='evidence_sample_count')['passed'])

    def test_status_is_scoped_and_never_claims_config_equals_certification(self):
        team,d,r,s,p,body=self.fixture()
        self.assertEqual(self.g.get('/operations/status').status_code,401)
        report=self.a.get('/operations/status?team_id='+team).json()
        self.assertEqual(report['version'],'15.0');self.assertFalse(report['production_certified'])
        self.assertEqual(report['counts']['services'],1)
        self.assertFalse(next(c for c in report['checks'] if c['code']=='storage')['durability_verified'])
        self.assertEqual(self.a.get('/operations/status').json()['counts']['services'],0)

    def test_spend_sums_events_and_preserves_unknown_charges_and_idempotency(self):
        r=self.a.post('/monitor/rules',json={'name':'Monthly observed spend','metric':'cumulative_cost_usd','direction':'above','threshold':10,'period':'calendar_month'})
        self.assertEqual(r.status_code,201,r.text)
        for ident,cost in [('one',6),('two',5),('two',5)]:
            self.assertEqual(self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','cost_usd':cost,'external_id':ident}).status_code,201)
        self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','latency_seconds':2})
        self.b.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','cost_usd':500})
        state=self.a.get('/monitor/status').json()['states'][0]
        self.assertEqual(state['details']['observed_spend_usd'],11)
        self.assertEqual(state['details']['known_cost_observations'],2)
        self.assertEqual(state['details']['unknown_cost_observations'],1)
        self.assertEqual(state['details']['coverage'],'partial')
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']),1)
        self.assertEqual(self.b.get('/monitor/alerts').json()['alerts'],[])

    def test_threshold_episodes_do_not_spam_and_recovery_is_audited(self):
        self.a.post('/monitor/rules',json={'name':'Slow responses','metric':'latency_seconds','direction':'above','threshold':2,'minimum_samples':4,'window_size':2})
        for value in [1,1,4,4,4,4]:self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','latency_seconds':value})
        first=self.a.get('/monitor/alerts').json()['alerts'];self.assertEqual(len(first),1)
        for value in [1,1]:self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','latency_seconds':value})
        self.assertEqual(self.a.get('/monitor/alerts').json()['alerts'],[])
        history=self.a.get('/monitor/alerts?include_resolved=true').json()['alerts']
        self.assertEqual(history[0]['state'],'recovered');self.assertIsNotNone(history[0]['resolution'])
        for value in [4,4]:self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','latency_seconds':value})
        self.assertEqual(len(self.a.get('/monitor/alerts?include_resolved=true').json()['alerts']),2)

    def test_rolling_spend_recovery_is_evaluated_by_enabled_worker_tick(self):
        self.a.post('/monitor/rules',json={'name':'Daily spend','metric':'cumulative_cost_usd','direction':'above','threshold':10,'period':'rolling_24h'})
        self.a.post('/monitor/observations',json={'model_id':'prod/a','source':'prod','cost_usd':20,'observed_at':(datetime.now(timezone.utc)-timedelta(hours=23)).isoformat()})
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']),1)
        future=datetime.now(timezone.utc)+timedelta(hours=2)
        class Clock:
            @classmethod
            def now(cls,tz=None):return future
        with patch.object(monitor_store,'datetime',Clock):monitor_store.tick_all_scopes()
        # No observed calls in the new window means unknown, not a certified zero.
        state=self.a.get('/monitor/status').json()['states'][0]
        self.assertEqual(state['status'],'insufficient_data');self.assertTrue(state['active'])

    def test_operator_caps_allow_explicit_larger_plan_but_preflight_stops_overquota(self):
        cases=[{'prompt':'Question '+str(i),'reference':'yes','grading':'exact'} for i in range(20)]
        saved=self.a.post('/datasets',json={'name':'Twenty independent fixture tasks','cases':cases}).json()
        payload={'dataset_id':saved['id'],'model_ids':['test/a:free','test/b:free'],'max_tokens':128}
        token=accounts.owner.set(self.alice)
        try:
            with self.assertRaises(ServiceError) as error:jobs.prepare('benchmark',payload,require_key=False)
            self.assertEqual(error.exception.code,'benchmark_too_large')
            with patch.dict('os.environ',{'ACCOUNT_DAILY_CALL_LIMIT':'40','BENCHMARK_CALL_LIMIT':'40','DAILY_CALL_LIMIT':'40'}),patch.object(jobs,'ensure_ready'):
                self.assertEqual(jobs.prepare('benchmark',payload)[2],40)
                self.assertEqual(self.a.get('/health').json()['execution_limits']['benchmark_max_calls'],40)
                release_security.reserve_call()
                before=release_security.quota_status()
                with self.assertRaises(ServiceError) as error:jobs.prepare('benchmark',payload)
                self.assertEqual(error.exception.code,'run_quota_insufficient')
                self.assertEqual(release_security.quota_status()['account_calls_used'],before['account_calls_used'])
                self.assertEqual(before['remaining_calls'],39)
                self.assertEqual(jobs.prepare('benchmark',payload,require_key=False)[2],40)
            with patch.dict('os.environ',{'ACCOUNT_DAILY_CALL_LIMIT':'10000'}):
                with self.assertRaises(ServiceError):accounts.call_cap(self.alice)
        finally:accounts.owner.reset(token)

    def test_existing_v13_service_migrates_with_visible_legacy_requirements(self):
        team=self.team()
        with ops.connect() as db:
            db.execute('INSERT INTO services VALUES(?,?,?,?,?,?,NULL)',('legacy-fixture',team,self.alice,'Existing V13 service',self.alice,now()))
        migrated=self.a.get('/services/legacy-fixture').json()
        self.assertTrue(migrated['governance']['legacy_compatibility'])
        self.assertEqual(migrated['governance']['requirements']['policy_approvals'],1)
        self.assertEqual(len(migrated['governance_history']),1)

    def test_expired_schedule_lease_recovers_and_retains_interruption(self):
        made=self.a.post('/monitor/schedules',json={'name':'Metadata','kind':'catalog_refresh','interval_minutes':60,'payload':{},'enabled':True}).json()
        token=accounts.owner.set(self.alice)
        try:
            first=scheduler.claim(made['id'],manual=True)
            with ops.connect() as db:db.execute('UPDATE monitor_schedules SET lease_until=? WHERE id=?',('2020-01-01T00:00:00+00:00',made['id']))
            second=scheduler.claim(made['id'],manual=True)
            self.assertNotEqual(first['lease_id'],second['lease_id'])
            with ops.connect() as db:self.assertEqual(db.execute('SELECT status FROM schedule_runs WHERE id=?',(first['last_run_id'],)).fetchone()[0],'interrupted')
            scheduler.finish(first,'completed',{'stale':True})
            with ops.connect() as db:self.assertEqual(db.execute('SELECT lease_id FROM monitor_schedules WHERE id=?',(made['id'],)).fetchone()[0],second['lease_id'])
        finally:accounts.owner.reset(token)


class PolicyRuntimeTests(unittest.TestCase):
    def document(self):
        stamp=datetime.now(timezone.utc);config={'policy':{'routes':[{'model_id':'a','traffic_share':.7},{'model_id':'b','traffic_share':.3}],'fallback_model_id':'c'},'model_pins':[{'model_id':m} for m in ('a','b','c')]}
        return {'issued_at':(stamp-timedelta(seconds=1)).isoformat(),'expires_at':(stamp+timedelta(seconds=59)).isoformat(),
                'policies':[{'id':'p','service_id':'svc','configuration':config,'content_sha256':content_hash(config),'gates':{'valid':True}}]}
    def test_distribution_is_deterministic_and_within_declared_routes(self):
        d=self.document();rows=[select_route(d,'svc',str(i))['primary_model_id'] for i in range(1000)]
        self.assertEqual(rows,[select_route(d,'svc',str(i))['primary_model_id'] for i in range(1000)])
        self.assertTrue(650<rows.count('a')<750)
    def test_expired_invalid_or_tampered_policy_never_selects(self):
        for kind in ('expired','invalid','tampered'):
            d=self.document()
            if kind=='expired':d['expires_at']='2000-01-01T00:00:00+00:00'
            elif kind=='invalid':d['policies'][0]['gates']['valid']=False
            else:d['policies'][0]['configuration']['policy']['routes'][0]['model_id']='unapproved'
            with self.assertRaises(PolicyUnavailable):select_route(d,'svc','request')
    def test_only_explicit_retryable_failure_uses_one_pinned_fallback(self):
        d=self.document();calls=[]
        def call(mid):
            calls.append(mid)
            if mid!='c':raise RetryableModelFailure('fixture')
            return {'answer':'fixture'}
        out=execute(d,'svc','request',call)
        self.assertTrue(out['fallback_used']);self.assertEqual(len(calls),2);self.assertEqual(calls[-1],'c')
        calls=[]
        def denied(mid):calls.append(mid);raise PermissionError('Do not retry access denial')
        with self.assertRaises(PermissionError):execute(d,'svc','request',denied)
        self.assertEqual(len(calls),1)

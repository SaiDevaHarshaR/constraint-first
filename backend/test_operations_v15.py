"""V15 operational full-flow tests; all provider/collector traffic is mocked."""
import asyncio
import copy
import json
import sqlite3
import uuid
import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, AsyncMock

import httpx
import accounts
import registry
import scheduler
import endpoint_evidence
import operations_store as ops
import monitor_store
import test_operations as base
import test_governance_v14 as governance_fixtures
from policy_runtime import execute,PolicyUnavailable
from errors import ServiceError
from jobs import JobManager
from provenance import now
from integration_adapter import request_with_retry


class OperationsV15Tests(unittest.TestCase):
    setUp = base.OperationsTests.setUp
    tearDown = base.OperationsTests.tearDown
    setUp_base = base.OperationsTests.setUp_base
    tearDown_base = base.OperationsTests.tearDown_base
    register = base.OperationsTests.register
    team = base.OperationsTests.team

    def token(self, team=None, scopes=None):
        response = self.a.post('/integrations/tokens', json={'name': 'Production collector', 'team_id': team,
                 'scopes': scopes or ['observations:write', 'metrics:read'], 'expires_in_days': 2})
        self.assertEqual(response.status_code, 201, response.text)
        value = response.json()
        return value['metadata']['id'], {'Authorization': 'Bearer ' + value['token']}

    def ingest(self, headers, rows, code=201):
        response = self.g.post('/integration/observations', headers=headers, json={'observations': rows})
        self.assertEqual(response.status_code, code, response.text)
        return response.json()

    def observed(self, n, value, metric='latency_seconds', start=60, source='service-v1', team=None):
        result = []
        for i in range(n):
            row = {'model_id': 'real/model', 'source': source, metric: float(value),
                   'observed_at': (datetime.now(timezone.utc) - timedelta(seconds=start-i)).isoformat(), 'team_id': team}
            if metric == 'quality': row['quality_scale'] = 'support-set-v1'
            response = self.a.post('/monitor/observations', json=row)
            self.assertEqual(response.status_code, 201, response.text)
            result.append(response.json()['id'])
        return result

    def baseline(self, metric='latency_seconds', team=None):
        response = self.a.post('/monitor/baselines', json={'name': 'Known workload reference', 'team_id': team,
            'model_id': 'real/model', 'source': 'service-v1', 'metric': metric,
            'quality_scale': 'support-set-v1' if metric == 'quality' else None, 'sample_size': 4})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def fixed_rule(self, baseline, team=None, **kw):
        evidence = baseline['evidence']
        payload = {'name': 'Regression against captured measurements', 'team_id': team,
            'metric': evidence['metric'], 'quality_scale': evidence['quality_scale'],
            'direction': 'decrease_points' if evidence['metric'] == 'quality' else 'increase_percent',
            'threshold': 5 if evidence['metric'] == 'quality' else 20,
            'minimum_samples': 4, 'window_size': 4, 'baseline_id': baseline['id'], **kw}
        response = self.a.post('/monitor/rules', json=payload)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()['rule']

    def test_batch_commit_idempotent_reorder_and_conflict_rolls_back_every_row(self):
        _, headers = self.token()
        stamp = now()
        rows = [{'model_id': 'real/model', 'source': 'prod', 'cost_usd': float(i+1),
                 'external_id': str(i), 'observed_at': stamp} for i in range(2)]
        first = self.ingest(headers, rows)
        repeat = self.ingest(headers, list(reversed(rows)))
        self.assertEqual(first['created'], 2)
        self.assertEqual(repeat['duplicates'], 2)
        self.assertEqual(first['batch_sha256'], repeat['batch_sha256'])
        bad = [{'model_id': 'real/model', 'source': 'prod', 'cost_usd': 10.0, 'external_id': 'new'},
               {**rows[0], 'cost_usd': 999.0}]
        self.ingest(headers, bad, 409)
        self.assertEqual(len(self.a.get('/monitor/report').json()['observations']), 2)
        self.assertEqual(len(self.a.get('/integrations/receipts').json()['receipts']), 2)
        self.assertTrue(self.a.get('/audit/verify').json()['valid'])

    def test_storage_failure_rolls_back_observations_receipt_and_audit(self):
        _, headers = self.token()
        with ops.connect() as db:
            db.execute("CREATE TRIGGER fail_receipt BEFORE INSERT ON integration_receipts BEGIN SELECT RAISE(ABORT, 'fixture storage failure'); END")
        self.ingest(headers, [{'model_id': 'real/model', 'source': 'prod', 'cost_usd': 1.0, 'external_id': 'one'}], 503)
        self.assertEqual(self.a.get('/monitor/report').json()['observations'], [])
        self.assertEqual(self.a.get('/integrations/receipts').json()['receipts'], [])

    def test_post_commit_rule_error_is_explicit_and_retry_does_not_duplicate_cost(self):
        _, headers = self.token()
        row = {'model_id': 'real/model', 'source': 'prod', 'cost_usd': 3.0, 'external_id': 'event'}
        with patch.object(monitor_store, 'evaluate_rules', side_effect=sqlite3.OperationalError('fixture')):
            saved = self.ingest(headers, [row])
        self.assertIn('monitoring_warning', saved)
        retry = self.ingest(headers, [row])
        self.assertEqual(retry['created'], 0)
        self.assertEqual(len(self.a.get('/monitor/report').json()['observations']), 1)
        self.assertEqual(self.a.post('/monitor/evaluate', json={}).status_code, 200)

    def test_receipts_and_baselines_are_team_scoped_and_immutable(self):
        team = self.team()
        _, headers = self.token(team)
        saved = self.ingest(headers, [{'model_id': 'real/model', 'source': 'prod', 'cost_usd': 1.0, 'external_id': 'one'}])
        self.assertEqual(self.b.get('/integrations/receipts?team_id='+team).status_code, 404)
        self.assertEqual(self.g.get('/integrations/receipts').status_code, 401)
        self.assertEqual(self.a.get('/integrations/receipts').json()['receipts'], [])
        self.observed(4, 1, team=team)
        reference = self.baseline(team=team)
        self.assertEqual(self.b.get('/monitor/baselines?team_id='+team).status_code, 404)
        self.a.post('/teams/'+team+'/members', json={'username': 'bob', 'role': 'reviewer'})
        self.assertEqual(self.b.post('/monitor/baselines', json={'name': 'not writer', 'team_id': team,
            'model_id': 'real/model', 'source': 'service-v1', 'metric': 'latency_seconds', 'sample_size': 4}).status_code, 403)
        self.assertEqual(self.b.post('/monitor/evaluate?team_id='+team, json={}).status_code, 403)
        with self.assertRaises(sqlite3.IntegrityError):
            with ops.connect() as db: db.execute('DELETE FROM integration_receipts WHERE id=?', (saved['receipt_id'],))
        with self.assertRaises(sqlite3.IntegrityError):
            with ops.connect() as db: db.execute('UPDATE monitor_baselines SET body=? WHERE id=?', ('{}', reference['id']))

    def test_fixed_quality_reference_uses_later_exact_series_then_recovers(self):
        ids = self.observed(4, 95, 'quality')
        reference = self.baseline('quality')
        self.assertEqual(reference['evidence']['n'], 4)
        rule = self.fixed_rule(reference)
        self.assertEqual(rule['source'], 'service-v1')
        self.assertEqual(self.a.get('/monitor/status').json()['summary']['insufficient_groups'], 1)
        self.observed(4, 0, 'quality', start=40, source='another-workload')
        self.assertEqual(self.a.get('/monitor/alerts').json()['alerts'], [])
        self.observed(4, 80, 'quality', start=30)
        alerts = self.a.get('/monitor/alerts').json()['alerts']
        self.assertEqual(len(alerts), 1)
        detail = alerts[0]['details']
        self.assertEqual(detail['baseline'], 95)
        self.assertEqual(detail['recent'], 80)
        self.assertTrue(set(ids).isdisjoint(detail['observation_ids']))
        self.observed(4, 95, 'quality', start=10)
        self.assertEqual(self.a.get('/monitor/alerts').json()['alerts'], [])
        history = self.a.get('/monitor/alerts?include_resolved=true').json()['alerts']
        self.assertEqual(history[0]['state'], 'recovered')

    def test_stale_measurements_do_not_claim_recovery(self):
        self.observed(4, 1)
        ref = self.baseline()
        self.fixed_rule(ref, max_observation_age_minutes=1)
        self.observed(4, 3, start=10)
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']), 1)
        with patch.object(monitor_store, 'datetime', wraps=datetime) as clock:
            clock.now.return_value = datetime.now(timezone.utc) + timedelta(hours=2)
            self.a.post('/monitor/evaluate', json={})
        state = self.a.get('/monitor/status').json()['states'][0]
        self.assertEqual(state['status'], 'stale_data')
        self.assertTrue(state['active'])
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']), 1)

    def test_baseline_mismatch_and_cross_scope_cannot_be_used(self):
        self.observed(4, 1)
        ref = self.baseline()
        payload = {'name': 'Bad binding', 'metric': 'latency_seconds', 'direction': 'above', 'threshold': 2,
                   'minimum_samples': 4, 'window_size': 4, 'baseline_id': ref['id']}
        self.assertEqual(self.b.post('/monitor/rules', json=payload).status_code, 404)
        self.assertEqual(self.a.post('/monitor/rules', json={**payload, 'source': 'different'}).status_code, 409)
        self.assertEqual(self.a.post('/monitor/rules', json={**payload, 'team_id': self.team()}).status_code, 409)
        self.assertEqual(self.a.post('/monitor/rules', json={**payload, 'window_size': 2}).status_code, 422)

    def test_prometheus_excludes_recovered_alerts_and_sums_actual_monthly_spend(self):
        token_id, headers = self.token()
        self.a.post('/monitor/rules', json={'name': 'Latency spike', 'metric': 'latency_seconds',
                    'direction': 'above', 'threshold': 2, 'minimum_samples': 4, 'window_size': 2})
        for i, value in enumerate([1, 1, 3, 3, 1, 1]):
            self.ingest(headers, [{'model_id': 'real/model', 'source': 'prod', 'latency_seconds': float(value),
                                  'cost_usd': 2.0 if i == 0 else None, 'external_id': str(i)}])
        output = self.g.get('/integration/metrics', headers=headers).text
        self.assertIn('constraint_open_alerts 0\n', output)
        self.assertIn('constraint_active_alerts 0\n', output)
        self.assertIn('constraint_monthly_known_cost_usd 2.0\n', output)
        self.assertIn('constraint_monthly_unknown_cost_observations 5\n', output)
        self.assertIn('constraint_ingestion_receipts 6\n', output)

    def test_busy_other_series_cannot_hide_older_quiet_model_regression(self):
        self.observed(2, 1, start=80)
        self.observed(2, 3, start=70)
        with ops.connect() as db:
            stamp=now()
            db.executemany('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?)',[
                (uuid.uuid4().hex,self.alice,None,'other/busy','different-source',stamp,None,None,1.0,None,None)
                for _ in range(5001)])
        response=self.a.post('/monitor/rules',json={'name':'All response times','metric':'latency_seconds',
            'direction':'above','threshold':2,'minimum_samples':4,'window_size':2})
        self.assertEqual(response.status_code,201,response.text)
        alerts=self.a.get('/monitor/alerts').json()['alerts']
        self.assertEqual(len(alerts),1)
        self.assertEqual(alerts[0]['model_id'],'real/model')

    def test_reference_insufficient_samples_and_zero_percent_are_explicit(self):
        self.observed(3,0,'cost_usd')
        response=self.a.post('/monitor/baselines',json={'name':'Too short','model_id':'real/model','source':'service-v1',
            'metric':'cost_usd','sample_size':4})
        self.assertEqual(response.status_code,409)
        self.observed(1,0,'cost_usd',start=50)
        reference=self.baseline('cost_usd')
        self.fixed_rule(reference)
        self.observed(4,1,'cost_usd',start=20)
        state=self.a.get('/monitor/status').json()['states'][0]
        self.assertEqual(state['status'],'insufficient_data')
        self.assertIn('undefined',state['details']['calculation_issue'])

    def otlp(self, cost=2.5, status=1):
        end = int((datetime.now(timezone.utc)-timedelta(seconds=2)).timestamp()*1_000_000_000)
        return {'resourceSpans': [{'resource': {'attributes': [
            {'key': 'service.name', 'value': {'stringValue': 'support-v1'}},
            {'key': 'secret.key', 'value': {'stringValue': 'DO-NOT-STORE-RESOURCE'}}]},
            'scopeSpans': [{'spans': [{'traceId': 'a'*32, 'spanId': 'b'*16, 'name': 'DO-NOT-STORE-NAME',
                'startTimeUnixNano': str(end-1_250_000_000), 'endTimeUnixNano': str(end), 'status': {'code': status},
                'attributes': [{'key': 'gen_ai.response.model', 'value': {'stringValue': 'real/model'}},
                    {'key': 'constraint.cost.usd', 'value': {'doubleValue': cost}},
                    {'key': 'gen_ai.input.messages', 'value': {'stringValue': 'DO-NOT-STORE-PROMPT'}},
                    {'key': 'constraint.quality.score', 'value': {'doubleValue': 95.0}},
                    {'key': 'constraint.quality.scale', 'value': {'stringValue': 'support-set-v1'}}],
                'events': [{'name': 'DO-NOT-STORE-ANSWER'}]}]}]}]}

    def test_otlp_numeric_mapping_no_sensitive_attributes_and_stable_duplicate(self):
        _, headers = self.token()
        payload = self.otlp()
        r = self.g.post('/integration/otlp/v1/traces', headers=headers, json=payload)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {})
        self.assertEqual(r.headers['x-constraint-created'], '1')
        replay = copy.deepcopy(payload)
        replay['resourceSpans'][0]['scopeSpans'][0]['spans'][0]['name'] = 'Different ignored name'
        r = self.g.post('/integration/otlp/v1/traces', headers=headers, json=replay)
        self.assertEqual(r.headers['x-constraint-duplicates'], '1')
        row = self.a.get('/monitor/report').json()['observations'][0]
        self.assertEqual(row['latency_seconds'], 1.25)
        self.assertEqual(row['cost_usd'], 2.5)
        self.assertEqual(row['quality'], 95)
        with ops.connect() as db: dump = '\n'.join(db.iterdump())
        self.assertNotIn('DO-NOT-STORE', dump)
        self.assertEqual(self.a.get('/integrations/receipts').json()['receipts'][0]['receipt']['format'], 'otlp_json_traces')

    def test_otlp_invalid_second_span_is_atomic_and_failed_latency_not_rankable(self):
        _, headers = self.token()
        payload = self.otlp()
        spans = payload['resourceSpans'][0]['scopeSpans'][0]['spans']
        spans.append({**spans[0], 'spanId': 'bad'})
        response = self.g.post('/integration/otlp/v1/traces', headers=headers, json=payload)
        self.assertEqual(response.status_code, 400, response.text)
        self.assertEqual(self.a.get('/monitor/report').json()['observations'], [])
        failed = self.g.post('/integration/otlp/v1/traces', headers=headers, json=self.otlp(status=2))
        self.assertEqual(failed.status_code, 200)
        row = self.a.get('/monitor/report').json()['observations'][0]
        self.assertIsNone(row['latency_seconds'])
        self.assertIsNone(row['quality'])
        self.assertEqual(row['cost_usd'], 2.5)

    def test_otlp_unknown_spans_partial_success_and_token_scope_enforced(self):
        _, headers = self.token()
        payload = {'resourceSpans': [{'scopeSpans': [{'spans': [{'name': 'ordinary-http-span'}]}]}]}
        r = self.g.post('/integration/otlp/v1/traces', headers=headers, json=payload)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['partialSuccess']['rejectedSpans'], '1')
        _, readonly = self.token(scopes=['metrics:read'])
        self.assertEqual(self.g.post('/integration/otlp/v1/traces', headers=readonly, json=self.otlp()).status_code, 403)
        self.assertEqual(self.g.post('/integration/otlp/v1/traces', json=self.otlp()).status_code, 401)

    def test_otlp_encoding_size_and_span_limits_fail_before_persistence(self):
        _, headers = self.token()
        payload = self.otlp()
        spans = payload['resourceSpans'][0]['scopeSpans'][0]['spans']
        spans[:] = [copy.deepcopy(spans[0]) for _ in range(101)]
        response = self.g.post('/integration/otlp/v1/traces', headers=headers, json=payload)
        self.assertEqual(response.status_code, 400, response.text)
        response = self.g.post('/integration/otlp/v1/traces', headers={**headers, 'Content-Encoding': 'gzip'}, json=self.otlp())
        self.assertEqual(response.status_code, 415, response.text)
        response = self.g.post('/integration/otlp/v1/traces', headers=headers, json={'ignored': 'x' * 262145})
        self.assertEqual(response.status_code, 413, response.text)
        self.assertEqual(self.a.get('/monitor/report').json()['observations'], [])
        self.assertEqual(self.a.get('/integrations/receipts').json()['receipts'], [])

    def test_failed_otlp_unknown_cost_stays_unknown_in_spend_coverage(self):
        _,headers=self.token()
        payload=self.otlp(status=2)
        span=payload['resourceSpans'][0]['scopeSpans'][0]['spans'][0]
        span['attributes']=[a for a in span['attributes'] if a['key']!='constraint.cost.usd']
        response=self.g.post('/integration/otlp/v1/traces',headers=headers,json=payload)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.headers['x-constraint-created'],'1')
        row=self.a.get('/monitor/report').json()['observations'][0]
        self.assertIsNone(row['cost_usd'])
        self.assertIsNone(row['latency_seconds'])
        self.assertIsNone(row['quality'])
        metrics=self.g.get('/integration/metrics',headers=headers).text
        self.assertIn('constraint_monthly_unknown_cost_observations 1\n',metrics)
        self.assertIn('constraint_monthly_known_cost_usd NaN\n',metrics)

    def claim(self, schedule):
        token = accounts.owner.set(self.alice)
        try: return scheduler.claim(schedule['id'], manual=True)
        finally: accounts.owner.reset(token)

    def test_scheduler_backoff_persists_pauses_after_five_then_recovers_episode(self):
        made = self.a.post('/monitor/schedules', json={'name': 'Observed catalog', 'kind': 'catalog_refresh',
                    'interval_minutes': 15, 'enabled': True, 'payload': {'model_ids': []}}).json()
        for expected in range(1, 6):
            claim = self.claim(made)
            with patch.object(registry, 'get_cached_models', AsyncMock(side_effect=ServiceError('fixture', 'Metadata unavailable', http_status=503))):
                result = asyncio.run(scheduler.execute_claimed(claim, JobManager()))
            self.assertEqual(result['status'], 'failed')
            row = self.a.get('/monitor/schedules').json()['schedules'][0]
            self.assertEqual(row['reliability']['consecutive_failures'], expected)
            self.assertGreaterEqual(row['reliability']['backoff_seconds'], 1800)
        self.assertFalse(row['enabled'])
        self.assertTrue(row['reliability']['paused_after_failures'])
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']), 1)
        with patch.object(registry, 'get_cached_models', AsyncMock(return_value=[self.m])):
            result = asyncio.run(scheduler.execute_claimed(self.claim(made), JobManager()))
        self.assertEqual(result['status'], 'completed')
        row = self.a.get('/monitor/schedules').json()['schedules'][0]
        self.assertEqual(row['reliability']['consecutive_failures'], 0)
        self.assertIsNotNone(row['reliability']['last_success_at'])
        self.assertFalse(row['enabled']) # A manual recovery does not silently enable recurrence.
        self.assertEqual(self.a.get('/monitor/alerts').json()['alerts'], [])
        self.assertEqual(self.a.get('/monitor/alerts?include_resolved=true').json()['alerts'][0]['state'], 'recovered')

    def test_catalog_price_baseline_survives_empty_process_cache(self):
        self.m['input_price_per_million'] = 1.0
        self.m['cached_read_price_per_million'] = .2
        self.m['cached_write_price_per_million'] = 1.0
        made = self.a.post('/monitor/schedules', json={'name': 'Pinned price watch', 'kind': 'catalog_refresh',
                    'interval_minutes': 15, 'payload': {'model_ids': [self.m['id']]}}).json()
        endpoint = {'stale': False, 'version': 1, 'observed_at': now(), 'content_sha256': 'f'*64}
        with patch.object(registry, 'get_cached_models', AsyncMock(return_value=[self.m])), \
             patch.object(endpoint_evidence, 'get_evidence', AsyncMock(return_value=endpoint)):
            asyncio.run(scheduler.execute_claimed(self.claim(made), JobManager()))
        newer = {**self.m, 'catalog_version': 2, 'catalog_sha256': 'b'*64, 'input_price_per_million': 2.0,
                 'cached_read_price_per_million': .4, 'cached_write_price_per_million': 1.5}
        with patch.object(registry, 'cached_models', []), \
             patch.object(registry, 'get_cached_models', AsyncMock(return_value=[newer])), \
             patch.object(endpoint_evidence, 'get_evidence', AsyncMock(return_value=endpoint)):
            result = asyncio.run(scheduler.execute_claimed(self.claim(made), JobManager()))
        self.assertEqual(result['status'], 'completed')
        alert = self.a.get('/monitor/alerts').json()['alerts'][0]
        change = alert['details']['changes'][0]
        self.assertEqual(change['price_changes']['input_price_per_million']['change_percent'], 100)
        self.assertEqual(change['price_changes']['cached_read_price_per_million'],
                         {'before': .2, 'after': .4, 'change_percent': 100})
        self.assertEqual(change['price_changes']['cached_write_price_per_million'],
                         {'before': 1.0, 'after': 1.5, 'change_percent': 50})
        actor = accounts.owner.set(self.alice)
        try:
            with ops.connect() as db:
                saved = dict(db.execute('SELECT * FROM monitor_schedules WHERE id=?', (made['id'],)).fetchone())
            monitor_store.catalog_changes_alert(saved, [self.m], [newer], 'same-transition-retry')
        finally:
            accounts.owner.reset(actor)
        self.assertEqual(len(self.a.get('/monitor/alerts').json()['alerts']), 1)

    def test_approved_service_to_consumer_to_receipt_spend_alert_and_revocation(self):
        team,decision,run,service,policy,_=governance_fixtures.GovernanceTests.fixture(self)
        governance_fixtures.GovernanceTests.vote(self,self.b,decision,service,policy)
        governance_fixtures.GovernanceTests.vote(self,self.c,decision,service,policy)
        _,headers=self.token(team,['policies:read','observations:write','metrics:read'])
        with patch.object(registry,'get_cached_models',AsyncMock(return_value=[self.m])):
            activated=self.a.post('/services/'+service['id']+'/policies/'+policy['id']+'/activate',json={})
            self.assertEqual(activated.status_code,200,activated.text)
            document=self.g.get('/integration/policies',headers=headers).json()
        transport_calls=[]
        def transport(model):
            transport_calls.append(model)
            return {'answer':'Fixture response, no inference executed.'}
        outcome=execute(document,service['id'],'request-0001',transport)
        self.assertEqual(transport_calls,[self.m['id']])
        self.a.post('/monitor/rules',json={'name':'Service observed spend','team_id':team,
            'metric':'cumulative_cost_usd','direction':'above','threshold':.2})
        accepted=self.ingest(headers,[{'model_id':outcome['used_model_id'],'source':'approved-service-'+service['id'],
            'cost_usd':.25,'latency_seconds':.4,'external_id':'request-0001-attempt-1','observed_at':now()}])
        self.assertEqual(len(accepted['new_alert_ids']),1)
        self.assertEqual(self.a.get('/integrations/receipts?team_id='+team).json()['receipts'][0]['id'],accepted['receipt_id'])
        self.assertIn('constraint_monthly_known_cost_usd 0.25\n',self.g.get('/integration/metrics',headers=headers).text)
        self.a.post('/teams/'+team+'/members/remove',json={'user_id':self.bob})
        with patch.object(registry,'get_cached_models',AsyncMock(return_value=[self.m])):
            revoked=self.g.get('/integration/policies',headers=headers).json()
        with self.assertRaises(PolicyUnavailable):execute(revoked,service['id'],'request-0002',transport)
        self.assertEqual(len(transport_calls),1)


class AdapterRetryTests(unittest.TestCase):
    def test_retry_only_transient_with_stable_payload_and_honors_retry_after(self):
        requests = []
        def handler(request):
            requests.append(request.content)
            return httpx.Response(503, headers={'retry-after': '2'}) if len(requests) == 1 else httpx.Response(201, json={'created': 1})
        delays = []
        with httpx.Client(transport=httpx.MockTransport(handler)) as client:
            result = request_with_retry(client, 'POST', 'https://fixture.invalid/integration/observations',
                {'observations': [{'external_id': 'stable'}]}, retries=2, sleep=delays.append)
        self.assertEqual(result.status_code, 201)
        self.assertEqual(requests[0], requests[1])
        self.assertEqual(delays, [2])

    def test_nonidempotent_write_auth_failure_and_long_retry_after_do_not_retry(self):
        for safe, status, headers in [(False, 503, {}), (True, 401, {}), (True, 409, {}), (True, 503, {'retry-after': '120'})]:
            seen = []
            def handler(request):
                seen.append(1)
                return httpx.Response(status, headers=headers)
            with httpx.Client(transport=httpx.MockTransport(handler)) as client:
                request_with_retry(client, 'POST', 'https://fixture.invalid/ingest', {}, retries=3,
                                   safe=safe, sleep=lambda _: self.fail('Must not wait/retry'))
            self.assertEqual(len(seen), 1)

    def test_transport_retry_is_bounded_and_has_backoff(self):
        seen = []
        def handler(request):
            seen.append(1)
            raise httpx.ReadError('fixture lost acknowledgement', request=request)
        delays = []
        with httpx.Client(transport=httpx.MockTransport(handler)) as client, self.assertRaises(httpx.ReadError):
            request_with_retry(client, 'GET', 'https://fixture.invalid/policies', retries=2,
                               sleep=delays.append, jitter=lambda: 0)
        self.assertEqual(len(seen), 3)
        self.assertEqual(delays, [.5, 1])

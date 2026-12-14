"""No external provider, billing, identity or collector network calls."""
import asyncio,base64,hashlib,hmac,json,os,sqlite3,tempfile,time,unittest
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from unittest.mock import patch,AsyncMock
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa,ed25519
from cryptography.hazmat.primitives.serialization import Encoding,PublicFormat
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
import accounts,enterprise_identity as oidc,subscriptions as billing,plugin_registry as plugins,alert_delivery as alerts,operations_store as ops,platform_api,encrypted_backup,gateway,main
from errors import ServiceError
from storage_backup import BackupError

class Platform(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.tmp.name,'ACCOUNT_MODE':'multi','CONSTRAINT_DEPLOYMENT':'0','OIDC_ENABLED':'0','OIDC_ONLY':'0','SUBSCRIPTIONS_MODE':'off','CONSTRAINT_REQUIRE_DATA_RESIDENCY':'0','CONSTRAINT_DISABLE_EXTERNAL_INFERENCE':'0','ALERT_DELIVERY_ENABLED':'0','SCHEDULER_ENABLED':'0','CATALOG_AUTO_REFRESH_ENABLED':'0','SUBSCRIPTION_RECONCILE_ENABLED':'0','CONSTRAINT_REQUIRE_PERSISTENT_STORAGE':'0','BOOTSTRAP_INVITE':'','CONSTRAINT_PAID_PLUGIN_GATE':'0'},clear=False);self.env.start();os.environ.pop('ACCOUNT_DAILY_CALL_LIMIT',None);main.AUTH_FAILURES.clear();main.REQUEST_TIMES.clear()
        self.uid=accounts.register(accounts.Registration(username='reviewer',password='a-long-test-password',invite=accounts.new_invite()))
    def tearDown(self):self.env.stop();self.tmp.cleanup()
    def identity(self):
        os.environ.update({'OIDC_ENABLED':'1','OIDC_ISSUER':'https://id.example','OIDC_CLIENT_ID':'client','OIDC_CLIENT_SECRET':'fake-secret','OIDC_AUTHORIZATION_URL':'https://id.example/authorize','OIDC_TOKEN_URL':'https://id.example/token','OIDC_JWKS_URL':'https://id.example/keys','OIDC_ORIGIN':'https://testserver'})
        return oidc.settings()
    def test_oidc_crypto_nonce_audience_issuer_and_expiry(self):
        c=self.identity();key=rsa.generate_private_key(public_exponent=65537,key_size=2048);jwk=json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()));jwk['kid']='pinned';ts=int(time.time());claims={'iss':c['ISSUER'],'sub':'subject-123','aud':'client','nonce':'nonce','iat':ts,'exp':ts+300}
        def sign(d):return jwt.encode(d,key,algorithm='RS256',headers={'kid':'pinned'})
        self.assertEqual(oidc.validate_id_token(sign(claims),{'keys':[jwk]},c,'nonce'),'subject-123')
        for updates in ({'aud':'other'},{'iss':'https://other.example'},{'nonce':'wrong'},{'exp':ts-100},{'azp':'other'}):
            with self.subTest(updates=updates),self.assertRaises(ServiceError):oidc.validate_id_token(sign({**claims,**updates}),{'keys':[jwk]},c,'nonce')
    def test_oidc_http_flow_single_use_and_revocation(self):
        c=self.identity();oidc.link_subject(c['ISSUER'],'person','reviewer');old=accounts.login(accounts.Credentials(username='reviewer',password='a-long-test-password'));os.environ['OIDC_ONLY']='1';self.assertIsNone(accounts.user_for(old))
        with TestClient(main.app,base_url='https://testserver') as client:
            self.assertEqual(client.post('/account/login',json={'username':'reviewer','password':'a-long-test-password'}).status_code,403)
            start=client.get('/auth/oidc/start',follow_redirects=False);self.assertEqual(start.status_code,303,start.text);q=parse_qs(urlsplit(start.headers['location']).query);self.assertEqual(q['code_challenge_method'],['S256']);state=q['state'][0]
            with patch.object(oidc,'exchange',AsyncMock(return_value='person')):
                response=client.get('/auth/oidc/callback',params={'state':state,'code':'fake'},follow_redirects=False);self.assertEqual(response.status_code,303,response.text)
            self.assertEqual(client.get('/account/me').json()['id'],self.uid)
            self.assertEqual(client.get('/auth/oidc/callback',params={'state':state,'code':'fake'},follow_redirects=False).status_code,403)
            oidc.unlink_subject(c['ISSUER'],'person');self.assertEqual(client.get('/account/me').status_code,401)
        with self.assertRaises(ServiceError):oidc.new_session(c,'unknown')
    def test_state_browser_binding(self):
        c=self.identity();url,browser=oidc.start(c);state=parse_qs(urlsplit(url).query)['state'][0]
        with self.assertRaises(ServiceError):oidc.consume(state,'different')
        self.assertTrue(oidc.consume(state,browser)['nonce'])
        with self.assertRaises(ServiceError):oidc.consume(state,browser)
    def test_subscription_entitlement_and_webhook_dedup(self):
        os.environ.update({'SUBSCRIPTIONS_MODE':'test','STRIPE_SUBSCRIPTION_SECRET_KEY':'sk_test_example','STRIPE_SUBSCRIPTION_PRICE_ID':'price_example','STRIPE_SUBSCRIPTION_WEBHOOK_SECRET':'whsec_'+'x'*32,'SUBSCRIPTION_ORIGIN':'https://testserver'})
        state={'status':'active','price':'price_example'}
        async def fake(c,method,path,form=None,idem=None):
            if method=='POST':return {'id':'cs_test_example','url':'https://checkout.stripe.com/c/pay/cs_test_example#opaque'}
            with accounts.db() as db:r=db.execute('SELECT * FROM subscription_checkout WHERE user_id=?',(self.uid,)).fetchone();attempt=r['attempt']
            if path.startswith('/checkout/'):return {'id':'cs_test_example','mode':'subscription','client_reference_id':self.uid,'metadata':{'attempt':attempt},'subscription':'sub_example','customer':'cus_example','status':'complete'}
            return {'id':'sub_example','customer':'cus_example','metadata':{'account_id':self.uid,'attempt':attempt},'items':{'has_more':False,'data':[{'price':{'id':state['price']},'quantity':1,'current_period_end':int(time.time())+3600}]},'status':state['status']}
        def signed(eventid):
            raw=json.dumps({'id':eventid,'livemode':False,'type':'checkout.session.completed','data':{'object':{'id':'cs_test_example'}}}).encode();t=int(time.time());return raw,'t='+str(t)+',v1='+hmac.new(os.environ['STRIPE_SUBSCRIPTION_WEBHOOK_SECRET'].encode(),str(t).encode()+b'.'+raw,hashlib.sha256).hexdigest()
        async def scenario():
            with patch.object(billing,'api',side_effect=fake) as api:
                self.assertEqual(accounts.call_cap(self.uid),12);r=await billing.checkout(self.uid);self.assertEqual(r['mode'],'test');self.assertEqual(accounts.call_cap(self.uid),12)
                raw,sig=signed('evt_first');self.assertTrue((await billing.event(raw,sig))['matched']);self.assertEqual(accounts.call_cap(self.uid),24);calls=api.call_count
                self.assertTrue((await billing.event(raw,sig))['duplicate']);self.assertEqual(api.call_count,calls)
                state['status']='past_due';await billing.event(*signed('evt_second'));self.assertEqual(accounts.call_cap(self.uid),12)
                state['status']='active';state['price']='price_other';await billing.event(*signed('evt_third'));self.assertEqual(accounts.call_cap(self.uid),12)
                with self.assertRaises(ServiceError):await billing.event(raw,'t=0,v1=invalid')
        asyncio.run(scenario())
    def test_subscription_live_requires_operator_durable_configuration(self):
        os.environ.update({'SUBSCRIPTIONS_MODE':'live','STRIPE_SUBSCRIPTION_SECRET_KEY':'sk_live_fake','STRIPE_SUBSCRIPTION_PRICE_ID':'price_example','STRIPE_SUBSCRIPTION_WEBHOOK_SECRET':'whsec_'+'x'*32,'SUBSCRIPTION_ORIGIN':'https://testserver','SUBSCRIPTIONS_LIVE_OPERATOR_APPROVED':'0'});self.assertFalse(billing.configured());self.assertEqual(accounts.call_cap(self.uid),12)
    def test_plugin_signature_version_and_tamper(self):
        key=ed25519.Ed25519PrivateKey.generate();pub=base64.b64encode(key.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)).decode();os.environ['CONSTRAINT_PLUGIN_PUBLIC_KEYS_JSON']=json.dumps({'vendor.plugin':{'public_key':pub,'kinds':['quality_evidence'],'versions':['1.0.0']}})
        m={'schema':'constraint-data-plugin/v1','plugin_id':'vendor.plugin','version':'1.0.0','issued_at':datetime.now(timezone.utc).isoformat(),'model_id':'example/model','kind':'quality_evidence','payload':{'dimension':'coding','score':80,'evidence':{'scale':'example'}}};sign=lambda x:{'manifest':x,'signature':base64.b64encode(key.sign(plugins.canonical(x))).decode()}
        envelope=sign(m);self.assertTrue(plugins.verify(envelope)['verified'])
        with self.assertRaises(ServiceError):plugins.verify({**envelope,'manifest':{**m,'model_id':'changed'}})
        with self.assertRaises(ServiceError):plugins.verify(sign({**m,'version':'2.0.0'}))
        with self.assertRaises(ServiceError):plugins.verify(sign({**m,'payload':{'execute':'invalid'}}))
        with TestClient(main.app,base_url='https://testserver') as c:
            self.assertEqual(c.post('/platform/plugins/verify',json=envelope).status_code,401)
            self.assertEqual(c.post('/account/login',json={'username':'reviewer','password':'a-long-test-password'}).status_code,200)
            os.environ['CONSTRAINT_PAID_PLUGIN_GATE']='1';self.assertEqual(c.post('/platform/plugins/verify',json=envelope).status_code,403)
            os.environ['CONSTRAINT_PAID_PLUGIN_GATE']='0';self.assertEqual(c.post('/platform/plugins/verify',json=envelope).status_code,200)
    def test_outbox_lease_retry_dedup_and_recovery(self):
        stamp=datetime.now(timezone.utc).isoformat()
        with ops.connect() as db:db.execute('INSERT INTO monitor_alerts(id,owner,metric,created_at,fingerprint,body) VALUES(?,?,?,?,?,?)',('alert',self.uid,'cost_usd',stamp,'fingerprint','{"private":"secret"}'))
        a=alerts.claim();self.assertEqual(a['attempts'],1);self.assertNotIn('secret',a['body']);self.assertIsNone(alerts.claim());alerts.finish(a,'transport_failure',False)
        with ops.connect() as db:db.execute('UPDATE alert_outbox SET next_attempt=0')
        b=alerts.claim();self.assertEqual(b['event_id'],a['event_id']);self.assertEqual(b['attempts'],2);alerts.finish(b,'HTTP 200',True);self.assertIsNone(alerts.claim())
        with ops.connect() as db:db.execute('INSERT INTO monitor_alert_resolutions VALUES(?,?,?)',('alert',stamp,'{}'))
        r=alerts.claim();self.assertEqual(r['kind'],'recovered');self.assertNotEqual(r['event_id'],a['event_id']);self.assertIn('v1=',alerts.headers(r,'x'*32,123)['X-Constraint-Signature']);alerts.finish(r,'HTTP 204',True);self.assertEqual(alerts.status(self.uid)['delivered'],2)
    def test_authenticated_encrypted_backup_and_tamper(self):
        key=Fernet.generate_key().decode()
        with tempfile.TemporaryDirectory() as tmp:
            target=Path(tmp)/'archive.enc';restored=Path(tmp)/'restored';self.assertTrue(encrypted_backup.encrypt(self.tmp.name,target,key)['encrypted']);self.assertIn('accounts.sqlite3',encrypted_backup.decrypt(target,restored,key)['restored'])
            with sqlite3.connect(restored/'accounts.sqlite3') as db:self.assertEqual(db.execute('SELECT id FROM users').fetchone()[0],self.uid)
            raw=bytearray(target.read_bytes());raw[len(raw)//2]^=1;target.write_bytes(raw)
            with self.assertRaises(BackupError):encrypted_backup.decrypt(target,Path(tmp)/'tampered',key)
            self.assertFalse((Path(tmp)/'tampered').exists())
    def test_residency_blocks_external_even_with_key(self):
        os.environ['CONSTRAINT_REQUIRE_DATA_RESIDENCY']='1'
        with patch.object(gateway,'key_configured',return_value=True),self.assertRaises(ServiceError):gateway.ensure_ready()
    def test_public_coverage_does_not_fabricate_metrics(self):
        rows=[{'id':'unknown/model','name':'Unknown','observed_at':'2026-12-12T00:00:00Z'}]
        with patch.object(platform_api.registry,'get_cached_models',AsyncMock(return_value=rows)),patch.object(platform_api.public_evidence,'get_public_evidence',AsyncMock(return_value={'records':[]})):
            r=asyncio.run(platform_api.coverage());self.assertEqual(r['catalog_count'],1);self.assertFalse(r['models'][0]['current_quality_verified']);self.assertFalse(r['models'][0]['workload_latency_verified'])
    def test_private_archive_and_preflight_are_permissioned(self):
        import datasets,review_store
        from schemas import Dataset
        with patch.object(datasets,'DB',Path(self.tmp.name)/'datasets.sqlite3'),TestClient(main.app,base_url='https://testserver') as c:
            self.assertEqual(c.get('/platform/measured-evidence').status_code,401)
            self.assertEqual(c.post('/account/login',json={'username':'reviewer','password':'a-long-test-password'}).status_code,200)
            saved=c.post('/datasets',json={'name':'Fixture set','cases':[{'prompt':'2+2?','reference':'4','grading':'exact'}]});self.assertIn(saved.status_code,(200,201),saved.text)
            did=saved.json()['id'];plan=c.post('/platform/evidence-plan',json={'dataset_id':did,'model_ids':['example/model:free']});self.assertEqual(plan.status_code,200,plan.text);self.assertEqual(plan.json()['planned_calls'],1);self.assertFalse(plan.json()['will_execute'])
            token=accounts.owner.set(self.uid)
            try:
                run=review_store.save_run({'cases':[{'results':[{'requested_model':'example/model:free','success':True}]}],'created_at':datetime.now(timezone.utc).isoformat(),'summary':[{'model':'example/model:free','effective_models':['example/model:free'],'completed':1,'total':1,'eligible_for_ranking':True}],'statistics':{'models':[]}},source='live_benchmark')
                review_store.save_run({'cases':[{'results':[]}],'summary':[{'model':'example/claimed'}]},source='imported')
            finally:accounts.owner.reset(token)
            r=c.get('/platform/measured-evidence');self.assertEqual(r.status_code,200,r.text);self.assertEqual(r.json()['count'],1);self.assertTrue(r.json()['records'][0]['exact_identity']);self.assertNotIn('cases',r.json()['records'][0]);self.assertEqual(r.json()['records'][0]['run_id'],run['id'])
if __name__=='__main__':unittest.main()

"""Release isolation and persistence tests. No live provider calls."""
import os,tempfile,unittest,sqlite3,asyncio
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
import main, accounts,datasets,release_security
from jobs import JobManager

class AccountsTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(); self.env=patch.dict(os.environ,{'ACCOUNT_MODE':'multi','CONSTRAINT_STORAGE_DIR':self.tmp.name,'CONSTRAINT_DEPLOYMENT':'0','WORKSPACE_PASSWORD':'','WORKSPACE_ORIGIN':'http://testserver','BOOTSTRAP_INVITE':'','DAILY_CALL_LIMIT':'40','OPENROUTER_API_KEY':'test'});self.env.start()
        self.m=patch.object(main,'manager',JobManager());self.m.start();self.d=patch.object(datasets,'DB',Path(self.tmp.name)/'datasets.sqlite3');self.d.start();main.AUTH_FAILURES.clear();main.REQUEST_TIMES.clear()
        self.a=TestClient(main.app); self.b=TestClient(main.app)
    def tearDown(self):
        self.a.close();self.b.close();self.d.stop();self.m.stop();self.env.stop();self.tmp.cleanup()
    def add(self,client,name):
        invite=accounts.new_invite();body={'username':name,'password':'testing-password-123'}
        r=client.post('/account/register',json={**body,'invite':invite});self.assertEqual(r.status_code,201,r.text)
        r=client.post('/account/login',json=body);self.assertEqual(r.status_code,200,r.text);self.assertIn('HttpOnly',r.headers['set-cookie']);self.assertIn('SameSite=strict',r.headers['set-cookie'])
        return invite
    def test_auth_and_logout(self):
        self.assertEqual(self.a.get('/',follow_redirects=False).status_code,200);self.assertEqual(self.a.get('/datasets').status_code,401);self.assertEqual(self.a.get('/signin').status_code,200)
        self.add(self.a,'alpha');self.assertEqual(self.a.get('/account/me').json()['username'],'alpha');self.assertIn('workspace-id',self.a.get('/').text)
        self.assertEqual(self.a.post('/account/logout').status_code,200);self.assertEqual(self.a.get('/datasets').status_code,401)
    def test_guest_access_and_private_boundaries(self):
        page=self.a.get('/')
        self.assertEqual(page.status_code,200)
        self.assertIn('name="workspace-mode" content="guest"',page.text)
        self.assertIn('id="guest-signin" class=',page.text)
        self.assertNotIn('name="workspace-id"',page.text)
        self.assertIn('Continue as guest',self.a.get('/signin').text)
        health=self.a.get('/health').json()
        self.assertEqual({k:health[k] for k in ('status','version','account_mode','guest','key_configured','guest_live_enabled','guest_live_limits')},{'status':'running','version':'15.0','account_mode':'multi','guest':True,'key_configured':False,'guest_live_enabled':False,'guest_live_limits':{'max_models':2,'max_tokens':512,'max_prompt_chars':1500,'per_network_daily_calls':3,'global_daily_calls':10}})
        self.assertIn('catalog_freshness',health)
        self.assertFalse(health['scheduler_enabled'])
        for path in ['/style.css','/lab.css','/account.css','/app.js','/lab.js','/charts.js','/engine/index.js','/data/models.js','/data/public-evidence.json','/assets/onboarding.js','/assets/onboarding.css']:
            self.assertEqual(self.a.get(path).status_code,200,path)
        async def fake_catalog(): return [{'id':'test/model:free'}]
        with patch('registry.get_cached_models',fake_catalog):
            self.assertEqual(self.a.get('/models').json()['count'],1)
        for path in ['/datasets','/datasets/private','/account/me','/account/workspace','/account/history','/jobs/private','/jobs/private/events','/backend/.env']:
            self.assertIn(self.a.get(path).status_code,(401,404),path)
        for path in ['/compare','/evaluate','/benchmark','/jobs','/jobs/private/cancel','/recommend','/routing/live','/requirements/extract','/datasets','/account/workspace','/account/billing/checkout']:
            self.assertEqual(self.a.post(path,json={}).status_code,401,path)
        self.add(self.a,'alpha')
        self.assertNotIn('name="workspace-mode"',self.a.get('/').text)
        self.assertEqual(self.a.post('/account/logout').status_code,200)
        self.assertIn('name="workspace-mode"',self.a.get('/').text)
    def test_guest_entry_with_old_password_setting(self):
        with patch.dict(os.environ,{'WORKSPACE_PASSWORD':'old-private-password'}):
            sign_in=self.a.get('/signin')
            self.assertEqual(sign_in.status_code,200)
            self.assertIn('href="/guest"',sign_in.text)
            self.assertLess(sign_in.text.index('Continue as guest'),sign_in.text.index('<form id="signin-form">'))
            response=self.a.get('/guest',follow_redirects=False)
            self.assertEqual(response.status_code,303)
            self.assertEqual(response.headers['location'],'/')
            self.assertIn('no-store',response.headers['cache-control'])
            page=self.a.get('/guest')
            self.assertEqual(page.status_code,200)
            self.assertIn('name="workspace-mode" content="guest"',page.text)
            self.assertEqual(self.a.get('/account/workspace').status_code,401)
            self.assertEqual(self.a.post('/compare',json={}).status_code,401)
    def test_single_use_invite_and_bad_password(self):
        invite=self.add(self.a,'alpha');r=self.b.post('/account/register',json={'username':'beta','password':'testing-password-123','invite':invite});self.assertEqual(r.status_code,400)
        r=self.b.post('/account/login',json={'username':'alpha','password':'wrong-password-123'});self.assertEqual(r.status_code,401)
    def test_isolation_datasets_workspace_and_history(self):
        self.add(self.a,'alpha');self.add(self.b,'beta');d=self.a.post('/datasets',json={'name':'private alpha','cases':[{'prompt':'2+2','reference':'4','grading':'exact'}]});self.assertEqual(d.status_code,201,d.text);ident=d.json()['id']
        self.assertEqual(len(self.a.get('/datasets').json()),1);self.assertEqual(self.b.get('/datasets').json(),[]);self.assertEqual(self.b.get('/datasets/'+ident).status_code,404)
        self.assertEqual(self.a.post('/account/workspace',json={'models':[],'scenario':'alpha'}).status_code,200);self.assertEqual(self.b.get('/account/workspace').json()['workspace'],None);self.assertEqual(self.a.get('/account/workspace').json()['workspace']['scenario'],'alpha')
        alpha=self.a.get('/account/me').json()['id'];token=accounts.owner.set(alpha)
        try: accounts.store_history({'dataset_name':'secret alpha','summary':[]})
        finally:accounts.owner.reset(token)
        self.assertEqual(self.b.get('/account/history').json()['runs'],[]);self.assertEqual(len(self.a.get('/account/history').json()['runs']),1)
    def test_job_access(self):
        self.add(self.a,'alpha');self.add(self.b,'beta');alpha=self.a.get('/account/me').json()['id'];main.manager.records['secret']={'id':'secret','status':'completed'};main.manager.owners['secret']=alpha
        self.assertEqual(self.a.get('/jobs/secret').status_code,200);self.assertEqual(self.b.get('/jobs/secret').status_code,404);self.assertEqual(self.b.post('/jobs/secret/cancel').status_code,404);self.assertEqual(self.b.get('/jobs/secret/events').status_code,404)
    def test_origin_and_private_files(self):
        self.add(self.a,'alpha');self.assertEqual(self.a.post('/account/workspace',headers={'Origin':'https://bad.invalid'},json={}).status_code,403)
        for path in ['/backend/.env','/backend/accounts.py','/backend/accounts.sqlite3','/render.yaml']:
            self.assertEqual(self.a.get(path).status_code,404,path)
    def test_per_account_quota(self):
        self.add(self.a,'alpha');self.add(self.b,'beta');alpha=self.a.get('/account/me').json()['id'];beta=self.b.get('/account/me').json()['id'];tok=accounts.owner.set(alpha)
        try:
            for i in range(12):release_security.reserve_call()
            with self.assertRaises(Exception):release_security.reserve_call()
            accounts.owner.set(beta);release_security.reserve_call()
        finally:accounts.owner.reset(tok)
    def test_legacy_rows_stay_local(self):
        with closing(sqlite3.connect(datasets.DB)) as conn, conn:conn.execute('CREATE TABLE datasets(id TEXT PRIMARY KEY, body TEXT NOT NULL)');conn.execute('INSERT INTO datasets VALUES(?,?)',('legacy','{"name":"old","cases":[]}'))
        self.add(self.a,'alpha');self.assertEqual(self.a.get('/datasets').json(),[]);self.assertEqual(datasets.list_datasets()[0]['id'],'legacy')
    def test_bootstrap_once(self):
        secret='test-bootstrap-code-very-long-0123456789'
        with patch.dict(os.environ,{'BOOTSTRAP_INVITE':secret}):
            accounts.seed_invite();self.assertEqual(self.a.post('/account/register',json={'username':'alpha','password':'testing-password-123','invite':secret}).status_code,201);accounts.seed_invite();self.assertEqual(self.b.post('/account/register',json={'username':'beta','password':'testing-password-123','invite':secret}).status_code,400)

if __name__=='__main__':unittest.main()

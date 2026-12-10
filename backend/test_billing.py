"""Sandbox billing tests; all provider requests mocked."""
import os,tempfile,unittest
from unittest.mock import patch
import accounts,billing

class BillingTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.env=patch.dict(os.environ,{'CONSTRAINT_STORAGE_DIR':self.tmp.name,'ACCOUNT_MODE':'multi','BILLING_MODE':'test','STRIPE_TEST_SECRET_KEY':'sk_test_example','STRIPE_TEST_PRICE_ID':'price_example'});self.env.start()
        self.ident=accounts.register(accounts.Registration(username='testuser',password='testing-password-123',invite=accounts.new_invite()));self.token=accounts.owner.set(self.ident)
    async def asyncTearDown(self):
        accounts.owner.reset(self.token);self.env.stop();self.tmp.cleanup()
    async def test_test_only_keys(self):
        with patch.dict(os.environ,{'STRIPE_TEST_SECRET_KEY':'sk_live_fake'}):
            self.assertFalse(billing.configured())
            with self.assertRaises(Exception):await billing.start_checkout('http://localhost:8000')
    async def test_verified_unlock(self):
        async def fake(method,path,**kw):
            if method=='POST':
                self.assertEqual(kw['form']['client_reference_id'],self.ident)
                return {'id':'cs_test_example','url':'https://checkout.stripe.com/c/pay/cs_test_example','livemode':False}
            row=billing.pending(self.ident);return {'id':row['session_id'],'client_reference_id':self.ident,'metadata':{'attempt':row['attempt']},'mode':'payment','status':'complete','payment_status':'paid','livemode':False}
        with patch('billing.stripe_request',fake):
            result=await billing.start_checkout('http://localhost:8000');self.assertTrue(result['test_mode']);self.assertEqual(accounts.call_cap(self.ident),12)
            result=await billing.reconcile();self.assertEqual(result['status'],'paid');self.assertEqual(accounts.call_cap(self.ident),24)
    async def test_wrong_account_not_unlocked(self):
        async def fake(method,path,**kw):
            if method=='POST':return {'id':'cs_test_example','url':'https://checkout.stripe.com/c/pay/cs_test_example','livemode':False}
            return {'id':'cs_test_example','client_reference_id':'wrong','metadata':{},'mode':'payment','status':'complete','payment_status':'paid','livemode':False}
        with patch('billing.stripe_request',fake):
            await billing.start_checkout('http://localhost:8000')
            with self.assertRaises(Exception):await billing.reconcile()
            self.assertEqual(accounts.call_cap(self.ident),12)

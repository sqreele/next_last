import os
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import transaction
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .analytics import record_signup, record_stripe_payment, safely_record
from .conversion_tracking.models import ConversionReceipt
from .models import Tenant, TenantMembership, TenantSubscription, SubscriptionPlan


@override_settings(SECURE_SSL_REDIRECT=False)
class ConversionTests(TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {'APP_ENV': 'production'})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.user = get_user_model().objects.create_user(username='conversion-user')
        self.other = get_user_model().objects.create_user(username='other-user')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def claim(self, channels=None):
        return self.client.post('/api/v1/analytics/events/', {'channels': channels or {
            'sign_up': ['analytics', 'ads'], 'purchase': ['ads'],
        }}, format='json')

    def test_signup_claim_is_scoped_and_at_most_once_per_channel(self):
        record_signup(self.user)
        record_signup(self.user)
        record_signup(self.other)
        response = self.claim({'sign_up': ['analytics']})
        self.assertEqual(len(response.data['events']), 1)
        self.assertEqual(response.data['events'][0]['channels'], ['analytics'])
        self.assertEqual(len(self.claim({'sign_up': ['analytics']}).data['events']), 0)
        self.assertEqual(self.claim().data['events'][0]['channels'], ['ads'])
        self.assertEqual(self.claim().data['events'], [])
        self.assertNotIn('conversion-user', str(response.data))

    def test_staging_and_expired_receipts_do_not_deliver(self):
        with patch.dict(os.environ, {'APP_ENV': 'staging'}):
            record_signup(self.user)
            self.assertFalse(ConversionReceipt.objects.exists())
            self.assertEqual(self.claim().data['events'], [])
        record_signup(self.user)
        ConversionReceipt.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self.claim().data['events'], [])

    def test_unauthenticated_requests_cannot_claim(self):
        self.client.force_authenticate(None)
        self.assertIn(self.claim().status_code, [401, 403])

    def test_purchase_requires_live_paid_invoice_and_billing_access(self):
        tenant = Tenant.objects.create(name='Private Hotel')
        plan = SubscriptionPlan.objects.create(code='analytics-test', name='Test', monthly_price=20)
        TenantSubscription.objects.create(tenant=tenant, plan=plan, external_customer_id='cus_test', external_subscription_id='sub_test')
        invoice = {'id': 'in_test', 'customer': 'cus_test', 'subscription': 'sub_test',
                   'livemode': True, 'status': 'paid', 'paid_out_of_band': False,
                   'amount_paid': 2500, 'currency': 'usd'}
        event = {'type': 'invoice.paid', 'livemode': True, 'data': {'object': invoice}}
        for changed in [{'livemode': False}, {'status': 'open'}, {'paid_out_of_band': True}, {'amount_paid': 0}, {'currency': 'jpy'}]:
            record_stripe_payment({**event, 'data': {'object': {**invoice, **changed}}})
        self.assertFalse(ConversionReceipt.objects.exists())
        record_stripe_payment(event)
        record_stripe_payment(event)
        self.assertEqual(ConversionReceipt.objects.count(), 1)
        self.assertEqual(self.claim().data['events'], [])
        TenantMembership.objects.create(tenant=tenant, user=self.user, role='manager')
        result = self.claim().data['events']
        self.assertEqual(result[0]['payment'], {'transaction_id': 'in_test', 'value': 25, 'currency': 'USD'})
        self.assertNotIn('Private Hotel', str(result))
        self.assertEqual(self.claim().data['events'], [])

    def test_analytics_failure_does_not_break_business_flow(self):
        with patch('myappLubd.analytics.record_signup', side_effect=RuntimeError):
            from .analytics import record_signup as operation
            safely_record(operation, self.user)

    def test_new_backend_account_records_only_after_commit(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with transaction.atomic():
                user = get_user_model().objects.create_user(username='new-backend-account')
                self.assertFalse(ConversionReceipt.objects.filter(user=user).exists())
        self.assertEqual(len(callbacks), 1)
        receipt = ConversionReceipt.objects.get(user=user)
        self.assertEqual(receipt.event, 'sign_up')
        self.assertEqual(receipt.source, f'signup:{user.pk}')

    def test_rolled_back_account_is_never_a_signup(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with self.assertRaises(RuntimeError):
                with transaction.atomic():
                    get_user_model().objects.create_user(username='rolled-back-account')
                    raise RuntimeError('Registration failed')
        self.assertEqual(callbacks, [])
        self.assertFalse(ConversionReceipt.objects.exists())

    def test_existing_account_save_or_login_is_not_a_signup(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            self.user.last_login = timezone.now()
            self.user.save(update_fields=['last_login'])
        self.assertEqual(callbacks, [])
        self.assertFalse(ConversionReceipt.objects.exists())

    def test_stage_and_demo_account_creation_does_not_register_callbacks(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with patch.dict(os.environ, {'APP_ENV': 'staging'}):
                get_user_model().objects.create_user(username='staging-created')
            with override_settings(DEMO_MODE=True):
                get_user_model().objects.create_user(username='demo-created')
        self.assertEqual(callbacks, [])
        self.assertFalse(ConversionReceipt.objects.exists())

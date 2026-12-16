from copy import deepcopy
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .billing.property_service import MODEL, dispatch_event, operable_filter, sync_invoice, sync_subscription
from .billing.stripe_service import StripeBillingError, _dispatch_event, stripe_livemode
from .models import (BillingInvoice, BillingInvoiceAllocation, BillingProfile, Property,
    PropertySubscription, SubscriptionPlan, Tenant, TenantMembership, TenantSubscription, User)
from .tests_stripe_billing import TEST_SETTINGS


@override_settings(**{**TEST_SETTINGS, 'BILLING_ISSUER': {
    'legal_name': 'Provider', 'address': 'Bangkok', 'tax_id': '1234567890123', 'email': 'billing@example.test'}})
class IndividualPropertyBillingTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('individual-billing')
        self.tenant = Tenant.objects.create(name='Lub d test', owner=self.user, billing_model=MODEL)
        TenantMembership.objects.create(tenant=self.tenant, user=self.user, role='company_admin')
        self.plan, _ = SubscriptionPlan.objects.get_or_create(code='enterprise', defaults={'name': 'Enterprise'})
        self.local = TenantSubscription.objects.create(tenant=self.tenant, plan=self.plan,
            status='trialing', trial_ends_at=timezone.now() + timedelta(days=30),
            external_customer_id='cus_individual', external_subscription_id='sub_old')
        BillingProfile.objects.create(tenant=self.tenant, legal_name='Customer', address='Bangkok', email='customer@example.test')
        self.props = [Property.objects.create(tenant=self.tenant, name=name) for name in ('Siam test', 'Chinatown test')]
        self.accounts = [PropertySubscription.objects.create(property=p, external_customer_id='cus_individual',
            external_subscription_id=f'sub_property_{i}', stripe_price_id='price_600', unit_amount_minor=60000)
            for i, p in enumerate(self.props)]
        self.start = int((timezone.now() - timedelta(days=1)).timestamp())
        self.end = int((timezone.now() + timedelta(days=29)).timestamp())
        self.client.force_authenticate(self.user)

    def remote(self, account):
        return {'id': account.external_subscription_id, 'customer': account.external_customer_id,
            'livemode': False, 'status': 'active', 'collection_method': 'send_invoice',
            'current_period_start': self.start, 'current_period_end': self.end,
            'metadata': {'tenant_id': self.tenant.tenant_id, 'property_id': account.property.property_id, 'billing_model': MODEL},
            'items': {'data': [{'quantity': 1, 'price': {'id': account.stripe_price_id,
                'currency': 'thb', 'unit_amount': 60000, 'recurring': {'interval': 'month'}}}]}}

    def invoice(self, account, paid=False, total=60000):
        return {'id': f'in_{account.pk}', 'customer': account.external_customer_id,
            'subscription': account.external_subscription_id, 'currency': 'thb',
            'status': 'paid' if paid else 'open', 'total': total,
            'amount_paid': total if paid else 0, 'amount_due': total,
            'amount_remaining': 0 if paid else total, 'created': self.start,
            'status_transitions': {'finalized_at': self.start, 'paid_at': self.start if paid else None},
            'lines': {'data': [{'description': account.property.name, 'amount': total,
                'price': {'id': account.stripe_price_id}, 'period': {'start': self.start, 'end': self.end}}]},
            'hosted_invoice_url': 'https://invoice.stripe.com/i/test'}

    def test_separate_invoices_and_paid_coverage_are_exactly_per_property(self):
        siam, chinatown = self.accounts
        one = sync_invoice(self.invoice(siam, paid=True), siam)
        two = sync_invoice(self.invoice(chinatown), chinatown)
        self.assertEqual(one.total_minor, 60000)
        self.assertEqual(two.total_minor, 60000)
        self.assertNotEqual(one.provider_subscription_id, two.provider_subscription_id)
        self.assertEqual(one.property_manifest[0]['property_id'], siam.property.property_id)
        self.assertEqual(list(Property.objects.filter(operable_filter()).values_list('pk', flat=True)), [siam.property_id])
        self.assertEqual(BillingInvoiceAllocation.objects.filter(property=chinatown.property).count(), 0)
        sync_invoice(self.invoice(siam, paid=True), siam)
        self.assertEqual(BillingInvoiceAllocation.objects.count(), 1)

    def test_wrong_property_invoice_cannot_be_paid_or_allocated_to_another(self):
        with self.assertRaises(StripeBillingError):
            sync_invoice(self.invoice(self.accounts[0], paid=True), self.accounts[1])
        self.assertEqual(BillingInvoice.objects.count(), 0)

    def test_selected_property_scopes_history_before_pagination_and_document_actions(self):
        siam, chinatown = self.accounts
        siam_document = sync_invoice(self.invoice(siam, paid=True, total=0), siam)
        chinatown_document = sync_invoice(self.invoice(chinatown), chinatown)
        BillingInvoice.objects.bulk_create([
            BillingInvoice(tenant=self.tenant, provider_invoice_id=f'in_other_{index}',
                provider_subscription_id=chinatown.external_subscription_id, issuer={}, customer={},
                property_manifest=chinatown_document.property_manifest, total_minor=60000,
                issued_at=timezone.now(), status='open')
            for index in range(25)
        ])
        scope = {'tenant_id': self.tenant.tenant_id, 'property_id': siam.property.property_id}
        history = self.client.get('/api/v1/billing/invoices/', scope)
        self.assertEqual(history.status_code, 200)
        self.assertEqual([doc['id'] for doc in history.data['results']], [siam_document.pk])
        self.assertIsNone(history.data['next_before'])
        for kind in ('invoice', 'receipt'):
            url = '/api/v1/billing/document/'
            self.assertEqual(self.client.get(url, {**scope, 'document_id': siam_document.pk, 'kind': kind}).status_code, 200)
            self.assertEqual(self.client.get(url, {**scope, 'document_id': chinatown_document.pk, 'kind': kind}).status_code, 404)
        pay = self.client.post('/api/v1/billing/invoice-pay/', {**scope, 'document_id': chinatown_document.pk})
        self.assertEqual(pay.status_code, 404)

    def test_zero_value_trial_invoice_does_not_grant_paid_access(self):
        sync_invoice(self.invoice(self.accounts[0], paid=True, total=0), self.accounts[0])
        self.assertFalse(BillingInvoiceAllocation.objects.exists())

    def test_refund_removes_only_its_property_coverage_even_after_refresh(self):
        first, second = self.accounts
        for account in self.accounts:
            sync_invoice(self.invoice(account, paid=True), account)
        with patch('stripe.Invoice.retrieve', return_value=self.invoice(first, paid=True)):
            dispatch_event('charge.refunded', {'invoice': f'in_{first.pk}', 'amount_refunded': 60000})
        sync_invoice(self.invoice(first, paid=True), first)
        self.assertEqual(list(Property.objects.filter(operable_filter()).values_list('pk', flat=True)), [second.property_id])

    def test_subscription_identity_price_quantity_and_metadata_are_validated(self):
        account = self.accounts[0]
        for field, value in [('customer', 'cus_other'), ('id', 'sub_other'), ('livemode', True)]:
            with self.subTest(field=field), self.assertRaises(StripeBillingError):
                sync_subscription({**self.remote(account), field: value}, account)
        remote = self.remote(account)
        remote['items']['data'][0]['quantity'] = 2
        with self.assertRaises(StripeBillingError):
            sync_subscription(remote, account)
        remote = self.remote(account)
        remote['metadata']['property_id'] = self.props[1].property_id
        with self.assertRaises(StripeBillingError):
            sync_subscription(remote, account)

    def test_webhooks_route_by_subscription_even_with_shared_customer(self):
        account = self.accounts[1]
        with patch('stripe.Subscription.retrieve', return_value=self.remote(account)), patch('stripe.Invoice.retrieve', return_value=self.invoice(account, paid=True)):
            _dispatch_event({'type': 'invoice.paid', 'data': {'object': self.invoice(account, paid=True)}})
        self.assertEqual(BillingInvoiceAllocation.objects.get().property_id, self.props[1].pk)
        self.local.refresh_from_db()
        self.assertEqual(self.local.status, 'trialing')

    def test_old_company_subscription_events_do_not_replace_property_state(self):
        _dispatch_event({'type': 'customer.subscription.deleted', 'data': {'object': {
            'id': 'sub_old', 'customer': 'cus_individual', 'status': 'canceled'}}})
        self.local.refresh_from_db()
        self.assertEqual(self.local.status, 'trialing')
        self.assertEqual(PropertySubscription.objects.count(), 2)

    def test_pay_and_overview_are_tenant_scoped(self):
        account = self.accounts[0]
        document = sync_invoice(self.invoice(account), account)
        with patch('stripe.Invoice.retrieve', return_value=self.invoice(account)):
            response = self.client.post('/api/v1/billing/invoice-pay/',
                {'tenant_id': self.tenant.tenant_id, 'document_id': document.pk}, format='json')
        self.assertEqual(response.status_code, 200)
        overview = self.client.get('/api/v1/billing/company/', {'tenant_id': self.tenant.tenant_id})
        self.assertEqual(overview.status_code, 200)
        self.assertEqual(len(overview.data['property_subscriptions']), 2)
        self.assertEqual(overview.data['property_subscriptions'][0]['unit_amount_minor'], 60000)
        other = Tenant.objects.create(name='Other tenant')
        self.assertEqual(self.client.get('/api/v1/billing/company/', {'tenant_id': other.tenant_id}).status_code, 404)

    def test_setup_is_dry_run_by_default_and_requires_all_properties(self):
        out = StringIO()
        with patch('stripe.Subscription.create') as create:
            call_command('setup_individual_property_billing', *[arg for p in self.props for arg in ('--property', p.property_id)],
                amount_minor=60000, stdout=out)
        create.assert_not_called()
        self.assertIn('DRY RUN', out.getvalue())
        with self.assertRaises(CommandError):
            call_command('setup_individual_property_billing', '--property', self.props[0].property_id, amount_minor=60000)

    def test_setup_preserves_trial_and_reuses_contracts_on_retry(self):
        PropertySubscription.objects.all().delete()
        self.tenant.billing_model = 'legacy_plan'
        self.tenant.save()
        old = {'id': 'sub_old', 'customer': 'cus_individual', 'livemode': stripe_livemode(), 'status': 'past_due',
            'collection_method': 'send_invoice', 'metadata': {'tenant_id': self.tenant.tenant_id},
            'items': {'data': [{'price': {'product': 'prod_old'}}]}}
        price_dict = {'id': 'price_600', 'livemode': stripe_livemode(), 'active': True, 'currency': 'thb', 'unit_amount': 60000}
        # StripeObject supports both dict and attribute access, as real SDK results do.
        import stripe
        price = stripe.StripeObject.construct_from(price_dict, 'sk_test_unit')
        remotes = {'sub_old': old}
        def create(**kwargs):
            account = PropertySubscription.objects.get(property__property_id=kwargs['metadata']['property_id'])
            account.external_subscription_id = f'sub_new_{account.pk}'
            remote = self.remote(account)
            remote.update(status='trialing', trial_end=kwargs['trial_end'])
            remotes[remote['id']] = remote
            return remote
        with patch('stripe.Price.create', return_value=price), patch('stripe.Price.retrieve', return_value=price), \
                patch('stripe.Subscription.retrieve', side_effect=lambda identity: deepcopy(remotes[identity])), \
                patch('stripe.Subscription.create', side_effect=create) as create_mock, \
                patch('stripe.Subscription.modify') as modify:
            for _ in range(2):
                call_command('setup_individual_property_billing', *[arg for p in self.props for arg in ('--property', p.property_id)],
                    amount_minor=60000, apply=True, stdout=StringIO())
        self.assertEqual(create_mock.call_count, 2)
        for call in create_mock.call_args_list:
            self.assertEqual(call.kwargs['items'], [{'price': 'price_600', 'quantity': 1}])
            self.assertEqual(call.kwargs['trial_end'], int(self.local.trial_ends_at.timestamp()))
            self.assertEqual(call.kwargs['collection_method'], 'send_invoice')
        self.assertTrue(modify.call_args.kwargs['cancel_at_period_end'])
        self.tenant.refresh_from_db()
        self.assertEqual(self.tenant.billing_model, MODEL)

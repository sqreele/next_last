from copy import deepcopy
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from .billing.stripe_service import (
    StripeBillingError, _configure_stripe, construct_webhook_event,
    process_webhook_event, require_stripe_mode,
)
from . import tests_individual_property_billing as individual_tests


class StripeModeTests(SimpleTestCase):
    def test_settings_accept_live_and_reject_mixed_or_incomplete_configuration(self):
        import os
        from importlib import import_module
        from pathlib import Path
        import subprocess
        import sys
        cases = [
            ('live', 'sk_live_unit', 'pk_live_unit', 'whsec_unit', True),
            ('live', 'rk_live_unit', 'pk_live_unit', 'whsec_unit', True),
            ('test', 'sk_live_unit', 'pk_live_unit', 'whsec_unit', False),
            ('live', 'rk_test_unit', 'pk_live_unit', 'whsec_unit', False),
            ('live', 'sk_live_unit', 'pk_test_unit', 'whsec_unit', False),
            ('live', 'sk_live_unit', 'pk_live_unit', '', False),
            ('invalid', 'sk_test_unit', 'pk_test_unit', 'whsec_unit', False),
        ]
        for mode, secret, public, webhook, valid in cases:
            env = {**os.environ, 'STRIPE_MODE': mode, 'STRIPE_SECRET_KEY': secret,
                'STRIPE_PUBLISHABLE_KEY': public, 'STRIPE_WEBHOOK_SECRET': webhook}
            result = subprocess.run([sys.executable, '-c', 'import myLubd.settings'],
                env=env, cwd=Path(import_module('myLubd.settings').__file__).parent.parent,
                capture_output=True, timeout=20)
            with self.subTest(mode=mode, valid=valid, public_mode=public.split('_')[1]):
                self.assertEqual(result.returncode == 0, valid)

    @override_settings(STRIPE_MODE='live', STRIPE_SECRET_KEY='sk_live_unit')
    def test_live_key_is_supported_and_test_objects_are_rejected(self):
        _configure_stripe()
        require_stripe_mode({'livemode': True})
        for obj in ({'livemode': False}, {}):
            with self.assertRaises(StripeBillingError):
                require_stripe_mode(obj)

    @override_settings(STRIPE_MODE='live', STRIPE_SECRET_KEY='rk_live_unit')
    @patch('stripe.api_key')
    def test_live_restricted_key_is_supported(self, _api_key):
        import stripe

        _configure_stripe()
        self.assertEqual(stripe.api_key, 'rk_live_unit')

    @override_settings(STRIPE_MODE='test', STRIPE_SECRET_KEY='sk_live_unit')
    def test_key_must_match_explicit_mode(self):
        with self.assertRaises(StripeBillingError):
            _configure_stripe()

    @override_settings(STRIPE_MODE='test')
    def test_live_events_are_rejected_before_database_writes(self):
        with self.assertRaises(StripeBillingError):
            process_webhook_event({'id': 'evt_live', 'type': 'invoice.paid', 'livemode': True})

    @override_settings(STRIPE_MODE='live')
    def test_nested_test_invoice_is_rejected_before_database_writes(self):
        with self.assertRaises(StripeBillingError):
            process_webhook_event({'id': 'evt_live', 'type': 'invoice.paid', 'livemode': True,
                'data': {'object': {'livemode': False}}})

    @override_settings(STRIPE_MODE='live', STRIPE_WEBHOOK_SECRET='whsec_live_unit')
    @patch('stripe.Webhook.construct_event')
    def test_verified_webhook_must_match_mode(self, construct):
        construct.return_value = {'livemode': False}
        with self.assertRaises(StripeBillingError):
            construct_webhook_event(b'payload', 'signature')
        construct.assert_called_once_with(b'payload', 'signature', 'whsec_live_unit')
        construct.return_value = {'livemode': True}
        self.assertEqual(construct_webhook_event(b'payload', 'signature'), {'livemode': True})


# Reuse the exact per-Property payment/refund/isolation scenarios in live mode.
# Inherited tests provide coverage beyond simply accepting a live API key.
@override_settings(STRIPE_MODE='live', STRIPE_SECRET_KEY='sk_live_unit', STRIPE_PUBLISHABLE_KEY='pk_live_unit')
class LiveIndividualPropertyBillingTests(individual_tests.IndividualPropertyBillingTests):
    def remote(self, account):
        return {**super().remote(account), 'livemode': True}

    def invoice(self, *args, **kwargs):
        return {**super().invoice(*args, **kwargs), 'livemode': True}

    def test_subscription_identity_price_quantity_and_metadata_are_validated(self):
        from .billing.property_service import sync_subscription
        account = self.accounts[0]
        for field, value in [('customer', 'cus_other'), ('id', 'sub_other'), ('livemode', False)]:
            with self.subTest(field=field), self.assertRaises(StripeBillingError):
                sync_subscription({**self.remote(account), field: value}, account)
        remote = deepcopy(self.remote(account))
        remote['items']['data'][0]['quantity'] = 2
        with self.assertRaises(StripeBillingError):
            sync_subscription(remote, account)

    def test_rebinding_contract_cannot_reuse_old_paid_coverage(self):
        from .billing.property_service import operable_filter, sync_invoice
        from .models import Property
        account = self.accounts[0]
        sync_invoice(self.invoice(account, paid=True), account)
        account.external_subscription_id = 'sub_replacement_live'
        account.save(update_fields=['external_subscription_id'])
        self.assertFalse(Property.objects.filter(pk=account.property_id).filter(operable_filter()).exists())

    def test_binding_command_dry_run_apply_and_mismatch(self):
        from io import StringIO
        from django.core.management import call_command
        from django.core.management.base import CommandError
        from .models import BillingInvoice, PropertySubscription
        original_ids = list(PropertySubscription.objects.order_by('pk').values_list('external_subscription_id', flat=True))
        remotes = {}
        prices = {}
        args = []
        for account in self.accounts:
            remote = self.remote(account)
            remote['id'] = f'sub_live_bound_{account.pk}'
            remotes[remote['id']] = remote
            prices[account.stripe_price_id] = {**remote['items']['data'][0]['price'], 'livemode': True, 'active': True}
            args += ['--binding', f'{account.property.property_id}={remote["id"]}']
        customer = {'id': self.local.external_customer_id, 'livemode': True, 'metadata': {'tenant_id': self.tenant.tenant_id}}
        kwargs = {'tenant_id': self.tenant.tenant_id, 'customer_id': self.local.external_customer_id, 'stdout': StringIO()}
        with patch('stripe.Customer.retrieve', return_value=customer), \
                patch('stripe.Subscription.retrieve', side_effect=lambda key: remotes[key]), \
                patch('stripe.Price.retrieve', side_effect=lambda key: prices[key]), \
                patch('stripe.Subscription.create') as create, patch('stripe.Invoice.pay') as pay:
            call_command('bind_property_stripe_contracts', *args, **kwargs)
            self.assertEqual(list(PropertySubscription.objects.order_by('pk').values_list('external_subscription_id', flat=True)), original_ids)
            call_command('bind_property_stripe_contracts', *args, apply=True, **kwargs)
            self.assertEqual(set(PropertySubscription.objects.values_list('external_subscription_id', flat=True)), set(remotes))
            self.local.refresh_from_db()
            self.assertIsNone(self.local.external_subscription_id)
            self.assertFalse(BillingInvoice.objects.exists())
            create.assert_not_called()
            pay.assert_not_called()
            with self.assertRaises(CommandError):
                call_command('bind_property_stripe_contracts', *args[:-2], apply=True, **kwargs)

    def test_readiness_checks_existing_live_bindings_without_mutating(self):
        from io import StringIO
        from django.core.management import call_command
        from django.core.management.base import CommandError
        remote_company = {'id': self.local.external_subscription_id, 'customer': self.local.external_customer_id, 'livemode': True}
        remotes = {a.external_subscription_id: self.remote(a) for a in self.accounts}
        remotes[self.local.external_subscription_id] = remote_company
        with patch('stripe.Customer.retrieve', return_value={'livemode': True}), \
                patch('stripe.Subscription.retrieve', side_effect=lambda key: remotes[key]), \
                patch('stripe.Subscription.create') as create:
            call_command('check_stripe_readiness', stdout=StringIO())
            create.assert_not_called()
            remotes[self.accounts[0].external_subscription_id]['livemode'] = False
            with self.assertRaises(CommandError):
                call_command('check_stripe_readiness', stdout=StringIO())

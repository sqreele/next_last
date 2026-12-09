"""Explicit, retryable test-mode switch from one company bill to separate bills."""
import stripe
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.conf import settings

from myappLubd.models import BillingProfile, Property, PropertySubscription, Tenant
from myappLubd.billing.documents import issuer_details
from myappLubd.billing.property_service import MODEL, sync_subscription, sync_invoice
from myappLubd.billing.stripe_service import _configure_stripe, _provider_id, _value


class Command(BaseCommand):
    help = 'Prepare separate monthly THB Property invoices in Stripe test mode. Dry run by default.'

    def add_arguments(self, parser):
        parser.add_argument('--property', action='append', required=True, dest='properties')
        parser.add_argument('--amount-minor', type=int, required=True)
        parser.add_argument('--apply', action='store_true')

    def handle(self, *args, **options):
        props = list(Property.objects.filter(property_id__in=options['properties']).select_related('tenant'))
        if len(props) != len(set(options['properties'])) or not props:
            raise CommandError('Every selected Property must exist.')
        tenant = props[0].tenant
        if not tenant or any(p.tenant_id != tenant.pk for p in props):
            raise CommandError('Select Properties from exactly one Company.')
        if set(tenant.properties.values_list('pk', flat=True)) != {p.pk for p in props}:
            raise CommandError('Select all Company Properties before replacing its shared billing contract.')
        if tenant.billing_model not in {'legacy_plan', MODEL} or options['amount_minor'] <= 0:
            raise CommandError('Use a legacy or existing individual contract and a positive THB price.')
        local = tenant.subscription
        if not local.external_customer_id or not local.external_subscription_id:
            raise CommandError('This migration requires an existing bound Company contract.')
        self.stdout.write(f"{'APPLY' if options['apply'] else 'DRY RUN'}: {len(props)} separate THB {options['amount_minor'] / 100:.2f}/month contracts; preserve trial and existing invoices.")
        if not options['apply']:
            return
        _configure_stripe()
        if not settings.STRIPE_SECRET_KEY.startswith('sk_test_'):
            raise CommandError('Only Stripe test mode is supported.')
        issuer_details()
        if not BillingProfile.objects.filter(tenant=tenant).exists():
            raise CommandError('Save the Company legal billing profile first.')
        old = stripe.Subscription.retrieve(local.external_subscription_id)
        items = _value(_value(old, 'items', {}), 'data', [])
        if (_value(old, 'livemode', True) or _provider_id(_value(old, 'customer')) != local.external_customer_id
                or len(items) != 1 or _value(old, 'collection_method') != 'send_invoice'
                or _value(_value(old, 'metadata') or {}, 'tenant_id') != tenant.tenant_id):
            raise CommandError('Existing contract identity or payment method requires review.')
        product = _provider_id(_value(_value(items[0], 'price'), 'product'))
        existing = PropertySubscription.objects.filter(property__tenant=tenant).first()
        if existing:
            price = stripe.Price.retrieve(existing.stripe_price_id)
        else:
            price = stripe.Price.create(product=product, currency='thb', unit_amount=options['amount_minor'],
                recurring={'interval': 'month'},
                idempotency_key=f'individual-price-{tenant.tenant_id}-thb-{options["amount_minor"]}-v1')
        if (_value(price, 'livemode', True) or _value(price, 'currency') != 'thb'
                or _value(price, 'unit_amount') != options['amount_minor'] or not _value(price, 'active')):
            raise CommandError('The Stripe price is not the approved active test-mode THB amount.')
        for prop in props:
            with transaction.atomic():
                # Serialize setup calls; create the account before any remote
                # contract so retries and early webhooks use the same identity.
                Tenant.objects.select_for_update().get(pk=tenant.pk)
                account, _ = PropertySubscription.objects.get_or_create(property=prop, defaults={
                    'external_customer_id': local.external_customer_id, 'stripe_price_id': price.id,
                    'unit_amount_minor': options['amount_minor'], 'trial_ends_at': local.trial_ends_at})
                if (account.stripe_price_id != price.id or account.unit_amount_minor != options['amount_minor']
                        or account.external_customer_id != local.external_customer_id):
                    raise CommandError('Existing Property price differs; do not overwrite a bound contract.')
            if account.external_subscription_id:
                remote = stripe.Subscription.retrieve(account.external_subscription_id)
            else:
                trial = account.trial_ends_at
                trial_args = {'trial_end': int(trial.timestamp())} if trial and trial > timezone.now() else {}
                remote = stripe.Subscription.create(customer=account.external_customer_id,
                    items=[{'price': price.id, 'quantity': 1}], collection_method='send_invoice',
                    days_until_due=settings.BILLING_INVOICE_DAYS_UNTIL_DUE,
                    payment_settings={'payment_method_types': ['promptpay']},
                    automatic_tax={'enabled': False}, default_tax_rates=[], discounts=[],
                    description=f'StayMaint — {prop.name} — THB {options["amount_minor"] / 100:.2f}/month',
                    metadata={'tenant_id': tenant.tenant_id, 'property_id': prop.property_id, 'billing_model': MODEL},
                    idempotency_key=f'individual-property-subscription-{account.pk}-v1', **trial_args)
            account = sync_subscription(remote, account)
            invoice_id = _provider_id(_value(remote, 'latest_invoice'))
            if invoice_id:
                invoice = stripe.Invoice.retrieve(invoice_id)
                if _value(invoice, 'status') == 'draft':
                    invoice = stripe.Invoice.finalize_invoice(invoice_id, auto_advance=True,
                        idempotency_key=f'individual-property-finalize-{account.pk}-v1')
                sync_invoice(invoice, account)
            self.stdout.write(f'{prop.name}: THB {account.unit_amount_minor / 100:.2f}/month, separate contract, {account.status}')
        # Stop renewals only after every replacement is safely bound. Preserve
        # the old open invoice and avoid prorations, refunds or payment calls.
        if _value(old, 'status') not in {'canceled', 'incomplete_expired'}:
            stripe.Subscription.modify(local.external_subscription_id, cancel_at_period_end=True,
                idempotency_key=f'individual-retire-company-{tenant.tenant_id}-v1')
        with transaction.atomic():
            tenant = Tenant.objects.select_for_update().get(pk=tenant.pk)
            if PropertySubscription.objects.filter(property__in=props, external_subscription_id__isnull=False).count() != len(props):
                raise CommandError('Not all Property contracts are bound; retry setup.')
            tenant.billing_model = MODEL
            tenant.billing_currency = 'thb'
            tenant.save(update_fields=['billing_model', 'billing_currency', 'updated_at'])
            local.cancel_at_period_end = True
            local.save(update_fields=['cancel_at_period_end', 'updated_at'])
        self.stdout.write('Separate Property billing configured. Existing company invoices retained.')

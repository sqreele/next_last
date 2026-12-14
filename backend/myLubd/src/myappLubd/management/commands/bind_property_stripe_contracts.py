"""Bind explicitly prepared provider contracts without creating or charging them."""
from types import SimpleNamespace

import stripe
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from myappLubd.billing.documents import issuer_details
from myappLubd.billing.property_service import MODEL, sync_invoice, sync_subscription, validate_subscription
from myappLubd.billing.stripe_service import _configure_stripe, _provider_id, _value, require_stripe_mode
from myappLubd.models import BillingProfile, PropertySubscription, Tenant, TenantSubscription


class Command(BaseCommand):
    help = 'Validate and bind existing per-Property Stripe contracts. Dry run by default; never creates contracts or charges.'

    def add_arguments(self, parser):
        parser.add_argument('--tenant-id', required=True)
        parser.add_argument('--customer-id', required=True)
        parser.add_argument('--binding', action='append', required=True, help='PROPERTY_ID=SUBSCRIPTION_ID; specify every Company Property')
        parser.add_argument('--amount-minor', type=int, default=60000)
        parser.add_argument('--apply', action='store_true')

    def handle(self, *args, **options):
        _configure_stripe()
        issuer_details()
        tenant = Tenant.objects.get(tenant_id=options['tenant_id'])
        if tenant.billing_model != MODEL:
            raise CommandError('This command only rebinds existing independent Property billing.')
        if not BillingProfile.objects.filter(tenant=tenant).exists():
            raise CommandError('Save the legal billing profile first.')
        if options['amount_minor'] <= 0:
            raise CommandError('Amount must be positive satang.')
        pairs = [value.split('=', 1) for value in options['binding']]
        if any(len(pair) != 2 or not all(pair) for pair in pairs):
            raise CommandError('Each binding must be PROPERTY_ID=SUBSCRIPTION_ID.')
        mapping = dict(pairs)
        props = list(tenant.properties.order_by('pk'))
        if len(mapping) != len(pairs) or set(mapping) != {p.property_id for p in props}:
            raise CommandError('Specify each Company Property exactly once.')
        if len(set(mapping.values())) != len(mapping):
            raise CommandError('Every Property needs a separate subscription.')
        customer = stripe.Customer.retrieve(options['customer_id'])
        require_stripe_mode(customer)
        if _value(_value(customer, 'metadata') or {}, 'tenant_id') != tenant.tenant_id:
            raise CommandError('Stripe Customer tenant metadata does not match.')
        verified = []
        for prop in props:
            remote = stripe.Subscription.retrieve(mapping[prop.property_id])
            items = _value(_value(remote, 'items', {}), 'data', [])
            if len(items) != 1:
                raise CommandError('Every Property must have exactly one price.')
            price_id = _provider_id(_value(items[0], 'price'))
            price = stripe.Price.retrieve(price_id)
            require_stripe_mode(price)
            if not _value(price, 'active'):
                raise CommandError('Use an active Stripe price.')
            binding = SimpleNamespace(property=prop, external_customer_id=options['customer_id'],
                external_subscription_id=mapping[prop.property_id], stripe_price_id=price_id,
                currency='thb', unit_amount_minor=options['amount_minor'])
            validate_subscription(remote, binding)
            if _value(remote, 'status') not in {'trialing', 'active', 'past_due'}:
                raise CommandError('Use a current subscription, not a cancelled or incomplete contract.')
            if PropertySubscription.objects.filter(external_subscription_id=mapping[prop.property_id]).exclude(property=prop).exists():
                raise CommandError('Subscription already belongs to another Property.')
            verified.append((prop, remote, price_id))
        previous = list(PropertySubscription.objects.filter(property__tenant=tenant).order_by('pk').values(
            'property__property_id', 'external_customer_id', 'external_subscription_id', 'stripe_price_id', 'unit_amount_minor'))
        self.stdout.write(f'Previous Property bindings (retain for rollback): {previous}')
        local_before = tenant.subscription
        self.stdout.write(f'Previous Company binding: customer={local_before.external_customer_id}, subscription={local_before.external_subscription_id}')
        if not options['apply']:
            self.stdout.write(f'DRY RUN: {len(verified)} contracts verified at THB {options["amount_minor"] / 100:.2f}/month; no changes.')
            return
        with transaction.atomic():
            Tenant.objects.select_for_update().get(pk=tenant.pk)
            local = TenantSubscription.objects.select_for_update().get(tenant=tenant)
            # The former shared subscription remains in historical documents.
            # Stop looking it up using the newly configured provider credentials.
            local.external_customer_id = options['customer_id']
            local.external_subscription_id = None
            local.save(update_fields=['external_customer_id', 'external_subscription_id', 'updated_at'])
            for prop, remote, price_id in verified:
                account, _ = PropertySubscription.objects.update_or_create(property=prop, defaults={
                    'external_customer_id': options['customer_id'], 'external_subscription_id': _provider_id(remote),
                    'stripe_price_id': price_id, 'unit_amount_minor': options['amount_minor'], 'currency': 'thb'})
                account = sync_subscription(remote, account)
                invoice_id = _provider_id(_value(remote, 'latest_invoice'))
                if invoice_id:
                    sync_invoice(stripe.Invoice.retrieve(invoice_id), account)
        self.stdout.write(self.style.SUCCESS(f'{len(verified)} Property contracts bound. Historical invoices preserved; no provider mutations made.'))

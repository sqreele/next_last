"""Independent PromptPay contracts; payment of one Property never pays another."""
from types import SimpleNamespace

import stripe
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from ..models import BillingInvoice, BillingInvoiceAllocation, PropertySubscription
from .documents import snapshot_invoice
from .stripe_service import (
    StripeBillingError, _configure_stripe, mode_matches, _invoice_subscription_id, _provider_id,
    _subscription_period, _timestamp_to_datetime, _value, map_stripe_status,
)

MODEL = 'property_individual_v1'


def invoice_binding(account):
    return SimpleNamespace(tenant=account.property.tenant, tenant_id=account.property.tenant_id,
        external_customer_id=account.external_customer_id,
        external_subscription_id=account.external_subscription_id)


def validate_subscription(remote, account):
    metadata = _value(remote, 'metadata') or {}
    items = _value(_value(remote, 'items', {}), 'data', [])
    if (not mode_matches(remote)
            or _provider_id(_value(remote, 'customer')) != account.external_customer_id
            or (account.external_subscription_id and _provider_id(remote) != account.external_subscription_id)
            or _value(metadata, 'tenant_id') != account.property.tenant.tenant_id
            or _value(metadata, 'property_id') != account.property.property_id
            or _value(metadata, 'billing_model') != MODEL
            or _value(remote, 'collection_method') != 'send_invoice'
            or len(items) != 1 or _value(items[0], 'quantity') != 1):
        raise StripeBillingError('property_subscription_mismatch', 'Property contract identity does not match.')
    price = _value(items[0], 'price') or {}
    recurring = _value(price, 'recurring') or {}
    if (_provider_id(price) != account.stripe_price_id
            or _value(price, 'currency') != account.currency
            or _value(price, 'unit_amount') != account.unit_amount_minor
            or _value(recurring, 'interval') != 'month'
            or _value(recurring, 'interval_count', 1) != 1):
        raise StripeBillingError('property_price_mismatch', 'Property contract price does not match.')


@transaction.atomic
def sync_subscription(remote, account):
    account = PropertySubscription.objects.select_for_update(of=('self',)).select_related('property__tenant').get(pk=account.pk)
    validate_subscription(remote, account)
    account.external_subscription_id = _provider_id(remote)
    account.status = map_stripe_status(_value(remote, 'status'))
    account.trial_ends_at = _timestamp_to_datetime(_value(remote, 'trial_end'))
    account.provider_period_end_at = _timestamp_to_datetime(_subscription_period(remote, 'current_period_end'))
    account.cancel_at_period_end = bool(_value(remote, 'cancel_at_period_end', False))
    account.save()
    return account


@transaction.atomic
def sync_invoice(invoice, account):
    # The snapshot binds both customer and exact subscription before writing.
    document = snapshot_invoice(invoice, invoice_binding(account))
    if document is None:
        return None
    expected_manifest = [{'property_id': account.property.property_id, 'name': account.property.name}]
    if not document.property_manifest:
        document.property_manifest = expected_manifest
        document.quantity = 1
        document.unit_amount_minor = account.unit_amount_minor
        document.save(update_fields=['property_manifest', 'quantity', 'unit_amount_minor'])
    elif [row['property_id'] for row in document.property_manifest] != [account.property.property_id]:
        raise StripeBillingError('property_invoice_mismatch', 'Invoice is allocated to a different Property.')
    document.credited_minor = max(document.credited_minor,
        sum(int(_value(invoice, key, 0) or 0) for key in (
            'pre_payment_credit_notes_amount', 'post_payment_credit_notes_amount')))
    document.save(update_fields=['credited_minor'])
    # Free trial invoices do not earn paid access. Only validated recurring
    # price lines on a paid invoice establish that Property's service period.
    if document.paid_at and document.total_minor >= account.unit_amount_minor:
        for index, line in enumerate(document.lines):
            start, end = line.get('period_start'), line.get('period_end')
            if (line.get('price_id') == account.stripe_price_id
                    and line.get('amount_minor', 0) >= account.unit_amount_minor
                    and start and end and end > start):
                BillingInvoiceAllocation.objects.get_or_create(invoice=document,
                    property=account.property, line_id=f'property-{index}', defaults={
                        'period_start_at': _timestamp_to_datetime(start),
                        'period_end_at': _timestamp_to_datetime(end), 'paid_at': document.paid_at})
    return document


def dispatch_event(event_type, obj):
    """Return False only when an event belongs to a different billing flow."""
    credit_invoice = None
    if event_type in {'credit_note.created', 'credit_note.updated', 'credit_note.voided', 'charge.refunded'}:
        invoice_id = _provider_id(_value(obj, 'invoice'))
        if invoice_id:
            credit_invoice = stripe.Invoice.retrieve(invoice_id)
    subscription_id = (_provider_id(obj) if event_type.startswith('customer.subscription.')
        else _invoice_subscription_id(credit_invoice or obj))
    metadata = _value(obj, 'metadata') or {}
    query = Q(external_subscription_id=subscription_id) if subscription_id else Q(pk__in=[])
    if _value(metadata, 'billing_model') == MODEL and _value(metadata, 'property_id'):
        query |= Q(property__property_id=_value(metadata, 'property_id'))
    account = PropertySubscription.objects.select_related('property__tenant').filter(query).first()
    if account is None:
        if _value(metadata, 'billing_model') == MODEL:
            raise StripeBillingError('property_subscription_missing', 'Property billing account is not configured.')
        return False
    if credit_invoice is not None:
        document = sync_invoice(credit_invoice, account)
        if document and event_type == 'charge.refunded':
            document.credited_minor = max(document.credited_minor, int(_value(obj, 'amount_refunded', 0) or 0))
            document.save(update_fields=['credited_minor'])
    elif event_type.startswith('customer.subscription.'):
        sync_subscription(stripe.Subscription.retrieve(_provider_id(obj)), account)
    elif event_type in {'invoice.finalized', 'invoice.paid', 'invoice.payment_failed',
                        'invoice.voided', 'invoice.marked_uncollectible', 'invoice.created'}:
        invoice = stripe.Invoice.retrieve(_provider_id(obj))
        sync_subscription(stripe.Subscription.retrieve(account.external_subscription_id), account)
        sync_invoice(invoice, account)
    return True


def refresh_invoices(tenant):
    _configure_stripe()
    for account in PropertySubscription.objects.filter(property__tenant=tenant).select_related('property__tenant'):
        if not account.external_subscription_id:
            continue
        sync_subscription(stripe.Subscription.retrieve(account.external_subscription_id), account)
        invoices = stripe.Invoice.list(customer=account.external_customer_id,
            subscription=account.external_subscription_id, limit=100)
        for invoice in invoices.auto_paging_iter():
            if _value(invoice, 'status') != 'draft':
                sync_invoice(invoice, account)
    # The former company contract can still have historical unpaid bills.
    from .documents import snapshot_invoice
    local = tenant.subscription
    if local.external_subscription_id:
        for invoice in stripe.Invoice.list(customer=local.external_customer_id,
                subscription=local.external_subscription_id, limit=100).auto_paging_iter():
            if _value(invoice, 'status') != 'draft':
                snapshot_invoice(invoice, local)


def operable_filter(at=None):
    at = at or timezone.now()
    paid = BillingInvoiceAllocation.objects.filter(
        paid_at__isnull=False, period_start_at__lte=at, period_end_at__gt=at,
        invoice__status='paid', invoice__credited_minor=0,
        invoice__provider_subscription_id=F('property__individual_subscription__external_subscription_id'),
    ).values('property_id')
    return Q(individual_subscription__trial_ends_at__gt=at,
             individual_subscription__status='trialing') | Q(pk__in=paid)


def overview(tenant):
    from .documents import document_summary
    rows = []
    for account in PropertySubscription.objects.filter(property__tenant=tenant).select_related('property'):
        invoice = BillingInvoice.objects.filter(tenant=tenant,
            provider_subscription_id=account.external_subscription_id, status='open').order_by('-issued_at').first()
        rows.append({'property_id': account.property.property_id, 'name': account.property.name,
            'status': account.status, 'currency': account.currency.upper(),
            'unit_amount_minor': account.unit_amount_minor,
            'next_billing_at': (account.trial_ends_at or account.provider_period_end_at).isoformat()
                if account.trial_ends_at or account.provider_period_end_at else None,
            'invoice': document_summary(invoice) if invoice else None})
    return {'tenant_id': tenant.tenant_id, 'name': tenant.name, 'billing_model': MODEL, 'timezone': tenant.timezone,
            'property_subscriptions': rows}

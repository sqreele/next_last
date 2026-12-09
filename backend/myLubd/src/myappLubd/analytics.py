"""Verified events and atomic, at-most-once browser delivery. Never call Google here."""
import logging
import os
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .conversion_tracking.models import ConversionReceipt

logger = logging.getLogger(__name__)


def record_signup(user):
    # Only call after a registration transaction actually creates the account.
    # Identity linking, login, and property access checks are NOT registration.
    if os.getenv('APP_ENV') != 'production':
        return
    ConversionReceipt.objects.get_or_create(
        source=f'signup:{user.pk}', defaults={'event': 'sign_up', 'user': user},
    )


def record_stripe_payment(event):
    """Called after verified webhook dispatch; test, free and offline payments excluded."""
    if os.getenv('APP_ENV') != 'production' or event.get('type') != 'invoice.paid':
        return
    invoice = event.get('data', {}).get('object', {})
    if (event.get('livemode') is not True or invoice.get('livemode') is not True
            or invoice.get('status') != 'paid' or invoice.get('paid_out_of_band') is not False
            or invoice.get('amount_paid', 0) <= 0 or invoice.get('currency') not in {'usd', 'thb'}):
        return
    # This lookup follows successful billing validation. No browser-supplied
    # tenant, price, success query parameter, or checkout redirect is trusted.
    from .models import BillingInvoice, TenantSubscription
    document = BillingInvoice.objects.filter(
        provider_invoice_id=invoice.get('id'), status='paid', paid_at__isnull=False,
        amount_paid_minor=invoice['amount_paid'], currency=invoice['currency'],
    ).first()
    tenant_id = document.tenant_id if document else None
    if not tenant_id:
        from .billing.stripe_service import _invoice_subscription_id
        local = TenantSubscription.objects.filter(
            external_customer_id=invoice.get('customer'),
            external_subscription_id=_invoice_subscription_id(invoice),
        ).first()
        tenant_id = local.tenant_id if local else None
    if not tenant_id:
        return
    ConversionReceipt.objects.get_or_create(source=f"stripe:{invoice['id']}", defaults={
        'event': 'purchase', 'tenant_id': tenant_id,
        'payment': {'transaction_id': invoice['id'], 'value': invoice['amount_paid'] / 100,
                    'currency': invoice['currency'].upper()},
    })


def safely_record(operation, *args):
    # Receipt failures must not break registration or billing. Logs contain no payload.
    try:
        with transaction.atomic():
            operation(*args)
    except Exception:
        logger.warning('Conversion receipt could not be recorded')


class ConversionEventsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if os.getenv('APP_ENV') != 'production':
            return Response({'events': []})
        from .tenancy import get_billing_tenants
        requested = request.data.get('channels', {})
        if not isinstance(requested, dict):
            return Response({'events': []}, status=400)
        scope = Q(user=request.user) | Q(tenant__in=get_billing_tenants(request.user))
        eligible = Q(pk__in=[])
        for event_name in ('sign_up', 'purchase'):
            channels = requested.get(event_name, [])
            if isinstance(channels, list):
                for channel in ('analytics', 'ads'):
                    if channel in channels:
                        eligible |= Q(event=event_name, **{f'{channel}_claimed': False})
        result = []
        with transaction.atomic():
            receipts = ConversionReceipt.objects.select_for_update().filter(
                scope, eligible, created_at__gte=timezone.now() - timedelta(hours=24),
            ).order_by('created_at')[:50]
            for receipt in receipts:
                channels = []
                requested_channels = requested.get(receipt.event, [])
                if not isinstance(requested_channels, list):
                    continue
                for channel in ('analytics', 'ads'):
                    field = f'{channel}_claimed'
                    if channel in requested_channels and not getattr(receipt, field):
                        setattr(receipt, field, True)
                        channels.append(channel)
                if channels:
                    receipt.save(update_fields=[f'{channel}_claimed' for channel in channels])
                    result.append({'id': str(receipt.id), 'event': receipt.event,
                                   'payment': receipt.payment, 'channels': channels})
        response = Response({'events': result})
        response['Cache-Control'] = 'private, no-store'
        return response

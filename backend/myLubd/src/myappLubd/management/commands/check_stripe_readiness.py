"""Read-only checks of provider bindings before enabling billing traffic."""
import stripe
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from myappLubd.billing.documents import issuer_details
from myappLubd.billing.property_service import validate_subscription
from myappLubd.billing.stripe_service import _configure_stripe, require_stripe_mode
from myappLubd.models import PropertySubscription, TenantSubscription


class Command(BaseCommand):
    help = 'Read-only Stripe mode, issuer, webhook and subscription binding checks. Never creates or charges anything.'

    def handle(self, *args, **options):
        errors = []
        try:
            _configure_stripe()
            issuer_details()
        except Exception as exc:
            raise CommandError('Stripe key or legal issuer is not configured correctly.') from exc
        if not settings.STRIPE_WEBHOOK_SECRET:
            errors.append('Webhook signing secret is missing.')
        for local in TenantSubscription.objects.exclude(external_customer_id='').exclude(external_customer_id__isnull=True):
            try:
                require_stripe_mode(stripe.Customer.retrieve(local.external_customer_id))
                if local.external_subscription_id:
                    remote = stripe.Subscription.retrieve(local.external_subscription_id)
                    require_stripe_mode(remote)
                    customer = remote.get('customer')
                    if not isinstance(customer, str):
                        customer = customer.get('id') if customer else None
                    if customer != local.external_customer_id:
                        raise ValueError('Customer mismatch')
            except Exception:
                errors.append(f'Company binding {local.pk} cannot be verified in the configured mode; prepare matching Stripe IDs.')
        for account in PropertySubscription.objects.select_related('property__tenant'):
            try:
                if not account.external_subscription_id:
                    raise ValueError('Missing subscription')
                validate_subscription(stripe.Subscription.retrieve(account.external_subscription_id), account)
            except Exception:
                errors.append(f'Property binding {account.pk} cannot be verified in the configured mode; prepare matching Stripe IDs and price.')
        if errors:
            raise CommandError('\n'.join(errors))
        self.stdout.write(self.style.SUCCESS(
            f'Stripe {settings.STRIPE_MODE} bindings and local prerequisites verified. '
            'Verify account activation, live webhook delivery and a complete payment separately.'
        ))

from django.db import models, transaction
from django.contrib.auth.models import AbstractUser
from django.utils import timezone
from django.utils.crypto import constant_time_compare
from django.utils.crypto import get_random_string
from django.core.validators import FileExtensionValidator, MinValueValidator, MaxValueValidator, RegexValidator
from django.core.exceptions import ValidationError
from django.db.models import Q  # ✅ PERFORMANCE OPTIMIZATION: Import Q for partial indexes
from django.db.utils import ProgrammingError
from PIL import Image
from io import BytesIO
import os
import requests
import builtins
from django.core.files.base import ContentFile
from pathlib import Path
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from django.conf import settings
import logging
import hashlib
import secrets
import uuid

# Set up logger
logger = logging.getLogger(__name__)

# Custom User Model with property fields
class User(AbstractUser):
    property_name = models.CharField(max_length=255, blank=True, null=True, help_text="Name of the property this user belongs to")
    property_id = models.CharField(max_length=50, blank=True, null=True, help_text="ID of the property this user belongs to")

    def get_human_display_name(self):
        """Return a presentation label without treating it as identity."""
        return (
            self.get_full_name().strip()
            or (self.email or '').strip()
            or (self.get_username() or '').strip()
        )

    def __str__(self):
        return self.get_human_display_name()
    
    class Meta:
        pass


class AuthIdentity(models.Model):
    """Durable external identity binding for a canonical Django user."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='auth_identities',
        db_index=False,
    )
    issuer = models.CharField(max_length=512)
    subject = models.CharField(max_length=512)
    email_at_link = models.EmailField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['issuer', 'subject']
        constraints = [
            models.UniqueConstraint(
                fields=['issuer', 'subject'],
                name='unique_auth_identity_issuer_subject',
            ),
        ]
        indexes = [
            models.Index(fields=['user'], name='auth_identity_user_idx'),
        ]
        verbose_name_plural = 'Auth identities'

    def __str__(self):
        return self.user.get_human_display_name() or self.subject


class Tenant(models.Model):
    """Commercial SaaS account that owns one or more hotel properties."""

    STATUS_CHOICES = [
        ('trialing', 'Trialing'),
        ('active', 'Active'),
        ('past_due', 'Past Due'),
        ('suspended', 'Suspended'),
        ('cancelled', 'Cancelled'),
    ]

    tenant_id = models.CharField(max_length=16, unique=True, blank=True, editable=False)
    name = models.CharField(max_length=255, unique=True)
    slug = models.SlugField(max_length=80, unique=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='trialing', db_index=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_tenants',
    )
    billing_email = models.EmailField(blank=True, null=True)
    billing_model = models.CharField(max_length=32, default='legacy_plan', choices=[('legacy_plan', 'Legacy plan'), ('property_quantity_v1', 'Per property'), ('property_individual_v1', 'Separate property invoices')])
    billing_currency = models.CharField(max_length=3, blank=True, default='')
    timezone = models.CharField(max_length=64, default='Asia/Bangkok')
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        indexes = [
            models.Index(fields=['tenant_id']),
            models.Index(fields=['slug']),
            models.Index(fields=['status']),
        ]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.tenant_id:
            self.tenant_id = f"T{get_random_string(length=8, allowed_chars='0123456789ABCDEF')}"
        if not self.slug:
            from django.utils.text import slugify

            base = slugify(self.name)[:70] or self.tenant_id.lower()
            candidate = base
            suffix = 1
            while Tenant.objects.filter(slug=candidate).exclude(pk=self.pk).exists():
                suffix += 1
                candidate = f"{base[:70 - len(str(suffix)) - 1]}-{suffix}"
            self.slug = candidate
        super().save(*args, **kwargs)


class SubscriptionPlan(models.Model):
    """Public/commercial plan definition and its hard product limits."""

    INTERVAL_CHOICES = [
        ('monthly', 'Monthly'),
        ('annual', 'Annual'),
    ]

    code = models.SlugField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, null=True)
    monthly_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    billing_interval = models.CharField(max_length=20, choices=INTERVAL_CHOICES, default='monthly')
    max_properties = models.PositiveIntegerField(default=1)
    max_users = models.PositiveIntegerField(default=10)
    max_monthly_work_orders = models.PositiveIntegerField(default=500)
    max_assets = models.PositiveIntegerField(default=250)
    max_storage_mb = models.PositiveIntegerField(default=10240)
    max_pm_schedules = models.PositiveIntegerField(default=100)
    allow_offline_mode = models.BooleanField(default=False)
    allow_advanced_analytics = models.BooleanField(default=False)
    allow_api_access = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    features = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['sort_order', 'monthly_price', 'name']
        indexes = [
            models.Index(fields=['code']),
            models.Index(fields=['is_active', 'sort_order']),
        ]

    def __str__(self):
        return self.name


class TenantSubscription(models.Model):
    """Current billing state for a tenant."""

    STATUS_CHOICES = [
        ('trialing', 'Trialing'),
        ('active', 'Active'),
        ('past_due', 'Past Due'),
        ('cancelled', 'Cancelled'),
        ('suspended', 'Suspended'),
    ]

    tenant = models.OneToOneField(Tenant, on_delete=models.CASCADE, related_name='subscription')
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.PROTECT, related_name='subscriptions')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='trialing', db_index=True)
    current_period_start = models.DateField(null=True, blank=True)
    current_period_end = models.DateField(null=True, blank=True)
    trial_ends_at = models.DateTimeField(null=True, blank=True)
    grace_period_ends_at = models.DateTimeField(null=True, blank=True)
    external_customer_id = models.CharField(max_length=255, blank=True, null=True)
    external_subscription_id = models.CharField(max_length=255, blank=True, null=True)
    cancel_at_period_end = models.BooleanField(default=False)
    stripe_subscription_item_id = models.CharField(max_length=255, null=True, blank=True, unique=True)
    stripe_price_id = models.CharField(max_length=255, blank=True)
    billing_quantity = models.PositiveIntegerField(default=0)
    desired_quantity = models.PositiveIntegerField(default=0)
    paid_quantity = models.PositiveIntegerField(default=0)
    collection_method = models.CharField(max_length=30, blank=True)
    payment_method_type = models.CharField(max_length=20, blank=True)
    billing_revision = models.PositiveIntegerField(default=0)
    provider_period_start_at = models.DateTimeField(null=True, blank=True)
    provider_period_end_at = models.DateTimeField(null=True, blank=True)
    paid_through_at = models.DateTimeField(null=True, blank=True)
    reconciliation_status = models.CharField(max_length=30, default='legacy')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['tenant__name']
        constraints = [
            models.UniqueConstraint(
                fields=['external_customer_id'],
                condition=Q(external_customer_id__isnull=False),
                name='unique_nonnull_stripe_customer',
            ),
            models.UniqueConstraint(
                fields=['external_subscription_id'],
                condition=Q(external_subscription_id__isnull=False),
                name='unique_nonnull_stripe_subscription',
            ),
        ]
        indexes = [
            models.Index(fields=['status']),
            models.Index(fields=['current_period_end']),
        ]

    def __str__(self):
        return f"{self.tenant.name} - {self.plan.name}"

    @property
    def is_entitled(self):
        # Preserve the compatibility property without maintaining a second,
        # divergent billing decision implementation.
        from .entitlements import get_tenant_entitlement

        return get_tenant_entitlement(self.tenant).can_write

    def get_limit(self, key):
        return getattr(self.plan, key, None)

    def check_limit(self, key, current_value, increment=1):
        limit = self.get_limit(key)
        if limit is None:
            return True, None
        allowed = current_value + increment <= limit
        return allowed, limit


class BillingWebhookEvent(models.Model):
    """Minimal durable receipt for idempotent provider webhook processing."""

    STATUS_CHOICES = [
        ('processing', 'Processing'),
        ('processed', 'Processed'),
        ('failed', 'Failed'),
    ]

    provider = models.CharField(max_length=32)
    event_id = models.CharField(max_length=255)
    event_type = models.CharField(max_length=255)
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='processing')
    error_code = models.CharField(max_length=64, blank=True, null=True)

    class Meta:
        ordering = ['-received_at']
        constraints = [
            models.UniqueConstraint(
                fields=['provider', 'event_id'],
                name='unique_billing_provider_event',
            ),
        ]
        indexes = [
            models.Index(fields=['provider', 'status'], name='billing_event_status_idx'),
        ]


class BillingIssuerSettings(models.Model):
    """One platform-wide legal issuer; issued invoices keep their own snapshot."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    legal_name = models.CharField('ชื่อผู้ออกบิล / Legal name', max_length=255)
    address = models.TextField('ที่อยู่ / Address', max_length=2000)
    tax_id = models.CharField(
        'เลขประจำตัวผู้เสียภาษี / Tax ID', max_length=13,
        validators=[RegexValidator(r'^[0-9]{13}$', 'กรอกเลขประจำตัวผู้เสียภาษี 13 หลัก / Enter 13 digits.')],
        help_text='เลขของผู้ออกบิล ไม่ใช่สถานะการจด VAT / This does not indicate VAT registration.',
    )
    email = models.EmailField('อีเมลติดต่อเรื่องบิล / Billing email')
    updated_at = models.DateTimeField('แก้ไขล่าสุด / Updated at', auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='billing_issuer_settings_updates', editable=False,
        verbose_name='แก้ไขโดย / Updated by',
    )

    class Meta:
        verbose_name = 'ข้อมูลผู้ออกบิล / Billing issuer'
        verbose_name_plural = 'ข้อมูลผู้ออกบิล / Billing issuer'
        constraints = [models.CheckConstraint(check=Q(id=1), name='billing_issuer_singleton')]

    def clean(self):
        super().clean()
        for field in ('legal_name', 'address', 'tax_id', 'email'):
            value = str(getattr(self, field) or '').strip()
            setattr(self, field, value)
            if not value:
                raise ValidationError({field: 'กรุณากรอกข้อมูล / This field is required.'})

    def __str__(self):
        return self.legal_name


class BillingProfile(models.Model):
    """Customer identity used on future commercial documents, never a VAT registration."""

    tenant = models.OneToOneField(Tenant, on_delete=models.CASCADE, related_name='billing_profile')
    legal_name = models.CharField(max_length=255)
    address = models.TextField(max_length=2000)
    tax_id = models.CharField(max_length=13, blank=True)
    branch = models.CharField(max_length=100, blank=True)
    email = models.EmailField()
    updated_at = models.DateTimeField(auto_now=True)


class BillingInvoice(models.Model):
    """Immutable document details with provider-authoritative payment status.

    Amounts are integer minor units. Neither this document nor its receipt is a
    VAT tax invoice. Identity and line snapshots survive later profile edits.
    """

    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT, related_name='billing_invoices')
    provider_invoice_id = models.CharField(max_length=255, unique=True)
    provider_subscription_id = models.CharField(max_length=255)
    provider_number = models.CharField(max_length=255, blank=True)
    issuer = models.JSONField()
    customer = models.JSONField()
    lines = models.JSONField(default=list)
    currency = models.CharField(max_length=3, default='thb')
    total_minor = models.BigIntegerField()
    amount_paid_minor = models.PositiveBigIntegerField(default=0)
    amount_due_minor = models.PositiveBigIntegerField(default=0)
    amount_remaining_minor = models.PositiveBigIntegerField(default=0)
    status = models.CharField(max_length=30)
    issued_at = models.DateTimeField()
    due_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    billing_revision = models.PositiveIntegerField(default=0)
    quantity = models.PositiveIntegerField(default=0)
    unit_amount_minor = models.PositiveBigIntegerField(default=0)
    purpose = models.CharField(max_length=20, default='renewal')
    property_manifest = models.JSONField(default=list)
    credited_minor = models.PositiveBigIntegerField(default=0)
    receipt_email_sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-issued_at', '-pk']

    @property
    def number(self):
        return f'INV-{self.pk:08d}'

    @property
    def receipt_number(self):
        return f'RCT-{self.pk:08d}' if self.paid_at else None


class BillingPrice(models.Model):
    """Explicit approved catalog. No exchange-rate guesses or live setup in migrations."""
    currency = models.CharField(max_length=3, choices=[('usd', 'USD'), ('thb', 'THB')], unique=True)
    stripe_product_id = models.CharField(max_length=255)
    stripe_price_id = models.CharField(max_length=255, unique=True)
    unit_amount_minor = models.PositiveBigIntegerField()
    is_active = models.BooleanField(default=True)
    livemode = models.BooleanField(default=False)

    class Meta:
        constraints = [models.CheckConstraint(
            check=(Q(currency='usd', unit_amount_minor=2000) | Q(currency='thb', unit_amount_minor__gt=0)),
            name='company_price_exact_currency_amount',
        )]


class BillingChange(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT, related_name='billing_changes')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    action = models.CharField(max_length=20)
    state = models.CharField(max_length=30, default='quoted', db_index=True)
    revision = models.PositiveIntegerField()
    before_manifest = models.JSONField(default=list)
    after_manifest = models.JSONField(default=list)
    draft = models.JSONField(default=dict)
    price = models.ForeignKey(BillingPrice, on_delete=models.PROTECT)
    payment_method = models.CharField(max_length=20)
    quote = models.JSONField(default=dict)
    proration_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    confirmed_at = models.DateTimeField(null=True, blank=True)
    lease_until = models.DateTimeField(null=True, blank=True)
    provider_invoice_id = models.CharField(max_length=255, blank=True)
    checkout_session_id = models.CharField(max_length=255, blank=True)
    hosted_url = models.URLField(max_length=2000, blank=True)
    error_code = models.CharField(max_length=100, blank=True)
    attempts = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(
            fields=['tenant'], condition=Q(state__in=['applying', 'awaiting_payment']),
            name='one_inflight_company_billing_change',
        )]


class PropertyBillingEnrollment(models.Model):
    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT)
    property = models.OneToOneField('Property', on_delete=models.PROTECT, related_name='billing_enrollment')
    subscription = models.ForeignKey(TenantSubscription, on_delete=models.PROTECT, related_name='property_enrollments')
    state = models.CharField(max_length=30, default='unreviewed')
    effective_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    paid_through_at = models.DateTimeField(null=True, blank=True)
    paid_subscription_id = models.CharField(max_length=255, blank=True)
    revision = models.PositiveIntegerField(default=0)


class PropertySubscription(models.Model):
    """One independently payable monthly Stripe contract for one Property."""

    property = models.OneToOneField('Property', on_delete=models.PROTECT, related_name='individual_subscription')
    external_customer_id = models.CharField(max_length=255)
    external_subscription_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    stripe_price_id = models.CharField(max_length=255)
    unit_amount_minor = models.PositiveBigIntegerField()
    currency = models.CharField(max_length=3, default='thb')
    status = models.CharField(max_length=30, default='pending')
    trial_ends_at = models.DateTimeField(null=True, blank=True)
    provider_period_end_at = models.DateTimeField(null=True, blank=True)
    cancel_at_period_end = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.CheckConstraint(check=models.Q(unit_amount_minor__gt=0), name='individual_property_price_positive')]


class BillingInvoiceAllocation(models.Model):
    invoice = models.ForeignKey(BillingInvoice, on_delete=models.PROTECT, related_name='allocations')
    property = models.ForeignKey('Property', on_delete=models.PROTECT)
    line_id = models.CharField(max_length=255)
    period_start_at = models.DateTimeField()
    period_end_at = models.DateTimeField()
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['invoice', 'property', 'line_id'], name='unique_property_invoice_coverage')]


class TenantMembership(models.Model):
    """A user's role inside a tenant plus optional property-level access."""

    ROLE_CHOICES = [
        ('company_admin', 'Company Admin'),
        ('property_admin', 'Property Admin'),
        ('owner', 'Owner'),
        ('admin', 'Admin'),
        ('manager', 'Manager'),
        ('supervisor', 'Supervisor'),
        ('technician', 'Technician'),
        ('viewer', 'Viewer'),
        ('billing', 'Billing'),
    ]

    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE, related_name='memberships')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='tenant_memberships')
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='technician')
    is_active = models.BooleanField(default=True, db_index=True)
    can_manage_company_billing = models.BooleanField(default=False)
    properties = models.ManyToManyField('Property', related_name='tenant_memberships', blank=True)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sent_tenant_invitations',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['tenant__name', 'user__username']
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'user'], name='unique_user_membership_per_tenant'),
        ]
        indexes = [
            models.Index(fields=['tenant', 'role']),
            models.Index(fields=['user', 'is_active']),
        ]

    def __str__(self):
        return f"{self.user} @ {self.tenant} ({self.role})"

    @property
    def can_manage_tenant(self):
        if self.tenant.billing_model == 'property_quantity_v1':
            return self.role == 'company_admin'
        return self.role in {'owner', 'admin', 'billing', 'company_admin'}


class PlatformMembership(models.Model):
    """An internal StayMaint role, deliberately independent of tenant access."""

    ROLE_PLATFORM_SUPER_ADMIN = 'platform_super_admin'
    ROLE_PLATFORM_BILLING_ADMIN = 'platform_billing_admin'
    ROLE_PLATFORM_SUPPORT = 'platform_support'
    ROLE_CHOICES = [
        (ROLE_PLATFORM_SUPER_ADMIN, 'Platform super admin'),
        (ROLE_PLATFORM_BILLING_ADMIN, 'Platform billing admin'),
        (ROLE_PLATFORM_SUPPORT, 'Platform support'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='platform_memberships',
    )
    role = models.CharField(max_length=32, choices=ROLE_CHOICES)
    is_active = models.BooleanField(default=True, db_index=True)
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='granted_platform_memberships',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['user__username', 'role']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'role'],
                name='unique_user_platform_membership_role',
            ),
        ]
        indexes = [
            models.Index(fields=['user', 'is_active'], name='platform_member_active_idx'),
        ]

    def __str__(self):
        return f'{self.user} ({self.role})'


class TenantInvitation(models.Model):
    """Time-limited, hash-only invitation to one tenant membership."""

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='invitations',
    )
    email = models.EmailField()
    role = models.CharField(max_length=20, choices=TenantMembership.ROLE_CHOICES)
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_tenant_invitations',
    )
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='accepted_tenant_invitations',
    )
    properties = models.ManyToManyField(
        'Property',
        related_name='tenant_invitations',
        blank=True,
    )
    token_hash = models.CharField(max_length=64, unique=True, editable=False)
    expires_at = models.DateTimeField(db_index=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            # Phase A intentionally permits only one unresolved invitation for
            # an email globally. Before public multi-organization launch this
            # MVP constraint must become tenant-scoped.
            models.UniqueConstraint(
                fields=['email'],
                condition=models.Q(accepted_at__isnull=True, revoked_at__isnull=True),
                name='unique_pending_invitation_email',
            ),
            models.CheckConstraint(
                check=(
                    models.Q(accepted_at__isnull=True, accepted_by__isnull=True)
                    | models.Q(accepted_at__isnull=False, accepted_by__isnull=False)
                ),
                name='invitation_acceptance_actor_consistent',
            ),
            models.CheckConstraint(
                check=(
                    models.Q(accepted_at__isnull=True)
                    | models.Q(revoked_at__isnull=True)
                ),
                name='invitation_not_accepted_and_revoked',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'created_at'], name='tenant_invite_created_idx'),
        ]

    def __str__(self):
        return f'{self.email} -> {self.tenant} ({self.role})'

    def save(self, *args, **kwargs):
        self.email = self.normalize_email(self.email)
        super().save(*args, **kwargs)

    @staticmethod
    def normalize_email(value):
        normalized = User.objects.normalize_email(str(value or '').strip())
        return normalized.casefold()

    @staticmethod
    def hash_token(token):
        return hashlib.sha256(str(token or '').encode('utf-8')).hexdigest()

    def issue_token(self):
        token = secrets.token_urlsafe(32)
        self.token_hash = self.hash_token(token)
        return token

    def matches_token(self, token):
        return constant_time_compare(self.token_hash, self.hash_token(token))

    @property
    def status(self):
        if self.accepted_at is not None:
            return 'accepted'
        if self.revoked_at is not None:
            return 'revoked'
        if self.expires_at <= timezone.now():
            return 'expired'
        return 'pending'


class UsageMetric(models.Model):
    """Periodic usage snapshot used for limits, billing, and analytics."""

    tenant = models.ForeignKey(Tenant, on_delete=models.CASCADE, related_name='usage_metrics')
    period_start = models.DateField()
    period_end = models.DateField()
    property_count = models.PositiveIntegerField(default=0)
    active_user_count = models.PositiveIntegerField(default=0)
    work_order_count = models.PositiveIntegerField(default=0)
    asset_count = models.PositiveIntegerField(default=0)
    pm_schedule_count = models.PositiveIntegerField(default=0)
    storage_mb = models.PositiveIntegerField(default=0)
    calculated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-period_start']
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'period_start', 'period_end'], name='unique_usage_period_per_tenant'),
        ]
        indexes = [
            models.Index(fields=['tenant', 'period_start']),
        ]

    def __str__(self):
        return f"{self.tenant} usage {self.period_start} - {self.period_end}"


class PreventiveMaintenance(models.Model):
    FREQUENCY_CHOICES = [
        ('daily', 'Daily'),
        ('weekly', 'Weekly'),
        ('monthly', 'Monthly'),
        ('quarterly', 'Quarterly'),
        ('semi_annual', 'Semi-Annual'),
        ('annual', 'Annual'),
        ('custom', 'Custom'),
    ]

    # Maximum image dimensions
    MAX_SIZE = (400, 400)
    job = models.ForeignKey('Job', on_delete=models.SET_NULL, null=True, blank=True)
    recurrence_source_job = models.OneToOneField(
        'Job', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='next_machine_pm',
        help_text='Completed machine work order that scheduled this PM occurrence',
    )
    recurrence_source_pm = models.OneToOneField(
        'self', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='next_occurrence',
        help_text='Completed PM record that scheduled this occurrence',
    )
    master_plan = models.ForeignKey(
        'PMMasterPlan',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='generated_maintenances',
        help_text='Recurring PM master plan that generated this actual work record',
    )
    occurrence_due_date = models.DateTimeField(
        null=True,
        blank=True,
        help_text='Original projected due date for this generated occurrence',
    )
    generated_at = models.DateTimeField(null=True, blank=True)
    pmtitle = models.TextField(default='No title')
    pm_id = models.CharField(
        max_length=16,
        unique=True,
        blank=True,
        editable=False
    )
    
    # Add many-to-many relationship with Topic
    topics = models.ManyToManyField(
        'Topic',
        related_name='preventive_maintenances',
        blank=True,
        help_text="Topics associated with this preventive maintenance"
    )
    
    scheduled_date = models.DateTimeField()
    completed_date = models.DateTimeField(null=True, blank=True)
    frequency = models.CharField(
        max_length=20,
        choices=FREQUENCY_CHOICES,
        default='monthly'
    )
    custom_days = models.PositiveIntegerField(
        null=True, 
        blank=True, 
        help_text="Custom frequency in days, if frequency is set to 'custom'"
    )
    next_due_date = models.DateTimeField(null=True, blank=True)
    
    # Direct ImageFields instead of ForeignKey to JobImage
    before_image = models.ImageField(
        upload_to='maintenance_pm_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif'])],
        null=True,
        blank=True,
        help_text="Image before maintenance"
    )
    after_image = models.ImageField(
        upload_to='maintenance_pm_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif'])],
        null=True,
        blank=True,
        help_text="Image after maintenance"
    )
    
    # JPEG versions for PDF generation compatibility
    before_image_jpeg_path = models.CharField(
        max_length=500,
        null=True,
        blank=True,
        help_text="Path to JPEG version of the before image for PDF generation"
    )
    after_image_jpeg_path = models.CharField(
        max_length=500,
        null=True,
        blank=True,
        help_text="Path to JPEG version of the after image for PDF generation"
    )
    
    notes = models.TextField(blank=True, null=True)
    procedure = models.TextField(blank=True, null=True, help_text="Maintenance procedure details")
    
    # Enhanced procedure management - Following ER diagram (task_id)
    procedure_template = models.ForeignKey(
        'MaintenanceProcedure',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='maintenance_schedules',
        help_text="Maintenance task this schedule is for (task_id in ER diagram)"
    )
    
    # Priority and status fields
    priority = models.CharField(
        max_length=20,
        choices=[
            ('low', 'Low'),
            ('medium', 'Medium'),
            ('high', 'High'),
            ('critical', 'Critical'),
        ],
        default='medium',
        help_text="Priority level of the maintenance task"
    )
    
    estimated_duration = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Estimated duration in minutes"
    )
    
    actual_duration = models.PositiveIntegerField(
        null=True,
        blank=True,
        help_text="Actual time taken in minutes"
    )
    
    # Status tracking
    status = models.CharField(
        max_length=20,
        choices=[
            ('pending', 'Pending'),
            ('in_progress', 'In Progress'),
            ('completed', 'Completed'),
            ('cancelled', 'Cancelled'),
            ('overdue', 'Overdue'),
        ],
        default='pending',
        help_text="Current status of the maintenance task"
    )
    
    # Completion details
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='completed_maintenance_tasks'
    )
    
    completion_notes = models.TextField(
        blank=True,
        null=True,
        help_text="Notes about the completion of the task"
    )
    
    # Quality and verification
    quality_score = models.PositiveIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(10)],
        help_text="Quality score from 1-10"
    )
    
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_maintenance_tasks'
    )
    
    verification_date = models.DateTimeField(null=True, blank=True)
    
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='created_preventive_maintenances'
    )
    
    # Following ER diagram - assigned_to field
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_maintenance_schedules',
        help_text="User assigned to perform this maintenance schedule"
    )
    
    # Following ER diagram - remarks field
    remarks = models.TextField(
        blank=True,
        null=True,
        help_text="Additional remarks about this maintenance schedule"
    )
    
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-scheduled_date']
        verbose_name = 'Preventive Maintenance'
        verbose_name_plural = 'Preventive Maintenance'
        constraints = [
            models.UniqueConstraint(
                fields=['master_plan', 'occurrence_due_date'],
                condition=Q(master_plan__isnull=False, occurrence_due_date__isnull=False),
                name='uniq_pm_master_plan_occurrence',
            ),
        ]
        indexes = [
            # ✅ PERFORMANCE: Enhanced database indexes following ER diagram
            models.Index(fields=['procedure_template']),  # FK to MaintenanceTask (task_id)
            models.Index(fields=['assigned_to']),  # FK to User
            models.Index(fields=['status']),  # Filter by status
            models.Index(fields=['scheduled_date']),  # Sort by schedule
            models.Index(fields=['completed_date']),  # Filter completed
            models.Index(fields=['scheduled_date', 'completed_date']),  # Composite for overdue
            models.Index(fields=['pm_id']),  # Unique ID lookups
            models.Index(fields=['created_by']),  # Creator lookups
            models.Index(fields=['job']),  # Related job lookups
            models.Index(fields=['status', 'assigned_to']),  # Common filtering pattern
            models.Index(fields=['procedure_template', 'status']),  # Task status tracking
        ]

    def __str__(self):
        return f"PM {self.pm_id} - {self.pmtitle}"

    def process_image(self, image_file, quality=85):
        """
        Process and resize the image, creating JPEG version for PDF generation compatibility.
        """
        if not image_file:
            return None, None
            
        try:
            img = Image.open(image_file)
            
            # Resize if image is larger than MAX_SIZE
            if img.width > self.MAX_SIZE[0] or img.height > self.MAX_SIZE[1]:
                img.thumbnail(self.MAX_SIZE, Image.Resampling.LANCZOS)

            # Convert RGBA to RGB if necessary
            if img.mode in ('RGBA', 'LA'):
                background = Image.new('RGB', img.size, (255, 255, 255))
                background.paste(img, mask=img.getchannel('A'))
                img = background

            # Convert to RGB if not already
            if img.mode != 'RGB':
                img = img.convert('RGB')

            # Create JPEG version
            jpeg_output = BytesIO()

            # Save as JPEG (for PDF generation)
            img.save(jpeg_output, 'JPEG', quality=quality, optimize=True)
            jpeg_output.seek(0)

            # Generate unique filename
            random_name = get_random_string(12)
            jpeg_name = f'{random_name}.jpg'

            return {
                'jpeg': ContentFile(jpeg_output.getvalue()),
                'jpeg_name': jpeg_name
            }
            
        except Exception as e:
            logger.warning("Error processing image: %s", e)
            return None, None

    def save(self, *args, **kwargs):
        # Generate PM ID if not set
        if not self.pm_id:
            timestamp = timezone.now().strftime('%y')
            unique_id = get_random_string(length=6, allowed_chars='0123456789ABCDEF')
            self.pm_id = f"pm{timestamp}{unique_id}"
            
        # Calculate next due date based on frequency
        if self.completed_date and not self.next_due_date:
            self.calculate_next_due_date()
        
        # Process before_image if it's been changed
        if hasattr(self, '_before_image_changed') and self._before_image_changed:
            processed_images = self.process_image(self.before_image)
            if processed_images:
                # Save the JPEG version (for PDF generation)
                # Use the directory from the actual uploaded image path, not a hardcoded path
                image_path = Path(self.before_image.name)
                jpeg_name = f'{image_path.stem}.jpg'
                jpeg_path = str(image_path.parent / jpeg_name)
                jpeg_full_path = os.path.join(settings.MEDIA_ROOT, jpeg_path)
                
                # Ensure directory exists
                os.makedirs(os.path.dirname(jpeg_full_path), exist_ok=True)
                
                # Save JPEG file
                with open(jpeg_full_path, 'wb') as f:
                    f.write(processed_images['jpeg'].read())
                
                # Store JPEG path for PDF generation
                self.before_image_jpeg_path = jpeg_path
                
                # Reset the processed images
                processed_images['jpeg'].close()
                
            self._before_image_changed = False
            
        # Process after_image if it's been changed
        if hasattr(self, '_after_image_changed') and self._after_image_changed:
            processed_images = self.process_image(self.after_image)
            if processed_images:
                # Save the JPEG version (for PDF generation)
                # Use the directory from the actual uploaded image path, not a hardcoded path
                image_path = Path(self.after_image.name)
                jpeg_name = f'{image_path.stem}.jpg'
                jpeg_path = str(image_path.parent / jpeg_name)
                jpeg_full_path = os.path.join(settings.MEDIA_ROOT, jpeg_path)
                
                # Ensure directory exists
                os.makedirs(os.path.dirname(jpeg_full_path), exist_ok=True)
                
                # Save JPEG file
                with open(jpeg_full_path, 'wb') as f:
                    f.write(processed_images['jpeg'].read())
                
                # Store JPEG path for PDF generation
                self.after_image_jpeg_path = jpeg_path
                
                # Reset the processed images
                processed_images['jpeg'].close()
                
            self._after_image_changed = False
            
        super().save(*args, **kwargs)
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Store original image paths to detect changes
        self._original_before_image = self.before_image
        self._original_after_image = self.after_image
        self._before_image_changed = False
        self._after_image_changed = False
    
    def clean(self):
        super().clean()
        # Mark images as changed if they differ from the original
        if self.procedure_template_id:
            owner_id = self.procedure_template.property_id
            if self.job_id and self.job.property_id != owner_id:
                raise ValidationError({'procedure_template': 'Template must belong to the Job property.'})
            if self.pk and self.machines.exclude(property_id=owner_id).exists():
                raise ValidationError({'procedure_template': 'Template must belong to the machine property.'})
        if self.before_image != self._original_before_image:
            self._before_image_changed = True
        if self.after_image != self._original_after_image:
            self._after_image_changed = True
            
    def calculate_next_due_date(self):
        """Calculate the next due date based on frequency"""
        if not self.completed_date:
            return
            
        base_date = self.completed_date
        
        if self.frequency == 'daily':
            self.next_due_date = base_date + timezone.timedelta(days=1)
        elif self.frequency == 'weekly':
            self.next_due_date = base_date + timezone.timedelta(weeks=1)
        elif self.frequency == 'monthly':
            # Add one month (approximately)
            month = base_date.month + 1
            year = base_date.year
            if month > 12:
                month = 1
                year += 1
            # Handle different month lengths
            day = min(base_date.day, [31, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28, 
                                     31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month-1])
            self.next_due_date = base_date.replace(year=year, month=month, day=day)
        elif self.frequency == 'quarterly':
            # Add three months
            month = base_date.month + 3
            year = base_date.year
            if month > 12:
                month -= 12
                year += 1
            day = min(base_date.day, [31, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28, 
                                     31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month-1])
            self.next_due_date = base_date.replace(year=year, month=month, day=day)
        elif self.frequency == 'semi_annual':
            # Add six months
            month = base_date.month + 6
            year = base_date.year
            if month > 12:
                month -= 12
                year += 1
            day = min(base_date.day, [31, 29 if year % 4 == 0 and (year % 100 != 0 or year % 400 == 0) else 28, 
                                     31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month-1])
            self.next_due_date = base_date.replace(year=year, month=month, day=day)
        elif self.frequency == 'annual':
            # Preserve the calendar date; Feb 29 recurs on Feb 28 in a
            # non-leap year, matching the master-plan recurrence service.
            try:
                self.next_due_date = base_date.replace(year=base_date.year + 1)
            except ValueError:
                self.next_due_date = base_date.replace(
                    year=base_date.year + 1,
                    day=28,
                )
        elif self.frequency == 'custom' and self.custom_days:
            # Add custom number of days
            self.next_due_date = base_date + timezone.timedelta(days=self.custom_days)
            
    def delete(self, *args, **kwargs):
        """Remove image files when model instance is deleted"""
        # Store image paths before deletion
        before_image_path = self.before_image.path if self.before_image and hasattr(self.before_image, 'path') else None
        after_image_path = self.after_image.path if self.after_image and hasattr(self.after_image, 'path') else None
        
        # Clear ManyToMany relationships before deletion to avoid errors if intermediate tables don't exist
        # This handles the case where migration 0052 hasn't been run or the table was dropped
        try:
            # Clear inventory_items relationship if it exists
            if hasattr(self, 'inventory_items'):
                self.inventory_items.clear()
        except ProgrammingError as e:
            # If the intermediate table doesn't exist, ignore the error
            # This can happen if migrations haven't been run
            error_str = str(e)
            if 'does not exist' not in error_str or 'inventory_preventive_maintenances' not in error_str:
                # Re-raise if it's a different ProgrammingError
                raise
        
        try:
            # Call the parent delete method
            super().delete(*args, **kwargs)
        except ProgrammingError as e:
            # Handle case where ManyToMany intermediate table doesn't exist
            error_str = str(e)
            if 'does not exist' in error_str and 'inventory_preventive_maintenances' in error_str:
                # The intermediate table doesn't exist, which means the ManyToMany relationship
                # was never properly set up (migration 0052 may not have been run).
                # Delete the record directly using SQL with proper table name handling
                pk = self.pk
                from django.db import connection
                
                # Get table name from Django's model meta and quote it properly
                # PostgreSQL is case-sensitive for quoted identifiers, so we need to handle this
                table_name = self._meta.db_table
                
                # Try with lowercase first (PostgreSQL's default behavior for unquoted identifiers)
                try:
                    with connection.cursor() as cursor:
                        # Use lowercase table name (PostgreSQL converts unquoted to lowercase)
                        cursor.execute(
                            'DELETE FROM {} WHERE id = %s'.format(table_name.lower()),
                            [pk]
                        )
                except ProgrammingError:
                    # If lowercase fails, try with quoted name (preserves exact case)
                    table_name_quoted = connection.ops.quote_name(table_name)
                    with connection.cursor() as cursor:
                        cursor.execute(
                            'DELETE FROM {} WHERE id = %s'.format(table_name_quoted),
                            [pk]
                        )
            else:
                # Re-raise if it's a different ProgrammingError
                raise
        
        # Delete image files after model is deleted
        if before_image_path and os.path.isfile(before_image_path):
            try:
                os.remove(before_image_path)
            except OSError:
                pass  # File may have already been deleted
            
        if after_image_path and os.path.isfile(after_image_path):
            try:
                os.remove(after_image_path)
            except OSError:
                pass  # File may have already been deleted


class PMLineReminderBatch(models.Model):
    DAY_BEFORE = 'day_before'
    SAME_DAY = 'same_day'
    REMINDER_TYPE_CHOICES = [
        (DAY_BEFORE, 'Day before'),
        (SAME_DAY, 'Same day'),
    ]

    property = models.ForeignKey(
        'Property',
        on_delete=models.CASCADE,
        related_name='pm_line_reminder_batches',
    )
    reminder_type = models.CharField(max_length=16, choices=REMINDER_TYPE_CHOICES)
    scheduled_date = models.DateField()
    retry_key = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    destination_id = models.CharField(max_length=255, editable=False)
    message_text = models.TextField(editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [
            models.Index(
                fields=['property', 'reminder_type', 'scheduled_date', 'accepted_at'],
                name='pm_line_batch_pending_idx',
            ),
            models.Index(
                fields=['accepted_at', 'created_at'],
                name='pm_line_batch_retry_idx',
            ),
        ]

    def __str__(self):
        return f'{self.reminder_type} PM reminder batch on {self.scheduled_date}'


class PMLineReminderDelivery(models.Model):
    """Successful per-PM reminder outcome."""

    DAY_BEFORE = PMLineReminderBatch.DAY_BEFORE
    SAME_DAY = PMLineReminderBatch.SAME_DAY
    REMINDER_TYPE_CHOICES = PMLineReminderBatch.REMINDER_TYPE_CHOICES

    batch = models.ForeignKey(
        PMLineReminderBatch,
        on_delete=models.CASCADE,
        related_name='deliveries',
    )
    property = models.ForeignKey(
        'Property',
        on_delete=models.CASCADE,
        related_name='pm_line_reminder_deliveries',
    )
    preventive_maintenance = models.ForeignKey(
        PreventiveMaintenance,
        on_delete=models.CASCADE,
        related_name='line_reminder_deliveries',
    )
    reminder_type = models.CharField(max_length=16, choices=REMINDER_TYPE_CHOICES)
    scheduled_date = models.DateField()
    delivered_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=[
                    'property',
                    'preventive_maintenance',
                    'reminder_type',
                    'scheduled_date',
                ],
                name='uniq_pm_line_reminder_delivery',
            ),
        ]
        indexes = [
            models.Index(
                fields=['property', 'reminder_type', 'scheduled_date'],
                name='pm_line_delivery_lookup_idx',
            ),
        ]

    def __str__(self):
        return f'{self.reminder_type} PM reminder on {self.scheduled_date}'


class PMLineReminderBatchItem(models.Model):
    """Durable PM membership reserved for one immutable provider request."""

    batch = models.ForeignKey(
        PMLineReminderBatch,
        on_delete=models.CASCADE,
        related_name='items',
    )
    property = models.ForeignKey('Property', on_delete=models.CASCADE)
    preventive_maintenance = models.ForeignKey(PreventiveMaintenance, on_delete=models.CASCADE)
    reminder_type = models.CharField(
        max_length=16,
        choices=PMLineReminderBatch.REMINDER_TYPE_CHOICES,
    )
    scheduled_date = models.DateField()

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=[
                    'property',
                    'preventive_maintenance',
                    'reminder_type',
                    'scheduled_date',
                ],
                name='uniq_pm_line_reminder_reservation',
            ),
        ]


class PreventiveMaintenanceImage(models.Model):
    """Optimized before/after evidence attached to one actual PM work record."""

    IMAGE_TYPE_CHOICES = [
        ('before', 'Before'),
        ('after', 'After'),
    ]
    MAX_SIZE = (400, 400)
    JPEG_QUALITY = 82

    id = models.AutoField(primary_key=True)
    preventive_maintenance = models.ForeignKey(
        PreventiveMaintenance,
        on_delete=models.CASCADE,
        related_name='images',
    )
    image_type = models.CharField(max_length=10, choices=IMAGE_TYPE_CHOICES)
    image = models.ImageField(
        upload_to='maintenance_pm_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
    )
    checksum = models.CharField(max_length=64, editable=False)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_pm_images',
    )
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['uploaded_at', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['preventive_maintenance', 'checksum'],
                name='uniq_pm_image_checksum',
            ),
        ]
        indexes = [
            models.Index(
                fields=['preventive_maintenance', 'image_type'],
                name='pm_image_type_idx',
            ),
        ]

    def __str__(self):
        return f"{self.preventive_maintenance.pm_id} - {self.image_type} image {self.pk or 'new'}"

    def save(self, *args, **kwargs):
        should_process = (
            bool(self.image)
            and not getattr(self.image, '_committed', True)
            and not getattr(self, '_image_preoptimized', False)
        )
        if should_process:
            import hashlib
            from uuid import uuid4
            from django.utils.text import slugify
            from .job_image_processing import optimize_job_image

            try:
                optimized = optimize_job_image(
                    self.image,
                    max_size=self.MAX_SIZE,
                    quality=self.JPEG_QUALITY,
                )
            except Exception as exc:
                raise ValidationError({'image': str(exc)}) from exc

            payload = optimized.getvalue()
            self.checksum = hashlib.sha256(payload).hexdigest()
            stem = slugify(Path(getattr(self.image, 'name', '')).stem)[:60] or 'pm-image'
            self.image = ContentFile(payload, name=f'{stem}-{uuid4().hex}.jpg')
            if kwargs.get('update_fields') is not None:
                kwargs['update_fields'] = set(kwargs['update_fields']) | {'image', 'checksum'}

        super().save(*args, **kwargs)


@receiver(post_delete, sender=PreventiveMaintenanceImage)
def delete_preventive_maintenance_image_file(sender, instance, **kwargs):
    """Delete evidence bytes only after the database deletion commits."""
    if not instance.image:
        return
    storage = instance.image.storage
    image_name = instance.image.name

    def delete_file_safely():
        try:
            storage.delete(image_name)
        except Exception:
            logger.exception('Unable to delete PM image file %s', image_name)

    transaction.on_commit(delete_file_safely)


def get_upload_path(instance, filename):
    """Generate a unique path for uploaded files"""
    ext = Path(filename).suffix
    random_filename = get_random_string(length=12)
    return f'{random_filename}{ext}'





class Property(models.Model):
    id = models.AutoField(primary_key=True) 
    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='properties',
        null=True,
        blank=True,
        help_text="SaaS tenant/account that owns this property",
    )
    property_id = models.CharField(
        max_length=50,
        unique=True,
        blank=True,
        editable=False
    )
    name = models.CharField(max_length=255, unique=True)
    description = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    subscription_status = models.CharField(max_length=30, default='legacy')
    is_preventivemaintenance=models.BooleanField(default=False)
    restrict_job_topics = models.BooleanField(
        'Use property-specific job topics',
        default=False,
        help_text='Enable to limit new jobs to the selected topics. An empty selection allows no topics.',
    )
    allowed_job_topics = models.ManyToManyField(
        'Topic',
        blank=True,
        related_name='allowed_job_properties',
        verbose_name='Allowed topics',
        help_text='Only topics visible in Create Job can be used when the limit is enabled.',
    )
    line_notifications_enabled = models.BooleanField(
        default=False,
        help_text="Send Job event alerts to this Property's LINE destination.",
    )
    line_destination_id = models.CharField(
        max_length=255,
        blank=True,
        help_text='LINE Messaging API user, group, or room destination ID.',
    )

    class Meta:
        ordering = ['name']
        verbose_name_plural = 'Properties'
        indexes = [
            # ✅ PERFORMANCE: Property indexes for faster lookups
            models.Index(fields=['tenant', 'name']),
            models.Index(fields=['property_id']),  # Frequently used in queries
            models.Index(fields=['name']),  # For search operations
        ]

    def __str__(self):
        return self.name

    def job_topic_catalogue(self):
        if self.restrict_job_topics:
            return self.allowed_job_topics.all()
        return Topic.objects.all()

    def save(self, *args, **kwargs):
        if not self.property_id:
            self.property_id = f"P{get_random_string(length=8, allowed_chars='0123456789ABCDEF')}"
        super().save(*args, **kwargs)


class LineGroupPairing(models.Model):
    """Short-lived, hash-only authority to bind one Property to one LINE group."""

    property = models.ForeignKey(
        Property,
        on_delete=models.CASCADE,
        related_name='line_group_pairings',
    )
    token_hash = models.CharField(max_length=64, editable=False, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='created_line_group_pairings',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    bound_destination_suffix = models.CharField(max_length=4, blank=True, editable=False)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(
                fields=['property', 'created_at'],
                name='line_pair_property_created_idx',
            ),
        ]

    def __str__(self):
        return f'LINE pairing for {self.property.property_id} ({self.status})'

    @staticmethod
    def hash_token(token):
        return hashlib.sha256(str(token or '').encode('ascii')).hexdigest()

    def set_token(self, token):
        self.token_hash = self.hash_token(token)

    def matches_token(self, token):
        return constant_time_compare(self.token_hash, self.hash_token(token))

    @builtins.property
    def status(self):
        if self.used_at is not None:
            return 'used'
        if self.revoked_at is not None:
            return 'revoked'
        if self.expires_at <= timezone.now():
            return 'expired'
        return 'pending'


class Room(models.Model):
    room_id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=100)
    room_type = models.CharField(max_length=50, db_index=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    property = models.ForeignKey(
        Property,
        on_delete=models.PROTECT,
        related_name='canonical_rooms',
    )

    class Meta:
        ordering = ['room_type', 'name']
        verbose_name_plural = 'Rooms'
        constraints = [
            models.UniqueConstraint(
                fields=['property', 'name'],
                name='unique_room_name_per_property',
            ),
        ]
        indexes = [
            # ✅ PERFORMANCE: Enhanced Room indexes
            models.Index(fields=['room_type']),
            models.Index(fields=['is_active']),
            models.Index(fields=['room_id']),  # For direct lookups
            models.Index(fields=['name']),  # For search operations
            models.Index(fields=['room_type', 'is_active']),  # Composite for filtering
        ]

    def __str__(self):
        return f"{self.room_type} - {self.name}"

    def clean(self):
        self.name = self.name.strip()
        if not self.name:
            raise ValidationError("Room name cannot be empty.")

    def activate(self):
        self.is_active = True
        self.save()

    def deactivate(self):
        self.is_active = False
        self.save()


class Topic(models.Model):
    id = models.AutoField(primary_key=True)
    title = models.CharField(
        max_length=160,
        unique=True,
        verbose_name="Subject"
    )
    description = models.TextField(blank=True, null=True)
    is_visible_in_create_job = models.BooleanField(
        default=True,
        help_text='Controls whether this topic appears in Create Job topic list on frontend'
    )

    class Meta:
        ordering = ['title']
        verbose_name_plural = 'Topics'
        indexes = [
            # ✅ PERFORMANCE: Topic indexes for faster filtering
            models.Index(fields=['title']),  # For search and filtering
        ]

    def __str__(self):
        return self.title


class Area(models.Model):
    """
    Represents a physical area/zone inside a Property (e.g. Lobby, Pump Room).
    Tenant isolation is enforced via the related Property and canonical
    TenantMembership property grants.
    """
    id = models.AutoField(primary_key=True)
    property = models.ForeignKey(
        Property,
        on_delete=models.CASCADE,
        related_name='areas',
        help_text='Property this area belongs to'
    )
    name = models.CharField(max_length=150)
    description = models.TextField(blank=True, null=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Area'
        verbose_name_plural = 'Areas'
        constraints = [
            models.UniqueConstraint(
                fields=['property', 'name'],
                name='unique_area_name_per_property',
            ),
        ]
        indexes = [
            models.Index(fields=['property', 'is_active']),
            models.Index(fields=['name']),
        ]

    def __str__(self):
        return f"{self.name} ({self.property.name})"


class JobImage(models.Model):
    IMAGE_TYPE_CHOICES = [
        ('before', 'Before'),
        ('after', 'After'),
    ]

    # Image size configuration
    MAX_SIZE = (1600, 1600)
    JPEG_QUALITY = 82

    job = models.ForeignKey(
        'Job',  # Add ForeignKey to Job
        on_delete=models.CASCADE,
        related_name='job_images',  # Related name for reverse access
        help_text="The job associated with this image"
    )

    image = models.ImageField(
        upload_to='maintenance_job_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        help_text="Uploaded image file"
    )

    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='uploaded_job_images',
        help_text="User who uploaded the image"
    )

    uploaded_at = models.DateTimeField(
        auto_now_add=True,
        help_text="Timestamp when the image was uploaded"
    )

    image_type = models.CharField(
        max_length=10,
        choices=IMAGE_TYPE_CHOICES,
        default='before',
        db_index=True,
        help_text='Whether this image documents the issue before or after work.',
    )
    
    # JPEG version for PDF generation compatibility
    jpeg_path = models.CharField(
        max_length=500,
        null=True,
        blank=True,
        help_text="Path to JPEG version of the image for PDF generation"
    )

    class Meta:
        ordering = ['-uploaded_at']
        verbose_name = 'Job Image'
        verbose_name_plural = 'Job Images'
        indexes = [
            # ✅ PERFORMANCE: JobImage indexes
            models.Index(fields=['job']),  # Foreign key lookups
            models.Index(fields=['uploaded_at']),  # For sorting
        ]

    def __str__(self):
        return f"Image for Job {self.job.job_id} uploaded at {self.uploaded_at.date()}"

    def process_image(self, image_file, quality=None):
        """Compatibility wrapper around the authoritative image pipeline."""
        from .job_image_processing import optimize_job_image

        return {'jpeg': optimize_job_image(
            image_file,
            max_size=self.MAX_SIZE,
            quality=quality or self.JPEG_QUALITY,
        )}

    def save(self, *args, **kwargs):
        # Uploaded/replacement FieldFiles are uncommitted.  Existing committed
        # files therefore pass through metadata saves without recompression.
        should_process = bool(self.image) and not getattr(self.image, '_committed', True)
        if should_process:
            from uuid import uuid4
            from django.utils.text import slugify

            try:
                processed = self.process_image(self.image)['jpeg']
            except Exception as exc:
                raise ValidationError({'image': str(exc)}) from exc

            stem = slugify(Path(getattr(self.image, 'name', '')).stem)[:60] or 'job-image'
            filename = f'{stem}-{uuid4().hex}.jpg'
            # Assignment keeps the file uncommitted; ImageField saves this one
            # optimized payload through its configured storage during super().save().
            self.image = ContentFile(processed.getvalue(), name=filename)
            self.jpeg_path = None  # Filled with the final upload_to/storage name below.
            if kwargs.get('update_fields') is not None:
                kwargs['update_fields'] = set(kwargs['update_fields']) | {'image', 'jpeg_path'}

        super().save(*args, **kwargs)

        if should_process and self.jpeg_path != self.image.name:
            self.jpeg_path = self.image.name
            type(self).objects.filter(pk=self.pk).update(jpeg_path=self.image.name)

    def delete(self, *args, **kwargs):
        """Remove image file when model instance is deleted"""
        image_name = self.image.name if self.image else None
        storage = self.image.storage if self.image else None
        super().delete(*args, **kwargs)
        if image_name and storage and not type(self).objects.filter(image=image_name).exists():
            storage.delete(image_name)


class PendingJobImage(models.Model):
    """Optimized evidence uploaded before its Job has been created."""

    IMAGE_TYPE_CHOICES = JobImage.IMAGE_TYPE_CHOICES

    token = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='pending_job_images',
    )
    property = models.ForeignKey(
        'Property',
        on_delete=models.CASCADE,
        related_name='pending_job_images',
    )
    image = models.ImageField(upload_to='maintenance_job_images/pending/%Y/%m/')
    image_type = models.CharField(max_length=10, choices=IMAGE_TYPE_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['created_at']
        indexes = [
            models.Index(
                fields=['uploaded_by', 'property', 'created_at'],
                name='myappLubd_p_uploade_e231d6_idx',
            ),
        ]

    def save(self, *args, **kwargs):
        should_process = bool(self.image) and not getattr(self.image, '_committed', True)
        if should_process:
            from .job_image_processing import optimize_job_image
            from django.utils.text import slugify

            try:
                processed = optimize_job_image(self.image)
            except Exception as exc:
                raise ValidationError({'image': str(exc)}) from exc

            stem = slugify(Path(getattr(self.image, 'name', '')).stem)[:60] or 'job-image'
            self.image = ContentFile(
                processed.getvalue(),
                name=f'{stem}-{uuid.uuid4().hex}.jpg',
            )
        super().save(*args, **kwargs)


class JobQuerySet(models.QuerySet):
    """QuerySet helpers for recoverable Job deletion."""

    def active(self):
        return self.filter(deleted_at__isnull=True)

    def deleted(self):
        return self.filter(deleted_at__isnull=False)

    def soft_delete(self, *, deleted_by=None):
        return self.active().update(
            deleted_at=timezone.now(),
            deleted_by=deleted_by,
        )

    def restore(self):
        return self.deleted().update(deleted_at=None, deleted_by=None)

    def delete(self):
        """Keep bulk deletes recoverable by default."""
        return self.soft_delete()

    def hard_delete(self):
        """Explicit escape hatch for retention/cleanup jobs."""
        return super().delete()


class ActiveJobManager(models.Manager.from_queryset(JobQuerySet)):
    def get_queryset(self):
        return super().get_queryset().active()


class AllJobManager(models.Manager.from_queryset(JobQuerySet)):
    pass


class DeletedJobManager(models.Manager.from_queryset(JobQuerySet)):
    def get_queryset(self):
        return super().get_queryset().deleted()


class Job(models.Model):
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='assigned_company_jobs')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='created_company_jobs', editable=False)
    machine = models.ForeignKey(
        'Machine', on_delete=models.PROTECT, null=True, blank=True,
        related_name='jobs', help_text='Equipment selected for this work order',
    )
    procedure_template = models.ForeignKey(
        'MaintenanceProcedure', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='jobs', help_text='PM template selected for this machine work order',
    )
    is_preventivemaintenance = models.BooleanField(default=False, db_index=True)
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('in_progress', 'In Progress'),
        ('waiting_sparepart', 'Waiting Sparepart'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled')
    ]

    PRIORITY_CHOICES = [
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
        ('critical', 'Critical'),
    ]
   
    job_id = models.CharField(
        max_length=16, 
        unique=True, 
        blank=True, 
        editable=False
    )
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='updated_jobs')
   
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, 
        on_delete=models.CASCADE, 
        related_name='maintenance_jobs'
    )
    property = models.ForeignKey(
        Property,
        on_delete=models.PROTECT,
        related_name='jobs',
    )
    rooms = models.ManyToManyField(
        Room,
        related_name='jobs',
        blank=True
    )
    topics = models.ManyToManyField(
        Topic,
        related_name='jobs',
        blank=True
    )
    area = models.ForeignKey(
        'Area',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='jobs',
        help_text='Optional area/zone where this job is performed'
    )
    is_defective = models.BooleanField(default=False)
    
    # Images are accessed through the reverse ForeignKey relationship
    # Use job.job_images.all() to get all images for a job
    description = models.TextField()
    remarks = models.TextField()
    status = models.CharField(
        max_length=20, 
        choices=STATUS_CHOICES, 
        default='pending',
        db_index=True
    )
    priority = models.CharField(
        max_length=20, 
        choices=PRIORITY_CHOICES, 
        default='medium'
    )
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True, db_index=True, editable=False)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        editable=False,
        related_name='deleted_jobs',
    )

    # Normal application queries never expose items in the trash.  The
    # unfiltered manager is intentionally explicit for restore/admin flows.
    objects = ActiveJobManager()
    all_objects = AllJobManager()

    class Meta:
        ordering = ['-created_at']
        verbose_name_plural = 'Maintenance Jobs'
        default_manager_name = 'objects'
        base_manager_name = 'all_objects'
        indexes = [
            # ✅ PERFORMANCE OPTIMIZATION: Comprehensive database indexes
            # Single-field indexes (avoid duplicates with implicit indexes from db_index=True or FK/unique)
            models.Index(fields=['created_at']),
            models.Index(fields=['updated_at']),  # For sorting
            models.Index(fields=['priority']),
            models.Index(fields=['completed_at']),

            # Composite indexes for common query patterns
            models.Index(fields=['status', 'created_at']),  # Filter by status + sort
            models.Index(fields=['is_preventivemaintenance', 'status']),  # PM jobs by status
            models.Index(fields=['user', 'created_at']),  # User's jobs sorted
            models.Index(fields=['status', 'priority']),  # Status + priority filtering
            models.Index(fields=['user', 'status']),
            models.Index(fields=['created_at', 'status', 'priority']),

            # Partial indexes for better performance on filtered data
            models.Index(fields=['created_at'], condition=Q(status='pending'), name='job_pending_created_idx'),
            models.Index(fields=['created_at'], condition=Q(is_preventivemaintenance=True), name='job_pm_created_idx'),
            models.Index(fields=['completed_at'], condition=Q(completed_at__isnull=False), name='job_completed_at_idx'),
            
            # Legacy index (keeping for backward compatibility)
            models.Index(fields=['status', 'created_at','is_preventivemaintenance']),
        ]

    def __str__(self):
        return f"Job {self.job_id} - {self.get_status_display()}"

    def clean(self):
        super().clean()
        if self.machine_id and self.property_id != self.machine.property_id:
            raise ValidationError({'machine': 'Selected machine must belong to the Job property.'})
        if self.procedure_template_id and self.procedure_template.property_id != self.property_id:
            raise ValidationError({'procedure_template': 'Template must belong to the Job property.'})
        if self.property_id and self.area_id and self.area.property_id != self.property_id:
            raise ValidationError({
                'area': 'Selected area must belong to the Job property.',
            })

    def save(self, *args, **kwargs):
        if not self.job_id:
            self.job_id = self.generate_job_id()
        
        # Set created_at only for new objects
        if not self.pk:
            if not self.created_at:
                self.created_at = timezone.now()
        
        # Always update the updated_at timestamp unless explicitly specified in update_fields
        update_fields = kwargs.get('update_fields', None)
        if not update_fields or 'updated_at' not in update_fields:
            self.updated_at = timezone.now()
        
        # Only auto-set completed_at if status is completed and completed_at is not already set
        if self.status == 'completed' and not self.completed_at:
            self.completed_at = timezone.now()
        
        super().save(*args, **kwargs)

    def delete(self, *args, deleted_by=None, hard=False, **kwargs):
        """Move the job to the trash unless permanent deletion is explicit."""
        if hard:
            return super().delete(*args, **kwargs)
        if self.deleted_at is not None:
            return 0, {self._meta.label: 0}
        self.deleted_at = timezone.now()
        self.deleted_by = deleted_by
        type(self).all_objects.filter(pk=self.pk).update(
            deleted_at=self.deleted_at,
            deleted_by=deleted_by,
        )
        return 1, {self._meta.label: 1}

    def restore(self):
        """Restore a soft-deleted job and all still-linked related records."""
        if self.deleted_at is None:
            return False
        type(self).all_objects.filter(pk=self.pk).update(
            deleted_at=None,
            deleted_by=None,
        )
        self.deleted_at = None
        self.deleted_by = None
        return True

    @classmethod
    def generate_job_id(cls):
        timestamp = timezone.now().strftime('%y')
        unique_id = get_random_string(length=6, allowed_chars='0123456789ABCDEF')
        return f"j{timestamp}{unique_id}"
        
    def create_preventive_maintenance(self, scheduled_date, frequency='monthly', created_by=None):
        """Create a preventive maintenance schedule for this job"""
        if not self.is_preventivemaintenance:
            self.is_preventivemaintenance = True
            self.save()
            
        # Import here to avoid circular import issues
        from .models import PreventiveMaintenance
        
        return PreventiveMaintenance.objects.create(
            job=self,
            scheduled_date=scheduled_date,
            frequency=frequency,
            created_by=created_by or self.user
        )


class DeletedJob(Job):
    """Admin-only proxy exposing jobs currently in the trash."""

    objects = DeletedJobManager()

    class Meta:
        proxy = True
        verbose_name = 'Deleted job'
        verbose_name_plural = 'Deleted jobs'


class JobComment(models.Model):
    """A user comment posted on a Job."""
    id = models.AutoField(primary_key=True)
    job = models.ForeignKey(
        Job,
        on_delete=models.CASCADE,
        related_name='comments',
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='job_comments',
    )
    comment = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['created_at']
        verbose_name = 'Job Comment'
        verbose_name_plural = 'Job Comments'
        indexes = [
            models.Index(fields=['job', 'created_at']),
        ]

    def __str__(self):
        author_name = self.author.username if self.author else 'unknown'
        return f"Comment on {self.job.job_id} by {author_name}"


class UserProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    positions = models.TextField(blank=True, null=True)
    profile_image = models.ImageField(upload_to='profile_images/', blank=True, null=True)
    # Property fields (also available in User model)
    property_name = models.CharField(max_length=255, blank=True, null=True, help_text="Name of the property this user belongs to")
    property_id = models.CharField(max_length=50, blank=True, null=True, help_text="ID of the property this user belongs to")
    
    # Google OAuth fields
    google_id = models.CharField(max_length=100, blank=True, null=True)
    email_verified = models.BooleanField(default=False)
    access_token = models.TextField(blank=True, null=True)
    refresh_token = models.TextField(blank=True, null=True)
    login_provider = models.CharField(max_length=50, blank=True, null=True)
    last_login_google = models.DateTimeField(null=True, blank=True)

    # Password reset fields
    reset_password_token = models.CharField(max_length=128, blank=True, null=True)
    reset_password_expires_at = models.DateTimeField(null=True, blank=True)
    reset_password_used = models.BooleanField(default=False)
    
    # Email notification preferences
    email_notifications_enabled = models.BooleanField(
        default=True,
        help_text="If False, user will not receive email notifications (summary emails, etc.)"
    )

    class Meta:
        indexes = [
            # ✅ PERFORMANCE: UserProfile indexes
            models.Index(fields=['google_id']),
            models.Index(fields=['user']),  # Primary lookup
            models.Index(fields=['property_id']),  # Property filtering
        ]

    def __str__(self):
        return f"{self.user.get_human_display_name()}'s Profile"

    def save(self, *args, **kwargs):
        if self.profile_image:
            try:
                img = Image.open(self.profile_image)
                
                # Convert RGBA to RGB if necessary
                if img.mode in ('RGBA', 'LA'):
                    background = Image.new('RGB', img.size, (255, 255, 255))
                    background.paste(img, mask=img.getchannel('A'))
                    img = background
                elif img.mode != 'RGB':
                    img = img.convert('RGB')

                # Resize image if too large
                if img.height > 300 or img.width > 300:
                    output_size = (300, 300)
                    img.thumbnail(output_size, Image.Resampling.LANCZOS)

                # Save as JPEG
                output = BytesIO()
                img.save(output, format='JPEG', quality=85, optimize=True)
                output.seek(0)

                # Generate unique filename
                random_name = get_random_string(12)
                jpeg_name = f'profile_images/{random_name}.jpg'

                # Save the processed image
                self.profile_image.save(
                    jpeg_name,
                    ContentFile(output.getvalue()),
                    save=False
                )
                
                output.close()
            except Exception as e:
                logger.warning("Error processing profile image: %s", e)

        super().save(*args, **kwargs)

    def update_from_google_data(self, google_data):
        """Update profile with data from Google"""
        if google_data.get('picture'):
            # Try to download the profile image
            try:
                response = requests.get(google_data['picture'], stream=True, timeout=10)
                response.raise_for_status()
                
                filename = f"profile_image_{self.user.id}.jpg"
                self.profile_image.save(filename, ContentFile(response.content), save=False)
                logger.info(f"Profile image saved successfully from Google data")
            except Exception as e:
                logger.error(f"Error downloading profile image: {e}")
        
        self.google_id = google_data.get('sub')
        self.email_verified = google_data.get('email_verified', False)
        self.login_provider = 'google'
        self.last_login_google = timezone.now()
        
        # Update user model fields
        self.user.first_name = google_data.get('given_name', '')
        self.user.last_name = google_data.get('family_name', '')
        self.user.email = google_data.get('email', '')
        
        self.user.save()
        self.save()


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def create_user_profile(sender, instance, created, **kwargs):
    """Create a UserProfile for every new User"""
    # Skip during loaddata/fixture deserialization
    if kwargs.get('raw'):
        return
    if created:
        UserProfile.objects.create(user=instance)


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def save_user_profile(sender, instance, **kwargs):
    """Save UserProfile when User is saved"""
    # Skip during loaddata/fixture deserialization
    if kwargs.get('raw'):
        return
    if not hasattr(instance, 'userprofile'):
        UserProfile.objects.create(user=instance)
    instance.userprofile.save()


class JobDocument(models.Model):
    job = models.ForeignKey('Job', on_delete=models.CASCADE, related_name='documents')
    file = models.FileField(upload_to='job_documents/%Y/%m/')
    name = models.CharField(max_length=200)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class DemoJobMachine(models.Model):
    """Machine context for isolated public-demo Jobs only."""
    job = models.OneToOneField('Job', on_delete=models.CASCADE, related_name='demo_machine')
    machine = models.ForeignKey('Machine', on_delete=models.PROTECT)


class DemoJobDocument(models.Model):
    job = models.ForeignKey('Job', on_delete=models.CASCADE, related_name='demo_documents')
    file = models.FileField(upload_to='demo_documents/%Y/%m/')
    name = models.CharField(max_length=200)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)


class Session(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='sessions')
    session_token = models.CharField(max_length=255, unique=True)
    access_token = models.TextField()
    refresh_token = models.TextField()
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    def is_expired(self):
        return timezone.now() >= self.expires_at

    def __str__(self):
        return f"Session for {self.user.username} - Expires: {self.expires_at}"
    
    

class PMMasterPlan(models.Model):
    """Recurring preventive-maintenance rule used to project and generate actual PM work."""

    plan_id = models.CharField(max_length=16, unique=True, blank=True, editable=False)
    title = models.TextField(default='No title')
    machines = models.ManyToManyField('Machine', related_name='pm_master_plans', blank=True)
    topics = models.ManyToManyField('Topic', related_name='pm_master_plans', blank=True)
    procedure_template = models.ForeignKey(
        'MaintenanceProcedure',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pm_master_plans',
    )
    frequency = models.CharField(max_length=20, choices=PreventiveMaintenance.FREQUENCY_CHOICES, default='monthly')
    custom_days = models.PositiveIntegerField(null=True, blank=True)
    start_date = models.DateTimeField()
    lead_time_days = models.PositiveIntegerField(default=7)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_pm_master_plans',
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='created_pm_master_plans',
    )
    active = models.BooleanField(default=True)
    last_completed_date = models.DateTimeField(null=True, blank=True)
    next_due_date = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, null=True)
    procedure = models.TextField(blank=True, null=True)
    remarks = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['next_due_date', 'start_date']
        indexes = [
            models.Index(fields=['plan_id'], name='myappLubd_p_plan_id_6073a9_idx'),
            models.Index(fields=['active', 'next_due_date'], name='myappLubd_p_active_13cd43_idx'),
            models.Index(fields=['start_date'], name='myappLubd_p_start_d_887e07_idx'),
        ]

    def __str__(self):
        return f"{self.plan_id or 'PMPLAN'} - {self.title}"

    def save(self, *args, **kwargs):
        if not self.plan_id:
            self.plan_id = f"PMP{get_random_string(length=8, allowed_chars='0123456789ABCDEF')}"
        if self.next_due_date is None:
            self.next_due_date = self.last_completed_date or self.start_date
        super().save(*args, **kwargs)


class Machine(models.Model):
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('maintenance', 'Under Maintenance'),
        ('repair', 'Under Repair'),
        ('inactive', 'Inactive'),
        ('retired', 'Retired'),
    ]

    id = models.AutoField(primary_key=True)
    machine_id = models.CharField(
        max_length=50,
        unique=True,
        blank=True,
        editable=True,  # Changed: Now you can manually edit machine IDs
        help_text="Unique machine identifier (auto-generated if left empty)"
    )
    name = models.CharField(max_length=100)
    brand = models.CharField(max_length=100, blank=True, null=True, help_text="Equipment brand/manufacturer")
    category = models.CharField(max_length=100, blank=True, null=True, help_text="Equipment category/type")
    serial_number = models.CharField(max_length=100, blank=True, null=True, unique=True, help_text="Serial number")
    description = models.TextField(blank=True, null=True)
    location = models.CharField(max_length=200, blank=True, null=True)
    group_id = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Task group ID for this machine (e.g., 'PUMP_MAINTENANCE', 'HVAC_CHECK'). This can also be inherited from linked maintenance procedures."
    )
    
    # Relationship with Property
    property = models.ForeignKey(
        'Property',
        on_delete=models.CASCADE,
        related_name='machines'
    )
    
    # Many-to-many relationship with PreventiveMaintenance
    preventive_maintenances = models.ManyToManyField(
        'PreventiveMaintenance',
        related_name='machines',
        blank=True
    )
    
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='active'
    )
    
    installation_date = models.DateField(null=True, blank=True, help_text="Date when equipment was installed")
    last_maintenance_date = models.DateTimeField(null=True, blank=True)
    purchase_date = models.DateField(null=True, blank=True, help_text="Date this asset was purchased")
    purchase_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    warranty_start_date = models.DateField(null=True, blank=True)
    warranty_end_date = models.DateField(null=True, blank=True)
    expected_replacement_date = models.DateField(null=True, blank=True)
    replacement_cost_estimate = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    supplier = models.CharField(max_length=255, blank=True, null=True)
    supplier_contact = models.CharField(max_length=255, blank=True, null=True)
    asset_tag = models.CharField(max_length=100, blank=True, null=True, db_index=True)
    lifecycle_notes = models.TextField(blank=True, null=True)
    
    # Image field for equipment photo
    image = models.ImageField(
        upload_to='machine_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        help_text="Photo of the equipment"
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Equipment'
        verbose_name_plural = 'Equipment'
        indexes = [
            # ✅ PERFORMANCE: Enhanced Equipment indexes following ER diagram
            models.Index(fields=['machine_id']),  # Unique ID lookups
            models.Index(fields=['serial_number']),  # Serial number lookups
            models.Index(fields=['name']),  # For search
            models.Index(fields=['brand']),  # Filter by brand
            models.Index(fields=['category']),  # Filter by category/type
            models.Index(fields=['status']),  # Filter by status
            models.Index(fields=['property']),  # FK to Property
            models.Index(fields=['location']),  # Search by location
            models.Index(fields=['group_id']),  # Filter by task group
            models.Index(fields=['status', 'property']),  # Composite for filtering
            models.Index(fields=['category', 'status']),  # Equipment type and status
            models.Index(fields=['last_maintenance_date']),  # For maintenance tracking
            models.Index(fields=['installation_date']),  # For age tracking
            models.Index(fields=['expected_replacement_date']),
            models.Index(fields=['warranty_end_date']),
        ]

    def __str__(self):
        return f"{self.name} ({self.machine_id})"
    
    def validate_property_change(self, property_obj):
        if not self.pk or property_obj is None:
            return
        original_property_id = type(self).objects.filter(pk=self.pk).values_list('property_id', flat=True).first()
        if original_property_id == property_obj.pk:
            return
        if Job.all_objects.filter(machine=self).exists() or self.preventive_maintenances.exists() or self.pm_master_plans.exists():
            raise ValidationError({'property': 'A machine with linked jobs or PM records cannot be moved to another property.'})

    def clean(self):
        super().clean()
        self.validate_property_change(self.property if self.property_id else None)

    def save(self, *args, **kwargs):
        if not self.machine_id:
            timestamp = timezone.now().strftime('%y')
            unique_id = get_random_string(length=8, allowed_chars='0123456789ABCDEF')
            self.machine_id = f"M{timestamp}{unique_id}"
        super().save(*args, **kwargs)
    
    def get_next_maintenance_date(self):
        """Use batch results for lists, or calculate a fresh date for one machine."""
        if hasattr(self, '_next_maintenance_date'):
            return self._next_maintenance_date
        from .machine_maintenance import get_next_maintenance_dates
        return get_next_maintenance_dates([self])[self.pk]

    @builtins.property
    def is_under_warranty(self):
        today = timezone.now().date()
        if self.warranty_start_date and today < self.warranty_start_date:
            return False
        return bool(self.warranty_end_date and self.warranty_end_date >= today)

    @builtins.property
    def lifecycle_state(self):
        today = timezone.now().date()
        if self.status == 'retired':
            return 'retired'
        if self.expected_replacement_date and self.expected_replacement_date <= today:
            return 'replacement_due'
        if self.warranty_end_date and self.warranty_end_date < today:
            return 'out_of_warranty'
        if self.is_under_warranty:
            return 'under_warranty'
        return 'active'


class MaintenanceProcedure(models.Model):
    """Model for storing detailed maintenance procedures / tasks (templates)"""

    property = models.ForeignKey(
        'Property', on_delete=models.PROTECT, related_name='maintenance_procedures',
        null=True, help_text='Owning property. Legacy unassigned templates must be assigned before use.',
    )

    def clean(self):
        super().clean()
        if not self.property_id:
            raise ValidationError({'property': 'Property is required.'})
        if self.pk:
            previous = type(self).objects.filter(pk=self.pk).values_list('property_id', flat=True).first()
            if previous is not None and previous != self.property_id:
                raise ValidationError({'property': 'Template property cannot be changed after assignment.'})
            if self.machines.exclude(property_id=self.property_id).exists():
                raise ValidationError({'property': 'Every linked machine must belong to the template property.'})
    
    # Equipment field removed - tasks are now generic templates
    
    name = models.CharField(max_length=200, help_text="Task name/title")
    group_id = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Group ID to group related maintenance tasks together (e.g., 'PUMP_MAINTENANCE', 'HVAC_CHECK')"
    )
    category = models.CharField(
        max_length=100, 
        blank=True, 
        null=True, 
        help_text="Equipment category this task is typically for (e.g., Fire Pump, HVAC, Elevator)"
    )
    description = models.TextField(help_text="Detailed description of the maintenance task")
    
    # Frequency following ER diagram
    FREQUENCY_CHOICES = [
        ('daily', 'Daily'),
        ('weekly', 'Weekly'),
        ('monthly', 'Monthly'),
        ('quarterly', 'Quarterly'),
        ('semi_annual', 'Semi-Annual'),
        ('annual', 'Annual'),
        ('custom', 'Custom'),
    ]
    frequency = models.CharField(
        max_length=20,
        choices=FREQUENCY_CHOICES,
        default='monthly',
        help_text="How often this task should be performed"
    )
    
    estimated_duration = models.CharField(
        max_length=50,
        default='0 mins',
        help_text="Estimated duration (e.g., '5 mins', '2 hours')"
    )
    
    # Responsible department following ER diagram
    responsible_department = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        help_text="Department responsible for this task (e.g., Engineering, MEP Contractor)"
    )
    
    # Additional fields from original design
    steps = models.JSONField(
        default=list, 
        blank=True,
        help_text="List of maintenance steps in JSON format"
    )
    required_tools = models.TextField(blank=True, null=True)
    safety_notes = models.TextField(blank=True, null=True)
    difficulty_level = models.CharField(
        max_length=20,
        choices=[
            ('beginner', 'Beginner'),
            ('intermediate', 'Intermediate'),
            ('advanced', 'Advanced'),
            ('expert', 'Expert'),
        ],
        default='intermediate',
        help_text="Skill level required for this procedure"
    )
    
    # Many-to-many relationship with Machine (Equipment)
    machines = models.ManyToManyField(
        'Machine',
        related_name='maintenance_procedures',
        blank=True,
        help_text="Machines (Equipment) that use this maintenance procedure template"
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['category', 'frequency', 'name']
        verbose_name = 'Maintenance Task Template'
        verbose_name_plural = 'Maintenance Task Templates'
        indexes = [
            # ✅ PERFORMANCE: Maintenance Task indexes - equipment removed
            models.Index(fields=['category']),  # Filter by equipment category
            models.Index(fields=['frequency']),  # Filter by frequency
            models.Index(fields=['responsible_department']),  # Filter by department
            models.Index(fields=['name']),  # For search
            models.Index(fields=['difficulty_level']),  # For filtering
            models.Index(fields=['created_at']),  # For sorting
            models.Index(fields=['group_id']),  # Filter by task group
        ]
    
    def __str__(self):
        return f"{self.name} ({self.frequency})"
    
    def get_steps_count(self):
        """Get the total number of steps"""
        return len(self.steps) if self.steps else 0
    
    def get_step(self, step_number):
        """Get a specific step by number (1-based indexing)"""
        if not self.steps or step_number < 1 or step_number > len(self.steps):
            return None
        return self.steps[step_number - 1]
    
    def add_step(self, step_data):
        """Add a new step to the procedure"""
        if not self.steps:
            self.steps = []
        
        # Validate step data
        required_fields = ['title', 'description', 'estimated_time']
        for field in required_fields:
            if field not in step_data:
                raise ValueError(f"Step must include '{field}' field")
        
        # Add step number
        step_data['step_number'] = len(self.steps) + 1
        step_data['created_at'] = timezone.now().isoformat()
        
        self.steps.append(step_data)
        self.save()
        return step_data
    
    def update_step(self, step_number, step_data):
        """Update a specific step"""
        if not self.steps or step_number < 1 or step_number > len(self.steps):
            raise ValueError(f"Invalid step number: {step_number}")
        
        # Preserve step number and created_at
        step_data['step_number'] = step_number
        if 'created_at' not in self.steps[step_number - 1]:
            step_data['created_at'] = timezone.now().isoformat()
        else:
            step_data['created_at'] = self.steps[step_number - 1]['created_at']
        
        step_data['updated_at'] = timezone.now().isoformat()
        self.steps[step_number - 1] = step_data
        self.save()
        return step_data
    
    def delete_step(self, step_number):
        """Delete a specific step and reorder remaining steps"""
        if not self.steps or step_number < 1 or step_number > len(self.steps):
            raise ValueError(f"Invalid step number: {step_number}")
        
        # Remove the step
        del self.steps[step_number - 1]
        
        # Reorder remaining steps
        for i, step in enumerate(self.steps):
            step['step_number'] = i + 1
            step['updated_at'] = timezone.now().isoformat()
        
        self.save()
        return True
    
    def reorder_steps(self, new_order):
        """Reorder steps based on new order list (step numbers)"""
        if not self.steps:
            return False
        
        if len(new_order) != len(self.steps):
            raise ValueError("New order must include all steps")
        
        # Create new steps list with reordered steps
        new_steps = []
        for new_step_num in new_order:
            step = next((s for s in self.steps if s.get('step_number') == new_step_num), None)
            if step:
                step['step_number'] = len(new_steps) + 1
                step['updated_at'] = timezone.now().isoformat()
                new_steps.append(step)
        
        self.steps = new_steps
        self.save()
        return True
    
    def validate_steps(self):
        """Validate that all steps have required fields"""
        if not self.steps:
            return True, "No steps defined"
        
        errors = []
        for i, step in enumerate(self.steps):
            step_num = i + 1
            
            # Skip validation if step is not a dictionary (legacy string data)
            if not isinstance(step, dict):
                continue
            
            required_fields = ['title', 'description', 'estimated_time']
            
            for field in required_fields:
                if field not in step or not step[field]:
                    errors.append(f"Step {step_num}: Missing or empty '{field}' field")
            
            # Validate estimated_time is positive
            if 'estimated_time' in step and isinstance(step['estimated_time'], (int, float)) and step['estimated_time'] <= 0:
                errors.append(f"Step {step_num}: Estimated time must be positive")
        
        return len(errors) == 0, errors
    
    def get_total_estimated_time(self):
        """Calculate total estimated time for all steps"""
        if not self.steps:
            return 0
        
        total_time = 0
        for step in self.steps:
            # Ensure step is a dictionary before accessing keys
            if isinstance(step, dict) and 'estimated_time' in step and isinstance(step['estimated_time'], (int, float)):
                total_time += step['estimated_time']
        
        return total_time
    
    def duplicate_procedure(self, new_name):
        """Create a duplicate of this procedure with a new name"""
        duplicate = MaintenanceProcedure.objects.create(
            property=self.property,
            name=new_name,
            group_id=self.group_id,
            category=self.category,
            frequency=self.frequency,
            responsible_department=self.responsible_department,
            description=self.description,
            steps=self.steps.copy() if self.steps else [],
            estimated_duration=self.estimated_duration,
            required_tools=self.required_tools,
            safety_notes=self.safety_notes,
            difficulty_level=self.difficulty_level
        )
        duplicate.machines.set(self.machines.all())
        return duplicate


class MaintenanceTaskImage(models.Model):
    """Model for storing maintenance task images (before/after)"""
    
    IMAGE_TYPE_CHOICES = [
        ('before', 'Before'),
        ('after', 'After'),
    ]
    
    # Maximum image dimensions
    MAX_SIZE = (800, 800)
    
    id = models.AutoField(primary_key=True)
    
    # FK to MaintenanceTask (MaintenanceProcedure)
    task = models.ForeignKey(
        MaintenanceProcedure,
        on_delete=models.CASCADE,
        related_name='task_images',
        help_text="Maintenance task this image belongs to"
    )
    
    # Image type (Before/After)
    image_type = models.CharField(
        max_length=10,
        choices=IMAGE_TYPE_CHOICES,
        help_text="Type of image (Before or After)"
    )
    
    # Image field
    image_url = models.ImageField(
        upload_to='maintenance_task_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif'])],
        help_text="Image file"
    )
    
    # JPEG version for PDF generation compatibility
    jpeg_path = models.CharField(
        max_length=500,
        null=True,
        blank=True,
        help_text="Path to JPEG version of the image for PDF generation"
    )
    
    uploaded_at = models.DateTimeField(auto_now_add=True)
    
    # Optional: track who uploaded
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_task_images',
        help_text="User who uploaded this image"
    )
    
    class Meta:
        ordering = ['task', 'image_type', '-uploaded_at']
        verbose_name = 'Maintenance Task Image'
        verbose_name_plural = 'Maintenance Task Images'
        indexes = [
            models.Index(fields=['task']),  # FK lookup
            models.Index(fields=['image_type']),  # Filter by type
            models.Index(fields=['uploaded_at']),  # Sort by upload date
            models.Index(fields=['task', 'image_type']),  # Common query pattern
        ]
    
    def __str__(self):
        return f"{self.task.name} - {self.get_image_type_display()} ({self.uploaded_at.strftime('%Y-%m-%d')})"
    
    def process_image(self, image_file, quality=85):
        """Process and resize the image, creating JPEG version for PDF generation compatibility"""
        try:
            img = Image.open(image_file)
            
            # Resize if image is larger than MAX_SIZE
            if img.width > self.MAX_SIZE[0] or img.height > self.MAX_SIZE[1]:
                img.thumbnail(self.MAX_SIZE, Image.Resampling.LANCZOS)
            
            # Convert RGBA to RGB if necessary
            if img.mode in ('RGBA', 'LA'):
                background = Image.new('RGB', img.size, (255, 255, 255))
                background.paste(img, mask=img.getchannel('A'))
                img = background
            
            # Convert to RGB if not already
            if img.mode != 'RGB':
                img = img.convert('RGB')
            
            # Create JPEG version
            jpeg_output = BytesIO()
            img.save(jpeg_output, 'JPEG', quality=quality, optimize=True)
            jpeg_output.seek(0)
            
            return {'jpeg': jpeg_output}
        except Exception as e:
            raise Exception(f"Error processing image: {e}")
    
    def save(self, *args, **kwargs):
        is_new = self.pk is None
        
        # Process and convert image only if it's a new image
        if is_new and self.image_url:
            try:
                # Process and convert image to JPEG format
                processed_images = self.process_image(self.image_url)
                
                # Generate filename for JPEG version
                image_path = Path(self.image_url.name)
                base_name = image_path.stem
                jpeg_name = f'{base_name}.jpg'
                
                # Save the JPEG version
                jpeg_path = str(image_path.parent / jpeg_name)
                jpeg_full_path = os.path.join(settings.MEDIA_ROOT, jpeg_path)
                
                # Ensure directory exists
                os.makedirs(os.path.dirname(jpeg_full_path), exist_ok=True)
                
                # Save JPEG file
                with open(jpeg_full_path, 'wb') as f:
                    f.write(processed_images['jpeg'].getvalue())
                
                # Store JPEG path for PDF generation
                self.jpeg_path = jpeg_path
                
                # Close the processed image
                processed_images['jpeg'].close()
                
            except Exception as e:
                logger.error(f"Error processing task image: {e}")
                # Don't fail the save if image processing fails
                pass
        
        super().save(*args, **kwargs)
    
    def delete(self, *args, **kwargs):
        """Remove image file when model instance is deleted"""
        if self.image_url and not type(self).objects.exclude(pk=self.pk).filter(image_url=self.image_url.name).exists():
            if os.path.isfile(self.image_url.path):
                os.remove(self.image_url.path)
        
        # Remove JPEG version if exists
        if self.jpeg_path and not type(self).objects.exclude(pk=self.pk).filter(jpeg_path=self.jpeg_path).exists():
            jpeg_full_path = os.path.join(settings.MEDIA_ROOT, self.jpeg_path)
            if os.path.isfile(jpeg_full_path):
                os.remove(jpeg_full_path)
        
        super().delete(*args, **kwargs)


class MaintenanceChecklist(models.Model):
    """Model for maintenance checklists"""
    maintenance = models.ForeignKey(
        PreventiveMaintenance, 
        on_delete=models.CASCADE, 
        related_name='checklists'
    )
    item = models.CharField(max_length=200)
    description = models.TextField(blank=True, null=True)
    is_completed = models.BooleanField(default=False)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, 
        on_delete=models.SET_NULL, 
        null=True, 
        blank=True,
        related_name='completed_checklist_items'
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)
    
    class Meta:
        ordering = ['order']
        verbose_name = 'Maintenance Checklist Item'
        verbose_name_plural = 'Maintenance Checklist Items'
    
    def __str__(self):
        return f"{self.maintenance.pm_id} - {self.item}"


class MaintenanceHistory(models.Model):
    """Model for tracking maintenance history"""
    maintenance = models.ForeignKey(
        PreventiveMaintenance,
        on_delete=models.CASCADE,
        related_name='history'
    )
    action = models.CharField(max_length=100)  # e.g., 'started', 'completed', 'rescheduled'
    notes = models.TextField(blank=True, null=True)
    performed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )
    timestamp = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-timestamp']
        verbose_name = 'Maintenance History'
        verbose_name_plural = 'Maintenance History'
    
    def __str__(self):
        return f"{self.maintenance.pm_id} - {self.action} at {self.timestamp}"


class MaintenanceSchedule(models.Model):
    """Model for managing maintenance schedules"""
    maintenance = models.OneToOneField(
        PreventiveMaintenance,
        on_delete=models.CASCADE,
        related_name='schedule'
    )
    is_recurring = models.BooleanField(default=True)
    next_occurrence = models.DateTimeField()
    recurrence_pattern = models.JSONField(
        default=dict,
        help_text="Pattern for recurring maintenance (e.g., {'type': 'monthly', 'day': 15})"
    )
    last_occurrence = models.DateTimeField(null=True, blank=True)
    total_occurrences = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    
    class Meta:
        verbose_name = 'Recurring Schedule'
        verbose_name_plural = 'Recurring Schedules'
    
    def __str__(self):
        return f"Schedule for {self.maintenance.pm_id}"


class UtilityConsumption(models.Model):
    """
    Model for tracking utility consumption data including electricity and water
    """
    MONTH_CHOICES = [
        (1, 'January'),
        (2, 'February'),
        (3, 'March'),
        (4, 'April'),
        (5, 'May'),
        (6, 'June'),
        (7, 'July'),
        (8, 'August'),
        (9, 'September'),
        (10, 'October'),
        (11, 'November'),
        (12, 'December'),
    ]
    
    id = models.AutoField(primary_key=True)
    property = models.ForeignKey(
        Property,
        on_delete=models.CASCADE,
        related_name='utility_consumptions',
        null=True,
        blank=True,
        help_text="Property associated with this utility consumption record"
    )
    month = models.IntegerField(
        choices=MONTH_CHOICES,
        help_text="Month of consumption (1-12)"
    )
    year = models.IntegerField(
        help_text="Year of consumption",
        default=timezone.now().year
    )
    
    # Electricity fields
    totalkwh = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Total kWh consumption"
    )
    onpeakkwh = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="On-peak kWh consumption"
    )
    offpeakkwh = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Off-peak kWh consumption"
    )
    totalelectricity = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Total electricity cost"
    )
    electricity_cost_budget = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Budgeted electricity cost for the month"
    )
    
    # Water fields
    water = models.DecimalField(
        verbose_name="Water Amount",
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Total water cost"
    )
    water_unit = models.DecimalField(
        verbose_name="Water Unit",
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Water consumption (in cubic meters or units)"
    )
    
    # Night sale field
    nightsale = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Night sale revenue or consumption"
    )
    
    # Metadata
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_utility_consumptions',
        help_text="User who created this record"
    )
    
    class Meta:
        ordering = ['-year', '-month', 'property']
        verbose_name = 'Utility Consumption'
        verbose_name_plural = 'Utility Consumptions'
        unique_together = [['property', 'month', 'year']]
        indexes = [
            models.Index(fields=['property', 'month', 'year']),
            models.Index(fields=['year', 'month']),
        ]
    
    def __str__(self):
        property_name = self.property.name if self.property else 'No Property'
        return f"{property_name} - {self.get_month_display()} {self.year}"


class InventoryCategory(models.Model):
    """Tenant-owned, administrator-managed inventory classification."""

    DEFAULTS = (
        ('tools', 'Tools', 10),
        ('parts', 'Parts', 20),
        ('supplies', 'Supplies', 30),
        ('equipment', 'Equipment', 40),
        ('consumables', 'Consumables', 50),
        ('safety_equipment', 'Safety Equipment', 60),
        ('other', 'Other', 70),
    )

    tenant = models.ForeignKey(
        Tenant,
        on_delete=models.CASCADE,
        related_name='inventory_categories',
        null=True,
        blank=True,
        help_text='Owning tenant. Blank is reserved for migrated unscoped inventory.',
    )
    name = models.CharField(max_length=100)
    code = models.SlugField(max_length=50)
    is_active = models.BooleanField(default=True, db_index=True)
    sort_order = models.PositiveIntegerField(default=0, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['sort_order', 'name', 'id']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'code'],
                condition=models.Q(tenant__isnull=False),
                name='unique_inventory_category_code_per_tenant',
            ),
            models.UniqueConstraint(
                fields=['code'],
                condition=models.Q(tenant__isnull=True),
                name='unique_unscoped_inventory_category_code',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'is_active', 'sort_order']),
        ]
        verbose_name = 'Inventory Category'
        verbose_name_plural = 'Inventory Categories'

    def __str__(self):
        return self.name

    @classmethod
    def ensure_defaults(cls, tenant):
        if tenant is None:
            return
        with transaction.atomic():
            for code, name, sort_order in cls.DEFAULTS:
                cls.objects.get_or_create(
                    tenant=tenant,
                    code=code,
                    defaults={'name': name, 'sort_order': sort_order},
                )


class Inventory(models.Model):
    """
    Model for tracking inventory items for maintenance engineers
    """
    STATUS_CHOICES = [
        ('available', 'Available'),
        ('low_stock', 'Low Stock'),
        ('out_of_stock', 'Out of Stock'),
        ('reserved', 'Reserved'),
        ('maintenance', 'Under Maintenance'),
    ]
    
    id = models.AutoField(primary_key=True)
    item_id = models.CharField(
        max_length=50,
        unique=True,
        blank=True,
        editable=False,
        help_text="Unique identifier for the inventory item"
    )
    name = models.CharField(
        max_length=255,
        help_text="Name of the inventory item"
    )
    description = models.TextField(
        blank=True,
        null=True,
        help_text="Description of the item"
    )
    category = models.ForeignKey(
        InventoryCategory,
        on_delete=models.PROTECT,
        related_name='inventory_items',
        help_text="Category of the inventory item"
    )
    quantity = models.PositiveIntegerField(
        default=0,
        help_text="Current quantity in stock"
    )
    min_quantity = models.PositiveIntegerField(
        default=0,
        help_text="Minimum quantity threshold for low stock alerts"
    )
    max_quantity = models.PositiveIntegerField(
        default=0,
        null=True,
        blank=True,
        help_text="Maximum quantity capacity"
    )
    unit = models.CharField(
        max_length=50,
        default='pcs',
        help_text="Unit of measurement (e.g., pcs, kg, liters)"
    )
    unit_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Unit price of the item"
    )
    location = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Storage location of the item"
    )
    supplier = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Supplier or vendor name"
    )
    supplier_contact = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Supplier contact information"
    )
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='available',
        help_text="Current status of the item"
    )
    property = models.ForeignKey(
        Property,
        on_delete=models.CASCADE,
        related_name='inventory_items',
        null=True,
        blank=True,
        help_text="Property associated with this inventory item"
    )
    room = models.ForeignKey(
        Room,
        on_delete=models.SET_NULL,
        related_name='inventory_items',
        null=True,
        blank=True,
        help_text="Room where the item is stored"
    )
    jobs = models.ManyToManyField(
        'Job',
        related_name='inventory_items',
        blank=True,
        help_text="Jobs where this inventory item was used"
    )
    preventive_maintenances = models.ManyToManyField(
        'PreventiveMaintenance',
        related_name='inventory_items',
        blank=True,
        help_text="Preventive maintenance tasks where this inventory item was used"
    )
    last_restocked = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Date when item was last restocked"
    )
    expiry_date = models.DateField(
        null=True,
        blank=True,
        help_text="Expiry date if applicable"
    )
    notes = models.TextField(
        blank=True,
        null=True,
        help_text="Additional notes about the item"
    )
    image = models.ImageField(
        upload_to='inventory_images/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif'])],
        null=True,
        blank=True,
        help_text="Image of the inventory item"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        related_name='created_inventory_items',
        null=True,
        blank=True,
        help_text="User who created this inventory item"
    )
    
    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Inventory Item'
        verbose_name_plural = 'Inventory Items'
        indexes = [
            models.Index(fields=['item_id']),
            models.Index(fields=['category', 'status']),
            models.Index(fields=['property', 'status']),
            models.Index(fields=['status']),
        ]
    
    def save(self, *args, **kwargs):
        """Auto-generate item_id if not provided"""
        if self.category_id is None and self.property_id:
            tenant_id = self.property.tenant_id
            if tenant_id:
                category = InventoryCategory.objects.filter(
                    tenant_id=tenant_id,
                    code='other',
                    is_active=True,
                ).first()
                if category is None:
                    raise ValidationError({
                        'category': 'An active inventory category is required.'
                    })
                self.category = category
        property_tenant_id = self.property.tenant_id if self.property_id else None
        category_tenant_id = self.category.tenant_id if self.category_id else None
        if property_tenant_id != category_tenant_id:
            raise ValidationError({
                'category': 'Inventory category must belong to the property tenant.'
            })
        if self.category_id and not self.category.is_active:
            previous_category_id = None
            if not self._state.adding:
                previous_category_id = type(self).objects.filter(pk=self.pk).values_list(
                    'category_id', flat=True
                ).first()
            if previous_category_id != self.category_id:
                raise ValidationError({
                    'category': 'Inactive categories cannot be newly assigned.'
                })
        if not self.item_id:
            # Generate item_id: INV-YYYYMMDD-XXXX format
            date_str = timezone.now().strftime('%Y%m%d')
            last_item = Inventory.objects.filter(
                item_id__startswith=f'INV-{date_str}'
            ).order_by('-item_id').first()
            
            if last_item and last_item.item_id:
                try:
                    last_num = int(last_item.item_id.split('-')[-1])
                    next_num = last_num + 1
                except (ValueError, IndexError):
                    next_num = 1
            else:
                next_num = 1
            
            self.item_id = f'INV-{date_str}-{next_num:04d}'
        
        # Auto-update status based on quantity
        if self.quantity <= 0:
            self.status = 'out_of_stock'
        elif self.quantity < self.min_quantity:
            self.status = 'low_stock'
        elif self.status in ('out_of_stock', 'low_stock') and self.quantity >= self.min_quantity:
            self.status = 'available'
        
        super().save(*args, **kwargs)
    
    def __str__(self):
        return f"{self.item_id} - {self.name} ({self.quantity} {self.unit})"

class InventoryUsage(models.Model):
    """Immutable stock movement ledger for parts consumed by jobs or PM work."""

    SOURCE_CHOICES = [
        ('job', 'Work Order'),
        ('preventive_maintenance', 'Preventive Maintenance'),
        ('manual', 'Manual Adjustment'),
    ]

    inventory = models.ForeignKey(
        Inventory,
        on_delete=models.PROTECT,
        related_name='usage_records',
    )
    job = models.ForeignKey(
        Job,
        on_delete=models.SET_NULL,
        related_name='inventory_usage_records',
        null=True,
        blank=True,
    )
    preventive_maintenance = models.ForeignKey(
        PreventiveMaintenance,
        on_delete=models.SET_NULL,
        related_name='inventory_usage_records',
        null=True,
        blank=True,
    )
    property = models.ForeignKey(
        Property,
        on_delete=models.CASCADE,
        related_name='inventory_usage_records',
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    total_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    source = models.CharField(max_length=30, choices=SOURCE_CHOICES, default='manual')
    notes = models.TextField(blank=True, null=True)
    consumed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        related_name='inventory_usage_records',
        null=True,
        blank=True,
    )
    consumed_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-consumed_at']
        indexes = [
            models.Index(fields=['inventory', 'consumed_at']),
            models.Index(fields=['property', 'consumed_at']),
            models.Index(fields=['job']),
            models.Index(fields=['preventive_maintenance']),
            models.Index(fields=['source', 'consumed_at']),
        ]

    def __str__(self):
        return f"{self.inventory.item_id} x{self.quantity} ({self.source})"

    def clean(self):
        if self.job_id and self.preventive_maintenance_id:
            raise ValidationError("Usage can be linked to either a job or a preventive maintenance task, not both.")
        if not self.property_id and self.inventory_id:
            self.property = self.inventory.property

    def save(self, *args, **kwargs):
        if not self.property_id and self.inventory_id:
            self.property = self.inventory.property
        if self.unit_cost is None and self.inventory_id:
            self.unit_cost = self.inventory.unit_price
        if self.unit_cost is not None:
            self.total_cost = self.unit_cost * self.quantity
        super().save(*args, **kwargs)


class WorkspaceReport(models.Model):
    """
    Model for creating workspace reports with images, status, descriptions, 
    topic selection, and custom text fields. Supports PDF export.
    """
    STATUS_CHOICES = [
        ('draft', 'Draft'),
        ('pending_review', 'Pending Review'),
        ('in_progress', 'In Progress'),
        ('approved', 'Approved'),
        ('completed', 'Completed'),
        ('rejected', 'Rejected'),
        ('archived', 'Archived'),
    ]
    
    PRIORITY_CHOICES = [
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
        ('urgent', 'Urgent'),
    ]
    
    # Maximum image dimensions
    MAX_SIZE = (1200, 1200)
    
    id = models.AutoField(primary_key=True)
    report_id = models.CharField(
        max_length=50,
        unique=True,
        blank=True,
        editable=False,
        help_text="Unique identifier for the report (auto-generated)"
    )
    
    # Topic/Subject
    topic = models.ForeignKey(
        Topic,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='workspace_reports',
        help_text="Topic/Subject of the report"
    )
    custom_topic = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Custom topic if not selecting from predefined topics"
    )
    
    # Main content
    title = models.CharField(
        max_length=255,
        help_text="Report title"
    )
    description = models.TextField(
        help_text="Detailed description of the report"
    )
    
    # Custom text fields for flexible content
    custom_text_1 = models.TextField(
        blank=True,
        null=True,
        verbose_name="Custom Text 1",
        help_text="Additional custom text field (e.g., observations, findings)"
    )
    custom_text_2 = models.TextField(
        blank=True,
        null=True,
        verbose_name="Custom Text 2",
        help_text="Additional custom text field (e.g., recommendations)"
    )
    custom_text_3 = models.TextField(
        blank=True,
        null=True,
        verbose_name="Custom Text 3",
        help_text="Additional custom text field (e.g., action items)"
    )
    
    # Custom field labels (so admin can customize the field names)
    custom_text_1_label = models.CharField(
        max_length=100,
        default="Observations",
        help_text="Label for Custom Text 1 field"
    )
    custom_text_2_label = models.CharField(
        max_length=100,
        default="Recommendations",
        help_text="Label for Custom Text 2 field"
    )
    custom_text_3_label = models.CharField(
        max_length=100,
        default="Action Items",
        help_text="Label for Custom Text 3 field"
    )
    
    # Status and priority
    status = models.CharField(
        max_length=20,
        choices=STATUS_CHOICES,
        default='draft',
        help_text="Current status of the report"
    )
    priority = models.CharField(
        max_length=20,
        choices=PRIORITY_CHOICES,
        default='medium',
        help_text="Priority level of the report"
    )
    
    # Images
    image_1 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 1",
        help_text="Primary image for the report"
    )
    image_1_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 1"
    )
    
    image_2 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 2",
        help_text="Secondary image for the report"
    )
    image_2_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 2"
    )
    
    image_3 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 3",
        help_text="Third image for the report"
    )
    image_3_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 3"
    )
    
    image_4 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 4",
        help_text="Fourth image for the report"
    )
    image_4_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 4"
    )
    
    # Additional images (5-15) for single-page PDF grid layout
    image_5 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 5",
        help_text="Image 5 for the report"
    )
    image_5_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 5"
    )
    
    image_6 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 6",
        help_text="Image 6 for the report"
    )
    image_6_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 6"
    )
    
    image_7 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 7",
        help_text="Image 7 for the report"
    )
    image_7_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 7"
    )
    
    image_8 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 8",
        help_text="Image 8 for the report"
    )
    image_8_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 8"
    )
    
    image_9 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 9",
        help_text="Image 9 for the report"
    )
    image_9_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 9"
    )
    
    image_10 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 10",
        help_text="Image 10 for the report"
    )
    image_10_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 10"
    )
    
    image_11 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 11",
        help_text="Image 11 for the report"
    )
    image_11_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 11"
    )
    
    image_12 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 12",
        help_text="Image 12 for the report"
    )
    image_12_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 12"
    )
    
    image_13 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 13",
        help_text="Image 13 for the report"
    )
    image_13_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 13"
    )
    
    image_14 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 14",
        help_text="Image 14 for the report"
    )
    image_14_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 14"
    )
    
    image_15 = models.ImageField(
        upload_to='workspace_reports/%Y/%m/',
        validators=[FileExtensionValidator(['png', 'jpg', 'jpeg', 'gif', 'webp'])],
        null=True,
        blank=True,
        verbose_name="Image 15",
        help_text="Image 15 for the report"
    )
    image_15_caption = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Caption for Image 15"
    )
    
    # JPEG paths for PDF generation (all 15 images)
    image_1_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_2_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_3_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_4_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_5_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_6_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_7_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_8_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_9_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_10_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_11_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_12_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_13_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_14_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    image_15_jpeg_path = models.CharField(max_length=500, null=True, blank=True)
    
    # Relationships
    property = models.ForeignKey(
        Property,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='workspace_reports',
        help_text="Property associated with this report"
    )
    
    # Supplier information
    supplier = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        help_text="Supplier or vendor name"
    )
    
    # Metadata
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_workspace_reports',
        help_text="User who created this report"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='updated_workspace_reports',
        help_text="User who last updated this report"
    )
    
    # Date fields
    report_date = models.DateField(
        default=timezone.now,
        help_text="Date of the report"
    )
    due_date = models.DateField(
        null=True,
        blank=True,
        help_text="Due date for any actions required"
    )
    completed_date = models.DateField(
        null=True,
        blank=True,
        help_text="Date when report actions were completed"
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    # Additional notes
    notes = models.TextField(
        blank=True,
        null=True,
        help_text="Additional notes or comments"
    )
    
    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Workspace Report'
        verbose_name_plural = 'Workspace Reports'
        indexes = [
            models.Index(fields=['report_id']),
            models.Index(fields=['status']),
            models.Index(fields=['priority']),
            models.Index(fields=['property']),
            models.Index(fields=['topic']),
            models.Index(fields=['created_by']),
            models.Index(fields=['report_date']),
            models.Index(fields=['created_at']),
            models.Index(fields=['status', 'priority']),
            models.Index(fields=['property', 'status']),
        ]
    
    def __str__(self):
        return f"{self.report_id} - {self.title}"
    
    def save(self, *args, **kwargs):
        # Generate report_id if not set
        if not self.report_id:
            date_str = timezone.now().strftime('%Y%m%d')
            last_report = WorkspaceReport.objects.filter(
                report_id__startswith=f'RPT-{date_str}'
            ).order_by('-report_id').first()
            
            if last_report and last_report.report_id:
                try:
                    last_num = int(last_report.report_id.split('-')[-1])
                    next_num = last_num + 1
                except (ValueError, IndexError):
                    next_num = 1
            else:
                next_num = 1
            
            self.report_id = f'RPT-{date_str}-{next_num:04d}'
        
        # Process images and create JPEG versions for PDF (all 15 images)
        for i in range(1, 16):
            image_field = getattr(self, f'image_{i}', None)
            if image_field and hasattr(self, f'_image_{i}_changed') and getattr(self, f'_image_{i}_changed'):
                jpeg_path = self._process_image_to_jpeg(image_field)
                if jpeg_path:
                    setattr(self, f'image_{i}_jpeg_path', jpeg_path)
                setattr(self, f'_image_{i}_changed', False)
        
        super().save(*args, **kwargs)
    
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Store original image paths to detect changes (all 15 images)
        for i in range(1, 16):
            setattr(self, f'_original_image_{i}', getattr(self, f'image_{i}', None))
            setattr(self, f'_image_{i}_changed', False)
    
    def clean(self):
        super().clean()
        # Mark images as changed if they differ from the original (all 15 images)
        for i in range(1, 16):
            original = getattr(self, f'_original_image_{i}', None)
            current = getattr(self, f'image_{i}', None)
            if current != original:
                setattr(self, f'_image_{i}_changed', True)
    
    def _process_image_to_jpeg(self, image_field, quality=85):
        """Process image and create JPEG version for PDF generation"""
        if not image_field:
            return None
        
        try:
            img = Image.open(image_field)
            
            # Resize if image is larger than MAX_SIZE
            if img.width > self.MAX_SIZE[0] or img.height > self.MAX_SIZE[1]:
                img.thumbnail(self.MAX_SIZE, Image.Resampling.LANCZOS)
            
            # Convert RGBA to RGB if necessary
            if img.mode in ('RGBA', 'LA'):
                background = Image.new('RGB', img.size, (255, 255, 255))
                background.paste(img, mask=img.getchannel('A'))
                img = background
            
            # Convert to RGB if not already
            if img.mode != 'RGB':
                img = img.convert('RGB')
            
            # Generate JPEG path
            image_path = Path(image_field.name)
            jpeg_name = f'{image_path.stem}.jpg'
            jpeg_path = str(image_path.parent / jpeg_name)
            jpeg_full_path = os.path.join(settings.MEDIA_ROOT, jpeg_path)
            
            # Ensure directory exists
            os.makedirs(os.path.dirname(jpeg_full_path), exist_ok=True)
            
            # Save JPEG file
            img.save(jpeg_full_path, 'JPEG', quality=quality, optimize=True)
            
            return jpeg_path
            
        except Exception as e:
            logger.error(f"Error processing image for WorkspaceReport: {e}")
            return None
    
    def get_topic_display(self):
        """Return the topic name (custom or from Topic model)"""
        if self.custom_topic:
            return self.custom_topic
        if self.topic:
            return self.topic.title
        return "No Topic"
    
    def get_images(self):
        """Return a list of all images with their captions (up to 15 images)"""
        images = []
        for i in range(1, 16):
            image = getattr(self, f'image_{i}', None)
            caption = getattr(self, f'image_{i}_caption', None) or f'Image {i}'
            if image:
                images.append({
                    'image': image,
                    'caption': caption,
                    'jpeg_path': getattr(self, f'image_{i}_jpeg_path', None)
                })
        return images
    
    def delete(self, *args, **kwargs):
        """Remove image files when model instance is deleted (all 15 images)"""
        for i in range(1, 16):
            image_field = getattr(self, f'image_{i}', None)
            if image_field and hasattr(image_field, 'path') and os.path.isfile(image_field.path):
                try:
                    os.remove(image_field.path)
                except OSError:
                    pass
            
            # Remove JPEG version
            jpeg_path = getattr(self, f'image_{i}_jpeg_path', None)
            if jpeg_path:
                jpeg_full_path = os.path.join(settings.MEDIA_ROOT, jpeg_path)
                if os.path.isfile(jpeg_full_path):
                    try:
                        os.remove(jpeg_full_path)
                    except OSError:
                        pass

        super().delete(*args, **kwargs)


class PushSubscription(models.Model):
    """
    A Web Push subscription returned by `PushManager.subscribe()` on the
    client. One user can have multiple subscriptions (laptop + phone + tablet).
    The `endpoint` is globally unique per browser instance, so we use it as
    the natural key for upserts.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='push_subscriptions',
    )
    endpoint = models.URLField(max_length=512, unique=True)
    p256dh = models.CharField(max_length=255, help_text='Client public key (base64url).')
    auth = models.CharField(max_length=255, help_text='Client auth secret (base64url).')
    user_agent = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)

    class Meta:
        verbose_name = 'Push subscription'
        verbose_name_plural = 'Push subscriptions'
        indexes = [
            models.Index(fields=['user', 'is_active']),
        ]

    def __str__(self):
        return f'PushSubscription({self.user_id}, {self.endpoint[:40]}…)'


class ScheduledTaskRun(models.Model):
    STATUS_CHOICES = [
        ('running', 'Running'), ('succeeded', 'Succeeded'),
        ('partial', 'Partially succeeded'), ('failed', 'Failed'),
        ('skipped', 'No email attempts'), ('dry_run', 'Dry run'),
    ]
    task_name = models.CharField(max_length=100, db_index=True)
    source = models.CharField(max_length=10, choices=[('cron', 'Cron'), ('manual', 'Manual')])
    scope = models.CharField(max_length=100, blank=True)
    dry_run = models.BooleanField(default=False)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default='running', db_index=True)
    started_at = models.DateTimeField(default=timezone.now, db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    attempted_count = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    error_code = models.CharField(max_length=100, blank=True)

    class Meta:
        ordering = ['-started_at', '-pk']
        verbose_name = 'Cron & email status'
        verbose_name_plural = 'Cron & email status'

    def __str__(self):
        return f'{self.task_name} · {self.started_at:%Y-%m-%d %H:%M} · {self.status}'


class EmailDeliveryLog(models.Model):
    run = models.ForeignKey(ScheduledTaskRun, null=True, blank=True, on_delete=models.SET_NULL, related_name='deliveries')
    property = models.ForeignKey(Property, null=True, blank=True, on_delete=models.SET_NULL, related_name='email_deliveries')
    recipient = models.CharField(max_length=254)
    subject = models.CharField(max_length=255)
    status = models.CharField(max_length=10, choices=[('sending', 'Sending'), ('sent', 'Accepted / sent'), ('failed', 'Failed')], default='sending', db_index=True)
    provider = models.CharField(max_length=20, blank=True, choices=[('mailersend', 'MailerSend'), ('smtp', 'SMTP')])
    provider_message_id = models.CharField(max_length=128, blank=True)
    http_status = models.PositiveSmallIntegerField(null=True, blank=True)
    error_code = models.CharField(max_length=100, blank=True)
    started_at = models.DateTimeField(default=timezone.now, db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-started_at', '-pk']
        verbose_name = 'Email delivery'
        verbose_name_plural = 'Email delivery history'

    def __str__(self):
        return f'{self.recipient} · {self.status}'


class DailySummaryRecipient(models.Model):
    email = models.EmailField(unique=True)
    name = models.CharField(max_length=100, blank=True)
    is_active = models.BooleanField(default=True, help_text='Receive the default daily summary covering all properties.')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['email']
        verbose_name = 'Daily summary recipient'
        verbose_name_plural = 'Daily summary recipients'

    def clean(self):
        super().clean()
        self.email = self.email.strip().lower()

    def save(self, *args, **kwargs):
        self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.email

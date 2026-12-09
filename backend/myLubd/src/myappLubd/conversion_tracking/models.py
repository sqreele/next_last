"""Internal receipts; only opaque IDs and allowlisted payment fields go to Google."""
import uuid
from django.conf import settings
from django.db import models


class ConversionReceipt(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.CharField(max_length=20)
    source = models.CharField(max_length=200, unique=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)
    tenant = models.ForeignKey('myappLubd.Tenant', null=True, on_delete=models.CASCADE)
    payment = models.JSONField(default=dict)
    analytics_claimed = models.BooleanField(default=False)
    ads_claimed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = 'conversion_tracking'

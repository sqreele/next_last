"""Record successful new StayMaint accounts after the creating transaction commits."""
import os

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver


@receiver(post_save, sender=get_user_model(), dispatch_uid='conversion_tracking.new_staymaint_account')
def account_created(sender, instance, created, raw=False, **kwargs):
    if (not created or raw or os.getenv('APP_ENV') != 'production'
            or getattr(settings, 'DEMO_MODE', False)):
        return

    def record_committed_account():
        from ..analytics import record_signup, safely_record
        safely_record(record_signup, instance)

    # Serializer/admin failures and rolled-back transactions never become signups.
    transaction.on_commit(record_committed_account, using=instance._state.db)

import uuid
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('myappLubd', '0109_pm_recurrence_source_pm'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.CreateModel(
        name='ConversionReceipt',
        fields=[
            ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ('event', models.CharField(max_length=20)),
            ('source', models.CharField(max_length=200, unique=True)),
            ('payment', models.JSONField(default=dict)),
            ('analytics_claimed', models.BooleanField(default=False)),
            ('ads_claimed', models.BooleanField(default=False)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('user', models.ForeignKey(null=True, on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
            ('tenant', models.ForeignKey(null=True, on_delete=django.db.models.deletion.CASCADE, to='myappLubd.tenant')),
        ],
    )]

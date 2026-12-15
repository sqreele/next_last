from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('myappLubd', '0111_utilityconsumption_water_unit'),
    ]

    operations = [
        migrations.AddField(
            model_name='property',
            name='restrict_job_topics',
            field=models.BooleanField(
                default=False,
                help_text='Enable to limit new jobs to the selected topics. An empty selection allows no topics.',
                verbose_name='Use property-specific job topics',
            ),
        ),
        migrations.AddField(
            model_name='property',
            name='allowed_job_topics',
            field=models.ManyToManyField(
                blank=True,
                help_text='Only topics visible in Create Job can be used when the limit is enabled.',
                related_name='allowed_job_properties',
                to='myappLubd.topic',
                verbose_name='Allowed topics',
            ),
        ),
    ]

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('myappLubd', '0110_individual_property_billing'),
    ]

    operations = [
        migrations.AlterField(
            model_name='utilityconsumption',
            name='water',
            field=models.DecimalField(
                blank=True, decimal_places=2, help_text='Total water cost',
                max_digits=10, null=True, verbose_name='Water Amount',
            ),
        ),
        migrations.AddField(
            model_name='utilityconsumption',
            name='water_unit',
            field=models.DecimalField(
                blank=True, decimal_places=2,
                help_text='Water consumption (in cubic meters or units)',
                max_digits=10, null=True, verbose_name='Water Unit',
            ),
        ),
    ]

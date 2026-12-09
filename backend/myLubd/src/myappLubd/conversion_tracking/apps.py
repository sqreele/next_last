from django.apps import AppConfig


class ConversionTrackingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'myappLubd.conversion_tracking'
    verbose_name = 'Conversion tracking'

    def ready(self):
        from . import signals  # noqa: F401

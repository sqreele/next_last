"""Group permission-filtered admin models for the sidebar."""
from django import template

register = template.Library()

NAVIGATION_GROUPS = (
    ('jobs', 'Jobs & Reports', (
        'Job', 'JobImage', 'JobComment', 'DeletedJob', 'WorkspaceReport',
    )),
    ('maintenance', 'Preventive Maintenance', (
        'PreventiveMaintenance', 'PMMasterPlan', 'Machine', 'MaintenanceProcedure',
        'MaintenanceChecklist', 'MaintenanceSchedule', 'MaintenanceHistory',
        'MaintenanceTaskImage',
    )),
    ('inventory', 'Inventory & Utilities', (
        'Inventory', 'InventoryCategory', 'InventoryUsage', 'UtilityConsumption',
    )),
    ('properties', 'Properties & Locations', ('Property', 'Room', 'Area', 'Topic')),
    ('users', 'Users & Access', (
        'User', 'UserProfile', 'AuthIdentity', 'Session', 'TenantMembership', 'PlatformMembership',
        'TenantInvitation',
    )),
    ('billing', 'Tenants & Billing', (
        'Tenant', 'SubscriptionPlan', 'TenantSubscription', 'BillingIssuerSettings',
        'BillingWebhookEvent', 'UsageMetric',
    )),
    ('notifications', 'Notifications & Monitoring', (
        'LineGroupPairing', 'DailySummaryRecipient', 'EmailDeliveryLog', 'ScheduledTaskRun',
    )),
)


@register.simple_tag
def grouped_admin_navigation(app_list, request):
    groups = {
        key: {'key': key, 'name': name, 'models': []}
        for key, name, _ in NAVIGATION_GROUPS
    }
    model_groups = {
        ('myappLubd', model): key
        for key, _, models in NAVIGATION_GROUPS
        for model in models
    }
    model_groups.update({('auth', 'User'): 'users', ('auth', 'Group'): 'users'})

    for app in app_list:
        for model in app['models']:
            key = model_groups.get((app['app_label'], model['object_name']))
            if key is None:
                key = f"app-{app['app_label']}"
                groups.setdefault(key, {'key': key, 'name': app['name'], 'models': []})
            active = bool(
                model.get('admin_url') and request.path.startswith(model['admin_url'])
            ) or request.path == model.get('add_url')
            groups[key]['models'].append({**model, 'active': active})

    return [
        {**group, 'active': any(model['active'] for model in group['models'])}
        for group in groups.values() if group['models']
    ]

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from . import views
from .views import (
    RoomViewSet, TopicViewSet, JobViewSet, PropertyViewSet,
    UserProfileViewSet, UserViewSet, MachineViewSet,
    PreventiveMaintenanceImageUploadView, PreventiveMaintenanceViewSet,
    MaintenanceProcedureViewSet, UtilityConsumptionViewSet, InventoryViewSet,
    AreaViewSet, TenantViewSet, TenantMembershipViewSet,
    SubscriptionPlanViewSet, TenantSubscriptionViewSet, UsageMetricViewSet,
    LegacyApplicationAuthEnabled,
)
from .invitations import (
    TenantInvitationAcceptView,
    TenantInvitationPreviewView,
    TenantInvitationViewSet,
)
from .billing.views import (
    StripeCheckoutView, StripePortalView, StripeWebhookView, BillingProfileView,
    PromptPayInvoiceView, BillingInvoiceListView, BillingInvoicePayView, BillingDocumentView,
)
from .billing.company_views import CompanyOverviewView, CompanyPreviewView, CompanyConfirmView, CompanyOperationView
from .line_integration import LineWebhookView
from .analytics import ConversionEventsView
from .contact import ContactSubmissionView
from .demo_api import DemoImageView, DemoJobCommentView, DemoJobView, DemoResetView, DemoSnapshotView, DemoDocumentView
from .demo_email_preview import DemoEmailPreviewView
from .platform_api import (
    PlatformSummaryView, PlatformTenantDetailView, PlatformTenantsView,
    PlatformSubscriptionDetailView, PlatformSubscriptionsView, PlatformUsageView,
    PlatformWebhookEventsView, PublicCommercialPlansView,
)

# Set the app name
app_name = 'myappLubd'

class GatedTokenObtainPairView(TokenObtainPairView):
    permission_classes = [LegacyApplicationAuthEnabled]


class GatedTokenRefreshView(TokenRefreshView):
    permission_classes = [LegacyApplicationAuthEnabled]
# Create a router and register viewsets
router = DefaultRouter()
# Register ViewSets with the router
router.register(r'properties', PropertyViewSet, basename='property')
router.register(r'rooms', RoomViewSet, basename='room')
router.register(r'topics', TopicViewSet, basename='topic')
router.register(r'jobs', JobViewSet, basename='job')
router.register(r'preventive-maintenance', PreventiveMaintenanceViewSet, basename='preventive-maintenance')
router.register(r'maintenance-procedures', MaintenanceProcedureViewSet, basename='maintenance-procedures')
router.register(r'machines', MachineViewSet, basename='machine')
router.register(r'users', UserViewSet, basename='user')
router.register(r'user-profiles', UserProfileViewSet, basename='user-profile')
router.register(r'utility-consumption', UtilityConsumptionViewSet, basename='utility-consumption')
router.register(r'inventory', InventoryViewSet, basename='inventory')
router.register(r'areas', AreaViewSet, basename='area')
router.register(r'tenants', TenantViewSet, basename='tenant')
router.register(r'tenant-memberships', TenantMembershipViewSet, basename='tenant-membership')
router.register(r'subscription-plans', SubscriptionPlanViewSet, basename='subscription-plan')
router.register(r'tenant-subscriptions', TenantSubscriptionViewSet, basename='tenant-subscription')
router.register(r'usage-metrics', UsageMetricViewSet, basename='usage-metric')
router.register(r'tenant-invitations', TenantInvitationViewSet, basename='tenant-invitation')


# Define the URL patterns
urlpatterns = [
    # Static file serving (fallback when Django's built-in serving fails)
    path('static/<path:file_path>', views.serve_static_file, name='serve_static_file'),

    path('api/v1/analytics/events/', ConversionEventsView.as_view(), name='conversion-events'),
    path('api/v1/billing/checkout/', StripeCheckoutView.as_view(), name='stripe-checkout'),
    path('api/v1/billing/company/', CompanyOverviewView.as_view(), name='company-billing'),
    path('api/v1/billing/preview/', CompanyPreviewView.as_view(), name='company-billing-preview'),
    path('api/v1/billing/confirm/', CompanyConfirmView.as_view(), name='company-billing-confirm'),
    path('api/v1/billing/operation/', CompanyOperationView.as_view(), name='company-billing-operation'),
    path('api/v1/billing/portal/', StripePortalView.as_view(), name='stripe-portal'),
    path('api/v1/billing/profile/', BillingProfileView.as_view(), name='billing-profile'),
    path('api/v1/billing/promptpay/', PromptPayInvoiceView.as_view(), name='billing-promptpay'),
    path('api/v1/billing/invoices/', BillingInvoiceListView.as_view(), name='billing-invoices'),
    path('api/v1/billing/invoice-pay/', BillingInvoicePayView.as_view(), name='billing-invoice-pay'),
    path('api/v1/billing/document/', BillingDocumentView.as_view(), name='billing-document'),
    path('api/v1/billing/webhooks/stripe/', StripeWebhookView.as_view(), name='stripe-webhook'),
    path('api/v1/commercial-plans/', PublicCommercialPlansView.as_view(), name='commercial-plans'),
    path('api/v1/integrations/line/webhook/', LineWebhookView.as_view(), name='line-webhook'),
    path('api/v1/public/contact/', ContactSubmissionView.as_view(), name='public-contact'),
    path('api/v1/demo/', DemoSnapshotView.as_view(), name='public-demo'),
    path('api/v1/demo/email-preview/', DemoEmailPreviewView.as_view(), name='public-demo-email-preview'),
    path('api/v1/demo/reset/', DemoResetView.as_view(), name='public-demo-reset'),
    path('api/v1/demo/jobs/<str:job_id>/', DemoJobView.as_view(), name='public-demo-job'),
    path('api/v1/demo/jobs/<str:job_id>/comments/', DemoJobCommentView.as_view(), name='public-demo-job-comment'),
    path('api/v1/demo/images/<int:image_id>/', DemoImageView.as_view(), name='public-demo-image'),
    path('api/v1/demo/documents/<int:document_id>/', DemoDocumentView.as_view(), name='public-demo-document'),

    # Internal platform operations APIs. These intentionally remain outside
    # tenant-scoped routers and implement GET only.
    path('api/v1/platform/summary/', PlatformSummaryView.as_view(), name='platform-summary'),
    path('api/v1/platform/tenants/', PlatformTenantsView.as_view(), name='platform-tenants'),
    path('api/v1/platform/tenants/<str:tenant_id>/', PlatformTenantDetailView.as_view(), name='platform-tenant-detail'),
    path('api/v1/platform/subscriptions/', PlatformSubscriptionsView.as_view(), name='platform-subscriptions'),
    path('api/v1/platform/subscriptions/<int:pk>/', PlatformSubscriptionDetailView.as_view(), name='platform-subscription-detail'),
    path('api/v1/platform/usage/', PlatformUsageView.as_view(), name='platform-usage'),
    path('api/v1/platform/webhook-events/', PlatformWebhookEventsView.as_view(), name='platform-webhook-events'),
    
    # Preventive maintenance endpoints (MUST come before router to avoid conflicts)
    path('api/v1/preventive-maintenance/jobs/', views.get_preventive_maintenance_jobs, name='preventive_maintenance_jobs'),
    path('api/v1/preventive-maintenance/rooms/', views.get_preventive_maintenance_rooms, name='preventive_maintenance_rooms'),
    path('api/v1/preventive-maintenance/topics/', views.get_preventive_maintenance_topics, name='preventive_maintenance_topics'),
    path('api/v1/preventive-maintenance/<str:pm_id>/upload-images/', PreventiveMaintenanceImageUploadView.as_view(), name='upload_pm_images'),
    path(
        'api/v1/preventive-maintenance/<str:pm_id>/images/<str:image_id>/',
        views.PreventiveMaintenanceImageDeleteView.as_view(),
        name='delete_pm_image',
    ),

    # Invitation secrets are accepted only in POST bodies. There are no token
    # query-string or route-segment variants.
    path(
        'api/v1/invitations/preview/',
        TenantInvitationPreviewView.as_view(),
        name='tenant-invitation-preview',
    ),
    path(
        'api/v1/invitations/accept/',
        TenantInvitationAcceptView.as_view(),
        name='tenant-invitation-accept',
    ),
    
    # API routes under 'api/v1/' (router must come after specific paths)
    path('api/v1/', include(router.urls)),
    
    # Authentication endpoints
    path('api/v1/token/', GatedTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/v1/token/refresh/', GatedTokenRefreshView.as_view(), name='token_refresh'),
    path('api/v1/auth/session/', views.CustomSessionView.as_view(), name='auth_session'),
    path('api/v1/auth/_log', views.log_view, name='log_view'),
    path('api/v1/auth/check/', views.auth_check, name='auth_check'),
    path('api/v1/auth/login/', views.login_view, name='login'),
    path('api/v1/auth/register/', views.RegisterView.as_view(), name='register'),
    path('api/v1/auth/google/', views.google_auth, name='google_auth'),
    path('api/v1/auth/providers/', views.auth_providers, name='auth_providers'),
    path('api/v1/auth/password/forgot/', views.forgot_password, name='forgot_password'),
    path('api/v1/auth/password/reset/', views.reset_password, name='reset_password'),
    path('api/v1/auth/profile/update/', views.update_user_profile, name='update_user_profile'),
    
    # AI Chatbot endpoint
    path('api/v1/ai/chat/', views.chat_with_gemini, name='chat_with_gemini'),

    # Health check
    path('api/v1/health/', views.health_check, name='health_check'),

    # Dashboard summary
    path('api/v1/dashboard/summary/', views.get_dashboard_summary, name='dashboard_summary'),
    
    # CSRF token endpoint
    path('api/v1/csrf-token/', views.get_csrf_token, name='get_csrf_token'),
    
    # PDF Report Generation
    path('api/v1/maintenance/report/pdf/', views.generate_maintenance_pdf_report, name='maintenance_pdf_report'),
    
    # Property preventive maintenance
    path('api/v1/properties/<str:property_id>/is-preventivemaintenance/', views.property_is_preventivemaintenance, name='property_is_preventivemaintenance'),
    
    # Notification endpoints
    path('api/v1/notifications/overdue/', views.get_overdue_notifications, name='get_overdue_notifications'),
    path('api/v1/notifications/upcoming/', views.get_upcoming_notifications, name='get_upcoming_notifications'),
    path('api/v1/notifications/all/', views.get_all_notifications, name='get_all_notifications'),

    # Web Push subscription endpoints
    path('api/v1/push/public-key/', views.push_public_key, name='push_public_key'),
    path('api/v1/push/subscribe/', views.push_subscribe, name='push_subscribe'),
    path('api/v1/push/unsubscribe/', views.push_unsubscribe, name='push_unsubscribe'),
    path('api/v1/push/test/', views.push_test, name='push_test'),

    # Public (unauthenticated) guest maintenance request — protected by an
    # IP-based rate limit and a strict property/room sanity check.
    path('api/v1/public/job-requests/<str:property_id>/<str:room_id>/',
         views.public_job_request,
         name='public_job_request'),
]

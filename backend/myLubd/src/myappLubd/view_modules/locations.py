"""Locations definitions."""
from rest_framework import status, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db.models import Count, Q
from django.utils.functional import cached_property
from ..models import Property, Topic, Area
from ..serializers import TopicSerializer, AreaSerializer
from ..tenancy import accessible_property_ids, get_accessible_properties
from .common import _ensure_user_can_operate_property


class TopicViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    queryset = Topic.objects.all()
    serializer_class = TopicSerializer

    @cached_property
    def property_filter(self):
        value = (
            self.request.query_params.get('property') or
            self.request.query_params.get('property_id') or ''
        ).strip()
        return '' if value.lower() == 'all' else value

    @cached_property
    def selected_property(self):
        value = self.property_filter
        if not value:
            return None
        properties = Property.objects.all()
        selected = properties.filter(property_id=value).first()
        if selected is None and value.isascii() and value.isdecimal() and len(value) <= 10:
            selected = properties.filter(pk=int(value)).first()
        if selected is None:
            selected = properties.filter(name=value).first()

        user = self.request.user
        if selected and (user.is_superuser or get_accessible_properties(user).filter(pk=selected.pk).exists()):
            return selected
        return None

    def get_queryset(self):
        selected = self.selected_property
        if self.property_filter and selected is None:
            return Topic.objects.none()
        queryset = selected.job_topic_catalogue() if selected else super().get_queryset()
        include_hidden = self.request.query_params.get('include_hidden', 'false').lower() == 'true'
        if not include_hidden:
            queryset = queryset.filter(is_visible_in_create_job=True)
        return queryset

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        if request.query_params.get('with_create_job_options') == 'true':
            selected = self.selected_property
            response.data = {
                'topics': response.data,
                'allow_custom': bool(selected and not selected.restrict_job_topics),
            }
        return response


class AreaViewSet(viewsets.ModelViewSet):
    """CRUD for property areas/zones with tenant (property) isolation."""
    permission_classes = [IsAuthenticated]
    serializer_class = AreaSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Area.objects.select_related('property').annotate(
            jobs_count_value=Count('jobs', distinct=True)
        )

        if not user.is_superuser:
            accessible_property_ids = get_accessible_properties(user).values_list('id', flat=True)
            qs = qs.filter(property_id__in=accessible_property_ids)

        property_filter = self.request.query_params.get('property_id') or self.request.query_params.get('property')
        if property_filter:
            qs = qs.filter(property__property_id=property_filter)

        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            val = str(is_active).lower() in ['1', 'true', 'yes']
            qs = qs.filter(is_active=val)

        search = self.request.query_params.get('search')
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(description__icontains=search))

        return qs.order_by('property__name', 'name')

    def perform_create(self, serializer):
        property_obj = serializer.validated_data.get('property')
        _ensure_user_can_operate_property(self.request.user, property_obj)
        serializer.save()

    def perform_update(self, serializer):
        instance = self.get_object()
        new_property = serializer.validated_data.get('property', instance.property)
        _ensure_user_can_operate_property(self.request.user, instance.property)
        _ensure_user_can_operate_property(self.request.user, new_property)
        serializer.save()

    def destroy(self, request, *args, **kwargs):
        """Soft-delete: mark inactive rather than removing the row so historical
        jobs keep their area reference."""
        instance = self.get_object()
        _ensure_user_can_operate_property(request.user, instance.property)
        hard = str(request.query_params.get('hard', '')).lower() in ['1', 'true', 'yes']
        if hard and request.user.is_superuser:
            instance.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        instance.is_active = False
        instance.save(update_fields=['is_active', 'updated_at'])
        return Response(AreaSerializer(instance).data, status=status.HTTP_200_OK)

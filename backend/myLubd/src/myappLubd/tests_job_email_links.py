from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from .models import Job, Property, Tenant, TenantMembership


class LegacyJobEmailLinkTests(APITestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name='Email tenant')
        self.property = Property.objects.create(name='Email hotel', tenant=self.tenant)
        self.other_property = Property.objects.create(name='Other hotel', tenant=self.tenant)
        self.user = get_user_model().objects.create_user(username='email-reader')
        membership = TenantMembership.objects.create(
            user=self.user, tenant=self.tenant, role='viewer',
        )
        membership.properties.add(self.property)
        self.job = Job.objects.create(
            property=self.property, user=self.user,
            description='Email linked job', job_id='EMAIL-JOB-123',
        )
        self.client.force_authenticate(self.user)

    def test_old_numeric_link_and_new_public_link_return_the_same_job(self):
        for reference in (self.job.pk, self.job.job_id):
            with self.subTest(reference=reference):
                response = self.client.get(f'/api/v1/jobs/{reference}/')
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data['job_id'], self.job.job_id)

    def test_old_link_respects_active_property_filter(self):
        response = self.client.get(
            f'/api/v1/jobs/{self.job.pk}/',
            {'property_id': self.other_property.property_id},
        )
        self.assertEqual(response.status_code, 404)

    def test_old_link_cannot_read_inaccessible_or_cross_tenant_jobs(self):
        foreign = Tenant.objects.create(name='Foreign email tenant')
        foreign_property = Property.objects.create(name='Foreign hotel', tenant=foreign)
        for property_obj in (self.other_property, foreign_property):
            job = Job.objects.create(property=property_obj, user=self.user, description='Inaccessible job')
            self.assertEqual(self.client.get(f'/api/v1/jobs/{job.pk}/').status_code, 404)

    def test_numeric_links_are_read_only(self):
        response = self.client.patch(
            f'/api/v1/jobs/{self.job.pk}/', {'description': 'Changed'}, format='json',
        )
        self.assertEqual(response.status_code, 404)
        self.job.refresh_from_db()
        self.assertEqual(self.job.description, 'Email linked job')

    def test_public_identifier_takes_precedence_over_legacy_id(self):
        public_job = Job.objects.create(
            property=self.property, user=self.user,
            description='Numeric public ID', job_id=str(self.job.pk),
        )
        response = self.client.get(f'/api/v1/jobs/{self.job.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['job_id'], public_job.job_id)

    def test_missing_and_oversized_numeric_ids_return_404(self):
        for reference in ('999999999', '9' * 100):
            self.assertEqual(self.client.get(f'/api/v1/jobs/{reference}/').status_code, 404)

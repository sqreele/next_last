import json
from io import BytesIO

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from .models import Area, Job, JobImage, PendingJobImage, Property, Room, Tenant, TenantMembership, Topic


User = get_user_model()


def image_upload(name):
    payload = BytesIO()
    Image.new('RGB', (8, 8), (20, 40, 60)).save(payload, format='PNG')
    return SimpleUploadedFile(name, payload.getvalue(), content_type='image/png')


class CreateJobContractTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='create-contract-user')
        tenant = Tenant.objects.create(name='Create contract tenant')
        self.property = Property.objects.create(name='New Property', tenant=tenant)
        TenantMembership.objects.create(
            user=self.user,
            tenant=tenant,
            role='manager',
        ).properties.add(self.property)
        self.area = Area.objects.create(property=self.property, name='Lobby')
        self.room = Room.objects.create(
            property=self.property,
            name='101',
            room_type='Standard',
        )
        self.visible_topic = Topic.objects.create(title='Visible first-job topic')
        Topic.objects.create(title='Hidden topic', is_visible_in_create_job=False)
        self.client.force_authenticate(self.user)

    def payload(self, **overrides):
        payload = {
            'description': 'Create contract job',
            'remarks': '',
            'status': 'pending',
            'priority': 'medium',
            'property_id': self.property.property_id,
            'area_id': self.area.pk,
            'topic_data': {'title': self.visible_topic.title},
        }
        payload.update(overrides)
        return payload

    def test_critical_priority_is_supported(self):
        response = self.client.post(
            '/api/v1/jobs/',
            self.payload(priority='critical'),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        self.assertEqual(Job.objects.get(job_id=response.data['job_id']).priority, 'critical')

    def test_create_requires_room_or_area(self):
        response = self.client.post(
            '/api/v1/jobs/',
            self.payload(area_id=None),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.content)
        self.assertIn('non_field_errors', response.data)

    def test_new_property_receives_visible_topic_catalogue(self):
        response = self.client.get(
            f'/api/v1/topics/?property={self.property.property_id}'
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)
        titles = [item['title'] for item in response.data]
        self.assertIn(self.visible_topic.title, titles)
        self.assertNotIn('Hidden topic', titles)

    def test_property_topic_lists_are_independent(self):
        other_topic = Topic.objects.create(title='Other property topic')
        hidden_topic = Topic.objects.get(title='Hidden topic')
        self.property.restrict_job_topics = True
        self.property.save(update_fields=['restrict_job_topics'])
        self.property.allowed_job_topics.set([self.visible_topic, hidden_topic])
        other_property = Property.objects.create(
            name='Other Property', tenant=self.property.tenant, restrict_job_topics=True,
        )
        other_property.allowed_job_topics.add(other_topic)
        TenantMembership.objects.get(user=self.user).properties.add(other_property)

        for property_obj, expected in [(self.property, self.visible_topic), (other_property, other_topic)]:
            with self.subTest(property=property_obj):
                response = self.client.get('/api/v1/topics/', {
                    'property': property_obj.property_id, 'with_create_job_options': 'true',
                })
                self.assertEqual(response.status_code, status.HTTP_200_OK)
                self.assertFalse(response.data['allow_custom'])
                self.assertEqual([item['id'] for item in response.data['topics']], [expected.pk])

    def test_restricted_property_rejects_unlisted_hidden_and_custom_topics(self):
        self.property.restrict_job_topics = True
        self.property.save(update_fields=['restrict_job_topics'])
        self.property.allowed_job_topics.add(self.visible_topic, Topic.objects.get(title='Hidden topic'))
        Topic.objects.create(title='Unlisted topic')

        for title in ('Unlisted topic', 'Hidden topic', 'Custom topic'):
            with self.subTest(title=title):
                response = self.client.post(
                    '/api/v1/jobs/', self.payload(topic_data={'title': title}), format='json',
                )
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn('topic_data', response.data)
        self.assertFalse(Job.objects.exists())
        self.assertFalse(Topic.objects.filter(title='Custom topic').exists())

        response = self.client.post('/api/v1/jobs/', self.payload(), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)

    def test_empty_restricted_catalogue_and_inaccessible_property(self):
        self.property.restrict_job_topics = True
        self.property.save(update_fields=['restrict_job_topics'])
        inaccessible = Property.objects.create(
            name='Inaccessible Property', tenant=Tenant.objects.create(name='Other tenant'),
        )
        for property_obj in (self.property, inaccessible):
            with self.subTest(property=property_obj):
                response = self.client.get('/api/v1/topics/', {
                    'property': property_obj.property_id, 'with_create_job_options': 'true',
                })
                self.assertEqual(response.status_code, status.HTTP_200_OK)
                self.assertEqual(response.data, {'topics': [], 'allow_custom': False})

    def test_completed_create_preserves_before_and_after_image_types(self):
        payload = self.payload(
            status='completed',
            topic_data=json.dumps({'title': self.visible_topic.title}),
            before_images=image_upload('before.png'),
            after_images=image_upload('after.png'),
        )
        response = self.client.post('/api/v1/jobs/', payload, format='multipart')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        job = Job.objects.get(job_id=response.data['job_id'])
        self.assertEqual(
            set(job.job_images.values_list('image_type', flat=True)),
            {'before', 'after'},
        )

    def test_pending_create_rejects_after_images(self):
        response = self.client.post(
            '/api/v1/jobs/',
            self.payload(
                topic_data=json.dumps({'title': self.visible_topic.title}),
                after_images=image_upload('after.png'),
            ),
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.content)
        self.assertIn('after_images', response.data)

    def test_pending_before_upload_is_consumed_when_job_is_created(self):
        upload = self.client.post(
            '/api/v1/jobs/pending-images/',
            {
                'property_id': self.property.property_id,
                'image_type': 'before',
                'image': image_upload('phone-photo.png'),
            },
            format='multipart',
        )
        self.assertEqual(upload.status_code, status.HTTP_201_CREATED, upload.content)
        token = upload.data['token']
        pending = PendingJobImage.objects.get(token=token)
        self.assertTrue(pending.image.name.endswith('.jpg'))

        response = self.client.post(
            '/api/v1/jobs/',
            self.payload(
                topic_data=json.dumps({'title': self.visible_topic.title}),
                before_image_tokens=token,
            ),
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.content)
        self.assertFalse(PendingJobImage.objects.filter(token=token).exists())
        image = JobImage.objects.get(job__job_id=response.data['job_id'])
        self.assertEqual(image.image_type, 'before')
        self.assertEqual(image.image.name, pending.image.name)

    def test_pending_after_upload_requires_completed_job(self):
        upload = self.client.post(
            '/api/v1/jobs/pending-images/',
            {
                'property_id': self.property.property_id,
                'image_type': 'after',
                'image': image_upload('after.png'),
            },
            format='multipart',
        )
        self.assertEqual(upload.status_code, status.HTTP_201_CREATED, upload.content)

        response = self.client.post(
            '/api/v1/jobs/',
            self.payload(
                topic_data=json.dumps({'title': self.visible_topic.title}),
                after_image_tokens=upload.data['token'],
            ),
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.content)
        self.assertTrue(PendingJobImage.objects.filter(token=upload.data['token']).exists())

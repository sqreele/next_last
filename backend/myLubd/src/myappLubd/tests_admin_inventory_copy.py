from unittest.mock import patch

from django.contrib import admin
from django.contrib.admin.models import ADDITION, LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.test import TestCase
from django.urls import reverse

from .models import Inventory, InventoryCategory, Property, Tenant


class InventoryCopyAdminTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_superuser(
            username='copy-admin', email='copy@example.com', password='test-password',
        )
        self.client.force_login(self.user)
        tenant = Tenant.objects.create(name='Copy tenant')
        self.property = Property.objects.create(name='Copy hotel', tenant=tenant)
        self.category, _ = InventoryCategory.objects.get_or_create(
            tenant=tenant, code='parts', defaults={'name': 'Parts'},
        )
        self.source = Inventory.objects.create(
            name='Spare lamp', property=self.property, category=self.category,
            quantity=12, min_quantity=3, max_quantity=30, unit='boxes',
            unit_price='125.50', supplier='Lamp supplier', location='Shelf A',
            description='Original description', notes='Handle carefully',
            created_by=self.user, expiry_date='2027-12-01',
        )
        self.source.refresh_from_db()
        self.model_admin = admin.site._registry[Inventory]
        self.add_url = reverse('admin:myappLubd_inventory_add')
        self.copy_url = f'{self.add_url}?copy_from={self.source.pk}'

    def test_copy_buttons_appear_in_list_and_details(self):
        for url in (
            reverse('admin:myappLubd_inventory_changelist'),
            reverse('admin:myappLubd_inventory_change', args=[self.source.pk]),
        ):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertContains(response, self.copy_url)
                self.assertContains(response, 'Copy inventory')

    def test_copy_prefills_new_form_without_creating_a_record(self):
        response = self.client.get(self.copy_url)
        self.assertEqual(response.status_code, 200)
        form = response.context['adminform'].form
        for field in ('name', 'description', 'unit', 'min_quantity', 'max_quantity',
                      'unit_price', 'supplier', 'location', 'notes'):
            self.assertEqual(form.initial[field], getattr(self.source, field))
        self.assertEqual(form.initial['property'], self.property.pk)
        self.assertEqual(form.initial['category'], self.category.pk)
        self.assertIn(self.category, form.fields['category'].queryset)
        self.assertEqual(form.initial['quantity'], 0)
        self.assertIsNone(form.instance.pk)
        for field in ('item_id', 'image', 'expiry_date', 'last_restocked',
                      'jobs', 'preventive_maintenances'):
            self.assertNotIn(field, form.initial)
        self.assertEqual(Inventory.objects.count(), 1)

    def test_save_creates_an_editable_copy_with_new_id_and_audit_entry(self):
        response = self.client.post(self.copy_url, {
            'name': 'New lamp', 'property': self.property.pk,
            'category': self.category.pk, 'quantity': 5,
            'min_quantity': 3, 'max_quantity': 30, 'unit': 'boxes',
            'unit_price': '125.50', 'status': 'available',
            'supplier': 'Lamp supplier', '_save': 'Save',
        })
        self.assertEqual(response.status_code, 302)
        copy = Inventory.objects.exclude(pk=self.source.pk).get()
        self.assertEqual(copy.name, 'New lamp')
        self.assertEqual(copy.quantity, 5)
        self.assertNotEqual(copy.item_id, self.source.item_id)
        self.assertEqual(copy.created_by, self.user)
        self.assertFalse(copy.jobs.exists())
        self.assertFalse(copy.preventive_maintenances.exists())
        self.source.refresh_from_db()
        self.assertEqual(self.source.quantity, 12)
        self.assertEqual(self.source.name, 'Spare lamp')
        self.assertTrue(LogEntry.objects.filter(
            object_id=str(copy.pk), action_flag=ADDITION, user=self.user,
        ).exists())

    def test_copy_rejects_missing_and_out_of_scope_sources(self):
        self.assertEqual(self.client.get(f'{self.add_url}?copy_from=invalid').status_code, 404)
        with patch.object(self.model_admin, 'get_queryset', return_value=Inventory.objects.none()):
            self.assertEqual(self.client.get(self.copy_url).status_code, 404)
        with patch.object(self.model_admin, 'has_view_permission', return_value=False):
            self.assertEqual(self.client.get(self.copy_url).status_code, 404)

    def test_copy_requires_add_permission_and_hides_buttons(self):
        self.user.is_superuser = False
        self.user.save(update_fields=['is_superuser'])
        self.user.user_permissions.add(Permission.objects.get(
            content_type__app_label='myappLubd', codename='view_inventory',
        ))
        self.assertEqual(self.client.get(self.copy_url).status_code, 403)
        with patch.object(self.model_admin, 'get_queryset', return_value=Inventory.objects.all()):
            response = self.client.get(reverse('admin:myappLubd_inventory_changelist'))
            self.assertNotContains(response, 'Copy inventory')

    def test_inactive_category_is_not_assigned_to_copy(self):
        self.category.is_active = False
        self.category.save(update_fields=['is_active'])
        response = self.client.get(self.copy_url)
        self.assertEqual(response.status_code, 200)
        form = response.context['adminform'].form
        self.assertNotIn('category', form.initial)
        self.assertNotIn(self.category, form.fields['category'].queryset)

from unittest.mock import patch

from django.contrib import admin
from django.contrib.admin.helpers import ACTION_CHECKBOX_NAME
from django.contrib.admin.models import LogEntry, CHANGE
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from .models import Machine, Property


class MachineGroupActionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_superuser(
            username='group-admin', email='group-admin@example.com', password='test-password',
        )
        self.client.force_login(self.user)
        property_obj = Property.objects.create(name='Group Test Hotel')
        self.machines = [Machine.objects.create(
            machine_id=f'CDUFL6-{number}', name=f'CDU {number}',
            property=property_obj, group_id='Previous system',
        ) for number in (6, 7, 8, 9)]
        self.url = reverse('admin:myappLubd_machine_changelist')
        self.selection = {
            'action': 'assign_group',
            ACTION_CHECKBOX_NAME: [str(machine.pk) for machine in self.machines[:3]],
            'select_across': '0',
        }

    def test_preview_preserves_selection_without_changing_equipment(self):
        response = self.client.post(self.url, self.selection)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'CDUFL6-6')
        self.assertContains(response, 'CDUFL6-7')
        self.assertContains(response, 'CDUFL6-8')
        self.assertNotContains(response, 'CDUFL6-9')
        self.assertEqual(Machine.objects.filter(group_id='Previous system').count(), 4)

    def test_apply_updates_only_selected_equipment_and_logs_changes(self):
        response = self.client.post(self.url, {
            **self.selection, 'apply_group': '1', 'group_id': ' 1 system ',
        })
        self.assertEqual(response.status_code, 302)
        self.assertEqual(Machine.objects.filter(group_id='1 system').count(), 3)
        self.machines[3].refresh_from_db()
        self.assertEqual(self.machines[3].group_id, 'Previous system')
        self.assertEqual(LogEntry.objects.filter(action_flag=CHANGE, user=self.user).count(), 3)

    def test_invalid_group_does_not_update_any_equipment(self):
        for group_id in ('   ', 'x' * 101):
            with self.subTest(group_id=group_id):
                response = self.client.post(self.url, {
                    **self.selection, 'apply_group': '1', 'group_id': group_id,
                })
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.context['form'].errors)
                self.assertEqual(Machine.objects.filter(group_id='Previous system').count(), 4)

    def test_select_all_respects_current_filters(self):
        response = self.client.post(self.url + '?q=CDUFL6-6', {
            **self.selection, 'select_across': '1', 'apply_group': '1', 'group_id': 'Filtered system',
        })
        self.assertEqual(response.status_code, 302)
        self.assertEqual(list(Machine.objects.filter(group_id='Filtered system').values_list('machine_id', flat=True)), ['CDUFL6-6'])

    def test_action_requires_change_permission(self):
        machine_admin = admin.site._registry[Machine]
        with patch.object(machine_admin, 'has_change_permission', return_value=False):
            response = self.client.post(self.url, {
                **self.selection, 'apply_group': '1', 'group_id': 'Unauthorized system',
            })
        self.assertFalse(Machine.objects.filter(group_id='Unauthorized system').exists())

    def test_action_restricts_updates_to_accessible_equipment(self):
        machine_admin = admin.site._registry[Machine]
        with patch.object(machine_admin, 'get_queryset', return_value=Machine.objects.filter(pk=self.machines[0].pk)):
            response = self.client.post(self.url, {
                **self.selection, 'apply_group': '1', 'group_id': 'Accessible system',
            })
        self.assertEqual(response.status_code, 302)
        self.assertEqual(Machine.objects.filter(group_id='Accessible system').count(), 1)

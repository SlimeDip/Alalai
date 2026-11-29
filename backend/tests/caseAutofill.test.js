import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCaseAutofill, getCaseAutofillValues } from '../../frontend/src/utils/applicationForm.js';

const recoveryCase = {
  applicant_name: 'Resident Applicant',
  contact_number: '0917',
  province: 'Leyte',
  city_municipality: 'Tacloban',
  barangay: 'Unspecified',
  disaster_type: 'Typhoon',
  incident_date: '2026-11-01',
  severity_level: 'Severe',
  damage_summary: 'Roof gone',
  estimated_cost_max: 40000,
  damage_categories: ['structural_roofing', 'water_ingress_flooding']
};

test('case values skip placeholder text and humanize categories', () => {
  const values = getCaseAutofillValues(recoveryCase);
  assert.equal('applicant_name' in values, false);
  assert.equal('barangay' in values, false);
  assert.equal(values.declared_needs, 'Structural roofing, Water ingress flooding');
  assert.equal(values.estimated_damage_php, 40000);
});

test('auto-fill never overwrites fields the user edited and reports what it changed', () => {
  const form = { applicant_name: 'Juan', contact_number: '', province: 'Cebu', barangay: 'Pob', damage_summary: '' };
  const result = applyCaseAutofill(form, getCaseAutofillValues(recoveryCase), new Set(['province']));
  assert.equal(result.next.province, 'Cebu');
  assert.equal(result.next.contact_number, '0917');
  assert.equal(result.next.city_municipality, 'Tacloban');
  assert.equal(result.next.applicant_name, 'Juan');
  assert.equal(result.previous.contact_number, '');
  assert.ok(result.changed.some((entry) => entry.field === 'damage_level'));
  assert.ok(!result.changed.some((entry) => entry.field === 'province'));
});

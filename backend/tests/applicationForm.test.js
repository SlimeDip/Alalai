import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyApplicationAutofill,
  calculateAge,
  createApplicationFormData,
  getApplicationAutofillValues,
  getApplicationDocuments,
  getAttachmentChecklist,
  sortApplicationsByRecency
} from '../../frontend/src/utils/applicationForm.js';
import {
  createCaseApplicationContext,
  createCaseProgramApplicationContext
} from '../../frontend/src/utils/recoveryCaseWorkspace.js';

test('application form data uses only explicit recovery case IDs and starts fresh', () => {
  const catalogSelection = createApplicationFormData({
    subsidy: { title: 'Emergency Cash Transfer (ECT)' },
    assessment: { id: 'APP-NOT-A-CASE', damage_summary: 'Flood damage' }
  }, { isGuest: true });

  assert.equal(catalogSelection.case_id, null);
  assert.equal(catalogSelection.applicant_name, '');
  assert.deepEqual(catalogSelection.applied_subsidies, ['Emergency Cash Transfer (ECT)']);
  assert.equal(catalogSelection.sworn_attestation, false);

  const assessmentSelection = createApplicationFormData({
    caseId: 'CASE-EXPLICIT',
    assessment: { id: 'APP-NOT-A-CASE' }
  }, { isGuest: true });
  assert.equal(assessmentSelection.case_id, 'CASE-EXPLICIT');

  const firstSavedApplication = createApplicationFormData({
    fullRecord: {
      id: 'APP-ONE',
      case_id: 'CASE-ONE',
      applicant_name: 'First Applicant',
      barangay: 'First Barangay',
      damage_summary: 'First damage'
    }
  }, { name: 'Profile name' });
  const secondSavedApplication = createApplicationFormData({
    fullRecord: {
      id: 'APP-TWO',
      assessment_id: 'CASE-AMBIGUOUS',
      applicant_name: 'Second Applicant'
    }
  }, { name: 'Profile name' });

  assert.equal(firstSavedApplication.case_id, 'CASE-ONE');
  assert.equal(secondSavedApplication.id, 'APP-TWO');
  assert.equal(secondSavedApplication.case_id, null);
  assert.equal(secondSavedApplication.applicant_name, 'Second Applicant');
  assert.equal(secondSavedApplication.barangay, '');
  assert.equal(secondSavedApplication.damage_summary, '');
  assert.equal(secondSavedApplication.sworn_attestation, false);

  const legacyApplicationIdAsCase = createApplicationFormData({
    fullRecord: {
      id: 'APP-LEGACY',
      case_id: 'APP-LEGACY',
      applicant_name: 'Legacy Applicant'
    }
  }, { isGuest: true });
  assert.equal(legacyApplicationIdAsCase.case_id, null);

  const newApplicationAfterSaved = createApplicationFormData({
    subsidy: { title: 'Emergency Shelter Assistance (ESA)' }
  }, { isGuest: true });
  assert.equal(newApplicationAfterSaved.id, '');
  assert.equal(newApplicationAfterSaved.case_id, null);
  assert.equal(newApplicationAfterSaved.applicant_name, '');
  assert.deepEqual(newApplicationAfterSaved.applied_subsidies, ['Emergency Shelter Assistance (ESA)']);
});

test('attachment checklist reports vault categories without asserting document contents', () => {
  const applicationDocuments = getApplicationDocuments([
    { document_id: 'DOC-ID', category: 'IDENTITY', original_filename: 'id.jpg' },
    { document_id: 'DOC-PHOTO', category: 'DAMAGE_PHOTO', original_filename: 'roof.png' },
    { document_id: 'DOC-OTHER', category: 'SUPPORTING', original_filename: 'certificate.pdf' },
    {
      document_id: 'DOC-ANOTHER-APP',
      application_id: 'APP-OTHER',
      category: 'IDENTITY',
      original_filename: 'other-id.jpg'
    }
  ], 'APP-CURRENT');
  const checklist = getAttachmentChecklist(applicationDocuments);

  assert.deepEqual(checklist.identityFiles.map((document) => document.document_id), ['DOC-ID']);
  assert.deepEqual(checklist.damagePhotoFiles.map((document) => document.document_id), ['DOC-PHOTO']);
  assert.deepEqual(checklist.otherFiles.map((document) => document.document_id), ['DOC-OTHER']);
});

test('a saved profile with zero children fills the form as text, not a number', () => {
  const form = createApplicationFormData(null, { name: 'Resident', childrenCount: 0 });
  assert.equal(form.children_count, '0');
  assert.equal(typeof form.children_count, 'string');

  const noProfileValue = createApplicationFormData(null, { name: 'Resident', childrenCount: '' });
  assert.equal(noProfileValue.children_count, '');

  assert.equal(createApplicationFormData(null, { isGuest: true }).children_count, '');
});

test('a saved profile birthday and age fill a new application unless applicant values are explicit', () => {
  const profile = { birthDate: '1990-04-03' };
  const form = createApplicationFormData(null, profile);
  assert.equal(form.birth_date, '1990-04-03');
  assert.equal(form.applicant_age, calculateAge('1990-04-03'));
  assert.equal(createApplicationFormData({
    applicant: { birthDate: '1985-06-07', applicantAge: 41 }
  }, profile).birth_date, '1985-06-07');
  assert.equal(createApplicationFormData({
    applicant: { birthDate: '1985-06-07', applicantAge: 41 }
  }, profile).applicant_age, 41);
});

test('a saved profile valid ID type fills a new application unless applicant data overrides it', () => {
  const profile = { validIdType: 'Senior Citizen ID' };
  assert.equal(createApplicationFormData(null, profile).valid_id_type, 'Senior Citizen ID');
  assert.equal(createApplicationFormData({
    applicant: { validIdType: 'PWD ID Card' }
  }, profile).valid_id_type, 'PWD ID Card');
});

test('manual assessment categories are human-readable in the family needs field', () => {
  const form = createApplicationFormData({
    assessment: {
      damage_categories: ['structural_roofing', 'medical_injuries']
    }
  }, { isGuest: true });

  assert.equal(form.declared_needs, 'Structural roofing, Medical injuries');
});

test('a new program application reuses the latest details from the same case only', () => {
  const recoveryCase = {
    case_id: 'CASE-1',
    disaster_type: 'Flood',
    incident_date: '2026-01-01',
    applicant_name: 'Case Name',
    province: 'Leyte'
  };
  const program = { title: 'New Aid Program', max_amount_php: 5000 };
  const savedApplications = [
    {
      id: 'APP-OLD',
      case_id: 'CASE-1',
      updated_at: '2026-01-01',
      applicant_name: 'Older Name',
      birth_date: '1980-03-04',
      applied_subsidies: ['Old Program'],
      requested_amount_php: 1000
    },
    {
      id: 'APP-NEW',
      case_id: 'CASE-1',
      updated_at: '2026-02-01',
      applicant_name: 'Latest Name',
      birth_date: '1985-06-07',
      valid_id_number: 'ID-123',
      declared_needs: 'Family needs',
      applied_subsidies: ['Old Program'],
      requested_amount_php: 1000
    },
    {
      id: 'APP-OTHER',
      case_id: 'CASE-2',
      updated_at: '2026-03-01',
      applicant_name: 'Other Case Name'
    }
  ];
  const context = createCaseProgramApplicationContext(recoveryCase, program, savedApplications);
  const form = createApplicationFormData(context, { isGuest: true });

  assert.equal(form.applicant_name, 'Latest Name');
  assert.equal(form.birth_date, '1985-06-07');
  assert.equal(form.valid_id_number, 'ID-123');
  assert.equal(form.declared_needs, 'Family needs');
  assert.equal(form.case_id, 'CASE-1');
  assert.equal(form.id, '');
  assert.deepEqual(form.applied_subsidies, ['New Aid Program']);
  assert.equal(form.requested_amount_php, 5000);

  const genericContext = createCaseApplicationContext(recoveryCase, savedApplications);
  const genericForm = createApplicationFormData(genericContext, { isGuest: true });
  assert.equal(genericForm.applicant_name, 'Latest Name');
  assert.equal(genericForm.valid_id_number, 'ID-123');
});

test('age calculation respects whether the birthday has occurred this year', () => {
  const beforeBirthday = new Date(2026, 3, 2);
  const onBirthday = new Date(2026, 3, 3);

  assert.equal(calculateAge('1990-04-03', beforeBirthday), 35);
  assert.equal(calculateAge('1990-04-03', onBirthday), 36);
  assert.equal(calculateAge('not-a-date', onBirthday), '');
});

test('auto-fill from a saved application copies personal details only', () => {
  const saved = {
    id: 'A',
    applicant_name: 'Juan Dela Cruz',
    birth_date: '1990-05-01',
    contact_number: '0917 000 0000',
    province: 'Leyte',
    barangay: '',
    sex: 'Guest',
    sworn_attestation: true,
    requested_amount_php: 5000,
    applied_subsidies: ['Emergency Cash Transfer (ECT)']
  };
  const values = getApplicationAutofillValues(saved);
  assert.deepEqual(Object.keys(values).sort(), ['applicant_name', 'birth_date', 'contact_number', 'province']);

  const form = { applicant_name: '', birth_date: '', applicant_age: '', contact_number: '0900', requested_amount_php: 10000, sworn_attestation: false, applied_subsidies: [] };
  const { next, changed, previous } = applyApplicationAutofill(form, values);
  assert.deepEqual(changed.map((item) => item.field), ['applicant_name', 'birth_date', 'contact_number', 'province']);
  assert.equal(next.applicant_age, calculateAge('1990-05-01'));
  assert.equal(next.requested_amount_php, 10000);
  assert.equal(next.sworn_attestation, false);
  assert.deepEqual(next.applied_subsidies, []);
  assert.equal({ ...next, ...previous }.contact_number, '0900');

  assert.deepEqual(getApplicationAutofillValues(null), {});
  assert.deepEqual(
    sortApplicationsByRecency([{ id: 1, created_at: '2026-01-01' }, { id: 2, updated_at: '2026-06-01' }, { id: 3 }]).map((item) => item.id),
    [2, 1, 3]
  );
});

test('automatic auto-fill only fills fields that are still empty or on their defaults', () => {
  const values = getApplicationAutofillValues({
    applicant_name: 'Juan Dela Cruz',
    province: 'Leyte',
    civil_status: 'Biyuda (Widowed)',
    valid_id_type: 'Passport'
  });
  const form = {
    applicant_name: '',
    province: 'Cebu',
    civil_status: '',
    valid_id_type: ''
  };
  const { next, changed } = applyApplicationAutofill(form, values, { onlyUnfilled: true });
  assert.deepEqual(changed.map((item) => item.field), ['applicant_name', 'civil_status', 'valid_id_type']);
  assert.equal(next.province, 'Cebu');
  assert.equal(applyApplicationAutofill(form, values).next.province, 'Leyte');
});

test('a new application leaves civil status, ID type, spouse and children empty', () => {
  const form = createApplicationFormData(null, { isGuest: true });
  assert.equal(form.civil_status, '');
  assert.equal(form.valid_id_type, '');
  assert.equal(form.spouse_name, '');
  assert.equal(form.children_count, '');
});

import { formatCategoryLabel, formatNeedsList } from './textClean.js';

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null);
}

function parseSubsidies(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function calculateAge(birthDate, today = new Date()) {
  if (typeof birthDate !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) return '';

  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) {
    age -= 1;
  }
  return age >= 0 ? age : '';
}

export function createApplicationFormData(initialData, user) {
  const record = initialData?.fullRecord || {};
  const applicant = initialData?.applicant || record;
  const assessment = initialData?.assessment || record.ai_response || {};
  const profile = (initialData?.fullRecord || user?.isGuest) ? {} : (user || {});
  const subsidy = initialData?.subsidy || {};
  const savedSubsidies = parseSubsidies(record.applied_subsidies);
  const selectedCaseId = firstValue(initialData?.caseId, record.case_id);
  const birthDate = firstValue(applicant.birthDate, applicant.birth_date, profile.birthDate, '');
  const assessedNeeds = (assessment.recommended_aid_types || assessment.damage_categories || [])
    .map(formatCategoryLabel)
    .filter(Boolean)
    .join(', ');

  return {
    id: firstValue(record.id, record.application_id, ''),
    reference_number: firstValue(record.reference_number, ''),
    case_id: typeof selectedCaseId === 'string' && selectedCaseId.startsWith('APP-')
      ? null
      : selectedCaseId ?? null,
    applicant_name: firstValue(
      applicant.applicantName,
      applicant.applicant_name,
      profile.name,
      ''
    ),
    applicant_age: firstValue(
      applicant.applicantAge,
      applicant.applicant_age,
      calculateAge(birthDate)
    ),
    birth_date: birthDate,
    sex: firstValue(applicant.sex, profile.sex, ''),
    civil_status: firstValue(
      applicant.civilStatus,
      applicant.civil_status,
      profile.civilStatus,
      ''
    ),
    contact_number: firstValue(
      applicant.contactNumber,
      applicant.contact_number,
      profile.mobile,
      ''
    ),
    valid_id_type: firstValue(
      applicant.validIdType,
      applicant.valid_id_type,
      profile.validIdType,
      ''
    ),
    valid_id_number: firstValue(
      applicant.idNumber,
      applicant.valid_id_number,
      profile.idNumber,
      ''
    ),
    province: firstValue(applicant.province, profile.province, ''),
    city_municipality: firstValue(
      applicant.cityMunicipality,
      applicant.city_municipality,
      profile.cityMunicipality,
      ''
    ),
    barangay: firstValue(applicant.barangay, profile.barangay, ''),
    purok_street: firstValue(
      applicant.purokStreet,
      applicant.purok_street,
      profile.purokStreet,
      ''
    ),
    household_members_count: firstValue(
      applicant.householdSize,
      applicant.household_members_count,
      profile.householdSize,
      1
    ),
    occupation: firstValue(
      applicant.occupation,
      profile.occupation,
      record.occupation,
      ''
    ),
    beneficiary_category: firstValue(
      applicant.beneficiaryCategory,
      profile.beneficiaryCategory,
      record.beneficiary_category,
      ''
    ),
    representative_name: firstValue(applicant.representative_name, record.representative_name, ''),
    representative_relationship: firstValue(
      applicant.representative_relationship,
      record.representative_relationship,
      ''
    ),
    representative_contact: firstValue(
      applicant.representative_contact,
      record.representative_contact,
      ''
    ),
    barangay_certificate_reference: firstValue(
      applicant.barangay_certificate_reference,
      record.barangay_certificate_reference,
      ''
    ),
    spouse_name: firstValue(
      applicant.spouseName,
      applicant.spouse_name,
      profile.spouseName,
      ''
    ),
    // A saved profile stores this as a number (0 is valid), but the form and server use text.
    children_count: String(firstValue(
      applicant.childrenCount,
      applicant.children_count,
      profile.childrenCount,
      ''
    )),
    disaster_type: firstValue(
      applicant.disasterType,
      applicant.disaster_type,
      assessment.disaster_type,
      ''
    ),
    incident_date: firstValue(
      applicant.incidentDate,
      applicant.incident_date,
      record.incident_date,
      new Date().toISOString().split('T')[0]
    ),
    damage_level: firstValue(
      assessment.severity_level,
      assessment.damage_level,
      record.damage_level,
      ''
    ),
    damage_summary: firstValue(
      assessment.damage_summary,
      applicant.damageDescription,
      record.damage_summary,
      ''
    ),
    applied_subsidies: subsidy.title
      ? [subsidy.title]
      : savedSubsidies,
    estimated_damage_php: firstValue(
      assessment.estimated_cost_max,
      record.estimated_damage_php,
      0
    ),
    requested_amount_php: firstValue(
      subsidy.max_amount_php,
      record.requested_amount_php,
      0
    ),
    declared_needs: formatNeedsList(firstValue(
      applicant.declared_needs,
      record.declared_needs,
      assessedNeeds,
      ''
    )),
    rsbsa_number: firstValue(
      applicant.rsbsaNumber,
      applicant.rsbsa_number,
      record.rsbsa_number,
      ''
    ),
    agricultural_activity: firstValue(
      applicant.agriculturalActivity,
      applicant.agricultural_activity,
      record.agricultural_activity,
      ''
    ),
    farm_fishery_location: firstValue(
      applicant.farmFisheryLocation,
      applicant.farm_fishery_location,
      record.farm_fishery_location,
      ''
    ),
    land_tenure: firstValue(
      applicant.landTenure,
      applicant.land_tenure,
      record.land_tenure,
      ''
    ),
    pcic_policy_number: firstValue(
      applicant.pcicPolicyNumber,
      applicant.pcic_policy_number,
      record.pcic_policy_number,
      ''
    ),
    sworn_attestation: false,
    status: ''
  };
}

export function getAttachmentChecklist(documents) {
  const caseDocuments = Array.isArray(documents) ? documents : [];

  return {
    identityFiles: caseDocuments.filter((document) => document.category === 'IDENTITY'),
    damagePhotoFiles: caseDocuments.filter((document) => document.category === 'DAMAGE_PHOTO'),
    otherFiles: caseDocuments.filter(
      (document) => !['IDENTITY', 'DAMAGE_PHOTO'].includes(document.category)
    )
  };
}

export function getApplicationDocuments(documents, applicationId) {
  const caseDocuments = Array.isArray(documents) ? documents : [];
  return caseDocuments.filter((document) => (
    !document.application_id || document.application_id === applicationId
  ));
}

// Fields that can be filled from a linked recovery case, with the label shown to the user.
export const CASE_AUTOFILL_FIELDS = [
  { field: 'applicant_name', label: 'Applicant name' },
  { field: 'contact_number', label: 'Contact number' },
  { field: 'province', label: 'Province' },
  { field: 'city_municipality', label: 'City / municipality' },
  { field: 'barangay', label: 'Barangay' },
  { field: 'disaster_type', label: 'Calamity' },
  { field: 'incident_date', label: 'Date of incident' },
  { field: 'damage_level', label: 'Damage level' },
  { field: 'damage_summary', label: 'Damage summary' },
  { field: 'estimated_damage_php', label: 'Estimated damage' },
  { field: 'declared_needs', label: 'Declared needs' }
];

const PLACEHOLDER_VALUES = new Set(['', 'unspecified', 'resident applicant', 'guest']);

function usable(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return !PLACEHOLDER_VALUES.has(value.trim().toLowerCase());
  return true;
}

function humanizeCategory(category) {
  return formatCategoryLabel(String(category).replace(/\//g, ' '));
}

// Values a saved recovery case can supply to the application form. Placeholders are left out.
export function getCaseAutofillValues(recoveryCase) {
  if (!recoveryCase || typeof recoveryCase !== 'object') return {};
  const categories = Array.isArray(recoveryCase.damage_categories)
    ? recoveryCase.damage_categories.map(humanizeCategory).filter(Boolean)
    : [];
  const estimate = Number(recoveryCase.estimated_cost_max);
  const candidates = {
    applicant_name: recoveryCase.applicant_name,
    contact_number: recoveryCase.contact_number,
    province: recoveryCase.province,
    city_municipality: recoveryCase.city_municipality,
    barangay: recoveryCase.barangay,
    disaster_type: recoveryCase.disaster_type,
    incident_date: recoveryCase.incident_date,
    damage_level: recoveryCase.severity_level,
    damage_summary: recoveryCase.damage_summary,
    estimated_damage_php: Number.isFinite(estimate) && estimate > 0 ? estimate : undefined,
    declared_needs: categories.join(', ')
  };
  return Object.fromEntries(Object.entries(candidates).filter(([, value]) => usable(value)));
}

/**
 * Applies case values to the form without overwriting anything the user typed themselves.
 * Returns the updated form data, the fields that changed, and their previous values.
 */
export function applyCaseAutofill(formData, caseValues, editedFields = new Set()) {
  const next = { ...formData };
  const changed = [];
  const previous = {};
  for (const { field, label } of CASE_AUTOFILL_FIELDS) {
    if (!Object.hasOwn(caseValues, field) || editedFields.has(field)) continue;
    if (String(formData[field] ?? '') === String(caseValues[field])) continue;
    previous[field] = formData[field];
    next[field] = caseValues[field];
    changed.push({ field, label });
  }
  return { next, changed, previous };
}

// Personal and household details worth reusing from one application to the next. Incident,
// program, amount and attestation fields are deliberately left out: those belong to each filing.
export const APPLICATION_AUTOFILL_FIELDS = [
  { field: 'applicant_name', label: 'Applicant name' },
  { field: 'birth_date', label: 'Birth date' },
  { field: 'sex', label: 'Sex' },
  { field: 'civil_status', label: 'Civil status' },
  { field: 'spouse_name', label: 'Spouse' },
  { field: 'children_count', label: 'Children' },
  { field: 'contact_number', label: 'Contact number' },
  { field: 'valid_id_type', label: 'Valid ID type' },
  { field: 'valid_id_number', label: 'Valid ID number' },
  { field: 'province', label: 'Province' },
  { field: 'city_municipality', label: 'City / municipality' },
  { field: 'barangay', label: 'Barangay' },
  { field: 'purok_street', label: 'Purok / street' },
  { field: 'household_members_count', label: 'Household members' },
  { field: 'occupation', label: 'Occupation' },
  { field: 'beneficiary_category', label: 'Beneficiary category' },
  { field: 'representative_name', label: 'Representative' },
  { field: 'representative_relationship', label: 'Representative relationship' },
  { field: 'representative_contact', label: 'Representative contact' },
  { field: 'rsbsa_number', label: 'RSBSA number' },
  { field: 'agricultural_activity', label: 'Agricultural activity' },
  { field: 'farm_fishery_location', label: 'Farm / fishery location' },
  { field: 'land_tenure', label: 'Land tenure' }
];

// Most recently touched first, so the best "reuse this" candidate is the default.
export function sortApplicationsByRecency(applications) {
  const stamp = (application) => {
    const time = new Date(application?.updated_at || application?.saved_at || application?.created_at || 0).getTime();
    return Number.isFinite(time) ? time : 0;
  };
  return [...(Array.isArray(applications) ? applications : [])].sort((a, b) => stamp(b) - stamp(a));
}

// Values a previously saved application can supply. Empty values and placeholders are left out.
export function getApplicationAutofillValues(application) {
  if (!application || typeof application !== 'object') return {};
  return Object.fromEntries(
    APPLICATION_AUTOFILL_FIELDS
      .map(({ field }) => [field, application[field]])
      .filter(([, value]) => usable(value) && String(value).trim() !== '')
  );
}

// What a field holds before anyone has filled it in; these count as "empty" for automatic fill.
const FORM_DEFAULTS = {
  household_members_count: 1
};

function isUnfilled(field, value) {
  if (!usable(value) || String(value).trim() === '') return true;
  return Object.hasOwn(FORM_DEFAULTS, field) && String(value) === String(FORM_DEFAULTS[field]);
}

/**
 * Copies a saved application's personal details into the form; `previous` lets the caller undo it.
 * With `onlyUnfilled`, anything already filled in (by the person, their profile or a linked case)
 * is kept, so automatic fill never replaces better information.
 */
export function applyApplicationAutofill(formData, values, { onlyUnfilled = false } = {}) {
  const next = { ...formData };
  const changed = [];
  const previous = {};
  for (const { field, label } of APPLICATION_AUTOFILL_FIELDS) {
    if (!Object.hasOwn(values, field)) continue;
    if (String(formData[field] ?? '') === String(values[field])) continue;
    if (onlyUnfilled && !isUnfilled(field, formData[field])) continue;
    previous[field] = formData[field];
    next[field] = values[field];
    changed.push({ field, label });
  }
  if (changed.some(({ field }) => field === 'birth_date')) {
    next.applicant_age = calculateAge(next.birth_date);
    previous.applicant_age = formData.applicant_age;
  }
  return { next, changed, previous };
}

// ---------- Completeness: which sections still need an answer ----------
// Only the fields listed here can make a section "incomplete". Everything else on the form
// (street, spouse, children, occupation, beneficiary category, farm and representative
// details, ...) is optional and always counts as answered.
export const APPLICATION_REQUIRED_FIELDS = {
  program: [],
  applicant: [
    { field: 'applicant_name', label: 'Applicant name' },
    { field: 'birth_date', label: 'Date of birth', alsoAccept: 'applicant_age' },
    { field: 'sex', label: 'Sex' },
    { field: 'civil_status', label: 'Civil status' },
    { field: 'contact_number', label: 'Contact number' }
  ],
  identification: [
    { field: 'valid_id_type', label: 'ID type' },
    { field: 'valid_id_number', label: 'ID number' }
  ],
  address: [
    { field: 'province', label: 'Province' },
    { field: 'city_municipality', label: 'City / municipality' },
    { field: 'barangay', label: 'Barangay' }
  ],
  household: [
    { field: 'household_members_count', label: 'Household members', positiveNumber: true }
  ],
  damage: [
    { field: 'disaster_type', label: 'Disaster event' },
    { field: 'incident_date', label: 'Incident date' },
    { field: 'estimated_damage_php', label: 'Estimated damage', positiveNumber: true },
    { field: 'requested_amount_php', label: 'Requested amount', positiveNumber: true },
    { field: 'damage_summary', label: 'Damage summary' }
  ]
};

function isAnswered(formData, { field, alsoAccept, positiveNumber }) {
  const has = (key) => {
    const value = formData?.[key];
    if (value == null) return false;
    if (positiveNumber) return Number(value) > 0;
    return String(value).trim() !== '';
  };
  return has(field) || (alsoAccept ? has(alsoAccept) : false);
}

// Returns the required fields still empty: `fields` (a Set of field names, used to mark inputs),
// `missing` (labels per section) and the `total`.
export function getApplicationCompleteness(formData, programTitle = '') {
  const missing = {};
  const fields = new Set();
  let total = 0;
  for (const [section, rules] of Object.entries(APPLICATION_REQUIRED_FIELDS)) {
    const empty = rules.filter((rule) => !isAnswered(formData, rule));
    missing[section] = empty.map(({ label }) => label);
    for (const rule of empty) {
      fields.add(rule.field);
      if (rule.alsoAccept) fields.add(rule.alsoAccept);
    }
    total += empty.length;
  }
  if (!String(programTitle || '').trim()) {
    missing.program = ['Aid program'];
    fields.add('program');
    total += 1;
  }
  return { missing, fields, total };
}

// Tag for a saved application: "Submitted" once it was downloaded/shared/printed, otherwise
// "Complete" or "Unfinished" depending on whether every required field has an answer.
export function getApplicationCompletionTag(application) {
  const status = String(application?.status || '').trim().toUpperCase();
  if (status === 'UNDER_REVIEW' || status === 'APPROVED') {
    return { label: status.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()), tone: 'agency' };
  }
  if (status === 'SUBMITTED') return { label: 'Submitted', tone: 'complete' };
  const programs = Array.isArray(application?.applied_subsidies) ? application.applied_subsidies : [];
  const program = programs.find((item) => typeof item === 'string' && item.trim()) || '';
  const { total } = getApplicationCompleteness(application || {}, program);
  return total === 0
    ? { label: 'Complete', tone: 'complete' }
    : { label: 'Unfinished', tone: 'unfinished' };
}

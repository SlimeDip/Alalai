import { formatCategoryLabel } from './textClean.js';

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
      'Kasal (Married)'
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
      profile.validIdType || 'Philippine National ID (PhilSys)',
      'Philippine National ID (PhilSys)'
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
      'N/A'
    ),
    // A saved profile stores this as a number (0 is valid), but the form and server use text.
    children_count: String(firstValue(
      applicant.childrenCount,
      applicant.children_count,
      profile.childrenCount,
      '0'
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
    declared_needs: firstValue(
      applicant.declared_needs,
      record.declared_needs,
      assessedNeeds,
      ''
    ),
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
  const text = String(category).replace(/[_/]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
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

// Turns raw server messages such as
//   "household_members_count must be a whole number not less than 1."
// into plain language such as
//   "Household members must be a whole number of at least 1."

const FIELD_LABELS = {
  agricultural_activity: 'Agricultural activity',
  applicant_age: 'Age',
  applicant_name: 'Applicant name',
  application_id: 'Application',
  application_name: 'Application name',
  applied_subsidies: 'Aid program',
  barangay: 'Barangay',
  barangay_certificate_reference: 'Barangay certificate reference',
  beneficiary_category: 'Beneficiary category',
  birth_date: 'Birth date',
  case_id: 'Recovery case',
  children_count: 'Number of children',
  city_municipality: 'City or municipality',
  civil_status: 'Civil status',
  contact_number: 'Contact number',
  damage_categories: 'Damage categories',
  damage_level: 'Damage level',
  damage_summary: 'Damage summary',
  declared_needs: 'Declared needs',
  disaster_type: 'Disaster type',
  estimated_cost_max: 'Estimated cost',
  estimated_damage_php: 'Estimated damage',
  farm_fishery_location: 'Farm or fishery location',
  household_members_count: 'Household members',
  incident_date: 'Incident date',
  land_tenure: 'Land tenure',
  max_amount_php: 'Maximum amount',
  pcic_policy_number: 'PCIC policy number',
  province: 'Province',
  purok_street: 'Purok or street',
  reference_number: 'Reference number',
  representative_contact: 'Representative contact number',
  representative_name: 'Representative name',
  representative_relationship: 'Representative relationship',
  requested_amount_php: 'Requested amount',
  rsbsa_number: 'RSBSA number',
  severity_level: 'Severity level',
  spouse_name: 'Spouse name',
  sworn_attestation: 'Sworn attestation',
  valid_id_number: 'Valid ID number',
  valid_id_type: 'Valid ID type'
};

const SNAKE_CASE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;

const fmt = (n) => Number(n).toLocaleString('en-PH');

function labelFor(field) {
  return FIELD_LABELS[field] || field.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function friendlyMessage(raw, fallback = '') {
  let text = String(raw ?? '').trim();
  if (!text) return fallback;

  // Wording that reads like code
  text = text
    .replace(/must be a whole number not less than (\d+)/gi, (_, n) => `must be a whole number of at least ${fmt(n)}`)
    .replace(/must be a whole number not greater than (\d+)/gi, (_, n) => `must be a whole number of ${fmt(n)} or less`)
    .replace(/must be a number not less than (\d+)/gi, (_, n) => `must be at least ${fmt(n)}`)
    .replace(/must be a number not greater than (\d+)/gi, (_, n) => `must be ${fmt(n)} or less`);

  // Field names -> labels
  text = text.replace(SNAKE_CASE, (field) => labelFor(field));

  // Sentence case and a closing full stop
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (!/[.!?]$/.test(text)) text += '.';
  return text;
}

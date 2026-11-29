/**
 * Manual (checklist) damage assessment.
 *
 * Fully deterministic: no AI service, no network calls. Severity, categories and the cost range
 * are derived from the resident's ticked checklist items and the selected cost tier, then run
 * through the same subsidy screening used for AI assessments.
 */

import { attachSubsidyEligibility } from './subsidyMatcher.js';
import { getSubsidyCatalog } from './subsidyCatalog.js';

// Keep ids in sync with MANUAL_CHECK_KEYS in the frontend DamageAssessmentForm.
export const MANUAL_CHECK_DEFINITIONS = Object.freeze({
  roof: {
    label: 'Roof and upper structure',
    category: 'structural_roofing',
    aid: 'structural',
    weight: 22,
    precaution: 'Stay out of rooms under a damaged roof and keep children away from loose sheeting, nails and debris.'
  },
  walls: {
    label: 'Walls, doors, and windows',
    category: 'structural_roofing',
    aid: 'structural',
    weight: 18,
    precaution: 'Do not re-enter if walls are cracked, leaning or sagging until a barangay engineer or LGU has checked the building.'
  },
  flood: {
    label: 'Flood or water damage',
    category: 'water_ingress_flooding',
    aid: 'general',
    weight: 14,
    precaution: 'Switch off the main power before entering a wet house and boil or treat drinking water until it is declared safe.'
  },
  agri: {
    label: 'Crops or agricultural equipment',
    category: 'agriculture_crops',
    aid: 'agricultural',
    weight: 16,
    precaution: 'Avoid flooded or ash-covered fields until conditions are safe, and keep damaged equipment away from children.'
  },
  store: {
    label: 'Store, business, or livelihood tools',
    category: 'livelihood_small_business',
    aid: 'livelihood',
    weight: 14,
    precaution: 'Photograph damaged stock and tools with a date before cleaning up, and keep receipts for replacement purchases.'
  },
  medical: {
    label: 'Medical or essential household items',
    category: 'medical_injuries',
    aid: 'medical',
    weight: 16,
    precaution: 'Seek care for any injury and ask your barangay health worker about replacing lost medicines or medical devices.'
  }
});

// Ranges mirror the choices offered in the form.
export const MANUAL_COST_TIERS = Object.freeze({
  under15: { label: 'Under ₱15,000', min: 1000, max: 15000, score: 6 },
  '15to40': { label: '₱15,000 to ₱40,000', min: 15000, max: 40000, score: 14 },
  '40to100': { label: '₱40,000 to ₱100,000', min: 40000, max: 100000, score: 26 },
  over100: { label: 'Over ₱100,000', min: 100000, max: 250000, score: 40 }
});

const GENERAL_PRECAUTION = 'Take dated photos of all damage before cleaning up, and keep them for your application.';
const SUGGESTED_ACTIONS = [
  'Get a Barangay certification or damage report for your household.',
  'Take dated photos of the damage and keep receipts for repairs or replacements.',
  'Register with your barangay or LGU disaster office so your household is counted for assistance.'
];

function manualAssessmentError(message) {
  const error = new TypeError(message);
  error.code = 'INVALID_MANUAL_ASSESSMENT';
  return error;
}

function severityFromScore(score) {
  if (score >= 80) return 'Catastrophic';
  if (score >= 60) return 'Severe';
  if (score >= 25) return 'Moderate';
  return 'Low';
}

function urgencyFor(severityLevel, checks) {
  if (severityLevel === 'Catastrophic') return 'Immediate Evacuation / Lifeline Need';
  if (severityLevel === 'Severe' || checks.includes('medical')) return 'High';
  return 'Standard';
}

/**
 * @param {Object} params
 * @param {string} params.disasterType
 * @param {string[]} params.checks - ids of ticked checklist items
 * @param {string} params.costTier - one of MANUAL_COST_TIERS
 * @returns {Object} assessment in the same shape as the AI result
 */
export function buildManualAssessment({ disasterType, checks, costTier }) {
  if (!Array.isArray(checks)) throw manualAssessmentError('Manual checklist selections must be a list.');
  const selected = [...new Set(checks)];
  if (selected.length === 0) throw manualAssessmentError('Select at least one damage item.');
  const unknown = selected.filter((id) => !Object.hasOwn(MANUAL_CHECK_DEFINITIONS, id));
  if (unknown.length > 0) throw manualAssessmentError('Unrecognized damage checklist item.');
  if (typeof costTier !== 'string' || !Object.hasOwn(MANUAL_COST_TIERS, costTier)) {
    throw manualAssessmentError('Select an estimated damage range.');
  }

  const definitions = selected.map((id) => MANUAL_CHECK_DEFINITIONS[id]);
  const tier = MANUAL_COST_TIERS[costTier];

  const itemScore = definitions.reduce((sum, item) => sum + item.weight, 0);
  const severityScore = Math.max(1, Math.min(100, itemScore + tier.score));
  const severityLevel = severityFromScore(severityScore);

  const damageCategories = [...new Set(definitions.map((item) => item.category))];
  const aidTypes = [...new Set(definitions.map((item) => item.aid))];
  const labels = definitions.map((item) => item.label.toLowerCase());
  const listed = labels.length > 1
    ? `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
    : labels[0];

  const safetyPrecautions = [...new Set([
    ...definitions.map((item) => item.precaution),
    GENERAL_PRECAUTION
  ])].slice(0, 4);

  const analysis = {
    severity_level: severityLevel,
    severity_score: severityScore,
    damage_summary:
      `The resident reported ${disasterType} damage affecting ${listed}, `
      + `with a self-estimated loss of ${tier.label}. `
      + `This is a self-reported checklist assessment and has not been verified on site.`,
    damage_categories: damageCategories,
    estimated_cost_min: tier.min,
    estimated_cost_max: tier.max,
    urgency: urgencyFor(severityLevel, selected),
    recommended_aid_types: aidTypes,
    safety_precautions: safetyPrecautions,
    suggested_actions: SUGGESTED_ACTIONS,
    engine: 'Manual checklist (rule-based)',
    assessment_mode: 'manual',
    manual_checks: selected,
    cost_tier: costTier
  };

  return attachSubsidyEligibility(analysis, disasterType, getSubsidyCatalog());
}

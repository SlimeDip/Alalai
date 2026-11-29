/**
 * Manual (checklist) damage assessment.
 *
 * Fully deterministic: no AI service, no network calls. Severity, categories and the cost range
 * are derived from the resident's checklist items (each with a damage level and optional note),
 * household-impact flags and a cost tier or exact amount, then run through the same subsidy
 * screening used for AI assessments.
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

export const MANUAL_DAMAGE_LEVELS = Object.freeze({
  minor: { label: 'Minor', multiplier: 0.5 },
  major: { label: 'Major', multiplier: 1 },
  destroyed: { label: 'Destroyed / total loss', multiplier: 1.5 }
});

export const MANUAL_IMPACT_FLAGS = Object.freeze({
  uninhabitable: { label: 'Home cannot be lived in right now', points: 15 },
  evacuated: { label: 'Household had to evacuate', points: 10 },
  injury: { label: 'Someone in the household was injured', points: 10 }
});

// Typical repair/replacement cost range (PHP) per item and damage level, used for the
// auto-calculated estimate. Keep in sync with AUTO_COST_TABLE in the frontend ManualChecklist.
export const MANUAL_AUTO_COSTS = Object.freeze({
  roof: { minor: [3000, 10000], major: [15000, 50000], destroyed: [50000, 150000] },
  walls: { minor: [2000, 8000], major: [10000, 40000], destroyed: [40000, 120000] },
  flood: { minor: [2000, 6000], major: [8000, 25000], destroyed: [25000, 80000] },
  agri: { minor: [3000, 10000], major: [10000, 40000], destroyed: [40000, 150000] },
  store: { minor: [3000, 10000], major: [10000, 50000], destroyed: [50000, 200000] },
  medical: { minor: [1000, 5000], major: [5000, 20000], destroyed: [20000, 60000] }
});

export function autoEstimateRange(items) {
  return items.reduce(
    (total, item) => {
      const [min, max] = MANUAL_AUTO_COSTS[item.id][item.level];
      return { min: total.min + min, max: total.max + max };
    },
    { min: 0, max: 0 }
  );
}

export const MANUAL_MAX_CUSTOM_AMOUNT = 10_000_000;
export const MANUAL_MAX_NOTE_LENGTH = 300;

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

function costScoreFor(amount) {
  if (amount < 15000) return 6;
  if (amount < 40000) return 14;
  if (amount < 100000) return 26;
  return 40;
}

function roundToHundred(value) {
  return Math.round(value / 100) * 100;
}

/**
 * Validates and normalizes raw client input. Throws INVALID_MANUAL_ASSESSMENT on anything the
 * checklist does not define, so unknown ids, levels or tiers can never reach scoring or storage.
 */
export function normalizeManualInput(raw) {
  const items = Array.isArray(raw?.items) ? raw.items : null;
  if (!items || items.length === 0) throw manualAssessmentError('Select at least one damage item.');
  if (items.length > Object.keys(MANUAL_CHECK_DEFINITIONS).length) {
    throw manualAssessmentError('Too many damage items were submitted.');
  }

  const seen = new Set();
  const normalizedItems = items.map((entry) => {
    const id = entry?.id;
    if (typeof id !== 'string' || !Object.hasOwn(MANUAL_CHECK_DEFINITIONS, id)) {
      throw manualAssessmentError('Unrecognized damage checklist item.');
    }
    if (seen.has(id)) throw manualAssessmentError('A damage item was submitted twice.');
    seen.add(id);
    const level = entry.level ?? 'major';
    if (typeof level !== 'string' || !Object.hasOwn(MANUAL_DAMAGE_LEVELS, level)) {
      throw manualAssessmentError('Choose how badly each item was damaged.');
    }
    const note = entry.note == null ? '' : entry.note;
    if (typeof note !== 'string' || note.length > MANUAL_MAX_NOTE_LENGTH) {
      throw manualAssessmentError(`Notes must be ${MANUAL_MAX_NOTE_LENGTH} characters or fewer.`);
    }
    return { id, level, note: note.trim() };
  });

  const flagList = raw?.flags == null ? [] : raw.flags;
  if (!Array.isArray(flagList)
    || flagList.some((flag) => typeof flag !== 'string' || !Object.hasOwn(MANUAL_IMPACT_FLAGS, flag))) {
    throw manualAssessmentError('Unrecognized household impact option.');
  }
  const flags = [...new Set(flagList)];

  let costTier = null;
  let customAmount = null;
  if (raw?.customAmount !== undefined && raw.customAmount !== null && raw.customAmount !== '') {
    const amount = typeof raw.customAmount === 'number' ? raw.customAmount : Number(raw.customAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MANUAL_MAX_CUSTOM_AMOUNT) {
      throw manualAssessmentError('Enter a damage amount between ₱1 and ₱10,000,000.');
    }
    customAmount = Math.round(amount);
  } else if (raw?.costTier === undefined || raw?.costTier === null || raw?.costTier === '') {
    // No amount or range given: the estimate is auto-calculated from the items and their levels.
  } else {
    costTier = raw?.costTier;
    if (typeof costTier !== 'string' || !Object.hasOwn(MANUAL_COST_TIERS, costTier)) {
      throw manualAssessmentError('Select an estimated damage range.');
    }
  }

  return { items: normalizedItems, flags, costTier, customAmount };
}

/**
 * @param {Object} params
 * @param {string} params.disasterType
 * @param {Array<{id:string, level?:string, note?:string}>} params.items
 * @param {string[]} [params.flags]
 * @param {string} [params.costTier] - one of MANUAL_COST_TIERS (ignored when customAmount is set)
 * @param {number} [params.customAmount] - exact self-estimated loss in PHP
 * @returns {Object} assessment in the same shape as the AI result
 */
export function buildManualAssessment({ disasterType, ...rawInput }) {
  const { items, flags, costTier, customAmount } = normalizeManualInput(rawInput);

  const selected = items.map((item) => ({ ...item, definition: MANUAL_CHECK_DEFINITIONS[item.id] }));
  const itemScore = selected.reduce(
    (sum, item) => sum + item.definition.weight * MANUAL_DAMAGE_LEVELS[item.level].multiplier,
    0
  );
  const flagScore = flags.reduce((sum, flag) => sum + MANUAL_IMPACT_FLAGS[flag].points, 0);

  let costMin;
  let costMax;
  let costScore;
  let costLabel;
  if (customAmount != null) {
    costMin = roundToHundred(customAmount * 0.8);
    costMax = roundToHundred(customAmount * 1.2);
    costScore = costScoreFor(customAmount);
    costLabel = `about ₱${customAmount.toLocaleString('en-PH')}`;
  } else if (costTier == null) {
    const range = autoEstimateRange(items);
    costMin = range.min;
    costMax = range.max;
    costScore = costScoreFor((range.min + range.max) / 2);
    costLabel = `about ₱${range.min.toLocaleString('en-PH')} to ₱${range.max.toLocaleString('en-PH')} (auto-calculated)`;
  } else {
    const tier = MANUAL_COST_TIERS[costTier];
    costMin = tier.min;
    costMax = tier.max;
    costScore = tier.score;
    costLabel = tier.label;
  }

  const severityScore = Math.max(1, Math.min(100, Math.round(itemScore + flagScore + costScore)));
  const severityLevel = severityFromScore(severityScore);

  const damageCategories = [...new Set(selected.map((item) => item.definition.category))];
  const aidTypes = [...new Set(selected.map((item) => item.definition.aid))];
  const described = selected.map(
    (item) => `${item.definition.label.toLowerCase()} (${MANUAL_DAMAGE_LEVELS[item.level].label.toLowerCase()})`
  );
  const listed = described.length > 1
    ? `${described.slice(0, -1).join(', ')} and ${described[described.length - 1]}`
    : described[0];
  const impact = flags.length
    ? ` Household impact: ${flags.map((flag) => MANUAL_IMPACT_FLAGS[flag].label.toLowerCase()).join('; ')}.`
    : '';

  const urgency = severityLevel === 'Catastrophic' || (flags.includes('uninhabitable') && flags.includes('injury'))
    ? 'Immediate Evacuation / Lifeline Need'
    : severityLevel === 'Severe' || flags.includes('injury') || flags.includes('uninhabitable')
      || selected.some((item) => item.id === 'medical')
      ? 'High'
      : 'Standard';

  const precautions = [
    ...selected.map((item) => item.definition.precaution),
    ...(flags.includes('injury')
      ? ['Get medical attention for the injured person as soon as possible, even for injuries that look minor.']
      : []),
    ...(flags.includes('uninhabitable')
      ? ['Stay in an evacuation center or with relatives until the house is declared safe by the LGU.']
      : []),
    GENERAL_PRECAUTION
  ];

  const analysis = {
    severity_level: severityLevel,
    severity_score: severityScore,
    damage_summary:
      `The resident reported ${disasterType} damage affecting ${listed}, `
      + `with a self-estimated loss of ${costLabel}.${impact} `
      + 'This is a self-reported checklist assessment and has not been verified on site.',
    damage_categories: damageCategories,
    estimated_cost_min: costMin,
    estimated_cost_max: costMax,
    urgency,
    recommended_aid_types: aidTypes,
    safety_precautions: [...new Set(precautions)].slice(0, 5),
    suggested_actions: SUGGESTED_ACTIONS,
    engine: 'Manual checklist (rule-based)',
    assessment_mode: 'manual',
    manual_items: selected.map(({ id, level, note, definition }) => ({
      id, label: definition.label, level, note
    })),
    manual_flags: flags,
    cost_basis: customAmount != null ? 'custom_amount' : costTier == null ? 'auto' : 'cost_tier',
    cost_tier: costTier
  };

  return attachSubsidyEligibility(analysis, disasterType, getSubsidyCatalog());
}

/** Plain-language description saved with the case, built only from validated input. */
export function describeManualInput(rawInput) {
  const { items, flags, costTier, customAmount } = normalizeManualInput(rawInput);
  const lines = items.map((item) => {
    const note = item.note ? ` — ${item.note}` : '';
    return `${MANUAL_CHECK_DEFINITIONS[item.id].label}: ${MANUAL_DAMAGE_LEVELS[item.level].label}${note}`;
  });
  if (flags.length) lines.push(`Household impact: ${flags.map((flag) => MANUAL_IMPACT_FLAGS[flag].label).join('; ')}`);
  let estimate;
  if (customAmount != null) estimate = `about ₱${customAmount.toLocaleString('en-PH')}`;
  else if (costTier != null) estimate = MANUAL_COST_TIERS[costTier].label;
  else {
    const range = autoEstimateRange(items);
    estimate = `₱${range.min.toLocaleString('en-PH')} to ₱${range.max.toLocaleString('en-PH')} (auto-calculated)`;
  }
  lines.push(`Estimated damage: ${estimate}`);
  return lines.join('\n');
}

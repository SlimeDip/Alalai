import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildManualAssessment,
  describeManualInput,
  normalizeManualInput
} from '../services/manualAssessment.js';

const roofAndWalls = [{ id: 'roof', level: 'major' }, { id: 'walls', level: 'minor' }];

test('manual assessment is deterministic and never needs an AI key', () => {
  delete process.env.GEMINI_API_KEY;
  const input = { disasterType: 'Typhoon', items: roofAndWalls, costTier: '15to40' };
  const first = buildManualAssessment(input);
  const second = buildManualAssessment(input);

  assert.deepEqual(first, second);
  assert.equal(first.assessment_mode, 'manual');
  assert.equal(first.severity_level, 'Moderate');
  assert.deepEqual(first.damage_categories, ['structural_roofing']);
  assert.deepEqual(first.recommended_aid_types, ['structural']);
  assert.equal(first.estimated_cost_min, 15000);
  assert.equal(first.estimated_cost_max, 40000);
  assert.ok(Array.isArray(first.eligibility_results));
});

test('damage level and household impact change the severity', () => {
  const base = { disasterType: 'Typhoon', costTier: '15to40' };
  const minor = buildManualAssessment({ ...base, items: [{ id: 'roof', level: 'minor' }] });
  const destroyed = buildManualAssessment({ ...base, items: [{ id: 'roof', level: 'destroyed' }] });
  const displaced = buildManualAssessment({
    ...base,
    items: [{ id: 'roof', level: 'destroyed' }],
    flags: ['uninhabitable', 'evacuated', 'injury']
  });
  assert.ok(minor.severity_score < destroyed.severity_score);
  assert.ok(destroyed.severity_score < displaced.severity_score);
  assert.equal(displaced.urgency, 'Immediate Evacuation / Lifeline Need');
  assert.match(displaced.damage_summary, /cannot be lived in/);
});

test('an exact amount sets a range around it and still scores severity', () => {
  const result = buildManualAssessment({
    disasterType: 'Fire',
    items: [{ id: 'store', level: 'destroyed' }],
    customAmount: '50000'
  });
  assert.equal(result.cost_basis, 'custom_amount');
  assert.equal(result.estimated_cost_min, 40000);
  assert.equal(result.estimated_cost_max, 60000);
  assert.equal(result.cost_tier, null);
});

test('severity rises with more items and a higher cost tier', () => {
  const low = buildManualAssessment({ disasterType: 'Flash Flood', items: [{ id: 'flood', level: 'minor' }], costTier: 'under15' });
  const high = buildManualAssessment({
    disasterType: 'Flash Flood',
    items: ['roof', 'walls', 'flood', 'agri', 'store', 'medical'].map((id) => ({ id, level: 'destroyed' })),
    costTier: 'over100'
  });
  assert.equal(low.severity_level, 'Low');
  assert.equal(high.severity_level, 'Catastrophic');
  assert.ok(high.severity_score <= 100 && high.severity_score > low.severity_score);
});

test('manual input is validated strictly', () => {
  const bad = (input, pattern) => assert.throws(() => normalizeManualInput(input), pattern);
  bad({ items: [], costTier: 'under15' }, /at least one/);
  bad({ items: [{ id: 'bogus' }], costTier: 'under15' }, /Unrecognized/);
  bad({ items: [{ id: '__proto__' }], costTier: 'under15' }, /Unrecognized/);
  bad({ items: [{ id: 'roof', level: 'ruined' }], costTier: 'under15' }, /how badly/);
  bad({ items: [{ id: 'roof' }, { id: 'roof' }], costTier: 'under15' }, /twice/);
  bad({ items: [{ id: 'roof', note: 'x'.repeat(301) }], costTier: 'under15' }, /300/);
  bad({ items: [{ id: 'roof' }], flags: ['explode'], costTier: 'under15' }, /household impact/);
  bad({ items: [{ id: 'roof' }], costTier: 'free' }, /damage range/);
  bad({ items: [{ id: 'roof' }], customAmount: -5 }, /between/);
  bad({ items: [{ id: 'roof' }], customAmount: 'NaN' }, /between/);
  bad({ items: [{ id: 'roof' }], customAmount: 1e12 }, /between/);
});

test('the saved description comes only from validated checklist data', () => {
  const text = describeManualInput({
    items: [{ id: 'roof', level: 'major', note: 'Roof blown off' }],
    flags: ['evacuated'],
    costTier: 'under15'
  });
  assert.match(text, /Roof and upper structure: Major — Roof blown off/);
  assert.match(text, /evacuate/);
});

test('with no amount or range the estimate is auto-calculated from items and levels', async () => {
  const { autoEstimateRange } = await import('../services/manualAssessment.js');
  const items = [{ id: 'roof', level: 'major' }, { id: 'flood', level: 'minor' }];
  assert.deepEqual(autoEstimateRange(items), { min: 17000, max: 56000 });

  const result = buildManualAssessment({ disasterType: 'Typhoon', items });
  assert.equal(result.cost_basis, 'auto');
  assert.equal(result.estimated_cost_min, 17000);
  assert.equal(result.estimated_cost_max, 56000);
  assert.match(result.damage_summary, /auto-calculated/);
  assert.match(describeManualInput({ items }), /auto-calculated/);

  const bigger = buildManualAssessment({
    disasterType: 'Typhoon',
    items: [{ id: 'roof', level: 'destroyed' }, { id: 'flood', level: 'minor' }]
  });
  assert.ok(bigger.estimated_cost_max > result.estimated_cost_max);
});

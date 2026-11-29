import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildManualAssessment } from '../services/manualAssessment.js';

test('manual assessment is deterministic and never needs an AI key', () => {
  delete process.env.GEMINI_API_KEY;
  const input = { disasterType: 'Typhoon', checks: ['roof', 'walls'], costTier: '15to40' };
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

test('manual severity rises with more items and a higher cost tier', () => {
  const low = buildManualAssessment({ disasterType: 'Flash Flood', checks: ['flood'], costTier: 'under15' });
  const high = buildManualAssessment({
    disasterType: 'Flash Flood',
    checks: ['roof', 'walls', 'flood', 'agri', 'store', 'medical'],
    costTier: 'over100'
  });
  assert.equal(low.severity_level, 'Low');
  assert.equal(high.severity_level, 'Catastrophic');
  assert.equal(high.urgency, 'Immediate Evacuation / Lifeline Need');
  assert.ok(high.severity_score <= 100 && high.severity_score > low.severity_score);
});

test('manual assessment rejects unknown items, empty selections and bad tiers', () => {
  assert.throws(() => buildManualAssessment({ disasterType: 'Typhoon', checks: [], costTier: 'under15' }), /at least one/);
  assert.throws(() => buildManualAssessment({ disasterType: 'Typhoon', checks: ['bogus'], costTier: 'under15' }), /Unrecognized/);
  assert.throws(() => buildManualAssessment({ disasterType: 'Typhoon', checks: ['roof'], costTier: 'free' }), /damage range/);
});

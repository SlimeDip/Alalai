import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MANUAL_AUTO_COSTS } from '../services/manualAssessment.js';
import { AUTO_COST_TABLE } from '../../frontend/src/utils/manualCostTable.js';
import { formatCategoryLabel } from '../../frontend/src/utils/textClean.js';

test('the frontend cost preview uses the same table as the server', () => {
  assert.deepEqual(AUTO_COST_TABLE, MANUAL_AUTO_COSTS);
});

test('raw category slugs are shown as readable labels', () => {
  assert.equal(formatCategoryLabel('structural_roofing'), 'Structural roofing');
  assert.equal(formatCategoryLabel('water_ingress_flooding'), 'Water ingress flooding');
  assert.equal(formatCategoryLabel('Structural/Roofing'), 'Structural/Roofing');
  assert.equal(formatCategoryLabel(undefined), '');
});

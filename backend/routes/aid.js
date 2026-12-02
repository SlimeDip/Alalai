import express from 'express';
import crypto from 'node:crypto';
import {
  deleteUserRecord,
  getUserRecord,
  listUserRecords,
  saveUserRecord
} from '../services/firebaseDataStore.js';
import { getRecoveryCase } from '../services/recoveryCaseStore.js';

const router = express.Router();

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value, field, maximum, { required = false } = {}) {
  if (value == null && !required) return { value: '' };
  if (typeof value !== 'string') return { error: `${field} must be text.` };
  const normalized = value.trim();
  if ((required && !normalized) || normalized.length > maximum) {
    return { error: `${field} must be ${required ? 'non-empty and ' : ''}at most ${maximum} characters.` };
  }
  return { value: normalized };
}

function date(value, field) {
  const parsed = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    return { error: `${field} must be a valid YYYY-MM-DD date.` };
  }
  return { value };
}

function money(value, field, { required = false } = {}) {
  if (value == null || value === '') {
    return required ? { error: `${field} is required.` } : { value: null };
  }
  const amount = typeof value === 'number' ? value : Number(value);
  if (
    !Number.isFinite(amount)
    || amount < 0
    || amount > 1_000_000_000
    || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6
  ) {
    return { error: `${field} must be a valid PHP amount with at most two decimal places.` };
  }
  if (required && amount <= 0) return { error: `${field} must be greater than zero.` };
  return { value: amount };
}

function validate(body, existing = null) {
  if (!isRecord(body)) return { error: 'Request body must be an object.' };
  const aidType = body.aid_type ?? existing?.aid_type;
  if (!['CASH', 'IN_KIND'].includes(aidType)) {
    return { error: 'aid_type must be CASH or IN_KIND.' };
  }

  const caseId = text(body.case_id ?? existing?.case_id, 'case_id', 100, { required: true });
  const description = text(
    body.assistance_description ?? existing?.assistance_description,
    'assistance_description',
    300,
    { required: aidType === 'IN_KIND' }
  );
  const quantity = text(body.quantity ?? existing?.quantity, 'quantity', 120);
  const source = text(body.source ?? existing?.source, 'source', 200, { required: true });
  const receivedOn = date(body.received_on ?? existing?.received_on, 'received_on');
  const notes = text(body.notes ?? existing?.notes, 'notes', 2000);
  const amount = money(body.amount_php ?? existing?.amount_php, 'amount_php', {
    required: aidType === 'CASH'
  });
  const estimatedValue = money(
    body.estimated_value_php ?? existing?.estimated_value_php,
    'estimated_value_php'
  );
  const errors = [
    caseId,
    description,
    quantity,
    source,
    receivedOn,
    notes,
    amount,
    estimatedValue
  ].find((result) => result.error);
  if (errors) return { error: errors.error };
  if (aidType === 'CASH' && estimatedValue.value != null) {
    return { error: 'estimated_value_php is only for in-kind assistance.' };
  }
  if (aidType === 'IN_KIND' && body.amount_php != null && body.amount_php !== '') {
    return { error: 'amount_php is only for cash assistance.' };
  }
  if (aidType === 'IN_KIND' && body.estimated_value_php === undefined && existing?.aid_type === 'CASH') {
    return { error: 'Provide an estimated value or leave it empty for in-kind assistance.' };
  }
  return {
    value: {
      case_id: caseId.value,
      aid_type: aidType,
      assistance_description: description.value,
      amount_php: aidType === 'CASH' ? amount.value : null,
      quantity: quantity.value,
      estimated_value_php: aidType === 'IN_KIND' ? estimatedValue.value : null,
      source: source.value,
      received_on: receivedOn.value,
      notes: notes.value
    }
  };
}

async function validateRelationships(value, ownerUid) {
  const record = await getRecoveryCase(value.case_id);
  return record?.owner_uid === ownerUid ? null : 'Recovery case not found.';
}

function summarize(records) {
  const inKind = records.filter((record) => record.aid_type === 'IN_KIND');
  const valuedInKind = inKind.filter((record) => record.estimated_value_php != null);
  return {
    cash_total_php: records.reduce(
      (total, record) => total + (record.aid_type === 'CASH' ? Number(record.amount_php) || 0 : 0),
      0
    ),
    in_kind_entries: inKind.length,
    in_kind_estimated_value_php: valuedInKind.length ? valuedInKind.reduce(
      (total, record) => total + (Number(record.estimated_value_php) || 0),
      0
    ) : null,
    valued_in_kind_entries: valuedInKind.length
  };
}

function publicAidRecord(record) {
  const { owner_uid: _ownerUid, _doc_id: _documentId, ...aidRecord } = record;
  return aidRecord;
}

router.get('/', async (req, res) => {
  try {
    const caseId = req.query.case_id || null;
    if (caseId) {
      const relationshipError = await validateRelationships({ case_id: caseId }, req.firebaseUid);
      if (relationshipError) {
        return res.status(404).json({ success: false, error: relationshipError });
      }
    }
    const records = await listUserRecords('aidLedger', req.firebaseUid, {
      field: caseId ? 'case_id' : null,
      value: caseId
    });
    records.sort((a, b) => String(b.received_on).localeCompare(String(a.received_on))
      || String(b.created_at).localeCompare(String(a.created_at)));
    return res.json({
      success: true,
      data: records.map(publicAidRecord),
      summary: summarize(records)
    });
  } catch (error) {
    console.error('Error fetching Firestore aid ledger:', error);
    return res.status(503).json({ success: false, error: 'Unable to fetch aid records from Firebase.' });
  }
});

router.post('/', async (req, res) => {
  try {
    const validated = validate(req.body);
    if (validated.error) return res.status(400).json({ success: false, error: validated.error });
    const relationshipError = await validateRelationships(validated.value, req.firebaseUid);
    if (relationshipError) return res.status(404).json({ success: false, error: relationshipError });

    const id = `AID-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const created = { aid_id: id, ...validated.value, created_at: now, updated_at: now };
    await saveUserRecord('aidLedger', id, req.firebaseUid, created);
    return res.status(201).json({ success: true, data: publicAidRecord(created) });
  } catch (error) {
    console.error('Error creating Firestore aid record:', error);
    return res.status(503).json({ success: false, error: 'Unable to save aid record to Firebase.' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const existing = await getUserRecord('aidLedger', req.params.id, req.firebaseUid);
    if (!existing) return res.status(404).json({ success: false, error: 'Aid record not found.' });
    const validated = validate(req.body, existing);
    if (validated.error) return res.status(400).json({ success: false, error: validated.error });
    const relationshipError = await validateRelationships(validated.value, req.firebaseUid);
    if (relationshipError) return res.status(404).json({ success: false, error: relationshipError });
    const updated = { ...existing, ...validated.value, updated_at: new Date().toISOString() };
    await saveUserRecord('aidLedger', req.params.id, req.firebaseUid, updated);
    return res.json({ success: true, data: publicAidRecord(updated) });
  } catch (error) {
    console.error('Error updating Firestore aid record:', error);
    return res.status(503).json({ success: false, error: 'Unable to update aid record in Firebase.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const deleted = await deleteUserRecord('aidLedger', req.params.id, req.firebaseUid);
    if (!deleted) return res.status(404).json({ success: false, error: 'Aid record not found.' });
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting Firestore aid record:', error);
    return res.status(503).json({ success: false, error: 'Unable to delete aid record from Firebase.' });
  }
});

export default router;

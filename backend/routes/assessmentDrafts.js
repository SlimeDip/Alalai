import express from 'express';
import { requireAuthenticatedUser } from './auth.js';
import {
  deleteUserRecord,
  listUserRecords,
  mergeUserRecord
} from '../services/firebaseDataStore.js';
import { deletePrivateImage } from '../services/firebaseStorage.js';

const router = express.Router();

async function findCurrentDraft(ownerUid) {
  const drafts = await listUserRecords('assessmentDrafts', ownerUid);
  drafts.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return drafts[0] || null;
}

function publicDraft(record) {
  if (!record) return null;
  const {
    owner_uid: _ownerUid,
    _doc_id: _documentId,
    image_storage_path: _imageStoragePath,
    image_mime_type: _imageMimeType,
    image_name: _imageName,
    ...draft
  } = record;
  return { ...draft, image_available: false };
}

function validateDraft(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Draft must be an object.';
  if (JSON.stringify(body).length > 40000) return 'Draft data must be 40 KB or smaller.';
  if (!body.formData || typeof body.formData !== 'object' || Array.isArray(body.formData)) {
    return 'Draft form data is required.';
  }
  if (body.manualState != null
    && (typeof body.manualState !== 'object' || Array.isArray(body.manualState))) {
    return 'Manual checklist data must be an object.';
  }
  if (!Number.isInteger(body.currentStep) || body.currentStep < 1 || body.currentStep > 2) {
    return 'Draft step must be either 1 or 2.';
  }
  if (body.inputMethod != null && !['ai', 'manual'].includes(body.inputMethod)) {
    return 'Draft assessment method is invalid.';
  }
  return null;
}

router.get('/current', requireAuthenticatedUser, async (req, res) => {
  try {
    return res.json({ success: true, data: publicDraft(await findCurrentDraft(req.firebaseUid)) });
  } catch (error) {
    console.error('Unable to load assessment draft from Firestore:', error);
    return res.status(503).json({
      success: false,
      code: 'FIRESTORE_DRAFT_LOAD_FAILED',
      error: 'Unable to load your assessment draft from Firebase.'
    });
  }
});

router.put('/current', requireAuthenticatedUser, async (req, res) => {
  try {
    const validationError = validateDraft(req.body);
    if (validationError) return res.status(400).json({ success: false, error: validationError });

    const existing = await findCurrentDraft(req.firebaseUid);
    const draftId = existing?._doc_id || `DRAFT-${req.firebaseUid}`;
    const now = new Date().toISOString();
    const record = {
      draft_id: draftId,
      currentStep: req.body.currentStep,
      inputMethod: req.body.inputMethod || null,
      formData: req.body.formData,
      manualState: req.body.manualState || null,
      image_storage_path: null,
      image_mime_type: null,
      image_name: null,
      created_at: existing?.created_at || now,
      updated_at: now
    };
    await mergeUserRecord('assessmentDrafts', draftId, req.firebaseUid, record);
    if (existing?.image_storage_path) {
      try {
        await deletePrivateImage(existing.image_storage_path);
      } catch (error) {
        console.error('Unable to remove a legacy assessment draft image:', error);
      }
    }
    return res.json({
      success: true,
      data: publicDraft(record)
    });
  } catch (error) {
    console.error('Unable to save assessment draft to Firestore:', error);
    return res.status(503).json({
      success: false,
      code: 'FIRESTORE_DRAFT_SAVE_FAILED',
      firebaseCode: error.code == null ? 'unknown' : String(error.code),
      error: 'Unable to save your assessment draft to Firebase.'
    });
  }
});

router.delete('/current', requireAuthenticatedUser, async (req, res) => {
  try {
    const existing = await findCurrentDraft(req.firebaseUid);
    if (!existing) return res.json({ success: true });
    await deleteUserRecord('assessmentDrafts', existing._doc_id, req.firebaseUid);
    if (existing.image_storage_path) {
      try {
        await deletePrivateImage(existing.image_storage_path);
      } catch (error) {
        console.error('Unable to remove a legacy assessment draft image:', error);
      }
    }
    return res.json({ success: true });
  } catch (error) {
    console.error('Unable to remove assessment draft:', error);
    return res.status(503).json({ success: false, error: 'Unable to remove your assessment draft from Firebase.' });
  }
});

export default router;

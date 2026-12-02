import express from 'express';
import multer from 'multer';
import { requireAuthenticatedUser } from './auth.js';
import {
  deleteUserRecord,
  listUserRecords,
  mergeUserRecord
} from '../services/firebaseDataStore.js';
import {
  deletePrivateImage,
  readPrivateImage,
  uploadPrivateImage
} from '../services/firebaseStorage.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    callback(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype));
  }
});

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
    ...draft
  } = record;
  return { ...draft, image_available: Boolean(record.image_storage_path) };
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
      created_at: existing?.created_at || now,
      updated_at: now
    };
    await mergeUserRecord('assessmentDrafts', draftId, req.firebaseUid, record);
    return res.json({
      success: true,
      data: { ...publicDraft(record), image_available: Boolean(existing?.image_storage_path) }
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

router.post('/current/image', requireAuthenticatedUser, upload.single('damageImage'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'Choose a JPEG, PNG, or WebP damage photo.' });
  }
  let newPath;
  let recordSaved = false;
  try {
    const existing = await findCurrentDraft(req.firebaseUid);
    const now = new Date().toISOString();
    const draftId = existing?._doc_id || `DRAFT-${req.firebaseUid}`;
    newPath = await uploadPrivateImage({
      ownerUid: req.firebaseUid,
      folder: 'draft-images',
      recordId: draftId,
      file: req.file
    });
    const record = {
      draft_id: draftId,
      currentStep: existing?.currentStep || 1,
      inputMethod: existing?.inputMethod || null,
      formData: existing?.formData || {},
      manualState: existing?.manualState || null,
      created_at: existing?.created_at || now,
      updated_at: now,
      image_storage_path: newPath,
      image_mime_type: req.file.mimetype,
      image_name: req.file.originalname.split(/[\\/]/).pop().slice(0, 120)
    };
    await mergeUserRecord('assessmentDrafts', draftId, req.firebaseUid, record);
    recordSaved = true;
    if (existing?.image_storage_path) {
      try {
        await deletePrivateImage(existing.image_storage_path);
      } catch (cleanupError) {
        console.error('Unable to remove the replaced assessment draft image:', cleanupError);
      }
    }
    return res.json({ success: true, data: publicDraft(record) });
  } catch (error) {
    if (newPath && !recordSaved) {
      try {
        await deletePrivateImage(newPath);
      } catch (cleanupError) {
        console.error('Unable to clean up an unlinked assessment draft image:', cleanupError);
      }
    }
    console.error('Unable to save assessment draft image:', error);
    return res.status(503).json({
      success: false,
      code: 'FIREBASE_DRAFT_IMAGE_SAVE_FAILED',
      error: 'Unable to save your draft photo to Firebase.'
    });
  }
});

router.get('/current/image', requireAuthenticatedUser, async (req, res) => {
  try {
    const draft = await findCurrentDraft(req.firebaseUid);
    if (!draft?.image_storage_path) {
      return res.status(404).json({ success: false, error: 'Draft image not found.' });
    }
    const image = await readPrivateImage(draft.image_storage_path);
    res.set({
      'Content-Type': draft.image_mime_type || image.contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.send(image.buffer);
  } catch (error) {
    console.error('Unable to load assessment draft image:', error);
    return res.status(503).json({ success: false, error: 'Unable to load your draft photo from Firebase.' });
  }
});

router.delete('/current/image', requireAuthenticatedUser, async (req, res) => {
  try {
    const existing = await findCurrentDraft(req.firebaseUid);
    if (!existing) return res.json({ success: true });
    await mergeUserRecord('assessmentDrafts', existing._doc_id, req.firebaseUid, {
      draft_id: existing.draft_id,
      image_storage_path: null,
      image_mime_type: null,
      image_name: null,
      updated_at: new Date().toISOString()
    });
    if (existing.image_storage_path) await deletePrivateImage(existing.image_storage_path);
    return res.json({ success: true });
  } catch (error) {
    console.error('Unable to remove assessment draft image:', error);
    return res.status(503).json({ success: false, error: 'Unable to remove the draft photo from Firebase.' });
  }
});

router.delete('/current', requireAuthenticatedUser, async (req, res) => {
  try {
    const existing = await findCurrentDraft(req.firebaseUid);
    if (!existing) return res.json({ success: true });
    await deleteUserRecord('assessmentDrafts', existing._doc_id, req.firebaseUid);
    if (existing.image_storage_path) await deletePrivateImage(existing.image_storage_path);
    return res.json({ success: true });
  } catch (error) {
    console.error('Unable to remove assessment draft:', error);
    return res.status(503).json({ success: false, error: 'Unable to remove your assessment draft from Firebase.' });
  }
});

export default router;

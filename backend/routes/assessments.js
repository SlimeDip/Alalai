import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import db from '../database.js';
import { analyzeDisasterDamage } from '../services/aiService.js';
import { buildManualAssessment, describeManualInput, normalizeManualInput } from '../services/manualAssessment.js';
import { sanitizeValue, UnsafeInputError } from '../middleware/sanitize.js';
import { requireAuthenticatedUser, verifyFirebaseToken } from './auth.js';
import {
  deleteRecoveryCase,
  getRecoveryCase,
  listRecoveryCases,
  saveRecoveryCase,
  transferRecoveryCases
} from '../services/recoveryCaseStore.js';
import {
  listUserRecords,
  transferUserRecords,
  unlinkCaseUserRecords
} from '../services/firebaseDataStore.js';
import {
  deletePrivateImage,
  readPrivateImage,
  uploadPrivateImage
} from '../services/firebaseStorage.js';

const router = express.Router();
const DISASTER_TYPES = new Set([
  'Typhoon', 'Flash Flood', 'Earthquake', 'Landslide', 'Fire',
  'Volcanic Eruption', 'Tornado', 'Storm Surge', 'Drought'
]);
const FIELD_LIMITS = {
  damageDescription: 2000,
  applicantName: 120,
  contactNumber: 40,
  province: 120,
  cityMunicipality: 120,
  barangay: 120,
  incidentDate: 10
};
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    callback(null, allowedTypes.has(file.mimetype));
  }
});

router.post('/transfer-anonymous', requireAuthenticatedUser, async (req, res) => {
  const anonymousIdToken = req.body?.anonymousIdToken;
  if (typeof anonymousIdToken !== 'string' || anonymousIdToken.length > 6000) {
    return res.status(400).json({ success: false, error: 'A valid anonymous session token is required.' });
  }
  if (!req.user.email) {
    return res.status(403).json({ success: false, error: 'Sign in to a permanent account before transferring cases.' });
  }

  let anonymousIdentity;
  try {
    anonymousIdentity = await verifyFirebaseToken(anonymousIdToken);
  } catch {
    return res.status(403).json({ success: false, error: 'Unable to verify the previous guest session.' });
  }
  if (
    anonymousIdentity.firebase?.sign_in_provider !== 'anonymous'
    || anonymousIdentity.uid === req.firebaseUid
  ) {
    return res.status(403).json({ success: false, error: 'The source session is not an eligible anonymous account.' });
  }

  try {
    await transferRecoveryCases(anonymousIdentity.uid, req.firebaseUid);
    await transferUserRecords(anonymousIdentity.uid, req.firebaseUid, req.user.user_id);

    return res.json({ success: true });
  } catch (error) {
    console.error('Unable to transfer anonymous recovery cases:', error);
    return res.status(503).json({ success: false, error: 'Unable to transfer guest cases right now. Please try again.' });
  }
});

function parseEligibilityResults(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatRecoveryCase(row) {
  const lossRecords = Array.isArray(row.loss_records) ? row.loss_records : [];
  const recoveryPlans = Array.isArray(row.recovery_plans) ? row.recovery_plans : [];

  return {
    id: row.case_id,
    case_id: row.case_id,
    applicant_name: row.applicant_name,
    contact_number: row.contact_number,
    province: row.province,
    city_municipality: row.city_municipality,
    barangay: row.barangay,
    disaster_type: row.disaster_type,
    incident_date: row.incident_date,
    raw_description: [...new Set(lossRecords.map((loss) => loss.description).filter(Boolean))].join('\n'),
    severity_level: row.severity_level,
    severity_score: row.severity_score,
    damage_categories: parseJsonArray(row.damage_categories),
    estimated_cost_min: row.estimated_cost_min,
    estimated_cost_max: row.estimated_cost_max,
    recommended_subsidies: parseJsonArray(row.recommended_subsidies),
    eligibility_results: parseEligibilityResults(row.eligibility_results),
    safety_precautions: parseJsonArray(row.safety_precautions),
    damage_summary: row.damage_summary ?? '',
    urgency: row.urgency ?? '',
    suggested_actions: parseJsonArray(row.suggested_actions),
    created_at: row.created_at,
    loss_records: lossRecords,
    recovery_plans: recoveryPlans,
    custom_name: row.custom_name || null,
    image_available: Boolean(row.image_storage_path),
    image_name: row.image_name || null
  };
}

function parseJsonField(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function isFirestorePermissionDenied(error) {
  return error?.code === 7
    || String(error?.code) === '7'
    || String(error?.code).toLowerCase() === 'permission-denied'
    || String(error?.code).toUpperCase() === 'PERMISSION_DENIED';
}

// Run damage assessment and save the result to Firestore. Manual checklist submissions are scored
// by deterministic rules; only the AI Smart Assistant path calls Gemini.
router.post('/', requireAuthenticatedUser, upload.single('damageImage'), async (req, res) => {
  let stage = 'request-validation';
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        success: false,
        error: 'Request body must be a JSON object.'
      });
    }

    // multipart bodies are parsed here, after the global JSON sanitizer, so clean them now.
    const body = sanitizeValue(req.body);
    req.body = body;
    if (body.userId !== undefined || body.user_id !== undefined) {
      return res.status(400).json({
        success: false,
        error: 'User identity is derived from the authenticated session.'
      });
    }
    const textFields = [
      'disasterType',
      'damageDescription',
      'applicantName',
      'contactNumber',
      'province',
      'cityMunicipality',
      'barangay',
      'incidentDate',
      'assessmentMode',
    ];
    for (const field of textFields) {
      if (body[field] != null && typeof body[field] !== 'string') {
        return res.status(400).json({
          success: false,
          error: `${field} must be a string.`
        });
      }
    }

    if (body.householdSize != null) {
      const householdSize = typeof body.householdSize === 'number'
        ? body.householdSize
        : typeof body.householdSize === 'string' && body.householdSize.trim()
          ? Number(body.householdSize)
          : NaN;
      if (!Number.isFinite(householdSize) || householdSize < 1) {
        return res.status(400).json({
          success: false,
          error: 'householdSize must be a positive number.'
        });
      }
    }

    const isManual = body.assessmentMode === 'manual';
    if (body.assessmentMode != null && body.assessmentMode !== 'manual' && body.assessmentMode !== 'ai') {
      return res.status(400).json({
        success: false,
        error: 'assessmentMode must be "manual" or "ai".'
      });
    }

    const {
      disasterType = 'Typhoon',
      damageDescription: submittedDescription,
      applicantName = 'Resident Applicant',
      contactNumber = '',
      province = '',
      cityMunicipality = '',
      barangay = '',
      householdSize = 1,
      incidentDate = new Date().toISOString().split('T')[0],
    } = req.body;

    let manualInput = null;
    if (isManual) {
      manualInput = {
        items: parseJsonField(body.manualItems),
        flags: parseJsonField(body.manualFlags),
        costTier: body.costTier,
        customAmount: body.customAmount
      };
      normalizeManualInput(manualInput); // throws INVALID_MANUAL_ASSESSMENT on bad input
    }

    // The manual description is built here from the validated checklist, never from client text.
    const damageDescription = isManual
      ? describeManualInput(manualInput)
      : submittedDescription;

    if (
      !isManual
      && (typeof damageDescription !== 'string' || damageDescription.trim().length === 0)
      && !req.file
    ) {
      return res.status(400).json({
        success: false,
        error: 'Damage description or a damage image is required for assessment.'
      });
    }
    if (typeof disasterType !== 'string' || !DISASTER_TYPES.has(disasterType)) {
      return res.status(400).json({
        success: false,
        error: 'Choose a supported disaster type.'
      });
    }
    for (const [field, limit] of Object.entries(FIELD_LIMITS)) {
      if (typeof body[field] === 'string' && body[field].length > limit) {
        return res.status(400).json({ success: false, error: `${field} must be ${limit} characters or fewer.` });
      }
    }
    if (body.incidentDate != null && body.incidentDate !== ''
      && (!/^\d{4}-\d{2}-\d{2}$/.test(body.incidentDate) || Number.isNaN(Date.parse(body.incidentDate)))) {
      return res.status(400).json({ success: false, error: 'incidentDate must be a valid YYYY-MM-DD date.' });
    }

    const location = [barangay, cityMunicipality, province].filter(Boolean).join(', ') || 'Philippines';

    stage = 'damage-analysis';
    const assessmentResult = isManual
      ? buildManualAssessment({ disasterType, ...manualInput })
      : await analyzeDisasterDamage({
        disasterType,
        damageDescription,
        location,
        householdSize: Number(householdSize) || 1,
        image: req.file
      });
    const assessmentId = 'CASE-' + crypto.randomUUID();
    stage = 'assessment-result-validation';
    const damageCategories = assessmentResult.damage_categories || [];
    const lossCategories = damageCategories.length ? damageCategories : ['general'];
    const estimatedCostMin = Number(assessmentResult.estimated_cost_min) || 0;
    const estimatedCostMax = Number(assessmentResult.estimated_cost_max) || 0;
    if (!Array.isArray(assessmentResult.eligibility_results)) {
      throw new TypeError('Assessment eligibility results are unavailable.');
    }
    const severityLevel = assessmentResult.severity_level || 'Low';
    const priorityLevel = severityLevel === 'Catastrophic' || severityLevel === 'Severe'
      ? 'High'
      : severityLevel === 'Moderate' ? 'Medium' : 'Low';
    const createdAt = new Date().toISOString();
    const lossRecords = lossCategories.map((category) => {
      const normalizedCategory = String(category);
      const loweredCategory = normalizedCategory.toLowerCase();
      const lossType = ['structural', 'agricultural', 'livelihood', 'general']
        .find((type) => loweredCategory.includes(type)) || 'general';
      return {
        loss_record_id: 'LOSS-' + crypto.randomUUID(),
        case_id: assessmentId,
        item_name: normalizedCategory,
        item_category: normalizedCategory,
        condition: severityLevel,
        loss_type: lossType,
        estimated_loss_php: estimatedCostMax / lossCategories.length,
        description: damageDescription || '',
        created_at: createdAt,
        updated_at: createdAt
      };
    });
    const recoveryPlans = lossCategories.map((category) => ({
      plan_id: 'PLAN-' + crypto.randomUUID(),
      case_id: assessmentId,
      category: String(category),
      estimated_cost_php: estimatedCostMax / lossCategories.length,
      priority_level: priorityLevel,
      status: 'PENDING',
      created_at: createdAt,
      updated_at: createdAt
    }));

    let imageStoragePath = null;
    stage = 'firebase-storage';
    if (req.file) {
      stage = 'firestore-save';
      try {
        imageStoragePath = await uploadPrivateImage({
          ownerUid: req.firebaseUid,
          folder: 'case-images',
          recordId: assessmentId,
          file: req.file
        });
      } catch (error) {
        console.error('Unable to save recovery case image to Firebase Storage:', error);
        return res.status(503).json({
          success: false,
          code: 'FIREBASE_STORAGE_SAVE_FAILED',
          firebaseCode: error.code || 'unknown',
          error: 'The analysis could not save its photo to Firebase Storage. Check the backend Storage bucket configuration.'
        });
      }
    }

    try {
      await saveRecoveryCase({
        case_id: assessmentId,
        owner_uid: req.firebaseUid,
        custom_name: null,
        image_storage_path: imageStoragePath,
        image_mime_type: req.file?.mimetype || null,
        image_name: req.file?.originalname.split(/[\\/]/).pop().slice(0, 120) || null,
        applicant_name: applicantName,
        contact_number: contactNumber,
        disaster_type: disasterType,
        incident_date: incidentDate,
        province: province || 'Unspecified',
        city_municipality: cityMunicipality || 'Unspecified',
        barangay: barangay || 'Unspecified',
        severity_level: severityLevel,
        severity_score: Number(assessmentResult.severity_score) || 0,
        estimated_cost_min: estimatedCostMin,
        estimated_cost_max: estimatedCostMax,
        damage_summary: assessmentResult.damage_summary || '',
        damage_categories: damageCategories,
        urgency: assessmentResult.urgency || '',
        suggested_actions: Array.isArray(assessmentResult.suggested_actions)
          ? assessmentResult.suggested_actions
          : [],
        recommended_subsidies: assessmentResult.matched_subsidies || [],
        eligibility_results: assessmentResult.eligibility_results,
        safety_precautions: assessmentResult.safety_precautions || [],
        status: 'OPEN',
        created_at: createdAt,
        updated_at: createdAt,
        loss_records: lossRecords,
        recovery_plans: recoveryPlans
      });
    } catch (error) {
      if (imageStoragePath) {
        try {
          await deletePrivateImage(imageStoragePath);
        } catch (cleanupError) {
          console.error('Unable to clean up an unlinked recovery case image:', cleanupError);
        }
      }
      console.error('Unable to save recovery case to Firestore:', error);
      const permissionDenied = isFirestorePermissionDenied(error);
      return res.status(503).json({
        success: false,
        code: 'FIRESTORE_UNAVAILABLE',
        firebaseCode: error.code || 'unknown',
        error: permissionDenied
          ? 'Firestore denied the write. Grant the Render backend service account the Cloud Datastore User role (roles/datastore.user) in the Firebase project IAM settings.'
          : 'Your case could not be saved to Firebase. Please try again.'
      });
    }

    res.json({
      success: true,
      assessmentId,
      data: {
        id: assessmentId,
        case_id: assessmentId,
        disaster_type: disasterType,
        incident_date: incidentDate,
        location,
        applicant_name: applicantName,
        image_available: Boolean(imageStoragePath),
        ...assessmentResult
      }
    });
  } catch (error) {
    if (
      error.code === 'IRRELEVANT_IMAGE'
      || error.code === 'NO_DAMAGE_DETECTED'
      || error.code === 'AI_UNAVAILABLE'
    ) {
      return res.status(422).json({
        success: false,
        code: error.code,
        diagnosticCode: error.providerCode,
        reason: error.reason,
        error: error.message
      });
    }
    if (error instanceof UnsafeInputError) {
      return res.status(400).json({ success: false, code: error.code, error: error.message });
    }
    if (error.code === 'INVALID_MANUAL_ASSESSMENT') {
      return res.status(400).json({ success: false, code: error.code, error: error.message });
    }
    console.error('Error conducting assessment:', error);
    return res.status(500).json({
      success: false,
      code: 'ASSESSMENT_PROCESSING_FAILED',
      stage,
      diagnosticCode: error.code || error.name || 'unknown',
      error: `The assessment failed during ${stage.replaceAll('-', ' ')}. Please retry, or use the Manual Checklist if the AI analysis failed.`
    });
  }
});

router.get('/:id/image', requireAuthenticatedUser, async (req, res) => {
  try {
    const record = await getRecoveryCase(req.params.id);
    if (!record || record.owner_uid !== req.firebaseUid || !record.image_storage_path) {
      return res.status(404).json({ success: false, error: 'Case image not found.' });
    }
    const image = await readPrivateImage(record.image_storage_path);
    res.set({
      'Content-Type': record.image_mime_type || image.contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.send(image.buffer);
  } catch (error) {
    console.error('Unable to load recovery case image:', error);
    return res.status(503).json({ success: false, error: 'Unable to load the case image from Firebase.' });
  }
});

router.patch('/:id/name', requireAuthenticatedUser, async (req, res) => {
  try {
    if (!req.body || typeof req.body.name !== 'string') {
      return res.status(400).json({ success: false, error: 'Case name must be text.' });
    }
    const name = req.body.name.trim();
    if (name.length > 80) {
      return res.status(400).json({ success: false, error: 'Case name must be 80 characters or fewer.' });
    }
    const record = await getRecoveryCase(req.params.id);
    if (!record || record.owner_uid !== req.firebaseUid) {
      return res.status(404).json({ success: false, error: 'Recovery case not found.' });
    }
    const updated = { ...record, custom_name: name || null, updated_at: new Date().toISOString() };
    await saveRecoveryCase(updated);
    return res.json({ success: true, data: { custom_name: updated.custom_name } });
  } catch (error) {
    console.error('Unable to rename Firestore recovery case:', error);
    return res.status(503).json({ success: false, error: 'Unable to save the case name to Firebase.' });
  }
});

router.get('/', requireAuthenticatedUser, async (req, res) => {
  try {
    const firestoreCases = await listRecoveryCases(req.firebaseUid);
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    const rows = firestoreCases;
    rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const formatted = rows.slice(offset, offset + limit).map(formatRecoveryCase);
    const total = rows.length;
    res.json({
      success: true,
      count: formatted.length,
      data: formatted,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching assessments:', error);
    res.status(503).json({ success: false, error: 'Unable to fetch saved cases from Firebase.' });
  }
});

router.get('/:id', requireAuthenticatedUser, async (req, res) => {
  try {
    const row = await getRecoveryCase(req.params.id);
    if (row?.owner_uid !== req.firebaseUid) row = null;
    if (!row) {
      return res.status(404).json({ success: false, error: 'Assessment record not found.' });
    }
    const formatted = formatRecoveryCase(row);
    res.json({ success: true, data: formatted });
  } catch (error) {
    console.error('Error fetching assessment:', error);
    res.status(503).json({ success: false, error: 'Unable to fetch this case from Firebase.' });
  }
});

function recoveryDocumentCount(caseId) {
  const table = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'recovery_documents'"
  ).get();
  if (!table) return 0;
  return db.prepare('SELECT COUNT(*) AS total FROM recovery_documents WHERE case_id = ?')
    .get(caseId).total;
}

async function caseDeletionImpact(record, ownerUid) {
  const [aidRecords, applications] = await Promise.all([
    listUserRecords('aidLedger', ownerUid, { field: 'case_id', value: record.case_id }),
    listUserRecords('applications', ownerUid, { field: 'case_id', value: record.case_id })
  ]);
  return {
    loss_records: Array.isArray(record.loss_records) ? record.loss_records.length : 0,
    recovery_plans: Array.isArray(record.recovery_plans) ? record.recovery_plans.length : 0,
    aid_records: aidRecords.length,
    linked_applications: applications.length,
    documents: recoveryDocumentCount(record.case_id)
  };
}

// Preview what deleting a case would remove, so the app can warn before anything is lost.
router.get('/:id/delete-impact', requireAuthenticatedUser, async (req, res) => {
  try {
    const record = await getRecoveryCase(req.params.id);
    const row = record?.owner_uid === req.firebaseUid ? record : null;
    if (!row) {
      return res.status(404).json({ success: false, error: 'Recovery case not found.' });
    }
    const impact = await caseDeletionImpact(row, req.firebaseUid);
    res.json({ success: true, data: impact });
  } catch (error) {
    console.error('Error checking case deletion impact:', error);
    res.status(503).json({ success: false, error: 'Unable to check this case in Firebase.' });
  }
});

// Permanently delete a recovery case. Loss records, recovery plans and aid ledger entries are
// removed with it; saved applications are kept and simply become unlinked.
router.delete('/:id', requireAuthenticatedUser, async (req, res) => {
  try {
    let row = await getRecoveryCase(req.params.id);
    if (row?.owner_uid !== req.firebaseUid) row = null;
    if (!row) {
      return res.status(404).json({ success: false, error: 'Recovery case not found.' });
    }

    if (recoveryDocumentCount(row.case_id) > 0) {
      return res.status(409).json({
        success: false,
        error: 'This case has uploaded documents. Remove them before deleting the case.'
      });
    }

    const impact = await caseDeletionImpact(row, req.firebaseUid);
    await unlinkCaseUserRecords(row.case_id, req.firebaseUid);
    await deleteRecoveryCase(row.case_id);
    if (row.image_storage_path) await deletePrivateImage(row.image_storage_path);

    res.json({ success: true, message: 'Recovery case deleted.', data: impact });
  } catch (error) {
    console.error('Error deleting recovery case:', error);
    res.status(503).json({ success: false, error: 'Unable to delete the recovery case from Firebase.' });
  }
});

export default router;

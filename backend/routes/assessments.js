import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import db from '../database.js';
import { analyzeDisasterDamage } from '../services/aiService.js';
import { buildManualAssessment, describeManualInput, normalizeManualInput } from '../services/manualAssessment.js';
import { sanitizeValue, UnsafeInputError } from '../middleware/sanitize.js';
import { requireAuthenticatedUser, verifyFirebaseToken } from './auth.js';
import {
  claimLegacyRecoveryCases,
  deleteRecoveryCase,
  getRecoveryCase,
  listRecoveryCases,
  saveRecoveryCase,
  transferRecoveryCases
} from '../services/recoveryCaseStore.js';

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
    const sourceUser = db.prepare('SELECT user_id FROM users WHERE firebase_uid = ?')
      .get(anonymousIdentity.uid);
    if (sourceUser) {
      db.transaction(() => {
        db.prepare(`
          UPDATE recovery_cases SET user_id = ? WHERE user_id = ?
        `).run(req.user.user_id, sourceUser.user_id);
        db.prepare(`
          UPDATE applications SET user_id = ? WHERE user_id = ?
        `).run(req.user.user_id, sourceUser.user_id);
        db.prepare(`
          UPDATE aid_ledger SET user_id = ? WHERE user_id = ?
        `).run(req.user.user_id, sourceUser.user_id);
      })();
    }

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
  const lossRecords = Array.isArray(row.loss_records)
    ? row.loss_records
    : db.prepare(`
      SELECT * FROM loss_records WHERE case_id = ? ORDER BY created_at ASC
    `).all(row.case_id);
  const recoveryPlans = Array.isArray(row.recovery_plans)
    ? row.recovery_plans
    : db.prepare(`
      SELECT * FROM recovery_plans WHERE case_id = ? ORDER BY created_at ASC
    `).all(row.case_id);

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
    recovery_plans: recoveryPlans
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

// Run damage assessment and save the result to Firestore. Manual checklist submissions are scored
// by deterministic rules; only the AI Smart Assistant path calls Gemini.
router.post('/', requireAuthenticatedUser, upload.single('damageImage'), async (req, res) => {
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
    const damageCategories = assessmentResult.damage_categories || [];
    const lossCategories = damageCategories.length ? damageCategories : ['general'];
    const estimatedCostMin = Number(assessmentResult.estimated_cost_min) || 0;
    const estimatedCostMax = Number(assessmentResult.estimated_cost_max) || 0;
    if (!Array.isArray(assessmentResult.eligibility_results)) {
      throw new TypeError('Assessment eligibility results are unavailable.');
    }
    const insertCase = db.prepare(`
      INSERT INTO recovery_cases (
        case_id, user_id, applicant_name, contact_number, disaster_type,
        incident_date, province, city_municipality, barangay, severity_level,
        severity_score, estimated_cost_min, estimated_cost_max,
        damage_categories, recommended_subsidies, eligibility_results, safety_precautions,
        damage_summary, urgency, suggested_actions
      ) VALUES (
        @case_id, @user_id, @applicant_name, @contact_number, @disaster_type,
        @incident_date, @province, @city_municipality, @barangay, @severity_level,
        @severity_score, @estimated_cost_min, @estimated_cost_max,
        @damage_categories, @recommended_subsidies, @eligibility_results, @safety_precautions,
        @damage_summary, @urgency, @suggested_actions
      )
    `);
    const insertLoss = db.prepare(`
      INSERT INTO loss_records (
        loss_record_id, case_id, item_name, item_category, condition,
        loss_type, estimated_loss_php, description
      ) VALUES (
        @loss_record_id, @case_id, @item_name, @item_category, @condition,
        @loss_type, @estimated_loss_php, @description
      )
    `);
    const insertRecoveryPlan = db.prepare(`
      INSERT INTO recovery_plans (
        plan_id, case_id, category, estimated_cost_php, priority_level
      ) VALUES (
        @plan_id, @case_id, @category, @estimated_cost_php, @priority_level
      )
    `);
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

    try {
      await saveRecoveryCase({
        case_id: assessmentId,
        owner_uid: req.firebaseUid,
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
      console.error('Unable to save recovery case to Firestore:', error);
      return res.status(503).json({
        success: false,
        code: 'FIRESTORE_UNAVAILABLE',
        error: 'Your case could not be saved to Firebase. Please try again.'
      });
    }

    const saveAssessment = db.transaction(() => {
      insertCase.run({
        case_id: assessmentId,
        user_id: req.user?.user_id ?? null,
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
        damage_categories: JSON.stringify(damageCategories),
        recommended_subsidies: JSON.stringify(assessmentResult.matched_subsidies || []),
        eligibility_results: JSON.stringify(assessmentResult.eligibility_results),
        safety_precautions: JSON.stringify(assessmentResult.safety_precautions || []),
        damage_summary: assessmentResult.damage_summary || '',
        urgency: assessmentResult.urgency || '',
        suggested_actions: Array.isArray(assessmentResult.suggested_actions)
          ? JSON.stringify(assessmentResult.suggested_actions)
          : (typeof assessmentResult.suggested_actions === 'string' ? assessmentResult.suggested_actions : '[]')
      });

      for (const loss of lossRecords) {
        insertLoss.run({
          loss_record_id: loss.loss_record_id,
          case_id: loss.case_id,
          item_name: loss.item_name,
          item_category: loss.item_category,
          condition: loss.condition,
          loss_type: loss.loss_type,
          estimated_loss_php: loss.estimated_loss_php,
          description: loss.description
        });
      }
      for (const plan of recoveryPlans) {
        insertRecoveryPlan.run({
          plan_id: plan.plan_id,
          case_id: plan.case_id,
          category: plan.category,
          estimated_cost_php: plan.estimated_cost_php,
          priority_level: plan.priority_level
        });
      }
    });
    saveAssessment();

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
    res.status(500).json({ success: false, code: 'SERVER_ERROR', error: 'An unexpected error occurred while processing your damage assessment. Please try again.' });
  }
});

router.get('/', requireAuthenticatedUser, async (req, res) => {
  try {
    await claimLegacyRecoveryCases(req.firebaseUid, req.user.user_id);
    const firestoreCases = await listRecoveryCases(req.firebaseUid);
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const offset = (page - 1) * limit;
    let rows = firestoreCases;
    if (process.env.NODE_ENV === 'test') {
      const firestoreIds = new Set(rows.map((row) => row.case_id));
      const sqlRows = db.prepare(`
        SELECT * FROM recovery_cases
        WHERE user_id = ?
        ORDER BY created_at DESC
      `).all(req.user.user_id).filter((row) => !firestoreIds.has(row.case_id));
      rows = [...rows, ...sqlRows];
    }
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
    res.status(500).json({ success: false, error: 'Unable to fetch saved cases from Firebase.' });
  }
});

router.get('/:id', requireAuthenticatedUser, async (req, res) => {
  try {
    await claimLegacyRecoveryCases(req.firebaseUid, req.user.user_id);
    let row = await getRecoveryCase(req.params.id);
    if (row?.owner_uid !== req.firebaseUid) row = null;
    if (!row && process.env.NODE_ENV === 'test') {
      row = db.prepare(`
        SELECT * FROM recovery_cases
        WHERE case_id = ? AND user_id = ?
      `).get(req.params.id, req.user.user_id);
    }
    if (!row) {
      return res.status(404).json({ success: false, error: 'Assessment record not found.' });
    }
    const formatted = formatRecoveryCase(row);
    res.json({ success: true, data: formatted });
  } catch (error) {
    console.error('Error fetching assessment:', error);
    res.status(500).json({ success: false, error: 'Database error fetching assessment.' });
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

function caseDeletionImpact(caseId, userId) {
  const count = (sql) => db.prepare(sql).get(caseId, userId).total;
  return {
    loss_records: db.prepare('SELECT COUNT(*) AS total FROM loss_records WHERE case_id = ?')
      .get(caseId).total,
    recovery_plans: db.prepare('SELECT COUNT(*) AS total FROM recovery_plans WHERE case_id = ?')
      .get(caseId).total,
    aid_records: count('SELECT COUNT(*) AS total FROM aid_ledger WHERE case_id = ? AND user_id = ?'),
    linked_applications: count(
      'SELECT COUNT(*) AS total FROM applications WHERE case_id = ? AND user_id = ?'
    ),
    documents: recoveryDocumentCount(caseId)
  };
}

// Preview what deleting a case would remove, so the app can warn before anything is lost.
router.get('/:id/delete-impact', requireAuthenticatedUser, async (req, res) => {
  try {
    await claimLegacyRecoveryCases(req.firebaseUid, req.user.user_id);
    const record = await getRecoveryCase(req.params.id);
    let row = record?.owner_uid === req.firebaseUid ? record : null;
    if (!row && process.env.NODE_ENV === 'test') {
      row = db.prepare('SELECT case_id FROM recovery_cases WHERE case_id = ? AND user_id = ?')
        .get(req.params.id, req.user.user_id);
    }
    if (!row) {
      return res.status(404).json({ success: false, error: 'Recovery case not found.' });
    }
    res.json({ success: true, data: caseDeletionImpact(req.params.id, req.user.user_id) });
  } catch (error) {
    console.error('Error checking case deletion impact:', error);
    res.status(500).json({ success: false, error: 'Unable to check this case in Firebase.' });
  }
});

// Permanently delete a recovery case. Loss records, recovery plans and aid ledger entries are
// removed with it; saved applications are kept and simply become unlinked.
router.delete('/:id', requireAuthenticatedUser, async (req, res) => {
  try {
    await claimLegacyRecoveryCases(req.firebaseUid, req.user.user_id);
    let row = await getRecoveryCase(req.params.id);
    if (row?.owner_uid !== req.firebaseUid) row = null;
    if (!row && process.env.NODE_ENV === 'test') {
      row = db.prepare('SELECT case_id FROM recovery_cases WHERE case_id = ? AND user_id = ?')
        .get(req.params.id, req.user.user_id);
    }
    if (!row) {
      return res.status(404).json({ success: false, error: 'Recovery case not found.' });
    }

    if (recoveryDocumentCount(row.case_id) > 0) {
      return res.status(409).json({
        success: false,
        error: 'This case has uploaded documents. Remove them before deleting the case.'
      });
    }

    const impact = db.transaction(() => {
      const summary = caseDeletionImpact(row.case_id, req.user.user_id);
      db.prepare('UPDATE applications SET case_id = NULL WHERE case_id = ? AND user_id = ?')
        .run(row.case_id, req.user.user_id);
      db.prepare('DELETE FROM aid_ledger WHERE case_id = ?').run(row.case_id);
      db.prepare('DELETE FROM loss_records WHERE case_id = ?').run(row.case_id);
      db.prepare('DELETE FROM recovery_plans WHERE case_id = ?').run(row.case_id);
      db.prepare('DELETE FROM recovery_cases WHERE case_id = ? AND user_id = ?')
        .run(row.case_id, req.user.user_id);
      return summary;
    })();
    await deleteRecoveryCase(row.case_id);

    res.json({ success: true, message: 'Recovery case deleted.', data: impact });
  } catch (error) {
    console.error('Error deleting recovery case:', error);
    res.status(500).json({ success: false, error: 'Database error deleting the recovery case.' });
  }
});

export default router;

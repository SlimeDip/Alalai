import express from 'express';
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import db from '../database.js';
import { getFirebaseAdminApp } from '../services/firebaseAdmin.js';

const router = express.Router();
let firebaseAuth;

function getFirebaseAuth() {
  if (!firebaseAuth) firebaseAuth = getAuth(getFirebaseAdminApp());
  return firebaseAuth;
}

function publicUser(row) {
  const legacyParts = (row.full_name || '').trim().split(/\s+/).filter(Boolean);
  const firstName = row.first_name || legacyParts[0] || '';
  const lastName = row.last_name || (legacyParts.length > 1 ? legacyParts[legacyParts.length - 1] : '');
  const middleName = row.middle_name || (legacyParts.length > 2 ? legacyParts.slice(1, -1).join(' ') : '');
  return {
    id: row.user_id,
    name: row.full_name || [firstName, middleName, lastName].filter(Boolean).join(' '),
    firstName,
    middleName,
    lastName,
    email: row.email.endsWith('@anonymous.invalid') ? '' : row.email,
    mobile: row.mobile || '',
    province: row.province || '',
    cityMunicipality: row.city_municipality || '',
    barangay: row.barangay || '',
    purokStreet: row.purok_street || '',
    householdSize: row.household_size ?? '',
    civilStatus: row.civil_status || '',
    sex: row.sex || '',
    birthDate: row.birth_date || '',
    occupation: row.occupation || '',
    beneficiaryCategory: row.beneficiary_category || '',
    idNumber: row.valid_id_number || '',
    spouseName: row.spouse_name || '',
    childrenCount: row.children_count ?? ''
  };
}

function ensureDatabaseUser(identity) {
  return db.transaction(() => ensureDatabaseUserInTransaction(identity))();
}

function ensureDatabaseUserInTransaction(identity) {
  const isAnonymous = identity.firebase?.sign_in_provider === 'anonymous';
  const email = isAnonymous
    ? `anonymous+${identity.uid}@anonymous.invalid`
    : typeof identity.email === 'string' ? identity.email.trim().toLowerCase() : '';

  const existingByUid = db.prepare('SELECT * FROM users WHERE firebase_uid = ?').get(identity.uid);
  if (existingByUid) {
    if (!isAnonymous && email && existingByUid.email.endsWith('@anonymous.invalid')) {
      const emailOwner = db.prepare('SELECT user_id FROM users WHERE email = ?').get(email);
      if (emailOwner && emailOwner.user_id !== existingByUid.user_id) {
        const error = new Error('This email is already linked to another account.');
        error.status = 409;
        throw error;
      }
      db.prepare(`
        UPDATE users
        SET email = ?, full_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `).run(email, identity.name || email.split('@')[0], existingByUid.user_id);
      return db.prepare('SELECT * FROM users WHERE user_id = ?').get(existingByUid.user_id);
    }
    return existingByUid;
  }

  if (!email || email.length > 254) {
    const error = new Error('Your Firebase account must have a valid email address.');
    error.status = 403;
    throw error;
  }

  const existingByEmail = isAnonymous
    ? null
    : db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (existingByEmail) {
    if (existingByEmail.firebase_uid) {
      const error = new Error('This email is already linked to another account.');
      error.status = 409;
      throw error;
    }
    if (identity.email_verified !== true) {
      const error = new Error('Verify your email address with Firebase before linking your existing account.');
      error.status = 403;
      throw error;
    }
    db.prepare('UPDATE users SET firebase_uid = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .run(identity.uid, existingByEmail.user_id);
    return db.prepare('SELECT * FROM users WHERE user_id = ?').get(existingByEmail.user_id);
  }

  const displayName = typeof identity.name === 'string' ? identity.name.trim() : '';
  const nameParts = displayName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
  const middleName = nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : '';
  const userId = `USR-${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO users (user_id, firebase_uid, full_name, first_name, middle_name, last_name, email, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    identity.uid,
    displayName || (isAnonymous ? 'Guest' : email.split('@')[0]),
    firstName,
    middleName,
    lastName,
    email,
    'firebase-managed'
  );
  return db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
}

function tokenFromRequest(req) {
  const authorization = req.get('authorization') || '';
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  return match?.[1] || null;
}

function firebaseAuthErrorStatus(error) {
  if (error.status) return error.status;
  if ([
    'auth/argument-error',
    'auth/id-token-expired',
    'auth/id-token-revoked',
    'auth/invalid-id-token',
    'auth/user-disabled'
  ].includes(error.code)) return 401;
  return 503;
}

export function verifyFirebaseToken(token) {
  return getFirebaseAuth().verifyIdToken(token, true);
}

export async function requireAuthenticatedUser(req, res, next) {
  const token = tokenFromRequest(req);
  if (!token) {
    return res.status(401).json({ success: false, error: 'Authentication is required.' });
  }

  try {
    const identity = await verifyFirebaseToken(token);
    const user = ensureDatabaseUser(identity);
    req.firebaseUid = identity.uid;
    req.user = { user_id: user.user_id, ...publicUser(user) };
    return next();
  } catch (error) {
    const status = firebaseAuthErrorStatus(error);
    if (status === 503) console.error('Firebase authentication verification failed:', error);
    return res.status(status).json({
      success: false,
      error: status === 401
        ? 'Your sign-in has expired. Please sign in again.'
        : status === 403 || status === 409
          ? error.message
          : 'Firebase authentication is unavailable. Check the server configuration.'
    });
  }
}

export function optionalAuthenticatedUser(req, res, next) {
  if (!req.get('authorization')) return next();
  return requireAuthenticatedUser(req, res, next);
}

router.get('/me', requireAuthenticatedUser, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(req.user.user_id);
  return res.json({ success: true, data: publicUser(user) });
});

router.patch('/me', requireAuthenticatedUser, (req, res) => {
  try {
    const body = req.body || {};
    const textFields = {
      first_name: body.firstName,
      middle_name: body.middleName,
      last_name: body.lastName,
      mobile: body.mobile,
      province: body.province,
      city_municipality: body.cityMunicipality,
      barangay: body.barangay,
      purok_street: body.purokStreet,
      civil_status: body.civilStatus,
      sex: body.sex,
      birth_date: body.birthDate,
      occupation: body.occupation,
      beneficiary_category: body.beneficiaryCategory,
      valid_id_number: body.idNumber,
      spouse_name: body.spouseName
    };
    if (typeof textFields.first_name !== 'string' || textFields.first_name.trim().length < 2
      || typeof textFields.last_name !== 'string' || textFields.last_name.trim().length < 2) {
      return res.status(400).json({ success: false, error: 'First and last names must be at least 2 characters.' });
    }
    if (typeof textFields.mobile !== 'string' || textFields.mobile.trim().length > 40) {
      return res.status(400).json({ success: false, error: 'Please provide a valid contact number.' });
    }
    if (Object.values(textFields).some((value) => value != null && typeof value !== 'string')) {
      return res.status(400).json({ success: false, error: 'Profile fields must contain text values.' });
    }
    if (Object.values(textFields).some((value) => typeof value === 'string' && value.trim().length > 120)) {
      return res.status(400).json({ success: false, error: 'Profile fields must be 120 characters or fewer.' });
    }
    const householdSize = body.householdSize === '' || body.householdSize == null
      ? null
      : Number(body.householdSize);
    const childrenCount = body.childrenCount === '' || body.childrenCount == null
      ? null
      : Number(body.childrenCount);
    if ((householdSize != null && (!Number.isInteger(householdSize) || householdSize < 1 || householdSize > 100))
      || (childrenCount != null && (!Number.isInteger(childrenCount) || childrenCount < 0 || childrenCount > 100))) {
      return res.status(400).json({ success: false, error: 'Household and children counts must be valid numbers.' });
    }
    db.prepare(`
      UPDATE users SET
        full_name = @full_name, first_name = @first_name, middle_name = @middle_name,
        last_name = @last_name, mobile = @mobile, province = @province,
        city_municipality = @city_municipality, barangay = @barangay,
        purok_street = @purok_street, household_size = @household_size,
        civil_status = @civil_status, sex = @sex, birth_date = @birth_date,
        occupation = @occupation, beneficiary_category = @beneficiary_category,
        valid_id_number = @valid_id_number, spouse_name = @spouse_name,
        children_count = @children_count, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = @user_id
    `).run({
      ...Object.fromEntries(Object.entries(textFields).map(([key, value]) => [key, value?.trim() || ''])),
      full_name: [textFields.first_name, textFields.middle_name, textFields.last_name]
        .filter(Boolean).map((value) => value.trim()).join(' '),
      household_size: householdSize,
      children_count: childrenCount,
      user_id: req.user.user_id
    });
    const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(req.user.user_id);
    return res.json({ success: true, data: publicUser(user) });
  } catch (error) {
    console.error('Error updating user profile:', error);
    return res.status(500).json({ success: false, error: 'Unable to update profile.' });
  }
});

export default router;

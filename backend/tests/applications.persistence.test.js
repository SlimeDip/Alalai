import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import Database from 'better-sqlite3';
import { fileURLToPath, pathToFileURL } from 'node:url';

// These tables are no longer created or read by the app (cases, applications and aid live in
// Firestore). Several raw-SQL steps below still target them, so they are created here to keep
// those steps behaving as before. Rewrite those steps against the API, then delete this.
const LEGACY_TEST_SCHEMA = `
    CREATE TABLE IF NOT EXISTS recovery_cases (
      case_id TEXT PRIMARY KEY,
      user_id TEXT,
      applicant_name TEXT,
      contact_number TEXT,
      disaster_type TEXT NOT NULL,
      incident_date TEXT,
      province TEXT NOT NULL,
      city_municipality TEXT NOT NULL,
      barangay TEXT NOT NULL,
      purok_street TEXT,
      severity_level TEXT NOT NULL,
      severity_score INTEGER DEFAULT 0,
      estimated_cost_min REAL DEFAULT 0,
      estimated_cost_max REAL DEFAULT 0,
      damage_summary TEXT DEFAULT '',
      damage_categories TEXT NOT NULL DEFAULT '[]',
      urgency TEXT DEFAULT 'standard',
      suggested_actions TEXT DEFAULT '[]',
      recommended_subsidies TEXT NOT NULL DEFAULT '[]',
      eligibility_results TEXT,
      safety_precautions TEXT NOT NULL DEFAULT '[]',
      status TEXT DEFAULT 'OPEN',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      closed_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS loss_records (
      loss_record_id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      item_name TEXT NOT NULL,
      item_category TEXT NOT NULL,
      condition TEXT NOT NULL,
      loss_type TEXT NOT NULL,
      estimated_loss_php REAL NOT NULL DEFAULT 0,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (case_id) REFERENCES recovery_cases(case_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recovery_plans (
      plan_id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      category TEXT NOT NULL,
      estimated_cost_php REAL NOT NULL DEFAULT 0,
      priority_level TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (case_id) REFERENCES recovery_cases(case_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applications (
      application_id TEXT PRIMARY KEY,
      case_id TEXT REFERENCES recovery_cases(case_id) ON DELETE SET NULL,
      user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
      reference_number TEXT UNIQUE NOT NULL,
      application_name TEXT,
      applicant_name TEXT NOT NULL,
      applicant_age INTEGER,
      birth_date TEXT,
      sex TEXT,
      civil_status TEXT,
      contact_number TEXT,
      valid_id_type TEXT,
      valid_id_number TEXT,
      occupation TEXT,
      beneficiary_category TEXT,
      representative_name TEXT,
      representative_relationship TEXT,
      representative_contact TEXT,
      barangay_certificate_reference TEXT,
      spouse_name TEXT,
      children_count TEXT,
      province TEXT NOT NULL,
      city_municipality TEXT NOT NULL,
      barangay TEXT NOT NULL,
      purok_street TEXT,
      household_members_count INTEGER DEFAULT 1,
      household_members_detail TEXT, -- JSON array
      disaster_type TEXT NOT NULL,
      incident_date TEXT,
      damage_level TEXT NOT NULL,
      damage_summary TEXT NOT NULL,
      applied_subsidies TEXT NOT NULL, -- JSON array of subsidy IDs/titles
      estimated_damage_php REAL,
      requested_amount_php REAL,
      declared_needs TEXT,
      rsbsa_number TEXT,
      agricultural_activity TEXT,
      farm_fishery_location TEXT,
      land_tenure TEXT,
      pcic_policy_number TEXT,
      sworn_attestation INTEGER DEFAULT 1,
      status TEXT DEFAULT '', -- Optional application workflow status
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS aid_ledger (
      aid_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      case_id TEXT NOT NULL REFERENCES recovery_cases(case_id) ON DELETE CASCADE,
      aid_type TEXT NOT NULL CHECK (aid_type IN ('CASH', 'IN_KIND')),
      assistance_description TEXT NOT NULL DEFAULT '',
      amount_php REAL,
      quantity TEXT NOT NULL DEFAULT '',
      estimated_value_php REAL,
      source TEXT NOT NULL,
      received_on TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      CHECK (
        (aid_type = 'CASH' AND amount_php > 0 AND estimated_value_php IS NULL)
        OR
        (aid_type = 'IN_KIND' AND amount_php IS NULL
          AND (estimated_value_php IS NULL OR estimated_value_php >= 0))
      )
    );
`;

let serverProcess;
let database;
let baseUrl;
let csrfToken;
let cookie;
let userId;
let caseId;
let applicationId;
let secondApplicationId;
let secondUserSession;
let trackedId;
let secondTrackedId;
let reminderId;
let cashAidId;
let inKindAidId;
let temporaryDirectory;
const nativeFetch = globalThis.fetch;

globalThis.fetch = (input, init = {}) => {
  const headers = new Headers(init.headers || {});
  const cookie = headers.get('cookie');
  if (cookie?.startsWith('test:')) {
    headers.delete('cookie');
    headers.set('Authorization', `Bearer ${cookie}`);
  }
  return nativeFetch(input, { ...init, headers });
};

async function unusedPort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function api(pathname, { method = 'GET', body, session = true, token = csrfToken } = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(session && cookie ? { Cookie: cookie } : {}),
      ...(session && token ? { 'X-CSRF-Token': token } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { response, result: await response.json() };
}

function firebaseTestToken(email, {
  uid, verified = true, name = 'Test Resident', anonymous = false
} = {}) {
  const identity = {
    uid: uid || `test-${Buffer.from(email).toString('base64url')}`,
    email,
    email_verified: verified,
    name
  };
  if (anonymous) identity.firebase = { sign_in_provider: 'anonymous' };
  return `test:${encodeURIComponent(JSON.stringify(identity))}`;
}

async function register(email) {
  const token = firebaseTestToken(email);
  const response = await fetch(`${baseUrl}/api/auth/me`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      firstName: 'Test',
      lastName: 'Resident',
      mobile: ''
    })
  });
  const result = await response.json();
  assert.equal(response.status, 200);
  return {
    userId: result.data.id,
    cookie: token,
    csrfToken: 'test-csrf-unused'
  };
}

before(async () => {
  temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'alalai-app-test-'));
  const databasePath = path.join(temporaryDirectory, 'isolated.sqlite');
  const port = await unusedPort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, [
    '--experimental-loader',
    pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'isolatedAssessmentLoader.mjs')).href,
    'server.js'
  ], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: {
      ...process.env,
      PORT: String(port),
      DISASTER_RELIEF_DB_PATH: databasePath,
      NODE_ENV: 'test',
      FIREBASE_PROJECT_ID: 'alalai-test-project',
      ALALAI_E2E_TEST_ROOT: temporaryDirectory,
      ALALAI_E2E_BACKEND_DIR: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
      ALALAI_TEST_ASSESSMENT_MOCK: '1'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let serverOutput = '';
  serverProcess.stdout.setEncoding('utf8');
  serverProcess.stderr.setEncoding('utf8');
  serverProcess.stdout.on('data', (chunk) => { serverOutput += chunk; });
  serverProcess.stderr.on('data', (chunk) => { serverOutput += chunk; });
  const healthUrl = `${baseUrl}/api/health`;
  let ready = false;
  for (let attempt = 0; attempt < 600; attempt += 1) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`Test API server exited with code ${serverProcess.exitCode}: ${serverOutput}`);
    }
    try {
      const response = await fetch(healthUrl);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.equal(ready, true, `isolated test API server did not start: ${serverOutput}`);

  database = new Database(databasePath);
  database.exec(LEGACY_TEST_SCHEMA);
  const firstUser = await register('first@example.test');
  userId = firstUser.userId;
  cookie = firstUser.cookie;
  csrfToken = firstUser.csrfToken;
  caseId = 'CASE-PERSISTENCE-TEST';
  database.prepare(`
    INSERT INTO recovery_cases (
      case_id, user_id, disaster_type, province, city_municipality, barangay,
      severity_level
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(caseId, userId, 'Typhoon', 'Leyte', 'Tacloban', 'Barangay 1', 'Moderate');
});

after(async () => {
  database?.close();
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
    await once(serverProcess, 'exit');
  }
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});

test('unverified Firebase emails are blocked from protected APIs until verified', async () => {
  const email = 'unverified-gate@example.test';
  const unverifiedToken = firebaseTestToken(email, { uid: 'gate-user', verified: false });
  const headers = { Authorization: `Bearer ${unverifiedToken}` };

  const blocked = await nativeFetch(`${baseUrl}/api/applications`, { headers });
  const blockedBody = await blocked.json();
  assert.equal(blocked.status, 403);
  assert.equal(blockedBody.code, 'email_not_verified');

  const blockedCases = await nativeFetch(`${baseUrl}/api/assessments`, { headers });
  assert.equal(blockedCases.status, 403);

  // Profile endpoint still works so the app can show the verification screen.
  const profile = await nativeFetch(`${baseUrl}/api/auth/me`, { headers });
  assert.equal(profile.status, 200);

  const verifiedToken = firebaseTestToken(email, { uid: 'gate-user', verified: true });
  const allowed = await nativeFetch(`${baseUrl}/api/applications`, {
    headers: { Authorization: `Bearer ${verifiedToken}` }
  });
  assert.equal(allowed.status, 200);

  const guestToken = firebaseTestToken('', { uid: 'gate-guest', verified: false, anonymous: true });
  const guest = await nativeFetch(`${baseUrl}/api/applications`, {
    headers: { Authorization: `Bearer ${guestToken}` }
  });
  assert.notEqual(guest.status, 403);
});

test('DELETE /api/auth/me removes the account and its data', async () => {
  const email = 'delete-me@example.test';
  const token = firebaseTestToken(email, { uid: 'delete-me-uid' });
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  await nativeFetch(`${baseUrl}/api/auth/me`, { headers });
  assert.ok(database.prepare('SELECT 1 FROM users WHERE firebase_uid = ?').get('delete-me-uid'));

  const response = await nativeFetch(`${baseUrl}/api/auth/me`, { method: 'DELETE', headers });
  assert.equal(response.status, 200);
  assert.equal(database.prepare('SELECT 1 FROM users WHERE firebase_uid = ?').get('delete-me-uid'), undefined);

  const unauthenticated = await nativeFetch(`${baseUrl}/api/auth/me`, { method: 'DELETE' });
  assert.equal(unauthenticated.status, 401);
});

test('Firebase ID tokens authenticate API requests and only verified emails link legacy accounts', async () => {
  const email = 'legacy-firebase-link@example.test';
  const legacyUserId = 'USR-LEGACY-FIREBASE-LINK';
  database.prepare(`
    INSERT INTO users (user_id, full_name, email, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(legacyUserId, 'Legacy Resident', email, 'legacy-password-hash');

  const unverifiedToken = firebaseTestToken(email, { uid: 'firebase-unverified-link', verified: false });
  const unverified = await nativeFetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${unverifiedToken}` }
  });
  assert.equal(unverified.status, 403);
  assert.equal(
    database.prepare('SELECT firebase_uid FROM users WHERE user_id = ?').get(legacyUserId).firebase_uid,
    null
  );

  const verifiedToken = firebaseTestToken(email, { uid: 'firebase-verified-link' });
  const linked = await nativeFetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${verifiedToken}` }
  });
  const linkedResult = await linked.json();
  assert.equal(linked.status, 200);
  assert.equal(linkedResult.data.id, legacyUserId);
  assert.equal(
    database.prepare('SELECT firebase_uid FROM users WHERE user_id = ?').get(legacyUserId).firebase_uid,
    'firebase-verified-link'
  );

  const cookieOnly = await nativeFetch(`${baseUrl}/api/applications`, {
    headers: { Cookie: 'tulong_bayan_session=legacy-session' }
  });
  assert.equal(cookieOnly.status, 401);
});

test('account profile saves and returns the valid ID type', async () => {
  const token = firebaseTestToken('valid-id-type@example.test');
  const response = await nativeFetch(`${baseUrl}/api/auth/me`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      firstName: 'Valid',
      lastName: 'Resident',
      mobile: '',
      validIdType: 'Senior Citizen ID'
    })
  });
  const updated = await response.json();
  assert.equal(response.status, 200);
  assert.equal(updated.data.validIdType, 'Senior Citizen ID');

  const profileResponse = await nativeFetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const profile = await profileResponse.json();
  assert.equal(profileResponse.status, 200);
  assert.equal(profile.data.validIdType, 'Senior Citizen ID');
});

test('anonymous Firebase cases transfer to the permanent account after sign-in', async () => {
  const anonymousToken = firebaseTestToken('', {
    uid: 'anonymous-case-transfer',
    anonymous: true
  });
  const form = new FormData();
  form.append('disasterType', 'Typhoon');
  form.append('damageDescription', 'Synthetic guest case.');
  form.append('applicantName', 'Guest Resident');
  form.append('province', 'Synthetic Province');
  form.append('cityMunicipality', 'Test City');
  form.append('barangay', 'Test Barangay');
  const createResponse = await nativeFetch(`${baseUrl}/api/assessments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${anonymousToken}` },
    body: form
  });
  const created = await createResponse.json();
  assert.equal(createResponse.status, 200);

  const permanentToken = firebaseTestToken('guest-transfer@example.test', {
    uid: 'permanent-case-owner'
  });
  const transferResponse = await nativeFetch(`${baseUrl}/api/assessments/transfer-anonymous`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${permanentToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ anonymousIdToken: anonymousToken })
  });
  assert.equal(transferResponse.status, 200);

  const listResponse = await nativeFetch(`${baseUrl}/api/assessments`, {
    headers: { Authorization: `Bearer ${permanentToken}` }
  });
  const listed = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.ok(listed.data.some((recoveryCase) => recoveryCase.case_id === created.assessmentId));
});

test('authenticated assessments retain the signed-in owner and matcher explanations', async () => {
  const form = new FormData();
  form.append('disasterType', 'Typhoon');
  form.append('damageDescription', 'Synthetic test roof damage.');
  form.append('applicantName', 'Synthetic E2E Resident');
  form.append('province', 'Synthetic Province');
  form.append('cityMunicipality', 'Test City');
  form.append('barangay', 'Test Barangay');
  const response = await fetch(`${baseUrl}/api/assessments`, {
    method: 'POST',
    headers: { Cookie: cookie, 'X-CSRF-Token': csrfToken },
    body: form
  });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.match(result.data.damage_summary, /^Synthetic test-only assessment:/);
  assert.ok(result.data.eligibility_results.length > 0);
  assert.ok(result.data.eligibility_results.every((program) => (
    Array.isArray(program.reasons)
    && Array.isArray(program.missing_information)
    && Array.isArray(program.restrictions)
  )));

  const savedCase = database.prepare(`
    SELECT user_id FROM recovery_cases WHERE case_id = ?
  `).get(result.data.case_id);
  assert.equal(savedCase.user_id, userId);

  const ownedCases = await api('/api/assessments');
  assert.equal(ownedCases.response.status, 200);
  assert.ok(ownedCases.result.data.some((item) => item.case_id === result.data.case_id));

  const savedLosses = database.prepare(`
    SELECT item_category, description FROM loss_records WHERE case_id = ?
  `).all(result.data.case_id);
  assert.deepEqual(savedLosses, [{
    item_category: 'structural_roofing',
    description: 'Synthetic test roof damage.'
  }]);
});

test('AI assessment photos are analyzed temporarily without Firebase Storage', async () => {
  const form = new FormData();
  form.append('disasterType', 'Typhoon');
  form.append('damageDescription', 'Synthetic test roof damage.');
  form.append('damageImage', new Blob(['temporary image bytes'], { type: 'image/png' }), 'roof.png');
  const response = await fetch(`${baseUrl}/api/assessments`, {
    method: 'POST',
    headers: { Cookie: cookie, 'X-CSRF-Token': csrfToken },
    body: form
  });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.match(result.data.damage_summary, /temporary image received/);
  assert.equal(result.data.image_available, false);

  const imageResponse = await fetch(`${baseUrl}/api/assessments/${result.data.case_id}/image`, {
    headers: { Cookie: cookie, 'X-CSRF-Token': csrfToken }
  });
  assert.equal(imageResponse.status, 404);
});

test('authenticated applications persist, update in place, retain case data, and enforce ownership', async () => {
  const listedCases = await api('/api/assessments');
  assert.equal(listedCases.response.status, 200);
  assert.ok(listedCases.result.data.some((recoveryCase) => recoveryCase.case_id === caseId));

  const payload = {
    case_id: caseId,
    applicant_name: 'Test Resident',
    applicant_age: '',
    birth_date: '1990-04-03',
    sex: 'Female',
    civil_status: 'Single',
    contact_number: '09123456789',
    valid_id_type: 'PhilSys',
    valid_id_number: 'TEST-ID-1',
    occupation: 'Farmer',
    beneficiary_category: 'Farmer',
    representative_name: '',
    representative_relationship: '',
    representative_contact: '',
    barangay_certificate_reference: '',
    spouse_name: 'N/A',
    children_count: '0',
    province: 'Leyte',
    city_municipality: 'Tacloban',
    barangay: 'Barangay 1',
    purok_street: 'Main Road',
    household_members_count: 1,
    household_members_detail: [],
    disaster_type: 'Typhoon',
    incident_date: '2026-10-01',
    damage_level: 'Moderate',
    damage_summary: 'Roof damage',
    applied_subsidies: ['Emergency Cash Transfer (ECT)'],
    estimated_damage_php: 25000,
    requested_amount_php: 0,
    declared_needs: 'Shelter materials',
    rsbsa_number: 'RSBSA-TEST',
    agricultural_activity: 'Rice farming',
    farm_fishery_location: 'Tacloban',
    land_tenure: 'Owner',
    pcic_policy_number: '',
    sworn_attestation: true,
    status: 'DRAFT'
  };

  const created = await api('/api/applications', { method: 'POST', body: payload });
  assert.equal(created.response.status, 201);
  applicationId = created.result.data.id;
  assert.equal(created.result.data.case_id, caseId);
  assert.equal(created.result.data.birth_date, '1990-04-03');

  const listed = await api('/api/applications');
  assert.equal(listed.response.status, 200);
  assert.equal(listed.result.data.length, 1);
  assert.equal(listed.result.data[0].id, applicationId);
  assert.deepEqual(listed.result.data[0].applied_subsidies, ['Emergency Cash Transfer (ECT)']);

  const updated = await api(`/api/applications/${applicationId}`, {
    method: 'PUT',
    body: {
      ...payload,
      case_id: undefined,
      assessment_id: undefined,
      damage_summary: 'Updated roof damage'
    }
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.result.data.id, applicationId);
  assert.equal(updated.result.data.case_id, caseId);
  assert.equal(updated.result.data.damage_summary, 'Updated roof damage');

  const afterUpdate = await api('/api/applications');
  assert.equal(afterUpdate.result.data.length, 1);
  assert.equal(afterUpdate.result.data[0].id, applicationId);

  database.prepare(`
    UPDATE applications SET applied_subsidies = ? WHERE application_id = ?
  `).run(JSON.stringify(['retired-seed-program-id']), applicationId);
  const historicalSelection = await api(`/api/applications/${applicationId}`);
  const preserveArchivedSelection = await api(`/api/applications/${applicationId}`, {
    method: 'PUT',
    body: {
      ...historicalSelection.result.data,
      applied_subsidies: ['retired-seed-program-id']
    }
  });
  assert.equal(preserveArchivedSelection.response.status, 200);
  assert.deepEqual(preserveArchivedSelection.result.data.applied_subsidies, ['retired-seed-program-id']);
  const rejectNewArchivedSelection = await api(`/api/applications/${applicationId}`, {
    method: 'PUT',
    body: {
      ...preserveArchivedSelection.result.data,
      applied_subsidies: ['retired-seed-program-id', 'unknown-new-program-id']
    }
  });
  assert.equal(rejectNewArchivedSelection.response.status, 400);
  const restoreCurrentSelection = await api(`/api/applications/${applicationId}`, {
    method: 'PUT',
    body: {
      ...preserveArchivedSelection.result.data,
      applied_subsidies: payload.applied_subsidies
    }
  });
  assert.equal(restoreCurrentSelection.response.status, 200);

  const firstUserAgain = await register('first@example.test');
  cookie = firstUserAgain.cookie;
  csrfToken = firstUserAgain.csrfToken;
  const afterRelogin = await api('/api/applications');
  assert.equal(afterRelogin.result.data.length, 1);
  assert.equal(afterRelogin.result.data[0].id, applicationId);

  secondUserSession = await register('second@example.test');
  const unauthorizedRead = await fetch(`${baseUrl}/api/applications/${applicationId}`, {
    headers: { Cookie: secondUserSession.cookie }
  });
  assert.equal(unauthorizedRead.status, 404);
  const unauthorizedUpdate = await fetch(`${baseUrl}/api/applications/${applicationId}`, {
    method: 'PUT',
    headers: {
      Cookie: secondUserSession.cookie,
      'X-CSRF-Token': secondUserSession.csrfToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ...payload, damage_summary: 'Unauthorized change' })
  });
  assert.equal(unauthorizedUpdate.status, 404);

  const otherUserList = await fetch(`${baseUrl}/api/applications`, {
    headers: { Cookie: secondUserSession.cookie }
  });
  assert.deepEqual((await otherUserList.json()).data, []);
});

test('application saves require an explicit attestation and use only canonical recovery case IDs', async () => {
  const basePayload = {
    applicant_name: 'Unlinked Test Resident',
    province: 'Leyte',
    city_municipality: 'Tacloban',
    barangay: 'Barangay 3',
    applied_subsidies: ['Emergency Cash Transfer (ECT)'],
    status: 'DRAFT'
  };
  const missingAttestation = await api('/api/applications', {
    method: 'POST',
    body: { ...basePayload, case_id: null }
  });
  assert.equal(missingAttestation.response.status, 400);
  assert.match(missingAttestation.result.error, /explicitly confirmed/);

  const uncheckedAttestation = await api('/api/applications', {
    method: 'POST',
    body: { ...basePayload, case_id: null, sworn_attestation: false }
  });
  assert.equal(uncheckedAttestation.response.status, 400);

  const ambiguousAssessmentId = await api('/api/applications', {
    method: 'POST',
    body: {
      ...basePayload,
      assessment_id: 'APP-NOT-A-CASE',
      sworn_attestation: true
    }
  });
  assert.equal(ambiguousAssessmentId.response.status, 400);

  const applicationIdAsCase = await api('/api/applications', {
    method: 'POST',
    body: {
      ...basePayload,
      case_id: 'APP-NOT-A-CASE',
      sworn_attestation: true
    }
  });
  assert.equal(applicationIdAsCase.response.status, 400);
  assert.match(applicationIdAsCase.result.error, /not an application/);

  const unlinkedApplication = await api('/api/applications', {
    method: 'POST',
    body: {
      ...basePayload,
      case_id: null,
      sworn_attestation: true
    }
  });
  assert.equal(unlinkedApplication.response.status, 201);
  assert.equal(unlinkedApplication.result.data.case_id, null);
  const deleted = await api(`/api/applications/${unlinkedApplication.result.data.id}`, {
    method: 'DELETE'
  });
  assert.equal(deleted.response.status, 200);
});

test('mismatched application and case ownership does not expose either record across accounts', async () => {
  const otherCaseId = 'CASE-OWNERSHIP-MISMATCH';
  const mismatchedApplicationId = 'APP-OWNERSHIP-MISMATCH';
  database.prepare(`
    INSERT INTO recovery_cases (
      case_id, user_id, disaster_type, province, city_municipality, barangay,
      severity_level
    ) VALUES (?, ?, 'Flood', 'Leyte', 'Tacloban', 'Barangay 2', 'Low')
  `).run(otherCaseId, secondUserSession.userId);
  database.prepare(`
    INSERT INTO applications (
      application_id, case_id, user_id, reference_number, applicant_name,
      province, city_municipality, barangay, disaster_type, damage_level,
      damage_summary, applied_subsidies
    ) VALUES (?, ?, ?, ?, 'Test Resident', 'Leyte', 'Tacloban', 'Barangay 2',
      'Flood', 'Low', 'Test mismatch', '[]')
  `).run(mismatchedApplicationId, otherCaseId, userId, 'REF-OWNERSHIP-MISMATCH');

  try {
    const applicationOwnerRead = await api(`/api/applications/${mismatchedApplicationId}`);
    assert.equal(applicationOwnerRead.response.status, 200);
    assert.equal(applicationOwnerRead.result.data.case_id, otherCaseId);

    const foreignCaseAttempt = await fetch(`${baseUrl}/api/assessments/${otherCaseId}`, {
      headers: { Cookie: cookie }
    });
    assert.equal(foreignCaseAttempt.status, 404);
    const foreignCaseList = await fetch(`${baseUrl}/api/assessments`, {
      headers: { Cookie: cookie }
    });
    const foreignCaseListResult = await foreignCaseList.json();
    assert.ok(foreignCaseListResult.data.every((item) => item.case_id !== otherCaseId));

    const foreignApplicationAttempt = await fetch(
      `${baseUrl}/api/applications/${mismatchedApplicationId}`,
      { headers: { Cookie: secondUserSession.cookie } }
    );
    assert.equal(foreignApplicationAttempt.status, 404);

    const caseOwnerRead = await fetch(`${baseUrl}/api/assessments/${otherCaseId}`, {
      headers: { Cookie: secondUserSession.cookie }
    });
    assert.equal(caseOwnerRead.status, 200);

  } finally {
    database.prepare('DELETE FROM applications WHERE application_id = ?').run(mismatchedApplicationId);
    database.prepare('DELETE FROM recovery_cases WHERE case_id = ?').run(otherCaseId);
  }
});

test('tracker keeps program statuses independent, records history, and manages owned reminders', async () => {
  const created = await api('/api/tracker', {
    method: 'POST',
    body: {
      case_id: caseId,
      application_id: applicationId,
      program_name: 'Emergency Cash Transfer (ECT)',
      reference_number: 'USER-REF-01',
      notes: 'Prepared documents'
    }
  });
  assert.equal(created.response.status, 201);
  trackedId = created.result.data.tracked_application_id;
  assert.equal(created.result.data.status, 'PREPARED');
  assert.equal(created.result.data.agency_source, 'Department of Social Welfare and Development (DSWD)');
  assert.equal(created.result.data.history.length, 1);

  const secondApplication = await api('/api/applications', {
    method: 'POST',
    body: {
      applicant_name: 'Test Resident',
      province: 'Leyte',
      city_municipality: 'Tacloban',
      barangay: 'Barangay 1',
      case_id: caseId,
      applied_subsidies: ['Emergency Shelter Assistance (ESA)'],
      sworn_attestation: true,
      status: 'DRAFT'
    }
  });
  assert.equal(secondApplication.response.status, 201);
  secondApplicationId = secondApplication.result.data.id;
  const secondTracked = await api('/api/tracker', {
    method: 'POST',
    body: {
      case_id: caseId,
      application_id: secondApplicationId,
      program_name: 'Emergency Shelter Assistance (ESA)'
    }
  });
  assert.equal(secondTracked.response.status, 201);
  secondTrackedId = secondTracked.result.data.tracked_application_id;

  const submitted = await api(`/api/tracker/${trackedId}/status`, {
    method: 'PATCH',
    body: {
      status: 'SUBMITTED',
      submitted_on: '2026-10-04',
      note: 'Documents handed to the office'
    }
  });
  assert.equal(submitted.response.status, 200);
  assert.equal(submitted.result.data.submitted_on, '2026-10-04');
  assert.equal(submitted.result.data.history.length, 2);

  const followUp = await api(`/api/tracker/${trackedId}/status`, {
    method: 'PATCH',
    body: { status: 'FOLLOW_UP_NEEDED' }
  });
  const decision = await api(`/api/tracker/${trackedId}/status`, {
    method: 'PATCH',
    body: { status: 'DECISION_RECEIVED' }
  });
  assert.equal(followUp.result.data.history.length, 3);
  assert.equal(decision.result.data.history.length, 4);
  assert.equal(decision.result.data.history[3].previous_status, 'FOLLOW_UP_NEEDED');
  assert.equal(decision.result.data.submitted_on, '2026-10-04');

  const invalidDate = await api(`/api/tracker/${trackedId}/reminders`, {
    method: 'POST',
    body: { reminder_date: '2026-02-31' }
  });
  assert.equal(invalidDate.response.status, 400);
  const reminder = await api(`/api/tracker/${trackedId}/reminders`, {
    method: 'POST',
    body: { reminder_date: '2026-11-20', note: 'Call the office' }
  });
  assert.equal(reminder.response.status, 201);
  reminderId = reminder.result.data.reminder_id;
  const editedReminder = await api(`/api/tracker/reminders/${reminderId}`, {
    method: 'PATCH',
    body: { reminder_date: '2026-11-22', note: 'Follow up by phone' }
  });
  assert.equal(editedReminder.result.data.reminder_date, '2026-11-22');
  assert.equal(editedReminder.result.data.note, 'Follow up by phone');
  const completedReminder = await api(`/api/tracker/reminders/${reminderId}`, {
    method: 'PATCH',
    body: { action: 'COMPLETE' }
  });
  assert.equal(completedReminder.result.data.state, 'COMPLETED');

  const list = await api('/api/tracker');
  assert.equal(list.result.data.length, 2);
  assert.equal(list.result.data.find((item) => item.tracked_application_id === secondTrackedId).status, 'PREPARED');
  const submittedFilter = await api('/api/tracker?status=SUBMITTED');
  assert.equal(submittedFilter.result.data.length, 0);

  const unauthorized = await fetch(`${baseUrl}/api/tracker/${trackedId}/status`, {
    method: 'PATCH',
    headers: {
      Cookie: secondUserSession.cookie,
      'X-CSRF-Token': secondUserSession.csrfToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ status: 'PREPARED' })
  });
  assert.equal(unauthorized.status, 404);
  const unauthorizedReminder = await fetch(`${baseUrl}/api/tracker/reminders/${reminderId}`, {
    method: 'PATCH',
    headers: {
      Cookie: secondUserSession.cookie,
      'X-CSRF-Token': secondUserSession.csrfToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ action: 'DISMISS' })
  });
  assert.equal(unauthorizedReminder.status, 404);
});

test('aid ledger separates cash and in-kind totals and enforces validation and ownership', async () => {
  const emptyLedger = await api(`/api/aid?case_id=${caseId}`);
  assert.equal(emptyLedger.result.data.length, 0);
  assert.equal(emptyLedger.result.summary.cash_total_php, 0);
  assert.equal(emptyLedger.result.summary.in_kind_entries, 0);

  const cash = await api('/api/aid', {
    method: 'POST',
    body: {
      case_id: caseId,
      aid_type: 'CASH',
      assistance_description: 'Cash aid',
      amount_php: 15000,
      source: 'Local relief office',
      received_on: '2026-10-10',
      notes: 'Received in person'
    }
  });
  assert.equal(cash.response.status, 201);
  cashAidId = cash.result.data.aid_id;
  assert.equal(cash.result.data.amount_php, 15000);

  const inKind = await api('/api/aid', {
    method: 'POST',
    body: {
      case_id: caseId,
      aid_type: 'IN_KIND',
      assistance_description: 'Food packs',
      quantity: '3 packs',
      estimated_value_php: '',
      source: 'Community group',
      received_on: '2026-10-12'
    }
  });
  assert.equal(inKind.response.status, 201);
  inKindAidId = inKind.result.data.aid_id;
  assert.equal(inKind.result.data.estimated_value_php, null);

  const valuedInKind = await api('/api/aid', {
    method: 'POST',
    body: {
      case_id: caseId,
      aid_type: 'IN_KIND',
      assistance_description: 'Water containers',
      quantity: '2 containers',
      estimated_value_php: 2000,
      source: 'Barangay council',
      received_on: '2026-10-14'
    }
  });
  assert.equal(valuedInKind.response.status, 201);
  const summary = await api(`/api/aid?case_id=${caseId}`);
  assert.equal(summary.result.summary.cash_total_php, 15000);
  assert.equal(summary.result.summary.in_kind_entries, 2);
  assert.equal(summary.result.summary.in_kind_estimated_value_php, 2000);
  assert.equal(summary.result.summary.valued_in_kind_entries, 1);

  const updatedInKind = await api(`/api/aid/${inKindAidId}`, {
    method: 'PUT',
    body: {
      case_id: caseId,
      aid_type: 'IN_KIND',
      assistance_description: 'Food packs',
      quantity: '4 packs',
      estimated_value_php: '',
      source: 'Community group',
      received_on: '2026-10-12'
    }
  });
  assert.equal(updatedInKind.response.status, 200);
  assert.equal(updatedInKind.result.data.quantity, '4 packs');

  const invalidCash = await api('/api/aid', {
    method: 'POST',
    body: {
      case_id: caseId,
      aid_type: 'CASH',
      amount_php: 0,
      source: 'Invalid source',
      received_on: '2026-10-10'
    }
  });
  assert.equal(invalidCash.response.status, 400);

  const unauthorizedDelete = await fetch(`${baseUrl}/api/aid/${cashAidId}`, {
    method: 'DELETE',
    headers: {
      Cookie: secondUserSession.cookie,
      'X-CSRF-Token': secondUserSession.csrfToken
    }
  });
  assert.equal(unauthorizedDelete.status, 404);

  const deletedCash = await api(`/api/aid/${cashAidId}`, { method: 'DELETE' });
  assert.equal(deletedCash.response.status, 200);
  const afterCashDelete = await api(`/api/aid?case_id=${caseId}`);
  assert.equal(afterCashDelete.result.summary.cash_total_php, 0);
  assert.equal(afterCashDelete.result.summary.in_kind_entries, 2);
});

test('account application writes reject requests without a valid authenticated session', async () => {
  const response = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ applicant_name: 'Guest' })
  });
  assert.equal(response.status, 401);
});

test('application deletion removes only the owned record', async () => {
  const deleted = await api(`/api/applications/${applicationId}`, { method: 'DELETE' });
  assert.equal(deleted.response.status, 200);
  const listed = await api('/api/applications');
  assert.equal(listed.result.data.length, 1);
  assert.ok(listed.result.data.some((item) => item.id === secondApplicationId));
  const secondDeleted = await api(`/api/applications/${secondApplicationId}`, { method: 'DELETE' });
  assert.equal(secondDeleted.response.status, 200);
  const afterAllDeletes = await api('/api/applications');
  assert.equal(afterAllDeletes.result.data.length, 0);
});

test('every application must be for an aid program', async () => {
  const base = {
    applicant_name: 'Program Test Resident',
    province: 'Leyte',
    city_municipality: 'Tacloban',
    barangay: 'Barangay 1',
    sworn_attestation: true,
    status: 'DRAFT'
  };

  const noProgram = await api('/api/applications', {
    method: 'POST',
    body: { ...base, applied_subsidies: [] }
  });
  assert.equal(noProgram.response.status, 400);
  assert.match(noProgram.result.error, /aid program/);

  const omitted = await api('/api/applications', { method: 'POST', body: base });
  assert.equal(omitted.response.status, 400);

  const created = await api('/api/applications', {
    method: 'POST',
    body: { ...base, applied_subsidies: ['Emergency Cash Transfer (ECT)'] }
  });
  assert.equal(created.response.status, 201);

  const clearedProgram = await api(`/api/applications/${created.result.data.id}`, {
    method: 'PUT',
    body: { ...base, applied_subsidies: [] }
  });
  assert.equal(clearedProgram.response.status, 400);

  const deleted = await api(`/api/applications/${created.result.data.id}`, { method: 'DELETE' });
  assert.equal(deleted.response.status, 200);
});

test('saved applications can be renamed, cleared, and only by their owner', async () => {
  const created = await api('/api/applications', {
    method: 'POST',
    body: {
      applicant_name: 'Rename Test Resident',
      province: 'Leyte',
      city_municipality: 'Tacloban',
      barangay: 'Barangay 1',
      applied_subsidies: ['Emergency Cash Transfer (ECT)'],
      sworn_attestation: true,
      status: 'DRAFT'
    }
  });
  assert.equal(created.response.status, 201);
  const id = created.result.data.id;
  const referenceNumber = created.result.data.reference_number;
  assert.equal(created.result.data.application_name, null);

  const renamed = await api(`/api/applications/${id}/name`, {
    method: 'PATCH',
    body: { name: '  Roof repair - ECT  ' }
  });
  assert.equal(renamed.response.status, 200);
  assert.equal(renamed.result.data.application_name, 'Roof repair - ECT');
  assert.equal(renamed.result.data.reference_number, referenceNumber);

  // Editing the application content keeps the name.
  const edited = await api(`/api/applications/${id}`, {
    method: 'PUT',
    body: { damage_summary: 'Updated summary', sworn_attestation: true }
  });
  assert.equal(edited.response.status, 200);
  assert.equal(edited.result.data.application_name, 'Roof repair - ECT');

  const tooLong = await api(`/api/applications/${id}/name`, {
    method: 'PATCH',
    body: { name: 'x'.repeat(81) }
  });
  assert.equal(tooLong.response.status, 400);

  const notText = await api(`/api/applications/${id}/name`, {
    method: 'PATCH',
    body: { name: 42 }
  });
  assert.equal(notText.response.status, 400);

  const otherUser = await register('rename-other@example.test');
  const foreign = await fetch(`${baseUrl}/api/applications/${id}/name`, {
    method: 'PATCH',
    headers: {
      Cookie: otherUser.cookie,
      'X-CSRF-Token': otherUser.csrfToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ name: 'Not mine' })
  });
  assert.equal(foreign.status, 404);

  const cleared = await api(`/api/applications/${id}/name`, {
    method: 'PATCH',
    body: { name: '   ' }
  });
  assert.equal(cleared.response.status, 200);
  assert.equal(cleared.result.data.application_name, null);

  await api(`/api/applications/${id}`, { method: 'DELETE' });
});

test('recovery cases report their impact and are deleted only by their owner', async () => {
  const deletableCaseId = 'CASE-DELETE-TEST';
  database.prepare(`
    INSERT INTO recovery_cases (
      case_id, user_id, disaster_type, province, city_municipality, barangay, severity_level
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(deletableCaseId, userId, 'Flood', 'Leyte', 'Tacloban', 'Barangay 9', 'Low');
  database.prepare(`
    INSERT INTO loss_records (
      loss_record_id, case_id, item_name, item_category, condition, loss_type
    ) VALUES ('LOSS-DELETE-TEST', ?, 'Roof', 'structural', 'Low', 'structural')
  `).run(deletableCaseId);
  database.prepare(`
    INSERT INTO recovery_plans (plan_id, case_id, category, priority_level)
    VALUES ('PLAN-DELETE-TEST', ?, 'structural', 'Low')
  `).run(deletableCaseId);
  const aid = await api('/api/aid', {
    method: 'POST',
    body: {
      case_id: deletableCaseId,
      aid_type: 'CASH',
      amount_php: 500,
      source: 'Barangay',
      received_on: '2026-10-05'
    }
  });
  assert.equal(aid.response.status, 201);
  const linked = await api('/api/applications', {
    method: 'POST',
    body: {
      case_id: deletableCaseId,
      applicant_name: 'Delete Test Resident',
      province: 'Leyte',
      city_municipality: 'Tacloban',
      barangay: 'Barangay 9',
      applied_subsidies: ['Emergency Cash Transfer (ECT)'],
      sworn_attestation: true,
      status: 'DRAFT'
    }
  });
  assert.equal(linked.response.status, 201);

  const impact = await api(`/api/assessments/${deletableCaseId}/delete-impact`);
  assert.equal(impact.response.status, 200);
  assert.equal(impact.result.data.loss_records, 1);
  assert.equal(impact.result.data.recovery_plans, 1);
  assert.equal(impact.result.data.aid_records, 1);
  assert.equal(impact.result.data.linked_applications, 1);

  const stranger = await register('case-delete-other@example.test');
  const foreignDelete = await fetch(`${baseUrl}/api/assessments/${deletableCaseId}`, {
    method: 'DELETE',
    headers: { Cookie: stranger.cookie, 'X-CSRF-Token': stranger.csrfToken }
  });
  assert.equal(foreignDelete.status, 404);

  const missingToken = await api(`/api/assessments/${deletableCaseId}`, {
    method: 'DELETE',
    session: false
  });
  assert.equal(missingToken.response.status, 401);

  const deleted = await api(`/api/assessments/${deletableCaseId}`, { method: 'DELETE' });
  assert.equal(deleted.response.status, 200);

  assert.equal(
    database.prepare('SELECT COUNT(*) AS total FROM recovery_cases WHERE case_id = ?')
      .get(deletableCaseId).total,
    0
  );
  assert.equal(
    database.prepare('SELECT COUNT(*) AS total FROM loss_records WHERE case_id = ?')
      .get(deletableCaseId).total,
    0
  );
  assert.equal(
    database.prepare('SELECT COUNT(*) AS total FROM aid_ledger WHERE case_id = ?')
      .get(deletableCaseId).total,
    0
  );

  // The application is kept, just no longer linked to the deleted case.
  const kept = await api(`/api/applications/${linked.result.data.id}`);
  assert.equal(kept.response.status, 200);
  assert.equal(kept.result.data.case_id, null);

  const again = await api(`/api/assessments/${deletableCaseId}`, { method: 'DELETE' });
  assert.equal(again.response.status, 404);

  await api(`/api/applications/${linked.result.data.id}`, { method: 'DELETE' });
});

test('a numeric children_count from a saved profile is accepted', async () => {
  const created = await api('/api/applications', {
    method: 'POST',
    body: {
      applicant_name: 'Children Count Resident',
      province: 'Leyte',
      city_municipality: 'Tacloban',
      barangay: 'Barangay 1',
      children_count: 0,
      applied_subsidies: ['Emergency Cash Transfer (ECT)'],
      sworn_attestation: true,
      status: 'DRAFT'
    }
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.result));
  assert.equal(created.result.data.children_count, '0');
  await api(`/api/applications/${created.result.data.id}`, { method: 'DELETE' });
});

import { createHash } from 'node:crypto';
import { getFirebaseAdminApp } from './firebaseAdmin.js';

const collectionName = 'recoveryCases';
const testCases = new Map();
let firestoreCollection;
let firestoreDatabase;

export async function getFirestoreDatabase() {
  if (process.env.NODE_ENV === 'test') return null;
  if (firestoreDatabase) return firestoreDatabase;

  const { getFirestore } = await import('firebase-admin/firestore');
  firestoreDatabase = getFirestore(getFirebaseAdminApp());
  return firestoreDatabase;
}

async function getCollection() {
  if (process.env.NODE_ENV === 'test') return null;
  if (firestoreCollection) return firestoreCollection;
  firestoreCollection = (await getFirestoreDatabase()).collection(collectionName);
  return firestoreCollection;
}

function parseArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function migrateLegacyRecoveryCases(db) {
  const firestore = await getFirestoreDatabase();
  if (!firestore) throw new Error('Firestore migration cannot run in test mode.');

  const sourceDatabase = process.env.DISASTER_RELIEF_DB_PATH || db.name || 'default';
  const sourceHash = createHash('sha256').update(sourceDatabase).digest('hex').slice(0, 24);
  const migrationRef = firestore.collection('_migrations').doc(`recoveryCasesV1-${sourceHash}`);
  if ((await migrationRef.get()).exists) return { migrated: false, count: 0 };

  const owners = new Map(db.prepare('SELECT user_id, firebase_uid FROM users').all()
    .map((user) => [user.user_id, user.firebase_uid]));
  const cases = db.prepare('SELECT * FROM recovery_cases').all();
  let batch = firestore.batch();
  let operations = 0;

  for (const row of cases) {
    const lossRecords = db.prepare(`
      SELECT * FROM loss_records WHERE case_id = ? ORDER BY created_at ASC
    `).all(row.case_id);
    const recoveryPlans = db.prepare(`
      SELECT * FROM recovery_plans WHERE case_id = ? ORDER BY created_at ASC
    `).all(row.case_id);
    const { user_id, ...fields } = row;
    batch.set(firestore.collection(collectionName).doc(row.case_id), {
      ...fields,
      owner_uid: owners.get(user_id) || null,
      legacy_user_id: owners.get(user_id) ? null : user_id || null,
      damage_categories: parseArray(row.damage_categories),
      recommended_subsidies: parseArray(row.recommended_subsidies),
      eligibility_results: parseArray(row.eligibility_results),
      safety_precautions: parseArray(row.safety_precautions),
      suggested_actions: parseArray(row.suggested_actions),
      loss_records: lossRecords,
      recovery_plans: recoveryPlans
    });
    operations += 1;
    if (operations === 450) {
      await batch.commit();
      batch = firestore.batch();
      operations = 0;
    }
  }

  batch.set(migrationRef, {
    completed_at: new Date().toISOString(),
    case_count: cases.length
  });
  await batch.commit();
  return {
    migrated: true,
    count: cases.length,
    casesWithoutLinkedFirebaseAccount: cases.filter((row) => row.user_id && !owners.get(row.user_id)).length,
    unownedCases: cases.filter((row) => !row.user_id).length
  };
}

export async function saveRecoveryCase(record) {
  if (process.env.NODE_ENV === 'test') {
    testCases.set(record.case_id, structuredClone(record));
    return;
  }
  const collection = await getCollection();
  await collection.doc(record.case_id).set(record);
}

export async function getRecoveryCase(caseId) {
  if (process.env.NODE_ENV === 'test') {
    const record = testCases.get(caseId);
    return record ? structuredClone(record) : null;
  }
  const collection = await getCollection();
  const snapshot = await collection.doc(caseId).get();
  return snapshot.exists ? { ...snapshot.data(), case_id: snapshot.id } : null;
}

export async function listRecoveryCases(ownerUid) {
  if (process.env.NODE_ENV === 'test') {
    return [...testCases.values()]
      .filter((record) => record.owner_uid === ownerUid)
      .map((record) => structuredClone(record));
  }
  const collection = await getCollection();
  const snapshot = await collection.where('owner_uid', '==', ownerUid).get();
  return snapshot.docs.map((document) => ({ ...document.data(), case_id: document.id }));
}

export async function claimLegacyRecoveryCases(ownerUid, legacyUserId) {
  if (process.env.NODE_ENV === 'test') return;
  const collection = await getCollection();
  const snapshot = await collection.where('legacy_user_id', '==', legacyUserId).get();
  let batch = (await getFirestoreDatabase()).batch();
  let operations = 0;
  for (const document of snapshot.docs) {
    batch.update(document.ref, { owner_uid: ownerUid, legacy_user_id: null });
    operations += 1;
    if (operations === 450) {
      await batch.commit();
      batch = (await getFirestoreDatabase()).batch();
      operations = 0;
    }
  }
  if (operations) await batch.commit();
}

export async function transferRecoveryCases(sourceUid, destinationUid) {
  if (process.env.NODE_ENV === 'test') {
    for (const [caseId, record] of testCases) {
      if (record.owner_uid === sourceUid) {
        testCases.set(caseId, { ...record, owner_uid: destinationUid });
      }
    }
    return;
  }
  const collection = await getCollection();
  const snapshot = await collection.where('owner_uid', '==', sourceUid).get();
  let batch = (await getFirestoreDatabase()).batch();
  let operations = 0;
  for (const document of snapshot.docs) {
    batch.update(document.ref, { owner_uid: destinationUid });
    operations += 1;
    if (operations === 450) {
      await batch.commit();
      batch = (await getFirestoreDatabase()).batch();
      operations = 0;
    }
  }
  if (operations) await batch.commit();
}

export async function deleteRecoveryCase(caseId) {
  if (process.env.NODE_ENV === 'test') {
    testCases.delete(caseId);
    return;
  }
  const collection = await getCollection();
  await collection.doc(caseId).delete();
}

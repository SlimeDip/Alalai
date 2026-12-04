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

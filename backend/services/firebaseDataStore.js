import { deleteRecoveryCase, getFirestoreDatabase, listRecoveryCases } from './recoveryCaseStore.js';

const testCollections = new Map();
const transferableCollections = ['applications', 'aidLedger'];

function testCollection(name) {
  if (!testCollections.has(name)) testCollections.set(name, new Map());
  return testCollections.get(name);
}

async function collection(name) {
  const firestore = await getFirestoreDatabase();
  return firestore.collection(name);
}

export async function saveUserRecord(name, id, ownerUid, data) {
  const { _doc_id: _documentId, ...record } = data;
  if (process.env.NODE_ENV === 'test') {
    testCollection(name).set(id, structuredClone({ ...record, owner_uid: ownerUid }));
    return;
  }
  const target = await collection(name);
  await target.doc(id).set({ ...record, owner_uid: ownerUid });
}

export async function mergeUserRecord(name, id, ownerUid, data) {
  const { _doc_id: _documentId, ...record } = data;
  if (process.env.NODE_ENV === 'test') {
    const records = testCollection(name);
    records.set(id, {
      ...(records.get(id) || {}),
      ...structuredClone(record),
      owner_uid: ownerUid
    });
    return;
  }
  const target = await collection(name);
  await target.doc(id).set({ ...record, owner_uid: ownerUid }, { merge: true });
}

export async function ensureUserRecord(name, id, ownerUid, data) {
  if (process.env.NODE_ENV === 'test') {
    const records = testCollection(name);
    if (!records.has(id)) records.set(id, structuredClone({ ...data, owner_uid: ownerUid }));
    return { ...structuredClone(records.get(id)), _doc_id: id };
  }
  const target = await collection(name);
  const reference = target.doc(id);
  const firestore = await getFirestoreDatabase();
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (snapshot.exists) return { ...snapshot.data(), _doc_id: snapshot.id };
    const record = { ...data, owner_uid: ownerUid };
    transaction.create(reference, record);
    return { ...record, _doc_id: reference.id };
  });
}

export async function getUserRecord(name, id, ownerUid) {
  if (process.env.NODE_ENV === 'test') {
    const record = testCollection(name).get(id);
    return record?.owner_uid === ownerUid ? { ...structuredClone(record), _doc_id: id } : null;
  }
  const target = await collection(name);
  const snapshot = await target.doc(id).get();
  if (!snapshot.exists || snapshot.get('owner_uid') !== ownerUid) return null;
  return { ...snapshot.data(), _doc_id: snapshot.id };
}

export async function listUserRecords(name, ownerUid, { field = null, value = null } = {}) {
  if (process.env.NODE_ENV === 'test') {
    return [...testCollection(name).entries()]
      .filter(([, record]) => record.owner_uid === ownerUid
        && (field == null || record[field] === value))
      .map(([id, record]) => ({ ...structuredClone(record), _doc_id: id }));
  }
  const target = await collection(name);
  const snapshot = await target.where('owner_uid', '==', ownerUid).get();
  return snapshot.docs
    .map((document) => ({ ...document.data(), _doc_id: document.id }))
    .filter((record) => field == null || record[field] === value);
}

export async function deleteUserRecord(name, id, ownerUid) {
  const existing = await getUserRecord(name, id, ownerUid);
  if (!existing) return false;
  if (process.env.NODE_ENV === 'test') {
    testCollection(name).delete(id);
    return true;
  }
  const target = await collection(name);
  await target.doc(id).delete();
  return true;
}

export async function transferUserRecords(sourceUid, destinationUid, destinationUserId) {
  if (process.env.NODE_ENV === 'test') {
    const profiles = testCollection('userProfiles');
    const sourceProfile = profiles.get(sourceUid);
    if (sourceProfile) {
      if (!profiles.has(destinationUid)) {
        profiles.set(destinationUid, {
          ...sourceProfile,
          id: destinationUserId,
          owner_uid: destinationUid
        });
      }
      profiles.delete(sourceUid);
    }
    for (const name of transferableCollections) {
      for (const [id, record] of testCollection(name)) {
        if (record.owner_uid === sourceUid) {
          testCollection(name).set(id, { ...record, owner_uid: destinationUid });
        }
      }
    }
    return;
  }

  const firestore = await getFirestoreDatabase();
  const profiles = firestore.collection('userProfiles');
  const sourceProfile = await profiles.doc(sourceUid).get();
  if (sourceProfile.exists) {
    const destinationProfile = profiles.doc(destinationUid);
    if (!(await destinationProfile.get()).exists) {
      await destinationProfile.set({
        ...sourceProfile.data(),
        id: destinationUserId,
        owner_uid: destinationUid
      });
    }
    await sourceProfile.ref.delete();
  }
  for (const name of transferableCollections) {
    const target = firestore.collection(name);
    const snapshot = await target.where('owner_uid', '==', sourceUid).get();
    let batch = firestore.batch();
    let operations = 0;
    for (const document of snapshot.docs) {
      batch.update(document.ref, { owner_uid: destinationUid });
      operations += 1;
      if (operations === 450) {
        await batch.commit();
        batch = firestore.batch();
        operations = 0;
      }
    }
    if (operations) await batch.commit();
  }
}

export async function unlinkCaseUserRecords(caseId, ownerUid) {
  const aidRecords = await listUserRecords('aidLedger', ownerUid, {
    field: 'case_id',
    value: caseId
  });
  const applications = await listUserRecords('applications', ownerUid, {
    field: 'case_id',
    value: caseId
  });

  for (const record of aidRecords) {
    await deleteUserRecord('aidLedger', record._doc_id, ownerUid);
  }
  for (const record of applications) {
    const { _doc_id: documentId, ...data } = record;
    await saveUserRecord('applications', documentId, ownerUid, {
      ...data,
      case_id: null,
      updated_at: new Date().toISOString()
    });
  }
}

// Permanently removes every record owned by a Firebase uid (profile, applications, aid ledger, cases).
export async function deleteAllUserData(ownerUid) {
  for (const record of await listRecoveryCases(ownerUid)) {
    await deleteRecoveryCase(record.case_id);
  }
  if (process.env.NODE_ENV === 'test') {
    for (const name of ['userProfiles', ...transferableCollections]) {
      for (const [id, record] of testCollection(name)) {
        if (record.owner_uid === ownerUid) testCollection(name).delete(id);
      }
    }
    return;
  }
  const firestore = await getFirestoreDatabase();
  for (const name of ['userProfiles', ...transferableCollections]) {
    const snapshot = await firestore.collection(name).where('owner_uid', '==', ownerUid).get();
    let batch = firestore.batch();
    let operations = 0;
    for (const document of snapshot.docs) {
      batch.delete(document.ref);
      operations += 1;
      if (operations === 450) {
        await batch.commit();
        batch = firestore.batch();
        operations = 0;
      }
    }
    if (operations) await batch.commit();
  }
}

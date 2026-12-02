import crypto from 'node:crypto';
import { getFirebaseAdminApp } from './firebaseAdmin.js';

const testObjects = new Map();
const imageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp']
]);

async function getStorageBucket() {
  const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) {
    const error = new Error('FIREBASE_STORAGE_BUCKET is required for private image storage.');
    error.code = 'FIREBASE_STORAGE_BUCKET_MISSING';
    throw error;
  }
  const { getStorage } = await import('firebase-admin/storage');
  return getStorage(getFirebaseAdminApp()).bucket(bucketName);
}

export async function uploadPrivateImage({ ownerUid, folder, recordId, file }) {
  const extension = imageTypes.get(file.mimetype);
  if (!extension) throw new Error('Only JPEG, PNG, and WebP images can be stored.');
  const objectPath = `${folder}/${ownerUid}/${recordId}/${crypto.randomUUID()}.${extension}`;
  if (process.env.NODE_ENV === 'test') {
    testObjects.set(objectPath, {
      buffer: Buffer.from(file.buffer),
      contentType: file.mimetype
    });
    return objectPath;
  }

  const bucket = await getStorageBucket();
  await bucket.file(objectPath).save(file.buffer, {
    resumable: false,
    metadata: {
      contentType: file.mimetype,
      metadata: { ownerUid }
    }
  });
  return objectPath;
}

export async function readPrivateImage(objectPath) {
  if (process.env.NODE_ENV === 'test') {
    const object = testObjects.get(objectPath);
    if (!object) throw new Error('Stored image was not found.');
    return object;
  }
  const file = (await getStorageBucket()).file(objectPath);
  const [buffer] = await file.download();
  const [metadata] = await file.getMetadata();
  return { buffer, contentType: metadata.contentType || 'application/octet-stream' };
}

export async function deletePrivateImage(objectPath) {
  if (process.env.NODE_ENV === 'test') {
    testObjects.delete(objectPath);
    return;
  }
  await (await getStorageBucket()).file(objectPath).delete({ ignoreNotFound: true });
}

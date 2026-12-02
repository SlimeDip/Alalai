import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';

let firebaseApp;

export function getFirebaseAdminApp() {
  if (firebaseApp) return firebaseApp;

  const serviceAccountText = process.env.FIREBASE_SERVICE_ACCOUNT;
  let serviceAccount;
  if (serviceAccountText) {
    try {
      serviceAccount = JSON.parse(serviceAccountText);
    } catch (error) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT must contain valid JSON.', { cause: error });
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID
    || process.env.GOOGLE_CLOUD_PROJECT
    || serviceAccount?.project_id;
  if (!projectId) {
    throw new Error('Set FIREBASE_PROJECT_ID to configure Firebase Admin.');
  }
  if (serviceAccount?.project_id && serviceAccount.project_id !== projectId) {
    throw new Error('FIREBASE_PROJECT_ID must match the Firebase service-account project.');
  }

  const appName = 'alalai-auth';
  firebaseApp = getApps().find((candidate) => candidate.name === appName)
    || initializeApp({
      projectId,
      credential: serviceAccount ? cert(serviceAccount) : applicationDefault()
    }, appName);
  return firebaseApp;
}

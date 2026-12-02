import '../loadEnv.js';
import db, { initDatabase } from '../database.js';
import { migrateLegacyRecoveryCases } from '../services/recoveryCaseStore.js';

try {
  initDatabase();
  const result = await migrateLegacyRecoveryCases(db);
  if (!result.migrated) {
    console.log('Recovery-case Firestore migration has already completed.');
  } else {
    console.log(`Migrated ${result.count} recovery case(s) to Firestore.`);
    if (result.casesWithoutLinkedFirebaseAccount) {
      console.warn(
        `${result.casesWithoutLinkedFirebaseAccount} case(s) have no linked Firebase account. `
        + 'They will become visible after the original account is linked and signs in.'
      );
    }
    if (result.unownedCases) {
      console.warn(
        `${result.unownedCases} case(s) have no existing account owner. `
        + 'They were preserved in Firestore but cannot be assigned automatically.'
      );
    }
  }
} catch (error) {
  console.error('Recovery-case Firestore migration failed:', error);
  process.exitCode = 1;
}

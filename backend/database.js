import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { importSubsidyCatalog } from './services/subsidyImporter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = process.env.DISASTER_RELIEF_DB_PATH
  ? path.resolve(process.env.DISASTER_RELIEF_DB_PATH)
  : path.join(__dirname, 'disaster_relief.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      user_id TEXT PRIMARY KEY,
      firebase_uid TEXT,
      full_name TEXT NOT NULL,
      first_name TEXT,
      middle_name TEXT,
      last_name TEXT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      mobile TEXT,
      province TEXT,
      city_municipality TEXT,
      barangay TEXT,
      purok_street TEXT,
      household_size INTEGER,
      civil_status TEXT,
      sex TEXT,
      birth_date TEXT,
      occupation TEXT,
      beneficiary_category TEXT,
      valid_id_number TEXT,
      spouse_name TEXT,
      children_count INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS subsidies (
      subsidy_id TEXT PRIMARY KEY,
      agency TEXT NOT NULL,
      title TEXT NOT NULL,
      short_description TEXT NOT NULL,
      details TEXT NOT NULL,
      max_amount_php REAL NOT NULL,
      amount_display TEXT NOT NULL,
      disaster_categories TEXT NOT NULL, -- comma-separated or JSON e.g. "typhoon,flood,earthquake"
      damage_types TEXT NOT NULL, -- "structural,agricultural,livelihood,general"
      min_severity TEXT NOT NULL, -- "Low", "Moderate", "Severe", "Catastrophic"
      requirements TEXT NOT NULL, -- JSON array
      contact_info TEXT NOT NULL,
      application_steps TEXT NOT NULL, -- JSON array
      source_url TEXT,
      last_verified_on TEXT,
      catalog_status TEXT NOT NULL DEFAULT 'CUSTOM'
        CHECK (catalog_status IN ('CUSTOM', 'ACTIVE_SEED', 'ARCHIVED_SEED'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid);
  `);

  importSubsidyCatalog(db, path.join(__dirname, 'data', 'subsidies.json'));
}

export default db;

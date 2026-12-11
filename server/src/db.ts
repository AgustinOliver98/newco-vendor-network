import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

export type DB = DatabaseSync;

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS vendors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('vendor','staff')),
  vendor_id TEXT REFERENCES vendors(id),
  CHECK ((role = 'vendor') = (vendor_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  packet_id TEXT,
  source_type TEXT NOT NULL,
  source_text TEXT NOT NULL,              -- original packet, never modified
  status TEXT NOT NULL CHECK (status IN ('in_review','approved')),
  current_run_id TEXT,
  canonical_json TEXT NOT NULL,           -- staff-confirmed fields (starts as a copy of the AI draft)
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT
);
CREATE TABLE IF NOT EXISTS extraction_runs (
  id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES records(id),
  mode TEXT NOT NULL CHECK (mode IN ('fixture','model','manual')),
  simulated INTEGER NOT NULL,
  rule_version TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  draft_json TEXT NOT NULL,
  trace_json TEXT NOT NULL,
  error TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS corrections (
  id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES records(id),
  run_id TEXT REFERENCES extraction_runs(id),
  rule_version TEXT,
  field_path TEXT NOT NULL,
  original_json TEXT,                     -- what the AI suggested
  corrected_json TEXT,                    -- what the reviewer saved
  source TEXT,                            -- packet text the field came from
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id TEXT NOT NULL REFERENCES records(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  detail_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_vendor ON records(vendor_id);
CREATE INDEX IF NOT EXISTS idx_runs_record ON extraction_runs(record_id);
CREATE INDEX IF NOT EXISTS idx_corrections_record ON corrections(record_id);
`;

export function openDb(path = process.env.DATABASE_PATH || 'data/newco.sqlite'): DB {
    if (path !== ':memory:') mkdirSync(dirname(path), {recursive: true});
    const db = new DatabaseSync(path);
    db.exec(SCHEMA);
    return db;
}

export const DEMO_VENDORS = [
    {id: 'vendor-001', name: 'Tide HVAC Demo LLC'},
    {id: 'vendor-002', name: 'Marsh Garden Demo'},
    {id: 'vendor-003', name: 'Island Clean Demo'},
];

export const DEMO_USERS = [
    {id: 'vendor-a', name: 'Taylor Demo (Vendor A, Tide HVAC)', role: 'vendor', vendorId: 'vendor-001'},
    {id: 'vendor-b', name: 'Alex Demo (Vendor B, Marsh Garden)', role: 'vendor', vendorId: 'vendor-002'},
    {id: 'staff-1', name: 'Riley Reviewer (NewCo office staff)', role: 'staff', vendorId: null},
] as const;

/** Idempotent seed: demo vendors and the three demo sessions' users. */
export function seedUsers(db: DB) {
    const v = db.prepare('INSERT OR IGNORE INTO vendors (id, name) VALUES (?, ?)');
    for (const vendor of DEMO_VENDORS) v.run(vendor.id, vendor.name);
    const u = db.prepare('INSERT OR IGNORE INTO users (id, name, role, vendor_id) VALUES (?, ?, ?, ?)');
    for (const user of DEMO_USERS) u.run(user.id, user.name, user.role, user.vendorId);
}

import {randomUUID} from 'node:crypto';
import type {DB} from '../db.js';
import type {VendorDraft} from '../domain/types.js';
import type {ExtractionResult} from '../extraction/pipeline.js';

/**
 * All SQL for records, extraction runs, corrections and events. No access checks or
 * business rules live here: callers (service.ts) decide who may do what.
 */

export interface RecordRow {
    id: string;
    vendor_id: string;
    packet_id: string | null;
    source_type: string;
    source_text: string;
    status: 'in_review' | 'approved';
    current_run_id: string | null;
    canonical_json: string;
    created_by: string;
    created_at: string;
    updated_at: string;
    approved_by: string | null;
    approved_at: string | null;
}

export const now = () => new Date().toISOString();
export const newId = (prefix: string) => `${prefix}_${randomUUID().slice(0, 8)}`;
export const parseJson = <T>(s: string | null): T => (s ? JSON.parse(s) : null) as T;

// --- records ---------------------------------------------------------------

export function findRecord(db: DB, recordId: string): RecordRow | undefined {
    return db.prepare('SELECT * FROM records WHERE id = ?').get(recordId) as RecordRow | undefined;
}

export function vendorExists(db: DB, vendorId: string): boolean {
    return !!db.prepare('SELECT 1 FROM vendors WHERE id = ?').get(vendorId);
}

export function insertRecord(db: DB, r: {
    id: string;
    vendorId: string;
    packetId: string | null;
    sourceType: string;
    sourceText: string;
    canonical: VendorDraft;
    createdBy: string;
    at: string
}) {
    db.prepare(
        `INSERT INTO records (id, vendor_id, packet_id, source_type, source_text, status, canonical_json, created_by,
                              created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'in_review', ?, ?, ?, ?)`,
    ).run(r.id, r.vendorId, r.packetId, r.sourceType, r.sourceText, JSON.stringify(r.canonical), r.createdBy, r.at, r.at);
}

export function setCurrentRun(db: DB, recordId: string, runId: string) {
    db.prepare('UPDATE records SET current_run_id = ? WHERE id = ?').run(runId, recordId);
}

export function updateCanonical(db: DB, recordId: string, canonical: VendorDraft, at: string) {
    db.prepare('UPDATE records SET canonical_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(canonical), at, recordId);
}

export function markApproved(db: DB, recordId: string, userId: string, at: string) {
    db.prepare("UPDATE records SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?").run(userId, at, at, recordId);
}

/** Every record, newest first. Staff only: callers must have checked the role. */
export function listAllRecordRows(db: DB): RecordRow[] {
    return db.prepare('SELECT * FROM records ORDER BY created_at DESC').all() as unknown as RecordRow[];
}

/** One vendor's records, newest first. */
export function listVendorRecordRows(db: DB, vendorId: string | null): RecordRow[] {
    return db.prepare('SELECT * FROM records WHERE vendor_id = ? ORDER BY created_at DESC').all(vendorId) as unknown as RecordRow[];
}

export function listApprovedRows(db: DB): RecordRow[] {
    return db.prepare("SELECT * FROM records WHERE status = 'approved' ORDER BY approved_at DESC").all() as unknown as RecordRow[];
}

// --- extraction runs -------------------------------------------------------

export function insertRun(db: DB, recordId: string, actorId: string, r: ExtractionResult): string {
    const runId = newId('run');
    db.prepare(
        `INSERT INTO extraction_runs (id, record_id, mode, simulated, rule_version, provider, model, draft_json,
                                      trace_json, error, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(runId, recordId, r.mode, r.simulated ? 1 : 0, r.ruleVersion, r.provider, r.model, JSON.stringify(r.draft), JSON.stringify(r.trace), r.error, actorId, now());
    return runId;
}

export function findRun(db: DB, runId: string): any {
    return db.prepare('SELECT * FROM extraction_runs WHERE id = ?').get(runId);
}

export function listRuns(db: DB, recordId: string): any[] {
    return db.prepare('SELECT * FROM extraction_runs WHERE record_id = ? ORDER BY created_at').all(recordId) as any[];
}

// --- corrections -----------------------------------------------------------

export function insertCorrection(db: DB, c: {
    recordId: string;
    runId: string | null;
    ruleVersion: string | null;
    fieldPath: string;
    original: unknown;
    corrected: unknown;
    source: string | null;
    reason: string;
    actorId: string;
    at: string
}) {
    db.prepare(
        `INSERT INTO corrections (id, record_id, run_id, rule_version, field_path, original_json, corrected_json,
                                  source, reason, actor_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(newId('cor'), c.recordId, c.runId, c.ruleVersion, c.fieldPath, JSON.stringify(c.original), JSON.stringify(c.corrected), c.source, c.reason, c.actorId, c.at);
}

export function listCorrections(db: DB, recordId: string): any[] {
    return db.prepare('SELECT * FROM corrections WHERE record_id = ? ORDER BY created_at').all(recordId) as any[];
}

// --- audit events ----------------------------------------------------------

export function logEvent(db: DB, recordId: string, actorId: string, type: string, detail?: unknown) {
    db.prepare('INSERT INTO events (record_id, actor_id, type, detail_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
        recordId, actorId, type, detail === undefined ? null : JSON.stringify(detail), now(),
    );
}

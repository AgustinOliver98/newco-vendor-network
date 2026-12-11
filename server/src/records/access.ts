import type {DB} from '../db.js';
import type {User} from '../domain/types.js';
import {HttpError} from '../errors.js';
import {findRecord, type RecordRow} from './repository.js';

/**
 * The only place record access is decided. Every read or write of a record goes through
 * getRecordFor, and every staff-only action calls requireStaff first.
 */

/** Vendors only ever see their own records; staff see all. */
export function getRecordFor(db: DB, user: User, recordId: string): RecordRow {
    const row = findRecord(db, recordId);
    // 404 (not 403) for other vendors' records so existence is not leaked.
    if (!row || (user.role === 'vendor' && row.vendor_id !== user.vendorId)) throw new HttpError(404, 'Record not found');
    return row;
}

export function requireStaff(user: User) {
    if (user.role !== 'staff') throw new HttpError(403, 'Only NewCo staff can do this');
}

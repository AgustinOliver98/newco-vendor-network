import {describe, expect, it} from 'vitest';
import {openDb, seedUsers} from '../../src/db.js';
import {HttpError} from '../../src/errors.js';
import {getRecordFor, requireStaff} from '../../src/records/access.js';
import {staffUser, vendorA, vendorB} from './builders.js';

function dbWithRecordOwnedByVendorA() {
    const db = openDb(':memory:');
    seedUsers(db);
    const t = '2026-12-10T00:00:00.000Z';
    db.prepare(
        `INSERT INTO records (id, vendor_id, source_type, source_text, status, canonical_json, created_by, created_at, updated_at)
         VALUES ('rec_a', 'vendor-001', 'email', 'packet', 'in_review', '{}', 'vendor-a', ?, ?)`,
    ).run(t, t);
    return db;
}

const statusOf = (fn: () => unknown) => {
    try {
        fn();
    } catch (err) {
        return err instanceof HttpError ? err.status : 'not an HttpError';
    }
    return 'no error';
};

describe('access: the one place record visibility is decided', () => {
    it('lets the owning vendor and staff read a record', () => {
        const db = dbWithRecordOwnedByVendorA();

        expect(getRecordFor(db, vendorA, 'rec_a').id).toBe('rec_a');
        expect(getRecordFor(db, staffUser, 'rec_a').id).toBe('rec_a');
    });

    it('answers 404, not 403, for another vendor so existence does not leak', () => {
        const db = dbWithRecordOwnedByVendorA();

        expect(statusOf(() => getRecordFor(db, vendorB, 'rec_a'))).toBe(404);
        expect(statusOf(() => getRecordFor(db, vendorB, 'rec_missing'))).toBe(404);
    });

    it('allows staff-only actions for staff and answers 403 for vendors', () => {
        expect(statusOf(() => requireStaff(staffUser))).toBe('no error');
        expect(statusOf(() => requireStaff(vendorA))).toBe(403);
    });
});

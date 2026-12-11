import type {DB} from '../db.js';
import {evaluateApproval} from '../domain/policy.js';
import {VendorDraftSchema, type Credential, type User, type VendorDraft} from '../domain/types.js';
import {HttpError} from '../errors.js';
import {runExtraction, type RequestedMode} from '../extraction/pipeline.js';
import type {RuleVersionId} from '../extraction/ruleVersions.js';
import {getRecordFor, requireStaff} from './access.js';
import {changedPaths, flatten, sourceFor} from './corrections.js';
import * as repo from './repository.js';
import {now, parseJson} from './repository.js';
import {toApprovedListing, toCorrectionView, toRecordBase, toRecordSummary, toRunView} from './views.js';

/**
 * The record use cases, one function per thing a user can do:
 * submit -> (staff) review/correct -> (staff) approve, plus listing and re-running extraction.
 * Each one checks access first (access.ts), then applies the rule, then persists (repository.ts).
 */

export async function createRecord(
    db: DB,
    user: User,
    input: {
        vendorId?: string;
        packetId?: string | null;
        sourceType?: string;
        sourceText: string;
        mode: RequestedMode;
        ruleVersion: RuleVersionId
    },
) {
    const vendorId = user.role === 'vendor' ? user.vendorId! : input.vendorId;
    if (user.role === 'vendor' && input.vendorId && input.vendorId !== user.vendorId) {
        throw new HttpError(403, 'Vendors can only submit their own packets');
    }
    if (!vendorId || !repo.vendorExists(db, vendorId)) throw new HttpError(400, 'Unknown vendor');
    if (user.role === 'vendor' && input.mode !== 'auto' && input.mode !== 'manual') throw new HttpError(403, 'Vendors cannot choose the extraction mode');

    const recordId = repo.newId('rec');
    const result = await runExtraction(input.sourceText, input.mode, input.ruleVersion);
    repo.insertRecord(db, {
        id: recordId,
        vendorId,
        packetId: input.packetId ?? null,
        sourceType: input.sourceType || 'pasted packet',
        sourceText: input.sourceText,
        canonical: result.draft,
        createdBy: user.id,
        at: now(),
    });
    const runId = repo.insertRun(db, recordId, user.id, result);
    repo.setCurrentRun(db, recordId, runId);
    repo.logEvent(db, recordId, user.id, 'submitted', {
        mode: result.mode,
        ruleVersion: result.ruleVersion,
        error: result.error
    });
    return getRecordDetail(db, user, recordId);
}

export function listRecords(db: DB, user: User) {
    const rows = user.role === 'staff' ? repo.listAllRecordRows(db) : repo.listVendorRecordRows(db, user.vendorId);
    return rows.map(toRecordSummary);
}

export function getRecordDetail(db: DB, user: User, recordId: string) {
    const r = getRecordFor(db, user, recordId);
    const canonical = parseJson<VendorDraft>(r.canonical_json);
    const runs = repo.listRuns(db, recordId).map(toRunView);
    const base = toRecordBase(r);
    if (user.role === 'vendor') {
        // Vendors see their submission and its status, not internal review notes or traces.
        return {...base, canonical: {...canonical, flags: []}};
    }
    const corrections = repo.listCorrections(db, recordId).map(toCorrectionView);
    return {...base, canonical, runs, corrections, approvalCheck: evaluateApproval(canonical)};
}

/**
 * Credential review stamps are set by the server, never trusted from the client.
 * A changed reviewStatus is logged and stamped with the reviewer; an unchanged one keeps its old stamp.
 */
function stampCredentialReviews(db: DB, recordId: string, user: User, prev: VendorDraft, next: VendorDraft): Credential[] {
    return next.credentials.map((c, i) => {
        const before = prev.credentials[i];
        if (c.reviewStatus !== (before?.reviewStatus ?? 'unreviewed')) {
            repo.logEvent(db, recordId, user.id, 'credential_review', {
                index: i,
                reference: c.reference,
                status: c.reviewStatus
            });
            return {
                ...c,
                reviewedBy: c.reviewStatus === 'unreviewed' ? null : user.id,
                reviewedAt: c.reviewStatus === 'unreviewed' ? null : now()
            };
        }
        return {...c, reviewedBy: before?.reviewedBy ?? null, reviewedAt: before?.reviewedAt ?? null};
    });
}

/**
 * Staff review. Every value that differs from the previously saved canonical record is a
 * correction and must carry a reason. Corrections keep the AI's original suggestion.
 */
export function saveReview(db: DB, user: User, recordId: string, body: {
    canonical: unknown;
    reasons?: Record<string, string>
}) {
    requireStaff(user);
    const r = getRecordFor(db, user, recordId);
    if (r.status === 'approved') throw new HttpError(409, 'Approved records are locked');
    const parsed = VendorDraftSchema.safeParse(body.canonical);
    if (!parsed.success) throw new HttpError(400, 'Invalid record', parsed.error.issues.slice(0, 10));
    const next = parsed.data;
    const prev = parseJson<VendorDraft>(r.canonical_json);
    const run = r.current_run_id ? repo.findRun(db, r.current_run_id) : null;
    const aiDraft = run ? parseJson<VendorDraft>(run.draft_json) : prev;

    next.credentials = stampCredentialReviews(db, recordId, user, prev, next);
    next.flags = prev.flags; // flags are produced by extraction, not edited by hand

    const after = flatten(next);
    const aiValues = flatten(aiDraft);
    const changed = changedPaths(flatten(prev), after);
    const reasons = body.reasons ?? {};
    const missingReasons = changed.filter((k) => !reasons[k]?.trim());
    if (missingReasons.length) throw new HttpError(400, 'Each changed field needs a reason', {fields: missingReasons});

    const t = now();
    for (const path of changed) {
        repo.insertCorrection(db, {
            recordId,
            runId: run?.id ?? null,
            ruleVersion: run?.rule_version ?? null,
            fieldPath: path,
            original: aiValues.has(path) ? aiValues.get(path) : null,
            corrected: after.get(path) ?? null,
            source: sourceFor(next, path) ?? sourceFor(aiDraft, path),
            reason: reasons[path].trim(),
            actorId: user.id,
            at: t,
        });
    }
    repo.updateCanonical(db, recordId, next, t);
    repo.logEvent(db, recordId, user.id, 'review_saved', {corrections: changed});
    return getRecordDetail(db, user, recordId);
}

export function approveRecord(db: DB, user: User, recordId: string) {
    requireStaff(user);
    const r = getRecordFor(db, user, recordId);
    if (r.status === 'approved') throw new HttpError(409, 'Already approved');
    const check = evaluateApproval(parseJson<VendorDraft>(r.canonical_json));
    if (!check.eligible) throw new HttpError(422, 'Approval blocked by policy', {blockers: check.blockers});
    repo.markApproved(db, recordId, user.id, now());
    repo.logEvent(db, recordId, user.id, 'approved');
    return getRecordDetail(db, user, recordId);
}

/** Re-run extraction on the same packet (e.g. to compare rule versions). Does not touch the canonical record. */
export async function rerunExtraction(db: DB, user: User, recordId: string, mode: RequestedMode, version: RuleVersionId) {
    requireStaff(user);
    const r = getRecordFor(db, user, recordId);
    const result = await runExtraction(r.source_text, mode, version);
    const runId = repo.insertRun(db, recordId, user.id, result);
    repo.logEvent(db, recordId, user.id, 'rerun', {runId, mode: result.mode, ruleVersion: version});
    return toRunView(repo.findRun(db, runId));
}

export function listApproved(db: DB, user: User) {
    requireStaff(user);
    return repo.listApprovedRows(db).map(toApprovedListing);
}

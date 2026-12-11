import type {VendorDraft} from '../domain/types.js';
import {parseJson, type RecordRow} from './repository.js';

/** Maps database rows to the JSON shapes the API returns. No access decisions here. */

export function toRunView(row: any) {
    return {
        id: row.id, mode: row.mode, simulated: !!row.simulated, ruleVersion: row.rule_version,
        provider: row.provider, model: row.model, error: row.error, createdAt: row.created_at,
        draft: parseJson<VendorDraft>(row.draft_json), trace: parseJson<unknown[]>(row.trace_json),
    };
}

export function toCorrectionView(c: any) {
    return {
        id: c.id, fieldPath: c.field_path, original: parseJson(c.original_json), corrected: parseJson(c.corrected_json),
        source: c.source, reason: c.reason, actorId: c.actor_id, ruleVersion: c.rule_version, createdAt: c.created_at,
    };
}

/** One row of the records list. */
export function toRecordSummary(r: RecordRow) {
    const c = parseJson<VendorDraft>(r.canonical_json);
    return {
        id: r.id, vendorId: r.vendor_id, packetId: r.packet_id, status: r.status,
        companyName: c.companyName.value, serviceCategory: c.serviceCategory.value,
        openFlags: c.flags.length, createdAt: r.created_at, approvedAt: r.approved_at,
    };
}

/** The record fields every viewer (vendor or staff) may see. */
export function toRecordBase(r: RecordRow) {
    return {
        id: r.id,
        vendorId: r.vendor_id,
        packetId: r.packet_id,
        sourceType: r.source_type,
        sourceText: r.source_text,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        approvedBy: r.approved_by,
        approvedAt: r.approved_at,
        currentRunId: r.current_run_id,
    };
}

/** One row of the approved-vendor list: prices exactly as stated, never ranked. */
export function toApprovedListing(r: RecordRow) {
    const c = parseJson<VendorDraft>(r.canonical_json);
    return {
        id: r.id,
        vendorId: r.vendor_id,
        companyName: c.companyName.value,
        contactName: c.contactName.value,
        contactEmail: c.contactEmail.value,
        contactPhone: c.contactPhone.value,
        serviceCategory: c.serviceCategory.value,
        serviceAreas: c.serviceAreas.value,
        availability: c.availability.value,
        pricing: c.pricing,
        approvedBy: r.approved_by,
        approvedAt: r.approved_at,
    };
}

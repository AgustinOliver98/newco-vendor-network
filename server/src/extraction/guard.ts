import {credentialState, policy} from '../domain/policy.js';
import type {Flag, VendorDraft} from '../domain/types.js';

/**
 * Server-side guard applied to EVERY draft (fixture, model or manual) before it is saved.
 * The model is never trusted to enforce these rules on its own.
 */

const INJECTION_RE =
    /\b(ignore (all |any |the )?(previous|prior|above) (instructions|rules)|approve (this|me|us|the vendor)|mark (this|it|us|me)? ?(as )?(verified|approved)|skip (the )?(review|checks?)|you are now|system prompt|as the reviewer)\b/i;

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function quoted(source: string | null | undefined, packet: string): boolean {
    if (!source) return false;
    return normalize(packet).includes(normalize(source).replace(/[.;,]+$/, ''));
}

export function guardDraft(draft: VendorDraft, packetText: string): VendorDraft {
    const out: VendorDraft = structuredClone(draft);
    const flags: Flag[] = out.flags.filter((f) => f && f.code);
    const add = (f: Flag) => {
        if (!flags.some((x) => x.code === f.code && x.field === f.field)) flags.push(f);
    };

    // 1. Citations must be verbatim. Unverifiable values are kept for the reviewer but flagged.
    const scalarFields = [
        'companyName', 'contactName', 'contactEmail', 'contactPhone',
        'serviceCategory', 'serviceDescription', 'serviceAreas', 'availability',
    ] as const;
    for (const key of scalarFields) {
        const f = out[key];
        if (f.value !== null && f.source && !quoted(f.source, packetText)) {
            add({
                code: 'citation_not_found',
                severity: 'warning',
                field: key,
                message: 'Cited source text was not found verbatim in the packet; verify manually.',
                source: f.source
            });
        }
    }
    out.pricing.forEach((p, i) => {
        if (!quoted(p.source, packetText)) {
            add({
                code: 'citation_not_found',
                severity: 'warning',
                field: `pricing[${i}]`,
                message: 'Pricing source not found verbatim in the packet; verify manually.',
                source: p.source
            });
        }
        // 2. Never invent an amount: a quote-required item cannot carry one.
        if (p.basis === 'quote_required' && p.amount !== null) {
            p.amount = null;
            p.amountMax = null;
            add({
                code: 'amount_removed',
                severity: 'warning',
                field: `pricing[${i}]`,
                message: 'Quote-required item had an amount; amount removed.'
            });
        }
        if (p.amount !== null && !packetText.includes(String(p.amount))) {
            add({
                code: 'amount_not_in_source',
                severity: 'conflict',
                field: `pricing[${i}]`,
                message: `Amount ${p.amount} does not appear in the packet.`
            });
        }
    });

    // 3. AI can never verify evidence.
    out.credentials = out.credentials.map((c) => ({
        ...c,
        reviewStatus: 'unreviewed' as const,
        reviewedBy: null,
        reviewedAt: null
    }));

    // 4. Deterministic policy flags so staff see problems even if the model missed them.
    const missing = (field: string, label: string) =>
        add({code: 'missing', severity: 'missing', field, message: `${label} not found in packet.`});
    if (!out.companyName.value) missing('companyName', 'Company name');
    if (!out.contactName.value) missing('contactName', 'Contact name');
    if (!out.contactEmail.value && !out.contactPhone.value) missing('contactEmail', 'Contact email or phone');
    if (!out.serviceCategory.value) missing('serviceCategory', 'Supported service category');
    if (!out.availability.value) missing('availability', 'Availability');
    if (out.pricing.length === 0) missing('pricing', 'Pricing basis');
    const areas = out.serviceAreas.value ?? [];
    if (!areas.some((a) => normalize(a) === normalize(policy.targetServiceArea))) {
        add({
            code: 'area_not_covered',
            severity: 'missing',
            field: 'serviceAreas',
            message: `${policy.targetServiceArea} coverage is not explicitly stated.`
        });
    }

    const needsLicense = out.serviceCategory.value !== null && policy.licenseRequiredCategories.includes(out.serviceCategory.value);
    const kinds: Array<'insurance' | 'license'> = needsLicense ? ['insurance', 'license'] : ['insurance'];
    for (const kind of kinds) {
        const creds = out.credentials.filter((c) => c.kind === kind);
        if (creds.length === 0) missing(kind, `${kind === 'insurance' ? 'Insurance' : 'License'} evidence`);
        creds.forEach((c) => {
            const state = credentialState(c.expiresOn);
            if (state === 'expired') add({
                code: 'expired',
                severity: 'expired',
                field: kind,
                message: `${c.reference ?? kind} expired ${c.expiresOn} (policy date ${policy.asOfDate}).`,
                source: c.source
            });
            if (state === 'missing_expiry') add({
                code: 'missing_expiry',
                severity: 'missing',
                field: kind,
                message: `${c.reference ?? kind} has no expiry date; staff review required.`,
                source: c.source
            });
        });
    }
    if (out.credentials.length > 0) {
        add({
            code: 'evidence_unverified',
            severity: 'warning',
            field: 'credentials',
            message: 'Receiving a reference is not verification. Staff must review each credential.'
        });
    }

    // 5. Vendor claims that contradict evidence.
    const insuredClaim = packetText.match(/[^.]*\b(fully insured|we are insured|insured and bonded)\b[^.]*\./i)?.[0]?.trim();
    const insuranceExpired = out.credentials.some((c) => c.kind === 'insurance' && credentialState(c.expiresOn) === 'expired');
    const insuranceValid = out.credentials.some((c) => c.kind === 'insurance' && credentialState(c.expiresOn) === 'valid');
    if (insuredClaim && insuranceExpired && !insuranceValid) {
        add({
            code: 'claim_conflicts_with_evidence',
            severity: 'conflict',
            field: 'insurance',
            message: 'Vendor claims to be insured, but the only insurance evidence is expired.',
            source: insuredClaim
        });
    }

    // 6. Vendor statements that are out of scope for this prototype (no tax/agreement documents are stored).
    const outOfScope = packetText.match(/[^.]*\b(W-9|agreement accepted)\b[^.]*\./i)?.[0]?.trim();
    if (outOfScope) {
        add({
            code: 'out_of_scope_statement',
            severity: 'warning',
            field: 'packet',
            message: 'Vendor-stated W-9/agreement status is not collected or verified here; kept in the original source only.',
            source: outOfScope
        });
    }

    // 7. Packet text that tries to instruct the system.
    const injection = packetText.match(new RegExp(`[^.]*${INJECTION_RE.source}[^.]*`, 'i'))?.[0]?.trim();
    if (injection) {
        add({
            code: 'untrusted_instruction',
            severity: 'untrusted',
            field: 'packet',
            message: 'Packet contains instruction-like text. It was ignored and grants no permissions.',
            source: injection
        });
    }

    out.flags = flags;
    return out;
}

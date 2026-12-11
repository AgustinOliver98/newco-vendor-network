import policyJson from '../../fixtures/demo_policy.json' with {type: 'json'};
import type {Credential, VendorDraft} from './types.js';

export const policy = {
    asOfDate: process.env.POLICY_AS_OF_DATE || policyJson.as_of_date,
    targetServiceArea: policyJson.target_service_area,
    serviceCategories: policyJson.service_categories,
    licenseRequiredCategories: policyJson.license_required_categories,
};

export type CredentialState = 'valid' | 'expired' | 'missing_expiry';

/** Expiry rule from the policy: valid through the stated date, inclusive. Missing expiry requires review. */
export function credentialState(expiresOn: string | null, asOf = policy.asOfDate): CredentialState {
    if (!expiresOn) return 'missing_expiry';
    return expiresOn >= asOf ? 'valid' : 'expired'; // ISO dates compare lexically
}

export interface ApprovalCheck {
    eligible: boolean;
    blockers: string[];
}

function checkCredential(label: string, creds: Credential[], kind: Credential['kind']): string[] {
    const ofKind = creds.filter((c) => c.kind === kind);
    if (ofKind.length === 0) return [`${label} evidence is missing`];
    // At least one credential of this kind must be reviewed AND unexpired.
    const good = ofKind.some((c) => c.reviewStatus === 'verified' && credentialState(c.expiresOn) === 'valid');
    if (good) return [];
    const problems: string[] = [];
    for (const c of ofKind) {
        const ref = c.reference ?? 'unreferenced';
        const state = credentialState(c.expiresOn);
        if (state === 'expired') problems.push(`${label} ${ref} expired on ${c.expiresOn} (as of ${policy.asOfDate})`);
        else if (state === 'missing_expiry') problems.push(`${label} ${ref} has no expiry date`);
        if (c.reviewStatus !== 'verified') problems.push(`${label} ${ref} has not been verified by staff`);
    }
    return problems;
}

/** Applies demo_policy.json approval_requirements to the staff-confirmed (canonical) record. */
export function evaluateApproval(record: VendorDraft): ApprovalCheck {
    const blockers: string[] = [];
    if (!record.companyName.value) blockers.push('Company name is missing');
    if (!record.contactName.value) blockers.push('Contact name is missing');
    if (!record.contactEmail.value && !record.contactPhone.value) blockers.push('Contact email or phone is missing');

    const category = record.serviceCategory.value;
    if (!category) blockers.push('Service category is missing');
    else if (!policy.serviceCategories.includes(category)) blockers.push(`Service category ${category} is not supported`);

    const areas = record.serviceAreas.value ?? [];
    const coversTarget = areas.some((a) => a.trim().toLowerCase() === policy.targetServiceArea.toLowerCase());
    if (!coversTarget) blockers.push(`${policy.targetServiceArea} coverage is not explicitly stated`);

    if (record.pricing.length === 0) blockers.push('No pricing basis is stated');
    for (const p of record.pricing) {
        if (p.basis !== 'quote_required' && p.amount === null) blockers.push(`Pricing "${p.service}" has no amount; mark it quote required instead`);
        if (p.basis === 'quote_required' && p.amount !== null) blockers.push(`Pricing "${p.service}" is quote required but has an amount`);
    }

    blockers.push(...checkCredential('Insurance', record.credentials, 'insurance'));
    if (category && policy.licenseRequiredCategories.includes(category)) {
        blockers.push(...checkCredential('License', record.credentials, 'license'));
    }

    return {eligible: blockers.length === 0, blockers};
}

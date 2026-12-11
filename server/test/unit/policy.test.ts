import {describe, expect, it} from 'vitest';
import {credentialState, evaluateApproval, policy} from '../../src/domain/policy.js';
import {aCredential, aDraft, aPricingItem} from './builders.js';

describe('policy: credential expiry', () => {
    it('is valid through the policy date, inclusive', () => {
        expect(credentialState('2026-12-08', '2026-12-08')).toBe('valid');
        expect(credentialState('2026-12-07', '2026-12-08')).toBe('expired');
        expect(credentialState(null, '2026-12-08')).toBe('missing_expiry');
    });
});

describe('policy: approval', () => {
    it('approves a complete HVAC record with verified, unexpired insurance and license', () => {
        expect(evaluateApproval(aDraft())).toEqual({eligible: true, blockers: []});
    });

    it('blocks HVAC when the license is unverified', () => {
        const draft = aDraft({
            credentials: [aCredential(), aCredential({kind: 'license', reference: 'DEMO-HVAC-001', reviewStatus: 'unreviewed'})],
        });

        expect(evaluateApproval(draft).blockers).toEqual(['License DEMO-HVAC-001 has not been verified by staff']);
    });

    it('blocks expired insurance even when staff verified it', () => {
        const draft = aDraft({credentials: [aCredential({expiresOn: '2020-01-01'}), aDraft().credentials[1]]});

        expect(evaluateApproval(draft).blockers).toEqual([`Insurance DEMO-COI-001 expired on 2020-01-01 (as of ${policy.asOfDate})`]);
    });

    it('blocks a quote-required price that carries an amount', () => {
        const draft = aDraft({pricing: [aPricingItem({service: 'Emergency', basis: 'quote_required', qualifier: null})]});

        expect(evaluateApproval(draft).blockers).toEqual(['Pricing "Emergency" is quote required but has an amount']);
    });
});

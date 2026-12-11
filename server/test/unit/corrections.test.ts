import {describe, expect, it} from 'vitest';
import {changedPaths, flatten, sourceFor} from '../../src/records/corrections.js';
import {aCredential, aDraft, aPricingItem} from './builders.js';

describe('corrections: what counts as a reviewer change', () => {
    it('flattens only reviewable values, keyed by field path', () => {
        const flat = flatten(aDraft());

        expect(flat.get('companyName')).toBe('Tide HVAC Demo LLC');
        expect(flat.get('pricing[0].qualifier')).toBe('fixed');
        expect(flat.get('credentials[1].reference')).toBe('DEMO-HVAC-001');
        // Sources, flags and review stamps are not reviewer-editable values.
        const keys = [...flat.keys()];
        expect(keys.some((k) => k.endsWith('.source') || k.includes('reviewStatus') || k.startsWith('flags'))).toBe(false);
    });

    it('reports no change for identical drafts and one path per changed value', () => {
        const before = aDraft();
        const after = aDraft({pricing: [aPricingItem({qualifier: 'starting_at'})]});

        expect(changedPaths(flatten(before), flatten(before))).toEqual([]);
        expect(changedPaths(flatten(before), flatten(after))).toEqual(['pricing[0].qualifier']);
    });

    it('treats a removed credential as a change to each of its fields', () => {
        const before = aDraft();
        const after = aDraft({credentials: [aCredential()]});

        expect(changedPaths(flatten(before), flatten(after))).toEqual([
            'credentials[1].kind', 'credentials[1].reference', 'credentials[1].expiresOn',
        ]);
    });

    it('finds the packet source for scalar, pricing and credential paths', () => {
        const draft = aDraft();

        expect(sourceFor(draft, 'companyName')).toBe('Tide HVAC Demo LLC');
        expect(sourceFor(draft, 'pricing[0].qualifier')).toBe('Standard labor is $175 per hour, one hour minimum');
        expect(sourceFor(draft, 'credentials[1].expiresOn')).toBe('License DEMO-HVAC-001');
        expect(sourceFor(draft, 'pricing[9].amount')).toBeNull();
    });
});

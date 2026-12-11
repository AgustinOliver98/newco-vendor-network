import {emptyDraft, type Credential, type PricingItem, type User, type VendorDraft} from '../../src/domain/types.js';

/** Small builders for unit tests. Defaults describe a complete, approvable HVAC vendor. */

export const staffUser: User = {id: 'staff-1', name: 'Riley Reviewer', role: 'staff', vendorId: null};
export const vendorA: User = {id: 'vendor-a', name: 'Taylor Demo', role: 'vendor', vendorId: 'vendor-001'};
export const vendorB: User = {id: 'vendor-b', name: 'Alex Demo', role: 'vendor', vendorId: 'vendor-002'};

export function aPricingItem(overrides: Partial<PricingItem> = {}): PricingItem {
    return {
        service: 'Standard labor', kind: 'rate', basis: 'hourly', qualifier: 'fixed', amount: 175, amountMax: null,
        currency: 'USD', minimum: 'one hour', conditions: [], effectiveDate: '2026-12-01',
        source: 'Standard labor is $175 per hour, one hour minimum', ...overrides,
    };
}

export function aCredential(overrides: Partial<Credential> = {}): Credential {
    return {
        kind: 'insurance', reference: 'DEMO-COI-001', expiresOn: '2027-06-30',
        source: 'Insurance DEMO-COI-001 expires June 30, 2027', reviewStatus: 'verified', ...overrides,
    };
}

export function aDraft(overrides: Partial<VendorDraft> = {}): VendorDraft {
    return {
        ...emptyDraft(),
        companyName: {value: 'Tide HVAC Demo LLC', source: 'Tide HVAC Demo LLC'},
        contactName: {value: 'Taylor Demo', source: 'Taylor Demo'},
        contactEmail: {value: 'taylor@tide-hvac.example', source: 'taylor@tide-hvac.example'},
        serviceCategory: {value: 'HVAC', source: 'HVAC repair'},
        serviceAreas: {value: ['Harbor Island'], source: 'Harbor Island'},
        availability: {value: 'Weekdays', source: 'Weekdays'},
        pricing: [aPricingItem()],
        credentials: [
            aCredential(),
            aCredential({kind: 'license', reference: 'DEMO-HVAC-001', source: 'License DEMO-HVAC-001'}),
        ],
        ...overrides,
    };
}

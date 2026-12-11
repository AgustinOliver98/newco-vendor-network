import {z} from 'zod';

/**
 * Shared domain types. Every extracted value carries `source`: a verbatim quote
 * from the original packet, so staff can see exactly where it came from.
 */

export const SERVICE_CATEGORIES = ['HVAC', 'Cleaning', 'Landscaping'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const sourced = <T extends z.ZodTypeAny>(value: T) =>
    z.object({
        value: value.nullable(),
        source: z.string().nullable(),
    });

export const PricingItemSchema = z.object({
    service: z.string().min(1),
    kind: z.enum(['rate', 'fee']),
    /** How the amount is charged. `quote_required` never has an amount. */
    basis: z.enum(['hourly', 'per_visit', 'flat', 'quote_required']),
    /** How firm the amount is. */
    qualifier: z.enum(['fixed', 'starting_at', 'estimate_range']).nullable(),
    amount: z.number().nonnegative().nullable(),
    amountMax: z.number().nonnegative().nullable(),
    currency: z.literal('USD'),
    minimum: z.string().nullable(),
    conditions: z.array(z.string()),
    effectiveDate: z.string().nullable(),
    source: z.string().min(1),
});
export type PricingItem = z.infer<typeof PricingItemSchema>;

export const CredentialSchema = z.object({
    kind: z.enum(['insurance', 'license']),
    reference: z.string().nullable(),
    expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    source: z.string().nullable(),
    /** Only staff can move this off `unreviewed`. AI output is always reset to `unreviewed`. */
    reviewStatus: z.enum(['unreviewed', 'verified', 'rejected']),
    reviewedBy: z.string().nullable().optional(),
    reviewedAt: z.string().nullable().optional(),
});
export type Credential = z.infer<typeof CredentialSchema>;

export const FlagSchema = z.object({
    code: z.string(),
    severity: z.enum(['missing', 'conflict', 'expired', 'warning', 'untrusted']),
    field: z.string(),
    message: z.string(),
    source: z.string().nullable().optional(),
});
export type Flag = z.infer<typeof FlagSchema>;

export const VendorDraftSchema = z.object({
    companyName: sourced(z.string()),
    contactName: sourced(z.string()),
    contactEmail: sourced(z.string()),
    contactPhone: sourced(z.string()),
    serviceCategory: sourced(z.enum(SERVICE_CATEGORIES)),
    serviceDescription: sourced(z.string()),
    serviceAreas: sourced(z.array(z.string())),
    availability: sourced(z.string()),
    pricing: z.array(PricingItemSchema),
    credentials: z.array(CredentialSchema),
    flags: z.array(FlagSchema),
});
export type VendorDraft = z.infer<typeof VendorDraftSchema>;

export type RecordStatus = 'in_review' | 'approved';
export type ExtractionMode = 'fixture' | 'model' | 'manual';

export interface User {
    id: string;
    name: string;
    role: 'vendor' | 'staff';
    vendorId: string | null;
}

export function emptyDraft(): VendorDraft {
    const blank = {value: null, source: null};
    return {
        companyName: {...blank},
        contactName: {...blank},
        contactEmail: {...blank},
        contactPhone: {...blank},
        serviceCategory: {...blank},
        serviceDescription: {...blank},
        serviceAreas: {...blank},
        availability: {...blank},
        pricing: [],
        credentials: [],
        flags: [],
    };
}

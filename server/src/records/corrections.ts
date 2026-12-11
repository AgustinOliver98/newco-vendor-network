import type {VendorDraft} from '../domain/types.js';

/**
 * Pure helpers that decide what a reviewer changed. A "field path" is a string like
 * `companyName`, `pricing[0].qualifier` or `credentials[1].expiresOn`.
 */

/** Flattens the reviewable values of a draft into path -> value, ignoring sources, flags and review stamps. */
export function flatten(d: VendorDraft): Map<string, unknown> {
    const out = new Map<string, unknown>();
    for (const key of ['companyName', 'contactName', 'contactEmail', 'contactPhone', 'serviceCategory', 'serviceDescription', 'serviceAreas', 'availability'] as const) {
        out.set(key, d[key].value);
    }
    d.pricing.forEach((p, i) => {
        for (const k of ['service', 'kind', 'basis', 'qualifier', 'amount', 'amountMax', 'minimum', 'conditions', 'effectiveDate'] as const) out.set(`pricing[${i}].${k}`, p[k]);
    });
    d.credentials.forEach((c, i) => {
        for (const k of ['kind', 'reference', 'expiresOn'] as const) out.set(`credentials[${i}].${k}`, c[k]);
    });
    return out;
}

/** Paths whose value differs between two flattened drafts, including paths present in only one. */
export function changedPaths(before: Map<string, unknown>, after: Map<string, unknown>): string[] {
    return [...new Set([...before.keys(), ...after.keys()])].filter(
        (k) => JSON.stringify(before.get(k) ?? null) !== JSON.stringify(after.get(k) ?? null),
    );
}

/** The verbatim packet text a field path came from, if the draft has one. */
export function sourceFor(draft: VendorDraft, path: string): string | null {
    const m = path.match(/^(pricing|credentials)\[(\d+)\]/);
    if (m) return (draft as any)[m[1]][Number(m[2])]?.source ?? null;
    return (draft as any)[path]?.source ?? null;
}

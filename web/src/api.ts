// Mirrors server/src/domain/types.ts (kept as a plain copy to avoid a shared build step in a prototype).
export type Sourced<T> = { value: T | null; source: string | null };
export type Category = 'HVAC' | 'Cleaning' | 'Landscaping';
export const CATEGORIES: Category[] = ['HVAC', 'Cleaning', 'Landscaping'];

export interface PricingItem {
  service: string;
  kind: 'rate' | 'fee';
  basis: 'hourly' | 'per_visit' | 'flat' | 'quote_required';
  qualifier: 'fixed' | 'starting_at' | 'estimate_range' | null;
  amount: number | null;
  amountMax: number | null;
  currency: 'USD';
  minimum: string | null;
  conditions: string[];
  effectiveDate: string | null;
  source: string;
}
export interface Credential {
  kind: 'insurance' | 'license';
  reference: string | null;
  expiresOn: string | null;
  source: string | null;
  reviewStatus: 'unreviewed' | 'verified' | 'rejected';
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}
export interface Flag {
  code: string;
  severity: 'missing' | 'conflict' | 'expired' | 'warning' | 'untrusted';
  field: string;
  message: string;
  source?: string | null;
}
export interface VendorDraft {
  companyName: Sourced<string>;
  contactName: Sourced<string>;
  contactEmail: Sourced<string>;
  contactPhone: Sourced<string>;
  serviceCategory: Sourced<Category>;
  serviceDescription: Sourced<string>;
  serviceAreas: Sourced<string[]>;
  availability: Sourced<string>;
  pricing: PricingItem[];
  credentials: Credential[];
  flags: Flag[];
}
export interface Run {
  id: string;
  mode: 'fixture' | 'model' | 'manual';
  simulated: boolean;
  ruleVersion: 'v1' | 'v2';
  provider: string | null;
  model: string | null;
  error: string | null;
  createdAt: string;
  draft: VendorDraft;
  trace: Array<{ at: string; type: string; name?: string; data: unknown }>;
}
export interface Correction {
  id: string;
  fieldPath: string;
  original: unknown;
  corrected: unknown;
  source: string | null;
  reason: string;
  actorId: string;
  ruleVersion: string | null;
  createdAt: string;
}
export interface RecordDetail {
  id: string;
  vendorId: string;
  packetId: string | null;
  sourceType: string;
  sourceText: string;
  status: 'in_review' | 'approved';
  createdAt: string;
  updatedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  currentRunId: string | null;
  canonical: VendorDraft;
  runs?: Run[];
  corrections?: Correction[];
  approvalCheck?: { eligible: boolean; blockers: string[] };
}
export interface RecordSummary {
  id: string;
  vendorId: string;
  packetId: string | null;
  status: 'in_review' | 'approved';
  companyName: string | null;
  serviceCategory: string | null;
  openFlags: number;
  createdAt: string;
  approvedAt: string | null;
}
export interface Me {
  id: string;
  name: string;
  role: 'vendor' | 'staff';
  vendorId: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: any) {
    super(message);
  }
}

let token: string | null = sessionStorage.getItem('newco-token');
export const setToken = (t: string | null) => {
  token = t;
  if (t) sessionStorage.setItem('newco-token', t);
  else sessionStorage.removeItem('newco-token');
};
export const hasToken = () => !!token;

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.details);
  return json as T;
}

/** Same flattening as the server, used to know which fields need a correction reason. */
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

export function changedPaths(a: VendorDraft, b: VendorDraft): string[] {
  const fa = flatten(a);
  const fb = flatten(b);
  return [...new Set([...fa.keys(), ...fb.keys()])].filter((k) => JSON.stringify(fa.get(k) ?? null) !== JSON.stringify(fb.get(k) ?? null));
}

export const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? (v.length ? v.join(', ') : '—') : String(v));

export function formatPrice(p: PricingItem): string {
  const unit = { hourly: ' per hour', per_visit: ' per visit', flat: ' flat', quote_required: '' }[p.basis];
  if (p.basis === 'quote_required') return 'Quote required';
  const amount = p.amount === null ? 'amount missing' : `$${p.amount}${p.amountMax !== null ? `–$${p.amountMax}` : ''}`;
  const q = p.qualifier === 'starting_at' ? 'Starting at ' : p.qualifier === 'estimate_range' ? 'Estimated ' : '';
  return `${q}${amount}${unit}${p.minimum ? `, minimum ${p.minimum}` : ''}`;
}

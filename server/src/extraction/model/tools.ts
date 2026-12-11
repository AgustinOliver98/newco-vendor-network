import {z} from 'zod';
import {credentialState, policy} from '../../domain/policy.js';
import {VendorDraftSchema, type VendorDraft} from '../../domain/types.js';
import type {TraceStep} from './agent.js';

/**
 * The tool contract between the model and the server. This is the entire surface the model
 * can act through: one read-only date check and one way to hand back a draft.
 */

/** A run that has not submitted a draft after this many model turns fails (and falls back to manual). */
export const MAX_TURNS = 8;

const CheckExpiryInput = z.object({reference: z.string().nullable().optional(), expires_on: z.string()});

/** Provider-neutral tool definitions; each provider file maps them to its own API shape. */
export const TOOLS = [
    {
        name: 'check_credential_expiry',
        description: `Checks one insurance or license expiry date (YYYY-MM-DD) against the NewCo policy date (${policy.asOfDate}). Returns valid or expired. Call once per credential.`,
        schema: {
            type: 'object',
            properties: {
                reference: {type: ['string', 'null'], description: 'Evidence reference, e.g. DEMO-COI-001'},
                expires_on: {type: 'string', description: 'Expiry date as YYYY-MM-DD'},
            },
            required: ['expires_on'],
        },
    },
    {
        name: 'submit_vendor_draft',
        description: 'Submit the final structured vendor DRAFT for staff review. Call exactly once, last.',
        schema: (({
                      $schema: _ignored,
                      ...rest
                  }) => rest)(z.toJSONSchema(VendorDraftSchema, {target: 'draft-7'}) as Record<string, unknown>),
    },
];

const now = () => new Date().toISOString();

function runCheckExpiry(input: unknown) {
    const parsed = CheckExpiryInput.safeParse(input);
    if (!parsed.success) return {error: 'expires_on must be YYYY-MM-DD'};
    const {reference, expires_on} = parsed.data;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expires_on)) return {error: 'expires_on must be YYYY-MM-DD'};
    return {reference: reference ?? null, expires_on, as_of: policy.asOfDate, status: credentialState(expires_on)};
}

/**
 * Handles one tool call and records it in the trace. `result` goes back to the model;
 * `draft` is set only when the model submitted a draft that passed validation.
 */
export function handleTool(name: string, input: unknown, trace: TraceStep[]): { result: unknown; draft?: VendorDraft } {
    trace.push({at: now(), type: 'tool_call', name, data: input});
    if (name === 'check_credential_expiry') {
        const result = runCheckExpiry(input);
        trace.push({at: now(), type: 'tool_result', name, data: result});
        return {result};
    }
    if (name === 'submit_vendor_draft') {
        const parsed = VendorDraftSchema.safeParse(input);
        if (!parsed.success) {
            const result = {
                error: 'Draft failed validation; fix and resubmit.',
                issues: parsed.error.issues.slice(0, 10)
            };
            trace.push({at: now(), type: 'tool_result', name, data: result});
            return {result};
        }
        trace.push({at: now(), type: 'tool_result', name, data: {accepted: true}});
        return {result: {accepted: true}, draft: parsed.data};
    }
    const result = {error: `Unknown tool ${name}`};
    trace.push({at: now(), type: 'tool_result', name, data: result});
    return {result};
}

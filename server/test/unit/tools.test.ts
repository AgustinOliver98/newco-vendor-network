import {describe, expect, it} from 'vitest';
import {policy} from '../../src/domain/policy.js';
import {emptyDraft} from '../../src/domain/types.js';
import type {TraceStep} from '../../src/extraction/model/agent.js';
import {handleTool} from '../../src/extraction/model/tools.js';

describe('model tools: what the model can and cannot do', () => {
    it('checks a credential expiry on the server and records call + result in the trace', () => {
        const trace: TraceStep[] = [];
        const {result, draft} = handleTool('check_credential_expiry', {reference: 'R-1', expires_on: '2099-01-31'}, trace);

        expect(result).toEqual({reference: 'R-1', expires_on: '2099-01-31', as_of: policy.asOfDate, status: 'valid'});
        expect(draft).toBeUndefined();
        expect(trace.map((s) => s.type)).toEqual(['tool_call', 'tool_result']);
    });

    it('rejects an expiry date that is not YYYY-MM-DD', () => {
        const {result} = handleTool('check_credential_expiry', {expires_on: '31/01/2027'}, []);

        expect(result).toEqual({error: 'expires_on must be YYYY-MM-DD'});
    });

    it('returns validation errors to the model instead of accepting an invalid draft', () => {
        const {result, draft} = handleTool('submit_vendor_draft', {companyName: 'not sourced'}, []);

        expect(draft).toBeUndefined();
        expect(result).toMatchObject({error: 'Draft failed validation; fix and resubmit.'});
    });

    it('accepts a valid draft', () => {
        const {result, draft} = handleTool('submit_vendor_draft', emptyDraft(), []);

        expect(result).toEqual({accepted: true});
        expect(draft).toEqual(emptyDraft());
    });

    it('has no other tools: anything else is an error result', () => {
        const {result, draft} = handleTool('approve_vendor', {}, []);

        expect(result).toEqual({error: 'Unknown tool approve_vendor'});
        expect(draft).toBeUndefined();
    });
});

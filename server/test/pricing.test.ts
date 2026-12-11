import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createApp} from '../src/app.js';
import {openDb} from '../src/db.js';
import {runExtraction} from '../src/extraction/pipeline.js';
import {packet, setup, submitAsStaff} from './helpers.js';

const pick = (pricing: any[], service: string) => pricing.find((p) => p.service === service);

describe('Critical outcome 2: pricing basis and qualifiers survive extraction and saving', () => {
    let dir: string | undefined;
    afterEach(() => {
        vi.unstubAllGlobals();
        if (dir) rmSync(dir, {recursive: true, force: true});
    });

    it('keeps basis, qualifier, minimum, fees and quote-required items through save and restart', async () => {
        dir = mkdtempSync(join(tmpdir(), 'newco-'));
        const dbPath = join(dir, 'test.sqlite');
        const {app, staff, db} = await setup(dbPath);

        const hvac = await submitAsStaff(app, staff, 'VN-001');
        const garden = await submitAsStaff(app, staff, 'VN-002');
        const clean = await submitAsStaff(app, staff, 'VN-003');

        // Restart: new connection, new app, same file.
        db.close();
        const app2 = createApp(openDb(dbPath));
        const token = (await request(app2).post('/api/session').send({userId: 'staff-1'})).body.token;
        const get = async (id: string) => (await request(app2).get(`/api/records/${id}`).set({Authorization: `Bearer ${token}`}).expect(200)).body.canonical.pricing;

        const p1 = await get(hvac.id);
        expect(pick(p1, 'Standard labor')).toMatchObject({
            basis: 'hourly',
            qualifier: 'fixed',
            amount: 175,
            minimum: 'one hour',
            kind: 'rate',
            currency: 'USD',
            effectiveDate: '2026-12-01'
        });
        expect(pick(p1, 'Callout fee')).toMatchObject({basis: 'per_visit', amount: 65, kind: 'fee'});
        expect(pick(p1, 'Emergency rates')).toMatchObject({basis: 'quote_required', amount: null, qualifier: null});

        const p2 = await get(garden.id);
        expect(pick(p2, 'Maintenance')).toMatchObject({
            basis: 'per_visit',
            qualifier: 'starting_at',
            amount: 95,
            minimum: 'two visits per month'
        });
        expect(pick(p2, 'Irrigation repairs')).toMatchObject({basis: 'quote_required', amount: null});

        const p3 = await get(clean.id);
        expect(pick(p3, 'Typical clean')).toMatchObject({
            basis: 'per_visit',
            qualifier: 'estimate_range',
            amount: 290,
            amountMax: 420,
            minimum: null
        });
        expect(pick(p3, 'Typical clean').conditions).toContain('final price only after walkthrough');

        // Every pricing item keeps a verbatim source from the original packet, which is stored unchanged.
        for (const [rec, items] of [[hvac, p1], [garden, p2], [clean, p3]] as const) {
            const original = packet(rec.packetId).text;
            for (const item of items) expect(original).toContain(item.source);
        }
    });

    it('model path: guard keeps qualifiers, strips invented amounts on quote items, and records the tool trace', async () => {
        process.env.MODEL_PROVIDER = 'anthropic';
        process.env.ANTHROPIC_API_KEY = 'test-key';
        process.env.ANTHROPIC_MODEL = 'test-model';
        const text = packet('VN-002').text;
        const draftInput = {
            companyName: {value: 'Marsh Garden Demo', source: 'Marsh Garden Demo'},
            contactName: {value: 'Alex Demo', source: 'Alex Demo'},
            contactEmail: {value: 'alex@marsh-garden.example', source: 'alex@marsh-garden.example'},
            contactPhone: {value: '843-555-0102', source: '843-555-0102'},
            serviceCategory: {value: 'Landscaping', source: 'Landscaping and garden maintenance on Harbor Island'},
            serviceDescription: {
                value: 'Landscaping and garden maintenance',
                source: 'Landscaping and garden maintenance'
            },
            serviceAreas: {value: ['Harbor Island'], source: 'on Harbor Island'},
            availability: {value: 'Tuesdays and Thursdays', source: 'Tuesdays and Thursdays'},
            pricing: [
                {
                    service: 'Maintenance',
                    kind: 'rate',
                    basis: 'per_visit',
                    qualifier: 'starting_at',
                    amount: 95,
                    amountMax: null,
                    currency: 'USD',
                    minimum: 'two visits per month',
                    conditions: [],
                    effectiveDate: '2026-12-01',
                    source: 'Maintenance starts at $95 per visit, minimum two visits per month'
                },
                // A model mistake the guard must catch: an invented amount on a quote-required item.
                {
                    service: 'Irrigation repairs',
                    kind: 'rate',
                    basis: 'quote_required',
                    qualifier: null,
                    amount: 150,
                    amountMax: null,
                    currency: 'USD',
                    minimum: null,
                    conditions: [],
                    effectiveDate: null,
                    source: 'Irrigation repairs require a separate quote'
                },
            ],
            credentials: [{
                kind: 'insurance',
                reference: 'DEMO-COI-002',
                expiresOn: '2027-06-30',
                source: 'Insurance DEMO-COI-002 expires June 30, 2027',
                reviewStatus: 'verified'
            }],
            flags: [],
        };
        const replies = [
            {
                content: [{
                    type: 'tool_use',
                    id: 't1',
                    name: 'check_credential_expiry',
                    input: {reference: 'DEMO-COI-002', expires_on: '2027-06-30'}
                }]
            },
            {content: [{type: 'tool_use', id: 't2', name: 'submit_vendor_draft', input: draftInput}]},
        ];
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(replies.shift()), {status: 200}));
        vi.stubGlobal('fetch', fetchMock);

        const result = await runExtraction(text, 'auto', 'v2');
        process.env.MODEL_PROVIDER = 'fixture';

        expect(result.mode).toBe('model');
        expect(result.simulated).toBe(false);
        expect(pick(result.draft.pricing, 'Maintenance')).toMatchObject({
            qualifier: 'starting_at',
            amount: 95,
            minimum: 'two visits per month'
        });
        expect(pick(result.draft.pricing, 'Irrigation repairs').amount).toBeNull();
        expect(result.draft.credentials[0].reviewStatus).toBe('unreviewed'); // AI cannot verify
        const toolResult = result.trace.find((s) => s.type === 'tool_result' && s.name === 'check_credential_expiry');
        expect(toolResult?.data).toMatchObject({status: 'valid', as_of: '2026-12-08'});
        // The system prompt sent to the model treats the packet as untrusted data.
        const sentBody = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
        expect(sentBody.system).toMatch(/UNTRUSTED DATA/);
        expect(sentBody.messages[0].content).toContain('<vendor_packet>');
    });

    it('model failure falls back to a manual draft, never to simulated data', async () => {
        process.env.MODEL_PROVIDER = 'anthropic';
        process.env.ANTHROPIC_API_KEY = 'test-key';
        process.env.ANTHROPIC_MODEL = 'test-model';
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({error: {message: 'overloaded'}}), {status: 529})));
        const result = await runExtraction(packet('VN-001').text, 'auto', 'v2');
        process.env.MODEL_PROVIDER = 'fixture';
        expect(result.mode).toBe('manual');
        expect(result.simulated).toBe(false);
        expect(result.draft.pricing).toEqual([]);
        expect(result.draft.flags.map((f) => f.code)).toContain('model_failed');
    });
});

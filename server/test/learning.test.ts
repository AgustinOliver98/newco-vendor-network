import request from 'supertest';
import {describe, expect, it} from 'vitest';
import {setup, submitAsStaff} from './helpers.js';

describe('Learning: one reviewer correction drives a versioned rule improvement (VN-002)', () => {
    it('saves the correction with provenance, and v2 fixes the same case', async () => {
        const {app, staff} = await setup();
        // CONTROLLED MISTAKE: v1 rules have no "starting at" qualifier.
        const rec = await submitAsStaff(app, staff, 'VN-002', 'v1');
        const idx = rec.canonical.pricing.findIndex((p: any) => p.service === 'Maintenance');
        expect(rec.canonical.pricing[idx].qualifier).toBe('fixed');

        const corrected = structuredClone(rec.canonical);
        corrected.pricing[idx].qualifier = 'starting_at';
        const path = `pricing[${idx}].qualifier`;

        // A change without a reason is rejected.
        await request(app).put(`/api/records/${rec.id}/review`).set(staff).send({canonical: corrected}).expect(400);

        const saved = (await request(app).put(`/api/records/${rec.id}/review`).set(staff)
            .send({
                canonical: corrected,
                reasons: {[path]: '"starts at $95" is a floor price, not a fixed price'}
            }).expect(200)).body;
        expect(saved.corrections).toHaveLength(1);
        expect(saved.corrections[0]).toMatchObject({
            fieldPath: path, original: 'fixed', corrected: 'starting_at', ruleVersion: 'v1', actorId: 'staff-1',
            source: 'Maintenance starts at $95 per visit, minimum two visits per month',
        });
        expect(Date.parse(saved.corrections[0].createdAt)).not.toBeNaN();

        // Same packet, v2 rules: the qualifier is right without a reviewer edit.
        const rerun = (await request(app).post(`/api/records/${rec.id}/rerun`).set(staff).send({
            mode: 'fixture',
            ruleVersion: 'v2'
        }).expect(201)).body;
        expect(rerun.simulated).toBe(true);
        expect(rerun.draft.pricing.find((p: any) => p.service === 'Maintenance').qualifier).toBe('starting_at');
    });
});

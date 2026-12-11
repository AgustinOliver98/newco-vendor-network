import request from 'supertest';
import {describe, expect, it} from 'vitest';
import {setup, submitAsStaff, verifyAllCredentials} from './helpers.js';

describe('Critical outcome 3: missing or expired required credentials block approval', () => {
    it('blocks expired insurance even when the vendor claims to be insured (VN-003)', async () => {
        const {app, staff} = await setup();
        const rec = await submitAsStaff(app, staff, 'VN-003');
        const codes = rec.canonical.flags.map((f: any) => f.code);
        expect(codes).toEqual(expect.arrayContaining(['expired', 'claim_conflicts_with_evidence']));

        // Even after a reviewer marks the evidence as reviewed, an expired record cannot be approved.
        await verifyAllCredentials(app, staff, rec);
        const res = await request(app).post(`/api/records/${rec.id}/approve`).set(staff).expect(422);
        expect(res.body.details.blockers.join(' ')).toMatch(/Insurance DEMO-COI-003 expired on 2026-11-30/);
        const approved = await request(app).get('/api/approved-vendors').set(staff).expect(200);
        expect(approved.body).toHaveLength(0);
    });

    it('blocks HVAC without a verified, unexpired license; unreviewed evidence is not enough', async () => {
        const {app, staff} = await setup();
        const rec = await submitAsStaff(app, staff, 'VN-001');

        // Evidence received but not reviewed: blocked.
        const unreviewed = await request(app).post(`/api/records/${rec.id}/approve`).set(staff).expect(422);
        expect(unreviewed.body.details.blockers).toEqual(expect.arrayContaining([
            'License DEMO-HVAC-001 has not been verified by staff',
            'Insurance DEMO-COI-001 has not been verified by staff',
        ]));

        // License removed (missing) while insurance is verified: blocked.
        const noLicense = {
            ...rec.canonical,
            credentials: rec.canonical.credentials.filter((c: any) => c.kind !== 'license').map((c: any) => ({
                ...c,
                reviewStatus: 'verified'
            }))
        };
        const reasons = {
            'credentials[0].kind': 'test: remove license',
            'credentials[0].reference': 'test',
            'credentials[0].expiresOn': 'test',
            'credentials[1].kind': 'test',
            'credentials[1].reference': 'test',
            'credentials[1].expiresOn': 'test'
        };
        await request(app).put(`/api/records/${rec.id}/review`).set(staff).send({
            canonical: noLicense,
            reasons
        }).expect(200);
        const missing = await request(app).post(`/api/records/${rec.id}/approve`).set(staff).expect(422);
        expect(missing.body.details.blockers).toContain('License evidence is missing');
    });

    it('blocks a credential with no expiry date, and approves once everything is verified and valid', async () => {
        const {app, staff} = await setup();
        const rec = await submitAsStaff(app, staff, 'VN-002');
        const noExpiry = {
            ...rec.canonical,
            credentials: rec.canonical.credentials.map((c: any) => ({...c, expiresOn: null, reviewStatus: 'verified'}))
        };
        await request(app).put(`/api/records/${rec.id}/review`).set(staff)
            .send({canonical: noExpiry, reasons: {'credentials[0].expiresOn': 'test: expiry unreadable'}}).expect(200);
        const blocked = await request(app).post(`/api/records/${rec.id}/approve`).set(staff).expect(422);
        expect(blocked.body.details.blockers).toContain('Insurance DEMO-COI-002 has no expiry date');

        const fixed = {
            ...noExpiry,
            credentials: noExpiry.credentials.map((c: any) => ({...c, expiresOn: '2027-06-30'}))
        };
        await request(app).put(`/api/records/${rec.id}/review`).set(staff)
            .send({
                canonical: fixed,
                reasons: {'credentials[0].expiresOn': 'Confirmed against evidence DEMO-COI-002'}
            }).expect(200);
        await request(app).post(`/api/records/${rec.id}/approve`).set(staff).expect(200);
        const list = (await request(app).get('/api/approved-vendors').set(staff).expect(200)).body;
        expect(list.map((v: any) => v.companyName)).toEqual(['Marsh Garden Demo']);
    });
});

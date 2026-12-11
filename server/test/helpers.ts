import request from 'supertest';
import packets from '../fixtures/vendor_packets.json' with {type: 'json'};
import {createApp} from '../src/app.js';
import {openDb, seedUsers} from '../src/db.js';

export const packet = (id: string) => packets.find((p) => p.packet_id === id)!;

export async function setup(path = ':memory:') {
    process.env.MODEL_PROVIDER = 'fixture';
    const db = openDb(path);
    seedUsers(db);
    const app = createApp(db);
    const login = async (userId: string) => {
        const res = await request(app).post('/api/session').send({userId}).expect(200);
        return {Authorization: `Bearer ${res.body.token}`};
    };
    return {db, app, vendorA: await login('vendor-a'), vendorB: await login('vendor-b'), staff: await login('staff-1')};
}

/** Submits a fixture packet as staff on behalf of its vendor (fixture mode = simulated, deterministic). */
export async function submitAsStaff(app: any, staff: Record<string, string>, packetId: string, ruleVersion: 'v1' | 'v2' = 'v2') {
    const p = packet(packetId);
    const res = await request(app)
        .post('/api/records')
        .set(staff)
        .send({
            vendorId: p.vendor_id,
            packetId: p.packet_id,
            sourceType: p.source_type,
            sourceText: p.text,
            mode: 'fixture',
            ruleVersion
        })
        .expect(201);
    return res.body;
}

/** Marks every credential verified, as a reviewer would after checking the evidence. */
export async function verifyAllCredentials(app: any, staff: Record<string, string>, record: any) {
    const canonical = {
        ...record.canonical,
        credentials: record.canonical.credentials.map((c: any) => ({...c, reviewStatus: 'verified'}))
    };
    const res = await request(app).put(`/api/records/${record.id}/review`).set(staff).send({canonical}).expect(200);
    return res.body;
}

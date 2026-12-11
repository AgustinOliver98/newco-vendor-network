import packets from '../../fixtures/vendor_packets.json' with {type: 'json'};
import {DEMO_USERS, openDb, seedUsers} from '../db.js';
import {createRecord} from '../records/service.js';
import type {User} from '../domain/types.js';

/**
 * npm run seed                  -> demo vendors + users (vendor A, vendor B, staff reviewer)
 * npm run seed -- --with-packets -> also submits VN-001..VN-003 in fixture mode (simulated) for a quick demo
 */
const db = openDb();
seedUsers(db);
console.log('Seeded demo users:');
for (const u of DEMO_USERS) console.log(`  ${u.id.padEnd(9)} ${u.role.padEnd(6)} ${u.name}`);

if (process.argv.includes('--with-packets')) {
    const staff: User = {id: 'staff-1', name: 'Riley Reviewer', role: 'staff', vendorId: null};
    for (const p of packets) {
        const exists = db.prepare('SELECT 1 FROM records WHERE packet_id = ?').get(p.packet_id);
        if (exists) continue;
        const rec = await createRecord(db, staff, {
            vendorId: p.vendor_id,
            packetId: p.packet_id,
            sourceType: p.source_type,
            sourceText: p.text,
            mode: 'fixture',
            ruleVersion: 'v2',
        });
        console.log(`Submitted ${p.packet_id} -> ${rec.id} (fixture mode, simulated)`);
    }
}

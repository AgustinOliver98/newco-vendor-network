import packets from '../../fixtures/vendor_packets.json' with {type: 'json'};
import {extractDeterministic} from '../extraction/deterministic.js';
import {guardDraft} from '../extraction/guard.js';

/** Before/after on the corrected case (VN-002) using the deterministic rule set. SIMULATED: no model involved. */
const packet = packets.find((p) => p.packet_id === 'VN-002')!;
console.log('SIMULATED (deterministic fixture rules, no model)\n');
console.log(`Packet ${packet.packet_id}: "${packet.text.match(/Maintenance starts at[^.]*\./)?.[0]}"\n`);
for (const version of ['v1', 'v2'] as const) {
    const draft = guardDraft(extractDeterministic(packet.text, version), packet.text);
    const item = draft.pricing.find((p) => p.service === 'Maintenance')!;
    console.log(`${version}: amount=${item.amount} basis=${item.basis} qualifier=${item.qualifier} minimum="${item.minimum}"`);
}

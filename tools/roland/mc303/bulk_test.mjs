// The files for the bulk receive test with the user (queue row 56a; docs/devices/roland-mc303.md "Row 56a", the test
// for a later sitting): from a full backup (mc303live.py backup), in the order the unit sends its own bulk dump.
//   node tools/roland/mc303/bulk_test.mjs re/roland/mc303/backup/<before> re/roland/mc303/probe/bulktest
// writes <out>/rps30.syx (RPS set 30 only: its 16 pads, pad 1 changed to phrase E-01 on part P-R, or to E-02 when it
// already is E-01) and <out>/whole.syx (the whole sequencer memory as backed up: to put everything back).
import fs from 'node:fs';
import path from 'node:path';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) { console.log('usage: node tools/roland/mc303/bulk_test.mjs <backup folder> <out folder>'); process.exit(1); }
const split = (b) => { const o = []; let s = -1; for (let i = 0; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { o.push(Uint8Array.from(b.subarray(s, i + 1))); s = -1; } } return o; };
const checksum = (body) => (128 - (body.reduce((a, x) => a + x, 0) % 128)) % 128;
const join = (msgs) => Buffer.concat(msgs.map((m) => Buffer.from(m)));
const read = (f) => split(fs.readFileSync(path.join(dir, `${f}.syx`))).filter((m) => m[5] === 0x12);
fs.mkdirSync(out, { recursive: true });

// RPS set 30 (11 1D pp 00): pad 1 changed, the other 15 as they are
const rps = read('seq_rps_set').filter((m) => m[6] === 0x11 && m[7] === 0x1d);
if (rps.length !== 16) throw new Error(`RPS set 30: ${rps.length} messages in the backup, 16 expected`);
const pad1 = rps.find((m) => m[8] === 0);
const isE01 = pad1[10] === 1 && pad1[11] === 0 && pad1[12] === 0 && pad1[13] === 0 && pad1[14] === 0;
const data = [1, 0, 0, 0, isE01 ? 1 : 0, 1]; // kind 1 (RPS phrase), E-01 or E-02, part P-R
const body = [0x11, 0x1d, 0x00, 0x00, ...data];
const changed = Uint8Array.from([0xf0, 0x41, pad1[2], 0x00, 0x03, 0x12, ...body, checksum(body), 0xf7]);
fs.writeFileSync(path.join(out, 'rps30.syx'), join(rps.map((m) => (m === pad1 ? changed : m))));

// the whole memory, in the unit's own order (the pattern sets as the manual's request returns them: 7 bytes on the
// last pad; the editor's own Send sends all 11)
const whole = ['seq_variation_setup', 'seq_rps_set', 'seq_pattern_set', 'seq_song_setup', 'seq_pattern_setup', 'seq_song', 'seq_user_pattern'].flatMap(read);
fs.writeFileSync(path.join(out, 'whole.syx'), join(whole));
console.log(`rps30.syx: 16 messages (pad 1 -> ${isE01 ? 'E-02' : 'E-01'} on P-R); whole.syx: ${whole.length} messages`);

// Dave Smith Instruments Pro 2 (js/devices/defs/dsi-pro2.js, data dsi-pro2-data.js generated from its OS 1.4.0.1):
// every named byte owned once with its NRPN, the 1024-byte program and 172-byte globals messages, the sequencer's step
// addressing (values, slew / tie, on / rest bits), the name, the translator; and, when the OS is in re/, the data held
// to the OS's NRPN and descriptor tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P from '../js/devices/defs/dsi-pro2.js';
import { PROGRAM, UNNAMED } from '../js/devices/defs/dsi-pro2-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const prog = def.objects.find((o) => o.key === 'program');
const k = (key) => prog.params.find((p) => p.key === key);

test('Pro 2 program: named bytes owned once, NRPNs unique; the unnamed bytes and the steps make up the rest', () => {
  const owner = new Map();
  for (const p of P.MAIN_PARAMS) { assert.ok(!owner.has(p.offset), `${p.key}`); owner.set(p.offset, p.key); }
  const nrpns = new Set();
  for (const p of P.MAIN_PARAMS) if (p.nrpn != null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  const covered = new Set([...owner.keys(), ...UNNAMED.map((u) => u[0])]);
  for (let b = 378; b < 398; b++) covered.add(b); // the name
  for (const p of P.STEP_PARAMS) covered.add(p.offset);
  for (let b = 0; b < 1024; b++) assert.ok(covered.has(b), `byte ${b} has no place`);
  assert.equal(k('p0').options[24][1], 'C2');
  assert.deepEqual(k('p159').options.at(-1), [184, 'Seq Out 2 CC 74'], 'destinations 0-184 (OS 1.4)');
  assert.deepEqual(k('p398').options.at(-1), [185, 'Seq Note'], 'track 1 adds Seq Note');
});

test('Pro 2 steps: 16 tracks x 16 steps; tracks 9-16 are steps 17-32 of 1-8; slew / tie and the on bits', () => {
  assert.equal(k('t1s1v').offset, 512); assert.equal(k('t8s16v').offset, 639); assert.equal(k('t9s1v').offset, 640); assert.equal(k('t16s16v').offset, 767);
  assert.deepEqual([k('t1s1slew').offset, k('t9s1slew').offset, k('t2s1slew').offset], [430, 446, 784], 'track 1 slews at 430-461; the others share their tie byte');
  const d = P.initProgram();
  k('t2s3slew').set(d, 100); k('t2s3tie').set(d, 1);
  assert.equal(d[512 + 16 + 2 + 256], 0x80 | 100);
  k('t3s10on').set(d, 1);
  assert.equal(d[478 + 2 + 8] & (1 << 1), 2, 'track 3 step 10: byte 486 + track, bit 1');
  const msgs = prog.sendParam(k('t3s10on'), 1, d, { channel: 0 });
  assert.deepEqual(msgs.slice(0, 3), [[0xb0, 0x63, (414 >> 7) & 0x7f], [0xb0, 0x62, 414 & 0x7f], [0xb0, 0x06, 0]], 'byte 488 by its NRPN (404-435 = bytes 478-509)');
  assert.deepEqual(msgs[3], [0xb0, 0x26, d[488]], 'the whole byte');
});

test('Pro 2 messages: 1178 / 1176-byte programs, the name, 172 globals', () => {
  const d = P.initProgram();
  assert.equal(prog.name(d), 'Basic Program');
  P.setName(d, 'Twenty Character Nm!');
  assert.equal(prog.name(d), 'Twenty Character Nm!');
  const f = P.programFrame(d, 7, 98);
  assert.equal(f.length, 1178); assert.equal(P.editFrame(d).length, 1176);
  assert.deepEqual(P.decodeProgram(f), { bank: 7, prog: 98, data: d });
  const sim = def.simulate();
  const g = sim.handle(P.requestGlobals())[0];
  assert.equal(g.length, 4 + 172 + 1);
  assert.equal(P.decodeGlobals(g).length, 172);
  assert.equal(def.objects.find((o) => o.key === 'global').params.find((p) => p.key === 'paramSend').options[2][1], 'NRPN', 'Off, CC, NRPN (the OS)');
});

test('Pro 2 translator: the whole program in the family; a voice through the common model', () => {
  const d = P.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(1024)).data, d);
  assert.ok(prog.fromCommon({ ...c, extra: undefined }, d).report.mapped.includes('cutoff'));
});

const OS = 're/sequential/pro2/fw/Pro2_Main_1.4.0.1.syx';
test('Pro 2 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Pro 2 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  const n2p = (n) => u.readUInt16LE(0x44a94 + 2 * n);
  const max = (p) => u.readUInt16LE(0x45c54 + 12 * p), def = (p) => u.readUInt16LE(0x45c54 + 12 * p + 2);
  for (const [byte, n, , , d, m] of PROGRAM) {
    if (n != null) assert.equal(n2p(n), byte, `NRPN ${n}`);
    assert.equal(m, max(byte), `byte ${byte} max`);
    assert.equal(d, def(byte), `byte ${byte} default`);
  }
  for (const p of P.STEP_PARAMS) if (p.group === 'Step Values') assert.equal(n2p(p.nrpn), p.offset);
});

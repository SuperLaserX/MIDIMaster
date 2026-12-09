// Dave Smith Instruments Prophet 12 (js/devices/defs/dsi-prophet12.js, data dsi-prophet12-data.js generated from its
// OS 1.4.2.3): both layers' named bytes owned once (layer B at +512, NRPN + 512, the A-only split and A / B mode), the
// names, the 1024-byte program and 26-byte globals messages, the translator; and, when the OS is in re/, the data held
// to the OS's NRPN and descriptor tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P from '../js/devices/defs/dsi-prophet12.js';
import { PROGRAM, UNNAMED } from '../js/devices/defs/dsi-prophet12-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const prog = def.objects.find((o) => o.key === 'program');
const k = (key) => prog.params.find((p) => p.key === key);

test('Prophet 12 program: two layers, bytes and NRPNs owned once, every byte placed', () => {
  const bytes = new Set(), nrpns = new Set();
  for (const p of P.PARAMS) {
    assert.ok(!bytes.has(p.offset), p.key); bytes.add(p.offset);
    if (p.nrpn != null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  }
  for (const layer of [0, 1]) {
    for (let b = 0; b < 443; b++) {
      const placed = bytes.has(512 * layer + b) || UNNAMED.some((x) => x[0] === b) || (b >= 402 && b < 422) || (layer === 1 && [424, 425].includes(b));
      assert.ok(placed, `layer ${layer} byte ${b}`);
    }
  }
  assert.deepEqual([k('b0').offset, k('b0').nrpn], [512, 512]);
  assert.equal(k('b424'), undefined, 'the split point is layer A only');
  assert.equal(k('a0').options[24][1], 'C2');
});

test('Prophet 12 messages, names and globals', () => {
  const d = P.initProgram();
  assert.equal(prog.name(d), 'Basic Program');
  const d2 = prog.nameField[1].set(d, 'Pad Layer');
  assert.equal(prog.nameField[1].get(d2), 'Pad Layer');
  assert.equal(prog.nameField[0].get(d2), 'Basic Program');
  assert.equal(prog.nameField[1].send(d2, { channel: 0 })[0][2], (995 >> 7) & 0x7f, 'layer B name NRPN 995+');
  const f = P.programFrame(d2, 7, 98);
  assert.equal(f.length, 1178);
  assert.deepEqual(P.decodeProgram(f).data, d2);
  const g = def.simulate().handle(P.requestGlobals())[0];
  assert.equal(g.length, 4 + 26 + 1);
});

test('Prophet 12 translator', () => {
  const d = P.initProgram();
  const c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(1024)).data, d);
  assert.ok(prog.fromCommon({ ...c, extra: undefined }, d).report.mapped.includes('cutoff'));
});

const OS = 're/sequential/prophet12/fw/Prophet12_Keyboard_OS1.4.2.3-ReadMe/P12_Keyboard_Main_1.4.2.3.syx';
test('Prophet 12 data against its OS tables (when re/ has the OS)', { skip: !fs.existsSync(OS) && 'no Prophet 12 OS in re/' }, () => {
  const u = unpackOs(fs.readFileSync(OS));
  for (const [byte, n, , , d, m] of PROGRAM) {
    if (n != null) assert.equal(u.readUInt16LE(0x71840 + 2 * n), byte, `NRPN ${n}`);
    assert.equal(m, u.readUInt16LE(0x68ac0 + 12 * byte), `byte ${byte} max`);
    assert.equal(d, u.readUInt16LE(0x68ac0 + 12 * byte + 2), `byte ${byte} default`);
  }
  const gmap = (n) => u.readUInt16LE(0x717fc + 2 * (n - 1024));
  const want = [...Array.from({ length: 21 }, (_, i) => i), 30, 31, 32, 33, 34];
  for (const p of def.objects.find((o) => o.key === 'global').params) assert.equal(gmap(p.nrpn), want[p.offset], p.key);
});

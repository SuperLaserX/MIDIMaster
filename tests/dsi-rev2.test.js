// Sequential Prophet Rev2 (js/devices/defs/dsi-rev2.js, data dsi-rev2-data.js generated from its OS 1.2.5): both layers'
// bytes owned once (layer B at +1024, NRPN + 2048; A/B Mode, Split Point and the edit layer layer A's only), every byte
// of the 2048 a parameter, a name character or kept with what the OS does with it; the clamp, format upgrade and loads as
// the OS does them (held to the OS itself by tools/sequential/check_rev2.mjs); the dump framing (2048 bytes packed, the
// last two data bytes not sent), the poly and gated sequencers, the names, messages, globals, identity and the
// translator; and, when the OS is in re/, the data held to the OS's NRPN and descriptor tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as R from '../js/devices/defs/dsi-rev2.js';
import { PROGRAM, KEPT, DESCRIPTOR, LISTS, GLOBALS as GROWS, NAME_DEFAULT } from '../js/devices/defs/dsi-rev2-data.js';
import { packMS } from '../js/devices/defs/dsi-common.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';
import { formatParam } from '../js/core/model/memmap.js';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const k = (key) => prog.params.find((p) => p.key === key);

test('Prophet Rev2 program: two layers, bytes and NRPNs owned once, every byte placed', () => {
  const owner = new Map(), nrpns = new Set();
  for (const p of R.PARAMS) {
    if (p.bitByte == null && !p.key.endsWith('seqLength')) { assert.ok(!owner.has(p.offset), p.key); owner.set(p.offset, p.key); }
    if (p.nrpn != null && p.bitByte == null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  }
  for (const p of R.PARAMS.filter((q) => q.bitByte != null)) owner.set(p.offset, owner.get(p.offset) || p.key);
  const kept = new Set(KEPT.map((r) => r[0]));
  for (const layer of [0, 1]) {
    for (let b = 0; b < 1024; b++) {
      const at = 1024 * layer + b;
      const placed = owner.has(at) || kept.has(b) || (b >= 235 && b < 255) || (layer === 1 && R._test.A_ONLY.includes(b));
      assert.ok(placed, `layer ${layer} byte ${b}`);
      assert.ok(!(owner.has(at) && kept.has(b)), `byte ${b} both named and kept`);
    }
  }
  for (const [b, , , , why] of KEPT) assert.ok(why.length > 40, `kept parameter ${b} has its reason`);
  assert.deepEqual([k('b0').offset, k('b0').nrpn], [1024, 2048]);
  assert.equal(k('b231'), undefined, 'A/B Mode is one setting');
  assert.equal(k('a0').options[24][1], 'C2');
  assert.equal(k('a233').readOnly, true, 'the format is shown, not sent');
  assert.equal(k('a231').options[2][1], 'Split A|B');
  assert.equal(k('a232').options[60][1], 'C3', 'the split point names C3 as the Rev2 shows it');
  assert.deepEqual(PROGRAM.length, 209);
});

test('Prophet Rev2 values: the OS texts, limits and texts that follow other values', () => {
  assert.equal(k('a130').min, 30, 'BPM 30-250');
  assert.equal(formatParam(k('a2'), 0), '-50');
  assert.equal(formatParam(k('a32'), 0), '-127');
  assert.deepEqual(k('a115').options.map(([, t]) => t).slice(0, 4), ['Off', 'Delay Mono', 'DDL Stereo', 'BBD Delay']);
  const d = R.initProgram();
  // LFO 1 Freq: numbers, or the sync steps with LFO 1 Sync on
  assert.equal(k('a53').dynamic(d).options, undefined);
  d[69] = 1;
  assert.equal(k('a53').dynamic(d).options[0][1], '32 Steps');
  // a gated track with an oscillator pitch as its destination shows notes
  assert.equal(k('a140').dynamic(d).options[127][1], 'Rest');
  d[111] = 1;
  assert.equal(k('a140').dynamic(d).options[1][1], 'C0+ (1)');
  // FX Param 1 / 2's names follow FX Type
  d[115] = 10;
  assert.deepEqual([k('a118').dynamic(d).label, k('a119').dynamic(d).label], ['Reverb Time', 'Reverb Tone']);
  d[115] = 11;
  assert.equal(k('a119').dynamic(d).format(0), 'Off');
  d[115] = 1; d[120] = 1;
  assert.equal(k('a118').dynamic(d).label, 'Sync Time');
  for (const p of R.PARAMS) if (p.options) for (const [, t] of p.options) assert.ok(t !== '', p.key);
  assert.equal(LISTS.length > 20, true);
});

test('Prophet Rev2 OS functions: clamp, upgrade, load', () => {
  const d = R.initProgram();
  d[2] = 120; d[130] = 10; d[1024 + 130] = 251;
  R.clampProgram(d);
  assert.deepEqual([d[2], d[130], d[1024 + 130]], [50, 120, 120]);
  // format 0: synced LFO 1 at 40 with Time Sig 0 -> 18 (step 4 of the old table); FX Type 13 -> 14
  const u = R.initProgram();
  u[233] = 0; u[69] = 1; u[53] = 40; u[131] = 0; u[115] = 5; u[1024 + 69] = 1; u[1024 + 53] = 9; u[1024 + 131] = 0;
  R.upgradeProgram(u);
  assert.deepEqual([u[53], u[115], u[1024 + 53], u[233], u[1024 + 233]], [18, 6, 63, 3, 3]);
  // a tie on step 1 is cleared by a load; the stored program keeps it
  const t = R.initProgram();
  t[256] = 60 | 0x80;
  assert.equal(R.storeProgram(Uint8Array.from(t))[256], 60 | 0x80);
  assert.equal(R.takeStored(Uint8Array.from(t))[256], 60);
  assert.equal(R.loadProgram(Uint8Array.from(t))[256], 60);
});

test('Prophet Rev2 dumps: 2048 bytes packed, the last two data bytes not sent; words 2044-2047 by NRPN', () => {
  const d = R.initProgram();
  for (let i = 0; i < 2048; i++) d[i] = (i * 53) & 0xff;
  const f = R.editFrame(d);
  assert.equal(f.length, 2344);
  assert.deepEqual(f.slice(4, -1), packMS(Array.from(d)).slice(0, 2339));
  assert.equal(f[2340], 12, 'the last header carries bit 7 of words 2046 / 2047');
  const back = R.decodeProgram(f).data;
  assert.deepEqual(Array.from(back.subarray(0, 2046)), Array.from(d.subarray(0, 2046)));
  assert.deepEqual([back[2046] >> 7, back[2047] >> 7], [d[2046] >> 7, d[2047] >> 7]);
  const p = R.programFrame(d, 4, 127);
  assert.ok(R.isProgram(p) && p.length === 2346 && p[4] === 4 && p[5] === 127);
  assert.deepEqual(R.tailNrpns(d, { channel: 0 }).filter((m) => m[1] === 0x62).map((m) => m[2]), [3088, 3089, 3090, 3091].map((n) => n & 127));
  const all = prog.sendAll.build(d, { channel: 0 });
  assert.equal(all.length, 1 + 16);
  const store = prog.slots.store(2, 5, { channel: 0 }, d);
  assert.equal(store.length, 8 + 2, 'words 2046-2047 by NRPN, the primer for 2044-2045, then the program dump');
  assert.deepEqual(store[9].slice(0, 6), [0xf0, 0x01, 0x2f, 0x02, 2, 5]);
  assert.deepEqual([store[8][1], store[8][2340], store[8][2341], store[8].length], [0x7d, d[2044] & 127, d[2045] & 127, 2343]);
  assert.deepEqual(prog.slots.recall(5, 9, { channel: 2 }), [[0xb2, 0x20, 5], [0xc2, 9]]);
});

test('Prophet Rev2 poly sequencer: notes, ties, rests, the length', () => {
  const d = R.initProgram();
  assert.equal(R.sequenceLength(d), 7, 'the Basic Program\'s demo sequence');
  assert.deepEqual(R.readSequence(d).map((s) => s.tie), [false, false, true, true, false, false, true]);
  const tie = k('as10tie'), note = k('as10n3'), vel = k('as10v1');
  tie.set(d, 1);
  for (let lane = 0; lane < 6; lane++) assert.equal(d[R.noteAt(0, lane, 9)] >> 7, 1);
  note.set(d, 64);
  assert.equal(d[R.noteAt(0, 2, 9)], 64 | 0x80, 'the note keeps the tie bit');
  vel.set(d, 0);
  assert.equal(formatParam(vel, 0), 'Rest');
  k('aseqLength').set(d, 12);
  assert.equal(R.sequenceLength(d), 12);
  assert.equal(tie.send(1, { channel: 0 }, d).length, 24, 'a tie goes to all six lanes');
  assert.equal(k('bs1n1').nrpn, 2048 + 276);
  assert.equal(k('as64v6').nrpn, 1043);
});

test('Prophet Rev2 names, globals, identity, requests', () => {
  const d = R.initProgram();
  assert.equal(R.nameOf(d), NAME_DEFAULT.trim());
  R.setName(d, 'Lead Pad', 1);
  assert.equal(String.fromCharCode(...d.subarray(1024 + 235, 1024 + 243)), 'Lead Pad');
  const msgs = prog.nameField[1].send(d, { channel: 0 }, R.initProgram());
  assert.equal(msgs[0][2], (2048 + 256) >> 7, 'layer B name character 1: NRPN 2304');
  assert.equal(R.GLOBALS.length, 34);
  assert.equal(R.GLOBALS.find((p) => p.number === 2).options[0][1], 'All');
  assert.equal(R.GLOBALS.find((p) => p.number === 16).options[16][1], '17.');
  assert.ok(R.GLOBALS.filter((p) => p.readOnly).every((p) => p.number === 10 || p.number >= 28));
  const m = glob.sendParam(R.GLOBALS.find((p) => p.number === 2), 5, new Uint8Array(34), { channel: 0 });
  assert.deepEqual(m.map((x) => x[1]), [0x63, 0x62, 0x26, 0x06], 'LSB before MSB');
  const reply = [0xf0, 0x01, 0x2f, 0x0f, ...GROWS.map((r) => r[4]), 0xf7];
  assert.ok(R.isGlobals(reply));
  assert.equal(R.decodeGlobals(reply)[1], 50);
  assert.ok(def.identity(R.identityReply(0x7f)));
  assert.equal(def.describeIdentity(R.identityReply(0x7f)), 'Prophet Rev2 (main OS 1.2.5)');
  assert.ok(def.isRequest(R.requestProgram(7, 127)) && def.isRequest(R.requestEdit()) && def.isRequest(R.requestGlobals()));
  assert.ok(def.recognise(R.programFrame(d, 0, 0)) && def.recognise(R.editFrame(d)) && !def.recognise(reply));
  assert.ok(def.isOwn(reply));
  const items = def.libraryItems([R.programFrame(d, 1, 2), R.editFrame(d)]);
  assert.deepEqual(items.map((i) => i.label), ['Program U2 P002', 'Edit buffer']);
  assert.equal(def.fullDump.length, 8 * 128 + 1);
});

test('Prophet Rev2 demo mode answers in its own framing', () => {
  const sim = R._test.simulate();
  const d = R.initProgram();
  R.setName(d, 'Stored');
  sim.handle(R.programFrame(d, 3, 4));
  const r = sim.handle(R.requestProgram(3, 4))[0];
  assert.equal(R.nameOf(R.decodeProgram(r).data), 'Stored');
  assert.ok(R.isEdit(sim.handle(R.requestEdit())[0]));
  assert.ok(R.isGlobals(sim.handle(R.requestGlobals())[0]));
});

test('Prophet Rev2 translator: layer A to the common model and back', () => {
  const d = R.initProgram();
  d[22] = 82; d[23] = 64; d[26] = 1; d[123] = 1; R.setName(d, 'Common');
  const c = R._test.toCommon(d);
  assert.equal(c.name, 'Common');
  assert.equal(c.filter.slope, 24);
  assert.equal(c.voice.mode, 'mono');
  const back = R._test.fromCommon(c, R.initProgram());
  assert.deepEqual(Array.from(back.data), Array.from(d), 'same family: the whole program');
  const foreign = R._test.fromCommon({ name: 'Other', osc: [{ wave: 'pulse', semitone: 12 }], filter: { cutoff: 0.5, resonance: 0.25, slope: 12 }, amp: { level: 1 } }, R.initProgram());
  assert.deepEqual([foreign.data[4], foreign.data[0], foreign.data[22], foreign.data[26], foreign.data[28]], [4, 36, 82, 0, 127]);
  assert.equal(R.nameOf(foreign.data), 'Other');
});

test('Prophet Rev2 data against its OS tables (when the OS is in re/)', () => {
  const path = 're/sequential/rev2/fw/Rev2_OS_1.2.5/Rev2_Main_1.2.5.0.0.syx';
  if (!fs.existsSync(path)) return;
  const u = unpackOs(fs.readFileSync(path));
  for (let p = 0; p < 1024; p++) {
    assert.equal(DESCRIPTOR.max[p], u.readUInt16LE(0xd69a4 + 4 * p), `max ${p}`);
    assert.equal(DESCRIPTOR.def[p], u.readUInt16LE(0xd69a4 + 4 * p + 2), `default ${p}`);
  }
  // every NRPN the editor sends maps back to its parameter in the OS's table (layer B: NRPN - 2048)
  for (const p of R.PARAMS) {
    if (p.nrpn == null) continue;
    const n = p.nrpn % 2048;
    assert.equal(u.readUInt16LE(0xdf4c4 + 2 * n), p.offset % 1024, `${p.key} NRPN ${p.nrpn}`);
  }
  for (const g of R.GLOBALS) if (g.nrpn != null) assert.equal(u.readUInt16LE(0xdf46c + 2 * (g.nrpn - 4096)), g.number, `global ${g.number}`);
});

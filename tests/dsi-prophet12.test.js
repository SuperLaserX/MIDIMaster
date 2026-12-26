// Dave Smith Instruments Prophet 12 (js/devices/defs/dsi-prophet12.js, data dsi-prophet12-data.js generated from its
// OS 1.4.2.3): both layers' bytes owned once (layer B at +512, NRPN + 512; Split Point and A / B Mode one setting for
// both layers' copies), every byte of the 1024 a parameter, the name or kept with what the OS does with it; the format
// upgrade, clamp and lock length as the OS does them (held to the OS itself by tools/sequential/check_p12.mjs); the
// names (characters 18-19 by the edit buffer), messages, globals, identity and the translator; and, when the OS is in
// re/, the data held to the OS's NRPN and descriptor tables.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as P from '../js/devices/defs/dsi-prophet12.js';
import { PROGRAM, KEPT, DESCRIPTOR, LIMITS } from '../js/devices/defs/dsi-prophet12-data.js';
import { unpackOs } from '../tools/sequential/check_dsi_tables.mjs';

const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const k = (key) => prog.params.find((p) => p.key === key);

test('Prophet 12 program: two layers, bytes and NRPNs owned once, every byte placed', () => {
  const owner = new Map(), nrpns = new Set();
  for (const p of P.PARAMS) {
    if (p.bitByte == null) assert.ok(!owner.has(p.offset), p.key);
    owner.set(p.offset, p.key);
    if (p.nrpn != null && p.bitByte == null) { assert.ok(!nrpns.has(p.nrpn), `NRPN ${p.nrpn}`); nrpns.add(p.nrpn); }
  }
  const kept = new Set(KEPT.map((r) => r[0]));
  for (const layer of [0, 1]) {
    for (let b = 0; b < 512; b++) {
      const at = 512 * layer + b;
      const placed = owner.has(at) || kept.has(b) || (b >= 402 && b < 422) || (layer === 1 && P._test.A_ONLY.includes(b));
      assert.ok(placed, `layer ${layer} byte ${b}`);
      assert.ok(!(owner.has(at) && kept.has(b)), `byte ${b} both named and kept`);
    }
  }
  for (const [b, , , , why] of KEPT) assert.ok(why.length > 40, `kept byte ${b} has its reason`);
  assert.deepEqual([k('b0').offset, k('b0').nrpn], [512, 512]);
  assert.equal(k('b424'), undefined, 'the split point is one setting');
  assert.equal(k('a0').options[24][1], 'C2');
  assert.ok(k('a293').readOnly && k('a301').readOnly && k('a440').readOnly, 'format, lock length and master volume shown, not sent');
});

test('Prophet 12 limits, one split point, the locked notes', () => {
  assert.equal(k('a256').min, 30, 'BPM 30-250');
  assert.equal(k('a338').min, 1, 'a locked velocity 1-127');
  assert.equal(LIMITS[256].min, 30);
  const d = P.initProgram();
  k('a424').set(d, 72); k('a425').set(d, 2);
  assert.deepEqual([d[424], d[936], d[425], d[937]], [72, 72, 2, 2]);
  // step 7: a note (bits 0-6) and a rest (bit 7) in one byte, sent whole; the lock length follows the notes
  assert.equal(P.lockLength(d, 0), 1);
  const rest = k('a312r'), note = k('a312');
  assert.equal(rest.get(d), 1);
  rest.set(d, 0); rest.after(d, 0);
  assert.equal(d[301], 7);
  note.set(d, 64);
  assert.equal(d[312], 64);
  assert.deepEqual(prog.sendParam(note, 64, d, { channel: 0 }).map((m) => m[2]), [(307 >> 7) & 127, 307 & 127, 0, 64], 'NRPN 307, the whole byte');
  rest.set(d, 1); rest.after(d, 1);
  assert.deepEqual([d[312], d[301]], [64 | 0x80, 1]);
  assert.equal(note.options[120][1], 'C10');
});

test('Prophet 12 format upgrade and clamp, as the OS (0x9D002FDC, 0x9D00631C)', () => {
  const d = P.initProgram();
  d[293] = 0; d[238] = 41; d[222] = 200; d[196] = 41; d[174] = 10; d[239] = 30; d[124] = 1; d[120] = 9;
  d[512 + 293] = 2; d[512 + 124] = 0; d[512 + 120] = 9; d[512 + 238] = 14; d[512 + 259] = 1;
  const u = P.upgradeProgram(Uint8Array.from(d));
  assert.equal(u[222], 55, 'format 0: a Pan destination amount turned around');
  assert.equal(u[174], 245, 'format 0, envelope 3: the OS writes 174');
  assert.equal(u[238], 42 + 1 + 4 + 0, 'destinations renumbered (format 0-1: +1 above 24; 0-2: +1 above 13, +4 above 25)');
  assert.deepEqual([u[124], u[120], u[116]], [0, 0, 127], 'format 0-1: the delay filters reset');
  assert.deepEqual([u[306], u[307], u[338], u[301], u[300]], [60, 255, 100, 1, 0], 'format 0-1: the locked notes reset');
  assert.equal(u[512 + 120], 0, 'format 2: Lowpass mode keeps the highpass at 0');
  assert.equal(u[512 + 238], 15, 'format 2: +1 above 13');
  assert.equal(u[512 + 259], 11, 'format 2: voices 1 -> 11');
  assert.deepEqual([u[293], u[805]], [3, 3]);
  const c = Uint8Array.from(P.initProgram()); c[0] = 200; c[256] = 10; c[512 + 256] = 251; c[440] = 200;
  P.clampProgram(c);
  assert.deepEqual([c[0], c[256], c[768], c[440]], [DESCRIPTOR.def[0], 120, DESCRIPTOR.def[256], 200], 'over the maximum -> default, BPM < 30 -> 120, 435+ untouched');
});

test('Prophet 12 messages, names and globals', () => {
  const d = P.takeProgram(P.initProgram());
  assert.equal(prog.name(d), 'Basic Program');
  const d2 = prog.nameField[1].set(d, 'Pad Layer');
  assert.equal(prog.nameField[1].get(d2), 'Pad Layer');
  assert.equal(prog.nameField[0].get(d2), 'Basic Program');
  const sent = prog.nameField[1].send(d2, { channel: 0 }, d);
  assert.equal(sent[0][2], (995 >> 7) & 0x7f, 'layer B name NRPN 995+');
  assert.ok(sent.every((m) => m[0] === 0xb0), 'characters 1-17 and 20 by NRPN');
  const d3 = prog.nameField[0].set(d, 'Basic Program     XY');
  const s3 = prog.nameField[0].send(d3, { channel: 0 }, d);
  assert.equal(s3.length, 1, 'characters 18-19 (NRPN 500 / 501 load a layer) as the edit buffer');
  assert.ok(P.isEdit(s3[0]));
  assert.ok(P._test.LAYER_LOADS.includes(500) && P._test.LAYER_LOADS.includes(1013));
  const f = P.programFrame(d2, 7, 98);
  assert.equal(f.length, 1178);
  assert.deepEqual(P.decodeProgram(f).data, d2);
  assert.deepEqual(P.decodeProgram(P.editFrame(d2)).data, d2);
  const sim = def.simulate();
  const g = sim.handle(P.requestGlobals())[0];
  assert.equal(g.length, 4 + 26 + 1);
  assert.equal(P.decodeGlobals(g).length, 26 + 320);
  // the MIDI channel: value LSB before MSB
  const ch = glob.params.find((p) => p.number === 2);
  assert.deepEqual(glob.sendParam(ch, 5, null, { channel: 0 }).map((m) => m[1]), [99, 98, 38, 6]);
  const id = sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0];
  assert.deepEqual(id, P._test.identityReply(0x7f));
  assert.equal(def.describeIdentity(id), 'Prophet 12 (main OS 1.4.2)');
});

test('Prophet 12 playlist (5D / 5C)', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['program', 'tuning', 'global'], 'the playlist is on the Global page (device settings)');
  const pls = glob.params.filter((x) => x.key.startsWith('pl'));
  assert.equal(pls.length, 320, '4 playlists x 10 sets x 4 programs: bank and program');
  const d = P.initPlaylist();
  assert.deepEqual([d[0], d[1], d[80], d[81], d[83]], [0, 0, 1, 40, 0], 'an empty flash: playlist n banks n - 1, programs counting 0-40');
  const f = P.playlistFrame(d);
  assert.ok(P.isPlaylist(f) && f.length === 325);
  const bad = Uint8Array.from(d); bad[2] = 9; bad[3] = 120;
  const back = P.decodePlaylist(P.playlistFrame(bad));
  assert.deepEqual([back[2], back[3]], [0, 0], 'a bank over 8 / a program over 98 taken as 0');
  const p = pls.find((x) => x.key === 'pl2_3_4p');
  assert.equal(p.offset, 26 + 2 * (40 + 4 * 2 + 3) + 1, 'playlist 2, set 3, program 4 (after the 26 globals)');
  assert.ok(p.options.length === 99 && typeof p.dynamic === 'function', 'a program picker');
  const sim = def.simulate();
  sim.handle(P.playlistFrame(bad));
  assert.deepEqual(sim.handle(P.requestPlaylist())[0], P.playlistFrame(back));
  const g = P.decodePlaylistInto(P.playlistFrame(bad), P.decodeGlobals(sim.handle(P.requestGlobals())[0]));
  assert.equal(g.length, 346);
  assert.deepEqual(Array.from(g.subarray(26)), Array.from(back));
  assert.deepEqual(glob.sendAll.build(g), P.playlistFrame(back));
  assert.equal(glob.sendParam(p, 3, g, { channel: 0 }), null, 'no NRPN: the playlist goes whole');
  assert.ok(def.isRequest(P.requestPlaylist()) && def.fullDump.some((s2) => s2.accept(P.playlistFrame(d))));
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
  const max = (p) => u.readUInt16LE(0x68ac0 + 12 * p), dflt = (p) => u.readUInt16LE(0x68ac0 + 12 * p + 2);
  for (const [byte, n, , , d, m] of PROGRAM) {
    if (n != null) assert.equal(u.readUInt16LE(0x71840 + 2 * n), byte, `NRPN ${n}`);
    assert.equal(m, max(byte), `byte ${byte} max`);
    assert.equal(d, dflt(byte), `byte ${byte} default`);
  }
  for (const [byte, n, m, d] of KEPT) {
    if (byte < 444) { assert.equal(m, max(byte)); assert.equal(d, dflt(byte)); }
    if (n != null) assert.equal(u.readUInt16LE(0x71840 + 2 * n), byte, `kept NRPN ${n}`);
  }
  for (let p = 0; p < 444; p++) assert.deepEqual([DESCRIPTOR.max[p], DESCRIPTOR.def[p]], [max(p), dflt(p)]);
  const gmap = (n) => u.readUInt16LE(0x717fc + 2 * (n - 1024));
  const want = [...Array.from({ length: 21 }, (_, i) => i), 30, 31, 32, 33, 34];
  for (const p of glob.params.filter((q) => q.nrpn != null)) assert.equal(gmap(p.nrpn), want[p.offset], p.key);
});

/** The parts of the page's api the actions use: what is sent, set and said is kept. */
function fakeApi(data, answers, slots = {}) {
  const log = { sent: [], said: [], data: null };
  return { log, data, ctx: { channel: 0 }, obj: { ...prog, slots: { ...prog.slots, ...slots } }, g: {},
    form: async (title, fields) => { log.fields = fields; return answers; }, needsConnection: () => true,
    send: (m) => log.sent.push(m), setData: (d) => { log.data = d; }, toast: (t) => log.said.push(t) };
}
const act = (label) => prog.actions.find((a) => a.label === label);

test('Prophet 12 layers: copy, swap and load keep the settings of the whole program', async () => {
  const d = Uint8Array.from({ length: 1024 }, (_, i) => (i < 512 ? 1 : 2)), stored = Uint8Array.from({ length: 1024 }, (_, i) => (i < 512 ? 3 : 4));
  const kept = (w) => w >= 422;
  const is = (got, a, b) => got.forEach((v, i) => { const w = i % 512, l = i < 512 ? 0 : 1; assert.equal(v, kept(w) ? l + 1 : (l ? b : a), `layer ${l} word ${w}`); });
  is(P.LAYERS.copyLayer(d, 0), 1, 1);
  is(P.LAYERS.copyLayer(d, 1), 2, 2);
  is(P.LAYERS.swapLayers(d), 2, 1);
  is(P.LAYERS.placeLayer(d, 1, stored, 0), 1, 3);
  assert.deepEqual([d[0], d[512]], [1, 2], 'the program given is not changed');
  const swap = fakeApi(d, { do: 'swap' });
  await act('Copy or swap layers').run(swap);
  is(swap.log.data, 2, 1);
  assert.deepEqual(swap.log.sent, [prog.sendAll.build(swap.log.data, swap.ctx)], 'the edit buffer only');
  const asked = [];
  const load = fakeApi(d, { program: String(99 * 2 + 5), from: '1', to: '0' }, { fetch: async (api, b, i) => { asked.push([b, i]); return stored; } });
  await act('Load a layer').run(load);
  assert.deepEqual(asked, [[2, 5]]);
  is(load.log.data, 4, 2);
  assert.equal(load.log.sent.length, 1);
  const no = fakeApi(d, null);
  await act('Load a layer').run(no); await act('Copy or swap layers').run(no);
  assert.deepEqual([no.log.sent, no.log.data], [[], null], 'Cancel sends nothing');
});

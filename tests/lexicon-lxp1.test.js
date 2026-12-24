import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import lxp, * as L from '../js/devices/defs/lexicon-lxp1.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';

const V = JSON.parse(fs.readFileSync(new URL('./lexicon-lxp1.vectors.json', import.meta.url), 'utf8'));
const eff = lxp.objects.find((o) => o.key === 'effect');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const visible = (d) => eff.params.filter((p) => !(p.hidden || view(p, d).hidden));
const byKey = (k) => eff.params.find((p) => p.key === k);
/** Setups of our own: of the algorithm of ROM preset i, a little different each; HALL and PLATE are those the vectors were made with. */
const own = (i) => { const d = L.startSetup(L.PRESETS[i][1], `OWN ${i}`); L.setWord(d, 2, 0x9000 + i * 0x40); return L.unitLoad(d); };
const HALL = L.parse(Uint8Array.from(V.setupIn)).data, PLATE = L.parse(Uint8Array.from(V.registerIn)).data;
const hall = () => HALL.slice();
const textOf = (p, d) => { const v = view(p, d); const x = readParam(d, v); return v.options ? v.options.find(([o]) => o === x)?.[1] : v.format ? v.format(x) : String(x); };

test('LXP-1: algorithms, MRC pages and value texts', () => {
  assert.deepEqual(L.ALGS.map((a) => [a.v, a.name]), [[1, 'REVERB'], [2, 'PLATE'], [3, 'CHORUS 1'], [5, 'CHORUS 2'], [8, 'DELAY 1'], [4, 'DELAY 2'], [6, 'INVERSE'], [7, 'GATE']]);
  const rev = L.ALGS[0];
  assert.deepEqual(rev.pages.map((p) => p.label), ['RTIME  SIZE  HICUT FXLVL', ' BASS  PDLY  FDBK  DIFF ']);
  assert.deepEqual(rev.pages[0].items.map((it) => [it.name, it.w, it.steps, it.send]), [['RTIME', 0, 16, 'a'], ['SIZE', 5, 64, 'a'], ['HICUT', 4, 16, 'a'], ['FXLVL', 2, 255, 'a']]);
  const rt = L.findItem(1, 'RTIME');
  assert.deepEqual([L.TABLES[rt.t][0], L.TABLES[rt.t][11], L.TABLES[rt.t][15]], ['0.6s', L.TABLES[rt.t][11], '8.9s']);
  const fx = L.findItem(1, 'FXLVL');
  assert.deepEqual([L.TABLES[fx.t].length, L.TABLES[fx.t][0], L.TABLES[fx.t][127], L.TABLES[fx.t][254]], [255, '0%', '50%', '100%']);
  const bass = L.findItem(1, 'BASS');
  assert.equal(bass.send, 'b');
  assert.deepEqual([L.TABLES[bass.t][0], L.TABLES[bass.t][15]], ['0.35x', '2.40x']);
  // the patch Dest list names words the pages leave out
  assert.equal(L.wordName(3, 0), '-FDBK');
  assert.equal(L.wordName(4, 0), '+FDBK');
  assert.equal(L.wordName(1, 8), null);
  for (const a of L.ALGS) for (const pg of a.pages) for (const it of pg.items) {
    assert.equal(L.TABLES[it.t].length, it.steps, `${a.name} ${it.name}`);
    assert.ok(L.TABLES[it.t].every((t) => t && /^[\x20-\x7e]+$/.test(t)), `${a.name} ${it.name}: a value without text`);
  }
  assert.deepEqual([L.SRC[0], L.SRC[1], L.SRC[32], L.SRC[64], L.SRC[68], L.SRC.at(-1)], [[0, 'CTRL0'], [1, 'MODWH'], [32, 'SUST'], [64, 'NOTE'], [68, 'TEMPO'], [127, 'NONE']]);
  assert.deepEqual([L.SCALE[0], L.SCALE[127], L.SCALE[128], L.SCALE[255]], ['+0%', '+200%', '-200%', '-1%']);
});

test('LXP-1: fader steps to words as the MRC sends them', () => {
  const rt = L.findItem(1, 'RTIME');
  assert.deepEqual([L.stepWord(rt, 0), L.stepWord(rt, 11), L.stepWord(rt, 15)], [0x8000, 0xac00, 0xbc00]);
  const fx = L.findItem(1, 'FXLVL');
  assert.deepEqual([L.stepWord(fx, 0x79), L.stepWord(fx, 0x7a), L.stepWord(fx, 254)], [0x8000 + 0x79 * 0x40, 0x8000 + 0x7b * 0x40, 0xbfc0]);
  const fb = L.findItem(1, 'FDBK');
  assert.deepEqual([L.stepWord(fb, 0), L.stepWord(fb, 127), L.stepWord(fb, 254)], [0x4000, 0x8000, 0xbf80]);
  const bass = L.findItem(1, 'BASS');
  assert.equal(L.stepWord(bass, 6), 0x7000);
  // a word between steps reads as the step below it
  const d = hall();
  assert.equal(L.nameOf(d), 'OWN HALL');
  assert.equal(L.textOfWord(d, 0), L.TABLES[L.findItem(1, 'RTIME').t][9]);
  assert.match(L.textOfWord(d, 2), /58% \(A555h, between MRC steps\)/);
});

test('LXP-1: messages match what the v1.06 firmware sends and takes', () => {
  const d = hall();
  assert.deepEqual(L.setupMessage(d), V.setupIn);
  assert.deepEqual(V.setupOut, V.setupIn); // taken and sent back unchanged
  const m = L.parse(Uint8Array.from(V.setupOut));
  assert.ok(m.ok);
  assert.deepEqual(Array.from(m.data), Array.from(d));
  assert.deepEqual(L.param2Message(0, 0xa400), V.param2);
  assert.deepEqual(L.paramMessage(2, 0xa555), V.param5);
  assert.deepEqual(L.param2Message(0x20, 0x4f), V.paramName);
  assert.deepEqual(L.parse(Uint8Array.from(V.param2)), { kind: 'param', ch: 0, p: 0, v: 0xa400, form: 2 });
  // the edits (5n word, 2n word, name, patch source, patch scale) as the unit stored them
  const after = L.parse(Uint8Array.from(V.afterEdits)).data;
  assert.deepEqual([L.wordOf(after, 0), L.wordOf(after, 1), after[L.NAME_AT + 1], after[L.SRC_AT], after[L.SCALE_AT]], [0xac40, 0x91c0, 0x41, 0x41, 0x80]);
  const sim = lxp.simulate();
  sim.handle(Uint8Array.from(V.setupIn));
  for (const e of V.edits) sim.handle(Uint8Array.from(e));
  assert.deepEqual(Array.from(sim.state.setup), Array.from(after));
  // algorithm change keeps every other byte
  const alg = L.parse(Uint8Array.from(V.algChange)).data;
  assert.deepEqual([alg[0], Array.from(alg.slice(1))], [7, Array.from(after.slice(1))]);
  sim.handle(Uint8Array.from(L.algMessage(7)));
  assert.deepEqual(Array.from(sim.state.setup), Array.from(alg));
  // store 70 05, register request, load 71 05, program change
  assert.deepEqual(L.storeMessage(5), [0xf0, 6, 2, 0x60, 0x70, 5, 0xf7]);
  const r5 = L.parse(Uint8Array.from(V.register5));
  assert.deepEqual([r5.kind, r5.n, r5.ok, Array.from(r5.data)], ['register', 5, true, Array.from(alg)]);
  assert.deepEqual(L.registerMessage(5, alg), V.register5);
  assert.deepEqual(L.parse(Uint8Array.from(V.afterLoad)).data, alg);
  assert.deepEqual(L.parse(Uint8Array.from(V.afterProgramChange)).data, alg);
  // register dump in, all registers out
  assert.deepEqual(L.registerMessage(9, PLATE), V.registerIn);
  assert.deepEqual(L.parse(Uint8Array.from(V.register9)).data, PLATE);
  assert.equal(V.allLength, 6 + 0x1c00 + 2);
  assert.deepEqual(V.allHead, [0xf0, 6, 2, 0x40, 0x38, 0x00]);
  assert.deepEqual(V.allRegister9, Array.from(PLATE));
  assert.ok(V.allChecksumOk && V.badChecksumKept);
  const all = new Uint8Array(L.ALL_SIZE);
  all.set(PLATE, 9 * L.SIZE);
  const am = L.parse(Uint8Array.from(L.allMessage(all)));
  assert.equal(am.kind, 'all');
  assert.ok(am.ok);
  assert.deepEqual(am.data.slice(9 * L.SIZE, 10 * L.SIZE), PLATE);
});

test('LXP-1: editor parameters, live messages, slots, simulator round trip', async () => {
  const d = hall();
  const vis = visible(d).map((p) => p.key);
  assert.ok(vis.includes('a1w0') && !vis.includes('a3w8'));
  const rt = byKey('a1w0');
  assert.equal(textOf(rt, d), L.TABLES[L.findItem(1, 'RTIME').t][9]);
  // a word between steps has an option of its own (so writes keep it)
  assert.ok(view(byKey('a1w2'), d).options.some(([w]) => w === 0xa555));
  writeParam(d, rt, L.stepWord(L.findItem(1, 'RTIME'), 12));
  assert.equal(L.wordOf(d, 0), 0xb000);
  assert.deepEqual(eff.sendParam(rt, 0xb000, d, { channel: 0 }), [0xf0, 6, 2, 0x50, 0, 0xb, 0, 0, 0, 0xf7]);
  assert.deepEqual(eff.sendParam(byKey('alg'), 3, d, { channel: 2 }), [0xf0, 6, 2, 0x52, 0x41, 0, 0, 0, 3, 0xf7]);
  assert.deepEqual(eff.sendParam(byKey('src1'), 0x41, d, {}), [0xf0, 6, 2, 0x50, 0x31, 0, 0, 4, 1, 0xf7]);
  assert.deepEqual(eff.sendParam(byKey('a1dest2'), 5, d, {}), [0xf0, 6, 2, 0x50, 0x36, 0, 0, 0, 5, 0xf7]);
  const w8 = view(byKey('w8'), d);
  assert.equal(w8.label, 'Word 8 (no name on the MRC)');
  assert.equal(view(byKey('w0'), own(12)).label, 'Word 0 (-FDBK) (sets RFDBK and LFDBK)');
  // every visible parameter of every algorithm reads a text for its own value
  for (const a of L.ALGS) {
    const x = own(L.PRESETS.findIndex((p) => p[1] === a.v));
    for (const p of visible(x)) assert.ok(textOf(p, x) != null, `${a.name} ${p.key}`);
  }
  // simulator: Get, register fetch, store
  const sim = lxp.simulate();
  const got = sim.handle(Uint8Array.from(eff.request({})));
  assert.deepEqual(eff.decode(got[0]), L.startSetup(1, 'DEMO'));
  sim.handle(Uint8Array.from(L.registerMessage(3, own(5))));
  const reg = sim.handle(Uint8Array.from(L.requestMessage(L.REQ.register, 3)));
  assert.deepEqual(L.parse(reg[0]).data, own(5));
  sim.handle(Uint8Array.from(eff.slots.recall(0, 3, {})[0]));
  assert.deepEqual(sim.state.setup, own(5));
  for (const m of L.loadMessages(own(10))) sim.handle(Uint8Array.from(m)); // over another algorithm first: kept as sent
  assert.deepEqual(sim.state.setup, own(10));
  assert.equal(L.PRESET_NAMES.length, 16);
  assert.equal(L.PRESET_NAMES[1], 'DUMB HALL');
  assert.match(L.PRESET_NAMES[0], /^Preset 1 \(REVERB\)$/);
  // library and monitor
  const items = lxp.libraryItems([Uint8Array.from(V.register9), Uint8Array.from(L.allMessage(new Uint8Array(L.ALL_SIZE)))]);
  assert.equal(items.length, 129);
  assert.match(lxp.describe(Uint8Array.from(V.setupOut)), /active setup "OWN HALL" \(REVERB\)/);
});

test('LXP-1: translator', () => {
  const d = hall();
  const c = eff.toCommon(d);
  assert.equal(c.kind, 'effect');
  assert.equal(c.effects.reverb.type, 'Hall');
  assert.ok(c.effects.reverb.time > 0.5 && c.effects.reverb.time < 0.7);
  assert.deepEqual(Array.from(eff.fromCommon(c).data), Array.from(d));
  const del = eff.fromCommon({ effects: { delay: { time: 1, feedback: 0.5, level: 1 } } }, hall());
  assert.equal(L.algOf(del.data), 8);
  assert.equal(L.nameOf(del.data), 'OWN HALL');
  assert.equal(L.wordOf(del.data, 1), L.stepWord(L.findItem(8, 'DELAY'), 254));
  const ch = eff.fromCommon({ effects: { chorus: { rate: 0, depth: 1 } } });
  assert.equal(L.algOf(ch.data), 3);
  assert.equal(eff.fromCommon({ effects: {} }).report.dropped.length, 1);
  const pl = eff.toCommon(PLATE);
  assert.equal(pl.effects.reverb.type, 'Plate');
});

// What the v1.06 firmware does itself, found by running it in the emulator (tools/lexicon/emu/check_editor.mjs lxp1): the values
// below are the RAM after each message there.
test('LXP-1: words the unit sets from others, loads, Dest FFh, receive', () => {
  const at = (a, n, w) => { const d = L.startSetup(a); L.setWord(d, n, w); return L.applyLinks(d, n); };
  // CHORUS 1 -FDBK: RFDBK = 10000h - c, LFDBK = FC00h - c (c: the word within 8000h-BFFFh)
  assert.deepEqual([0x0000, 0x8001, 0x9000, 0xbfff, 0xffff].map((w) => { const d = at(3, 0, w); return [L.wordOf(d, 3), L.wordOf(d, 6)]; }),
    [[0x8000, 0x7c00], [0x7fff, 0x7bff], [0x7000, 0x6c00], [0x4001, 0x3c01], [0x4001, 0x3c01]]);
  // CHORUS 2 word 1: TUNE = 7800h + (c - 8000h) / 4
  assert.deepEqual([0x4000, 0x8040, 0x9000, 0xa000, 0xbfc0, 0xffff].map((w) => L.wordOf(at(5, 1, w), 9)), [0x7800, 0x7810, 0x7c00, 0x8000, 0x87f0, 0x87ff]);
  // DELAY 2 +FDBK, INVERSE / GATE word 1, DELAY 1 word 0: the word within 8000h-BFFFh
  for (const [a, n, t] of [[4, 0, 3], [6, 1, 8], [7, 1, 8], [8, 0, 6]]) assert.deepEqual([0, 0x8040, 0xa000, 0xc000].map((w) => L.wordOf(at(a, n, w), t)), [0x8000, 0x8040, 0xa000, 0xbfff]);
  assert.deepEqual(L.linkTargets(1, 0), []);
  // the Words table: a source word reads its targets back (3n 65) and the page follows at once
  const d = at(8, 0, 0x8000);
  const w0 = byKey('w0');
  assert.equal(view(w0, d).label, 'Word 0 (sets FDBK3)');
  writeParam(d, w0, 0x9100);
  assert.deepEqual(w0.send(0x9100, { channel: 1 }, d), [[0xf0, 6, 2, 0x51, 0, 9, 1, 0, 0, 0xf7], [0xf0, 6, 2, 0x31, 0x65, 6, 0xf7]]);
  w0.after(d);
  assert.equal(L.wordOf(d, 6), 0x9100);
  // a load over another algorithm keeps the words, CHORUS 2 excepted (TUNE from word 1); the preset as the unit loads it
  const p14 = own(13);
  assert.equal(L.wordOf(L.unitLoad(Uint8Array.from(p14)), 9), 0x7800 + ((L.wordOf(p14, 1) - 0x8000) >> 2));
  assert.deepEqual(L.loadMessages(p14, 2).map((m) => L.parse(m).kind), ['param', 'setup']);
  assert.deepEqual(L.parse(L.loadMessages(p14)[0]), { kind: 'param', ch: 0, p: 0x41, v: 1, form: 5 });
  assert.deepEqual(L.parse(L.loadMessages(own(0))[0]).v, 2);
  assert.deepEqual(Array.from(own(3).slice(L.SRC_AT)), [0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]);
  assert.ok(view(byKey('a1dest0'), own(0)).options.some(([v, t]) => v === 0xff && t === 'NONE'));
  // the simulator: a register load keeps the words (CHORUS 2: TUNE), a setup dump over the same algorithm makes them follow
  const sim = lxp.simulate();
  const q = own(14); L.setWord(q, 6, 0x9123);
  sim.handle(Uint8Array.from(L.registerMessage(2, q)));
  for (const m of L.loadMessages(q)) sim.handle(Uint8Array.from(m));
  assert.equal(L.wordOf(sim.state.setup, 6), 0x9123);
  sim.handle(Uint8Array.from(L.loadMessage(2)));
  assert.equal(L.wordOf(sim.state.setup, 6), 0x9123);
  sim.handle(Uint8Array.from(L.setupMessage(q)));
  assert.equal(L.wordOf(sim.state.setup, 6), 0x8000);
  // a controller on a patch to DELAY 1 word 0 (Scale +100 %): FDBK3 follows the word plus the patch output
  q[L.SRC_AT] = 1; q[L.DEST_AT] = 0; q[L.SCALE_AT] = 0x40;
  for (const m of L.loadMessages(q)) sim.handle(Uint8Array.from(m));
  sim.handle(Uint8Array.from([0xb0, 1, 32]));
  assert.equal(L.wordOf(sim.state.setup, 6), 0x9000);
  // receive: a knob on the unit (2n, the linked words follow), a read-back (5n), a setup dump; 40h is left for Get
  const r = own(14);
  const k = eff.receive(Uint8Array.from(L.param2Message(0, 0x9400)), r, {});
  assert.deepEqual([L.wordOf(k, 0), L.wordOf(k, 6)], [0x9400, 0x9400]);
  const rb = eff.receive(Uint8Array.from(L.paramMessage(6, 0x8123)), k, {});
  assert.deepEqual([L.wordOf(rb, 0), L.wordOf(rb, 6)], [0x9400, 0x8123]);
  assert.equal(eff.receive(Uint8Array.from(L.param2Message(0x40, 0x83)), r, {}), null);
  assert.equal(eff.receive(Uint8Array.from(L.setupMessage(own(2))), r, {})[0], own(2)[0]);
});

test('LXP-1: complete dump, pacing, MIDI channel, name', async () => {
  assert.deepEqual(lxp.requests.map((r) => r.bytes({ channel: 3 })), [[0xf0, 6, 2, 0x33, 0x64, 0xf7], [0xf0, 6, 2, 0x33, 0x60, 0xf7]]);
  assert.equal(lxp.fullDump.length, 2);
  const back = lxp.rewriteOnSend(Uint8Array.from(L.setupMessage(own(13))), { channel: 0 });
  assert.deepEqual(back.map((m) => L.parse(m).kind), ['param', 'setup']);
  assert.equal(lxp.rewriteOnSend(Uint8Array.from(L.registerMessage(3, own(1))), {}), null);
  assert.deepEqual([L.setupMessage(own(0)), L.algMessage(3), L.loadMessage(4), L.storeMessage(4)].map((m) => lxp.gapAfter(m)), [800, 450, 300, 0]);
  assert.ok(Math.abs(lxp.gapAfter(L.registerMessage(0, own(0))) - (64 * 10) / 31.25 - 20) < 1e-9);
  // channel actions through a fake connection: the simulator answers on its channel only
  const sim = lxp.simulate();
  sim.state.channel = 6;
  const ctx = { channel: 0 };
  const api = {
    ctx, data: own(0),
    g: { set channel(c) { ctx.channel = c; } },
    request: async (bytes, match, decode) => { const r = sim.handle(Uint8Array.from(bytes)).find(match); if (!r) throw new Error('timeout'); return decode(r); },
    setData: (x) => { api.data = x; }, toast: () => {}, send: (out) => { api.sent.push(...out); }, sent: [],
    form: async () => api.next,
  };
  await eff.actions.find((a) => a.label === 'Find the MIDI channel').run(api);
  assert.equal(ctx.channel, 6);
  // the name box sends the changed characters
  const before = api.data;
  const named = eff.nameField.set(Uint8Array.from(before), 'EMU');
  assert.equal(L.nameOf(named), 'EMU');
  const sent = eff.nameField.send(named, ctx, before);
  assert.ok(sent.length >= 3 && sent.every((m) => L.parse(m).kind === 'param' && L.parse(m).p >= 0x20 && L.parse(m).p < 0x30));
});

test('LXP-1: a ROM preset is selected on the unit, read once and kept', async () => {
  const sim = lxp.simulate(), asked = [];
  let turn = null;
  const api = {
    ctx: { channel: 0 }, sent: [],
    confirm: async (_t, text) => { asked.push(text); if (turn === false) return false; if (turn) sim.state.setup = turn; return true; },
    request: async (bytes, match, decode) => decode(sim.handle(Uint8Array.from(bytes)).find(match)),
    send: (out) => api.sent.push(...out),
  };
  L.kept.clear();
  try {
    turn = false; await assert.rejects(eff.slots.fetch(api, 1, 8), /was not read/);
    turn = hall(); await assert.rejects(eff.slots.fetch(api, 1, 8), /This is not preset 9/); // another algorithm
    turn = own(8); assert.deepEqual(await eff.slots.fetch(api, 1, 8), own(8));
    assert.match(asked.at(-1), /preset selector on the LXP-1 to preset 9/);
    await assert.rejects(eff.slots.fetch(api, 1, 9), /still has preset 9/); // the selector was not turned
    const n = asked.length;
    assert.deepEqual(await eff.slots.fetch(api, 1, 8), own(8)); // kept: not asked again
    await eff.slots.play(api, 1, 8);
    assert.deepEqual(api.sent.map((m) => L.parse(m).kind), ['param', 'setup']);
    assert.equal(asked.length, n);
    api.sent.length = 0; await eff.slots.play(api, 0, 4); assert.deepEqual(api.sent, [L.loadMessage(4)]);
    await assert.rejects(eff.slots.fetch({ ...api, g: { connected: false } }, 1, 0), /Connect the LXP-1 first/);
  } finally { L.kept.clear(); }
});

const ROM = firmware('Lexicon/Lexicon LXP1 v1.06.zip');
test('LXP-1: ROM presets from a copy of the EPROM', { skip: !ROM && NO_FIRMWARE }, async () => {
  L.firmware.use(await L.firmware.read(ROM));
  try {
    for (let i = 0; i < 16; i++) {
      const d = await eff.slots.fetch({}, 1, i);
      assert.equal(d[0], L.PRESETS[i][1]);
      assert.equal(L.nameOf(d), L.PRESETS[i][0]);
      assert.deepEqual(Array.from(d.slice(L.SRC_AT)), [0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]);
    }
  } finally { L.firmware.clear(); }
});

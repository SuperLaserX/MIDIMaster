import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import lxp, * as L from '../js/devices/defs/lexicon-lxp5.js';
import { NO_FIRMWARE } from './helpers/firmware.js';
import { lexiconRom } from './helpers/lexicon.js';

const V = JSON.parse(fs.readFileSync(new URL('./lexicon-lxp5.vectors.json', import.meta.url), 'utf8'));
const eff = lxp.objects.find((o) => o.key === 'effect');
const sys = lxp.objects.find((o) => o.key === 'system');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const visible = (d) => eff.params.filter((p) => !(p.hidden || view(p, d).hidden));
const byKey = (k) => eff.params.find((p) => p.key === k);
const sysKey = (k) => sys.params.find((p) => p.key === k);
const textOf = (p, d) => { const v = view(p, d); const x = readParam(d, v); return v.options ? v.options.find(([o]) => o === x)?.[1] : v.format ? v.format(x) : String(x); };
/** ROM presets of the user's own EPROM copy, where a test is about what the unit makes of them; and registers of our own. */
const rom = await lexiconRom('lxp5');
const needsRom = { skip: !rom && NO_FIRMWARE };
const own = (i) => L.demoPreset(i);
const ECHO = L.parse(Uint8Array.from(V.registerIn)).data;
const echo = () => ECHO.slice();
const setupOf = (r, rest = {}) => { const s = new Uint8Array(L.SETUP_SIZE); s.set(r.slice(0, 24), 0); s.set(r.slice(24, 37), 32); s.set(r.slice(37), 45); for (const [k, v] of Object.entries(rest)) s[k] = v; return s; };

test('LXP-5: MRC algorithms, pages and value texts', () => {
  assert.deepEqual(L.ALGS.map((a) => [a.v, a.name, a.pages.length]), [[1, 'DLY/RVB', 7], [2, 'PTCH/DLY', 7]]);
  assert.deepEqual(L.ALGS[0].pages.map((p) => p.label.trim()), ['DELAY FINE  FDBK', 'PITCH N/A THIS ALGO', 'HICUT LOCUT LFO-RATE', 'STEREO DLY N/A THIS ALGO', 'RLVL  RTIME  SIZE  DIFF', 'PREDLY FINE TDECAY BASS', 'PAN  INPUT OUTPUT']);
  const delay = L.findItem(1, 'DELAY');
  assert.deepEqual([delay.p, delay.steps, delay.coarseSlot, delay.fineSlot], [0, 78, 0, 1]);
  const t = L.pairTexts(delay.pair);
  assert.deepEqual([t[0], t[1], t[128], t[129], t[10 * 128], t[77 * 128]], ['0us', '64us', '8.19m', '8.25m', '81.9m', '630ms']);
  const pre = L.findItem(1, 'PREDLY');
  assert.deepEqual([L.pairTexts(pre.pair)[0], L.pairTexts(pre.pair)[1], L.pairTexts(pre.pair)[128]], ['0us', '20us', '2.56m']);
  const pitch = L.findItem(2, 'PITCH');
  assert.deepEqual([pitch.p, pitch.send, pitch.steps, L.TABLES[pitch.t][0], L.TABLES[pitch.t][1], L.TABLES[pitch.t][25], L.TABLES[pitch.t][37]], [9, 'pitch', 38, 'OFF', '-2oct', 'unison', '+1oct']);
  const pan = L.findItem(1, 'PAN');
  assert.deepEqual([L.TABLES[pan.t][0], L.TABLES[pan.t][64]], ['100%R', 'Center']);
  for (const a of L.ALGS) for (const pg of a.pages) for (const it of pg.items) {
    if (it.pair != null) assert.equal(L.pairTexts(it.pair).length, L.PAIRS[it.pair].coarse * 128, `${a.name} ${it.name}`);
    else assert.ok(L.TABLES[it.t].length === it.steps && L.TABLES[it.t].every((x) => x && /^[\x20-\x7e]+$/.test(x)), `${a.name} ${it.name}`);
  }
  assert.deepEqual([L.PATCH.src.at(-1), L.PATCH.thresh.length, L.PATCH.scale.length, L.PATCH.dest.length], [[127, 'NONE'], 128, 128, 2]);
});

test('LXP-5: ROM presets and register / setup forms', () => {
  assert.equal(L.PRESETS.length, 65);
  assert.deepEqual([L.PRESET_NAMES[0], L.PRESET_NAMES[56], L.PRESET_NAMES[64]], ['4thDown', 'Slap Room', 'BYPASS']);
  assert.deepEqual([L.algOf(own(0)), L.algOf(own(56)), L.algOf(own(64))], [2, 1, 3]);
  const s = setupOf(echo());
  assert.deepEqual(L.registerOf(s), echo());
  assert.deepEqual([L.offsetOf(0), L.offsetOf(22), L.offsetOf(0x17), L.offsetOf(0x1f), L.offsetOf(0x2c), L.offsetOf(0x3f), L.offsetOf(0x40)], [1, 23, null, 24, 37, 56, null]);
  // the Settings object: the panel delay steps (24-31), then 40h-5Ch
  s.set([1, 2, 3, 4, 5, 6, 7, 8], 24); s[65] = 0x85; s[93] = 9;
  assert.deepEqual(Array.from(L.settingsOf(s)), [1, 2, 3, 4, 5, 6, 7, 8, ...s.slice(65)]);
  assert.deepEqual([L.sysOffsetOf(0x17), L.sysOffsetOf(0x1e), L.sysOffsetOf(0x40), L.sysOffsetOf(0x5c), L.sysOffsetOf(0x2b)], [0, 7, 8, 36, null]);
  assert.equal(L.SYS_SIZE, sys.size);
});

test('LXP-5: messages match what the v1.12 firmware sends and takes', () => {
  const reg = echo();
  assert.deepEqual(L.registerMessage(7, reg), V.registerIn);
  assert.deepEqual(V.register7, V.registerIn);
  const after = L.parse(Uint8Array.from(V.afterLoad));
  assert.equal(after.kind, 'setup');
  assert.ok(after.ok);
  assert.deepEqual(L.registerOf(after.data), reg);
  assert.equal(after.data[65], 7);
  assert.deepEqual(V.param0, L.paramMessage(0, reg[1]));
  const e = L.registerOf(L.parse(Uint8Array.from(V.afterEdits)).data);
  assert.deepEqual([e[1], e[9], e[10], e[L.PATCH_AT + 2]], [0x11, 1, 0x0c, 0x2f]);
  const sin = L.parse(Uint8Array.from(V.setupIn));
  assert.equal(sin.kind, 'setup');
  assert.deepEqual(L.setupMessage(sin.data), V.setupIn);
  assert.deepEqual(L.parse(Uint8Array.from(V.afterSetupIn)).data, sin.data);
  const r10 = L.parse(Uint8Array.from(V.register10));
  assert.deepEqual(r10.data, L.registerOf(sin.data));
  assert.deepEqual(L.registerOf(L.parse(Uint8Array.from(V.afterProgramChange)).data), r10.data);
  assert.equal(V.allLength, 6 + L.ALL_SIZE + 2);
  assert.deepEqual(V.allHead, [0xf0, 6, 5, 0x40, 0x39, 0x00]);
  assert.deepEqual(V.allRegister7, Array.from(reg));
  assert.ok(V.allChecksumOk);
});

test('LXP-5: editor parameters and live messages', needsRom, () => {
  const d = rom(16); // Echo Delay, PTCH/DLY
  assert.equal(L.algOf(d), 2);
  const vis = visible(d).map((p) => p.key);
  assert.ok(vis.includes('a2p1s0') && !vis.includes('a1p1s0') && vis.includes('a2knob') && !vis.includes('a1knob'));
  const md = byKey('a2p1s0');
  assert.equal(textOf(md, d), L.pairTexts(L.findItem(2, 'MDELAY').pair)[d[1] * 128 + d[2]]);
  const pitch = eff.params.find((p) => p.key.startsWith('a2') && p.label === 'PITCH');
  assert.equal(textOf(pitch, d), 'OFF');
  writeParam(d, pitch, 26);
  assert.deepEqual([d[9], d[10]], [1, 25]);
  assert.deepEqual(pitch.send(26, {}), [[0xf0, 6, 5, 0x20, 8, 1, 0xf7], [0xf0, 6, 5, 0x20, 9, 25, 0xf7]]);
  assert.deepEqual(pitch.send(0, {}), [0xf0, 6, 5, 0x20, 8, 0, 0xf7]);
  assert.deepEqual(eff.sendParam(byKey('alg'), 1, d, { channel: 3 }), [0xf0, 6, 5, 0x23, 0x42, 1, 0xf7]);
  // a patch byte is read back with the setup dump (3n 62 answers at most 7Fh, so a negative output would read as 7Fh)
  assert.deepEqual(eff.sendParam(byKey('src1'), 5, d, {}), [[0xf0, 6, 5, 0x20, 0x31, 5, 0xf7], [0xf0, 6, 5, 0x30, 0x60, 0xf7]]);
  assert.deepEqual(eff.sendParam(byKey('b3'), 9, d, {}), [0xf0, 6, 5, 0x20, 3, 9, 0xf7]);
  assert.ok(view(byKey('a2dest0'), d).options.some(([v]) => v === 0x2f));
  // the patch output: read only, a 7-bit signed number
  const out = byKey('pw0');
  assert.ok(out.readOnly);
  assert.deepEqual([out.format(0x07), out.format(0x79), out.format(0x40), out.format(0x3f)], ['7', '-7', '-64', '63']);
  // 2Bh: what the value knob sets (MRC Dest names), 2Ah the end of the name, NONE
  const knob = byKey('a2knob');
  assert.equal(knob.offset, L.KNOB_AT);
  assert.equal(textOf(knob, d), 'DLY1-C');
  assert.equal(textOf(knob, rom(0)), 'PTCH-C');
  assert.equal(textOf(byKey('a1knob'), rom(56)), 'RTIME');
  assert.match(textOf(knob, rom(30)), /^none \(2Ah/);
  for (const i of [0, 30, 56, 64]) {
    const x = rom(i);
    for (const p of visible(x)) assert.ok(textOf(p, x) != null, `preset ${i} ${p.key}`);
  }
  // BYPASS: RLVL takes the value the patches give it (0E7B)
  const y = rom(57); // Echo Room: patch 3 KNOB -> RLVL, output 23
  y[0] = 3; byKey('alg').after(y, 3);
  assert.equal(y[19], Math.min(127, rom(57)[19] + L.patchOffset(setupOf(rom(57)), 18)));
  // the name box sends the characters that change
  const before = rom(56);
  const named = eff.nameField.set(Uint8Array.from(before), 'Slap Rooms');
  assert.equal(L.nameOf(named), 'Slap Rooms');
  assert.deepEqual(eff.nameField.send(named, {}, before), [L.paramMessage(0x1f + 9, 0x73)]);
});

test('LXP-5: settings (footswitch, memory protect, MIDI sources, the panel delay steps)', () => {
  const d = L.settingsOf(setupOf(own(0), { 65: 0x80, 66: 0, 67: 2, 68: 3, 69: 1, 70: 2, 71: 0x45 }));
  assert.equal(textOf(sysKey('program'), d), 'Preset 1 4thDown (program 128)');
  assert.equal(textOf(sysKey('preset'), d), 'Preset 1 4thDown');
  assert.deepEqual([textOf(sysKey('foot'), d), textOf(sysKey('protect'), d), textOf(sysKey('sources'), d), textOf(sysKey('ms0'), d)], ['Next program', 'On', 'On, also when a program loads', 'KNOB']);
  const r = L.settingsOf(setupOf(own(56), { 65: 9, 66: 0x7f, 67: 1 }));
  assert.equal(textOf(sysKey('program'), r), 'Register 10');
  assert.equal(textOf(sysKey('preset'), r), 'None (a register is loaded)');
  assert.deepEqual(['w17', 'w18', 'w19', 'w1a', 'w1d'].map((k) => view(sysKey(k), d).label), ['MDELAY high step (17h)', 'MDELAY low step (18h)', 'Parameter 19h (unused)', 'DELAY2 high step (1ah)', 'DELAY3 high step (1dh)']);
  assert.equal(view(sysKey('w1d'), r).label, 'Parameter 1dh (unused)');
  assert.ok(['program', 'preset', 'algcopy', 'w17'].every((k) => sysKey(k).readOnly));
  assert.equal(sys.params.find((p) => p.key === 'ms0').label, 'Parameter 0 (DELAY / MDELAY)');
  // the footswitch is read back (Next program can make the unit step programs)
  assert.deepEqual(sys.sendParam(sysKey('foot'), 3, d, {}), [[0xf0, 6, 5, 0x20, 0x43, 3, 0xf7], [0xf0, 6, 5, 0x30, 0x60, 0xf7]]);
  assert.deepEqual(sys.sendParam(sysKey('protect'), 0, d, {}), [0xf0, 6, 5, 0x20, 0x44, 0, 0xf7]);
  assert.equal(sys.toSyx(d, {}).length, 26 * 7);
});

test('LXP-5: what the unit works out (checked against the v1.12 firmware in tools/lexicon/emu)', needsRom, () => {
  // the patch outputs scaled to the parameter (2709): Huge Room (preset 63) patch 1 KNOB -> PREDLY coarse, output 8
  const s = setupOf(rom(63));
  assert.equal(L.patchOffset(s, 3), 8);
  assert.equal(L.effective(s, 3), 0x13);
  // PITCH (parameter 9) takes the outputs unscaled; a 7-bit negative output subtracts
  s[45 + 2] = 9; s[45 + 4] = 0x7d; // -3
  assert.equal(L.patchOffset(s, 9), -3);
  // the panel delay steps and the delay rebuilt from them (742C / 7441 / 73DE / 7413)
  const w = setupOf(rom(59));
  w[1] = 0x2b; w[2] = 0x55; w[4] = 9; w[5] = 0x7f;
  L.workSteps(w, 1);
  assert.deepEqual(Array.from(w.slice(24, 30)), [5, 7, 0, 1, 3, 0]);
  L.rebuildDelay(w, 0x17, 1); L.rebuildDelay(w, 0x1a, 1);
  assert.deepEqual([w[1], w[2], w[4], w[5]], [0x2b, 0x40, 9, 0x40]);
  assert.deepEqual([L.countOf(1, 0), L.countOf(2, 14), L.countOf(1, 0x2f), L.countOf(1, 0x41)], [78, 26, 128, 66]);
  assert.equal(L.tableOf(3), 1);
});

test('LXP-5: simulator (loads, the delays rebuilt, patch outputs, the value knob, the footswitch, memory protect)', needsRom, () => {
  L.demoRom.of = rom;
  const sim = lxp.simulate();
  const h = (m) => sim.handle(Uint8Array.from(m));
  const st = sim.state;
  assert.deepEqual([st.setup[0], st.setup[66], st.setup[67]], [1, 0x7f, 1]);
  // Slap Room into register 1, Huge Room into register 2 (both DLY/RVB, other SIZE): the second load rebuilds the delays
  h(L.registerMessage(1, rom(56))); h(L.registerMessage(2, rom(63)));
  h(L.loadMessage(1)); // over the power-up setup: DLY/RVB too, SIZE 0: rebuilt (DELAY 0Bh + the KNOB output 6 scaled to 78 steps)
  assert.deepEqual([st.setup[1], st.setup[2]], [0x12, 0]);
  assert.deepEqual(L.registerOf(st.setup).slice(2, 37), rom(56).slice(2, 37));
  h(L.loadMessage(2));
  assert.equal(st.setup[4], 0x13); // PREDLY coarse with the KNOB patch output added (as the unit, see docs)
  assert.equal(st.setup[65], 2);
  // the same program again: nothing (a value already held is ignored)
  st.setup[4] = 0x22; h(L.loadMessage(2)); assert.equal(st.setup[4], 0x22);
  // over another algorithm first: kept as stored
  for (const m of L.registerLoadMessages(2, 1, 0, false)) h(m);
  assert.equal(st.setup[4], 0x0b);
  assert.deepEqual([st.setup[65], st.setup[66]], [2, 0x7f]);
  // ROM presets through 41h
  for (const m of L.presetMessages(16, 0, false)) h(m);
  assert.deepEqual(L.registerOf(st.setup).slice(0, 37), rom(16).slice(0, 37));
  assert.deepEqual([st.setup[65], st.setup[66], st.setup[67]], [0x90, 16, 2]);
  // the value knob sets KNOB DEST (Echo Delay: parameter 0) and sends it
  assert.deepEqual(sim.knob(5), [L.paramMessage(0, 42)]); // position 5: 42, half of it x 127 / 63 x 128 steps / 128
  assert.equal(st.setup[1], 42);
  // controllers move the patch outputs: CC1 -> patch 1 (threshold 10, scale +20)
  const x = rom(59);
  x.set([1, 10, 11, 20, 0], L.PATCH_AT);
  h(L.registerMessage(3, x)); for (const m of L.registerLoadMessages(3, 1, 0, false)) h(m);
  h([0xb0, 1, 64]);
  assert.equal(st.setup[49], 13); // (64 - 20) x 20 / 64
  h([0xb0, 1, 0]);
  assert.equal(st.setup[49], 0xf9); // -7
  // a patch on its own Scale changes on every pass on the unit: the simulator goes round a few times and stops
  st.setup[47] = 0x2f; st.setup[48] = 0x35;
  h([0xb0, 1, 120]);
  assert.ok([0x3f, 0x40].includes(st.setup[49]));
  // the footswitch: Next program steps 128 programs the first time after power-up, then one a press
  h(L.paramMessage(0x43, 3));
  assert.equal(st.setup[65], 3 + 128);
  sim.foot(true);
  assert.equal(st.setup[65], 3 + 129);
  // memory protect refuses a store and a register dump
  h(L.paramMessage(0x44, 1));
  const before = st.registers[5].slice();
  h(L.storeMessage(5)); h(L.registerMessage(5, rom(9)));
  assert.deepEqual(st.registers[5], before);
  assert.equal(st.refused, 2);
  // the parameter request answers the value as the unit uses it, at most 7Fh
  const r = sim.handle(Uint8Array.from(L.requestMessage(L.REQ.param, 0x40)));
  assert.deepEqual(Array.from(r[0]), L.paramMessage(0x40, 0x7f));
  // the button: a program change stores and the channel is learned
  st.button = true; sim.handle(Uint8Array.from([0xc4, 20])); st.button = false;
  assert.equal(st.channel, 4);
  L.demoRom.of = L.demoPreset;
});

test('LXP-5: receive, Play, complete dump, pacing', async () => {
  // a setup dump read back brings the patch outputs only; a parameter message from the unit is taken
  const data = own(56);
  const s = setupOf(own(57));
  s[49] = 0x79;
  const got = eff.receive(Uint8Array.from(L.setupMessage(s)), data, {});
  assert.deepEqual(got.slice(0, 41), data.slice(0, 41));
  assert.equal(got[41], 0x79);
  assert.equal(eff.receive(Uint8Array.from(L.paramMessage(11, 5)), data, {})[12], 5);
  assert.equal(eff.receive(Uint8Array.from(L.paramMessage(0x2b, 9)), data, {})[L.KNOB_AT], 9);
  assert.deepEqual(eff.receive(Uint8Array.from(L.setupMessage(s)), null, {}), L.registerOf(s));
  assert.equal(sys.receive(Uint8Array.from(L.paramMessage(0x45, 2)), sys.init(), {})[13], 2);
  // Play: the register is read first (its algorithm), loaded over a preset of the other algorithm, then the whole setup read back
  const sent = [];
  const api = {
    ctx: { channel: 2 }, data: null,
    send: (o) => sent.push(...o),
    setData: (d) => { api.data = d; },
    request: async (bytes, match, decode) => {
      const m = L.parse(Uint8Array.from(bytes));
      const reply = m.req === L.REQ.register ? L.registerMessage(m.arg, echo(), 2) : L.setupMessage(setupOf(echo()), 2);
      assert.ok(match(Uint8Array.from(reply)));
      return decode(Uint8Array.from(reply));
    },
  };
  await eff.slots.play(api, 0, 9);
  assert.deepEqual(sent, [L.paramMessage(0x41, 56, 2), L.paramMessage(0x42, 1, 2), L.loadMessage(9, 2)]);
  assert.deepEqual(api.data, echo());
  sent.length = 0;
  await eff.slots.play(api, 1, 63);
  assert.deepEqual(sent, [L.paramMessage(0x41, 0, 2), L.paramMessage(0x42, 2, 2), L.paramMessage(0x41, 63, 2)]);
  // Send reads the setup back; Store sends, stores, reads back
  assert.deepEqual(eff.sendAll.build(own(0), {}).at(-1), L.requestMessage(L.REQ.setup));
  // the complete dump and its send-back: a setup goes over the other algorithm first
  assert.deepEqual(lxp.requests.map((r) => Array.from(r.bytes({ channel: 1 }))), [L.requestMessage(0x64, null, 1), L.requestMessage(0x60, null, 1)]);
  assert.equal(lxp.fullDump.length, 2);
  const back = lxp.rewriteOnSend(Uint8Array.from(L.setupMessage(setupOf(echo()))), {});
  assert.deepEqual(back, [L.paramMessage(0x42, 1), L.setupMessage(setupOf(echo()))]);
  assert.equal(lxp.rewriteOnSend(Uint8Array.from(L.paramMessage(0, 1)), {}), null);
  // pauses measured in the emulator
  assert.deepEqual([L.loadMessage(3), [0xc0, 3], L.paramMessage(0x41, 3), L.setupMessage(s), L.paramMessage(0x42, 1), L.paramMessage(14, 3), L.paramMessage(0x30, 1), L.paramMessage(0, 1)].map((m) => lxp.gapAfter(Uint8Array.from(m))), [900, 900, 900, 900, 450, 400, 350, 0]);
  // library: setup -> setup + settings (with the panel delay steps), all -> 128 registers
  assert.equal(lxp.libraryItems([Uint8Array.from(V.afterLoad)]).length, 2);
  assert.equal(lxp.libraryItems([Uint8Array.from(V.afterLoad)])[1].data.length, L.SYS_SIZE);
  assert.match(lxp.describe(Uint8Array.from(V.register7)), /register 8 "OWN ECHO" \(PTCH\/DLY\)/);
});

test('LXP-5: translator', () => {
  const d = echo();
  const c = eff.toCommon(d);
  assert.equal(c.effects.delay.type, 'PTCH/DLY');
  assert.deepEqual(Array.from(eff.fromCommon(c).data), Array.from(d));
  const r = eff.fromCommon({ effects: { reverb: { time: 1, level: 1 } } }, own(0));
  assert.equal(L.algOf(r.data), 1);
  assert.equal(L.nameOf(r.data), '4thDown');
  const p = eff.fromCommon({ effects: { pitch: { level: 1 } } });
  assert.equal(L.algOf(p.data), 2);
  assert.equal(eff.fromCommon({ effects: {} }).report.dropped.length, 1);
});

test('LXP-5: a ROM preset is read from the unit once and kept', async () => {
  const sim = lxp.simulate(); let sent = [];
  const h = (m) => sim.handle(Uint8Array.from(m)) ?? [];
  const api = { ctx: { channel: 0 }, send: (list) => { for (const m of list) { sent.push(m); h(m); } }, request: async (bytes, match, decode) => decode(h(bytes).find(match)) };
  L.kept.clear();
  try {
    for (const i of [0, 5, 60, 64]) {
      const d = await eff.slots.fetch(api, 1, i);
      assert.equal(L.nameOf(d), L.PRESET_NAMES[i]); assert.equal(d[0], L.PRESETS[i][1]);
      assert.deepEqual(d.slice(0, 24), own(i).slice(0, 24));
    }
    sent = [];
    await eff.slots.fetch(api, 1, 5); assert.equal(sent.length, 0);
    await assert.rejects(eff.slots.fetch({ ...api, g: { connected: false } }, 1, 7), /Connect the LXP-5 first/);
    await assert.rejects(eff.slots.fetch({ ...api, send() {} }, 1, 7), /not preset 8/);
  } finally { L.kept.clear(); }
});

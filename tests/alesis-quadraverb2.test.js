import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import qv2, * as E from '../js/devices/defs/alesis-quadraverb2.js';

const prog = qv2.objects.find((o) => o.key === 'effect');
const sys = qv2.objects.find((o) => o.key === 'system');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const visible = (obj, d) => obj.params.filter((p) => !(p.hidden || view(p, d).hidden));
const hex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
const byKey = (obj, k) => obj.params.find((p) => p.key === k);
const texts = (pg) => E.pageValues(pg).texts;
const page = (cfg, label) => E.typeOf(cfg).pages.find((p) => p.label === label);

// programs of our own: chorus, two plates, two delays / delay and hall
const five = () => E.startProgram([0x40, 0x83, 0x83, 0x60, 0x60], 'Five Blocks');
const two2 = () => E.startProgram([0x61, 0x82], 'Delay + Hall');

test('Quadraverb 2: block types, pages and presets from the v2.01e tables', () => {
  assert.equal(E.TYPES.length, 53);
  assert.deepEqual([1, 2, 3, 4].map((f) => E.TYPES.filter((t) => t.f === f).length), [19, 13, 7, 14]);
  assert.deepEqual(['LOWPASS FILTER', 'MONO CHORUS', 'MONO DELAY', 'MONO ROOM'].map((n, i) => E.TYPES.find((t) => t.cfg === (i + 1) << 5).name), ['LOWPASS FILTER', 'MONO CHORUS', 'MONO DELAY', 'MONO ROOM']);
  // a type's block data: one byte per page, two for 16-bit pages (pack routine 74C3)
  for (const t of E.TYPES) {
    assert.equal(Math.max(...t.pages.map((p) => p.off + (p.w ? 2 : 1))), t.size, t.name);
    assert.equal(t.def.length, 2 * t.size, t.name);
    for (const pg of t.pages) if (!pg.stub && !pg.raw) assert.equal(texts(pg).length, E.pageValues(pg).raws.length, `${t.name} ${pg.label}`);
  }
  const lr = E.typeOf(0x8a);
  assert.deepEqual([lr.name, lr.size], ['LARGE ROOM', 18]);
  assert.deepEqual(lr.pages.slice(0, 6).map((p) => p.label), ['DECAY', 'DAMPING HI', 'LO', 'DENSITY', 'DIFFUSION', 'INPUT HIGH FREQ ROLL OFF']);
  const roll = page(0x8a, 'INPUT HIGH FREQ ROLL OFF');
  assert.deepEqual([roll.off, roll.w, roll.step, texts(roll)[0], texts(roll).at(-1)], [5, 1, 50, '200Hz', '20000Hz']);
  assert.deepEqual([texts(page(0x8a, 'DECAY'))[0], texts(page(0x8a, 'DECAY')).at(-1)], ['2.10s', '32.3s']);
  assert.deepEqual(texts(page(0x8a, 'GATE TRIG')), ['OFF', 'LEFT', 'RIGHT', 'L&R']);
  const gain = E.typeOf(0x28).pages.find((p) => p.mod === 'BANDPASS GAIN');
  assert.deepEqual([gain.min, gain.max, texts(gain)[0], texts(gain).at(-1)], [-140, 140, '-14.0dB', '+14.0dB']);
  const dly = E.typeOf(0x60);
  assert.deepEqual(dly.pages.map((p) => [p.label, p.mod ?? null]), [['DELAY', 'DELAY TIME'], ['DELAY (2)', null], ['FEEDBACK', 'FEEDBACK']]);
  assert.deepEqual([texts(dly.pages[0])[0], texts(dly.pages[0]).at(-1), texts(dly.pages[1])[4]], ['0.1mS', '5000.0mS', '1/4']);
  // the trigger types: bytes 0 / 1 have no page, only a MOD target name
  assert.deepEqual(E.typeOf(0x31).pages.filter((p) => p.stub).map((p) => [p.off, p.mod]), [[0, 'PANNING TRIGGER 1'], [1, 'PANNING TRIGGER 2']]);
  // stereo outputs: LEFT / RIGHT route sources
  assert.deepEqual([E.typeOf(0x8a).outs, E.typeOf(0x40).outs], [['INMIX', 'MIX', 'LEFT', 'RIGHT'], ['INMIX', 'MIX', 'MIX', 'MIX']]);
  assert.equal(E.PRESET_NAMES.length, 100);
  assert.deepEqual([E.PRESET_NAMES[0], E.PRESET_NAMES[3], E.PRESET_NAMES[99]], ['Concert Hall', 'Rich Delays', '*** Bypass ***']);
  assert.deepEqual([E.MOD_SOURCES.length, E.MOD_SOURCES[0], E.MOD_SOURCES[129]], [130, 'PITCH BEND', 'LOCAL GENERATOR 2']);
  assert.deepEqual([E.ROUTE_LEVELS.length, E.ROUTE_LEVELS[0], E.ROUTE_LEVELS[58]], [59, 'OFF', '+0.0dB']);
  assert.deepEqual(E.GENS.map((g) => g.name), ['ENVELOPE', 'PEAK FOLLOWER', 'RAMP', 'LOW FREQ. OSCILLATOR', 'FOOTSWITCH']);
});

test('Quadraverb 2 programs: layout, routes, SysEx codecs as the firmware checked them', () => {
  const d = five();
  const lay = E.layout(d);
  assert.deepEqual(lay.blocks.map((b) => [b.k, b.type.name, b.off]), [[0, 'MONO CHORUS', 92], [1, 'PLATE   1', 97], [2, 'PLATE   1', 112], [3, 'MONO DELAY', 127], [4, 'MONO DELAY', 131]]);
  const rs = E.readRoutes(d);
  assert.equal(rs.length, 22);
  const name = (r) => `${E.sourceName(d, r.cell % 34)} -> ${E.destName(d, Math.floor(r.cell / 34))} ${E.ROUTE_LEVELS[r.level]}`;
  assert.deepEqual([name(rs[0]), name(rs[12])], ['INPUT LEFT -> PCH 1 -12.0dB', 'RVB 2 LEFT -> OUT L -6.0dB']);
  const w = Uint8Array.from(d);
  E.writeRoutes(w, rs);
  assert.deepEqual(Array.from(w), Array.from(d));
  // 7-bit stream: the global dump the firmware sent, a program round trip
  assert.equal(Buffer.from(E.unpack7(E.CHECKS.globalMsg.slice(6, -1), 14)).toString('hex'), E.CHECKS.global);
  const m = E.programMessage(E.EDIT_BUFFER, d);
  assert.equal(m.length, 301);
  assert.deepEqual(m.slice(0, 7), [0xf0, 0, 0, 0x0e, 0x0f, 0x02, 0x64]);
  assert.deepEqual(Array.from(E.parseProgram(m).data), Array.from(d));
  assert.deepEqual(E.programMessage(105, d).slice(5, 7), [0x0c, 5]);
  assert.deepEqual(E.requestMessage(105), [0xf0, 0, 0, 0x0e, 0x0f, 0x0d, 5, 0xf7]);
  // the page value message the firmware applied (DECAY of block 1 to 7)
  assert.deepEqual(E.editMessage(0, 1, 1, 1, 7), E.CHECKS.edit01);
  assert.equal(E.CHECKS.edit01Result, 7);
  // what CONFIG does to a program: every case the firmware took, byte for byte
  let n = 0;
  for (const c of E.CHECKS.config) {
    const b = hex(c.before);
    const a = hex(c.after);
    if (b[E.P.cfg + c.block] === a[E.P.cfg + c.block] && c.cfg !== b[E.P.cfg + c.block]) continue; // refused (DSP)
    assert.deepEqual(Array.from(E.setBlockTypes(b, { [c.block]: c.cfg })), Array.from(a), `${c.base} ${c.block} ${c.cfg}`);
    n++;
  }
  assert.equal(n, 8);
});

test('Quadraverb 2 parameters: blocks, pages, MODs, routes, name, globals', () => {
  const d = five();
  const vis = visible(prog, d).map((p) => view(p, d).label);
  assert.ok(vis.includes('PCH 1: MONO CHORUS'));
  assert.ok(vis.includes('SPEED'));
  assert.ok(!visible(prog, d).some((p) => p.key === 'b5p0'));
  // a block page reads and writes its bytes in the block's data
  const sp = byKey(prog, 'b0p0');
  assert.equal(view(sp, d).label, 'SPEED');
  assert.equal(readParam(d, sp), 15);
  writeParam(d, sp, 50);
  assert.equal(d[92], 50);
  assert.deepEqual(sp.send(50, {}, d), E.editMessage(0, 1, 1, 1, 50));
  // 16-bit page: PLATE 1 INPUT HIGH FREQ ROLL OFF of block 2
  const i = E.typeOf(0x83).pages.findIndex((p) => p.label === 'INPUT HIGH FREQ ROLL OFF');
  const roll = byKey(prog, `b1p${i}`);
  writeParam(d, roll, 5000);
  assert.deepEqual([d[97 + 5], d[97 + 6]], [0x13, 0x88]);
  // a type change through the parameter moves the following blocks
  const cfg = byKey(prog, 'b0cfg');
  writeParam(d, cfg, 0x41);
  assert.equal(E.layout(d).blocks[1].off, 98);
  assert.equal(E.readRoutes(d).length, 22);
  // MOD target lists follow the blocks and routes
  const tg = E.modTargets(d, 2).map(([, s]) => s);
  assert.equal(tg[0], 'DECAY');
  assert.ok(tg.includes('INPUT LEFT LEVEL'));
  assert.equal(E.modTargets(d, 11).at(-1)[1], 'MSTR EFFECT LEVEL');
  // routes: delete, add
  const r0 = byKey(prog, 'r0c');
  writeParam(d, r0, 0xffff);
  assert.equal(E.readRoutes(d).length, 21);
  const add = byKey(prog, 'r21c');
  assert.ok(!view(add, d).hidden);
  writeParam(d, add, E.cellOf(9, 0));
  assert.equal(E.readRoutes(d).length, 22);
  assert.equal(E.readRoutes(d)[0].cell, 0x301 - 0x300);
  // name
  E.setName(d, 'Edited');
  assert.equal(prog.name(d), 'Edited');
  // globals: footswitch range (9 bits split over two bytes), the program table
  const s = sys.init();
  const fs = sys.params.find((p) => p.key === 'gl1');
  assert.equal(readParam(s, fs), 0);
  writeParam(s, fs, 260);
  assert.deepEqual([s[1], s[13] & 1], [4, 1]);
  writeParam(s, byKey(sys, 't5'), 205);
  const t = E.tableMessage(s);
  assert.deepEqual(t.slice(0, 6), E.CHECKS.tableMsg.slice(0, 6));
  assert.deepEqual(t.slice(6 + 10, 6 + 12), [205 & 0x7f, 1]); // low 7 bits, then bit 8 << 1 | bit 7
  const back = sys.receive(Uint8Array.from(t), sys.init());
  assert.equal(readParam(back, byKey(sys, 't5')), 205);
  assert.deepEqual(Array.from(sys.receive(Uint8Array.from(E.globalsMessage(s)), sys.init()).slice(0, 14)), Array.from(s.slice(0, 14)));
});

test('Quadraverb 2 against its simulator: requests, stores, page values, globals', async () => {
  const t = new LoopbackTransport({ id: 'alesis-quadraverb2', model: 'Quadraverb 2', sysex: '00 00 0E' }, qv2);
  const c = new DeviceClient(t, { minGap: 1, timeout: 800 });
  const sim = t.sim;
  const got = await c.request(Uint8Array.from(prog.request()), { match: (_m, r) => prog.match(r) });
  assert.equal(E.nameOf(prog.decode(got.raw)), 'Concert Hall');
  const d = five();
  E.setName(d, 'STORED');
  for (const m of prog.slots.store(1, 7, {}, d)) await c.send(Uint8Array.from(m));
  await c.drain();
  assert.equal(E.nameOf(sim.state.users[107]), 'STORED');
  const back = await c.request(Uint8Array.from(E.requestMessage(107)), { match: (_m, r) => E.parseProgram(r)?.n === 107 });
  assert.equal(E.nameOf(E.parseProgram(back.raw).data), 'STORED');
  // a page value goes into the edit buffer
  await c.send(Uint8Array.from(byKey(prog, 'b0p0').send(9, {}, sim.state.edit)));
  await c.drain();
  assert.equal(sim.state.edit[92], 9);
  await c.send(Uint8Array.from(byKey(prog, 'lv1').send(40, {}, sim.state.edit)));
  await c.drain();
  assert.equal(sim.state.edit[E.P.levels + 1], 40);
  // globals
  const g = await c.request(Uint8Array.from([...E.HEAD, 0x08, 0xf7]), { match: (_m, r) => E.isQv2(r) && r[5] === 0x07 });
  assert.equal(sys.receive(g.raw, sys.init())[0], 6);
});

test('Quadraverb 2 translator, monitor and library', () => {
  const d = two2();
  const c = prog.toCommon(d);
  assert.equal(c.kind, 'effect');
  assert.ok(c.effects.reverb && c.effects.delay);
  assert.deepEqual(Array.from(prog.fromCommon(c).data), Array.from(d));
  const f = prog.fromCommon({ effects: { reverb: { type: 'HALL', time: 0.5, level: 1 } } });
  assert.ok(E.layout(f.data).blocks.some((b) => b.type.f === 4));
  assert.ok(f.report.approximated.length > 0);
  assert.equal(E.dspRefusal(f.data), 0);
  const m = E.programMessage(3, d);
  assert.match(qv2.describe(m), /User 0-03/);
  const items = qv2.libraryItems([Uint8Array.from(m), Uint8Array.from(E.globalsMessage(sys.init()))]);
  assert.deepEqual(items.map((x) => x.object), ['effect', 'system']);
});

// What the v2.01e firmware does with what it takes, as the emulator showed it (tools/alesis/emu/check_quadraverb2.mjs,
// tests/alesis-emu.test.js): the editor models it.
const T = (name) => E.TYPES.find((t) => t.name === name);
const withBlocks = (names) => { const d = E.setBlockTypes(E.initProgram(), names.map((n) => (n ? T(n).cfg : 0)).concat(Array(8).fill(0)).slice(0, 8)); E.writeRoutes(d, []); return d; };
const setWord = (d, k, off, v) => { const o = E.blockOf(d, k).off + off; d[o] = v >> 8; d[o + 1] = v & 0xff; };

test('Quadraverb 2 unit model: the MOD check of a program load (797D), GLOBAL rules, bypass, pacing', () => {
  const d = two2();
  d.set([130, 0, 5, 40], E.P.mods); // SOURCE beyond 129 and TO block 0
  d.set([3, 12, 5, 40], E.P.mods + 4); // TO block 12
  d.set([3, 2, 0x92, 40], E.P.mods + 8); // MIX target 18
  d.set([3, 2, 0x62, 40], E.P.mods + 12); // route column 34
  d.set([3, 2, 0x20, 40], E.P.mods + 16); // block parameter 32
  d.set([3, 2, 0x1f, 40], E.P.mods + 20); // block parameter 31: kept
  E.unitLoad(d);
  assert.deepEqual(Array.from(d.slice(E.P.mods, E.P.mods + 24)), [0, 1, 5, 0, 3, 1, 5, 0, 3, 2, 0, 0, 3, 2, 0, 0, 3, 2, 0, 0, 3, 2, 0x1f, 40]);
  // GLOBAL: the clock follows the input, THRU needs the optical input, OUT L never equals OUT R
  const s = sys.init();
  assert.equal(s[13], 2, 'the first power-up: footswitch TO User1-99 (0x12B)');
  s[4] = 0; s[5] = 1; s[10] = 1; s[8] = 3; s[9] = 3;
  assert.equal(E.fitGlobals(s), 3);
  assert.deepEqual([s[5], s[10], s[8]], [0, 0, 4]);
  s[4] = 1; s[5] = 2; s[10] = 1; s[8] = 8; s[9] = 8;
  E.fitGlobals(s);
  assert.deepEqual([s[5], s[10], s[8]], [1, 1, 7]);
  assert.deepEqual(E.expandTexts(E.GLOBAL_PAGES.find((p) => p.off === 0xf7).t), ['INTERNAL', 'OPTICAL', '48kHz INPUT']);
  assert.deepEqual(E.expandTexts(E.GLOBAL_PAGES.find((p) => p.off === 0xfc).t), ['NORMAL', 'THRU']);
  assert.deepEqual(E.expandTexts(E.GLOBAL_PAGES.find((p) => p.off === 0xfb).t), ['1', '2', '3', '4', '5', '6', '7', '8']);
  // bypass goes live as 0F; the unit's 0F (BYPASS key) and 0A (a refusal) are taken
  const bp = byKey(prog, 'b2bypass');
  const x = five();
  writeParam(x, bp, 1);
  assert.deepEqual(bp.send(1, {}, x), E.bypassMessage(x[E.P.bypass]));
  assert.deepEqual(E.bypassMessage(0x66), [0xf0, 0, 0, 0x0e, 0x0f, 0x0f, 0x33, 0x00, 0xf7]);
  assert.equal(prog.receive(Uint8Array.from(E.bypassMessage(0x81)), x, {})[E.P.bypass], 0x81);
  const ctx = {data: {} };
  assert.ok(prog.receive(Uint8Array.from([0xf0, 0, 0, 0x0e, 0x0f, 0x0a, 1, 0xf7]), x, ctx));
  assert.match(prog.warning(ctx), /EFFECT MEMORY IS FULL/);
  prog.decode(Uint8Array.from(E.programMessage(E.EDIT_BUFFER, x)), ctx);
  assert.equal(prog.warning(ctx), null);
  assert.match(qv2.describe([0xf0, 0, 0, 0x0e, 0x0f, 0x0a, 2, 0xf7]), /OUT OF LFOs/);
  // the time the unit needs after a message (its 1 KB receive ring)
  assert.equal(qv2.gapAfter(E.programMessage(E.EDIT_BUFFER, x)), 380);
  assert.equal(qv2.gapAfter(E.programMessage(5, x)), 40);
  assert.equal(qv2.gapAfter(E.editMessage(0, 1, 1, 1, 5)), 60);
  assert.equal(qv2.gapAfter(E.editMessage(1, 1, 2, 1, 5)), 120);
  assert.equal(qv2.gapAfter(E.globalsMessage(s)), 120);
  // a block changed on the CONFIG pages is no longer bypassed
  const y = five();
  y[E.P.bypass] = 0xff;
  assert.equal(E.setBlockTypes(y, { 2: 0x20 })[E.P.bypass], 0xfb);
});

test('Quadraverb 2 DSP resources: delay memory, LFOs, trigger units, multi taps; refused changes are not sent', () => {
  // the delay memory of a time t (0.1 mS): checked for every t against the firmware's compiler
  assert.deepEqual([1, 2, 3, 6, 10, 16, 1500, 50000].map(E.delayWords), [5, 10, 14, 30, 48, 78, 7200, 240000]);
  for (let n = 0; n < 100; n++) assert.equal(E.dspRefusal(E.demoProgram(n)), 0, `demo preset ${n} runs`);
  assert.equal(E.dspUse(E.startProgram([0x8a])).memory, 0x100 + 225584);
  const two = withBlocks(['STEREO DELAY', 'STEREO DELAY']);
  setWord(two, 0, 0, 50000); setWord(two, 0, 4, 50000); setWord(two, 1, 0, 50000);
  assert.equal(E.dspRefusal(two), 1);
  assert.equal(E.dspRefusal(withBlocks(['STEREO CHORUS', 'STEREO CHORUS', 'STEREO CHORUS', 'STEREO CHORUS', 'STEREO CHORUS'])), 2);
  assert.equal(E.dspRefusal(withBlocks(['PHASOR', 'RING MODULATOR'])), 8);
  assert.equal(E.dspRefusal(withBlocks(['SAMPLING', 'SAMPLING'])), 0);
  assert.equal(E.dspRefusal(withBlocks(['MULTI TAP DELAY', 'MULTI TAP DELAY', 'MULTI TAP DELAY', 'MULTI TAP DELAY'])), 8);
  const tap = withBlocks(['MULTI TAP DELAY']);
  assert.equal(E.dspUse(tap).memory, 0x100 + 2 + E.delayWords(5 * 1500), 'the five taps together');
  // a live delay time that does not fit: nothing sent, the value taken back, as the unit's EDIT page refuses it
  const d = withBlocks(['MULTI TAP DELAY']);
  const p = byKey(prog, 'b0p0');
  const before = Uint8Array.from(d);
  writeParam(d, view(p, d), 50000);
  assert.equal(p.send(50000, {}, d), null);
  assert.match(p.after(d, 50000, {}), /EFFECT MEMORY IS FULL/);
  assert.deepEqual(Array.from(d), Array.from(before));
  writeParam(d, view(p, d), 44000);
  assert.ok(p.send(44000, {}, d));
  assert.equal(p.after(d, 44000, {}), null);
  // a block type the unit cannot add: refused the same way
  const c = withBlocks(['PHASOR']);
  const cp = byKey(prog, 'b1cfg');
  writeParam(c, cp, T('RING MODULATOR').cfg);
  assert.equal(cp.send(0, {}, c), null);
  assert.match(cp.after(c, 0, {}), /BLOCK COMBINATION NOT ALLOWED/);
  assert.equal(c[E.P.cfg + 1], 0);
  // SAMPLING: MAXIMUM SAMPLE LENGTH sets START 0 and END to it, every SAMPLING block takes the edited one's data
  const sm = withBlocks(['SAMPLING', null, 'SAMPLING']);
  const mx = byKey(prog, 'b0p4');
  writeParam(sm, view(mx, sm), 30000);
  mx.after(sm, 30000, {});
  const b0 = E.blockOf(sm, 0).off, b2 = E.blockOf(sm, 2).off;
  assert.deepEqual(Array.from(sm.slice(b0 + 4, b0 + 10)), [0x75, 0x30, 0, 0, 0x75, 0x30]);
  assert.deepEqual(Array.from(sm.slice(b2, b2 + 14)), Array.from(sm.slice(b0, b0 + 14)));
  assert.ok(view(byKey(prog, 'b0p5'), sm).readOnly && view(byKey(prog, 'b0p6'), sm).readOnly, 'START / END follow the recording');
});

test('Quadraverb 2 presets: Edit reads one from the unit through the program table, Play sends it', async () => {
  const sim = E._test.simulate(), sent = [];
  let answers = [];
  const send = async (m) => { sent.push(Array.from(m)); answers = sim.handle(Uint8Array.from(m)) || []; };
  const api = { ctx: { channel: 0 }, g: { demo: true, connected: true }, send, request: async (m, match, parse) => { await send(m); return parse(answers.find(match)); } };
  assert.equal(sim.state.system[E.TABLE_AT + 15], 0, 'the table as a reset leaves it: every number selects Preset00');
  const d = await prog.slots.fetch(api, 2, 7);
  assert.deepEqual(Array.from(d), Array.from(E.demoProgram(7)));
  assert.equal(sim.state.system[E.TABLE_AT + 15], 0, 'the table is put back');
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0), [[0xc0, 7]]);
  sent.length = 0;
  await prog.slots.play(api, 2, 7);
  E.unitLoad(d);
  assert.deepEqual(sent.at(-1), E.programMessage(E.EDIT_BUFFER, d));
  // MIDI PROGRAM CHANGE OFF: said in plain words, and the unit plays what it did
  const was = Uint8Array.from(sim.state.edit), off = { ...api, send: async (m) => { if (m[0] === 0xf0) await send(m); } };
  await assert.rejects(prog.slots.fetch(off, 2, 9), /MIDI PROGRAM CHANGE to TABLE/);
  assert.deepEqual(Array.from(sim.state.edit), Array.from(was));
  await assert.rejects(prog.slots.fetch({ ...api, g: { connected: false } }, 2, 9), /Connect the Quadraverb 2/);
});

test('Quadraverb 2: a program it could not run is said, though the app hands out a new ctx at every use', () => {
  const data = {}, ctx = () => ({ channel: 0, data });
  const d = prog.init();
  assert.equal(prog.warning(ctx()), null);
  assert.ok(prog.receive(Uint8Array.from([0xf0, 0, 0, 0x0e, 0x0f, 0x0a, 1, 0xf7]), d, ctx()), 'the refusal (0A) is taken');
  assert.match(prog.warning(ctx()), /could not run the program/);
  prog.decode(E.programMessage(E.EDIT_BUFFER, d), ctx());
  assert.equal(prog.warning(ctx()), null, 'gone once the program is read');
});

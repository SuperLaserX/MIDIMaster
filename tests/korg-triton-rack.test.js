// Korg TRITON-Rack (korg-triton-rack.js, built by korg-triton-def.js): its messages, banks, objects, the multi memory
// with its fresh reads, files and translators against the simulator, and its parameters against the OS 1.5.2's own
// setters (re/korg/triton/tools/rack_set41.py ran them in an SH-3 interpreter; skipped where that file is absent). No
// TRITON-Rack here: nothing in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-triton-rack.js';
import * as M from '../js/devices/defs/korg-triton-midi.js';
import * as O from '../js/devices/defs/korg-triton-objects.js';
import * as C from '../js/devices/defs/korg-triton-commands.js';
import * as L from '../js/devices/defs/korg-triton-library.js';
import * as S from '../js/devices/defs/korg-triton-seq.js';
import * as SIM from '../js/devices/defs/korg-triton-sim.js';
import * as K from '../js/devices/defs/korg-triton-model.js';
import { readRackPcg, writeRackPcg } from '../js/devices/defs/korg-triton-pcg.js';
import { readParam as rp } from '../js/core/model/memmap.js';
import microx from '../js/devices/defs/korg-microx.js';
import { deviceFamily } from '../js/devices/families.js';
import { loadDef } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const { msg, unit } = M;
const DATA = K.TRITON_RACK.data;
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-triton-rack' } };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const bytes = (d) => Array.from(d);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const refusal = (sim, m) => { const r = sim.handle(U(m)); return [r[0][4], r[0][5]]; };
const param = (k, group, label) => T.PARAMS[k].find((p) => p.group === group && p.label === label && !p.spare);
const part = (k, t, label) => T.PARAMS[k].find((p) => p.section === `t${t}` && p.label === label);
const setName = (d, name, at = 0) => { d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)), at); return d; };
/** A page api over the simulator: requests answered at once, sends handed on. */
function fakeApi(sim) {
  const client = {
    async request(b, { match }) {
      const out = (sim.handle(U(b)) || []).filter((x) => x[0] === 0xf0).map(U);
      const hit = out.find((r) => match(null, r));
      if (!hit) throw new Error('no reply');
      return { raw: hit };
    },
    async send(b) { sim.handle(U(b)); },
    s: { replyBps: 200000, timeout: 100 },
  };
  const g = { client, def, setBusy() {}, objectData: {}, setObjectData(o, d) { g.objectData[o] = d; } };
  return { ctx, g, toast() {}, send: (list) => { for (const m of list) sim.handle(U(m)); } };
}
/** What a page does with one change: the data written, the messages sent to the unit. */
function edit(sim, key, d, p, v) {
  writeParam(d, p, v);
  const c = { ...ctx, data: { [key]: d } };
  const out = p.send ? p.send(v, c) : obj(key).sendParam(p, v, d, c);
  for (const m of out || []) assert.ok([0x23, 0x40].includes(answer(sim, m)), `${p.label}: ${def.describe(U(m))}`);
  return (out || []).map((m) => m[4]);
}

test('TRITON-Rack: registered, a workstation, identity 50 / 1C', async () => {
  assert.equal(await loadDef('korg-triton-rack'), def);
  assert.equal(deviceFamily({ id: 'korg-triton-rack', type: 'syn' }), 'workstation');
  assert.equal(deviceFamily({ id: 'korg-triton-le', type: 'syn' }), 'workstation');
  const reply = (family, member) => U([0xf0, 0x7e, 0x02, 0x06, 0x02, 0x42, family, 0x00, member, 0x00, 0x05, 0x00, 0x01, 0x00, 0xf7]);
  assert.deepEqual(def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]).map((m) => [...m]), [[0xf0, 0x7e, 0, 6, 2, 0x42, 0x50, 0, 0x1c, 0, 5, 0, 1, 0, 0xf7]], 'as the OS builds it (0x00495A30), 1.5.2');
  assert.equal(def.identity(reply(0x50, 0x1c)), true);
  assert.equal(def.describeIdentity(reply(0x50, 0x1c)), 'Korg TRITON-Rack (global channel 3)');
  assert.equal(def.identity(reply(0x50, 0x02)), false, 'another TRITON');
  assert.equal(def.identity(reply(0x63, 1)), false, 'the TRITON Le');
  assert.equal(def.recognise(U(msg.programRequest(ctx))), true);
  assert.equal(microx.recognise(U(msg.programRequest(ctx))), false);
  assert.equal(def.link({ input: 'x' }).key, 'din');
  assert.ok(def.unitSetup.some((x) => x.required && /Exclusive/.test(x.name)));
});

test('TRITON-Rack: objects, banks, numbers and names', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['program', 540], ['mossprogram', 604], ['combination', 448], ['multi', 3992], ['global', 850], ['drumkit', 4112], ['arppattern', 320], ['master', 18]]);
  const s = obj('program').slots;
  assert.deepEqual(s.banks.map(([, l]) => l.split(' ')[0]), ['A', 'B', 'C', 'D', 'E', ...'ABCDEFGH'].map((x, i) => (i < 5 ? x : `EXB-${x}`)).concat(['G', ...Array.from({ length: 9 }, (_, i) => `g(${i + 1})`), 'g(d)']));
  assert.equal(s.slotLabel(0, 0), 'I-A000');
  assert.equal(s.slotLabel(6, 127), 'E-A127');
  assert.equal(s.slotLabel(14, 0), 'G001');
  assert.equal(s.names(14)[0], 'Acoustic Piano');
  assert.equal(s.writable(13), true);
  assert.equal(s.writable(14), false);
  assert.deepEqual(obj('mossprogram').slots.banks, [[5, 'F']]);
  assert.equal(obj('combination').slots.banks.length, 13);
  assert.equal(obj('combination').slots.slotLabel(12, 5), 'E-H005');
  assert.equal(obj('drumkit').slots.count, 144);
  assert.equal(obj('arppattern').slots.count, 328);
  // the bank a timbre stores and the slot's bank, both ways; a kit's number in a Drums program
  for (let b = 0; b <= K.BANK_GD; b++) assert.equal(K.bankOfField(K.fieldOfBank(b)), b);
  for (let k = 0; k < 153; k++) assert.equal(K.kitOfWord(K.wordOfKit(k)), k);
  const sel = part('combination', 0, 'Program Select');
  const c = { ...ctx, names: { program: new Map([['6:3', 'Board Piano']]) } };
  assert.equal(sel.dynamic(SIM.initCombi(), c).options.find(([v]) => v === ((17 << 7) | 3))[1], 'E-A003 Board Piano');
});

test('TRITON-Rack: every value has its text; enumerations are lists; no unmapped byte without a note', () => {
  let shown = 0;
  for (const [key, params] of Object.entries(T.PARAMS)) {
    const keys = new Set(params.map((p) => p.key));
    assert.equal(keys.size, params.length, `${key}: keys`);
    const o = obj(key);
    const d = o.init();
    for (const p of params) {
      if (p.hidden || p.spare || p.key.startsWith('kx')) continue;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden) continue;
      const v = rp(d, q);
      const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
      assert.ok(text != null && !/\\x|undefined|NaN|\[object/.test(text), `${key} ${p.group} ${q.label} = ${v}: ${text}`);
      const bad = /\\x|undefined|NaN|\[object/;
      if (q.options) assert.ok(!q.options.some(([, l]) => bad.test(l)), `${key} ${p.group} ${q.label}: options`);
      else for (const x of [q.min, q.max]) if (q.format && Number.isFinite(x)) assert.ok(!bad.test(q.format(x)), `${key} ${p.group} ${q.label} = ${x}: ${q.format(x)}`);
      shown++;
    }
  }
  assert.ok(shown > 7500, `${shown} values`);
  // every value of every effect type, in IFX1
  let values = 0;
  for (let t = 0; t < DATA.EFFECTS.length; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      if (!q || q.hidden) continue;
      for (let v = q.min; v <= q.max; v++, values++) {
        const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        if (text == null || /[^ -~]|\\x|undefined|NaN/.test(text)) assert.fail(`effect ${t} ${q.label} = ${v}: ${text}`);
      }
    }
  }
  assert.ok(values > 250000, `${values} effect values`);
  for (const p of T.PARAMS.program.concat(T.PARAMS.mossprogram)) if (/AMS\d?$|Assign$|Waveform$/.test(p.label) && !p.spare && !p.fx && p.osc === undefined) assert.ok(p.options, `${p.group} ${p.label} is a list`);
});

test('TRITON-Rack: the writes are the OS\'s own setters (SH-3 interpreter)', { skip: !fs.existsSync(new URL('../re/korg/triton/work/rack_set41.json', import.meta.url)) }, () => {
  const J = JSON.parse(fs.readFileSync(new URL('../re/korg/triton/work/rack_set41.json', import.meta.url)));
  const INIT = { program: DATA.INIT_PROGRAM, moss: DATA.INIT_MOSS, combination: DATA.INIT_COMBI, multi: DATA.INIT_MULTI };
  const seen = {};
  for (const [k, init] of Object.entries(INIT)) {
    const params = T.PARAMS[k === 'moss' ? 'mossprogram' : k];
    const by = new Map(params.filter((p) => p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && p.osc === undefined).map((p) => [`${p.sg}:${p.si}`, p]));
    let values = 0;
    for (const [sg, si, , was, sets] of J[k]) {
      const types = [init[O.MOSS_TYPE_AT[0]], init[O.MOSS_TYPE_AT[1]]];
      let p = by.get(`${sg}:${si}`);
      if (!p && k === 'moss') {
        const t = DATA.MOSS_OSC.findIndex((o) => o[1] === sg);
        const d = U(init);
        for (const o of [0, 1]) {
          d[O.MOSS_TYPE_AT[0]] = o ? 0 : t; d[O.MOSS_TYPE_AT[1]] = o ? t : 0;
          const hit = params.find((q) => q.osc === o && String(q.address(d)) === `${sg},${si}`);
          if (hit) { p = hit; types[0] = d[O.MOSS_TYPE_AT[0]]; types[1] = d[O.MOSS_TYPE_AT[1]]; break; }
        }
      }
      assert.ok(p, `${k} ${sg}:${si}: no parameter`);
      // the editor's own part: a new effect or oscillator type loads values, Voice Reserve is held at what is left
      if (p.fmt === 'fx' || O.MOSS_TYPE_AT.includes(p.offset) && k === 'moss') continue;
      for (const [v, change] of sets) {
        if (v === was) continue;
        const os = U(init);
        for (const [at, b] of change) os[at] = b;
        const mine = U(init);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = types[0]; mine[O.MOSS_TYPE_AT[1]] = types[1]; }
        if (p.label === 'Voice Reserve' && v > p.dynamic(mine).max) continue;
        writeParam(mine, p, v);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = init[O.MOSS_TYPE_AT[0]]; mine[O.MOSS_TYPE_AT[1]] = init[O.MOSS_TYPE_AT[1]]; }
        assert.deepEqual(bytes(mine), bytes(os), `${k} ${p.group} ${p.label} = ${v}`);
        values++;
      }
    }
    seen[k] = values;
  }
  assert.ok(seen.program > 1300 && seen.moss > 2700 && seen.combination > 1700 && seen.multi > 3100, JSON.stringify(seen));
});

test('TRITON-Rack: the simulator refuses as the OS does (mode, protect, banks, the EXB-MOSS board)', () => {
  const sim = def.simulate();
  assert.deepEqual(bytes(sim.handle(U(msg.modeRequest(ctx)))[0].slice(4, 7)), [0x42, 2, 1]);
  assert.deepEqual(refusal(sim, msg.param(ctx, 3, 0, 0, 1)), [0x24, 2], 'a change in another mode');
  assert.deepEqual(refusal(sim, msg.kitParam(ctx, 0, 60, 0, 1)), [0x24, 2], '53 outside Global mode');
  assert.deepEqual(refusal(sim, msg.programsRequest(ctx, M.KIND.bank, 14)), [0x24, 1], 'no bank 14');
  assert.equal(answer(sim, [0xf0, 0x42, 0x30, 0x50, 0x1e, 0, 0xf7]), 0x26, 'a function it does not have');
  const bank = sim.handle(U(msg.programsRequest(ctx, M.KIND.bank, 5)))[0];
  assert.equal(M.dumpData(U(bank)).length, 128 * 604);
  sim.state.protect = 1;
  assert.deepEqual(refusal(sim, msg.programs(ctx, SIM.initProgram(), M.KIND.one, 0, 0)), [0x24, 0]);
  assert.equal(answer(sim, msg.writeProgram(ctx, 0, 0)), 0x22);
  const bare = SIM.simulate({ moss: false });
  assert.deepEqual(refusal(bare, msg.program(ctx, SIM.initMoss())), [0x24, 2]);
  assert.deepEqual(refusal(bare, msg.programsRequest(ctx, M.KIND.bank, 5)), [0x24, 1]);
});

test('TRITON-Rack: programs: live changes, store, play, the two kinds', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const o = obj('program');
  const d = Uint8Array.from(await o.fetch(api));
  assert.equal(O.nameOf(d), 'Program I-A000');
  const cut = param('program', 'Filter1 Basic', 'A Frequency');
  assert.deepEqual(edit(sim, 'program', d, cut, 40), [0x4e, 0x40], 'the mode, then the program whole');
  assert.deepEqual(edit(sim, 'program', d, cut, 41), [0x41], 'then the change alone');
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  // an effect type loads its defaults: the program goes whole; its parameters are 41s
  const fx2 = param('program', 'IFX2', 'Insert Effect');
  edit(sim, 'program', d, fx2, 95);
  const p2 = T.PARAMS.program.find((p) => p.fx === 'IFX2' && p.si === 1);
  const r = p2.dynamic(d, ctx);
  assert.ok(!r.hidden && r.group.includes(DATA.EFFECT_TYPES[95]), 'IFX2 shows the type\'s parameters');
  assert.equal(param('program', 'IFX3', 'Insert Effect').dynamic(d, ctx).hidden, true, 'a double-size effect takes IFX3');
  assert.deepEqual(edit(sim, 'program', d, p2, r.min + 1), [0x41]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  // the Oscillator Mode is read back (the unit swaps the multisample and the drum kit)
  assert.deepEqual(edit(sim, 'program', d, param('program', 'Program Basic', 'Oscillator Mode'), 2), [0x41, 0x10]);
  assert.match(T.PARAMS.program.find((p) => p.label === 'High Multisample' && p.group === 'OSC1').dynamic(d, ctx).label, /Drum Kit/);
  // Store, then Play and a stored read
  for (const m of o.slots.store(13, 127, ctx, setName(d, 'Stored E-H127'))) sim.handle(U(m));
  assert.equal(O.nameOf(sim.programs[13][127]), 'Stored E-H127');
  assert.equal(O.nameOf(await o.slots.fetch(api, 13, 127)), 'Stored E-H127');
  api.send(o.slots.recall(6, 5, ctx));
  assert.equal(O.nameOf(sim.state.prog), 'Program E-A005');
  // a GM program is selected, then read
  assert.equal(O.nameOf(await o.slots.fetch(api, 14, 0)), 'Acoustic Piano');
  // a bank F program is the MOSS page's: the Program page says so and hands it over
  api.send(obj('mossprogram').slots.recall(5, 9, ctx));
  await assert.rejects(o.fetch(api), /MOSS Program page/);
  assert.equal(O.nameOf(api.g.objectData.mossprogram), 'Program I-F009');
  // the unit in another mode on its panel: the next change goes whole, in Prog Edit
  T.keep('program', d); unit.mode = 3;
  assert.equal(o.receive(U(msg.mode(ctx, 0)), d, ctx), null);
  assert.deepEqual(edit(sim, 'program', d, cut, 50), [0x4e, 0x40]);
  // a change on the unit's panel moves the page
  const moved = o.receive(U(msg.param(ctx, 3, cut.sg, cut.si, 12)), d, ctx);
  assert.equal(readParam(moved, cut), 12);
  const arp = o.receive(U(msg.param(ctx, 2, 5, 3, 1)), moved, ctx);
  assert.notDeepEqual(bytes(arp), bytes(moved), 'a Prog Play 41 (rack_notes.txt)');
});

test('TRITON-Rack: EXB-MOSS programs: the oscillator models\' parameters and their 41 addresses', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const o = obj('mossprogram');
  await assert.rejects(o.fetch(api), /not an EXB-MOSS program/);
  api.send(o.slots.recall(5, 0, ctx));
  const d = Uint8Array.from(await o.fetch(api));
  const type = [0, 1].map((k) => T.PARAMS.mossprogram.find((p) => p.offset === O.MOSS_TYPE_AT[k]));
  const osc = (k, name) => T.PARAMS.mossprogram.find((p) => p.osc === k && p.dynamic(d, ctx).label === name);
  edit(sim, 'mossprogram', d, osc(0, 'Level'), 20);
  assert.deepEqual(edit(sim, 'mossprogram', d, type[1], 5), [0x41, 0x10], 'a new model is read back');
  const depth = osc(1, 'Modulation Depth');
  assert.deepEqual(depth.address(d), [DATA.MOSS_OSC[5][1], depth.slot + DATA.MOSS_OSC[5][2]]);
  assert.deepEqual(edit(sim, 'mossprogram', d, depth, 77), [0x41]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  const back = o.receive(U(msg.param(ctx, 3, ...depth.address(d), 33)), d, ctx);
  assert.equal(readParam(back, depth), 33);
  // Brass and up are double size: no OSC2
  edit(sim, 'mossprogram', d, type[0], 9);
  assert.ok(T.PARAMS.mossprogram.filter((p) => p.osc === 1).every((p) => p.dynamic(d, ctx).hidden));
  for (let t = 0; t < 13; t++) { d[O.MOSS_TYPE_AT[0]] = t; assert.equal(T.PARAMS.mossprogram.filter((p) => p.osc === 0 && !p.dynamic(d, ctx).hidden).length, DATA.MOSS_OSC[t][3].filter((r) => !(r[11] & 2)).length); }
  for (const m of o.slots.store(5, 3, ctx, setName(Uint8Array.from(sim.state.prog), 'Brass F003'))) sim.handle(U(m));
  assert.equal(O.nameOf(sim.programs[5][3]), 'Brass F003');
});

test('TRITON-Rack: combinations, the global settings, kits and patterns live', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const c = Uint8Array.from(await obj('combination').fetch(api));
  const st = part('combination', 2, 'Status');
  assert.deepEqual(st.options.map(([, l]) => l), ['INT', 'Off', 'EXT', 'EX2']);
  assert.deepEqual(edit(sim, 'combination', c, st, 2), [0x4e, 0x49]);
  assert.equal(c[0xe0 + 2 * 0x1c + 2] >> 5, 3, 'EXT is stored 3');
  assert.deepEqual(edit(sim, 'combination', c, part('combination', 7, 'Volume'), 99), [0x41]);
  assert.deepEqual(bytes(sim.state.combi), bytes(c));
  for (const m of obj('combination').slots.store(12, 1, ctx, setName(c, 'E-H001 now'))) sim.handle(U(m));
  assert.equal(O.nameOf(sim.combis[12][1]), 'E-H001 now');
  // global: one dump on Send
  const g = Uint8Array.from(await obj('global').fetch(api));
  g[0] = 5;
  for (const m of obj('global').sendAll.build(g, ctx)) assert.equal(answer(sim, m), 0x23);
  assert.equal(sim.global[0], 5);
  // a drum kit: the first change sends the kit whole in Global mode and asks for the program; then a key's 53, at the
  // key played (the program's octave and transpose taken off)
  const kitPage = obj('drumkit');
  O.kitState.kit = 130;
  sim.state.prog[0x106] = 0xff; // OSC1 Octave -1
  const k = Uint8Array.from(await kitPage.fetch(api));
  assert.equal(O.nameOf(k), 'Kit 130(E-H)');
  const key = (n, column) => T.PARAMS.drumkit.find((p) => p.note === n && p.column === column);
  assert.deepEqual(edit(sim, 'drumkit', k, key(60, 'High Drumsample'), 33), [0x4e, 0x10, 0x52]);
  assert.equal(kitPage.receive(U(sim.handle(U(msg.programRequest(ctx)))[0]), k, ctx), null);
  assert.equal(O.kitState.shift, -12);
  writeParam(k, key(60, 'Pan'), 5);
  const out = kitPage.sendParam(key(60, 'Pan'), 5, k, { ...ctx, data: { drumkit: k } });
  assert.deepEqual([out.length, out[0][4], out[0][6], out[0][7]], [1, 0x53, 72, 1], 'kit 130, slot 60 is key 72');
  assert.equal(answer(sim, out[0]), 0x23);
  assert.deepEqual(bytes(sim.kits[130]), bytes(k));
  assert.deepEqual(edit(sim, 'drumkit', k, key(120, 'Pan'), 7), [0x52], 'a slot no key reaches: the kit whole');
  assert.deepEqual(bytes(sim.kits[130]), bytes(k));
  O.kitState.kit = 0;
  // a pattern: whole while the unit is in Global mode, then step by step
  O.arpState.pattern = 300;
  const a = Uint8Array.from(await obj('arppattern').fetch(api));
  const step = (s, l) => T.PARAMS.arppattern.find((p) => p.step === s && p.lane === l);
  assert.deepEqual(edit(sim, 'arppattern', a, step(5, 'Gate'), 70), [0x69]);
  for (const m of M.enterMode(ctx, 2)) sim.handle(U(m));
  assert.deepEqual(edit(sim, 'arppattern', a, step(6, 'Gate'), 71), [0x6d]);
  const tone = T.PARAMS.arppattern.find((p) => p.key === 'at3');
  assert.deepEqual(edit(sim, 'arppattern', a, tone, 61), [0x6d]);
  assert.deepEqual(bytes(sim.arps[300]), bytes(a));
  assert.deepEqual(edit(sim, 'arppattern', a, T.PARAMS.arppattern.find((p) => p.test === 3), 50), [0x4e, 0x41], 'the Test setup in Global mode');
  O.arpState.pattern = 0;
});

test('TRITON-Rack: the Multi page: 41s, whole writes read the memory first, slots', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  const o = obj('multi');
  const d = Uint8Array.from(await o.fetch(api));
  assert.equal(O.nameOf(d), 'Multi 000');
  assert.equal(o.warning(), null);
  const vol = part('multi', 15, 'Volume');
  assert.deepEqual(edit(sim, 'multi', d, vol, 77), [0x4e, 0x41]);
  assert.equal(readParam(S.multiRecord(sim.state.seq, 0), vol), 77);
  // a value without a 41 and a name: the memory read, then written; another multi changed on the unit meanwhile stays
  const five = setName(S.multiRecord(sim.state.seq, 5), 'Changed on unit');
  sim.state.seq = S.withMulti(sim.state.seq, 5, five);
  const rppr = T.PARAMS.multi.find((p) => p.group === 'RPPR C#2' && p.label === 'Pattern' && !p.hidden);
  assert.deepEqual(edit(sim, 'multi', d, rppr, 101), [], 'nothing at once');
  const pat = o.nameField.find((f) => f.card === 'Pattern U01');
  const named = pat.set(d, 'Groove A');
  for (const m of pat.send(named, ctx) || []) sim.handle(U(m));
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  const now = S.multiRecord(sim.state.seq, 0);
  assert.equal(readParam(now, rppr), 101);
  assert.equal(String.fromCharCode(...now.slice(O.PATTERN_NAMES[1], O.PATTERN_NAMES[1] + 8)), 'Groove A');
  assert.match(rppr.dynamic(now).options[1][1], /U01: Groove A/);
  assert.equal(O.nameOf(S.multiRecord(sim.state.seq, 5)), 'Changed on unit');
  // Store over a multi there is; none is made
  for (const m of o.slots.store(0, 1, ctx, setName(Uint8Array.from(now), 'Into 001'))) sim.handle(U(m));
  await T.seqIdle();
  assert.deepEqual(S.multiNames(sim.state.seq), [[0, 'Multi 000'], [1, 'Into 001'], [5, 'Changed on unit']]);
  const kept = Uint8Array.from(sim.state.seq);
  o.slots.store(0, 7, ctx, now);
  await T.seqIdle();
  assert.match(T.seqJob.last.text, /Nothing was written: Multi 007 is not on the TRITON-Rack/);
  assert.deepEqual(sim.state.seq, kept);
  await assert.rejects(o.slots.fetch(api, 0, 2), /Multi 002 is empty/);
  // the read fails: no 48 goes
  let sent = 0;
  const shy = fakeApi(sim);
  const ask = shy.g.client.request;
  let mute = false;
  shy.g.client.request = async (b, opt) => { if (b[4] === 0x48) sent++; if (mute && b[4] === 0x18) throw new Error('no reply'); return ask(b, opt); };
  await o.fetch(shy);
  mute = true;
  for (const m of o.sendAll.build(now, { ...ctx, data: { multi: now } })) sim.handle(U(m));
  await T.seqIdle();
  assert.match(T.seqJob.last.text, /Nothing was written: the TRITON-Rack's multis could not be read first/);
  assert.equal(sent, 0);
  assert.deepEqual(sim.state.seq, kept);
  await o.fetch(api);
  // a Branch Library send replaces every multi: it asks, and the page follows what the unit took
  const image = S.buildSeq([{ n: 3, record: SIM.initMulti('Sent 003'), events: new Uint8Array(8) }]);
  const m48 = U(msg.seq(ctx, image, S.seqSize(image)));
  assert.match(def.sendQuestion([m48]).text, /whole multi memory .*every multi on it now/);
  assert.equal(def.sendQuestion([U(msg.mode(ctx, 4))]), null);
  assert.equal(def.awaitOnSend(m48).ok(U(sim.handle(m48)[0])), true);
  assert.deepEqual(T.seq.image, image);
});

test('TRITON-Rack: PCG and .SNG files', async () => {
  const sim = def.simulate();
  const api = { ...fakeApi(sim), confirm: async () => true, form: async () => ({ n: '7', i: '0' }) };
  const items = [
    { object: 'program', bank: 13, index: 5, data: SIM.initProgram('PCG Program') }, { object: 'mossprogram', bank: 5, index: 6, data: SIM.initMoss('PCG MOSS') },
    { object: 'combination', bank: 12, index: 127, data: SIM.initCombi('PCG Combi') }, { object: 'drumkit', bank: 0, index: 143, data: SIM.initKit('PCG Kit') },
    { object: 'arppattern', bank: 0, index: 327, data: SIM.initArp('PCG Pattern') }, { object: 'global', bank: 0, index: 0, data: SIM.initGlobal() },
  ];
  const pcg = writeRackPcg(items);
  const read = readRackPcg(pcg);
  assert.equal(read.rack, true);
  // DIV1 (the OS's builder 0x00433E54): four groups of banks as bits, how many, the last + 1, 0; the global settings; FFFFFFFF
  assert.equal(Buffer.from(pcg.subarray(0x18, 0x18 + 8 + 44)).toString('hex'), '444956310000002c' + '00000000' + '2020000e000e0000' + '1000000d000d0000' + '0100000900090000' + '0100000900090000' + '00000001' + 'ffffffff');
  for (const it of items) assert.deepEqual(read.items.find((x) => x.object === it.object && x.bank === it.bank && x.index === it.index).data, it.data, it.object);
  // a file this editor saved before 2026-12-22 has another DIV1 (bank bits 4 bytes too far, no counts): it opens the same
  const old = Uint8Array.from(pcg);
  old.fill(0, 0x20, 0x20 + 44);
  for (const [at, v] of [[8, 0x20], [9, 0x20], [0x10, 0x10], [0x18, 1], [0x20, 1], [0x2b, 1]]) old[0x20 + at] = v;
  assert.notDeepEqual(old, pcg);
  assert.deepEqual(readRackPcg(old), read);
  const file = def.files.find((f) => f.kind === 'korg-pcg');
  assert.match(file.identify(pcg, 'X.PCG').notes, /TRITON-Rack PCG: 128 EXB-MOSS programs, 128 programs, 128 combinations/);
  await file.actions[1].run(api, { bytes: pcg, name: 'X.PCG' });
  assert.equal(O.nameOf(sim.programs[13][5]), 'PCG Program');
  assert.equal(O.nameOf(sim.programs[5][6]), 'PCG MOSS');
  assert.equal(O.nameOf(sim.combis[12][127]), 'PCG Combi');
  assert.equal(O.nameOf(sim.kits[143]), 'PCG Kit');
  assert.equal(O.nameOf(sim.arps[327]), 'PCG Pattern');
  assert.ok(def.readFile('X.PCG', pcg).some((x) => x.name === 'PCG MOSS' && x.object === 'mossprogram'));
  const back = await L.readForPcg(api, 'int');
  assert.equal(back.length, 768 + 640 + 16 + 200 + 1);
  assert.equal(readRackPcg(writeRackPcg(back)).items.length, back.length);
  // .SNG: written, read, opened and sent (the whole multi memory replaced)
  const image = S.buildSeq([{ n: 3, record: SIM.initMulti('Three'), events: new Uint8Array(24) }, { n: 7, record: SIM.initMulti('Seven'), events: new Uint8Array(16) }], { current: 7 });
  const sng = S.writeSng(image);
  const song = def.files.find((f) => f.kind === 'korg-sng');
  assert.match(song.identify(sng, 'A.SNG').notes, /2 multis \(003 Three, 007 Seven\)/);
  await song.actions[0].run(api, { bytes: sng, name: 'A.SNG' });
  assert.equal(O.nameOf(api.g.objectData.multi), 'Seven');
  let asked = '';
  await song.actions[1].run({ ...api, confirm: async (_t, text) => { asked = text; return true; } }, { bytes: sng, name: 'A.SNG' });
  assert.match(asked, /replaces the TRITON-Rack's whole multi memory .*every multi on the TRITON-Rack now is lost/);
  assert.deepEqual(S.multiNames(sim.state.seq), [[3, 'Three'], [7, 'Seven']]);
  assert.equal(obj('multi').warning(), null);
});

test('TRITON-Rack: Branch Library items, the complete dump bank by bank, sending back', () => {
  const sim = def.simulate();
  const all = U(sim.handle(U(msg.allDataRequest(ctx)))[0]);
  const items = def.libraryItems([all], ctx);
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'mossprogram', 'multi'].map((o) => items.filter((x) => x.object === o).length), [1, 64, 232, 512, 640, 128, 3]);
  const target = def.simulate();
  for (const it of [items.find((x) => x.label === 'Program I-F017'), items.find((x) => x.key === 'a:seq'), items.find((x) => x.object === 'drumkit')]) assert.equal(answer(target, it.msgs[0]), 0x23, it.label);
  assert.equal(def.skipOnSend(all), null);
  assert.equal(def.skipOnSend(all.slice(0, 5000)) !== null, true);
  // every step of the complete dump gets its answer, whole, and goes back into another unit
  const labels = def.fullDump.map((s) => s.request);
  assert.equal(labels.filter((l) => /programs$/.test(l)).length, 14);
  assert.equal(labels.filter((l) => /combinations$/.test(l)).length, 13);
  for (const s of def.fullDump) {
    const r = def.requests.find((x) => x.label === s.request);
    const got = U(sim.handle(U(r.bytes(ctx)))[0]);
    assert.ok(s.accept(got), s.request);
    if (got[4] === 0x42) continue;
    assert.equal(def.skipOnSend(got), null, s.request);
    for (const m of def.rewriteOnSend(got, ctx) || [got]) assert.equal(answer(target, m), 0x23, s.request);
  }
  assert.deepEqual(target.programs, sim.programs);
  assert.deepEqual(target.combis, sim.combis);
  assert.deepEqual(target.state.seq, sim.state.seq);
  const bank = U(sim.handle(U(msg.programsRequest(ctx, M.KIND.bank, 13)))[0]);
  assert.equal(def.libraryItems([bank], ctx)[127].label, 'Program E-H127');
  // a program the unit sends as "all": bank F after E
  const whole = U(sim.handle(U(msg.programsRequest(ctx, 0, 0)))[0]);
  assert.equal(def.libraryItems([whole], ctx).length, 14 * 128);
});

test('TRITON-Rack: UTILITY commands', () => {
  const multi = SIM.initMulti('M');
  const combi = SIM.initCombi('C');
  writeParam(combi, part('combination', 3, 'Volume'), 55);
  writeParam(combi, part('combination', 3, 'Status'), 3);
  const into = C.copyCombiIntoMulti(T.P, multi, combi, { to: 1 });
  assert.equal(readParam(into, part('multi', 11, 'Volume')), 55);
  assert.equal(part('multi', 11, 'Status').options.find(([v]) => v === readParam(into, part('multi', 11, 'Status')))[1], 'EX2');
  assert.equal(O.nameOf(into), 'M');
  const gm = C.gmInitialize(T.P, multi);
  const sel = part('multi', 9, 'Program Select');
  assert.match(sel.dynamic(gm, ctx).options.find(([v]) => v === readParam(gm, sel))[1], /^g\(d\)001 STANDARD/);
  assert.throws(() => C.copyEffect(SIM.initProgram(), 'IFX1', (() => { const p = SIM.initProgram(); p[O.BLOCKS[1].type] = 95; return p; })(), 'IFX2'), /double-size/);
  for (const key of ['program', 'mossprogram', 'combination', 'multi', 'global', 'drumkit', 'arppattern']) assert.ok(obj(key).actions.length > 1, key);
});

test('TRITON-Rack: translator round trips, MOSS and PCM programs into each other', () => {
  for (const [key, make] of [['program', SIM.initProgram], ['mossprogram', SIM.initMoss], ['combination', SIM.initCombi], ['multi', SIM.initMulti], ['drumkit', SIM.initKit], ['arppattern', SIM.initArp]]) {
    const o = obj(key);
    const d = make('Round Trip');
    const c = o.toCommon(d);
    assert.equal(c.extra.model, 'korg-triton-rack', key);
    assert.deepEqual(bytes(o.fromCommon(c, make()).data), bytes(d), key);
  }
  const m = SIM.initMoss();
  writeParam(m, param('mossprogram', 'Filter1', 'Filter1 Type'), 2);
  writeParam(m, param('mossprogram', 'Filter1', 'Frequency to A'), 40);
  writeParam(m, param('mossprogram', 'Amp EG', 'Attack Time'), 30);
  const pcm = obj('program').fromCommon(obj('mossprogram').toCommon(m), SIM.initProgram());
  assert.equal(readParam(pcm.data, param('program', 'Filter1 Basic', 'A Frequency')), 40);
  assert.equal(readParam(pcm.data, param('program', 'Amp1 EG', 'Attack Time')), 30);
  assert.ok(pcm.report.approximated.some((x) => /bpf/.test(x)));
  const back = obj('mossprogram').fromCommon(obj('program').toCommon(pcm.data), SIM.initMoss());
  assert.equal(readParam(back.data, param('mossprogram', 'Filter1', 'Frequency to A')), 40);
  // a sample on an EXB-PCM board has no name here: its number, never a ROM name
  const p = SIM.initProgram();
  writeParam(p, param('program', 'OSC1', 'High MS Bank'), 3);
  assert.match(obj('program').toCommon(p).osc[0].wave, /^sample:EXB-PCM \(id 3\) /);
  // a microX program: another layout, so its sound and not its bytes
  const mx = obj('program').fromCommon(microx.objects[0].toCommon(microx.objects[0].init()), SIM.initProgram('Mine'));
  assert.equal(O.nameOf(mx.data), 'Mine');
  assert.ok(mx.report.mapped.includes('Cutoff'));
  // a multi's first 8 tracks as a combination
  assert.ok(obj('combination').fromCommon(obj('multi').toCommon(SIM.initMulti()), SIM.initCombi()).report.dropped[0].startsWith('Tracks 9-16'));
});

test('TRITON-Rack: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-triton-rack', title: 'Korg Triton Rack', model: 'Triton Rack', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  // a PCM program is current in the simulator, so the MOSS page's read says where the program is
  const bad = r.results.filter((x) => x.status === 'fail' && !/mossprogram/.test(x.key));
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('TRITON-Rack: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton Rack'), 16);
});

test('TRITON-Rack: a multi put over another keeps that one\'s event addresses; an EXB bank\'s byte is the board\'s id', () => {
  const seq = def.simulate().state.seq;
  const n = S.validMultis(seq)[0];
  const at = S.multiAt(seq, n);
  const words = [...Array.from({ length: 18 }, (_, i) => 940 + 4 * i), ...Array.from({ length: 100 }, (_, i) => 1032 + 24 * i)];
  const image = Uint8Array.from(seq);
  words.forEach((o, i) => image.set([1, 0x1b, i, 4], at + o));
  const out = S.withMulti(image, n, SIM.initMulti());
  for (const o of words) assert.deepEqual(Array.from(out.slice(at + o, at + o + 4)), Array.from(image.slice(at + o, at + o + 4)), `word ${o}`);
  assert.notDeepEqual(out, image);
  // the bank's byte: ROM 0, RAM 1, then the id each board holds itself (0x00528CF4): shown as it is
  const bank = param('program', 'OSC1', 'High MS Bank');
  assert.deepEqual(bank.options.slice(0, 3), [[0, 'ROM'], [1, 'RAM'], [2, 'EXB-PCM (id 2)']]);
  const p = SIM.initProgram();
  p[bank.offset] = 33;
  assert.equal(readParam(p, bank), 33);
  assert.match(param('program', 'OSC1', 'High Multisample').dynamic(p, ctx).format(7), /^EXB-PCM \(id 33\) 007$/);
});

// Roland V71 (js/devices/defs/roland-v71.js over zencore-areas.js): the address map, the kit in use, layers, buses, set lists, trigger banks, complete dump, files, undo and the translator, in the
// simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-v71.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1, isDamagedRoland } from '../js/core/midi/roland.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { changeMessages } from '../js/devices/generic/generator.js';

const MODEL = [1, 6, 1], { P } = T, { KIT, TRIGGER, view } = P;
const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' '), bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k), par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c, sent = []) => ({ ctx: c, toast() {}, g: { demo: true, loadedKeys: c.loaded, client: {
  async send(b) { sent.push(b); S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { sent.push(b); for (const x of S.handle(Uint8Array.from(b))) collect({ raw: x }, Uint8Array.from(x)); if (complete && !complete()) throw new Error('No answer'); },
} } });
const shown = (p, d, c) => ({ ...p, ...(p.dynamic ? p.dynamic(d, c) : {}) });
const change = (o, d, key, v, c) => { const p = par(o, key); writeShown(d, p, v, c); return o.sendParam(p, readParam(d, p), d, c); };
const one = (m) => { const p = parseDt1(m, MODEL); assert.ok(p?.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const reset = () => { Object.assign(view, { head: 0, layer: 0, bus: 0, input: 0, digital: null }); Object.assign(T.chosen, { list: 0, bank: null }); };
const on = async (key = 'kit') => { const S = def.simulate(), c = ctx(), sent = [], api = apiOn(S, c, sent), o = obj(key); reset(); return { S, c, sent, api, o, d: await o.fetch(api) }; };

test('messages: the two examples that Roland prints, and the ends of the memory', async () => {
  const { S, c, o, d } = await on();
  view.head = 1;
  assert.equal(bytes(change(o, d, 'layer.layer_eq_switch', 1, c)[0]), 'f0 41 10 01 06 01 12 04 00 52 21 01 08 f7', 'snare head, equalizer of layer A');
  assert.equal(bytes(rq1(MODEL, 0x10, intToAddr(T.A.address('kits', 0) + KIT.blocks.find((b) => b.key === 'pad' && b.part === 1).addr + P.slot('KitPad', 'Pad Comp Switch')[0]), 1)), 'f0 41 10 01 06 01 11 04 02 11 0d 00 00 00 01 5b f7', 'the snare\'s compressor switch');
  assert.deepEqual([['kits', 1], ['kits', 199], ['lists', 31], ['triggers', 15]].map(([k, i]) => hex(T.A.address(k, i))), ['04 04 00 00', '0a 1c 00 00', '03 03 70 00', '02 0f 00 00']);
  assert.deepEqual([def.identity.family, def.identity.model], [[1, 6], [1, 0]]);
  assert.equal(S.handle(Uint8Array.from(rq1(MODEL, 0x10, [0x0a, 0x20, 0, 0], 1))).length, 0, 'nothing after the last kit');
});

test('the address map: every block of a kit where the document prints it, with its size', () => {
  const want = { 'common/null': ['00 00 00 00', 0xc1], 'midi/null': ['00 00 02 00', 0xd4], 'comp/null': ['00 00 04 00', 0x46], 'eq/null': ['00 00 05 00', 0x2a], 'fx/0': ['00 00 10 00', 0x82], 'fx/7': ['00 00 1e 00', 0x82], 'sound/0': ['00 00 20 00', 0x34], 'sound/27': ['00 00 3b 00', 0x34], 'xstick/null': ['00 00 40 00', 0xd1],
    'a/0': ['00 00 50 00', 0xd1], 'a/27': ['00 01 06 00', 0xd1], 'b/0': ['00 01 10 00', 0xd1], 'b/27': ['00 01 46 00', 0xd1], 'c/0': ['00 01 50 00', 0xd1], 'c/27': ['00 02 06 00', 0xd1], 'pad/0': ['00 02 10 00', 0x47], 'pad/13': ['00 02 1d 00', 0x47], 'bus/3': ['00 02 23 00', 0x1c],
    'room/null': ['00 02 30 00', 0xae], 'overhead/null': ['00 02 50 00', 0x93], 'reverb/null': ['00 02 70 00', 0x66], 'busreverb/null': ['00 03 00 00', 0x66], 'resonance/null': ['00 03 10 00', 0x49] };
  for (const [k, w] of Object.entries(want)) { const b = KIT.blocks.find((x) => `${x.key}/${x.part}` === k); assert.deepEqual([hex(b.addr), b.size], w, k); }
  assert.equal(KIT.blocks.length, 4 + 8 + 28 + 1 + 3 * 28 + 14 + 4 + 5);
  // the rows of every block leave no byte out but names and the ones printed as reserved, and none lies outside
  const names = { KitCommon: 80, TrigMisc: 32, SetListParams: 32 }, reserved = { KitUnitLayer: [48], TrigDigital: [0, ...P.upTo(16).map((i) => 12 + i)] };
  for (const [k, [size, rows]] of Object.entries(P.BLOCKS)) {
    const have = new Uint8Array(size); have.fill(1, 0, names[k] ?? 0); for (const i of reserved[k] ?? []) have[i]++;
    for (const [o, n] of rows) { assert.ok(o + n <= size); for (let i = 0; i < n; i++) have[o + i]++; }
    assert.ok(have.every((x) => x === 1), `${k}: ${[...have].findIndex((x) => x !== 1)}`);
  }
});

test('the receiver takes whole messages of its own model only', () => {
  const S = def.simulate(), a0 = [4, 0, 0, 0], rq = Array.from(rq1(MODEL, 0x10, a0, 193)), held = () => S.state.mem.get(addrToInt(a0))[0];
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(dt1(MODEL, 0x10, a0, [66]))); assert.equal(held(), 66);
  for (const i of [1, 3, 4, 5]) {
    const a = [...rq], b = Array.from(dt1(MODEL, 0x10, a0, [67])); a[i] ^= 1; b[i] ^= 1;
    assert.equal((S.handle(Uint8Array.from(a)) ?? []).length, 0, `byte ${i}`); S.handle(Uint8Array.from(b));
    assert.equal(def.recognise(Uint8Array.from(b)), false);
  }
  assert.equal(held(), 66);
  const hurt = Array.from(dt1(MODEL, 0x10, a0, [67])); hurt[hurt.length - 2] ^= 1; assert.ok(isDamagedRoland(hurt));
});

test('every setting starts inside its range or list and has a card; every sound, layer, bus and input too', () => {
  for (const o of def.objects) {
    reset();
    const seen = new Set(), look = (d) => { for (const p0 of o.params) {
      const p = shown(p0, d, ctx()); if (p.hidden) continue;
      const v = readParam(d, p), r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(p.others || !o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      if (!p.others) assert.ok(!o.layout || o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown|\(\*/);
      if (!p.others) assert.ok(p.label, p.key);
    } };
    for (const p of o.params) { assert.ok(!seen.has(p.key), `${o.key}: ${p.key} twice`); seen.add(p.key); }
    const d = o.init(); look(d);
    if (o.key === 'kit') { for (view.head = 0; view.head < 28; view.head += 9) for (view.layer = 0; view.layer < 4; view.layer++) look(d); reset(); for (view.bus = 0; view.bus < 4; view.bus++) look(d); }
    if (o.key === 'trigger') for (view.input = 0; view.input < 14; view.input++) look(d);
    for (const card of Object.keys(o.groupInfo ?? {})) assert.ok(!o.layout || o.layout.some((l) => l.group === card), card);
  }
  reset();
});

test('the values read as the document prints them', () => {
  const o = obj('kit'), d = KIT.init(), t = (k, v) => { const p = shown(par(o, k), d, ctx()); return p.options ? p.options.find((x) => x[0] === v)?.[1] : formatParam(p, v); };
  for (const [k, v, want] of [['volume', -601, '-INF'], ['volume', 60, '+6.0 dB'], ['bus.bus_level', 120, '+12.0 dB'], ['pad.pad_eq_low_cut', 0, 'OFF'], ['pad.pad_eq_low_cut', 2, '22.5 Hz'], ['pad.pad_eq_mid_1_freq', 35, '1.125 kHz'], ['overhead.filter_1_a_freq', 58, '16 kHz'], ['room.pre_comp_ratio', 7, 'INF:1'], ['room.pre_comp_attack', 0, '0.1 ms'], ['room.pre_comp_release', 99, '1000 ms'],
    ['pad.position_area', 0, 'INSIDE -5'], ['pad.position_area', 10, 'OUTSIDE +5'], ['pad.buzz_muffling', 9, 'MAX'], ['whole.pan', -30, 'L30'], ['kit_tempo', 2600, '260.0'], ['kit_color', 10, 'CUSTOM'], ['overhead.template', 2, 'CHIC'], ['fx1.bus_fx_type', 94, 'JD-MULTI'], ['whole.pad_side_chain_control', 8, 'BUS-D FX2'], ['room.pre_eq_low_gain', -400, '-40.0 dB'], ['layer.transient_gain', 60, '+6.0 dB'], ['bus.fx1_side_chain_pre_gate_output_gain', -48, '-24.0 dB'], ['midi.gate_time_kick', 80, '8.0 s'], ['midi.channel_hh_head', 16, 'GLOBAL']]) assert.equal(t(k, v), want, k);
});

test('changes go into the kit that was read, nothing before one was; a change on every tab arrives', async () => {
  const cold = ctx(), o = obj('kit'), d0 = KIT.init();
  assert.equal(change(o, d0, 'volume', -30, cold), null); assert.equal(o.nameField[0].send(d0, cold), null); assert.match(o.warning(cold), /changes stay in the editor/);
  const { S, c, api, sent } = await on();
  sent.length = 0;
  const d = await o.slots.fetch(api, 0, 141); // kit 142: 04 00 00 00 + 141 x 04 00 00 = 08 34 00 00
  assert.equal(o.name(d), 'Kit 142'); assert.deepEqual(one(sent[0]), ['00 00 00 00', [0, 0, 8, 13]], 'Edit selects the kit first');
  assert.match(o.note(c), /into kit 142/); assert.equal(o.warning(c), ''); assert.equal(o.badge(api.g).text, 'Kit 142');
  assert.deepEqual(one(change(o, d, 'volume', -100, c)[0]), ['08 34 00 50', [15, 15, 9, 12]], '-10.0 dB: two\'s complement over the four halves');
  Object.assign(view, { head: 19, layer: 2, bus: 3 }); // RIDE BELL, layer C, bus D
  assert.deepEqual(one(change(o, d, 'layer.inst_pitch', -4800, c)[0]), ['08 35 76 17', [14, 13, 4, 0]]);
  assert.deepEqual(one(change(o, d, 'layer.v_edit_parameter_40', 20000, c)[0]), ['08 35 77 4d', [4, 14, 2, 0]]);
  for (const [k, v] of [['kit_tempo_switch', 1], ['kit_tempo', 2000], ['whole.pan', -30], ['pad.pad_eq_low_gain', -15], ['whole.pad_comp_parameter_12', -20000], ['p5.level', -601], ['p27.room', 7], ['p3.inst', 1234], ['p3.bank', 2], ['midi.note_aux1_rim', 128], ['midi.note_hi_hat_closed_pedal', 9], ['midi.channel_ride_bell', 3], ['room.type', 1], ['room.room_parameter_20', -1], ['overhead.template', 8], ['overhead.send.overhead', -30], ['reverb.reverbtype', 6], ['busreverb.level', -12], ['resonance.time', -64], ['mcomp.comp_parameter_16', 5], ['meq.side_high_gain', 12], ['bus_d_reverb_send', -7], ['bus.fx2_side_chain_pre_gate_threshold', -60], ['fx2.fx_parameter_32', 77]]) for (const m of change(o, d, k, v, c)) S.handle(Uint8Array.from(m));
  view.layer = 3; for (const m of change(o, d, 'layer.volume', -5, c)) S.handle(Uint8Array.from(m));
  for (const [k, v] of [['volume', -100]]) for (const m of change(o, d, k, v, c)) S.handle(Uint8Array.from(m));
  view.layer = 2; for (const [k, v] of [['layer.inst_pitch', -4800], ['layer.v_edit_parameter_40', 20000]]) for (const m of change(o, d, k, v, c)) S.handle(Uint8Array.from(m));
  assert.deepEqual(await o.slots.fetch(api, 0, 141), d);
  // the unit plays another kit now: the page says so and still changes its own
  assert.ok(o.receive(dt1(MODEL, 0x10, [0, 0, 0, 0], [0, 0, 0, 6]), d, c));
  assert.match(o.note(c), /into kit 142.*plays kit 007/); assert.equal(one(change(o, d, 'volume', 0, c)[0])[0], '08 34 00 50');
  assert.equal(o.receive(dt1(MODEL, 0x10, [4, 0, 0, 0], [65]), d, c), null, 'another kit\'s data');
  assert.equal(o.receive(dt1(MODEL, 0x10, [8, 0x34, 0, 0], [65]), d, c)[0], 65);
  reset();
});

test('instrument, effect and compressor type: only the choice is sent, then the unit is asked for what it set', async () => {
  const { c, o, d } = await on(); view.head = 1; view.layer = 1;
  const m = change(o, d, 'layer.inst', 420, c);
  assert.deepEqual(one(m[0]), ['04 01 12 01', [0, 1, 10, 4, 0, 0, 0, 0]]); assert.deepEqual(m.slice(1).map(bytes), [bytes(rq1(MODEL, 0x10, [4, 1, 0x12, 0], 209))]);
  view.bus = 2; const f = change(o, d, 'fx2.bus_fx_type', 27, c); assert.deepEqual([one(f[0]), bytes(f[1])], [['04 00 1a 00', [27]], bytes(rq1(MODEL, 0x10, [4, 0, 0x1a, 0], 130))]);
  const templates = () => o.params.filter((p) => p.label === 'Template' && p.key.startsWith('whole.') && !shown(p, d, c).hidden).map((p) => p.options.length);
  assert.deepEqual(templates(), [11]); assert.equal(change(o, d, 'whole.pad_comp_type', 1, c).length, 2); assert.deepEqual(templates(), [23]);
  reset();
});

test('instruments: bank 0 as a list of the Data List\'s 246 names, other banks as numbers', () => {
  const o = obj('kit'), d = o.init(), p = () => shown(par(o, 'p6.inst'), d, ctx()), name = (v) => { writeShown(d, par(o, 'p6.inst'), v, ctx()); return p().options.find((x) => x[0] === v)[1]; };
  assert.equal(p().options.length, 246); assert.deepEqual([0, 1, 57, 90, 143, 176, 245].map(name), ['0 OFF', '1 TM SL Maple K', '57 DW Concrete X', '90 Gr USC Maple T1', '143 Mn BzTradMed HH', '176 Mn BzTrd MT1 Cr', '245 For Pad Check']);
  assert.equal(name(300), '300'); writeShown(d, par(o, 'p6.bank'), 3, ctx()); assert.equal(p().options, undefined); assert.equal(p().input, 'number');
  view.head = 6; view.layer = 0; assert.match(o.groupInfo['V-Edit'].note(d), /only number/); view.head = 11; assert.match(o.groupInfo['V-Edit'].note(d), /Size, Thickness, Fixed\./); reset();
});

test('bus effects: names, ranges and count of each type as in the Data List; types without a table stay numbers', async () => {
  const o = obj('kit'), d = o.init(), c = ctx(), all = () => o.params.filter((p) => /^fx1\.fx_param/.test(p.key)).map((p) => shown(p, d, c)), set = (k, v) => writeShown(d, par(o, k), v, c);
  // settings of the types 1-94 counted in the Data List (pages 67-106), 0: only numbers here
  const count = [11, 31, 10, 10, 6, 13, 6, 25, 5, 7, 13, 15, 13, 5, 5, 11, 16, 12, 8, 13, 11, 16, 12, 10, 12, 10, 4, 4, 4, 7, 8, 8, 25, 11, 20, 8, 8, 3, 3, 3, 2, 18, 0, 22, 17, 13, 5, 7, 0, 15, 7, 7, 5, 7, 15, 18, 13, 18, 22, 26, 27, 10, 14, 23, 8, 8, 6, 13, 10, 20, 9, 10, 9, 9, 10, 9, 16, 18, 16, 17, 17, 16, 14, 15, 16, 16, 16, 9, 10, 9, 13, 14, 14, 24];
  assert.ok(all().every((p) => p.hidden), 'THRU has none');
  count.forEach((n, i) => {
    d[KIT.at('fx', 0)] = i + 1; const list = all(), named = list.filter((p) => p.label && !/^FX Parameter|^Parameter/.test(p.label));
    assert.equal(named.length, n, `type ${i + 1}`); if (!n) { assert.ok(list.every((p) => !p.hidden && p.input === 'number')); assert.match(o.groupInfo.FX1.note(d), /On the V71: .* not known/); } else assert.equal(o.groupInfo.FX1.note(d), '');
    for (const p of named) { assert.ok(p.min >= -20000 && p.max <= 20000 && p.min < p.max); assert.doesNotMatch(p.options ? p.options.map((x) => x[1]).join() : formatParam(p, p.max), /undefined|NaN/); if (p.options) assert.equal(p.options.at(-1)[0], p.max, p.label); }
  });
  d[KIT.at('fx', 0)] = 55; // DELAY: the time or the note by the sync switch
  const see = () => all().filter((p) => !p.hidden).map((p) => p.label);
  assert.ok(see().includes('Delay Left (msec)') && !see().includes('Delay Left (note)')); set('fx1.fx_parameter_1', 1); assert.ok(!see().includes('Delay Left (msec)') && see().includes('Delay Left (note)'));
  d[KIT.at('fx', 0)] = 67; assert.equal(all()[1].max, 18, 'Bit Down of the V71');
  const live = await on(), l = live.d; l[KIT.at('fx', 0)] = 67; assert.deepEqual(one(change(o, l, 'fx1.fx_parameter_2', 18, live.c)[0]), ['04 00 10 06', [0, 0, 1, 2]]); reset();
});

test('undo reaches sounds, layers and buses that no tab shows any more', async () => {
  const { S, c, api, o, d } = await on(), was = Uint8Array.from(d), send = (l) => { for (const m of l) S.handle(Uint8Array.from(m)); };
  Object.assign(view, { head: 1, layer: 2, bus: 1 });
  for (const [k, v] of [['layer.v_edit_parameter_3', 40], ['layer.transient_attack_depth', -7], ['p1.level', -20], ['p1.inst', 77], ['pad.minimum_volume', 5], ['whole.pan', 5], ['whole.pad_comp_parameter_2', -9], ['fx1.bus_fx_type', 3], ['fx2.fx_parameter_9', 6], ['bus.bus_level', 3], ['bus_b_send_level', -3], ['kit_color', 10], ['red', 200], ['whole.pad_comp_type', 1], ['whole.template_type_fetcomp_76', 20]]) send(change(o, d, k, v, c));
  reset(); view.head = 6;
  const report = {}, list = changeMessages(o, d, was, c, { report });
  assert.ok(report.complete); assert.ok(list.length < 20, `${list.length} messages`);
  for (const x of list) send(x.out);
  assert.deepEqual(await o.fetch(api), was); reset();
});

test('set lists: the list chosen, END, the name', async () => {
  const { c, api, o } = await on('setlist'); o.target.set('31'); const d = await o.fetch(api);
  assert.equal(o.name(d), 'Set list 32'); assert.equal(readParam(d, par(o, 'step2')), -1);
  assert.deepEqual(one(change(o, d, 'step2', 199, c)[0]), ['03 03 70 24', [0, 0, 12, 7]]); assert.deepEqual(one(change(o, d, 'step1', -1, c)[0]), ['03 03 70 20', [15, 15, 15, 15]]); assert.equal(one(change(o, d, 'step32', 0, c)[0])[0], '03 03 71 1c');
  o.nameField.set(d, 'Tour'); assert.deepEqual(one(o.nameField.send(d, c)[0]), ['03 03 70 00', [5, 4, 6, 15, 7, 5, 7, 2, ...Array(12).fill([2, 0]).flat()]]);
  o.target.set('4'); assert.equal(one(change(o, d, 'step3', 1, c)[0])[0], '03 03 70 28', 'until the other list is read, changes stay in this one'); reset();
});

test('trigger banks: the one in use first, analog and digital inputs', async () => {
  const { S, c, api } = await on('setup'); S.handle(Uint8Array.from(dt1(MODEL, 0x10, [1, 0, 1, 0], [15]))); const o = obj('trigger'), d = await o.fetch(api);
  assert.equal(o.name(d), 'Trigger bank 16'); view.input = 9;
  assert.deepEqual(one(change(o, d, 'a.trig_type', 68, c)[0]), ['02 0f 0a 00', [68]]); assert.deepEqual(one(change(o, d, 'd.cy_18dr.bell_gain', 32, c)[0]), ['02 0f 18 10', [2, 0]]);
  assert.deepEqual(one(change(o, d, 'b.hi_hat_vh_14d_offset', -100, c)[0]), ['02 0f 00 28', [15, 15, 9, 12]]);
  const x = par(o, 'd.pd_14dsx.led_brightness'); assert.equal(shown(x, d, c).hidden, true); view.digital = 'PD-14DSX'; assert.equal(shown(x, d, c).hidden, false); assert.equal(TRIGGER.blocks.length, 29); reset();
});

test('a whole send and a store name the kit and ask first', async () => {
  const { S, c, api, o } = await on(), d = await o.slots.fetch(api, 0, 9); o.setName(d, 'New kit');
  assert.match(o.sendAll.question(d, c), /"New kit" into kit 010.*does not come from a V71/); d[KIT.at('a', 0) + 52] = 1; assert.doesNotMatch(o.sendAll.question(d, c), /does not come from/);
  assert.equal(o.sendAll.memory, undefined); assert.match(o.sendAll.question(d, ctx()), /into kit 001.*No kit was read/);
  assert.match(o.slots.storeQuestion(0, 199, { ...c, names: { kit: new Map([['0:199', 'Old']]) } }, d), /as kit 200\? It holds "Old"/);
  const m = o.sendAll.build(d, c); assert.equal(m.length, 148); m.forEach((x) => S.handle(Uint8Array.from(x)));
  assert.deepEqual(await o.slots.fetch(api, 0, 9), d); assert.equal(await o.slots.fetchName(api, 0, 9), 'New kit'); assert.equal(await o.slots.fetchName(api, 0, 8), 'Kit 9');
});

test('complete dump and files: every object once, named; a cut one is refused', () => {
  const R = def.requests; assert.equal(R.length, 1 + 16 + 32 + 200); assert.ok(R.slice(1).every((r) => r.entry));
  const S = def.simulate(), c = ctx(), got = [0, 1, 17, 248].flatMap((i) => { const l = R[i].bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(R[i].expect(l), R[i].label); assert.ok(!R[i].expect(l.slice(1))); return l; });
  assert.deepEqual(def.libraryItems(got).map((i) => [i.object, i.label, i.name]), [['setup', 'Setup', ''], ['trigger', 'Trigger bank 1', 'Trigger bank 1'], ['setlist', 'Set list 1', 'Set list 1'], ['kit', 'Kit 200', 'Kit 200']]);
  for (const o of def.objects) { const d = o.init(); o.setName?.(d, 'File'); const m = o.toSyx(d, c); assert.deepEqual(o.fromSyx(m), d, o.key); assert.equal(o.fromSyx(m.slice(1)), null, o.key); assert.ok(m.every((x) => parseDt1(x, MODEL).data.length <= 256)); }
});

test('translator: the same kit whole; a kit of another unit keeps the instruments', () => {
  const o = obj('kit'), d = KIT.init(); o.setName(d, 'Whole'); assert.deepEqual(o.fromCommon(o.toCommon(d), KIT.init()).data, d);
  const io = (x, k, v) => (v === undefined ? readParam(x, par(o, k)) : writeParam(x, par(o, k), v));
  io(d, 'p3.level', -100); io(d, 'p3.reverb', -200); io(d, 'p3.inst', 40000); d[KIT.at('a', 27)] = 0; view.head = 3; io(d, 'whole.pan', -15);
  const c = o.toCommon(d); delete c.extra; assert.equal(c.notes.length, 27); assert.deepEqual([0, 1, 3].map((i) => c.notes[i].name), ['TM SL Maple K', 'Pl MapleShell S', 'Bank 0, instrument 40000']);
  const { data, report } = o.fromCommon(c, KIT.init());
  assert.deepEqual(['p3.inst', 'p3.level', 'whole.pan', 'p3.reverb'].map((k) => io(data, k)), [90, -100, -15, -200]); assert.equal(data[KIT.at('a', 27)], 0); assert.match(report.dropped.join(), /the instruments/); reset();
});

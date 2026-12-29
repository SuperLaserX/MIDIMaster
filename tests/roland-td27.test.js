// Roland TD-27 (js/devices/defs/roland-td27.js over roland-td-mem.js): addresses, the kit in use, pads, effects, set lists, trigger banks, complete dump, files, undo and the translator, in the
// simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-td27.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1, isDamagedRoland } from '../js/core/midi/roland.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { changeMessages } from '../js/devices/generic/generator.js';

const MODEL = [0, 0, 0, 0x63], { P } = T, { KIT, view } = P;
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
const on = async (key = 'kit') => { const S = def.simulate(), c = ctx(), sent = [], api = apiOn(S, c, sent), o = obj(key); view.head = 0; view.input = 0; view.digital = null; Object.assign(T.chosen, { list: 0, bank: null }); return { S, c, sent, api, o, d: await o.fetch(api) }; };

test('messages: the two examples that Roland prints, and the ends of the memory', async () => {
  const { S, c, o, d } = await on();
  view.head = 1;
  assert.equal(bytes(change(o, d, 'pad.v.snare.shell_depth', 5, c)[0]), 'f0 41 10 00 00 00 63 12 04 01 01 01 00 05 74 f7', 'snare head, shell depth 3.5');
  assert.equal(formatParam(par(o, 'pad.v.snare.shell_depth'), 5), '3.5');
  assert.equal(bytes(rq1(MODEL, 0x10, intToAddr(T.A.address('kits', 0) + KIT.blocks.find((b) => b.key === 'pad' && b.part === 1).addr + 1), 1)), 'f0 41 10 00 00 00 63 11 04 01 41 01 00 00 00 01 38 f7', 'the snare\'s compressor switch');
  assert.deepEqual([['kits', 99], ['lists', 31], ['triggers', 7]].map(([k, i]) => hex(T.A.address(k, i))), ['05 46 00 00', '03 03 70 00', '02 07 00 00']);
  assert.deepEqual([def.identity.family, def.identity.model], [[0x63, 3], [0, 0]]);
  assert.deepEqual([['comp', null], ['eq', null], ['mfx', 2], ['sound', 23], ['main', 23], ['sub', 23], ['vmain', 23], ['vsub', 23], ['pad', 11], ['room', null], ['overhead', null]].map(([k, i]) => { const b = KIT.blocks.find((x) => x.key === k && x.part === i); return [hex(b.addr), b.size]; }),
    [['00 00 03 00', 23], ['00 00 04 00', 19], ['00 00 14 00', 134], ['00 00 37 00', 46], ['00 00 57 00', 27], ['00 00 77 00', 27], ['00 01 17 00', 33], ['00 01 37 00', 33], ['00 01 4b 00', 11], ['00 01 60 00', 86], ['00 01 70 00', 83]]);
  assert.equal(S.handle(Uint8Array.from(rq1(MODEL, 0x10, [5, 0x48, 0, 0], 1))).length, 0, 'nothing after the last block of the last kit');
});

test('the receiver takes whole messages of its own model only', () => {
  const S = def.simulate(), a0 = [4, 0, 0, 0], rq = Array.from(rq1(MODEL, 0x10, a0, 52)), held = () => S.state.mem.get(addrToInt(a0))[0];
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(dt1(MODEL, 0x10, a0, [66]))); assert.equal(held(), 66);
  for (const i of [1, 3, 4, 5, 6]) {
    const a = [...rq], b = Array.from(dt1(MODEL, 0x10, a0, [67])); a[i] ^= 1; b[i] ^= 1;
    assert.equal((S.handle(Uint8Array.from(a)) ?? []).length, 0, `byte ${i}`); S.handle(Uint8Array.from(b));
    assert.equal(def.recognise(Uint8Array.from(b)), false);
  }
  assert.equal(held(), 66);
  const hurt = Array.from(dt1(MODEL, 0x10, a0, [67])); hurt[hurt.length - 2] ^= 1; assert.ok(isDamagedRoland(hurt));
});

test('every setting starts inside its range or list and has a card; every sound, input and effect type too', () => {
  for (const o of def.objects) {
    const seen = new Set(), look = (d, only = () => true) => { for (const p0 of o.params) if (only(p0)) {
      const p = shown(p0, d, ctx()); if (p.hidden) continue;
      const v = readParam(d, p), r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(p.others || !o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      if (!p.others) assert.ok(!o.layout || o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown|\(\*/);
    } };
    for (const p of o.params) { assert.ok(!seen.has(p.key), `${o.key}: ${p.key} twice`); seen.add(p.key); }
    const d = o.init(); look(d);
    if (o.key === 'kit') {
      for (view.head = 0; view.head < 24; view.head++) look(d, (p) => p.section !== 'pads');
      view.head = 0;
      for (const p of o.params.filter((x) => /^fx\d\.type$/.test(x.key))) for (const [v] of p.options) { writeParam(d, p, v); look(d, (x) => x.section === 'fx'); }
      for (const [g] of par(o, 'pad.group').options) for (const k of ['pad', 'sub']) { writeParam(d, par(o, `${k}.group`), g); assert.equal(readParam(d, par(o, `${k}.group`)), g); look(d, (x) => x.key.startsWith(k)); }
      for (const k of ['room.type', 'oh.filter_1_type', 'oh.filter_4_type']) for (const [v] of par(o, k).options) { writeParam(d, par(o, k), v); look(d, (x) => ['room', 'overhead'].includes(x.section)); }
    }
    if (o.key === 'trigger') for (view.input = 0; view.input < 12; view.input++) look(d);
    view.input = 0;
  }
});

test('changes go into the kit that was read, nothing before one was; a change on every tab arrives', async () => {
  const cold = ctx(), o = obj('kit'), d0 = KIT.init();
  assert.equal(change(o, d0, 'volume', -30, cold), null); assert.equal(o.nameField[0].send(d0, cold), null); assert.match(o.warning(cold), /changes stay in the editor/);
  const { S, c, api, sent } = await on();
  sent.length = 0;
  const d = await o.slots.fetch(api, 0, 41);
  assert.equal(o.name(d), 'Kit 42'); assert.deepEqual(one(sent[0]), ['00 00 00 00', [41]], 'Edit selects the kit first');
  assert.match(o.note(c), /into kit 042/); assert.equal(o.warning(c), ''); assert.equal(o.badge(api.g).text, 'Kit 042');
  assert.deepEqual(one(change(o, d, 'volume', -100, c)[0]), ['04 52 00 1c', [15, 15, 9, 12]], '-10.0 dB: two\'s complement over the four halves');
  view.head = 17; // RIDE BELL
  for (const [k, v] of [['volume', 60], ['tempo', 200], ['pad.pan', -30], ['pad.pitch', -4800], ['pad.eq.lg', -15], ['pad.comp.gain', -48], ['pad.trans.gain', -120], ['p5.level', -601], ['p23.pan', 7], ['midi.note12', 128], ['midi.note_pedal', 9], ['midi.ch17', 3], ['room.0.6', 19], ['room.0.14', -64], ['oh.level', 120], ['oh.filter_2_type', 5], ['oh.filter_2_gain', -400], ['oh.filter_2_q', 4], ['oh.eq_high_gain', 150], ['pad.fade.end', 159], ['hhbalance', -5], ['mcomp.lo_threshold', -20], ['meq.high_gain', 12], ['pad.layer', 4], ['pad.fade', 159], ['sub.inst', 728], ['fx2.level', -1]]) for (const m of change(o, d, k, v, c)) S.handle(Uint8Array.from(m));
  assert.deepEqual(await o.slots.fetch(api, 0, 41), d);
  // the unit plays another kit now: the page says so and still changes its own
  assert.ok(o.receive(dt1(MODEL, 0x10, [0, 0, 0, 0], [6]), d, c));
  assert.match(o.note(c), /into kit 042.*plays kit 007/); assert.equal(one(change(o, d, 'volume', 0, c)[0])[0], '04 52 00 1c');
  assert.equal(o.receive(dt1(MODEL, 0x10, [4, 0, 0, 0], [65]), d, c), null, 'another kit\'s data');
  assert.equal(o.receive(dt1(MODEL, 0x10, [4, 0x52, 0, 0], [65]), d, c)[0], 65);
});

test('instrument and effect type: only the choice is sent, then the unit is asked for what it set', async () => {
  const { S, c, o, d } = await on(); view.head = 1;
  const m = change(o, d, 'pad.inst', 727, c);
  assert.deepEqual(one(m[0]), ['04 00 41 00', [0, 2, 13, 7, 0, 0, 0, 0, 0]]);
  assert.deepEqual(m.slice(1).map(bytes), [rq1(MODEL, 0x10, [4, 0, 0x41, 0], 27), rq1(MODEL, 0x10, [4, 1, 1, 0], 33)].map(bytes));
  const names = () => o.params.filter((p) => p.group === 'V-Edit' && !shown(p, d, c).hidden).map((p) => p.label), to = (v) => { change(o, d, 'pad.inst', v, c); return names(); };
  assert.deepEqual(names(), ['Shell depth (inch)', 'Head type', 'Tuning', 'Muffling', 'Snare buzz']);
  // the remarks of the Data List: low level and decay up to instrument 10, overtone up to 115, ping with 346, 348, 349 and 351
  assert.deepEqual([10, 11].map((v) => to(v).filter((n) => /^Low/.test(n)).length), [2, 0]); assert.deepEqual([115, 116].map((v) => to(v).includes('Overtone')), [true, false]);
  assert.deepEqual([346, 347, 348, 349, 350, 351, 352].filter((v) => to(v).includes('Ping level')), [346, 348, 349, 351]);
  assert.deepEqual(to(128), ['Tuning', 'Muffling', 'Strainer adjust', 'Wire level']); assert.deepEqual(to(672), ['Pitch', 'Decay']); assert.deepEqual(to(0), []);
  assert.deepEqual([to(P.USER + 12), readParam(d, par(o, 'pad.group')), d[KIT.at('main', 1) + 8]], [['Pitch', 'Decay'], P.GROUPS.length + 1, 1]);
  assert.deepEqual(['pad.dyn', 'pad.trans.user'].map((k) => !!shown(par(o, k), d, c).hidden), [true, false]);
  const f = change(o, d, 'fx3.type', 27, c); assert.deepEqual([one(f[0]), bytes(f[1])], [['04 00 14 00', [27]], bytes(rq1(MODEL, 0x10, [4, 0, 0x14, 0], 134))]);
  assert.deepEqual(P.MFX[27][1].map((r) => r[2]), ['Frequency', 'Sens', 'Polarity', 'Low Gain', 'High Gain', 'Level']); assert.equal(P.MFX.length, 30);
  const time = () => ['fx1.0.10', 'fx1.0.14'].map((x) => !!shown(par(o, x), d, c).hidden); assert.deepEqual(time(), [false, true]); change(o, d, 'fx1.0.6', 1, c); assert.deepEqual(time(), [true, false]);
});

test('overhead template, room type, filters and the master compressor', async () => {
  const { c, o, d } = await on(), hidden = (k) => !!shown(par(o, k), d, c).hidden;
  const t = change(o, d, 'oh.template', 13, c); assert.deepEqual(one(t[0]), ['04 00 00 2c', [13]]); assert.equal(t.length, 26);
  assert.deepEqual([bytes(t[1]), bytes(t[25])], [bytes(rq1(MODEL, 0x10, [4, 1, 0x70, 0], 83)), bytes(rq1(MODEL, 0x10, [4, 0, 0x37, 0], 46))]);
  const r = change(o, d, 'room.type', 1, c); assert.deepEqual([one(r[0]), bytes(r[1])], [['04 01 60 01', [1]], bytes(rq1(MODEL, 0x10, [4, 1, 0x60, 0], 86))]);
  assert.deepEqual([hidden('room.0.6'), hidden('room.1.6'), formatParam(par(o, 'room.1.14'), 100)], [true, false, '10.0 s']); assert.deepEqual(one(change(o, d, 'room.1.38', 0x5a, c)[0]), ['04 01 60 26', [0, 0, 5, 10]]);
  // THRU has nothing to set; cuts: Q and frequency; shelves: frequency and gain; PEAKING: all
  const F = ['freq', 'gain', 'q'], sees = () => F.filter((k) => !hidden(`oh.filter_3_${k}`)).join(' ');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((v) => { writeParam(d, par(o, 'oh.filter_3_type'), v); return sees(); }), ['', 'freq q', 'freq q', 'freq gain', 'freq gain', 'freq gain q']);
  // SINGLE: only the high band works
  writeParam(d, par(o, 'mcomp.split_freq'), 0); assert.deepEqual([hidden('mcomp.lo_gain'), hidden('mcomp.hi_gain')], [true, false]); writeParam(d, par(o, 'mcomp.split_freq'), 1600); assert.equal(hidden('mcomp.lo_gain'), false);
  assert.deepEqual([1, 100].map((v) => formatParam(par(o, 'mcomp.balance'), v)), ['D99:1W', 'D0:100W']); assert.equal(formatParam(par(o, 'mcomp.split_freq'), 1600), '16000 Hz');
});

test('instruments: the list of the Data List, each in one group', () => {
  assert.equal(P.INSTS.length, 729); assert.equal(P.GROUPS.reduce((n, g) => n + g[2], 0), 728);
  assert.deepEqual([1, 100, 208, 319, 410, 724, 728].map((i) => [P.INSTS[i], P.groupOf(i)]), [['Vintage24"SolidK', 'KICK'], ['Steel Fat S', 'SNARE'], ['Hard Wood 8"', 'TOM'], ['Trad Lathed HH', 'HI-HAT'], ['18"Ch+11"TrshStE', 'STACKED CYMBAL'], ['Super Saw C', 'ELEMENTS'], ['Brush Tom 14"', 'TOM BRUSH']]);
  const d = KIT.init(), o = obj('kit'); view.head = 0; d.set([0, 3, 0, 0], KIT.at('main', 0)); // 768: a newer program version may have it
  assert.equal(shown(par(o, 'pad.inst'), d, ctx()).options.at(-1)[1], '768 (newer than this list)');
});

test('undo reaches pads that no tab shows any more', async () => {
  const { S, c, api, o, d } = await on(), was = Uint8Array.from(d), send = (l) => { for (const m of l) S.handle(Uint8Array.from(m)); };
  view.head = 1;
  for (const [k, v] of [['pad.v.snare.tuning', 40], ['pad.trans.attack', -7], ['pad.level', -20], ['pad.pan', 5], ['pad.comp.thre', -9], ['pad.mute.tx', 3]]) send(change(o, d, k, v, c));
  view.head = 6;
  const report = {}, list = changeMessages(o, d, was, c, { report });
  assert.ok(report.complete); assert.ok(list.length < 10, `${list.length} messages`);
  for (const x of list) send(x.out);
  assert.deepEqual(await o.fetch(api), was);
});

test('set lists: the list chosen, END, the name', async () => {
  const { c, api, o } = await on('setlist'); o.target.set('31'); const d = await o.fetch(api);
  assert.equal(o.name(d), 'Set list 32'); assert.equal(readParam(d, par(o, 'step2')), -1);
  assert.deepEqual(one(change(o, d, 'step2', 99, c)[0]), ['03 03 70 1a', [6, 3]]); assert.deepEqual(one(change(o, d, 'step1', -1, c)[0]), ['03 03 70 18', [15, 15]]);
  o.nameField.set(d, 'Tour'); assert.deepEqual(one(o.nameField.send(d, c)[0]), ['03 03 70 00', [5, 4, 6, 15, 7, 5, 7, 2, ...Array(8).fill([2, 0]).flat()]]);
  o.target.set('4'); assert.equal(one(change(o, d, 'step3', 1, c)[0])[0], '03 03 70 1c', 'until the other list is read, changes stay in this one');
});

test('trigger banks: the one in use first, analog and digital inputs', async () => {
  const { S, c, api } = await on('setup'); S.handle(Uint8Array.from(dt1(MODEL, 0x10, [1, 0, 1, 0], [5]))); const o = obj('trigger'), d = await o.fetch(api);
  assert.equal(o.name(d), 'Trigger bank 6'); view.input = 8;
  assert.deepEqual(one(change(o, d, 'a.trig_type', 22, c)[0]), ['02 05 09 00', [22]]); assert.deepEqual(one(change(o, d, 'd.cy_18dr.bell_gain', 32, c)[0]), ['02 05 15 10', [2, 0]]);
  assert.deepEqual(one(change(o, d, 'b.hi_hat_vh_14d_offset', -100, c)[0]), ['02 05 00 3e', [15, 15, 9, 12]]);
  const x = par(o, 'd.pd_140ds.xstick_detect_sens'); assert.equal(shown(x, d, c).hidden, true); view.digital = 'PD-140DS'; assert.equal(shown(x, d, c).hidden, false); view.input = 0; view.digital = null;
});

test('a whole send and a store name the kit and ask first', async () => {
  const { S, c, api, o } = await on(), d = await o.slots.fetch(api, 0, 9); o.setName(d, 'New kit');
  assert.match(o.sendAll.question(d, c), /"New kit" into kit 010/); assert.equal(o.sendAll.memory, undefined); assert.match(o.sendAll.question(d, ctx()), /into kit 001.*No kit was read/);
  assert.match(o.slots.storeQuestion(0, 99, { ...c, names: { kit: new Map([['0:99', 'Old']]) } }, d), /as kit 100\? It holds "Old"/);
  const m = o.sendAll.build(d, c); assert.equal(m.length, 141); m.forEach((x) => S.handle(Uint8Array.from(x)));
  assert.deepEqual(await o.slots.fetch(api, 0, 9), d); assert.equal(await o.slots.fetchName(api, 0, 9), 'New kit'); assert.equal(await o.slots.fetchName(api, 0, 8), 'Kit 9');
});

test('complete dump and files: every object once, named; a cut one is refused', () => {
  const R = def.requests; assert.equal(R.length, 1 + 8 + 32 + 100); assert.ok(R.slice(1).every((r) => r.entry));
  const S = def.simulate(), c = ctx(), got = [0, 1, 9, 140].flatMap((i) => { const l = R[i].bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(R[i].expect(l), R[i].label); assert.ok(!R[i].expect(l.slice(1))); return l; });
  assert.deepEqual(def.libraryItems(got).map((i) => [i.object, i.label, i.name]), [['setup', 'Setup', ''], ['trigger', 'Trigger bank 1', 'Trigger bank 1'], ['setlist', 'Set list 1', 'Set list 1'], ['kit', 'Kit 100', 'Kit 100']]);
  for (const o of def.objects) { const d = o.init(); o.setName?.(d, 'File'); const m = o.toSyx(d, c); assert.deepEqual(o.fromSyx(m), d, o.key); assert.equal(o.fromSyx(m.slice(1)), null, o.key); assert.ok(m.every((x) => parseDt1(x, MODEL).data.length <= 256)); }
});

test('translator: the same kit whole; without the bytes notes, instruments, volume, pan and send; another unit\'s kit', () => {
  const o = obj('kit'), d = KIT.init(); o.setName(d, 'Whole'); assert.deepEqual(o.fromCommon(o.toCommon(d), KIT.init()).data, d);
  const io = (x, k, v) => (v === undefined ? readParam(x, par(o, k)) : writeParam(x, par(o, k), v));
  P.setInst(d, 'main', 3, 421); io(d, 'p3.level', -100); io(d, 'p3.pan', -15); io(d, 'p3.room', -200); P.setInst(d, 'main', 23, 0);
  const c = o.toCommon(d); delete c.extra; assert.equal(c.notes.length, 23); assert.equal(c.effects.reverb, undefined, 'room off');
  const { data, report } = o.fromCommon(c, KIT.init());
  assert.deepEqual(['p3.inst', 'p3.level', 'p3.pan', 'p3.room', 'p23.inst'].map((k) => io(data, k)), [421, -100, -15, -200, 0]); assert.match(report.mapped.join(), /23 instrument\(s\) by name/);
  io(d, 'room.switch', 1); io(d, 'room.type', 1); io(d, 'room.1.6', 4); assert.equal(o.toCommon(d).effects.reverb.type, 'Plate');
  const gm = o.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 35 }, { note: 38, name: 'TR-909 Snare 1', level: 1, pan: 0 }, { note: 42 }, { note: 56, level: 0 }] }, KIT.init()).data;
  assert.deepEqual(['p0.inst', 'p1.inst', 'p1.level', 'p9.inst', 'p18.inst', 'p18.level', 'p5.inst'].map((k) => io(gm, k)), [1, 201, 0, 319, 454, -601, 0]);
});

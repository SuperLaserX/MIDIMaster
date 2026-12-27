// Roland TD-50 (js/devices/defs/roland-td50.js over zencore-areas.js): addresses, the kit in use, pads, effects, set lists, trigger banks, complete dump, files, undo and the translator, in the
// simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-td50.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1, isDamagedRoland } from '../js/core/midi/roland.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { changeMessages } from '../js/devices/generic/generator.js';

const MODEL = [0, 0, 0, 0x24], { P } = T, { KIT, view } = P;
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
  assert.equal(bytes(change(o, d, 'pad.v.snare_a.shell_depth', 5, c)[0]), 'f0 41 10 00 00 00 24 12 04 01 01 01 00 05 74 f7', 'snare head, shell depth 3.5');
  assert.equal(formatParam(par(o, 'pad.v.snare_a.shell_depth'), 5), '3.5');
  assert.equal(bytes(rq1(MODEL, 0x10, intToAddr(T.A.address('kits', 0) + KIT.blocks.find((b) => b.key === 'pad' && b.part === 1).addr + 1), 1)), 'f0 41 10 00 00 00 24 11 04 01 41 01 00 00 00 01 38 f7', 'the snare\'s compressor switch');
  assert.deepEqual([['kits', 99], ['lists', 31], ['triggers', 7]].map(([k, i]) => hex(T.A.address(k, i))), ['05 46 00 00', '03 03 70 00', '02 07 00 00']);
  assert.deepEqual([def.identity.family, def.identity.model], [[0x24, 3], [0, 0]]);
  assert.deepEqual([['mfx', 2], ['sound', 27], ['main', 27], ['sub', 27], ['vmain', 27], ['vsub', 27], ['pad', 13]].map(([k, i]) => { const b = KIT.blocks.find((x) => x.key === k && x.part === i); return [hex(b.addr), b.size]; }),
    [['00 00 14 00', 134], ['00 00 3b 00', 42], ['00 00 5b 00', 40], ['00 00 7b 00', 40], ['00 01 1b 00', 33], ['00 01 3b 00', 33], ['00 01 4d 00', 11]]);
  assert.equal(S.handle(Uint8Array.from(rq1(MODEL, 0x10, [5, 0x48, 0, 0], 1))).length, 0, 'nothing after the last block of the last kit');
});

test('the receiver takes whole messages of its own model only', () => {
  const S = def.simulate(), a0 = [4, 0, 0, 0], rq = Array.from(rq1(MODEL, 0x10, a0, 50)), held = () => S.state.mem.get(addrToInt(a0))[0];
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
      for (view.head = 0; view.head < 28; view.head++) look(d, (p) => p.section !== 'pads');
      view.head = 0;
      for (const p of o.params.filter((x) => /^fx\d\.type$/.test(x.key))) for (const [v] of p.options) { writeParam(d, p, v); look(d, (x) => x.section === 'fx'); }
      for (const [g] of par(o, 'pad.group').options) for (const k of ['pad', 'sub']) { writeParam(d, par(o, `${k}.group`), g); assert.equal(readParam(d, par(o, `${k}.group`)), g); look(d, (x) => x.key.startsWith(k)); }
    }
    if (o.key === 'trigger') for (view.input = 0; view.input < 14; view.input++) look(d);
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
  view.head = 19; // RIDE BELL
  for (const [k, v] of [['volume', 60], ['tempo', 200], ['pad.pan', -30], ['pad.pitch', -4800], ['pad.eq.lg', -15], ['pad.comp.gain', -48], ['pad.trans.gain', -120], ['p5.level', -601], ['p27.pan', 7], ['midi.note12', 128], ['midi.note_pedal', 9], ['midi.ch19', 3], ['room.room_type', 24], ['mcomp.lo_threshold', -20], ['meq.high_gain', 12], ['pad.layer', 4], ['pad.fade', 159], ['sub.inst', 208], ['fx2.level', -1]]) for (const m of change(o, d, k, v, c)) S.handle(Uint8Array.from(m));
  assert.deepEqual(await o.slots.fetch(api, 0, 41), d);
  // the unit plays another kit now: the page says so and still changes its own
  assert.ok(o.receive(dt1(MODEL, 0x10, [0, 0, 0, 0], [6]), d, c));
  assert.match(o.note(c), /into kit 042.*plays kit 007/); assert.equal(one(change(o, d, 'volume', 0, c)[0])[0], '04 52 00 1c');
  assert.equal(o.receive(dt1(MODEL, 0x10, [4, 0, 0, 0], [65]), d, c), null, 'another kit\'s data');
  assert.equal(o.receive(dt1(MODEL, 0x10, [4, 0x52, 0, 0], [65]), d, c)[0], 65);
});

test('instrument and effect type: only the choice is sent, then the unit is asked for what it set', async () => {
  const { S, c, o, d } = await on(); view.head = 1;
  const m = change(o, d, 'pad.inst', 420, c);
  assert.deepEqual(one(m[0]), ['04 00 41 00', [0, 1, 10, 4, 0, 0, 0, 0, 0]]);
  assert.deepEqual(m.slice(1).map(bytes), [rq1(MODEL, 0x10, [4, 0, 0x41, 0], 40), rq1(MODEL, 0x10, [4, 1, 1, 0], 33)].map(bytes));
  const names = () => o.params.filter((p) => p.group === 'V-Edit' && !shown(p, d, c).hidden).map((p) => p.label);
  assert.deepEqual(names(), ['Shell depth (inch)', 'Head type', 'Tuning', 'Muffling']);
  change(o, d, 'pad.inst', 143, c); assert.ok(!names().some((n) => /Ping/.test(n)), 'an edge sound'); change(o, d, 'pad.inst', 144, c); assert.ok(names().includes('Ping level'));
  change(o, d, 'pad.inst', P.USER + 12, c); assert.deepEqual([names(), readParam(d, par(o, 'pad.group')), d[KIT.at('main', 1) + 8]], [[], P.GROUPS.length + 1, 1]);
  const f = change(o, d, 'fx3.type', 27, c); assert.deepEqual([one(f[0]), bytes(f[1])], [['04 00 14 00', [27]], bytes(rq1(MODEL, 0x10, [4, 0, 0x14, 0], 134))]);
  assert.deepEqual(P.MFX[27][1].map((r) => r[2]), ['Frequency', 'Sens', 'Polarity', 'Low Gain', 'High Gain', 'Level']); assert.equal(P.MFX.length, 30);
  const time = () => ['fx1.0.10', 'fx1.0.14'].map((x) => !!shown(par(o, x), d, c).hidden); assert.deepEqual(time(), [false, true]); change(o, d, 'fx1.0.6', 1, c); assert.deepEqual(time(), [true, false]);
});

test('instruments: the list of the Data List, each in one group', () => {
  assert.equal(P.INSTS.length, 423); assert.equal(P.GROUPS.reduce((n, g) => n + g[2], 0), 422);
  assert.deepEqual([1, 42, 80, 127, 191, 418, 422].map((i) => [P.INSTS[i], P.groupOf(i)]), [['Jarrah Ply K', 'KICK A'], ['Jarrah Ply S', 'SNARE A'], ['Jarrah Ply 8"', 'TOM A'], ['Trad Lathed HH', 'HI-HAT'], ['18"ChCr+12"ChStE', 'STACKED CYMBAL'], ['Super Saw C', 'ELEMENTS'], ['Brush Tom 14"', 'TOM BRUSH']]);
  const d = KIT.init(), o = obj('kit'); view.head = 0; d.set([0, 2, 0, 0], KIT.at('main', 0)); // 512: a newer program version may have it
  assert.equal(shown(par(o, 'pad.inst'), d, ctx()).options.at(-1)[1], '512 (newer than this list)');
});

test('undo reaches pads that no tab shows any more', async () => {
  const { S, c, api, o, d } = await on(), was = Uint8Array.from(d), send = (l) => { for (const m of l) S.handle(Uint8Array.from(m)); };
  view.head = 1;
  for (const [k, v] of [['pad.v.snare_a.tuning', 40], ['pad.trans.attack', -7], ['pad.level', -20], ['pad.pan', 5], ['pad.comp.thre', -9], ['pad.mute.tx', 3]]) send(change(o, d, k, v, c));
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
  assert.equal(o.name(d), 'Trigger bank 6'); view.input = 9;
  assert.deepEqual(one(change(o, d, 'a.trig_type', 22, c)[0]), ['02 05 0a 00', [22]]); assert.deepEqual(one(change(o, d, 'd.cy_18dr.bell_gain', 32, c)[0]), ['02 05 18 10', [2, 0]]);
  assert.deepEqual(one(change(o, d, 'b.hi_hat_vh_14d_offset', -100, c)[0]), ['02 05 00 40', [15, 15, 9, 12]]);
  const x = par(o, 'd.pd_140ds.xstick_detect_sens'); assert.equal(shown(x, d, c).hidden, true); view.digital = 'PD-140DS'; assert.equal(shown(x, d, c).hidden, false); view.input = 0; view.digital = null;
});

test('a whole send and a store name the kit and ask first', async () => {
  const { S, c, api, o } = await on(), d = await o.slots.fetch(api, 0, 9); o.setName(d, 'New kit');
  assert.match(o.sendAll.question(d, c), /"New kit" into kit 010/); assert.equal(o.sendAll.memory, undefined); assert.match(o.sendAll.question(d, ctx()), /into kit 001.*No kit was read/);
  assert.match(o.slots.storeQuestion(0, 99, { ...c, names: { kit: new Map([['0:99', 'Old']]) } }, d), /as kit 100\? It holds "Old"/);
  const m = o.sendAll.build(d, c); assert.equal(m.length, 164); m.forEach((x) => S.handle(Uint8Array.from(x)));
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
  P.setInst(d, 'main', 3, 209); io(d, 'p3.level', -100); io(d, 'p3.pan', -15); io(d, 'p3.reverb', -200); P.setInst(d, 'main', 27, 0);
  const c = o.toCommon(d); delete c.extra; assert.equal(c.notes.length, 27);
  const { data, report } = o.fromCommon(c, KIT.init());
  assert.deepEqual(['p3.inst', 'p3.level', 'p3.pan', 'p3.reverb', 'p27.inst'].map((k) => io(data, k)), [209, -100, -15, -200, 0]); assert.match(report.mapped.join(), /27 instrument\(s\) by name/);
  const gm = o.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 35 }, { note: 38, name: 'TR-909 Snare', level: 1, pan: 0 }, { note: 42 }, { note: 56, level: 0 }] }, KIT.init()).data;
  assert.deepEqual(['p0.inst', 'p1.inst', 'p1.level', 'p11.inst', 'p20.inst', 'p20.level', 'p5.inst'].map((k) => io(gm, k)), [1, 72, 0, 127, 232, -601, 0]);
});

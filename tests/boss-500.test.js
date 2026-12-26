// Boss DD-500 and VE-500: settings, pages, assigns, messages, the editors against demo units, the shared model. Against their OS: boss-500-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dd, { _test as DT, patchName, memoryAt, timeRange } from '../js/devices/defs/boss-dd500.js';
import ve, { _test as VT } from '../js/devices/defs/boss-ve500.js';
import { nameOf } from '../js/devices/defs/boss-500-kit.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';

const ctx = () => ({ deviceId: 0x10, names: {} }), many = (m) => (typeof m[0] === 'number' ? [m] : m).map((x) => Uint8Array.from(x));
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p)), set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v)), hidden = (p, d) => !!(p.hidden || p.dynamic?.(d, ctx())?.hidden);
/** An editor's api on a demo unit. */
function bench(def) {
  const sim = def.simulate(), sent = [], c = ctx();
  const client = { send: async (b) => { sent.push(Uint8Array.from(b)); sim.handle(Uint8Array.from(b)); }, request: async (b, o) => { const r = sim.handle(b).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; } };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

for (const [def, X] of [[dd, DT], [ve, VT]]) {
  const UNIT = def.objects[0].sendAll.label.replace('Send to ', ''), obj = (k) => def.objects.find((o) => o.key === k), o = obj('patch'), key = (k) => o.params.find((p) => p.key === k), LS = { patch: X.PATCH, bank: X.BANK, system: X.SYSTEM, play: X.PLAY };

  test(`${UNIT}: keys are unique, every setting holds and shows its range, every byte has a setting`, () => {
    for (const q of def.objects) {
      const keys = new Set(), d = q.init(), used = new Uint8Array(q.size); assert.equal(d.length, q.size); assert.ok(d.every((b) => b < 128));
      for (const p of q.params) {
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key); used.fill(1, p.offset, p.offset + (p.nibbles || 1)); assert.ok(!/undefined|NaN/.test(`${p.label} ${p.group}`), p.key);
        if (p.set) { const v = get(p, d); assert.ok(!p.options || p.options.some(([x]) => x === v), p.key); continue; }
        for (const v of [p.min, p.max, p.default]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); assert.ok(e.every((b) => b < 128)); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} ${v}`); else if (p.format) { assert.ok(p.format(v)); if (p.parse) assert.equal(p.format(p.parse(p.format(v))), p.format(v), p.key); } }
      }
      assert.deepEqual([...used].flatMap((x, i) => (x ? [] : [i])), q.key === 'patch' && def === dd ? [475] : [], q.key); // 475: FADE, on no page of the unit
    }
  });

  test(`${UNIT}: a setting goes to its own address, whole numbers in one message`, () => {
    for (const q of def.objects) for (const p of q.params) { if (X.state) X.state.target = 0; const d = q.init(), m = many(p.send(get(p, d), ctx(), d)), L = LS[q.key], b = L.parts.findLast((x) => x.offset <= p.offset); assert.ok(m.some((x) => { const y = parseDt1(x, def.sysex.model), a = b.address + p.offset - b.offset; const s = addrToInt(y.addr); return y.ok && a >= s && a + (p.nibbles || 1) <= s + y.data.length; }), p.key); }
  });

  test(`${UNIT}: every assign target takes its own range`, () => {
    const d = o.init(), T = X.T.list, t = key('as3_target'), group = key('as3_tcat'); assert.equal(T.length, def === dd ? 206 : 741);
    T.forEach((x, n) => { t.set(d, n); assert.equal(t.get(d), n); const [a, b] = [key('as3_min'), key('as3_max')].map((p) => [readParam(d, p), p.dynamic(d)]); assert.ok(a[0] >= a[1].min && b[0] <= b[1].max && a[0] <= b[0], x.label); assert.ok((t.dynamic?.(d) ?? t).options.some(([v]) => v === n)); });
    if (group) group.options.forEach(([v, l]) => { group.set(d, v); assert.equal(group.get(d), v, l); });
    key('as3_lo').set(d, 100); key('as3_lo').set(d, 126); assert.equal(readParam(d, key('as3_hi')), 127);
  });

  test(`${UNIT}: the editor reads, selects, stores and edits a demo unit`, async () => {
    const { sim, api, sent } = bench(def), d = await o.fetch(api), last = o.slots.count(0) - 1; assert.match(nameOf(d), /^DEMO /);
    const e = o.nameField.set(Uint8Array.from(d), 'My sound'), store = many(o.slots.store(0, last, ctx(), e)); for (const m of store) sim.handle(m);
    assert.deepEqual([...await o.slots.fetch(api, 0, last)], [...e]); assert.equal(await o.slots.fetchName(api, 0, last), 'My sound'); assert.equal(store.filter((m) => def.gapAfter(m)).length, 1); assert.ok(def.gapAfter(store.at(-1)));
    if (X.state) X.state.target = 0; assert.equal(many(o.sendAll.build(e, ctx())).filter((m) => def.gapAfter(m)).length, 0);
    await o.slots.play(api, 0, last); assert.equal(nameOf(await o.fetch(api)), 'My sound'); if (X.state) assert.equal(X.state.target, 2);
    const live = await o.fetch(api); for (const p of o.params.filter((p, i) => i % 7 === 3 && !hidden(p, live))) { const q = { ...p, ...p.dynamic?.(live, ctx()) }, v = q.options ? q.options.at(-1)[0] : q.max; set(p, live, v); for (const m of many(p.send(v, ctx(), live))) sim.handle(m); }
    assert.deepEqual([...await o.fetch(api)], [...live]); if (X.state) X.state.target = 0;
    for (const q of def.objects.slice(1)) assert.equal((await q.fetch(api)).length, q.size, q.key);
    await o.actions[0].run(api); assert.deepEqual([...sent.at(-1).slice(8, 13)], [0x7f, 0, 0, 1, 1]); assert.ok(!o.actions[0].available(api.g) && o.actions[1].available(api.g));
  });

  test(`${UNIT}: complete dump, .syx, library, messages of others`, () => {
    const { sim } = bench(def), all = [];
    for (const s of def.fullDump) { const got = sim.handle(Uint8Array.from(many(s.bytes(ctx()))[0])); const rest = many(s.bytes(ctx())).slice(1).flatMap((m) => sim.handle(m)); got.push(...rest); assert.ok(got.every((m) => s.accept(m)), s.label); assert.ok(s.expect(got) && !s.expect(got.slice(1)), s.label); all.push(...got); }
    const items = def.libraryItems(all); assert.equal(items.filter((x) => x.object === 'patch').length, def === dd ? 300 : 100); assert.ok(items.every((x) => x.object && x.label)); assert.ok(items.filter((x) => x.object === 'patch').every((x) => x.name));
    for (const q of def.objects.filter((x) => x.toSyx)) { const d = q.init(); d[0] = q.key === 'patch' ? 65 : d[0]; const raw = q.toSyx(d, ctx()), msgs = []; let s = 0; raw.forEach((b, i) => { if (b === 0xf0) s = i; if (b === 0xf7) msgs.push(Uint8Array.from(raw.slice(s, i + 1))); }); assert.deepEqual([...q.fromSyx(msgs)], [...d], q.key); assert.ok(msgs.every((m) => def.recognise(m) && /^(DD|VE)-500 /.test(def.describe(m)))); }
    const other = all[0].slice(); other[6] ^= 1; assert.ok(!def.recognise(other) && def.describe(other) === null && !def.recognise([0x90, 60, 100])); const broken = all[0].slice(); broken[broken.length - 2] ^= 1; assert.ok(!def.recognise(broken));
  });

  test(`${UNIT}: the shared model takes and gives effects; the same unit gets every byte`, () => {
    const d = o.init(); o.setName(d, 'Round trip'); d[X.PATCH.size - 1] = 1; const c = o.toCommon(d); assert.equal(c.name, 'Round trip'); assert.deepEqual([...o.fromCommon(structuredClone(c)).data], [...d]);
    const fx = { delay: { type: 'Delay', ms: 320, feedback: 0.4, level: 0.5 }, modulation: { type: 'Chorus', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }, { kind: 'peak', hz: 1000, q: 2, gain: -5 }] }, ...(def === ve ? { reverb: { type: 'Plate', seconds: 2.4, preDelayMs: 40, level: 0.35 }, distortion: { type: 'Overdrive', drive: 0.5, level: 0.6 }, harmonizer: { type: 'x', level: 1, voices: [{ semitones: 7, level: 0.8, pan: -1 }, { semitones: -12, level: 0.5, pan: 1 }] } } : {}) };
    const r = o.fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects: fx }), back = o.toCommon(r.data); assert.equal(back.name, 'From afar'); assert.deepEqual(r.report.dropped, []);
    assert.equal(back.effects.delay.ms, 320); assert.ok(Math.abs(back.effects.delay.feedback - 0.4) < 0.01 && Math.abs(back.effects.modulation.depth - 0.6) < 0.01); assert.deepEqual(back.effects.eq.bands.map((b) => b.gain), [4, 0, -5, 0]);
    if (def === ve) { assert.deepEqual([back.effects.reverb.type, back.effects.reverb.seconds, back.effects.reverb.preDelayMs], ['PLATE', 2.4, 40]); assert.deepEqual(back.effects.harmonizer.voices.map((v) => [v.semitones, v.level, v.pan]), [[7, 0.8, -1], [-12, 0.5, 1]]); }
    const none = o.fromCommon({ model: 1, kind: 'patch', name: 'Synth', effects: {} }); assert.ok(none.report.dropped.length && none.data.length === o.size);
  });
}

test('DD-500: names of the memories and their places', () => {
  assert.deepEqual([0, 1, 2, 3, 296].map(patchName), ['01A', '01B', '01C', '02A', '99C']); assert.deepEqual([0, 1, 3, 296].map(memoryAt), [0x10000, 0x10800, 0x20000, 99 * 0x10000 + 0x1000]);
});

test('DD-500: each mode shows its own settings, the time stays in its range', () => {
  const o = dd.objects[0], byKey = (k) => o.params.find((p) => p.key === k), cards = { 1: 'Tera echo', 2: 'Slow attack', 3: 'Filter', 4: 'Shimmer', 5: 'SFX', 7: 'Pattern', 8: 'Dual', 9: 'Vintage digital', 10: 'Tape', 11: 'Analog' };
  for (let m = 0; m < 12; m++) {
    const d = o.init(); byKey('p_16').set(d, m); const shown = new Set(o.params.filter((p) => !hidden(p, d)).map((p) => p.group)); for (const [n, c] of Object.entries(cards)) assert.equal(shown.has(c), Number(n) === m, `mode ${m}: ${c}`);
    const [lo, hi] = timeRange(d), t = readParam(d, byKey('p_17')); assert.ok(t >= lo && t <= hi, `mode ${m}: ${t} ms`);
  }
  const d = o.init(); byKey('p_16').set(d, 7); assert.ok(hidden(byKey('p_287'), d) && hidden(byKey('p_27'), d)); writeParam(d, byKey('p_286'), 10); assert.ok(!hidden(byKey('p_287'), d)); byKey('p_16').set(d, 11); assert.deepEqual([readParam(d, byKey('p_17')), readParam(d, byKey('p_21'))], [300, 2000]); // a quarter note at 200 BPM
});

test('DD-500: what the EXP pedal moves sets its ends and their texts', () => {
  for (const [o, key] of [[dd.objects[0], 'p_61'], [dd.objects.find((x) => x.key === 'system'), 'ctl_9']]) {
    const fn = o.params.find((p) => p.key === key), [heel, toe] = ['Heel down', 'Toe down'].map((l) => o.params.find((p) => p.label === l)), d = o.init();
    for (const [v, a, b, text] of [[1, 1, 10000, '10000ms'], [2, 0, 100], [3, 0, 100, '+50'], [4, 0, 120], [6, 0, 100, '100']]) { fn.set(d, v); assert.deepEqual([readParam(d, heel), readParam(d, toe)], [a, b]); if (text) assert.equal(toe.dynamic(d).format(b), text); }
    fn.set(d, 0); assert.ok(hidden(heel, d));
  }
});

test('VE-500: voices keep both ways of choosing in step, loop and effects show their own settings', () => {
  const o = ve.objects[0], k = (x) => o.params.find((p) => p.key === x), d = o.init(), at = VT.at;
  k('b7_0').set(d, 6); assert.equal(d[at(7, 1)], 9); k('b7_1').set(d, 3); assert.equal(d[at(7, 0)], 3); assert.equal(d[at(9, 0)], 0);
  const cards = new Set(); for (let t = 0; t < 20; t++) { d[at(18, 1)] = t; const own = o.params.filter((p) => p.section === 'fx1' && !hidden(p, d) && !['Effect', 'Order of the effects'].includes(p.group)); assert.ok(own.length > 1 && new Set(own.map((p) => p.group)).size === 1, `type ${t}`); cards.add(own[0].group); } assert.equal(cards.size, 20);
  const fades = () => o.params.filter((p) => /^Fade (in|out)$/.test(p.label) && !hidden(p, d)).map((p) => p.key); assert.deepEqual(fades(), ['b24_6', 'b24_7']); d[at(24, 5)] = 0; assert.deepEqual(fades(), ['b24_8', 'b24_9']); d[at(24, 0)] = 1; assert.deepEqual(fades(), ['b24_6', 'b24_7']);
});

test('VE-500: a preset is read by selecting it', async () => {
  const { api } = bench(ve), s = ve.objects[0].slots; assert.equal(nameOf(await s.fetch(api, 1, 4)), 'PRESET 5'); assert.equal(await s.fetchName(api, 1, 49), 'PRESET 50'); assert.equal(s.slotLabel(1, 49), 'P50'); assert.ok(!s.writable(1));
});

// Roland TD-8 (js/devices/defs/roland-td8*.js): settings, messages, live changes, patterns and songs, the translator. roland-td8-emu.test.js checks the same
// against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/roland-td8.js';
import * as M from '../js/devices/defs/roland-td8-model.js';
import * as S from '../js/devices/defs/roland-td8-seq.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { patternToSmf, smfToPattern } from '../js/devices/generic/groove/model.js';

const { upTo, D } = M, obj = (k) => def.objects.find((o) => o.key === k), KEYS = Object.keys(M.OBJECTS);
/** An open device in demo mode, with what its pages sent. */
function open() {
  const sim = def.simulate(), sent = [], said = [], asked = [];
  const g = { ctx: { deviceId: 0x10, loaded: new Set() }, objectData: {}, lose: null, emit() {}, setBusy() {}, setObjectData: (k, d) => { g.objectData[k] = d; } };
  g.loadedKeys = g.ctx.loaded;
  g.client = {
    request: async (m, o) => { const got = []; sent.push(m); for (const [i, r] of sim.handle(m).entries()) { if (i === g.lose) continue; if (o.match) { if (o.match(null, r)) return { raw: r }; } else if (o.collect(null, r)) got.push(r); if (o.complete?.(got)) break; } return { messages: got }; },
    send: async (m) => { sent.push(m); sim.handle(m); },
  };
  const api = { g, ctx: g.ctx, data: null, toast: (t) => said.push(t), refresh() {}, confirm: async (_t, x) => { asked.push(x); return true; } };
  return { sim, g, api, sent, said, asked, put: (l) => l.forEach((m) => { sent.push(m); sim.handle(m); }) };
}
const shownOf = (p, d) => ({ ...p, ...p.dynamic?.(d, {}) });

test('TD-8 settings: every value kept, nothing else moved', () => {
  for (const o of def.objects) {
    const base = o.init(); assert.equal(base.length, o.size, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p0 of o.key === 'perc' ? o.params.slice(0, 14) : o.params) {
      assert.ok(p0.label && p0.group && p0.section, `${o.key} ${p0.key}`);
      const p = shownOf(p0, base); if (p.hidden) continue;
      const now = readParam(base, p), { min, max } = paramRange(p), values = p.options?.length ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2), max];
      assert.ok(p.options?.length ? values.includes(now) : now >= min && now <= max, `${o.key} ${p.key} first ${now}`);
      assert.doesNotMatch(p.options?.length ? String(p.options.find(([v]) => v === now)[1]) : formatParam(p, now), /undefined|NaN|\?/, p.key);
      for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`);
        if (p.relayout || /^q\d\.0$/.test(p.key)) continue; // sets more than its own bytes
        d.forEach((x, i) => { if (x !== base[i]) assert.ok(i >= p.offset && i < p.offset + (p.nibbles ?? p.size ?? 1), `${o.key} ${p.key} moves ${i}`); });
      }
    }
  }
});

test('TD-8 names of the settings cover every byte that has a meaning', () => {
  const free = (key) => { const has = new Set(obj(key).params.flatMap((p) => upTo(p.nibbles ?? p.size ?? 1).map((i) => p.offset + i))); return upTo(obj(key).size).filter((i) => !has.has(i)); };
  assert.deepEqual(free('setup'), []); assert.deepEqual(free('chain'), []); assert.deepEqual(free('perc'), []);
  // the name; the rims of the four inputs without one
  assert.deepEqual(free('kit'), [...upTo(8), ...[0, 1, 10, 11].flatMap((p) => upTo(19).map((i) => M.padAt(p) + 0x13 + i))]);
  // rim sensitivity and cross stick: only the snare input has them
  assert.deepEqual(free('trig'), upTo(12).filter((p) => p !== 2).flatMap((p) => [p * 17 + 1, p * 17 + 2]));
});

test('TD-8 instruments: groups, V-DRUM settings, a shell depth the new kind has', () => {
  assert.equal(D.INSTS.length, 1023); assert.equal(D.BACKING.length, 262); assert.equal(D.PATTERNS.length, 700); assert.equal(D.TYPE_VALUES.length, 22);
  const d = M.firstKit(), P = (k) => M.KIT_PARAMS.find((p) => p.key === k), shown = () => [39, 40, 41, 42].filter((i) => !P(`p2.${i}`).dynamic(d).hidden);
  assert.deepEqual(shown(), [39, 40, 41, 42]); writeParam(d, P('p2.39'), 4);
  writeParam(d, P('p2.h.group'), 4); assert.equal(readParam(d, P('p2.h.0')), 324); assert.equal(readParam(d, P('p2.39')), 1); assert.deepEqual(shown(), [39, 40, 41]);
  writeParam(d, P('p2.h.group'), 7); assert.deepEqual(shown(), []); assert.equal(P('p2.h.0').dynamic(d).options.length, 36);
  writeParam(d, P('p2.h.group'), 15); assert.deepEqual(P('p2.h.0').dynamic(d).options, [[1023, 'OFF']]);
  assert.equal(M.soundParam(3, '38'), null); assert.equal(M.soundParam(2, '38').key, 'p2.38'); assert.equal(M.SOUNDS.length, 20);
});

test('TD-8 trigger types set their values and keep the crosstalk', () => {
  const d = M.firstTrig(), type = M.TRIG_PARAMS.find((p) => p.key === 't2.0'), rim = M.TRIG_PARAMS.find((p) => p.key === 't2.1');
  assert.equal(rim.dynamic(d).hidden, true); d[2 * 17 + 9] = 11;
  writeParam(d, type, 10); assert.equal(rim.dynamic(d).hidden, false); assert.equal(d[2 * 17 + 9], 11); assert.equal(d[2 * 17 + 3], D.TYPE_VALUES[10][2]);
});

test('TD-8 messages: whole objects, single changes, damage', () => {
  for (const key of KEYS) {
    const d = obj(key).init(), n = M.OBJECTS[key].count - 1, all = M.messages(key, n, d, 0x10), o = [...M.gather(all).values()];
    assert.equal(o.length, 1); assert.deepEqual([o[0].key, o[0].n, o[0].whole], [key, n, true]); assert.deepEqual(o[0].data, d); assert.deepEqual(M.changes(key, n, d, d, 0x10), []);
    if (all.length > 1) assert.equal([...M.gather(all.slice(1)).values()][0].whole, false);
  }
  const a = M.firstKit(), b = a.slice(); M.putWide(b, M.padAt(3) + 0x17, 481);
  const [m, ...more] = M.changes('kit', 9, a, b, 0x10); assert.equal(more.length, 0); assert.deepEqual([...m.subarray(5, 14)], [0x12, 1, 9, 4, 0x17, 0, 1, 14, 1]); assert.equal(m.length, 16);
  assert.equal(M.parse(m).at, M.padAt(3) + 0x17); const bad = m.slice(); bad[12] ^= 1; assert.equal(M.parse(bad), null);
  assert.deepEqual([...M.request(0x10, 'kit', 5)], [0xf0, 0x41, 0x10, 0, 0x20, 0x11, 0x41, 5, 0, 0, 0, 0, 0, 0, 0x3a, 0xf7]);
});

test('TD-8 kits: read, named, changed in place, stored', async () => {
  const x = open(), kit = obj('kit');
  assert.equal(await kit.slots.fetchName(x.api, 0, 11), 'Demo 12');
  const d = await kit.slots.fetch(x.api, 0, 4); x.g.objectData.kit = d; assert.equal(kit.name(d), 'Demo 5'); assert.equal(kit.badge(x.g).kind, 'live');
  x.sent.length = 0;
  const change = (k, v) => { const p = kit.params.find((q) => q.key === k), was = d.slice(); writeParam(d, p, v); const out = kit.sendParam(p, v, d, x.g.ctx, was); x.put(out); return out; };
  assert.equal(change('p4.h.4', 500).length, 1); assert.equal(change('p2.h.group', 4).length, 1); assert.deepEqual(x.sim.state.memory.kit[4], d);
  const named = d.slice(); kit.nameField.set(named, 'My Kit'); const before = d.slice(), to = kit.nameField.set(d.slice(), 'My Kit'); x.put(kit.nameField.send(to, x.g.ctx, before)); assert.equal(M.nameOf(x.sim.state.memory.kit[4]), 'My Kit');
  // another sound on the page: nothing goes out until it is stored
  const other = M.firstKit(); x.g.objectData.kit = other; assert.equal(kit.badge(x.g).kind, 'warn'); const p = kit.params.find((q) => q.key === 'k21'); writeParam(other, p, 3); assert.deepEqual([...kit.sendParam(p, 3, other, x.g.ctx, null)], []);
  x.put(kit.slots.store(0, 63, x.g.ctx, other)); assert.deepEqual(x.sim.state.memory.kit[63], other); writeParam(other, p, 9); x.put(kit.sendParam(p, 9, other, x.g.ctx)); assert.equal(x.sim.state.memory.kit[63][0x15], 9);
  // undo of several settings in one step
  const was = other.slice(), back = M.firstKit(); x.put(kit.sendParam(p, 3, back, x.g.ctx, was)); assert.deepEqual(x.sim.state.memory.kit[63], back);
  assert.deepEqual(kit.slots.recall(0, 7, x.g.ctx), [0xc9, 7]);
  x.g.lose = 3; await assert.rejects(() => kit.slots.fetch(x.api, 0, 4), /lost/);
});

test('TD-8 trigger banks, chains, percussion sets and the setup go live too', async () => {
  const x = open();
  for (const [key, k, v] of [['trig', 't3.0', 9], ['chain', 'c5', 64], ['perc', 'n60.group', 9]]) {
    const o = obj(key), d = await o.slots.fetch(x.api, 0, 1), p = o.params.find((q) => q.key === k); writeParam(d, p, v); x.put(o.sendParam(p, v, d, x.g.ctx)); assert.deepEqual(x.sim.state.memory[key][1], d, key);
  }
  const set = obj('setup'), d = await set.fetch(x.api); assert.deepEqual(d, x.sim.state.memory.setup[0]);
  for (const p of set.params) { const v = readParam(d, p) ? 0 : 1; writeParam(d, p, v); x.sent.length = 0; x.put(set.sendParam(p, v, d, x.g.ctx)); assert.equal(x.sent.length, 1, p.key); }
  assert.deepEqual(x.sim.state.memory.setup[0], d); assert.equal(_test.channelOf(x.g.ctx, 0), 1);
  x.put(set.sendAll.build(M.firstSetup(), x.g.ctx)); assert.deepEqual(x.sim.state.memory.setup[0], M.firstSetup());
});

test('TD-8 patterns: packing, notes, controllers, rests', () => {
  for (const n of [1, 6, 14, 96, 102]) { const d = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 129) & 255); assert.deepEqual(S.unpack(S.pack(d)), d); assert.ok(S.pack(d).every((v) => v < 128)); }
  assert.deepEqual(S.packSteps([2, 0xbc, 0, 24]), [0x10, 2, 0x3c, 0, 24]); assert.deepEqual([...S.unpackSteps(Uint8Array.from([0x10, 2, 0x3c, 0, 24]))], [2, 0xbc, 0, 24]);
  const p = { ...S.toModel(S.blankPattern(3)), timeSig: [6, 8], length: 3 * 576, tempo: 133, events: [{ part: 'kit', tick: 0, note: 22, vel: 90, gate: 30 }, { part: 'part2', tick: 700, note: 60, vel: 1, gate: 700 }, { part: 'part1', tick: 700, ctl: 'bend', value: 9000 }, { part: 'kit', tick: 1000, ctl: 'pedal', value: 44 }] };
  const q = S.fromModel(p, S.blankPattern(3), 3), back = S.toModel(q);
  assert.deepEqual(back.events, p.events); assert.equal(back.length, p.length); assert.equal(back.tempo, 133); assert.deepEqual(back.timeSig, [6, 8]); assert.equal(S.ticksOf(q.body), p.length);
  assert.deepEqual([...q.body.subarray(0, 6)], [255, 21, 0x15, 90, 0, 30]);
  assert.equal(S.gather(S.messages('pattern', 3, q, 0x10)).pattern.get(3).whole, true); assert.equal(S.gather(S.messages('pattern', 3, q, 0x10).slice(0, 1)).pattern.get(3).whole, false);
  const long = { ...q, head: q.head.slice() }; long.head[9] = 5; assert.equal(S.ticksOf(S.fit(long, 3).body), 5 * 576);
  const { bytes } = patternToSmf(p); const again = smfToPattern(bytes, { ...S.toModel(S.blankPattern(3)), length: p.length }).pattern.events.filter((e) => e.note != null);
  assert.deepEqual(again.map((e) => [e.part, e.tick, e.note, e.vel, e.gate]), [['kit', 0, 22, 90, 30], ['part2', 700, 60, 1, 700]]);
});

test('TD-8 patterns and songs: read together, only what changed is sent, a song keeps the name of the next', async () => {
  const x = open(), G = def.groove, st = _test.stateOf(x.g);
  assert.equal(G.patterns.open(x.api, 0, 0), null);
  const p = await G.patterns.read(x.api, 0, 0); assert.equal(p.name, 'DEMO 1'); assert.ok(p.events.length > 20); assert.equal(st.pattern.size, 100); assert.equal(st.song.size, 50);
  G.patterns.keep(x.api, 0, 0, p); assert.equal(st.edits.size, 0, 'nothing changed');
  G.patterns.keep(x.api, 0, 7, { ...p, events: p.events.slice(3) }); const s = G.songs.open(x.api, 5); G.songs.keep(x.api, 5, { ...s, tempo: 99, steps: [{ pattern: 1, transpose: -2 }, { pattern: 707 }] });
  assert.deepEqual(_test.pending(x.api).map((i) => [i.key, i.detail]), [['pattern:7', 'notes'], ['song:5', 'steps']]);
  st.pattern.get(7); const names = x.sim.state.seq.song.map((q) => M.nameOf(q.head)); x.sent.length = 0; await _test.sendSequences(x.api);
  assert.ok(x.sent.length < 12); assert.equal(x.sim.state.errors, 0); assert.deepEqual(x.sim.state.seq.song.map((q) => M.nameOf(q.head)), names);
  const back = S.songModel(x.sim.state.seq.song[5]); assert.deepEqual(back.steps, [{ pattern: 1, transpose: -2 }, { pattern: 707, transpose: 0 }]); assert.equal(back.tempo, 99);
  assert.equal((x.sim.state.seq.song[5].head[12] << 8) | x.sim.state.seq.song[5].head[13], D.MEASURES[1] + 2); assert.equal(st.edits.size, 0);
  assert.equal(S.toModel(x.sim.state.seq.pattern[7]).events.length, p.events.length - 3);
  // the page with the settings: beats change, the notes follow
  const pat = obj('pattern'), d = await pat.slots.fetch(x.api, 0, 0); x.api.data = d; writeParam(d, pat.params.find((q) => q.key === 'h9'), 4); await pat.actions[0].run(x.api); assert.equal(S.ticksOf(x.sim.state.seq.pattern[0].body), 3072);
  // too much
  const full = Uint8Array.from({ length: 6 * 14000 }, (_, i) => [1, 36, 0x15, 9, 0, 9][i % 6]); st.edits.set('pattern 9', { head: S.blankPattern(9).head, body: full }); await assert.rejects(() => _test.sendSequences(x.api), /Too many notes/);
});

test('TD-8 dumps: every request answered, kept as items, told in words', () => {
  const x = open(), all = [];
  for (const r of def.requests) { const got = x.sim.handle(r.bytes(x.g.ctx)).map((m) => Uint8Array.from(m)); assert.ok(got.every(r.accept), r.label); assert.ok(typeof r.expect === 'function' ? r.expect(got) && !r.expect(got.slice(0, -1)) : got.length === r.expect, r.label); all.push(...got); }
  const items = def.libraryItems(all); assert.equal(items.length, 64 + 2 + 4 + 16 + 1 + 100 + 50);
  assert.equal(items.find((i) => i.key === 'kit4').name, 'Demo 5'); assert.match(def.describe(all[0]), /trigger bank 1/); assert.ok(all.every((m) => def.recognise(m)));
  assert.match(def.sendQuestion(all), /all 64 kits/); assert.match(def.describe(M.request(16, 'kit', 2)), /kit 3/); assert.equal(def.describe([0xf0, 0x41, 0x10, 0, 0x21, 0x12, 0, 0xf7]), null);
});

test('TD-8 translator: a kit whole, another device\'s drum sound by notes and names', () => {
  const kit = obj('kit'), perc = obj('perc'), d = M.firstKit(); d[9] = 5; assert.deepEqual(kit.fromCommon(kit.toCommon(d)).data, d); const s = M.firstPerc(); s[11] = 3; assert.deepEqual(perc.fromCommon(perc.toCommon(s)).data, s);
  const c = { model: 'x', kind: 'rhythm', name: 'Foreign Set', notes: [{ note: 36, name: 'Dance K', level: 0.5, pan: -1 }, { note: 38 }, { note: 56, name: 'Cowbell1' }, { note: 60 }] };
  const k = kit.fromCommon(c).data; assert.equal(M.nameOf(k), 'Foreign'); assert.equal(M.instName(M.wide(k, M.SOUNDS[0].at)), 'Dance K'); assert.equal(k[M.padAt(0) + 0x10], 64); assert.equal(k[M.padAt(0) + 0x26], 0);
  assert.equal(M.wide(k, M.SOUNDS[2].at), 235); assert.equal(M.instName(M.wide(k, M.SOUNDS[18].at)), 'Cowbell1'); assert.equal(k[M.SOUNDS[18].at + 14], 56); assert.equal(M.wide(k, M.SOUNDS[16].at), M.OFF);
  const q = perc.fromCommon(c).data; assert.equal(M.instName(M.wide(q, M.percAt(56))), 'Cowbell1'); assert.equal(M.wide(q, M.percAt(57)), M.OFF);
});

test('TD-8 channel pressure: one message with all six values', () => {
  const o = obj('pressure'), d = o.init(), p = o.params.find((q) => q.key === 'pitch'); writeParam(d, p, 76); d[0] = 9;
  assert.deepEqual([...p.send(76, { deviceId: 0x10 }, d)[0]], [0xf0, 0x7f, 0x10, 9, 1, 9, 0, 76, 1, 64, 2, 64, 3, 0, 4, 0, 5, 0, 0xf7]);
  assert.equal(formatParam(p, 76), '+12'); assert.equal(formatParam(p, 64), '0');
});

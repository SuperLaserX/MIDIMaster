// Elektron Monomachine: dumps, kits and machines, patterns, songs, waveforms, and the editor against its demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, read, _test as T } from '../js/devices/defs/elektron-monomachine.js';
import * as F from '../js/devices/defs/elektron-mnm-format.js';
import * as P from '../js/devices/defs/elektron-mnm-params.js';
import * as G from '../js/devices/defs/elektron-mnm-groove.js';
import * as W from '../js/devices/defs/elektron-mnm-waves.js';
import { MACHINES } from '../js/devices/defs/elektron-mnm-data.js';
import { kitToCommon, kitFromCommon } from '../js/devices/defs/elektron-mnm-translate.js';
import { demoKit, demoPattern } from '../js/devices/defs/elektron-mnm-sim.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { installFakeDom } from './helpers/fakedom.js';

/** An editor connected to the demo unit. */
function bench() {
  const sim = def.simulate(), sent = [], said = [], g = {
    connected: true, loadedKeys: new Set(), slotNames: {}, entry: { model: 'Monomachine' }, emit() {}, setBusy() {}, error: (e) => { throw e; }, setSlotName() {},
    client: {
      send: async (b) => { sent.push(b); sim.handle(Uint8Array.from(b)); },
      request: async (b, { match }) => { const r = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x)).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; },
    },
  };
  const send = (m) => { if (m === null) return; for (const x of Array.isArray(m[0]) || ArrayBuffer.isView(m[0]) ? m : [m]) { sent.push(x); sim.handle(Uint8Array.from(x)); } };
  return { sim, g, sent, said, send, api: { g, ctx: g, send, confirm: async () => true, refresh() {}, setData() {}, toast: (t) => said.push(t) } };
}
const values = (p, d) => { const x = { ...p, ...(p.dynamic?.(d) ?? {}) }; return x.options ? x.options.map(([v]) => v) : [x.min, x.max]; };

test('dumps: every kind comes back as it went; damaged ones are refused', () => {
  const kinds = { kit: demoKit(), global: P.newGlobal(), pattern: demoPattern(), song: G.songBytes({ name: 'A', steps: [{ pattern: 3, repeats: 2 }] }) };
  for (const [k, d] of Object.entries(kinds)) {
    const m = F.dump(k, 5, d);
    assert.ok(m.slice(1, -1).every((v) => v < 0x80), k);
    assert.deepEqual(F.dataOf(k, m), Uint8Array.from(d), k);
    assert.ok(def.recognise(m)); assert.match(def.describe(m), /^Monomachine/);
    const bad = Uint8Array.from(m); bad[30] ^= 1; assert.equal(F.dataOf(k, bad), null, k);
  }
  // every length of the packed runs, a full last group of eight included
  const d = demoKit(); for (let i = 0; i < 9; i++) { d[P.at(5, 7, 0) + 2 * i] = 100 + i; assert.deepEqual(F.dataOf('kit', F.dump('kit', 1, d)), d); }
});

test('only its own messages: the Machinedrum shares the maker\'s id', () => {
  const m = F.dump('kit', 0, demoKit()), other = Uint8Array.from(m); other[4] = 2;
  assert.ok(!def.recognise(other)); assert.equal(def.describe(other), null); assert.equal(F.kindOf(other), null);
});

test('every setting shows and takes its whole range, for every machine', () => {
  for (const o of [T.kit, T.global]) {
    const d = o.init(), keys = new Set();
    assert.equal(d.length, o.size);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      if (p.readOnly) continue;
      const all = values(p, d);
      for (const v of [all[0], all.at(-1)]) { const y = Uint8Array.from(d); writeParam(y, p, v); if (!/input$/.test(p.key)) assert.equal(readParam(y, p), v, p.key); assert.notEqual(formatParam(p, v, y), ''); }
    }
  }
  const d = P.newKit();
  for (const [id, name] of MACHINES) {
    P.setMachine(d, 0, id);
    assert.equal(P.machineOf(d, 0), id); assert.ok(P.machineText(id).startsWith(name));
    for (let i = 0; i < 8; i++) { const v = P.paramView(id, 0, i, 0, 0); assert.equal(!!v.hidden, !P.paramName(id, 0, i), `${name} ${i}`); }
  }
});

test('every byte of a kit and a global slot is a setting, the name, or one the unit does not show', () => {
  const bytes = (ps) => new Set(ps.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i))), left = (size, seen) => Array.from({ length: size }, (_, i) => i).filter((i) => !seen.has(i));
  const kit = left(F.KIT.size, bytes(T.KIT_PARAMS)).filter((i) => i > 10 && i !== F.KIT.spare && i !== F.KIT.bus && i !== F.KIT.bus + 1);
  assert.ok(kit.every((i) => i >= P.at(0, 8, 0) && i < F.KIT.machine && (i - F.KIT.params) % 72 >= 64), `the ninth page only: ${kit.map((i) => i.toString(16)).slice(0, 20)}`);
  assert.deepEqual(left(F.GLOBAL.size, bytes(P.GLOBAL_PARAMS)).filter((i) => i < 0x30 || i > 0x3b).map((i) => i.toString(16)), ['d', 'e', 'f', '10', '11', '102', '103']);
});

test('patterns: locks, chords, slides, trig types and arpeggiators survive the shared pattern editor', () => {
  const d = demoPattern(), p = G.toModel(d, 0);
  assert.deepEqual(G.toImage(p).data, d);
  assert.equal(p.events.filter((e) => e.ctl === 'p2.1').length, 4);
  assert.deepEqual(p.events.filter((e) => e.part === 'T4' && e.tick === 0).map((e) => e.note), [60, 63, 67]);
  for (let v = 50; v < 81; v++) { G.putSwing(d, v); assert.equal(G.swingPct(d), v); }
  const full = { ...p, events: Array.from({ length: 63 }, (_, i) => ({ part: `T${1 + (i % 6)}`, tick: 0, ctl: `p${1 + (Math.floor(i / 6) >> 3)}.${Math.floor(i / 6) & 7}`, value: 1 })) };
  assert.throws(() => G.toImage(full), /62/);
});

test('songs: rows, loops, jumps, mutes and transposes', () => {
  const s = { name: 'SONG', steps: [{ pattern: 0, repeats: 64, start: 4, len: 12, bpm: 90, mutes: 0x803, transpose: -3, trans: [0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, -24] }, { pattern: G.CMD, to: 1, loops: 5 }, { pattern: G.CMD, to: 3, loops: 0 }] }, d = G.songBytes(s), m = G.songModel(d);
  assert.deepEqual(m.steps.map((x, i) => G.rowText(x, i)), ['A01', 'LOOP to 1, 5 times', 'HALT']);
  const r = m.steps[0]; assert.deepEqual([m.name, r.repeats, r.start, r.len, r.bpm, r.mutes, r.transpose, r.trans[1], r.trans[11]], ['SONG', 64, 4, 12, 90, 0x803, -3, 5, -24]);
  assert.deepEqual(G.songBytes(m), d);
});

test('the demo unit: open, edit, store; controllers follow the base channel; another slot is not live', async () => {
  const b = bench(), kit = T.kit, d = await kit.fetch(b.api), st = P.stateOf(b.g);
  assert.equal(P.nameOf(d), 'DEMO KIT'); assert.deepEqual([st.kit, st.shown, st.base], [0, 0, 0]);
  const vol = kit.params.find((p) => p.key === 't2.1.5');
  assert.deepEqual(vol.send(50, b.g, d), [0xb2, 61, 50]);
  b.send(vol.send(50, b.g, d)); assert.equal(b.sim.state.work[vol.offset], 50);
  assert.equal(kit.receive([0xb1, 61, 33], d, b.g)[P.at(1, 1, 5)], 33); assert.equal(kit.receive([0xb7, 61, 33], d, b.g), null);
  const other = await kit.slots.fetch(b.api, 0, 9);
  assert.equal(kit.badge(b.g).text, 'Not live'); assert.equal(vol.send(1, b.g, other), null);
  P.putName(other, 'MINE'); other[P.at(1, 7, 2)] = 77;
  b.send(kit.slots.store(0, 9, b.g, other));
  assert.equal(await kit.slots.stored(b.api, 0, 9, other), true); assert.equal(b.sim.state.cur.kit, 9); assert.equal(kit.badge(b.g).text, 'Live');
  // the unit's receive page is closed: the messages still store the sound, and the editor says what is missing
  b.sim.state.receiving = false; other[P.at(1, 7, 2)] = 78; other[P.at(1, 1, 5)] = 12;
  b.send(kit.slots.store(0, 9, b.g, other)); assert.equal(await kit.slots.stored(b.api, 0, 9, other), false);
  assert.match(b.said.at(-1), /without its MIDI/); assert.equal(b.sim.state.mem.kit[9][P.at(1, 1, 5)], 12);
  await assert.rejects(groove.patterns.write(b.api, 0, 3, G.toModel(demoPattern(), 3)), /did not take the pattern/);
  await assert.rejects(read({ g: { client: { request: async () => ({ raw: Uint8Array.from([...F.HEAD, 0x52, 0xf7]) }) } } }, 'kit', 0), /damaged/);
});

test('the demo unit: patterns and songs are written and read back', async () => {
  const b = bench(), p = await groove.patterns.read(b.api, 0, 0);
  assert.ok(groove.motion.controls(p, 'T1').some((l) => l.key === 'p2.1' && /^Filter: /.test(l.label)));
  p.events.push({ part: 'T3', tick: 40 * G.STEP, note: 50, vel: 100, gate: G.STEP }); p.length = 48 * G.STEP;
  assert.deepEqual(await groove.patterns.write(b.api, 7, 15, p), []);
  assert.ok((await groove.patterns.read(b.api, 7, 15)).events.some((e) => e.tick === 40 * G.STEP && e.note === 50));
  const s = await groove.songs.read(b.api, 0);
  s.steps[0].mutes = 5; await groove.songs.write(b.api, 0, s);
  assert.equal((await groove.songs.read(b.api, 0)).steps[0].mutes, 5);
  assert.deepEqual(Array.from(b.sent.at(-1)).slice(6, 8), [0x6c, 0], 'the song in use is loaded again');
});

test('global: Send writes the slot in use; the channels after the tracks follow them', async () => {
  const b = bench(), d = await T.global.fetch(b.api), by = (k) => P.GLOBAL_PARAMS.find((p) => p.key === k);
  by('base').set(d, 3); assert.deepEqual([d[F.GLOBAL.multiTrig], d[F.GLOBAL.multiMap], d[F.GLOBAL.auto]], [9, 10, 11]);
  by('auto').set(d, 0xff); by('span').set(d, 2); assert.deepEqual([d[F.GLOBAL.multiTrig], d[F.GLOBAL.multiMap], d[F.GLOBAL.auto]], [5, 6, 0xff]);
  await T.global.actions[0].run({ ...b.api, data: d });
  assert.deepEqual(b.sim.state.mem.global[0], d); assert.equal(P.stateOf(b.g).base, 3);
});

test('waveforms: a table goes into slots and comes back', async () => {
  const b = bench(), one = Float32Array.from({ length: 1024 }, (_, i) => 1 - i / 512), list = W.tableDumps({ name: 'saw', frames: [one, one] }, 62);
  assert.deepEqual([list.length, list[0].length, W.parseWave(list[1]).slot, W.parseWave(list[1]).name], [2, W.SIZE, 63, 'SA02']);
  await W.wavetables.send(b.g, { name: 'saw', frames: [one] }, 7);
  const t = await W.wavetables.read(b.g, 7); assert.equal(t.name, 'SAW'); assert.deepEqual(W.tableDumps(t, 7)[0], W.tableDumps({ name: 'saw', frames: [one] }, 7)[0]);
  assert.throws(() => W.tableDumps({ name: 'x', frames: [one, one] }, 63), /do not fit/);
  await assert.rejects(W.wavetables.read(b.g, 20), /No answer/);
  const bad = Uint8Array.from(list[0]); bad[99] ^= 1; assert.equal(W.parseWave(bad), null);
});

test('a kit in the shared model comes back whole', () => {
  const d = demoKit(), c = kitToCommon(d);
  assert.deepEqual(kitFromCommon(c).data, d);
});

test('dump by bank, library file', () => {
  assert.equal(def.fullDump.length, 8 + 128 + 128 + 24);
  assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 1 + 1 + 8 + 1);
  const items = def.libraryItems([F.dump('kit', 4, demoKit()), F.dump('pattern', 17, demoPattern()), W.waveDump(3, 'ABCD', W.waveWords(new Float32Array(1024)))]);
  assert.deepEqual(items.map((x) => [x.label, x.name, x.object]), [['Kit 005', 'DEMO KIT', 'multi'], ['Pattern B02', '', null], ['Waveform D04', 'ABCD', null]]);
});

test('pages: Steps and Song tracks draw and edit', async () => {
  installFakeDom();
  const { stepsPage, songPage, readStep, writeStep, trackLanes } = await import('../js/devices/defs/elektron-mnm-steps.js');
  let p = G.toModel(demoPattern(), 0);
  const cell = (what, s) => ({ what, s }), get = (part, what, s) => readStep(p, part, cell(what, s)), put = (part, what, s, v) => { p = writeStep(p, part, cell(what, s), v); p = G.toModel(G.toImage(p).data, 0); };
  assert.deepEqual([0, 1, 3].map((s) => get('T1', 'p2.1', s)), [40, -1, 70]);
  put('T1', 'p2.1', 1, 0); assert.equal(get('T1', 'p2.1', 1), 0); put('T1', 'p2.1', 1, -1); assert.equal(get('T1', 'p2.1', 1), -1);
  put('T2', 'trig', 7, 1); assert.deepEqual([get('T2', 'trig', 7), get('T2', 'amp', 7), get('T2', 'n0', 7)], [1, 1, -1]);
  put('T2', 'flt', 7, 0); put('T2', 'n0', 7, 48); put('T2', 'n1', 7, 55); assert.deepEqual(['amp', 'flt', 'lfo', 'n0', 'n1', 'n2'].map((k) => get('T2', k, 7)), [1, 0, 1, 48, 55, -1]);
  put('T2', 'n0', 7, -1); put('T2', 'n0', 7, -1); assert.deepEqual([get('T2', 'trig', 7), get('T2', 'flt', 7), get('T2', 'n0', 7)], [1, 0, -1], 'the trig stays without its notes');
  put('T2', 'trig', 7, 0); assert.equal(get('T2', 'amp', 7), 0);
  put('M3', 'n0', 2, 60); assert.equal(get('M3', 'trig', 2), 1); put('M3', 'n0', 2, -1); assert.equal(get('M3', 'trig', 2), 0);
  for (const k of ['off', 'slide', 'swing']) { const v = get('T3', k, 4) ? 0 : 1; put('T3', k, 4, v); assert.equal(get('T3', k, 4), v, k); }
  put('T3', 'lock', 5, 1); assert.equal(get('T3', 'lock', 5), 1);
  assert.ok(trackLanes(p, 'T1', demoKit()).length > 60); assert.ok(trackLanes(p, 'M1', demoKit()).every((l) => l.steps.length === 16));
  for (const page of [stepsPage, songPage]) {
    const b = bench(), root = document.createElement('div');
    const v = page(root, b.g, def); await new Promise((r) => setTimeout(r, 30));
    assert.ok(root.textContent.length > 20); v.destroy();
  }
});

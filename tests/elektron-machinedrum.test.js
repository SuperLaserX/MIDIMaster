// Elektron Machinedrum: dumps, kits and machines, patterns, songs, samples, and the editor against its demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, read, _test as T } from '../js/devices/defs/elektron-machinedrum.js';
import * as F from '../js/devices/defs/elektron-md-format.js';
import * as P from '../js/devices/defs/elektron-md-params.js';
import * as G from '../js/devices/defs/elektron-md-groove.js';
import * as SM from '../js/devices/defs/elektron-md-samples.js';
import { MACHINES } from '../js/devices/defs/elektron-md-data.js';
import { kitToCommon, kitFromCommon } from '../js/devices/defs/elektron-md-translate.js';
import { demoKit, demoPattern } from '../js/devices/defs/elektron-md-sim.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { installFakeDom } from './helpers/fakedom.js';

/** An editor connected to the demo unit. */
function bench() {
  const sim = def.simulate(), sent = [], names = [], g = {
    connected: true, loadedKeys: new Set(), slotNames: {}, entry: { model: 'Machinedrum' }, emit() {}, setBusy() {}, error: (e) => { throw e; }, setSlotName: (...a) => names.push(a),
    client: {
      send: async (b) => { sent.push(b); sim.handle(Uint8Array.from(b)); },
      request: async (b, { match }) => { const r = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x)).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; },
    },
  };
  const send = (m) => { if (m === null) return; for (const x of Array.isArray(m[0]) || ArrayBuffer.isView(m[0]) ? m : [m]) { sent.push(x); sim.handle(Uint8Array.from(x)); } };
  return { sim, g, sent, names, api: { g, ctx: g, send, confirm: async () => true, refresh() {}, setData() {} }, send };
}

test('dumps: every kind comes back as it went; damaged ones are refused', () => {
  const kinds = { kit: demoKit(), global: P.newGlobal(), pattern: demoPattern(), song: G.songBytes({ name: 'A', steps: [{ pattern: 3, repeats: 2 }] }) };
  for (const [k, d] of Object.entries(kinds)) {
    const m = F.ENCODE[k](5, d);
    assert.ok(m.slice(1, -1).every((v) => v < 0x80), k);
    assert.deepEqual(F.DECODE[k](m), Uint8Array.from(d), k);
    assert.ok(def.recognise(m)); assert.match(def.describe(m), /^Machinedrum/);
    const bad = Uint8Array.from(m); bad[30] ^= 1; assert.equal(F.DECODE[k](bad), null, k);
  }
  assert.deepEqual([F.ENCODE.kit(0, kinds.kit).length, F.ENCODE.global(0, kinds.global).length], [1233, 197]);
  assert.equal(F.DECODE.pattern(F.ENCODE.pattern(0, G.emptyPattern(64))).length, F.LONG);
});

test('identity: only the Machinedrum\'s own reply', () => {
  const own = [0xf0, 0x7e, 0, 6, 2, 0, 0x20, 0x3c, 2, 0, 8, 0, 0x31, 0x36, 0x33, 0x20, 0xf7];
  assert.ok(def.identity(own)); assert.equal(def.describeIdentity(own), 'Machinedrum SPS-1UW MKII (OS 1.63)');
  for (const other of [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x2b, 2, 0, 0, 0, 1, 0, 0, 0xf7], own.with(8, 3), own.with(7, 0x3b), own.with(10, 3), []]) { assert.equal(def.identity(other), false); assert.equal(def.describeIdentity(other), null); }
});

test('every setting shows and takes its whole range, for every machine', () => {
  for (const o of [T.kit, T.global]) {
    const d = o.init(), keys = new Set();
    assert.equal(d.length, o.size);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      const x = { ...p, ...(p.dynamic?.(d) ?? {}) }, vals = x.options ? x.options.map(([v]) => v) : [x.min, x.max];
      for (const v of [vals[0], vals.at(-1)]) { const y = Uint8Array.from(d); writeParam(y, p, v); assert.equal(readParam(y, p), v, p.key); assert.notEqual(formatParam(p, v, y), ''); }
    }
  }
  const d = P.newKit();
  for (const [id, name] of MACHINES) {
    P.setMachine(d, 0, id, 2);
    assert.equal(P.machineOf(d, 0), id); assert.ok(P.machineText(id).startsWith(name));
    for (let i = 0; i < 24; i++) { const v = P.paramView(id, i, 0, () => 1), n = d[F.KIT.params + i]; assert.equal(v.hidden, !P.paramName(id, i)); if (v.options) assert.ok(v.options.some(([x]) => x === n), `${name} ${v.label}`); }
  }
});

test('every byte of a kit is a setting, the name, or one the unit keeps for itself', () => {
  const seen = new Set(Array.from({ length: 16 }, (_, i) => i));
  for (const p of T.KIT_PARAMS) for (let i = 0; i < (p.size ?? 1); i++) seen.add(p.offset + i);
  const left = Array.from({ length: F.KIT.size }, (_, i) => i).filter((i) => !seen.has(i));
  assert.ok(left.every((i) => i >= F.KIT.lfo && i < F.KIT.fx && (i - F.KIT.lfo) % 36 >= 5), 'only the LFOs\' running state');
  const all = new Set(P.GLOBAL_PARAMS.flatMap((p) => (p.key === 'tempo' ? [p.offset, p.offset + 1] : [p.offset])));
  assert.equal(all.size, F.GLOBAL.size);
});

test('patterns: locks, slides, swing and accents survive the shared pattern editor', () => {
  const d = demoPattern(), p = G.toModel(d, 0);
  assert.deepEqual(G.toImage(p).data, d);
  assert.equal(p.events.filter((e) => e.ctl === 't8.1').length, 5);
  assert.ok(p.events.some((e) => e.vel === G.ACCENT));
  // a different accent on one track of a step: the accents become the tracks' own
  const own = { ...p, events: p.events.map((e) => (e.tick === 0 && e.note === P.NOTES[0] ? { ...e, vel: G.PLAIN } : e)) }, r = G.toImage(own);
  assert.equal(r.report.length, 1); assert.equal(G.isShared(r.data, 0), false);
  assert.deepEqual(G.toModel(r.data, 0).events.map((e) => [e.tick, e.note, e.vel]).filter((e) => e[1]), own.events.map((e) => [e.tick, e.note, e.vel]).filter((e) => e[1]));
  for (const v of Array.from({ length: 31 }, (_, i) => i + 50)) { G.putSwing(d, v); assert.equal(G.swingPct(d), v); }
  for (let v = 0; v < 16; v++) { G.putAccent(d, v); assert.equal(G.accentAmount(d), v); }
  const full = { ...p, events: Array.from({ length: 65 }, (_, i) => ({ part: 'D', tick: 0, ctl: `t${i % 16}.${i >> 4}`, value: 1 })) };
  assert.throws(() => G.toImage(full), /holds 64/);
});

test('songs: rows, loops, jumps and mutes', () => {
  const s = { name: 'SONG', steps: [{ pattern: 0, repeats: 64, start: 4, len: 12, bpm: 90, mutes: 3 }, { pattern: G.CMD, to: 1, loops: 5 }, { pattern: G.CMD, to: 3, loops: 0 }] }, d = G.songBytes(s), m = G.songModel(d);
  assert.deepEqual(m.steps.map((x, i) => G.rowText(x, i)), ['A01', 'LOOP to 1, 5 times', 'HALT']);
  assert.deepEqual([m.name, m.steps[0].repeats, m.steps[0].start, m.steps[0].len, m.steps[0].bpm, m.steps[0].mutes], ['SONG', 64, 4, 12, 90, 3]);
  assert.deepEqual(G.songBytes(m), d);
});

test('the demo unit: open, edit, store; controllers follow the base channel; another slot is not live', async () => {
  const b = bench(), kit = T.kit;
  const d = await kit.fetch(b.api), st = P.stateOf(b.g);
  assert.equal(P.nameOf(d), 'DEMO KIT'); assert.deepEqual([st.kit, st.shown, st.base], [0, 0, 0]);
  const vol = kit.params.find((p) => p.key === 't5.p17');
  assert.deepEqual(vol.send(50, b.g, d), [0xb1, 40 + 17, 50]);
  b.send(vol.send(50, b.g, d)); assert.equal(b.sim.state.work[vol.offset], 50);
  assert.deepEqual(kit.receive([0xb1, 57, 33], d, b.g)[vol.offset], 33); assert.equal(kit.receive([0xb7, 57, 33], d, b.g), null);
  const other = await kit.slots.fetch(b.api, 0, 9);
  assert.equal(kit.badge(b.g).text, 'Not live'); assert.equal(vol.send(1, b.g, other), null);
  P.putName(other, 'MINE'); b.send(kit.slots.store(0, 9, b.g, other));
  assert.equal(await kit.slots.stored(b.api, 0, 9, other), true); assert.equal(b.sim.state.cur.kit, 9); assert.equal(kit.badge(b.g).text, 'Live');
  await assert.rejects(read({ g: { client: { request: async () => ({ raw: Uint8Array.from([0xf0, 0, 0x20, 0x3c, 2, 0, 0x52, 0xf7]) }) } } }, 'kit', 0), /damaged/);
});

test('the demo unit: patterns and songs are written and read back', async () => {
  const b = bench();
  const p = await groove.patterns.read(b.api, 0, 0);
  assert.equal(p.parts[0].kit, '0'); assert.ok(groove.motion.controls(p).some((l) => /09-CH DEC/.test(l.label)), 'locks have the machine\'s names');
  p.events.push({ part: 'D', tick: 40 * G.STEP, note: P.NOTES[2], vel: 100, gate: 12 }); p.length = 48 * G.STEP;
  assert.deepEqual(await groove.patterns.write(b.api, 7, 15, p), []);
  assert.ok((await groove.patterns.read(b.api, 7, 15)).events.some((e) => e.tick === 40 * G.STEP));
  const s = await groove.songs.read(b.api, 0);
  s.steps[0].mutes = 5; await groove.songs.write(b.api, 0, s);
  assert.equal((await groove.songs.read(b.api, 0)).steps[0].mutes, 5);
  assert.deepEqual(b.sent.at(-1).slice(6, 8), [0x6c, 0], 'the song in use is loaded again');
});

test('global: a change goes to the slot in use, a key moves its track', async () => {
  const b = bench(), d = await T.global.fetch(b.api), p = P.GLOBAL_PARAMS.find((x) => x.key === 'key60');
  p.set(d, 0); assert.equal(d[F.GLOBAL.map + 36], 0xff);
  b.send(T.global.sendParam(p, 0, d, b.g));
  assert.deepEqual(b.sim.state.mem.global[0], d); assert.equal(P.stateOf(b.g).map[0], 60);
});

test('samples: sent into a slot of the demo unit; names, rates and loops', async () => {
  const sim = def.simulate(), inbox = [];
  const io = { send: (m) => inbox.push(...sim.handle(Uint8Array.from(m)).map((x) => Uint8Array.from(x))), sleep: async () => {}, wait: async (f) => { const i = inbox.findIndex(f); return i < 0 ? null : inbox.splice(i, 1)[0]; } };
  assert.equal(await SM.sampleSlots(io), 48);
  const fit = SM.fitSample([Float32Array.from({ length: 6000 }, (_, i) => Math.sin(i / 20))], 96000, { start: 1000, end: 5000 });
  assert.deepEqual([fit.rate, fit.words.length, fit.loop], [48000, 3000, { start: 500, end: 2500 }]);
  assert.equal(await SM.sendSample(io, { slot: 40, name: 'my_snare', ...fit }), 75);
  assert.deepEqual(sim.state.samples[40].words, Array.from(fit.words));
  assert.equal(SM.sampleName('my_snare'), 'MYSN'); assert.equal(SM.sampleName('a'), 'A   ');
  assert.equal(SM.rateOf(22676), 44100); assert.equal(SM.rateOf(20833), 48000);
  await assert.rejects(SM.sendSample({ ...io, send() {} }, { slot: 0, name: 'A', ...fit }), /did not answer/);
});

test('a kit in the shared model: back whole, and another drum kit by its instruments', () => {
  const d = demoKit(), c = kitToCommon(d);
  assert.deepEqual(kitFromCommon(c).data, d);
  const other = kitFromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 36, name: 'Kick', level: 1 }, { note: 38, name: 'Snare', level: 0.5 }, { note: 42, name: 'Closed Hi-Hat', level: 0.5, pan: 1 }] });
  assert.match(P.machineText(P.machineOf(other.data, 0)), /-BD$/); assert.match(P.machineText(P.machineOf(other.data, 1)), /-SD$/); assert.equal(other.data[F.KIT.params + 24 * 8 + 18], 127);
  assert.ok(other.report.approximated.length);
});

test('dump by bank, library file', () => {
  assert.equal(def.fullDump.length, 8 + 64 + 128 + 32);
  assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 1 + 1 + 8 + 1);
  const items = def.libraryItems([F.ENCODE.kit(4, demoKit()), F.ENCODE.pattern(17, demoPattern())]);
  assert.deepEqual(items.map((x) => [x.label, x.name, x.object]), [['Kit 05', 'DEMO KIT', 'kit'], ['Pattern B02', '', null]]);
});

test('pages: Steps, Song mutes and Samples draw and edit', async () => {
  installFakeDom();
  const { stepsPage, songPage, readStep, writeStep, trackLanes } = await import('../js/devices/defs/elektron-md-steps.js');
  let p = G.toModel(demoPattern(), 0);
  const kit = demoKit(), lanes = trackLanes(p, 8, kit), dec = lanes.find((l) => l.label === 'DEC');
  assert.deepEqual([0, 1, 2].map((s) => readStep(p, 8, dec.steps[s])), [40, -1, 60]);
  p = writeStep(p, 8, dec.steps[1], 0); assert.equal(readStep(p, 8, dec.steps[1]), 0); p = writeStep(p, 8, dec.steps[1], -1); assert.equal(readStep(p, 8, dec.steps[1]), -1);
  p = writeStep(p, 2, { what: 'trig', s: 7 }, 1); assert.equal(readStep(p, 2, { what: 'trig', s: 7 }), 1);
  p = writeStep(p, 2, { what: 'accent', s: 7 }, 1); assert.equal(readStep(p, 2, { what: 'accent', s: 7 }), 1);
  for (const page of [stepsPage, songPage, SM.samplesPage]) {
    const b = bench(), root = document.createElement('div');
    const v = page(root, b.g, def); await new Promise((r) => setTimeout(r, 20));
    assert.ok(root.textContent.length > 20); v.destroy();
  }
});

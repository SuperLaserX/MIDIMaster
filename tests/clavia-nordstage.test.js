// Nord Stage Classic and EX: controls, messages, reads through the simulator, files, translators. The units' own OSes
// are run in tests/clavia-nordstage-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import classic from '../js/devices/defs/clavia-nordstage.js';
import ex from '../js/devices/defs/clavia-nordstageex.js';
import * as D from '../js/devices/defs/clavia-nordstage-data.js';
import { UNUSED, PIANO_KIND } from '../js/devices/defs/clavia-nordstage-params.js';
import { TEMPO, WAVES } from '../js/devices/defs/clavia-nordstage-texts.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [P, S] = classic.objects;
const par = (o, k) => o.params.find((p) => p.key === k);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) || {}) });
function open(def = classic) {
  const sim = def.simulate(), ctx = { channel: 0, data: {}, deviceId: 0x7f }, sent = [];
  const api = {
    ctx, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { sent.push(m); sim.handle(Array.from(m)); } },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); },
  };
  return { sim, ctx, api, sent };
}

test('every field of a program and a sound has a control but the unused ones', () => {
  const seen = new Set(P.params.map((p) => `${p.scope}${p.id}${p.morph ?? ''}`));
  for (const s of ['P', 'A', 'B']) for (const f of D.FIELDS[s].list) {
    const skip = s === 'P' ? UNUSED.P.concat('1:2') : UNUSED.panel.concat('4:3'); // 1:2 is in Playing, 4:3 follows the piano category
    assert.equal(seen.has(s + f.id), !skip.includes(f.id), s + f.id);
    if (f.morph) for (const n of [0, 1, 2]) assert.ok(seen.has(s + f.id + n), `${s}${f.id} morph ${n}`);
  }
  assert.equal(D.FIELDS.B.end, D.SIZE * 8); assert.equal(D.FIELDS.S.end, D.SOUND_SIZE * 8);
  for (const o of [P, S]) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p0 of o.params) { const d = o.init(); if (o === P) D.write(d, 'P', '1:6', 2); const p = view(p0, d); for (const v of [paramRange(p).min, paramRange(p).max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); } }
    const groups = new Set(o.layout.map((l) => l.group)); for (const p of o.params) assert.ok(groups.has(p.group), p.group);
  }
});

test('shown values and what is hidden', () => {
  const d = P.init(), shown = (k) => { const p = view(par(P, k), d); return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
  assert.equal(shown('freqA'), '21kHz'); assert.equal(shown('organLevelA'), '0.0dB'); assert.equal(shown('rotorSpeed'), 'Slow'); assert.equal(shown('waveKindA'), 'Analog'); assert.equal(shown('waveA'), 'Saw');
  assert.equal(shown('b3I1A'), '1'); assert.equal(shown('b3II1A'), null); assert.equal(shown('vI1A'), null); assert.equal(shown('percOnIA'), 'Off'); assert.equal(shown('fVibratoA'), null);
  D.write(d, 'P', '3:0', 2); assert.equal(shown('b3I1A'), null); assert.equal(shown('fI1A'), 'On'); assert.equal(shown('fVibratoTypeB'), 'V1');
  assert.equal(shown('delayTempoA'), TEMPO[128]); D.write(d, 'A', '7:24', 64); assert.equal(shown('delayTempoA'), TEMPO[129]);
  assert.equal(shown('organZoneA'), 'All'); assert.equal(shown('splitLow'), null); D.write(d, 'P', '1:6', 1); D.write(d, 'A', '9:5', 4); assert.equal(shown('organZoneA'), 'Up'); assert.equal(shown('splitLow'), 'F3');
  assert.equal(shown('pickupA'), null); writeParam(d, par(P, 'pianoKindA'), 2); assert.equal(D.read(d, 'A', '4:3'), PIANO_KIND[2]); assert.equal(shown('pickupA'), 'CA: neck');
  writeParam(d, par(P, 'waveA'), 9); writeParam(d, par(P, 'waveKindA'), 0); assert.equal(shown('waveA'), WAVES[0][9]);
  writeParam(d, par(P, 'freqA'), 60); writeParam(d, par(P, 'mFreqWheelA'), 40); assert.match(shown('mFreqWheelA'), /^\+40: .*Hz$/);
});

test('messages: a controller where there is one, else the whole program', () => {
  const d = P.init(), ctx = { channel: 4, data: {}, deviceId: 0x7f }, set = (k, v, o = P, data = d) => { writeParam(data, par(o, k), v); return o.sendParam(par(o, k), v, data, ctx); };
  assert.deepEqual(set('freqA', 50), [[0xb4, 48, 50]]); assert.deepEqual(set('freqB', 50), [[0xb5, 48, 50]]); assert.deepEqual(set('reverbSize', 4), [[0xb4, 96, 103]]);
  assert.deepEqual(set('waveKindA', 0), [[0xb4, 43, 0], [0xb4, 44, 0]]); assert.deepEqual(set('b3I2A', 8), [[0xb4, 14, 114]]);
  D.write(d, 'P', '1:6', 1); assert.equal(set('organZoneA', 2)[0][1], 102); assert.ok(D.isProgram(set('organZoneA', 6))); assert.ok(D.isProgram(set('zones', 2))); assert.ok(D.isProgram(set('pianoKindB', 3)));
  assert.ok(D.isProgram(set('mOrganWheelA', -20))); assert.ok(D.isProgram(set('mFreqWheelB', 30)));
  assert.ok(D.isProgram(set('pianoMonoA', 1))); const e = ex.objects[0]; assert.deepEqual(e.sendParam(par(e, 'pianoMonoA'), 1, d, ctx), [[0xb4, 116, 64]]);
  const all = P.sendAll.build(d, ctx); assert.equal(all.length, 481); assert.ok(all.slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.fromSyx([all]), d); assert.deepEqual(P.receive(all, P.init(), ctx), d);
  assert.equal(D.read(P.receive([0xb5, 48, 9], d, ctx), 'B', '5:15'), 9); assert.equal(P.receive([0xb7, 48, 9], d, ctx), null); assert.equal(P.receive([0xb4, 7, 9], d, ctx), null);
  const s = S.init(); assert.deepEqual(set('resonance', 9, S, s), [[0xb4, 49, 9]]); const m = set('mTimbreTouch', 9, S, s); assert.ok(D.isSound(m)); assert.equal(m.length, 55); // no program read yet: alone
  const held = { ...ctx, loaded: new Set(['program']), data: { program: P.init() } }, q = S.sendParam(par(S, 'mTimbreTouch'), 9, s, held); assert.ok(D.isProgram(q)); assert.equal(D.getBits(D.decode(q), D.field('A', '5:11').morph[2]), 9); assert.equal(D.read(S.receive([0xb4, 49, 7], s, ctx), 'S', '5:16'), 7); assert.equal(S.receive([0xb4, 9, 7], s, ctx), null);
});

test('reading, storing and playing through the simulator; empty places', async () => {
  const u = open(), d = P.init(); D.write(d, 'A', '5:15', 77);
  u.api.send(P.slots.store(0, 9, u.ctx, D.withName(d, 'Mine 1'))); assert.equal(await P.slots.fetchName(u.api, 0, 9), 'Mine 1'); assert.equal(D.read(await P.slots.fetch(u.api, 0, 9), 'A', '5:15'), 77);
  assert.equal(await P.slots.fetchName(u.api, 0, 125), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 0, 125), /21:6 is empty/);
  u.api.send(P.slots.store(1, 1, u.ctx, D.withName(d, 'Mine Live'))); assert.equal(D.read(await P.slots.fetch(u.api, 1, 1), 'A', '5:15'), 77); // the unit keeps no name for a Live program
   assert.deepEqual(P.slots.recall(1, 1, u.ctx), [[0xc0, 127]]);
  const s = D.withName(S.init(), 'My Pad'); u.api.send(S.slots.store(1, 98, u.ctx, s)); assert.deepEqual(await S.slots.fetch(u.api, 1, 98), s); await assert.rejects(S.slots.fetch(u.api, 2, 98), /Synth 99 is empty/);
  await S.slots.play(u.api, 1, 98); assert.deepEqual(D.withName(D.soundOf(u.sim.state.edit, 'A'), 'My Pad'), s);
  assert.equal(P.slots.slotLabel(0, 0), '1:1'); assert.equal(P.slots.slotLabel(0, 125), '21:6'); assert.equal(P.slots.slotLabel(1, 0), 'Live 1');
  const dead = { ctx: u.ctx, request: async () => { throw new Error('No reply'); } }; await assert.rejects(P.slots.fetchName(dead, 0, 0), /No reply/);
});

test('files: items, what a send replaces, damaged and foreign dumps', () => {
  const u = open(), msgs = classic.fullDump.flatMap((st) => (u.sim.handle(st.bytes(u.ctx)) || []).filter(st.accept));
  assert.equal(msgs.length, 1 + 120 + 180); const items = classic.libraryItems(msgs); assert.equal(items.length, 301); assert.equal(items[1].label, 'Program 1:1'); assert.equal(items[121].label, 'Synth sound Bass 1');
  assert.match(classic.sendQuestion(msgs).text, /120 programs and 180 synth sounds/); assert.equal(classic.sendQuestion(msgs.slice(0, 1)), null);
  const bad = Array.from(msgs[1]); bad[40] ^= 1; assert.equal(classic.recognise(bad), false); assert.equal(classic.describe(msgs[8]), 'Nord Stage Classic program 2:2'); assert.equal(D.nameOf(D.withName(P.init(), 'Été_9!')), 'Ete-9');
});

test('translators: exact within the family, close through the shared model', () => {
  const u = open(ex);
  for (const n of [0, 1, 2, 3, 4, 5]) { u.api.send([0xc0, n]); const d = u.sim.state.edit, c = P.toCommon(d); assert.deepEqual(P.fromCommon(c, P.init()).data, d); assert.ok(P.category(d) !== 'none'); }
  const s = S.init(), w = (id, v) => D.write(s, 'S', id, v); w('5:10', 3); w('5:11', 40); w('5:15', 60); w('5:16', 50); w('5:17', 80); w('5:18', 1); w('5:21', 20); w('5:22', 70); w('5:23', 0); w('5:19', 2); w('5:20', 1); w('5:2', 2);
  const c = S.toCommon(D.withName(s, 'Pulse 1')); delete c.extra; const t = S.fromCommon(c, S.init()); assert.deepEqual(t.report.dropped, []);
  for (const id of ['5:2', '5:9', '5:10', '5:11', '5:15', '5:16', '5:17', '5:18', '5:19', '5:20', '5:21', '5:22', '5:23', '5:25']) assert.equal(D.read(t.data, 'S', id), D.read(s, 'S', id), id);
  WAVES.forEach((list, k) => list.forEach((name, n) => { w('5:9', k); w('5:10', n); const q = S.toCommon(s); delete q.extra; const back = S.fromCommon(q, S.init()).data; assert.equal(D.read(back, 'S', '5:9'), k, name); if (k !== 1 && ![4].includes(k === 2 ? n : -1)) assert.equal(D.read(back, 'S', '5:10'), n, name); }));
  const o = P.init(); [8, 0, 8, 3, 0, 0, 0, 0, 4].forEach((v, n) => D.write(o, 'A', `2:${37 + n}`, v)); D.write(o, 'P', '8:4', 1); const oc = P.toCommon(o); delete oc.extra; const ob = P.fromCommon(oc, P.init()).data;
  for (let n = 0; n < 9; n++) assert.equal(D.read(ob, 'A', `2:${37 + n}`), D.read(o, 'A', `2:${37 + n}`)); assert.equal(D.read(ob, 'P', '8:4'), 1);
  const pc = P.fromCommon({ model: 1, kind: 'patch', name: 'Rhodes', osc: [{ wave: 'rom:Rhodes Mk1' }], effects: { chorus: { type: 'chorus', level: 0.5, rate: 0.3 } } }, P.init()).data; assert.equal(D.read(pc, 'A', '9:10'), 1); assert.equal(D.read(pc, 'A', '7:6'), 4); assert.equal(D.read(pc, 'A', '7:7'), 1); assert.equal(P.category(pc), 'el-piano');
});

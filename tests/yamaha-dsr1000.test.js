// Yamaha DSR-1000 (js/devices/defs/yamaha-dsr1000*.js): settings, messages, the editor's copy of the memory, patterns, sequencer, translator.
// tests/yamaha-dsr1000-emu.test.js checks the same against the unit's own program.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { dumpSteps, patternWord } from '../js/devices/defs/yamaha-dsr1000.js';
import * as M from '../js/devices/defs/yamaha-dsr1000-format.js';
import * as V from '../js/devices/defs/yamaha-dsr1000-voice.js';
import * as S from '../js/devices/defs/yamaha-dsr1000-memory.js';
import * as Q from '../js/devices/defs/yamaha-dsr1000-sequence.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const [voice, pattern, sequence, panel] = def.objects, same = M.same;
const bytes = (d) => Uint8Array.from(d);
function open(sim = def.simulate()) {
  const on = new Set(), sent = [], said = [];
  const g = { ctx: { channel: 0 }, objectData: {}, loadedKeys: new Set(['pattern']), leaveGuards: new Map(), emit() {}, setObjectData(k, d) { g.objectData[k] = bytes(d); }, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
  g.ctx.loaded = g.loadedKeys;
  const send = (list) => { for (const m of list ?? []) { assert.equal(M.refuse(m), null); sent.push(bytes(m)); sim.handle(bytes(m)); } };
  return { g, sim, sent, said, send, api: { g, get ctx() { return g.ctx; }, get data() { return g.objectData.voice ?? voice.init(); }, send, toast: (t) => said.push(t), confirm: async () => true, refresh() {} } };
}
const valuesOf = (p) => { if (p.options) return p.options.map(([v]) => v); const { min, max } = paramRange(p); return Array.from({ length: max - min + 1 }, (_, i) => min + i); };

test('DSR-1000: every setting of every page keeps its value, and each message brings the page back', () => {
  for (const o of [voice, pattern, panel]) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      if (p.hidden || p.readOnly) continue;
      for (const v of valuesOf(p)) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); }
    }
    const d = o.init(); assert.equal(d.length, o.size); assert.deepEqual([...o.fromSyx([o.toSyx(d)])], [...d], o.key);
  }
});

test('DSR-1000 messages: known, named, split into library entries; damaged ones are refused', () => {
  const sim = def.simulate(), all = sim.panel('all')[0], voices = sim.panel('voices')[0], reg = sim.panel('panel')[0];
  assert.deepEqual([all.length, voices.length, reg.length], [30263, 6846, 36]);
  assert.equal(def.describe(all), 'DSR-1000 40 voices, 16 patterns, sequencer');
  for (const m of [all, voices, reg]) { assert.ok(def.recognise(m)); assert.ok(def.isOwn(m)); assert.equal(M.refuse(m), null); }
  const items = def.libraryItems([all, reg]); assert.equal(items.length, 58);
  for (const x of items) { assert.ok(x.object && x.data); assert.ok(def.recognise(x.msgs[0])); assert.deepEqual(def.objects.find((o) => o.key === x.object).fromSyx(x.msgs), x.data); }
  assert.match(def.sendQuestion([all]), /user voices \(40 of them, 00 to 39\) and user patterns \(16 of them, B1 to B16\) and the sequencer/);
  assert.equal(def.sendQuestion([reg]), null);
  const wrong = all.slice(); wrong[200] ^= 1;
  for (const bad of [all.slice(0, -2), wrong, [...all.slice(0, 9000), 0xf7], [0xff]]) assert.ok(M.refuse(bad));
  for (const bad of [all.slice(0, -2), wrong]) assert.ok(!def.recognise(bad));
  assert.ok(!def.recognise([0xf0, 0x43, 0x73, 0x01, 0x06, 0xf7])); // another Yamaha keyboard
});
test('DSR-1000: nothing damaged goes out', async () => {
  const m = M.message('voice', 3, voice.init()); assert.equal(await def.beforeWrite({}, [m]), true);
  await assert.rejects(def.beforeWrite({}, [m, m.slice(0, 90)]), /damaged/); await assert.rejects(def.beforeWrite({}, [[0xff]]), /not sent/);
});

test('DSR-1000 voices: Edit reads the memory once, Store and Send write one voice', async () => {
  const x = open(), want = x.sim.state.voice[7].slice();
  assert.deepEqual(await voice.slots.fetch(x.api, 'u', 7), want); assert.ok(x.said[0].includes(dumpSteps('voices')));
  x.g.transport.sim = null; await voice.slots.fetch(x.api, 'u', 9);
  const d = voice.init(), m = voice.slots.store('u', 7, x.g.ctx, d); x.send([m]);
  assert.deepEqual([...x.sim.state.voice[7]], [...V.tidyVoice(d)]); assert.equal(voice.slots.names('u', x.g.ctx)[7], V.voiceWord(d));
  assert.match(voice.slots.storeQuestion('u', 7, x.g.ctx), /user voice 07\?/);
  assert.deepEqual(voice.slots.recall('u', 7, { channel: 2 }), [0xc2, 7]); assert.deepEqual(voice.slots.recall('p', 0, {}), [0xc0, 40]);
  assert.ok(!voice.slots.writable('p')); assert.ok(!voice.slots.readable('p')); await assert.rejects(voice.slots.fetch(x.api, 'p', 0), /does not send its presets/);
});
test('DSR-1000: Hear edits plays through user voice 39 and puts it back', async () => {
  const x = open(), before = x.sim.state.voice[39].slice(), start = voice.actions.find((a) => a.label === 'Hear edits'), stop = voice.actions.find((a) => a.label === 'Stop hearing edits');
  x.g.objectData.voice = voice.init(); assert.equal(voice.sendParam(null, 0, voice.init(), x.g.ctx), null);
  await start.run(x.api); assert.ok(x.g.leaveGuards.has('dsr1000-voice'));
  const d = V.setPanel(voice.init(), 'bril', 7); x.send(voice.sendParam(null, 0, d, x.g.ctx));
  assert.deepEqual([...x.sim.state.voice[39]], [...V.tidyVoice(d)]); assert.deepEqual([...x.sim.state.upper], [...V.tidyVoice(d)]);
  await stop.run(x.api); assert.deepEqual(x.sim.state.voice[39], before); assert.ok(!x.g.leaveGuards.size);
});
test('DSR-1000: an incomplete dump changes nothing', async () => {
  const x = open(); x.sim.panel = () => [def.simulate().panel('voices')[0].slice(0, 5000)].map((m) => bytes([...m, 0xf7]));
  await assert.rejects(voice.slots.fetch(x.api, 'u', 0), /incomplete/); assert.equal(S.stateOf(x.g).voice.size, 0);
});

test('DSR-1000 patterns: the grid keeps every event, settings and grid share one memory', async () => {
  const x = open(), P = def.groove.patterns;
  for (let i = 0; i < 16; i++) {
    const before = M.tidyPattern(x.sim.state.pattern[i]), p = await P.read(x.api, 'u', i), { bytes: b, lines } = S.fromGroove(p);
    assert.deepEqual([...b], [...before], `B${i + 1}`); assert.deepEqual(lines ?? [], []);
  }
  await pattern.slots.fetch(x.api, 'u', 4); const p = await P.read(x.api, 'u', 0); await P.write(x.api, 'u', 4, p);
  assert.ok(same(x.g.objectData.pattern, x.sim.state.pattern[4])); assert.equal(patternWord(x.g.objectData.pattern), patternWord(x.sim.state.pattern[0]));
  assert.deepEqual(def.groove.transport.start(), [[0xfa]]); assert.deepEqual(def.groove.transport.stop(), [[0xfc]]);
});

test('DSR-1000 sequencer: events there and back, a change is one step, a full track is refused', () => {
  const d = def.simulate().state.sequence[0], s = M.readSequence(d);
  assert.deepEqual(M.buildSequence(s), d); assert.equal(Q.sequenceWord(d), '16 beats, 4 rhythm and 5 chord events'); assert.equal(Q.eventText('chord', s.chord.events[2]), 'Chord Am'); assert.equal(Q.eventText('rhythm', s.rhythm.events[1]), 'Tempo 120 BPM');
  for (const [track, rows] of Object.entries(Q.KINDS)) for (const [kind, , choices] of rows) for (const [value] of choices ?? [[undefined]]) {
    const e = Q.changeEvent(track, { at: 168 }, { kind, ...(choices ? { value } : {}) }), b = Q.withTrack(M.initSequence(), track, { events: [e], end: 192 }), [r] = M.readSequence(b)[track].events;
    assert.deepEqual([r.kind, r.value, r.at], [kind, value, 168], `${track} ${kind} ${value}`); assert.ok(same(M.tidySequence(b), b));
  }
  assert.throws(() => Q.withTrack(d, 'rhythm', { events: Array.from({ length: 900 }, (_, i) => ({ at: 96 * i, kind: 'rhythm', value: 1 })), end: 96 * 901 }), /full/);
  // a track the unit would read past the end of: cut short, or without the BFh that ends its first settings
  const cut = d.slice(); cut[1] -= 1; assert.equal(M.tidySequence(cut), null);
  const open1 = M.initSequence(); open1.set([0, 4, 0, 0, 0x10, 0, 3, 0, 0xbe]); assert.equal(M.tidySequence(open1), null); assert.match(M.refuse(M.message('sequence', 0, open1)), /damaged/);
  assert.match(sequence.sendAll.question(), /replaces everything/);
});

test('DSR-1000 translator: a voice comes back exactly, a plain FM voice arrives, other pages keep theirs', () => {
  const sim = def.simulate();
  for (const d of [voice.init(), ...sim.state.voice]) assert.deepEqual([...voice.fromCommon(voice.toCommon(d), voice.init()).data], [...V.tidyVoice(d)]);
  const c = structuredClone(voice.toCommon(sim.state.voice[5])); delete c.extra.dsr1000;
  const out = voice.fromCommon(c, voice.init()).data; assert.equal(out.length, 81); assert.deepEqual([...V.tidyVoice(out)], [...out]); assert.equal(out[0] & 7, sim.state.voice[5][0] & 7);
  for (const o of [pattern, sequence, panel]) { const d = o.key === 'panel' ? sim.state.panel : sim.state[o.key][0]; assert.deepEqual([...o.fromCommon(o.toCommon(d), o.init()).data], [...d]); assert.equal(o.fromCommon({}, o.init()).data.length, o.size); }
});

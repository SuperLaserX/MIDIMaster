// Groove Synthesis 3rd Wave and 8M: messages, settings, the demo unit, library, wavetables, samples, translator, program files.
// Everything here checks the editor against the maker's MIDI specification as the simulator has it; no unit has been connected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def24 from '../js/devices/defs/groove-3rdwave.js';
import def8 from '../js/devices/defs/groove-3rdwave-8m.js';
import { sameProgram } from '../js/devices/defs/groove-3rdwave-def.js';
import * as X from '../js/devices/defs/groove-3rdwave-codec.js';
import * as P from '../js/devices/defs/groove-3rdwave-params.js';
import * as T from '../js/devices/defs/groove-3rdwave-translate.js';
import { programOf, waveOf } from '../js/devices/defs/groove-3rdwave-pro.js';
import { demoProgram } from '../js/devices/defs/groove-3rdwave-sim.js';
import { readSlot, sendSlot, sendSettings, spread, noteIn, sampleOf, patternMidi } from '../js/devices/defs/groove-3rdwave-pages.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { fitTable, wavetableHook } from '../js/core/wavetable/hook.js';
import { sineTable } from '../js/core/wavetable/table.js';
import { smfNotes } from '../js/core/midi/smf.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';

const obj = (def, k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = '') => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const param = (o, label, group) => o.params.find((p) => p.label === label && (!group || p.group === group));
const E24 = { id: 'groove-synthesis-3rd-wave', maker: 'Groove Synthesis', model: '3rd Wave' }, E8 = { id: 'groove-synthesis-3rd-wave-8m', maker: 'Groove Synthesis', model: '3rd Wave 8M' };

function demo(def, link = null) {
  const sim = def.simulate();
  const sent = [], midi = [], redrawn = [];
  P.known.counts = null;
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); };
  const slotNames = {};
  const ctx = { channel: 0, data: {}, loaded: new Set(), names: slotNames };
  const g = {
    ctx, link, objectData: ctx.data, loadedKeys: ctx.loaded, slotNames, emit: (e, k) => redrawn.push(k), transport: { on: (_e, f) => midi.push(f) }, setBusy: () => {},
    setSlotName: (key, b, i, name) => { (slotNames[key] ??= new Map()).set(`${b}:${i}`, name); },
    client: {
      request: async (bytes, o) => {
        const replies = send(bytes);
        if (o.collect) { const got = replies.filter((r) => o.collect({ raw: r }, r)); if (!o.complete(got)) throw new Error('timeout'); return { messages: got }; }
        const r = replies.find((x) => o.match(null, x)); if (!r) throw new Error('timeout'); return { raw: r };
      },
      send: async (bytes) => { send(bytes); },
    },
  };
  const api = { g, ctx, send: (o) => list(o).forEach(send), setData: (d) => { api.data = d; ctx.data.program = d; }, toast: () => {} };
  return { sim: sim.state, sent, midi, redrawn, g, api, send: (o) => list(o).forEach(send) };
}

test('every number of the specification has a setting, with a text for every value', () => {
  for (const def of [def24, def8]) {
    const have = new Set(def.objects.flatMap((o) => o.params.map((p) => p.nrpn)));
    const events = new Set([...X.EVENT, X.INTERNAL]);
    for (let n = 1; n <= X.LAST; n++) assert.ok(have.has(n) || events.has(n), `NRPN ${n}`);
    for (const o of def.objects) {
      const d = o.init();
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      const labels = new Map();
      for (const p of o.params) {
        const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
        const v0 = readParam(d, p);
        assert.ok(q.options ? q.options.some(([v]) => v === v0) : v0 >= q.min && v0 <= q.max, `${p.key} ${p.label} starts at ${v0}`);
        if (p.hidden) continue;
        assert.ok(p.group && p.section, p.key);
        for (const v of q.options ? q.options.map((x) => x[0]) : [q.min, q.min + 1, q.max - 1, q.max]) {
          const t = formatParam(q, v);
          assert.ok(t !== '' && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`);
          writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${p.label}`);
        }
        writeParam(d, p, v0);
        const k = `${p.section}/${p.group}/${p.label}`;
        assert.ok(!labels.has(k), k); labels.set(k, 1);
      }
    }
    const groups = new Set(obj(def, 'program').layout.map((x) => x.group));
    for (const p of obj(def, 'program').params) assert.ok(p.hidden || groups.has(p.group), p.group);
    assert.ok(P.SECTIONS.length <= 12);
  }
  assert.equal(P.DESTINATIONS.length, 127); assert.equal(P.SOURCES.length, 30);
  assert.equal(P.DESTINATIONS[26], 'LPF cutoff'); assert.equal(P.DESTINATIONS[69], 'Wave env osc 1 time 1'); assert.equal(P.DESTINATIONS[118], 'Mod 1 amount');
});

test('the settings shown are those of the chosen part, and only those of the chosen effect and wave kind', () => {
  const S = obj(def24, 'program'), d = X.initProgram();
  const cutoff = param(S, 'Cutoff', 'Low-pass filter'), part = param(S, 'Part', 'Part shown');
  writeParam(d, part, 2); writeParam(d, cutoff, 33);
  assert.equal(X.get(d, 283, 2), 33); assert.equal(X.get(d, 283, 0), 127);
  const fx = S.params.filter((p) => p.group === 'Effect 2');
  const shown = (dd) => fx.map((p) => ({ ...p, ...(p.dynamic?.(dd, {}) ?? {}) })).filter((p) => !p.hidden).map((p) => p.label);
  writeParam(d, param(S, 'Type', 'Effect 2'), P.FX2.indexOf('tape'));
  assert.deepEqual(shown(d), ['On/Off', 'Type', 'Sync', 'Delay Time', 'Feedback', 'Cutoff', 'Record Level', 'Head Alignment', 'Tape Hiss', 'Mix']);
  writeParam(d, param(S, 'Sync', 'Effect 2'), 1);
  assert.deepEqual(shown(d).slice(2, 5), ['Sync', 'Delay Time (synced)', 'Feedback']);
  writeParam(d, param(S, 'Type', 'Effect 2'), 0); assert.deepEqual(shown(d), ['On/Off', 'Type', 'Mix']);
  const pw = param(S, 'PW', 'Oscillator 1'), offset = param(S, 'Offset', 'Oscillator 1');
  assert.equal(pw.dynamic(d).hidden, false); assert.equal(offset.dynamic(d).hidden, true);
  writeParam(d, param(S, 'Wavetable', 'Oscillator 1'), P.waveValue(X.U, 5));
  assert.equal(pw.dynamic(d).hidden, true); assert.equal(offset.dynamic(d).hidden, false);
  const names = { wave: new Map([['1:5', 'Slow vowel']]) };
  assert.ok(P.waveOptions({ names }).some(([v, t]) => v === P.waveValue(X.U, 5) && t === 'U05 Slow vowel'));
  assert.equal(formatParam(param(S, 'Pan', 'Part 1'), 0), 'center');
  // an 8M shows its own two parts of a program made on 24 voices
  const e = X.initProgram(); X.put(e, 61, 15); assert.equal(readParam(e, param(obj(def8, 'program'), 'Split 1 Parts')), 3); assert.equal(X.get(e, 61), 15);
});

test('messages: the list of settings, packed data, controllers', () => {
  const M = X.messages(1);
  same(M.programReq(4, 99), [0xf0, 0, 2, 0x4a, 1, 5, 4, 99, 0xf7]);
  same(X.messages(2).globalReq(), [0xf0, 0, 2, 0x4a, 2, 0x2e, 0xf7]);
  same(X.cc(3, 283, 200).flat(), [0xb3, 99, 2, 0xb3, 98, 27, 0xb3, 6, 1, 0xb3, 38, 72]);
  const bytes = Uint8Array.from({ length: 262144 }, (_, i) => (i * 37) & 255);
  assert.equal(X.pack(bytes).length, 299594); assert.equal(X.pack(bytes.subarray(0, 32768)).length, 37450); same(X.unpack(X.pack(bytes.subarray(0, 1000))), bytes.subarray(0, 1000));
  // the specification's packet: the top bit of the first byte is bit 0 of the head
  same(X.pack([0x80, 1, 2, 3, 4, 5, 0x86]), [0x41, 0, 1, 2, 3, 4, 5, 6]);
  const d = X.initProgram(); X.setName(d, 'Test'); X.put(d, 283, 12, 3);
  const m = X.parse(M.program(1, 2, d));
  assert.deepEqual([m.bank, m.n, X.nameOf(m.body), X.get(m.body, 283, 3), X.get(m.body, 283, 0)], [1, 2, 'Test', 12, 127]);
  same(m.body, d);
  // an older list: settings missing, one pair for several parts, offsets in the number
  const old = X.complete(Uint8Array.from([0, 0, 0, 15, 2, 27, 0, 50, 0, 1, 0, 65, 0, 0, 0, 2, 2, 27, 0, 51]));
  assert.deepEqual([0, 1, 2, 3].map((p) => X.get(old, 283, p)), [50, 51, 50, 50]); assert.equal(X.get(old, 1), 65);
  const off = X.complete(Uint8Array.from([0, 1, 0, 65, ...[1283, 77].flatMap((x) => [x >> 7, x & 127])])); assert.equal(X.get(off, 283, 1), 77);
  X.put(old, 283, 9, 1); assert.deepEqual([X.get(old, 283, 0), X.get(old, 283, 1)], [50, 9]);
});

test('live edits: the part first, or in the number when the unit is set so', async () => {
  const { api, sim, send, sent } = demo(def24);
  const S = obj(def24, 'program'), G = obj(def24, 'global');
  const d = await S.fetch(api); api.setData(d);
  const edit = (o, p, v, dd) => { writeParam(dd, p, v); send(o.sendParam(p, readParam(dd, p), dd, api.ctx)); };
  edit(S, param(S, 'Part', 'Part shown'), 1, d); edit(S, param(S, 'Cutoff', 'Low-pass filter'), 41, d);
  assert.equal(X.get(sim.edit, 283, 1), 41); assert.notEqual(X.get(sim.edit, 283, 0), 41);
  edit(S, param(S, 'Pan', 'Part 1'), -20, d); assert.equal(X.get(sim.edit, 352, 0), 44); assert.notEqual(X.get(sim.edit, 352, 1), 44);
  edit(S, param(S, 'BPM', 'Sequencer'), 1435, d); assert.equal(X.get(sim.edit, 468), 1435);
  edit(S, param(S, 'Section 3 Times'), 5, d); edit(S, param(S, 'Section 3 Pattern'), 7, d); assert.equal(X.get(sim.edit, 373), (5 << 8) | 7);
  const gl = await G.fetch(api); api.ctx.data.global = gl;
  edit(G, param(G, 'MIDI Include Part In NRPN'), 1, gl); assert.equal(X.get(sim.global, 462), 1);
  sent.length = 0;
  edit(S, param(S, 'Cutoff', 'Low-pass filter'), 42, d);
  assert.equal(sent.length, 4); same(sent[0], [0xb0, 99, 1283 >> 7]); assert.equal(X.get(sim.edit, 283, 1), 42);
  S.nameField.set(d, 'New name'); send(S.nameField.send(d, api.ctx)); assert.equal(X.nameOf(sim.edit), 'New name');
  assert.ok(sameProgram(sim.edit, d));
});

test('the panel is followed, with either way of naming the part', async () => {
  const { api, midi, redrawn } = demo(def24);
  const S = obj(def24, 'program');
  const d = await S.fetch(api); api.setData(d); api.ctx.loaded.add('program');
  const turn = (n, v) => X.cc(0, n, v).forEach((m) => midi.forEach((f) => f(m)));
  turn(0, 4); turn(283, 17); assert.equal(X.get(d, 283, 2), 17);
  turn(3283, 18); assert.equal(X.get(d, 283, 3), 18); assert.equal(X.get(d, 283, 2), 17);
  await new Promise((r) => setTimeout(r, 250)); assert.deepEqual(redrawn, ['program']);
});

test('programs: names, open, store and read back; both models', async () => {
  for (const def of [def24, def8]) {
    const { api, sim, send, sent } = demo(def);
    const L = obj(def, 'program').slots;
    assert.equal(await L.fetchName(api, 1, 3), X.nameOf(demoProgram(1, 3)));
    const d = await L.fetch(api, 2, 5);
    assert.deepEqual([sim.bank, sim.n], [2, 5]); assert.ok(!sent.some((m) => X.idOf(m) === X.C.edit), 'opened by program change alone');
    X.setName(d, 'Mine'); send(L.store(4, 99, api.ctx, d)); assert.equal(await L.stored(api, 4, 99, d), true); assert.equal(X.nameOf(sim.get(4, 99)), 'Mine');
    X.put(d, 283, 3); assert.equal(await L.stored(api, 4, 99, d), false);
    // on another channel the program change goes nowhere: the program is sent instead
    sim.edit = X.initProgram(); const handle = api.send; api.send = () => {};
    const e = await L.fetch(api, 0, 6); api.send = handle; assert.ok(sameProgram(sim.edit, e));
    assert.equal(L.slotLabel(0, 0), 'B1-P001');
  }
});

test('a 24-voice program with sequences keeps every byte; its notes can be read', () => {
  const d = demoProgram(0, 0);
  const n = X.notes(d);
  assert.deepEqual(n.map((x) => [x.note, x.velocity, x.at, x.length, x.sequence, x.part]), [[60, 100, 0, 256, 0, 1], [64, 100, 512, 256, 0, 1], [67, 100, 1024, 256, 0, 1], [72, 100, 1536, 256, 0, 1]]);
  same(X.complete(d), d);
  const heard = smfNotes(patternMidi(n, 'x', 120, 1)).filter((e) => e.on);
  assert.deepEqual(heard.map((e) => [e.note, e.time]), [[60, 0], [64, 0.5], [67, 1], [72, 1.5]]);
  // high byte first reads the same
  const swapped = Uint8Array.from(d); const at = []; X.walk(d, (num, _v, _p, o) => { if (num === 354) at.push(o); });
  const v = (o, i) => (d[o + 4 * i + 2] << 7) | d[o + 4 * i + 3];
  const set = (o, i, x) => { swapped[o + 4 * i + 2] = x >> 7; swapped[o + 4 * i + 3] = x & 127; };
  for (const o of at) for (const [a, b] of [[0, 3], [1, 2], [2, 1], [3, 0], [4, 5], [5, 4], [6, 7], [7, 6]]) set(o, a, v(o, b));
  assert.deepEqual(X.notes(swapped), n);
});

test('wavetables: names, a table read, one to the next free slot, never past it', async () => {
  const x = demo(def24), hook = wavetableHook(def24);
  await def24.connectTasks[0].run(x.api);
  assert.equal(x.g.slotNames.wave.get('0:0'), 'Bright sweep'); assert.deepEqual([P.countOf(X.P), P.countOf(X.U), P.countOf(X.S)], [34, 24, 3]);
  const slots = def24.wavetables.slots();
  assert.equal(slots.filter((s) => s.id.startsWith('1:')).length, 25); assert.equal(slots.find((s) => s.id === '1:24').label, 'U24 (new)');
  const t = await def24.wavetables.read(x.g, { id: '1:3' }); assert.deepEqual([t.frames.length, t.frames[0].length], [64, 1024]);
  const p = await def24.wavetables.read(x.g, { id: '0:3' }); assert.equal(p.frames[0].length, 1024);
  const { table } = fitTable(sineTable(256, 'Sine'), hook);
  await def24.wavetables.send(x.g, { ...table, name: 'Mine' }, { id: '1:24' });
  assert.equal(x.sim.tables.get('1:24')[5].length, 1024); assert.equal(P.countOf(X.U), 25); assert.equal(x.g.slotNames.wave.get('1:24'), 'Mine');
  assert.ok(Math.abs(x.sim.tables.get('1:24')[0][256] - table.frames[0][256]) < 1e-6);
  await def24.wavetables.send(x.g, { ...table, name: 'P' }, { id: '0:0' }); assert.equal(x.sim.tables.get('0:0')[0].length, 128);
  // either byte order is told from the numbers
  const f = Array.from({ length: 64 }, () => Float32Array.from({ length: 128 }, (_, i) => Math.sin(i)));
  for (const little of [true, false]) { const r = X.framesFrom(X.framesTo(f, little), X.P); assert.equal(r.little, little); assert.ok(Math.abs(r.frames[3][5] - Math.sin(5)) < 1e-6); }
});

test('multisamples: settings and audio read, sent in note order, settings changed', async () => {
  const x = demo(def24), M = X.messages(1);
  const ask = async (g, bytes, ok) => X.parse((await g.client.request(bytes, { match: (_m, raw) => { const m = X.parse(raw); return !!m && ok(m); } })).raw);
  const tools = { M, ask, rate: () => 0 };
  const r = await readSlot(x.g, M.paramsReq(0), X.C.params, X.C.sampleParams, 100);
  assert.deepEqual(r.samples.map((s) => [s.name, s.root, s.low, s.high, s.loop]), [['Low', 48, 0, 59, 1], ['High', 72, 60, 127, 1]]);
  const a = await readSlot(x.g, M.waveReq(X.S, 0), X.C.wave, X.C.sample, 100);
  assert.equal(a.samples[0].data.length, 4411); assert.equal(a.samples[0].rate, 44100);
  const wav = { sampleRate: 48000, channels: [Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 9))], loop: { start: 100, end: 900 } };
  const zones = spread([48, 60]);
  assert.deepEqual(zones, [{ root: 48, low: 0, high: 54 }, { root: 60, low: 55, high: 127 }]);
  const made = [sampleOf(wav, 'hi', zones[1]), sampleOf(wav, 'lo', zones[0])];
  await sendSlot(tools, x.g, 3, 'Two', made);
  assert.deepEqual(x.sim.slots.get(3).map((s) => [s.name, s.root, s.loopStart, s.loopEnd, s.data.length]), [['lo', 48, 100, 900, 1000], ['hi', 60, 100, 900, 1000]]);
  await sendSettings(tools, x.g, 3, x.sim.slots.get(3).map((s) => ({ ...s, volume: 0.5 }))); assert.equal(x.sim.slots.get(3)[1].volume, 0.5); assert.equal(x.sim.slots.get(3)[1].data.length, 1000);
  assert.deepEqual(['Choir C4', 'x_60', 'Pad F#3', 'Bb1', 'Drum'].map(noteIn), [60, 60, 54, 34, null]);
  // high byte first
  const b = X.parse(M.sampleParams(made[0], false)).sample; assert.deepEqual([b.little, b.end, b.volume], [false, 999, 1]);
});

test('complete dump and library: every step answered, items, each store waits for its answer', () => {
  const x = demo(def8);
  P.known.counts = { ...x.sim.counts };
  const steps = fullDumpSteps(def8);
  assert.equal(steps.length, 1 + 500 + 34 + 24 + 3);
  assert.ok(steps.every((s) => s.entry)); assert.deepEqual([...new Set(steps.filter((s) => !s.optional).map((s) => s.entry))], ['Global settings', ...[1, 2, 3, 4, 5].map((b) => `Programs bank ${b}`)]);
  const sim = def8.simulate();
  const some = [steps[0], steps[1], steps[500], steps[501], steps.at(-1)];
  const msgs = some.flatMap((s) => { const r = sim.handle(s.bytes()).map((m) => Uint8Array.from(m)); assert.ok(r.every((m) => s.accept(m)), s.label); assert.ok(typeof s.expect === 'function' ? s.expect(r) : r.length === 1, s.label); return r; });
  const items = def8.libraryItems(msgs);
  assert.deepEqual(items.map((i) => i.label), ['Global settings', 'Program B1-P001', 'Program B5-P100', 'Wavetable P00', 'Multisample S02']);
  assert.equal(items.at(-1).msgs.length, 3);
  for (const m of msgs) assert.ok(def8.recognise(m) && def8.describe(m).startsWith('3rd Wave 8M'));
  for (const m of msgs.slice(1)) { const w = def8.awaitOnSend(m); assert.ok(w); assert.ok((sim.handle(m) || []).some((r) => w.answer(Uint8Array.from(r))), def8.describe(m)); }
  // the settings of the connection stay as they are
  const back = def8.rewriteOnSend(msgs[0], { channel: 0 }); assert.equal(back.length, 4 * (X.GLOBAL_NUMBERS.length - 5)); assert.equal(back[0][0], 0xb0);
  // a program of the other model gets this one's number
  assert.equal(def8.rewriteOnSend(X.messages(1).program(0, 0, X.initProgram()))[0][4], 2);
  assert.ok(def8.neverSend(X.messages(2).of(X.C.clearSamples))); assert.ok(def8.neverSend(X.messages(2).of(X.C.deleteSlot, 3))); assert.equal(def8.neverSend(msgs[1]), null);
});

test('Head Library: a program keeps its sequences, goes whole to the other model, and through the shared model', () => {
  const S = obj(def24, 'program'), S8 = obj(def8, 'program');
  const d = demoProgram(0, 1);
  const patch = patchFromObject(E24, def24, S, d);
  same(objectFromPatch(E24, def24, S, patch).data, d);
  const r = objectFromPatch(E8, def8, S8, patch); assert.equal(r.mode, 'translate'); assert.ok(sameProgram(r.data, d));
  const c = T.programToCommon(d); delete c.extra;
  const back = T.programToCommon(T.programFromCommon(c).data);
  for (const k of ['cutoff', 'resonance', 'type', 'slope']) assert.equal(back.filter[k], c.filter[k], k);
  assert.deepEqual(back.amp.env, c.amp.env); assert.deepEqual(back.voice, c.voice);
  const other = T.programFromCommon({ model: 1, osc: [{ wave: 'square', coarse: 12, fine: -7, level: 1, sync: true }, { wave: 'supersaw', level: 0.5 }], filter: { type: 'hpf', slope: 12, cutoff: 0.4, lfo1: 0.3 }, pitch: { lfo1: 0.1 }, voice: { mode: 'mono' }, effects: { delay: { level: 0.5, time: 0.4 }, reverb: { level: 0.3, type: 'hall' } } });
  const v = (n) => X.get(other.data, n);
  assert.deepEqual([v(102), v(103), v(249), v(252), v(237), v(257)], [(X.A << 7) | 1, (X.A << 7) | 2, 76, 43, 1, 0]);
  assert.deepEqual([v(289), v(283), v(286)], [127, 127, 51]); assert.deepEqual([v(213), v(181), v(197)], [4, 6, 29]);
  assert.deepEqual([v(231), v(227), v(397), v(401)], [P.FX2.indexOf('hall'), P.FX1.indexOf('stereo'), 1, 1]);
  for (const p of S.params) { const x = readParam(other.data, p); assert.ok(p.options ? p.options.some(([o]) => o === x) : x >= p.min && x <= p.max, `${p.key} ${p.label} ${x}`); }
});

test('program files: values land on their settings; an unknown layout is refused', () => {
  const [ints, floats, singles] = [181, 136, 181];
  const values = [ints, floats, singles, 1, ...new Array(4 * (ints + floats) + singles + 6).fill(0)];
  const I = (p, i, v) => { values[4 + p * ints + i] = v; }, F = (p, i, v) => { values[4 + 4 * ints + p * floats + i] = v; }, N = (i, v) => { values[4 + 4 * (ints + floats) + i] = v; };
  for (let p = 0; p < 4; p++) { F(p, 53, 97.5); F(p, 124, 0.5); }
  I(0, 0, 2003); I(0, 1, 41); I(0, 2, 4007); I(1, 145, 2); I(1, 149, 12); I(0, 149, 9); I(0, 73, 4); I(0, 33, -10); I(0, 97, 16); I(0, 63, 0);
  F(0, 0, -12); F(0, 3, -0.07); F(0, 44, 0.405); F(0, 60, 0.5); F(0, 112, 1.7); F(1, 91, 1);
  N(18, 1); N(24, 1); N(25, 2); N(33, 13); N(90, (2 << 8) | 3);
  const { data: d, notes } = programOf(values, 'From a file');
  const v = (n, p = 0) => X.get(d, n, p);
  assert.deepEqual([v(102), v(103), v(104)], [(X.U << 7) | 10, X.A << 7, (X.S << 7) | 7]);
  assert.deepEqual([v(227, 1), v(231, 1), v(231), v(324, 1)], [P.FX1.indexOf('chorus'), P.FX2.indexOf('tape'), P.FX2.indexOf('hall'), 255]);
  assert.deepEqual([v(165), v(129), v(181), v(155), v(249), v(252), v(283), v(296), v(342), v(352), v(468)], [8, 117, 16, 1, 52, 43, 127, 191, 216, 64, 975]);
  assert.deepEqual([v(55), v(61), v(62), v(460), v(371)], [1, 1, 2, 6, (2 << 8) | 3]);
  assert.equal(X.nameOf(d), 'From a file'); assert.ok(notes.some((t) => /sequences/.test(t)));
  assert.equal(programOf(values.slice(1), 'x'), null); assert.equal(programOf([5, 2, 5, 0, ...new Array(33).fill(0)], 'x'), null);
  assert.equal(waveOf(1000), 34); assert.equal(waveOf(34), X.U << 7); assert.equal(waveOf(33), 33);
});

test('the connection: USB and MIDI cables, waits by the size of a message', () => {
  assert.equal(def24.link({ output: '3rd Wave' }).key, 'usb'); assert.equal(def24.link({ output: 'MIDI (OCTA-CAPTURE)' }).key, 'din');
  assert.ok(def24.gapAfter(X.messages(1).edit(X.initProgram())) > 1500); assert.equal(def24.gapAfter([0xb0, 99, 1]), 0);
});

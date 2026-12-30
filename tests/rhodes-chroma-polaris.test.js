// The Rhodes Chroma Polaris editor (js/devices/defs/rhodes-chroma-polaris.js) by itself: messages, program bits, live edits, storing,
// settings, sequences, MIDI files, translator. What the unit makes of it: rhodes-chroma-polaris-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const P = await import('../js/devices/defs/rhodes-polaris-common.js');
const M = await import('../js/devices/defs/rhodes-chroma-polaris.js');
const V = await import('../js/devices/defs/rhodes-polaris-sequences-view.js');
const { toCommon, fromCommon } = await import('../js/devices/defs/rhodes-polaris-translate.js');
const { paramRange, formatParam } = await import('../js/core/model/memmap.js');
const def = M.default, [program, instruments, settings] = def.objects, ctx = { channel: 2, names: {} };
const str = (m) => String.fromCharCode(...m.slice(3, -1)), values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };

/** A unit in memory with the editor's own questions: what an object's api does. */
function unit(channel = 0) {
  const sim = def.simulate(), sent = [], api = { ctx: { channel, names: {} }, g: { demo: true, client: { drain: async () => {} } }, data: null, toasts: [], obj: null,
    send: (list) => { for (const m of typeof list[0] === 'number' ? [list] : list) { sent.push(m); sim.handle(Uint8Array.from(m)); } },
    request: async (bytes, match, decode) => { sent.push(bytes); for (const r of sim.handle(Uint8Array.from(bytes))) if (match(Uint8Array.from(r))) return decode(Uint8Array.from(r)); throw new Error('no answer'); },
    setData: (d) => { api.data = d; }, needsConnection: () => true, confirm: async () => true, toast: (t, kind) => api.toasts.push([t, kind]) };
  return { sim, api, sent };
}

test('the messages are the text commands of the manual', () => {
  assert.deepEqual(P.identify(2), [0xf0, 8, 2, 0x49, 0xf7]);
  assert.deepEqual([P.open(2, 0x85, true), P.readBytes(2, 44), P.writeBytes(2, 0, [1, 0xab]), P.create(2, 0x94, 0x1f), P.setParam(2, 0, 37, 100), P.setParam(2, 1, 25, -6), P.press(2, 4)].map(str), ['O008501', 'R2C0000', 'W02000001AB', 'C0094001F00', 'S1E00A564', 'S1E0199FA', 'S16000C04']);
  assert.equal(P.parse(P.text(0, '=030B"Polaris"')).revision, 11);
  assert.equal(P.parse([0xf0, 0x08, 0, 0x58, 0xf7]), null);
  assert.deepEqual([1, 12, 13, 132].map(P.programLabel), ['A1', 'A12', 'B1', 'K12']);
});

test('every bit of a program belongs to one parameter, which reads what it writes', () => {
  const seen = new Uint8Array(44);
  const shown = program.params.filter((p) => !p.hidden); assert.equal(shown.length, Object.keys(P.FIELD).length); assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  for (const p of shown) for (const base of [0, 0xff]) {
    const first = new Uint8Array(44).fill(base); p.set(first, values(p)[0]);
    for (const v of values(p)) { const d = new Uint8Array(44).fill(base); p.set(d, v); assert.equal(p.get(d), v, p.key); d.forEach((x, i) => { seen[i] |= x ^ first[i]; }); assert.notEqual(formatParam(p, v), '', p.key); }
  }
  for (const p of program.params) assert.ok(program.layout.some((l) => l.group === p.group), p.group);
  for (let i = 28; i < 38; i++) assert.equal(seen[i], 0); // not used by the unit
  assert.equal(seen.slice(0, 27).every((x) => x === 255), true);
});

test('a live edit goes to the chosen instrument with its full value; the controllers of the panel come back', () => {
  const p = (k) => program.params.find((x) => x.key === k);
  assert.equal(str(program.sendParam(p('volume'), 255, null, ctx)), 'S1E0080FF');
  program.target.set(1); assert.equal(str(program.sendParam(p('cutoff'), 5, null, ctx)), 'S1E01A505'); assert.equal(program.receive([0xb2, 39 + 64, 5], program.init(), ctx), null);
  assert.equal(P.get(program.receive([0xb3, 37 + 66, 77], program.init(), ctx), 'cutoff'), 77); program.target.set(0);
  assert.equal(P.get(program.receive([0xb2, 25 + 2, 0x7a], program.init(), ctx), 'detune'), -6);
  assert.equal(program.target.options().length, 7); // not the sequencer's
  const d = M._test.demoProgram(2), raw = program.sendAll.build(d, ctx)[1]; // the unit's own "send program" is one message with three F0
  const own = [...P.open(2, 0x85, true).slice(0, -1), ...raw.slice(0, -1), ...P.recreate(2, 0)]; assert.equal(def.recognise(own), true);
  assert.deepEqual(P.writes([own])[0].data, Uint8Array.from(d)); assert.deepEqual(program.fromSyx([own]), Uint8Array.from(d));
  assert.deepEqual(def.rewriteOnSend(own, { channel: 5 }).map((m) => m[2]), [5, 5, 5]);
});

test('reads, stores and selects programs; says which are empty', async () => {
  const { api, sim, sent } = unit(), d = M._test.demoProgram(3);
  assert.deepEqual(await program.slots.fetch(api, 1, 2), P.tidyProgram(M._test.demoProgram(15))); assert.equal(str(sent.at(-1)), 'S1E007F0F');
  assert.equal(await program.slots.fetchName(api, 0, 0), 'Program'); assert.equal(await program.slots.fetchName(api, 10, 11), 'Empty');
  await assert.rejects(program.slots.fetch(api, 10, 11), /K12 is empty/);
  assert.equal(await program.slots.stored(api, 0, 4, d), false); api.send(program.slots.store(10, 11, api.ctx, d)); assert.equal(await program.slots.stored(api, 10, 11, d), true); assert.equal(sim.state.objects.get(132).length, 44);
  assert.equal(def.libraryItems(program.slots.store(0, 4, ctx, d))[0].label, 'Program A5');
});

test('the instruments page: programs, volumes, off', async () => {
  const { api, sim } = unit(), d = await instruments.fetch(api); assert.deepEqual([...d], [1, ...Array(7).fill([192, 0]).flat(), 192]);
  const p = (k) => instruments.params.find((x) => x.key === k); d[2] = 7; d[3] = 100; api.send(instruments.sendParam(p('i1_program'), 7, d, api.ctx));
  assert.deepEqual([...(await instruments.fetch(api))].slice(0, 4), [1, 192, 7, 100]);
  d[2] = 0; api.send(instruments.sendParam(p('i1_program'), 0, d, api.ctx)); assert.equal(sim.state.objects.has(0x86), false);
  assert.equal(p('i0_program').options.some(([v]) => v === 0), false); // the main one cannot be off
});

test('settings: only the switches that must change are pressed, then all is read back', async () => {
  const { api, sent } = unit(), now = await settings.fetch(api), put = (d, k, v) => { const p = settings.params.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; };
  for (let c = 1; c <= 16; c++) { put(now, 'channel', c); assert.equal(settings.params[0].get(now), c); } put(now, 'channel', 1);
  const want = Uint8Array.from(now); put(want, 'midiPanel', 1); put(want, 'metronome', 6); put(want, 'click4', 90); put(want, 'local1', 0); api.data = want; sent.length = 0;
  assert.equal(await settings.actions[0].run(api), true); assert.deepEqual(await settings.fetch(api), want); assert.equal(api.toasts.at(-1)[1], 'good');
  assert.equal(sent.filter((m) => str(m).startsWith('S16')).length, 4 * 4); // four pages: LOWER FUNCTION, letter, number, LOWER FUNCTION
  assert.equal(sent.some((m) => str(m) === 'S16000C28'), false); // never the page with "erase all"
  const moved = Uint8Array.from(want); put(moved, 'channel', 10); api.data = moved; assert.equal(await settings.actions[0].run(api), true);
  assert.match(api.toasts.at(-1)[0], /read back/); const other = { ...api, ctx: { channel: 9, names: {} } }; assert.deepEqual(await settings.fetch(other), moved);
  for (const p of settings.params) assert.ok(p.offset >= 0 && p.offset < P.SETTINGS, p.key);
});

test('sequences: decode, encode, header, MIDI file out and in', () => {
  const d = M.demoSequence(), s = P.decodeSequence(d), notes = P.sequenceNotes(s); assert.equal(P.isSequence(d), true); assert.equal(notes.length, 8); assert.equal(Math.round(s.tempo), 112); assert.equal(notes[1].start, 48); assert.equal(notes[1].end, 84);
  assert.deepEqual(P.decodeSequence(P.encodeSequence(s)).events.slice(0, 16), s.events.slice(0, 16));
  const long = P.encodeSequence({ tempo: 0, events: [{ tick: 1000, msg: 64, value: 1 }], ticks: 2000 }); assert.equal(P.decodeSequence(long).events[0].tick, 1000); assert.equal(P.decodeSequence(long).ticks, 2000); assert.equal(P.decodeSequence(long).tempo, 0);
  const x = P.decodeSequence(P.withHeader(d, { tempo: 90, chain: 4, cue: true, program: 20 })); assert.deepEqual([Math.round(x.tempo), x.chain, x.cue, x.program, x.events.length], [90, 4, true, 20, s.events.length]);
  const mid = V.toSmf(s, 'Test'), back = V.fromSmf(mid, s); assert.equal(back.notes, 8); assert.equal(back.tempo, 112); assert.deepEqual(P.sequenceNotes(P.decodeSequence(back.data)), notes);
  const msgs = P.sequenceMsgs(0, 3, long); assert.deepEqual(P.writes(msgs)[0].data, long); assert.equal(def.libraryItems(msgs)[0].label, 'Sequence 3');
});

test('a sequence goes only into an empty place or over one of the same length', async () => {
  const { api } = unit(), d = M.demoSequence(); assert.equal(await def.beforeWrite(api, P.sequenceMsgs(0, 1, d)), true); assert.equal(await def.beforeWrite(api, P.sequenceMsgs(0, 5, d)), true);
  assert.equal(await def.beforeWrite(api, P.sequenceMsgs(0, 1, d.slice(0, -3))), false); assert.match(api.toasts.at(-1)[0], /UPPER FUNCTION, G, 1/); assert.equal(await def.beforeWrite(api, program.slots.store(0, 0, ctx, program.init())), true);
});

test('the sequences page draws, reads and edits', async () => {
  const { api } = unit(), root = document.createElement('div'), g = { ctx: api.ctx, def, demo: true, objectData: {}, on: () => () => {}, error: (e) => { throw e; }, setBusy: () => {}, client: { drain: async () => {} } };
  V._test.state.list[0] = M.demoSequence(); const v = V.sequencesView(root, g); assert.match(root.textContent, /Sequence 1/); assert.match(root.textContent, /8 notes/); v.destroy(); V._test.state.list[0] = null;
});

test('the complete dump reads each place, leaves out the empty ones and can be sent back', async () => {
  const { sim, sent } = unit(); assert.equal(def.fullDump.length, 144);
  const io = { ctx: { channel: 0 }, send: (m) => { sent.push(m); io.next = sim.handle(Uint8Array.from(m))[0]; }, waitFor: (match) => new Promise((r) => { setTimeout(() => r(io.next && match(io.next) ? io.next : null), 0); }) };
  const got = []; for (const k of [0, 14, 131, 132, 133]) got.push(await def.fullDump[k].run(io)); assert.deepEqual(got.map((x) => x.length), [3, 3, 0, 3, 0]);
  assert.deepEqual(P.writes(got[1])[0].data, M._test.demoProgram(15)); assert.deepEqual(P.writes(got[3])[0].data, M.demoSequence());
  assert.deepEqual(def.libraryItems(got.flat()).map((x) => x.label), ['Program A1', 'Program B3', 'Sequence 1']);
});

test('translator: a program comes back the same; from other devices it stays within the unit', () => {
  for (let k = 0; k < 6; k++) { const d = P.tidyProgram(M._test.demoProgram(k)); assert.deepEqual(fromCommon(toCommon(d)).data, d); }
  for (const k of [1, 2, 3]) { const d = M._test.demoProgram(k), c = toCommon(d); delete c.extra; const r = fromCommon(c).data; for (const x of ['cutoff', 'resonance', 'attack', 'decay', 'sustain', 'release', 'volAttack', 'volRelease', 'volDecay', 'transpose1', 'transpose2', 'sync', 'wave1', 'wave2', 'rate', 'volume']) assert.equal(P.get(r, x), P.get(d, x), `${k} ${x}`); }
  const one = fromCommon({ osc: [{ wave: 'saw', coarse: 0, fine: 0, level: 1 }], amp: { env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } } }).data; assert.deepEqual([P.get(one, 'wave2'), P.get(one, 'width2'), P.get(one, 'volDecay')], [1, -64, 32]); // the second oscillator is off
  assert.equal(toCommon(one).osc.length, 1);
});

test('the volume envelope is drawn held when its decay is endless, falling when it is not', async () => {
  const { envelopeShape } = await import('../js/core/ui/envgraph.js'), spec = program.groupInfo['Volume envelope'].envelope, d = program.init();
  const held = (v) => { P.set(d, 'volDecay', v); const get = (k) => { const p = program.params.find((x) => x.key === k); return p ? { v: p.get(d), min: p.min, max: p.max, readOnly: !!p.readOnly } : null; }; return envelopeShape(spec, get).points.map((p) => p.l); };
  assert.deepEqual(held(63), [0, 1, 1, 1, 0]); assert.deepEqual(held(62), [0, 1, 0, 0, 0]);
});

test('pauses: none for programs, some after a switch', () => {
  assert.equal(def.gapAfter(P.writeBytes(0, 0, program.init())), 0); assert.ok(def.gapAfter(P.press(0, 4)) >= 30);
});

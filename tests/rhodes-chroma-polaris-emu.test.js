// The Rhodes Chroma Polaris editor against the unit's own program in an emulator (tools/kawai/polaris.mjs). Skipped without the ROM images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { board, present } from '../tools/kawai/polaris.mjs';

installFakeDom();
const P = await import('../js/devices/defs/rhodes-polaris-common.js');
const M = await import('../js/devices/defs/rhodes-chroma-polaris.js');
const V = await import('../js/devices/defs/rhodes-polaris-sequences-view.js');
const def = M.default, [program, instruments, settings] = def.objects, skip = present() ? false : 'no Polaris ROM here';
const split = (bytes) => { const out = []; let m = null; for (const b of bytes) { if (b >= 0xf8) continue; if (b === 0xf0) m = [b]; else if (m) { m.push(b); if (b === 0xf7) { out.push(m); m = null; } } } return out; };
const started = new Map();
/** The unit and the editor's api over the cable: the pauses are those of the definition and nothing more. */
function unit(revision = 11) {
  if (!started.has(revision)) started.set(revision, board({ revision }).save());
  const u = board0(revision); u.restore(started.get(revision));
  const feed = (m) => { u.midi.push(...m); while (u.midi.length) u.run(0.2); u.run(Math.max(0.4, def.gapAfter(m))); };
  const api = { ctx: { channel: 0, names: {} }, g: { demo: true, client: { drain: async () => { u.run(250); } } }, data: null, toasts: [],
    send: (list) => { for (const m of typeof list[0] === 'number' ? [list] : list) feed(m); },
    request: async (bytes, match, decode) => { for (let k = 0; k < 2; k++) for (const r of split(u.ask(bytes))) if (match(r)) return decode(r); throw new Error('no answer'); },
    setData: (d) => { api.data = Uint8Array.from(d); }, needsConnection: () => true, confirm: async () => true, toast: (t, kind) => api.toasts.push([t, kind]) };
  return { u, api };
}
const spare = new Map(); const board0 = (r) => { if (!spare.has(r)) spare.set(r, board({ revision: r })); return spare.get(r); };
/** The settings by name: the bytes between them are the clock's own and change by themselves. */
const named = (d) => Object.fromEntries(settings.params.map((p) => [p.key, p.get ? p.get(d) : d[p.offset]]));
const put = (o, d, k, v) => { const p = o.params.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; };

for (const revision of [9, 10, 11]) test(`revision ${revision}: programs, live edits, settings`, { skip: present(revision) ? false : 'no ROM of this revision' }, async () => {
  const { u, api } = unit(revision); assert.equal(await api.request(...M.asks.identify(0)), revision);
  const d = P.tidyProgram(M._test.demoProgram(2)); assert.equal(await program.slots.fetchName(api, 3, 4), 'Empty');
  api.send(program.slots.store(3, 4, api.ctx, d)); assert.equal(await program.slots.stored(api, 3, 4, d), true, 'stored'); assert.equal(await program.slots.fetchName(api, 3, 4), 'Program');
  const e = P.tidyProgram(M._test.demoProgram(1)); api.send(program.sendAll.build(e, api.ctx)); assert.deepEqual(await program.fetch(api), e, 'edit buffer');
  assert.deepEqual(await program.slots.fetch(api, 3, 4), d); assert.deepEqual(await program.fetch(api), d, 'selected');
  const now = await settings.fetch(api), want = Uint8Array.from(now); for (const [k, v] of [['midiPanel', 1], ['omni', 1], ['out1', 1], ['metronome', 6], ['syncIn', 4], ['syncOutPolarity', 1], ['click4', 90], ['extra', 3]]) put(settings, want, k, v);
  api.data = want; assert.equal(await settings.actions[0].run(api), true); assert.deepEqual(named(await settings.fetch(api)), named(want), 'settings'); assert.equal(api.toasts.at(-1)[1], 'good'); assert.equal(u.lost, 0);
  api.send(P.sequenceMsgs(0, 2, M.demoSequence())); await V.toStop(api, 0); api.send(V.playMsgs(0, 2)); u.run(300); assert.deepEqual([await api.request(...M.asks.lamp(0, 3)), u.mem[P.METRONOME]], [1, 255], 'plays'); await V.toStop(api, 0); assert.equal(await api.request(...M.asks.lamp(0, 3)), 0, 'stopped');
});

test('every parameter: the live edit writes the field it names, over its whole range', { skip }, async () => {
  const { api } = unit(), have = await program.fetch(api);
  for (const at of [0, 0.5, 1]) {
    for (const p of program.params.filter((x) => !x.hidden)) { const list = p.options ? p.options.map(([v]) => v) : null, v = list ? list[Math.round(at * (list.length - 1))] : Math.round(p.min + at * (p.max - p.min)); api.send(program.sendParam(p, v, have, api.ctx)); p.set(have, v); }
    assert.deepEqual(await program.fetch(api), have, `at ${at}`);
  }
});

test('the panel and a keyboard: controllers and program changes', { skip }, async () => {
  const { u, api } = unit(); const want = await settings.fetch(api); for (const k of ['midiPanel', 'midiProgram', 'out0']) put(settings, want, k, 1); api.data = want; await settings.actions[0].run(api); await api.request(...M.asks.identify(0));
  for (const [k, v] of [['cutoff', 77], ['detune', -30], ['volume', 200], ['pwm1', 40]]) { const n = P.FIELD[k].n; u.ask([0xb0, n + (n < 30 ? 2 : 66), (k === 'volume' ? v >> 1 : v) & 127]); assert.equal(P.get(await program.fetch(api), k), v, k); }
});

test('the unit\'s own "send program" message is read by the editor', { skip }, async () => {
  const { u, api } = unit(); const want = await settings.fetch(api); put(settings, want, 'out0', 1); api.data = want; await settings.actions[0].run(api); api.send(program.sendAll.build(M._test.demoProgram(4), api.ctx)); await api.request(...M.asks.identify(0));
  const got = [P.KEY.lower, P.KEY.letter('C'), P.KEY.number(12)].flatMap((k) => u.ask(P.press(0, k))).filter((b) => b < 0xf8), raw = got.slice(got.indexOf(0xf0), got.lastIndexOf(0xf7) + 1);
  assert.equal(def.recognise(raw), true); assert.deepEqual(program.receive(raw, program.init(), api.ctx), P.tidyProgram(M._test.demoProgram(4)));
});

test('instruments: program, volume, off, as main', { skip }, async () => {
  const { api } = unit(), d = Uint8Array.from(await instruments.fetch(api)); for (const n of [1, 14]) api.send(program.slots.store(Math.floor((n - 1) / 12), (n - 1) % 12, api.ctx, M._test.demoProgram(n)));
  put(instruments, d, 'i0_program', 1); put(instruments, d, 'i0_volume', 150); put(instruments, d, 'i1_program', 14); put(instruments, d, 'i1_volume', 90); put(instruments, d, 'i3_program', 0x85); put(instruments, d, 'i3_volume', 192); d[4] = 0;
  api.send(instruments.sendAll.build(d, api.ctx)); const got = await instruments.fetch(api); assert.deepEqual([...got].slice(0, 4), [1, 150, 14, 90]); assert.ok(got[6] > 0); assert.equal(got[7], 192);
  program.target.set(1); try { assert.deepEqual(await program.fetch(api), P.tidyProgram(M._test.demoProgram(14))); const e = P.tidyProgram(M._test.demoProgram(5)); api.send(program.sendAll.build(e, api.ctx)); assert.deepEqual(await program.fetch(api), e); } finally { program.target.set(0); }
  put(instruments, d, 'i1_program', 0); api.send(instruments.sendAll.build(d, api.ctx)); assert.equal((await instruments.fetch(api))[2], 0);
  program.target.set(1); try { api.send(program.sendAll.build(P.initProgram(), api.ctx)); assert.deepEqual(await program.fetch(api), P.tidyProgram(P.initProgram()), 'made when it was off'); } finally { program.target.set(0); }
});

test('settings: all of them, every channel, from an open function; a waiting switch is refused', { skip }, async () => {
  const { u, api } = unit(), first = await settings.fetch(api);
  const all = Uint8Array.from(first); // every setting to another value, in one go
  for (const p of settings.params) if (!p.readOnly && p.key !== 'channel') { const list = p.options ? p.options.map(([v]) => v) : [1, 255]; put(settings, all, p.key, list.findLast((x) => x !== (p.get ? p.get(all) : all[p.offset]))); }
  api.data = all; await settings.actions[0].run(api); assert.deepEqual(named(await settings.fetch(api)), named(all));
  api.data = first; await settings.actions[0].run(api); assert.deepEqual(named(await settings.fetch(api)), named(first), 'all back');
  for (const c of [10, 16, 7, 1]) { const d = await settings.fetch(api); put(settings, d, 'channel', c); api.data = d; await settings.actions[0].run(api); api.ctx.channel = c - 1; assert.deepEqual(named(await settings.fetch(api)), named(d), `channel ${c}`); }
  u.ask(P.press(0, P.KEY.lower)); u.run(60); const d = await settings.fetch(api); put(settings, d, 'mono', 1); api.data = d; await settings.actions[0].run(api); assert.deepEqual(named(await settings.fetch(api)), named(d), 'LOWER FUNCTION was open');
  for (const k of [P.KEY.upper, P.KEY.letter('G')]) { u.ask(P.press(0, k)); u.run(60); } put(settings, d, 'mono', 0); api.data = d; await settings.actions[0].run(api); assert.deepEqual(named(await settings.fetch(api)), named(d), 'UPPER FUNCTION, G was open');
  u.ask(P.press(0, P.KEY.link)); u.run(60); const e = Uint8Array.from(d); put(settings, e, 'mono', 1); api.data = e; await assert.rejects(settings.actions[0].run(api), /waits for the next switch/); assert.deepEqual(named(await settings.fetch(api)), named(d), 'nothing pressed');
});

test('sequences: written, read back, played; another length is refused', { skip }, async () => {
  const { u, api } = unit(); api.send(program.slots.store(0, 2, api.ctx, M._test.demoProgram(3))); const want = await settings.fetch(api); put(settings, want, 'out2', 1); api.data = want; await settings.actions[0].run(api);
  const s = P.decodeSequence(M.demoSequence()), d = P.encodeSequence({ ...s, chain: 0, cue: true, tempo: 240 }), long = P.encodeSequence({ ...s, chain: 0, tempo: 120, ticks: 9000, events: Array.from({ length: 200 }, (_, i) => ({ tick: i * 40, msg: 64 + (i % 9), value: i & 1 ? 0x60 : 40 })) });
  for (const [n, x] of [[3, d], [12, long]]) { const msgs = P.sequenceMsgs(0, n, x); assert.equal(await def.beforeWrite(api, msgs), true); api.send(msgs); assert.deepEqual((await M.readPieces(M.viaApi(api), 0, P.SEQUENCE + n - 1, M.whole)).bytes, x, `sequence ${n}`); }
  assert.equal(await def.beforeWrite(api, P.sequenceMsgs(0, 3, long)), false); assert.equal(await def.beforeWrite(api, P.sequenceMsgs(0, 3, P.withHeader(d, { chain: 2 }))), true);
  await api.request(...M.asks.identify(0));
  const notes = P.sequenceNotes(P.decodeSequence(d)).map((n) => n.note), heard = () => { const on = []; let status = 0, data = []; for (const b of u.out) { if (b >= 0xf8) continue; if (b & 0x80) { status = b; data = []; } else { data.push(b); if (status === 0x92 && data.length === 2) { if (data[1]) on.push(data[0]); data = []; } } } return on; };
  for (const before of [[], [P.KEY.stop], [P.KEY.play], [P.KEY.play, P.KEY.play]]) { // stopped, metronome running, waiting for it, playing
    for (const k of before) { u.ask(P.press(0, k)); u.run(60); }
    await V.toStop(api, 0); u.out.length = 0; api.send(V.playMsgs(0, 3)); u.run(2600); assert.deepEqual(heard().slice(0, notes.length), notes, `third channel, after ${before}`);
  }
  await V.toStop(api, 0); u.out.length = 0; u.run(500); assert.deepEqual(heard(), []);
});

test('the complete dump: programs and sequences read and sent back over an empty unit', { skip }, async () => {
  const { u, api } = unit(), at = [1, 14, 132]; for (const n of at) api.send(program.slots.store(Math.floor((n - 1) / 12), (n - 1) % 12, api.ctx, M._test.demoProgram(n))); api.send(P.sequenceMsgs(0, 2, M.demoSequence()));
  const io = { ctx: api.ctx, send: (m) => { io.got = split(u.ask(m)); }, waitFor: async (match) => { await null; await null; return (io.got ?? []).find((m) => match(m)) ?? null; } }, all = [];
  for (const step of def.fullDump) all.push(...await step.run(io)); assert.equal(P.writes(all).length, 4); assert.equal(u.lost, 0);
  const b = unit(); b.api.send(all); for (const n of at) assert.equal(await program.slots.stored(b.api, Math.floor((n - 1) / 12), (n - 1) % 12, M._test.demoProgram(n)), true, `program ${n}`);
  assert.deepEqual((await M.readPieces(M.viaApi(b.api), 0, P.SEQUENCE + 1, M.whole)).bytes, M.demoSequence()); assert.ok(V.toSmf(P.decodeSequence(M.demoSequence()), 'x').length > 50);
});

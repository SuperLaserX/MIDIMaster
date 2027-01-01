// The Peavey DPM SX editor: its messages, the settings, files, and the demo unit. Against the unit's own program: peavey-sx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-sx.js';
import * as D from '../js/devices/defs/peavey-sx-data.js';
import * as P from '../js/devices/defs/peavey-sx-page.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const { M } = D, own = (...l) => Uint8Array.from([...D.HEAD, 0x7f, ...l, 0xf7]), same = (a, b, m) => assert.deepEqual([...a], [...b], m), o = def.objects[0], par = (k) => o.params.find((p) => p.key === k);

test('every setting has its own place and message, and comes back', () => {
  for (const p of o.params.filter((q) => !q.readOnly)) {
    const r = { ...paramRange(p), ...p.dynamic?.(o.init()) }; for (const v of [r.min, r.max]) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const m = D.parse(o.sendParam(p, v, d, {})); assert.ok(['one', 'number'].includes(m?.kind), p.key); const e = D.init(); if (m.kind === 'one') e.set(m.data, m.at); else e[D.NUMBER] = m.n; assert.equal(readParam(e, p), v, p.key); }
  }
  for (let v = 12000; v <= 48000; v += 10) { const d = o.init(); writeParam(d, par('rate'), v); assert.equal(readParam(d, par('rate')), v); }
  assert.equal(par('rate').parse('44.1'), 44100); assert.equal(par('rate').parse('44100'), 44100); assert.equal(par('threshold').parse('-12 dB'), 12); assert.equal(par('length').dynamic(o.init()).format(44100), '44,100 words, 0.92 s');
  const d = o.init(); d[14] = 7; same(o.fromSyx([M.all(d)]).slice(0, 16), d.slice(0, 16)); assert.equal(o.fromSyx([M.arm()]), null); assert.equal(def.fullDump[0].accept(M.status()), false);
});
test('files: what records, tests of the factory, sounds and answers do not go out; a saved answer goes back as settings', () => {
  for (const m of [M.arm(), M.start(), M.stop(), own(0x60), own(0x7f, 1), own(0x42, 0, 0), own(1, 2), Uint8Array.from([0xf0, 0x7e, 0, 1, 0, 0, 0xf7])]) assert.ok(def.skipOnSend(m), [...m].join(' '));
  for (const m of [M.status(), M.level(), M.clips(), M.number(3), M.part(2), M.all(D.init()), ...D.statusOut(D.init())]) assert.equal(def.skipOnSend(m), null);
  const s = def.simulate(), d = D.init(); d[14] = 9; d[0] = 2; s.handle(M.all(d)); const [raw] = s.handle(M.status()), f = D.init(); for (const m of def.rewriteOnSend(raw)) { const x = D.parse(m); f.set(x.data, x.at); } assert.equal(f[14], 9); assert.equal(f[0], 2); assert.equal(def.rewriteOnSend(M.status()), null);
  assert.equal(def.libraryItems([raw]).length, 1); assert.equal(def.identity(s.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]), true); for (const m of [raw, M.arm(), M.number(1), own(0x60), M.part(1)]) assert.match(def.describe(m), /^SX /);
});
test('the demo unit: settings, and its recording as a WAV file, also in parts', async () => {
  const s = def.simulate(), subs = [], toasts = [], errors = [], hear = (l) => { for (const r of l) setTimeout(() => { for (const f of subs.slice()) f(r); }, 0); };
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (_e, f) => { subs.push(f); return () => subs.splice(subs.indexOf(f), 1); }, send: (m) => hear(s.handle(Uint8Array.from(m))) };
  const g = asContext({ client: { drain: async () => {}, hold: null, send: async (m) => transport.send(m) }, transport, objectData: {}, entry: { id: 'peavey-sx', model: 'DPM SX' }, job: null, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => errors.push(e.message), toast: (t) => toasts.push(t), ctx: {}, def });
  const tools = P.recordingTools(); let file; const r = await tools.save(g, { save: (b, n) => { file = [b, n]; } }); assert.deepEqual(errors, []); same(r.values, s.state.sound); assert.equal(r.rate, 44100); assert.equal(file[1], 'sx-recording.wav'); assert.equal(file[0].length > 8000, true);
  D.put7(s.state.d, 8, 3, 1000); s.state.d[15] = 1; const q = await startTransfer(g, { title: 'x', done: () => null, run: tools.read }); assert.deepEqual(errors, []); same(q.values, s.state.sound); assert.equal(s.state.d[15], 1, 'the part is set again');
  assert.equal(P.levelText({ db: 0 }), 'full: too loud'); assert.match(P.clipText(0x3fff), /no count/); assert.equal(T.params.length, o.params.length);
});

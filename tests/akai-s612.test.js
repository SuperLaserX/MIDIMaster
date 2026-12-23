// Akai S612 editor (js/devices/defs/akai-s612.js): the settings' bytes, the demo unit, the sample, the library. The
// checks against the unit's own code: akai-s612-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/akai-s612.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const T = def._test, u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const [sound, sample] = def.objects, P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p]));
function device({ old = false, knob = 0, channel = 0, deaf = null } = {}) {
  const sim = T.simulate(), sent = [], said = [], subs = new Set(); Object.assign(sim.state, { knob, channel });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {} };
  g.client = { send: async (b) => {
    sent.push(b); if (deaf?.(b)) return;
    let r;
    if (old && b[3] === 0x41 && b[5] === 0x21) { if (b.length === 8) { sim.state.next = b[6]; r = sim.handle(u8([0xf0, 0x47, b[2], 0x42, 0x20, 0x21, 0xf7])); } else r = [u8([0xf0, 0x47, b[2], 0x4e, 0x20, 0x21, 0xf7])]; } else r = sim.handle(b);
    for (const m of r) [...subs].forEach((f) => f(m));
  } };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = { g, data: null, confirm: async () => true, toast: (t) => said.push(t) };
  return { sim, g, api, sent, said, ctx: { loaded: g.loadedKeys } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('S612: every value of every setting is kept, and the points stay consistent', () => {
  for (const p of D.PARAMS) {
    const vals = p.options ? p.options.map((o) => o[0]) : Array.from({ length: Math.min(300, p.max - p.min + 1) }, (_, i) => p.min + Math.floor((i * (p.max - p.min)) / Math.min(299, p.max - p.min)));
    for (const v of vals) { const d = D.initSettings(); writeParam(d, p, v); assert.ok(D.valid(d), `${p.key} ${v}`); if (!['start', 'end', 'loop'].includes(p.key)) assert.equal(readParam(d, p), v, p.key); eq(D.settingsOf(D.settingsMsg(d)), d); }
  }
  const d = D.initSettings(); D.setPoints(d, { start: 100, end: 5000, loop: 4999 }); assert.deepEqual(D.points(d), { start: 100, end: 5000, loop: 4900, back: false });
  writeParam(d, P.start, 6000); assert.deepEqual(D.points(d), { start: 6000, end: 5000, loop: 5100, back: true });
  writeParam(d, P.end, 5990); assert.deepEqual(D.points(d), { start: 6000, end: 5900, loop: 6000, back: true });
  writeParam(d, P.end, 32255); writeParam(d, P.start, 32255); assert.equal(D.points(d).start, 32155);
});

test('S612: reads on its channel, sends changes at once, takes the TUNE knob into account', () => fast(async () => {
  const x = device({ channel: 6, knob: 3 }), d = await sound.fetch(x.api); x.g.objectData.sound = d; x.g.loadedKeys.add('sound');
  assert.equal(T.stateOf(x.g).ch, 6); eq(d, x.sim.state.sound);
  writeParam(d, P.filter, 11); await x.g.client.send(sound.sendParam(P.filter, 11, d, x.ctx));
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(readParam(x.sim.state.sound, P.filter), 11); assert.equal(readParam(x.sim.state.sound, P.tune), 0, 'the knob\'s +3 is taken off');
  await assert.rejects(sound.fetch(device({ deaf: () => true }).api), /does not answer/);
}));

test('S612: the sample: both versions, sent after a read, put back; nothing sent when the read fails', () => fast(async () => {
  for (const old of [false, true]) {
    const x = device({ old }), was = u8(x.sim.state.sample), d = u8(was); d.fill(0, 0, 9000);
    eq(await sample.fetch(x.api), was); assert.equal(T.stateOf(x.g).old, old);
    await sample.actions[0].run({ ...x.api, data: d }); eq(x.sim.state.sample, d); await sample.actions[1].run(x.api); eq(x.sim.state.sample, was); assert.match(x.said[1], /the same/);
  }
  let n = 0; const y = device({ deaf: (b) => b[3] === 0x42 && ++n > 50 }), was = u8(y.sim.state.sample);
  await assert.rejects(sample.actions[0].run({ ...y.api, data: D.initSample() }), /stopped answering at 40%/); eq(y.sim.state.sample, was);
}));

test('S612: files, library items, translators, monitor text', () => {
  const s = D.initSettings(), w = T.simulate().state.sample, items = def.libraryItems([D.settingsMsg(s), ...D.sampleMsgs(w)]);
  assert.deepEqual(items.map((i) => i.object), ['sound', 'sample']); eq(items[1].data, w);
  eq(sample.fromSyx(D.sampleMsgs(w).filter((b) => b[3] === 0x44)), w, 'as the unit sends it'); assert.equal(sample.fromSyx(D.sampleMsgs(w).slice(0, 100)), null);
  eq(sound.fromSyx([D.settingsMsg(s)]), s); assert.equal(D.settingsOf(D.settingsMsg(new Uint8Array(32))), null);
  for (const [o, d] of [[sound, T.simulate().state.sound], [sample, w]]) { const c = o.toCommon(d); eq(o.fromCommon(c, o.init()).data, d); }
  const c = sound.toCommon(T.simulate().state.sound); delete c.extra; const r = sound.fromCommon(c, D.initSettings());
  for (const k of ['filter', 'decay', 'depth', 'speed', 'delay', 'tune', 'trans']) assert.equal(readParam(r.data, P[k]), readParam(T.simulate().state.sound, P[k]), k);
  assert.ok(r.report.dropped.length && D.valid(r.data));
  for (const m of [D.settingsMsg(s), ...D.blockMsgs(w, 3)]) assert.ok(def.describe(m)); assert.ok(def.recognise(D.settingsMsg(s))); assert.ok(!def.recognise(u8([0xf0, 0x47, 0, 1, 2, 0xf7])));
});

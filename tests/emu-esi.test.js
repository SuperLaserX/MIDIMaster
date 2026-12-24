// E-mu ESI-32 / 2000 / 4000 editor (js/devices/defs/emu-esi.js): messages, names, the demo unit, translators. The checks against the
// unit's own OS: emu-esi-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/emu-esi.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { SampleDump } from '../js/core/midi/sds.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), mix = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p]));
function device() {
  const sim = D.simulate(), subs = new Set(), sent = [];
  const g = { ctx: { deviceId: 5, channel: 0 }, slotNames: {}, setSlotName(k, b, s, n) { (this.slotNames[k] ??= new Map()).set(`${b}:${s}`, n); } };
  g.client = { send: async (b) => { sent.push(u8(b)); sim.handle(u8(b)); }, request: async (b, { match }) => { sent.push(u8(b)); const raw = sim.handle(u8(b)).find((m) => match(null, m)); if (!raw) throw new Error('no reply'); return { raw }; } };
  g.transport = { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, send: (b) => { const r = sim.handle(u8(b)); setImmediate(() => r.forEach((m) => [...subs].forEach((f) => f(m)))); } };
  return { sim, g, sent };
}

test('ESI: the MIDI Mix: every setting goes out as its own message and the demo unit keeps it', () => {
  const { sim } = device(), d = mix.init(), ctx = { deviceId: 5 }; for (let n = 0; n < 256; n++) sim.state.presets.set(n, `P ${n}`);
  eq(d, sim.state.mix, 'both start as the ESI does');
  for (const p of D.PARAMS) for (const v of p.options ? [0, 127, 128, 255] : [p.min, p.min + 1, p.max]) {
    writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
    for (const m of mix.sendParam(p, v, d, ctx)) sim.handle(u8(m));
    if (p.key === 'volume') assert.equal(sim.state.volume, v); else eq(sim.state.mix.subarray(0, 64), d.subarray(0, 64), p.key);
  }
  eq(mix.sendParam(P.preset3, 0, (writeParam(d, P.preset3, 200), d), ctx).flat(), [0xb2, 32, 1, 0xc2, 72]);
  eq(mix.sendParam(P.volume, 0, (writeParam(d, P.volume, 200), d), ctx)[0], [0xf0, 0x18, 0x20, 5, 3, 72, 1, 0xf7]);
  assert.equal(sim.state.remote, false, 'display messages off again');
  const other = device().sim; for (let n = 0; n < 256; n++) other.state.presets.set(n, 'x'); for (const m of mix.sendAll.build(d, ctx)) other.handle(u8(m)); eq(other.state.mix.subarray(0, 64), d.subarray(0, 64));
});

test('ESI: names in memory and on the disks; remote mode ends after each request', async () => {
  const x = device();
  assert.deepEqual((await D.readMemory(x.g, D.KIND.presets)).map((p) => p.name), ['Demo Strings', 'Demo Bass', 'Demo Kit']);
  eq(x.sent.at(-1), D.sys(5, 4)); assert.equal(x.g.slotNames.preset.get('0:1'), 'Demo Bass');
  x.sim.state.presets.delete(1); await D.readMemory(x.g, D.KIND.presets); assert.equal(x.g.slotNames.preset.has('0:1'), false, 'one that is gone leaves the list');
  assert.deepEqual(await D.askNames(x.g, D.KIND.drives), [{ n: 1, name: 'DEMO DISK' }]);
  assert.equal((await D.askNames(x.g, D.KIND.banks, 1)).length, 2);
  assert.deepEqual(await D.askNames(x.g, D.KIND.samples, 1, 1), [{ n: 1, name: 'Demo Pipe' }]);
  await assert.rejects(D.askNames(x.g, D.KIND.banks, 4), /does not answer/); await assert.rejects(D.askNames(x.g, D.KIND.presets, 1, 9), /no such bank/); eq(x.sent.at(-1), D.sys(5, 4));
  assert.ok(P.preset1.dynamic(mix.init(), { names: x.g.slotNames }).options[2][1].includes('Demo Kit'));
  assert.equal(D.namesOf(D.answer(5, 2, [{ n: 255, name: 'A name of 16 chr' }]), 2)[0].name, 'A name of 16 chr');
});

test('ESI: samples both ways with the demo unit', async () => {
  const x = device(), w = Int16Array.from({ length: 333 }, (_, i) => i * 90 - 15000);
  await new SampleDump(x.g.transport, 5).send(w, { number: 9, sampleRate: 44100 });
  eq((await new SampleDump(x.g.transport, 5).receive(9)).samples, w); assert.ok(x.sim.state.samples.has(9));
});

test('ESI: translators, monitor text, nothing that loads or erases', () => {
  const d = mix.init(); D.PARAMS.forEach((p, i) => writeParam(d, p, p.options ? (i * 7) % 256 : p.min + ((i * 13) % (p.max - p.min + 1))));
  const c = mix.toCommon(d); eq(mix.fromCommon(c, mix.init()).data, d);
  delete c.extra; const r = mix.fromCommon(c, mix.init()); for (const k of ['vol5', 'pan5', 'vol16', 'pan1']) assert.equal(readParam(r.data, P[k]), readParam(d, P[k]), k); assert.equal(readParam(r.data, P.preset5), 0); assert.ok(r.report.dropped.length);
  for (const m of [D.sys(5, 5, 2, 0x7f, 0), D.sys(5, 4), D.sys(5, 3, 1, 1), D.answer(5, 3, [])]) { assert.ok(def.describe(m)); assert.ok(def.isOwn(m)); }
  assert.ok(def.isRequest(D.sys(5, 5, 0)) && !def.isRequest(D.answer(5, 0, [])));
});

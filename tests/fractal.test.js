// The Fractal Audio Axe-Fx III, FM3 and FM9 editors without a unit: messages of the maker's document, the page, the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import three from '../js/devices/defs/fractal-axe-fx-iii.js';
import fm3 from '../js/devices/defs/fractal-fm3.js';
import fm9 from '../js/devices/defs/fractal-fm9.js';
import { BLOCKS, CMD } from '../js/devices/defs/fractal-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const DEFS = [three, fm3, fm9], hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' '), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), shown = (o, d) => o.params.map((p) => view(p, d)).filter((v) => !v.hidden);
function rig(def) {
  const { preset } = def._test, sim = def.simulate(), on = new Set(), sent = [], g = { objectData: {}, def, transport: { on: (_, f) => (on.add(f), () => on.delete(f)) } }; g.ctx = { channel: 2, names: {}, loaded: new Set() }; g.setObjectData = (k, d) => { g.objectData[k] = d; };
  const hear = (r) => { const d = g.objectData.preset && preset.receive(r, g.objectData.preset, g.ctx); if (d) g.objectData.preset = d; for (const f of [...on]) f(r); };
  g.client = { send: async (b) => { sent.push(b); assert.equal(def.skipOnSend(b), null, hex(b)); for (const r of sim.handle(b)) hear(r); } };
  return { sim, g, sent, preset, hear, run: async (l) => { for (const b of l[0]?.length ? l : [l]) await g.client.send(b); }, api: { g, get ctx() { return g.ctx; }, toast() {}, send: (b) => g.client.send(b) } };
}

test('Fractal: messages and check sum of the document', () => {
  const { msg, read, preset } = three._test; assert.equal(hex(msg(CMD.scene, 0x7f)), 'f0 00 01 74 10 0c 7f 66 f7'); assert.equal(hex(msg(CMD.answer, 0x0e, 0)), 'f0 00 01 74 10 64 0e 00 7f f7'); assert.equal(hex(msg(CMD.answer, 0x11, 0)), 'f0 00 01 74 10 64 11 00 60 f7');
  assert.equal(hex(fm3._test.msg(CMD.tap)).slice(0, 14), 'f0 00 01 74 11'); assert.equal(hex(fm9._test.msg(CMD.tap)).slice(0, 14), 'f0 00 01 74 12'); const bad = msg(CMD.scene, 3); bad[6] = 4; assert.equal(read(bad), null);
  const names = new Map(BLOCKS); assert.equal(names.get(37), 'Input 1'); assert.equal(names.get(42), 'Output 1'); assert.equal(names.get(58), 'Amp 1'); assert.equal(names.get(118), 'Drive 1'); assert.equal(names.get(190), 'Scene MIDI'); assert.equal(names.get(198), 'IR Player 4'); assert.equal(names.get(200), 'Preset FC'); assert.equal(names.size, BLOCKS.length);
  const d = preset.init(), t = view(preset.params.find((p) => p.key === 'note'), preset.receive([0xf0, 0, 1, 0x74, 0x10, 0x11, 7, 0, 61, 0xf7], d)); assert.equal(t.format(7), 'E, string 6, -2 cents'); assert.equal(preset.receive([0xf0, 0, 1, 0x74, 0x10, 0x10, 0xf7], d), null); assert.equal(preset.receive([0xf0, 0, 1, 0x74, 0x11, 0x11, 7, 0, 61, 0xf7], d), null);
});

test('Fractal: nothing outside the document is sent', () => {
  for (const def of DEFS) { const { msg } = def._test; for (const c of [0x01, 0x02, 0x5d, 0x5e, 0x5f, 0x6d, 0x77, 0x78, 0x79, 0x7a, 0x7d, 0x7e, 0x7f, 0x12]) assert.match(def.skipOnSend(msg(c, 0, 0)), /Fractal-Bot/); assert.match(def.skipOnSend(msg(CMD.scene, 1, 2)), /damaged/); assert.equal(def.skipOnSend([0xf0, 0x41, 0xf7]), null); assert.equal(def.recognise(msg(CMD.scene, 1)), false); }
});

test('Fractal: the demo unit: read, scene, blocks, channels, tempo, presets and names', async () => {
  for (const def of DEFS) {
    const { sim, g, sent, preset, api, run, hear } = rig(def), { msg, M } = def._test; let d = await preset.fetch(api); g.objectData.preset = d; assert.equal(preset.name(d), '000 Demo preset 0'); assert.match(preset.note(g.ctx, g), /000 Demo preset 0/); assert.equal(shown(preset, d).filter((v) => v.key.startsWith('on')).length, 9);
    for (const v of shown(preset, d)) { const x = readParam(d, v), t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${v.key} ${t}`); assert.ok(v.help !== v.label); }
    const by = (k) => preset.params.find((p) => p.key === k), set = async (k, v) => { const n = Uint8Array.from(g.objectData.preset); writeParam(n, by(k), v); g.objectData.preset = n; await run(by(k).send(v, g.ctx, n)); return n; };
    await set('on58', 0); assert.equal(sim.state.blocks.get(58)[0].off, 1); await set('on58', 1); assert.equal(sim.state.blocks.get(58)[0].off, 0); await set('ch58', 2); assert.equal(sim.state.blocks.get(58)[0].ch, 2); await set('tempo', 133); assert.equal(sim.state.tempo, 133);
    await set('scene', 3); assert.equal(sim.state.scene, 3); d = await preset.fetch(api); assert.deepEqual(g.objectData.preset, d, 'the page followed the scene'); assert.deepEqual(view(by('scene'), d).options[3], [3, '4 Lead']);
    const other = Uint8Array.from(d); writeParam(other, by('scene'), 5); writeParam(other, by('on62'), 1 - readParam(d, by('on62'))); writeParam(other, by('ch62'), 1); writeParam(other, by('tempo'), 90); await run(preset.sendAll.build(other, g.ctx)); assert.deepEqual(await preset.fetch(api), other);
    const S = preset.slots, last = M.count / 128 - 1; sent.length = 0; const keep = g.objectData.preset; assert.equal(await S.fetchName(api, last, 5), `Demo preset ${last * 128 + 5}`); assert.deepEqual(g.objectData.preset, keep, 'a name of the list is not the preset that plays'); assert.equal(S.banks.length, M.count / 128); assert.equal(S.slotLabel(last, 127), String(M.count - 1));
    sent.length = 0; await S.play(api, last, 5); assert.equal(hex(sent[0]), `b2 00 0${last}`); assert.equal(hex(sent[1]), 'c2 05'); assert.equal(sim.state.number, last * 128 + 5); assert.match(preset.name(g.objectData.preset), /Demo preset/); assert.ok(def.gapAfter(sent[1]) >= 200);
    for (const a of preset.actions) await a.run(api); assert.equal(sim.state.tuner, 0); assert.equal(g.objectData.preset[38], 7); sim.state.looper = 0b11; hear(msg(CMD.looper, 0b11)); assert.equal(formatParam(by('looper'), readParam(g.objectData.preset, by('looper'))), 'Record, Play');
    hear(msg(CMD.bypass, 100, 0, 1)); assert.equal(view(by('on100'), g.objectData.preset).hidden, true); await assert.rejects(S.fetchName(api, 8, 0), /did not take/);
  }
});

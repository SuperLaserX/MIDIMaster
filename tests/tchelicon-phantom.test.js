// Phantom power of the TC-Helicon units changes only from its own control, with a question when it goes on.
import test from 'node:test'; import assert from 'node:assert/strict';
import { phantomGuard } from '../js/devices/defs/tchelicon-phantom.js';
const UNITS = { 'voicelive2': 1, 'voicelive-rack': 1, 'voicelive-touch': 1, 'voicelive-touch2': 1, 'voicelive-play': 1, 'voicelive-play-gtx': 1, 'play-acoustic': 1, 'play-electric': 1, 'perform-v': 1, 'perform-vg': 1, 'perform-ve': 1, 'perform-vk': 1, voicelive3: 1, 'voicetone-create-xt': 1, 'voicetone-correct-xt': 1, 'voicetone-harmony-gxt': 1, 'voicetone-synth': 1, singthing: 1 };
const isIt = (p) => p.label === 'Phantom power' || p.options?.some(([, t]) => /^CONDENSER( MIC)?$/.test(t)), ctx = { deviceId: 0, channel: 0 }, turn = () => new Promise((r) => { setTimeout(r); });

for (const [n, on] of Object.entries(UNITS)) test(`${n}: undo, whole setups and files`, async () => {
  const { def, M } = await import(`../js/devices/defs/tchelicon-${n}.js`), o = M.setupObject, p = o.params.find(isIt), off = o.init(); p.set(off, 0); const lit = Uint8Array.from(off); p.set(lit, on);
  assert.ok(p, 'the setting'); assert.equal(o.generator, false); assert.equal(o.mainlib, n === 'perform-vg' ? undefined : false); assert.ok(!M.presetObject.params.some(isIt));
  const g = { connected: true, objectData: { setup: off }, edits: { setup: { cur: Uint8Array.from(off), base: Uint8Array.from(lit) } }, emit() {} }; def.opened(g);
  const to = Uint8Array.from(lit); assert.deepEqual(o.sendParam(p, on, to, ctx, off), [], 'undo does not switch it on'); assert.equal(p.get(to), 0); await turn(); assert.equal(p.get(g.edits.setup.base), 0);
  const back = Uint8Array.from(off); assert.deepEqual(o.sendParam(p, 0, back, ctx, lit), [], 'undo does not switch it off'); assert.equal(p.get(back), on);
  assert.match(o.sendAll.question(lit), /phantom power/); assert.doesNotMatch(o.sendAll.question(off), /phantom/);
  const file = o.sendAll.build(lit, ctx); assert.match(def.sendQuestion(file).text, /phantom power/); assert.doesNotMatch(def.sendQuestion(o.sendAll.build(off, ctx)).text, /phantom/);
  const X = n === 'voicelive3' ? await import('../js/devices/defs/tchelicon-voicelive3-common.js') : M.u; assert.equal(def.sendQuestion([X.valueMessage(0, p.id, on)]).title, 'Phantom power'); assert.equal(def.sendQuestion([X.valueMessage(0, p.id, 0)]), null);
  const other = o.params.find((q) => q.id === null); if (other) { const d = Uint8Array.from(lit); o.sendParam(other, other.get(d), d, ctx); assert.equal(p.get(d), 0, 'a whole setup of another change does not switch it on'); }
  def.opened({ connected: false });
});

test('its own control asks, and only a yes switches it on', async () => {
  const p = { key: 'x', id: 7, label: 'Phantom power', options: [[0, 'Off'], [1, 'On']], get: (d) => d[0], set: (d, v) => { d[0] = v; } }, sent = [], asked = []; let yes = false;
  const unit = {}, G = phantomGuard(unit, [p], (_p, d) => [[d[0]]], async (_t, text) => { asked.push(text); return yes; }, (_g, m) => sent.push(m)), d = Uint8Array.of(0, 5), E = { cur: Uint8Array.of(0, 5), base: Uint8Array.of(0, 1), unit: null };
  const g = { connected: true, objectData: { setup: d }, edits: { setup: E }, emit() {} }; G.opened(g); G.note(d);
  p.set(d, 1); assert.deepEqual(G.live(p, d, {}), []); assert.equal(d[0], 0, 'off until the answer'); await turn(); assert.equal(asked.length, 1); assert.equal(sent.length, 0); assert.equal(d[0], 0);
  yes = true; p.set(d, 1); G.live(p, d, {}); await turn(); assert.deepEqual(sent, [[[1]]]); assert.equal(d[0], 1); assert.equal(E.cur[0], 1); assert.equal(E.base[0], 1, 'no step of undo has it');
  p.set(d, 0); assert.equal(G.live(p, d, {}), undefined, 'off goes at once'); assert.equal(asked.length, 2); assert.equal(E.cur[0], 0); assert.equal(unit.power, 0);
});

// TC-Helicon VoiceTone Correct XT (js/devices/defs/tchelicon-voicetone-correct-xt.js), a pedal with a setup and no presets, against the simulator.
// Its own program runs in tchelicon-voicetone-small-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, findFeedback, M, resetFilters } from '../js/devices/defs/tchelicon-voicetone-correct-xt.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { u, P } = M, T = (t) => `Correct XT: ${t}`, open = () => { const sim = def.simulate(); Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0, power: undefined }); return { sim, ctx: { channel: 0, deviceId: 0, names: {}, loaded: new Set() }, put: (l) => l.flatMap((m) => sim.handle(Uint8Array.from(m))) }; };

test(T('only a setup, one message each way, no presets'), () => {
  const { put, sim } = open(); assert.deepEqual(def.objects.map((o) => o.key), ['setup']); assert.ok(def.identity(put([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]])[0]));
  for (const n of [0, 1]) assert.equal(u.parse(put([u.ask.preset(0, n)])[0]).code, 2); const s = u.initSetup(); u.setSetup(s, u.atSetup('warmth'), 1); const l = u.setupMessages(0, s); assert.equal(l.length, 1);
  assert.equal(u.parse(put(l)[0]).code, 1); assert.deepEqual(M.setupObject.fromSyx(put([u.ask.setup(0)])), s); assert.equal(put([u.msg(0x7f, 0x15, 0)]).length, 0); put([[0xc0, 2], [0xb0, 1, 9]]); assert.deepEqual(sim.state.setup, s); assert.match(def.describe(l[0]), /setup/);
});
test(T('what is never sent'), () => {
  const none = u.initPreset(); for (const m of [u.msg(0, 0x54, 1), u.msg(0, 0x7e, 1), u.msg(0, 0x50, 0, 1), u.headMessage(0, 1, none), u.valueMessage(0, 10, 9), u.valueMessage(0, 11, 900), u.valueMessage(0, 67, 1)]) assert.ok(def.skipOnSend(m), m.join()); for (const m of [...u.setupMessages(0, u.initSetup()), u.valueMessage(0, 10, 5)]) assert.equal(def.skipOnSend(m), null);
});
test(T('each control sends its own value'), () => {
  const { put, sim, ctx } = open(), s = u.initSetup(); M.unit.own = Uint8Array.from(s); assert.equal(P.setupParams.length, 11);
  for (const p of P.setupParams.filter((q) => q.label !== 'Phantom power')) for (const [v] of p.options) { writeParam(s, p, v); const l = M.liveSetup(p, v, s, ctx); assert.equal(l.length, 1); put(l); assert.equal(readParam(sim.state.setup, p), v, p.label); assert.ok(def.gapAfter(l[0]) > 0); }
});
test(T('a dump is the setup, and it goes back'), async () => {
  const { put, ctx } = open(), g = { ctx, client: { request: async (b, { collect }) => { put([b]).forEach((r) => collect(null, r)); } } }, spec = M.dumpSpec(g), plan = spec.plan(); assert.match(spec.text, /^The setup/); assert.deepEqual(plan.map((q) => q.label), ['Setup']); const d = await plan[0].read(); assert.deepEqual(M.setupObject.fromSyx([d]), u.initSetup()); assert.match(def.sendQuestion([d]).text, /the setup/);
});
test(T('Reset filters and Find feedback ask first'), async () => {
  const sent = [], said = []; let yes = false; const s = u.initSetup(), api = { g: { objectData: { setup: s } }, confirm: async (_t, x) => { said.push(x); return yes; }, toast: (t) => said.push(t), send: (m) => sent.push(u.parse(m)) }, was = findFeedback.wait; findFeedback.wait = 1;
  assert.equal(await resetFilters.run(api), false); assert.equal(sent.length, 0); yes = true; await resetFilters.run(api); assert.deepEqual(sent.splice(0).map((m) => [m.n, m.v]), [[67, 1], [67, 0]]);
  assert.equal(await findFeedback.run(api), false); assert.match(said.at(-1), /Manual/); assert.equal(sent.length, 0); u.setSetup(s, u.atSetup('manual'), 1); await findFeedback.run(api); assert.deepEqual(sent.map((m) => [m.n, m.v]), [[70, 1], [70, 0]]); findFeedback.wait = was;
});

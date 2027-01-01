// Analog Heat: the editor's messages, reads and stores against the OS 1.22 of both generations, run by tools/elektron/heat-run.mjs.
// Skips without the emulator and the firmware (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import { existsSync } from 'node:fs';
import def, { itemsIn, _test } from '../js/devices/defs/elektron-analog-heat.js';
import * as M from '../js/devices/defs/elektron-heat-data.js';
import { demoSound } from '../js/devices/defs/elektron-heat-sim.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const TOOL = new URL('../tools/elektron/heat-run.mjs', import.meta.url), R = existsSync(TOOL) ? await import(TOOL.href) : null, opt = { skip: !R?.have };
const [sound, settings] = def.objects, random = rng(122), pick = (n) => Math.floor(random() * n), ctx = { channel: 0, data: {} };
const setup = (more = {}) => { const d = M.initSettings(); for (const [k, v] of Object.entries({ paramIn: 1, pcIn: 1, ...more })) M.putSetting(d, M.SETTINGS.find((x) => x.key === k), v); return M.settingsDump(d); };
const list = (o) => (typeof o[0] === 'number' ? [o] : o), same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const wrong = (h, d) => M.VALUES.filter((x) => h.value(x.place) !== M.raw(d, x)).map((x) => `${x.key}: unit ${h.value(x.place).toString(16)}, editor ${M.raw(d, x).toString(16)}`);
/** The unit behind the editor's own requests, over USB. */
function connect(h) {
  const heard = new Set(), names = new Map(), g = asContext({ objectData: { sound: M.initSound() }, can: () => true, emit() {}, toast() {}, setSlotName: (_k, _b, i, n) => names.set(i + 1, n), names, transport: { on: () => () => {} } });
  g.client = {
    send: async (m) => { h.send(m, m[0] === 0xf0 ? 3e6 : 6e6); return h.answers(); },
    request: async (m, { match }) => { h.usb.length = 0; h.send(m, 1e6); for (let i = 0; i < 40; i++) { const a = h.answers().find((r) => match(null, r)); if (a) return { raw: a }; h.b.run(1e6); if (h.usb.length && h.usb.at(-1) !== 0xf7) h.b.run(2e6); } throw new Error('no answer'); },
  };
  g.ctx = { channel: 0, data: g.objectData, link: { can: ['reply'] } }; heard.clear(); return g;
}
function follows(h, name) {
  h.send(setup()); assert.ok(h.findEdit(M.editDump(M.initSound('EDIT~MARK')), 'EDIT~MARK'), `${name}: the sound playing`);
  const d = M.initSound('EDIT~MARK'); assert.deepEqual(wrong(h, d), []);
  let whole = 0;
  for (const p of sound.params) for (let i = 0; i < 3; i++) {
    const v = p.options ? p.options[pick(p.options.length)][0] : i === 0 ? p.max : pick(p.max + 1); writeParam(d, p, v);
    const out = sound.sendParam(p, v, d, ctx); if (out[0] === 0xf0) whole++;
    h.send(list(out), out[0] === 0xf0 ? 5e6 : 1e6); assert.deepEqual(wrong(h, d), [], `${name} ${p.key} ${v}`);
  }
  return whole;
}

test('MKII: every control reaches the sound playing exactly; whole presets too', opt, () => {
  const h = new R.Heat(R.MK2), whole = follows(h, 'MKII'); assert.ok(whole >= 12 && whole < 60, `${whole}`);
  for (let n = 1; n < 12; n++) { const d = demoSound(n); h.send(sound.sendAll.build(d), 5e6); assert.deepEqual(wrong(h, d), [], `demo ${n}`); }
});
test('the first generation: every control reaches the sound playing exactly', opt, () => { const h = new R.Heat(R.MK1); follows(h, 'mk I'); for (let n = 1; n < 6; n++) { const d = demoSound(n); h.send(sound.sendAll.build(d), 5e6); assert.deepEqual(wrong(h, d), []); } });

test('the unit draws its AMP page after a preset from the editor', opt, () => {
  const h = new R.Heat(R.MK2), d = demoSound(5), text = (k) => { const p = sound.params.find((x) => x.key === k); return formatParam(p, p.get(d)); };
  h.send(setup()); h.send(M.editDump(d), 8e6); h.words.length = 0; h.b.turn(0, 0); h.b.press(0, 1); h.b.run(6e6);
  assert.ok(text('drive')); assert.ok(h.words.includes('DRIVE'));
});

test('over USB: store presets (127 and 128 too), names, read back, arrange, dump and restore', opt, async () => {
  const h = new R.Heat(R.MK2, { usb: true }), g = connect(h); await g.client.send(setup());
  assert.equal((await _test.readList(g)).length, 0);
  const put = { 1: demoSound(1), 2: demoSound(2), 64: demoSound(3), 127: demoSound(4), 128: demoSound(5) };
  for (const n of [1, 2, 64, 127, 128]) { for (const m of sound.slots.store(0, n - 1, g.ctx, put[n])) await g.client.send(m); assert.ok(await sound.slots.stored({ g }, 0, n - 1, put[n]), `stored ${n}`); }
  assert.deepEqual((await _test.readList(g)).map((x) => [x.slot, x.name]), Object.entries(put).map(([n, d]) => [Number(n), M.nameOf(d)]));
  for (const n of Object.keys(put)) same(await _test.readSlot(g, Number(n)), put[n], `read ${n}`);
  await assert.rejects(_test.readSlot(g, 50), /050 is empty/);
  // the arrange dialog
  const api = { g, toasts: [], toast: (t) => api.toasts.push(t), confirm: async () => true, form: async () => api.next }, go = async (what, from, to) => { api.next = { what, from: String(from), to: String(to) }; await _test.arrange(api); };
  await go('copy', 1, 3); same(await _test.readSlot(g, 3), put[1]); await go('swap', 1, 2); same(await _test.readSlot(g, 1), put[2]); same(await _test.readSlot(g, 2), put[1]);
  await go('move', 3, 128); same(await _test.readSlot(g, 128), put[1]); await go('clear', 64, 1); assert.deepEqual((await _test.readList(g)).map((x) => x.slot), [1, 2, 127, 128]);
  // a complete dump, then back to a unit with other presets
  const parts = await Promise.all([]) && []; for (const s of await _test.dumpSpec(g).plan()) parts.push(await s.read());
  const msgs = parts.flatMap((b) => { const out = []; let a = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(b.slice(a, i + 1)); a = i + 1; } }); return out; });
  assert.deepEqual(itemsIn(msgs).map((x) => x.slot), [128, 1, 2, 127]);
  await go('clear', 128, 1); await go('clear', 127, 1); for (const m of msgs) { assert.ok(def.recognise(m)); await g.client.send(m); }
  same(await _test.readSlot(g, 128), put[1]); same(await _test.readSlot(g, 127), put[127]);
  // the slot list plays and edits
  assert.ok(h.findEdit(M.editDump(M.initSound('EDIT~MARK')), 'EDIT~MARK')); await g.client.send(sound.slots.recall(0, 126, ctx)); assert.deepEqual(wrong(h, put[127]), []);
  same(await sound.slots.fetch({ g }, 0, 0), put[2]); assert.deepEqual(wrong(h, put[2]), []);
  await g.client.send(M.slotDump(0, demoSound(9))); assert.equal((await _test.readList(g)).find((x) => x.slot === 3)?.name, M.nameOf(demoSound(9)));
});

test('the knobs of the unit move the editor, as controllers and as NRPN', opt, () => {
  for (const paramOut of [1, 0]) {
    const h = new R.Heat(R.MK2), g = asContext({ objectData: { sound: M.initSound('EDIT~MARK') }, ctx }), d = g.objectData.sound; h.send(setup({ encoder: 1, paramOut }), 6e6); assert.ok(h.findEdit(M.editDump(d), 'EDIT~MARK')); h.din.length = 0;
    const turn = (n, by) => { for (let i = 0; i < Math.abs(by) * 8; i++) { h.b.turn(n, Math.sign(by)); h.b.run(4e5); } h.b.run(3e6); };
    turn(0, 3); turn(1, -5); turn(2, -9); turn(3, 4); h.b.press(1, 0); h.b.run(3e6);
    assert.ok(h.din.length > 20); let m = []; for (const v of h.din) { if (v >= 0xf8) continue; if (v & 128) m = [v]; else m.push(v); if (m.length === 3) { _test.take(g, m); m = [m[0]]; } }
    assert.notEqual(M.raw(d, M.valueOf('drive')), 0x4000); assert.deepEqual(wrong(h, d), [], paramOut ? 'controllers' : 'NRPN');
  }
});

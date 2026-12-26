// Lexicon PCM70 (js/devices/defs/lexicon-pcm70.js): layout, values, messages, stores and translator, against the simulator. The unit's own software runs
// in lexicon-pcm70-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/lexicon-pcm70.js';
import * as M from '../js/devices/defs/lexicon-pcm70-format.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [program] = def.objects, list = (m) => (m == null ? [] : typeof m[0] === 'number' ? [m] : [...m]), same = (a, b, t) => assert.deepEqual([...a], [...b], t);
const P = (k) => T.params.find((p) => p.key === k);
function open(o = {}) {
  const sim = Object.assign(def.simulate(), {}), toasts = [], ctx = { channel: 0, data: {} }, send = (m) => sim.handle(Uint8Array.from(m)) ?? []; Object.assign(sim.state, o); T.unit.undo = [];
  const g = { ctx, demo: true, connected: true, channel: 0, entry: { id: 'lexicon-pcm70' }, emit() {}, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('No answer'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, toasts, ctx, send, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => list(l).forEach(send) } };
}
test('every effect: its settings fill their own places, and each one reaches the unit', () => {
  const u = open();
  for (const t of M.TYPE_LIST) {
    const slots = M.SETTINGS[t].map((s) => s.slot); assert.equal(new Set(slots).size, slots.length); assert.ok(Math.max(...slots) < 60);
    const d = M.startProgram(t, 'TEST'); u.api.send(program.sendAll.build(d, u.ctx)); same(u.sim.state.playing, d);
    for (const p of T.params.filter((x) => x.pcm)) { const w = { ...p, ...p.dynamic?.(d) }; if (w.hidden) continue; const v = w.options ? w.options.at(-1)[0] : w.max; writeParam(d, p, v); for (const m of list(program.sendParam(p, readParam(d, p), d, u.ctx))) { assert.equal(def.neverSend(Uint8Array.from(m)), ''); u.send(m); } }
    same(u.sim.state.playing, d, `type ${t}`); same(program.decode(Uint8Array.from(u.send(program.request(u.ctx))[0])), d);
  }
});
test('the setting of all voices moves them by the same step, there and back', () => {
  const d = M.startProgram(5), all = P('t5n20'), one = P('t5n21'); writeParam(d, one, 660); const was = d.slice(); const shown = () => one.dynamic(d).options.at(-1); writeParam(d, all, 188); assert.deepEqual(shown(), [848, '>936 ms']); writeParam(d, all, -315); assert.deepEqual(shown(), [345, '<0.00 ms']); writeParam(d, all, 0); same(d, was);
});
test('values read as on the unit', () => {
  const text = (t, n, v, f = () => {}) => { const d = M.startProgram(t); f(d); return M.textOf(M.settingOf(t, n), v, d); };
  assert.deepEqual([text(4, 0, 512), text(4, 1, 461), text(4, 11, 495), text(4, 11, 529), text(4, 41, 462), text(4, 4, 513), text(6, 21, 475), text(6, 21, 549), text(14, 3, 531), text(10, 4, 528)], ['50 % wet', '-90 dB', 'Off', '-0.5 dB', '50 L', '1 voice T', 'D♭ 1', 'E♭ 7', '600 ms', 'Infinite']);
  assert.equal(text(7, 11, 496, (d) => M.setWord(d, 3, 488)), '0.04 s'); assert.equal(text(7, 11, 527, (d) => M.setWord(d, 3, 512)), '36 s'); assert.equal(text(8, 41, 706, (d) => M.setWord(d, 3, 531)), '>14.5 ms'); assert.equal(text(12, 21, 524, (d) => M.setWord(d, 17, 448)), '>11/24 beat');
});
test('another effect starts anew and keeps the name; patches show what they reach', () => {
  const u = open(), d = M.startProgram(4, 'MY NAME'), type = P('type'); d[M.SRC] = 3; assert.equal(P('dst0').dynamic(d).hidden, false); writeParam(d, type, 8); u.api.send(type.send(8, u.ctx, d)); same(u.sim.state.playing, d);
  assert.deepEqual([d[0], M.nameOf(d), P('dst0').dynamic(d).hidden, P('t8n3').dynamic(d).hidden, P('t4n4').dynamic(d).hidden], [8, 'MY NAME', true, false, true]);
  assert.equal(P('amt0').get(d), 1); for (const v of [-128, -1, 1, 128]) { P('amt0').set(d, v); assert.equal(P('amt0').get(d), v); }
  P('src0').set?.(d, 1); d[M.SRC] = 1; assert.ok(P('dst0').dynamic(d).options.some(([, t]) => t === '0.3 Size')); program.nameField.set(d, 'new-name 1'); assert.equal(program.nameField.get(d), 'NEW NAME 1');
  program.nameField.send(d, u.ctx).forEach(u.send); assert.equal(M.nameOf(u.sim.state.playing), 'NEW NAME 1');
});
test('registers: a store is read back and can be put back; an empty one and a protected memory are told', async () => {
  const u = open(), d = M.startProgram(9, 'KEEP'), was = u.sim.state.registers[30].slice(), msgs = program.slots.store(0, 30, u.ctx, d); assert.match(program.slots.storeQuestion(0, 30, u.ctx, d), /register 3\.0/); assert.match(def.sendQuestion(msgs).text, /^Replace 1 register /);
  await def.beforeWrite(u.api, msgs); u.api.send(msgs); assert.equal(await program.slots.stored(u.api, 0, 30, d), true); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); same((await program.slots.fetch(u.api, 0, 30)).slice(3), d.slice(3)); assert.equal(M.nameOf(u.sim.state.playing), 'KEEP');
  assert.equal(T.putBack.available(), true); await T.putBack.run(u.api); same(u.sim.state.registers[30], was); await assert.rejects(program.slots.fetch(u.api, 0, 30), /3\.0 is empty/);
  u.sim.state.protected = true; u.api.send(msgs); assert.equal(await program.slots.stored(u.api, 0, 30, d), false); assert.deepEqual((await def.afterSend(u.api, msgs)).lost, ['Register 3.0']);
  const names = []; await program.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[0], names[49]], [50, 'DEMO 1', '(empty)']);
  const far = M.startProgram(5); M.setWord(far, 18, 1300); M.setWord(far, 19, 445); const kept = M.parse(program.slots.store(0, 1, u.ctx, far)[0]).data; assert.deepEqual([M.word(kept, 18), M.word(kept, 19), kept[2]], [1023, 445, 1]);
});
test('factory programs: names of both softwares, read by program change, the wrong list told', async () => {
  const u = open(); assert.deepEqual(M.TYPE_LIST.map((t) => [3, 2].map((sw) => M.PRESETS[sw].some((p) => p[2] === t))).flat().filter((x) => !x).length, 1, 'only 2.0 has no inverse room');
  const d = await program.slots.fetch(u.api, 1, 35); assert.equal(M.nameOf(d), 'BRASS PLATE'); assert.equal(program.slots.slotLabel(1, 35), '5.2'); await assert.rejects(program.slots.fetch(u.api, 2, 0), /plays "MOD WOBBLE", not "CHORUS"/); u.sim.state.fix = false; await assert.rejects(program.slots.fetch(u.api, 1, 5), /PGM CHNG to FIX/);
});
test('what can stop the unit is never sent, and other makers are not recognised', () => {
  const d = M.startProgram(4), bad = M.dumpMessage(d), type = d.slice(), empty = new Uint8Array(M.SIZE); bad[341] ^= 1; type[0] = 15;
  for (const m of [bad, bad.slice(0, 200).concat(0xf7), M.dumpMessage(type), M.dumpMessage(empty), M.dumpMessage(empty, 3), M.dumpMessage(d, 51), M.settingMessage(9, 1), M.settingMessage(104, 1), M.settingMessage(60, 71), [0xf0, 6, 0, 0x50, 1, 2, 0xf7]]) assert.ok(def.neverSend(Uint8Array.from(m)), m.slice(0, 8).join());
  assert.match(def.skipOnSend(Uint8Array.from(M.dumpMessage(empty, 3))), /empty/); assert.equal(def.neverSend(Uint8Array.from(M.dumpMessage(d, 3))), ''); assert.equal(def.skipOnSend(Uint8Array.from(M.dumpMessage(d, 3))), null);
  for (const h of [[0xf0, 6, 1, 0], [0xf0, 7, 0, 0], [0xf0, 0, 6, 0]]) { const m = M.dumpMessage(d); h.forEach((v, i) => { m[i] = v; }); assert.equal(def.recognise(Uint8Array.from(m)), false); }
  same(def.rewriteOnSend(Uint8Array.from(M.dumpMessage(d, 3, 5)), { channel: 0 })[0], M.dumpMessage(d, 3));
});
test('files and the translator', () => {
  const u = open(), msgs = [0, 1, 30].map((r) => Uint8Array.from(u.send(M.requestMessage(r))[0])), items = def.libraryItems([...msgs, Uint8Array.from(program.toSyx(program.init(), u.ctx))]); assert.deepEqual(items.map((i) => i.key), ['r0', 'r1', 'p2']); assert.match(def.describe(msgs[2]), /3\.0 \(empty\)/);
  for (const t of M.TYPE_LIST) { const d = M.startProgram(t, 'SAME'); same(program.fromCommon(program.toCommon(d)).data, d); assert.ok(Object.keys(program.toCommon(d).effects).length); }
  const make = (effects) => program.fromCommon({ name: 'Echo é 1', effects }).data; const hall = make({ reverb: { type: 'Hall', seconds: 2.4, preDelayMs: 40, level: 0.5 } }); assert.deepEqual([hall[0], M.textOf(M.settingOf(7, 11), M.word(hall, 11), hall), M.word(hall, 0), M.nameOf(hall)], [7, '2.3 s', 512, 'ECHO E 1']);
  assert.deepEqual([{ reverb: { type: 'Plate' } }, { reverb: { type: 'Gate' } }, { delay: { ms: 400, feedback: 0.3 } }, { chorus: { depth: 0.5 }, delay: { ms: 200 } }, {}].map((e) => make(e)[0]), [9, 14, 5, 4, 4]); assert.equal(program.toCommon(make({ delay: { ms: 400, feedback: 0.3 } })).effects.delay.ms, 400);
});

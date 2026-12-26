// Lexicon Reflex (js/devices/defs/lexicon-reflex.js): values, messages, registers, presets, links, translator, against the simulator.
// The unit's own OS runs in lexicon-reflex-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as R from '../js/devices/defs/lexicon-reflex.js';
import * as L from '../js/devices/defs/lexicon-lxp1.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [obj] = def.objects, par = (k) => R.params.find((p) => p.key === k), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
const text = (d, k) => { const p = view(par(k), d), v = readParam(d, p); return p.options ? p.options.find(([x]) => x === v)?.[1] : p.format ? p.format(v) : v; };
/** A simulated unit; `bend(message)` true: that message is lost. */
function open(bend = () => false) {
  const sim = def.simulate(), entries = [], toasts = [], sent = [], ctx = { channel: 0 };
  const send = (m) => { sent.push(Array.from(m)); return bend(m) ? [] : sim.handle(Uint8Array.from(m)) || []; };
  const g = { ctx, entry: { id: 'lexicon-reflex' }, emit() {}, host: { library: { put: async (e) => entries.push(e) } }, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  R.unit.saved = false; R.unit.undo = [];
  return { sim, entries, toasts, sent, ctx, send, api: { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send), setData(d) { this.data = d; } } };
}

test('the numbers are the unit\'s, with the real values', () => {
  const d = R.startSetup(1, 'Test'); L.setWord(d, 1, 0x9f80); L.setWord(d, 6, 0x7f80); L.setWord(d, 3, 0x4000); L.setWord(d, 5, 0xbf00);
  assert.deepEqual(['a1w1', 'a1w6', 'a1w3', 'a1w5', 'a1w2', 'a1w9'].map((k) => text(d, k)), ['64 (129 ms)', '-1 (-1%)', '-8', '64 (71 m)', '128 (100%)', '1 (40 ms)']);
  L.setWord(d, 1, 0x9fff); assert.equal(text(d, 'a1w1'), '64 (131 ms), exact 9FFFh', 'a value between two steps keeps its bytes');
  const c = R.startSetup(8); L.setWord(c, 1, 0xf700); assert.equal(text(c, 'a8w1'), '120 (1499 ms)'); L.setWord(c, 9, 0xb400); assert.equal(text(c, 'a8w9'), '14 (whole note)');
  for (const a of R.ALGS) { assert.equal(new Set(a.items.map((i) => i.w)).size, a.items.length, a.name); for (const it of a.items) { const o = par(`a${a.v}w${it.w}`).options; assert.equal(new Set(o.map(([w]) => w)).size, o.length); assert.equal(o.length, it.max + (it.bi ? it.n : 0), `${a.name} ${it.name}`); for (const [w, t] of o) assert.equal(Number.parseInt(t, 10), R.numberOf(it, w)); } }
});

test('only the chosen algorithm\'s parameters show; the Destination list follows it', () => {
  for (const a of R.ALGS) { const d = R.startSetup(a.v), shown = R.params.filter((p) => p.group === 'Parameters' && !view(p, d).hidden); assert.deepEqual(shown.map((p) => p.label), a.items.map((i) => i.name)); assert.deepEqual(view(par('dest0'), d).options.map(([, t]) => t), ['None', ...a.items.map((i) => i.name)]); }
});

test('messages: each control writes what the unit reads', () => {
  const u = open(); for (const a of R.ALGS) { u.send(L.setupMessage(R.startSetup(a.v))); const d = R.startSetup(a.v); for (const p of R.params) { const v = view(p, d); if (v.hidden || p.key === 'alg' || p.group === 'Words (exact)') continue; const x = v.options[1][0]; writeParam(d, v, x); p.after?.(d); u.send(obj.sendParam(p, x, d, u.ctx)); } assert.deepEqual(u.sim.state.setup, d, a.name); }
  assert.deepEqual(R.presetMessage(6), [0xf0, 6, 2, 0x50, 0x40, 0, 0, 8, 6, 0xf7]); assert.equal(def.recognise(R.presetMessage(6)), true); assert.equal(def.recognise([0xf0, 6, 5, 0, 0xf7]), false);
});

test('Flanger: Negative Feedback sets both feedbacks; a Send keeps them as they are', () => {
  const d = R.startSetup(3); L.setWord(d, 0, 0x9100); par('a3w0').after(d); assert.deepEqual([L.wordOf(d, 3), L.wordOf(d, 6)], [0x6f00, 0x6b00]);
  L.setWord(d, 3, 0x9000); const u = open(); u.send(L.setupMessage(R.startSetup(3))); obj.sendAll.build(d, u.ctx).forEach(u.send); assert.deepEqual(u.sim.state.setup, d); assert.equal(R.loadMessages(R.startSetup(4)).length, 1);
});

test('presets: read without losing the sound', async () => {
  const u = open(), was = u.sim.state.setup.slice(), d = await obj.slots.fetch(u.api, 1, 11); assert.equal(d[0], 3); assert.deepEqual(u.sim.state.setup, was); u.send(obj.slots.recall(1, 7, u.ctx)[0]); assert.equal(u.sim.state.setup[0], 7);
});

test('registers: a store has a question, a backup, a check and Put back', async () => {
  const u = open(), d = R.startSetup(5, 'Mine'), msgs = obj.slots.store(0, 4, u.ctx, d); assert.match(obj.slots.storeQuestion(0, 4, u.ctx, d), /"Mine" in register 5.*replaces/); assert.match(def.sendQuestion(msgs), /register 5/); assert.equal(def.sendQuestion([L.setupMessage(d)]), null);
  assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.entries.length, 1); assert.equal(L.parse(u.entries[0].bytes).kind, 'all'); msgs.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); assert.equal(await obj.slots.stored(u.api, 0, 4, d), true);
  const put = obj.actions[0]; assert.equal(put.available(), true); await put.run(u.api); assert.equal(L.nameOf(u.sim.state.registers[4]), 'DEMO 5'); assert.equal(put.available(), false);
  const names = []; await obj.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[127], 'DEMO 128');
  let lose = true; const v = open((m) => m[3] >> 4 === 1 && lose && !(lose = false)); v.api.g.client.send(msgs[0]); assert.deepEqual(await def.afterSend(v.api, msgs), { lost: [], unread: [] }); assert.equal(L.nameOf(v.sim.state.registers[4]), 'Mine', 'sent once more');
});

test('all registers: a question, one message to undo it, a long pause', async () => {
  const u = open(), all = L.allMessage(Uint8Array.from(u.sim.state.registers.flatMap(() => Array.from(R.startSetup(2, 'X'))))); assert.match(def.sendQuestion([all]), /all 128 registers/); await def.beforeWrite(u.api, [all]); u.send(all); await def.afterSend(u.api, [all]); await obj.actions[0].run(u.api); assert.equal(L.nameOf(u.sim.state.registers[9]), 'DEMO 10');
  assert.ok(def.gapAfter(all) >= 18000); assert.ok(def.gapAfter(L.registerMessage(0, R.startSetup(1))) >= 1100); assert.equal(def.gapAfter(L.paramMessage(1, 0x8000)), 0);
});

test('empty registers: named, not opened, not stored, not in files', async () => {
  const u = open(), none = new Uint8Array(49).fill(0x7f); u.sim.state.registers[7] = none; await assert.rejects(obj.slots.fetch(u.api, 0, 7), /empty/); assert.throws(() => obj.slots.store(0, 1, u.ctx, none), /empty/); const names = []; await obj.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[7], '(empty)');
  assert.equal(def.libraryItems([Uint8Array.from(L.allMessage(Uint8Array.from(u.sim.state.registers.flatMap((r) => Array.from(r)))))]).length, 127);
});

test('translator: exact for the Reflex, LXP-1 setups as the unit takes them, anything else by its effects', () => {
  for (const a of R.ALGS) { const d = R.startSetup(a.v, 'T'), c = obj.toCommon(d); assert.deepEqual(obj.fromCommon(c).data, d); delete c.extra; const back = obj.fromCommon(c, R.startSetup(1, 'Keep')); assert.ok(R.isSetup(back.data)); assert.equal(L.nameOf(back.data), 'Keep'); if (![4, 5].includes(a.v)) assert.equal(back.data[0], a.v, a.name); }
  const x = L.startSetup(4, 'OLD'), r = obj.fromCommon({ extra: { family: 'lexicon-lxp1', data: Array.from(x) } }); assert.deepEqual(r.data, x); assert.match(JSON.stringify(r.report), /LXP-1/);
});

// Yamaha REV500: controllers, bulk blocks, Store what plays, Put back, dump, files, against a simulator from the same manual (docs/devices/yamaha-rev500.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, ROWS, block, request, parse, programName, _test as T } from '../js/devices/defs/yamaha-rev500.js';
import { checkPage, checkDemo, ccs } from './helpers/cc-unknown.js';

const [O] = def.objects, run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' '), split = (l) => l.map((x) => Uint8Array.from(x));
function open(form = {}) {
  const sim = def.simulate(), sent = [], entries = [], toasts = [], asked = [], send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)) ?? []; };
  const g = { entry: { id: 'yamaha-rev500' }, ctx: { channel: 0, settings: {} }, emit() {}, host: { library: { put: async (e) => entries.push(e) } }, client: { send: async (m) => { send(m); }, request: async (m, { match }) => { for (const r of send(m)) if (match(null, r)) return { raw: r }; throw new Error('no answer'); } } };
  T.session.pause = 0; T.session.undo = []; return { sim, st: sim.state, sent, entries, toasts, asked, send, g, api: { g, ctx: g.ctx, toast: (t) => toasts.push(t), confirm: async () => true, form: async (...a) => { asked.push(a); return form; } } };
}
const action = (label) => O.actions.find((a) => a.label === label);

test('the controllers of the manual, once each', () => assert.deepEqual(ccs(ROWS), [...run(12, 31), ...run(70, 83)]));
test('"?", messages, exact translation; help on every setting; a note on every card of one effect type', () => { checkPage(O); checkDemo(def); assert.ok(def.fromDocs); for (const r of ROWS) assert.ok(r.help); assert.deepEqual([...new Set(ROWS.map((r) => r.group))].slice(1), Object.keys(O.groupInfo)); });
test('blocks and requests: the frames of the manual', () => {
  assert.equal(hex(request(2, 'M', 7)), 'f0 43 22 7e 4c 4d 20 20 38 41 39 39 4d 07 f7'); assert.equal(hex(request(0, 'T')), 'f0 43 20 7e 4c 4d 20 20 38 41 39 39 54 01 f7'); assert.equal(hex(request(0, 'S')), 'f0 43 20 7e 4c 4d 20 20 38 41 39 39 53 20 f7');
  for (const [kind, n, count, size] of [['M', 5, '00 48', 62], ['T', 0, '02 0a', 256], ['S', 0, '00 4c', 66]]) { const b = block(3, kind, n, run(1, size).map((x) => x & 15)); assert.equal(hex(b.slice(0, 6)), `f0 43 03 7e ${count}`); assert.equal(b.length, size + 18); assert.equal(Array.from(b.slice(6, -1)).reduce((a, x) => a + x) & 127, 0); const m = parse(b); assert.equal(m.what, 'block'); assert.equal(m.kind, kind); const bad = Uint8Array.from(b); bad[20] ^= 1; assert.equal(parse(bad).what, 'broken'); }
  assert.deepEqual([1, 25, 26, 51, 100].map(programName), ['HALL 1', 'HALL 25', 'ROOM 1', 'PLATE 1', 'SPECIAL 25']); assert.equal(parse([0xf0, 0x43, 0, 0x7e, 0, 10, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x39, 0x37, 0x33, 0x4d, 0, 0, 0, 0xf7]), null, 'another Yamaha unit');
});
test('Store what plays: the same bytes in the chosen place, a copy first, Put back', async () => {
  const u = open({ n: '30' }), was = [...u.st.user[29]]; u.send([0xb0, 13, 99]); const now = [...u.st.buffer]; assert.equal(action('Put back').available(), false); await action('Store what plays...').run(u.api); assert.deepEqual(u.st.user[29], now); assert.match(u.toasts[0], /ROOM 5/); assert.match(u.entries[0].name, /ROOM 5/); assert.deepEqual(parse(u.entries[0].bytes).data, was); assert.equal(u.st.user.filter((x) => x === now).length, 0);
  assert.equal(action('Put back').available(), true); await action('Put back').run(u.api); assert.deepEqual(u.st.user[29], was); assert.equal(action('Put back').available(), false);
  const no = open(null); await action('Store what plays...').run(no.api); assert.ok(no.sent.every((m) => parse(m).what === 'request'), 'Cancel writes nothing');
});
test('a wrong checksum from the unit, or no answer: nothing is written', async () => {
  const u = open({ n: '1' }), h = u.sim.handle; u.sim.handle = (m) => (h(m) ?? []).map((r) => { const b = Uint8Array.from(r); b[b.length - 2] ^= 1; return b; }); await assert.rejects(action('Store what plays...').run(u.api), /MIDI channel/); assert.ok(u.sent.every((m) => parse(m).what === 'request'));
  const v = open(), k = v.sim.handle; v.sim.handle = (m) => (parse(m)?.what === 'block' ? [] : k(m)); assert.deepEqual((await def.afterSend(v.api, [block(0, 'M', 3, new Array(62).fill(1))])).lost, ['user program HALL 3']);
});
test('the complete dump and back; what a file never sends', async () => {
  const u = open(), got = []; for (const s of await T.dumpSpec(u.g).plan()) got.push(await s.read()); assert.equal(got.length, 102); const msgs = split(got), before = JSON.stringify([u.st.user, u.st.table, u.st.system]); assert.ok(msgs.every((m) => def.recognise(m) && !def.skipOnSend(m))); assert.deepEqual(def.libraryItems(msgs).slice(98).map((x) => x.label), ['User program SPECIAL 24', 'User program SPECIAL 25', 'Program change table', 'System settings']);
  u.st.user = u.st.user.map(() => new Array(62).fill(0)); u.st.table = new Array(256).fill(0); u.st.system = new Array(66).fill(0); assert.equal(await def.beforeWrite(u.api, msgs), true); msgs.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, msgs), { lost: [], unread: [] }); assert.equal(JSON.stringify([u.st.user, u.st.table, u.st.system]), before); assert.match(def.sendQuestion(msgs).text, /100 user programs and the program change table and the system settings/); assert.match(def.sendQuestion(msgs).more, /MIDI channel/); assert.equal(def.sendQuestion([[0xb0, 13, 1]]), null);
  const no = (m, t) => assert.match(def.skipOnSend(m) ?? 'sent', t), data = new Array(62).fill(0), bad = block(0, 'M', 1, data); bad[30] ^= 1; no(bad, /damaged/); no(block(0, 'M', 0, data), /edit buffer/); no([0xf0, 0x43, 0x10, 0x1e, 6, 0, 1, 0, 0, 0, 0, 0xf7], /not documented/); no(request(0, 'S'), /request/); no([0xff], /reset/); no(block(0, 'M', 101, data), /damaged/);
  assert.deepEqual(def.rewriteOnSend(block(0, 'M', 4, data), { channel: 6, settings: {} }), [block(6, 'M', 4, data)]); assert.equal(def.rewriteOnSend(block(6, 'M', 4, data), { channel: 6, settings: {} }), null);
});

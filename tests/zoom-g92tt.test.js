// Zoom G9.2tt (js/devices/defs/zoom-g92tt.js): the patch, messages, controls, live edits, storing, files, translator, against the simulator.
// The unit's own program runs in zoom-g92tt-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, params, toCommon, fromCommon, placeText, harmful, demoPatch } from '../js/devices/defs/zoom-g92tt.js';
import * as F from '../js/devices/defs/zoom-g92tt-format.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const [P] = def.objects, range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), typeAt = (n, name) => F.typesOf(n).findIndex((t) => t.name === name);
T.timing.settle = 0;
function open() {
  const sim = def.simulate(), entries = [], sent = [], toasts = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { connected: true, entry: { id: 'zoom-g92tt' }, get ctx() { return { channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, b, i, t) { g.slotNames[`${b}:${i}`] = t; }, setBusy() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, toasts, send, g, api: { g, get ctx() { return g.ctx; }, toast: (t) => toasts.push(t), confirm: async () => true } };
}
const SOUND = () => { const d = F.initPatch('Test #1'); for (const [n, t, ch] of [[2, 'Phaser'], [5, 'RAT', 0], [5, 'Z Stack', 1], [8, 'ModDelay'], [9, 'Echo'], [10, 'Spring']]) { F.setType(d, n, typeAt(n, t), ch); F.setField(d, n, 0, 1, ch); } F.setTarget(d, 5, 40); return d; };

test('messages: two halves and a CRC-32, seven bits, damaged ones are found', () => {
  const d = SOUND(), a = F.patchMessage(42, d), e = F.editMessage(d); assert.equal(a.length, 268); assert.equal(e.length, 153); same(F.parse(a).data, d); assert.equal(F.parse(a).n, 42); same(F.parse(e).data, d); same(F.value(9, 2, 5010), [0xf0, 0x52, 0, 0x42, 0x31, 9, 2, 5010 & 127, 39, 0xf7]); assert.equal(F.crc(new TextEncoder().encode('123456789')), 0x340bc6d9);
  const bad = Uint8Array.from(a); bad[30] ^= 1; for (const x of [bad, a.slice(0, 200), F.msg(0x31, 1), F.msg(0x28, 1, 2)]) assert.notEqual(F.parse(x)?.what, 'patch'); assert.equal(F.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/);
});
test('messages that could harm the unit never go out', () => { for (const op of [1, 3, 5, 7, 0x40, 0x7f]) { assert.match(harmful(F.msg(op, 0)), /update/); assert.match(def.skipOnSend(F.msg(op, 0)), /damage/); } assert.match(harmful(F.patchMessage(100, SOUND())), /settings/); for (const m of [F.patchMessage(99, SOUND()), F.OPEN, F.START, F.editMessage(SOUND()), F.value(1, 0, 1)]) assert.equal(harmful(m), null); assert.match(harmful([0xff]), /reset/); });
test('fields: every value of every bit field stays in its place, both channels', () => {
  for (const M of F.MODULES) for (const ch of M.two ? [0, 1] : [0]) for (const f of range(8)) { const size = F.spot(M.n, f, ch)[2]; if (!size || (ch && f > (M.n === 6 ? 7 : M.n === 5 ? 5 : 2)) || (M.two && f === 1 && M.n === 6)) continue; const d = new Uint8Array(F.SIZE), top = 2 ** size - 1; F.setField(d, M.n, f, top, ch); assert.equal(F.field(d, M.n, f, ch), top); assert.equal(d.reduce((a, v) => a + v.toString(2).replace(/0/g, '').length, 0), size); F.setField(d, M.n, f, 0, ch); assert.ok(d.every((v) => !v)); }
});
test('fit limits values that no type has and keeps the unknown bytes', () => { const d = new Uint8Array(F.SIZE).fill(255), f = F.fit(d); same(F.fit(f), f); assert.equal(f[64], 255); assert.equal(f[41], 255); assert.ok(f[F.OFF.tempo] <= 210); assert.equal(F.nameOf(f), ''); for (const M of F.MODULES) assert.ok(F.typeOf(f, M.n) < M.types.length); });

test('values as text, and typed text finds its value', () => {
  for (const p0 of params.filter((p) => p.parse)) for (const v of p0.max > 200 ? [0, 1, 500, p0.max - 1, p0.max].filter((x) => x <= p0.max) : range(p0.max + 1)) assert.equal(p0.parse(formatParam(p0, v)), v, `${p0.key} ${v} ${formatParam(p0, v)}`);
  const text = (id, v) => T.textOf(F.P[id][1], v); assert.equal(text('time5', 359), '360 ms'); assert.equal(text('time5', 5000), '16th note'); assert.equal(text('time5', 5022), 'Quarter x 16'); assert.equal(text('rate', 51), '32nd note'); assert.equal(text('rate', 78), 'Quarter x 20'); assert.equal(text('pan', 0), 'L50'); assert.equal(text('bass', 24), '+12 dB'); assert.equal(T.parser(F.P.time5[1])('9999'), 4999);
});
test('a value goes alone when the unit takes it, else the whole patch goes', () => {
  const d = SOUND(); T.unit.behind = false; const what = (key) => { const p = T.by(key), m = P.sendParam(p, 0, d, {}); same(m[0], F.OPEN); return F.parse(m[1]).what; }; assert.equal(what('wah2rate'), 'value'); assert.equal(what('wahType'), 'edit'); assert.equal(what('amp1gain2'), 'value'); assert.equal(what('ampB1gain2'), 'edit'); F.setField(d, 2, 0, 0); assert.equal(what('wah2rate'), 'edit'); assert.equal(what('wahOn'), 'value'); assert.equal(what('arrmWave'), 'edit'); assert.equal(what('ped3Target'), 'value');
});
test('live: every control of every type, the simulator holds what the page shows', () => {
  const u = open(); let d = SOUND(); P.sendAll.build(d).forEach(u.send); const put = (key, v) => { const p = T.by(key); writeParam(d, p, v); P.sendParam(p, v, d, {}).forEach(u.send); same(u.st.edit, d, `${key} ${v}`); };
  for (const c of T.cards) { if (c.M.two) put('channel', c.ch); put(`${c.key}On`, 1); for (const t of range(c.M.types.length)) { if (c.M.types.length > 1) put(`${c.key}Type`, t); for (const p of params.filter((q) => q.group === c.group && !/On$|Type$/.test(q.key)).map((q) => view(q, d)).filter((q) => !q.hidden)) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) put(p.key, v); } }
  for (const p0 of params.filter((q) => ['pedals', 'auto'].includes(q.section))) { const p = view(p0, d); if (!p.hidden) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.max, p.min]) put(p.key, v); } d = null;
});
test('a new type: first values, and its pedals go to the first target of the type', () => {
  const d = SOUND(), x = F.TARGETS.findIndex((t) => t.n === 2 && t.label.includes('Phaser') && t.short === 'Rate'); F.setTarget(d, 0, x); writeParam(d, T.by('wahType'), typeAt(2, 'PedalCry')); const now = F.TARGETS[F.targetOf(d, 0)]; assert.equal(now.t, typeAt(2, 'PedalCry')); assert.equal(now.short, 'Frequency'); assert.equal(F.field(d, 2, 3), 14);
  const list = view(T.by('ped0Target'), d).options.map((o) => o[1]); assert.ok(list.includes('Volume') && list.some((l) => l.includes('PedalCry')) && !list.some((l) => /Phaser/.test(l))); assert.ok(!view(T.by('arrmTarget'), d).options.some((o) => o[1] === 'ARRM speed')); assert.equal(F.TARGETS.length, 253);
});
test('the page follows the unit: single values, a whole patch', () => { const d = SOUND(); P.sendAll.build(d); const o = P.receive(F.value(9, 3, 33), d); assert.equal(F.field(o, 9, 3), 33); assert.equal(P.receive(F.value(9, 3, 33), o), null); assert.equal(P.receive(F.askPatch(1), d), null); same(P.receive(F.editMessage(o), d), o); assert.equal(P.receive(F.value(40, 0, 0), d), null); });

test('patches: names, places, Edit plays them', async () => {
  const u = open(), names = []; await P.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 28); assert.equal(names[3], F.nameOf(u.st.preset[3])); same(await P.slots.fetch(u.api, 0, 7), u.st.user[7]); same(u.st.edit, u.st.user[7]); assert.equal(T.unit.target, 7); u.st.edit = demoPatch(20); same(await P.fetch(u.api), u.st.user[7]); same(u.st.edit, demoPatch(20), 'Get from device changes nothing on the unit');
  const d = Uint8Array.from(u.st.user[7]), turn = (v) => { writeParam(d, T.by('level'), v); return P.sendParam(T.by('level'), v, d, {}); }; assert.equal(P.receive(F.value(0, 5, 1), d), null); turn(9).forEach(u.send); same(u.st.edit, d, 'the first change sends all'); assert.equal(F.parse(turn(10)[1]).what, 'value'); P.receive([0xc0, 5], d); assert.equal(F.parse(turn(11)[1]).what, 'edit');
 
  assert.deepEqual([0, 49, 50, 99, 100, 127].map(placeText), ['U0-1', 'U9-5', 'u0-1', 'u9-5', 'A0-1', 'A5-3']); u.sim.handle = () => []; await assert.rejects(() => P.fetch(u.api), /EXIT/);
});
test('store: all patches go together, one changes; the backup, Put back', async () => {
  const u = open(), was = u.st.user.map((x) => Array.from(x)), msgs = P.slots.store(0, 12, {}, SOUND()); assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(msgs.length, 0); u.st.user.forEach((x, n) => same(x, n === 12 ? SOUND() : was[n])); assert.equal(u.entries.length, 1); same(u.entries[0].bytes, F.patchMessage(12, was[12])); assert.equal(await P.slots.stored(u.api, 0, 12, SOUND()), true); assert.match(u.toasts.at(-1), /EXIT/);
  const starts = () => u.sent.filter((m) => m[4] === 0x12).length, n = starts(); await def.beforeWrite(u.api, P.slots.store(0, 12, {}, SOUND())); assert.equal(starts(), n); assert.equal(await T.putBack.run(u.api), true); same(u.st.user[12], was[12]); assert.throws(() => P.slots.store(1, 0, {}, SOUND()), /presets/); assert.match(P.slots.storeQuestion(0, 12, {}, SOUND()), /U2-3.*BulkDumpRx/);
});
test('store: the page is not open, or the transfer stops: nothing changes and the person is told', async () => {
  for (const [when, re] of [[(m) => m[4] === 0x12, /not ready.*Nothing is changed/], [(m) => m[4] === 0x21 && m[5] === 40, /stopped at patch U8-1/]]) { const u = open(), was = u.st.user.map((x) => Array.from(x)), own = u.sim.handle; u.sim.handle = (m) => (when(m) ? [] : own(m)); await assert.rejects(() => def.beforeWrite(u.api, P.slots.store(0, 3, {}, SOUND())), re); u.st.user.forEach((x, n) => same(x, was[n])); assert.equal(u.sent.at(-1)[4], 0x1f); }
});
test('files: a complete dump, items, the question, one message for each place', async () => {
  const u = open(), plan = T.dumpSpec(u.g).plan(), msgs = []; for (const s of plan) msgs.push(await s.read()); assert.equal(msgs.length, 100); const items = def.libraryItems(msgs); assert.equal(items[7].label, 'Patch U1-3'); assert.equal(items[7].name, F.nameOf(u.st.user[7])); assert.match(def.sendQuestion(msgs).text, /100 patches.*BulkDumpRx/); assert.equal(def.sendQuestion([F.OPEN, F.editMessage(SOUND())]), null);
  const tidy = def.tidySend([F.patchMessage(1, SOUND()), F.OPEN, F.patchMessage(1, demoPatch(4))]); assert.equal(tidy.length, 2); same(F.parse(tidy[1]).data, demoPatch(4)); same(P.fromSyx([P.toSyx(SOUND(), {})]), SOUND()); assert.equal(def.recognise(msgs[0]), true); assert.equal(def.isRequest(F.askPatch(1)), true); assert.match(def.describe(F.value(26, 0, 1)), /amp channel/); assert.match(def.describe(F.value(19, 0, 1)), /up and down, target 2/);
});
test('translator: exact for itself, the same effects for others', () => {
  const d = SOUND(), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const back = fromCommon(c), b = back.data, kind = (n) => F.typesOf(n)[F.typeOf(b, n)].name; assert.equal(kind(2), 'Phaser'); assert.equal(kind(5), 'RAT'); assert.equal(kind(9), 'Echo'); assert.equal(kind(10), 'Spring'); for (const [n, f] of [[5, 2], [9, 2], [9, 3], [10, 2], [2, 3]]) assert.equal(F.field(b, n, f), F.field(d, n, f), `${n} ${f}`);
  const o = fromCommon({ effects: { eq: { type: 'EQ', level: 1, bands: [{ hz: 100, gain: 20 }, { hz: 3000, gain: -5 }] }, delay: { type: 'Delay', time: 2, level: 0.5 }, vocoder: { level: 1 } } }); assert.equal(F.field(o.data, 6, 2), 24); assert.equal(F.field(o.data, 6, 5), 7); assert.equal(F.isOn(o.data, 5), false); assert.ok(o.report.dropped.some((x) => /vocoder/.test(x))); assert.ok(fromCommon({ effects: {} }).report.dropped.length); for (const n of range(60)) same(F.fit(fromCommon({ ...toCommon(demoPatch(n)), extra: null }).data), fromCommon({ ...toCommon(demoPatch(n)), extra: null }).data);
});
test('names and the limits of the Connect page texts', () => { const n = P.nameField; assert.equal(n.get(n.set(SOUND(), 'Lead Tone 99')), 'Lead Ton'); assert.ok(n.set(SOUND(), 'ÄB')[F.OFF.name] === 32); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.') && (s.more || '').length <= 170, s.name); });

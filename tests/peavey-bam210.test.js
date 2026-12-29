// Peavey BAM 210 (js/devices/defs/peavey-bam210.js): the messages of its manual, every control, storing, Put back, settings, files and the translator,
// against the simulator, which is made from the same manual. Nothing here proves how a real amp behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/peavey-bam210.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { SIZE, MADE, nibbles } from '../js/devices/defs/peavey-amps-common.js';

const { def } = X, [P, S] = def.objects, T = X._test, same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), wait = (ms) => new Promise((f) => setTimeout(f, ms));
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]), sound = (a, b, t) => assert.ok(T.sameSound(a, b), t ?? `${Array.from(a)} / ${Array.from(b)}`);
function open() {
  const sim = X.simulate(), entries = [], sent = [], toasts = [], shown = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'peavey-bam210' }, get ctx() { return { deviceId: 0, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData(_k, d) { shown.push(d); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  T.session.pause = 1; return { sim, st: sim.state, entries, sent, toasts, shown, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const VOICE = () => { const d = X.init({ amp: 4, cab: 6, comp: 1, drive: 1, tweeter: 1, fx: 4, tweak1: 7, tweak2: 22, pre1: 20, shift2: 3, fxOn: 1, speed1: 25, depth1: 20 }); d[MADE] = 0; return d; }, store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages of the manual', () => {
  const d = X.init({ comp: 1 }); same(P.sendParam(T.by.get('comp'), 1, d)[0].slice(0, 7), hex('f0 00 00 1b 11 00 0e')); same(T.bitMessage(d, 1, 6, 1), hex('f0 00 00 1b 11 00 0e 01 06 01 01 f7'), 'the bytes of the example of the manual'); assert.match(def.skipOnSend(hex('f0 00 00 1b 10 00 01 02 f7')), /footswitch/);
  const all = T.msg(5, ...Array.from({ length: 16 }, () => nibbles(VOICE().slice(0, 31))).flat()); assert.equal(all.length, 1000, 'the size that the manual prints for a preset dump'); assert.equal(T.parse(all).presets.length, 16); same(T.parse(all).presets[15], VOICE());
  same(T.editMessage(VOICE()).slice(0, 9), hex('f0 00 00 1b 11 00 09').concat([VOICE()[0] >> 4, VOICE()[0] & 15]), 'high nibble first'); assert.equal(T.parse(T.userMessage(15, VOICE())).n, 15); assert.equal(def.isOwn(hex('f0 00 00 1b 10 00 08 f7')), false);
  assert.match(def.skipOnSend(T.msg(1, 3)), /footswitch/); assert.match(def.skipOnSend(T.msg(0x11)), /unknown/); assert.match(def.skipOnSend(T.msg(0x16, 1)), /unknown/); assert.match(def.skipOnSend(all.filter((_, i) => i !== 40)), /damaged/); assert.match(def.skipOnSend(T.msg(0x0a, 16)), /damaged/); assert.equal(def.skipOnSend(T.editMessage(VOICE())), null); assert.ok(def.skipOnSend([0xff]));
});
test('the texts of the values', () => {
  const show = (k, v, d = VOICE()) => { const p = view(T.by.get(k), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.equal(show('amp', 0), 'Red'); assert.equal(show('amp', 1), '360'); assert.equal(show('amp', 7), 'Freddie K'); assert.match(show('cab', 7), /Alloy 4x10/); assert.equal(show('depth1', 0), 'Off'); assert.equal(view(T.by.get('tweak1'), X.init({ fx: 0 })).hidden, true); assert.equal(view(T.by.get('tweak2'), X.init({ fx: 0 })).label, 'Crossover'); assert.equal(view(T.by.get('tweak1'), X.init({ fx: 7 })).label, 'Low rolloff'); assert.equal(view(T.by.get('speed1'), X.init({ fx: 3 })).label, 'Dry level'); assert.equal(view(T.by.get('tweak1'), X.init({ fx: 2 })).hidden, true);
  for (const p of T.params) { const q = view(p, VOICE()); if (q.format && q.parse) for (let v = q.min; v <= q.max; v++) assert.equal(q.parse(formatParam(q, v)), v, `${p.key} ${v} ${formatParam(q, v)}`); }
});
test('keys: each once, each on the page; texts are short', () => {
  for (const o of [P, S]) { const keys = o.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const p of o.params) { const l = o.layout.find((x) => x.group === p.group); assert.ok(l, p.group); if (l.rows) assert.ok(l.rows.some((r) => r.keys.includes(p.key)), p.key); } for (const l of o.layout) for (const r of l.rows ?? []) for (const k of r.keys) assert.ok(keys.includes(k), k); }
  assert.equal(def.fromDocs, true); assert.match(def.coverage, /not checked on an amp/); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name);
});
test('live: every control reaches the amp and no other bit changes', async () => {
  for (const p of T.params) for (const v of ends(p)) { const u = open(); u.st.edit = Uint8Array.from(VOICE()); const d = Uint8Array.from(VOICE()); writeParam(d, p, v); const out = P.sendParam(p, v, d); assert.equal(out.length, 1); assert.ok(out.sendKey); u.send(out[0]); assert.equal(p.get(u.st.edit), v, `${p.key} ${v}`); if (!['amp', 'fx'].includes(p.key)) { d[MADE] = 0; same(u.st.edit, d, `${p.key} ${v}`); } }
  await wait(20);
});
test('no control writes a value that the manual does not allow, whatever the preset holds', () => {
  for (const p of T.params) { const d = VOICE(), [a, b] = p.options ? [Math.min(...ends(p)), Math.max(...ends(p))] : [p.min, p.max]; writeParam(d, p, b); assert.equal(p.get(d), b, p.key); writeParam(d, p, a); assert.equal(p.get(d), a, p.key); }
});
test('a new model: the amp sets values with it, the page reads them', async () => {
  const u = open(); await P.fetch(u.api); const d = Uint8Array.from(u.st.edit), p = T.by.get('amp'), v = (X.model(d) + 3) % 8; writeParam(d, p, v); assert.equal(X.cabinet(d), v); u.send(P.sendParam(p, v, d)[0]); await wait(40); assert.ok(u.shown.length); same(u.shown.at(-1), u.st.edit); assert.equal(X.cabinet(u.st.edit), v); assert.equal(u.shown.at(-1)[MADE], 0);
});
test('a sound made here keeps its values behind the model, sent and stored', async () => {
  const u = open(), d = X.init({ amp: 4, cab: 6, comp: 1, drive: 1, tweeter: 1, fx: 4, tweak1: 7, tweak2: 22, pre1: 20, shift2: 3, fxOn: 1, speed1: 25, depth1: 20 }); assert.equal(d[MADE], 1); const r = await store(u, P.sendAll.build(d)); assert.deepEqual(r, { lost: [], unread: [] }); for (const p of T.params) assert.equal(p.get(u.st.edit), p.get(d), p.key);
  assert.deepEqual(await store(u, P.slots.store(1, 5, u.g.ctx, d)), { lost: [], unread: [] }); for (const p of T.params) assert.equal(p.get(u.st.user[5]), p.get(d), p.key); assert.equal(await P.slots.stored(u.api, 1, 5, d), true); assert.match(P.slots.storeQuestion(1, 5, u.g.ctx, d), /B2.*plays it then/); same(P.fromSyx([...splitUp(P.toSyx(d))]).slice(0, 31), d.slice(0, 31));
});
function splitUp(b) { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; }
test('presets: read, open, list, store, the copy, Put back', async () => {
  const u = open(), playing = Array.from(u.st.edit), was = Array.from(u.st.user[2]), names = []; assert.deepEqual(await store(u, P.slots.store(1, 2, u.g.ctx, VOICE())), { lost: [], unread: [] }); sound(u.st.user[2], VOICE()); same(u.st.edit, playing, 'a store does not change what plays'); assert.equal(u.entries.length, 1); assert.match(u.entries[0].name, /A3/); await T.putBack.run(u.api); same(u.st.user[2], was); assert.equal(T.putBack.available(), false);
  for (const b of [0, 1]) { names.length = 0; await P.slots.scanBank(u.api, b, (i, t) => { names[i] = t; }); assert.equal(names.length, 16); assert.ok(names.every(Boolean)); sound(u.st.edit, playing, 'the sound comes back after a scan'); } sound(await P.slots.fetch(u.api, 0, 7), u.st.factory[7]); sound(u.st.edit, u.st.factory[7]); sound(await P.slots.fetch(u.api, 1, 9), u.st.user[9]); sound(u.st.edit, u.st.user[9]); assert.throws(() => P.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.equal(P.slots.slotLabel(1, 0) + P.slots.slotLabel(1, 15), 'A1D4');
  const bad = open(); bad.sim.handle = ((h) => (m) => (m[6] === 7 ? [] : h(m)))(bad.sim.handle); assert.deepEqual((await store(bad, P.slots.store(1, 2, bad.g.ctx, VOICE()))).lost, ['User preset A3']); assert.equal(await P.slots.stored(bad.api, 1, 2, VOICE()), false);
});
test('the page follows a preset chosen on the amp', async () => { const u = open(); await P.fetch(u.api); assert.equal(P.receive(u.sim.panel(1, 3), VOICE(), u.g.ctx), null); await wait(40); same(u.shown.at(-1), u.st.edit); same(P.receive(T.editMessage(VOICE()), X.init(), u.g.ctx), VOICE()); assert.equal(P.receive(T.editMessage(VOICE()), VOICE(), u.g.ctx), null); });
test('settings: every one live, all at once, Put back; the channel for program changes', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); for (const p of S.params) for (const v of ends(p)) { writeParam(d, p, v); S.sendParam(p, v, d).forEach(u.send); same(u.st.globals, d, `${p.key} ${v}`); } assert.equal(d[3], 15); u.sent.length = 0; await P.slots.fetch(u.api, 0, 4); same(u.sent[0], [0xbf, 32, 0]); same(u.sent[1], [0xcf, 4]);
  const was = Array.from(u.st.globals), w = S.init(); assert.deepEqual(await store(u, S.sendAll.build(w)), { lost: [], unread: [] }); same(u.st.globals, w); await T.putBack.run(u.api); same(u.st.globals, was); same(S.fromSyx([S.toSyx(w)]), w);
});
test('files: the complete dump, items, questions, a list of live changes', async () => {
  const u = open(), got = []; for (const s of T.dumpSpec(u.g).plan()) got.push(await s.read()); assert.deepEqual(got.map((b) => b.length), [36, 1000]); const items = def.libraryItems(got); assert.equal(items.length, 17); same(items[0].data, u.st.globals); same(items[16].data, u.st.user[15]); same(items[16].msgs[0], T.userMessage(15, u.st.user[15])); assert.match(def.sendQuestion(got).text, /16 user presets and the settings/); assert.equal(def.sendQuestion([T.editMessage(VOICE())]), null); assert.ok(got.every(def.recognise));
  const was = u.st.user.map((d) => Array.from(d)); u.st.user = u.st.user.map(() => VOICE()); assert.deepEqual(await store(u, got), { lost: [], unread: [] }); u.st.user.forEach((d, i) => same(d, was[i])); const one = def.libraryItems(splitUp(P.toSyx(X.init()))); assert.equal(one.length, 1, 'a made sound is one item with its extra messages'); assert.match(def.describe(got[1]), /all 16 user presets/); for (const c of Array.from({ length: 24 }, (_, i) => i)) assert.ok(def.describe(T.msg(c)));
});
test('translator: exact for itself; the amp and the effects of others; the rest is named', () => {
  const d = VOICE(), c = X.toCommon(d); same(X.fromCommon(c).data, d); delete c.extra; const b = X.fromCommon(c).data; assert.equal(X.model(b), X.model(d));
  assert.equal(T.by.get('fx').get(b), 4); assert.equal(T.by.get('comp').get(b), 1); const o = X.fromCommon({ effects: { modulation: { type: 'Flanger', rate: 1, depth: 0.5, level: 1 }, reverb: { type: 'Hall', level: 1 }, wah: { type: 'Auto wah', level: 1 } } }); assert.equal(T.by.get('fx').get(o.data), 1); assert.equal(T.by.get('speed1').get(o.data), 25); assert.ok(o.report.dropped.some((t) => /Hall/.test(t))); assert.ok(o.report.dropped.some((t) => /one effect/.test(t)));
  assert.ok(X.fromCommon({ effects: {} }).report.approximated.length); assert.equal(X.fromCommon({}).data.length, SIZE);
});

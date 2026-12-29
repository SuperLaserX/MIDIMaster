// TC Electronic M5000 (js/devices/defs/tcelectronic-m5000.js): messages and numbers of TC's document, every effect live, values that limit each other, loading, sends that need
// another program, files, dump, translator, against the simulator, which is made from the same document. Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/tcelectronic-m5000.js';
import { ALGOS, dbOf } from '../js/devices/defs/tcelectronic-m5000-data.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE, place } = X, [P, S] = def.objects, T = X._test, range = (n, a = 0) => Array.from({ length: n }, (_, i) => a + i), same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), WITH = Object.keys(ALGOS).map(Number).filter((n) => ALGOS[n].rows);
T.session.pause = 1;
function open(how) {
  const sim = X.simulate(how), entries = [], sent = [], toasts = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'tcelectronic-m5000' }, get ctx() { return { deviceId: g.deviceId, channel: 0, data: {}, names: {}, loaded }; }, shown: null, setObjectData(_k, d) { g.shown = d; }, setSlotName() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  P.target.set(1); return { sim, st: sim.state, entries, sent, toasts, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const put = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true, u.toasts.at(-1)); ms.forEach(u.send); return def.afterSend(u.api, ms); }, ok = { lost: [], unread: [] };
const messages = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };

test('the messages of the document', () => {
  same(X.setValues(5, 1, [[0x1000, 50], [0x1804, -1200]]), hex('f0 33 05 01 00 20 00 00 32 30 04 76 50 f7')); same(X.askValues(0, 2, [0x1003]), hex('f0 33 00 02 01 20 03 f7')); same(X.recall(0, 1, place(2, 100)), hex('f0 33 00 01 02 40 64 f7')); same(X.askInfo(0, 1, 0), hex('f0 33 00 01 03 00 00 f7'));
  const m = X.parse(hex('f0 33 00 01 05 43 68 75 72 63 68 20 31 20 01 01 01 f7')); assert.deepEqual([m.name, m.n, m.algo, m.edited], ['Church 1', place(1, 1), 1, 1]); assert.deepEqual(X.parse(X.setValues(0, 1, [[0x1804, -1200]])).pairs, [[0x1804, -1200]]);
  assert.equal(def.recognise(hex('f0 33 0f 04 00 00 01 02 03 f7')), false, 'a Clavia message'); assert.equal(def.recognise(hex('f0 33 00 05 00 20 00 00 32 f7')), false); assert.match(def.skipOnSend(hex('f0 33 00 01 00 20 00 00 f7')), /damaged/); assert.match(def.skipOnSend(hex('f0 33 00 01 04 f7')), /unknown/); assert.match(def.skipOnSend([0xff]), /reset/); assert.match(def.skipOnSend(X.setValues(0, 1, [[0x105, 1]])), /does not take/);
});
test('the numbers of the document: first and last value of every effect', () => {
  const last = { 1: 0x1012, 4: 0x1016, 10: 0x1511, 5: 0x160c, 2: 0x110b, 6: 0x1209, 9: 0x1316, 3: 0x1718, 7: 0x1818, 8: 0x190c, 13: 0x1b43, 12: 0x1c0d, 14: 0x1a45, 15: 0x1d35 }; for (const [n, id] of Object.entries(last)) assert.equal(ALGOS[n].base + ALGOS[n].rows.length - 1, id, ALGOS[n].name);
  const id = (n, label) => ALGOS[n].base + ALGOS[n].rows.findIndex((r) => r?.[0] === label); assert.equal(id(9, 'Cross feedback 1 to 2'), 0x1311); assert.equal(id(13, 'Tap 1 level'), 0x1b1a); assert.equal(id(13, 'Tap 18 pan'), 0x1b3d); assert.equal(id(15, 'High type'), 0x1d2c); assert.equal(id(15, 'Low on'), 0x1d1d); assert.equal(id(15, 'Fader'), 0x1d0d); assert.equal(ALGOS[14].rows[0x30][0], 'Compressor threshold'); assert.equal(ALGOS[14].rows[0x1b][0], '0 dB reference');
});
test('texts: the ranges and the factory tables of the manual', () => {
  const show = (n, slug, v) => { const p = T.byKey.get(`a${n}.${slug}`); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.deepEqual([show(1, 'decay', 600), show(1, 'decay', 3), show(1, 'lowdecay', 250), show(1, 'highcut', 14), show(1, 'highcut', 30), show(1, 'highcutlevel', 20), show(1, 'size', 0), show(1, 'size', 20), show(1, 'reflectionslevel', 1), show(1, 'inputlevel', 0)], ['60.0 s', '0.3 s', 'x 2.50', '500 Hz', 'Flat', '-40.0 dB', 'x 0.040', 'x 4.000', '-97.0 dB', 'Off']);
  assert.deepEqual([dbOf(18), dbOf(12), dbOf(10), dbOf(2)], [-46, -64, -70, -94]); assert.deepEqual([show(2, 'speed', 0), show(2, 'speed', 15), show(2, 'speed', 40), show(2, 'feedbacklowcut', 3), show(2, 'feedbackhighcut', 2)], ['0.100 Hz', '0.562 Hz', '10.00 Hz', '400 Hz', '4 kHz']);
  assert.deepEqual([show(14, 'lowcut', 1), show(14, 'lowcut', 21), show(14, 'lowmidcrossover', 29), show(14, 'midhighcrossover', 0), show(14, 'low.compressorattack', 0), show(14, 'low.compressorattack', 15), show(14, 'low.compressorrelease', 0), show(14, 'low.compressorrelease', 15), show(14, 'low.limiterattack', 0), show(14, 'low.limiterattack', 15), show(14, 'low.compressorratio', 1), show(14, 'low.expanderratio', 8), show(14, 'low.level', 63), show(14, 'low.level', 124), show(14, '0dbreference', 64)], ['2 Hz', '200 Hz', '16 kHz', 'Mid band off', '0.3 ms', '100 ms', '20 ms', '7 s', '0.03 ms', '10 ms', '1.12:1', '1:3.2', 'Off', '+12.0 dB', '-18.0 dB']);
  assert.deepEqual([show(15, 'lowfrequency', 0), show(15, 'lowfrequency', 192), show(15, 'highfrequency', 112), show(15, 'highfrequency', 240), show(15, 'lowwidth', 16), show(15, 'lownotchwidth', 0), show(15, 'msinput', 0), show(13, 'tap1delay', 6230), show(13, 'tap1pan', 0), show(9, 'pan1', 0)], ['19.95 Hz', '5.01 kHz', '501.2 Hz', '20 kHz', '4 oct', '0.02 oct', 'Off', '623.0 ms', '10L', '50L']);
  assert.equal(T.byKey.size, T.params.length, 'every control has a key of its own'); const drawn = new Set(P.layout.flatMap((c) => (c.rows ? c.rows.flatMap((r) => r.keys) : T.params.filter((p) => p.group === c.group).map((p) => p.key)))); assert.deepEqual(T.params.filter((p) => !drawn.has(p.key)).map((p) => p.key), []);
  for (const p of [...T.params, ...T.settingParams]) if (p.format) for (let v = p.min; v <= p.max; v++) { const t = formatParam(p, v), back = p.parse ? p.parse(t) : Number.parseFloat(t); assert.equal(back, v, `${p.key} ${v} ${t}`); }
});
test('live: every control of every effect, one message each; the unit holds what the page shows', async () => {
  const u = open({ himem: true }); let d = await P.fetch(u.api); assert.equal(P.name(d), 'Demo 1'); const type = T.byKey.get('algo');
  for (const n of WITH) {
    writeParam(d, type, n); same([X.algoIn(d)], [n]); P.sendParam(type, n, d, u.g.ctx).forEach(u.send); d = await P.fetch(u.api); same(d, u.st.cards[0].sound); const shown = T.params.filter((p) => p.algo === n && !view(p, d).hidden); assert.ok(shown.length > 9, ALGOS[n].name);
    for (const p of T.params.filter((q) => q.algo === n)) for (const v of ends(view(p, d))) { writeParam(d, p, v); const ms = P.sendParam(p, v, d, u.g.ctx); assert.equal(ms.length, 1); ms.forEach(u.send); u.st.cards[0].sound[11] = d[11]; same(u.st.cards[0].sound, d, `${p.key} ${v}`); }
  }
  for (const n of [11, 16, 17]) { writeParam(d, type, n); P.sendParam(type, n, d, u.g.ctx).forEach(u.send); d = await P.fetch(u.api); assert.equal(X.algoIn(d), n); assert.ok(T.params.filter((p) => p.algo).every((p) => view(p, d).hidden)); } await new Promise((f) => setTimeout(f, 30));
});
test('values that limit each other', () => {
  const at = (n, l, k = 0) => ALGOS[n].rows.map((r, i) => [r?.[0], i]).filter(([x]) => x === l)[k][1], v = (d, i) => T.raw(d, i);
  let d = X.initSound(14); X.setValue(d, 5, 29); assert.equal(v(d, 5), v(d, 6)); X.setValue(d, 6, 0); assert.equal(v(d, 6), v(d, 5)); const c = at(14, 'Compressor threshold'), e = at(14, 'Expander threshold'); X.setValue(d, e, 60); X.setValue(d, c, 13); assert.equal(v(d, c), 60); X.setValue(d, e, 99); assert.equal(v(d, e), 60);
  X.setValue(d, at(14, 'Meter range', 0), 4); assert.deepEqual([0, 1, 2].map((k) => v(d, at(14, 'Meter range', k))), [4, 4, 4]); assert.deepEqual(view(T.byKey.get('a14.lowmidcrossover'), d).options.at(-1)[0], v(d, 6));
  d = X.initSound(10); X.setValue(d, 8, 22); assert.equal(v(d, 9), 22); X.setValue(d, 9, 12); assert.equal(v(d, 8), 12); const p = T.byKey.get('a10.lowcrossover'); assert.equal(X.parse(P.sendParam(p, 12, d, {})[0]).pairs.length, 2);
  d = X.initSound(5, { set: { 3: 0, 4: 0, 5: 10, 6: 490 } }); X.setValue(d, 6, 490); X.setValue(d, 5, 400); assert.equal(v(d, 5) + v(d, 6), 500); T.setRaw(d, 5, 450); assert.deepEqual(X.limits(d, 5), [10, 450], 'a unit with more memory');
  d = X.initSound(15); const shown = () => T.params.filter((q) => q.algo === 15 && q.group === 'Equalizer' && /^Low /.test(q.label) && !view(q, d).hidden).map((q) => q.label); assert.deepEqual(shown(), ['Low type', 'Low frequency', 'Low slope', 'Low shelf gain', 'Low on']); X.setValue(d, at(15, 'Low type'), 1); assert.deepEqual(shown(), ['Low type', 'Low frequency', 'Low notch width', 'Low notch level', 'Low on']);
  d = X.initSound(13, { set: { 6: 3 } }); assert.equal(T.params.filter((q) => q.algo === 13 && q.group === 'Taps' && !view(q, d).hidden).length, 9);
});
test('the unit shortens a value: the page asks for it and shows it; its panel loads a program', async () => {
  const u = open(); let d = await P.fetch(u.api); const p = T.byKey.get('a1.predelay'); writeParam(d, p, 5000); P.sendParam(p, 5000, d, u.g.ctx).forEach(u.send); assert.equal(P.receive(X.setValues(0, 1, [[0x1009, 7]]), d, u.g.ctx), null, 'not while it waits'); const n = u.sent.length; await new Promise((f) => setTimeout(f, 450)); same(u.sent[n], X.askValues(0, 1, [0x1009])); d = P.receive(u.sim.handle(Uint8Array.from(u.sent[n]))[0], d, u.g.ctx); assert.equal(p.get(d), 2000);
  assert.equal(P.receive(X.setValues(0, 2, [[0x1009, 7]]), d, u.g.ctx), null, 'another card'); assert.equal(P.receive(u.sim.tap(1, place(2, 3)), d, u.g.ctx), null); await new Promise((f) => setTimeout(f, 60)); assert.equal(P.name(u.g.shown), 'SlowSwim');
});
test('answers in more messages, a value that the unit does not have, two cards, a silent card', async () => {
  const u = open({ split: true }), d = await P.fetch(u.api); same(d, u.st.cards[0].sound); P.target.set(2); same(await P.fetch(u.api), u.st.cards[1].sound); assert.equal(X.algoIn(u.st.cards[1].sound), 6); P.target.set(3); await assert.rejects(() => P.fetch(u.api), /card 3.*Device#/); P.target.set(1);
  const h = u.sim.handle; u.sim.handle = (b) => h(b).map((r) => { const m = X.parse(r); return m.what === 'set' ? X.setValues(0, 1, m.pairs.filter(([p]) => p !== 0x1005)) : r; }).filter((r) => r.length > 6); const x = await P.fetch(u.api), p = T.byKey.get('a1.highdecay'); assert.ok(view(p, x).hidden); assert.ok(!P.sendAll.build(x, u.g.ctx).some((m) => X.parse(m).pairs.some(([q]) => q === 0x1005)));
});

test('programs: names, loading, empty places', async () => {
  const u = open(), names = []; await P.slots.scanBank(u.api, 2, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[0], 'MyHall'); assert.equal(names[10], T.NONE); assert.equal(u.sent.filter((m) => m[4] === 2).length, 0); const d = await P.slots.fetch(u.api, 2, 1); assert.equal(P.name(d), 'WideEcho'); assert.equal(T.placeIn(d), place(2, 2)); same(d, u.st.cards[0].sound); await assert.rejects(() => P.slots.fetch(u.api, 2, 40), /RAM 41 did not load/); assert.equal(P.slots.writable(2), false); assert.equal(P.slots.store, undefined);
  const w = []; await P.slots.scanBank(u.api, 1, (i, t) => { w[i] = t; }); assert.equal(w.length, 250); assert.equal(w[213], 'Demo 214');
});
test('send a whole sound: a program with its effect loads first; limits do not spoil the values; Put back', async () => {
  for (const n of WITH) { const u = open(); await P.fetch(u.api); u.st.cards[0].sound[11] = 1; const was = Array.from(u.st.cards[0].sound), d = X.initSound(n, { name: 'Mine' }); for (const p of T.params.filter((q) => q.algo === n && q.group !== 'Delay' && !/predelay|feed$/.test(q.key))) { const [a, b] = X.limits(d, p.slot); X.setValue(d, p.slot, n === 5 ? p.get(d) : (p.slot % 2 ? a : b)); } if (n === 5) for (const [i, v] of [[3, 300], [4, 90], [5, 60], [6, 50]]) T.setRaw(d, i, v);
    if (n !== 1) assert.match(P.sendAll.question(d, u.g.ctx), /must load/); else assert.equal(P.sendAll.question(d, u.g.ctx), ''); const ms = P.sendAll.build(d, u.g.ctx); assert.deepEqual(await put(u, ms), ok, ALGOS[n].name); same(u.st.cards[0].sound.slice(16), d.slice(16).map((v, i) => (ALGOS[n].rows[i >> 1] === undefined ? u.st.cards[0].sound[16 + i] : v)), ALGOS[n].name); assert.equal(X.algoIn(u.st.cards[0].sound), n); assert.equal(u.entries.length, 1); assert.equal(await T.putBack.run(u.api), true); same(u.st.cards[0].sound, was, 'put back'); }
});
test('an effect that no program has: nothing is sent. A sound that the unit shortens: told', async () => {
  const u = open(); await P.fetch(u.api); for (const [n, d] of [...u.st.programs]) if (X.algoIn(d) === 15) u.st.programs.delete(n); assert.equal(await def.beforeWrite(u.api, P.sendAll.build(X.initSound(15), u.g.ctx)), false); assert.match(u.toasts.at(-1), /TOOLBOX.*not installed/);
  const d = X.initSound(6, { set: { 3: 1300 } }), r = await put(u, P.sendAll.build(d, u.g.ctx)); assert.deepEqual(r, { lost: ['Left delay'], unread: [] });
});
test('settings of a card: live, whole, read only ones stay, Put back', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); same(d, u.st.cards[0].settings); for (const p of T.settingParams.filter((q) => !q.readOnly)) for (const v of ends(p)) { writeParam(d, p, v); S.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.cards[0].settings, d, p.key); } for (const p of T.settingParams.filter((q) => q.readOnly)) assert.deepEqual(S.sendParam(p, 1, d, u.g.ctx), []);
  const was = Array.from(u.st.cards[0].settings), w = X.initSettings({ analogIn: -5, bypass: 1 }), ms = S.sendAll.build(w, u.g.ctx); assert.ok(ms.every((m) => X.parse(m).pairs.every(([p]) => ![0x105, 0x108, 0x109, 0x10c].includes(p)))); assert.deepEqual(await put(u, ms), ok); same(u.st.cards[0].settings, w); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); same(u.st.cards[0].settings, was); same(S.fromSyx(messages(S.toSyx(w, u.g.ctx))).slice(0, 26), w.slice(0, 26));
});

test('files: a sound with its name, only the last sound for a card, the card chosen here, another device ID', async () => {
  const u = open(), a = X.initSound(4, { name: 'First', n: place(2, 9) }), b = X.initSound(13, { name: 'Second' }), file = messages([...P.toSyx(a, { deviceId: 3 }), ...P.toSyx(b, { deviceId: 3 })]); assert.ok(file.every((m) => def.recognise(m))); same(P.fromSyx(file), a); const items = def.libraryItems(file); assert.deepEqual(items.map((i) => [i.label, i.name]), [['RAM 9', 'First'], ['TAPFAC-1', 'Second']]); same(items[1].data, b); await P.fetch(u.api); P.target.set(2);
  const out = def.tidySend(file.flatMap((m) => def.rewriteOnSend(m, u.g.ctx) ?? [m]), u.g.ctx); assert.ok(out.every((m) => m[2] === 0 && m[3] === 2 && m[4] === 0)); assert.match(def.sendQuestion(out).text, /card 2.*1 sound\(s\) stay out/); assert.deepEqual(await put(u, out), ok); assert.equal(X.algoIn(u.st.cards[1].sound), 13); same(u.st.cards[1].sound.slice(16), b.slice(16)); assert.match(def.describe(file[0]), /RAM 9 "First" \(REVERB-2\)/); assert.equal(def.gapAfter(X.setValues(0, 1, [[0x1000, 1], [0x1001, 1]])), 20); P.target.set(1);
  const bare = def.tidySend(X.soundMessages(0, 1, a), u.g.ctx); same(P.fromSyx(bare).slice(16), a.slice(16)); assert.equal(X.algoIn(P.fromSyx(bare)), 4);
});
test('the complete dump: cards, RAM programs as sounds, and the sound before comes back', async () => {
  const u = open(); await P.fetch(u.api); u.send(X.setValues(0, 1, [[0x1003, 77]])); const was = Array.from(u.st.cards[0].sound), got = []; for (const s of T.dumpSpec(u.g).plan()) { let b; try { b = await s.read(); } catch (err) { assert.fail(`${s.label}: ${err.message}`); } if (b) got.push(b); } assert.equal(got.length, 12); same(u.st.cards[0].sound, was); const items = def.libraryItems(got.flatMap(messages)); assert.equal(items.length, 14); assert.equal(items.filter((i) => i.object === 'settings').length, 2); assert.deepEqual(items.filter((i) => /^RAM/.test(i.label)).map((i) => i.name), ['MyHall', 'WideEcho', 'SlowSwim', 'BigGate', 'Octaves', 'Stairs', 'TinyRoom', 'Master 1', 'Tone Box', 'Plate']);
});
test('translator: exact for itself; every effect comes back as its kind; one effect for a card', () => {
  for (const n of WITH) { const d = X.initSound(n, { name: 'Same' }); if (n === 15) for (const i of [29, 28]) X.setValue(d, i, 40); if (n === 14) for (const b of [0, 1, 2]) { X.setValue(d, T.BAND(b) + 1, 6); X.setValue(d, T.BAND(b), 60); } const c = X.toCommon(d); same(X.fromCommon(c).data, d); delete c.extra; const b = X.fromCommon(c); assert.equal(X.algoIn(b.data), n, ALGOS[n].name); assert.equal(b.data.length, SIZE); assert.deepEqual(b.report.dropped, [], ALGOS[n].name); }
  const o = X.fromCommon({ name: 'Mix', effects: { reverb: { type: 'Hall', seconds: 45, level: 0.5 }, delay: { type: 'Echo', ms: 500, level: 0.3 } } }); assert.equal(X.algoIn(o.data), 10); assert.equal(T.raw(o.data, 3), 300); assert.ok(o.report.dropped.some((t) => /Echo/.test(t))); assert.ok(o.report.approximated.length); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
  const e = X.fromCommon({ effects: { eq: { type: 'EQ', bands: [{ kind: 'low shelf', hz: 100, gain: 3 }, { kind: 'peak', hz: 1000, gain: -4, q: 1.4 }] } } }).data; assert.equal(formatParam(T.byKey.get('a15.lowfrequency'), T.byKey.get('a15.lowfrequency').get(e)), '100 Hz'); assert.equal(T.byKey.get('a15.mid1gain').get(e), -40); assert.equal(T.byKey.get('a15.mid1on').get(e), 1); const y = X.fromCommon({ effects: { dynamics: { stages: [{ type: 'gate', threshold: -50, ratio: 4 }, { type: 'limiter', threshold: -6, attackMs: 1 }] } } }).data; assert.equal(dbOf(T.raw(y, T.BAND(2) + 4)), -6); assert.equal(dbOf(T.raw(y, T.BAND(2) + 8)), -49);
});
test('from documents, and the limits of the Connect page texts', () => { assert.equal(def.fromDocs, true); assert.match(def.coverage, /not checked on a unit/); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name); });

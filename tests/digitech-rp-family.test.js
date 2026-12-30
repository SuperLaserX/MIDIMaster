// DigiTech RP150, RP155, RP250, RP255, RP355 and RP1000 (js/devices/defs/digitech-rp-common.js): what differs from the RP500, whose test covers the shared parts. The simulator is made from
// the same sources (docs/devices/digitech-rp-family.md). Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X500 from '../js/devices/defs/digitech-rp500.js';
import * as P500 from '../js/devices/defs/digitech-rp500-preset.js';
import { unpack } from '../js/devices/defs/digitech-rp-common.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const IDS = ['150', '155', '250', '255', '355', '1000'], UNITS = Object.fromEntries(await Promise.all(IDS.map(async (n) => [n, await import(`../js/devices/defs/digitech-rp${n}.js`)]))), each = (f) => async () => { for (const n of IDS) await f(UNITS[n], n); };
const same = (a, b, t) => assert.deepEqual(Array.from(a ?? []), Array.from(b), t), wait = (ms) => new Promise((f) => setTimeout(f, ms)), view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]);
const val = (P, d, id, at) => P.settingsOf(d).find((x) => x[0] === id && x[1] === at)?.[2], show = (P, id, at, v, d) => { const p = view(P.by.get(`${id}@${at}`), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
function open(U, set = {}) {
  const { def, _test: T } = U, sim = U.simulate(); Object.assign(sim.state, set); const entries = [], sent = [], toasts = [], shown = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'x' }, get ctx() { return { deviceId: 0, channel: 0, data: {}, names: {}, loaded }; }, setSlotName() {}, setObjectData(_k, d) { shown.push(d); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { for (const r of send(m)) { if (def.refusal(r)) throw Object.assign(new Error('no'), { refused: def.refusal(r) }); if (match(null, r)) return { raw: r }; } throw new Error('no answer'); } } };
  T.session.pause = 0; return { sim, st: sim.state, entries, sent, toasts, shown, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const store = async (U, u, ms) => { assert.equal(await U.def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return U.def.afterSend(u.api, ms); }, splitUp = (b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; };
const other = (P, name = 'LEAD') => P.init(name, { amp: 317, dist: 1289, delay: P.blockOf('delay').start, reverb: 1147, fx: 897 });

test('each unit: its number, its count of presets, the numbers on the display', () => {
  const facts = { 150: [1, 50, '1 50', '51 00'], 155: [7, 50, '1 50', '51 00'], 250: [2, 60, '1 60', '61 120'], 255: [8, 60, '1 60', '61 120'], 355: [9, 70, '1 70', 'F1 F70'], 1000: [6, 100, '1 00', 'F1 F00'] };
  for (const n of IDS) { const U = UNITS[n], [product, users, mine, factory] = facts[n], S = U.def.objects[0].slots; assert.equal(U.def.sysex.model, product); assert.equal(S.count(), users); assert.equal(`${U.slotName(1, 0)} ${U.slotName(1, users - 1)}`, mine); assert.equal(`${U.slotName(0, 0)} ${U.slotName(0, users - 1)}`, factory); assert.equal(U.def.fromDocs, true); assert.match(U.def.coverage, /not checked on a unit/); assert.ok(!JSON.stringify([U.def.coverage, U.def.midiNotes]).includes('RP500')); assert.equal(U.P.NAME, n === '1000' ? 8 : n < 200 ? 16 : 6); }
  assert.equal(UNITS[250].slotName(0, 39), '100');
});
test('a unit takes only its own messages, and says which one answers', each(async (U, n) => {
  for (const m of IDS) { const t = UNITS[m]._test, b = t.valueMessage(2497, 8, 5); assert.equal(U.def.isOwn(b), m === n); assert.equal(!!U.def.recognise(b), m === n); }
  assert.equal(U.def.recognise(X500._test.valueMessage(2497, 8, 5)), false); const u = open(U), T = U._test; u.sim.handle = () => [T.wrap(0, 0x5e, 5, 2, [0, 0x5e, 5])]; await assert.rejects(U.def.objects[0].fetch(u.api), new RegExp(`not an RP${n}: it answers as RP500`));
}));
test('the types of each unit', () => {
  const count = (n) => { const P = UNITS[n].P, k = (key) => P.blockOf(key)?.kinds.length ?? 0; return [k('pickup'), k('comp'), k('dist'), k('amp'), k('ampB'), P.rowOf(2560, 9).list.length, k('eq'), k('fx'), k('delay'), k('reverb')]; };
  assert.deepEqual(IDS.map(count), [[2, 2, 9, 18, 0, 13, 4, 17, 5, 6], [2, 2, 10, 22, 0, 13, 4, 17, 5, 6], [2, 2, 13, 22, 0, 15, 4, 19, 5, 6], [2, 2, 13, 25, 0, 15, 4, 19, 5, 6], [2, 3, 18, 35, 35, 19, 4, 31, 7, 6], [0, 3, 23, 55, 0, 27, 0, 38, 10, 6]]);
  for (const P of [P500, ...IDS.map((n) => UNITS[n].P)]) { const b = P.blockOf('comp'); assert.deepEqual([b.on, b.type], [193, 207], 'the switch is 193, the type 207'); for (const x of P.BLOCKS) { assert.equal(new Set(x.kinds.map((k) => k[0])).size, x.kinds.length); assert.equal(new Set(x.kinds.map((k) => k[1])).size, x.kinds.length, `${x.key}: a name twice`); assert.ok(x.kinds.some((k) => k[0] === x.start)); } }
});
// The numbers of the notes, typed from the names in its header (COMP_ON_OFF 193, COMP_TYPE 207, ...) and not from our tables: [switch, type, block]; 0 = the notes give none. A swapped pair fails here.
const NUMBERS = { Pickup: [65, 64, 2], Wah: [129, 128, 3], Compressor: [193, 207, 4], Distortion: [2433, 2432, 6], Amp: [265, 2496, 8], 'Amp A': [265, 2496, 8], 'Amp B': [265, 2496, 10], 'Noise gate': [705, 704, 12], 'Chorus / FX': [769, 768, 14], Delay: [1857, 1856, 15], Reverb: [1921, 1920, 16], Equalizer: [3212, 3202, 24], 'Equalizer A': [3212, 3202, 24], 'Equalizer B': [3212, 3202, 25] };
const ONE = ['Pickup', 'Wah', 'Compressor', 'Distortion', 'Amp', 'Equalizer', 'Noise gate', 'Chorus / FX', 'Delay', 'Reverb'], TWO = ['Pickup', 'Wah', 'Compressor', 'Distortion', 'Amp A', 'Equalizer A', 'Amp B', 'Equalizer B', 'Noise gate', 'Chorus / FX', 'Delay', 'Reverb'], BIG = ONE.slice(1);
test('the switch and the type of every block of all seven units: the numbers of the notes, and the message of each', () => {
  for (const [n, U] of [...IDS.map((x) => [x, UNITS[x]]), ['500', X500]]) {
    const P = U.P ?? P500, T = U._test, big = n === '500' || n === '1000', blocks = big ? BIG : n === '355' ? TWO : ONE, table = {}, O = U.def.objects[0], d = other(P), sends = (p, v) => { const x = Uint8Array.from(d); writeParam(x, view(p, x), v); return T.parse(O.sendParam(p, v, x)[0]).list; };
    for (const p of P.params) if (blocks.includes(p.group) && ['On', 'Type'].includes(p.label)) (table[p.group] ??= [0, 0, 0])[p.label === 'On' ? 0 : 1] = p.row.id;
    assert.deepEqual(Object.keys(table).sort(), [...blocks].sort(), n);
    for (const g of blocks) {
      const [on, type, at] = NUMBERS[g], want = [big && g === 'Amp' ? 0 : on, big && g === 'Equalizer' ? 0 : type]; assert.deepEqual(table[g].slice(0, 2), want, `RP${n} ${g}: switch, type`);
      if (want[0]) { const p = P.by.get(`${on}@${at}`); assert.deepEqual(view(p, d).options?.map(([v]) => v) ?? [0, 1], [0, 1], `RP${n} ${g}: a switch`); assert.deepEqual(sends(p, 1), [[on, at, 1]]); }
      if (want[1]) { const p = P.by.get(`${type}@${at}`), o = view(p, d).options; assert.ok(o.every(([v]) => v > 1), `RP${n} ${g}: a list of types`); assert.deepEqual(sends(p, o.at(-1)[0]), [[type, at, o.at(-1)[0]]]); }
    }
  }
});
test('the texts of the values that the RP500 does not have', () => {
  const A = UNITS[150].P, d = other(A); assert.equal(show(A, 1888, 15, 0, d), '10 ms'); assert.equal(show(A, 1888, 15, 98, d), '990 ms'); assert.equal(show(A, 1888, 15, 99, d), '1.0 s'); assert.equal(show(A, 1888, 15, 139, d), '5.0 s'); assert.equal(show(A, 3206, 24, 0, d), '300 Hz'); assert.equal(show(A, 3206, 24, 4700, d), '5000 Hz'); assert.equal(show(A, 3211, 24, 7500, d), '8000 Hz'); assert.equal(show(A, 64, 2, 66, d), 'Single coil from humbucker');
  for (const r of ['time', 'mid', 'treble']) { const p = A.RANGES[r]; for (let v = p.min; v <= p.max; v++) assert.equal(p.parse(p.format(v)), v, `${r} ${v}`); } assert.equal(A.RANGES.time.parse('2.5 s'), 114); assert.equal(A.RANGES.time.parse('400'), 39); assert.equal(A.RANGES.time.parse('2500 ms'), 114); assert.equal(A.RANGES.mid.parse('1 kHz'), 700);
  assert.equal(show(UNITS[1000].P, 1904, 15, 2178, other(UNITS[1000].P)), 'Dotted eighth');
});
test('keys and texts; every control of every type reaches the unit and changes nothing else', each((U, n) => {
  const { P, def } = U, [O, S] = def.objects, T = U._test, u = open(U), base = other(P); for (const o of [O, S]) { assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); for (const p of o.params) { assert.ok(o.layout.some((x) => x.group === p.group), p.group); assert.ok(p.help && p.help !== p.label, `${n} ${p.key} ${p.label}`); } for (const l of o.layout) assert.ok(o.params.some((p) => p.group === l.group), l.group); }
  const check = (list, d0) => { for (const p of list) for (const v of ends(view(p, d0))) { u.st.edit = Uint8Array.from(d0); const d = Uint8Array.from(d0); writeParam(d, view(p, d), v); const out = O.sendParam(p, v, d); assert.equal(out.length, 1); u.send(out[0]); assert.equal(val(P, u.st.edit, p.row.id, p.row.at), v, `${n} ${p.label}`); same(u.st.edit, d, `${n} ${p.key} ${v}`); } };
  for (const b of P.BLOCKS) for (const [k, , list] of b.kinds) { const d0 = P.setType(Uint8Array.from(base), b, k), shown = P.params.filter((p) => p.row.block === b && !view(p, d0).hidden); assert.equal(shown.length, list.length, `${n} ${b.key} ${k}`); for (const p of shown) { const v = view(p, d0); assert.ok(v.help && v.help !== v.label, `${n} ${v.label}`); } check(shown, d0); }
  check(P.params.filter((p) => !p.row.block && !p.row.type && !p.row.assign && !view(p, base).hidden), base); for (const p of S.params) for (const v of ends(p)) { S.sendParam(p, v).forEach(u.send); assert.equal(p.get(u.st.globals), v, p.key); } assert.ok(T);
}));
test('linked values: the unit loads the values of a new type, a new amp its cabinet; the limits follow what the pedal moves', each(async (U, n) => {
  const { P, def } = U, O = def.objects[0], u = open(U), d = Uint8Array.from(await O.fetch(u.api)); for (const b of P.BLOCKS) { const p = P.by.get(`${b.type}@${b.at}`), v = b.kinds.at(-1)[0]; writeParam(d, view(p, d), v); O.sendParam(p, v, d).forEach(u.send); await wait(8); same(u.shown.at(-1), u.st.edit, `${n} ${b.key}`); if (b.cab) assert.equal(val(P, u.shown.at(-1), 2560, b.cab), 576); }
  P.session.links = null; const e = P.presetFrom('A', [...P.settingsOf(other(P)), [8194, 19, 0], [8195, 19, 0], [8196, 19, 99]]), a = P.by.get('8194@19'), hi = P.by.get('8196@19'); assert.ok(view(a, e).options.length > 20); for (const [v] of view(a, e).options.filter(([x]) => x)) { writeParam(e, view(a, e), v); const r = P.RANGES[P.rowOf(v % 65536, Math.floor(v / 65536)).range]; assert.equal(hi.get(e), r.options ? r.options.length - 1 : r.max, `${n} ${v}`); }
}));
test('RP150 and RP155: the pedal shows only when the unit sends it; the RP355 has two amps, two equalizers and two LFOs', () => {
  for (const n of ['150', '155']) { const P = UNITS[n].P; assert.ok(view(P.by.get('8194@19'), other(P)).hidden); assert.ok(!view(P.by.get('8194@19'), P.presetFrom('A', [[8194, 19, 0]])).hidden); assert.ok(!P.GROUPS.includes('LFO 1')); } const P = UNITS[355].P, d = other(P); assert.ok(['Amp A', 'Amp B', 'Equalizer A', 'Equalizer B', 'Amp channel', 'LFO 1', 'LFO 2'].every((g) => P.GROUPS.includes(g))); assert.ok(!view(P.by.get('8258@22'), d).hidden); P.setType(d, P.blockOf('ampB'), 321); assert.equal(P.kindName(d, P.blockOf('amp')), '800 JCM'); assert.ok(P.GROUPS.indexOf('Amp A') < P.GROUPS.indexOf('Amp B'));
  assert.ok(UNITS[1000].P.GROUPS.includes('Amp loop')); assert.ok(!UNITS[250].def.objects[1].params.some((p) => ['bypass', 'stomp'].includes(p.key))); assert.ok(UNITS[1000].def.objects[1].params.some((p) => p.key === 'bypass'));
});
test('presets and settings: open, store, the copy, Put back, the dump and back', each(async (U, n) => {
  const { P, def } = U, [O, S] = def.objects, T = U._test, mine = (d) => T.sent(d), names = [], N = O.slots.count();
  const u = open(U, { direct: n !== '250' }); await O.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, N); const was = u.st.user[2], play = Array.from(u.st.edit); assert.deepEqual(await store(U, u, O.slots.store(1, 2, u.g.ctx, other(P))), { lost: [], unread: [] }); assert.deepEqual(mine(u.st.user[2]), mine(other(P))); await T.putBack.run(u.api); assert.deepEqual(mine(u.st.user[2]), mine(was)); assert.deepEqual(mine(u.st.edit), mine(play)); assert.throws(() => O.slots.store(0, 1, u.g.ctx, other(P)), /factory/);
  const g = Array.from(await S.fetch(u.api)), w = S.init(); S.params.find((p) => p.key === 'tuning').set(w, 5); assert.deepEqual(await store(U, u, S.sendAll.build(w)), { lost: [], unread: [] }); await T.putBack.run(u.api); same(u.st.globals, g);
  const q = open(U), got = []; for (const s of await T.dumpSpec(q.g).plan()) got.push(await s.read()); const msgs = got.flatMap(splitUp), items = def.libraryItems(msgs), before = q.st.user.map((d) => JSON.stringify(mine(d))); assert.equal(items.length, N + 2); assert.ok(msgs.every((m) => def.recognise(m) && !def.skipOnSend(m))); q.st.user = q.st.user.map(() => other(P)); assert.deepEqual(await store(U, q, msgs), { lost: [], unread: [] }); q.st.user.forEach((d, i) => assert.equal(JSON.stringify(mine(d)), before[i]));
}));
test('RP150 and RP155 show no names: a name from here never reaches the unit, it stays in the files; the names of the unit are kept', async () => {
  for (const n of ['150', '155']) {
    const U = UNITS[n], { P, def } = U, O = def.objects[0], T = U._test, u = open(U), d = other(P, 'A name for the library'), mine = P.nameOf(d); T.session.heard = ''; const names = () => u.st.user.map(P.nameOf); assert.equal(mine, 'A name for the l'); assert.match(O.nameField.help, /does not go to the unit/); assert.match(O.slots.storeQuestion(1, 4, u.g.ctx, d), /stays in the editor/);
    const raw = [...O.sendAll.build(d), ...O.slots.store(1, 4, u.g.ctx, d)]; assert.ok(raw.every((m) => !T.parse(m).name), 'nothing read yet: no name'); await O.fetch(u.api); const plays = P.nameOf(u.st.edit), was = names(); assert.deepEqual(await store(U, u, O.slots.store(1, 4, u.g.ctx, d)), { lost: [], unread: [] }); assert.deepEqual(T.sent(u.st.user[4]), T.sent(d)); assert.equal(P.nameOf(u.st.user[4]), plays); await T.putBack.run(u.api); assert.deepEqual(names(), was);
    const file = splitUp(O.toSyx(d)); assert.equal(P.nameOf(O.fromSyx(file)), mine); assert.ok(file.every((m) => def.recognise(m))); const [it] = def.libraryItems(file); assert.equal(it.name, mine); assert.equal(P.nameOf(it.data), mine); assert.match(def.skipOnSend(file.at(-1)), /name/); assert.ok(file.filter((m) => !def.skipOnSend(m)).every((m) => T.parse(m).name !== mine));
    const hex = [...mine].map((c) => c.charCodeAt(0)); assert.ok(u.sent.every((m) => !unpack(m.slice(8, -2)).join().includes(hex.join()))); assert.equal(O.slots.name(d), T.session.heard);
  }
  const A = UNITS[250], v = open(A), e = other(A.P, 'LEAD'); await store(A, v, A.def.objects[0].slots.store(1, 4, v.g.ctx, e)); assert.equal(A.P.nameOf(v.st.user[4]), 'LEAD', 'the others take the name');
});
test('what never goes to a unit', each((U) => { const T = U._test, no = (m, t) => assert.match(U.def.skipOnSend(m) ?? 'sent', t); no(T.msg(0x57, 0, 1, 0, 0), /delete/); no(T.msg(0x19, 0, 5), /full dump/); no(T.valueMessage(8704, 25, 1792), /stop the unit/); no(T.valueMessage(8705, 26, 1856), /stop the unit/); no(T.msg(0x55, 1), /unknown/); no(T.msg(0x39, 4, 0, 1, U.def.objects[0].slots.count(), 0, 1), /another place/); no([0xff], /reset/); }));
test('translator: exact for itself, and from any unit of the family to any other', () => {
  const all = [...IDS.map((n) => UNITS[n].P), P500]; for (const A of all) { const d = other(A), c = A.toCommon(d); same(A.fromCommon(c).data, d); for (const B of all) { if (A === B) continue; const e = B.fromCommon(c).data; for (const k of ['amp', 'dist', 'fx', 'reverb', 'delay']) assert.equal(B.kindName(e, B.blockOf(k)), A.kindName(d, A.blockOf(k)), `${A.FAMILY} to ${B.FAMILY}: ${k}`); assert.ok(B.isOn(e, B.blockOf('amp'))); } }
  for (const n of IDS) { const U = UNITS[n], P = U.P; for (const s of U.simulate().state.factory) { const x = P.toCommon(s); delete x.extra; const y = P.toCommon(P.fromCommon(x).data); assert.deepEqual(Object.keys(y.effects).sort(), Object.keys(x.effects).sort(), `${n} ${P.nameOf(s)}`); } }
  const P = UNITS[150].P, o = P.fromCommon({ name: 'Long name here', effects: { distortion: { type: 'Big fuzz', drive: 0.9 }, pitch: { type: 'Octaver', cents: -1200, level: 1 }, delay: { type: 'Tape Echo', ms: 9000, level: 0.5 }, eq: { bands: [{ hz: 90, gain: 6 }, { hz: 1200, gain: -5 }, { hz: 6000, gain: 3 }] } } }), d = o.data; assert.equal(P.nameOf(d), 'Long name here'); assert.equal(P.kindName(d, P.blockOf('dist')), 'Fuzzyface'); assert.equal(P.kindName(d, P.blockOf('fx')), 'Pitch Shift'); assert.equal(val(P, d, 1730, 14), 12); assert.equal(val(P, d, 1888, 15), 139); assert.deepEqual([3203, 3204, 3205, 3206, 3211].map((id) => val(P, d, id, 24)), [18, 7, 15, 900, 5500]);
  const Q = UNITS[355].P, e = other(Q); Q.setType(e, Q.blockOf('ampB'), 321); Q.putAny(e, 256, 7, 1); assert.match(JSON.stringify(Q.toCommon(e).effects), /Dual Rectifier/, 'the amp that plays');
});

test('the Connect page of all seven units thanks the gdigi project and says that no code was copied', async () => {
  for (const n of [150, 155, 250, 255, 355, 500, 1000]) {
    const { default: rp } = await import(`../js/devices/defs/digitech-rp${n}.js`);
    assert.match(rp.credits.text, /gdigi.*reference and checking only; no code was copied/, `RP${n}`);
    assert.equal(rp.credits.href, 'https://github.com/desowin/gdigi');
  }
});

test('the GNX4 and GNX3000 carry the same thank-you to gdigi', async () => {
  for (const n of ['gnx4', 'gnx3000']) {
    const d = (await import(`../js/devices/defs/digitech-${n}.js`)).default;
    assert.match(d.credits.text, /gdigi.*reference and checking only; no code was copied/, n);
  }
});

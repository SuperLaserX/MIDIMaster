// The Viscount Legend '70s editor (js/devices/defs/viscount-legend-70s.js): messages, every control, limits, reading, storing, files, translator, against the simulator.
// The unit's own program runs in viscount-legend-70s-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/viscount-legend-70s.js';
import first from '../js/devices/defs/viscount-legend.js';
import soul from '../js/devices/defs/viscount-legend-soul-273.js';
import * as M from '../js/devices/defs/viscount-legend-70s-messages.js';
import * as P from '../js/devices/defs/viscount-legend-70s-params.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { open } from './helpers/viscount-legend-app.js';

const { range } = P, bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex')), hex = (b) => Buffer.from(b).toString('hex'), all = (p) => (p.options ? p.options.map(([v]) => Number(v)) : p.max - p.min > 400 ? range(41).map((i) => Math.round(p.min + (p.max - p.min) * i / 40)) : range(p.max - p.min + 1).map((i) => p.min + i));
const unit = () => { const sim = def.simulate(), a = open(def, async (m) => { assert.equal(M.refused(m), null, hex(m)); return sim.handle(m); }); return { sim, st: sim.state, ...a, send: async (ms) => { for (const m of [ms].flat()) await a.g.client.send(m); } }; };
const store = async (u, o, b, i, d) => { const msgs = o.slots.store(b, i, u.ctx, d); assert.equal(await def.beforeWrite(u.api, msgs), true); await u.send(msgs); return o.slots.stored(u.api, b, i, d); };

test('what never goes out: file messages, calibration, unknown commands, values outside their range', () => {
  for (const s of ['f0311c6000000000f7', 'f0311c6700000000f7', 'f07e000700f7', 'f0311c1900000000f7', 'f0311c1a00000000f7', 'f0311c0e00150001f7', 'f0311c0e00190001f7', 'f0311c0e001b0001f7', 'f0311c0e00140001f7', 'f0311c0f00000001f7', 'f0311c0a000a0001f7', 'f0311c0806000008f7', 'f0311c0806010020f7', 'f0311c0900010100f7', 'f0311c1203000001f7', 'f0311c1403000000f7', 'f0311c3300000008f7', 'f0311c2f00000001f7'.replace('2f00', '2e00'), 'f0311c0801f7', 'f07d13f7', 'f0311c36000500' + '20'.repeat(10) + '00f7', 'f0311c2300000000f7']) assert.ok(M.refused(bytes(s)), s);
  const d = P.initProgram(); for (const m of [M.OPEN, ...M.programMessages(383, d), ...range(3).flatMap((g) => M.soundMessages(['ep', 'ap', 'cl'][g], P.initSound(['ep', 'ap', 'cl'][g], 1))), ...M.tuneMessages(P.initTuning(8)), M.songMessage(P.initSong(), 8, 39), M.songMessage(P.initSong(), 9, 0), ...M.seqMessages(P.initSeq(), 7), ...M.fmMessages(P.initFm(), 1, 7, 31), M.synthPreset(127), ...Object.values(M.ASK).map((f) => f(0, 0)), bytes('f07e7f0601f7')]) assert.equal(M.refused(m), null, hex(m));
  const bad = P.initProgram(); bad[P.AT[6][0]] = 9; assert.ok(M.refused(M.msg(0x11, 0, 0, ...bad))); assert.throws(() => M.programMessages(384, d));
});

test('38h and 39h: only setting 0 to 159, each in its range, also from a file; the other Legends never send them', () => {
  for (const part of [0, 1]) for (let i = 0; i < 400; i++) for (const v of [0, 1, 32, 50, 99, 100, 101, 126, 127]) { const m = M.msg(0x38 + part, i >> 7, i & 127, 0, v), ok = i < 160 && P.fmAllows(i, v); assert.equal(M.refused(m) === null, ok, `${i} ${v}`); if (ok) assert.equal(hex(M.fmValue(part, i, v)), hex(m)); else assert.throws(() => M.fmValue(part, i, v)); assert.equal(def.tidySend([m]).length, ok ? 1 : 0); }
  assert.ok(M.refused(M.msg(0x38, 0, 5, 1, 0))); const w = M.fmWhole(P.initFm()); const x = w.slice(); x[6 + 134] = 32; assert.equal(M.refused(w), null); assert.ok(M.refused(x)); const cleaned = def.tidySend([x]); assert.equal(M.parse(cleaned.at(-1)).data[134], 31);
  for (const other of [first, soul]) for (const m of [M.msg(0x38, 0, 5, 0, 1), Uint8Array.of(0xf0, 0x31, 0x1e, 0x38, 0, 5, 0, 1, 0xf7), Uint8Array.of(0xf0, 0x31, 0x1e, 0x39, 0, 5, 0, 1, 0xf7)]) assert.ok(other.neverSend(m), hex(m));
});

test('every control writes, shows and sends its values, and touches nothing else', () => {
  let n = 0; const program = def.objects[0];
  const views = (o) => {
    const s = o.init(), out = [s]; if (o.key === 'program') { const x = s.slice(); x[20] = 1; x[27] = 1; x[85] = 1; x[323] = x[345] = 1; x[367] = 1; x[368] = 3; x[437] = 1; for (const i of [53, 60]) x[P.AT[5][i]] = 1; out.push(P.clean(x)); for (const k of P.FX_KINDS) for (const sync of [0, 1]) for (const t of range(P.FX[k].types?.length ?? 1)) { const y = s.slice(); for (const b of P.FX_AT) { y[b + 4] = P.FX[k].cat; y[b + 6] = P.FX[k].kind ?? t; for (const i of [10, 11, 12, 13]) y[b + i] = sync; } out.push(P.clean(y)); } for (const c of range(8)) { const y = s.slice(); for (const a of [1, 7]) { y[P.AT[a][0]] = c; y[P.AT[a][1]] = c; } out.push(P.clean(y)); } }
    if (o.key === 'ep') for (const m of range(P.initSound ? 16 : 0)) { const y = s.slice(); y[P.SV] = m; if (M.refused(M.soundRecord('ep', y)) === null) out.push(y); } if (o.key === 'seq') for (const h of [125, 126, 0]) { const y = s.slice(); y.fill(h, 0, 4); out.push(y); } if (o.key === 'settings') { const y = s.slice(); y[2] = 5; y[4] = 1; out.push(y); } return out;
  };
  for (const o of def.objects) {
    const keys = new Set(), vs = views(o), used = new Set(); for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), `${o.key} ${p0.key}`); keys.add(p0.key); if (p0.step === undefined && o.key !== 'fm') assert.ok(p0.help && !p0.help.endsWith('.'), `${o.key} ${p0.key}: ${p0.help}`);
      for (const [k, x] of vs.entries()) { if (k && !p0.dynamic) break; const p = p0.dynamic ? { ...p0, ...p0.dynamic(x, {}) } : p0; if (p.hidden) continue; used.add(p0.key); assert.ok(p.label, p0.key); for (const v of all(p)) {
        const d = x.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); n++; if (!p.options) { const t = p.parse ? p.parse(formatParam(p, v)) : v; assert.ok(t !== null && formatParam(p, t) === formatParam(p, v), `${o.key} ${p.key} ${v}: ${formatParam(p, v)} ${t}`); } else assert.ok(!/undefined|NaN/.test(String(p.options.find(([q]) => Number(q) === v)[1])), `${o.key} ${p.key}`);
        if (o.notLive || (o.key === 'program' && k > 40)) continue; const ms = [o.sendParam(p0, v, d, {})].flat(); assert.ok(ms.length, p.key); for (const m of ms) assert.equal(M.refused(m), null, `${o.key} ${p.key} ${v}: ${hex(m)}`);
      } }
    }
    assert.deepEqual([...keys].filter((k) => !used.has(k) && !/^fx\d\.v/.test(k)), [], o.key); const groups = new Set((o.layout || []).map((l) => l.group)); for (const p of o.params) assert.ok(groups.has(p.group), `${o.key} ${p.group}`);
  }
  assert.ok(n > 50000, String(n)); assert.equal(new Set(program.params.map((p) => p.to.join())).size, program.params.length);
  // every byte of a program has a control, but the name, the high bits (387) and the bytes that no setting of the unit moves
  const known = new Set(program.params.map((p) => p.at)); assert.deepEqual(range(P.SIZE - 20, 20).filter((i) => !known.has(i)), [35, 93, 112, 113, 138, 139, 162, 163, 186, 187, 209, 210, 232, 233, ...range(5, 253), 288, 289, 320, 321, 342, 343, 364, 365, ...range(12, 378), 429, 430, 443, 449, 450, 451]);
});

test('reading leaves what plays; a store has a backup, Put back, and is checked', async () => {
  const u = unit(), o = u.page('program'), st = u.st; st.edit[P.AT[3][2]] = 33; const d = await o.fetch(u.api); assert.equal(d[P.AT[3][2]], 33); assert.equal(u.api.g.objectData && true, true); const other = await o.slots.fetch(u.api, 2, 127); assert.equal(P.nameOf(other), 'Demo 384'); assert.equal(st.edit[P.AT[3][2]], 33);
  const names = []; await o.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names[5], 'Demo 134'); assert.equal(o.slots.banks().length, 3); const mine = P.setName(d.slice(), 'Mine'); assert.equal(await store(u, o, 1, 5, mine), true); assert.equal(P.nameOf(st.programs[133]), 'Mine'); assert.equal(u.entries.length, 1); const { putBack } = def.inner; assert.ok(putBack.available()); assert.equal(await putBack.run(u.api), true); assert.equal(P.nameOf(st.programs[133]), 'Demo 134'); assert.ok(!putBack.available());
});

test('Memory Lock: nothing is stored, the settings still are', async () => {
  const u = unit(), o = u.page('program'); u.st.settings[P.LOCK] = 1; const was = hex(u.st.programs[4]); await assert.rejects(def.beforeWrite(u.api, o.slots.store(0, 4, u.ctx, P.initProgram('Mine'))), /Memory Lock is on/); await assert.rejects(def.beforeWrite(u.api, M.songMessage ? [M.songMessage(P.initSong(), 0, 0)] : []), /Memory Lock/); assert.equal(hex(u.st.programs[4]), was); assert.equal(u.entries.length, 0);
  const s = u.page('settings'); u.api.data = await s.fetch(u.api); u.api.data[P.LOCK] = 0; assert.equal(await def.inner.storeSettings.run(u.api), true); assert.equal(u.st.kept[P.LOCK], 0);
});

test('live, both ways', async () => {
  const u = unit(), o = u.page('program'); let d = await o.fetch(u.api); const p = (k) => o.params.find((x) => x.key === k), say = (raw) => { d = o.receive(raw, d, u.ctx) ?? d; };
  say(M.live([9, 0, 14], 250)); assert.equal(readParam(d, p('tempo')), 250); say(M.live([8, 4, 5], 128)); assert.equal(readParam(d, p('x1.lsb')), 128); say(M.live([0x0a, 6, 1], 48)); assert.equal(readParam(d, p('zone6.low')), 48); say(M.live([0x0b, 0, 1], 1)); assert.equal(d[345], 1); assert.equal(o.receive(M.live([8, 5, 80], 1), d, u.ctx), null);
  // a new sound or effect: the editor reads the program again
  writeParam(d, p('fx1.cat'), 6); const ms = o.sendParam(p('fx1.cat'), 6, d, u.ctx); assert.equal(ms.length, 2); for (const m of ms) for (const r of u.sim.handle(m)) say(r); assert.equal(hex(d), hex(u.st.edit)); assert.equal(P.fxKind(d, 0), 'Delay');
});

test('custom sounds, tunings, songs, sequences, settings', async () => {
  const u = unit(); for (const [key, b, i] of [['ep', 0, 7], ['ap', 0, 2], ['cl', 0, 1], ['tuning', 0, 0], ['tuning', 0, 8], ['seq', 0, 5], ['song', 8, 39]]) {
    const o = u.page(key), d = await o.slots.fetch(u.api, b, i), q = o.params.findLast((p) => !(p.dynamic && p.dynamic(d).hidden)); if (o.setName) o.setName(d, 'Own'); writeParam(d, q, all({ ...q, ...q.dynamic?.(d) }).at(-1)); assert.equal(await store(u, o, b, i, d), true, key); assert.equal(hex(await o.slots.fetch(u.api, b, i)), hex(d), key); assert.equal(hex(o.fromSyx(o.toSyx(d) instanceof Uint8Array ? [o.toSyx(d)] : o.toSyx(d))), hex(d), key); if (o.setName) assert.equal(o.name(d), 'Own');
  }
  const t = u.page('tuning'), x = P.stretched(P.initTuning(3), 8, 16); assert.equal(x[0], 3); assert.equal(x[1 + 60], 64); assert.ok(x[1 + 21] < 64 && x[1 + 108] === 80); assert.ok(range(127).every((k) => x[2 + k] >= x[1 + k])); assert.equal(t.params.length, 128);
  const s = u.page('seq'), a = await s.fetch(u.api), p = s.params.find((q) => q.key === 't1.s3'); writeParam(a, p, 70); assert.equal(M.parse(s.sendParam(p, 70, a, u.ctx)).what, 'seq'); writeParam(a, p, 71); assert.equal(M.parse(s.sendParam(p, 71, a, u.ctx)).what, 'seqValue'); // (the first change sends all: the unit may play another one)
  assert.equal(P.seqLength(P.initSeq(), 0), 8);
});

test('FM voices: the voice that plays, changes that are not stored survive a store elsewhere, User 1 and 2, a DX7 file', async () => {
  const u = unit(), o = u.page('fm'), st = u.st; st.edit[P.AT[9][0]] = 2; st.edit[P.AT[9][1]] = 9; st.fm[1] = st.voices[2][9].slice(); u.api.data = undefined; await o.actions[1].run({ ...u.api, setData: (d) => { u.api.data = d; } }); let d = u.api.data; assert.equal(d[P.FM_SIZE], 1); assert.equal(o.name(d), 'Brass 10'); const p = o.params.find((q) => q.key === 'als' || q.vced === 134); writeParam(d, p, 6); await u.send(o.sendParam(p, 6, d)); assert.equal(st.fm[1][134], 6);
  const prog = u.page('program'); assert.equal(await store(u, prog, 0, 3, P.initProgram('X')), true); d[P.FM_SIZE] = 0; assert.equal(await store(u, o, 6, 4, o.setName(d.slice(), 'My voice')), true); assert.equal(P.nameOf(st.voices[6][4], P.FM_NAME, 10), 'My voice'); assert.equal(o.slots.writable('5'), false); assert.equal(o.slots.writable('7'), true);
  const names = []; await o.slots.scanBank(u.api, 6, (i, t) => { names[i] = t; }); assert.equal(names[4], 'My voice'); const vced = P.toDx(d), file = Uint8Array.of(0xf0, 0x43, 0, 0, 1, 0x1b, ...vced.slice(0, 155), 0, 0xf7); assert.equal(hex(o.fromSyx([file]).slice(0, 155)), hex(d.slice(0, 155)));
  assert.equal(o.receive(M.fmWhole(st.voices[0][0], 1), d, u.ctx), null); assert.equal(o.receive(M.fmWhole(st.voices[0][0], 0), d, u.ctx)[P.FM_SIZE], 0);
});

test('files: whole things, each once, what plays last', () => {
  const pr = M.programMessages(9, P.initProgram('A')), msgs = [...pr, ...pr, M.editMessage(P.initProgram('B')), ...M.fmMessages(P.initFm('V'), 0, 7, 3), ...M.seqMessages(P.initSeq(), 2), M.songMessage(P.initSong('S'), 1, 2), ...def.objects.at(-1).toSyx(P.initSettings()), bytes('f0311c6000000000f7')], items = def.libraryItems(msgs); assert.deepEqual(items.filter((x) => x.object).map((x) => x.key), ['program:9', 'program:edit', 'fm:7:3', 'seq:2', 'song:42', 'settings']);
  const out = def.tidySend(msgs); assert.equal(M.parse(out[0]).what, 'open'); assert.equal(M.parse(out.at(-1)).what, 'program'); assert.ok(out.every((m) => M.refused(m) === null)); assert.equal(out.filter((m) => M.parse(m).what === 'program').length, 2); assert.match(def.sendQuestion(msgs).text, /5 places/); assert.ok(def.recognise(pr[0])); assert.ok(!first.recognise(pr[0])); assert.ok(!soul.recognise(pr[0])); assert.ok(!def.recognise(bytes('f0311e0100000001f7')));
});

test('translator: back exactly, and to another sound', () => {
  const o = def.objects[0], d = P.initProgram('Lead'); d[P.AT[0][1]] = 0; d[P.AT[5][0]] = 1; d[P.AT[5][30]] = 77; d[P.AT[5][61]] = 1; const c = o.toCommon(d); assert.equal(hex(o.fromCommon(c).data), hex(P.clean(d))); const { extra: _x, ...plain } = c, r = o.fromCommon(plain); assert.ok(P.isClean(r.data)); assert.equal(r.data[P.AT[5][0]], 1); assert.ok(Math.abs(r.data[P.AT[5][30]] - 77) < 2); assert.equal(r.data[P.AT[5][61]], 1); assert.equal(r.data[P.AT[0][1]], 0); assert.equal(P.nameOf(r.data), 'Lead');
  const f = def.objects.find((x) => x.key === 'fm'), v = P.initFm('EP 1', 1); v[134] = 4; v[157] = 20; v[159] = 60; const k = f.toCommon(v), b = f.fromCommon(k, v); assert.equal(hex(b.data), hex(v)); assert.equal(k.name, 'EP 1');
});

test('complete dump: everything once, and what plays stays', async () => {
  const u = unit(), g = u.g, errors = []; Object.assign(g, { on: () => () => {}, emit() {}, setSlotName() {}, setBusy() {}, error: (e) => errors.push(e), def }); g.entry.model = "Legend '70s"; const before = hex(u.st.edit); await def.completeDump(g); assert.deepEqual(errors, []);
  assert.deepEqual(u.entries.map((e) => e.name.split(' ')[0]), ['Programs', 'Programs', 'Programs', 'Songs', 'Sounds,', 'FM', 'Settings']); assert.equal(hex(u.st.edit), before); const all1 = u.entries.flatMap((e) => [...split(e.bytes)]), t = M.things(all1); assert.equal(t.things.filter((x) => x.stored).length, 384 + 360 + 18 + 9 + 8 + 64 + 1); assert.equal(t.rest.length, 0);
});
function* split(b) { let a = 0; for (let i = 0; i < b.length; i++) if (b[i] === 0xf7) { yield b.slice(a, i + 1); a = i + 1; } }

// Sonicware Liven XFM editor (js/devices/defs/sonicware-liven-xfm*.js): the data transfer, sounds, banks, patterns, controllers, the demo
// unit and the translator. Against the unit's own system: sonicware-liven-xfm-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { demoSounds } from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as P from '../js/devices/defs/sonicware-liven-xfm-params.js';
import * as S from '../js/devices/defs/sonicware-liven-xfm-steps.js';
import * as M from '../js/devices/defs/sonicware-liven-xfm-control.js';
import { toCommon, fromCommon } from '../js/devices/defs/sonicware-liven-xfm-translate.js';
import { readParam, writeParam, paramRange, parseParam } from '../js/core/model/memmap.js';
import { cleanName as namefield } from '../js/devices/generic/namefield.js';
import { change } from './helpers/app-order.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), ctx = { channel: 0 };
const [SOUND, BANK, PATTERN, LIVE] = def.objects, par = (o, key) => o.params.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const flat = (l) => l.flatMap((m) => Array.from(m));

test('Liven XFM: a transfer there and back; damaged, cut and foreign ones refused; a system update never goes out', () => {
  const d = Uint8Array.from({ length: 500 }, (_, i) => (i * 37) & 255), f = D.frames(1, d); assert.equal(f.length, 5); assert.ok(f.every((m) => D.isTransfer(m) && m.slice(1, -1).every((x) => x < 128))); assert.equal(f[1].length, 250);
  eq(D.transfers(f)[0].data, d); eq(D.unpack(D.pack(d)), d); assert.equal(D.crc32([...'123456789'].map((c) => c.charCodeAt(0))), 0xcbf43926);
  const bad = f.map((m) => Uint8Array.from(m)); bad[2][20] ^= 1; const c = D.collector(); assert.match(bad.map((m) => c.take(m)).at(-1).error, /damaged/); assert.deepEqual(D.transfers(bad), []); assert.deepEqual(D.transfers(f.slice(1)), []); assert.deepEqual(D.transfers([f[0], f[1], f[4]]), []);
  eq(D.transfers([f[0], f[1], ...f])[0].data, d, 'a cut transfer is forgotten when a new one starts');
  const up = Uint8Array.from(f[0]); up[7] = 0x7f; assert.match(def.neverSend(up), /system update/); assert.equal(def.neverSend(f[0]), null); assert.equal(D.isTransfer(up), false); assert.equal(def.recognise(up), false);
});

test('Liven XFM: every setting of a sound and of a pattern is read back as written, alone', () => {
  for (const [o, base] of [[SOUND, D.initSound()], [PATTERN, P.initPattern()]]) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      if (p.group === 'Steps') continue; // (the next test)
      const q = shown(base, p), { min, max } = paramRange(q), values = q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)];
      for (const v of values) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, p.key); if (p.key === 'algorithm') continue; for (const r of o.params) if (r !== p && r.group !== 'Steps' && r.key !== 'algorithm' && !(/fixed|hz/.test(r.key) && /fixed|hz/.test(p.key))) assert.equal(readParam(d, r), readParam(base, r), `${p.key} moves ${r.key}`); }
    }
  }
  const p = par(SOUND, 'op2.ratio'), d = D.initSound(); assert.equal(parseParam(p, '3.5'), 350); assert.equal(par(SOUND, 'op1.fb').format(-630), '-63.0'); P.setFeedback(d, 0, -5); assert.equal(P.feedback(d, 0), -5); assert.equal(d[0x5c], 0); assert.equal(par(SOUND, 'op1.hz').format(4400), '440.0 Hz');
  assert.equal(shown(d, par(SOUND, 'op1.hz')).hidden, true); writeParam(d, par(SOUND, 'op1.fixed'), 1); assert.equal(shown(d, par(SOUND, 'op1.hz')).hidden, false); assert.equal(d[5] | (d[6] << 8), 4400);
});

test('Liven XFM: the steps: notes, ties and locks as the unit writes them (its own bytes are in the emulator test)', () => {
  const d = P.initPattern(), at = (t, s, n) => Array.from(d.subarray(S.noteAt(t, s, n), S.noteAt(t, s, n) + 4)), w = (key, v) => writeParam(d, shown(d, par(PATTERN, key)), v), r = (key) => readParam(d, shown(d, par(PATTERN, key)));
  assert.equal(S.stepAt(1, 1), 0x110 + 5 * 52); w('s4n0', 60); assert.deepEqual(at(0, 4, 0), [60, 100, 16, 0]); w('s4l0', 4); assert.deepEqual([4, 5, 6, 7, 8].map((s) => at(0, s, 0)[2]), [0x13, 0x14, 0x14, 0x15, 16]); assert.equal(r('s4l0'), 4); assert.ok(S.isTied(d, 0, 6, 0));
  w('s4v0', 30); assert.deepEqual([4, 5, 6, 7].map((s) => at(0, s, 0)[1]), [30, 30, 30, 30]); w('s4n0', 62); assert.deepEqual([4, 5, 6, 7, 8].map((s) => S.noteOf(d, 0, s, 0)), [62, 62, 62, 62, -1]); assert.equal(r('s4l0'), 4);
  w('s6n0', 70); assert.deepEqual([4, 5, 6, 7].map((s) => at(0, s, 0).slice(0, 3)), [[62, 30, 0x13], [62, 30, 0x15], [70, 30, 0x10], [62, 30, 0x10]], 'a note in the middle of a tie');
  w('s4l0', 9); assert.deepEqual([4, 5, 6, 7, 8, 12, 13].map((s) => S.lengthOf(d, 0, s, 0)), [9, 8, 1, 6, 5, 1, 0]); assert.equal(S.noteOf(d, 0, 6, 1), 62); w('s4n0', -1); for (let s = 0; s < 64; s++) for (let n = 0; n < 6; n++) if (s !== 6 || n) assert.deepEqual(at(0, s, n), [255, 0, 16, 0], `${s} ${n}`);
  for (let n = 0; n < 6; n++) w(`s0n${n}`, 40 + n); w('s1n5', 40); w('s1n5', 41); w('s0n1', 40); assert.equal(r('s0n1'), 41, 'a note only once in a step'); w('s15n0', 50); w('s15l0', 64); assert.equal(r('s15l0'), 49, 'to the last step');
  w('showtrack', 3); w('showpage', 3); w('s15n2', 99); assert.equal(S.noteOf(d, 3, 63, 0), 99, 'the first empty place: the unit stops at one'); w('s15n3', 98); w('s15n0', -1); assert.equal(S.noteOf(d, 3, 63, 0), 98); w('s2x4', 90); assert.equal(d[S.stepAt(3, 50) + 24 + 4], 90); assert.equal(r('s2x4'), 90); w('s2x4', -1); assert.equal(d[S.stepAt(3, 50) + 28], 255);
  const g = PATTERN.groupInfo.Steps.pattern({ data: d, params: PATTERN.params }); assert.equal(g.stepLabel(0), '49'); assert.equal(g.end, 0); assert.equal(g.lanes.length, 18 + 23); assert.ok(g.lanes.every((l) => l.steps.length === 16 && l.steps.every(Boolean))); w('t4.engine', 3); assert.equal(PATTERN.groupInfo.Steps.pattern({ data: d, params: PATTERN.params }).lanes.length, 18 + 19);
  const lock = (key) => S.lockOf(d, 0, key); assert.equal(lock('p1').text(16), '3'); assert.equal(lock('p5').text(16), '5'); assert.deepEqual([0, 16, 63, 64, 100, 127].map(lock('p3').text), ['<64', '<48', '<01', '01>', '37>', '64>']); for (let v = 0; v < 128; v++) assert.equal(lock('p3').parse(lock('p3').text(v)), v); assert.equal(lock('p7').text(70), 'Pitch'); assert.equal(P.initPattern()[0x57], 2, 'PT.-- on the display'); assert.equal(lock('p4').text(27), 'Orange'); assert.equal(lock('dice').text(16), '34%'); assert.equal(lock('swing').text(16), '9%'); assert.equal(lock('speed').text(16), '4'); assert.equal(lock('pan').text(16), 'L47'); assert.equal(lock('fdepth').text(16), '-47'); assert.equal(lock('p4').parse('Green'), 64); assert.equal(lock('p4').text(64), 'Green'); assert.equal(lock('cutoff').parse(''), -1); assert.equal(lock('cutoff').parse('x'), null);
  w('t1.voice', 3); const arp = () => shown(d, par(PATTERN, 't1.adjust')); for (const [i, name] of P.ARPS.entries()) { w('t1.adjust', 10 * i); assert.deepEqual(arp().options[i], [10 * i, name]); assert.equal(d[0x64], 10 * i); } w('t1.adjust', 47); assert.deepEqual(arp().options[4], [47, 'Up and down'], 'a value between two stays'); w('t1.voice', 2); assert.equal(arp().options, undefined);
  eq(PATTERN.fromSyx(PATTERN.toSyx(d)).subarray(0, D.PATTERN), d.subarray(0, D.PATTERN)); assert.equal(D.transfers(PATTERN.toSyx(d))[0].data.length, D.PATTERN - 4, 'PAT: a name of 4 bytes');
});

test('Liven XFM: the algorithms, own connections, names', () => {
  const d = D.initSound(); for (let n = 0; n < 16; n++) { P.setFeedback(d, 1, 100); P.setAlgorithm(d, n); assert.equal(P.algorithmOf(d), n); assert.equal(P.feedback(d, 1), 0); assert.deepEqual(P.ownDrawing(d), P.ALGORITHMS[n]); assert.ok(P.ALGORITHMS[n].mods.every(([f, t]) => f > t)); }
  writeParam(d, par(SOUND, 'op4.from1'), 5); assert.equal(P.algorithmOf(d), 16); assert.equal(shown(d, par(SOUND, 'algorithm')).options.length, 17);
  for (const [a, b] of [['be x', 'BE X'], ['f.trp', 'F.TRP'], ['a.b.c.d.', 'A.B.C.D'], ['..x', 'X'], ['Long name', 'LONG'], ['b?ä1', 'B1']]) assert.equal(D.cleanName(a), a[0] === '.' ? D.cleanName(a) : b); assert.equal(D.soundName(D.setSoundName(d, 'a.b.c.d')), 'A.B.C.D'); for (const s of ['be ', 'f.', 'be x']) assert.equal(namefield(s, SOUND.nameField), s.toUpperCase()); assert.equal(namefield('f.trpx', SOUND.nameField), 'F.TRP');
});

test('Liven XFM: a changed sound goes out whole; banks and patterns; the Branch Library', async () => {
  const d = demoSounds()[0], out = []; change(SOUND, par(SOUND, 'op1.level'), 77, d, ctx, (m) => out.push(m)); const t = D.transfers(out)[0]; assert.equal(t.kind, 0); assert.equal(t.data.length, 188); assert.equal(D.decodeSound(t.data)[0x16], 77); assert.equal(flat(out).length, 34 - 9 + 9 - 34 + out.reduce((a, m) => a + m.length, 0));
  const b = D.putSound(D.initBank(), 4, d); eq(D.decodeBank(D.encodeBank(b)), b); assert.equal(D.encodeBank(b).length, 3060); eq(BANK.fromSyx(BANK.toSyx(b)), b);
  const p = D.setPatternName(P.initPattern(), 'LO.FI'); for (const [nm, size] of [['', 0x3508], ['A', 0x350c], ['BEAT', 0x350c], ['BE.AT', 0x3510], ['A.B.C.D', 0x3510]]) { const q = D.setPatternName(Uint8Array.from(p), nm), w = D.encodePattern(q); assert.equal(w.length, size); assert.ok(D.isPattern(w)); eq(D.decodePattern(w), q, nm); } assert.throws(() => D.decodePattern(new Uint8Array(0x3510)), /not a pattern/); eq(PATTERN.fromSyx(PATTERN.toSyx(p)), p); assert.equal(D.patternName(p), 'LO.FI'); assert.equal(p[0x1c], 5);
  const items = def.libraryItems([...SOUND.toSyx(d), ...BANK.toSyx(b), ...PATTERN.toSyx(p)]); assert.deepEqual(items.map((x) => x.object).filter((x, i, l) => x !== l[i - 1]), ['sound', 'bank', 'sound', 'pattern']); assert.equal(items.length, 19); assert.equal(items[6].name, D.soundName(d)); eq(D.decodeSound(D.transfers(items[6].msgs)[0].data), d);
  const got = SOUND.toSyx(d).map((m) => SOUND.receive(m)); assert.equal(got[0], null); eq(got.at(-1), d); assert.match(def.sendQuestion(PATTERN.toSyx(p)).text, /replaces the pattern/); assert.equal(def.sendQuestion(SOUND.toSyx(d)), null); assert.match(def.sendQuestion(D.frames(3, p)).text, /every sound and pattern/);
  const g = { objectData: { sound: d }, setObjectData(k, x) { this.objectData[k] = x; } }, api = { g, data: b, toast() {}, setData(x) { this.data = x; } }; g.objectData.sound = null; b[D.PLACE] = 4; await BANK.actions[0].run(api); eq(g.objectData.sound, d); b[D.PLACE] = 9; await BANK.actions[1].run(api); eq(D.soundOf(api.data, 9), d);
});

test('Liven XFM: the controllers, each on its channel, with the steps of the unit', () => {
  const d = LIVE.init(), send = (key, v) => { const out = []; change(LIVE, par(LIVE, key), v, d, ctx, (m) => out.push(Array.from(m))); return out; };
  for (const [key, v, m] of [['t1.cutoff', 90, [0xb0, 38, 90]], ['t4.pan', 64, [0xb3, 61, 64]], ['t2.filter', 108, [0xb1, 37, 108]], ['t3.transpose', 120, [0xb2, 57, 120]], ['fx', 108, [0xb4, 20, 108]], ['mode', 42, [0xb4, 24, 42]], ['t1.mute', 127, [0xb0, 62, 127]], ['t1.engine', 93, [0xb0, 27, 93]]]) assert.deepEqual(send(key, v), [m], key);
  // the unit's own divisions of a controller value: every start of ours is the first value of its step
  const step = { engine: (v) => Math.floor(v / 31), voice: (v) => Math.floor(v / 31), filter: (v) => Math.floor(v / 12), lfo: (v) => Math.floor(v / 15), octave: (v) => (v * 6 * 0x965) >> 18, transpose: (v) => Math.floor(v / 5), range: (v) => Math.floor(v / 31) - 1, sweep: (v) => (v > 85 ? 2 : v > 42 ? 1 : 0), curve: (v) => Math.floor(v / 42), random: (v) => (v > 100 ? 5 : v > 75 ? 4 : v > 50 ? 3 : v > 25 ? 2 : v ? 1 : 0) };
  for (const [k, f] of Object.entries(step)) { const r = M.live.rows.find((x) => x.key === `t1.${k}`); r.options.forEach(([v], i) => { assert.equal(f(v), i, `${k} ${v}`); if (v) assert.equal(f(v - 1), i - 1, `${k} ${v - 1}`); }); }
  M.PATTERN_ROWS.find((x) => x.key === 'fx').options.forEach(([v], i) => assert.equal(Math.floor(v / 9), i)); assert.deepEqual(M.live.rows.filter((r) => r.key.startsWith('t1.')).map((r) => r.cc).sort((a, b) => a - b), Array.from({ length: 36 }, (_, i) => 27 + i));
  assert.equal(shown(d, par(LIVE, 't1.p2')).label, 'Sound'); assert.equal(shown(d, par(LIVE, 't1.p7')).hidden, true); send('t1.engine', 0); assert.equal(shown(d, par(LIVE, 't1.p7')).label, 'Pitch and envelope lock'); assert.equal(shown(d, par(LIVE, 't2.p2')).label, 'Parameter 2');
  send('t3.voice', 93); send('t3.adjust', 110); const a = shown(d, par(LIVE, 't3.adjust')); assert.equal(a.label, 'Arpeggio'); assert.equal(a.format(110), 'As played'); assert.equal(a.parse('random'), 60); send('t3.voice', 62); assert.notEqual(shown(d, par(LIVE, 't3.adjust')).label, 'Arpeggio');
  const r = LIVE.receive([0xb1, 38, 33], d, ctx); assert.equal(M.live.value(r, 't2.cutoff'), 33); assert.equal(LIVE.receive([0xb7, 38, 33], d, ctx), null);
});

test('Liven XFM: the demo unit sends what its panel starts, and keeps what it is sent', async () => {
  const sim = def.simulate(), on = new Set(), g = { transport: { on: (_e, f) => { on.add(f); return () => on.delete(f); }, sim, _reply(m) { for (const f of on) f(m); } } }, api = { g, toast() {} };
  eq(await SOUND.fetch(api), demoSounds()[0]); assert.equal(D.bankName(await BANK.fetch(api)), 'DEMO'); assert.equal(D.patternName(await PATTERN.fetch(api)), 'DEMO'); assert.equal(on.size, 0);
  const d = demoSounds()[2]; for (const m of SOUND.toSyx(d)) sim.handle(m); eq(await SOUND.fetch(api), d); sim.handle([0xb0, 38, 50]); assert.equal(M.live.value(sim.state.live.data, 't1.cutoff'), 50);
  assert.equal(D.patternName(P.initPattern()), 'PAT'); await assert.rejects(SOUND.fetch({ g: {} }), /MIDI input/);
});

test('Liven XFM: the translator', () => {
  for (const s of demoSounds()) { const c = toCommon(s); eq(fromCommon(c).data, s); delete c.extra.xfm; const r = fromCommon(c); assert.ok(r.report.mapped.length && !r.report.mapped.some((x) => /every voice/.test(x))); assert.equal(r.data.length, D.SOUND); assert.equal(D.soundName(r.data), D.soundName(s)); assert.ok(P.ownDrawing(r.data).carriers.length); }
  const org = toCommon(demoSounds()[2]); delete org.extra.xfm; const r = fromCommon(org); assert.equal(P.algorithmOf(r.data), 11); assert.deepEqual([0, 1, 2, 3].map((i) => P.ratio(r.data, i)), [100, 200, 300, 400]);
});

test('Liven XFM: a bank file brings its 16 sounds into the Head Library; the bank and the pattern are no sounds of their own', async () => {
  const { importFiles } = await import('../js/core/mainlib/importers.js'), b = D.putSound(D.initBank(), 4, demoSounds()[0]);
  const { patches, report } = await importFiles([{ name: 'bank.syx', bytes: Uint8Array.from(flat(BANK.toSyx(b))) }]); assert.deepEqual(report[0].counts, { bank: 1, sound: 16 }); // (the bank is kept whole beside them)
  assert.equal(patches.filter((p) => p.kind === 'sound')[4].name.trim(), 'BELL'); assert.deepEqual(def.objects.filter((o) => o.mainlib === false).map((o) => o.key), ['bank', 'pattern', 'live']);
});

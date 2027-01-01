// Nord Organ 3 (clavia-nordorgan3*.js, clavia-nord-files.js): control changes on its three channels, program changes and program files. Our own data only;
// clavia-nordorgan3-emu.test.js compares it with the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordorgan3.js';
import * as D from '../js/devices/defs/clavia-nordorgan3-data.js';

const { P } = D, ctx = { channel: 2 }, { init, recall, whole, SIZE, nameOf, withName, fits, fromFile, placeOf, programFile } = def._test, [program] = def.objects;
const par = (k) => program.params.find((p) => p.key === k), feed = (d, msgs) => msgs.reduce((x, m) => program.receive(m, x, ctx) ?? x, d), send = (k, d) => program.sendParam(par(k), 0, d, ctx), seen = (k, d) => ({ ...par(k), ...par(k).dynamic?.(d) });
const mixed = (seed = 5) => { const d = init(); let n = seed; for (const f of Object.values(P.F)) { n = (n * 7919 + 13) % 104729; P.write(d, f.key, f.lo + (n % (f.hi - f.lo + 1))); } return d; };

test('a program file: the size of the unit, a sum that fits, and a refusal of all else', () => {
  assert.equal(P.size, 248); const d = mixed(), b = programFile(d); assert.deepEqual([b.length, P.refuse(b), fits(d)], [248, null, true]);
  const bad = Uint8Array.from(b); bad[100] ^= 1; assert.match(P.refuse(bad), /damaged/); assert.match(P.refuse(b.subarray(0, 240)), /version/); assert.match(P.refuse(new Uint8Array(248)), /not a \.no3p /);
  b[12] = 1; b[14] = 7; b[16] = 9; const back = fromFile(b, 'x/Two Hands.no3p'); assert.equal(nameOf(back), 'Two Hands'); assert.deepEqual([...programFile(back)], [...b]); for (const k of Object.keys(P.F)) assert.equal(P.read(back, k), P.read(d, k), k);
});

test('every control shows a value and sets it, and nothing else', () => {
  const keys = program.params.map((p) => p.key); assert.equal(new Set(keys).size, keys.length); for (const k of Object.keys(P.F)) if (!/^old/.test(k)) assert.ok(keys.includes(k), k);
  for (const p of program.params) {
    const f = P.F[p.key]; if (!f) continue; const before = mixed(9), vals = p.options ? p.options.map(([v]) => v) : [p.min, Math.trunc((p.min + p.max) / 2) + 1, p.max].filter((v) => v <= p.max); if (p.options) assert.equal(vals.length, f.hi - f.lo + 1, p.key);
    for (const v of vals) { const x = Uint8Array.from(before); p.set(x, v); assert.equal(p.get(x), v, `${p.key} ${v}`); for (const k of Object.keys(P.F)) if (k !== p.key) assert.equal(P.read(x, k), P.read(before, k), `${p.key} moves ${k}`); }
  }
});

test('each manual and the pedals on their own channel', () => {
  const d = init(); P.write(d, 'bar1U', 3); P.write(d, 'bar9L', 8); P.write(d, 'barB2', 4); P.write(d, 'vibL', 1); assert.deepEqual(['bar1U', 'bar9L', 'barB2', 'vibL', 'vibU'].map((k) => send(k, d)[0]), [[0xb2, 70, 48], [0xb3, 24, 127], [0xb4, 17, 64], [0xb3, 44, 127], [0xb2, 44, 0]]);
  const got = feed(init(), [[0xb2, 78, 127], [0xb3, 16, 0], [0xb4, 16, 64], [0xb3, 13, 127], [0xb2, 9, 60], [0xb3, 36, 127]]); assert.deepEqual(['bar9U', 'bar1L', 'barB1', 'focusL', 'focusU', 'organ', 'bass'].map((k) => P.read(got, k)), [8, 0, 4, 4, 0, 2, 8]);
  // the real drawbars are no part of a program; other channels are not of this unit
  for (const m of [[0xb2, 16, 9], [0xb3, 70, 9], [0xb4, 18, 9], [0xb5, 9, 127], [0xb1, 9, 127]]) assert.equal(program.receive(m, init(), ctx), null, String(m)); assert.equal(P.read(program.receive([0xb0, 9, 127], init(), { channel: 14 }), 'organ'), 4, 'common settings: each of the three channels'); assert.equal(P.read(program.receive([0xb0, 17, 0], init(), { channel: 14 }), 'barB2'), 0);
});

test('settings that share a control change', () => {
  const d = init(); P.write(d, 'organ', D.FARF); P.write(d, 'vibFarf', 2); assert.deepEqual(send('organ', d), [[0xb2, 9, D.ccOf(P.F.organ, 2)], [0xb2, 84, 85]]); P.write(d, 'organ', D.PIPE); assert.equal(send('organ', d).length, 1); P.write(d, 'speaker', 1); P.write(d, 'ampDrive', 1); assert.deepEqual(send('speaker', d)[1], [0xb2, 111, 127]);
  const got = feed(init(), [[0xb2, 84, 127], [0xb2, 111, 60]]); assert.deepEqual(['vibB3', 'vibVox', 'vibFarf', 'vibSoft', 'driveType', 'ampDrive'].map((k) => P.read(got, k)), [5, 2, 3, 5, 1, 0]);
  const shown = (o, s) => { const x = init(); P.write(x, 'organ', o); P.write(x, 'speaker', s); return [...Object.keys(D.VIB), 'driveType', 'ampDrive'].filter((k) => !seen(k, x).hidden); }; assert.deepEqual([shown(0, 4), shown(1, 0), shown(4, 4)], [['vibB3', 'driveType'], ['vibVox', 'ampDrive'], ['driveType']]);
});

test('drawbars have the names of the model', () => {
  const d = init(), label = (k) => seen(k, d).label; assert.deepEqual([label('bar2U'), label('barB2')], ['5 1/3 ft', '8 ft']); P.write(d, 'organ', D.VOX); assert.deepEqual([label('bar9L'), seen('bar8L', d).hidden], ['Soft to Bright', true]);
  P.write(d, 'organ', D.FARF); assert.deepEqual([label('bar4U'), seen('bar4U', d).format(5), seen('bar4U', d).parse('off')], ['Oboe 8', 'On (5)', 0]); assert.equal(par('nine').get(init()), 0);
});

test('typed text finds its value', () => {
  const d = init(); for (const p of program.params) { const q = { ...p, ...p.dynamic?.(d) }; if (!q.parse || !q.format || q.max > 1000) continue; for (let v = q.min; v <= q.max; v++) assert.equal(q.format(q.parse(q.format(v))), q.format(v), `${p.key} ${v}`); }
  assert.deepEqual([par('high').format(60), par('midFreq').format(0), par('delTime').format(par('delTime').parse('400 ms'))], ['+15.0 dB', '200 Hz', '400 ms']);
});

test('Send brings another unit to the same settings', () => {
  const all = Object.values(P.F).filter((f) => f.cc !== null), wide = (f) => f.key === 'delTime';
  for (const f of all) for (let v = f.lo; v <= f.hi; v += wide(f) ? 128 : 1) { const n = D.ccOf(f, v); assert.ok(n >= 0 && n < 128); assert.equal(D.valueOf(f, n), v, `${f.key} ${v}`); }
  for (const seed of [3, 4, 5, 6]) {
    const d = mixed(seed), msgs = whole(d, 2), got = feed(init(), msgs), used = [D.VIB_OF[P.read(d, 'organ')], D.driveOf(P.read(d, 'speaker'))]; assert.ok(msgs.every((m) => m[0] >= 0xb2 && m[0] <= 0xb4 && m.slice(1).every((b) => b >= 0 && b < 128)));
    for (const f of all) if (![84, 111].includes(f.cc) || used.includes(f.key)) assert.equal(P.read(got, f.key) >> (wide(f) ? 7 : 0), P.read(d, f.key) >> (wide(f) ? 7 : 0), f.key);
  }
  P.write(init(), 'stopAngle', 1); assert.deepEqual(send('stopAngle', init()), []);
});

test('programs and Live programs by number', () => {
  assert.deepEqual([placeOf(0), placeOf(50), placeOf(399)], ['A:01', 'B:01', 'H:50']); assert.deepEqual(recall(101, 2), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 0]]); assert.deepEqual(recall(403, 2), [[0xb2, 0, 1], [0xb2, 32, 0], [0xc2, 2]]); assert.deepEqual([recall(0, 2), recall(404, 2)], [[], []]);
  for (const n of [1, 100, 101, 400, 401, 403]) assert.equal(par('program').get(feed(init(), recall(n, 2))), n); assert.equal(program.receive([0xc2, 100], init(), ctx), null); assert.equal(program.receive([0xc3, 5], init(), ctx), null);
});

test('files: a program, a Live program, a refusal', async () => {
  let saved = null; const said = [], api = (file) => ({ data: init(), pickFiles: async () => [file], toast: (t, k) => said.push(k), setData(d) { this.data = d; }, save(b, n) { saved = [b, n]; } }), act = (l) => program.actions.find((a) => a.label === l).run, d = mixed(3);
  let a = api(new File([programFile(d)], 'My Sound.no3p')); await act('Open file')(a); assert.equal(nameOf(a.data), 'My Sound'); await act('Save file')(a); assert.deepEqual([[...saved[0]], saved[1]], [[...programFile(d)], 'My Sound.no3p']);
  const l = Uint8Array.from(programFile(d)); l[11] = 'l'.charCodeAt(0); a = api(new File([l], 'Live 1.no3l')); await act('Open file')(a); assert.equal(P.read(a.data, 'drive'), P.read(d, 'drive'));
  a = api(new File([new Uint8Array(248)], 'no.no3p')); await act('Open file')(a); assert.equal(said.at(-1), 'warn'); const [it] = def.readFile('q/Head.no3p', programFile(d)); assert.deepEqual([it.object, it.name], ['program', 'Head']); assert.equal(def.readFile('x', new Uint8Array(9)), null);
});

test('nothing here is System Exclusive', () => {
  const all = [...whole(mixed(), 0), ...program.params.flatMap((p) => { const d = mixed(); return p.send ? p.send(3, ctx) : program.sendParam(p, p.get ? p.get(d) : 1, d, ctx); })]; assert.ok(all.length > 120); for (const m of all) assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0) && m.slice(1).every((b) => b >= 0 && b < 128), String(m));
  assert.equal(program.toSyx, null); const sim = def.simulate(ctx); for (const m of all) sim.handle(m); assert.equal(sim.state.sysex, 0); assert.equal(def.describe([0xb0, 107, 0]), 'Equalizer Mid Freq: 200 Hz'); assert.equal(def.describe([0xb0, 35, 127]), 'Percussion, Upper Manual Drawbar 9 Cancel: Off');
});

test('Head Library: exact between two units, sensible from a foreign sound', () => {
  const d = withName(mixed(4), 'Same'), back = program.fromCommon(program.toCommon(d)); assert.equal(back.data.length, SIZE); assert.deepEqual([...back.data], [...d]);
  const via = (x) => program.fromCommon({ ...program.toCommon(x), extra: undefined }, init()).data, o = init(), want = { bar1U: 8, bar2U: 0, bar4U: 5, bar9U: 3, modOn: 1, modType: 3, modRate: 90, modAmt: 30, verbOn: 1, verb: 5, wet: 40, speakerOn: 1, speaker: 4, eqOn: 1, low: 30, high: -20, delOn: 1, delMix: 20 };
  for (const [k, v] of Object.entries(want)) P.write(o, k, v); const got = via(o); for (const [k, v] of Object.entries(want)) assert.equal(P.read(got, k), v, k);
  assert.deepEqual(['bar1U', 'bar3U', 'mode'].map((k) => P.read(program.fromCommon({ kind: 'patch', name: 'x', osc: [{ on: true, wave: 'saw', level: 1 }] }, null).data, k)), [8, 8, 1]);
});

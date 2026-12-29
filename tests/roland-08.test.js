// Roland JD-08, JX-08, S-1 and P-6 (js/devices/defs/roland-jd08*.js, roland-jx08*.js, roland-s1*.js, roland-p6.js, roland-air-08.js): every controller of Roland's MIDI
// charts, both ways, the choice of patches and patterns, the list values, the translators. No unit and no operating system was at hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import jd from '../js/devices/defs/roland-jd08.js';
import jx from '../js/devices/defs/roland-jx08.js';
import s1 from '../js/devices/defs/roland-s1.js';
import p6 from '../js/devices/defs/roland-p6.js';
import sh01a from '../js/devices/defs/roland-sh01a.js';
import jd800 from '../js/devices/defs/roland-jd800.js';
import * as JX8P from '../js/devices/defs/roland-jx-tone.js';
import { deviceFamily } from '../js/devices/families.js';
import { slotText, toCc, fromCc } from '../js/devices/defs/roland-air-08.js';

const P6_ZIP = 'Z:/firmwares/Roland/P-6/P6_SAMPLE_PATTERN.zip'; // Roland's "P-6 Sample Data / Patterns", from the user
const upTo = (n) => Array.from({ length: n }, (_, i) => i), span = (a, b) => upTo(b - a + 1).map((i) => a + i);
// The numbers of the charts: JD-08, JX-08 "(Part)" 1.00, 13 October 2021; S-1 1.02, 18 April 2023; P-6 1.02, 29 August 2024.
const CHART = {
  jd: { def: jd, sent: [1, 3, 9, ...span(14, 31), 35, ...span(46, 48), ...span(50, 63), ...span(68, 72), ...span(79, 83), ...span(85, 87), 89, 90, 96, 97, ...span(102, 108), 111, 112, 115, 117], heard: [5, 7, 11, 12, 13, 41, 49, 64, 66, ...span(91, 95), 110, 116, 118, 119] },
  jx: { def: jx, sent: [3, 9, ...span(16, 21), ...span(25, 29), 35, 46, 47, 56, ...span(59, 63), ...span(79, 87), 89, 90, ...span(102, 105), 109, 110, ...span(117, 119)], heard: [1, 5, 7, 11, 41, 64, 91] },
  s1: { def: s1, sent: [3, 5, ...span(12, 31), ...span(71, 76), ...span(78, 83), ...span(85, 87), ...span(89, 93), ...span(102, 107)], heard: [1, 10, 11, 64, 65, 77] },
  p6: { def: p6, sent: [3, 7, 9, 10, ...span(12, 21), ...span(23, 26), 28, 29, 30, 68, ...span(71, 79), ...span(84, 92)], heard: [] },
};
const BOTH = [jd, jx]; // two parts, 256 patches
const pages = (def) => def.objects.filter((o) => o.byCc), ctx = { channel: 4 };

test('every controller of the charts is on one page or has a name', () => {
  for (const [id, { def, sent, heard }] of Object.entries(CHART)) {
    const all = [...sent, ...heard].sort((a, b) => a - b); assert.equal(new Set(all).size, all.length, id);
    const used = pages(def).flatMap((o) => [...o.byCc.keys()]); assert.equal(new Set(used).size, used.length, `${id}: once`);
    for (const n of all) assert.ok(def.describe([0xb0, n, 1]), `${id}: controller ${n}`);
    for (const n of used) assert.ok(all.includes(n), `${id}: ${n} is in the chart`);
    for (const n of upTo(128)) if (!all.includes(n)) assert.equal(def.describe([0xb0, n, 1]), null, `${id}: ${n}`);
  }
  assert.deepEqual(Object.values(CHART).map((c) => c.sent.length + c.heard.length), [85, 49, 54, 40]);
});

test('pages: each value in its own bytes, on a card, with a help text; the name stays in the app', () => {
  for (const { def } of Object.values(CHART)) for (const o of def.objects) {
    const cards = new Set(o.layout.map((c) => c.group)), used = new Set();
    for (const p of o.params) {
      assert.ok(p.hidden || cards.has(p.group), `${o.key} ${p.key}`); assert.ok(p.help); for (const b of upTo(p.size)) { assert.ok(!used.has(p.offset + b)); used.add(p.offset + b); }
      const d = o.init(), { min, max } = paramRange(p); for (const v of [min, max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key}`); assert.equal(typeof formatParam(p, v), 'string'); }
    }
    for (const c of o.layout) for (const r of c.rows ?? []) for (const k of r.keys) assert.ok(o.params.some((p) => p.key === k && p.group === c.group), `${o.key} ${k}`);
    if (!o.nameField) continue;
    const d = o.nameField.set(o.init(), 'Warm pad'); assert.equal(o.name(d), 'Warm pad'); assert.deepEqual(o.sendAll.build(d, ctx), o.sendAll.build(o.init(), ctx)); assert.equal(o.nameField.send, undefined);
  }
});

test('controllers: out and back, on the channel of the part only', () => {
  for (const { def } of Object.values(CHART)) for (const o of pages(def)) for (const p of o.params) {
    if (p.cc === undefined) continue;
    for (let v = Math.min(0, p.min === -1 ? 0 : p.min); v <= p.max; v++) {
      const d = o.init(); writeParam(d, p, v); const [m] = o.sendParam(p, v, d, ctx); assert.equal(m[0], 0xb4); assert.equal(m[1], p.cc); assert.ok(m[2] >= 0 && m[2] < 128);
      if (p.key === 'wave') { assert.equal(m[2], v); assert.equal(o.receive([0xb4, 72, 1], d, ctx), null, 'the unit sends turns of the knob'); continue; }
      const blank = o.init(), back = o.receive(m, blank, ctx) ?? blank; assert.equal(readParam(back, p), v, `${o.key} ${p.key} ${v}`);
      assert.equal(o.receive([0xb5, m[1], m[2]], blank, ctx), null);
    }
  }
  assert.equal(jd.objects[0].sendAll.build(jd.objects[0].init(), ctx).length, 56); assert.equal(jx.objects[0].sendAll.build(jx.objects[0].init(), ctx).length, 42);
});

test('"As it is": nothing goes out before a value is set', () => {
  for (const def of BOTH) { const o = def.objects[1]; assert.deepEqual(o.sendAll.build(o.init(), ctx), []); const p = o.params.find((x) => x.cc === 7), d = o.init(); writeParam(d, p, 90); assert.deepEqual(o.sendAll.build(d, ctx), [[0xb4, 7, 90]]); }
  const pan = s1.objects[0].params.find((p) => p.cc === 10); assert.ok(!s1.objects[0].sendAll.build(s1.objects[0].init(), ctx).some((m) => m[1] === 10)); assert.equal(formatParam(pan, -1), 'As it is');
});

test('list values: the likely way first, the other as soon as the unit shows it', () => {
  const o = jx.objects[0], p = o.params.find((x) => x.key === 'range1'), get = (d, k) => readParam(d, o.params.find((x) => x.key === k));
  // the values of the MIDI guide's list for the JX-08
  let d = o.init(); assert.deepEqual([0, 1, 2, 3].map((v) => toCc(p, v, 1)), [0, 42, 85, 127]); assert.deepEqual(o.sendParam(p, 1, d, ctx), [[0xb4, 47, 42]]); d = o.receive([0xb4, 47, 3], d, ctx); assert.deepEqual([get(d, 'range1'), get(d, 'spread')], [3, 0]);
  assert.deepEqual(o.sendParam(p, 3, d, ctx), [[0xb4, 47, 3]]); d = o.receive([0xb4, 47, 85], d, ctx); assert.deepEqual([get(d, 'range1'), get(d, 'spread')], [2, 1]); assert.deepEqual(o.sendParam(p, 2, d, ctx), [[0xb4, 47, 85]]);
  d = o.receive([0xb4, 46, 127], d, ctx); assert.equal(get(d, 'wave1'), 3);
  const pair = o.params.find((x) => x.key === 'vcaMode'); assert.deepEqual([0, 1].map((v) => toCc(pair, v, 0)), [0, 127]); assert.deepEqual([0, 1, 64, 127].map((c) => fromCc(pair, c, 0)), [0, 1, 1, 1]);
  assert.equal(fromCc(p, 9, 0), null, 'no such value');
  // the S-1 starts with numbers, as its relative the SH-01A; the P-6 has numbers, and a value above the last is the last
  const s = s1.objects[0], shift = s.params.find((x) => x.key === 'shift2'), g = p6.objects[0], bus = g.params.find((x) => x.key === 'bus'); assert.equal(readParam(s.init(), s.params.find((x) => x.key === 'spread')), 0);
  assert.deepEqual([-12, 0, 12].map((v) => toCc(shift, v, 0)), [52, 64, 76]); assert.deepEqual([0, 1, 2, 127].map((c) => fromCc(bus, c, 0)), [0, 1, 2, 2]); assert.ok(!g.params.some((x) => x.key === 'spread'));
  // samples: the first and the last number of some pads in the MIDI guide's list
  for (const [a, b, name] of [[0, 2, 'A-1'], [6, 7, 'A-3'], [63, 65, 'E-1'], [121, 122, 'H-5'], [123, 127, 'H-6']]) for (const c of [a, b]) assert.equal(p6._test.PADS[p6._test.SAMPLE.from(c)], name);
  assert.match(jx.describe([0xb0, 47, 85]), /4'$/); assert.match(p6.describe([0xb0, 12, 3]), /HPF$/);
});

test('patches and patterns: bank select with program change, both ways', () => {
  assert.deepEqual([0, 63, 64, 255].map(slotText), ['A.11', 'A.88', 'B.11', 'D.88']);
  for (const def of BOTH) {
    const o = def.objects[1], p = o.params[0], sim = def.simulate({ channel: 4 }); assert.deepEqual(o.sendParam(p, 200, o.init(), ctx), [[0xb4, 0, 1], [0xb4, 32, 0], [0xc4, 72]]); assert.deepEqual(o.sendParam(p, 256, o.init(), ctx), []);
    for (const m of o.sendParam(p, 200, o.init(), ctx)) assert.equal(sim.handle(m), null); assert.equal(sim.state.patch, 200);
    let d = o.init(); for (const m of [[0xb4, 0, 1], [0xc4, 5]]) d = o.receive(m, d, ctx) ?? d; assert.equal(readParam(d, p), 133); d = o.receive([0xb4, 0, 0], d, ctx); d = o.receive([0xc4, 0], d, ctx); assert.equal(readParam(d, p), 0);
    assert.equal(p.options.length, 257); assert.match(p.options[0][1], /^A\.11 \w/); assert.equal(p.options[255][1], 'D.88');
    const q = def.objects[2], [ch, pattern] = q.params, x = q.init(); assert.deepEqual(q.sendParam(pattern, 9, x, ctx), [[0xcf, 9]]); assert.deepEqual(q.sendParam(ch, 2, x, ctx), []); assert.equal(readParam(q.receive([0xcf, 12], x, ctx), pattern), 12); assert.equal(q.receive([0xc4, 12], x, ctx), null);
  }
  for (const def of [s1, p6]) { const q = def.objects.find((o) => o.key === 'pattern'), [, p] = q.params; assert.equal(p.options.length, 65); assert.deepEqual([p.options[1][1], p.options[64][1]], ['1-01', '4-16']); assert.deepEqual(q.sendParam(p, 63, q.init(), ctx), [[0xcf, 63]]); assert.equal(q.receive([0xcf, 64], q.init(), ctx), null); }
});

test('P-6: the pads are notes on a channel of their own', async () => {
  const o = p6.objects[1], d = o.init(), sent = []; d[1] = 47; assert.equal(await o.actions[0].run({ data: d, send: (m) => { sent.push(m); } }), true); assert.deepEqual(sent, [[0x9a, 95, 100], [0x8a, 95, 64]]);
  assert.equal(o.receive([0x9a, 48, 90], d, ctx)[1], 0); assert.equal(o.receive([0x9a, 47, 90], d, ctx), null); assert.equal(o.receive([0x94, 50, 90], d, ctx), null);
});

test('the demo unit takes a whole page and says nothing; no System Exclusive leaves the pages', async () => {
  for (const { def } of Object.values(CHART)) {
    const o = def.objects[0], sim = def.simulate({ channel: 4 }), d = o.init(); for (const [i, p] of o.params.entries()) if (p.cc !== undefined) writeParam(d, p, (i * 37) % (p.max + 1));
    const all = o.sendAll.build(d, ctx); for (const m of all) { assert.notEqual(m[0], 0xf0); assert.equal(sim.handle(m), null); } assert.equal(sim.state.cc.size, all.length);
    const sent = []; for (const a of o.actions) await a.run({ send: (m) => { sent.push(m); } }); assert.deepEqual(sent, [[0xfa], [0xfc]]);
  }
});

test('translators: exact between two of a kind, one oscillator or two from other devices', () => {
  for (const { def } of Object.values(CHART)) for (const o of pages(def)) {
    const d = o.nameField.set(o.init(), 'Mine'); for (const [i, p] of o.params.entries()) if (p.cc !== undefined) writeParam(d, p, (i * 53) % (p.max + 1));
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.deepEqual(Array.from(o.fromCommon(c).data), Array.from(d), o.key);
  }
  // the JD-800: its tone A becomes the layer
  const p800 = jd800.objects.find((o) => o.key === 'patch'), t0 = (l) => p800.params.find((p) => p.section === 't0' && p.label === l), x = p800.init();
  for (const [l, v] of [['WG waveform', 40], ['TVF mode', 0], ['TVF cutoff freq', 50], ['LFO1 waveform', 4]]) writeParam(x, t0(l), v);
  const layer = jd.objects[0], got = layer.fromCommon(JSON.parse(JSON.stringify(p800.toCommon(x)))), get = (k) => readParam(got.data, layer.params.find((p) => p.key === k));
  assert.deepEqual(['wave', 'mode', 'cutoff'].map(get), [41, 2, 64]); assert.match(formatParam(layer.params[0], 41), /041 Full Draw/);
  // the JX-8P: the same tone without its dynamics and its chorus
  const tone = jx.objects[0], from = JX8P.makeTone({ range1: 2, wave1: 1, wave2: 0, xmod: 3, tune1: 7, tune2: -5, vcfMode: 2, lfoWave: 0, chorus: 1, cutoff: 33 }, 'BELLS'), r = tone.fromCommon(JSON.parse(JSON.stringify(JX8P.toCommon(from)))), at = (k) => formatParam(tone.params.find((p) => p.key === k), readParam(r.data, tone.params.find((p) => p.key === k)));
  assert.deepEqual(['range1', 'wave1', 'wave2', 'xmod', 'vcfMode', 'lfoWave', 'cutoff', 'tune1', 'tune2'].map(at), ["4'", 'Square', 'Noise', 'X-MOD', '1 INVERSE', 'RND', '33', '101', '38']);
  assert.equal(tone.name(r.data), 'BELLS'); for (const w of [/chorus/i, /velocity/]) assert.ok(r.report.dropped.some((t) => w.test(t)), String(w)); assert.ok(!r.report.mapped.some((t) => /chorus$/i.test(t) && !/except/.test(t)));
  // the SH-01A: the voice of the S-1 with its lists in another order
  const P = sh01a._test.PATCH, y = P.init({ VcoRange: 2, VcoPwmSource: 1, MixSubType: 2, MixSubLevel: 200, MixPwmLevel: 255, EnvTrgMode: 0, PortamentoMode: 1, PortamentoTime: 90, LfoWaveform: 3, VcfCutoff: 100, AsgnMode: 1 });
  const s = s1.objects[0], from1 = (c) => { const q = s.fromCommon(JSON.parse(JSON.stringify(c))); return { ...q, at: (k) => formatParam(s.params.find((p) => p.key === k), readParam(q.data, s.params.find((p) => p.key === k))) }; }, w = from1(sh01a.objects[0].toCommon(y));
  assert.deepEqual(['range', 'pwmSource', 'subType', 'lfoWave', 'poly', 'cutoff', 'fine'].map(w.at), ["16'", 'LFO', '2 octaves down, narrow', 'Square', 'Unison', '50', '64']);
  // effects, the inverted sawtooth and the fine tuning go through the shared model too
  const d = s.init(), set = (k, v) => writeParam(d, s.params.find((p) => p.key === k), v); for (const [k, v] of [['fine', 85], ['lfoWave', 1], ['chorus', 1], ['delay', 60], ['delayTime', 30], ['reverb', 90]]) set(k, v);
  const c = JSON.parse(JSON.stringify(s.toCommon(d))); delete c.extra; const back = from1(c); assert.deepEqual(['fine', 'lfoWave', 'chorus', 'delay', 'delayTime', 'reverb'].map(back.at), ['85', 'Inverted sawtooth', '1 Standard', '60', '30', '90']);
});

test('P-6: pad and pattern files', () => {
  const { KINDS, PROB } = p6._test.FILES, [pad, pattern] = p6.objects.slice(-2), P = KINDS.padfile, Q = KINDS.patternfile, set = (o, d, k, v) => writeParam(d, o.params.find((p) => p.key === k), v), get = (o, d, k) => readParam(d, o.params.find((p) => p.key === k));
  const d = pad.init(); for (const [k, v] of [['PHRASE', 19], ['C.TUNE', -7], ['LO-FI_SW', 1], ['SIZE', 262144], ['PAN', 0], ['CHOP', 64]]) set(pad, d, k, v);
  const text = P.write(d); assert.match(text, /^PHRASE\t= 19\nGATE\t= 0\n/); assert.match(text, /^C\.TUNE\t= -7$/m); assert.match(text, /^LO-FI_SW\t= 1$/m); assert.match(text, /^SIZE\t= 262144$/m); assert.ok(P.is(text) && !Q.is(text)); assert.deepEqual(P.read(text), d);
  assert.equal(formatParam(pad.params.find((p) => p.key === 'PAN'), 0), 'L64');
  const e = pattern.init(); for (const [k, v] of [['TEMPO', 9250], ['PART_MUTE49', 1], ['s8PART64', 47], ['s8NOTE64', 72], ['s8PROB64', 47], ['g4MT1', -50], ['GRANU_HEAD_SPEED', -400]]) set(pattern, e, k, v);
  const t = Q.write(e), back = Q.read(t.replace('STEP_MOTION 648\t= M1=-1', 'STEP_MOTION 648\t= M1=90')); assert.ok(Q.is(t) && !P.is(t)); assert.deepEqual(Q.read(t), e); assert.match(t, /^PART_MUTE\t= 0=0 1=0 .* 47=0 48=1 $/m); assert.match(t, /^STEP_NOTE_SMPL 64\t= .*PART8=47 NOTE8=72 VELO8=100 LENG8=80 SUB8=0 PROB8=47 MT8=0 RESERVED_STEP1=0 RESERVED_STEP2=0$/m);
  assert.match(Q.write(back), /^STEP_MOTION 648\t= M1=90 M2=-1 .* PB=-32768$/m); assert.equal(get(pattern, back, 'g4MT1'), -50); assert.deepEqual([PROB[0], PROB[10], PROB[11], PROB[13], PROB[47], PROB.length], ['0%', '100%', '1st', '1_2', '8_8', 48]);
  assert.deepEqual(p6.files[0].patches(Uint8Array.from(t, (c) => c.charCodeAt(0))).map((x) => x.object), ['patternfile']); assert.equal(Q.file(4, 7), 'P6_PTN4-07.PRM');
});

test('P-6: the files of a unit come back byte for byte', { skip: !existsSync(P6_ZIP) }, async () => {
  const { KINDS } = p6._test.FILES, z = await readZip(new BytesSource(readFileSync(P6_ZIP))), all = z.entries.filter((e) => e.name.endsWith('.PRM')); assert.equal(all.length, 64);
  for (const e of all) { const t = Buffer.from(await z.read(e)).toString('latin1'), k = Object.values(KINDS).find((x) => x.is(t)); assert.ok(k && k.write(k.read(t)) === t, e.name); }
});

test('family', () => { assert.deepEqual(['roland-jd08', 'roland-jx08', 'roland-jx305', 'roland-jd800', 'roland-s1', 'roland-p6'].map((id) => deviceFamily({ id, type: 'syn' })), ['rompler', 'va', 'groovebox', 'rompler', 'va', 'groovebox']); });

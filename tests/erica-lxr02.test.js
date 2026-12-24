// The LXR-02 editor's data, messages, files, texts and translator. Its own program is run in erica-lxr02-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate } from '../js/devices/defs/erica-lxr02.js';
import * as D from '../js/devices/defs/erica-lxr02-data.js';

const [kit, patterns] = def.objects, ctx = { channel: 2 };
const value = (d, key) => d[D.BY_KEY.get(key).offset];

test('every byte of a kit has one control, but those the unit does not use', () => {
  const seen = new Set(D.PARAMS.map((p) => p.P));
  assert.equal(seen.size, D.PARAMS.length);
  assert.deepEqual(Array.from({ length: D.COUNT }, (_, i) => i).filter((i) => !seen.has(i)), [0, 5, 97, 98, 127, 161, 162, 163, 164, 165, 166, 221, 222, 223, 224, 225, 226, 227, 244]);
  assert.equal(new Set(D.PARAMS.map((p) => p.key)).size, D.PARAMS.length);
  for (const p of D.PARAMS) assert.ok(kit.layout.some((l) => l.group === p.group) && kit.sections.some((s) => s.key === p.section), p.key);
});

test('messages: controllers, NRPN, targets by parameter number; none that loads a kit or mutes', () => {
  const d = D.initKit(), send = (key, v) => { const p = D.BY_KEY.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; return kit.sendParam(p, v, d, ctx); };
  assert.deepEqual(send('coarse1', 100), [[0xb2, 9, 100]]);
  assert.deepEqual(send('fdrv1', 99), [[0xb2, 99, 0], [0xb2, 98, 0], [0xb2, 6, 99]]);
  const snare = D.TARGETS.indexOf(40);
  assert.deepEqual(send('ldst1', snare), [[0xb2, 99, 0], [0xb2, 98, 33], [0xb2, 6, 4], [0xb2, 99, 0], [0xb2, 98, 39], [0xb2, 6, 40]], 'the voice the page shows, then the target');
  d[D.BY_KEY.get('ldst1').offset] = D.TARGETS.indexOf(191);
  assert.deepEqual(kit.sendParam(D.BY_KEY.get('ldst1'), 0, d, ctx), [], 'a target no message can choose');
  assert.match(D.BY_KEY.get('ldst1').dynamic(d).options.at(-1)[1], /Filter Type \(set on the unit only\)/);
  for (const m of kit.sendAll.build(D.initKit(), ctx)) { assert.equal(m[0], 0xb2); assert.notEqual(m[1], 0); if (m[1] === 98) assert.ok(m[2] <= 118); if (m[1] === 99) assert.equal(m[2], 0); }
  assert.deepEqual(kit.slots.recall(0, 7, ctx), [0xb2, 0, 7]);
  assert.deepEqual(patterns.params[0].send(63, ctx), [0xc2, 63]);
});

test('the simulator ends with the kit sent, and takes kits, patterns and its own channel only', () => {
  const u = simulate({ channel: 2 }), d = D.initKit();
  D.BY_KEY.get('ldst6').set(d, D.TARGETS.indexOf(9)); D.BY_KEY.get('vdst1').set(d, 2); d[D.BY_KEY.get('fxtype').offset] = 4;
  for (const m of kit.sendAll.build(d, ctx)) assert.deepEqual(u.handle(m), []);
  for (const p of D.PARAMS) assert.equal(u.state.edit[p.offset], d[p.offset], p.key);
  u.handle([0xb0, 9, 1]); assert.equal(value(u.state.edit, 'coarse1'), value(d, 'coarse1'));
  u.handle([0xb2, 0, 5]); assert.equal(D.nameOf(u.state.edit), 'Demo 5');
  u.handle([0xc2, 9]); assert.equal(u.state.pattern, 9);
});

test('kit files: read, named as the unit names them, others refused', () => {
  const d = D.putName(D.initKit(), 'My Kit é9!');
  assert.equal(D.nameOf(d), 'My Kit 9');
  assert.equal(D.fileName(3, d), '03-My_Ki.snd');
  const [it] = def.readFile('proj00/03-My_Ki.snd', d);
  assert.equal(it.name, 'My Kit 9'); assert.equal(it.label, '03-My_Ki.snd'); assert.deepEqual(it.data, d);
  assert.equal(def.readFile('a.snd', d.slice(1)), null); assert.equal(def.readFile('a.wav', d), null);
  const bad = Uint8Array.from(d); bad[D.at(149)] = 250; assert.equal(D.fromFile(bad)[D.at(149)], 0);
});

test('the effect shows the knobs of its type', () => {
  const d = D.initKit(), seen = (t) => { d[D.at(234)] = t; return D.PARAMS.filter((p) => p.group === 'FX').map((p) => { const x = p.dynamic?.(d) ?? {}; return x.hidden ? null : x.label ?? p.label; }).filter(Boolean).slice(3); };
  assert.deepEqual(seen(0), []);
  assert.deepEqual(seen(1), ['Drive Type', 'Overdrive', 'Colour', 'Tone', 'Volume']);
  assert.deepEqual(seen(2), ['Waveform', 'Frequency']);
  assert.deepEqual(seen(3), ['Ratio', 'Attack', 'Decay', 'Threshold', 'Gain']);
  assert.deepEqual(seen(4), ['Delay Type', 'Time', 'Range', 'Tone', 'Feedback']);
});

test('translator: exact within the model; close through the shared one; one sound and foreign drums', () => {
  const d = D.initKit(), c = kit.toCommon(d);
  assert.deepEqual(kit.fromCommon(c, null).data, d);
  const { extra: _x, ...open } = c, back = kit.fromCommon(open, D.initKit()).data;
  for (const k of ['coarse1', 'wave1', 'dec1', 'pamt1', 'coarse4', 'nmix4', 'ftyp4', 'ffrq4', 'dec5', 'wave5', 'decc6', 'deco6', 'vol6', 'pan3']) assert.ok(Math.abs(value(back, k) - value(d, k)) <= 1, `${k} ${value(back, k)} ${value(d, k)}`);
  const one = kit.fromCommon({ model: 1, kind: 'patch', name: 'Zap', osc: [{ wave: 'saw', coarse: -12, level: 1 }, { wave: 'square', coarse: 0, level: 1 }], filter: { type: 'hpf', cutoff: 0.5 }, amp: { level: 1, env: { attack: 0, decay: 0.5, sustain: 0 } } }, null);
  assert.equal(value(one.data, 'wave1'), 2); assert.equal(value(one.data, 'coarse1'), 48); assert.equal(value(one.data, 'fmmod1'), 1); assert.equal(value(one.data, 'ftyp1'), 1); assert.equal(D.nameOf(one.data), 'Zap');
  const drums = kit.fromCommon({ model: 1, kind: 'rhythm', name: 'X', notes: [{ note: 46, sound: { osc: [{ wave: 'noise' }], amp: { env: { decay: 0.7 } } } }, { note: 38, sound: { osc: [{ wave: 'sine', coarse: -5, level: 0.5 }, { wave: 'noise', level: 0.5 }] } }] }, null).data;
  assert.equal(value(drums, 'deco6'), 89); assert.equal(value(drums, 'coarse4'), 55); assert.equal(value(drums, 'nmix4'), 64);
  for (const x of [back, one.data, drums]) for (const m of D.everything(0, x)) assert.ok(m.every((b, i) => (i ? b >= 0 && b < 128 : true)));
});

test('the Voices table finds the mixer settings by their labels', () => {
  for (let i = 0; i < 6; i++) assert.deepEqual(kit.multi.columns.map((c) => D.PARAMS.find((p) => p.section === `v${i + 1}` && p.label === c.params[0]).key), ['vol', 'pan', 'srt', 'drv', 'out', 'vvol'].map((k) => k + (i + 1)));
});

test('texts: the console names our messages, every list value is its own', () => {
  assert.equal(def.describe([0xb0, 9, 72]), 'LXR-02 Drum 1 Oscillator Coarse +12');
  assert.equal(def.describe([0xb0, 0, 5]), 'LXR-02 load kit 5');
  for (const p of D.PARAMS) if (p.options) assert.equal(new Set(p.options.map((o) => o[1])).size, p.options.length, p.key);
});

test('Panic and the Controllers page leave the sound alone: CC 120, 123 and 0 are settings here', () => {
  assert.equal(def.panic, false);
  assert.equal(def.controllers, false);
});

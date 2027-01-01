// Korg Pa300: its lists, its messages, its effect tables and the demo unit. The unit's own program: korg-pa300-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import { change } from './helpers/app-order.js';
import { step } from './helpers/random.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import * as C from '../js/devices/defs/korg-pa-codec.js';
import { expand, getBits } from '../js/devices/defs/korg-pa-fx.js';
import * as FXDATA from '../js/devices/defs/korg-pa300-fx-data.js';
import * as D from '../js/devices/defs/korg-pa300-data.js';
import { SCALES } from '../js/devices/defs/korg-pa.js';
import def from '../js/devices/defs/korg-pa300.js';

const { _test: T } = def, obj = (k) => def.objects.find((o) => o.key === k), P = Object.fromEntries(def.objects.map((o) => [o.key, Object.fromEntries(o.params.map((p) => [p.key, p]))]));
const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' '), ctx = () => ({ channel: 0, deviceId: 0, names: {} });
const send = (key, param, v, d = obj(key).init()) => { const out = []; change(obj(key), P[key][param], v, d, ctx(), (m) => m.length && out.push(m)); return out.map(hex); };
let seed = 11; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };

test('the lists of the manual: 312 styles, 1114 sounds with 77 drum kits, user places', () => {
  assert.equal(T.STYLES.length, 312); assert.deepEqual(D.STYLES.map(([, l]) => l), Array.from({ length: 15 }, (_, i) => i));
  assert.equal(D.SOUNDS.flatMap(([, l]) => l).length + D.KITS.length, 1114); assert.equal(D.KITS.length, 77);
  const codes = [...D.SOUNDS.flatMap(([, l]) => l), ...D.KITS].map((x) => x.slice(1).join()); assert.equal(new Set(codes).size, codes.length); assert.equal(T.NAMES.size, 1114 + 3 * 128);
});

test('Control sends nothing before its channel is chosen, then styles, elements and SongBook entries', () => {
  const c = obj('control'), d = c.init(); assert.deepEqual(send('control', 'style', 30, d), []); assert.deepEqual(T.bookMessages(d), []); assert.deepEqual(T.command(d, 80), []);
  assert.deepEqual(send('control', 'channel', 2, d), []);
  assert.deepEqual(send('control', 'style', T.STYLES.findIndex((s) => s[0] === 'Jazzy Funk'), d), ['b1 00 00', 'b1 20 0e', 'c1 0e']);
  // the examples of the manual: entries 77, 100 and 2563
  for (const [n, hi, lo] of [[77, 0, 77], [100, 1, 0], [2563, 25, 63]]) assert.deepEqual(send('control', 'book', n, d), ['b1 63 02', 'b1 62 40', `b1 06 ${hi.toString(16).padStart(2, '0')}`, `b1 26 ${lo.toString(16).padStart(2, '0')}`]);
  const numbers = T.ELEMENTS.flatMap(([, l]) => l.map((x) => x[1])).sort((a, b) => a - b); assert.deepEqual(numbers, [64, 65, 66, 67, ...Array.from({ length: 15 }, (_, i) => 80 + i), 97, 98, 99, 100, 101, 103, 104]);
  assert.deepEqual(T.command(d, 83).map(hex), ['c1 53']);
});

test('Channels: the controllers of its table only, RPN 0 to 2, bank before program', () => {
  const o = obj('channels'), CHART = [0, 32, 5, 6, 7, 10, 11, 38, 65, 71, 72, 73, 74, 75, 76, 77, 78, 80, 81, 91, 93, 100, 101];
  for (const m of o.sendAll.build(o.init())) assert.ok((m[0] & 0xf0) === 0xc0 || ((m[0] & 0xf0) === 0xb0 && CHART.includes(m[1])), hex(m));
  const pick = (n) => P.channels.sound3.options.find(([, t]) => t.endsWith(`: ${n}`))[0];
  assert.deepEqual(send('channels', 'sound3', pick('Classic Piano')), ['b2 00 79', 'b2 20 04', 'c2 00']); assert.deepEqual(send('channels', 'sound3', pick('Brush Kit XG')), ['b2 00 7f', 'b2 20 00', 'c2 28']);
  assert.deepEqual(send('channels', 'bend16', 12), ['bf 65 00', 'bf 64 00', 'bf 06 0c', 'bf 26 00', 'bf 65 7f', 'bf 64 7f']);
});

test('packing as the unit does it, any length', () => {
  assert.deepEqual(C.pack([0x80, 1, 0xff, 0, 0, 0, 0x81, 0x90]), [0x51, 0, 1, 127, 0, 0, 0, 1, 0x40, 0x10]);
  for (let n = 0; n < 80; n++) { const d = Array.from({ length: n }, () => rnd(256)); assert.deepEqual(C.unpack(C.pack(d)), d); }
});

test('every effect of the menus: settings inside 64 bytes, named, starting in their range', () => {
  assert.deepEqual([FXDATA.MENU.length, FXDATA.SINGLE, new Set(FXDATA.MENU).size], [126, 110, 126]); assert.deepEqual(Object.keys(FXDATA.EFFECTS).map(Number).sort((a, b) => a - b), [...FXDATA.MENU].sort((a, b) => a - b));
  for (const n of FXDATA.MENU) {
    const l = T.E.settings(n), d = T.E.start(n); assert.equal(new Set(l.map((s) => s.label)).size, l.length, T.E.name(n)); assert.equal(l.length > 0, n !== 0);
    for (const s of l) {
      assert.ok(s.label && s.at + s.width <= 512 && s.max < 2 ** (s.width - (s.signed ? 1 : 0)) && s.start >= s.min && s.start <= s.max, `${T.E.name(n)} ${s.label}`);
      for (const v of [s.min, s.start, s.max]) assert.ok(s.text(v).trim() && !/undefined|NaN/.test(s.text(v)), `${T.E.name(n)} ${s.label} ${v}`);
      assert.equal(getBits(d, 0, s), s.start, `${T.E.name(n)} ${s.label}`);
    }
  }
  assert.deepEqual(expand('Off|#-5,5,3,1,1,k'), ['Off', '-0.5k', '0.0k', '+0.5k']);
});

test('Effects: a change sends the whole effect, a new effect starts with its own values', () => {
  const o = obj('effects'), d = o.init(), m = []; change(o, P.effects.b2type, 26, d, ctx(), (x) => m.push(x));
  assert.equal(m.length, 1); const x = C.open(m[0]); assert.deepEqual(x.slice(0, 9), [0x14, 2, 1, 1, 1, 0, 255, 0, 26]); assert.deepEqual(x.slice(9), [...T.E.start(26)]);
  assert.deepEqual(send('effects', 'b2send', 100, d), [hex(C.wrap([0x10, 0, 100]))]); assert.deepEqual(send('effects', 'a2send', 9, d), [hex(C.wrap([0x11, 0, 9]))]); assert.deepEqual(send('effects', 'a1track', 5, d), [hex(C.wrap([0x17, 0, 0, 0, 5]))]);
  assert.deepEqual([P.effects.a1type.options.length, P.effects.b2type.options.length], [110, 126]); assert.equal(P.effects.a1send, undefined);
});

test('nothing harmful leaves the editor, and it asks for nothing', () => {
  for (const bad of [[0xf0, 0x42, 0x30, 0x22, 0, 0xf7], [0xf0, 0x42, 0x35, 0x78, 0, 0x10, 1, 0xf7], [0xf0, 0x42, 0x30, 0x60, 0x10, 0, 0xf7]]) { assert.ok(def.neverSend(bad)); assert.ok(def.skipOnSend(bad)); }
  for (const o of def.objects) for (const m of o.sendAll?.build(o.init()) ?? []) assert.equal(def.neverSend(m), null);
  assert.deepEqual([def.requests, def.fullDump, def.objects.some((o) => o.fetch || o.slots || o.autoLoad)], [[], undefined, false]);
  for (const o of def.objects) assert.match(o.warning, /cannot send its settings.*nothing can be backed up/);
  assert.ok(def.identity(def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])); assert.ok(!def.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x60, 0, 0x36, 0, 1, 0, 0, 0, 0xf7]));
});

test('Tuning: volume, transpose, the scales of the unit and own values', () => {
  assert.deepEqual(send('tuning', 'volume', 0x2a11), ['f0 7f 7f 04 01 11 54 f7']); assert.deepEqual(send('tuning', 'coarse', -12), ['f0 7f 7f 04 04 00 34 f7']); assert.deepEqual(send('tuning', 'on', 1), [hex(C.scaleMessage(SCALES[0][1]))]);
  const o = obj('tuning'), d = o.init(); assert.deepEqual(send('tuning', 'preset', 4, d), [hex(C.scaleMessage(SCALES[4][1]))]); assert.deepEqual([d[15], readParam(d, P.tuning.note3)], [1, -6]);
  assert.deepEqual(C.open(C.scaleMessage(SCALES[4][1])).slice(0, 6), [0x7d, 0, 0, 14, 4, 250]); send('tuning', 'note0', -99, d); assert.equal(P.tuning.preset.dynamic(d).options.at(-1)[1], 'Own values'); assert.deepEqual(send('tuning', 'on', 0, d), [hex(C.SCALE_OFF)]);
});

test('changed settings and Send all bring the demo unit to the page', () => {
  for (let round = 0; round < 12; round++) for (const o of def.objects.slice(1)) {
    const sim = def.simulate(), d = o.init(), live = o.init(), one = def.simulate();
    for (let k = 0; k < 40; k++) {
      const p = o.params[rnd(o.params.length)], view = p.dynamic ? { ...p, ...p.dynamic(live, ctx()) } : p; if (view.hidden) continue;
      const { min, max } = paramRange(view), v = view.options ? view.options[rnd(view.options.length)][0] : min + rnd(max - min + 1); change(o, p, v, live, ctx(), (m) => one.handle(m));
    }
    const same = (got) => (o.key === 'effects' ? got : o.key === 'tuning' && !live[15] ? [...got.slice(0, 3)] : got), want = same(live);
    if (o.key !== 'channels') assert.deepEqual([...same(one.state[o.key])], [...want], `${o.key} change by change`);
    d.set(live); for (const m of o.sendAll.build(d, ctx())) sim.handle(m); assert.deepEqual([...same(sim.state[o.key])], [...want], o.key);
  }
});

test('sounds of the channels go to other units and back', () => {
  const o = obj('channels'), d = o.init(), opt = P.channels.sound1.options; for (let i = 1; i <= 16; i++) { writeParam(d, P.channels[`sound${i}`], opt[rnd(opt.length)][0]); writeParam(d, P.channels[`pan${i}`], rnd(128)); writeParam(d, P.channels[`volume${i}`], rnd(128)); }
  const c = o.toCommon(d); assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]); delete c.extra;
  const back = o.fromCommon(c, o.init()).data; for (let i = 0; i < 16; i++) { assert.equal(T.NAMES.get(readParam(back, P.channels[`sound${i + 1}`])), T.NAMES.get(readParam(d, P.channels[`sound${i + 1}`]))); assert.equal(back[T.at(i, T.F.pan)], d[T.at(i, T.F.pan)]); }
  assert.ok(o.fromCommon({ parts: [{ name: 'Nothing', channel: 20 }] }, o.init()).report.dropped.length);
});

test('the buttons of the Control page go through the send queue of the page', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js'); installFakeDom();
  const o = def.objects.find((x) => x.key === 'control'), sent = [], g = asContext({ connected: true, ctx: {}, client: { send: async (b) => { sent.push(b); return { sent: true }; }, sendNow: (b) => sent.push(b) } });
  const d = o.init(); writeParam(d, o.params.find((p) => p.key === 'channel'), 2);
  const el = Object.values(o.groupInfo).find((x) => x.draw).draw({ data: d, g }), all = el.findAll((e) => e.tagName === 'BUTTON');
  assert.ok(all.length > 5); for (const b of all) { const n = sent.length; b.click(); assert.ok(sent.length > n, b.textContent); }
});

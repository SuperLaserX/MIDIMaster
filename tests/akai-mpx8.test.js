// Akai MPX8 editor (js/devices/defs/akai-mpx8*.js): kit files, the SD card, the WAV files it takes, the pads table, the demo unit and the
// translator. Against the unit's own OS: akai-mpx8-emu.test.js. The parts shared with the MPX16: akai-mpx16.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/akai-mpx8.js';
import * as F from '../js/devices/defs/akai-mpx8-files.js';
import * as P from '../js/devices/defs/akai-mpx8-params.js';
import * as C from '../js/devices/defs/akai-mpx8-card.js';
import * as X from '../js/devices/defs/akai-mpx8-translate.js';
import def16, { _test as T16 } from '../js/devices/defs/akai-mpx16.js';
import * as F16 from '../js/devices/defs/akai-mpx16-files.js';
import * as P16 from '../js/devices/defs/akai-mpx16-params.js';
import * as X16 from '../js/devices/defs/akai-mpx16-translate.js';
import { _test as S } from '../js/devices/defs/akai-mpx8-samples.js';
import { SOUNDS } from '../js/devices/defs/akai-mpx8-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const get = (d, k) => readParam(d, par(k)), set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, setBusy() {} });

test('MPX8: a kit file there and back; damaged and other files refused, the MPX16\'s too', () => {
  const d = F.makeKit('MYKIT'), f = F.writeKit(d);
  assert.equal(f.length, 0x600); assert.ok(F.isKitFile(f)); eq(F.writeKit(F.readKit(f)), f); assert.equal(F.kitName(F.readKit(f)), 'MYKIT');
  const tail = Uint8Array.from(f); tail[0x5ff] = 7; eq(F.writeKit(F.readKit(tail)), tail, 'the pads after the counted ones are not in the sum');
  const bad = Uint8Array.from(f); bad[0xa9] ^= 1; const other = Uint8Array.from(f); other[0x80] = 0; const k16 = F16.writeKit(F16.makeKit());
  for (const x of [bad, other, k16, new Uint8Array(0x600), f.subarray(1), new Uint8Array(0)]) assert.throws(() => F.readKit(x));
  assert.equal(def.files[0].identify(f).name, 'MYKIT'); assert.equal(def.files[0].identify(k16), null); assert.equal(def16.files[0].identify(f), null);
});

test('MPX8: every shown value is read back as written', () => {
  assert.equal(SOUNDS.length, 22); assert.equal(new Set(T.KIT_PARAMS.map((p) => p.key)).size, T.KIT_PARAMS.length); P.setWaves(T.demoWaves()); const seen = new Set();
  for (const card of [0, 1]) {
    const base = F.makeKit(); for (let p = 0; p < 8; p++) set(base, `p${p}.loc`, card);
    for (const p of T.KIT_PARAMS) {
      const q = shown(base, p); if (q.hidden) continue; const { min, max } = paramRange(q);
      for (const v of q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)]) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); }
      seen.add(p.key);
    }
  }
  assert.deepEqual(T.KIT_PARAMS.filter((p) => !seen.has(p.key)).map((p) => p.key), []);
  const d = F.makeKit(); F.setSound(d, 0, 22); assert.equal(F.sound(d, 0), 0); set(d, 'p3.pan', -2); assert.equal(formatParam(par('p3.pan'), -2), 'L2'); assert.equal(d[F.padAt(3) + 0x31], 2);
  assert.deepEqual(par('p0.trg').options.map(([, t]) => t), ['1SH', 'HLD', 'LP']);
});

test('MPX8: the pads table: every pad once, played on channel 10', () => {
  const d = F.makeKit(), k = def.objects[0].kit; assert.equal(T.padMaps(d).length, 1); assert.equal(T.padMaps(d)[0].kit.notes.length, 8);
  set(d, 'p1.mid', 36); const m = T.padMaps(d); assert.deepEqual(m.map((x) => x.kit.notes.length), [7, 1]); assert.equal(k.param(m[1].key, 'mid', 36).key, 'p1.mid'); assert.ok(k.columns.every((c) => k.param(m[0].key, c.key, 36))); assert.equal(k.channel(), 9);
});

test('MPX8: which WAV files it plays, and their names', () => {
  assert.equal(F.waveOfFile('LongKickName.wav'), null); assert.equal(F.waveOfFile('x.mp3'), null); assert.equal(F.waveOfFile('.wav'), null); assert.deepEqual(F.waveOfFile('Kick_1.wav'), { key: 'KICK_1  ', name: 'KICK_1' });
  const demo = S.demo(), good = demo['DEMOKICK.WAV'], why = (b) => F.waveCheck(b.subarray(0, F.HEAD), b.length);
  assert.equal(why(good), null); assert.equal(why(demo['DEMOBELL.WAV']), null); assert.equal(why(demo['Wide bell.wav']), '24 bits'); assert.equal(why(new Uint8Array(50)), 'not a WAV file'); assert.match(why(good.subarray(0, 3000)), /cut off/);
  const more = new Uint8Array(good.length + 70000); more.set(good); assert.equal(why(more), 'other data after its sound'); assert.match(F.waveCheck(good.subarray(0, 1024), 40 * 1048576), /30 MB/);
});

test('MPX8: a card: open, save, read back, put back', async () => {
  const file = (bytes) => { const x = { kind: 'file', bytes, getFile: async () => new Blob([x.bytes]), createWritable: async () => ({ write: async (b) => { x.bytes = b; }, close: async () => {} }) }; return x; };
  const dir = (name, items) => ({ kind: 'directory', name, async* entries() { yield* Object.entries(items); }, getFileHandle: async (n) => (items[n] ??= file(new Uint8Array(0))) });
  const demo = S.demo(), own = F.makeKit('X'); F.setOnCard(own, 2, 1); F.setWave(own, 2, { key: 'LONGKI~1', name: 'LONGKI~1' });
  const g = device(), c = await C.openFolder(dir('E', { KITS: dir('KITS', { 'KIT002.KIT': file(F.writeKit(own)), 'KIT001.KIT': file(new Uint8Array(3)) }), 'SNARE.WAV': file(demo['DEMOKICK.WAV']), 'WIDE.WAV': file(demo['Wide bell.wav']) })); C.setCard(g, c);
  assert.deepEqual(c.kits.map((x) => [x.name, x.ok]), [['KIT001', false], ['KIT002', true]]); assert.deepEqual(c.waves.map((w) => w.name), ['SNARE']); assert.equal(c.bad.length, 1);
  const d = await C.openKit(g, 'KIT002.KIT'); set(d, 'pad', 2); assert.deepEqual(shown(d, par('pad.wave')).options.map(([, t]) => t), ['<Empty>', 'SNARE', 'LONGKI~1']); assert.equal(F.wave(d, 2).key, 'LONGKI~1', 'a file the unit chose stays'); set(d, 'pad.wave', 0); assert.equal(F.wave(d, 2).key, 'SNARE   ');
  const was = Uint8Array.from(await c.read('KIT002.KIT')), o = { form: async (_t, [f]) => ({ file: f.value }), confirm: async () => true };
  assert.equal(await C.saveKit(g, d, o), 'KIT002.KIT'); eq(await c.read('KIT002.KIT'), F.writeKit(d)); await C.putBack(g); eq(await c.read('KIT002.KIT'), was);
  F.setKitName(d, 'KIT003'); assert.equal(await C.saveKit(g, d, o), 'KIT003.KIT'); assert.equal(C.numberOf(g, 'KIT003.KIT'), 'e03');
});

test('MPX8: a kit to the shared model and back, and to and from the MPX16', () => {
  P.setWaves(T.demoWaves()); P16.setWaves(T16.demoWaves()); const d = T.demoKit('TRIP', 2), c = X.kitToCommon(d); assert.equal(c.notes.length, 8); eq(F.writeKit(X.kitFromCommon(c).data), F.writeKit(d));
  const up = X16.kitFromCommon(c).data; assert.equal(F16.wave(up, 0).name, 'DEMOKICK'); assert.equal(F16.value(up, 2, 'pan'), -25); assert.equal(F16.value(up, 5, 'tun'), 2); assert.equal(F16.value(up, 0, 'vol'), 80);
  const r = X.kitFromCommon(X16.kitToCommon(T16.demoKit('BIG', 2))); assert.equal(F.wave(r.data, 0).name, 'DEMOKICK'); assert.equal(SOUNDS[F.sound(r.data, 2)], '808 HH C'); assert.equal(get(r.data, 'p2.pan'), -2); assert.equal(get(r.data, 'p0.vol'), 9); assert.match(JSON.stringify(r.report), /no pad left/); assert.match(JSON.stringify(r.report), /a kit has none/);
});

test('MPX8: no SysEx is taken for its own; the demo unit plays channel 10 only', () => {
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0x47, 0, 0xf7)), false); assert.deepEqual(def.libraryItems([]), []); assert.deepEqual([def.link({ output: 'MPX8' }).key, def.link({ output: 'MIDI OUT 1' }).key], ['usb', 'din']);
  const s = def.simulate(); s.handle([0x99, 36, 100]); s.handle([0x90, 37, 100]); assert.deepEqual(s.state.notes, [36]);
});

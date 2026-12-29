// Akai MPX16 editor (js/devices/defs/akai-mpx16*.js): kit files, the SD card, the WAV files it takes, the pads table, the demo unit and
// the translator. Against the unit's own OS: akai-mpx16-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, padMaps } from '../js/devices/defs/akai-mpx16.js';
import * as F from '../js/devices/defs/akai-mpx16-files.js';
import * as P from '../js/devices/defs/akai-mpx16-params.js';
import * as C from '../js/devices/defs/akai-mpx16-card.js';
import * as X from '../js/devices/defs/akai-mpx16-translate.js';
import { _test as S } from '../js/devices/defs/akai-mpx16-samples.js';
import { SOUNDS } from '../js/devices/defs/akai-mpx16-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const get = (d, k) => readParam(d, par(k)), set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, setBusy() {} });

test('MPX16: a kit file there and back; damaged and other files refused', () => {
  const d = F.makeKit('MYKIT'), f = F.writeKit(d);
  assert.equal(f.length, 0x2100); assert.ok(F.isKitFile(f)); eq(F.writeKit(F.readKit(f)), f); assert.equal(F.kitName(F.readKit(f)), 'MYKIT');
  const tail = Uint8Array.from(f); tail[0x2090] = 7; eq(F.writeKit(F.readKit(tail)), tail, 'what the unit leaves at the end stays');
  const bad = Uint8Array.from(f); bad[400] ^= 1; const other = Uint8Array.from(f); other[0x80] = 0;
  for (const x of [bad, other, new Uint8Array(0x2100), f.subarray(1), new Uint8Array(0), new Uint8Array([...f, 0])]) assert.throws(() => F.readKit(x));
  assert.equal(def.files[0].identify(f).name, 'MYKIT'); assert.equal(def.files[0].identify(bad), null);
  F.setKitName(d, 'my long name'); assert.equal(F.kitName(d), 'MY_LONG_'); assert.equal(d[0x47], 8); assert.equal(F.kitName(F.readKit(f, 'Other')), 'OTHER');
});

test('MPX16: every shown value is read back as written', () => {
  assert.equal(SOUNDS.length, 22); assert.equal(new Set(T.KIT_PARAMS.map((p) => p.key)).size, T.KIT_PARAMS.length); P.setWaves(T.demoWaves()); const seen = new Set();
  for (const card of [0, 1]) {
    const base = F.makeKit(); for (let p = 0; p < 16; p++) set(base, `p${p}.loc`, card);
    for (const p of T.KIT_PARAMS) {
      const q = shown(base, p); if (q.hidden) continue; const { min, max } = paramRange(q);
      for (const v of q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)]) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); }
      seen.add(p.key);
    }
  }
  assert.deepEqual(T.KIT_PARAMS.filter((p) => !seen.has(p.key)).map((p) => p.key), []);
  const d = F.makeKit(); F.setSound(d, 0, 22); assert.equal(F.sound(d, 0), 0, 'a number past the list would stop the display'); set(d, 'p3.pan', -5); assert.equal(formatParam(par('p3.pan'), -5), 'L05'); assert.equal(F.value(d, 3, 'pan'), -5); assert.equal(d[F.padAt(3) + 0x3b], 45); assert.equal(d[F.cardAt(3) + 0x3b], 45);
});

test('MPX16: the pads table: every pad once, pads on the same note in a second table', () => {
  const d = F.makeKit(); assert.equal(padMaps(d).length, 1); assert.equal(padMaps(d)[0].kit.notes.length, 16);
  set(d, 'p1.mid', 36); const m = padMaps(d), k = def.objects[0].kit; assert.deepEqual(m.map((x) => x.kit.notes.length), [15, 1]);
  assert.equal(k.param(m[1].key, 'mid', 36).key, 'p1.mid'); assert.equal(k.param(m[0].key, 'mid', 99), null); assert.ok(k.columns.every((c) => k.param(m[0].key, c.key, 36))); assert.equal(k.channel('', { channel: 5 }), 0);
});

test('MPX16: a card folder: kits by name, WAV files of the main folder the unit plays', async () => {
  assert.equal(F.waveOfFile('LongKickName.wav'), null); assert.equal(F.waveOfFile('x.mp3'), null); assert.deepEqual(F.waveOfFile('Kick_1.wav'), { key: 'KICK_1  ', name: 'Kick_1' });
  const file = (bytes) => { const x = { kind: 'file', bytes, getFile: async () => new Blob([x.bytes]), createWritable: async () => ({ write: async (b) => { x.bytes = b; }, close: async () => {} }) }; return x; };
  const dir = (name, items) => ({ kind: 'directory', name, async* entries() { yield* Object.entries(items); }, getFileHandle: async (n) => (items[n] ??= file(new Uint8Array(0))) });
  const demo = S.demo(), good = file(demo['DEMOKICK.WAV']), wide = file(demo['Wide bell.wav']), none = new Uint8Array(0);
  const own = F.makeKit('X'); F.setOnCard(own, 2, 1); F.setWave(own, 2, { key: 'LONGKI~1', name: 'LongKick' }); const f = F.writeKit(own);
  const g = device(), root = dir('E', { KITS: dir('KITS', { 'ZED.KIT': file(f), 'ACE.KIT': file(none), '._ZED.KIT': file(none), 'note.txt': file(none) }), WAV: dir('WAV', { 'OTHER.WAV': good }), 'SNARE.WAV': good, 'LongKickName.wav': good, 'BD.WAV': good, 'WIDE.WAV': wide, '._BD.WAV': file(none) });
  const c = await C.openFolder(root); C.setCard(g, c); assert.deepEqual(c.kits, [{ file: 'ACE.KIT', name: 'ACE', ok: false }, { file: 'ZED.KIT', name: 'ZED', ok: true }]); assert.deepEqual(c.waves.map((w) => w.name), ['BD', 'SNARE']); assert.equal(c.long, 1); assert.deepEqual(c.bad, [{ name: 'WIDE.WAV', why: '24 bits' }]);
  assert.equal(C.numberOf(g, 'ZED.KIT'), 'e02');
  const d = await C.openKit(g, 'ZED.KIT'); assert.equal(F.kitName(d), 'ZED'); set(d, 'pad', 2); assert.equal(F.wave(d, 2).key, 'LONGKI~1', 'a file the unit chose stays, by its own short name');
  const w = shown(d, par('pad.wave')); assert.deepEqual(w.options.map(([, t]) => t), ['<Empty>', 'BD', 'SNARE', 'LongKick']); set(d, 'pad.wave', 1); assert.deepEqual(F.wave(d, 2), { key: 'SNARE   ', name: 'SNARE' });
  const any = shown(d, par('p2.any')); assert.deepEqual(any.options.map(([, t]) => t), ['<Empty>', 'BD', 'SNARE']); set(d, 'p2.any', any.options[1][0]); assert.equal(F.wave(d, 2).name, 'BD'); set(d, 'p2.any', any.options[0][0]); assert.equal(F.wave(d, 2), null); set(d, 'p2.loc', 0); set(d, 'p2.any', 18); assert.equal(get(d, 'pad.sound'), 18);
  await assert.rejects(C.openKit(g, 'ACE.KIT')); await assert.rejects(C.openFolder(dir('Pictures', {})), /No KITS folder/);
  F.setKitName(d, 'NEW'); assert.equal(await C.saveKit(g, d, { form: async (_t, [x]) => { assert.equal(x.value, ''); return { file: '' }; }, confirm: async () => assert.fail('nothing to replace') }), 'NEW.KIT'); assert.deepEqual(c.kits.map((x) => x.name), ['ACE', 'NEW', 'ZED']); eq(await c.read('NEW.KIT'), F.writeKit(d));
});

test('MPX16: a kit saved on the card is read back; the kit it replaces can be put back', async () => {
  const g = device(), c = T.demoCard(); C.setCard(g, c); const d = await C.openKit(g, 'DEMO_B.KIT'), was = Uint8Array.from(await c.read('DEMO_B.KIT')); set(d, 'p0.vol', 1);
  let asked = '', yes = false; const o = { form: async (_t, [f]) => { assert.equal(f.value, 'DEMO_B.KIT'); assert.equal(f.options.length, 3); return { file: f.value }; }, confirm: async (_t, m) => { asked = m; return yes; } };
  assert.equal(await C.saveKit(g, d, o), null); assert.match(asked, /DEMO_B/); eq(await c.read('DEMO_B.KIT'), was);
  yes = true; assert.equal(await C.saveKit(g, d, o), 'DEMO_B.KIT'); eq(await c.read('DEMO_B.KIT'), F.writeKit(d)); assert.equal(await C.putBack(g), 'DEMO_B.KIT'); eq(await c.read('DEMO_B.KIT'), was); assert.equal(await C.putBack(g), null);
  const write = c.write; c.write = async (k, b) => write(k, b.slice(0, 100)); await assert.rejects(C.saveKit(g, d, o), /not the one written/); c.write = write; await C.putBack(g); eq(await c.read('DEMO_B.KIT'), was);
});

test('MPX16: a kit to the shared model and back, and a kit of another unit by the names of its drums', () => {
  P.setWaves(T.demoWaves()); const d = T.demoKit('TRIP', 2), c = X.kitToCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 16); eq(F.writeKit(X.kitFromCommon(c).data), F.writeKit(d));
  const r = X.kitFromCommon({ kind: 'rhythm', name: 'Other kit', notes: [{ note: 36, name: 'DemoKick', level: 1, pan: 0 }, { note: 38, name: 'Snare 4', level: 0.5, pan: -1, muteGroup: 2, coarse: 3 }, { note: 46, name: 'Open Hat' }, { note: 70, name: 'Closed Hat' }, { note: 71, name: 'Zither' }] });
  assert.equal(F.wave(r.data, 0).name, 'DEMOKICK'); assert.equal(SOUNDS[F.sound(r.data, 2)], '808 Snare'); assert.equal(SOUNDS[F.sound(r.data, 10)], '808 HH O'); assert.equal(get(r.data, 'p2.pan'), -50); assert.equal(get(r.data, 'p2.vol'), 50); assert.equal(get(r.data, 'p2.cg'), 2); assert.equal(get(r.data, 'p2.tun'), 3);
  assert.ok(P.PAD_NAMES.some((_, p) => F.value(r.data, p, 'mid') === 70 && SOUNDS[F.sound(r.data, p)] === 'Hat')); assert.match(JSON.stringify(r.report), /1 drum\(s\) with no sound/);
});

test('MPX16: no SysEx is taken for its own; program changes only over USB; the demo unit follows them', () => {
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0x47, 0, 0xf7)), false); assert.deepEqual(def.libraryItems([]), []);
  assert.deepEqual([def.link({ output: 'MPX16' }).can, def.link({ output: 'MIDI OUT 1' }).can], [['notes', 'pc'], ['notes']]);
  const s = def.simulate(); s.handle([0xc0, 4]); s.handle([0x90, 36, 100]); s.handle([0x91, 37, 100]); assert.deepEqual(s.state, { kit: 4, notes: [36] }); s.handle([0xc0, 40]); assert.equal(s.state.kit, 0);
});

// Alesis SamplePad Pro editor (js/devices/defs/alesis-samplepad-pro*.js): kit files, the SD card, the pads table, the demo unit and
// the translator. Against the unit's own OS: alesis-samplepad-pro-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, padMaps } from '../js/devices/defs/alesis-samplepad-pro.js';
import * as F from '../js/devices/defs/alesis-samplepad-pro-files.js';
import * as P from '../js/devices/defs/alesis-samplepad-pro-params.js';
import * as C from '../js/devices/defs/alesis-samplepad-pro-card.js';
import * as X from '../js/devices/defs/alesis-samplepad-pro-translate.js';
import { SOUNDS } from '../js/devices/defs/alesis-samplepad-pro-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const get = (d, k) => readParam(d, par(k)), set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, setBusy() {} });

test('SamplePad Pro: a kit file there and back; damaged and other files refused', () => {
  const d = F.makeKit('MYKIT'), f = F.writeKit(d);
  assert.equal(f.length, 0x2280); assert.ok(F.isKitFile(f)); eq(F.writeKit(F.readKit(f)), f); assert.equal(F.kitName(F.readKit(f)), 'MYKIT');
  const bad = Uint8Array.from(f); bad[400] ^= 1; const other = Uint8Array.from(f); other[0x80] = 0;
  for (const x of [bad, other, new Uint8Array(0x2280), f.subarray(1), new Uint8Array(0)]) assert.throws(() => F.readKit(x));
  assert.equal(def.files[0].identify(f).name, 'MYKIT'); assert.equal(def.files[0].identify(bad), null);
  F.setKitName(d, 'my long name'); assert.equal(F.kitName(d), 'MY_LONG_'); assert.equal(d[0x47], 8); assert.equal(F.kitName(F.readKit(f, 'Other')), 'OTHER');
  const longer = new Uint8Array(0x2300); longer.set(f); eq(F.writeKit(F.readKit(longer)), f);
});

test('SamplePad Pro: every shown value is read back as written', () => {
  assert.equal(SOUNDS.length, 200); assert.equal(new Set(T.KIT_PARAMS.map((p) => p.key)).size, T.KIT_PARAMS.length);
  P.setWaves(T.demoWaves()); const seen = new Set();
  for (const card of [0, 1]) {
    const base = F.makeKit(); for (const [p] of F.PAD_LIST) { set(base, `p${p}.loc`, card); if (card) base[F.layerAt(p, 0) + 2] = 0; }
    for (const p of T.KIT_PARAMS) {
      const q = shown(base, p); if (q.hidden) continue; const { min, max } = paramRange(q);
      for (const v of q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)]) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); }
      seen.add(p.key);
    }
  }
  assert.deepEqual(T.KIT_PARAMS.filter((p) => !seen.has(p.key)).map((p) => p.key), []);
});

test('SamplePad Pro: values that belong together change together, as on the unit', () => {
  const d = F.makeKit();
  set(d, 'p0.mode', 6); set(d, 'p10.mode', 6); assert.equal(get(d, 'p0.mode'), 0, 'one HAT at a time'); assert.ok(!shown(d, par('p9.mode')).options.some(([v]) => v === 6)); P.setMode(d, 9, 6); assert.notEqual(get(d, 'p9.mode'), 6);
  set(d, 'p13.sens', 7); for (const k of ['p10', 'p12', 'p14']) assert.equal(get(d, `${k}.sens`), 7); assert.equal(d[F.padAt(12) + F.SENS], 26);
  set(d, 'p8.sens', 3); assert.equal(get(d, 'p9.sens'), 3); set(d, 'p15.sens', 1); assert.equal(get(d, 'p16.sens'), 1);
  set(d, 'p1.loc', 1); set(d, 'p1.hia', 40); set(d, 'p1.loa', 90); assert.equal(get(d, 'p1.loa'), 39); set(d, 'p1.hia', 10); assert.equal(get(d, 'p1.hia'), 40);
  set(d, 'p3.pan', -4); assert.equal(d[F.padAt(3) + F.PAN], 0xfc); assert.equal(d[F.twinAt(3) + F.PAN], 0xfc, 'in both blocks');
});

test('SamplePad Pro: the pads table: every pad once, pads on the same note in a second table', () => {
  const d = F.makeKit(); assert.equal(padMaps(d).length, 1); assert.equal(padMaps(d)[0].kit.notes.length, 17);
  set(d, 'p1.note', 36); const m = padMaps(d), k = def.objects[0].kit; assert.deepEqual(m.map((x) => x.kit.notes.length), [16, 1]);
  assert.equal(k.param(m[1].key, 'note', 36).key, 'p1.note'); assert.equal(k.param(m[0].key, 'note', 99), null); assert.ok(k.columns.every((c) => k.param(m[0].key, c.key, 36)));
});

test('SamplePad Pro: a card folder: kits by name, WAV files the unit can be told', async () => {
  assert.deepEqual(F.waveOfFile('Kick 1.wav'), null); assert.equal(F.waveOfFile('LongKickName.wav'), null); assert.equal(F.waveOfFile('x.mp3'), null); assert.deepEqual(F.waveOfFile('Kick_1.wav'), { key: 'KICK_1  ', name: 'Kick_1' });
  const file = (bytes) => { const x = { kind: 'file', bytes, getFile: async () => new Blob([x.bytes]), createWritable: async () => ({ write: async (b) => { x.bytes = b; }, close: async () => {} }) }; return x; };
  const dir = (name, items) => ({ kind: 'directory', name, async* entries() { yield* Object.entries(items); }, getFileHandle: async (n) => (items[n] ??= file(new Uint8Array(0))) });
  const own = F.makeKit('X'); own[F.padAt(2) + 7] = 1; F.setLayer(own, 2, 0, { key: 'LONGKI~1', name: 'LongKickName' }); const f = F.writeKit(own), none = new Uint8Array(0);
  const g = device(), root = dir('E', { KITS: dir('KITS', { 'ZED.KIT': file(f), 'ACE.KIT': file(none), '._ZED.KIT': file(none), 'note.txt': file(none) }), WAV: dir('WAV', { 'SNARE.WAV': file(none), 'LongKickName.wav': file(none), 'BD.WAV': file(none) }) });
  const c = await C.openFolder(root); C.setCard(g, c); assert.deepEqual(c.kits, [{ file: 'ACE.KIT', name: 'ACE', ok: false }, { file: 'ZED.KIT', name: 'ZED', ok: true }]); assert.deepEqual(c.waves.map((w) => w.name), ['BD', 'SNARE']); assert.equal(c.long, 1);
  const d = await C.openKit(g, 'ZED.KIT'); assert.equal(F.kitName(d), 'ZED'); assert.equal(F.layer(d, 2, 0).key, 'LONGKI~1', 'a file the unit chose stays, by its own short name');
  const w = shown(d, par('p2.wavea')); assert.deepEqual(w.options.map(([, t]) => t), ['<Empty>', 'BD', 'SNARE', 'LongKickName']); set(d, 'p2.wavea', 1); assert.deepEqual(F.layer(d, 2, 0), { key: 'SNARE   ', name: 'SNARE' });
  const any = shown(d, par('p2.any')); assert.deepEqual(any.options.map(([, t]) => t), ['<Empty>', 'BD', 'SNARE']); set(d, 'p2.any', any.options[1][0]); assert.equal(F.layer(d, 2, 0).name, 'BD'); set(d, 'p2.any', any.options[0][0]); assert.equal(F.layer(d, 2, 0), null); set(d, 'p2.loc', 0); set(d, 'p2.any', 87); assert.equal(get(d, 'p2.sound'), 87);
  await assert.rejects(C.openKit(g, 'ACE.KIT')); await assert.rejects(C.openFolder(dir('Pictures', {})), /No KITS folder/);
  F.setKitName(d, 'NEW'); assert.equal(await C.saveKit(g, d, { form: async (_t, [x]) => { assert.equal(x.value, ''); return { file: '' }; }, confirm: async () => assert.fail('nothing to replace') }), 'NEW.KIT'); assert.deepEqual(c.kits.map((x) => x.name), ['ACE', 'NEW', 'ZED']); eq(await c.read('NEW.KIT'), F.writeKit(d));
});

test('SamplePad Pro: a kit saved on the card is read back; the kit it replaces can be put back', async () => {
  const g = device(), c = T.demoCard(); C.setCard(g, c); const d = await C.openKit(g, 'DEMO_B.KIT'), was = Uint8Array.from(await c.read('DEMO_B.KIT')); set(d, 'p0.level', 1);
  let asked = '', yes = false; const o = { form: async (_t, [f]) => { assert.equal(f.value, 'DEMO_B.KIT'); assert.equal(f.options.length, 3); return { file: f.value }; }, confirm: async (_t, m) => { asked = m; return yes; } };
  assert.equal(await C.saveKit(g, d, o), null); assert.match(asked, /DEMO_B/); eq(await c.read('DEMO_B.KIT'), was);
  yes = true; assert.equal(await C.saveKit(g, d, o), 'DEMO_B.KIT'); eq(await c.read('DEMO_B.KIT'), F.writeKit(d)); assert.equal(await C.putBack(g), 'DEMO_B.KIT'); eq(await c.read('DEMO_B.KIT'), was); assert.equal(await C.putBack(g), null);
  const write = c.write; c.write = async (k, b) => write(k, b.slice(0, 100)); await assert.rejects(C.saveKit(g, d, o), /not the one written/); c.write = write; await C.putBack(g); eq(await c.read('DEMO_B.KIT'), was);
});

test('SamplePad Pro: a kit to the shared model and back, and a kit of another unit by the names of its drums', () => {
  P.setWaves(T.demoWaves()); const d = T.demoKit('TRIP', 2), c = X.kitToCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 17); eq(F.writeKit(X.kitFromCommon(c).data), F.writeKit(d));
  const r = X.kitFromCommon({ kind: 'rhythm', name: 'Other kit', notes: [{ note: 36, name: 'DemoKick', level: 1, pan: 0 }, { note: 38, name: 'Snare 4', level: 0.5, pan: -1, muteGroup: 2 }, { note: 46, name: 'Open Hat' }, { note: 70, name: 'Maracas' }, { note: 71, name: 'Zither' }] });
  assert.equal(F.layer(r.data, 0, 0).name, 'DEMOKICK'); assert.match(SOUNDS[F.sound(r.data, 1)], /Sn/); assert.match(SOUNDS[F.sound(r.data, 3)], /HHop/i); assert.equal(get(r.data, 'p1.pan'), -4); assert.equal(get(r.data, 'p1.level'), 5); assert.equal(get(r.data, 'p1.group'), 2);
  assert.ok(F.PAD_LIST.some(([p]) => r.data[F.padAt(p) + F.NOTE] === 70 && SOUNDS[F.sound(r.data, p)] === 'Maracas')); assert.match(JSON.stringify(r.report), /1 drum\(s\) with no sound/);
});

test('SamplePad Pro: no SysEx is taken for its own; the demo unit follows program changes', () => {
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0, 0, 0x0e, 0xf7)), false); assert.deepEqual(def.libraryItems([]), []);
  const s = def.simulate(); s.handle([0xc0, 42]); s.handle([0x90, 36, 100]); assert.deepEqual(s.state, { kit: 42, notes: [36] });
});

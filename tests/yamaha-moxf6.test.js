// Yamaha MOXF6 / MOXF8: what is otherwise than on the MOX (yamaha-mox6.test.js): a product byte in every message, a bank of user waves, knob functions,
// more presets; and its files, the box of which is another one. Its own OS: yamaha-xs-emu.test.js. Files the operating system 1.12 saved: re/yamaha/motif/
// saved-moxf (skipped without them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-moxf6.js';
import mox from '../js/devices/defs/yamaha-mox6.js';
import { card } from '../js/devices/defs/yamaha-moxf6-card.js';
import { card as moxCard } from '../js/devices/defs/yamaha-mox6-card.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { F: FILE, W, S, A, unit } = card, F = def.format, ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() };
const object = (key) => def.objects.find((o) => o.key === key), find = (o, label) => o.params.find((p) => p.label === label), named = (key, name) => object(key).setName(object(key).init(), name);

test('MOXF: its messages have a product byte, counted and summed; the MOX does not take them', () => {
  assert.deepEqual(F.ask(ctx, [0x0e, 0x0f, 0]), [0xf0, 0x43, 0x20, 0x7f, 0x1c, 0, 0x0e, 0x0f, 0, 0xf7]);
  assert.deepEqual(F.change(ctx, [0x40, 0, 1], [5]), [0xf0, 0x43, 0x10, 0x7f, 0x1c, 0, 0x40, 0, 1, 5, 0xf7]);
  const b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(b, [0xf0, 0x43, 0, 0x7f, 0x1c, 0, 7, 0, 0x40, 0, 0, 1, 2, 3, 128 - 0x46, 0xf7]);
  assert.deepEqual(F.parseBulk(Uint8Array.from(b)), { addr: [0x40, 0, 0], data: Uint8Array.of(1, 2, 3) });
  for (const [i, v] of [[1, 0x41], [3, 0x7e], [4, 0x14], [7, 1], [14, 1]]) { const x = Uint8Array.from(b); x[i] = v; assert.equal(F.parseBulk(x), null, String(i)); }
  assert.equal(mox.recognise(Uint8Array.from(F.change(ctx, [0x40, 0, 1], [5]))), false); assert.equal(def.recognise(Uint8Array.from(mox.format.change(ctx, [0x40, 0, 1], [5]))), false);
});

test('MOXF: values the unit changes with others', () => {
  const o = object('voice'), d = o.init(), up = find(o, 'Upper knob function'), low = find(o, 'Lower knob function'), bank = find(o, 'Wave bank'), wave = o.params.find((p) => p.offset === bank.offset + 1);
  writeShown(d, up, 3, ctx); assert.deepEqual([readParam(d, up), readParam(d, low)], [3, 3]);
  writeShown(d, low, 1, ctx); assert.deepEqual([readParam(d, up), readParam(d, low)], [0, 1]);
  writeShown(d, wave, 3977, ctx); writeShown(d, bank, 1, ctx); assert.equal(readParam(d, wave), 2048);
  assert.match(wave.dynamic(d, ctx).options[2047][1], /2048 User waveform/); assert.equal(wave.options.length, 3977);
});

test('MOXF: the whole dump comes back from the simulator, with nine preset banks', async () => {
  const sim = def.simulate(), steps = fullDumpSteps(def, ctx);
  assert.equal(steps.length, fullDumpSteps(mox, ctx).length + 8); // 16 voices a step
  const list = object('voice').slots.banks.map(([, label]) => label); assert.ok(list.includes('Preset 9')); assert.equal(list.length, 13);
  const reply = [...(sim.handle(Uint8Array.from(F.ask(ctx, [0x0e, 0x0f, 0]))) ?? [])].map((x) => Uint8Array.from(x));
  assert.equal(F.objectsIn(reply).length, 1); assert.deepEqual([...(sim.handle(Uint8Array.from(mox.format.ask(ctx, [0x0e, 0x0f, 0]))) ?? [])], []);
});

/** Everything a file of everything holds, of our own. */
function full() {
  const ws = { ...W.newWork(), name: 'OURS' }, put = (list, kind, key, no, name) => ws[list].push({ kind, name, label: FILE.zeros(name.padEnd(20), 20), no, links: [], data: S.FORM.toFile(key, named(key, name), new Uint8Array(object(key).size)) });
  put('voices', 'NVC', 'voice', 0x90000, 'A Voice With A Name'); put('voices', 'NVC', 'voice', 0xb0005, 'Third Bank'); put('drums', 'DVC', 'drum', 3, 'Kit'); put('performances', 'PFM', 'performance', 0x410001, 'Perf'); put('masters', 'MST', 'master', 0, 'Mast');
  ws.system = { kind: 'SYS', name: 'System', label: FILE.zeros('System', 20), no: 0, links: [], data: new Uint8Array(unit.system) }; W.setSystem(ws, object('system').init()); W.setTemplate(ws, 31, object('mixing').init());
  const s = W.empty('songs', 2), p = W.empty('styles', 5);
  W.setName('songs', s, 'OurSong'); s.tracks[0] = FILE.writeTrack({ events: [{ tick: 0, note: 60, vel: 100, gate: 200 }], length: 1920 }); W.setOwnVoice(s, 2, named('voice', 'Our Mixing Voice')); W.storeScene(s, 0);
  W.setPhrase(p, 0, { ...W.newPhrase(p, { name: 'First', measures: 1 }), events: [{ tick: 0, note: 60, vel: 100, gate: 200 }] }); W.setOwnVoice(p, 0, named('voice', 'Of The Pattern'));
  W.put(ws, 'songs', s); W.put(ws, 'styles', p); ws.arpeggios = [A.newArp(4)]; ws.songChain = [2, 0x7e, 2];
  return ws;
}

test('MOXF files: a .X6A of everything, and a file for each kind', async () => {
  const ws = full(), [[ext, one]] = W.save('all', ws), f = W.readFile(one);
  assert.equal(ext, 'X6A'); assert.equal(String.fromCharCode(...one.subarray(0, 11)), 'YAMAHA-YSFC');
  assert.deepEqual([f.voices.length, f.drums.length, f.performances.length, f.masters.length, f.songs.length, f.styles.length, f.arpeggios.length, f.songChain.join()], [2, 1, 1, 1, 1, 1, 1, '2,126,2']);
  assert.deepEqual([f.songs[0].own.map((v) => v.name), f.styles[0].own.map((v) => v.name)], [['Our Mixing Voice'], ['Of The Pattern']]);
  assert.deepEqual(W.save('all', { ...W.newWork(), ...f })[0][1], one);
  for (const [kind, e] of [['songs', 'X6S'], ['patterns', 'X6P'], ['voices', 'X6V'], ['arpeggios', 'X6G']]) { const [[x, bytes], ...rest] = W.save(kind, ws); assert.deepEqual([x, rest.length, W.kindOf(bytes), moxCard.W.kindOf(bytes)], [e, 0, kind, null]); }
  const items = (await def.readFile('X.X6A', one)).filter((i) => i.object);
  assert.deepEqual(items.map((i) => [i.object, i.name]), [['voice', 'A Voice With A Name'], ['voice', 'Third Bank'], ['drum', 'Kit'], ['performance', 'Perf']]);
  const wave = (kind, no) => ({ kind, name: 'Wave', label: FILE.zeros('Wave'.padEnd(20), 20), no, links: [], data: Uint8Array.of(1, 2, 3), more: Uint8Array.of(9, 9) }), [[, big]] = W.save('all', { ...ws, flash: [wave('WFM', 0), wave('WIM', 0)] }), kept = W.readFile(big);
  assert.deepEqual(kept.flash, [wave('WFM', 0), wave('WIM', 0)]); assert.deepEqual(W.save('all', { ...W.newWork(), ...kept })[0][1], big);
  assert.throws(() => W.readFile(one.slice(0, 9000)), Error); assert.equal(W.kindOf(Uint8Array.from(one, (v, i) => (i === 1 ? 0 : v))), null);
});

const SAVED = new URL('../re/yamaha/motif/saved-moxf/', import.meta.url);
test('MOXF files: those the operating system saved are the same bytes again', { skip: existsSync(SAVED) ? false : 'no saved files here' }, () => {
  for (const name of readdirSync(SAVED)) {
    const bytes = new Uint8Array(readFileSync(new URL(name, SAVED))), f = FILE.readFile(bytes), out = FILE.writeFile(f);
    assert.equal(out.length, bytes.length, name); assert.deepEqual(FILE.writeFile(FILE.readFile(out)), out, name);
    assert.ok(bytes.every((v, i) => v === out[i]), name);
    if (f.arpeggios) assert.deepEqual(A.writeArps(A.readArps(f.arpeggios.data)), f.arpeggios.data, name);
  }
});

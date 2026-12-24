// 1010music blackbox editor (js/devices/defs/1010music-blackbox*.js, 1010music-card.js): preset files, settings, the SD card, sequences, the
// demo unit and the translator. Against the unit's own OS: 1010music-blackbox-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, demoCard, demoPreset, evenSlices } from '../js/devices/defs/1010music-blackbox.js';
import * as F from '../js/devices/defs/1010music-blackbox-files.js';
import * as P from '../js/devices/defs/1010music-blackbox-params.js';
import * as C from '../js/devices/defs/1010music-card.js';
import * as X from '../js/devices/defs/1010music-blackbox-translate.js';
import * as S from '../js/devices/defs/1010music-blackbox-seq.js';
import { CELLS, PAGES } from '../js/devices/defs/1010music-blackbox-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), m ?? 'same bytes');
const shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), par = (k) => T.PARAMS.find((p) => p.key === k);
const get = (d, k) => readParam(d, par(k)), set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, emit() {}, setBusy() {}, on() {} });
const bytes = (t) => new TextEncoder().encode(t);

test('Blackbox: preset files there and back; damaged, older and other files refused', () => {
  for (const d of [F.newPreset('A'), demoPreset()]) { const f = F.writePreset(d); assert.ok(F.isPresetFile(f)); eq(F.writePreset(F.readPreset(f, 'A')), f); assert.equal(F.presetName(F.readPreset(f, 'My preset')), 'My preset'); }
  const text = new TextDecoder().decode(F.writePreset(F.newPreset()));
  assert.throws(() => F.readPreset(bytes(text.replace(' version="2"', ''))), /older OS/);
  assert.throws(() => F.readPreset(bytes(text.replace('row="3"', 'row="9"'))), /damaged/);
  for (const x of [new Uint8Array(0), bytes('<kit/>'), new Uint8Array(500)]) { assert.equal(F.isPresetFile(x), false); assert.equal(def.files[0].identify(x), null); assert.throws(() => F.readPreset(x)); }
  // what the editor does not know stays in the file
  const odd = bytes(text.replace('<params ', '<params future="7" ').replace('</session>', '<extra a="1"/></session>')), back = new TextDecoder().decode(F.writePreset(F.readPreset(odd)));
  assert.match(back, /future="7"/); assert.match(back, /<extra a="1"/);
});

function sweep(params, d, seen, tag = '') {
  for (const p0 of params) {
    const p = shown(d, p0); if (p.hidden || p.readOnly || /^pad(@|$)|^section$|^zone$/.test(p.key)) continue;
    const opts = p.options?.map(([v]) => v), all = opts ? (opts.length > 24 ? [opts[0], opts[1], opts[opts.length >> 1], opts.at(-1)] : opts) : p.on || p.control === 'switch' ? [0, 1] : [p.min, p.max, Math.round((p.min + p.max) / 2)], was = readParam(d, p);
    for (const v of all) { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p0), v, `${tag}${p.key} = ${v}`); eq(F.presetName(x), F.presetName(d)); }
    void was; seen.add(p0.key);
  }
}
test('Blackbox: every shown value reads back as written, in every pad mode', () => {
  assert.equal(new Set(T.PARAMS.map((p) => p.key)).size, T.PARAMS.length); const seen = new Set();
  for (const mode of [0, 1, 2, 3, 'm']) for (const beat of [0, 1]) {
    const d = demoPreset(); P.pick(d, 'pad', 0); F.setItem(d, 0, 3, 6);
    if (mode === 'm') assert.ok(P.addZone(d, 0)); else F.put(d, 'pad', 0, 'cellmode', mode);
    F.put(d, 'pad', 0, 'lfobeatsync', beat); F.put(d, 'pad', 0, 'beatcount', beat); F.put(d, 'delay', 0, 'dealybeatsync', beat); evenSlices(d, 128);
    ['velocity', 'lfo1', 'pitchbend', 'midicc', 'modwheel'].forEach((src, m) => F.writeMod(d, 'pad', 0, m + 3, { src, dest: ['pitch', 'panpos', 'res', 'dualfilcutoff', 'envattack'][m], slot: 0, chan: 3, cc: 5, amount: 100 }));
    for (let m = 0; m < 12; m++) { F.writeMod(d, 'delay', 0, m, { src: 'midicc', dest: ['delay', 'delaymustime', 'feedback'][m % 3], slot: Math.floor(m / 3) % 3, chan: 0, cc: m, amount: 1 }); F.writeMod(d, 'reverb', 0, m, { src: 'midicc', dest: ['decay', 'damping'][m % 2], slot: (m >> 1) % 3, chan: 0, cc: m, amount: 1 }); }
    sweep(T.PARAMS.filter((p) => !/^[dr]?m\d+\.dest$/.test(p.key) && !/^p([1-9]|1\d)\./.test(p.key)), d, seen, `mode ${mode} `);
  }
  const names = new Set([...T.PARAMS.filter((p) => p.key.startsWith('pad.')).map((p) => p.key.slice(4)), ...P.HIDDEN]);
  for (const [n] of CELLS.sample) assert.ok(names.has(n), `${n} has a control`);
  for (const l of Object.values(PAGES).slice(0, 5)) for (const n of l.flat()) if (CELLS.sample.some(([x]) => x === n)) assert.ok(names.has(n), n);
  for (const n of CELLS.noteseq.map(([x]) => x)) assert.ok(S.SEQ_SETTINGS.includes(n), `${n} is on the Sequences page`);
  const never = T.PARAMS.filter((p) => !seen.has(p.key) && !/^p([1-9]|1\d)\.|^pad(@|$)|^section$|^zone$|\.dest$|^m\d+\.|^[dr]m\d+\./.test(p.key)).map((p) => p.key); assert.deepEqual(never, []);
});

test('Blackbox: modulations: three for one setting, twelve a pad, destinations of the mode; none removes', () => {
  const d = F.newPreset(); for (let m = 0; m < 12; m++) set(d, `m${m}.src`, F.SOURCES.indexOf('midicc') + 1);
  assert.equal(F.mods(d, 'pad', 0).length, 12); const n = {}; for (const m of F.mods(d, 'pad', 0)) n[`${m.dest}/${m.slot}`] = 1; assert.equal(Object.keys(n).length, 12);
  assert.ok(Object.values(Object.groupBy(F.mods(d, 'pad', 0), (m) => m.dest)).every((l) => l.length <= 3));
  const now = F.readMod(d, 'pad', 0, 11).dest, to = shown(d, par('m11.dest')).options.map(([v]) => v).find((v) => v !== get(d, 'm11.dest')); set(d, 'm11.dest', to); assert.notEqual(F.readMod(d, 'pad', 0, 11).dest, now);
  set(d, 'm0.src', 0); assert.equal(F.mods(d, 'pad', 0).length, 11);
  const e = F.newPreset(); P.setWaves([{ path: '\\a\\Kick.wav', frames: 1234 }]); set(e, 'p3.file', 1); assert.equal(F.fileOf(e, 3), '\\a\\Kick.wav'); assert.equal(F.get(e, 'pad', 3, 'samlen'), 1234);
  assert.deepEqual(F.mods(e, 'pad', 3).map((m) => [m.src, m.dest, m.amount]), [['velocity', 'gaindb', 400], ['midivol', 'gaindb', 1000], ['midipan', 'panpos', 1000]]);
});

test('Blackbox: sequences as patterns and back, for the three modes; limits; other events stay', () => {
  const d = demoPreset(), p = S.toPattern(d, 0); assert.equal(p.events.length, 14); assert.equal(p.ppq, 3840); assert.equal(p.length, 16 * 960); assert.equal(p.events.find((e) => e.cond).cond, 50);
  eq(F.writePreset(S.fromPattern(d, 0, p)), F.writePreset(d));
  const k = S.toPattern(d, 4); assert.equal(k.parts[0].label, 'Pad 10'); assert.equal(k.parts[0].channel, 1); assert.deepEqual(k.events.map((e) => e.note), [48, 51, 55, 58]);
  const n = S.fromPattern(d, 4, { ...k, length: 32 * 960, events: [...k.events, { part: 'x', tick: 20 * 960 + 5, note: 60, vel: 200, gate: 300 }] }); assert.equal(F.get(n, 'seq', 4, 'notestepcount'), 32);
  assert.deepEqual(F.events(n, 4).at(-1), { at: 20 * 960, note: 60, len: 960, vel: 127, chan: 0x100, cond: 0 }); eq(F.writePreset(F.readPreset(F.writePreset(n), F.presetName(n))), F.writePreset(n));
  F.put(n, 'seq', 4, 'dispmode', 0); assert.equal(S.others(n, 4), 5); assert.equal(F.events(S.fromPattern(n, 4, S.toPattern(n, 4)), 4).length, 5);
  // Step Mode off: 960 ticks a quarter note, a sixteenth is 240 (OS 3.1.9, 0805D1D8 and 08098728: checked in the -emu test)
  const off = S.setStepMode(d, 0, false), o = S.toPattern(off, 0); assert.equal(o.ppq, 960); assert.equal(o.length, 16 * 240); assert.deepEqual(o.events.map((e) => e.tick * 4), p.events.map((e) => e.tick)); eq(F.writePreset(S.setStepMode(off, 0, true)), F.writePreset(d));
  const f = S.fromPattern(off, 0, { ...o, length: 32 * 240, events: [...o.events, { part: 'x', tick: 1205, note: 36, vel: 100, gate: 77 }] }); assert.equal(F.get(f, 'seq', 0, 'notestepcount'), 32); assert.equal(F.events(f, 0).at(-1).at, 1205); assert.equal(F.events(f, 0).at(-1).len, 77);
  const many = (c) => ({ ...p, events: Array.from({ length: c }, (_, i) => ({ part: 'x', tick: i, note: 36, vel: 1, gate: 1 })) }); assert.equal(F.events(S.fromPattern(d, 0, many(511)), 0).length, 511); assert.throws(() => S.fromPattern(d, 0, many(512)), /511/);
  assert.equal(S.assigned(d)[0].cc, 74); assert.deepEqual(S.assigned(d)[0].does, ['Pad 10: ' + P.destLabel('dualfilcutoff') + ' 50.0%']);
});

test('Blackbox: the card: presets by name, save with a question and read back, WAV files copied, put back, settings', async () => {
  const g = device(), card = demoCard(); C.setCard(g, card); card.waves.push({ path: '\\Presets\\Demo beat\\Own.wav', frames: 500 });
  await C.openPreset(g, 'Demo beat', T.cardOpts); T.syncWaves(g); assert.ok(P.waveList().includes('.\\Own.wav')); assert.equal(F.presetName(g.objectData.preset), 'Demo beat');
  const d = Uint8Array.from(g.objectData.preset); P.choose(d, 15, '.\\Own.wav'); assert.equal(F.get(d, 'pad', 15, 'samlen'), 500); const asked = [], said = [];
  const api = (name, yes = true) => ({ g, data: d, form: async () => ({ name }), confirm: async (_t, m) => { asked.push(m); return yes; }, toast: (t) => said.push(t) }), old = card.files['Demo song'];
  await T.saveCard(api('demo song', false)); assert.equal(card.files['Demo song'], old); await T.saveCard(api('demo song')); assert.equal(asked.length, 2);
  eq(card.files['Demo song'], F.writePreset(d)); assert.ok(card.waves.some((w) => w.path === '\\Presets\\Demo song\\Own.wav')); assert.equal(F.presetName(g.objectData.preset), 'Demo song');
  assert.equal(await C.putBack(g), 'Demo song'); eq(card.files['Demo song'], old); assert.equal(await C.putBack(g), null);
  await T.saveCard(api('A new: one?')); assert.deepEqual(card.presets[0], 'A new one'); assert.equal(asked.length, 2);
  card.waves = card.waves.filter((w) => !/Own/.test(w.path)); await T.saveCard(api('Lost')); assert.match(said.at(-1), /not on the card: Own.wav/);
  const s = { g, toast() {}, confirm: async () => true }; await T.readUnit(s); const set1 = Uint8Array.from(g.objectData.settings); F.putSetting(set1, 'midircvprogchng', 1); await T.saveUnit({ ...s, data: set1 }); assert.equal(F.getSetting(F.readSettings(card.settings), 'midircvprogchng'), 1);
  // a real folder, and the length of a WAV file
  const file = (b) => ({ kind: 'file', getFile: async () => new Blob([b]), createWritable: async () => ({ write: async (x) => { b = x; }, close: async () => {} }) }), dir = (o) => ({ kind: 'directory', name: 'SD', entries: async function* () { yield* Object.entries(o); }, getDirectoryHandle: async (n) => (o[n] ??= dir({})), getFileHandle: async (n) => (o[n] ??= file(new Uint8Array(0))) });
  const wav = new Uint8Array(44 + 400), v = new DataView(wav.buffer); [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']].forEach(([a, t]) => wav.set(bytes(t), a)); v.setUint32(16, 16, true); v.setUint16(32, 4, true); v.setUint32(40, 400, true);
  const tree = { Presets: dir({ b: dir({ 'preset.xml': file(old), 'x.wav': file(wav) }), A: dir({ 'preset.xml': file(old) }), empty: dir({}) }) }, c = await C.openFolder(dir(tree), { unit: 'Blackbox' });
  assert.deepEqual(c.presets, ['A', 'b']); assert.deepEqual(c.waves, [{ path: '\\Presets\\b\\x.wav', frames: 100 }]); await c.writePreset('New', old); eq(await c.readPreset('New'), old); assert.deepEqual(await c.copyWaves('b', 'New', ['x.wav', 'y.wav']), { copied: 1, missing: ['y.wav'] });
  await assert.rejects(C.openFolder(dir({}), { unit: 'Blackbox' }), /No Presets folder/);
});

test('Blackbox: settings file: values, the open preset and unknown settings stay', () => {
  const d = F.newSettings(); for (const p of P.settingParams()) { const x = { ...p }; for (const v of x.options ? x.options.map(([o]) => o) : [x.min, x.max]) { writeParam(d, x, v); assert.equal(readParam(d, x), v, p.key); } }
  const f = F.writeSettings(d); assert.ok(F.isSettingsFile(f)); eq(F.readSettings(f), d); const odd = bytes(new TextDecoder().decode(f).replace('<params ', '<params zzz="3" ').replace('<preset', '<preset name="x"'));
  const back = new TextDecoder().decode(F.writeSettings(d, odd)); assert.match(back, /zzz="3"/); assert.match(back, /name="x"/);
  const known = new Set([...P.SETTINGS_SHOWN, 'scrbrightfine', 'uiflip']); for (const [n] of CELLS.settings) assert.ok(known.has(n), n);
});

test('Blackbox: multisample zones, slices, pads that share a note, translator both ways', () => {
  const d = demoPreset(); P.pick(d, 'pad', 5); assert.ok(P.addZone(d, 5)); assert.ok(P.addZone(d, 5)); assert.deepEqual(P.zonesOf(d, 5), [0, 1]); set(d, 'zone.keyrangetop', 60); eq(F.writePreset(F.readPreset(F.writePreset(d), F.presetName(d))), F.writePreset(d));
  P.removeZone(d); P.removeZone(d); assert.equal(P.isMulti(d, 5), false); assert.equal(T.kitGrid.maps(d).length, 1); F.put(d, 'pad', 1, 'padnote', 36); assert.equal(T.kitGrid.maps(d).length, 2);
  const c = X.presetToCommon(d); assert.equal(c.notes.length, 10); assert.equal(c.notes[0].name, 'Kick'); eq(F.writePreset(X.presetFromCommon(c).data), F.writePreset(d));
  const other = X.presetFromCommon({ ...c, extra: {}, notes: [{ note: 36, name: 'kick', level: 0.8, pan: -0.5, coarse: 2, fine: 50, muteGroup: 9 }, { note: 90, name: 'Open Hat', level: 0.4 }, { note: 40, name: 'zither' }] });
  assert.equal(F.fileOf(other.data, 0), '\\Demo\\Kick.wav'); assert.equal(F.get(other.data, 'pad', 0, 'gaindb'), 0); assert.equal(F.get(other.data, 'pad', 0, 'pitch'), 2500); assert.equal(F.get(other.data, 'pad', 0, 'panpos'), -500); assert.equal(F.fileOf(other.data, 1), '\\Demo\\Hat open.wav'); assert.equal(X.padNote(other.data, 1), 90);
  assert.ok(other.report.dropped.length >= 2); const sim = def.simulate(); assert.deepEqual(sim.handle([0xc0, 4]), []); assert.equal(sim.state.program, 4);
});

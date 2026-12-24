// 1010music nanobox Tangerine editor (js/devices/defs/1010music-tangerine*.js, 1010music-box*.js, 1010music-card.js): preset files, settings,
// the SD card, sequences, the mixer's controllers, the demo unit and the translator. Against the unit's own OS: 1010music-tangerine-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, demoCard, demoPreset, evenSlices } from '../js/devices/defs/1010music-tangerine.js';
import * as BLACKBOX from '../js/devices/defs/1010music-blackbox.js';
import { FORMAT as BF } from '../js/devices/defs/1010music-blackbox-files.js';
import * as C from '../js/devices/defs/1010music-card.js';
import { CC_BASE, CC_SETS, ccValue, nearestCc } from '../js/devices/defs/1010music-tangerine-seq.js';
import { SETTINGS_HIDDEN } from '../js/devices/defs/1010music-tangerine-params.js';
import { CELLS, PAGES, TEXTS } from '../js/devices/defs/1010music-tangerine-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { F, P, X, S } = T;
const eq = (a, b, m) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), m ?? 'same bytes');
const shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), par = (k) => T.PARAMS.find((p) => p.key === k);
const set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, emit() {}, setBusy() {}, on() {} });
const bytes = (t) => new TextEncoder().encode(t), text = (b) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);

test('Tangerine: preset files there and back; any version; damaged and other files refused; what is not known stays', () => {
  for (const d of [F.newPreset('A'), demoPreset()]) { const f = F.writePreset(d); assert.ok(F.isPresetFile(f)); eq(F.writePreset(F.readPreset(f, 'A')), f); assert.equal(F.presetName(F.readPreset(f, 'My preset')), 'My preset'); }
  const t = text(F.writePreset(F.newPreset())); eq(F.writePreset(F.readPreset(bytes(t.replace(' version="2"', '')))), bytes(t));
  assert.throws(() => F.readPreset(bytes(t.replace('row="1"', 'row="-1"'))), /damaged/);
  for (const x of [new Uint8Array(0), bytes('<kit/>'), new Uint8Array(500)]) { assert.equal(F.isPresetFile(x), false); assert.equal(def.files[0].identify(x), null); assert.throws(() => F.readPreset(x)); }
  const back = text(F.writePreset(F.readPreset(bytes(t.replace('<params ', '<params future="7" ').replace('</session>', '<extra a="1"/></session>'))))); assert.match(back, /future="7"/); assert.match(back, /<extra a="1"/);
  // a preset of the Blackbox: its first eight pads and the notes of its sequences
  const b = F.readPreset(BF.writePreset(BLACKBOX.demoPreset())); assert.equal(F.fileOf(b, 0), '\\Demo\\Kick.wav'); assert.equal(F.events(b, 0).length, 14); assert.equal(F.fileOf(b, 7), '\\Demo\\Bell.wav');
});

test('Tangerine: every shown value reads back as written, in every pad mode; every setting has a control or is known to be hidden', () => {
  assert.equal(new Set(T.PARAMS.map((p) => p.key)).size, T.PARAMS.length); const seen = new Set();
  for (const mode of [0, 1, 2, 'm']) for (const beat of [0, 1]) {
    const d = demoPreset(); P.pick(d, 'pad', 0); if (mode === 'm') assert.ok(P.addZone(d, 0)); else F.put(d, 'pad', 0, 'cellmode', mode);
    F.put(d, 'pad', 0, 'lfobeatsync', beat); F.put(d, 'delay', 0, 'dealybeatsync', beat); evenSlices(d, 128);
    ['velocity', 'lfo1', 'pitchbend', 'midicc', 'key'].forEach((src, m) => F.writeMod(d, 'pad', 0, m, { src, dest: ['pitch', 'panpos', 'res', 'dualfilcutoff', 'envattack'][m], slot: 0, chan: 3, cc: 5, amount: 100 }));
    for (let m = 0; m < 9; m++) { F.writeMod(d, 'delay', 0, m, { src: 'midicc', dest: ['delay', 'cutoff', 'feedback'][m % 3], slot: Math.floor(m / 3), chan: 0, cc: m, amount: 1 }); F.writeMod(d, 'reverb', 0, m, { src: 'midicc', dest: ['decay', 'damping', 'predelay'][m % 3], slot: Math.floor(m / 3), chan: 0, cc: m, amount: 1 }); }
    for (const p0 of T.PARAMS) {
      const p = shown(d, p0); if (p.hidden || p.readOnly || /^pad(@|$)|^zone$|m\d+\.dest$|^p[1-7]\./.test(p.key)) continue;
      const opts = p.options?.map(([v]) => v), all = opts ? (opts.length > 24 ? [opts[0], opts[1], opts[opts.length >> 1], opts.at(-1)] : opts) : p.control === 'switch' ? [0, 1] : [p.min, p.max, Math.round((p.min + p.max) / 2)];
      for (const v of all) { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p0), v, `mode ${mode} ${p.key} = ${v}`); }
      seen.add(p0.key);
    }
  }
  const names = new Set([...T.PARAMS.filter((p) => p.key.startsWith('pad.')).map((p) => p.key.slice(4)), ...P.HIDDEN]);
  for (const [n] of [...CELLS.sample, ...CELLS.samtempl]) assert.ok(names.has(n), `${n} has a control`);
  for (const l of Object.values(PAGES)) for (const n of l.flat()) assert.ok(seen.has(`pad.${n}`), `${n} was shown`);
  for (const t of ['delay', 'reverb', 'song']) for (const [n] of CELLS[t]) assert.ok(seen.has(`${t}.${n}`), n);
  assert.deepEqual([...S.SEQ_SETTINGS, ...S.SEQ_HIDDEN].sort(), CELLS.noteseq.map(([n]) => n).sort());
  assert.ok(!TEXTS.flat().some((t) => /^ \d+$/.test(t)));
});

test('Tangerine: modulations: three for one setting, twelve a pad; a new file adds none', () => {
  const d = F.newPreset(); for (let m = 0; m < 12; m++) set(d, `m${m}.src`, F.SOURCES.indexOf('midicc') + 1);
  const l = F.mods(d, 'pad', 0); assert.equal(new Set(l.map((m) => `${m.dest}/${m.slot}`)).size, 12); assert.ok(Object.values(Object.groupBy(l, (m) => m.dest)).every((x) => x.length <= 3));
  set(d, 'm0.src', 0); assert.equal(F.mods(d, 'pad', 0).length, 11);
  const e = F.newPreset(); P.setWaves([{ path: '\\a\\Kick.wav', frames: 1234 }]); set(e, 'p3.file', 1); assert.equal(F.fileOf(e, 3), '\\a\\Kick.wav'); assert.equal(F.get(e, 'pad', 3, 'samlen'), 1234); assert.equal(F.get(e, 'pad', 3, 'loopend'), 1234); assert.equal(F.mods(e, 'pad', 3).length, 0);
  assert.equal(F.mods(F.readPreset(F.writePreset(e)), 'pad', 3).length, 0); set(e, 'p3.file', 0); assert.equal(F.isSample(e, 3), false);
});

test('Tangerine: sequences as patterns and back: pads and pitched notes; whole steps with Step Mode; limits; automation stays', () => {
  const d = demoPreset(), p = S.toPattern(d, 0); assert.equal(p.events.length, 18); assert.equal(p.ppq, 3840); assert.equal(p.length, 16 * 960); assert.deepEqual(p.events.filter((e) => e.part === 'p7').map((e) => e.note), [48, 51, 55, 58]); assert.equal(p.parts[8].channel, 1); assert.equal(p.parts[1].channel, null);
  eq(F.writePreset(S.fromPattern(d, 0, p)), F.writePreset(d));
  const n = S.fromPattern(d, 0, { ...p, length: 32 * 960, events: [...p.events, { part: 'p2', tick: 20 * 960 + 500, note: 60, vel: 200, gate: 300 }] }); assert.equal(F.get(n, 'seq', 0, 'notestepcount'), 32);
  assert.deepEqual(F.events(n, 0).at(-1), { at: 21 * 960, note: 60, len: 960, vel: 127, chan: 0x102, cond: 0 });
  F.put(n, 'seq', 0, 'seqstepmode', 0); const free = S.toPattern(n, 0); assert.equal(free.ppq, 960); assert.equal(free.length, 32 * 240); // sixteenths
  const f = S.fromPattern(n, 0, { ...free, events: [{ part: 'x', tick: 101, note: 37, vel: 5, gate: 33 }] }); assert.deepEqual(F.events(f, 0), [{ at: 101, note: 0, len: 33, vel: 5, chan: 0x101, cond: 0 }]); assert.equal(F.get(f, 'seq', 0, 'notestepcount'), 32);
  const auto = F.readPreset(bytes(text(F.writePreset(d)).replace('<sequence>', '<sequence><seqevent step="1" type="auto" value="5"/>'))); assert.equal(S.others(auto, 0), 1); assert.match(text(F.writePreset(S.fromPattern(auto, 0, S.toPattern(auto, 0)))), /type="auto"/);
  const many = (c) => ({ ...p, events: Array.from({ length: c }, (_, i) => ({ part: 'x', tick: i, note: 36, vel: 1, gate: 1 })) }); assert.equal(F.events(S.fromPattern(d, 0, many(511)), 0).length, 511); assert.throws(() => S.fromPattern(d, 0, many(512)), /511/);
  assert.deepEqual(S.assigned(d).map((x) => [x.chan, x.cc]), [[0, 74]]);
});

test('Tangerine: the controllers of MIDI CC In: ends, middle and the preset\'s own values', () => {
  const d = demoPreset(); assert.equal(CC_BASE.length, F.PADS); assert.equal(new Set(CC_BASE.flatMap((b) => CC_SETS.map((_, i) => b + i))).size, 72);
  assert.deepEqual([0, 64, 127].map((v) => ccValue(d, 0, 'panpos', v)), [-1000, 0, 1000]); assert.deepEqual([0, 127].map((v) => ccValue(d, 0, 'gaindb', v)), [-96000, 12000]);
  assert.deepEqual([0, 127].map((v) => ccValue(d, 6, 'actslice', v)), [1, 8]); assert.deepEqual([0, 127].map((v) => ccValue(d, 6, 'slicestepmode', v)), [0, 4]);
  assert.equal(nearestCc(d, 0, 'panpos'), 64); assert.equal(nearestCc(d, 0, 'fx1send'), 0);
});

test('Tangerine: the card: presets by name, save and read back, WAV files copied, its own settings file', async () => {
  const g = device(), card = demoCard(); C.setCard(g, card); card.waves.push({ path: '\\Presets\\Demo beat\\Own.wav', frames: 500 });
  await C.openPreset(g, 'Demo beat', T.cardOpts); T.syncWaves(g); assert.ok(P.waveList().includes('.\\Own.wav'));
  const d = Uint8Array.from(g.objectData.preset); P.choose(d, 7, '.\\Own.wav'); const said = [], api = (name) => ({ g, data: d, form: async () => ({ name }), confirm: async () => true, toast: (t) => said.push(t) });
  await T.saveCard(api('A new one')); eq(card.files['A new one'], F.writePreset(d)); assert.ok(card.waves.some((w) => w.path === '\\Presets\\A new one\\Own.wav'));
  const s = { g, toast() {}, confirm: async () => true }; await T.readUnit(s); const u = Uint8Array.from(g.objectData.settings); F.putSetting(u, 'midiccin', 17); await T.saveUnit({ ...s, data: u }); assert.equal(F.getSetting(F.readSettings(card.settings), 'midiccin'), 17);
  // the settings file by its own name in a real folder
  const file = (b) => ({ kind: 'file', getFile: async () => new Blob([b]), createWritable: async () => ({ write: async (x) => { b = x; }, close: async () => {} }) }), dir = (o) => ({ kind: 'directory', name: 'SD', entries: async function* () { yield* Object.entries(o); }, getFileHandle: async (n) => (o[n] ??= file(new Uint8Array(0))) });
  const tree = { Presets: dir({ b: dir({ 'preset.xml': file(F.writePreset(d)) }) }), 'nanobox-tangerine.tml': file(card.settings) }, c = await C.openFolder(dir(tree), T.cardOpts); eq(await c.readSettings(), card.settings); await c.writeSettings(bytes('x')); assert.equal(text(await c.readSettings()), 'x'); assert.deepEqual(Object.keys(tree), ['Presets', 'nanobox-tangerine.tml']);
});

test('Tangerine: settings: every value; the rest of the file stays; each has a control or is known to be hidden', () => {
  const d = F.newSettings(); for (const p of P.settingParams()) for (const v of p.options ? p.options.map(([o]) => o) : [p.min, p.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
  const f = F.writeSettings(d); eq(F.readSettings(f), d); assert.match(text(F.writeSettings(d, bytes(text(f).replace('<params ', '<params zzz="3" ')))), /zzz="3"/);
  assert.deepEqual([...P.SETTINGS_SHOWN, ...SETTINGS_HIDDEN].sort(), CELLS.settings.map(([n]) => n).sort());
});

test('Tangerine: zones, one table of pads, translator both ways, demo unit', () => {
  const d = demoPreset(); P.pick(d, 'pad', 5); assert.ok(P.addZone(d, 5)); assert.deepEqual(P.zonesOf(d, 5), [0]); eq(F.writePreset(F.readPreset(F.writePreset(d), F.presetName(d))), F.writePreset(d)); P.removeZone(d); assert.equal(P.isMulti(d, 5), false); assert.equal(T.kitGrid.maps(d).length, 1);
  const c = X.presetToCommon(d); assert.deepEqual(c.notes.map((n) => n.note), [36, 37, 38, 39, 40, 41, 42, 43]); assert.equal(c.notes[2].muteGroup, 1); eq(F.writePreset(X.presetFromCommon(c).data), F.writePreset(d));
  const other = X.presetFromCommon({ ...c, extra: {}, notes: [{ note: 36, name: 'kick', level: 0.8, pan: -0.5, coarse: 2, fine: 50, muteGroup: 2 }, ...Array.from({ length: 9 }, (_, i) => ({ note: 60 + i, name: 'Open Hat', level: 0.4 }))] });
  assert.equal(F.fileOf(other.data, 0), '\\Demo\\Kick.wav'); assert.equal(F.get(other.data, 'pad', 0, 'pitch'), 2500); assert.equal(F.get(other.data, 'pad', 0, 'okegrp'), 2); assert.ok(other.report.dropped.some((t) => /no pad left/.test(t)));
  const sim = def.simulate(); assert.deepEqual(sim.handle([0xc0, 4]), []); assert.equal(sim.state.program, 4);
});

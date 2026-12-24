// 1010music nanobox Razzmatazz editor (js/devices/defs/1010music-razzmatazz.js): files, drum models, controls, patterns, MIDI map, translator.
// Against the unit's own OS: 1010music-razzmatazz-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as T, MODELS, chooseModel, demoPreset, fromCommon, fromPattern, toCommon, toPattern } from '../js/devices/defs/1010music-razzmatazz.js';
import * as C from '../js/devices/defs/1010music-card.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { F, P, def, params, kitGrid } = T, bytes = (t) => new TextEncoder().encode(t), text = (b) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
const eq = (a, b, m) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), m ?? 'same bytes'), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const par = (k) => params.find((p) => p.key === k), get = (d, k) => readParam(d, par(k)), set = (d, k, v) => { const p = shown(d, par(k)); assert.ok(!p.hidden, `${k} is shown`); writeParam(d, p, v); };

test('Razzmatazz: preset files there and back; older, damaged and other files refused; a model cell follows the Model setting', () => {
  for (const d of [F.newPreset('A'), demoPreset()]) { const f = F.writePreset(d); assert.ok(F.isPresetFile(f)); eq(F.writePreset(F.readPreset(f, 'A')), f); }
  const t = text(F.writePreset(F.newPreset())); assert.throws(() => F.readPreset(bytes(t.replace('version="4"', 'version="2"'))), /older OS/); assert.throws(() => F.readPreset(bytes(t.replace('seqnum="3"', 'seqnum="16"'))), /damaged/);
  for (const x of [new Uint8Array(0), bytes('<kit/>')]) { assert.equal(F.isPresetFile(x), false); assert.throws(() => F.readPreset(x)); }
  const other = F.readPreset(bytes(t.replace('type="drummodelkick"><params macpitch="0"', 'x').replace('type="drummodelkick"', 'type="drummodeltom"').replace('macpitch="0"', 'macpitch="55"'))); assert.equal(F.typeOf(other, F.slot('model', 0)), 'drummodelkick'); assert.equal(F.get(other, F.slot('model', 0), 'macpitch'), 0);
  const zero = F.readPreset(bytes(t.replace('transtype="5" translevel="0"', 'transtype="0" translevel="300"'))); assert.equal(F.get(zero, F.slot('dfx', 0), 'transtype'), 5); assert.equal(F.get(zero, F.slot('dfx', 0), 'translevel'), 0);
  const odd = text(F.writePreset(F.readPreset(bytes(t.replace('<midimap/>', '<midimap><mapitem mmchan="1" mmmsg="224" mmctrl="0" mmcell="1" mmparam="level"/></midimap><extra a="1"/>'))))); assert.match(odd, /mmmsg="224"/); assert.match(odd, /<extra a="1"/);
});

test('Razzmatazz: every control reads back as written for every drum model, and every setting has one', () => {
  assert.equal(new Set(params.map((p) => p.key)).size, params.length); const seen = new Set(); P.setWaves([{ path: 'A.wav', frames: 5 }]);
  for (let m = 0; m < 8; m++) for (const sync of [0, 1]) {
    const d = F.newPreset(); d[2] = m; d[3] = m; chooseModel(d, m, m); chooseModel(d, 1, (m + 1) % 8); set(d, 'lfo1.lfobeatsync', sync); set(d, 'fx1.dealybeatsync', sync);
    for (let i = 0; i < 3; i++) if (!shown(d, par(`m${i}.src`)).hidden) set(d, `m${i}.src`, shown(d, par(`m${i}.src`)).options.at(-1)[0]);
    set(d, 'map0.type', 1); set(d, 'map1.type', 2);
    for (const p0 of params) {
      const p = shown(d, p0); if (p.hidden) continue; seen.add(p0.key); if (/\.(dest|place|type|what|src)$|^part$|^pad(@|$)|^pattern$|model$/.test(p.key)) continue;
      for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max, Math.round((p.min + p.max) / 2)]) { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p0), v, `${p.key} = ${v}`); }
      if (p.parse) for (const v of [p.min, p.max, 0]) assert.equal(p.format(p.parse(p.format(v))), p.format(v), p.key);
    }
  }
  assert.deepEqual(params.filter((p) => !seen.has(p.key) && !/^m\d+\.|^map\d+\./.test(p.key)).map((p) => p.key), []);
  const missing = [...new Set(F.slots.filter((s) => s.key !== 'seqmod').flatMap((s) => s.names.map((n) => `${s.key}.${n}`)))].filter((k) => !par(k) && !par(k.replace(/^pad\./, 'main.')));
  assert.deepEqual(missing, ['wave.wavesel', 'pad.drummodeltype', 'drum.macpitchmod']); // the list place of the file, the Model control, a destination only
});

test('Razzmatazz: drum models: the voice starts anew, the song settings stay, the model page and the parts turn the same values', () => {
  const d = demoPreset(), g = (k, n, p = 2) => F.get(d, F.slot(k, p), n); d[2] = 2; const before = F.get(d, F.slot('pad', 0), 'globtempo'); chooseModel(d, 0, 4); assert.equal(F.get(d, F.slot('pad', 0), 'globtempo'), before);
  set(d, 'model', 3); assert.equal(F.synthName(d, 2), 'Open Hat'); assert.equal(g('env1', 'envdecay'), 400); assert.equal(g('model', 'macdelay'), 400); assert.equal(g('filt1', 'cutoff'), 800); assert.equal(F.typeOf(d, F.slot('model', 2)), MODELS[3]);
  set(d, 'model.macdelay', 250); assert.equal(g('env1', 'envdecay'), 250); set(d, 'filt1.cutoff', 300); assert.equal(get(d, 'model.macfiltcutoff'), 300); eq(F.writePreset(F.readPreset(F.writePreset(d), F.presetName(d))), F.writePreset(d));
  d[3] = 0; for (const i of [0, 1, 2]) if (!shown(d, par(`m${i}.src`)).hidden) set(d, `m${i}.src`, 1); assert.equal(F.mods(d, F.slot('drum', 2)).length, 2); // Pitch Mod takes two
  assert.equal(kitGrid.param('pads', 'gaindb', 37).key, 'p1.gaindb');
});

test('Razzmatazz: patterns there and back, limits, automation, MIDI map', () => {
  const d = demoPreset(), p = toPattern(d, 0); assert.equal(p.events.length, 14); assert.equal(p.length, 16 * 960); eq(F.writePreset(fromPattern(d, 0, p)), F.writePreset(d));
  const n = fromPattern(d, 3, { ...p, length: 64 * 960, events: [{ part: 'x', tick: 959, note: 43, vel: 200, gate: 1900 }, { part: 'x', tick: 0, note: 60, vel: 1, gate: 1 }] }); assert.deepEqual(F.events(n, 3), [{ at: 1, pad: 7, note: 0, len: 2, vel: 127 }]); assert.equal(F.getSeq(n, 3, 'notestepcount'), 64);
  assert.throws(() => fromPattern(d, 0, { ...p, events: Array.from({ length: 512 }, () => ({ note: 36, tick: 0, gate: 1, vel: 1 })) }), /511/);
  d[4] = 2; set(d, 'auto.s5', -400); assert.equal(F.getBar(F.readPreset(F.writePreset(d)), 2, 5), -400);
  set(d, 'map1.type', 2); set(d, 'map1.place', 8); set(d, 'map1.ctrl', 40); const what = shown(d, par('map1.what')).options.find(([, t]) => /Feedback/.test(t)); set(d, 'map1.what', what[0]);
  assert.match(text(F.writePreset(d)), /mmchan="0" mmmsg="144" mmctrl="40" mmcell="2048" mmparam="feedback"/); assert.equal(F.maps(F.readPreset(F.writePreset(d))).length, 2); set(d, 'map0.type', 0); assert.equal(F.maps(d).length, 1);
});

test('Razzmatazz: translator both ways; the card', async () => {
  const d = demoPreset(), c = toCommon(d); assert.equal(c.notes.length, 8); assert.equal(c.notes[5].name, 'Clap'); eq(F.writePreset(fromCommon(c).data), F.writePreset(d));
  const o = fromCommon({ name: 'X', notes: [{ note: 36, name: 'BD Deep', level: 0.8, pan: -0.5 }, { note: 90, name: 'Open Hat', muteGroup: 9 }, { note: 40, name: 'Clap', coarse: 2, fine: 50 }, { note: 41, name: 'Zither' }, ...Array.from({ length: 6 }, (_, i) => ({ note: 50 + i, name: 'Tom' }))] }), m = (p) => F.get(o.data, F.slot('pad', p), 'drummodeltype');
  assert.deepEqual([m(0), m(1), m(4), m(5)], [0, 3, 5, 5]); assert.equal(F.fileOf(o.data, F.slot('wave', 4)), 'Demo\\Clap.wav'); assert.equal(F.get(o.data, F.slot('wave', 4), 'pitchfine'), 500); assert.equal(F.get(o.data, F.slot('pad', 0), 'panpos'), -500); assert.ok(o.report.dropped.length >= 3); assert.ok(F.isPresetFile(F.writePreset(o.data)));
  const card = def._parts.demoCard(), g = { objectData: {}, setObjectData(k, x) { this.objectData[k] = x; }, emit() {}, on() {} }; C.setCard(g, card); await C.openPreset(g, card.presets[0], def._parts.cardOpts); assert.equal(F.presetName(g.objectData.preset), 'Demo kit');
  const s = F.newSettings(); for (const p of P.settingParams()) for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max]) { writeParam(s, p, v); assert.equal(readParam(s, p), v, p.key); } eq(F.readSettings(F.writeSettings(s)), s);
});

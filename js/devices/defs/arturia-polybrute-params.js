// Arturia PolyBrute OS 3.1.1: the parameters of a preset, its matrix, sequence and matrix arp, and the settings, with the
// unit's own words (arturia-polybrute-data.js).

import { named } from '../../core/model/memmap.js';
import * as T from './arturia-polybrute-data.js';
import * as X from './arturia-polybrute-codec.js';

const { at, valueOf, putValue, menuValue, binOf, word, put, percent } = X;
const FULL = 0x3fff;
const OFF_ON = ['Off', 'On'];
const count = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const noteName = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 2}`;
/** The value a menu reads: Sound A / B in the menus' size, the other groups as stored. */
const read = (d, g, i) => (g === 'A' || g === 'B' ? menuValue(valueOf(d, g, i)) : valueOf(d, g, i));
const write = (d, g, i, m) => putValue(d, g, i, g === 'A' || g === 'B' ? m >> 1 : m);
export const PARAMS = [];

// ------------------------------------------------------------------ builders
/** A parameter over words of the preset: ids = [[group, i], ...], what a live change sends. */
const add = (section, group, label, ids, more) => {
  const p = { key: ids.map(([g, i]) => g.toLowerCase() + i).join('_') + (more.tag || ''), ids, offset: at(...ids[0]), size: 2, littleEndian: true, section, group, label, ...more };
  PARAMS.push(p);
  return p;
};
/** The same parameter for Sound A and Sound B. */
const both = (make) => { make('A', 'a'); make('B', 'b'); };
/** A knob of 0 to 100 %, or -100 to 100 % (bip); a preset may hold a negative value anywhere. */
const knob = (section, group, label, g, i, { bip = false, format = null, dynamic = null, ...more } = {}) => add(section, group, label, [[g, i]], {
  signed: true, min: bip ? -0x4000 : 0, max: FULL, control: 'knob', knobScale: 'raw', format: format ?? ((v) => percent(menuValue(v))), ...more,
  dynamic: (d, ctx) => ({ ...(dynamic?.(d, ctx) ?? {}), ...(valueOf(d, g, i) < 0 ? { min: -0x4000 } : {}), ...(valueOf(d, g, i) > FULL ? { max: 0x4000 } : {}) }),
});
/** A list from texts and raw values; a value outside the list stays as "(other)". */
const list = (section, group, label, ids, rows, find, set, more = {}) => {
  const options = rows.map((r, k) => [k, r[0]]);
  const { dynamic, ...rest } = more;
  return add(section, group, label, ids, {
    options, get: find, set, ...rest,
    dynamic: (d, ctx) => {
      const now = find(d); const model = ctx?.link?.model;
      const o = options.filter(([k]) => k === now || !model || !rows[k][3] || rows[k][3] === model).map(([k, t]) => [k, !model && rows[k][3] ? `${t} (${rows[k][3] === 12 ? 'PolyBrute 12' : '6 voices'})` : t]);
      return { options: now < 0 ? [[-1, '(other)'], ...o] : o, ...(dynamic?.(d, ctx) ?? {}) };
    },
  });
};
/** A menu of the unit: one parameter or a pair. */
const menu = (section, group, label, g, name, more = {}) => {
  const [n, n2, rows0] = T.MENUS[name];
  const ids = name.split('+').map((s) => [s[0] === 'A' ? g : s[0], Number(s.slice(1))]);
  const strip = rows0.every(([t]) => t.includes(': '));
  const rows = rows0.map(([t, ...r]) => [strip ? t.slice(t.indexOf(': ') + 2).trim() : t, ...r]);
  const bins = rows.map(([, a, b]) => [binOf(a, n), binOf(b, n2)]);
  const alone = (b) => bins.filter((x) => x[0] === b).length === 1;
  const find = (d) => {
    const b = binOf(read(d, ...ids[0]), n); const c = ids[1] ? binOf(read(d, ...ids[1]), n2) : 0;
    return bins.findIndex((x) => x[0] === b && (!ids[1] || x[1] === c || alone(b)));
  };
  return list(section, group, label, ids, rows, find, (d, k) => { if (k < 0) return; write(d, ...ids[0], rows[k][1]); if (ids[1]) write(d, ...ids[1], rows[k][2]); }, more);
};
/** A button of steps: its words, each the middle of its part of the range. */
const button = (section, group, label, g, i, words, more = {}) => {
  const n = words.length;
  return list(section, group, label, [[g, i]], words.map((w) => [w]), (d) => binOf(read(d, g, i), n), (d, k) => { if (k >= 0) write(d, g, i, Math.min(0x7fff, Math.floor(((2 * k + 1) * 0x8000) / (2 * n)))); }, more);
};
const toggle = (section, group, label, g, i, more = {}) => add(section, group, label, [[g, i]], { options: named(OFF_ON), get: (d) => (valueOf(d, g, i) >= (g === 'A' || g === 'B' ? 0x2000 : 0x4000) ? 1 : 0), set: (d, v) => putValue(d, g, i, v ? (g === 'A' || g === 'B' ? FULL : 0x7fff) : 0), ...more });
/** Buttons of which one is on: a parameter each. */
const oneOf = (section, group, label, g, i, words, more = {}) => {
  const ids = words.map((_, k) => [g, i + k]);
  return list(section, group, label, ids, words.map((w) => [w]), (d) => { const v = ids.map((x) => valueOf(d, ...x)); const m = Math.max(...v); return m > 0 ? v.indexOf(m) : -1; }, (d, k) => { if (k >= 0) ids.forEach((x, j) => putValue(d, ...x, j === k ? FULL : 0)); }, more);
};
/** A number of steps stored over the whole range. */
const steps = (section, group, label, g, i, n, text, more = {}) => add(section, group, label, [[g, i]], { min: 0, max: n - 1, options: count(n, (k) => [k, text(k)]), get: (d) => binOf(valueOf(d, g, i), n), set: (d, k) => putValue(d, g, i, Math.floor(((2 * k + 1) * 0x8000) / (2 * n))), ...more });
const hidden = (g, i, label) => add(g === 'A' ? 'a' : g === 'B' ? 'b' : 'kbd', 'Panel state', label, [[g, i]], { signed: true, min: -0x8000, max: 0x7fff, hidden: true, readOnly: true, generator: false });
const on = (d, g, i) => valueOf(d, g, i) >= 0x2000;

// ------------------------------------------------------------------ Sound A and Sound B
const tune = (range, i) => (g) => ({ bip: true, dynamic: (d) => {
  const r = [1, 7, 12, 24][binOf(read(d, g, range), 4)];
  return r < 12 ? { label: `Tune (${r} ${r > 1 ? 'semitones' : 'semitone'})`, format: (v) => percent(menuValue(v)) } : { format: (v) => `${X.semitones(menuValue(v), r)} st` };
}, help: `Tune knob${i ? '' : ', with its range beside it'}` });
const rate = (sync, div) => (g) => ({ dynamic: (d) => (on(d, g, sync) ? { format: (v) => X.lfoDiv(menuValue(v), binOf(read(d, g, div), 3)) } : {}) });
const synced = (sync) => (g) => ({ dynamic: (d) => ({ hidden: !on(d, g, sync) }) });
const WAVES = ['Sine', 'Triangle', 'Square', 'Reverse saw', 'Saw', 'Sample and hold', 'Slewed random'];
const RETRIG = ['Mono', 'Poly', 'Poly > Retrig'];
const DELAY_SYNC = (d, g) => binOf(read(d, g, 132), 4) >= 2;
export const SILENT = { 36: 'Steiner Pan', 40: 'Ladder Compensation', 44: 'Ladder Pan', 53: 'VCF Env Hold', 116: 'Pitch Slop Linear', 121: 'Modulation Lp', 122: 'Modulation Hp', 123: 'Modulation ModAmt', 124: 'Modulation Sync', 125: 'Modulation Regen', 126: 'Modulation Stereo', 131: 'Delay Time 2', 134: 'Delay Regen 2', 135: 'Delay Crosstalk', 136: 'Delay Stereo', 141: 'Reverb Shimmer', 142: 'Reverb Stereo' };
both((g, s) => {
  const k = (group, i, label, more = {}) => knob(s, group, label, g, i, typeof more === 'function' ? more(g) : more);
  const m = (group, name, label, more = {}) => menu(s, group, label, g, name, typeof more === 'function' ? more(g) : more);
  const t = (group, i, label, more = {}) => toggle(s, group, label, g, i, typeof more === 'function' ? more(g) : more);
  k('VCO 1', 0, 'Tune', tune(215, 0)); m('VCO 1', 'A215', 'Tune knob range'); m('VCO 1', 'A216', 'Octave'); m('VCO 1', 'A1', 'Pitch modulation');
  k('VCO 1', 2, 'SawTriMix'); k('VCO 1', 3, 'SquareMix'); k('VCO 1', 4, 'Pw'); k('VCO 1', 5, 'Metalizer'); m('VCO 1', 'A6', 'Metalizer Mode');
  k('VCO 2', 7, 'Tune', tune(9, 7)); m('VCO 2', 'A9', 'Tune knob range'); m('VCO 2', 'A217', 'Octave'); m('VCO 2', 'A8', 'Pitch modulation');
  k('VCO 2', 10, 'SawTriMix'); k('VCO 2', 11, 'SquareMix'); k('VCO 2', 12, 'Pw'); k('VCO 2', 13, 'Sub'); m('VCO 2', 'A14', 'Sub Level Mode');
  k('Between VCOs and filters', 15, 'Sync'); k('Between VCOs and filters', 16, 'Vco2 > Vco1'); k('Between VCOs and filters', 17, 'Vco2 > Vcf1'); k('Between VCOs and filters', 18, 'Noise > Vcf2');
  for (const [i, n] of [[20, 'Vco1'], [23, 'Vco2'], [26, 'Noise']]) { k('Mixer', i, `${n} Level`); t('Mixer', i + 1, `${n} To Steiner`); t('Mixer', i + 2, `${n} To Ladder`); }
  k('Mixer', 19, 'Noise Colour');
  k('Steiner filter', 29, 'Cutoff', { format: X.hertz }); k('Steiner filter', 31, 'Resonance'); k('Steiner filter', 32, 'Slope', { bip: true, help: '-100%: low pass, -50%: notch, 0%: high pass, 100%: band pass' }); k('Steiner filter', 34, 'BruteFactor'); k('Steiner filter', 33, 'VCF Env Amt', { bip: true }); k('Steiner filter', 35, 'OutLevel');
  k('Ladder filter', 37, 'Cutoff', { format: X.hertz }); k('Ladder filter', 39, 'Resonance'); k('Ladder filter', 42, 'Disto'); k('Ladder filter', 41, 'VCF Env Amt', { bip: true }); k('Ladder filter', 43, 'OutLevel');
  k('Both filters', 46, 'Master Cutoff', { bip: true }); k('Both filters', 45, 'Series Para'); k('Both filters', 47, 'KeyTrack');
  k('VCF Env', 51, 'Attack'); k('VCF Env', 54, 'Decay'); k('VCF Env', 56, 'Sustain'); k('VCF Env', 57, 'Release'); k('VCF Env', 49, 'Velo'); m('VCF Env', 'A50', 'Velocity moves'); m('VCF Env', 'A52', 'Attack curve'); m('VCF Env', 'A55', 'Decay curve'); m('VCF Env', 'A85', 'Loop');
  k('VCA Env', 60, 'Attack'); k('VCA Env', 63, 'Decay'); k('VCA Env', 65, 'Sustain'); k('VCA Env', 66, 'Release'); k('VCA Env', 58, 'Velo'); m('VCA Env', 'A59', 'Velocity moves'); m('VCA Env', 'A61', 'Attack curve'); m('VCA Env', 'A64', 'Decay curve'); m('VCA Env', 'A100', 'Loop');
  k('Mod Env', 67, 'Delay'); k('Mod Env', 69, 'Attack'); k('Mod Env', 72, 'Decay'); k('Mod Env', 74, 'Sustain'); k('Mod Env', 75, 'Release'); m('Mod Env', 'A70', 'Attack curve'); m('Mod Env', 'A73', 'Decay curve'); m('Mod Env', 'A68', 'Loop'); m('Mod Env', 'A219', 'Reset of all envelopes');
  for (const [L, o, div, trig, pol] of [['LFO 1', 76, 'A212', 'A89', 'A30'], ['LFO 2', 91, 'A213', 'A104', 'A38']]) {
    oneOf(s, L, 'Waveform', g, o + 2, WAVES); k(L, o + 1, 'Rate', rate(o, Number(div.slice(1)))); t(L, o, 'Sync', { relayout: true }); m(L, div, 'Sync division', synced(o));
    k(L, o === 76 ? 90 : 105, o === 76 ? 'Phase' : 'Fade In'); m(L, pol, 'Polarity'); oneOf(s, L, 'Retrig', g, o + 10, RETRIG); m(L, trig, 'Mono Trig');
  }
  k('LFO 3', 107, 'Rate', rate(106, 214)); t('LFO 3', 106, 'Sync', { relayout: true }); m('LFO 3', 'A214', 'Sync division', synced(106)); k('LFO 3', 108, 'Symmetry'); k('LFO 3', 109, 'Curve'); m('LFO 3', 'A71', 'Rise'); m('LFO 3', 'A48', 'Polarity'); t('LFO 3', 110, 'Retrig'); t('LFO 3', 111, 'Single'); t('LFO 3', 112, 'x LFO 1');
  k('Voices', 113, 'Stereo'); m('Voices', 'A114', 'Stereo Mode'); m('Voices', 'A62', 'Stereo distribution'); k('Voices', 117, 'Glide', { dynamic: (d) => (binOf(valueOf(d, 'C', 35), 3) === 1 ? { format: (v) => X.glideDiv(menuValue(v)) } : {}) }); m('Voices', 'A118', 'Bend Range'); m('Voices', 'A119', 'Preset Volume');
  m('Voices', 'A218', 'Unison Detune'); m('Voices', 'A222', 'Voices Mod Source'); m('Voices', 'A115', 'Analog accuracy: pitch'); m('Voices', 'A207', 'Analog accuracy: others'); m('Voices', 'A208', 'Vibrato range'); m('Voices', 'A209+A210', 'Vibrato source');
  k('Effects', 120, 'Modulation Intensity'); k('Effects', 127, 'Delay Level');
  k('Effects', 130, 'Delay Time', { dynamic: (d) => (DELAY_SYNC(d, g) ? { format: (v) => T.DELAY_DIV[Math.min(6, Math.floor(menuValue(v) / 4682))] + ['', 'T', '.'][binOf(read(d, g, 211), 4) >> 1 ? (binOf(read(d, g, 211), 4) === 3 ? 2 : 1) : 0] } : {}), help: 'The delay type and the tempo limit how long a synced delay gets' });
  m('Effects', 'A132+A211', 'Delay Time Mode'); k('Effects', 133, 'Delay Regen'); m('Effects', 'A129', 'Delay highpass'); m('Effects', 'A128', 'Delay lowpass'); k('Effects', 137, 'Reverb Level'); k('Effects', 140, 'Reverb Time'); k('Effects', 138, 'Reverb Damping'); m('Effects', 'A139', 'Reverb highpass');
  for (const [i, label] of Object.entries(SILENT)) k('Without a control', Number(i), label, { bip: true, generator: false });
  for (const i of [220, 221, ...count(12, (x) => 223 + x)]) hidden(g, i, `Sound ${g} ${i}`);
});

// ------------------------------------------------------------------ keyboard, controllers, effect types
const split = (d) => binOf(valueOf(d, 'K', 12), 3);
const lower = { dynamic: (d) => ({ hidden: split(d) === 0 }) };
const poly = (i) => ['Poly', 'Unison', 'Mono'][binOf(valueOf(i[0], 'K', i[1]), 3)];
const OCT = count(5, (i) => `${i > 2 ? '+' : ''}${i - 2}`);
const zone = (group, o, label) => {
  const more = o ? lower : {};
  const show = (test) => ({ dynamic: (d) => ({ hidden: (o && split(d) === 0) || !test(poly([d, o ? 15 : 5])) }) });
  button('kbd', group, 'Polyphony', 'K', o ? 15 : 5, ['Poly', 'Unison', 'Mono'], { ...more, relayout: true }); button('kbd', group, 'Octave', 'K', o ? 14 : 4, OCT, more);
  menu('kbd', group, 'Allocation', 'K', o ? 'K16' : 'K6', show((p) => p === 'Poly')); if (!o) menu('kbd', group, 'Voice stealing', 'K', 'K7', show((p) => p === 'Poly'));
  menu('kbd', group, 'Unison voices', 'K', o ? 'K23' : 'K11', show((p) => p === 'Unison')); menu('kbd', group, 'Priority', 'K', o ? 'K19' : 'K8', show((p) => p !== 'Poly')); menu('kbd', group, 'Legato', 'K', o ? 'K18' : 'K9', show((p) => p !== 'Poly'));
  return label;
};
button('kbd', 'Zones', 'Timbrality', 'K', 12, ['Single', 'Layer', 'Split'], { relayout: true }); menu('kbd', 'Zones', 'Layer Mode', 'K', 'K47', { dynamic: (d) => ({ hidden: split(d) !== 1 }) });
const noteWord = (group, label, i, more) => add('kbd', group, label, [['K', i]], { min: 0, max: 127, options: count(128, (v) => [v, noteName(v)]), control: 'list', get: (d) => (valueOf(d, 'K', i) >> 8) & 127, set: (d, v) => putValue(d, 'K', i, v * 256 + 128), ...more });
noteWord('Zones', 'Split point', 13, { dynamic: (d) => ({ hidden: split(d) !== 2 }) });
zone('Voices (upper)', 0); zone('Voices (lower)', 1);
toggle('kbd', 'Hold', 'Hold', 'K', 24); menu('kbd', 'Hold', 'Zone', 'K', 'K25');
menu('kbd', 'Glide', 'Timing', 'C', 'C35'); menu('kbd', 'Glide', 'Pitch', 'C', 'C37');
toggle('kbd', 'Chord', 'Chord', 'K', 26, { relayout: true });
const chords = (d) => Math.max(0, Math.min(12, Math.floor(valueOf(d, 'K', 27) / 0xaab)));
button('kbd', 'Chord', 'Zone', 'K', 44, ['Upper', 'Lower']);
add('kbd', 'Chord', 'Notes', [['K', 27]], { options: count(12, (i) => [i, String(i)]), relayout: true, get: (d) => Math.min(11, chords(d)), set: (d, v) => putValue(d, 'K', 27, v * 0xaab + 0x555) });
for (let i = 0; i < 12; i++) noteWord('Chord', i ? `Note ${i + 1}` : 'Note 1 (root)', 28 + i, { dynamic: (d) => ({ hidden: i >= chords(d) }) });
const ONLY = (m) => ({ dynamic: (_d, ctx) => ({ hidden: !!ctx?.link?.model && ctx.link.model !== m }) });
{
  const rows = [['Mono', 5461, null, 12], ['Poly', 16384, null, 12], ...T.MENUS['K42+K40'][2]];
  const p = list('kbd', 'Aftertouch and bend', 'Aftertouch (PolyBrute 12)', [['K', 42], ['K', 40]], rows.map((r) => [r[0]]), (d) => { const a = binOf(valueOf(d, 'K', 42), 3); return a < 2 ? a : 2 + binOf(valueOf(d, 'K', 40), 3); }, (d, k) => { if (k < 0) return; putValue(d, 'K', 42, rows[k][1]); if (rows[k][2]) putValue(d, 'K', 40, rows[k][2]); }, ONLY(12));
  // to and from "Env > AT" the unit changes four velocity amounts by itself: they are sent again after it
  p.sent = () => [...p.ids, ['A', 49], ['A', 58], ['B', 49], ['B', 58]];
}
{
  const [n, , r] = T.MENUS.K10; // the 6-voice PolyBrute's own menu
  list('kbd', 'Aftertouch and bend', 'Duophonic aftertouch (6 voices)', [['K', 10]], r.map((x) => [x[0].replace(/^AT /, '')]), (d) => r.findIndex((x) => binOf(x[1], n) === binOf(valueOf(d, 'K', 10), n)), (d, k) => { if (k >= 0) putValue(d, 'K', 10, r[k][1]); }, ONLY(6));
}
menu('kbd', 'Aftertouch and bend', 'Duophonic pitch bend', 'K', 'K45');
add('kbd', 'Aftertouch and bend', 'MPE bend range', [['K', 46]], { min: 0, max: 127, options: [2, 12, 24, 36, 48, 60, 72, 96].map((v) => [v, `${v} st`]), get: (d) => valueOf(d, 'K', 46) >> 8, set: (d, v) => putValue(d, 'K', 46, v << 8), dynamic: (d) => { const v = valueOf(d, 'K', 46) >> 8; const o = [2, 12, 24, 36, 48, 60, 72, 96]; return o.includes(v) ? {} : { options: [...o, v].sort((a, b) => a - b).map((x) => [x, `${x} st`]) }; } });
button('ctl', 'Controllers', 'Wheel', 'C', 21, ['Matrix', 'Cutoff', 'Vibrato', 'LFO 1 Amp']); button('ctl', 'Controllers', 'Morphee', 'C', 20, ['Matrix', 'Arp / Seq', 'Morph']); menu('ctl', 'Controllers', 'Morphee mode', 'K', 'K2+K3'); menu('ctl', 'Controllers', 'Ribbon mode', 'K', 'K0+K1');
menu('ctl', 'Controllers', 'Expression pedal 1', 'C', 'C15'); menu('ctl', 'Controllers', 'Expression pedal 2', 'C', 'C16');
add('ctl', 'Morph', 'Morph', [['C', 22]], { signed: true, min: 0, max: 0x7fff, control: 'knob', knobScale: 'raw', format: (v) => percent(v), help: '0%: Sound A, 100%: Sound B', dynamic: (d) => (valueOf(d, 'C', 22) < 0 ? { min: -0x8000 } : {}) });
menu('ctl', 'Morph', 'Pitch while morphing', 'C', 'C38');
button('ctl', 'Motion recorder', 'Play', 'C', 26, ['Off', 'Once', 'Loop']);
add('ctl', 'Motion recorder', 'Rate', [['C', 25]], { signed: true, min: -0x8000, max: 0x7fff, control: 'knob', knobScale: 'raw', format: X.motionRate });

button('fx', 'Modulation effect', 'Type', 'C', 31, ['Chorus', 'Phaser', 'Alt'], { relayout: true, get: (d) => Math.min(2, binOf(valueOf(d, 'C', 31), 4)), options: named(['Chorus', 'Phaser', 'Alt']), dynamic: () => ({ options: named(['Chorus', 'Phaser', 'Alt']) }), set: (d, k) => {
  if (k < 2) { putValue(d, 'C', 31, k ? 12288 : 4096); return; }
  const [n, , rows] = T.MENUS['C163+C31']; const b = binOf(valueOf(d, 'C', 163), n); // the family of the alternate effect chosen before
  putValue(d, 'C', 31, rows.find((r) => binOf(r[1], n) === b)?.[2] ?? 20480);
} });
menu('fx', 'Modulation effect', 'Alt effect', 'C', 'C163+C31', { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'C', 31), 4) < 2 }) });
button('fx', 'Modulation effect', 'Routing', 'C', 34, ['Insert', 'Send', 'Bypass'], { relayout: true });
menu('fx', 'Modulation effect', 'Insert place', 'C', 'C172', { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'C', 34), 3) !== 0 }) }); menu('fx', 'Modulation effect', 'Send place', 'C', 'C174', { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'C', 34), 3) !== 1 }) });
button('fx', 'Delay', 'Type', 'C', 32, ['BBD', 'Ping-Pong', 'Alt'], { relayout: true }); menu('fx', 'Delay', 'Alt delay', 'C', 'C164', { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'C', 32), 3) !== 2 }) });
button('fx', 'Reverb', 'Type', 'C', 33, ['Hall', 'Plate', 'Alt'], { relayout: true }); menu('fx', 'Reverb', 'Alt reverb', 'C', 'C165', { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'C', 33), 3) !== 2 }) });
menu('fx', 'EQ', 'EQ Preset', 'C', 'C171');

// ------------------------------------------------------------------ matrix
export const ROWS = ['VCF Env', 'Mod Env', 'Voices', 'LFO 1', 'LFO 2', 'LFO 3', 'Key/Seq', 'Velocity', 'Aftertouch', 'Wheel + X', 'Ribbon + Y', 'Exp 2 + Z'];
/** Each knob the unit takes as a destination, then the ones its list adds. */
const KNOBS = [0, 2, 3, 4, 5, 7, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 23, 26, 29, 31, 32, 34, 33, 35, 36, 37, 39, 42, 41, 43, 44, 45, 46, 47, 49, 51, 54, 56, 57, 58, 60, 63, 65, 66, 67, 69, 72, 74, 75, 77, 90, 92, 105, 107, 108, 109, 113, 117, 210, 120, 127, 130, 133, 137, 140, 138];
const DESTS = [0x1000 + 136, 0x1000 + 140, 0x1000 + 137, 0x1000 + 138, 0x1000 + 139, 0x1000 + 146, 0x1000 + 170, 0x1000 + 25, ...KNOBS];
const destOptions = DESTS.map((n) => [n, X.targetName(n)]);
const NONE = -1;
const destAt = (d, o) => { const v = word(d, o); return v < 0 ? NONE : v >> 2; };
const picker = (o, none, set) => ({
  options: [[NONE, none], ...destOptions], get: (d) => destAt(d, o), set: set ?? ((d, v) => put(d, o, v < 0 ? -1 : v << 2)),
  dynamic: (d) => { const v = destAt(d, o); return v === NONE || DESTS.includes(v) ? {} : { options: [[NONE, none], ...destOptions, [v, X.targetName(v)]] }; },
});
const SLOTS = 64;
const slotOf = (d, code) => { for (let n = 0; n < SLOTS; n++) if (valueOf(d, 'C', 40 + n) === code) return n; return -1; };
export const FULL_MATRIX = 'All 64 connections are in use: set another amount to 0% in both sounds first.';
both((g, s) => {
  for (let k = 0; k < 32; k++) {
    const group = `Mods ${g} ${4 * (k >> 2) + 1}-${4 * (k >> 2) + 4}`; const section = `m${s}`;
    add(section, group, `Destination ${k + 1}`, [['C', 104 + k]], { tag: `m${s}`, generator: false, ...picker(at('C', 104 + k), 'None') });
    for (let r = 0; r < 12; r++) {
      const code = ((r << 7) | k) << 2;
      let last = -1; // the connection the last change went to
      const p = add(section, group, `${ROWS[r]} > ${k + 1}`, [[g, 143]], {
        key: `m${s}${r}_${k}`, cell: true, signed: true, min: -0x4000, max: FULL, control: 'knob', knobScale: 'raw', offset: at('C', 40),
        get: (d) => { const n = slotOf(d, code); return n < 0 ? 0 : valueOf(d, g, 143 + n); },
        set: (d, v) => {
          let n = slotOf(d, code);
          if (n < 0) { if (!v) return; n = slotOf(d, -4); if (n < 0) return; putValue(d, 'C', 40 + n, code); putValue(d, 'A', 143 + n, 0); putValue(d, 'B', 143 + n, 0); }
          putValue(d, g, 143 + n, v); last = n;
          if (!v && !valueOf(d, g === 'A' ? 'B' : 'A', 143 + n)) putValue(d, 'C', 40 + n, -4);
        },
        after: (d, v) => (v && slotOf(d, code) < 0 ? FULL_MATRIX : null),
        dynamic: (d) => { const v = destAt(d, at('C', 104 + k)); const there = slotOf(d, code) >= 0; return { label: `${ROWS[r]} ${v === NONE ? k + 1 : X.targetName(v)}`, format: (x) => (x || there ? percent(menuValue(x)) : '-') }; },
      });
      p.sent = () => (last < 0 ? [] : [['C', 40 + last], ['A', 143 + last], ['B', 143 + last]]);
    }
  }
});

// ------------------------------------------------------------------ sequencer
const Z = (group, label, i, n, text, more) => steps('seq', group, label, 'Z', i, n, text, more);
const wake = (d) => { d[X.SIZE - 1] = 0xaa; }; // "this sequence has data"
/** A value the sequence holds a second time. */
const twin = (o, f) => (p) => { const { set } = p; p.set = (d, v) => { set(d, v); d[X.TAIL + o] = f(d); wake(d); }; return p; };
const mode = (d) => binOf(valueOf(d, 'Z', 0), 4);
button('seq', 'Sequencer', 'Mode', 'Z', 0, ['Off', 'Arpeggiator', 'Matrix Arp', 'Sequencer'], { relayout: true });
{
  const words = ['1/2nd', '1/4th', '1/8th', '1/16th', '1/32nd'].flatMap((w) => [`${w} Dotted`, w, `${w} Triplet`]);
  add('seq', 'Sequencer', 'Time Division', [['Z', 4]], { options: named(words), get: (d) => binOf(valueOf(d, 'Z', 4), 15), set: (d, k) => putValue(d, 'Z', 4, k * 0x889 + 0x444) });
}
add('seq', 'Sequencer', 'Tempo', [['Z', 9]], { min: 0, max: 0x7fff, control: 'knob', knobScale: 'raw', format: X.tempo });
toggle('seq', 'Sequencer', 'Swing', 'Z', 7); Z('Sequencer', 'Swing amount', 8, 26, (k) => `${50 + k}%`, { control: 'knob' });
twin(0xc, (d) => X.gate(valueOf(d, 'Z', 10)))(add('seq', 'Sequencer', 'Gate Length', [['Z', 10]], { min: 5, max: 195, format: (v) => `${v}%`, control: 'knob', get: (d) => X.gate(valueOf(d, 'Z', 10)), set: (d, v) => putValue(d, 'Z', 10, Math.floor(((v - 4.5) * 0x8000) / 191)) }));
button('seq', 'Arpeggiator', 'Play Mode', 'Z', 2, ['Up', 'Down', 'Inclusive', 'Exclusive', 'Order', 'Random', 'Pattern'], { relayout: true }); Z('Arpeggiator', 'Octaves', 3, 4, (k) => String(k + 1)); Z('Arpeggiator', 'Pattern length', 6, 32, (k) => String(k + 1), { dynamic: (d) => ({ hidden: binOf(valueOf(d, 'Z', 2), 7) !== 6 }) });
twin(0xe, (d) => binOf(valueOf(d, 'Z', 1), 4))(button('seq', 'Sequence', 'Play Mode', 'Z', 1, ['Forward', 'Pendulum', 'Random', 'Walk'], { help: 'The matrix arp plays in this order too' }));
twin(0xd, (d) => binOf(valueOf(d, 'Z', 5), 64) + 1)(Z('Sequence', 'Seq Length', 5, 64, (k) => String(k + 1), { relayout: true }));
twin(0xf, (d) => binOf(valueOf(d, 'Z', 11), 64) + 1)(add('seq', 'Sequence', 'Matrix Arp Length', [['Z', 11]], { options: count(16, (k) => [k, String(k + 1)]), relayout: true, get: (d) => Math.min(15, binOf(valueOf(d, 'Z', 11), 64)), set: (d, k) => putValue(d, 'Z', 11, k * 512 + 256) }));
export const seqLength = (d) => binOf(valueOf(d, 'Z', 5), 64) + 1;
export const arpLength = (d) => Math.min(16, binOf(valueOf(d, 'Z', 11), 64) + 1);

const one = (key, offset, group, label, more) => PARAMS.push({ key, offset, section: group === 'Matrix arp steps' ? 'arp' : 'steps', group, label, stored: true, ...more });
const bit = (o, b) => ({ options: named(OFF_ON), get: (d) => (d[o] >> b) & 1, set: (d, v) => { d[o] = (d[o] & ~(1 << b)) | (v << b); wake(d); } });
for (let t = 0; t < 3; t++) {
  const o = X.TAIL + 2 * t;
  one(`t${t}`, o, 'Tracks', `Track ${t + 1}`, { help: 'The control this track moves', ...picker(o, 'None', (d, v) => { put(d, o, v < 0 ? -1 : v << 2); putValue(d, 'C', 148 + t, v < 0 ? -1 : v << 2); wake(d); }) });
  one(`tr${t}`, o + 6, 'Tracks', `Track ${t + 1} start value`, { min: -100, max: 100, format: (v) => `${v}%`, get: (d) => Math.trunc(word(d, o + 6) / 327), set: (d, v) => { put(d, o + 6, v * 327 + Math.sign(v) * 30); wake(d); }, dynamic: (d) => ({ hidden: destAt(d, o) === NONE }), help: 'Where the control stood when the track was recorded' });
}
const NOTE = { min: -1, max: 127, format: (v) => (v < 0 ? '-' : noteName(v)) };
for (let s = 0; s < X.STEPS; s++) {
  const o = X.SEQ_AT + X.STEP * s; const L = `Step ${s + 1}`; const f = o + 24;
  one(`s${s}g`, f, 'Steps', `${L} on`, { ...bit(f, 0), set: (d, v) => { d[f] = (d[f] & ~1) | v; if (v && d[o] === 0xff) d[o] = 60; wake(d); } }); // the unit's own: a step switched on without a note plays C3
  one(`s${s}a`, f, 'Steps', `${L} accent`, bit(f, 1)); one(`s${s}l`, f, 'Steps', `${L} slide`, bit(f, 2));
  one(`s${s}r`, f, 'Steps', `${L} ratchet`, { options: [[0, 'Off'], [1, 'x2'], [2, 'x3'], [3, 'x4']], get: (d) => (d[f] >> 3) & 3, set: (d, v) => { d[f] = (d[f] & ~0x18) | (v << 3); wake(d); } });
  for (let n = 0; n < 6; n++) {
    one(`s${s}n${n}`, o + n, 'Steps', `${L} note ${n + 1}`, { ...NOTE, get: (d) => (d[o + n] & 0x80 ? -1 : d[o + n]), set: (d, v) => { d[o + n] = v < 0 ? 0xff : v; if (v >= 0) d[f] |= 1; wake(d); } });
    one(`s${s}v${n}`, o + 6 + n, 'Steps', `${L} velocity ${n + 1}`, { min: 0, max: 127, get: (d) => d[o + 6 + n] & 127, set: (d, v) => { d[o + 6 + n] = v; wake(d); } });
    one(`s${s}e${n}`, o + 12 + n, 'Steps', `${L} length ${n + 1}`, { min: 0, max: 255, set: (d, v) => { d[o + 12 + n] = v; wake(d); }, get: (d) => d[o + 12 + n] });
  }
  for (let t = 0; t < 3; t++) {
    const w = o + 18 + 2 * t;
    one(`s${s}t${t}`, w, 'Steps', `${L} track ${t + 1}`, { min: -101, max: 100, format: (v) => (v < -100 ? '-' : `${v}%`), get: (d) => ((d[o + 25] >> t) & 1 ? Math.trunc(word(d, w) / 327) : -101), set: (d, v) => { if (v < -100) { d[o + 25] &= ~(1 << t); put(d, w, 0); } else { d[o + 25] |= 1 << t; put(d, w, v * 327 + Math.sign(v) * 30); } wake(d); } });
  }
}
const ARP_NOTE = ['-', 'On', 'Lower', 'Upper'];
for (let s = 0; s < 16; s++) {
  const o = X.ARP + 4 * s; const f = X.SEQ_AT + X.STEP * s + 24; const L = `Step ${s + 1}`; const G = 'Matrix arp steps';
  one(`x${s}g`, f, G, `${L} on`, bit(f, 5)); one(`x${s}a`, f, G, `${L} accent`, bit(f, 6)); one(`x${s}l`, f, G, `${L} slide`, bit(f, 7));
  one(`x${s}o`, o + 2, G, `${L} octave`, { min: -1, max: 1, format: (v) => (v > 0 ? '+1' : String(v)), get: (d) => { const w = word(d, o + 2); return w & 0x1000 ? 1 : w & 0x2000 ? -1 : 0; }, set: (d, v) => { put(d, o + 2, (word(d, o + 2) & ~0x3000) | (v > 0 ? 0x1000 : v < 0 ? 0x2000 : 0)); wake(d); } });
  for (let n = 0; n < 6; n++) one(`x${s}n${n}`, o, G, `${L} held note ${n + 1}`, {
    options: named(ARP_NOTE), get: (d) => { if (!((d[o] >> n) & 1)) return 0; const a = (word(d, o + 2) >> (2 * n)) & 3; return a & 1 ? 3 : a ? 2 : 1; },
    set: (d, v) => { d[o] = (d[o] & ~(1 << n)) | ((v ? 1 : 0) << n); put(d, o + 2, (word(d, o + 2) & ~(3 << (2 * n))) | ((v === 3 ? 1 : v === 2 ? 2 : 0) << (2 * n))); wake(d); },
  });
}

// ------------------------------------------------------------------ what the preset carries without a control
const STATE_C = { 0: 'Volume', 1: 'Phones', 2: 'Fine Tune', 3: 'Aft Poly', 4: 'Aftertouch', 5: 'Velocity 1', 6: 'Velocity 2', 7: 'Ribbon', 8: 'Mod Wheel', 9: 'Pitch Wheel', 10: 'KeyFollow Vco1', 11: 'KeyFollow Vco2', 12: 'Steiner SlopeMode', 13: 'Exp Pedal 1', 14: 'Exp Pedal 2', 17: 'Morphee X', 18: 'Morphee Y', 19: 'Morphee Z', 23: 'Morph IsModulated', 24: 'Morph Timbrality', 28: 'MotionRec Length Msb', 29: 'MotionRec Length Lsb', 30: 'MotionRec Increment', 36: 'Glide Always', 39: 'Test Source' };
add('ctl', 'Motion recorder', 'Moves', [['C', 27]], { generator: false, help: 'The control the recording moves', ...picker(at('C', 27), 'None') });
const usedC = new Set(PARAMS.flatMap((p) => (p.ids || []).filter(([g]) => g === 'C').map(([, i]) => i)));
for (let n = 0; n < 176; n++) if (!usedC.has(n) && !(n >= 40 && n < 104)) hidden('C', n, STATE_C[n] ?? X.targetName(0x1000 + n));
const usedK = new Set(PARAMS.flatMap((p) => (p.ids || []).filter(([g]) => g === 'K').map(([, i]) => i)));
for (let n = 0; n < 48; n++) if (!usedK.has(n)) hidden('K', n, `Keyboard ${n}`);
for (const n of [12, 13, 14]) hidden('Z', n, `Sequencer ${n}`); // always zero
PARAMS.push({ key: 'category', offset: X.AT.category, section: 'kbd', group: 'Preset', label: 'Category', options: named(T.CATEGORIES), stored: true, generator: false, help: 'Stored with the preset' });
for (let i = 0; i < X.NAME + X.DESIGNER; i++) PARAMS.push({ key: `name${i}`, offset: i < X.NAME ? X.AT.name + i : X.AT.designer + i - X.NAME, section: 'kbd', group: 'Name', label: `Character ${i + 1}`, min: 0, max: 127, hidden: true, generator: false, stored: true });

// ------------------------------------------------------------------ pages
export const SECTIONS = [{ key: 'a', label: 'Sound A' }, { key: 'b', label: 'Sound B' }, { key: 'ma', label: 'Matrix A' }, { key: 'mb', label: 'Matrix B' }, { key: 'kbd', label: 'Keyboard' }, { key: 'ctl', label: 'Controllers' }, { key: 'fx', label: 'Effect types' }, { key: 'seq', label: 'Arp / Seq' }, { key: 'steps', label: 'Sequence' }, { key: 'arp', label: 'Matrix arp' }];
const SOUND = ['VCO 1', 'VCO 2', 'Between VCOs and filters', 'Mixer', 'Steiner filter', 'Ladder filter', 'Both filters', 'VCF Env', 'VCA Env', 'Mod Env', 'LFO 1', 'LFO 2', 'LFO 3', 'Voices', 'Effects', 'Without a control'];
const mods = ['A', 'B'].flatMap((g) => count(8, (q) => {
  const s = g.toLowerCase();
  return { group: `Mods ${g} ${4 * q + 1}-${4 * q + 4}`, wide: true, rows: [{ label: 'Destination', keys: count(4, (c) => `c${104 + 4 * q + c}m${s}`) }, ...ROWS.map((label, r) => ({ label, keys: count(4, (c) => `m${s}${r}_${4 * q + c}`) }))] };
}));
export const LAYOUT = [...SOUND.map((group) => ({ group })), ...mods, ...['Preset', 'Zones', 'Voices (upper)', 'Voices (lower)', 'Hold', 'Glide', 'Chord', 'Aftertouch and bend', 'Morph', 'Controllers'].map((group) => ({ group })), { group: 'Motion recorder', wide: true }, ...['Modulation effect', 'Delay', 'Reverb', 'EQ', 'Sequencer', 'Arpeggiator', 'Sequence'].map((group) => ({ group })), { group: 'Tracks' }, { group: 'Steps', wide: true }, { group: 'Matrix arp steps', wide: true }];

const byKey = (params) => new Map(params.map((p) => [p.key, p]));
function parseNote(text) {
  const t = String(text).trim();
  if (!t || t === '-' || t === '.') return -1;
  if (/^\d+$/.test(t)) return Math.min(127, Number(t));
  const m = /^([a-g])([#b]?)(-?\d)$/i.exec(t);
  if (!m) return null;
  const n = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 2);
  return n >= 0 && n < 128 ? n : null;
}
export const stepGrid = {
  wide: true,
  pattern: ({ data, params }) => {
    const by = byKey(params);
    const lane = (k, more) => ({ kind: 'bar', steps: count(X.STEPS, (s) => by.get(`s${s}${k}`)), end: () => seqLength(data), ...more });
    const flag = { group: 'notes', min: 0, max: 1, zero: 0, height: 24, names: ['-', '■'] };
    return {
      length: X.STEPS, end: seqLength(data),
      groups: [{ key: 'notes', label: 'Notes' }, { key: 'vel', label: 'Velocity', folded: true }, { key: 'len', label: 'Length (steps)', folded: true }, ...count(3, (t) => { const v = destAt(data, X.TAIL + 2 * t); return { key: `t${t}`, label: `Track ${t + 1}`, title: v === NONE ? 'None' : X.targetName(v), folded: v === NONE }; })],
      lanes: [
        lane('g', { ...flag, label: 'On' }), lane('a', { ...flag, label: 'Accent' }), lane('l', { ...flag, label: 'Slide' }), lane('r', { group: 'notes', label: 'Ratchet', min: 0, max: 3, zero: 0, height: 28, names: ['-', 'x2', 'x3', 'x4'] }),
        ...count(6, (n) => lane(`n${n}`, { group: 'notes', label: `Note ${n + 1}`, min: -1, max: 127, zero: -1, input: 'note', octave: -2, parse: parseNote, show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name or number; empty: none' })),
        ...count(6, (n) => lane(`v${n}`, { group: 'vel', label: `Velocity ${n + 1}`, min: 0, max: 127, zero: 0 })),
        ...count(6, (n) => lane(`e${n}`, { group: 'len', label: `Length ${n + 1}`, min: 0, max: 255, zero: 0 })),
        ...count(3, (t) => lane(`t${t}`, { group: `t${t}`, label: 'Value', min: -101, max: 100, zero: 0, show: (v) => (v < -100 ? '' : String(v)), parse: (x) => { const y = String(x).trim(); return !y || y === '-' ? -101 : Number.isFinite(Number(y)) ? Math.max(-100, Math.min(100, Math.round(Number(y)))) : null; }, hint: 'Percent; empty: not recorded on this step' })),
      ],
    };
  },
};
export const arpGrid = {
  wide: true, note: 'The notes are the held keys, 1 to 6. Lower / Upper: a half step below / above.',
  pattern: ({ data, params }) => {
    const by = byKey(params);
    const lane = (k, label, more) => ({ kind: 'bar', label, steps: count(16, (s) => by.get(`x${s}${k}`)), min: 0, max: 1, zero: 0, height: 28, names: ['-', '■'], end: () => arpLength(data), ...more });
    return { length: 16, end: arpLength(data), lanes: [lane('g', 'On'), lane('a', 'Accent'), lane('l', 'Slide'), ...count(6, (n) => lane(`n${n}`, `Held note ${n + 1}`, { max: 3, names: ARP_NOTE })), lane('o', 'Octave', { min: -1, max: 1, names: ['-1', '0', '+1'] })] };
  },
};

// ------------------------------------------------------------------ settings (Settings > Global)
const CH = [...count(16, (i) => [i, String(i + 1)]), [16, 'None']];
const DEST = ['None', 'USB', 'DIN', 'Both'];
const S = [
  [0x21, 'MIDI', 'Input Channel (upper)', [...CH, [17, 'All']], 0], [0x22, 'MIDI', 'Output Channel (upper)', CH, 0], [0x32, 'MIDI', 'Input Channel (lower)', [...CH, [17, 'All']], 1], [0x33, 'MIDI', 'Output Channel (lower)', CH, 1],
  [0x31, 'MIDI', 'Input Src', DEST, 3], [0x23, 'MIDI', 'Output Dest', DEST, 3], [0x24, 'MIDI', 'Local Control', OFF_ON, 1], [0x25, 'MIDI', 'Program Change', ['OFF', 'Receive', 'Send', 'Both'], 1],
  [0x28, 'MIDI', 'Arp/Seq MIDI Out', OFF_ON, 1], [0x3f, 'MIDI', 'Enable CC on Knobs', OFF_ON, 0, 'On: the knobs send and take CCs; over DIN the editor needs it for its live changes'],
  [0x44, 'MPE', 'MPE', ['OFF', 'Receive', 'Send', 'Both'], 0, 'The 6-voice PolyBrute has OFF and ON'], [0x46, 'MPE', 'MPE Bend Range', ['2', '12', '24', '36', '48', '60', '72', '96'], 4], [0x48, 'MPE', 'Channel Count', count(15, (i) => [i + 1, String(i + 1)]), 14],
  [0x2a, 'Sync', 'Source', ['Internal', 'USB', 'DIN', 'Clock', 'Auto'], 4], [0x2b, 'Sync', 'Clock Type', ['One Step', '2PPQ', '24PPQ', '48PPQ'], 3], [0x3a, 'Sync', 'Tempo Load', ['Always', 'If Paused', 'Off'], 0], [0x42, 'Sync', 'Clock Send', ['ON', 'OFF'], 0], [0x43, 'Sync', 'Transport Send', ['ON', 'OFF'], 0], [0x49, 'Sync', 'Transport Receive', ['ON', 'OFF'], 0],
  [0x2c, 'Keyboard and controllers', 'Velocity curve', ['Antilog', 'Lin', 'Log'], 1], [0x2d, 'Keyboard and controllers', 'Aftertouch curve', ['Antilog', 'Lin', 'Log'], 1],
  [0x39, 'Keyboard and controllers', 'Aftertouch Max Sens', ['Low', 'Default', 'High'], 1, null, 12], [0x38, 'Keyboard and controllers', 'Aft Sensitivity Start', ['Default', 'High', 'Low', 'Very Low'], 0, null, 6], [0x39, 'Keyboard and controllers', 'Aft Sensitivity End', ['Default', 'Very High', 'High', 'Low'], 1, null, 6], [0x3b, 'Keyboard and controllers', 'Aft Filter', ['None', 'Fast', 'Slow'], 0, null, 6],
  [0x3c, 'Keyboard and controllers', 'Ribbon Sensitivity', ['Default', 'Very High', 'High', 'Low'], 0], [0x3d, 'Keyboard and controllers', 'Morphee Sensitivity', ['Default', 'Very High', 'High', 'Low'], 0], [0x36, 'Keyboard and controllers', 'Morphee Disable', ['None', 'X Axis', 'All'], 0],
  [0x26, 'Pedals', 'Polarity Exp 1', ['Regular', 'Inverted'], 0], [0x27, 'Pedals', 'Polarity Exp 2', ['Regular', 'Inverted'], 0], [0x37, 'Pedals', 'Polarity Sustain', ['Regular', 'Inverted', 'Auto detect'], 2],
  [0x29, 'Panel', 'Knob Catch', ['Jump', 'Hook', 'Scaled'], 2], [0x2f, 'Panel', 'LED Brightness', ['Full', 'Dim', 'Very Dim'], 0], [0x2e, 'Panel', 'Sleep Time', ['1 min', '5 min', '15 min'], 2], [0x34, 'Panel', 'Metronome Level', ['1', '2', '3', '4'], 3], [0x35, 'Panel', 'Count-in', OFF_ON, 0],
];
export const SETTINGS = 0x4a;
const ZONE = { 0x21: 'upper', 0x22: 'upper', 0x32: 'lower', 0x33: 'lower' }; // the MIDI channels page's rows
export const SETTING_PARAMS = S.map(([i, group, label, kind, , help, model]) => {
  const options = typeof kind[0] === 'string' ? named(kind) : kind;
  const both6 = `${label} (${model === 12 ? 'PolyBrute 12' : '6 voices'})`;
  return {
    key: `s${i.toString(16)}${model ? `_${model}` : ''}`, offset: i, ...(ZONE[i] ? { section: ZONE[i] } : {}), group, label: model ? both6 : label, ...(help ? { help } : {}), options,
    dynamic: (d, ctx) => ({
      ...(model && ctx?.link?.model ? { hidden: ctx.link.model !== model, label } : {}),
      ...(options.some(([v]) => v === d[i]) ? {} : { options: [...options, [d[i], `Value ${d[i]}`]] }),
    }),
  };
});
export const SETTING_IDS = [...new Set(S.map((s) => s[0]))];
export const initSettings = () => { const d = new Uint8Array(SETTINGS); for (const s of S) d[s[0]] = s[4]; return d; };

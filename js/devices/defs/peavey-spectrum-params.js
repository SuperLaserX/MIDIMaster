// Peavey Spectrum Synth: the controls of a program. The unit has no page for them (its panel only selects programs), so the names are those
// of the parameter table in its manual; ranges by the manual and its program (docs/devices/peavey-spectrum.md).
import * as D from './peavey-spectrum-data.js';

const { plus } = D, list = (names, from = 0) => names.map((n, i) => [i + from, n]), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const NOTES = 'C/C#/D/D#/E/F/F#/G/G#/A/A#/B'.split('/'), key = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const byte = (key_, label, offset, more = {}) => ({ key: key_, label, offset, min: 0, max: 99, control: 'knob', ...more });
const both = (key_, label, offset, more = {}) => byte(key_, label, offset, { signed: true, min: -99, center: 0, format: plus, ...more });
const pick = (key_, label, offset, names, more = {}) => byte(key_, label, offset, { max: names.length - 1, options: list(names), control: 'list', ...more });
const note = (key_, label, offset, more = {}) => byte(key_, label, offset, { max: 127, options: many(128, (i) => [i, key(i)]), control: 'list', ...more });
const source = (key_, label, offset, more = {}) => pick(key_, label, offset, D.SOURCES, { keepNext: true, help: 'Breath and Expression need OS 1.10 or later.', ...more });
/** On or off: any value but 0 is on, and a value that is on stays as it is. */
const flip = (key_, label, offset, more = {}) => byte(key_, label, offset, { max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[offset] ? 1 : 0), set: (d, v) => { if (!!d[offset] !== !!v) d[offset] = v ? 1 : 0; }, ...more });
/** Two modulations: the sources share a byte. */
const pair = (id, o, at) => [source(`${id}Mod1`, 'Mod 1', o, { ...at, bits: 4, shift: 4 }), both(`${id}Sens1`, 'Sens 1', o + 1, at), source(`${id}Mod2`, 'Mod 2', o, { ...at, bits: 4, shift: 0 }), both(`${id}Sens2`, 'Sens 2', o + 2, at)];
const one = (id, label, o, at) => [source(`${id}Mod`, `${label} mod`, o, at), both(`${id}Sens`, `${label} sens`, o + 1, at)];
const RANGES = ['Off', ...many(12, (i) => `${i + 1} semitone${i ? 's' : ''}`), '2 octaves', '3 octaves', '4 octaves'];
export const ENV_IDS = ['fenv1', 'aenv1', 'aux1', 'aux2', 'fenv2', 'aenv2'];

function build() {
  const out = [], at = (section, group) => ({ section, group });
  const mix = at('osc', 'Program type');
  out.push(pick('type', 'Program type', D.TYPE, D.TYPES, { ...mix, relayout: true }), byte('pivot', 'Pivot', 170, { ...mix, max: 127, help: 'Cross switch and crossfade: the value of the source where the two pairs change over.' }), source('xfade', 'Source', 171, mix), byte('region', 'Region', 172, { ...mix, max: 127, help: 'Crossfade: how wide the change is.' }));
  D.OSC.forEach((o, i) => {
    const n = i + 1, id = `osc${n}`, a = at('osc', `Oscillator ${n}`), g = at('osc', `DCA ${n}`);
    out.push(byte(`${id}Wave`, 'Wave', o, { ...a, max: 123, options: list(D.WAVES), control: 'list' }), both(`${id}Coarse`, 'Coarse', o + 1, { ...a, min: -24, max: 24 }), both(`${id}Fine`, 'Fine', o + 2, a),
      byte(`${id}Range`, 'Mod range', o + 8, { ...a, max: 16, options: [...list(RANGES), [16, 'About 1/3 semitone (16)']], control: 'list', help: 'The most that Mod 1 and Mod 2 change the pitch.' }), ...pair(id, o + 9, a),
      byte(`${id}Start`, 'Start', o + 4, { ...a, max: 127, help: 'Where in the wave the sound begins.' }), ...one(`${id}Start`, 'Start', o + 5, a),
      flip(`${id}Steps`, 'Semitone steps', o + 7, { ...a, help: 'Not in the manual. The pitch moves in whole semitones: bend, modulation and glide become steps, and Fine has no effect.' }),
      byte(`${id}Level`, 'Level', o + 12, g), ...pair(`dca${n}`, o + 13, g));
    if (i % 2 === 0) out.push(flip(`sync${(i >> 1) + 1}`, 'Hard sync', D.SYNC[i >> 1], { ...a, help: `Oscillators ${n} and ${n + 1}.` }));
    if (i < 2) out.push(both(`${id}Feel`, 'Rndm Feel', o + 3, { ...a, help: 'In the maker\'s fader box template. OS 1.00 does not use it.' }));
  });
  for (const n of [1, 2]) {
    const o = D.FILTER[n - 1], id = `filter${n}`, a = at('filter', `Filter ${n}`), p = at('filter', `Output ${n}`), [pan, mods, sens] = D.PAN[n - 1]; void sens;
    out.push(byte(`${id}Cutoff`, 'Cutoff', o, a), byte(`${id}Res`, 'Res', o + 1, a), pick(`${id}Type`, 'Type', o + 9, D.FILTERS, a), both(`${id}Env`, 'Env sens', o + 10, a), ...pair(id, o + 2, a), source(`${id}Mod3`, 'Mod 3', o + 5, a), both(`${id}Sens3`, 'Sens 3', o + 6, a), ...one(`${id}Res`, 'Res', o + 7, a),
      byte(`volume${n}`, 'Volume', D.VOLUME[n - 1], p), both(`pan${n}`, 'Pan', pan, p), ...pair(`pan${n}`, mods, p));
  }
  D.ENVS.forEach(([group, o], i) => {
    const id = ENV_IDS[i], a = at('env', group), m = { ...a, max: 127 }, mod = at('envmod', `${group} modulation`);
    out.push(byte(`${id}Delay`, 'Delay', o + 1, m), byte(`${id}Attack`, 'Attack', o + 2, m), byte(`${id}Hold`, 'Hold', o + 3, m), byte(`${id}Decay`, 'Decay', o + 4, m), byte(`${id}Sustain`, 'Sustain', o + 5, m), byte(`${id}Release`, 'Release', o + 6, m), both(`${id}Vel`, 'Velocity level', o + 7, a));
    for (const [name, x] of D.ENV_MODS) out.push(...one(`${id}${name}`, name, o + x, mod));
  });
  for (const n of [1, 2]) {
    const o = D.LFO[n - 1], id = `lfo${n}`, a = at('lfo', `LFO ${n}`);
    out.push(pick(`${id}Shape`, 'Shape', o, D.SHAPES, a), byte(`${id}Rate`, 'Rate', o + 1, a), byte(`${id}Amount`, 'Amount', o + 2, a), byte(`${id}Fade`, 'Fade in', o + 3, a), byte(`${id}Delay`, 'Delay', o + 4, a), pick(`${id}Sync`, 'Sync', o + 5, ['On', 'Off'], { ...a, help: 'OS 1.00 does not use it.' }),
      both(`${id}AmtWheel`, 'Amount by wheel', o + 7, a), both(`${id}RateWheel`, 'Rate by wheel', o + 8, a), source(`${id}AmtMod`, 'Amount mod', o + 9, { ...a, bits: 4, shift: 4 }), both(`${id}AmtSens`, 'Amount sens', o + 10, a), source(`${id}RateMod`, 'Rate mod', o + 9, { ...a, bits: 4, shift: 0 }), both(`${id}RateSens`, 'Rate sens', o + 11, a));
  }
  const s = at('lfo', 'Sample and hold'); out.push(source('shIn1', 'Input 1', 160, s), source('shIn2', 'Input 2', 161, s), byte('shClock', 'Clock', 163, s), ...one('shClock', 'Clock', 164, s), byte('shLag', 'Lag time', 166, s), ...one('shLag', 'Lag', 167, s));
  for (const n of [1, 2]) { const o = D.SCALER[n - 1], a = at('lfo', `Key scaler ${n}`), slope = { ...a, min: -127, max: 127 }; out.push(note(`scaler${n}Key`, 'Break point', o, a), both(`scaler${n}Low`, 'Low slope', o + 1, slope), both(`scaler${n}High`, 'High slope', o + 2, slope)); }
  const v = at('play', 'Playing'), p = at('play', 'Portamento');
  out.push(byte('bend', 'Bend range', 178, { ...v, max: 24, format: (x) => `±${x}`, parse: (t) => { const x = parseInt(String(t).replace(/[^0-9]/g, ''), 10); return Number.isFinite(x) ? Math.min(24, x) : null; }, help: 'In semitones.' }), flip('solo', 'Solo', 177, { ...v, help: 'One note at a time.' }),
    byte('legato', 'Legato', D.LEGATO, { ...v, max: 255, options: [[0, 'As on the panel'], [1, 'Off'], [2, 'On'], [129, 'Off (129)'], [130, 'On (130)']], control: 'list', help: 'OS 1.10 or later. OS 1.00 does not use it.' }),
    flip('porta', 'Portamento', 173, p), byte('portaTime', 'Time', 174, p), ...one('portaTime', 'Time', 175, p));
  return out;
}
export const PARAMS = build();
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters, output' }, { key: 'env', label: 'Envelopes' }, { key: 'envmod', label: 'Envelope modulation' }, { key: 'lfo', label: 'LFOs, S&H, scalers' }, { key: 'play', label: 'Playing' }];
const graph = (id) => ({ envelope: { keys: { delay: `${id}Delay`, attack: `${id}Attack`, hold: `${id}Hold`, decay: `${id}Decay`, sustain: `${id}Sustain`, release: `${id}Release` } } });
export const GROUPS = { ...Object.fromEntries(D.ENVS.map(([g], i) => [g, graph(ENV_IDS[i])])), 'Program type': { note: 'Oscillators 1 and 2 go through filter 1, oscillators 3 and 4 through filter 2.' } };
export const LAYOUT = [...new Set(PARAMS.map((p) => p.group))].map((group) => ({ group }));

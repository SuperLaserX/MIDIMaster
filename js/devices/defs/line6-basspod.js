// Line 6 Bass POD (OS 1.0): the editor from its own OS; see docs/devices/line6-pod.md.
import { makePod, tools, clampTo, range } from './line6-pod-common.js';

export const SIZE = 80, F = { gate: 0, bright: 1, button: 2, amp: 3, drive: 4, drive2: 5, bass: 6, mid: 7, treble: 8, volume: 10, comp: 11, midHz: 12, eqGain: 13, eqWidth: 14, eqHz: 15, gateThr: 16, gateDecay: 17, wah: 18, ratio: 25, thr: 26, release: 27, attack: 28, spare: 29, cab: 31, air: 32, fx: 49, tweak: 50, cross: 51, fxOn: 52, at: 53, name: 64 };
export const AMPS = ['Tube Preamp', 'Session', 'California', 'Jazz Tone', 'Adam and Eve', 'Eighties', 'Stadium', 'Amp 360', 'Rock Classic', 'Brit Major', 'Brit Super', 'Silver Panel', 'Brit Class A 100', 'Motor City', 'Flip Top', 'Sub Dub'], MID_HZ = [1, 4, 6, 7, 8, 15], PLAIN = [1, 3, 5, 9, 15];
/** Named after the amp that each one belongs to in the programs that the unit makes for a new amp. */
export const CABS = ['Eighties', 'Motor City', 'Flip Top', 'Brit Super', 'Silver Panel', 'California', 'Jazz Tone', 'Brit Class A 100', 'Session', 'Adam and Eve', 'Tube Preamp, Sub Dub', 'Rock Classic', 'Brit Major', 'No amp uses it', 'Stadium', 'Amp 360'];
/** The names on the panel where it is certain which effect they belong to; else what the effect does. */
export const EFFECTS = ['Orange Phase', 'Gray Flanger', 'Tron 1 (envelope filter)', 'Tron 2 (envelope filter)', 'Bass Synth', 'S/H + Driver', 'Sample and hold', 'S/H + Flanger', 'Chorus 1', 'Chorus 2', 'Bypass', 'Octaver', 'Danish Driver', 'Distortion 1', 'Large Pie', 'Distortion 2'];
/** The threshold that the unit sets with Compress. */
export const THRESHOLD = [127, 126, 124, 122, 120, 118, 116, 114, 112, 111, 110, 109, 108, 107, 106, 105, 103, 102, 101, 100, 99, 98, 97, 96, 95, 94, 92, 90, 88, 86, 84, 82, 80, 79, 78, 77, 76, 75, 74, 73, 71, 70, 68, 67, 65, 64, 62, 61, 59, 58, 56, 54, 52, 50, 48, 46, 44, 43, 41, 39, 37, 36, 34, 30];
const G = { amp: 'Amp', cab: 'Cabinet', eq: 'Parametric equalizer', comp: 'Compressor', gate: 'Noise gate', fx: 'Effect', wah: 'Wah', vol: 'Volume pedal' }, { half, full, onoff, threshold, pedals } = tools;
// the settings of each effect: [place after F.at, label, controller, top value, start value, help]
const SPEED = 'How fast it moves', LEVEL = 'Level of this part', SETTINGS = {
  0: [[0, 'Speed', 35, 63, 20, SPEED]],
  1: [[2, 'Depth', 36, 63, 30, 'How far it moves'], [0, 'Speed', 37, 63, 10, SPEED], [1, 'Feedback', 38, 63, 25, 'How sharp the flanger sounds']],
  2: [[0, 'Sensitivity', 40, 63, 32, 'How far the level opens the filter']], 3: [[0, 'Sensitivity', 39, 63, 32, 'How far the level opens the filter']],
  4: [[1, 'Level 1', 48, 63, 30, LEVEL], [2, 'Level 2', 49, 63, 40, LEVEL], [3, 'Level 3', 50, 63, 30, LEVEL], [0, 'Filter', 52, 63, 40, 'How bright the synth sounds']],
  5: [[0, 'Speed', 41, 63, 32, SPEED], [1, 'Drive', 55, 127, 60, 'Distortion']], 6: [[0, 'Speed', 41, 63, 32, SPEED]],
  7: [[3, 'Flanger depth', 36, 63, 30, 'How far it moves'], [1, 'Flanger speed', 37, 63, 10, SPEED], [2, 'Flanger feedback', 38, 63, 25, 'How sharp the flanger sounds'], [0, 'Speed', 41, 63, 32, 'How fast the sample and hold moves']],
  8: [[1, 'Speed', 32, 63, 20, SPEED], [2, 'Intensity', 33, 63, 30, 'How strong the chorus is'], [0, 'Depth', 34, 63, 30, 'How far it moves']], 9: [[0, 'Speed', 30, 63, 24, SPEED], [1, 'Depth', 31, 63, 20, 'How far it moves']],
  11: [[0, 'Mix', 29, 63, 32, 'From the bass alone to the effect alone']], 12: [[0, 'Drive', 55, 127, 60, 'Distortion']], 13: [[0, 'Drive', 56, 127, 60, 'Distortion']], 14: [[0, 'Drive', 58, 127, 70, 'Distortion'], [1, 'Tone', 59, 63, 32, 'How bright it is']], 15: [[0, 'Drive', 57, 127, 50, 'Distortion']],
};
/** The bright part of the treble control comes with the amp: the unit sets it itself when the amp changes. */
const setAmp = (d, v) => { d[F.amp] = v; d[F.bright] = +!PLAIN.includes(v); };
function start(d, v) { d[F.fx] = v; d.fill(0, F.at, F.name); for (const [o, , , , s] of SETTINGS[v] || []) d[F.at + o] = s; d[F.fxOn] = 1; }
const params = [
  { key: 'amp', label: 'Amp model', group: G.amp, section: 'amp', get: (d) => d[F.amp], set: setAmp, options: AMPS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The other settings stay as they are. On the unit, the knob also loads the settings of the model' },
  { ...half('drive', 'Drive', F.drive, 13, G.amp, 'amp', 'Distortion of the amp'), set: (d, v) => { d[F.drive] = v; d[F.drive2] = v; } }, half('bass', 'Bass', F.bass, 14, G.amp, 'amp', 'Tone control'), half('mid', 'Middle', F.mid, 15, G.amp, 'amp', 'Tone control'), half('midHz', 'Mid frequency', F.midHz, 28, G.amp, 'amp', 'Only some amps have it', { dynamic: (d) => ({ hidden: !MID_HZ.includes(d[F.amp]) }) }), half('treble', 'Treble', F.treble, 16, G.amp, 'amp', 'Tone control'), half('volume', 'Channel volume', F.volume, 17, G.amp, 'amp', 'Level of the program'),
  onoff('button', 'Panel button', F.button, 64, G.amp, 'amp', 'A button of the unit whose state is stored with the program (controller 64). The OS does not name it'),
  { key: 'cab', label: 'Cabinet', group: G.cab, section: 'amp', offset: F.cab, options: CABS.map((t, i) => [i, t]), control: 'list', cc: (v) => [[71, v]], help: 'The speaker. Each has the name of the amp it belongs to' }, half('air', 'Room', F.air, 72, G.cab, 'amp', 'A.I.R.: how much of the room around the microphone is heard'),
  half('eqGain', 'Gain', F.eqGain, 25, G.eq, 'dynamics', 'Up to 18 dB more or less. The middle is 0 dB', { format: (v) => (v > 32 ? `+${v - 32}` : String(v - 32)), parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? clampTo(v + 32, 0, 63) : null; } }), half('eqHz', 'Frequency', F.eqHz, 27, G.eq, 'dynamics', 'The middle of the band'), half('eqWidth', 'Width', F.eqWidth, 26, G.eq, 'dynamics', 'How wide the band is'),
  { ...half('comp', 'Compress', F.comp, 18, G.comp, 'dynamics', 'The Compress knob. It also sets the threshold'), set: (d, v) => { d[F.comp] = v; d[F.thr] = THRESHOLD[v]; } }, { ...full('ratio', 'Ratio', F.ratio, 42, G.comp, 'dynamics', 'How much it holds loud notes back'), max: 124 }, full('attack', 'Attack', F.attack, 51, G.comp, 'dynamics', 'Higher is faster'), full('release', 'Release', F.release, 63, G.comp, 'dynamics', 'Higher is faster'),
  onoff('gate', 'Gate', F.gate, 22, G.gate, 'dynamics', 'Closes when you do not play'), threshold(F.gateThr, G.gate, 'dynamics'), half('gateDecay', 'Decay', F.gateDecay, 24, G.gate, 'dynamics', 'How fast the gate closes'),
  { key: 'fx', label: 'Effect', group: G.fx, section: 'effects', get: (d) => d[F.fx], set: (d, v) => { if (d[F.fx] !== v) start(d, v); }, options: EFFECTS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'A new effect starts with settings of the editor' }, onoff('fxOn', 'On', F.fxOn, 60, G.fx, 'effects', 'Switches the effect', { dynamic: (d) => ({ hidden: d[F.fx] === 10 }) }),
  half('tweak', 'Effect tweak', F.tweak, 1, G.fx, 'effects', 'The knob of the same name', { macro: true }), half('cross', 'Crossover', F.cross, 21, G.fx, 'effects', 'The effect works above this frequency only, so the low notes stay clean. 0 is off'),
  ...Object.entries(SETTINGS).flatMap(([fx, list]) => list.map(([o, label, cc, top, , help]) => ({ ...(top > 63 ? full : half)(`f${fx}_${o}`, label, F.at + o, cc, G.fx, 'effects', help), dynamic: (d) => ({ hidden: d[F.fx] !== Number(fx) }) }))),
  ...pedals(F.wah, G, 'pedals'),
];
function clean(d) {
  for (const o of [F.gate, F.bright, F.button, F.fxOn]) d[o] = d[o] ? 1 : 0; d[F.amp] &= 15; if (d[F.cab] > 15) d[F.cab] = 10; if (d[F.fx] > 15) d[F.fx] = 10; if (d[F.gateThr] > 96) d[F.gateThr] = 96; if (d[F.ratio] > 124) d[F.ratio] = 124;
  for (const o of [F.drive, F.drive2, F.bass, F.mid, F.treble, F.volume, F.comp, F.midHz, F.eqGain, F.eqWidth, F.eqHz, F.gateDecay, F.air, F.tweak, F.cross]) if (d[o] > 63) d[o] = 63;
  for (const [o, , , top] of SETTINGS[d[F.fx]] || []) if (d[F.at + o] > top) d[F.at + o] = top; return d;
}
function init() {
  const d = new Uint8Array(SIZE); d.set([0, 0, 1, 28, 28, 32, 32, 32, 32, 40, 0, 32, 32, 32, 32, 70, 20], F.bright); d.set([0, 0, 127, 0, 127, 0, 1, 30, 127, 57, 83, 38], F.wah); d[F.cab] = 8; d[F.air] = 20; start(d, 10); return d;
}

// ------------------------------------------------------------------ translator
// The amp becomes effects.distortion, the tone controls effects.eq, the compressor its own, and a phaser, flanger or chorus effects.modulation.
const GAIN = [10, 10, 30, 10, 15, 15, 40, 35, 25, 45, 50, 25, 35, 30, 20, 55], TONES = [['bass', 'Bass', 80], ['mid', 'Middle', 600], ['treble', 'Treble', 3000]];
const MOD = { 0: ['PHASER', 0], 1: ['FLANGER', 0, 2], 7: ['FLANGER', 1, 3], 8: ['CHORUS', 1, 0], 9: ['CHORUS', 0, 1] };
function toCommon(d) {
  const e = { distortion: { type: AMPS[d[F.amp]], drive: d[F.drive] / 63, level: d[F.volume] / 63 }, eq: { type: 'Tone', bands: TONES.map(([o, name, hz]) => ({ hz, name, gain: Math.round((d[F[o]] - 32) * 12 / 32) })), level: 1 } }, m = d[F.fxOn] ? MOD[d[F.fx]] : null;
  if (m) { e.modulation = { type: m[0], rate: d[F.at + m[1]] / 63, depth: m[2] === undefined ? 0.6 : d[F.at + m[2]] / 63, level: 1 }; if (m[0] === 'CHORUS') e.chorus = { ...e.modulation }; } if (d[F.comp]) e.compressor = { type: 'Compressor', sustain: d[F.comp] / 63, level: 1 }; return e;
}
function fromCommon(fx, d, r, done) {
  const on = (e) => e && (e.level ?? 1) > 0, u = (v, or) => clampTo(63 * (Number.isFinite(v) ? v : or), 0, 63);
  if (on(fx.distortion)) { const e = fx.distortion, same = AMPS.findIndex((t) => t.toLowerCase() === String(e.type || '').toLowerCase()), want = u(e.drive, 0.4); setAmp(d, same >= 0 ? same : range(16).reduce((a, b) => (Math.abs(GAIN[b] - want) < Math.abs(GAIN[a] - want) ? b : a))); d[F.drive] = want; d[F.drive2] = want; r.approximated.push('Distortion: the nearest amp and its drive'); done('distortion'); }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) { for (const [o, , hz] of TONES) d[F[o]] = clampTo(32 + 32 / 12 * src.reduce((a, b) => (Math.abs(Math.log(b.hz / hz)) < Math.abs(Math.log(a.hz / hz)) ? b : a)).gain, 0, 63); r.approximated.push('Equalizer: tone controls from the nearest bands'); done('eq'); }
  const m = on(fx.modulation) ? fx.modulation : on(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null, pick = !m ? -1 : /PHAS/i.test(m.type) ? 0 : /FLANG/i.test(m.type) ? 1 : /CHOR|ENSEM/i.test(m.type) ? 9 : -1;
  if (pick >= 0) { start(d, pick); const p = MOD[pick]; d[F.at + p[1]] = u(m.rate, 0.3); if (p[2] !== undefined) d[F.at + p[2]] = u(m.depth, 0.4); r.approximated.push(`Modulation: ${EFFECTS[pick]}`); done('modulation', 'chorus'); }
  if (on(fx.compressor)) { const v = u(fx.compressor.sustain, 0.5); d[F.comp] = v; d[F.thr] = THRESHOLD[v]; r.approximated.push('Compressor: one setting'); done('compressor'); }
}
export const M = makePod({
  id: 'line6-basspod', unit: 'Bass POD', type: 2, ver: 1, size: SIZE, family: 'line6-basspod', identity: [2, 0, 0, 0, 0x30, 0x31, 0x30, 0x30], params, init, clean, toCommon, fromCommon,
  sections: [{ key: 'amp', label: 'Amp' }, { key: 'dynamics', label: 'EQ and dynamics' }, { key: 'effects', label: 'Effects' }, { key: 'pedals', label: 'Pedals' }],
  layout: [{ group: G.amp, wide: true }, { group: G.cab }, { group: G.eq }, { group: G.comp, wide: true }, { group: G.gate }, { group: G.fx, wide: true }, { group: G.wah }, { group: G.vol }], groupInfo: {},
  note: 'Changes play at once and are not stored. Store keeps them. The cabinets and some effects have names of the editor, because the OS has none.',
  demo: (n, d) => { setAmp(d, n % 16); d[F.cab] = n % 16; d[F.drive] = d[F.drive2] = 10 + (n * 11) % 50; d[F.bass] = 20 + (n * 7) % 30; d[F.treble] = 20 + (n * 5) % 30; start(d, (n * 5) % 16); },
  channelAt: 'The MIDI button',
  coverage: 'Edits every setting of a program: amp, tone, cabinet, parametric equalizer, compressor, gate, effect, crossover, wah and volume pedal. A change plays at once. Reads, stores and loads the 36 programs, and follows changes on the panel. OS 1.0. The names of the cabinets and of six effects are not in the OS: they are the editor\'s. Checked with the unit\'s own OS in an emulator, not on hardware.',
  notes: ['Controllers 1, 12 and 19 (Effect tweak, amp model, effect) change several settings at once, as the knobs do. The editor sends the amp and the effect with the whole program.', 'Controller 69 changes a stored value (byte 29) that the OS never uses.', 'Controllers 29 to 41, 48 to 50, 52 and 55 to 59 work only for the effect that has them.'],
});
export default M.def;

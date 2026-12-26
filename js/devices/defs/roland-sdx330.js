// Roland SDX-330 Dimensional Expander (OS 1.01): the definition. How it works: roland-330-common.js and
// docs/devices/roland-srv330.md.
import * as data from './roland-sdx330-data.js';
import { make330 } from './roland-330-common.js';

const up = (n) => Array.from({ length: n }, (_, i) => i + 1);
const NAMES = { 'Stereo 3D Cho': 'Stereo 3D Chorus', '16 Phase Cho': '16 Phase Chorus', 'Ambience Cho': 'Ambience Chorus' };
const BAND = ['Rate', 'Depth', 'Pre-delay', 'Waveform', 'L-R phase', 'Level'];

const common = {
  algorithm(fx) {
    const c = [fx.chorus, fx.flanger, fx.modulation, fx.rotary, fx.phaser].find((x) => x && (x.level ?? 1) > 0); if (!c) return null; const t = String(c.type || '');
    return c === fx.rotary || /rotary|leslie/i.test(t) ? 14 : c === fx.flanger || /flang/i.test(t) ? 13 : 0;
  },
  read(d, { val, has }) {
    const fx = {}, u = (v, m) => Math.min(1, Math.abs(v) / m), alg = d[17];
    if (alg === 14) { fx.rotary = { type: 'Rotary speaker', hz: val(d, val(d, 118) ? 119 : 121) / 100, fast: val(d, 118), depth: u(val(d, 128), 100), level: 1 }; if (val(d, 132)) fx.overdrive = { type: 'Overdrive', drive: u(val(d, 134), 100), level: u(val(d, 135), 100) }; return fx; }
    const r = [0, 4, 2, 6].find((i) => has(d, i)), w = [8, 11, 9, 13, 14, 7].find((i) => has(d, i)), p = [22, 25, 23, 27].find((i) => has(d, i));
    if (r === undefined && w === undefined) return fx;
    const x = { type: data.ALGORITHMS[alg]?.[1] || 'Chorus', level: 1 }; if (r !== undefined) { x.hz = val(d, r) / 100; x.rate = u(val(d, r), 1000); } if (w !== undefined) x.depth = u(val(d, w), 100); if (p !== undefined) x.delayMs = val(d, p) / 10;
    if (alg === 13) { x.feedback = val(d, 37) / 100; fx.flanger = x; } else fx.chorus = x; return fx;
  },
  write(d, fx, r, used, { put, has, clamp }) {
    const key = ['chorus', 'flanger', 'modulation', 'rotary', 'phaser'].find((k) => fx[k] && (fx[k].level ?? 1) > 0), c = fx[key]; if (!c) return; used.add(key);
    if (d[17] === 14) { if (Number.isFinite(c.fast)) put(d, 118, c.fast ? 1 : 0); if (Number.isFinite(c.depth)) { put(d, 128, clamp(c.depth * 100, 0, 100)); put(d, 129, clamp(c.depth * 100, 0, 100)); } const o = fx.overdrive; if (o && (o.level ?? 1) > 0) { used.add('overdrive'); put(d, 132, 1); if (Number.isFinite(o.drive)) put(d, 134, clamp(o.drive * 100, 1, 100)); } r.approximated.push('Rotary: speed and depth'); return; }
    const hz = Number.isFinite(c.hz) ? c.hz : Number.isFinite(c.rate) ? c.rate * 10 : null; if (hz !== null) put(d, 0, clamp(hz * 100, 1, 4000)); if (Number.isFinite(c.depth)) put(d, 8, clamp(c.depth * 100, 0, 100));
    if (has(d, 22) && Number.isFinite(c.delayMs)) put(d, 22, clamp(c.delayMs * 10, 0, 2000)); if (has(d, 37) && Number.isFinite(c.feedback)) put(d, 37, clamp(c.feedback * 100, -100, 100));
    r.approximated.push(`${key[0].toUpperCase()}${key.slice(1)}: rate, depth${has(d, 37) ? ' and resonance' : ' and pre-delay'}`);
  },
};

const made = make330({
  id: 'roland-sdx330', model: 'SDX-330', code: 0x66, data, programs: 200, slots: 84, gap: 15, direct: true, slow: { 93: 800 },
  algorithmText: ([n, name]) => `${n} ${NAMES[name] || name}`,
  control: { first: 160, each: 5, count: 5, trg: 163, prm: 188, bypass: 189, level: 138, eq: 151 },
  sections: [{ key: 'main', label: 'Chorus' }, { key: 'bands', label: 'Bands' }, { key: 'voices', label: 'Voices' }, { key: 'rotary', label: 'Rotary' }, { key: 'eq', label: 'EQ' }, { key: 'control', label: 'Control' }],
  cards: [
    ['main', 'Mode', '89-93', { labels: ['Ensemble mode', 'Microphone', 'Space mode', 'Output mode', 'Mode'] }], ['main', 'Chorus', '0,8,7,22,36-37,136,68', { labels: ['Rate', 'Depth', 'Intensity', 'Pre-delay', 'Manual', 'Resonance', 'Diffusion', 'Cross mix'] }],
    ['main', 'LFO', '38-39,45-46', { labels: ['Waveform', 'Waveform', 'Waveform', 'Phase'] }], ['main', 'Panner', '1,88,137', { labels: ['Speed', 'Direction', 'Start position'] }], ['main', 'Position', '82-87', { labels: ['Pan L', 'Pan R', 'Azimuth L', 'Azimuth R', 'Elevation L', 'Elevation R'] }],
    ['main', 'Chorus filter', '142-144', { labels: ['Type', 'Cutoff', 'Level'] }], ['main', 'Ambience', '145-150', { labels: ['Decay', 'Damping', 'Density', 'Filter', 'Cutoff', 'Level'], info: { envelope: false } }], ['main', 'Output', '138-141', { labels: ['Effect level', 'Total level', 'Direct sound', 'Input'] }],
    ['bands', 'Crossover', '94-99', { labels: ['Low / high', 'Low / mid', 'Mid / high', 'Low / low-mid', 'Low-mid / high-mid', 'High-mid / high'] }],
    ['bands', 'Low band', '2,9,23,40,63,69', { labels: BAND }], ['bands', 'Low-mid band', '3,10,24,41,64,70', { labels: BAND }], ['bands', 'Mid band', '4,11,25,42,65,71', { labels: BAND }], ['bands', 'High-mid band', '5,12,26,43,66,72', { labels: BAND }], ['bands', 'High band', '6,13,27,44,67,73', { labels: BAND }],
    ...up(8).map((n) => ['voices', `Voice ${n}`, `${13 + n},${27 + n},${46 + n},${54 + n},${73 + n}`, { labels: ['Depth', 'Pre-delay', 'Phase', 'L-R polarity', 'Level'] }]),
    ...up(6).map((n) => ['voices', `Pitch ${n < 4 ? 'L' : 'R'}${(n - 1) % 3 + 1}`, `${99 + n},${105 + n},${111 + n}`, { labels: ['Pitch', 'Level', 'Pan'] }]),
    ['rotary', 'Speed', '118,127', { labels: ['Speed', 'Rotor : horn'] }], ['rotary', 'Horn', '119,121,123,125,128,130', { labels: ['Fast speed', 'Slow speed', 'Rise time', 'Fall time', 'Depth', 'Tremolo'] }], ['rotary', 'Rotor', '120,122,124,126,129,131', { labels: ['Fast speed', 'Slow speed', 'Rise time', 'Fall time', 'Depth', 'Tremolo'] }], ['rotary', 'Overdrive', '132-135', { labels: ['On', 'Gain', 'Drive', 'Level'] }],
    ['eq', 'EQ', '151-159', { labels: ['Low frequency', 'Low gain', 'Low Q', 'Mid frequency', 'Mid gain', 'Mid Q', 'High frequency', 'High gain', 'High Q'], wide: true }],
  ],
  eqs: [['EQ', 151]],
  starts: [['Stereo Chorus', 0, { 0: 55, 8: 45, 22: 60 }], ['Wide 3D Chorus', 1, { 0: 40, 8: 50, 22: 80, 84: -15, 85: 15 }], ['Slow Circle', 2, { 1: 3 }], ['Space', 3, { 91: 3 }], ['Split Chorus', 4, { 2: 30, 9: 15, 6: 70, 13: 45 }], ['Three Bands', 5, { 2: 25, 4: 50, 6: 80 }], ['Four Bands', 6, { 2: 20, 3: 40, 5: 60, 6: 90 }],
    ['Eight Voices', 7, Object.fromEntries(up(8).flatMap((n) => [[13 + n, 35], [27 + n, 20 * n], [46 + n, 45 * (n - 1)], [73 + n, 70]]))], ['Detune', 9, { 100: -9, 101: 0, 102: 7, 103: 9, 104: 0, 105: -7, 106: 80, 107: 60, 108: 70, 109: 80, 110: 60, 111: 70 }], ['Ensemble', 10, {}], ['Flanger', 13, { 0: 18, 8: 70, 36: 35, 37: 60 }],
    ['Rotary', 14, { 118: 0, 121: 80, 122: 70, 119: 680, 120: 620, 124: 40, 126: 60, 128: 60, 129: 50 }], ['Chorus in a Room', 15, { 0: 50, 8: 40, 145: 10, 150: 60 }]],
  common,
  coverage: 'Edits every setting of the 200 user programs (all 16 algorithms), the system settings and the program change map. Selects the 100 presets. Checked with its own OS in an emulator, not on hardware.',
});
export default made.def;
export const _test = made._test;

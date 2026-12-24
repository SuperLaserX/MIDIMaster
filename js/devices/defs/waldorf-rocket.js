// Waldorf Rocket, OS 1.01 (STM32L1), from its update and the controller list of its manual, checked against the OS run in an
// emulator (tools/waldorf/rk_emu.py). See docs/devices/waldorf-rocket.md.
//
// The Rocket has no memory and no sound dumps: a sound is the state of its panel, 21 values, each a controller. SysEx F0 3E 17
// <7F or 00> <function> ... F7, on DIN and USB alike:
//   50          the unit answers with its 21 controllers, in the order of SENT, on its transmit channel
//   24 00 cc    receive channel   24 01 cc transmit channel   24 02 n controller numbers (0 standard, 1 alternative); kept at once
//   70, 75, 77  OS update, never sent
// Nothing reads the receive channel back; the unit's MIDI Channel button sets both channels to the same one.

import { named } from '../../core/model/memmap.js';
import { toCommon, fromCommon } from './waldorf-rocket-translate.js';

export const SIZE = 21;
const NAME = 'Rocket';
const HDR = [0xf0, 0x3e, 0x17, 0x7f];
/** The two controller sets of the OS (08008A78), by the place of the value. */
export const MAPS = [
  [70, 79, 31, 74, 71, 73, 83, 76, 77, 78, 18, 75, 103, 72, 5, 12, 13, 14, 80, 28, 29],
  [33, 29, 31, 69, 70, 73, 72, 16, 50, 15, 18, 102, 103, 106, 5, 12, 13, 14, 80, 28, 29],
];
/** The order in which the unit sends its values. */
export const SENT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17, 15, 16, 18, 19, 20];
const DETUNE = 20;
const VIBRATO = 18;
const VIBRATO_START = 91; // what the unit works with after power-on, while it reports 0

// ------------------------------------------------------------------ what the values mean (tables of the OS)
// Control steps: 2500 a second. Decay: taken from 2^24 at each step; glide: 1/16384 of the way at each step; the LFO turns at 2^32
const LFO = [90015, 94329, 98849, 103586, 108550, 113752, 119203, 124916, 130902, 137175, 143748, 150637, 157856, 165420, 173347,
  181654, 190360, 199482, 209041, 219059, 229556, 240557, 252085, 264165, 276824, 290090, 303991, 318559, 333825, 349822, 366586,
  384153, 402562, 421853, 442069, 463254, 485453, 508717, 533095, 558642, 585412, 613466, 642864, 673671, 705954, 739784, 775235,
  812385, 851316, 892112, 934863, 979663, 1026609, 1075805, 1127359, 1181384, 1237997, 1297323, 1359492, 1424641, 1492911, 1564453,
  1639423, 1717986, 1826275, 1941389, 2063759, 2193842, 2332125, 2479124, 2635388, 2801503, 2978087, 3165803, 3365350, 3577475, 3802972,
  4042681, 4297500, 4568381, 4856336, 5162441, 5487841, 5833752, 6201466, 6592358, 7007888, 7449611, 7919176, 8418339, 8948965, 9513037,
  10112665, 10750088, 11427689, 12148001, 12913716, 13727696, 14592982, 15512810, 16490616, 17530055, 18635012, 19809618, 21058261,
  22385609, 23796622, 25296575, 26891073, 28586075, 30387918, 32303334, 34339483, 36503975, 38804900, 41250857, 43850988, 46615011,
  49553256, 52676705, 55997032, 59526646, 63278740, 67267336, 71507342, 76014605, 80805970, 85899345];
const DECAY = [6710886, 5938640, 5255260, 4650519, 4115367, 3641797, 3222723, 2851872, 2523697, 2233287, 1976294, 1748875, 1547626,
  1369535, 1211938, 1072476, 949062, 839850, 743206, 657682, 582000, 515027, 455761, 403315, 356904, 315834, 279490, 247328, 218867,
  193681, 171393, 151671, 134217, 126299, 118847, 111836, 105238, 99029, 93186, 87688, 82515, 77647, 73066, 68755, 64699, 60881, 57290,
  53910, 50729, 47736, 44920, 42270, 39776, 37429, 35221, 33143, 31187, 29347, 27616, 25987, 24453, 23011, 21653, 20376, 19173, 18555,
  17956, 17376, 16815, 16273, 15747, 15239, 14747, 14271, 13811, 13365, 12934, 12516, 12112, 11721, 11343, 10977, 10623, 10280, 9948,
  9627, 9316, 9015, 8724, 8443, 8170, 7907, 7651, 7404, 7165, 6934, 6710, 6422, 6146, 5882, 5629, 5387, 5155, 4933, 4721, 4518, 4324,
  4138, 3960, 3790, 3627, 3471, 3322, 3179, 3042, 2911, 2786, 2666, 2552, 2442, 2337, 2236, 1710, 1308, 1000, 765, 585, 447];
const GLIDE = [3003, 2956, 2911, 2865, 2820, 2775, 2731, 2687, 2644, 2600, 2557, 2515, 2473, 2431, 2389, 2348, 2307, 2267, 2227, 2187,
  2148, 2109, 2070, 2032, 1994, 1956, 1919, 1882, 1846, 1810, 1774, 1738, 1703, 1669, 1634, 1600, 1567, 1533, 1500, 1468, 1436, 1404,
  1372, 1341, 1310, 1280, 1250, 1220, 1191, 1162, 1133, 1105, 1077, 1049, 1022, 995, 969, 943, 917, 892, 866, 842, 817, 793, 770, 747,
  724, 701, 679, 657, 635, 614, 594, 573, 553, 533, 514, 495, 476, 458, 440, 423, 405, 389, 372, 356, 340, 325, 310, 295, 281, 267, 253,
  240, 227, 214, 202, 190, 179, 168, 157, 146, 136, 127, 117, 108, 100, 91, 83, 76, 69, 62, 55, 49, 43, 38, 33, 28, 24, 20, 16, 13, 10,
  7, 5, 3, 2, 1];
const SYNC = [0, 152, 174, 198, 225, 257, 292, 333, 379, 432, 492, 560, 638, 727, 827, 942, 1073, 1222, 1392, 1585, 1805, 2056, 2341,
  2666, 3037, 3458, 3938, 4485, 5107, 5816, 6623, 7543, 8589, 9782, 11139, 12685, 14446, 16451, 18734, 21334, 24295, 27668, 31508,
  35880, 40860, 46531, 52989, 60344, 68719, 78256, 89118, 101486, 115571, 131611, 149878, 170679, 194367, 221343, 252063, 287047,
  326886, 372254, 423919, 482754];
const BPM = [24, 24, 25, 25, 26, 27, 27, 28, 29, 30, 30, 31, 32, 33, 34, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 45, 46, 47, 48, 49, 51,
  52, 53, 55, 56, 57, 59, 60, 62, 63, 65, 67, 69, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 91, 93, 95, 98, 100, 103, 105, 108, 111, 114,
  117, 120, 123, 126, 129, 132, 136, 139, 143, 146, 150, 154, 158, 162, 166, 170, 174, 179, 184, 188, 193, 198, 203, 208, 213, 219, 225,
  230, 236, 242, 248, 255, 261, 268, 275, 282, 289, 296, 304, 312, 319, 328, 336, 345, 353, 362, 372, 381, 391, 401, 411, 421, 432, 443,
  455, 466, 478, 490, 503, 515, 529, 542, 556, 570, 585];
const DEPTH = [0, 0, 1, 1, 3, 4, 6, 7, 10, 12, 15, 17, 21, 24, 28, 31, 36, 40, 45, 49, 55, 60, 65, 71, 77, 84, 90, 97, 104, 112, 119,
  127, 135, 144, 152, 161, 170, 180, 189, 199, 209, 220, 230, 241, 252, 263, 275, 287, 299, 311, 324, 337, 350, 363, 377, 391, 405, 419,
  434, 449, 464, 479, 495, 511];
const RATE = 2500;
// lengths in MIDI clocks, 24 a quarter note
const LFO_CLOCKS = ['8 bars', '6 bars', '4 bars', '3 bars', '2 bars', '1 bar', '1/2.', '1/2', '1/4.', '1/2T', '1/4', '1/8.', '1/4T', '1/8', '1/16.', '1/8T', '1/16', '5 clocks', '1/16T', '1/32'];
const ARP_CLOCKS = ['1/4', '1/8.', '1/4T', '1/8', '1/16.', '1/16', '1/16T', '1/32', '1/32T', '1/64T', '1/32T'];
const SPREAD = [0, 0, 128, 140, 150, 160, 165, 168, 175]; // how far the second oscillator goes down at full detune, 1/128 semitone, by the number of saws; the first stays in tune, the others lie between
// intervals of the saws (semitones; from the fifth on they double the first ones): major with an even number, minor with an odd one, a stack with seven
export const CHORDS = {
  even: [[0, 4, 7, 12], [0, 5, 9, 12], [0, 7, 11, 12], [0, 12, 12, 7], [0, 16, 7, 12], [0, 17, 9, 12], [0, 19, 11, 12], [0, 24, 12, 7]],
  odd: [[0, 3, 7, 12], [0, 5, 8, 12], [0, 7, 11, 12], [0, 12, 0, 12], [0, 15, 7, 12], [0, 17, 8, 12], [0, 19, 11, 12], [0, 24, 12, 0]],
  seven: [[0, 12, 19, 24, 27, 31, 36], [0, 12, 20, 24, 27, 31, 36], [0, 12, 21, 24, 27, 31, 36], [0, 12, 20, 24, 27, 31, 36], [0, 12, 19, 24, 27, 31, 36]],
};
/** How many saws sound at a Wave value. */
export const saws = (wave) => (wave < 65 ? 1 : (wave - 56) >> 3);
/** The intervals of a Tune value above 64 with n oscillators. */
export function chord(n, tune) {
  const list = n === 7 ? CHORDS.seven[Math.floor((tune - 64) / 13)] : CHORDS[n % 2 ? 'odd' : 'even'][(tune - 64) >> 3];
  return Array.from({ length: n }, (_, i) => (n === 7 ? list[i] : list[i & 3]));
}

const sec = (s) => (s < 0.01 ? `${(s * 1000).toFixed(1)} ms` : s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(s < 10 ? 1 : 0)} s`);
const hz = (v) => { const f = (LFO[v] * RATE) / 2 ** 32; return `${f.toFixed(f < 1 ? 2 : 1)} Hz`; };
const signed = (v, unit = '') => `${v > 0 ? '+' : ''}${v}${unit}`;
const decayText = (v) => sec(2 ** 24 / DECAY[v] / RATE);
const glideText = (v) => (v ? sec(16384 / GLIDE[v] / RATE) : 'Off');
const lfoText = (v) => (v ? `${hz(v)} (${LFO_CLOCKS[Math.trunc((v * 19) / 127)]})` : 'Random');
const tempoText = (v) => `${BPM[v]} BPM (${ARP_CLOCKS[Math.trunc(v / 12)]})`;
const rangeText = (v) => (v < 63 ? ['1 octave', '2 octaves', '3 octaves', '4 octaves'][Math.min(3, (v + 8) >> 4)] : `Pattern ${v === 63 ? 1 : Math.trunc(((v - 64) * 7) / 63) + 1}`);
const waveText = (pulse) => (v) => {
  if (pulse) return v < 64 ? `Width ${((v * v * 8) / 655.36).toFixed(1)}%` : v < 68 ? 'Width 50%' : `PWM ${v - 67}`;
  return v < 64 ? `Sync ${v ? sec(2 ** 24 / SYNC[v] / RATE) : 'steady'}` : v < 72 ? '1 saw' : `${saws(v)} saws`;
};
const tuneText = (pulse, wave) => (v) => {
  const n = pulse ? 2 : saws(wave);
  if (!pulse && wave < 64) return `Sync start ${v}`;
  if (v < 65) return n > 1 ? `Detune ${Math.round((SPREAD[n] * v) / 81.92)} ct` : `${v}`;
  if (!pulse && v === 127 && wave === 127) return 'Unison';
  if (n === 1) return `${v}`;
  const list = chord(n, v);
  return n === 2 ? signed(list[1], ' st') : [...new Set(list)].sort((a, b) => a - b).join(' ');
};
const depthText = (osc, square) => (v) => {
  if (!osc) return String(v);
  const st = v < 64 ? null : (v >> 1) - 31;
  const ct = Math.round((DEPTH[v] / 512) * 100);
  return `${square ? '+' : '±'}${st === null ? `${ct} ct` : `${st} st`}`;
};

// ------------------------------------------------------------------ the parameters
const [OSC, VCF, LFO_G, ARP, ENV, X] = ['Oscillator', 'Filter', 'LFO', 'Arpeggiator', 'Envelope', 'By MIDI only'];
const knob = { min: 0, max: 127 };
const arpOn = (d) => d[10] === 0;
const whenLfo = (extra) => (d) => ({ hidden: arpOn(d), ...(extra ? extra(d) : {}) });
const whenArp = (d) => ({ hidden: !arpOn(d) });
// [key, group, label, spec, help]: the place in the list is the byte
const ROWS = [
  ['wave', OSC, 'Wave', { ...knob, format: waveText(false), dynamic: (d) => ({ format: waveText(!!d[2]) }) }, 'Saw: left of the middle, how fast the sync falls; right of it, one to eight saws. Pulse: width, then width modulation (depth first, then speed)'],
  ['tune', OSC, 'Tune', { ...knob, format: tuneText(true, 0), dynamic: (d) => ({ format: tuneText(!!d[2], d[0]) }) }, 'Up to the middle: detune. Beyond it: intervals and chords (semitones above the key). With sync: where the sync starts'],
  ['shape', OSC, 'Osc', { options: named(['Saw', 'Pulse']) }],
  ['cutoff', VCF, 'Cutoff', knob],
  ['resonance', VCF, 'Resonance', knob],
  ['envMod', VCF, 'Env mod', knob, 'How far the envelope opens the filter; more with harder playing'],
  ['keytrack', VCF, 'Keytrack', { options: named(['Off', '50%', '100%']) }, 'The filter follows the keys, around C3 (60)'],
  ['speed', LFO_G, 'Speed', { ...knob, format: lfoText, dynamic: whenLfo() }, 'In brackets: with MIDI clock. Random: a new value for each note'],
  ['depth', LFO_G, 'Depth', { ...knob, format: depthText(false), dynamic: whenLfo((d) => ({ format: depthText(d[10] === 2, d[9] === 2) })) }],
  ['lfoShape', LFO_G, 'Shape', { options: named(['Sawtooth', 'Triangle', 'Square']), dynamic: whenLfo() }, 'The sawtooth falls. The square moves the pitch up only'],
  ['target', LFO_G, 'Target', { options: named(['ARP', 'VCF', 'OSC']) }, 'ARP: the arpeggiator plays and the LFO is off'],
  ['decay', ENV, 'Decay', { ...knob, format: decayText }, 'Also the release time'],
  ['sustain', ENV, 'Sustain', { options: named(['Off', 'On']), control: 'switch' }],
  ['release', ENV, 'Release', { options: named(['Off', 'On']), control: 'switch' }, 'Off: the sound stops with the key'],
  ['glide', OSC, 'Glide', { ...knob, format: glideText }, 'Between tied notes. The arpeggiator\'s patterns select where it glides'],
  ['range', ARP, 'Range / Pattern', { ...knob, format: rangeText, dynamic: whenArp }],
  ['direction', ARP, 'Direction', { options: named(['Random', 'Alternate', 'Up']), dynamic: whenArp }],
  ['tempo', ARP, 'Speed', { ...knob, format: tempoText, dynamic: whenArp }, 'Steps of 1/16 at this tempo. In brackets: the step with MIDI clock'],
  ['vibrato', X, 'Vibrato speed', { min: 1, max: 127, format: hz }, 'Speed of the modulation wheel\'s vibrato'],
  ['semitone', X, 'Semitone', { ...knob, format: (v) => signed(v - 64, ' st') }],
  ['detune', X, 'Detune', { ...knob, format: (v) => signed(Math.round((v - 64) * 1.5625), ' ct'), dynamic: (_d, ctx) => ({ hidden: mapOf(ctx) === 1 }) }],
];
export const PARAMS = ROWS.map(([key, group, label, spec, help], offset) => ({ key, offset, group, label, ...spec, ...(help ? { help } : {}) }));
const HIGH = PARAMS.map((p) => p.max ?? p.options.length - 1);

/** One saw through an open filter, held; the arpeggiator off. */
export function initSound() {
  return Uint8Array.of(64, 0, 0, 127, 0, 0, 0, 64, 0, 1, 1, 64, 1, 1, 0, 0, 2, 64, VIBRATO_START, 64, 64);
}

// ------------------------------------------------------------------ settings: receive channel, transmit channel, controller numbers
const channels = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const SETTINGS = [
  { key: 'rx', group: 'MIDI', label: 'Receive channel', offset: 0, control: 'list', options: channels },
  { key: 'tx', group: 'MIDI', label: 'Transmit channel', offset: 1, control: 'list', options: channels },
  { key: 'map', group: 'MIDI', label: 'Controller numbers', offset: 2, options: named(['Standard', 'Alternative']), help: 'Alternative: the Rocket\'s knobs move other Waldorf synths. Detune cannot be set by MIDI then' },
];
const settingsOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
const mapOf = (ctx) => settingsOf(ctx)?.[2] ?? 0;
const rxOf = (ctx) => settingsOf(ctx)?.[0] ?? ctx?.channel ?? 0;
const txOf = (ctx) => settingsOf(ctx)?.[1] ?? ctx?.channel ?? 0;

// ------------------------------------------------------------------ messages
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x17;
export const msg = {
  request: () => [...HDR, 0x50, 0xf7],
  setting: (n, v) => [...HDR, 0x24, n, v, 0xf7],
};
const valueIn = (i, v) => (i === VIBRATO && !v ? VIBRATO_START : v > HIGH[i] ? null : v);
/** One value as its controller, or null when the alternative numbers have none for it. */
const control = (i, d, ctx) => { const m = mapOf(ctx); return m === 1 && i === DETUNE ? null : [0xb0 | rxOf(ctx), MAPS[m][i], d[i]]; };
export const allControls = (d, ctx) => SENT.map((i) => control(i, d, ctx)).filter(Boolean);

// The OS takes away only one saw for each new Wave value (each new Tune value with Pulse), and nothing more until that saw has faded
// (103 ms): a jump from eight saws to one leaves seven. So a jump down is followed by values next to it until the number is right.
const FADE = 110;
const EXPRESSION = 11; // stored by the OS and never used: marks the pauses
const now = () => globalThis.performance?.now?.() ?? Date.now();
const oscs = (d) => (d[2] ? 2 : saws(d[0]));
const playing = { n: 8, until: 0 }; // how many sound at most, once the messages sent have run their time
const stillOn = () => Math.min(8, playing.n + Math.max(0, Math.ceil((playing.until - now()) / FADE)));
const seen = (n) => { playing.n = Math.max(stillOn(), n); playing.until = 0; };
/** What follows a change of Wave, Osc or the whole sound. */
function settle(d, ctx) {
  const n = oscs(d);
  const more = Math.max(0, stillOn() - n - 1);
  playing.n = n; playing.until = more ? now() + more * FADE : 0;
  const i = d[2] ? 1 : 0;
  const beside = Uint8Array.from(d);
  beside[i] = i && d[1] === 64 ? 63 : i && d[1] === 65 ? 66 : d[i] ^ 1;
  const out = [];
  for (let k = 0; k < more; k++) out.push([0xb0 | rxOf(ctx), EXPRESSION, 127], control(i, k & 1 ? d : beside, ctx));
  if (more & 1) out.push(control(i, d, ctx));
  return out;
}
const sendValue = (p, d, ctx) => { const m = control(p.offset, d, ctx); if (p.offset !== 0 && p.offset !== 2) return m; const more = settle(d, ctx); return more.length ? [m, ...more] : m; };
const sendSound = (d, ctx) => [...allControls(d, ctx), ...settle(d, ctx)];

/** Collects the unit's answer from single messages: take(raw) gives {data, tx, map} once all 21 are in. */
export function reader() {
  const runs = MAPS.map((cc, map) => ({ cc, map, at: 0, tx: 0, data: initSound() }));
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    for (const r of runs) {
      const i = SENT[r.at];
      if (r.at && (raw[0] & 15) !== r.tx) continue;
      if (raw[1] !== r.cc[i]) { // a knob turned meanwhile: its newest value counts
        const k = r.at ? r.cc.indexOf(raw[1]) : -1;
        if (k >= 0 && SENT.indexOf(k) < r.at) r.data[k] = valueIn(k, raw[2]) ?? r.data[k];
        continue;
      }
      if (!r.at) r.tx = raw[0] & 15;
      r.data[i] = valueIn(i, raw[2]) ?? r.data[i];
      if (++r.at === SENT.length) return { data: r.data, tx: r.tx, map: r.map };
    }
    return null;
  };
}
function readUnit(api) {
  return new Promise((resolve, reject) => {
    const take = reader();
    let off = () => {};
    const timer = setTimeout(() => { off(); reject(new Error('The Rocket sent nothing. Check the cables in both directions, or use USB.')); }, 3000);
    off = api.g.transport.on('midi', (raw) => { const r = take(raw); if (r) { clearTimeout(timer); off(); seen(oscs(r.data)); resolve(r); } });
    api.send(msg.request());
  });
}
/** The settings after an answer: a receive channel set here stays, else it is taken to be the transmit channel. */
function learned(ctx, { tx, map }) {
  const g = settingsOf(ctx);
  return Uint8Array.of(g && g[1] === tx ? g[0] : tx, tx, map);
}

let lastControl = -1; // with the alternative numbers Tune and Detune share 29: the unit sends Detune right after 28
function received(raw, d, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== txOf(ctx)) return null;
  const m = mapOf(ctx);
  const i = m === 1 && raw[1] === 29 && lastControl === 28 ? DETUNE : MAPS[m].indexOf(raw[1]);
  lastControl = raw[1];
  const v = i < 0 ? null : valueIn(i, raw[2]);
  if (v === null) return null;
  const o = Uint8Array.from(d);
  o[i] = v;
  if (i === 0 || i === 2) seen(oscs(o));
  return o;
}

// ------------------------------------------------------------------ demo mode: a Rocket in memory
export function simulate() {
  const st = { panel: Uint8Array.of(96, 20, 0, 70, 60, 50, 1, 70, 40, 1, 1, 60, 0, 1, 0, 0, 2, 64, 0, 64, 64), global: Uint8Array.of(0, 0, 0) };
  return {
    state: st,
    handle(m) {
      if ((m[0] & 0xf0) === 0xb0) {
        const i = MAPS[st.global[2]].indexOf(m[1]);
        if ((m[0] & 15) === st.global[0] && i >= 0) st.panel[i] = m[2];
        return [];
      }
      if (m[0] !== 0xf0) return [];
      if (m[1] === 0x7e && m[2] === 0x7f && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x3e, 0x17, 0, 0, 0, 0x30, 0x31, 0x30, 0x31, 0, ...Array(12).fill(0x30), 0xf7]];
      if (!isOurs(m)) return m[1] === 0x7e ? [] : null;
      if (m[3] !== 0x7f && m[3] !== 0) return [];
      if (m[4] === 0x24 && m[5] < 3 && m[6] < (m[5] === 2 ? 2 : 16)) st.global[m[5]] = m[6];
      if (m[4] === 0x50) return SENT.map((i) => [0xb0 | st.global[1], MAPS[st.global[2]][i], st.panel[i]]);
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const UPDATE = new Set([0x70, 0x75, 0x76, 0x77]);
const neverSend = (raw) => (isOurs(raw) && UPDATE.has(raw[4]) ? 'an OS update message for the Rocket' : null);
const OTHER = { 1: 'Modulation wheel', 11: 'Expression', 64: 'Sustain pedal', 120: 'All sound off', 121: 'Reset controllers', 122: 'Local control', 123: 'All notes off' };

export default {
  coverage: 'Edits every value of the Rocket that MIDI reaches, live, for OS 1.01. Reads its panel into the editor. Sets its channels and controller numbers. The Rocket has no memory: keep sounds in the Head Library. Checked with its own OS in an emulator, not on hardware.',
  deviceId: false,
  unitSetup: [
    { name: 'MIDI channel', value: 'Any', where: 'Hold the MIDI Channel button on the back and play a key', need: 'changes from here.', more: 'Get reads the channel the Rocket sends on; the button sets the receive channel to the same one.' },
  ],
  ports: { input: /rocket/i, output: /rocket/i },
  identity: (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x3e && raw[6] === 0x17,
  minGap: 1,
  gapAfter: (m) => (isOurs(m) && m[4] === 0x24 ? 30 : m[0] === 0xf0 ? 5 : (m[0] & 0xf0) === 0xb0 && m[1] === EXPRESSION ? FADE : 0), // a setting is written at once; one SysEx at a time
  recognise: () => false, // there is no message that holds a sound
  neverSend,
  skipOnSend: neverSend,
  describe: (raw) => {
    if ((raw?.[0] & 0xf0) === 0xb0) {
      const i = MAPS[0].indexOf(raw[1]);
      return i < 0 ? (OTHER[raw[1]] ? `${NAME} ${OTHER[raw[1]]} ${raw[2]}` : null) : `${NAME} ${ROWS[i][1]}: ${ROWS[i][2]} ${PARAMS[i].options ? PARAMS[i].options[raw[2]]?.[1] ?? raw[2] : raw[2]}`;
    }
    if (!isOurs(raw)) return null;
    if (raw[4] === 0x50) return `${NAME} request: panel`;
    if (raw[4] === 0x24) return `${NAME} ${SETTINGS[raw[5]]?.label ?? 'setting'} ${raw[5] === 2 ? (raw[6] ? 'alternative' : 'standard') : raw[6] + 1}`;
    return `${NAME} ${UPDATE.has(raw[4]) ? 'OS update' : 'message (not known)'}`;
  },
  simulate,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  objects: [
    {
      key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, autoLoad: true,
      init: initSound, params: PARAMS, cols: 3, name: () => '',
      fetch: async (api) => { const r = await readUnit(api); api.g.setObjectData('global', learned(api.ctx, r)); return r.data; },
      layout: [{ group: OSC }, { group: VCF }, { group: LFO_G }, { group: ARP }, { group: ENV }, { group: X }],
      note: 'The Rocket has no memory: keep sounds in the Head Library. Filter type, Boost and volume cannot be reached by MIDI: set them on the unit.',
      sendParam: (p, _v, d, ctx) => sendValue(p, d, ctx),
      sendAll: { label: 'Send to the Rocket', title: 'Send every value (heard at once)', build: sendSound },
      receive: received,
      actions: [
        { label: 'Init', title: 'Start from one plain saw (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) },
        { label: 'All sound off', title: 'Stop a note that hangs', run: (api) => api.send([0xb0 | rxOf(api.ctx), 120, 0]) },
      ],
      generator: true,
      toCommon, fromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Settings', size: 3, autoLoad: false, cols: 2, mainlib: false,
      init: () => Uint8Array.of(0, 0, 0), params: SETTINGS,
      fetch: async (api) => learned(api.ctx, await readUnit(api)),
      note: 'Every change is stored by the unit at once. It does not tell its receive channel: until you set it here, it is taken to be the transmit channel.',
      sendParam: (p, v) => msg.setting(p.offset, v),
      sendAll: { label: 'Send the settings', title: 'Set both channels and the controller numbers', build: (d) => [0, 1, 2].map((i) => msg.setting(i, d[i])) },
    },
  ],
};

export const _test = { playing, ROWS, SETTINGS, HIGH, DECAY, GLIDE, SYNC, LFO, BPM, rangeText, control, received, learned };

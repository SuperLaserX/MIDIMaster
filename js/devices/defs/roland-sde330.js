// Roland SDE-330 Dimensional Space Delay (OS 1.07): the definition. How it works: roland-330-common.js and
// docs/devices/roland-srv330.md.
import * as data from './roland-sde330-data.js';
import { make330 } from './roland-330-common.js';

const up = (n) => Array.from({ length: n }, (_, i) => i + 1);
const envelope = (t, l) => ({ envelope: { times: t.map((i) => `p${i}`), levels: [...l.map((i) => `p${i}`), 0], label: 'Envelope' } });
const TAP = ['Time', 'Time as a note', 'Level', 'Pan', 'Azimuth', 'Elevation'], LFO = ['Waveform', 'Rate', 'Depth'], ENV = ['Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3'];
const NAMES = { 'Rvrs 3D Delay': 'Reverse 3D Delay', 'Revers Delay': 'Reverse Delay', '4PS 3D Delay': '4 Pitch Shifters 3D Delay', '4PS Delay': '4 Pitch Shifters Delay', '8Tap 3D Delay': '8-Tap 3D Delay', '8Tap Delay': '8-Tap Delay', 'Duck 3D Delay': 'Ducking 3D Delay', 'Duck Delay': 'Ducking Delay', 'Precision Dly': 'Precision Delay', 'Mono 3D NLR': 'Mono 3D Non-Linear', 'Mono NLR': 'Mono Non-Linear', 'Stereo 3D NLR': 'Stereo 3D Non-Linear', 'Stereo NLR': 'Stereo Non-Linear' };

// ------------------------------------------------------------------ delay times as notes, as the unit keeps them
const PAIRS = [[15, 92], [69, 101], [25, 102], [26, 103], ...up(8).map((n) => [16 + n, 92 + n])], TEMPO = 136, SOURCE = 138;
const PARTS = [0, 6, 8, 9, 12, 16, 18, 24]; // 24ths of a quarter, for the notes 1-7
const TIMES = new Set([...PAIRS.map((p) => p[0]), 66, 67]), LONGEST = [29000, 29000, 14000, 14000, 29000, 29000, 7000, 7000, 14000, 14000, 25000, 25000, 9800, 9800, 21000, 21000, 12000, 12000, 30000];
const noteTime = (d, n, { val }) => Math.floor(Math.floor(600000 / val(d, TEMPO)) * PARTS[n] / 24);
/** The note of a time: 1-7 exactly, or 64 + the next shorter one. */
const noteOf = (d, t, tools) => { for (let n = 7; n; n--) { const x = noteTime(d, n, tools); if (t >= x) return t === x ? n : 64 + n; } return 64; };
const toNotes = (d, tools) => { for (const [t, n] of PAIRS) if (tools.has(d, n)) tools.put(d, n, noteOf(d, tools.val(d, t), tools)); };
const inTime = (d, id, t, { limits, algOf }) => { const [lo, hi] = limits(id, algOf(d)); return Math.max(lo, Math.min(hi, t)); };
const toTimes = (d, tools) => { for (const [t, n] of PAIRS) if (tools.has(d, n) && tools.val(d, n) >= 1 && tools.val(d, n) <= 7) tools.put(d, t, inTime(d, t, noteTime(d, tools.val(d, n), tools), tools)); };
/** What the unit changes with a setting: a note gives its time; without a tempo source a time gives its note. */
function after(d, id, tools) {
  if ((id === 79 || id === 80) && tools.has(d, 159 - id) && tools.val(d, id) > 1 && tools.val(d, 159 - id) > 1) tools.put(d, id, 1); // only one LFO follows the other
  const { val, put, has } = tools; if (!has(d, SOURCE)) return; const pair = PAIRS.find((p) => p.includes(id)), free = !val(d, SOURCE);
  if (id === TEMPO) { if (free) toNotes(d, tools); else toTimes(d, tools); } else if (id === SOURCE) { if (free) toNotes(d, tools); }
  else if (pair && id === pair[1]) { const n = val(d, id); if (n >= 1 && n <= 7) put(d, pair[0], inTime(d, pair[0], noteTime(d, n, tools), tools)); } else if (pair && free) put(d, pair[1], noteOf(d, val(d, id), tools));
}
/** What it changes when it loads a program. MIDI clock and the Control switch: the tempo that comes counts, so the times stay. */
const loaded = (d, tools) => { if (!tools.has(d, SOURCE)) return; const s = tools.val(d, SOURCE); if (!s) toNotes(d, tools); else if (s === 1) toTimes(d, tools); };
const NOTE_TEXT = ['1/16', '1/8 triplet', 'Dotted 1/16', '1/8', '1/4 triplet', 'Dotted 1/8', '1/4'], NOTES = NOTE_TEXT.map((t, i) => [i + 1, t]), IDS = new Set(PAIRS.map((p) => p[1]));
const between = (v) => [v, v === 64 ? 'Below 1/16' : `Above ${NOTE_TEXT[v - 65] || '1/4'}`];

const common = {
  algorithm(fx) {
    const on = (k) => fx[k] && (fx[k].level ?? 1) > 0;
    if (on('pitch') && !on('delay')) return 11; if (on('delay')) return 1; return on('reverb') && /non ?lin|gate|inverse|reverse/i.test(String(fx.reverb.type || '')) ? 15 : null;
  },
  read(d, { val, has, PARAMS }) {
    const fx = {}, u = (v, m) => Math.min(1, Math.abs(v) / m), first = (l) => l.find((i) => has(d, i)), t = first([15, 17, 25]), l = first([81, 82, 90]), f = first([76, 70, 74]);
    if (t !== undefined) { const ms = val(d, t) / 10; fx.delay = { type: 'Delay', ms, time: u(ms, 1000), feedback: f === undefined ? 0 : u(val(d, f), 100), level: l === undefined ? 1 : u(val(d, l), 100) }; }
    const w = first([16, 36]), r = first([131, 132]); if (w !== undefined && r !== undefined && val(d, w)) fx.chorus = { type: 'Modulated delay', hz: val(d, r) / 100, rate: u(val(d, r), PARAMS[r][6]), depth: u(val(d, w), 100), level: 1 };
    if (has(d, 105)) fx.pitch = { type: 'Pitch shifter', semitones: val(d, 105), cents: val(d, 109), level: 1 };
    const e = has(d, 62) ? [62, 63, 64, 65] : has(d, 51) ? [51, 53, 55, 57] : null, p = first([130, 128]);
    if (e) fx.reverb = { type: 'Non-linear reverb', gateMs: e.reduce((a, i) => a + val(d, i), 0), preDelayMs: p === undefined ? 0 : val(d, p), level: 1 };
    return fx;
  },
  write(d, fx, r, used, { put, has, clamp }) {
    const dl = fx.delay, rv = fx.reverb, ch = fx.chorus, pi = fx.pitch;
    if (dl && has(d, 15)) {
      used.add('delay'); const ms = Number.isFinite(dl.ms) ? dl.ms : Number.isFinite(dl.time) ? dl.time * 1000 : 300; put(d, 15, clamp(ms * 10, 7, 29000));
      if (Number.isFinite(dl.feedback)) put(d, 76, clamp(dl.feedback * 100, -100, 100)); if (Number.isFinite(dl.level)) put(d, 81, clamp(dl.level * 100, 0, 100)); r.approximated.push('Delay: time, feedback and level');
      if (ch && (ch.level ?? 1) > 0) { used.add('chorus'); const hz = Number.isFinite(ch.hz) ? ch.hz : (ch.rate ?? 0.05) * 10; put(d, 131, clamp(hz * 100, 1, 1000)); if (Number.isFinite(ch.depth)) put(d, 16, clamp(ch.depth * 60, 0, 100)); r.approximated.push('Chorus: as the modulation of the delay time'); }
    }
    if (pi && has(d, 105)) { used.add('pitch'); if (Number.isFinite(pi.semitones)) put(d, 105, clamp(pi.semitones, -12, 12)); if (Number.isFinite(pi.cents)) put(d, 109, clamp(pi.cents, -50, 50)); put(d, 17, 7); for (const i of [83, 84, 85]) put(d, i, 0); r.approximated.push('Pitch: the first of four shifters, without delay'); }
    if (rv && has(d, 62)) { used.add('reverb'); if (Number.isFinite(rv.gateMs)) [0.1, 0.6, 0.2, 0.1].forEach((x, i) => put(d, 62 + i, clamp(rv.gateMs * x, 1, 1200))); if (Number.isFinite(rv.preDelayMs)) put(d, 130, clamp(rv.preDelayMs, 0, 800)); r.approximated.push('Reverb: a non-linear one, with its length and pre-delay'); }
  },
};

const made = make330({
  id: 'roland-sde330', model: 'SDE-330', code: 0x5a, data, programs: 200, slots: 67, gap: 15,
  algorithmText: ([n, name]) => `${n} ${NAMES[name] || name}`,
  control: { first: 153, each: 4, count: 3, trg: 155, prm: 168, bypass: 169, level: 104, eq: 144 },
  sections: [{ key: 'main', label: 'Delay' }, { key: 'taps', label: 'Taps' }, { key: 'mod', label: 'Modulation' }, { key: 'nlr', label: 'Non-linear' }, { key: 'eq', label: 'EQ' }, { key: 'control', label: 'Control' }],
  cards: [
    ['main', 'Delay', '15,92,81,117,1,38', { labels: TAP }], ['main', 'Delay L', '25,102,90,126,10,43', { labels: TAP }], ['main', 'Delay R', '26,103,91,127,11,44', { labels: TAP }],
    ['main', 'Feedback', '69,101,76,70-73,27-28', { labels: ['Time', 'Time as a note', 'Level', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'High damping frequency', 'High damping gain'], info: { envelope: false } }],
    ['main', 'Feedback L', '66,74,142,32,34', { labels: ['Time', 'Level', 'Cross level', 'High damping frequency', 'High damping gain'], info: { envelope: false } }], ['main', 'Feedback R', '67,75,143,33,35', { labels: ['Time', 'Level', 'Cross level', 'High damping frequency', 'High damping gain'], info: { envelope: false } }],
    ['main', 'Tempo', '138,136', { labels: ['Source', 'Tempo'], info: { note: 'With a source, the times that are set as notes follow the tempo.' } }], ['main', 'Output', '104', { labels: ['Effect level'] }],
    ...up(8).map((n) => ['taps', `Delay ${n}`, `${16 + n},${92 + n},${81 + n},${117 + n},${1 + n}${n < 5 ? `,${38 + n}` : ''}`, { labels: TAP }]),
    ['mod', 'LFO', '78,131,16', { labels: LFO }], ['mod', 'LFO L', '79,132,36', { labels: LFO }], ['mod', 'LFO R', '80,133,37', { labels: LFO }],
    ['mod', 'Ducking', '137,135,0,134,12-14,68,77', { labels: ['Threshold', 'Sensitivity', 'Attack', 'Release', 'Delay depth', 'Delay mode', 'Delay : feedback', 'Feedback depth', 'Feedback mode'], info: { envelope: false, note: 'The level of the input moves the level of the delay and of its feedback.' } }],
    ...up(4).map((n) => ['mod', `Pitch ${n}`, `${104 + n},${108 + n},${112 + n}`, { labels: ['Pitch', 'Fine', 'Quality'] }]),
    ['nlr', 'Non-linear', '139,130,31', { labels: ['Type', 'Pre-delay', 'Density'] }], ['nlr', 'Envelope', '62-65,59-61', { labels: ENV, info: envelope([62, 63, 64, 65], [59, 60, 61]) }],
    ['nlr', 'Non-linear L', '140,128,29', { labels: ['Type', 'Pre-delay', 'Density'] }], ['nlr', 'Envelope L', '51,53,55,57,45,47,49', { labels: ENV, info: envelope([51, 53, 55, 57], [45, 47, 49]) }],
    ['nlr', 'Non-linear R', '141,129,30', { labels: ['Type', 'Pre-delay', 'Density'] }], ['nlr', 'Envelope R', '52,54,56,58,46,48,50', { labels: ENV, info: envelope([52, 54, 56, 58], [46, 48, 50]) }],
    ['eq', 'EQ', '144-152', { labels: ['Low frequency', 'Low gain', 'Low Q', 'Mid frequency', 'Mid gain', 'Mid Q', 'High frequency', 'High gain', 'High Q'], wide: true }],
  ],
  eqs: [['EQ', 144]],
  starts: [['Echo', 1, { 15: 3600, 76: 38, 81: 70, 27: 6000, 28: -4 }], ['Slapback', 1, { 15: 1150, 76: 5, 81: 75 }], ['Stereo Echo', 3, { 25: 3750, 26: 2500, 74: 35, 75: 35, 90: 65, 91: 65 }], ['Around You', 0, { 15: 3000, 76: 40, 81: 80, 1: 120, 38: 20 }],
    ['Eight Taps', 5, Object.fromEntries(up(8).flatMap((n) => [[16 + n, 1200 * n], [81 + n, 80 - 8 * n], [117 + n, (n % 2 ? -1 : 1) * 6 * n]]))], ['Four Taps', 7, { 17: 1500, 18: 3000, 19: 4500, 20: 6000, 82: 70, 83: 60, 84: 50, 85: 40, 118: -40, 119: 40, 120: -20, 121: 20 }],
    ['Ducked Echo', 9, { 17: 3800, 137: -200, 12: 80 }], ['Two Octaves', 11, { 105: 12, 106: -12, 107: 0, 108: 7, 17: 7, 18: 7, 19: 2000, 20: 4000, 82: 50, 83: 50, 84: 40, 85: 30 }], ['Reversed', 13, { 17: 6000 }], ['Gated Burst', 15, { 62: 20, 63: 160, 64: 60, 65: 30, 59: 100, 60: 85, 61: 50, 31: 80 }], ['Doubler', 18, { 25: 180, 26: 240 }]],
  common, after, loaded,
  // a note of 64 and up is between two notes; the times by algorithm: what the unit takes live (a dump may hold up to 3000 ms)
  limit: (id, alg) => (IDS.has(id) ? 71 : !TIMES.has(id) ? undefined : [alg === 18 ? 65 : id === 17 && (alg === 12 || alg === 13) ? 100 : 7, LONGEST[alg]]),
  // the unit's own tempo can be another one (of a program before), so the times go out as well
  also: (id, d, { val, has }) => PAIRS.filter(([, n]) => (n === id || (id === TEMPO && val(d, SOURCE))) && has(d, n) && val(d, n) >= 1 && val(d, n) <= 7).map((p) => p[0]), spanStored: true,
  dynamic: (id, v, d, { val, has }) => (IDS.has(id) && v > 7 ? { options: [between(v), ...NOTES] } : (id === 79 || id === 80) && has(d, 159 - id) && val(d, 159 - id) > 1 && v < 2 ? { options: [[0, 'Triangle'], [1, 'Sine']] } : {}),
  coverage: 'Edits every setting of the 200 user programs (all 19 algorithms), the system settings and the program change map. Selects the 100 presets. Checked with its own OS in an emulator, not on hardware.',
});
export default made.def;
export const _test = made._test;

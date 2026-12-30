// Line 6 POD xt: the settings of a program and how they show, from its own program (flash memory 3.01); see docs/devices/line6-podxt.md.
//
// A program is 160 bytes: 32 characters (the display shows 16) and 128 settings. A setting has the number of its MIDI controller.
import { AMPS, CABS, STOMPS, MODS, DELAYS, WAHS, REVERBS, PACK, BAND1, BAND2, BAND3, BAND4 } from './line6-podxt-data.js';

export const SIZE = 160, SET = 32, NAME = 16;
export const clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), range = (n) => Array.from({ length: n }, (_, i) => i);
export const num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; };
/** Numbers of the settings that are named in the code. */
export const S = { amp: 12, drive: 13, bass: 14, mid: 15, treble: 16, presence: 21, volume: 17, ampBypass: 111, stomp: 75, stompOn: 25, comp: 26, gate: 22, gateThr: 23, mod: 58, modOn: 50, modSpeed: 29, modSpeedL: 61, modNote: 51, modMix: 56, delay: 88, delayOn: 28, time: 30, timeL: 62, timeNote: 31, delayMix: 34, reverb: 37, reverbOn: 36, reverbLevel: 18, decay: 38, wah: 91, wahOn: 43, cab: 71, mic: 70, eqOn: 63, tempo: 89, tempoL: 90 };
export const at = (n) => SET + n, get = (d, n) => d[at(n)], put = (d, n, v) => { d[at(n)] = v; };
/** Two settings that make one 14-bit value. */
export const word = (d, hi, lo) => get(d, hi) << 7 | get(d, lo), putWord = (d, hi, lo, v) => { put(d, hi, v >> 7); put(d, lo, v & 127); };
/** Speed 0.10-15.00 Hz and time 20-2000 ms over 0-16383, as the display shows them. */
export const hzOf = (v) => 0.1 + 14.9 * v / 16383, fromHz = (hz) => clampTo((hz - 0.1) * 16383 / 14.9, 0, 16383), msOf = (v) => 20 + 1980 * v / 16383, fromMs = (ms) => clampTo((ms - 20) * 16383 / 1980, 0, 16383);
/** Semitones of the Bender: the middle is 0, and the ends stay at two octaves. */
export const semis = (v) => (v < 17 ? -24 : v < 66 ? Math.min(0, Math.floor((v - 15) / 2) - 24) : Math.min(24, (v - 64) >> 1));

const NOTES = ['Off (own time)', 'Whole', 'Dotted half', 'Half', 'Half triplet', 'Dotted quarter', 'Quarter', 'Quarter triplet', 'Dotted 8th', '8th', '8th triplet', 'Dotted 16th', '16th', '16th triplet'];
const G = { amp: 'Amp', cab: 'Cabinet', comp: 'Compressor', gate: 'Noise gate', eq: 'Equalizer', stomp: 'Stomp box', mod: 'Modulation', delay: 'Delay', reverb: 'Reverb', wah: 'Wah', vol: 'Volume pedal', assign: 'Pedals and tempo' };
export const GROUPS = G;

const inPack = (key, i) => PACK[key].some(([a, b]) => i >= a && i <= b);
const models = (key, list) => list.map((t, i) => [i, inPack(key, i) ? `${t} (pack)` : t]);
export const percent = (v) => `${Math.floor((100 * v + 64) / 127)}%`, fromPercent = (t) => { const v = num(t); return v === null ? null : clampTo(v * 1.27, 0, 127); };
const knob = (key, label, n, group, section, help, more = {}) => ({ key, label, group, section, offset: at(n), min: 0, max: 127, cc: (v) => [[n, v]], format: percent, parse: fromPercent, help, ...more });
/** Two choices that share 0-127: below 64 and from 64. Odd values of the unit stay until you change them. */
const two = (key, label, n, group, section, names, help, more = {}) => ({ key, label, group, section, get: (d) => +(get(d, n) > 63), set: (d, v) => { if (+(get(d, n) > 63) !== +v) put(d, n, v ? 127 : 0); }, options: [[0, names[0]], [1, names[1]]], cc: (v) => [[n, v ? 127 : 0]], help, ...more });
const onoff = (key, label, n, group, section, help, more) => two(key, label, n, group, section, ['Off', 'On'], help, more), place = (key, n, group, section, more) => two(key, 'Position', n, group, section, ['Before the amp', 'After the amp'], 'Where it is in the signal', more);
const list = (key, label, n, group, section, options, help, more = {}) => ({ key, label, group, section, offset: at(n), options, control: 'list', cc: (v) => [[n, v]], help, ...more });
const model = (key, label, n, group, section, pack, names, help) => list(key, label, n, group, section, models(pack, names), PACK[pack].length ? `${help}. The unit has the models marked "pack" only with a model pack of the maker` : help, { relayout: true, model: true });
/** Steps of equal width over 0-127, of which the last value has its own name. */
const steps = (key, label, n, group, section, names, help, more = {}) => ({ key, label, group, section, options: names.map((t, i) => [i, t]), get: (d) => Math.min(names.length - 1, get(d, n) === 127 && names.length === 9 ? 8 : get(d, n) >> 4), set: (d, v) => put(d, n, Math.min(127, v * 16)), cc: (v) => [[n, Math.min(127, v * 16)]], help, ...more });
const only = (f) => ({ dynamic: (d) => ({ hidden: !f(d) }) });

// ------------------------------------------------------------------ what the settings of a stage mean, by its model
/** [label, setting] of each model. The first three of a stage are what Effect tweak can change. */
const TONE = [['Drive', 79], ['Gain', 80], ['Tone', 81]], COMP = [['Sustain', 79], ['Level', 80]], SYNTH = [['Wave', 79, 'wave'], ['Filter', 80], ['Mix', 82], ['Decay', 81]], SUB = [['1 octave down', 79], ['2 octaves down', 80], ['Mix', 82]], PLAIN = [['Wave', 79, 'wave'], ['Mix', 82]];
export const STOMP = [TONE, TONE, TONE, TONE, TONE, COMP, COMP, [['Sensitivity', 79], ['Level', 80]], [['Ramp', 79], ['Depth', 80]], [['Sensitivity', 79], ['Q', 80]],
  [['Drive', 79], ['Gain', 81], ['Contour', 80], ['Middle', 82], ['Middle frequency', 83]], [['Drive', 79], ['Gain', 81], ['Treble', 80], ['Bass', 82]], [['Amount', 79], ['Level', 80]], [['Gain', 79], ['Bass', 80], ['Treble', 81], ['Middle', 82], ['Middle frequency', 83]],
  [['Sustain', 80], ['Level', 79]], [['Sensitivity', 80], ['Q', 81]], [['Decay', 79], ['Sensitivity', 80], ['Q', 81]], PLAIN, SUB, SYNTH, SYNTH, PLAIN, SYNTH, SYNTH, [['Voice 1', 79, 'third'], ['Voice 2', 80, 'fifth'], ['Mix', 82], ['Wave', 81]], SYNTH, [['Wave', 79, 'wave'], ['Filter', 80], ['Mix', 82], ['Attack', 81]],
  [['Drive', 81], ['Gain', 82], ['Bass', 79], ['Treble', 80]], [['Drive', 79], ['Tone', 80], ['Blend', 82]], SUB, [['Position', 79], ['Mix', 82], ['Heel', 80, 'pitch'], ['Toe', 81, 'pitch']]];
const BT = [['Depth', 52], ['Bass', 53], ['Treble', 54]], LATE = [['Depth', 52], ['Feedback', 54], ['Pre-delay', 53]], WAVE = [['Wave', 52]], TONED = [['Tone', 53]], QD = [['Depth', 52], ['Q', 53]];
export const MOD = [BT, BT, [['Depth', 52]], [['Depth', 52], ['Feedback', 53], ['Manual', 54]], [['Feedback', 52]], [['Depth', 52]], WAVE, WAVE, TONED, TONED, WAVE, BT, LATE, LATE, BT, LATE, [['Depth', 52], ['Feedback', 53], ['Pre-delay', 54]], BT, QD, [['Depth', 52], ['Q', 53], ['Frequency', 54]], [['Depth', 53], ['Feedback', 52]], QD, [['Flutter', 53], ['Feedback', 52], ['Distortion', 54]], QD];
const F33 = ['Feedback', 33], BASS = [F33, ['Bass', 35], ['Treble', 85]], HEADS = [F33, ['Heads', 35, 'heads'], ['Flutter', 85]], SWEEP = [F33, ['Speed', 35], ['Depth', 85]], MODW = [F33, ['Modulation speed', 35], ['Depth', 85]];
export const DELAY = [BASS, MODW, [F33, ['Flutter', 35], ['Drive', 85]], HEADS, SWEEP, BASS, [['Offset', 33], ['Feedback left', 35], ['Feedback right', 85]], [F33, ['Offset', 35], ['Spread', 85]], [F33], HEADS, BASS, [F33, ['Tone', 35], ['Bits', 85, 'bits']], MODW, SWEEP];
const HEAD_SETS = ['1 2', '1 3', '1 4', '2 3', '1 2 3', '1 2 4', '1 3 4', '2 3 4', '1 2 3 4'], THIRD = ['1 octave down', 'Major 6th down', 'Minor 6th down', '4th down', 'Unison', 'Minor 3rd', 'Major 3rd', '5th', '1 octave up'], FIFTH = ['1 octave down', '5th down', '4th down', '2nd down', 'Unison', '4th', '5th', '7th', '1 octave up'];

/** The settings of a stage: one control for each number and kind, shown when the model has it, under the name that the model gives it. */
function stage(prefix, n, table, group, helps) {
  const out = [], seen = new Map(), at0 = (d) => table[get(d, n)] || [];
  for (const row of table) for (const [, cc, kind = ''] of row) if (!seen.has(`${cc}${kind}`)) seen.set(`${cc}${kind}`, [cc, kind]);
  for (const [cc, kind] of [...seen.values()].sort((a, b) => a[0] - b[0] || a[1].length - b[1].length)) {
    const mine = (d) => at0(d).find((x) => x[1] === cc && (x[2] || '') === kind), dynamic = (d) => { const m = mine(d); return m ? { label: m[0] } : { hidden: true }; };
    const key = `${prefix}${cc}${kind}`, first = table.flat().find((x) => x[1] === cc && (x[2] || '') === kind)[0], more = { dynamic };
    if (!kind) out.push(knob(key, first, cc, group, 'effects', helps, more));
    else if (kind === 'pitch') out.push({ key, label: first, group, section: 'effects', offset: at(cc), min: 0, max: 127, cc: (v) => [[cc, v]], format: (v) => `${semis(v) > 0 ? '+' : ''}${semis(v)} semitones`, parse: (t) => { const v = num(t); if (v === null) return null; const s = clampTo(v, -24, 24); return s === -24 ? 0 : s <= 0 ? 63 + 2 * s : 64 + 2 * s; }, help: 'The pitch at this end of the pedal', ...more });
    else if (kind === 'wave') out.push({ ...steps(key, first, cc, group, 'effects', range(8).map((i) => `Wave ${i + 1}`), 'The wave of the synthesizer', more), max: undefined });
    else out.push(steps(key, first, cc, group, 'effects', { heads: HEAD_SETS, third: THIRD, fifth: FIFTH, bits: range(9).map((i) => `${12 - i} bits`) }[kind], { heads: 'Which play heads of the tape are heard', bits: 'Fewer bits make a rougher sound' }[kind] || 'The interval of this voice', more));
  }
  return out;
}
const isRotary = (d) => get(d, S.mod) === 8 || get(d, S.mod) === 9;
const bands = [[20, 114, BAND1], [42, 116, BAND2], [60, 117, BAND3], [77, 119, BAND4]];
export const EQ = bands;
export const hzText = (hz) => (hz < 1000 ? `${hz} Hz` : `${(hz / 1000).toFixed(hz % 100 ? 2 : 1)} kHz`), nearest = (table, hz) => { let b = 0; table.forEach((x, i) => { if (Math.abs(Math.log(x / hz)) < Math.abs(Math.log(table[b] / hz)) - 1e-9) b = i; }); return b; };
export const parseHz = (table) => (t) => { const v = num(t); return v === null || v <= 0 ? null : nearest(table, /k/i.test(t) || v < 20 ? v * 1000 : v); };
export const gainText = (v) => (v === 64 ? '0 dB' : `${v > 64 ? '+' : ''}${((v - 64) / 5).toFixed(1)} dB`);

const reverbSpring = (d) => get(d, S.reverb) < 3;
/** What Effect tweak can change: 0-18. The names, and which numbers there are, come from the models of the program. */
export function tweaks(d) {
  const three = (name, first, table, n) => (table[get(d, n)] || []).filter((x) => x[2] !== 'pitch').slice(0, 3).map(([t], i) => [first + i, `${name}: ${t.toLowerCase().replace(/^q$/, 'Q')}`]);
  return [[0, 'Compressor: threshold'], ...three('Stomp box', 1, STOMP, S.stomp), [4, 'Modulation: speed'], ...three('Modulation', 5, MOD, S.mod), [8, 'Modulation: mix'], [9, 'Delay: time'], ...three('Delay', 10, DELAY, S.delay), [13, 'Delay: mix'],
    ...(reverbSpring(d) ? ['dwell', 'tone', 'mix'] : ['pre-delay', 'decay', 'tone', 'mix']).map((t, i) => [14 + i, `Reverb: ${t}`]), [18, 'Wah: position']];
}
const tweakOptions = (d) => { const l = tweaks(d), v = get(d, 108); return l.some(([n]) => n === v) ? l : [...l, [v, 'Not in this model']]; };

export const PARAMS = [
  model('amp', 'Amp model', S.amp, G.amp, 'amp', 'AMPS', AMPS, 'The knobs stay as they are'), two('ampOn', 'Amp', S.ampBypass, G.amp, 'amp', ['On', 'Bypass'], 'Bypass: the sound goes around the amp and the cabinet', { relayout: true }),
  knob('drive', 'Drive', S.drive, G.amp, 'amp', 'Distortion of the amp'), knob('bass', 'Bass', S.bass, G.amp, 'amp', 'Tone control'), knob('mid', 'Middle', S.mid, G.amp, 'amp', 'Tone control'), knob('treble', 'Treble', S.treble, G.amp, 'amp', 'Tone control'), knob('presence', 'Presence', S.presence, G.amp, 'amp', 'Tone control'), knob('volume', 'Channel volume', S.volume, G.amp, 'amp', 'Level of the program'), knob('bypassVolume', 'Bypass volume', 105, G.amp, 'amp', 'Level while the amp is on Bypass'),
  model('cab', 'Cabinet', S.cab, G.cab, 'amp', 'CABS', CABS, 'The speaker'), list('mic', 'Microphone', S.mic, G.cab, 'amp', [[0, '57, on axis'], [1, '57, off axis'], [2, '421 dynamic'], [3, '67 condenser']], 'The microphone before the speaker'), knob('room', 'Room', 76, G.cab, 'amp', 'How much of the room is heard'),
  onoff('comp', 'Compressor', S.comp, G.comp, 'amp', 'Holds loud notes back'), knob('compThr', 'Threshold', 9, G.comp, 'amp', 'Above this level it works', { format: (v) => `${(v >> 1) - 63} dB`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(2 * (63 - Math.abs(v)), 0, 126); } }), knob('compGain', 'Gain', 5, G.comp, 'amp', 'Level after the compressor', { format: (v) => `${v === 127 ? 16 : v >> 3} dB`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(v * 8, 0, 127); } }),
  onoff('gate', 'Gate', S.gate, G.gate, 'amp', 'Closes when you do not play'), knob('gateThr', 'Threshold', S.gateThr, G.gate, 'amp', 'Below this level the gate closes', { max: 96, format: (v) => (v ? `-${v} dB` : '0 dB'), parse: (t) => { const v = num(t); return v === null ? null : clampTo(Math.abs(v), 0, 96); } }), knob('gateDecay', 'Decay', 24, G.gate, 'amp', 'How fast the gate closes'),
  onoff('eq', 'Equalizer', S.eqOn, G.eq, 'eq', 'Four bands after the amp'),
  ...bands.flatMap(([f, g, table], i) => [knob(`eqFreq${i + 1}`, `Band ${i + 1} frequency`, f, G.eq, 'eq', 'Where the band works', { format: (v) => hzText(table[v]), parse: parseHz(table) }), knob(`eqGain${i + 1}`, `Band ${i + 1} gain`, g, G.eq, 'eq', 'More or less of the band', { bipolar: true, center: 64, format: gainText, parse: (t) => { const v = num(t); return v === null ? null : clampTo(64 + 5 * v, 0, 127); } })]),

  onoff('stompOn', 'On', S.stompOn, G.stomp, 'effects', 'Switches the stomp box'), model('stomp', 'Model', S.stomp, G.stomp, 'effects', 'STOMPS', STOMPS, 'The effect before the amp'), ...stage('st', S.stomp, STOMP, G.stomp, 'A setting of this model'),
  onoff('modOn', 'On', S.modOn, G.mod, 'effects', 'Switches the modulation'), model('mod', 'Model', S.mod, G.mod, 'effects', 'MODS', MODS, 'The modulation effect'),
  { key: 'modSpeed', label: 'Speed', group: G.mod, section: 'effects', min: 0, max: 16383, get: (d) => word(d, S.modSpeed, S.modSpeedL), set: (d, v) => { putWord(d, S.modSpeed, S.modSpeedL, v); put(d, S.modNote, 0); }, cc: (v) => [[S.modSpeed, v >> 7], [S.modSpeedL, v & 127]], format: (v) => `${hzOf(v).toFixed(2)} Hz`, parse: (t) => { const v = num(t); return v === null ? null : fromHz(v); }, help: 'How fast it moves. A change sets Tempo note to Off', dynamic: (d) => ({ hidden: isRotary(d) }) },
  two('rotor', 'Rotor', S.modSpeed, G.mod, 'effects', ['Slow', 'Fast'], 'The speed of the rotary speaker', { get: (d) => +(get(d, S.modSpeed) > 15), set: (d, v) => { put(d, S.modSpeed, v ? 127 : 0); }, ...only(isRotary) }),
  list('modNote', 'Tempo note', S.modNote, G.mod, 'effects', NOTES.map((t, i) => [i, t]), 'The speed follows the tempo of the program', { reads: true, dynamic: (d) => ({ hidden: isRotary(d) }) }), ...stage('mo', S.mod, MOD, G.mod, 'A setting of this model'), knob('modMix', 'Mix', S.modMix, G.mod, 'effects', 'How much of the effect is heard'), place('modPos', 57, G.mod, 'effects'),
  onoff('delayOn', 'On', S.delayOn, G.delay, 'effects', 'Switches the delay'), model('delay', 'Model', S.delay, G.delay, 'effects', 'DELAYS', DELAYS, 'The kind of delay'),
  { key: 'time', label: 'Time', group: G.delay, section: 'effects', min: 0, max: 16383, get: (d) => word(d, S.time, S.timeL), set: (d, v) => { putWord(d, S.time, S.timeL, v); put(d, S.timeNote, 0); }, cc: (v) => [[S.time, v >> 7], [S.timeL, v & 127]], format: (v) => `${Math.round(msOf(v))} ms`, parse: (t) => { const v = num(t); return v === null ? null : fromMs(/\ds|\d\s+s/i.test(t) ? v * 1000 : v); }, help: 'Time between the repeats. A change sets Tempo note to Off' },
  list('timeNote', 'Tempo note', S.timeNote, G.delay, 'effects', NOTES.map((t, i) => [i, t]), 'The time follows the tempo of the program', { reads: true }), ...stage('de', S.delay, DELAY, G.delay, 'A setting of this model'), knob('delayMix', 'Mix', S.delayMix, G.delay, 'effects', 'Level of the repeats'), place('delayPos', 87, G.delay, 'effects'),
  onoff('reverbOn', 'On', S.reverbOn, G.reverb, 'effects', 'Switches the reverb'), model('reverb', 'Model', S.reverb, G.reverb, 'effects', 'REVERBS', REVERBS, 'The kind of reverb'), knob('decay', 'Decay', S.decay, G.reverb, 'effects', 'How long the reverb lasts', { dynamic: (d) => ({ label: reverbSpring(d) ? 'Dwell' : 'Decay' }) }), knob('pre', 'Pre-delay', 40, G.reverb, 'effects', 'Time before the reverb starts', { dynamic: (d) => ({ hidden: reverbSpring(d) }) }), knob('revTone', 'Tone', 39, G.reverb, 'effects', 'How bright the reverb is'), knob('reverbLevel', 'Mix', S.reverbLevel, G.reverb, 'effects', 'Level of the reverb'), place('reverbPos', 41, G.reverb, 'effects'),

  onoff('wahOn', 'On', S.wahOn, G.wah, 'pedals', 'Switches the wah'), model('wah', 'Model', S.wah, G.wah, 'pedals', 'WAHS', WAHS, 'The kind of wah'), knob('wahPos', 'Position', 4, G.wah, 'pedals', 'Where the wah pedal is'),
  knob('vol', 'Position', 7, G.vol, 'pedals', 'Where the volume pedal is'), knob('volMin', 'Minimum', 46, G.vol, 'pedals', 'The level with the pedal at its lowest place'), place('volPos', 47, G.vol, 'pedals', { help: 'Before the amp, the pedal changes the distortion too' }),
  { key: 'pedals', label: 'Pedal 1 / Pedal 2', group: G.assign, section: 'pedals', options: [[0, 'Wah / Volume'], [1, 'Effect tweak / Volume'], [2, 'Wah and volume / Effect tweak']], control: 'list', get: (d) => { const v = get(d, 65); return v < 42 ? 0 : v < 86 ? 1 : 2; }, set: (d, v) => put(d, 65, [0, 64, 127][v]), cc: (v) => [[65, [0, 64, 127][v]]], help: 'What the two pedals change' },
  list('tweak', 'Effect tweak changes', 108, G.assign, 'pedals', range(19).map((i) => [i, `Setting ${i}`]), 'The setting of the Effect tweak knob and pedal', { dynamic: (d) => ({ options: tweakOptions(d) }) }),
  { key: 'tempo', label: 'Tempo', group: G.assign, section: 'pedals', min: 300, max: 2400, get: (d) => clampTo(word(d, S.tempo, S.tempoL), 300, 2400), set: (d, v) => putWord(d, S.tempo, S.tempoL, clampTo(v, 300, 2400)), cc: (v) => [[S.tempo, v >> 7], [S.tempoL, v & 127]], format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const v = num(t); return v === null ? null : clampTo(10 * v, 300, 2400); }, help: 'For the effects that follow the tempo', reads: true },
];
// While the amp is on Bypass, the unit has its cabinet off and takes no change of it.
for (const p of PARAMS) if (p.group === G.cab) p.dynamic = (d) => (get(d, S.ampBypass) > 63 ? { readOnly: true } : {});
for (const p of PARAMS) for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];

/** Highest value of the settings that choose something. The unit's own program ignores higher ones. */
export const LIMITS = [[S.amp, 106, 1], [S.cab, 46, 0], [S.stomp, 30, 0], [S.mod, 23, 0], [S.delay, 13, 0], [S.reverb, 14, 0], [S.wah, 7, 0], [S.mic, 3, 0], [S.modNote, 13, 0], [S.timeNote, 13, 0], [108, 18, 0], [S.gateThr, 96, 96]];
/** Seven-bit bytes, choices that the unit has. All other bytes stay as they are, also those without a control. */
export function clean(d0) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => (d0[i] ?? 0) & 127); for (const [n, top, or] of LIMITS) if (get(d, n) > top) put(d, n, or);
  const t = word(d, S.tempo, S.tempoL); if (t < 300 || t > 2400) putWord(d, S.tempo, S.tempoL, clampTo(t || 1200, 300, 2400)); return d;
}
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd();
export const setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; })); return d; };
/** A clean amp with a little reverb: values of the editor. */
export function initProgram(name = 'Init') {
  const d = new Uint8Array(SIZE).fill(32, 0, SET); setName(d, name);
  for (const [n, v] of [[4, 63], [5, 0], [7, 127], [9, 90], [S.amp, 14], [S.drive, 40], [S.bass, 64], [S.mid, 64], [S.treble, 64], [S.presence, 64], [S.volume, 90], [20, 10], [42, 28], [60, 36], [77, 65], [114, 64], [116, 64], [117, 64], [119, 64], [S.gateThr, 63], [24, 40], [33, 40], [34, 40], [35, 64], [85, 64], [S.reverbOn, 127], [S.reverb, 0], [S.decay, 50], [39, 64], [40, 20], [S.reverbLevel, 40], [41, 127], [47, 127], [52, 64], [53, 64], [54, 64], [56, 63], [57, 127], [87, 127], [S.cab, 7], [76, 30], [79, 64], [80, 64], [81, 64], [82, 64], [83, 64], [105, 64], [121, 127]]) put(d, n, v);
  putWord(d, S.modSpeed, S.modSpeedL, fromHz(0.8)); putWord(d, S.time, S.timeL, fromMs(400)); putWord(d, S.tempo, S.tempoL, 1200); return d;
}

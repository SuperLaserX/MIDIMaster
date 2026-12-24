// Akai MPC2000XL and MPC2000: the settings of a program (akai-mpc2k-files.js has the bytes), each with the texts and the
// range of the units' own pages, found by turning every field of OS 1.20 and 1.72 and watching the memory (docs/devices/akai-mpc2000xl.md).
import { noteName } from '../../core/music.js';
import { padLabel } from './drum-pads.js';
import { BODY, PROGRAM, NOTES, NAME, FIRST, NOTE_AT, NOTE_LEN, MIX_AT, MIX_LEN, PADS_AT, FX_AT, FX_LEN, REV_AT, REV_LEN, soundAt, soundName, putText } from './akai-mpc2k-files.js';

/** A01-D16, as its pads are named. */
export const PAD_NAMES = Array.from({ length: 64 }, (_, i) => 'ABCD'[i >> 4] + String((i & 15) + 1).padStart(2, '0'));
const PADS0 = [37, 36, 42, 82, 40, 38, 46, 44, 48, 47, 45, 43, 49, 55, 51, 53, 54, 69, 81, 80, 65, 66, 76, 77, 56, 62, 63, 64, 73, 74, 71, 39, 52, 57, 58, 59, 60, 61, 67, 68, 70, 72, 75, 78, 79, 35, 41, 50, ...Array.from({ length: 16 }, (_, i) => 83 + i)];
const FX0 = [208, 7, 0, 0, 99, 1, 20, 8, 29, 252, 50, 51, 2, 50, 60, 8, 5, 10, 20, 20, 50, 0, 0, 2, 15, 25, 0, 5, 65, 20, 30, 1, 5, 0, 0, 5, 99, 0, 244, 255, 12, 0, 0, 0, 0, 0, 0, 0, 2, 0, 79, 1, 79, 1, 0, 66, 79, 1, 0, 66, 79, 1, 0, 66, 50, 0, 99, 40, 0, 60, 0, 0];
const REV0 = [0, 0, 50, 0, 35, 0, 62, 51, 90, 50, 20, 0];
/** A new program as the unit makes it. decay: 5 on the XL, 0 on the MPC2000. */
export function newProgram(name, decay) {
  const d = new Uint8Array(PROGRAM); d[0] = 30; putText(d, 2, name); d.set([0, 136, 120, 12, 45, 0, 20, 206, 50, 0, FIRST, 64, 0, NOTE_LEN, 0], 19);
  for (let i = 0; i < NOTES; i++) { d.set([255, 0, 44, 0, 88, 0, 0, 0, 0, 0, 0, 0, decay, 0, 100, 0, 0, 0, 0, 100], NOTE_AT + NOTE_LEN * i); d.set([100, 50, 100], MIX_AT + MIX_LEN * i); putText(d, soundAt(i), ''); }
  d.set([MIX_LEN, 0], MIX_AT - 2); d.set([64, 0], PADS_AT - 2); d.set(PADS0, PADS_AT); d.set([2, 0, FX_LEN, 0], FX_AT - 4); d.set([4, 0, REV_LEN, 0], REV_AT - 4);
  for (let i = 0; i < 2; i++) d.set(FX0, FX_AT + FX_LEN * i); for (let i = 0; i < 4; i++) d.set(REV0, REV_AT + REV_LEN * i);
  return d;
}
export const noteText = (n) => `${n}/${noteName(n + 12)}`; // it calls note 60 C5
/** The pads that play a note. */
export const padsOf = (d, note) => PAD_NAMES.filter((_, i) => d[PADS_AT + i] === note);
export const labelOf = (d, i) => { const s = soundName(d, i), pads = padsOf(d, FIRST + i); return padLabel(pads.length ? pads.join(' ') : `Note ${FIRST + i}`, '', s, { sep: '/' }).label; };

const HZ = '10 11 13 14 16 18 20 22 25 28 32 36 40 45 50 56 63 70 80 90 100 110 130 140 160 180 200 220 250 280 320 360 400 450 500 560 630 700 800 900 1k0 1k1 1k3 1k4 1k6 1k8 2k0 2k2 2k5 2k8 3k2 3k6 4k0 4k5 5k0 5k6 6k3 7k0 8k0 9k0 10k 11k 13k 14k 16k 18k 20k'.split(' ');
export const hzOf = (i) => { const m = /^(\d+)k(\d?)$/.exec(HZ[i] ?? '20k'); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) * 100 : Number(HZ[i]); };
const freq = (a, b) => HZ.slice(a, b + 1).map((t, i) => [a + i, t]);
const plus = (v) => (v > 0 ? `+${v}` : String(v)), pan100 = (v) => (v === 50 ? 'MID' : v < 50 ? `L${50 - v}` : `R${v - 50}`), panS = (v) => (v === 0 ? 'MID' : v < 0 ? `L${-v}` : `R${v}`), tenth = (v) => (v / 10).toFixed(1);
const parsePan = (mid) => (t) => { const m = /^\s*([lrmc])\D*(\d*)/i.exec(t); return m ? mid + (/l/i.test(m[1]) ? -1 : /r/i.test(m[1]) ? 1 : 0) * Math.min(50, Number(m[2] || 0)) : null; };
const pick = (...l) => l.map((t, i) => [i, t]), OFFON = pick('OFF', 'ON'), s8 = (v) => (v << 24) >> 24;
const notesList = (none) => [[0, none], ...Array.from({ length: NOTES }, (_, i) => [FIRST + i, noteText(FIRST + i)])];
export const TYPES = [[0, 'PHASE SHIFT'], [256, 'FLANGE'], [512, 'CHORUS'], [1, 'ROTARY SPEAKERS'], [2, 'FMOD/AUTOPAN'], [3, 'PITCH SHIFT'], [4, 'PITCH+FEEDBACK']];
export const OUTS = pick('-', '1', '2', '3', '4', '5', '6', '7', '8'), PATHS = pick('-', 'M1', 'M2', 'R1', 'R2');

/** The list a sound is picked from: everything seen in this session, in a fixed order. */
export const listed = (cur, d) => { for (let i = 0; i < NOTES; i++) see(cur, soundName(d, i)); return cur.names; };
export const see = (cur, name) => { const k = name.toLowerCase(); let i = cur.names.findIndex((x) => x.toLowerCase() === k); if (i < 0) i = cur.names.push(name) - 1; return i; };

/** All settings of a program. cur: { note, names }. */
export function programParams(cur) {
  const out = [];
  const P = (section, group, key, label, offset, o = {}) => { const p = { section, group, key, label, offset, size: 1, min: 0, max: 100, ...o }; if (o.signed) { p.signed = undefined; p.get ??= (d) => s8(d[offset]); p.set ??= (d, v) => { d[offset] = v & 255; }; p.format ??= plus; p.bipolar = true; } out.push(p); return p; };
  const W = (section, group, key, label, at, o) => P(section, group, key, label, at, { size: 2, get: (d) => { const v = d[at] | (d[at + 1] << 8); return o.min < 0 ? (v << 16) >> 16 : v; }, set: (d, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; }, ...o });

  // ---- one note
  for (let i = 0; i < NOTES; i++) {
    const at = NOTE_AT + NOTE_LEN * i + 1, note = FIRST + i, show = (f) => (d) => (cur.note !== i ? { hidden: true } : f?.(d) ?? {});
    const N = (group, key, label, o, help, more = {}, dyn = null) => P('note', group, `${key}_${note}`, label, at + o, { help, ...more, dynamic: show(dyn) });
    const mode = (d) => d[at], sw = (d) => ({ hidden: mode(d) < 2 });
    P('note', 'Sound', `sound_${note}`, 'Sound', soundAt(i), { size: NAME, max: 4095, options: [[0, 'OFF']], control: 'list', help: 'The sound this note plays, by its name', get: (d) => see(cur, soundName(d, i)), set: (d, v) => { putText(d, soundAt(i), cur.names[v] ?? ''); }, dynamic: show((d) => ({ options: listed(cur, d).map((n, k) => [k, n || 'OFF']) })) });
    N('Sound', 'mode', 'Mode', 0, 'What else the note plays', { max: 3, options: pick('NORMAL', 'SIMULT', 'VEL SW', 'DCY SW') });
    N('Sound', 'also1', 'Also play note', 2, 'The note played with it, or in its place', { max: 98, options: notesList('--/OFF') }, (d) => ({ hidden: !mode(d), label: mode(d) === 1 ? 'Also play note' : 'Use note' }));
    N('Sound', 'over1', 'If over', 1, 'Above this velocity or decay "Use note" plays in its place', { max: 126, input: 'number' }, sw);
    N('Sound', 'also2', 'Also play note 2', 4, 'The second note', { max: 98, options: notesList('--/OFF') }, (d) => ({ hidden: !mode(d), label: mode(d) === 1 ? 'Also play note 2' : 'Use note 2' }));
    N('Sound', 'over2', 'If over 2', 3, 'Above this the second note plays in its place; higher than the first', { max: 127, input: 'number' }, (d) => ({ hidden: mode(d) < 2, min: Math.min(127, d[at + 1] + 1) }));
    N('Sound', 'overlap', 'Voice overlap', 5, 'POLY lets hits ring on, MONO cuts the last one, NOTE OFF stops with the note. A looped sound is always NOTE OFF', { max: 2, options: pick('POLY', 'MONO', 'NOTE OFF') });
    N('Sound', 'mute1', 'Mutes off', 6, 'A note this one cuts off, as a closed hi-hat does an open one', { max: 98, options: notesList('--/OFF') });
    N('Sound', 'mute2', 'Mutes off 2', 7, 'A second note this one cuts off', { max: 98, options: notesList('--/OFF') });
    W('note', 'Pitch', `tune_${note}`, 'Tune', at + 8, { min: -240, max: 240, format: plus, bipolar: true, help: 'Tenths of a semitone', dynamic: show() });
    N('Pitch', 'vpitch', 'Velo>Pitch', 23, 'How velocity moves the pitch', { min: -120, max: 120, signed: true });
    N('Envelope', 'attack', 'Attack', 10, 'Attack time'); N('Envelope', 'decay', 'Decay', 11, 'Decay time');
    N('Envelope', 'dcymd', 'Dcy md', 12, 'END: the decay ends with the sound. START: it starts with the note', { max: 1, options: pick('END', 'START') });
    N('Filter', 'freq', 'Freq', 13, 'Filter frequency'); N('Filter', 'reson', 'Reson', 14, 'Resonance', { max: 15 });
    N('Filter', 'fattack', 'Env attack', 15, 'Attack of the filter envelope'); N('Filter', 'fdecay', 'Env decay', 16, 'Decay of the filter envelope'); N('Filter', 'famount', 'Env amount', 17, 'How far the envelope opens the filter');
    N('Velocity', 'vlevel', 'Velo>Level', 18, 'How velocity changes the level'); N('Velocity', 'vattack', 'Velo>Attack', 19, 'How velocity changes the attack'); N('Velocity', 'vstart', 'Velo>Start', 20, 'How velocity moves the start of the sound'); N('Velocity', 'vfreq', 'Velo>Freq', 21, 'How velocity opens the filter');
    N('Note Variation', 'slider', 'Parameter', 22, 'What the NOTE VARIATION slider and recorded variations change for this note', { max: 3, options: pick('TUNING', 'DECAY', 'ATTACK', 'FILTER') });
  }
  // ---- the mixer, a table
  for (let i = 0; i < NOTES; i++) {
    const at = MIX_AT + MIX_LEN * i, note = FIRST + i, M = (key, label, o, help, more = {}) => P('mixer', 'Mixer', `${key}_${note}`, label, at + o, { help, ...more });
    M('vol', 'Volume', 0, 'Volume in the stereo mix'); M('pan', 'Pan', 1, 'Place in the stereo mix', { format: pan100, parse: parsePan(50), bipolar: true });
    M('ivol', 'Indiv volume', 2, 'Volume at the individual output'); M('out', 'Indiv out', 3, 'Individual output. A stereo sound takes a pair (1/2, 3/4 ...)', { max: 8, options: OUTS, get: (d) => Math.min(8, d[at + 3] & 127), set: (d, v) => { d[at + 3] = (d[at + 3] & 128) | v; } });
    M('follow', 'Follow stereo', 3, 'The individual output follows volume and pan of the stereo mix', { max: 1, options: pick('NO', 'YES'), control: 'switch', get: (d) => d[at + 3] >> 7, set: (d, v) => { d[at + 3] = (d[at + 3] & 127) | (v << 7); } });
    M('send', 'FX send', 4, 'How much goes to the effect'); M('path', 'FX path', 5, 'M1, M2: multi effects. R1, R2: reverbs', { max: 4, options: PATHS });
  }
  // ---- the pads
  PAD_NAMES.forEach((n, i) => P('pads', `Bank ${n[0]}`, `pad_${n}`, n, PADS_AT + i, { min: FIRST, max: 98, options: notesList('').slice(1), help: `The note pad ${n} plays in this program` }));
  // ---- note variation slider, MIDI
  P('slider', 'NOTE VARIATION slider', 'svNote', 'Assign note', 19, { max: 98, options: notesList('OFF'), help: 'The note the slider changes' });
  for (const [key, label, at, o] of [['Tune', 'Tuning', 20, { min: -120, max: 120, signed: true }], ['Decay', 'Decay', 22, {}], ['Attack', 'Attack', 24, {}], ['Filter', 'Filter', 26, { min: -50, max: 50, signed: true }]]) for (const [k, t] of [[0, 'Low'], [1, 'High']]) P('slider', `${label} range`, `sv${key}${t}`, t, at + k, { ...o, help: `${label} with the slider at its ${k ? 'top' : 'bottom'}` });
  P('slider', 'MIDI', 'program', 'MIDI program', 28, { max: 127, bias: undefined, options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]), help: 'The program change that picks this program' });
  // ---- two multi effects, each with a reverb
  for (let n = 0; n < 2; n++) {
    const sec = `fx${n + 1}`, b = FX_AT + FX_LEN * n, F = (group, key, label, o, help, more = {}) => P(sec, group, `${sec}_${key}`, label, b + o, { max: 99, help, ...more }), F16 = (group, key, label, o, more) => W(sec, group, `${sec}_${key}`, label, b + o, more);
    const gain = { min: -37, max: 12, signed: true, format: (v) => (v <= -37 ? '-∞ dB' : `${plus(v)} dB`) }, type = (d) => d[b + 22] | (d[b + 23] << 8), forType = (...l) => (d) => ({ hidden: !l.includes(type(d)) }), rate = { format: (v) => `${tenth(v)} Hz` }, panO = { min: -50, max: 50, signed: true, format: panS, parse: parsePan(0) }, fb = { min: -50, max: 50, signed: true }, ms = { unit: 'ms', format: (v) => `${v} ms` };
    for (const [bit, key, label] of [[0, 'offAll', 'All'], [5, 'offDist', 'Distortion'], [4, 'offFilt', 'EQ'], [3, 'offMod', 'Modulation'], [2, 'offEcho', 'Echo'], [1, 'offRev', 'Reverb']]) P(sec, 'On / off', `${sec}_${key}`, label, b + 69, { max: 1, options: OFFON, control: 'switch', help: bit ? `${label} of this effect` : 'The whole effect', get: (d) => (d[b + 69] >> bit & 1) ^ 1, set: (d, v) => { d[b + 69] = (d[b + 69] & ~(1 << bit)) | ((v ^ 1) << bit); } });
    F('On / off', 'patch', 'Patch', 70, 'The order of modulation, echo and reverb', { max: 2, options: pick('MOD/ECHO>REV', 'REV>MOD/ECHO', 'MOD/ECHO+REV') });
    F16('Ring modulator / distortion', 'ring', 'Ring mod freq', 0, { min: 0, max: 5000, format: (v) => `${v} Hz`, help: 'Frequency of the ring modulator' }); F('Ring modulator / distortion', 'ringDepth', 'Ring mod depth', 2, 'Depth of the ring modulator', { format: (v) => `${v}%` }); F('Ring modulator / distortion', 'dist', 'Dist gain', 3, 'Distortion'); F('Ring modulator / distortion', 'distLevel', 'Dist level', 4, 'Level after the distortion');
    for (const [k, label, f, lo, hi, g, q] of [['low', 'Low', 6, 4, 34, 7], ['mid1', 'Mid 1', 11, 12, 56, 12, 13], ['mid2', 'Mid 2', 8, 12, 56, 9, 10], ['high', 'High', 14, 34, 64, 15]]) { F(`M${n + 1} EQ`, `${k}F`, `${label} freq`, f, `Frequency of the ${label} band`, { min: lo, max: hi, options: freq(lo, hi), control: 'list' }); F(`M${n + 1} EQ`, `${k}G`, `${label} gain`, g, `Gain of the ${label} band`, gain); if (q) F(`M${n + 1} EQ`, `${k}Q`, `${label} Q`, q, `Width of the ${label} band`); }
    F(`M${n + 1} EQ sweep`, 'sw1', 'Mid 1 speed', 18, 'Speed of the sweep of Mid 1', rate); F(`M${n + 1} EQ sweep`, 'sw1d', 'Mid 1 depth', 19, 'Depth of the sweep of Mid 1'); F(`M${n + 1} EQ sweep`, 'sw2', 'Mid 2 speed', 16, 'Speed of the sweep of Mid 2', rate); F(`M${n + 1} EQ sweep`, 'sw2d', 'Mid 2 depth', 17, 'Depth of the sweep of Mid 2');
    P(sec, 'Modulation', `${sec}_type`, 'Type', b + 22, { size: 2, max: 512, options: TYPES, help: 'The kind of modulation', get: type, set: (d, v) => { d[b + 22] = v & 255; d[b + 23] = v >> 8; } });
    const M = (key, label, o, help, more, ...t) => F('Modulation', key, label, o, help, { ...more, dynamic: forType(...t) }), M16 = (key, label, o, more, ...t) => F16('Modulation', key, label, o, { ...more, dynamic: forType(...t) }), three = [0, 256, 512];
    M('mSpeed', 'Speed', 24, 'Speed', rate, ...three); M('mDepth', 'Depth', 25, 'Depth', {}, ...three); M('mFeed', 'Feedback', 26, 'Feedback', fb, ...three);
    M('rot1', 'Speed 1', 27, 'Slow speed', rate, 1); M('rot2', 'Speed 2', 28, 'Fast speed', rate, 1); M('rotAcc', 'Acceleration', 29, 'Time from one speed to the other', { format: (v) => `${tenth(v)} s` }, 1); M('rotDepth', 'Depth', 30, 'Depth', {}, 1); M('rotCC', 'MIDI control #', 31, 'The controller that switches the speed', { max: 127, control: 'cc' }, 1);
    M('fmSpeed', 'F-mod speed', 32, 'Speed of the frequency modulation', rate, 2); M('fmDepth', 'F-mod depth', 33, 'Its depth', {}, 2); M('fmFeed', 'F-mod feedback', 34, 'Its feedback', {}, 2); M('apSpeed', 'Autopan speed', 35, 'Speed of the autopan', rate, 2); M('apDepth', 'Autopan depth', 36, 'Its depth', {}, 2); M('apMode', 'Autopan mode', 37, 'PAN, one way, or a tremolo', { max: 3, options: pick('PAN', 'L>R', 'R>L', 'TERM') }, 2);
    const semis = { min: -12800, max: 12800, input: 'number', format: (v) => (v / 256).toFixed(2), bipolar: true, help: 'Semitones; typed in steps of 1/256' };
    M16('tuneL', 'Tune left', 38, semis, 3, 4); M16('tuneR', 'Tune right', 40, semis, 3, 4); M16('pDelL', 'Delay left', 42, { min: 0, max: 275, ...ms, help: 'Delay of the left side' }, 4); M16('pDelR', 'Delay right', 44, { min: 0, max: 275, ...ms, help: 'Delay of the right side' }, 4); M('pFbL', 'Feedback left', 46, 'Feedback of the left side', {}, 4); M('pFbR', 'Feedback right', 47, 'Feedback of the right side', {}, 4);
    const echo = (...l) => (d) => ({ hidden: !l.includes(d[b + 48]) }), E = (key, label, o, help, more, ...t) => F('Echo', key, label, o, help, { ...more, ...(t.length ? { dynamic: echo(...t) } : {}) }), E16 = (key, label, o, max, ...t) => F16('Echo', key, label, o, { min: 0, max, ...ms, help: 'Time between repeats', dynamic: echo(...t) }), hf = { min: 20, max: 66, options: freq(20, 66), control: 'list' };
    E('eType', 'Type', 48, 'The kind of echo', { max: 3, options: pick('MONO LEFT', 'MONO L+R', 'XOVER L&R', 'STEREO') }); E('eOffset', 'L/R delay offset', 49, 'How far the sides stand apart', { min: -50, max: 50, signed: true, format: (v) => `${plus(v)}%` }, 1);
    E16('eDelay', 'Delay', 50, 670, 0, 1); E16('eDelayX', 'Delay', 52, 335, 2); E('eFeed', 'Feedback', 54, 'Feedback', { format: (v) => `${v}%` }, 0, 1, 2); E('eHF', 'HF damping', 55, 'Takes the highs off the repeats', hf, 0, 1, 2);
    E16('eDelL', 'Delay left', 56, 335, 3); E('eFeedL', 'Feedback left', 58, 'Feedback of the left side', {}, 3); E('eHFL', 'HF damping left', 59, 'Takes the highs off the left side', hf, 3); E16('eDelR', 'Delay right', 60, 335, 3); E('eFeedR', 'Feedback right', 62, 'Feedback of the right side', {}, 3); E('eHFR', 'HF damping right', 63, 'Takes the highs off the right side', hf, 3);
    F('Effect mixer', 'direct', 'Direct signal', 5, 'Whether the sound without effect is mixed in', { max: 1, options: OFFON, control: 'switch' }); F('Effect mixer', 'dLevel', 'Dist/EQ level', 20, 'Level of distortion and EQ'); F('Effect mixer', 'dPan', 'Dist/EQ pan', 21, 'Their place', panO); F('Effect mixer', 'eLevel', 'Mod/Echo level', 64, 'Level of modulation and echo'); F('Effect mixer', 'ePan', 'Mod/Echo pan', 65, 'Their place', panO); F('Effect mixer', 'eWidth', 'Mod/Echo width', 66, 'Their stereo width'); F('Effect mixer', 'rLevel', 'Reverb level', 67, 'Level of the reverb'); F('Effect mixer', 'rPan', 'Reverb pan', 68, 'Its place', panO);
  }
  for (let r = 0; r < 4; r++) {
    const own = r > 1, sec = own ? 'reverb' : `fx${r + 1}`, group = own ? `REVERB ${r - 1}` : 'Reverb', b = REV_AT + REV_LEN * r, R = (key, label, o, help, more = {}) => P(sec, group, `rev${r}_${key}`, label, b + o, { max: 99, help, ...more }), room = (d) => ({ hidden: d[b] > 3 }), gated = (d) => ({ hidden: d[b] < 4 }); // gated and reverse have a time of their own and no damping
    if (own) R('on', 'Reverb', 1, 'The whole reverb', { max: 1, options: OFFON, control: 'switch', get: (d) => d[b + 1] ^ 1, set: (d, v) => { d[b + 1] = v ^ 1; } });
    R('type', 'Type', 0, 'The kind of room', { max: 6, options: pick('LARGE HALL', 'SMALL HALL', 'LARGE ROOM', 'SMALL ROOM', 'GATED 1', 'GATED 2', 'REVERSE') });
    R('pre', 'Predelay', 2, 'Time before it starts', { max: 90, format: (v) => `${v} ms` }); R('time', 'Time', 7, 'Its length', { dynamic: room }); R('gtime', 'Time', 9, 'Its length', { dynamic: gated }); R('diffuse', 'Diffuse', 8, 'How dense it is'); R('near', 'Near', 4, 'Near reflections', { dynamic: room });
    R('lf', 'LF damping', 5, 'Takes lows off', { max: 40, options: freq(0, 40), control: 'list', dynamic: room }); R('hf', 'HF damping', 6, 'Takes highs off', { min: 40, max: 66, options: freq(40, 66), control: 'list', dynamic: room });
    if (own) { R('level', 'Level', 10, 'Level in the mix'); R('pan', 'Pan', 11, 'Place in the mix', { min: -50, max: 50, signed: true, format: panS, parse: parsePan(0) }); }
  }
  return out;
}
/** Bytes that no page shows; always as the unit makes them: marks, zeros, and in the reverbs of M1 and M2 the level and pan that R1 and R2 have (M1 and M2 have their own mixer). */
export const UNSHOWN = [0, 1, 18, 29, 30, 31, 32, 33, MIX_AT - 2, MIX_AT - 1, PADS_AT - 2, PADS_AT - 1, ...[0, 1, 2, 3].map((i) => FX_AT - 4 + i), FX_AT + 71, FX_AT + 143, ...[0, 1, 2, 3].map((i) => REV_AT - 4 + i), ...[0, 1, 2, 3].flatMap((r) => [REV_AT + 12 * r + 3, ...(r < 2 ? [1, 10, 11].map((k) => REV_AT + 12 * r + k) : [])]), ...Array.from({ length: NOTES }, (_, i) => NOTE_AT + NOTE_LEN * i)];
export { BODY };

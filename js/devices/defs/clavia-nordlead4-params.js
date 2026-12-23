// Nord Lead 4: the controls of a program and of a performance. Lists follow the panel's lamps and the OS, texts are its
// display strings (docs/devices/clavia-nordlead4.md). Data layout: clavia-nordlead4-core.js.
import { range } from './clavia-nordlead4-core.js';
import { D, chordOf, setChord } from './clavia-nordlead4-data.js';

export const SLOTS = ['A', 'B', 'C', 'D'];
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

// ---- display texts
export const ten = (v) => { const x = Math.floor(v * 100 / 127); return `${Math.floor(x / 10)}.${x % 10}`; };
const orInf = (v) => (v === 127 ? 'Inf' : ten(v));
export const aroundTen = (v) => { const x = Math.floor(Math.abs(v - 60) * 10 / 6), s = v < 60 ? '-' : ''; return x >= 100 ? `${s}10` : `${s}${Math.floor(x / 10)}.${x % 10}`; };
export const semis = (v) => String(v - 60);
export const cents = (v) => String(Math.sign(v - 60) * Math.round(Math.abs(v - 60) * 5 / 6) || 0);
export const LFO_CLOCK = ['4b', '4bt', '2b', '2bt', '1', '1t', '2', '2t', '4', '4t', '8', '8t', '16', '16t', '32', '32t', '64', 'PAt'];
export const ARP_CLOCK = ['2', '2t', '4', '4t', '8', '8t', '16', '16t', '32', 'PAt'];
export const DELAY_CLOCK = ['2', '4d', '2t', '4S', '4', '8d', '4t', '8S', '8', '16d', '8t', '16S', '16', '16t', '32', '32t', '64'];
/** A note length as the unit writes it, in words. */
export const lengthText = (t) => { if (t === 'PAt') return 'Pattern'; const m = /^(\d+)(b?)([tdS]?)$/.exec(t); return `${m[2] ? `${m[1]} bars` : `1/${m[1]}`}${{ t: ' triplets', d: ' dotted', S: ' swing', '': '' }[m[3]]}`; };
export const BENDS = ['Off', '1', '2', '3', '4', '5', '7', '10', '12', '24', '48', 'Down 12, up 2', 'Down 24, up 2'];

/** The wavetables in the OS's order: the letter its display shows and its own names; the number counts within a letter. */
const WAVE_NAMES = [
  ['o', 'Organ 1', 'Organ 2', 'Organ 3', 'Organ 4', 'Organ 5', 'Organ 6', 'Organ 7', 'Organ 8', 'Organ 9'], ['P', 'EP 1', 'EP 2'], ['b', 'Tine', 'Bar', 'Bell'],
  ['A', 'Saw spectra 1', 'Saw spectra 2', '2nd spectra', '3rd spectra', '4th spectra', '6th spectra'], ['E', 'Sting', 'High density', 'No mid'], ['d', '32 flat', '64 flat'], ['E', 'Box', 'Triplets'],
  ['A', 'Soft bright'], ['P', 'Clav'], ['d', 'DX 1', 'DX 2', 'DX 3'], ['A', 'Saw without fundamental'], ['d', 'Ice 1', 'Ice 2'], ['P', 'Soft clav'], ['E', 'Bright', 'High flat', 'Linear'], ['d', 'FM organ'],
  ['C', '12-string guitar'], ['A', 'Chirp saw'], ['C', 'Horns C2', 'Clarinet V3', 'Clarinet V8'], ['P', 'Rhodes 1', 'Rhodes 2'], ['C', 'Tenor sax A2', 'Tenor sax C3', 'Tenor sax C4', 'Trombone E2', 'Muted trumpet 1', 'Muted trumpet 2'],
  ['E', 'AI 0', 'AI 5', 'AI 10', 'Chrome 0', 'Chrome 5', 'Chrome 10', 'Crude 10', 'Crush 0', 'Crush 5', 'Crush 10', 'Drive 0', 'Drive 10', 'Throat 0', 'Throat 5', 'Throat 10'], ['C', 'Electric 5'],
  ['E', 'Frozen 0', 'Frozen 5', 'Frozen 10', 'Mouth 0', 'Mouth 5', 'Mouth 10', 'Vulgar 10'], ['C', 'Alto sax C4', 'Clarinet C4', 'Muted trumpet C4', 'Oboe C4', 'Trombone C4'],
  ['F', 'AAA', 'EEE', 'III', 'OOO', 'UUU', 'YYY', 'AO', 'AE', 'OE', 'High YYY'], ['C', 'Cello'], ['A', 'Half-wave sine', 'Half-wave triangle', 'Shark tooth', 'Sine 3', 'Whole-wave sine'],
];
const KINDS = { A: 'Analog', b: 'Bell', C: 'Classic', d: 'Digital', E: 'Electric', F: 'Formant', o: 'Organ', P: 'Piano' };
export const WAVETABLES = (() => { const n = {}; return WAVE_NAMES.flatMap(([l, ...names]) => names.map((name) => { n[l] = (n[l] || 0) + 1; return [`${l}${n[l]}`, name, KINDS[l]]; })); })();
/** 97 and above: the OS has no waveform there. */
const NO_WAVE = WAVETABLES.length;
const waveList = [...WAVETABLES.map(([t, n, k], i) => [i, `${t}  ${n === k || n.startsWith(k) ? n : `${n} (${k.toLowerCase()})`}`]), [NO_WAVE, 'None']];
export const PATTERNS = [['E', 'Elementary', 14], ['S', 'Straight', 13], ['G', 'Groove', 8], ['b', 'Back beat', 11], ['o', 'Odd meter', 9], ['F', 'Fill', 5]].flatMap(([l, name, n]) => range(n).map((i) => `${l}.${i + 1}  ${name} ${i + 1}`));

export const LFO2_WAVES = ['Square', 'Inverted sawtooth', 'Sawtooth', 'Smooth random', 'Stepped random', 'Triangle'];
export const LFO1_WAVES = ['Square', 'Inverted sawtooth, speeds up', 'Sawtooth 1, drops fast', 'Sawtooth 2, drops slower', 'Inverted sawtooth 2, speeds up slower', 'Triangle'];
export const LFO1_DEST = ['Filter', 'Osc Mod', 'Osc Mix', 'Osc 2', 'AM', 'Pulse Width'], LFO2_DEST = ['Filter', 'Osc Mod', 'Osc 1', 'Osc 1+2', 'Osc 2', 'Pan', 'FX'];
export const MOD_DEST = ['Osc Mix', 'Osc Mod', 'Osc 1', 'Osc 1+2', 'Osc 2', 'FX', 'LFO 2 Amount'];
export const WAVES = ['Triangle', 'Sawtooth', 'Pulse 50% (PWM)', 'Pulse 33%', 'Pulse 10%'];
export const OSC_MOD = ['Off', 'FM 1', 'FM 2', 'FM 3', 'Soft sync', 'Hard sync'];
export const FILTERS = ['LP12', 'LP24', 'LP48', 'BP', 'HP', 'Ladder M', 'Ladder TB'];
export const EFFECTS = ['Crush', 'Compressor', 'Drive', 'Talk 1', 'Talk 2', 'Comb'];
export const REVERBS = ['0, not on the panel', 'Room', 'Stage', 'Hall'];
export const IMPULSES = ['1', '2', '3', '4 (buttons 1+2)', '5 (buttons 2+3)', '6 (buttons 1+3)', '7 (buttons 1+2+3)'];

const fx = (id) => D.nS + id;
const G = { voice: 'Voice', chord: 'Chord Memory', vib: 'Vibrato and Bend', osc1: 'Oscillator 1', osc2: 'Oscillator 2', mod: 'Oscillator Mod and Mix', filter: 'Filter', fenv: 'Filter Envelope', amp: 'Amp Envelope', lfo1: 'LFO 1', lfo2: 'LFO 2', menv: 'Mod Envelope', arp: 'Arpeggiator', pat: 'Pattern', fx: 'Effect', space: 'Delay / Reverb' };
/** The fields of a sound: [tab, field, key, label, group, list or display text, more]. */
const lengths = (list) => named(list.map(lengthText));
const NOISE = 5, WAVETABLE = 5, SYNC = OFF_ON;
const when = (test) => (d) => (test(d) ? {} : { hidden: true });
const FIELDS = [
  ['sound', 26, 'wave1', 'Waveform', G.osc1, named([...WAVES, 'Wavetable', 'Sine']), { relayout: true }],
  ['sound', 28, 'wavetable', 'Wavetable', G.osc1, waveList, { dynamic: when((d) => d[26] === WAVETABLE) }],
  ['sound', 30, 'wave2', 'Waveform', G.osc2, named([...WAVES, 'Noise', 'Sine']), { relayout: true }],
  ['sound', 31, 'semi', 'Semi Tones', G.osc2, semis, { dynamic: when((d) => d[30] !== NOISE) }],
  ['sound', 32, 'fine', 'Fine Tune', G.osc2, cents, { unit: 'cents', dynamic: when((d) => d[30] !== NOISE) }],
  ['sound', 29, 'track2', 'Keyboard Track', G.osc2, named(['On', 'Off']), { dynamic: when((d) => d[30] !== NOISE) }],
  ['sound', 74, 'noiseFreq', 'Noise Freq', G.osc2, semis, { dynamic: when((d) => d[30] === NOISE) }],
  ['sound', 75, 'noiseRes', 'Noise Res', G.osc2, ten, { dynamic: when((d) => d[30] === NOISE) }],
  ['sound', 73, 'noiseTrack', 'Noise Keyboard Track', G.osc2, named(['On', 'Off']), { dynamic: when((d) => d[30] === NOISE) }],
  ['sound', 33, 'oscMod', 'Osc Mod', G.mod, named(OSC_MOD), {}],
  ['sound', 34, 'oscModAmount', 'Osc Mod Amount', G.mod, ten, { help: 'How far oscillator 2 modulates oscillator 1; with sync, the pitch of oscillator 1' }],
  ['sound', 35, 'mix', 'Osc Mix', G.mod, ten, { help: '0: oscillator 1 only, 10: oscillator 2 only' }],
  ['sound', 45, 'filterType', 'Type', G.filter, named(FILTERS), {}],
  ['sound', 50, 'freq', 'Freq', G.filter, ten, {}],
  ['sound', 51, 'resonance', 'Resonance', G.filter, ten, {}],
  ['sound', 49, 'drive', 'Drive', G.filter, ten, {}],
  ['sound', 46, 'track', 'Keyboard Track', G.filter, named(['Off', '1/3', '2/3', '1']), {}],
  ['sound', 41, 'fAttack', 'Attack', G.fenv, ten, {}],
  ['sound', 42, 'fDecay', 'Decay', G.fenv, ten, {}],
  ['sound', 43, 'fSustain', 'Sustain', G.fenv, ten, {}],
  ['sound', 44, 'fRelease', 'Release', G.fenv, ten, {}],
  ['sound', 52, 'filterEnv', 'Amount', G.fenv, aroundTen, {}],
  ['sound', 47, 'fVelocity', 'Velocity', G.fenv, OFF_ON, { help: 'Velocity sets how far the envelope moves the filter' }],
  ['sound', 36, 'aAttack', 'Attack', G.amp, ten, {}],
  ['sound', 37, 'aDecay', 'Decay', G.amp, ten, {}],
  ['sound', 38, 'aSustain', 'Sustain', G.amp, ten, {}],
  ['sound', 39, 'aRelease', 'Release', G.amp, ten, {}],
  ['sound', 40, 'aVelocity', 'Velocity', G.amp, OFF_ON, {}],
  ['sound', 53, 'level', 'Output Level', G.amp, ten, {}],
  ['sound', 1, 'mode', 'Mode', G.voice, named(['Poly', 'Legato', 'Mono']), {}],
  ['sound', 54, 'unison', 'Unison', G.voice, named(['Off', '1: one more voice', '2: two more voices', '3: three more voices']), {}],
  ['sound', 2, 'glide', 'Glide', G.voice, ten, {}],
  ['sound', 0, 'octave', 'Octave Shift', G.voice, range(5).map((v) => [v, signed(v - 2)]), {}],
  ['sound', 69, 'holdOn', 'Hold Enable', G.voice, OFF_ON, { help: 'The slot follows the Hold button' }],
  ['sound', 3, 'vibrato', 'Vibrato', G.vib, named(['Off', 'After 0.5 s', 'After 1 s', 'Mod wheel']), {}],
  ['sound', 71, 'bend', 'Bend Range', G.vib, BENDS.map((l, i) => [i, i && i < 11 ? `${l} semitone${i > 1 ? 's' : ''}` : l]), {}],
  ['sound', 55, 'chordOn', 'Chord', G.chord, OFF_ON, {}],

  ['mod', 60, 'arpMode', 'LFO 1 Section', G.arp, named(['LFO 1', 'Arpeggiator']), { help: 'The unit has one or the other: the arpeggiator stops LFO 1' }],
  ['mod', 61, 'arpOn', 'Run', G.arp, OFF_ON, {}],
  ['mod', 63, 'arpDir', 'Direction', G.arp, named(['Up', 'Down', 'Up / Down', 'Random', 'Poly']), { help: 'Poly plays the whole chord each time' }],
  ['mod', 62, 'arpRange', 'Range', G.arp, named(['1 octave', '2 octaves', '3 octaves', '4 octaves']), {}],
  ['mod', 67, 'arpSync', 'Master Clock', G.arp, SYNC, { relayout: true }],
  ['mod', 66, 'arpRate', 'Rate', G.arp, ten, { help: '30 to 300 BPM; the unit shows only 0 to 10', dynamic: when((d) => !d[67]) }],
  ['mod', 68, 'arpDivision', 'Note Length', G.arp, lengths(ARP_CLOCK), { dynamic: when((d) => d[67]) }],
  ['mod', 64, 'arpKbs', 'Keyboard Sync', G.arp, OFF_ON, {}],
  ['mod', 65, 'arpImp', 'Impulse Sync', G.arp, OFF_ON, { help: 'An Impulse Morph button starts it again' }],
  ['mod', 4, 'lfo1Wave', 'Waveform', G.lfo1, named(LFO1_WAVES), {}],
  ['mod', 5, 'lfo1Dest', 'Destination', G.lfo1, named(LFO1_DEST), {}],
  ['mod', 10, 'lfo1Sync', 'Master Clock', G.lfo1, SYNC, { relayout: true }],
  ['mod', 8, 'lfo1Rate', 'Rate', G.lfo1, ten, { dynamic: when((d) => !d[10]) }],
  ['mod', 11, 'lfo1Division', 'Note Length', G.lfo1, lengths(LFO_CLOCK), { dynamic: when((d) => d[10]) }],
  ['mod', 9, 'lfo1Amount', 'Amount', G.lfo1, aroundTen, {}],
  ['mod', 6, 'lfo1Kbs', 'Keyboard Sync', G.lfo1, OFF_ON, {}],
  ['mod', 7, 'lfo1Imp', 'Impulse Sync', G.lfo1, OFF_ON, { help: 'An Impulse Morph button starts it again' }],
  ['mod', 12, 'lfo2Wave', 'Waveform', G.lfo2, named(LFO2_WAVES), {}],
  ['mod', 13, 'lfo2Dest', 'Destination', G.lfo2, named(LFO2_DEST), {}],
  ['mod', 18, 'lfo2Sync', 'Master Clock', G.lfo2, SYNC, { relayout: true }],
  ['mod', 16, 'lfo2Rate', 'Rate', G.lfo2, ten, { dynamic: when((d) => !d[18]) }],
  ['mod', 19, 'lfo2Division', 'Note Length', G.lfo2, lengths(LFO_CLOCK), { dynamic: when((d) => d[18]) }],
  ['mod', 17, 'lfo2Amount', 'Amount', G.lfo2, aroundTen, {}],
  ['mod', 14, 'lfo2Kbs', 'Keyboard Sync', G.lfo2, OFF_ON, {}],
  ['mod', 15, 'lfo2Imp', 'Impulse Sync', G.lfo2, OFF_ON, { help: 'An Impulse Morph button starts it again' }],
  ['mod', 20, 'mAttack', 'Attack', G.menv, ten, {}],
  ['mod', 21, 'mDecay', 'Decay', G.menv, orInf, { dynamic: (d) => (d[24] ? { label: 'Release' } : {}) }],
  ['mod', 24, 'mRelMode', 'Envelope', G.menv, named(['Attack, decay', 'Attack, release']), { relayout: true }],
  ['mod', 23, 'mDest', 'Destination', G.menv, named(MOD_DEST), {}],
  ['mod', 22, 'mAmount', 'Amount', G.menv, aroundTen, {}],
  ['mod', 25, 'mImp', 'Impulse Sync', G.menv, OFF_ON, { help: 'An Impulse Morph button starts it again' }],
  ['mod', 72, 'pattern', 'Pattern', G.pat, named(PATTERNS), {}],

  ['fx', fx(8), 'fxOn', 'On', G.fx, OFF_ON, {}],
  ['fx', fx(9), 'fxType', 'Type', G.fx, named(EFFECTS), {}],
  ['fx', fx(10), 'fxAmount', 'Amount', G.fx, ten, {}],
  ['fx', fx(0), 'spaceOn', 'On', G.space, OFF_ON, {}],
  ['fx', fx(11), 'spaceType', 'Effect', G.space, named(['Delay', 'Reverb']), { relayout: true }],
  ['fx', fx(4), 'spaceMix', 'Dry / Wet', G.space, ten, {}],
  ['fx', fx(1), 'delaySync', 'Master Clock', G.space, SYNC, { relayout: true, dynamic: when((d) => !d[fx(11)]) }],
  ['fx', fx(13), 'delayTime', 'Delay Tempo', G.space, ten, { help: '20 to 1400 ms; the unit shows only 0 to 10', dynamic: when((d) => !d[fx(11)] && !d[fx(1)]) }],
  ['fx', fx(2), 'delayDivision', 'Delay Note Length', G.space, lengths(DELAY_CLOCK), { dynamic: when((d) => !d[fx(11)] && d[fx(1)]) }],
  ['fx', fx(5), 'feedback', 'Feedback', G.space, named(['One repeat', '1', '2', '3, the most']), { dynamic: when((d) => !d[fx(11)]) }],
  ['fx', fx(6), 'reverbType', 'Reverb', G.space, named(REVERBS), { dynamic: when((d) => d[fx(11)]) }],
  ['fx', fx(12), 'reverbBright', 'Reverb Bright', G.space, ten, { dynamic: when((d) => d[fx(11)]) }],
];
/** Where a morph card shows a setting of each group, and the short name of the group in front of labels like Attack. */
const PARTS = [['Oscillators', [G.osc1, G.osc2, G.mod]], ['Filter', [G.filter, G.fenv]], ['Amp and Voice', [G.amp, G.voice]], ['Modulation', [G.lfo1, G.lfo2, G.menv]], ['Arpeggiator', [G.arp, G.pat]], ['Effects', [G.fx, G.space]]];
const partOf = (group) => PARTS.find(([, list]) => list.includes(group))?.[0];
const FRONT = { [G.osc1]: 'Osc 1', [G.osc2]: 'Osc 2', [G.filter]: 'Filter', [G.fenv]: 'Filter Env', [G.amp]: 'Amp', [G.lfo1]: 'LFO 1', [G.lfo2]: 'LFO 2', [G.menv]: 'Mod Env', [G.arp]: 'Arp', [G.fx]: 'FX' };
const FULL = { level: 'Output Level', noiseFreq: 'Noise Freq', noiseRes: 'Noise Res', arpMode: 'LFO 1 or Arpeggiator' };
const fullLabel = ([, , key, label, group]) => FULL[key] || (FRONT[group] ? `${FRONT[group]} ${label}` : label);

export const MORPH_SOURCES = [['Wheel', 'Wheel / Pedal'], ['Velocity', 'Velocity']];
const LIMIT = 'The unit keeps 87 morph settings of the sound and 24 of the effects, of the wheel, velocity and all impulses together.';
const impulseGroup = (part) => `Impulse: ${part}`;
export const PROGRAM_LAYOUT = [
  { group: G.osc1 }, { group: G.osc2 }, { group: G.mod }, { group: G.filter }, { group: G.fenv }, { group: G.amp }, { group: G.voice }, { group: G.vib }, { group: G.chord },
  { group: G.lfo1 }, { group: G.lfo2 }, { group: G.menv }, { group: G.arp }, { group: G.pat }, { group: G.fx }, { group: G.space },
  ...MORPH_SOURCES.map(([, l]) => ({ group: `Morph: ${l}`, wide: true })), { group: 'Impulse', wide: true }, ...PARTS.map(([p]) => ({ group: impulseGroup(p) })),
];
export const PROGRAM_INFO = {
  [G.pat]: { note: 'Heard where the LFOs or the arpeggiator follow the Master Clock with the note length Pattern.' },
  [G.chord]: { note: 'Up to three notes added above each key.' },
  'Morph: Wheel / Pedal': { note: 'How far each value moves with the wheel or pedal at the top. 0: not at all.', envelope: false },
  'Morph: Velocity': { note: 'How far each value moves at the highest velocity. 0: not at all.', envelope: false },
  Impulse: { note: `While its button is held, an impulse gives each setting below the value set here. ${LIMIT}` },
  ...Object.fromEntries(PARTS.map(([p]) => [impulseGroup(p), { envelope: false }])),
};

const INTERVALS = [[0, 'Off'], ...range(48).map((n) => [n + 1, `+${n + 1}`])];
/** The impulse each page shows: 0 to 6. Never sent, not part of the sound. */
const shown = {};

/** The controls of a program whose data starts at byte `at`. sections: the page tabs. */
export function programParams({ at = 0, suffix = '', sections = ['sound', 'mod', 'fx', 'morph', 'impulse'] } = {}) {
  const out = [], tab = { sound: sections[0], mod: sections[1], fx: sections[2] }, own = (d) => d.subarray(at, at + D.BODY);
  shown[suffix] = 0;
  for (const [sec, i, key, label, group, shape, { dynamic, ...more }] of FIELDS) {
    const list = Array.isArray(shape);
    out.push({
      key: `${key}${suffix}`, field: i, offset: at + i, label, group, section: tab[sec], ...(list ? { options: shape } : { min: 0, max: D.MAX[i], format: shape }), ...more,
      ...(dynamic ? { dynamic: (d) => dynamic(own(d)) } : {}), ...(i === 28 ? { get: (d) => Math.min(NO_WAVE, d[at + i]), set: (d, v) => { d[at + i] = v; } } : {}),
    });
  }
  range(3).forEach((n) => out.push({
    key: `chord${n + 1}${suffix}`, offset: at + 56 + n, label: `Interval ${n + 1}`, group: G.chord, section: tab.sound, options: INTERVALS, generator: false, ...(n ? { dynamic: (d) => (chordOf(own(d)).length < n ? { hidden: true } : {}) } : {}),
    get: (d) => chordOf(own(d))[n] || 0, set: (d, v) => { const b = own(d), list = chordOf(b); if (v) list[n] = v; else list.splice(n, 1); setChord(b, [...new Set(list.filter(Boolean))]); }, relayout: true,
  }));
  MORPH_SOURCES.forEach(([k, l], n) => FIELDS.forEach((f) => {
    const p = D.morphAt(f[1], n);
    if (p >= 0) out.push({ key: `${f[2]}${k}${suffix}`, morph: true, offset: at + p, label: fullLabel(f), group: `Morph: ${l}`, section: sections[3], signed: true, min: -D.MAX[f[1]], max: D.MAX[f[1]], format: signed, ...(Array.isArray(f[5]) ? { help: 'In steps of its list' } : {}) });
  }));
  out.push({ key: `impulse${suffix}`, view: true, generator: false, relayout: true, offset: at, label: 'Impulse', group: 'Impulse', section: sections[4], options: named(IMPULSES), get: () => shown[suffix], set: (_d, v) => { shown[suffix] = v; } });
  for (const f of FIELDS) {
    const [, i, key, , group, shape] = f;
    if (D.morphAt(i, 2) < 0) continue;
    const pos = () => at + D.morphAt(i, 2 + shown[suffix]);
    out.push({
      key: `${key}Impulse${suffix}`, morph: true, generator: false, offset: at + D.morphAt(i, 2), label: fullLabel(f), group: impulseGroup(partOf(group)), section: sections[4],
      ...(Array.isArray(shape) ? { options: [[0, 'Not used'], ...shape.map(([v, t]) => [v + 1, t])] } : { min: 0, max: D.MAX[i] + 1, format: (v) => (v ? shape(v - 1) : 'Not used') }),
      get: (d) => (i === 28 ? Math.min(NO_WAVE + 1, d[pos()]) : d[pos()]), set: (d, v) => { d[pos()] = v; },
    });
  }
  return out;
}

/** Impulses 4 to 7 from 1 to 3, as the unit's Impulse Morph Merge does it: a setting two of them share is left out. */
export function mergeImpulses(d) {
  const o = Uint8Array.from(d), at = (i, n) => D.morphAt(i, 1 + n);
  for (const i of D.morphed) if (at(i, 1) >= 0) [[4, 1, 2], [5, 2, 3], [6, 1, 3], [7, 1, 2, 3]].forEach(([to, ...from]) => { const used = from.map((n) => d[at(i, n)]).filter(Boolean); o[at(i, to)] = used.length === 1 ? used[0] : 0; });
  return o;
}
export const clearImpulse = (d, n) => { const o = Uint8Array.from(d); for (const i of D.morphed) { const p = D.morphAt(i, 1 + n); if (p >= 0) o[p] = 0; } return o; };
export const shownImpulse = () => shown[''] + 1;

export function perfParams() {
  const out = [];
  const add = (id, key, label, group, more) => out.push({ key, perf: id, label, group, section: 'common', offset: 2 * id + 1, ...more });
  add(0, 'focus', 'Focused Slot', 'Slots', { options: named(SLOTS) });
  SLOTS.forEach((l, s) => out.push({ key: `on${l}`, perf: 1, label: 'On', group: 'Slot', section: `slot${l}`, offset: 3, shift: s, bits: 1, options: OFF_ON }));
  add(13, 'multi', 'Multi Focus', 'Slots', { options: OFF_ON, help: 'The panel changes all active slots together' });
  add(5, 'hold', 'Hold', 'Slots', { options: OFF_ON });
  add(3, 'split', 'Split', 'Keyboard', { options: OFF_ON, help: 'Slots A and B below the split point, C and D from it up' });
  add(4, 'splitPoint', 'Split Point', 'Keyboard', { options: range(128).map((n) => [n, `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`]) });
  add(11, 'kbOctave', 'Global Octave Shift', 'Keyboard', { options: range(5).map((v) => [v, signed(v - 2)]) });
  add(12, 'octaveButtons', 'Octave Buttons', 'Keyboard', { options: named(['Slot octave', 'Global octave']), help: 'What the panel\'s octave buttons change' });
  out.push({ key: 'tempo', perf: 2, label: 'Tempo', group: 'Master Clock', section: 'common', offset: 4, min: 30, max: 300, input: 'number', format: (v) => `${v} BPM`, get: (d) => 30 + D.wide(d, 4), set: (d, v) => { d[4] = (v - 30) >> 8; d[5] = (v - 30) & 255; } });
  SLOTS.forEach((l, s) => out.push(...programParams({ at: D.PERF_SOUND + s * D.BODY, suffix: l, sections: ['sound', 'mod', 'fx', 'morph', 'impulse'].map((k) => `${k}${l}`) })));
  return out;
}

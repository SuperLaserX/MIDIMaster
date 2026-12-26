// Roland SH-4d: the controllers of a part, the choice of tones, rhythm kits and patterns. It has no System Exclusive, and its operating
// system is encrypted: everything here comes from Roland's manual and MIDI charts. docs/devices/roland-sh4d.md.
import { soundPage, patternPage, def08, KEEP_NUMBER, KEEP } from './roland-air-08.js';
import { table, list, upTo, wholeTranslator, channelOf } from './roland-air-control.js';
import { TONES, KITS, PATTERNS } from './roland-sh4d-lists.js';
import { programList } from '../generic/program-list.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';

const UNIT = 'SH-4d', G = { tone: 'Tone', osc: 'OSC', filter: 'FILTER', fenv: 'FILTER envelope', amp: 'AMP', lfo: 'LFO', porta: 'Portamento' };
const three = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ stored sounds: bank select MSB and LSB, then a program change
/** entries: [label, MSB, LSB, program, model]. The last value of the list is "Not known". */
function bankPicker(key, label, group, entries, help, more) {
  const unknown = entries.length, text = (v) => entries[v]?.[0] ?? 'Not known', at = new Map(entries.map(([, a, b, c], i) => [a << 14 | b << 7 | c, i]));
  return {
    unknown,
    rows: [
      [key, label, group, programList({ object: key, count: unknown + 1, label: text, slot: () => null }), unknown, help, { generator: false, control: 'list', ...more }],
      ...['MSB', 'LSB'].map((n) => [`bank${n}`, `Bank ${n}`, group, 127, 0, 'What the unit sent last.', { hidden: true, generator: false }]),
    ],
    send: (v, ch) => (v === unknown ? [] : [[0xb0 | ch, 0, entries[v][1]], [0xb0 | ch, 32, entries[v][2]], [0xc0 | ch, entries[v][3]]]),
    /** The two banks arrive before the program: they wait in their own bytes. */
    receive(raw, d, T) {
      const high = raw[0] & 0xf0, bank = high === 0xb0 ? { 0: 'bankMSB', 32: 'bankLSB' }[raw[1]] : null, out = Uint8Array.from(d);
      if (bank) { if (readParam(d, T.by.get(bank)) === raw[2]) return null; writeParam(out, T.by.get(bank), raw[2]); return out; }
      const v = high === 0xc0 ? at.get(readParam(d, T.by.get('bankMSB')) << 14 | readParam(d, T.by.get('bankLSB')) << 7 | raw[1]) : undefined;
      if (v === undefined) return null;
      writeParam(out, T.by.get(key), v); return out;
    },
  };
}

// ------------------------------------------------------------------ a tone part
const COARSE = ['Coarse Tune', '-24 to 24 semitones on the unit.'], LEVELS = upTo(4).map((i) => [`Osc ${i + 1} Level`, '0 to 127 on the unit.']), PWM = ['PWM Depth', '0 to 63 on the unit.'], SEMI = COARSE[1];
/** What the panel controls do for each oscillator model: PITCH, TIMBRE, then the four sliders. */
export const MODELS = {
  'SH-4d': [COARSE, PWM, ...LEVELS], 'SH-3D': [COARSE, PWM, ...LEVELS.slice(0, 3), ['LFO 2 Rate', '0 to 1023, or a note value on the unit.']],
  SYNC: [COARSE, PWM, ['Detune', '0 to 48 semitones on the unit.'], ['PEnv Attack', '0 to 1023 on the unit.'], ['PEnv Decay', '0 to 1023 on the unit.'], ['PEnv Depth', '0 to 100 on the unit.']],
  'SH-101': [COARSE, ['Pulse Width', 'Or PWM Depth, by the PWM Source. 0 to 63 on the unit.'], ...['Square', 'Saw', 'Sub Osc', 'Noise'].map((n) => [`${n} Level`, LEVELS[0][1]])],
  'JUNO-106': [COARSE, ['Pulse Width', '0 to 63 on the unit.'], ['LFO Pitch Depth', '0 to 100 on the unit.'], PWM, ['Sub Osc Level', LEVELS[0][1]], ['Noise Level', LEVELS[0][1]]],
  'Cross FM': [COARSE, ['Ratio', '1.0 to 16.0 on the unit, between the two operators.'], ['Mod Env Atk', '0 to 1023 on the unit.'], ['Mod Env Dcy/Rel', '0 to 1023 on the unit.'], ['Mod Env Sus', '0 to 511 on the unit.'], ['Mod Depth', '0 to 63 on the unit.']],
  RING: [COARSE, ['Modulator Tune', '-48 to 48 semitones on the unit.'], ['Bottom 1', 'Oscillator 1 without the ring modulator. 0 to 127 on the unit.'], ['Shape', 'Bends the wave of oscillator 2. 0 to 63 on the unit.'], ['FXM', '0 to 16 on the unit.'], ['Bottom 2', 'Oscillator 2 without the ring modulator. 0 to 127 on the unit.']],
  WAVETABLE: [COARSE, ['Pos LFO Depth', '0 to 63 on the unit.'], ['Position', '0 to 127 on the unit.'], ['Position Env Atk', '0 to 1023 on the unit.'], ['Position Env Dcy', '0 to 1023 on the unit.'], ['Position Env Depth', '0 to 63 on the unit.']],
  CHORD: [COARSE, ['Balance', 'Between the notes of the chord. 0 to 255 on the unit.'], ['Chord', '19 chords on the unit, Major to 5ths.'], ['Voicing', '1 to 5 on the unit.'], ['Pulse Width', '0 to 63 on the unit.'], PWM],
  DRAWING: [COARSE, ['Wave Edge', 'How sharp the steps of the wave are. 0 to 127 on the unit.'], ...['1-8', '9-16', '17-24', '25-32'].map((n) => [`Step ${n}`, '-72 to 72 on the unit, for a step of this part of the wave.'])],
  PCM: [COARSE, ['TIMBRE', 'The manual gives it no function with this model.'], ...LEVELS],
  STEP: [COARSE, ['Osc 1 Waveform', '12 choices on the unit, OFF to NOISE.'], ['Step Value', '-72 to 72 on the unit, for the step on its display.'], ['Osc 2 Level', LEVELS[0][1]], ['Step LFO Flt Depth', '0 to 100 on the unit.'], ['Step LFO Rate', '0 to 1023, or a note value on the unit.']],
  HARMONIC: [COARSE, ['Pan Mod', '0 to 63 on the unit.'], ...upTo(4).map((i) => [`Bar ${i + 1} Level`, '0 to 8 on the unit.'])],
};
const NAMES = Object.keys(MODELS), NO_MODEL = NAMES.length;
const tones = [
  ...TONES.flatMap(([model, lsb, names]) => names.map((n, i) => [`${model} ${three(i + 1)}: ${n}`, 88, lsb + (i >> 7), i & 127, NAMES.indexOf(model)])),
  ...upTo(256).map((i) => [`User ${three(i + 1)}`, 87, 64 + (i >> 7), i & 127, NO_MODEL]), // the chart lists MSB 87 and does not say for what
];
const setTone = (d) => { const at = T().by, m = tones[readParam(d, at.get('tone'))]?.[4] ?? NO_MODEL; for (const p of T().params) if (p.min === KEEP) writeParam(d, p, KEEP); writeParam(d, at.get('model'), m); };
const picker = bankPicker('tone', 'Tone', G.tone, tones, 'Plays a stored tone. Names are those of a new unit. The user numbers are not in Roland\'s documents.', { after: (d) => { setTone(d); } });

const keep = (key, label, group, cc, help, more) => [key, label, group, 127, KEEP, help, { ...KEEP_NUMBER, cc, ...more }], fader = (...a) => keep(...a, { control: 'fader' });
const PANEL = [['pitch', 'PITCH', 21], ['timbre', 'TIMBRE', 77], ...upTo(4).map((i) => [`slider${i + 1}`, `Slider ${i + 1}`, 85 + i])];
const where = (panel, i) => (i < 2 ? `The ${panel} knob.` : `The [OSC ${i - 1}] slider.`);
/** The name of a panel control follows the model of the tone. */
const osc = ([key, panel, cc], i) => keep(key, panel, G.osc, cc, `${where(panel, i)} Select a tone or a model to see its function.`, {
  control: i < 2 ? 'knob' : 'fader',
  dynamic: (d) => { const f = MODELS[NAMES[readParam(d, T().by.get('model'))]]?.[i]; return f ? { label: f[0], help: `${f[1]} ${where(panel, i)}` } : {}; },
});
const envelope = (key, group, ccs) => ['Attack', 'Decay', 'Sustain', 'Release'].map((n, i) => fader(`${key}${n}`, n, group, ccs[i], ['The time to the full level.', 'The time from there to the sustain level.', 'The level while you hold the key.', 'The time to silence after you let go.'][i]));
const MID = 'The knob is off in the middle, 64.';
const ROWS = [
  ...picker.rows, ['model', 'Model', G.tone, list(...NAMES, 'Not known'), NO_MODEL, 'The oscillator model of the tone. It names the controls of the OSC card. No message changes it.', { generator: false }],
  ...PANEL.map(osc),
  fader('cutoff', 'CUTOFF', G.filter, 74, '0 to 1023 on the unit.'), fader('reso', 'RES', G.filter, 71, 'The peak at the cutoff. 0 to 1023 on the unit.'), fader('hpf', 'HPF', G.filter, 79, 'The cutoff of the high-pass filter, 6 dB an octave.'), fader('drive', 'DRIVE', G.filter, 90, 'How much the filter distorts.'),
  fader('kybd', 'KYBD', G.filter, 78, 'How far the cutoff follows the keys.'), fader('fenv', 'ENV', G.filter, 81, `How far the envelope moves the cutoff, up or down. ${MID}`),
  ...envelope('f', G.fenv, [82, 83, 28, 29]), ...envelope('a', G.amp, [73, 75, 31, 72]),
  keep('level', 'LEVEL', G.amp, 7, 'The volume of the part. The unit stores it with the pattern.'), keep('pan', 'PAN', G.amp, 10, '64 is the middle. The unit stores it with the pattern.'),
  fader('rate', 'RATE', G.lfo, 16, 'The speed. With Rate Sync, a note value.'), fader('fade', 'FADE', G.lfo, 20, 'The time to the full depth.'), fader('lfoPitch', 'PITCH', G.lfo, 18, 'How far the LFO moves the pitch.'), fader('lfoFilter', 'FILTER', G.lfo, 19, 'How far the LFO moves the cutoff.'), fader('lfoAmp', 'AMP', G.lfo, 80, 'How far the LFO moves the volume.'),
  ['porta', 'Porta Sw', G.porta, { options: [[KEEP, 'As it is'], [0, 'OFF'], [1, 'ON']] }, KEEP, 'ON: notes glide. The unit takes this controller but does not send it.', { cc: 65 }],
];
const rows = (group, ...keys) => ({ group, rows: keys.map((k) => ({ label: '', keys: k })) }), envInfo = (k) => ({ envelope: { keys: { attack: `${k}Attack`, decay: `${k}Decay`, sustain: `${k}Sustain`, release: `${k}Release` } } });
const part = soundPage(UNIT, ROWS, {
  key: 'part', page: 'Tone part', icon: '◆', label: 'Part sound', lists: 'known', generator: false,
  layout: [
    { group: G.tone, wide: true }, rows(G.osc, ['pitch', 'timbre'], ['slider1', 'slider2', 'slider3', 'slider4']), rows(G.filter, ['cutoff', 'reso', 'hpf', 'drive'], ['kybd', 'fenv']), rows(G.fenv, ['fAttack', 'fDecay', 'fSustain', 'fRelease']),
    rows(G.amp, ['aAttack', 'aDecay', 'aSustain', 'aRelease'], ['level', 'pan']), rows(G.lfo, ['rate', 'fade', 'lfoPitch', 'lfoFilter', 'lfoAmp']), { group: G.porta },
  ],
  groupInfo: { [G.fenv]: envInfo('f'), [G.amp]: envInfo('a'), [G.tone]: { note: 'A new tone sets the values below to "As it is": the unit cannot send them.' } },
  picker: { key: 'tone', send: (v, ctx) => picker.send(v, channelOf(ctx)), receive(raw, d) { const out = picker.receive(raw, d, T()); if (out && (raw[0] & 0xf0) === 0xc0) setTone(out); return out; } },
  note: 'One part, on the channel chosen here. A value "As it is" is not sent. The knobs of the part move this page. Store the sound on the unit.',
});
function T() { return part.T; }
{
  // a kept sound is a tone and what was changed: the tone goes first
  const { page } = part, changed = page.toSyx, all = (d, ctx) => [...picker.send(readParam(d, T().by.get('tone')), channelOf(ctx)), ...changed(d, ctx)];
  Object.assign(page, wholeTranslator('roland-sh4d-part', 'patch', () => part.init(), 'SH-4d sound'), {
    toSyx: all, sendAll: { ...page.sendAll, title: `Selects the tone, then sends every value set on this page to the ${UNIT}. It does not store them`, build: all },
  });
}

// ------------------------------------------------------------------ the rhythm part
const kits = [...KITS.map((n, i) => [`${three(i + 1)}: ${n}`, 86, 64, i]), ...upTo(128).map((i) => [`User ${three(i + 1)}`, 86, 0, i])];
const kitPicker = bankPicker('kit', 'Rhythm kit', 'Rhythm kit', kits, 'Plays a stored kit. Names are those of a new unit.');
const K = table([
  ['channel', 'Channel', 'Rhythm kit', { options: upTo(16).map((i) => [i, String(i + 1)]) }, 9, 'The channel "Part R Ch" in the settings of the unit. It must not be the one of a tone part.', { control: 'list', generator: false }],
  ...kitPicker.rows,
  ['note', 'Note', 'Instrument', { options: upTo(128).map((n) => [n, `${n} ${noteName(n)}`]) }, 36, 'The note for the Play note button. A key you play on part R of the unit shows here.', { control: 'list' }], ['velocity', 'Velocity', 'Instrument', 127, 100, 'How hard the button plays.', { min: 1 }],
]);
const at = (d, k) => readParam(d, K.by.get(k));
const rhythm = {
  key: 'rhythm', page: 'Rhythm part', icon: '▤', label: 'Rhythm part', cols: 2, size: K.size, params: K.params, init: () => K.init(), name: () => '', layout: [{ group: 'Rhythm kit' }, { group: 'Instrument' }], generator: false, mainlib: false,
  sendParam: (p, v, d) => (p.key === 'kit' ? kitPicker.send(v, at(d, 'channel')) : []),
  actions: [{ label: 'Play note', title: 'Plays the instrument of the note', sends: true, run: async (api) => { const ch = at(api.data, 'channel'), n = at(api.data, 'note'); await api.send([0x90 | ch, n, at(api.data, 'velocity')]); await api.send([0x80 | ch, n, 64]); return true; } }],
  receive(raw, d) {
    if ((raw[0] & 15) !== at(d, 'channel')) return null;
    if ((raw[0] & 0xf0) !== 0x90) return kitPicker.receive(raw, d, K);
    if (!raw[2] || raw[1] === at(d, 'note')) return null;
    const out = Uint8Array.from(d); writeParam(out, K.by.get('note'), raw[1]); return out;
  },
  note: `Selects the rhythm kit of part R. The ${UNIT} takes no controller there: edit its instruments on the unit.`,
};

const patternText = (v) => `${String((v >> 4) + 1).padStart(2, '0')}-${String((v & 15) + 1).padStart(2, '0')}${PATTERNS[v] ? `: ${PATTERNS[v]}` : ''}`;
const MENU = 'SHIFT + [16] (MENU), SYSTEM SETTINGS';
export default def08({
  unit: UNIT, port: /SH-?4D/i, defaultChannel: 0, pages: [part.page, rhythm, patternPage(UNIT, { label: patternText, channel: ['Control channel', '"Ctrl Ch"'], bank: [85, 0], also: ' Show the PATTERN screen first: only there it takes this message.' })],
  extra: { 1: 'Modulation', 64: 'Hold', 66: 'Sostenuto', 84: 'Portamento control' },
  coverage: 'Plays every controller of a tone part, both ways. Selects tones, rhythm kits and patterns. Keeps sounds in this app as a tone with your changes. Built from the manual and the MIDI chart, not checked on hardware. The unit has no message that reads or stores a sound.',
  unitSetup: [
    { name: 'Part 1 Ch to Part 4 Ch', value: 'one of them: the channel chosen here', where: `${MENU}, MIDI`, need: 'the Tone part page.', required: true, more: 'The page edits one part. Choose the channel of another part to edit that one.' },
    { name: 'Tx CC, Tx PC, Tx Bank', value: 'ON', where: `${MENU}, MIDI Tx`, need: 'the pages to follow the unit.' },
    { name: 'Rx PC, Rx Bank', value: 'ON', where: `${MENU}, MIDI Rx`, need: 'selecting tones, kits and patterns from here.', required: true },
    { name: 'Part R Ch, Ctrl Ch', value: 'the channels of those two pages', where: `${MENU}, MIDI`, need: 'the Rhythm part and Pattern pages.', more: 'Give each a channel that no other part has. "Ctrl Ch" must not be OFF.' },
    { name: 'Sync Mode', value: 'AUTO, MIDI or USB', where: `${MENU}, TEMPO/SYNC`, need: 'Play and Stop from here.' },
  ],
  midiNotes: [
    'Bank select 88 with 64 to 79 and a program change selects a preset tone, 86 a rhythm kit, 85 a pattern.', 'The MATRIX of a tone decides what modulation, aftertouch and other controllers do.',
    'Oscillator models, waveforms, filter and LFO types, effects and steps have no controller. Set them on the unit.',
  ],
  _test: { part, tones, kits, MODELS, NAMES, KITS, PATTERNS, patternText },
});

// Teenage Engineering OP-1 field: every message of "midi reference" in the maker's guide 1.7.0 (docs/devices/teenage-engineering-op-1-field.md).
// The unit does not tell its values, so nothing is read and nothing is sent as a whole. Its program was not opened: fromDocs.
const range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, u8 = (l) => Uint8Array.from(l);
const cc = (ch, n, v) => [0xb0 | ch, n, v], ON = 127; // (the guide: 64 or more)

/** CC 80 in BPM: 0-5 are 40-50, 6-120 are 52-166, 121-127 are 168-180. */
export const tempoOf = (v) => (v < 6 ? 40 + 2 * v : v < 121 ? 46 + v : 168 + 2 * (v - 121));
const nearTempo = (t) => { const m = /\d+(?:[.,]\d+)?/.exec(String(t)); if (!m) return null; const x = Number(m[0].replace(',', '.')); return range(128).reduce((b, v) => (Math.abs(tempoOf(v) - x) < Math.abs(tempoOf(b) - x) ? v : b), 0); };

// ------------------------------------------------------------------ the controls: [key, CC, label, group, more]
const FOUR = (cc0, key, label, group) => range(4).map((i) => [`${key}${i + 1}`, cc0 + i, `${label} ${i + 1}`, group]);
const SOUND = [
  ...FOUR(46, 'param', 'Parameter', 'Engine'), ['env1', 50, 'Attack', 'Envelope'], ['env2', 51, 'Decay', 'Envelope'], ['env3', 52, 'Sustain', 'Envelope'], ['env4', 53, 'Release', 'Envelope'],
  ...FOUR(54, 'fx', 'Parameter', 'Effect'), ...FOUR(58, 'lfo', 'Parameter', 'LFO'),
];
const DRUM = { param1: 'Pitch', param2: 'Loop in', param3: 'Loop out', param4: 'Play mode', env2: 'Gain', env3: 'Release', env4: 'Smooth' };
const MAIN = [...FOUR(70, 'mfx', 'Parameter', 'Master effect'), ...FOUR(74, 'comp', 'Parameter', 'Compressor'), ['low', 90, 'Low', 'Equalizer'], ['mid', 91, 'Mid', 'Equalizer'], ['high', 92, 'High', 'Equalizer']];
const TRACK = [['volume', 7, 'Volume', { control: 'fader' }], ['pan', 10, 'Pan', { control: 'knob' }], ['mute', 9, 'Mute', { options: [[0, 'Off'], [ON, 'Muted']], control: 'switch' }]];
const knob = ([key, n, label, group, more], offset) => ({ key, label, group, offset, size: 1, min: 0, max: 127, control: 'knob', help: `CC ${n}`, send: (v, ctx) => cc(chOf(ctx), n, v), ...more });

// ------------------------------------------------------------------ the pages
const press = (label, n, title, v = ON) => ({ label, title: `${title} (CC ${n})`, run: (api) => api.send(cc(chOf(api.ctx), n, v)) });
const page = (key, title, icon, params, start, more) => ({ key, page: title, icon, label: title, size: params.length, cols: 4, needs: 'cc', mainlib: false, generator: false, history: false, toSyx: null, name: () => '', init: () => u8(start), params, ...more });
const UNKNOWN = 'The OP-1 field does not tell its settings: a control here takes over when you move it.';
const sound = page('sound', 'Sound', '◆', [
  { key: 'mode', label: 'Mode', group: 'Mode', offset: 0, size: 1, options: [[0, 'Synth'], [ON, 'Drum']], control: 'list', relayout: true, help: 'CC 93. The names of the controls follow it', send: (v, ctx) => cc(chOf(ctx), 93, v) },
  ...SOUND.map((x, i) => { const p = knob(x, i + 1); return DRUM[p.key] ? { ...p, dynamic: (d) => (d[0] ? { label: DRUM[p.key] } : {}) } : p; }),
], [0, ...SOUND.map(() => 64)], {
  layout: ['Mode', 'Engine', 'Envelope', 'Effect', 'LFO'].map((group) => ({ group })), note: UNKNOWN,
  groupInfo: {
    Engine: { note: 'Synth: the four parameters of the engine that is loaded. Drum: the active key. The maker gives no units and no list of the play modes.' }, Envelope: { envelope: false },
    Effect: { note: 'The four parameters of the effect that is loaded.' }, LFO: { note: 'The four parameters of the LFO that is loaded.' },
  },
  actions: [press('Randomize', 62, 'Random settings for the active patch'), press('Reset patch', 63, 'Resets the active patch')].map((a, i) => ({ ...a, run: async (api) => { if (await api.confirm(a.label, i ? 'Reset the active patch on the OP-1 field?' : 'Replace the settings of the active patch with random ones?', i ? 'Reset' : 'Randomize')) a.run(api); } })),
});
const mixer = page('mixer', 'Mixer', '▤', [
  ...range(4).flatMap((t) => TRACK.map(([key, n, label, more], i) => ({ ...knob([`${key}${t + 1}`, n, label, `Track ${t + 1}`, more], t * 3 + i), help: `CC ${n} on channel ${t + 1}`, send: (v) => cc(t, n, v) }))),
  ...MAIN.map((x, i) => knob(x, 12 + i)),
], [...range(4).flatMap(() => [64, 64, 0]), ...MAIN.map(() => 64)], {
  layout: [...range(4).map((t) => ({ group: `Track ${t + 1}` })), ...['Master effect', 'Compressor', 'Equalizer'].map((group) => ({ group }))],
  groupInfo: { 'Master effect': { note: 'The four parameters of the effect that is loaded.' }, Compressor: { note: 'The maker\'s guide does not name the four parameters.' }, Equalizer: { eq: false } },
  note: `${UNKNOWN} The tracks are always on MIDI channels 1 to 4.`,
});
const slots = [...range(8).map((i) => [i + 1, `Synth ${i + 1}`]), ...range(8).map((i) => [i + 9, `Drum ${i + 1}`])];
const tape = page('tape', 'Tape', '♫', [
  { key: 'program', label: 'Load slot', group: 'Sound slots', offset: 0, size: 1, options: [[0, '-'], ...slots], control: 'list', help: 'Program change', send: (v, ctx) => (v ? [0xc0 | chOf(ctx), v - 1] : []) },
  { key: 'slot', label: 'Select slot', group: 'Sound slots', offset: 1, size: 1, options: [[0, '-'], ...range(8).map((i) => [i + 1, String(i + 1)])], control: 'list', help: 'CC 102 on channel 1-8. The guide does not say if it is a synth or a drum slot', send: (v) => (v ? cc(v - 1, 102, ON) : []) },
  knob(['record', 78, 'Record level', 'Tape'], 2),
  knob(['tempo', 80, 'Tempo', 'Tempo', { format: (v) => `${tempoOf(v)} BPM`, parse: nearTempo, knobScale: 'raw' }], 3), knob(['metronome', 81, 'Metronome level', 'Tempo'], 4),
  { key: 'sustain', label: 'Sustain pedal', group: 'Keyboard', offset: 5, size: 1, options: [[0, 'Up'], [ON, 'Down']], control: 'switch', help: 'CC 64', send: (v, ctx) => cc(chOf(ctx), 64, v) },
], [0, 0, 64, 74, 64, 0], {
  layout: ['Sound slots', 'Tape', 'Tempo', 'Keyboard'].map((group) => ({ group })), note: UNKNOWN,
  actions: [
    press('Play', 105, 'Play the tape'), press('Stop', 104, 'Stop the tape'),
    { label: 'Continue', title: 'Continue the tape (MIDI Continue)', run: (api) => api.send([0xfb]) },
    press('Previous bar', 82, 'Tape: previous bar'), press('Next bar', 83, 'Tape: next bar'), press('To start', 84, 'Tape: jump to the start'), press('To end', 85, 'Tape: jump to the end'),
    press('Loop in', 86, 'Tape: set the start of the loop'), press('Loop out', 87, 'Tape: set the end of the loop'), press('Loop', 88, 'Tape: loop on or off'),
    press('Octave down', 79, 'The keyboard, one octave down', 0), press('Octave up', 79, 'The keyboard, one octave up'), press('Notes off', 123, 'Ends all notes', 0),
  ],
});

// ------------------------------------------------------------------ names for the console, and the demo unit
const NAMES = new Map([
  ...SOUND.map(([key, n, label, group]) => [n, `${group} ${label}${DRUM[key] ? ` (drum: ${DRUM[key]})` : ''}`]), ...MAIN.map(([, n, label, group]) => [n, `${group} ${label}`]), ...TRACK.map(([, n, label]) => [n, `Track ${label}`]),
  [62, 'Randomize the patch'], [63, 'Reset the patch'], [64, 'Sustain pedal'], [78, 'Tape record level'], [79, 'Octave'], [80, 'Tempo'], [81, 'Metronome level'], [82, 'Tape: previous bar'], [83, 'Tape: next bar'], [84, 'Tape: start'], [85, 'Tape: end'],
  [86, 'Tape: loop in'], [87, 'Tape: loop out'], [88, 'Tape: loop'], [93, 'Mode'], [102, 'Select slot'], [104, 'Tape: stop'], [105, 'Tape: play'], [123, 'All notes off'],
]);
function describe(r) {
  if ((r?.[0] & 0xf0) === 0xc0) return r[1] < 16 ? `OP-1 field loads ${slots[r[1]][1]}` : null; if ((r?.[0] & 0xf0) !== 0xb0 || !NAMES.has(r[1])) return null; const c = (r[0] & 15) + 1;
  return `OP-1 field ${NAMES.get(r[1])}${[7, 9, 10].includes(r[1]) ? ` ${c}` : ''}: ${r[1] === 80 ? `${tempoOf(r[2])} BPM` : r[1] === 93 ? (r[2] < 64 ? 'synth' : 'drum') : r[1] === 102 ? c : r[2]}`;
}
/** Takes the messages of the guide and answers nothing. */
export function simulate() {
  const st = { cc: new Map(), slot: null, notes: [], other: [] };
  return { state: st, handle(b) { const k = b[0] & 0xf0, c = b[0] & 15; if (k === 0xb0 && NAMES.has(b[1]) && (![7, 9, 10].includes(b[1]) || c < 4) && (b[1] !== 102 || c < 8)) st.cc.set([7, 9, 10, 102].includes(b[1]) ? `${b[1]}.${c + 1}` : String(b[1]), b[2]); else if (k === 0xc0 && b[1] < 16) st.slot = b[1]; else if (k === 0x90 && b[2]) st.notes.push([b[1], b[2]]); else if (k !== 0x80 && k !== 0xe0 && k !== 0x90) st.other.push([...b]); return []; } };
}
export default {
  simulate, fromDocs: true, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, controllers: false, minGap: 1, objects: [sound, mixer, tape], describe, isOwn: () => false, recognise: () => false, deviceIds: ['teenage-engineering-op-1-field'],
  link: () => ({ key: 'midi', label: 'USB or Bluetooth', short: 'USB', can: ['cc', 'notes', 'pc', 'bend'], note: 'The OP-1 field takes notes, controllers and program changes. It has no message that tells its settings.' }), linkNeeds: { sysex: 'System Exclusive, which the maker\'s guide does not describe', reply: 'messages that tell its settings, which the maker\'s guide does not describe' },
  unitSetup: [
    { name: 'ble midi', value: 'On', when: 'over Bluetooth', where: 'Hold shift and press the output key, then press the blue encoder', need: 'MIDI over Bluetooth.', more: 'USB needs no setting. The OP-1 field listens on all channels.' },
  ],
  coverage: 'Every message in the maker\'s guide 1.7.0: engine, envelope, effect and LFO of the active patch, four tracks, master effect, compressor, equalizer, tape transport, tempo, sound slots. The unit does not tell its settings. Not covered: its patch files, whose format the maker does not publish. From the guide, not checked on hardware.',
  midiNotes: [
    'Notes, pitch bend and program changes work on all channels. Program changes 1-8 load the synth slots, 9-16 the drum slots.', 'CC 7, 9 and 10 act on tape track 1-4 by the MIDI channel. CC 102 selects sound slot 1-8 by the MIDI channel.',
    'Buttons send 127: the guide asks for 64 or more.', 'It also follows MIDI clock, start, stop, continue and song position.',
  ],
};
export const _test = { sound, mixer, tape, NAMES, nearTempo };

// Arturia DrumBrute: the values of its patterns and settings, by its program 1.2.1 (run in an emulator) and the words of its manual.
import { BANKS, P, TRACKS as N, STEPS, trackAt, stepAt } from './arturia-drumbrute-codec.js';

const upTo = (n) => Array.from({ length: n }, (_x, i) => i);
/** The drums in the unit's order, named as on its pads. */
export const DRUMS = ['Kick 1', 'Kick 2', 'Snare', 'Clap', 'Rim', 'Claves', 'Closed Hat', 'Open Hat', 'Conga High', 'Tom High', 'Conga Low', 'Tom Low', 'Cymbal', 'Reverse Cymbal', 'Maracas', 'Tambourine', 'Zap'];
export const BANK_NAMES = upTo(BANKS).map((b) => `Bank ${'ABCD'[b]}`);
export const DIVISIONS = ['1/8', '1/8T', '1/16', '1/16T', '1/32'];
/** Steps in a quarter note. */
export const PER_QUARTER = [2, 3, 4, 6, 8];
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const OFF_ON = list(['off', 'on']);
export const tempoOf = (d) => (d[0] << 8 | d[1]) / 100;
export const lastOf = (d, t) => d[trackAt('last', t)];
/** The pattern's length: the longest drum's. */
export const lengthOf = (d) => Math.max(...upTo(N).map((t) => lastOf(d, t)));

// ------------------------------------------------------------------ pattern
const PG = { play: 'Play', swing: 'Swing per drum', random: 'Randomness per drum', last: 'Steps per drum' };
const play = { group: PG.play, section: 'play' };
const drum = (what, label, group, more) => DRUMS.map((name, t) => ({ key: `${what}${t}`, label: name, group, section: 'drums', offset: trackAt(what, t), help: `${name}: ${label}`, ...more }));
export const drumGroup = (t) => `${DRUMS[t]} steps`;
const stepParams = (t) => upTo(STEPS).flatMap((i) => {
  const p = (key, rest, plane, help, more) => ({ key: `t${t}.${key}${i}`, label: `Step ${i + 1}${rest}`, group: drumGroup(t), section: `t${t}`, offset: stepAt(plane, t, i), help, ...more });
  return [
    p('on', '', 'on', 'The drum plays on this step', { options: OFF_ON, control: 'switch' }),
    p('vel', ' velocity', 'velocity', 'How hard it is hit. From "Accent from" on (Settings page) it is an accent', { min: 1, max: 127 }),
    p('rep', ' repeat', 'repeat', 'Hits within the step', { options: list(['1', '2', '3', '4'], 1), control: 'list' }),
    p('shift', ' shift', 'shift', 'Earlier (-) or later (+), in % of a step', { min: -50, max: 50, bias: 50, unit: '%' }),
  ];
});
export const PATTERN_SECTIONS = [{ key: 'play', label: 'Pattern' }, { key: 'drums', label: 'Drums' }, ...DRUMS.map((label, t) => ({ key: `t${t}`, label }))];
export const PATTERN_PARAMS = [
  { key: 'tempo', label: 'Tempo', ...play, offset: 0, size: 2, min: 3000, max: 30000, format: (v) => (v / 100).toFixed(2), parse: (text) => { const v = parseFloat(String(text).replace(',', '.')); return Number.isFinite(v) ? Math.round(v * 100) : null; }, help: 'BPM, 30.00-300.00. Not used while Global BPM is on (Settings page)' },
  { key: 'length', label: 'Length', ...play, offset: trackAt('last', 0), min: 1, max: STEPS, get: lengthOf, set: (d, v) => { for (let t = 0; t < N; t++) d[trackAt('last', t)] = v; }, help: 'Steps of the pattern: sets every drum' },
  { key: 'division', label: 'Time division', ...play, offset: P.division, options: list(DIVISIONS), control: 'list', help: 'How long a step is' },
  { key: 'swing', label: 'Swing', ...play, offset: P.swing, min: 50, max: 75, unit: '%', help: '50 is straight' },
  { key: 'random', label: 'Randomness', ...play, offset: P.random, min: 0, max: 100, unit: '%', help: 'How much steps, accents and rhythm vary as it plays' },
  { key: 'poly', label: 'Polyrhythm', ...play, offset: P.poly, options: OFF_ON, control: 'switch', help: 'On: the drums can have lengths of their own' },
  ...drum('ownSwing', 'on: its own swing, not the pattern\'s', PG.swing, { options: OFF_ON, control: 'switch', mask: 'Own swing' }), ...drum('trackSwing', 'swing, 50 is straight', PG.swing, { min: 50, max: 75, unit: '%' }),
  ...drum('ownRandom', 'on: its own randomness, not the pattern\'s', PG.random, { options: OFF_ON, control: 'switch', mask: 'Own randomness' }), ...drum('trackRandom', 'randomness', PG.random, { min: 0, max: 100, unit: '%' }),
  ...drum('last', 'after how many steps it starts again', PG.last, { min: 1, max: STEPS }),
  ...upTo(N).flatMap(stepParams),
];
const keys = (what) => DRUMS.map((_x, t) => `${what}${t}`);
export const PATTERN_LAYOUT = [
  { group: PG.play, wide: true }, { group: PG.last, wide: true }, { group: PG.swing, wide: true, rows: [{ label: 'Own', keys: keys('ownSwing') }, { label: 'Swing', keys: keys('trackSwing') }] },
  { group: PG.random, wide: true, rows: [{ label: 'Own', keys: keys('ownRandom') }, { label: 'Randomness', keys: keys('trackRandom') }] }, ...DRUMS.map((_x, t) => ({ group: drumGroup(t), wide: true })),
];
export const PATTERN_INFO = {
  [PG.last]: { note: 'Each drum starts again after its own number of steps. Different numbers are for Polyrhythm on.' },
  [PG.swing]: { note: 'A drum with Own on uses its own swing. The Current Track button of the DrumBrute does the same.' },
  [PG.random]: { note: 'A drum with Own on uses its own randomness.' },
  ...Object.fromEntries(DRUMS.map((label, t) => [drumGroup(t), {
    note: 'Each step sets whether the drum plays, how hard, how many hits it gives and how early or late it comes.',
    steps: { lanes: { '': label, velocity: 'Velocity', repeat: 'Repeat', shift: 'Shift' }, end: (d) => lastOf(d, t) },
  }])),
};
export const hits = (d) => { let n = 0; for (let t = 0; t < N; t++) for (let i = 0; i < lastOf(d, t); i++) n += d[stepAt('on', t, i)] & 1; return n; };
export const patternTitle = (d) => { const n = hits(d); return n ? `${lengthOf(d)} steps, ${n} hit${n > 1 ? 's' : ''}, ${tempoOf(d)} BPM` : 'Empty'; };

// ------------------------------------------------------------------ settings: the offset is the number the unit gives the setting
export const S = { local: 0x01, channel: 0x06, clockJack: 0x10, autoSync: 0x11, globalTempo: 0x13, accent: 0x20, rollerCc: 0x25, rollerMidi: 0x2b, notes: 0x30, transport: 0x60 };
export const DEFAULT_NOTES = upTo(N).map((t) => 36 + t);
const channel = upTo(16).map((c) => [c, String(c + 1)]);
const NOTES_TO = list(['off', 'USB and MIDI', 'USB', 'MIDI']);
const set = (n, key, label, group, help, more) => ({ key, label, group, offset: n, help, ...more });
const sw = (n, key, label, group, help) => set(n, key, label, group, help, { options: OFF_ON, control: 'switch' });
const ch = (n, key, label, group, help) => set(n, key, label, group, help, { options: channel, control: 'list' });
const cc = (n, key, label, group, help, more) => set(n, key, label, group, help, { min: 0, max: 127, control: 'number', ...more });
const usesCc = (d) => ({ readOnly: d[S.transport] === 2 });
export const SETTINGS_PARAMS = [
  ch(S.channel, 'channel', 'MIDI channel', 'MIDI', 'The channel of notes, program changes and the touch strip'),
  set(0x17, 'seqNotes', 'Sequencer sends notes', 'MIDI', 'Where the notes of a playing pattern go', { options: NOTES_TO, control: 'list' }),
  set(0x21, 'padNotes', 'Pads send notes', 'MIDI', 'Where the notes of the pads go', { options: NOTES_TO, control: 'list' }),
  sw(S.local, 'local', 'Local control', 'MIDI', 'Off: pads and sequencer only send notes, the sounds play from MIDI alone'),
  set(S.clockJack, 'clockJack', 'Clock in / out', 'Sync', 'Pulses at the CLOCK sockets. Set while a pattern plays, it changes when that stops', { options: list(['1 step', '2 PPQ (Korg)', '24 PPQ', '48 PPQ']), control: 'list' }),
  sw(S.autoSync, 'autoSync', 'Auto-sync', 'Sync', 'On: while stopped it follows the first clock that comes in, whatever Sync says'),
  sw(S.globalTempo, 'globalTempo', 'Global BPM', 'Playing', 'On: one tempo for all, not each pattern\'s own'),
  sw(0x16, 'wait', 'Wait to load', 'Playing', 'On: a pattern selected while another plays starts at the end of that one'),
  sw(0x24, 'nextBank', 'Next bank', 'Playing', 'On: a new bank plays at once, with the same pattern number'),
  set(0x23, 'pause', 'Pause', 'Playing', 'Where it goes on after a pause', { options: list(['from where it is', 'from the start']), control: 'list' }),
  set(S.accent, 'accent', 'Accent from', 'Playing', 'Hits of this velocity and more are accents', { min: 1, max: 127 }),
  set(0x22, 'metronome', 'Metronome', 'Playing', 'How often it clicks', { options: list(['1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32']), control: 'list' }),
  set(0x12, 'taps', 'Tap tempo', 'Playing', 'How many taps set the tempo', { options: list(['2 taps', '3 taps', '4 taps'], 2), control: 'list' }),
  sw(0x51, 'randomRepeat', 'Random repeats', 'Playing', 'On: Randomness also changes how often a step repeats'),
  set(0x52, 'repeatChance', 'Repeat probability', 'Playing', 'How likely random repeats are', { min: 0, max: 100, unit: '%', dynamic: (d) => ({ readOnly: !d[0x51] }) }),
  sw(0x50, 'vegas', 'Vegas mode', 'Playing', 'On: the lights play after 10 minutes without use'),
  set(0x53, 'strip', 'Mode', 'Touch strip', 'What it does while a pattern plays', { options: list(['Looper', 'Roller']), control: 'list' }),
  sw(S.rollerMidi, 'rollerMidi', 'MIDI', 'Touch strip', 'On: it sends its controller and is played by it'),
  cc(S.rollerCc, 'rollerCc', 'Controller', 'Touch strip', '0-24 off, 25-49 1/4, 50-74 1/8, 75-99 1/16, 100-127 1/32', { dynamic: (d) => ({ readOnly: !d[S.rollerMidi] }) }),
  set(S.transport, 'transport', 'Sends', 'Transport buttons', 'What Play, Stop and Record send besides MIDI Start and Stop', { options: [[1, 'MIDI CC'], [2, 'MMC'], [3, 'both']], control: 'list' }),
  ...['Play', 'Stop', 'Record'].flatMap((name, i) => [ch(0x61 + i, `trCh${i}`, `${name} channel`, 'Transport buttons', `The channel of ${name}'s controller`), cc(0x64 + i, `trCc${i}`, `${name} controller`, 'Transport buttons', `The controller ${name} sends`)].map((p) => ({ ...p, dynamic: usesCc }))),
  ...DRUMS.map((name, t) => cc(S.notes + t, `note${t}`, name, 'Drum map', `The note ${name} is played by and sends`)),
];
export const SETTINGS_LAYOUT = [{ group: 'MIDI' }, { group: 'Sync' }, { group: 'Playing' }, { group: 'Touch strip' }, { group: 'Transport buttons' }, { group: 'Drum map', wide: true }];
/** The settings of a new unit. */
export function initSettings() {
  const d = new Uint8Array(128);
  for (const [n, v] of [[S.local, 1], [S.channel, 9], [S.clockJack, 2], [0x12, 3], [S.globalTempo, 1], [0x16, 1], [0x17, 1], [S.accent, 0x6e], [0x21, 1], [S.rollerCc, 9], [0x50, 1], [0x52, 100], [S.transport, 3], [0x64, 0x33], [0x65, 0x32], [0x66, 0x36]]) d[n] = v;
  d.set(DEFAULT_NOTES, S.notes);
  return d;
}

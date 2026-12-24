// Behringer RD-8: the values of its patterns, songs and settings with the texts of its OS 2.0.6 (captured from its display
// routines in the emulator; the names of the voices are those on the panel).
import { G, S, P, SHARED, STEPS } from './behringer-rd8-codec.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const VOICES = ['Bass Drum', 'Snare Drum', 'Low Tom', 'Mid Tom', 'Hi Tom', 'Rim Shot', 'Hand Clap', 'Cow Bell', 'Cymbal', 'Open Hat', 'Closed Hat'];
export const TRACKS = ['Accent', ...VOICES];
export const STEP_SIZES = ['1/8', '1/8T', '1/16', '1/16T', '1/32'];
/** Steps in a quarter note. */
export const PER_QUARTER = [2, 3, 4, 6, 8];
export const REPEATS = [[0, 'off'], [1, '1'], [2, '2'], [3, '4'], [4, '8']];
const OFF_ON = [[0, 'off'], [1, 'on']];
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
const channels = (...more) => list([...upTo(16).map((i) => String(i + 1)), ...more]);

const sw = (key, label, group, offset, help, more) => ({ key, label, group, offset, options: OFF_ON, control: 'switch', help, ...more });
/** The values all three kinds of data have. pre: before the keys; g: the groups' names. */
function sharedParams(at, pre, g, section = {}) {
  const mask = (what, label, help) => VOICES.map((v, i) => sw(`${pre}${what}${i}`, v, g.voices, at[what] + (i >> 3), `${help}: ${v}`, { shift: i & 7, bits: 1, mask: label, ...section.play }));
  return [
    { key: `${pre}tempo`, label: 'Tempo', group: g.play, offset: at.tempo, min: 20, max: 240, help: 'BPM', ...section.play },
    { key: `${pre}swing`, label: 'Swing', group: g.play, offset: at.swing, min: 50, max: 75, unit: '%', help: '50 is straight', ...section.play },
    { key: `${pre}prob`, label: 'Probability', group: g.play, offset: at.probability, min: 0, max: 100, unit: '%', help: 'How often a step with Probability on plays', ...section.play },
    { key: `${pre}flam`, label: 'Flam', group: g.play, offset: at.flam, min: 0, max: 24, help: 'The gap before the second hit of a step with Flam on', ...section.play },
    { key: `${pre}size`, label: 'Step size', group: g.play, offset: at.stepSize, options: list(STEP_SIZES), control: 'list', help: 'How long a step is', ...section.play },
    sw(`${pre}poly`, 'Polymeter', g.play, at.poly, 'On: each voice repeats after its own number of steps', section.play),
    ...(at.advance === undefined ? [] : [sw(`${pre}advance`, 'Auto advance', g.play, at.advance, 'On: the song\'s parts play one after the other', section.play)]),
    ...(at.scroll === undefined ? [] : [sw(`${pre}scroll`, 'Auto scroll', g.play, at.scroll, 'On: the step buttons follow the 16 steps that play', section.play)]),
    sw(`${pre}filter`, 'Filter', g.filter, at.filter, 'The filter of the FX bus', section.play),
    { key: `${pre}hpf`, label: 'Filter type', group: g.filter, offset: at.hpf, options: [[0, 'LPF'], [1, 'HPF']], control: 'list', help: 'Low pass or high pass', ...section.play },
    sw(`${pre}auto`, 'Automation', g.filter, at.automation, 'On: the cutoff follows the filter steps, not the knob', section.play),
    ...mask('bus', 'FX bus', 'Goes through the filter and the wave designer'), ...mask('mute', 'Mute', 'Silent'), ...mask('solo', 'Solo', 'Only the voices with solo on are heard'),
    ...upTo(STEPS).map((i) => ({ key: `${pre}cut${i}`, label: `Step ${i + 1}`, group: g.cutoff, offset: at.cutoff + i, min: 0, max: 255, help: 'Cutoff on this step, with Automation on', ...section.cutoff })),
  ];
}
const voiceRows = (pre) => [['bus', 'FX bus'], ['mute', 'Mute'], ['solo', 'Solo']].map(([k, label]) => ({ label, keys: VOICES.map((_v, i) => `${pre}${k}${i}`) }));
const CUT_NOTE = 'Each step sets the filter cutoff (0-255) for as long as it lasts. Used with Filter and Automation on.';
const cutInfo = (end) => ({ note: CUT_NOTE, steps: { lanes: { '': 'Cutoff' }, end } });

// ------------------------------------------------------------------ pattern
const at = SHARED.pattern;
export const HOLD = 0x8e; // what the OS leaves of a step that is taken off: on and the note repeat go
/** A step's note repeat: 0 off, 1-4 for 1, 2, 4 and 8. */
export const repeatOf = (b) => (b & 16 ? 1 + ((b >> 5) & 3) : 0);
export const withRepeat = (b, v) => (v ? (b & 0x8f) | 16 | ((v - 1) << 5) : b & 0x8f);
export const lastOf = (d, t) => (d[at.poly] ? d[P.poly + t] : d[P.last]);
const tg = (t) => `${TRACKS[t]} steps`;
const trackParams = (t) => {
  const p = { section: `t${t}`, group: tg(t) };
  return upTo(STEPS).flatMap((i) => {
    const offset = P.track(t) + i, bit = (key, rest, shift, help) => ({ ...p, key: `t${t}.${key}${i}`, label: `Step ${i + 1}${rest}`, offset, shift, bits: 1, options: OFF_ON, control: 'switch', help });
    return [
      { ...bit('on', '', 0, t ? 'The voice plays on this step' : 'Every voice of this step plays louder'), set: (d, v) => { d[offset] = v ? d[offset] | 1 : d[offset] & HOLD; } },
      bit('prob', ' probability', 2, 'On: it plays as often as Probability says'),
      bit('flam', ' flam', 3, 'On: it is hit twice, Flam apart'),
      { ...p, key: `t${t}.rep${i}`, label: `Step ${i + 1} repeat`, offset, options: REPEATS, control: 'list', help: 'Note repeat: hits within the step', get: (d) => repeatOf(d[offset]), set: (d, v) => { d[offset] = withRepeat(d[offset], v); } },
    ];
  });
};
export const PATTERN_SECTIONS = [{ key: 'play', label: 'Pattern' }, ...TRACKS.map((label, t) => ({ key: `t${t}`, label })), { key: 'random', label: 'Random' }, { key: 'cutoff', label: 'Filter steps' }];
const PG = { play: 'Play', filter: 'Filter', voices: 'Voices', cutoff: 'Filter steps' };
const LENGTHS = 'Steps with polymeter on';
export const PATTERN_PARAMS = [
  { key: 'last', label: 'Last step', group: PG.play, section: 'play', offset: P.last, min: 1, max: STEPS, help: 'How many steps the pattern has' },
  ...sharedParams(at, '', PG, { play: { section: 'play' }, cutoff: { section: 'cutoff' } }),
  ...TRACKS.map((label, t) => ({ key: `poly${t}`, label, group: LENGTHS, section: 'play', offset: P.poly + t, min: 1, max: STEPS, help: `After how many steps ${label} starts again, with Polymeter on` })),
  ...TRACKS.slice(1).map((label, i) => ({ key: `rv${i + 1}`, label, group: 'Random voices', section: 'random', offset: P.randomVoices + i + 1, options: OFF_ON, control: 'switch', help: `${label} can be picked`, get: (d) => (d[P.randomVoices + i + 1] ? 1 : 0) })),
  { key: 'rv0', label: 'Accent', group: 'Random voices', section: 'random', offset: P.randomVoices, options: OFF_ON, control: 'switch', help: 'An accent can be picked', get: (d) => (d[P.randomVoices] ? 1 : 0) },
  ...upTo(STEPS).map((i) => ({ key: `rs${i}`, label: `Step ${i + 1}`, group: 'Random steps', section: 'random', offset: P.randomSteps + (i >> 3), shift: i & 7, bits: 1, options: OFF_ON, control: 'switch', help: 'One of the random voices plays on this step' })),
  ...upTo(12).flatMap(trackParams),
];
export const PATTERN_LAYOUT = [{ group: PG.play }, { group: PG.filter }, { group: PG.voices, wide: true, rows: voiceRows('') }, { group: LENGTHS, wide: true }, { group: 'Random voices', wide: true }, { group: 'Random steps', wide: true }, { group: PG.cutoff, wide: true }, ...TRACKS.map((_x, t) => ({ group: tg(t), wide: true }))];
export const PATTERN_INFO = {
  [LENGTHS]: { note: 'Each voice starts again after its own number of steps. Only used with Polymeter on.' },
  'Random voices': { note: 'The voices a random step picks from.' },
  'Random steps': { note: 'A step that is on plays one of the random voices, another one each time.', steps: { lanes: { '': 'Random' }, end: 'last' } },
  [PG.cutoff]: cutInfo('last'),
  ...Object.fromEntries(TRACKS.map((label, t) => [tg(t), {
    note: t ? 'Each step sets whether the voice plays, whether probability and flam work on it, and its note repeat.' : 'Each step sets whether every voice on it is louder, and whether probability works on that.',
    steps: { lanes: { '': label, probability: 'Probability', flam: 'Flam', repeat: 'Repeat' }, end: (d) => lastOf(d, t) },
  }])),
};
export const hits = (d) => { let n = 0; for (let t = 1; t < 12; t++) for (let i = 0; i < d[P.last]; i++) n += d[P.track(t) + i] & 1; return n; };
export const patternTitle = (d) => (hits(d) ? `${d[P.last]} steps, ${hits(d)} hits, ${d[at.tempo]} BPM` : 'Empty');

// ------------------------------------------------------------------ song
const SO = { play: 'Play ', filter: 'Filter ', voices: 'Voices ', cutoff: 'Filter steps ' };
export const partsOf = (d) => { const n = d.slice(S.parts, S.parts + 16).findIndex((v) => v >= S.END); return n < 0 ? 16 : n; };
export const songTitle = (d) => { const n = partsOf(d); return n ? `Patterns ${Array.from(d.slice(S.parts, S.parts + n), (v) => v + 1).join(' ')}` : 'Empty'; };
export const SONG_SECTIONS = [{ key: 'play', label: 'Song' }, { key: 'cutoff', label: 'Filter steps' }];
export const SONG_PARAMS = [
  { key: 'next', label: 'Next song', group: SO.play, section: 'play', offset: S.next, options: list(upTo(16).map((i) => `Song ${i + 1}`)), control: 'list', help: 'Which one follows when songs are chained' },
  ...sharedParams(SHARED.song, '', SO, { play: { section: 'play' }, cutoff: { section: 'cutoff' } }),
];
export const SONG_LAYOUT = [{ group: SO.play }, { group: SO.filter }, { group: SO.voices, wide: true, rows: voiceRows('') }, { group: SO.cutoff, wide: true }];
export const SONG_INFO = { [SO.cutoff]: cutInfo(() => STEPS) };

// ------------------------------------------------------------------ settings
const PREFS = ['Tempo', 'Swing', 'Probability', 'Flam', 'Filter type', 'Filter on', 'Filter automation', 'Polymeter', 'Step size', 'Auto advance', 'Auto scroll', 'FX bus', 'Mute', 'Solo'];
const FROM = [[0, 'Song'], [1, 'Global'], [2, 'Pattern']];
const SG = { play: 'Global values', filter: 'Global filter', voices: 'Global voices', cutoff: 'Global filter steps' };
const io = { section: 'unit' };
export const SETTINGS_SECTIONS = [{ key: 'unit', label: 'Unit' }, { key: 'notes', label: 'Notes' }, { key: 'global', label: 'Global values' }, { key: 'cutoff', label: 'Global filter steps' }];
export const SETTINGS_PARAMS = [
  { key: 'usbIn', label: 'USB in', group: 'Channels', offset: G.usbIn, options: channels('all', 'out'), control: 'list', help: 'The channel of notes and the cutoff. "out": it takes none', live: 'channels', ...io },
  { key: 'usbOut', label: 'USB out', group: 'Channels', offset: G.usbOut, options: channels('off'), control: 'list', help: 'Never "off" with this editor: the RD-8 then answers nothing', live: 'channels', ...io, after: (_d, v) => (v === 16 ? 'With USB out off nothing can be read any more. Select a channel again.' : null) },
  { key: 'midiIn', label: 'MIDI in', group: 'Channels', offset: G.midiIn, options: channels('all', 'out'), control: 'list', help: 'The channel of notes and the cutoff. "out": it takes none', live: 'channels', ...io },
  { key: 'midiOut', label: 'MIDI out', group: 'Channels', offset: G.midiOut, options: channels('off'), control: 'list', help: 'The channel its patterns are sent on', live: 'channels', ...io },
  sw('toUsb', 'Forward to USB', 'Channels', G.toUsb, 'What comes in at MIDI IN also goes out over USB', { live: 'thru', ...io }),
  sw('toMidi', 'Forward to MIDI', 'Channels', G.toMidi, 'What comes in over USB also goes out at MIDI OUT', { live: 'thru', ...io }),
  sw('softThru', 'Soft thru', 'Channels', G.softThru, 'What comes in at MIDI IN also goes out at MIDI OUT', { live: 'thru', ...io }),
  { key: 'id', label: 'Device ID', group: 'Channels', offset: G.id, options: channels(), control: 'list', help: 'Its number in SysEx. With 0 on the Connect page the editor reaches it whatever it is', live: 'unitId', ...io },
  { key: 'clock', label: 'Clock source', group: 'Clock and triggers', offset: G.clockSource, options: [[0, 'INT'], [1, 'MIDI'], [2, 'USB'], [3, 'TRIG']], control: 'list', help: 'Changing it stops the RD-8', live: 'clockSource', ...io },
  { key: 'clockMode', label: 'Analog clock', group: 'Clock and triggers', offset: G.clockMode, options: list(['1PP', '2PP', '4PP', '24PP', '48PP']), control: 'list', help: 'Pulses in a quarter note at the clock sockets. Changing it stops the RD-8', live: 'clockMode', ...io },
  ...[0, 1].map((n) => ({ key: `trig${n}`, label: `Trigger out ${n + 1}`, group: 'Clock and triggers', offset: G.triggers + n, options: list(VOICES, 1), control: 'list', help: 'The voice this socket follows', live: 'trigger', index: n, ...io })),
  { key: 'chain', label: 'Chain songs', group: 'Clock and triggers', offset: G.chain, options: [[0, 'hold'], [1, 'loop'], [2, 'stop']], control: 'list', help: 'At the end of a song: its last bar again, all of it again, or stop', live: 'chain', ...io },
  ...PREFS.map((label, i) => ({ key: `pref${i}`, label, group: 'Taken from', offset: G.prefs + i, options: FROM.filter(([v]) => (i === 9 ? v < 2 : i === 10 ? v > 0 : true)), control: 'list', help: `Whose ${label} plays: the song's, the global one or the pattern's`, live: 'prefs', ...io })),
  ...VOICES.map((label, i) => ({ key: `note${i}`, label, group: 'MIDI notes', section: 'notes', offset: G.notes + i, min: 0, max: 127, control: 'number', help: `The note ${label} is played by and sends`, live: 'notes' })),
  ...sharedParams(SHARED.settings, 'g.', SG, { play: { section: 'global' }, cutoff: { section: 'cutoff' } }),
];
export const SETTINGS_LAYOUT = [{ group: 'Channels' }, { group: 'Clock and triggers' }, { group: 'Taken from' }, { group: 'MIDI notes' }, { group: SG.play }, { group: SG.filter }, { group: SG.voices, wide: true, rows: voiceRows('g.') }, { group: SG.cutoff, wide: true }];
const STORED = 'Go to the RD-8 with Send settings.';
export const SETTINGS_INFO = {
  'Taken from': { note: 'Whose values play. The defaults: tempo, swing and step size from the pattern, the rest global.' },
  [SG.play]: { note: `Play where "Taken from" is Global. ${STORED}` }, [SG.filter]: { note: STORED }, [SG.voices]: { note: STORED },
  [SG.cutoff]: { ...cutInfo(() => STEPS), note: `${CUT_NOTE} ${STORED}` },
};

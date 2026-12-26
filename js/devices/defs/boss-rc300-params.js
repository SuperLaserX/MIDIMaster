// Boss RC-300: every setting of a memory and of the setup with the texts of its display (boss-rc300-data.js, from its own OS 1.05).
import * as D from './boss-rc300-data.js';
import * as F from './boss-rc300-files.js';
import { nice as plain, seconds, measures } from './boss-rc-text.js';

const { ID, get, put } = F, upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (n) => D.LISTS[n - 1].split('|');
const WORDS = { 'GT > BASS': 'Guitar to bass', 'MAIN OUT TRACKS': 'Main out: tracks', 'MAIN OUT TR&RHY': 'Main out: tracks and rhythm', 'MAIN OUT TOTAL': 'Main out: all', 'MAIN+SUB': 'Main + Sub', 'FX ON/OFF + ASGN': 'FX on/off and assigns', 'MEM Tempo(TAP)': 'Memory tempo (tap)', 'MEM SingleTrPlay': 'Memory single track play', 'INPUT MASTER LEV': 'Input master level', 'EFFECT CONTROL': 'Main control of the effect', 'REC > OVERDUB': 'Record, then overdub', 'REC > PLAY': 'Record, then play' };
export const nice = (t) => WORDS[t] ?? (/ OCT/.test(t) ? t.replace(/OCT/g, 'octaves').replace(/([+-]1) octaves/, '$1 octave').replace('VIBRATO', 'vibrato').replace('&', 'and') : null) ?? plain(t.replace(/^RHY /, 'Rhythm ').replace(/^MEM /, 'Memory ').replace(/^TRACK(\d)/, 'TR$1')).replace(/^TR(\d)/, 'Track $1').replace(/ ([A-Z])([a-z]+)/g, (_, a, b) => ` ${a.toLowerCase()}${b}`);
const AMOUNT = new Set([8, 24, 32, 33, 34, 41]), SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const chooser = (texts, from = 0) => ({ options: texts.map((x, i) => [from + i, x]), control: 'list' });
const delay = (v) => (v > 600 ? plain(D.DELAY_NOTES[v - 601]) : `${v} ms`), DELAY = 110, RHYTHM = chooser(['Off', 'Standby', 'On']);
const amount = (t) => (t === 'OFF' ? 'Off' : /MEAS$/.test(t) ? plain(t) : t === 'CENTER' ? 'Center' : t);
/** Limits and texts of a value. p: the number of the setting; n: its list of texts. */
function shape(p, lo, hi, n) {
  if (p === DELAY) return { min: lo, max: hi, format: delay };
  if (p === ID.TEMPO || p === ID.LOOP_TEMPO) return { min: lo, max: hi, format: (v) => (v / 10).toFixed(1) };
  if (!n) return { min: lo, max: hi };
  if (n === 9) return SWITCH;
  const t = list(n); return AMOUNT.has(n) ? { min: lo, max: hi, format: (v) => amount(t[v - lo] ?? String(v)) } : chooser(t.map(nice), lo);
}
function param(p, label, card, section, more = {}, i = 0, tag = '') { const [, lo, hi, , n] = D.VALUES[p]; return { key: `${section ?? 'setup'}.${p}${tag}`, label, group: card, section, size: 4, littleEndian: true, offset: F.place(p, i), ...shape(p, lo, hi, n), ...more }; }

// ---------------------------------------------------------------- tracks
const AUTO = 0, FREE = -1, SHOWN = 200;
const measureText = (v) => (v === AUTO ? 'Auto' : v === FREE ? 'Free' : measures(v));
export const measureOf = (d, t) => [AUTO, FREE][get(d, ID.MEASURE_MODE, t)] ?? Math.max(1, get(d, ID.MEASURES, t));
export function setMeasure(d, t, v) { put(d, ID.MEASURE_MODE, v === AUTO ? 0 : v === FREE ? 1 : 2, t); if (v > 0) put(d, ID.MEASURES, v, t); }
const measureList = (now) => { const l = [AUTO, FREE, ...upTo(SHOWN).map((i) => i + 1)]; if (now > SHOWN) l.push(now); return l.map((v) => [v, measureText(v)]); };
function trackParams(t) {
  const card = `Track ${t + 1}`, p = (n, label, more) => param(n, label, card, 'tracks', more, t, `.${t + 1}`), own = { key: '', group: card, section: 'tracks' };
  return [
    p(49, 'Play level'), p(50, 'Recording level'), p(51, 'Pan'), p(46, 'Play mode', { help: 'One shot: plays once and stops; no overdub' }), p(47, 'Reverse'), p(48, 'Stop'), p(56, 'Output'),
    { ...own, key: `tracks.measure.${t + 1}`, label: 'Measure', control: 'list', options: measureList(0), get: (d) => measureOf(d, t), set: (d, v) => setMeasure(d, t, v), help: 'The length of the track. With a loop on the track it belongs to the loop',
      dynamic: (d) => ({ readOnly: F.hasLoop(d, t), options: measureList(measureOf(d, t)) }) },
    p(ID.LOOP_SYNC, 'Loop sync'), p(ID.TEMPO_SYNC, 'Tempo sync'),
    { ...own, key: `tracks.loop.${t + 1}`, label: 'Loop', readOnly: true, min: 0, max: F.MAX_FRAMES, get: (d) => (F.hasLoop(d, t) ? get(d, ID.LENGTH, t) : 0), set() {}, format: (v) => (v ? seconds(v) : 'None'), help: 'Its length. Loops are on the Loops page' },
    p(ID.LOOP_TEMPO, 'Loop tempo', { readOnly: true, help: 'The tempo the loop was recorded at', dynamic: (d) => ({ hidden: !F.hasLoop(d, t) }) }),
  ];
}

// ---------------------------------------------------------------- the Loop FX
const FX_LABELS = [['Semitones'], ['Rate', 'Depth', 'Manual', 'Resonance', 'Gate rate'], ['Rate', 'Depth', 'Manual', 'Resonance', 'Step rate'], ['Wave', 'Rate', 'Depth'], ['Wave shape', 'Rate', 'Depth'], ['Mode', 'Rate', 'Direct mix'], ['Pitch', 'Rise time', 'Fall time'], ['Rate', 'Depth', 'Effect level'], ['Pitch'], ['Color'], ['Color'], ['Level'], ['Rate', 'Depth', 'Frequency', 'Resonance', 'Level'], ['Mode', 'Time', 'Feedback', 'Effect level'], ['Level'], ['Mode', 'Drive', 'Bottom', 'Tone', 'Level']];
export const EFFECT_NAMES = list(D.VALUES[ID.FX_TYPE][4]).map(nice);
export const groupOf = (type) => D.GROUPS.findLastIndex((from) => type >= from);
/** Sets the type of the Loop FX as the unit does: its group, and the last type of that group (what its group button calls up). */
export function setEffect(d, type) { const c = groupOf(type); put(d, ID.FX_TYPE, type); put(d, ID.FX_GROUP, c); put(d, ID.FX_LAST, type, c); return d; }
const GROUP_NAMES = list(D.VALUES[ID.FX_GROUP][4]).map(nice);
const effectParams = [
  param(ID.FX_ON, 'On', 'Loop FX', 'fx', SWITCH), param(ID.FX_TARGET, 'Target', 'Loop FX', 'fx', { help: 'What goes through the effect' }),
  param(ID.FX_TYPE, 'Effect', 'Loop FX', 'fx', { relayout: true, options: EFFECT_NAMES.map((x, i) => [i, x]), set: (d, v) => setEffect(d, v) }),
  ...D.EFFECTS.flatMap((set, type) => set.map((p, i) => param(p, FX_LABELS[type][i], 'Loop FX', 'fx', { dynamic: (d) => ({ hidden: get(d, ID.FX_TYPE) !== type }) }))),
  ...GROUP_NAMES.map((name, c) => { const from = D.GROUPS[c], types = upTo(D.GROUPS[c + 1] - from).map((i) => from + i); return param(ID.FX_LAST, name, 'Effect buttons', 'fx', { key: `fx.last.${c}`, get: (d) => Math.max(from, Math.min(from + types.length - 1, get(d, ID.FX_LAST, c))), set: (d, v) => put(d, ID.FX_LAST, v, c), // limited as by the unit (6003A3B8h): a new memory has 0
    options: types.map((v) => [v, EFFECT_NAMES[v]]), control: 'list', format: undefined, help: `The effect that the ${name} button calls up`,
    ...(types.length === 1 ? { readOnly: true } : {}), dynamic: (d) => ({ readOnly: types.length === 1 || groupOf(get(d, ID.FX_TYPE)) === c }) }); }),
];

// ---------------------------------------------------------------- assigns
const ASSIGNS = 8, patterns = (d) => D.PATTERNS[get(d, ID.BEAT)].split('|').map((x, i) => [i, x]);
export const targetName = (n) => nice(D.TARGETS[n][0]);
/** What the target of assign i takes: limits and texts; null for a function, which the display shows as "---". */
export function targetShape(d, i) {
  const [, p, , lo, hi, n] = D.TARGETS[get(d, ID.TARGET, i)] ?? []; if (p === undefined || p === -1) return null;
  return n === -1 ? { options: patterns(d), control: 'list' } : shape(p, lo, hi, n);
}
const ends = (d, i) => { const s = targetShape(d, i), l = s?.options; return !s ? [0, 1] : l ? [l[0][0], l.at(-1)[0]] : [s.min, s.max]; };
const setEnds = (d, i) => { const [lo, hi] = ends(d, i); put(d, ID.MIN, lo, i); put(d, ID.MAX, hi, i); };
const PLAIN = { options: undefined, format: undefined, control: undefined };
function assignParams(i) {
  const p = (n, label, more) => param(n, label, 'Assigns', 'assigns', more, i, `.${i + 1}`);
  const end = (d) => { const s = targetShape(d, i), [min, max] = ends(d, i); return s ? { ...PLAIN, min, max, ...s } : { hidden: true }; };
  return [p(ID.SWITCH, 'On'), p(ID.SOURCE, 'Source'), p(ID.MODE, 'Mode'), p(ID.TARGET, 'Target', { relayout: true, set: (d, v) => { if (get(d, ID.TARGET, i) === v) return; put(d, ID.TARGET, v, i); setEnds(d, i); } }), p(ID.MIN, 'Minimum', { dynamic: end }), p(ID.MAX, 'Maximum', { dynamic: end })];
}
/** A new beat: the first pattern, and the ends of the assigns of the pattern, as on the unit. */
function setBeat(d, v) { if (get(d, ID.BEAT) === v) return; put(d, ID.BEAT, v); put(d, ID.PATTERN, 0); for (const i of upTo(ASSIGNS)) if (D.TARGETS[get(d, ID.TARGET, i)]?.[1] === ID.PATTERN) setEnds(d, i); }

// ---------------------------------------------------------------- the memory and the setup
const mem = (p, label, card, more) => param(p, label, card, 'memory', more), rhythm = (p, label, more) => param(p, label, 'Rhythm', 'rhythm', more);
export const MEMORY_PARAMS = [
  ...[0, 1, 2].flatMap(trackParams),
  rhythm(ID.RHYTHM, 'Rhythm', { ...RHYTHM, help: 'Standby: starts with the loops' }), rhythm(68, 'Level'), rhythm(ID.BEAT, 'Beat', { relayout: true, set: setBeat, help: 'Fixed on the RC-300 once a track is recorded' }), rhythm(ID.PATTERN, 'Pattern', { options: upTo(56).map((i) => [i, `Pattern ${i + 1}`]), control: 'list', dynamic: (d) => ({ options: patterns(d) }) }),
  rhythm(65, 'Count-in, recording'), rhythm(66, 'Count-in, playing'), rhythm(67, 'Stop'), rhythm(69, 'Output'),
  mem(ID.TEMPO, 'Tempo', 'Memory'), mem(29, 'Level', 'Memory'), mem(39, 'Reverb level', 'Memory'), mem(36, 'Fade-out time', 'Memory', { help: 'For tracks with Stop set to Fade out' }), mem(38, 'Single track play', 'Memory', { help: 'Only one track plays at a time' }), mem(30, 'Track change', 'Memory', { help: 'When the next track starts, with Single track play on' }),
  mem(33, 'Overdub', 'Recording', { help: 'Replace: the new sound takes the place of the old' }), mem(34, 'Recording', 'Recording'), mem(37, 'Auto recording', 'Recording', { help: 'Recording starts when you play' }), mem(31, 'Input to output', 'Recording', { help: 'Where the sound of the inputs goes' }), mem(32, 'Tempo from', 'Recording', { help: 'MIDI: follows the MIDI clock' }),
  ...effectParams, ...upTo(ASSIGNS).flatMap(assignParams),
];

let names = [];
export const setNames = (l) => { names = l ?? []; };
export const memoryText = (k) => `${String(k + 1).padStart(2, '0')} ${names[k] ?? ''}`.trim();
export const memoryList = () => upTo(F.MEMORIES).map((k) => [k, memoryText(k)]);
const picker = { control: 'list', options: upTo(F.MEMORIES).map((k) => [k, String(k + 1).padStart(2, '0')]), dynamic: () => ({ options: memoryList() }) };
const sys = (p, label, card, more) => param(p, label, card, undefined, more);
/** Kept by the unit for itself: the ends of its expression pedal, and whether it has to look through its files. */
export const OWN = [0, 1, 2];
export const SYSTEM_PARAMS = [
  sys(ID.IN_USE, 'Memory in use', 'General', { ...picker, dynamic: () => ({ options: memoryList(), readOnly: true }), help: 'The memory that was selected last. Choose another on the RC-300, or with Load on the unit' }),
  sys(ID.LCD, 'Contrast', 'General', { ...PLAIN, control: undefined, min: 0, max: 15, format: (v) => String(v + 1) }), sys(17, 'Auto off', 'General', { help: 'Switches itself off after 10 hours without use' }), sys(8, 'Knobs', 'General', { help: 'What the knobs do after a change of memory' }),
  sys(6, 'First memory', 'Pedals', { ...picker, help: 'The pedals step through the memories from the first to the last' }), sys(7, 'Last memory', 'Pedals', picker), sys(5, 'Loop FX pedal', 'Pedals'), sys(10, 'Record pedal', 'Pedals', { help: 'What follows a recording' }), sys(9, 'Auto recording threshold', 'Pedals', { help: 'How loud the input is when Auto recording starts' }),
  sys(11, 'Input', 'Outputs', { help: 'Memory: each memory has its own setting' }), sys(12, 'Track 1', 'Outputs'), sys(13, 'Track 2', 'Outputs'), sys(14, 'Track 3', 'Outputs'), sys(15, 'Rhythm', 'Outputs'), sys(16, 'Sub out level', 'Outputs'),
  sys(27, 'USB mode', 'USB', { help: 'Storage: the drive with the memories. Audio: sound and MIDI' }), sys(24, 'Input level', 'USB'), sys(25, 'Output level', 'USB'), sys(26, 'Input goes to', 'USB', { help: 'Where the sound from the computer goes' }),
  sys(19, 'Receive channel', 'MIDI'), sys(20, 'Omni', 'MIDI', { help: 'Receives on all channels' }), sys(21, 'Send channel', 'MIDI', { options: [...upTo(16).map((i) => [i, String(i + 1)]), [16, 'As the receive channel']] }), sys(22, 'Tempo from', 'MIDI', { help: 'Memory: each memory has its own setting' }), sys(23, 'Send program changes', 'MIDI'),
  sys(18, 'Roland sync messages', 'MIDI', { ...SWITCH, help: 'Also follows the position in the transport messages of Roland devices. The RC-300 does not show this setting' }),
];

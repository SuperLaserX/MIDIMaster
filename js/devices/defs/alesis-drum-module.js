// Alesis D4 (1991) and DM5 (1996) drum modules: one software family (8031, 64 KB EPROM), one SysEx protocol and one
// drum set format; alesis-d4.js and alesis-dm5.js give the differences. Everything here is taken from the units' own
// code (D4 v1.04, DM5 v1.02; addresses below are the D4's) and checked by running that code in an emulator
// (tools/alesis/emu/d4_units.mjs, check_d4.mjs) and on a D4. See docs/devices/alesis-d4.md and alesis-dm5.md.
//
// SysEx F0 00 00 0E <model> <ch> <op> ... F7 (receiver 2746): model 06 (D4) / 13 (DM5); ch = the unit's channel, or 7F,
// which it always takes (the editor sends 7F). Checksum: the sum of the data bytes & 7F, last before F7.
//   00 system         flags, channel, set number (no checksum; the number may be left out)
//   01 edit buffer    a drum set (334 bytes) + checksum          20 + n  drum set n (0-20), the same bytes
//   03 program table  128 set numbers + checksum
//   04 display        32 characters (the DM5 shows the first 16), no checksum
//   05 triggers       12 gains, 12 x (velocity curve, crosstalk, noise, decay) + checksum
//   40 41 42 43 44, 60 + n   requests (44 is of no use: it answers with the "sending" text it has just shown). The reply to 40 carries the op byte of the dump sent before it (the OS builds it
//   without setting it, 26AB): it is known by its length, 11.
// The DM5 answers 42 twice: with its own model byte, then with the D4's (so that a D4 can take it), and takes a D4's.
//
// A drum set, 334 bytes: [0-13] name, [14] root note (0-67), [15] footswitch closing note, [16] footswitch held note,
// [17-28] the notes of triggers 1-12 (all relative to the root, 0-60), [29-333] 61 notes x 5: volume 0-99;
// voice group (bits 0-2), output (3), pan 0-6 (4-6); voice; pitch hundredths 0-99; semitones + 4 (0-2), mode (3-4).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { byteName } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { demoKit, DEMO_KIT_NAMES } from './demo-sounds.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';

export const SET_SIZE = 334;
export const NOTES = 61;
export const SETS = 21;
export const ROOT_MAX = 67;
const NOTE_AT = 29;
const TRIG_AT = 3; // the Setup object: system 3 bytes, triggers 60, program change table 128
const TABLE_AT = TRIG_AT + 60;
export const SETUP_SIZE = TABLE_AT + 128;
const EDITED = 0x10;

const pp2 = (n) => String(n).padStart(2, '0');
const pp3 = (n) => String(n).padStart(3, '0');
const sum7 = (b) => b.reduce((a, x) => a + x, 0) & 0x7f;
const recordAt = (i) => NOTE_AT + 5 * i;

/** -4.00 to +3.99 semitones as the display writes them (0AFE). */
export const pitchText = (v) => `${v < 0 ? '-' : '+'}${Math.floor(Math.abs(v) / 100)}.${pp2(Math.abs(v) % 100)}`;
export const PAN_TEXTS = ['<3', '<2', '<1', '<>', '1>', '2>', '3>'];

/** A drum set that every check of the receiver passes (values out of range put to their nearest). */
export function cleanSet(d, counts) {
  const x = Uint8Array.from(d);
  for (let i = 0; i < 14; i++) x[i] &= 0x7f;
  x[14] = Math.min(x[14], ROOT_MAX);
  for (let i = 15; i < NOTE_AT; i++) x[i] = Math.min(x[i], NOTES - 1);
  for (let i = 0; i < NOTES; i++) {
    const a = recordAt(i);
    x[a] = Math.min(x[a], 99);
    if ((x[a + 1] >> 4 & 7) > 6) x[a + 1] = (x[a + 1] & 0x0f) | 0x60;
    x[a + 1] &= 0x7f;
    if ((x[a + 1] & 7) >= counts.length) { x[a + 1] &= 0x78; x[a + 2] = 0; }
    if (x[a + 2] >= counts[x[a + 1] & 7]) x[a + 2] = 0;
    x[a + 3] = Math.min(x[a + 3], 99);
    x[a + 4] &= 0x1f;
  }
  return x;
}

/**
 * o: { id, name ('D4'), model (SysEx byte), version ([1, 4]), data (the generated tables), voiceNumber(v) -> text, noteNames (12),
 *      displayLength, map (display characters), chars, text: { mode, modes, outputs, foot, ... }, alsoTriggers (the DM5: D4 trigger dumps) , coverage }
 */
export function drumModule(o) {
  const { VOICES, FACTORY_TRIGGERS, FACTORY_TABLE, FACTORY_SYSTEM } = o.data;
  const COUNTS = VOICES.map(([, v]) => v.length);
  const HDR = [0xf0, 0x00, 0x00, 0x0e, o.model];
  const T = o.text;
  const isUnit = (raw, model = o.model) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0 && raw[3] === 0x0e && raw[4] === model && raw.length >= 8;
  const op = (raw) => raw[6];
  const noteText = (n) => `${pp3(n)} ${o.noteNames[n % 12]}${Math.floor(n / 12) - 2}`;
  const voiceText = (g, v) => `${VOICES[g]?.[0] ?? '?'}/${o.voiceNumber(v)}${o.voiceSep}${VOICES[g]?.[1][v] ?? '?'}`;

  // ---------------------------------------------------------------- messages
  const msg = {
    request: (code) => [...HDR, 0x7f, code, 0xf7],
    data: (code, d) => { const b = Array.from(d, (x) => x & 0x7f); return [...HDR, 0x7f, code, ...b, sum7(b), 0xf7]; },
    edit: (d) => msg.data(0x01, cleanSet(d, COUNTS)),
    set: (n, d) => msg.data(0x20 + n, cleanSet(d, COUNTS)),
    // the set number only when a set is loaded (play): otherwise the number the unit shows is left alone
    system: (flags, channel, set = null) => [...HDR, 0x7f, 0x00, flags & 0x7f, channel & 0x0f, ...(set == null ? [] : [set]), 0xf7],
    triggers: (s) => msg.data(0x05, s.subarray(TRIG_AT, TABLE_AT)),
    table: (s) => msg.data(0x03, s.subarray(TABLE_AT, SETUP_SIZE)),
    display: (text) => [...HDR, 0x7f, 0x04, ...Array.from(String(text).slice(0, o.displayLength).padEnd(32), (c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) > 126 ? 32 : c.charCodeAt(0))), 0xf7],
  };
  const checked = (raw) => raw[raw.length - 2] === sum7(Array.from(raw.slice(7, -2)));
  const isSystem = (raw) => isUnit(raw) && raw.length === 11 && raw[10] === 0xf7;
  const isEdit = (raw) => isUnit(raw) && op(raw) === 0x01 && raw.length === 343 && checked(raw);
  const setNumber = (raw) => (isUnit(raw) && raw.length === 343 && op(raw) >= 0x20 && op(raw) < 0x20 + SETS && checked(raw) ? op(raw) - 0x20 : -1);
  const isTriggers = (raw) => (isUnit(raw) || (!!o.alsoTriggers && isUnit(raw, o.alsoTriggers))) && op(raw) === 0x05 && raw.length === 69 && checked(raw);
  const isTable = (raw) => isUnit(raw) && op(raw) === 0x03 && raw.length === 137 && checked(raw);
  const isDisplay = (raw) => isUnit(raw) && op(raw) === 0x04 && (raw.length === 8 + o.displayLength || raw.length === 40);
  const isDump = (raw) => isSystem(raw) || isEdit(raw) || setNumber(raw) >= 0 || isTriggers(raw) || isTable(raw);
  const setData = (raw) => Uint8Array.from(raw.slice(7, 341));
  /** A dump message as the unit takes it back: the system dump with its own op byte, a D4's trigger setup as the DM5's. */
  const normal = (raw) => (isSystem(raw) ? Uint8Array.from([...raw.slice(0, 6), 0x00, ...raw.slice(7)]) : isTriggers(raw) && raw[4] !== o.model ? Uint8Array.from([...HDR, ...raw.slice(5)]) : raw);

  // ---------------------------------------------------------------- the drum set
  const NAME = byteName({ at: 0, length: 14, map: o.map });
  const VOICE_OPTIONS = VOICES.flatMap(([, list], g) => list.map((_, v) => [(g << 7) | v, voiceText(g, v)]));
  /** A drum set of our own (n: which of the unit's sounds), notes from 036. Used for a new set and by the demo unit. */
  function madeSet(n, name) {
    const d = new Uint8Array(SET_SIZE), list = demoKit(n, VOICE_OPTIONS.map(([, t]) => t)), at = new Map(list.map((x) => [x.note - 36, x]));
    NAME.set(d, name); d[14] = 36; d[15] = 8; d[16] = 6;
    [0, 2, 6, 10, 9, 5, 13, 15, 3, 18, 20, 25].forEach((k, t) => { d[17 + t] = k; });
    for (let i = 0; i < NOTES; i++) {
      const x = at.get(i) ?? list[(i * 3) % list.length], v = VOICE_OPTIONS[x.sound][0], a = recordAt(i);
      d[a] = Math.round(x.level * 99); d[a + 1] = (v >> 7) | (Math.round(3 + x.pan * 3) << 4); d[a + 2] = v & 0x7f; d[a + 4] = 4 | (x.muteGroup ? 2 << 3 : 0);
    }
    return cleanSet(d, COUNTS);
  }
  const initSet = () => madeSet(0, 'Init');
  const MODES = T.modes.map((t, i) => [i, t]);
  const OUTPUTS = T.outputs.map((t, i) => [i, t]);
  // every change sends the whole set to the edit buffer (the unit takes no smaller piece of one)
  const markEdited = (ctx) => { const s = ctx?.data?.system; if (s?.length === SETUP_SIZE) s[0] |= EDITED; };
  const sendSet = (_v, ctx, d) => { markEdited(ctx); return msg.edit(d); };
  const live = { send: sendSet, sendKey: 'set' };
  const COLUMNS = [
    { key: 'voice', label: 'Voice', help: 'The sound the note plays: its group, number and name as the display shows them' },
    { key: 'vol', label: 'Volume', help: '00-99', dims: true },
    { key: 'pan', label: 'Pan', help: '<3 (left) to 3> (right), as the display shows it' },
    { key: 'pitch', label: 'Pitch', help: 'In cents, -400 to +399; beside it as the display shows it, in semitones' },
    { key: 'mode', label: T.mode, help: `${T.modes[0]}: the note overlaps itself. ${T.modes[1]}: it cuts itself off. ${T.modes[2]}, ${T.modes[3]}: notes of the same group cut each other off (hi-hats)` },
    { key: 'out', label: 'Output', help: 'The pair of outputs the note plays from' },
  ];
  const noteParams = (i) => {
    const a = recordAt(i), base = { group: 'Notes', section: 'notes', ...live };
    const label = (t) => `Note ${i + 1} ${t}`;
    return [
      { ...base, key: `n${i}.voice`, label: label('sound'), offset: a + 1, options: VOICE_OPTIONS, relayout: true,
        get: (d) => ((d[a + 1] & 7) << 7) | d[a + 2], set: (d, v) => { d[a + 1] = (d[a + 1] & 0x78) | (v >> 7); d[a + 2] = v & 0x7f; } },
      { ...base, key: `n${i}.vol`, label: label('volume'), offset: a, min: 0, max: 99 },
      { ...base, key: `n${i}.pan`, label: label('pan'), offset: a + 1, shift: 4, bits: 3, options: PAN_TEXTS.map((t, v) => [v, t]) },
      { ...base, key: `n${i}.pitch`, label: label('pitch'), offset: a + 3, min: -400, max: 399, format: pitchText,
        get: (d) => ((d[a + 4] & 7) - 4) * 100 + d[a + 3], set: (d, v) => { const x = v + 400; d[a + 3] = x % 100; d[a + 4] = (d[a + 4] & 0x18) | Math.floor(x / 100); } },
      { ...base, key: `n${i}.mode`, label: label(T.mode.toLowerCase()), offset: a + 4, shift: 3, bits: 2, options: MODES },
      { ...base, key: `n${i}.out`, label: label('output'), offset: a + 1, shift: 3, bits: 1, options: OUTPUTS },
    ];
  };
  const noteName = (d, i) => { const a = recordAt(i); return voiceText(d[a + 1] & 7, d[a + 2]); };
  /** The list of the set's 61 notes (0-60 from the root), each with the sound on it. */
  const noteOptions = (d) => Array.from({ length: NOTES }, (_, i) => [i, d ? `${noteText(d[14] + i)}  ${noteName(d, i)}` : `Note ${i + 1}`]);
  const notePick = (key, label, group, offset, help) => ({ key, label, group, section: 'setup', offset, options: noteOptions(null), dynamic: (d) => ({ options: noteOptions(d) }), help, ...live });
  const SET_PARAMS = [
    { key: 'root', label: 'Root note', group: 'Drum set', section: 'setup', offset: 14, options: Array.from({ length: ROOT_MAX + 1 }, (_, n) => [n, noteText(n)]), relayout: true,
      help: 'The MIDI note of the first of the set\'s 61 notes. The set, its triggers and its footswitch notes all move with it.', ...live },
    notePick('footClose', 'Closing note', 'Footswitch', 15, 'The note a hi-hat pedal plays when it closes (trigger 1 must have a velocity curve)'),
    notePick('footHeld', 'Held note', 'Footswitch', 16, 'The note trigger 1 plays instead of its own while the hi-hat pedal is held down'),
    ...Array.from({ length: 12 }, (_, t) => notePick(`trig${t}`, `Trigger ${pp2(t + 1)} note`, 'Trigger notes', 17 + t, `The note trigger input ${t + 1} plays${o.unassigned ? ` (its velocity curve at 0 on the Setup page: ${o.unassigned})` : ''}`)),
    ...Array.from({ length: NOTES }, (_, i) => noteParams(i)).flat(),
  ];
  function usedBy(d, i) {
    const u = [];
    for (let t = 0; t < 12; t++) if (d[17 + t] === i) u.push(`trigger ${t + 1}`);
    if (d[15] === i) u.push('footswitch closing');
    if (d[16] === i) u.push('footswitch held');
    return u;
  }
  const playChannel = (g) => { const s = g?.loadedKeys?.has?.('system') ? g.objectData?.system : null; return s && s[0] & 1 ? s[1] & 15 : g?.channel ?? 0; };
  const kit = {
    label: 'Notes', section: 'notes', octave: -2,
    maps: (d) => [{
      key: String(d[14]), label: `${noteText(d[14])} to ${noteText(d[14] + NOTES - 1)}`, title: 'The set\'s 61 notes, from its root note',
      kit: { label: NAME.get(d).trim(), title: 'The drum set in the edit buffer', notes: Array.from({ length: NOTES }, (_, i) => { const u = usedBy(d, i); return { note: d[14] + i, label: VOICES[d[recordAt(i) + 1] & 7]?.[1][d[recordAt(i) + 2]] ?? '?', title: u.length ? `Played by ${u.join(', ')}` : '' }; }) },
    }],
    columns: COLUMNS,
    // the row's place in the set: its note less the root (the map's key; the table is redrawn when the root changes)
    param: (key, col, note) => paramByKey.get(`n${note - Number(key)}.${col}`),
    channel: (_m, g) => playChannel(g),
    playTitle: `Play a note on the ${o.name} when its name is clicked`,
  };
  const paramByKey = new Map(SET_PARAMS.map((p) => [p.key, p]));

  // ---------------------------------------------------------------- the setup: system, triggers, program change table
  const onOff = [[0, T.off], [1, T.on]];
  const sendSystem = (_v, _ctx, d) => msg.system(d[0], d[1]);
  const flag = (key, label, shift, options, help) => ({ key, label, section: 'midi', group: shift === 5 ? 'Footswitch' : 'MIDI', offset: 0, shift, bits: 1, options, help, send: sendSystem, sendKey: 'system' });
  const setList = programList({ object: 'set', count: SETS });
  const trigParam = (t, i, label, help, extra) => ({ key: `t${t}.${label}`, label: `Trigger ${pp2(t + 1)} ${label}`, section: 'triggers', group: 'Triggers', offset: i, min: 0, max: 99, control: 'number', help, send: (_v, _c, d) => msg.triggers(d), sendKey: 'triggers', ...extra });
  const SETUP_PARAMS = [
    { key: 'channel', label: 'Channel', section: 'midi', group: 'MIDI', offset: 1, options: [[0, T.omni], ...Array.from({ length: 16 }, (_, c) => [c + 1, pp2(c + 1)])],
      get: (d) => (d[0] & 1 ? (d[1] & 15) + 1 : 0), set: (d, v) => { d[0] = (d[0] & ~1) | (v ? 1 : 0); d[1] = v ? v - 1 : 0; },
      help: `${T.omni}: it plays on every channel and sends on channel 1`, send: sendSystem, sendKey: 'system' },
    flag('thru', 'Thru', 1, onOff, T.thruHelp),
    flag('pchg', T.pchg, 2, onOff, 'Program changes load drum sets, through the program change table'),
    flag('ctrl', T.ctrl, 3, onOff, 'Take controllers: CC 7 as the volume, NRPNs and data entry for the values of its panel'),
    flag('chase', 'Note chase', 6, onOff, 'The display follows the notes played (the NOTE CHASE button and its light)'),
    flag('foot', 'Mode', 5, T.foot.map((t, i) => [i, t]), 'What the footswitch does: a hi-hat pedal, or the next drum set'),
    { key: 'current', label: 'Drum set', section: 'midi', group: 'Now loaded', offset: 2, options: setList.options, dynamic: setList.dynamic, readOnly: true, help: 'The set the unit loaded last. Load another with Play on the Drum set page' },
    { key: 'edited', label: 'Changed since', section: 'midi', group: 'Now loaded', offset: 0, shift: 4, bits: 1, options: [[0, 'No'], [1, 'Yes']], readOnly: true, help: `The edit buffer differs from the set${T.dot}` },
    ...Array.from({ length: 12 }, (_, t) => [
      trigParam(t, TRIG_AT + t, 'Gain', 'How strongly the pad\'s signal is taken (00-99)'),
      trigParam(t, TRIG_AT + 12 + 4 * t, 'Curve', `Velocity curve 1-7${o.unassigned ? `; 0: ${o.unassigned}, the trigger plays nothing` : '; 0: the trigger plays nothing'}`, { min: 0, max: 7, control: 'list', options: Array.from({ length: 8 }, (_, v) => [v, v ? String(v) : `0 (${o.unassigned || 'no note'})`]) }),
      trigParam(t, TRIG_AT + 13 + 4 * t, 'Crosstalk', 'Rejects hits on the other pads (00-99)'),
      trigParam(t, TRIG_AT + 14 + 4 * t, 'Noise', 'Rejects noise below this level (00-99)'),
      trigParam(t, TRIG_AT + 15 + 4 * t, 'Decay', 'Time after a hit in which no other is taken (00-99)'),
    ]).flat(),
    ...Array.from({ length: 128 }, (_, n) => ({ key: `p${n}`, label: `Program ${pp3(n)}`, section: 'table', group: 'Program change table', offset: TABLE_AT + n, options: setList.options, dynamic: setList.dynamic, help: `The drum set that program change ${n} loads (0 = the first)`, send: (_v, _c, d) => msg.table(d), sendKey: 'table' })),
  ];
  const TRIG_COLUMNS = ['Gain', 'Curve', 'Crosstalk', 'Noise', 'Decay'];
  const initSetup = () => { const s = new Uint8Array(SETUP_SIZE); s.set(FACTORY_SYSTEM, 0); s.set(fromBase64(FACTORY_TRIGGERS), TRIG_AT); s.set(fromBase64(FACTORY_TABLE), TABLE_AT); return s; };
  function setupFrom(msgs, base = initSetup()) {
    const s = Uint8Array.from(base);
    let n = 0;
    for (const m of msgs) {
      if (isSystem(m)) { s.set(m.slice(7, 10), 0); n++; }
      else if (isTriggers(m)) { s.set(m.slice(7, 67), TRIG_AT); n++; }
      else if (isTable(m)) { s.set(m.slice(7, 135), TABLE_AT); n++; }
    }
    return n ? s : null;
  }
  const setupMessages = (s) => [msg.table(s), msg.triggers(s), msg.system(s[0], s[1])];

  // ---------------------------------------------------------------- Head Library
  const FAMILY = 'alesis-drum-module';
  function toCommon(d) {
    const notes = Array.from({ length: NOTES }, (_, i) => {
      const a = recordAt(i), g = d[a + 1] & 7, v = d[a + 2], pitch = ((d[a + 4] & 7) - 4) * 100 + d[a + 3], mode = (d[a + 4] >> 3) & 3;
      return { note: d[14] + i, name: VOICES[g]?.[1][v] ?? '', sound: `${VOICES[g]?.[0] ?? ''} ${VOICES[g]?.[1][v] ?? ''}`, level: d[a] / 99, pan: ((d[a + 1] >> 4) - 3) / 3, coarse: Math.trunc(pitch / 100), fine: pitch % 100, muteGroup: mode > 1 ? mode - 1 : 0 };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', name: NAME.get(d).trim(), notes, extra: { family: FAMILY, model: o.id, set: toBase64(d), match: hashBytes(d.subarray(14)) } };
  }
  const HATS = /hat|clsd|open|foot|half|pedal|pdl|\bhh\b/i;
  const GROUP_WORDS = [['Kik', /kick|kik|\bbd\b|bass ?dr/i], ['Snr', /snare|snr|\bsd\b|rim|stick|clap/i], ['Hat', /hat|\b(hh|ch|oh|ph)\b/i], ['Cym', /cym|crash|ride|china|splash|hat|\b(hh|ch|oh|ph|cc|rc)\b/i], ['Tom', /tom|\b(lt|mt|ht)\b/i], ['Prc', /perc|conga|bongo|cowbell|clave|shaker|tamb|agogo|timb|guiro|block|marac|cabasa|triang/i]];
  const ALL = VOICES.flatMap(([g, list], gi) => list.map((name, v) => ({ g: gi, v, name, sound: `${g} ${name}` })));
  /** The voice nearest to a sound's name: { at, exact } or null. group: the group it has on a sister unit. */
  function voiceFor(name, group = null) {
    const want = group === 'Cym' && !VOICES.some(([g]) => g === 'Hat') ? 'Cym' : group === 'Hat' && !VOICES.some(([g]) => g === 'Hat') ? 'Cym' : group === 'Cym' && HATS.test(name) && VOICES.some(([g]) => g === 'Hat') ? 'Hat' : group;
    const same = ALL.filter((x) => x.name.toLowerCase() === String(name).trim().toLowerCase());
    const hit = same.find((x) => VOICES[x.g][0] === want) ?? same[0];
    if (hit) return { at: hit, exact: true };
    const g = want ?? GROUP_WORDS.find(([k, re]) => VOICES.some(([n]) => n === k) && re.test(name))?.[0] ?? null;
    const pool = g ? ALL.filter((x) => VOICES[x.g][0] === g) : ALL;
    const i = nearestName(name, pool.map((x) => x.name));
    if (i >= 0) return { at: pool[i], exact: false };
    return g && pool.length ? { at: pool[0], exact: false } : null;
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const ex = c?.extra?.family === FAMILY && c.extra.set ? fromBase64(c.extra.set) : null;
    if (ex?.length === SET_SIZE && c.extra.model === o.id) { r.mapped.push('the whole drum set'); return { data: cleanSet(ex, COUNTS), report: r }; }
    const d = Uint8Array.from(ex?.length === SET_SIZE ? ex : base?.length === SET_SIZE ? base : initSet());
    if (typeof c?.name === 'string' && c.name) NAME.set(d, [...c.name].filter((ch) => o.chars.includes(ch)).join(''));
    if (ex?.length === SET_SIZE) r.mapped.push('root, footswitch and trigger notes, volume, pan, pitch, output and mode of every note');
    let exact = 0, near = 0;
    for (const nt of c?.notes || []) {
      if (typeof nt?.note !== 'number') continue;
      const i = nt.note - d[14];
      if (i < 0 || i >= NOTES) { r.dropped.push(`note ${nt.note} (the set has notes ${d[14]}-${d[14] + NOTES - 1})`); continue; }
      const a = recordAt(i);
      const name = nt.name || nt.sound || nt.label || nt.wave || '';
      const v = name ? voiceFor(String(name).replace(/^rom:/, ''), ex ? String(nt.sound || '').split(' ')[0] : null) : null;
      if (v) { d[a + 1] = (d[a + 1] & 0x78) | v.at.g; d[a + 2] = v.at.v; if (v.exact) exact++; else near++; } else if (ex) { d[a + 1] &= 0x78; d[a + 2] = 0; near++; }
      if (ex) continue; // a sister unit's set: the other bytes are the same
      if (typeof nt.level === 'number') d[a] = clamp(nt.level * 99, 0, 99);
      if (typeof nt.pan === 'number') d[a + 1] = (d[a + 1] & 0x0f) | (clamp(3 + nt.pan * 3, 0, 6) << 4);
      const cents = clamp((nt.coarse || 0) * 100 + (nt.fine || 0), -400, 399) + 400;
      if (nt.coarse !== undefined || nt.fine !== undefined) { d[a + 3] = cents % 100; d[a + 4] = (d[a + 4] & 0x18) | Math.floor(cents / 100); }
      if (nt.muteGroup === 1 || nt.muteGroup === 2) d[a + 4] = (d[a + 4] & 7) | ((nt.muteGroup + 1) << 3);
      else if (nt.muteGroup > 2) r.dropped.push(`mute group ${nt.muteGroup} (the ${o.name} has two)`);
    }
    if (exact) r.mapped.push(`${exact} sound(s) by name`);
    if (near) r.approximated.push(`${near} sound(s) by the nearest name or group: listen and choose`);
    if (!ex && (c?.notes || []).length) r.mapped.push('volume, pan and pitch of each note');
    return { data: cleanSet(d, COUNTS), report: tidy(r) };
  }

  // ---------------------------------------------------------------- demo mode: a unit answering as its OS does
  function simulate() {
    const sets = Array.from({ length: SETS }, (_, n) => madeSet(n, n < DEMO_KIT_NAMES.length ? DEMO_KIT_NAMES[n] : `Demo Set ${pp2(n)}`));
    const st = { edit: Uint8Array.from(sets[0]), sets, system: Uint8Array.from(FACTORY_SYSTEM), triggers: fromBase64(FACTORY_TRIGGERS), table: fromBase64(FACTORY_TABLE), lastOp: 0, display: '', errors: 0 };
    const out = (code, d) => { st.lastOp = code; const b = Array.from(d); return [...HDR, st.system[1], code, ...b, sum7(b), 0xf7]; };
    const load = (n) => { st.edit = Uint8Array.from(st.sets[n]); st.system[2] = n; st.system[0] &= ~EDITED; };
    /** The receiver's checks of a drum set (it refuses the message whole). */
    const setOk = (d) => d[14] <= ROOT_MAX && d.slice(15, NOTE_AT).every((x) => x < NOTES) && Array.from({ length: NOTES }, (_, i) => recordAt(i)).every((a) => d[a] < 100 && (d[a + 1] >> 4) < 7 && d[a + 3] < 100);
    const taken = (d) => { const x = Uint8Array.from(d); for (let i = 0; i < NOTES; i++) { const a = recordAt(i); if ((x[a + 1] & 7) >= COUNTS.length) x[a + 1] = 0; x[a + 4] &= 0x1f; if (x[a + 2] >= COUNTS[x[a + 1] & 7]) x[a + 2] = 0; } return x; };
    return {
      state: st,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x01) return [[0xf0, 0x7e, st.system[1], 0x06, 0x02, 0, 0, 0x0e, o.model, 0, 0, 0, o.version[0], 0, o.version[1], 0, 0xf7]];
        if ((b[0] & 0xf0) === 0xc0) { if (st.system[0] & 4 && (!(st.system[0] & 1) || (b[0] & 15) === st.system[1])) load(st.table[b[1]]); return []; }
        const own = isUnit(b), d4 = o.alsoTriggers && isUnit(b, o.alsoTriggers) && op(b) === 0x05;
        if (!own && !d4) return null;
        if (st.system[0] & 1 && b[5] !== 0x7f && b[5] !== st.system[1]) return [];
        const k = op(b), body = b.slice(7, -2);
        const trig = () => { const m = out(0x05, st.triggers); return o.alsoTriggers ? [m, [...m.slice(0, 4), o.alsoTriggers, ...m.slice(5)]] : [m]; };
        if (k === 0x40) return [[...HDR, st.system[1], st.lastOp, st.system[0] & 0x7f, st.system[1], st.system[2], 0xf7]];
        if (k === 0x41) return [out(0x01, st.edit)];
        if (k === 0x42 || k === 0x45) return trig();
        if (k === 0x43) return [out(0x03, st.table)];
        if (k === 0x44) { st.lastOp = 0x04; return [[...HDR, st.system[1], 0x04, ...Array.from(o.sendingText, (c) => c.charCodeAt(0)), 0xf7]]; }
        if (k >= 0x60 && k < 0x60 + SETS) return [out(k - 0x40, st.sets[k - 0x60])];
        if (k === 0x00) { const [f, c, n] = b.slice(7, -1); if (f !== undefined) st.system[0] = f; if (c !== undefined) st.system[1] = c & 15; if (n !== undefined && n < SETS) st.system[2] = n; return []; }
        if (k === 0x04) { st.display = String.fromCharCode(...b.slice(7, -1)); return []; }
        // the table and the triggers are written as they arrive: a refused message leaves the bytes before the bad one
        if (k === 0x03 || k === 0x05) {
          const to = k === 0x03 ? st.table : st.triggers;
          const bad = Array.from(body).findIndex((x, i) => (k === 0x03 ? x >= SETS : (i < 12 || i % 4) && x >= 100));
          Array.from(body).slice(0, bad < 0 ? to.length : bad).forEach((x, i) => { if (i < to.length) to[i] = k === 0x05 && i >= 12 && i % 4 === 0 ? x & 7 : x; });
          if (bad >= 0 || body.length !== to.length || !checked(b)) st.errors++;
          return [];
        }
        if (!checked(b)) { st.errors++; return []; }
        if ((k === 0x01 || (k >= 0x20 && k < 0x20 + SETS)) && body.length === SET_SIZE && setOk(body)) { if (k === 0x01) { st.edit = taken(body); st.system[0] |= EDITED; } else st.sets[k - 0x20] = taken(body); return []; }
        st.errors++;
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- monitor text, library
  function describe(raw) {
    if (isTriggers(raw)) return `${o.name} trigger setup`;
    if (!isUnit(raw)) return null;
    if (isSystem(raw)) return `${o.name} system settings (drum set ${pp2(raw[9])})`;
    if (isEdit(raw)) return `${o.name} drum set in the edit buffer "${NAME.get(setData(raw)).trim()}"`;
    if (setNumber(raw) >= 0) return `${o.name} drum set ${pp2(setNumber(raw))} "${NAME.get(setData(raw)).trim()}"`;
    if (isTable(raw)) return `${o.name} program change table`;
    if (isDisplay(raw)) return `${o.name} display text "${String.fromCharCode(...raw.slice(7, -1)).trim()}"`;
    const k = op(raw);
    if (k === 0x00) return `${o.name} system settings`;
    if (k >= 0x40) return `${o.name} request: ${{ 0x40: 'system settings', 0x41: 'edit buffer', 0x42: 'trigger setup', 0x43: 'program change table', 0x44: 'display text', 0x45: 'trigger setup' }[k] || (k >= 0x60 && k < 0x60 + SETS ? `drum set ${pp2(k - 0x60)}` : k.toString(16))}`;
    return `${o.name} message ${k.toString(16)}`;
  }
  function libraryItems(msgs) {
    return msgs.map((raw, i) => {
      const n = setNumber(raw), m = normal(raw);
      if (n >= 0 || isEdit(raw)) { const data = setData(raw); return { key: n >= 0 ? `s${n}` : `e${i}`, label: n >= 0 ? `Drum set ${pp2(n)}` : 'Drum set (edit buffer)', name: NAME.get(data).trim(), object: 'set', data, msgs: [m] }; }
      return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: isDump(raw) ? 'system' : null, msgs: [m] };
    });
  }

  const ask = (api, code, match) => api.request(msg.request(code), match, (raw) => raw);
  const readSet = (api, n) => api.request(msg.request(0x60 + n), (raw) => setNumber(raw) === n, setData);
  const dumpStep = (label, code, accept, extra = {}) => ({ label, bytes: () => msg.request(code), accept, expect: 1, timeout: 3000, retry: 1, seconds: 0.3, ...extra });

  const def = {
    coverage: o.coverage,
    sysex: { manufacturer: [0x00, 0x00, 0x0e], model: o.model },
    minGap: 20,
    describe,
    recognise: (raw) => isUnit(raw) && (isDump(raw) || isDisplay(raw)),
    isOwn: (raw) => isUnit(raw) || isTriggers(raw),
    isRequest: (raw) => isUnit(raw) && raw.length === 8 && op(raw) >= 0x40,
    simulate,
    libraryItems,
    objects: [
      {
        key: 'set', page: 'Drum set', icon: '▦', label: 'Drum set', size: SET_SIZE, autoLoad: true,
        init: initSet,
        request: () => msg.request(0x41), match: isEdit, decode: setData,
        params: SET_PARAMS,
        sections: [{ key: 'notes', label: 'Notes' }, { key: 'setup', label: 'Root, triggers, footswitch' }],
        layout: [{ group: 'Notes' }, { group: 'Drum set' }, { group: 'Footswitch' }, { group: 'Trigger notes', wide: true }],
        kit, cols: 2,
        name: (d) => NAME.get(d).trim(),
        setName: (d, name) => { NAME.set(d, name); },
        nameField: { ...NAME, chars: o.chars, help: `The characters of the ${o.name}'s display; sent with the whole set`, send: (d, ctx) => sendSet(0, ctx, d) },
        category: () => 'none',
        patchKinds: ['rhythm'],
        toCommon, fromCommon,
        note: `Each change goes to the edit buffer with the whole set. Store keeps it in one of the ${SETS} sets.`,
        sendAll: { label: 'Send to edit buffer', title: `Send the whole set to the ${o.name}: it plays it but does not store it`, build: (d, ctx) => sendSet(0, ctx, d) },
        toSyx: (d) => msg.edit(d),
        fromSyx: (msgs) => { const m = msgs.find((x) => isEdit(x) || setNumber(x) >= 0); return m ? setData(m) : null; },
        slots: {
          label: 'Drum sets', banks: [[0, 'Sets']], count: SETS,
          slotLabel: (_b, i) => pp2(i),
          note: () => 'Play loads the set into the edit buffer, as the panel does. Changes there that are not stored are lost.',
          writable: () => true,
          name: (d) => NAME.get(d).trim(),
          fetch: (api, _b, i) => readSet(api, i),
          store: (_b, i, _ctx, d) => msg.set(i, d),
          // as the panel loads a set: its bytes in the edit buffer, its number shown, not marked as changed. (A program
          // change would do it only with Prog Change on, and through the table.) Nothing is sent unless both reads work.
          play: async (api, _b, i) => {
            const sys = await ask(api, 0x40, isSystem);
            const d = await readSet(api, i);
            const flags = sys[7] & ~EDITED & 0x7f;
            api.send([msg.edit(d), msg.system(flags, sys[8], i)]);
            api.g?.setObjectData?.('set', d);
            const s = api.g?.objectData?.system;
            if (s?.length === SETUP_SIZE) { const x = Uint8Array.from(s); x.set([flags, sys[8], i], 0); api.g.setObjectData('system', x); }
          },
        },
      },
      {
        key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, autoLoad: true, namesFrom: ['set'],
        init: initSetup,
        fetch: async (api) => {
          const got = [];
          got.push(await ask(api, 0x40, isSystem));
          got.push(await ask(api, 0x42, (raw) => isUnit(raw) && isTriggers(raw)));
          got.push(await ask(api, 0x43, isTable));
          return setupFrom(got);
        },
        sections: [{ key: 'midi', label: 'MIDI and footswitch' }, { key: 'triggers', label: 'Triggers' }, { key: 'table', label: 'Program change table' }],
        params: SETUP_PARAMS, cols: 3,
        layout: [{ group: 'MIDI' }, { group: 'Footswitch' }, { group: 'Now loaded' }, { group: 'Triggers', wide: true, rows: Array.from({ length: 12 }, (_, t) => ({ label: `Trigger ${pp2(t + 1)}`, keys: TRIG_COLUMNS.map((c) => `t${t}.${c}`) })) }, { group: 'Program change table', wide: true }],
        note: 'The trigger setup and the program change table are the same for every drum set; the note of each trigger is in the set.',
        sendAll: { label: 'Send the setup', title: 'Replaces the trigger setup, the program change table and the MIDI settings', build: setupMessages },
        actions: [
          { label: 'Show a message', title: `Shows a text on the ${o.name}'s display for a moment`, run: async (api) => {
            const r = await api.form(`Text on the ${o.name}'s display`, [{ key: 'text', label: `Text (${o.displayLength} characters)`, value: '' }]);
            if (r?.text) api.send(msg.display(r.text));
          } },
        ],
        toSyx: (d) => setupMessages(d).flat(),
        fromSyx: (msgs) => setupFrom(msgs),
      },
    ],
    requests: [
      { label: 'Edit buffer (drum set)', bytes: () => msg.request(0x41) },
      { label: 'Trigger setup', bytes: () => msg.request(0x42) },
      { label: 'Program change table', bytes: () => msg.request(0x43) },
      { label: 'System settings', bytes: () => msg.request(0x40) },
      ...Array.from({ length: SETS }, (_, n) => ({ label: `Drum set ${pp2(n)}`, bytes: () => msg.request(0x60 + n) })),
    ],
    // in the order of the panel's own SYSTEM (ALL) dump, so the saved dump can be sent back
    fullDump: [
      dumpStep('Program change table', 0x43, isTable, { entry: 'Setup' }),
      dumpStep('Trigger setup', 0x42, (raw) => isUnit(raw) && isTriggers(raw), { entry: 'Setup' }),
      dumpStep('Edit buffer', 0x41, isEdit, { entry: 'Edit buffer' }),
      ...Array.from({ length: SETS }, (_, n) => dumpStep(`Drum set ${pp2(n)}`, 0x60 + n, (raw) => setNumber(raw) === n, { entry: 'Drum sets', group: 'Drum sets' })),
      dumpStep('System settings', 0x40, isSystem, { entry: 'Setup' }),
    ],
    // the system dump comes with another dump's op byte: saved with its own, so that the unit takes it back
    afterFullDump: async ({ results }) => { for (const r of results) if (r.messages) r.messages = r.messages.map((m) => (isSystem(m) ? normal(m) : m)); },
    midiNotes: o.midiNotes,
  };
  def._test = { msg, SET_PARAMS, SETUP_PARAMS, VOICES, COUNTS, simulate, voiceText, noteText, initSet, initSetup, setupFrom, setupMessages, toCommon, fromCommon, libraryItems, normal, isSystem, isEdit, isTriggers, isTable, isDisplay, setNumber, setData, voiceFor, TRIG_AT, TABLE_AT, NAME };
  return def;
}

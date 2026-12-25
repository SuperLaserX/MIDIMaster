// Roland TR-8S: every parameter of the system, the sequencer state, a kit and a pattern's settings, named and shown as
// the unit's screens show them (Reference manual OS 3.00, "KIT Edit", "INST Edit", "UTILITY"; the value text tables
// and the CTRL tables of the maker's parameter script, roland-tr-8s-map.js). Every field of every struct becomes a
// parameter (generated from the map), so no byte is left unnamed: values the OS 3.00 screens do not show keep the
// script's name and are typed as raw numbers, with a help text saying so.

import { STRUCTS, STRINGS, INST_CTRL, INST_LFO, MFX_CTRL, INST_FX_CTRL } from './roland-tr-8s-map.js';
import { KIT, SYS, STP, PTN, PTN_COMMON, structAt, INSTRUMENTS as ALL, VARIATIONS, toneInfo, toneLabel, getField, size7, USER_FIRST } from './roland-tr-8s-mem.js';
import { SLOTS, TR8S } from './roland-tr-models.js';

const OFF_ON = ['OFF', 'ON'];
const T = STRINGS;
/** The characters of the unit's name screen (the script's character table) and space. */
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}';
const RESERVED = 'Reserved by the OS: kept as read.';

// ------------------------------------------------------------------ shown values
const signedText = (v) => (v > 0 ? `+${v}` : String(v));
/** A table of value texts (index = stored value - from). */
const tbl = (name, from = 0) => ({ table: name, from });
/** A list of texts for values min.. */
const list = (texts, from = 0) => ({ list: texts, from });

/** Apply a display rule to a parameter (p has min / max as stored). */
function shown(p, r = {}) {
  if (r.list) {
    p.options = r.list.map((t, i) => [i + (r.from ?? 0), t]).filter(([v]) => v >= p.min && v <= p.max);
    delete p.min; delete p.max;
  } else if (r.table) {
    const t = T[r.table];
    const from = r.from ?? 0;
    if (p.max - p.min + 1 <= 32) {
      p.options = [];
      for (let v = p.min; v <= p.max; v++) p.options.push([v, t[v - from] ?? String(v)]);
      delete p.min; delete p.max;
    } else p.format = (v) => t[v - from] ?? String(v);
  } else if (r.bias) {
    p.bias = r.bias;
    p.min -= r.bias; p.max -= r.bias;
    if (r.unit) p.format = (v) => `${signedText(v)}${r.unit}`;
    else p.format = signedText;
  } else if (r.add !== undefined) {
    // shown = stored + add (1-based screens: 0-9 shown 1-10)
    p.bias = -r.add; p.min += r.add; p.max += r.add;
    if (r.unit) p.unit = r.unit;
  } else if (r.unit) p.unit = r.unit;
  if (r.format) p.format = r.format;
  if (r.control) p.control = r.control;
  return p;
}

const made = new Map();
/**
 * The parameters of a model (roland-tr-models.js): the tables and functions below, built once a model. The body is not
 * indented (it is the whole rest of the module).
 */
export function makeParams(model = TR8S) {
if (made.has(model)) return made.get(model);
const INSTRUMENTS = model.instruments;
const COUNT = INSTRUMENTS.length;
const BITS = `bit 0 ${INSTRUMENTS[0]} ... bit ${COUNT - 1} ${INSTRUMENTS[COUNT - 1]}`;

/** A parameter for field `name` of the struct instance at `inst` (an area's structAt). */
function fieldParam(inst, name, rule, base) {
  const f = STRUCTS[inst.struct].fields.find((x) => x[0] === name);
  if (!f) throw new Error(`TR-8S map: no ${name} in ${inst.struct}`);
  const [, off, form, min, max] = f;
  const p = { key: `${base.prefix}${name}`, label: rule.label ?? name, offset: inst.offset + off, group: rule.group ?? base.group, section: rule.section ?? base.section, min, max };
  if (form === 'b') p.size = 1;
  else { p.nibbles = size7(form); if (form === 'n8') p.signed = true; }
  if (rule.help) p.help = rule.help;
  if (rule.reserved || /^RESERVE/.test(name)) { p.readOnly = true; p.input = 'number'; p.help = p.help ?? RESERVED; p.group = rule.group ?? base.reservedGroup ?? 'Reserved'; p.reserved = true; p.label = rule.label ?? name; p.generator = false; }
  else if (rule.raw) { p.input = 'number'; p.help = p.help ?? model.texts.notShown; p.generator = false; }
  if (rule.readOnly) p.readOnly = true;
  shown(p, rule);
  if (rule.hidden) p.hidden = true;
  if (rule.dynamic) p.dynamic = rule.dynamic;
  if (rule.extra) Object.assign(p, rule.extra);
  return p;
}

/** Parameters for every field of a struct instance (rules by field name; strings skipped: they are name boxes; a
 *  field of an instrument place or a jack the unit does not have (`drop`) gives none: its bytes are kept as read). */
function structParams(inst, rules, base) {
  return STRUCTS[inst.struct].fields.filter(([n, , form]) => form[0] !== 's' && !rules[n]?.drop).map(([name]) => fieldParam(inst, name, rules[name] ?? (/^RESERVE/.test(name) ? { reserved: true } : { raw: true }), base));
}

/** A name box over a 16-character text field. */
function nameFieldAt(offset, label, send) {
  return {
    length: 16, label, chars: NAME_CHARS,
    get: (d) => String.fromCharCode(...d.subarray(offset, offset + 16)).replace(/[\x00-\x1f]/g, ' ').trimEnd(),
    set: (d, text) => { const s = String(text).padEnd(16, ' '); for (let i = 0; i < 16; i++) d[offset + i] = s.charCodeAt(i) & 127; return d; },
    send: (d, ctx) => send(offset, 16, d, ctx),
    help: 'The unit\'s name characters: letters, digits, space and ! " # $ % & \' ( ) * + , - . / : ; < = > ? @ [ \\ ] ^ _ ` { | }',
  };
}

// ------------------------------------------------------------------ the system
const NOTE_OFF = [...T.note.map((n, i) => `${i} (${n})`), 'OFF'];
// the notes by place: 11 instruments, 11 alternate sounds, the trigger (undefined: a place the unit does not have)
const INST_NOTE_NAMES = [...SLOTS.map((_, i) => INSTRUMENTS[i]), ...SLOTS.map((_, i) => INSTRUMENTS[i] && `${INSTRUMENTS[i]} Alt`), model.trigger ? 'Trig' : undefined];
const PTN_LABEL = (n) => `${Math.floor(n / 16) + 1}-${String((n % 16) + 1).padStart(2, '0')}`;
const patternLabel = PTN_LABEL;
const kitNumber = (k) => String(k + 1).padStart(3, '0');

// The UTILITY screens of OS 3.00 as the unit shows them (the user's screens, 2026-12-14, every value equal to the
// unit's RQ1 reply; the Reference manual's UTILITY tables): the groups are the screen's sections, the labels and value
// texts the screen's. The system settings no OS 3.00 screen shows are kept as read and read only (HIDDEN).
const HIDDEN_GROUP = model.texts.hiddenGroup;
const HIDDEN = model.texts.hidden;
const hidden = (more = {}) => ({ raw: true, readOnly: true, group: HIDDEN_GROUP, help: HIDDEN, ...more });
const hiddenList = (texts, help) => ({ ...list(texts), readOnly: true, group: HIDDEN_GROUP, help: `${help}. ${HIDDEN}`, extra: { generator: false } });

/** Rules that leave out the fields of the instrument places the unit does not have. */
const gone = (name) => Object.fromEntries(SLOTS.map((x, i) => [i, name(x, i)]).filter(([i]) => i >= COUNT).map(([, n]) => [n, { drop: true }]));

const SYS_RULES = {
  sysGeneral: {
    'LCD Contrast': { label: 'LCD Contrast', add: 1, group: 'GENERAL', help: 'The contrast of the display' },
    'LED Bright': { label: 'Bright', add: 1, group: 'LED', help: 'The brightness of the sliders and buttons' },
    'LED Off Bright': { label: 'Glow', add: 1, group: 'LED', help: 'The brightness of a dimly lit button' },
    SliderLED: hidden(),
    SliderColorSource: { label: 'Slider', ...list(['KIT', 'SYSTEM']), group: 'LED', help: 'The colour of the level faders: KIT as each kit sets it, SYSTEM as the Slider Color settings below' },
    'Auto Off': hidden(),
    'Knob Mode': { label: 'KnobMode', ...list(['DIRECT', 'CATCH']), group: 'GENERAL', help: 'DIRECT: a knob\'s value follows it at once; CATCH: only after the knob passes the current value' },
    WeakBeat: { label: 'WeakBeat', ...list(['wSHIFT', 'PAD']), group: 'GENERAL', help: 'How weak beats are entered in TR-REC: wSHIFT (hold SHIFT and press a pad) or PAD (each press cycles strong, weak, off)' },
    'LED Demo': { label: 'Demo', ...list(['OFF', ...Array.from({ length: 10 }, (_, i) => `${i + 1}min`)]), group: 'LED', help: 'Minutes until the LED demo is shown' },
    'Auto Save': { label: 'Auto Save', ...list(OFF_ON), group: 'GENERAL', help: 'ON: patterns, kits and system settings are saved when the unit is turned off; OFF: only by WRITE' },
    TempoSrc: { label: 'TempoSrc', ...list(['PTN', 'SYSTEM']), group: 'GENERAL', help: 'PTN: each pattern\'s tempo; SYSTEM: always the tempo of the TEMPO knob' },
    TempoSync: { label: 'TempoSync', ...list(['AUTO', 'MIDI', 'USB', 'INT']), group: 'SYNC/TEMPO', help: 'The tempo source: AUTO follows MIDI clock from MIDI IN or USB, MIDI or USB only that port, INT the unit\'s own tempo' },
    'Sync Out': { label: 'Sync Out', ...list(OFF_ON), group: 'SYNC/TEMPO', help: 'Whether clock, start and stop are sent to other devices' },
    Shuffle: { label: 'Shuffle', ...list(['PTN', 'SYSTEM']), group: 'GENERAL', help: 'PTN: each pattern\'s shuffle; SYSTEM: the SHUFFLE knob\'s' },
    'SEQ Mode': hidden(),
    ManualMode: { label: 'ManualMode', ...list(model.checked ? ['OFF', 'LVL', 'ALL'] : ['OFF', 'LVL']), group: 'GENERAL', help: `OFF: the kit's settings; LVL: the level faders' positions${model.checked ? '; ALL: the faders\' and knobs\' positions' : ''}` },
    KitSelect: { label: 'KitSel', ...list(['KIT', 'PTN']), group: 'GENERAL', help: 'KIT: switching patterns keeps the kit; PTN: the kit the pattern\'s settings name is selected' },
    'M.Trig': { label: 'M.Trig', ...list(['MOMENTARY', 'LATCH']), group: 'GENERAL', help: 'How [MANUAL TRIG] inserts the fill-in: MOMENTARY only while held; LATCH at once in the first half of the pattern, else from the next pattern start' },
    'USB Mode': hidden(model.checked ? { help: `${HIDDEN} The screen's USB Audio is the next byte (checked with the unit's USB audio).` } : {}),
    'USB Audio': !model.checked ? hidden() : { label: 'USB Audio', ...list(['ASGN', 'INDIV']), group: 'GENERAL', help: 'What the unit sends to the computer on USB IN 1-12 (IN MIX always carries MIX OUT): ASGN the ASSIGN OUT / TRIGGER OUT jacks\' signals on IN 1-6 (7-12 silent); INDIV the 11 instruments and EXT IN, one mono input each (checked with the unit\'s USB audio)' },
    'SCAT TRIG': hidden(),
    'HH Link': hidden(),
    'Start Ptn': { label: 'Start Ptn', ...list(['LAST', ...Array.from({ length: 128 }, (_, n) => PTN_LABEL(n))]), group: 'GENERAL', help: 'The pattern selected at start-up (LAST: the last one selected)' },
    'Start Kit': { label: 'Start Kit', ...list(['LAST', ...Array.from({ length: 128 }, (_, n) => kitNumber(n))]), group: 'GENERAL', help: 'The kit selected at start-up (LAST: the last one selected)' },
    'Last Ptn': hiddenList(Array.from({ length: 128 }, (_, n) => PTN_LABEL(n)), 'The pattern selected last (what Start Ptn LAST selects); set by the unit'),
    'Last Kit': hiddenList(Array.from({ length: 128 }, (_, n) => kitNumber(n)), 'The kit selected last (what Start Kit LAST selects); set by the unit'),
    'Ptn Lock': { label: 'Ptn Lock', ...list(OFF_ON), group: 'GENERAL', help: 'ON: the saved pattern is loaded again when it is reselected' },
    ...Object.fromEntries(INSTRUMENTS.map((x, i) => [`Slider Color ${SLOTS[i]}`, { label: `Slider Color ${x}`, ...tbl('sliderColor'), group: 'LED', help: `The colour of the ${x} level fader when Slider is SYSTEM (the LED screen lists the Slider Colors only then)` }])),
    ...gone((x) => `Slider Color ${x}`),
    'Inst Pad': !model.checked ? hidden() : { label: 'InstPad', ...list(['LIGHT', 'MEDIUM', 'HEAVY', 'FIX']), group: 'GENERAL', help: 'The sensitivity of the instrument pads (FIX: velocity fixed)' },
    'Trig Adjust': hidden(),
  },
  sysSound: {
    'Local Sw': { label: 'LocalSw', ...list(['OFF', 'ON', 'SURFACE']), group: 'SOUND', help: 'OFF: the panel and sequencer do not play the sound engine; ON: connected (normal); SURFACE: the panel only controls external devices' },
    'Mix Out': !model.outputs ? hidden() : { label: 'MIX OUT Mode', ...list(['NORMAL', 'BOOST']), group: 'MIX OUT', help: 'Boost the MIX OUT level (lower the volume of the next device first)' },
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`Assign ${n}`, !model.outputs ? { drop: true } : { label: `ASSIGN OUT ${n} Mode`, ...list(['NORMAL', 'BOOST', 'TRIGGER']), group: 'ASSIGN OUT 1-6', help: 'NORMAL / BOOST: an audio output (not in MIX OUT); TRIGGER: a trigger output (the sound also in MIX OUT)' }])),
    ExtInMode: !model.extIn ? { drop: true } : { label: 'EXT IN Type', ...list(['STEREO', 'MONO']), group: 'EXT IN', help: 'STEREO: the EXT IN jacks are one stereo input; MONO: two mono inputs' },
  },
  sysMidi: {
    'Device ID': { label: 'Device ID', add: 17, group: 'MIDI', help: 'The SysEx device ID (17-32); the editor follows it' },
    'Omni Mode': { label: 'Omni Mode', ...list(OFF_ON), group: 'MIDI', help: 'ON: messages on every channel are received' },
    'Pattern Ch': { label: 'Pattern Ch', add: 1, group: 'MIDI', help: 'The channel of the pattern sequencer (notes, pattern program changes)' },
    'Kit Ch': { label: 'Kit Ch', add: 1, group: 'MIDI', help: 'The channel of the program changes that switch kits' },
    ...Object.fromEntries(INST_NOTE_NAMES.map((x, i) => [`Inst Note${String(i).padStart(2, '0')}`, !x ? { drop: true } : { label: `Inst Note ${x}`, ...list(NOTE_OFF), group: 'Inst Note', help: `The MIDI note of ${x === 'Trig' ? 'TRIGGER OUT' : x.endsWith('Alt') ? `${x.slice(0, 2)}'s alternate sound` : x}` }])),
    'USB MIDI Thru': { label: 'USBMidiThru', ...list(OFF_ON), group: 'MIDI', help: 'ON: messages from the USB port or MIDI IN are passed on to the other port (and played)' },
    'Soft Thru': { label: 'Soft Thru', ...list(OFF_ON), group: 'MIDI', help: 'ON: MIDI IN is passed on to MIDI OUT' },
    'TX Prog Chg': { label: 'Tx Prog Chg', ...list(OFF_ON), group: 'MIDI', help: 'Send program changes' },
    'TX Bank Sel': hiddenList(OFF_ON, 'Send bank select with program changes'),
    'TX Edit Data': { label: 'Tx EditData', ...list(OFF_ON), group: 'MIDI', help: 'Send the panel operations (kit settings) as MIDI messages' },
    'TX Nudge': { label: 'Tx Nudge', ...list(OFF_ON), group: 'MIDI', help: 'Send MIDI clock for NUDGE operations' },
    'TX Shuffle': hiddenList(OFF_ON, 'Send shuffle (CC 9)'),
    'RX Prog Chg': { label: 'Rx Prog Chg', ...list(OFF_ON), group: 'MIDI', help: 'Receive program changes (patterns on Pattern Ch, kits on Kit Ch)' },
    'RX Bank Sel': hiddenList(OFF_ON, 'Receive bank select'),
    'RX Edit Data': { label: 'Rx EditData', ...list(OFF_ON), group: 'MIDI', help: 'Receive messages that edit the kit (panel operations)' },
    'RX FA FC': { label: 'RxStartStop', ...list(OFF_ON), group: 'SYNC/TEMPO', help: 'With external MIDI clock: MIDI Start / Stop start and stop the sequencer' },
  },
};
// the system tempo: stored 400-3000 = 40.0-300.0 (shown with one decimal); the [TEMPO] knob's, not a UTILITY item
SYS_RULES.sysGeneral.Tempo = { label: 'Tempo', group: 'SYNC/TEMPO', help: 'The system tempo, 40.0-300.0: the [TEMPO] knob\'s tempo, used with TempoSrc SYSTEM (not a UTILITY item)', format: (v) => (v / 10).toFixed(1) };

const SYS_SECTIONS = [
  { key: 'general', label: 'General' }, { key: 'midi', label: 'MIDI' }, { key: 'sound', label: 'Sound and outputs' }, { key: 'names', label: 'Category names' },
];
const SYS_SECTION_OF = { GENERAL: 'general', LED: 'general', 'SYNC/TEMPO': 'general', [HIDDEN_GROUP]: 'general', MIDI: 'midi', 'Inst Note': 'midi', SOUND: 'sound', 'MIX OUT': 'sound', 'ASSIGN OUT 1-6': 'sound', 'EXT IN': 'sound', Reserved: 'sound' };

// the screens' order: the sections as UTILITY lists them, the items as each section's screen does
const SYS_GROUP_ORDER = ['GENERAL', 'LED', 'SYNC/TEMPO', HIDDEN_GROUP, 'MIDI', 'Inst Note', 'SOUND', 'MIX OUT', 'ASSIGN OUT 1-6', 'EXT IN', 'Reserved'];
const SYS_ITEM_ORDER = {
  GENERAL: ['LCD Contrast', 'KnobMode', 'ManualMode', 'Ptn Lock', 'Start Ptn', 'Start Kit', 'TempoSrc', 'Shuffle', 'KitSel', 'InstPad', 'M.Trig', 'WeakBeat', 'USB Audio', 'Auto Save'],
  LED: ['Bright', 'Glow', 'Slider', ...INSTRUMENTS.map((x) => `Slider Color ${x}`), 'Demo'],
  'SYNC/TEMPO': ['TempoSync', 'Sync Out', 'RxStartStop', 'Tempo'],
};

function systemParams() {
  const out = [];
  for (const st of ['sysGeneral', 'sysSound', 'sysMidi']) {
    const inst = structAt(SYS, st);
    for (const p of structParams(inst, SYS_RULES[st], { prefix: `${st}.`, group: 'GENERAL', section: 'general' })) {
      p.section = SYS_SECTION_OF[p.group] ?? 'general';
      out.push(p);
    }
  }
  const rank = (p) => {
    const items = SYS_ITEM_ORDER[p.group];
    return SYS_GROUP_ORDER.indexOf(p.group) * 1000 + (items ? items.indexOf(p.label) : 0);
  };
  return out.sort((a, b) => rank(a) - rank(b));
}
/** The 32 USER category names (system 00 01 00 00), as name boxes. */
const categoryNameOffset = (i) => structAt(SYS, 'sysCategory').offset + 16 * i;

// ------------------------------------------------------------------ the sequencer state (01 00 00 00)
const STP_RULES = {
  KIT_NUM: { label: 'Kit (current)', ...list(Array.from({ length: 128 }, (_, n) => kitNumber(n))), help: 'The kit selected now (the editor writes it to select a kit, as the maker\'s editor does)' },
  PTN_NUM: { label: 'Pattern (current)', ...list(Array.from({ length: 128 }, (_, n) => PTN_LABEL(n))), help: 'The pattern selected now' },
  NEXT_PTN_NUM: { label: 'Next pattern', ...list(Array.from({ length: 128 }, (_, n) => PTN_LABEL(n))), help: 'The pattern that plays next (a pattern selected while one plays)' },
  'CUR TEMPO': { label: 'Tempo (current)', format: (v) => (v / 10).toFixed(1), help: 'The tempo the sequencer plays at now, 40.0-300.0' },
  // shown, not sent: writing it sets the panel state but plays nothing (checked on the unit with its audio, 2026-12-21);
  // the picture's START / STOP start the unit with MIDI Start and clock on its "TR-8S" port
  SEQ_START: { label: 'Playing', ...list(['STOP', 'PLAY']), readOnly: true, help: 'The sequencer runs (the [START/STOP] button). Shown as read: START / STOP in the picture above start and stop it.' },
  MUTE: { label: 'Mute', help: `The muted instruments, a bit each (${BITS})`, format: (v) => INSTRUMENTS.filter((_, i) => v & (1 << i)).join('+') || 'none', extra: { input: 'number' } },
  SOLO: { label: 'Solo', ...list(['OFF', ...INSTRUMENTS]), help: 'The instrument played alone' },
  // shown, not sent: the unit once stayed in TR-REC and dropped off USB after a motion recording on its own panel
  // (session 5); writing this state is not checked
  MOTION_REC: { label: 'MOTION_REC', raw: true, readOnly: true, help: 'The unit\'s motion recording state (the maker\'s script name). Shown as read; the editor does not write it.' },
};
function stateParams() {
  const rules = Object.fromEntries(STRUCTS.stpGeneral.fields.map(([n]) => [n, STP_RULES[n] ?? { raw: true, help: 'The unit\'s panel state (the sequencer state block, 01 00 00 00) as the maker\'s script names it; not on a settings screen. Typed as the stored number.' }]));
  // the knobs and jacks the unit does not have
  for (const n of Object.keys(gone((_, i) => `CTRL_KNOB${i + 1}`))) rules[n] = { drop: true };
  if (!model.extIn) rules.EXT_IN = { drop: true };
  return structParams(structAt(STP, 'stpGeneral'), rules, { prefix: 'stp.', group: 'Panel state', section: undefined });
}

// ------------------------------------------------------------------ a kit
const KIT_SECTIONS = [
  { key: 'inst', label: 'Instruments' },
  { key: 'kit', label: 'Kit' },
  { key: 'fx', label: 'Effects' },
  ...INSTRUMENTS.map((x, i) => ({ key: `i${i}`, label: x })),
];

const maskText = (v, names = INSTRUMENTS) => names.filter((_, i) => v & (1 << i)).join('+') || '---';
const maskParse = (names = INSTRUMENTS) => (text) => {
  const s = String(text).trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '---' || s === '') return 0;
  return s.split(/[+, ]+/).reduce((m, x) => { const i = names.indexOf(x.toUpperCase()); return i >= 0 ? m | (1 << i) : m; }, 0);
};
const mask = (help) => ({ format: (v) => maskText(v), extra: { parse: maskParse(), input: 'number' }, help });

const MFX_TYPES = ['COMPRESSOR', 'DRIVE', 'OVERDRIVE', 'DISTORTION', 'FUZZ', 'CRUSHER', 'PHASER', 'FLANGER', 'TRANSIENT', 'TRANSIENT2', 'LPF', 'HPF', 'LPF/HPF', 'L BOOST', 'H BOOST', 'L/H BOOST', 'ISOLATOR', 'SBF', 'NOISE', 'FATTENER', 'VINYL SIM'];
const INST_FX_TYPES = ['COMPRESSOR', 'DRIVE', 'CRUSHER', 'COMP+DRV', 'TRANSIENT', 'LPF', 'HPF', 'LPF/HPF', 'L BOOST', 'H BOOST', 'L/H BOOST', 'ISOLATOR', 'THRU', 'SATURATOR', 'FREQ SHIFT', 'RING MOD', 'SPREAD'];
// the lists in the unit's own order (the script's mfxType / instFxType tables: the order the VALUE knob steps through)
const MFX_ORDER = [11, 10, 12, 14, 13, 15, 16, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 17, 18, 19, 20];
const INST_FX_ORDER = [12, 6, 5, 7, 9, 8, 10, 11, 4, 0, 1, 3, 2, 13, 14, 15, 16];

const DLY_SYNC = (d, o) => getField(d, o, 'b') === 1;

/** The kit's common settings, reverb, delay, MASTER FX type, EXT IN, LFO, CTRL, outputs, mute groups. */
const KIT_RULES = {
  kitCmn: {
    'KIT LEVEL': { label: 'Level', ...tbl('gain127'), group: 'Kit', help: 'The volume of the kit' },
    'KIT GROUP(M)': { label: 'INST GROUP master', ...list(['OFF', ...INSTRUMENTS]), group: 'Instrument groups', help: 'The master instrument shown on the INST GROUP screen' },
    'KIT GROUP(S)': { label: 'INST GROUP slaves', ...mask(`The slave instruments shown on the INST GROUP screen (a bit each, ${BITS})`), group: 'Instrument groups' },
    ...Object.fromEntries(INSTRUMENTS.map((x, i) => [`INST GROUP(${SLOTS[i]})`, { label: `${x} group`, ...mask(`The instruments that play with ${x} as its slaves (SHIFT + KIT, INST GROUP): a layered sound from one note`), group: 'Instrument groups' }])),
    ...Object.fromEntries(INSTRUMENTS.map((x, i) => [`SLIDER COLOR(${SLOTS[i]})`, { label: x, ...tbl('sliderColor'), group: 'Color', help: `The colour of the ${x} level fader when the system's Slider setting is KIT` }])),
    ...gone((x) => `INST GROUP(${x})`), ...gone((x) => `SLIDER COLOR(${x})`),
  },
  kitRev: {
    'REVERB TYPE': { label: 'Type', ...tbl('reverbType'), group: 'Reverb' },
    'REVERB TIME': { label: 'Time', group: 'Reverb', help: 'The reverb time ([KIT] + REVERB [LEVEL])' },
    'REVERB LEVEL': { label: 'Level', ...tbl('off255'), group: 'Reverb', help: 'The volume of the reverb (REVERB [LEVEL])' },
    'REVERB PRE DELAY': { label: 'Pre Delay', unit: 'ms', group: 'Reverb', help: 'The time until the reverb sound appears' },
    'REVERB LOW CUT': { label: 'Low Cut', ...tbl('loCutF'), group: 'Reverb' },
    'REVERB HIGH CUT': { label: 'HighCut', ...tbl('hiCutF'), group: 'Reverb' },
    'REVERB DENSITY': { label: 'Density', group: 'Reverb' },
  },
  kitDly: {
    'DELAY TYPE': { label: 'Type', ...tbl('delayType'), group: 'Delay' },
    'DELAY TEMPO SYNC': { label: 'TempoSync', ...list(OFF_ON), group: 'Delay', help: 'ON: the delay time follows the tempo' },
    'DELAY LEVEL': { label: 'Level', ...tbl('off255'), group: 'Delay', help: 'DELAY [LEVEL]' },
    'DELAY TIME': { label: 'Time', group: 'Delay', help: 'DELAY [TIME]: 0-255, or a note value with TempoSync ON' },
    'DELAY FEEDBACK': { label: 'Feedback', group: 'Delay', help: 'DELAY [FEEDBACK]: the amount of repetition' },
    'DELAY HIGH CUT': { label: 'HighCut', ...tbl('hiCutF'), group: 'Delay', only: [0, 1] },
    'DELAY HIGH DAMP': { label: 'H Damp', ...tbl('damp'), group: 'Delay', only: [0, 1] },
    'DELAY HIGH DAMP F': { label: 'H DampF', ...tbl('hDampF'), group: 'Delay', only: [0, 1] },
    'DELAY LOW DAMP': { label: 'L Damp', ...tbl('damp'), group: 'Delay', only: [0, 1] },
    'DELAY LOW DAMP F': { label: 'L DampF', ...tbl('lDampF'), group: 'Delay', only: [0, 1] },
    'DELAY TAP TIME': { label: 'Tap Time', unit: '%', group: 'Delay', only: [1], help: 'The delay time of the right side, the left side as 100%' },
    'ECHO MODE': { label: 'Mode', ...tbl('tapeEchoMode'), group: 'Delay', only: [2], help: 'The playback heads: S (short), M (middle), L (long)' },
    'ECHO BASS': { label: 'Bass', bias: 15, unit: 'dB', group: 'Delay', only: [2] },
    'ECHO TREBLE': { label: 'Treble', bias: 15, unit: 'dB', group: 'Delay', only: [2] },
    'ECHO PAN S': { label: 'Pan S', ...tbl('pan'), group: 'Delay', only: [2] },
    'ECHO PAN M': { label: 'Pan M', ...tbl('pan'), group: 'Delay', only: [2] },
    'ECHO PAN L': { label: 'Pan L', ...tbl('pan'), group: 'Delay', only: [2] },
    'ECHO TAPE DIST': { label: 'Tape Dist', group: 'Delay', only: [2] },
    'ECHO W/F RATE': { label: 'W/F Rate', group: 'Delay', only: [2] },
    'ECHO W/F DEPTH': { label: 'W/F Depth', group: 'Delay', only: [2] },
    'DELAY RVB SEND': { label: 'Reverb Send', group: 'Delay', help: 'The delay sound sent to the reverb' },
    'PITCH COARSE': { label: 'Coarse', bias: 225, unit: ' semi', group: 'Delay', only: [3], help: 'The pitch shift in semitones (-24 ... +12)' },
    'PITCH FINE': { label: 'Fine', bias: 101, unit: ' cent', group: 'Delay', only: [3], help: 'The fine pitch shift (-100 ... +100 cent)' },
  },
  kitMfxCommon: {
    Type: { label: 'Type', extra: { options: MFX_ORDER.map((i) => [i, MFX_TYPES[i]]) }, group: 'MASTER FX', help: 'The type of the MASTER FX' },
    Sw: { label: 'Sw', ...list(OFF_ON), group: 'MASTER FX', help: 'MASTER FX [ON]' },
  },
  kitExtIn: {
    SideChainSrc: { label: 'SideChnSrc', ...list(model.trigger ? [...INSTRUMENTS, 'TRG'] : INSTRUMENTS), group: 'EXT IN', help: `The instrument that triggers the side chain${model.trigger ? ' (TRG: TRIGGER OUT)' : ''}` },
    SideChainType: { label: 'SideChnType', ...list(['1: Ducking, 1step', '2: Ducking, 2step (Fast Rise)', '3: Ducking, 1step (Slow Rise)', '4: Gate, 1step', '5: Ducking, Narrow', '6: Ducking, 2step (Slow Rise)', '7: Gate, Half step', '8: Ducking, 1step (Unique Rise)']), group: 'EXT IN' },
    SideChainDpt: { label: 'SideChnDpt', group: 'EXT IN', help: 'The depth of the side chain effect' },
    Gain: { label: 'Gain', ...tbl('gain40db'), group: 'EXT IN' },
    Pan: { label: 'Pan', ...tbl('pan'), group: 'EXT IN' },
    ReverbSend: { label: 'ReverbSend', group: 'EXT IN' },
    DelaySend: { label: 'DelaySend', group: 'EXT IN' },
  },
  kitLfo: {
    'KIT LFO WAVEFORM': { label: 'Waveform', ...tbl('lfoWaveform'), group: 'LFO' },
    'KIT LFO RATE': { label: 'Rate', group: 'LFO', help: '0-255, or 64.00-0.25 steps with Tempo Sync ON' },
    'KIT LFO TEMPO SYNC': { label: 'Tempo Sync', ...list(OFF_ON), group: 'LFO' },
  },
  kitCtrl: {
    Select: { label: 'Sel', ...tbl('ctrlSelect'), group: 'CTRL', help: 'What the [CTRL] knobs of the instruments control (CTRL SELECT)' },
  },
  kitOut: !model.outputs ? Object.fromEntries(STRUCTS.kitOut.fields.map(([n]) => [n, { drop: true }])) : {
    ...Object.fromEntries(INSTRUMENTS.map((x, i) => [`INST${String(i + 1).padStart(2, '0')} OUT`, { label: x, ...tbl('instOutput'), group: 'Output', help: `Where ${x} goes: MIX OUT, ASSIGN 1-6 (mono, the ASSIGNABLE OUT jacks) or ASSIGN A-C (stereo pairs)` }])),
    'EXT IN OUT': { label: 'EXT IN', ...tbl('instOutput'), group: 'Output' },
  },
  kitRef: {
    ...Object.fromEntries(INSTRUMENTS.map((x, i) => [`KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`, { label: x, ...list(['OFF', ...INSTRUMENTS]), group: 'Mute', help: `The instrument whose sound ${x} mutes when it plays (for example CH mutes OH)` }])),
    ...gone((_, i) => `KIT REF${i + 1 < 10 ? ' ' : ''}${i + 1}`),
  },
};

/** The tone kind of an instrument's tone: { key, label, ctrl (INST_CTRL rows), overlay (struct) }. */
const OVERLAY = { '1:1': 'instBd', '1:2': 'instSd', '1:3': 'instTom', 2: 'instPcm', 3: 'instFm', '4:1': 'instFmBd', '4:2': 'instFmSd', '4:3': 'instFmTom', '4:7': 'instFmCym', '4:5': 'instFmHc', '4:8': 'instFmPer' };
function toneKind(tone, user = null) {
  const i = toneInfo(tone, user);
  const type = i.user ? 2 : i.type;
  // FM tones of the CHORD category (19) take Morph and FM Coarse as FX/HIT ... OTHERS do (the Reference manual: "FX/HIT -
  // OTHERS"; the unit resets FM Synth Chord's FM Coarse to 24 as for those, checked); the script's table leaves 19 out
  const cat = type === 3 && i.category === 19 ? 13 : i.category;
  const g = INST_CTRL.find((c) => c.toneType === type && (!c.cats.length || c.cats.includes(cat)));
  const overlay = OVERLAY[`${type}:${i.category}`] ?? (type === 2 || type === 3 ? OVERLAY[type] : null);
  const label = { 1: 'ACB', 2: 'SAMPLE', 3: 'FM', 4: 'FM MODEL', 5: 'ACB MODEL' }[type] ?? 'empty';
  return { type, category: i.category, label, rows: g?.rows ?? [], overlay, key: g ? `${type}:${g.cats.join('/')}` : `${type}:none` };
}

// The values an instrument's tone parameters get from the unit (OS 3.00) when it takes a tone of another kind, right
// after its kit was loaded (session 5, fresh instruments by DT1 and RQ1): the script's overlay defaults, except these
// (the ACB models have no overlay). ACB BD and the ACB MODEL BASS (808 Chromatic Bs) share two values (Attack, ACB
// Coarse 24 = the received note itself); every FM tone takes Morph 128 and FM Coarse 24 (also the categories whose
// CTRL list shows Morph alone).
const UNIT_DEFAULTS = {
  '1:1': [128, 24], '5:17': [128, 24], '5:6': [0], '5:7': [0], 3: [128, 24],
  '4:3': [40, 36, 255, 0, 0, 0, 151, 200, 0, 208, 255, 54],
  '4:5': [175, 19, 255, 0, 255, 255, 0, 255, 0, 5, 0, 128],
  '4:8': [64, 34, 255, 0, 0, 0, 0, 255, 0, 84, 128, 0, 50, 128, 60],
};
const unitDefaults = (kind) => UNIT_DEFAULTS[kind.key] ?? UNIT_DEFAULTS[kind.type] ?? null;

/** A tone's share parameters: [{ name, index, min, max, rule, def }] (PARAMnn = index; def: what the unit loads). */
function shareParams(kind) {
  const ov = kind.overlay ? STRUCTS[kind.overlay].fields : null;
  const ud = unitDefaults(kind);
  return kind.rows.map((r) => {
    const index = r.ctrlType - 6;
    const f = ov?.[index];
    const name = f?.[0] ?? r.title;
    const max = r.max ?? f?.[4] ?? 255;
    let rule = {};
    if (r.stringTable) rule = tbl(r.stringTable);
    else if (r.signed) rule = { bias: r.offset ?? 0 };
    return { name, index, min: 0, max, rule, def: ud?.[index] ?? f?.[5] };
  });
}

/**
 * The share-area values an instrument gets with a tone of `kind`: [[PARAM index, value]] (the unit's defaults; also a
 * value the kind keeps without showing it, as FM Coarse of FM tones whose CTRL list has Morph alone).
 */
function shareDefaults(kind) {
  const ud = unitDefaults(kind);
  if (ud) return ud.map((v, k) => [k, v]);
  return shareParams(kind).filter((x) => x.def !== undefined).map((x) => [x.index, x.def]);
}

/**
 * Which tones keep the same tone parameters (the unit keeps one set of values per group in each instrument and loads
 * it when the instrument takes a tone of another group; checked session 5): ACB BD with 808 Chromatic Bs, CR78 Hi-Hat
 * with CR78 Cymbal, every FM tone, every sample (preset PCM and user); the others by kind. null: no tone parameters.
 */
function toneGroup(kind) {
  if (!shareDefaults(kind).length) return null;
  if (kind.key === '1:1' || kind.key === '5:17') return 'ACB BD';
  if (kind.key === '5:6' || kind.key === '5:7') return 'CR78 Metallic';
  if (kind.type === 2 || kind.type === 3) return `type ${kind.type}`;
  return kind.key;
}

/**
 * The LFO destinations of a tone kind: [[value, name]] (1-7 the instrument's own, then the tone's parameters). The
 * stored value is the entry's id in the script's instLfo table (the unit's kits hold 11-25 on sample tones, 36 on FM).
 */
function lfoDestinations(kind) {
  const common = INST_LFO.find((c) => c.toneType == null)?.rows ?? [];
  const own = INST_LFO.find((c) => c.toneType === kind.type && (!c.cats.length || c.cats.includes(kind.category)))?.rows ?? [];
  return [...common, ...own].map((r) => [r.id, r.title]);
}
/** The CTRL knob choices of a tone kind (kit CTRL User): [[value, name]]; the stored value is the instCtrl id (the unit's
 *  kits hold 9-23 on sample tones, 34 / 35 on FM). */
function ctrlChoices(kind) {
  const common = INST_CTRL.find((c) => c.toneType == null)?.rows ?? [];
  return [...common.map((r) => [r.id, r.title]), ...kind.rows.map((r) => [r.id, r.title])];
}

// the effect share areas: the overlay struct of each type (MASTER FX 0-20, INST FX 0-16); FATTENER and VINYL SIM
// from the Reference manual (the script has no overlay for them), their defaults as the unit loads them (session 5:
// every other type's defaults equal the script's)
const MFX_OVERLAY = ['kitMfxComp', 'kitMfxDrv', 'kitMfxOd', 'kitMfxDs', 'kitMfxFz', 'kitMfxCr', 'kitMfxPh', 'kitMfxFl', 'kitMfxEfa', 'kitMfxEff', 'kitMfxLpf', 'kitMfxHpf', 'kitMfxFlt', 'kitMfxLbst', 'kitMfxHbst', 'kitMfxBst', 'kitMfxIso', 'kitMfxSbf', 'kitMfxNs'];
const MFX_EXTRA = {
  19: [['Ctrl', 'b', 0, 1, 0], ['Depth', 'n2', 0, 255, 128], ['Level', 'n2', 0, 255, 128]],
  20: [['Ctrl', 'b', 0, 2, 0], ['Compressor', 'n2', 0, 255, 160], ['Noise', 'n2', 0, 255, 0], ['Wow Flut', 'n2', 0, 255, 0], ['Level', 'n2', 0, 255, 130]],
};
const INST_FX_OVERLAY = ['instFxComp', 'instFxDrv', 'instFxCr', 'instFxCmpd', 'instFxEfa', 'instFxLpf', 'instFxHpf', 'instFxFlt', 'instFxLbst', 'instFxHbst', 'instFxBst', 'instFxIso', 'instFxThru', 'instFxSatu', 'instFxFreq', 'instFxRing', 'instFxSprd'];

// how each effect parameter is shown (Reference manual pp. 26-29, 34-37)
const GAIN40 = { bias: 40, unit: 'dB' };
const FX_SHOWN = {
  Balance: tbl('off255'), CmpBalance: tbl('off255'), DrvBalance: tbl('off255'),
  Thre: { bias: 40, unit: 'dB' }, CmpThre: { bias: 40, unit: 'dB' }, Gain: GAIN40, CmpGain: GAIN40,
  Ratio: tbl('cmpRatio'), CmpRatio: tbl('cmpRatio'), Knee: tbl('cmpKnee'), CmpKnee: tbl('cmpKnee'),
  PreEqL: tbl('gain10db'), PreEqH: tbl('gain10db'), PostEqL: tbl('gain10db'), PostEqH: tbl('gain10db'),
  DrvPreL: tbl('gain10db'), DrvPreH: tbl('gain10db'), DrvPstL: tbl('gain10db'), DrvPstH: tbl('gain10db'),
  Clipper: list(OFF_ON), TempoSync: list(OFF_ON), LoCutF: tbl('loCutF'), Mode: list(['MONO', 'STEREO']),
  Low: tbl('isolatorLvl'), Mid: tbl('isolatorLvl'), High: tbl('isolatorLvl'),
  'HP Level': tbl('gain10db'), 'BP Level': tbl('gain10db'), 'LP Level': tbl('gain10db'), Bypass: tbl('gain10db'), Q: tbl('transientQ'),
  Direction: tbl('mfxNoiseDir'), Depth: {},
  // SATURATOR
  Drive: {}, PreType: tbl('saturatorPreType'), Post1Type: tbl('saturatorPost1Type'), Post2Type: tbl('saturatorPost2Type'), Post3Type: tbl('saturatorPost3Type'),
  PreFreq: { ...tbl('saturatorFreq'), unit: ' Hz' }, Post1Freq: tbl('saturatorFreq'), Post2Freq: tbl('saturatorFreq'), Post3Freq: tbl('saturatorFreq'),
  PreGain: { bias: 24, unit: 'dB' }, Post1Gain: { bias: 24, unit: 'dB' }, Post2Gain: { bias: 24, unit: 'dB' }, Post3Gain: { bias: 24, unit: 'dB' },
  Post3Q: tbl('saturatorQ', 5), Sense: { bias: 60, unit: 'dB' }, PostGain: { bias: 48, unit: 'dB' },
};
const fxShown = (fxKind, type, name) => {
  if (fxKind === 'mfx') {
    if (name === 'Depth' && type === 12) return tbl('lpf127hpf127');
    if (name === 'Depth' && type === 19) return tbl('fattenerDepth');
    if (name === 'Boost' && type === 15) return tbl('low127high127');
    if (name === 'Type' && (type === 10 || type === 11 || type === 12)) return tbl('mfxFltType');
    if (name === 'Type' && type === 6) return tbl('mfxPhaserType');
    if (name === 'Type' && type === 17) return tbl('mfxSbfType');
    if (name === 'Gain' && type === 17) return tbl('gain10db');
    if (name === 'Level' && type === 18) return tbl('gain10db');
    if (name === 'Attack' && (type === 8 || type === 9)) return { bias: 128 };
    if (name === 'Release' && (type === 8 || type === 9)) return { bias: 128 };
  } else {
    if (name === 'Depth' && type === 7) return tbl('lpf127hpf127');
    if (name === 'Boost' && type === 10) return tbl('low127high127');
    if (name === 'Type' && (type === 5 || type === 6 || type === 7)) return tbl('instHpfType');
    if ((name === 'Attack' || name === 'Release') && type === 4) return { bias: 128 };
    if (name === 'Drive' && type === 13) return { unit: 'dB' };
    if (name === 'Freq' && type === 14) return { ...tbl('freqShiftFreq'), format: (v) => `${T.freqShiftFreq[v]} kHz` };
    if (name === 'Fine' && type === 14) return { format: (v) => `${T.minus500plus500[v]} Hz` };
    if (name === 'Freq' && type === 15) return { format: (v) => `${T.ringModFreq[v]} Hz` };
    if (name === 'Fine' && type === 15) return { bias: 128, unit: ' Hz' };
    if (name === 'Rate' && type === 16) return tbl('spreadRate');
    if (name === 'Mode' && type === 16) return tbl('spreadMode');
    if (name === 'Balance' && (type >= 13)) return tbl('off255');
  }
  return FX_SHOWN[name] ?? {};
};

/** The share parameters of effect `type`: [{ name, index (-1 = Ctrl), min, max, rule, def }]. */
function fxParams(fxKind, type) {
  let fields;
  if (fxKind === 'mfx') fields = MFX_EXTRA[type] ? MFX_EXTRA[type].map(([n, f, lo, hi, def]) => [n, 0, f, lo, hi, def]) : STRUCTS[MFX_OVERLAY[type]]?.fields ?? [];
  else fields = STRUCTS[INST_FX_OVERLAY[type]]?.fields ?? [];
  const ctrlRows = (fxKind === 'mfx' ? MFX_CTRL : INST_FX_CTRL).find((c) => c.fxType === type)?.rows ?? [];
  return fields.map(([name, , , min, max, def], i) => {
    if (i === 0) {
      // Ctrl: which parameter the [CTRL] knob moves (the script's mfxCtrl / instFxCtrl lists)
      const opts = ctrlRows.map((r) => [r.id, r.title]);
      return { name: 'Ctrl', index: -1, min, max, def, rule: opts.length ? { list: null, options: opts } : {} };
    }
    const r = fxShown(fxKind, type, name);
    // the PHASER / FLANGER Rate: a note value with TempoSync ON
    return { name, index: i - 1, min, max, def, rule: r };
  });
}

/** Display a rule on a parameter built for a dynamic() answer: { label, options, format, min, max, bias... }. */
function dynView(name, min, max, rule) {
  const p = shown({ label: name, min, max }, rule.options ? {} : rule);
  if (rule.options) { p.options = rule.options; delete p.min; delete p.max; }
  return p;
}

/** All parameters of a kit (sections: KIT_SECTIONS). ctx.tr8sUser: Map of the user samples' names. */
function kitParams() {
  const out = [];
  const base = (section, group, prefix) => ({ section, group, prefix, reservedGroup: 'Reserved' });
  // kit common, outputs, mute, CTRL, colours, groups, EXT IN, LFO
  for (const st of ['kitCmn', 'kitExtIn', 'kitLfo', 'kitCtrl', 'kitOut', 'kitRef']) {
    const inst = structAt(KIT, st);
    for (const p of structParams(inst, KIT_RULES[st] ?? {}, base('kit', 'Kit', `${st}.`))) {
      if (st === 'kitCtrl' && /^User/.test(p.key.split('.')[1])) continue;
      out.push(p);
    }
  }
  // kit CTRL User: User1 for each instrument (User100-110); User2-4 (User200-410) are never shown by the unit or the
  // maker's editor (its CTRL SELECT table names User100-110 only): kept as read
  const ctrl = structAt(KIT, 'kitCtrl');
  STRUCTS.kitCtrl.fields.filter(([n]) => /^User/.test(n)).forEach(([n, off]) => {
    const row = Number(n.slice(4, 5));
    const i = Number(n.slice(5));
    if (i >= COUNT) return;
    const p = { key: `kitCtrl.${n}`, offset: ctrl.offset + off, size: 1, min: 0, max: 35, section: 'kit' };
    if (row === 1) {
      Object.assign(p, {
        label: `${INSTRUMENTS[i]} User`, group: 'CTRL', inst: i, ctrlUser: true,
        help: `What ${INSTRUMENTS[i]}'s [CTRL] knob controls with Sel = User (the choices follow the instrument's tone)`,
        dynamic: (d, ctx) => ({ options: ctrlChoices(toneKind(instTone(d, i), model.tones.user)) }),
      });
    } else Object.assign(p, { label: `${INSTRUMENTS[i]} User${row}`, group: 'Reserved', readOnly: true, input: 'number', reserved: true, generator: false, help: `CTRL User${row} of ${INSTRUMENTS[i]}: in the kit's data, but never shown by ${model.checked ? 'the unit (OS 3.00) or ' : ''}the maker's editor (its CTRL list names User1 only); kept as read.` });
    out.push(p);
  });
  // effects: reverb, delay, MASTER FX
  for (const st of ['kitRev', 'kitDly', 'kitMfxCommon']) {
    const inst = structAt(KIT, st);
    for (const p of structParams(inst, KIT_RULES[st] ?? {}, base('fx', 'Effects', `${st}.`))) {
      const rule = KIT_RULES[st]?.[p.key.slice(st.length + 1)];
      if (rule?.only) {
        const typeOff = structAt(KIT, 'kitDly').offset;
        p.dynamic = (d) => ({ hidden: !rule.only.includes(d[typeOff]) });
      }
      out.push(p);
    }
  }
  // the delay time / LFO rate with tempo sync: note values / step rates
  const dly = structAt(KIT, 'kitDly');
  const dTime = out.find((p) => p.key === 'kitDly.DELAY TIME');
  const syncOff = dly.offset + STRUCTS.kitDly.fields.find(([n]) => n === 'DELAY TEMPO SYNC')[1];
  dTime.dynamic = (d) => (DLY_SYNC(d, syncOff) ? { format: (v) => T.dlySyncTime[v] } : { format: String });
  const lfo = structAt(KIT, 'kitLfo');
  const lRate = out.find((p) => p.key === 'kitLfo.KIT LFO RATE');
  const lSync = lfo.offset + STRUCTS.kitLfo.fields.find(([n]) => n === 'KIT LFO TEMPO SYNC')[1];
  lRate.dynamic = (d) => (DLY_SYNC(d, lSync) ? { format: (v) => `${T.syncRate[v]} step` } : { format: String });
  // the MASTER FX share area (Ctrl + PRM00-23), named per type
  out.push(...shareAreaParams('mfx', structAt(KIT, 'kitMfxShare'), structAt(KIT, 'kitMfxCommon').offset, 'fx', 'MASTER FX'));
  // the instruments
  INSTRUMENTS.forEach((x, i) => out.push(...instrumentParams(i)));
  return out;
}

/** An instrument's tone number in kit data. */
const instTone = (d, i) => getField(d, structAt(KIT, 'instCommon', i).offset, 'n4');
/** The MASTER FX / instrument FX type in kit data. */
const fxType = (d, fxKind, i = 0) => (fxKind === 'mfx' ? d[structAt(KIT, 'kitMfxCommon').offset] : d[structAt(KIT, 'instFxCommon', i).offset]);

/**
 * The parameters of a share area (MASTER FX, an INST FX, an instrument's tone): one named parameter per slot that the
 * current type / tone uses (dynamic: label, range and texts follow the type), plus the raw slot (shown in the
 * "unused" table when the type does not use it), so every byte stays named.
 */
function shareAreaParams(fxKind, inst, typeOff, section, group, i = null) {
  const out = [];
  const st = STRUCTS[inst.struct];
  const named = (d, ctx) => {
    if (fxKind === 'tone') return shareParams(toneKind(instTone(d, i), model.tones.user));
    return fxParams(fxKind, fxKind === 'mfx' ? d[typeOff] : d[typeOff]);
  };
  const what = fxKind === 'tone' ? 'tone' : 'effect type';
  st.fields.forEach(([name, off, form, min, max], k) => {
    const index = name === 'Ctrl' ? -1 : k - (st.fields[0][0] === 'Ctrl' ? 1 : 0);
    const common = { offset: inst.offset + off, ...(form === 'b' ? { size: 1 } : { nibbles: size7(form) }), section, min, max };
    const prefix = `${inst.struct}${i == null ? '' : `[${i}]`}.${name}`;
    const find = (d, ctx) => named(d, ctx).find((x) => x.index === index);
    out.push({
      ...common, key: prefix, label: name, group: fxKind === 'tone' ? `${INSTRUMENTS[i]} tone` : group, shareSlot: true,
      dynamic: (d, ctx) => {
        const x = find(d, ctx);
        if (!x) return { hidden: true };
        const v = dynView(x.name, Math.max(min, x.min), Math.min(max, x.max), x.rule);
        return { ...v, hidden: false, help: x.name === 'Ctrl' ? 'Which parameter the [CTRL] knob controls' : undefined };
      },
    });
    out.push({
      ...common, key: `${prefix}#raw`, label: `${fxKind === 'tone' ? `${INSTRUMENTS[i]} ` : `${group} `}${name}`, group: fxKind === 'tone' ? `${INSTRUMENTS[i]}: unused tone bytes` : `${group}: unused bytes`,
      input: 'number', generator: false, raw: true, help: `${name} of the share area: not used by the current ${what} (the unit keeps what was there). Typed as the stored number.`,
      dynamic: (d, ctx) => ({ hidden: !!find(d, ctx) }),
    });
  });
  return out;
}

const INST_RULES = (i) => ({
  'INST TONE': { label: 'Tone', group: `${INSTRUMENTS[i]}`, help: 'The instrument\'s tone (INST): presets 0001-0624, user samples 0625-1024' },
  'INST TUNE': { label: 'Tune', bias: 128, group: `${INSTRUMENTS[i]}`, help: 'The tuning (pitch) [TUNE]' },
  'INST DECAY': { label: 'Decay', group: `${INSTRUMENTS[i]}`, help: 'The length of the decay [DECAY]' },
  'INST LEVEL': { label: 'Level', group: `${INSTRUMENTS[i]}`, help: 'The level (the instrument\'s level slider), after INST FX' },
  'INST GAIN': { label: 'Gain', ...tbl('gain40db'), group: `${INSTRUMENTS[i]}`, help: 'The gain (steps of 0.5 dB), after INST FX' },
  'INST PAN': { label: 'Pan', ...tbl('pan'), group: `${INSTRUMENTS[i]}` },
  'INST REVERB SEND': { label: 'ReverbSend', group: `${INSTRUMENTS[i]}` },
  'INST DELAY SEND': { label: 'DelaySend', group: `${INSTRUMENTS[i]}` },
  'INST LFO SWITCH': { label: 'LFO Sw', ...list(OFF_ON), group: `${INSTRUMENTS[i]} LFO`, help: 'Whether the kit LFO modulates this instrument' },
  'INST LFO DEST': { label: 'LFO', group: `${INSTRUMENTS[i]} LFO`, help: 'The parameter the LFO modulates (the list follows the tone)' },
  'INST LFO DEPTH': { label: 'LFO Depth', bias: 128, group: `${INSTRUMENTS[i]} LFO`, help: 'How much the LFO modulates: with the parameter at its centre, +/-64 sweeps 0-255' },
  'CATEGORY LOCK': { label: 'Category lock', ...list(OFF_ON), group: `${INSTRUMENTS[i]}`, help: 'ON: turning VALUE on the INST screen stays within the tone\'s category' },
});

function instrumentParams(i) {
  const out = [];
  const sec = `i${i}`;
  const ic = structAt(KIT, 'instCommon', i);
  const ps = structParams(ic, INST_RULES(i), { section: sec, group: INSTRUMENTS[i], prefix: `inst[${i}].`, reservedGroup: `${INSTRUMENTS[i]}: reserved` });
  for (const p of ps) {
    if (p.key.endsWith('INST TONE')) {
      p.inst = i;
      p.dynamic = (_d, ctx) => ({ options: toneOptions(model.tones.user) });
      p.max = 1023;
    }
    if (p.key.endsWith('INST LFO DEST')) p.dynamic = (d, ctx) => ({ options: [[0, '---'], ...lfoDestinations(toneKind(instTone(d, i), model.tones.user))] });
    out.push(p);
  }
  out.push(...shareAreaParams('tone', structAt(KIT, 'instShare', i), null, sec, `${INSTRUMENTS[i]} tone`, i));
  // INST FX
  const fc = structAt(KIT, 'instFxCommon', i);
  for (const p of structParams(fc, { Type: { label: 'Type', extra: { options: INST_FX_ORDER.map((t) => [t, INST_FX_TYPES[t]]) }, group: `${INSTRUMENTS[i]} INST FX`, help: 'The type of INST FX' } }, { section: sec, group: `${INSTRUMENTS[i]} INST FX`, prefix: `instFx[${i}].`, reservedGroup: `${INSTRUMENTS[i]}: reserved` })) out.push(p);
  out.push(...shareAreaParams('instFx', structAt(KIT, 'instFxShare', i), fc.offset, sec, `${INSTRUMENTS[i]} INST FX`, null).map((p) => ({ ...p, key: p.key.replace('instFxShare.', `instFxShare[${i}].`), group: p.group.replace('INST FX', `${INSTRUMENTS[i]} INST FX`).replace(/^(\w\w) \1 /, '$1 ') })));
  return out;
}

/** The tone picker's list: 1024 tones, number + name (presets from the unit's list, user samples as read). */
const toneCache = new WeakMap();
let toneNoUser = null;
function toneOptions(user = null) {
  if (!user) return (toneNoUser ??= Array.from({ length: 1024 }, (_, t) => [t, toneLabel(t, null)]));
  let c = toneCache.get(user);
  if (!c || c.size !== user.size) { c = { size: user.size, list: Array.from({ length: 1024 }, (_, t) => [t, toneLabel(t, user)]) }; toneCache.set(user, c); }
  return c.list;
}

// ------------------------------------------------------------------ a pattern's settings (ptnCmn)
const SCALES = ['8th (T)', '16th (T)', '16th', '32nd'];
const PTN_RULES = {
  TEMPO: { label: 'Tempo', format: (v) => (v / 10).toFixed(1), group: 'Pattern', help: 'The pattern\'s tempo (with TempoSrc PTN), 40.0-300.0' },
  'KIT REFFERENCE': { label: 'Kit', ...list(Array.from({ length: 128 }, (_, n) => kitNumber(n)), 1), group: 'Pattern', help: 'The kit the pattern selects (with KitSel PTN and the Sw on)' },
  'KIT REFFERENCE SW': { label: 'Kit Sw', ...list(OFF_ON), group: 'Pattern', help: 'ON: selecting the pattern selects its kit (with KitSel PTN)' },
  'SCALE(COMMON)': { label: 'Scale', ...list(SCALES), group: 'Pattern', help: 'The length of a step' },
  'SHUFFLE(COMMON)': { label: 'Shuffle', bias: 128, group: 'Pattern', help: 'The shuffle (swing) of the pattern' },
  'SHUFFLE SWITCH': { label: 'Shuffle per instrument', ...mask(`The instruments with their own shuffle (a bit each, ${BITS}${model.trigger ? ', bit 11 TRIGGER' : ''})`), group: 'Per instrument' },
  'INST LAST STEP SWITCH': { label: 'Last step per instrument', ...mask(`The instruments with their own last step (a bit each, ${model.trigger ? 'bit 0 BD ... bit 11 TRIGGER' : BITS})`), group: 'Per instrument' },
  VARIATION: { label: 'Variation', format: (v) => VARIATIONS.filter((_, i) => v & (1 << i)).join('+') || '---', extra: { input: 'number', parse: maskParse(VARIATIONS) }, group: 'Pattern', help: 'The variations that play in turn (a bit each, A ... H)' },
  'FLAM SPACING': { label: 'Flam Spacing', group: 'Pattern', help: 'The flam spacing interval' },
  'SCATTER TYPE': { label: 'Scatter Type', add: 1, group: 'Scatter' },
  'SCATTER DEPTH': { label: 'Scatter Depth', add: 1, group: 'Scatter' },
  'AUTO FILL IN SWITCH': { label: 'Auto Fill In', ...list(OFF_ON), group: 'Fill in' },
  'AUTO FILL IN CYCLE': { label: 'Cycle', ...tbl('autoFillInCycle'), group: 'Fill in', help: 'Every how many measures the fill-in plays' },
  'AUTO FILL IN SELECT': { label: 'Fill', ...tbl('autoFillInSelect'), group: 'Fill in' },
  'FILL 1 LAST STEP': { label: 'FILL 1 Last Step', add: 1, group: 'Fill in' },
  'FILL 2 LAST STEP': { label: 'FILL 2 Last Step', add: 1, group: 'Fill in' },
  'MOTION SW': { label: 'Motion', ...list(OFF_ON), group: 'Pattern', help: 'Play the recorded motion (knob movements)' },
  ACCENT: { label: 'Accent', group: 'Pattern', help: 'The accent amount' },
  'MASTER PROBABILITY': { label: 'MstrProb', bias: 101, unit: '%', group: 'Pattern', help: 'Master Probability: a value added to the probability of every step (no effect on steps without their own probability)' },
};
[...SLOTS.map((_, i) => INSTRUMENTS[i]), model.trigger ? 'TRIGGER' : undefined].forEach((x, i) => {
  const nn = i < 11 ? `INST${String(i + 1).padStart(2, '0')}` : 'TRIGGER';
  if (!x) { for (const k of ['SCALE', 'SHUFFLE', 'LAST STEP']) PTN_RULES[`${nn} ${k}`] = { drop: true }; return; }
  PTN_RULES[`${nn} SCALE`] = { label: `${x} Scale`, ...list(['COMMON', ...SCALES]), group: 'Per instrument' };
  PTN_RULES[`${nn} SHUFFLE`] = { label: `${x} Shuffle`, bias: 128, group: 'Per instrument' };
  PTN_RULES[`${nn} LAST STEP`] = { label: `${x} Last Step`, add: 1, group: 'Per instrument' };
});
VARIATIONS.slice(0, 8).forEach((x) => { PTN_RULES[`VARIATON ${x} LAST STEP`] = { label: `${x} Last Step`, add: 1, group: 'Pattern' }; });
// The scatter's per-step values: in the pattern's data (the maker's script), but on neither the unit's OS 3.00 screens
// nor the maker's editor panel (its Scatter knobs are SCATTER TYPE and SCATTER DEPTH). In the unit's 128 patterns the
// steps are 0-15 in order (77) or all 0 (51) and every depth is 0 (backup 2026-12-15s10). The steps are kept as read
// and not shown (the user, row 69: "unnecessary"); the depths are sliders (the user asked for them as sliders).
for (let s = 1; s <= 16; s++) {
  const n = String(s).padStart(2, ' ');
  PTN_RULES[`SCATTER PATTERN STEP${n}`] = { label: `Scatter step ${s}`, add: 1, group: 'Scatter', hidden: true, extra: { generator: false }, help: 'The step played at this place (in the pattern\'s data, not on the unit\'s screens or the maker\'s editor): kept as read' };
  PTN_RULES[`SCATTER DEPTH STEP${n}`] = { label: `Depth ${s}`, group: 'Scatter', control: 'fader', help: `Scatter depth of step ${s} (in the pattern's data; not on the unit's ${model.checked ? 'OS 3.00 ' : ''}screens)` };
}

function patternParams() {
  return structParams(structAt(PTN, 'ptnCmn'), PTN_RULES, { prefix: 'ptn.', group: 'Pattern', section: undefined, reservedGroup: 'Reserved' });
}

const all = { nameFieldAt, patternLabel, kitNumber, HIDDEN_GROUP, SYS_SECTIONS, systemParams, categoryNameOffset, stateParams, KIT_SECTIONS, toneKind, shareParams, shareDefaults, toneGroup, lfoDestinations, ctrlChoices, fxParams, kitParams, instTone, fxType, toneOptions, patternParams, MFX_TYPES, INST_FX_TYPES, STRUCTS };
made.set(model, all);
return all;
}

// the TR-8S's own, as the module's exports
export const { nameFieldAt, patternLabel, kitNumber, HIDDEN_GROUP, SYS_SECTIONS, systemParams, categoryNameOffset, stateParams, KIT_SECTIONS, toneKind, shareParams, shareDefaults, toneGroup, lfoDestinations, ctrlChoices, fxParams, kitParams, instTone, fxType, toneOptions, patternParams, MFX_TYPES, INST_FX_TYPES } = makeParams(TR8S);
export { STRUCTS, STRINGS, ALL as INSTRUMENTS, VARIATIONS, USER_FIRST, PTN_COMMON };

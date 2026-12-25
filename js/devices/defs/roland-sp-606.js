// Roland SP-606 (operating system 1.09): the two multi-effects, MFX1 and MFX2, as controllers. docs/devices/roland-sp-606.md.
// The unit has no message for anything else: samples, pads and patterns stay on its memory card.
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { emptyReport, unit as toUnit, fromUnit } from '../../core/mainlib/common.js';
import { table, controlObject, wholeTranslator, airDef, transport, channelOf, onOff, signed, limit } from './roland-air-control.js';
import { effectKind, tidy } from './translate-helpers.js';

const UNIT = 'SP-606', FAMILY = 'roland-sp-606', CTRLS = [1, 2, 3], FX = [1, 2];
const CC = { 1: { type: 12, ctrl: 13, on: 24 }, 2: { type: 20, ctrl: 21, on: 25 } }, D_BEAM = 16;
/** ms after a type controller: the effect task then puts the values it kept for that type over CTRL 1-3. */
const TYPE_PAUSE = 50;

// ------------------------------------------------------------------ what a controller value means
// Lists: 'the first controller value of each entry' and the names, from the display code of the unit.
const L = (starts, names) => ({ starts, names });
const NOTE = L([0, 6, 16, 27, 38, 48, 59, 69, 80, 90, 101, 112, 122], ['1/32', '1/16', '1/8 tri', '1/16 .', '1/8', '1/4 tri', '1/8 .', '1/4', '1/2 tri', '1/4 .', '1/2', '1/2 .', '1/1']);
const BIT = L([0, 10, 28, 46, 64, 82, 100, 118], ['OFF', '14 BIT', '12 BIT', '10 BIT', '8 BIT', '6 BIT', '4 BIT', '2 BIT']);
const AMP = L([0, 5, 14, 23, 32, 41, 50, 59, 69, 78, 87, 96, 105, 114, 123], ['OFF', 'JC-120', 'CLN TWIN', 'MATCH DRV', 'BG DRIVE', '1959 1', '1959 2', '1959 1+2', 'SLDN LEAD', 'MTL 5150', 'MTL LEAD', 'VINT OD', 'TURBO OD', 'DIST', 'FUZZ']);
const SPEAKER = L([0, 4, 12, 20, 28, 36, 44, 52, 60, 68, 76, 84, 92, 100, 108, 116, 124], ['OFF', 'SMALL 1', 'SMALL 2', 'MIDDLE', 'JC-120', 'BLT IN 1', 'BLT IN 2', 'BLT IN 3', 'BLT IN 4', 'BLT IN 5', 'BG STK 1', 'BG STK 2', 'MS STK 1', 'MS STK 2', 'MTL STK', '2-STACK', '3-STACK']);
const WAVE = L([0, 16, 48, 80, 112], ['TRI', 'SQU', 'SIN', 'SAW1', 'SAW2']);
const PTN = L([0, 5, 13, 22, 30, 39, 47, 56, 64, 72, 81, 89, 98, 106, 115, 123], Array.from({ length: 16 }, (_, i) => `PTN ${i + 1}`));
const BOOST = L([0, 8, 24, 40, 56, 72, 88, 104, 120], [50, 56, 63, 71, 80, 90, 100, 112, 125].map((f) => `${f}Hz`));
const MODE = L([0, 64], ['GATE', 'DUCK']);
const SEMI = L([0, 3, 8, 14, 19, 24, 30, 35, 40, 45, 51, 56, 61, 67, 72, 77, 83, 88, 93, 98, 104, 109, 114, 120, 125], Array.from({ length: 25 }, (_, i) => signed(i - 12)));
const OSC = L([0, 7, 20, 32, 45, 58, 70, 83, 96, 108, 121], ['SAW', 'TRI', ...Array.from({ length: 9 }, (_, i) => `PLS${i + 1}`)]);
const number = (s) => { const n = parseInt(s, 10); return Number.isFinite(n) ? n : null; };
const SIGN = { format: (v) => signed(v - 64), parse: (s) => { const n = number(s); return n === null ? null : limit(n + 64, 0, 127); } };
const two = (n) => String(n).padStart(2, '0');
const PAN = { format: (v) => (v < 64 ? `L${two(64 - v)}` : v > 64 ? `${two(v - 64)}R` : '0'), parse: (s) => { const n = number(String(s).replace(/[^0-9]/g, '')); return n === null ? null : limit(64 + (/l/i.test(s) ? -n : n), 0, 127); } };

/** The types in the order of the unit: name, then CTRL 1-3 as [label, first value, kind]. */
const TYPES = [
  ['FILTER + DRIVE', ['CUTOFF', 127], ['RESO', 0], ['DRIVE', 0]],
  ['REVERB', ['REV TIME', 127], ['HF DAMP', 127], ['E.LEVEL', 64]],
  ['DELAY', ['DLY TIME', 90, NOTE], ['FEEDBACK', 64], ['E.LEVEL', 64]],
  ['TAPE ECHO', ['REPEAT', 64], ['INTENS', 64], ['E.LEVEL', 100]],
  ['ISOLATOR', ['LOW', 64, SIGN], ['MIDDLE', 64, SIGN], ['HIGH', 64, SIGN]],
  ['COMPRESSOR', ['SUSTAIN', 64], ['ATTACK', 64], ['LEVEL', 127]],
  ['LO-FI PROCESSOR', ['SMPL RATE', 64], ['BIT', 64, BIT], ['FILTER', 64]],
  ['GUITAR AMP SIM', ['AMP TYPE', 20, AMP], ['AMP VOL', 80], ['SPEAKER', 40, SPEAKER]],
  ['OVERDRIVE', ['DRIVE', 64], ['TONE', 40], ['LEVEL', 64]],
  ['PITCH SHIFTER', ['PITCH', 64, SIGN], ['FEEDBACK', 64], ['BALANCE', 64]],
  ['FEEDBACK RIPPER', ['RATE', 40, NOTE], ['DLY TIME', 64, NOTE], ['FEEDBACK', 0]],
  ['REVERSE', ['THRESHOLD', 30], ['TIME', 71, NOTE], ['BALANCE', 127, SIGN]],
  ['TUMBLING', ['TIME', 64], ['PAN', 64, PAN], ['BALANCE', 40, SIGN]],
  ['FLANGER', ['DEPTH', 64], ['RATE', 50], ['RESO', 64]],
  ['STEP FLANGER', ['RATE', 33], ['STEP RATE', 64, NOTE], ['RESO', 0]],
  ['BPM AUTO PAN', ['DEPTH', 127], ['RATE', 107, NOTE], ['WAVE', 0, WAVE]],
  ['AUTO PAN', ['DEPTH', 127], ['RATE', 30], ['WAVE', 0, WAVE]],
  ['BPM TREMOLO', ['DEPTH', 127], ['RATE', 127, NOTE], ['WAVE', 0, WAVE]],
  ['TREMOLO', ['DEPTH', 127], ['RATE', 30], ['WAVE', 0, WAVE]],
  ['BPM SLICE+FLANG', ['PTN', 0, PTN], ['RATE', 127, NOTE], ['FLANGER', 0]],
  ['SLICER + FLANGER', ['PTN', 0, PTN], ['RATE', 64], ['FLANGER', 0]],
  ['ROTARY', ['HI RATE', 25], ['LOW RATE', 25], ['LEVEL', 127]],
  ['CHORUS', ['DEPTH', 64], ['RATE', 40], ['E.LEVEL', 100]],
  ['PHASER', ['DEPTH', 64], ['RATE', 50], ['RESO', 64]],
  ['STEP PHASER', ['RATE', 33], ['STEP RATE', 64, NOTE], ['RESO', 40]],
  ['RING MODULATOR', ['FREQ', 64], ['E.LEVEL', 127], ['D.LEVEL', 0]],
  ['STEREOIZER', ['SHIFT', 84, SIGN], ['BALANCE', 127, SIGN], ['LEVEL', 127]],
  ['SPACE-D', ['DEPTH', 20], ['RATE', 6], ['BALANCE', 64, SIGN]],
  ['LOW BOOST', ['BST FREQ', 60, BOOST], ['BST GAIN', 64], ['LEVEL', 127]],
  ['EQUALIZER', ['LOW', 64, SIGN], ['MIDDLE', 64, SIGN], ['HIGH', 64, SIGN]],
  ['RADIO TUNING', ['TUNING', 30], ['NOISE LV', 40], ['FREQ RNG', 64]],
  ['VINYL SIMULATOR', ['COMP', 64], ['NOISE LV', 64], ['WOW/F', 64]],
  ['GATE', ['THRESHOLD', 70], ['MODE', 0, MODE], ['RELEASE', 10]],
  ['NOISE GENERATOR', ['COLOR', 64], ['QUALITY', 40], ['LEVEL', 64]],
  ['ENHANCER', ['SENS', 127], ['MIX', 64], ['LEVEL', 127]],
  ['DISTORTION', ['DIST', 64], ['TONE', 40], ['LEVEL', 64]],
  ['FUZZ', ['DRIVE', 64], ['TONE', 40], ['LEVEL', 64]],
  ['WAH', ['SENS', 30], ['FREQ', 30], ['PEAK', 64]],
  ['CENTER CANCELER', ['L-R BAL', 64], ['LO BOOST', 64], ['HI BOOST', 64]],
  ['CHROMATIC P.S.', ['PITCH1', 64, SEMI], ['PITCH2', 64, SEMI], ['BALANCE', 64]],
  ['VOICE TRANSFORMER', ['FORMANT', 64], ['E.LEVEL', 127], ['D.LEVEL', 0]],
  ['OCTAVE', ['-2OCT', 0], ['-1OCT', 127], ['D.LEVEL', 127]],
  ['SUBSONIC', ['THRESHOLD', 70], ['RELEASE', 25], ['BALANCE', 45]],
  ['OSCILLATOR(PAD)', ['TUNE', 64, SIGN], ['OSC WAVE', 0, OSC], ['BALANCE', 127, SIGN]],
  ['ENVELOPER(PAD)', ['CUTOFF', 35], ['RESO', 99], ['RELEASE', 79]],
];
const HELP = {
  CUTOFF: 'Where the filter starts to cut.', RESO: 'The peak at the cutoff frequency, or the strength of the effect.', DRIVE: 'The amount of distortion.', DIST: 'The amount of distortion.', TONE: 'The brightness of the distorted sound.',
  'REV TIME': 'How long the reverb lasts.', 'HF DAMP': 'Where the highs of the reverb are cut.', 'E.LEVEL': 'The level of the effect sound.', 'D.LEVEL': 'The level of the direct sound.', LEVEL: 'The level after the effect.',
  'DLY TIME': 'The delay as a note length. It follows the tempo of the unit.', FEEDBACK: 'How much of the effect goes back to its input.', REPEAT: 'The time between the echoes.', INTENS: 'How many echoes you hear.',
  LOW: 'Cuts or raises the low range.', MIDDLE: 'Cuts or raises the middle range.', HIGH: 'Cuts or raises the high range.', SUSTAIN: 'How strongly quiet parts are raised.', ATTACK: 'How strong the start of the sound stays.',
  'SMPL RATE': 'Lowers the sampling rate.', BIT: 'The number of bits.', FILTER: 'The filter after the rate reduction.', 'AMP TYPE': 'The amplifier.', 'AMP VOL': 'The volume and the distortion of the amplifier.', SPEAKER: 'The cabinet.',
  PITCH: 'Moves the pitch down or up.', BALANCE: 'The balance between the direct sound and the effect.', RATE: 'The speed of the effect, or its note length.', 'STEP RATE': 'The note length of the steps.', DEPTH: 'The amount of the effect.', WAVE: 'The shape of the movement.',
  THRESHOLD: 'The level where the effect starts to work.', TIME: 'The length of the effect.', PAN: 'The place in the stereo field.', PTN: 'The rhythm that cuts the sound.', FLANGER: 'The amount of the flanger.', 'HI RATE': 'The speed of the high rotor.', 'LOW RATE': 'The speed of the low rotor.',
  FREQ: 'The frequency of the effect.', SHIFT: 'The difference between left and right.', 'BST FREQ': 'The frequency that is raised.', 'BST GAIN': 'How much it is raised.', TUNING: 'How well the radio is tuned.', 'NOISE LV': 'The level of the noise.', 'FREQ RNG': 'The frequency range of the radio.',
  COMP: 'The compression of the record.', 'WOW/F': 'The uneven speed of the record.', MODE: 'GATE cuts quiet parts. DUCK cuts loud parts.', RELEASE: 'How slowly the effect ends.', COLOR: 'The tone of the noise.', QUALITY: 'The roughness of the noise.', SENS: 'How strongly the effect answers to the sound.', MIX: 'The level of the added overtones.',
  PEAK: 'The peak of the wah.', 'L-R BAL': 'Finds the point where the middle disappears best.', 'LO BOOST': 'Raises the lows.', 'HI BOOST': 'Raises the highs.', PITCH1: 'The first voice, in semitones.', PITCH2: 'The second voice, in semitones.', FORMANT: 'The character of the voice.',
  '-2OCT': 'The sound two octaves down.', '-1OCT': 'The sound one octave down.', TUNE: 'The pitch of the oscillator.', 'OSC WAVE': 'The wave of the oscillator. PLS4-6 have some pulse width modulation, PLS7-9 have much.',
};

/** The entries of a list as [controller value, name]: the first value of the type where it lies in the entry, else a value well inside. */
function entries({ starts, names }, first) {
  return names.map((name, i) => { const a = starts[i], b = (starts[i + 1] ?? 128) - 1; return [first >= a && first <= b ? first : i === 0 ? a : i === names.length - 1 ? b : (a + b) >> 1, name]; });
}
/** The way CTRL k shows itself for a type. */
const VIEW = TYPES.map(([, ...ctrls]) => ctrls.map(([label, first, kind]) => {
  const v = { label, help: HELP[label] };
  return kind?.starts ? { ...v, options: entries(kind, first), control: 'select' } : { ...v, control: 'knob', ...kind };
}));
const firstOf = (type, k) => TYPES[type][k][1];
/** A controller value as the page holds it: a list has one value for each entry. */
export function heldValue(type, k, value) {
  const kind = TYPES[type][k][2]; if (!kind?.starts) return value;
  return VIEW[type][k - 1].options[kind.starts.findLastIndex((s) => s <= value)][0];
}

// ------------------------------------------------------------------ the page
// The first page is the unit after switching on, but with both effects on: a type is then heard when it is selected.
const typeOptions = { options: TYPES.map(([name], i) => [i, `${i + 1} ${name}`]) };
const T = table(FX.flatMap((n) => {
  const group = `MFX${n}`, first = n === 1 ? 0 : 13, typeOf = (d) => readParam(d, T.by.get(`type${n}`));
  return [
    [`type${n}`, 'Type', group, typeOptions, first, 'The effect. CTRL 1-3 then start with the first values of the type.', { cc: CC[n].type, relayout: true, after: (d, v) => { CTRLS.forEach((k) => writeParam(d, T.by.get(`ctrl${n}${k}`), firstOf(v, k))); } }],
    ...CTRLS.map((k) => [`ctrl${n}${k}`, `CTRL ${k}`, group, 127, firstOf(first, k), 'What it does depends on the type.', { cc: CC[n].ctrl + k - 1, dynamic: (d) => VIEW[typeOf(d)][k - 1] }]),
    [`on${n}`, `MFX${n}`, group, onOff, 1, `Lights the button [MFX${n}]. Off: the sound passes without the effect.`, { cc: CC[n].on, how: 'switch' }],
  ];
}));
const P = (key) => T.by.get(key), get = (d, key) => readParam(d, P(key));
const byCc = new Map(T.params.map((p) => [p.cc, p]));
const ctrlOf = (p) => { const m = /^ctrl(\d)(\d)$/.exec(p.key); return m ? { n: Number(m[1]), k: Number(m[2]) } : null; };
const cc = (ctx, number_, value) => [0xb0 | channelOf(ctx), number_, value];
const outOf = (p, d) => (p.how === 'switch' ? (get(d, p.key) ? 127 : 0) : get(d, p.key));

/**
 * The unit keeps CTRL 1-3 for each type and brings them back with the type, so a type goes out with its three values.
 * from is given when a whole new sound replaces another one: the values are then those of d, else the first ones of the type.
 */
function sendParam(p, v, d, ctx, from) {
  const m = /^type(\d)$/.exec(p.key); if (!m) return cc(ctx, p.cc, outOf(p, d));
  const n = Number(m[1]);
  return [cc(ctx, p.cc, v), ...CTRLS.map((k) => cc(ctx, CC[n].ctrl + k - 1, from === undefined ? firstOf(v, k) : get(d, `ctrl${n}${k}`)))];
}
const whole = (d, ctx) => T.params.map((p) => cc(ctx, p.cc, outOf(p, d)));

/** The knobs CTRL 1-3 of the unit in its EXT mode, or another controller of the same numbers. */
function receive(raw, d, ctx) {
  if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
  const p = byCc.get(raw[1]); if (!p) return null;
  const out = Uint8Array.from(d), at = ctrlOf(p);
  if (at) return writeParam(out, p, heldValue(get(d, `type${at.n}`), at.k, raw[2])) ? out : null;
  if (p.how === 'switch') return writeParam(out, p, raw[2] > 63 ? 1 : 0) ? out : null;
  const type = Math.min(raw[2], TYPES.length - 1); if (!writeParam(out, p, type)) return null;
  p.after(out, type); return out;
}

// ------------------------------------------------------------------ the shared model
const typeNamed = (name) => TYPES.findIndex(([n]) => n === name);
const KIND_TYPE = { reverb: 'REVERB', delay: 'DELAY', chorus: 'CHORUS', flanger: 'FLANGER', phaser: 'PHASER', tremolo: 'TREMOLO', rotary: 'ROTARY', distortion: 'DISTORTION', eq: 'EQUALIZER' };
const SECTION = { REVERB: 'reverb', DELAY: 'delay', 'TAPE ECHO': 'delay' }; // every other type is a modulation there
const ctrlNamed = (type, ...labels) => CTRLS.find((k) => labels.includes(TYPES[type][k][0]));
const LEVEL = ['E.LEVEL', 'LEVEL'];
const same = wholeTranslator(FAMILY, 'effect', () => T.init(), 'SP-606 effects');
function toCommon(d) {
  const effects = {};
  for (const n of FX) {
    if (!get(d, `on${n}`)) continue;
    const type = get(d, `type${n}`), name = TYPES[type][0], where = SECTION[name], amount = (...l) => { const k = ctrlNamed(type, ...l); return k ? toUnit(get(d, `ctrl${n}${k}`)) : undefined; };
    if (where === 'reverb') effects.reverb ??= { type: name, level: amount(...LEVEL), time: amount('REV TIME') };
    else if (where === 'delay') effects.delay ??= { type: name, level: amount(...LEVEL), time: amount('DLY TIME', 'REPEAT'), feedback: amount('FEEDBACK', 'INTENS') };
    else if (!effects.modulation) { effects.modulation = { type: name, level: amount(...LEVEL) ?? 1, rate: amount('RATE', 'HI RATE'), depth: amount('DEPTH') }; if (name === 'CHORUS') effects.chorus = { ...effects.modulation }; }
  }
  return { ...same.toCommon(d), effects };
}
function fromCommon(c, base_) {
  const own = same.fromCommon(c, base_), r = emptyReport(); if (own.report.mapped.length) return own;
  const d = T.init({ on1: 0, on2: 0 }), fx = c?.effects ?? {}, wanted = [];
  for (const [what, e] of [['modulation', fx.modulation ?? fx.chorus], ['delay', fx.delay], ['reverb', fx.reverb]]) if (e && (e.level ?? 1) > 0) wanted.push([what, e]);
  for (const [what, e] of wanted.splice(FX.length)) r.dropped.push(`${what} ${e.type ?? ''}`.trim());
  wanted.forEach(([what, e], i) => {
    const n = i + 1, kind = what === 'modulation' ? effectKind(e.type ?? 'chorus') : what, exact = typeNamed(String(e.type ?? '').toUpperCase());
    const type = exact >= 0 ? exact : typeNamed(KIND_TYPE[kind] ?? ''); if (type < 0) { r.dropped.push(`effect ${e.type}`); return; }
    writeParam(d, P(`type${n}`), type); P(`type${n}`).after(d, type); writeParam(d, P(`on${n}`), 1);
    const set = (v, ...l) => { const k = ctrlNamed(type, ...l); if (k && Number.isFinite(v)) writeParam(d, P(`ctrl${n}${k}`), heldValue(type, k, fromUnit(v))); };
    set(e.level, ...LEVEL); set(e.time, 'REV TIME', 'DLY TIME', 'REPEAT'); set(e.feedback, 'FEEDBACK', 'INTENS'); set(e.rate, 'RATE', 'HI RATE'); set(e.depth, 'DEPTH');
    r.approximated.push(what);
  });
  if (!wanted.length) r.dropped.push('a sound without effects: both effects are off');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ messages by name, the demo unit
const PAD_LOW = 35, PADS = 16, BANKS = 4;
const isPad = (note) => note >= PAD_LOW && note < PAD_LOW + PADS * BANKS;
function describe(raw) {
  const s = raw?.[0] & 0xf0;
  if (s === 0xb0) {
    const p = byCc.get(raw[1]); if (!p) return raw[1] === D_BEAM ? `${UNIT} D BEAM: ${raw[2]}` : null;
    if (ctrlOf(p)) return `${UNIT} ${p.group} ${p.label}: ${raw[2]}`; // its meaning depends on the type
    return `${UNIT} ${p.group} ${p.how === 'switch' ? 'switch' : p.label}: ${formatParam(p, p.how === 'switch' ? Number(raw[2] > 63) : Math.min(raw[2], TYPES.length - 1))}`;
  }
  if ((s === 0x90 || s === 0x80) && isPad(raw[1])) { const i = raw[1] - PAD_LOW; return `${UNIT} pad ${i % PADS + 1}, bank ${Math.floor(i / PADS) + 1} of the 4 banks on this channel, ${s === 0x90 && raw[2] ? 'on' : 'off'}`; }
  return null;
}
/** A unit in memory. It keeps CTRL 1-3 for every type and has no answer to anything. */
function simulate({ channel = 0, omni = false } = {}) {
  const fresh = (type) => ({ type, on: 0, kept: TYPES.map((_t, i) => CTRLS.map((k) => firstOf(i, k))) });
  const st = { channel, fx: { 1: fresh(0), 2: fresh(13) }, held: new Set(), running: false, ctrl: (n) => [...st.fx[n].kept[st.fx[n].type]] };
  return { state: st, handle(b) {
    if (b[0] === 0xfa || b[0] === 0xfb) st.running = true; if (b[0] === 0xfc) st.running = false;
    const s = b[0] & 0xf0; if (b[0] >= 0xf0) return null;
    if (s === 0x90 && b[2] && isPad(b[1])) st.held.add(b[1]); else if (s === 0x80 || s === 0x90) st.held.delete(b[1]);
    if (s !== 0xb0 || (!omni && (b[0] & 15) !== st.channel)) return null;
    if (b[1] === 120 || b[1] === 123) st.held.clear();
    const p = byCc.get(b[1]); if (!p) return null;
    const at = ctrlOf(p), fx = st.fx[Number(p.group.at(-1))];
    if (at) fx.kept[fx.type][at.k - 1] = b[2]; else if (p.how === 'switch') fx.on = Number(b[2] > 63); else fx.type = Math.min(b[2], TYPES.length - 1);
    return null;
  } };
}

const pages = [controlObject(UNIT, T, {
  key: 'effects', page: 'MFX', icon: '◆', label: 'MFX', layout: FX.map((n) => ({ group: `MFX${n}` })),
  groupInfo: { MFX2: { note: 'With 44 OSCILLATOR(PAD) in MFX1 and 45 ENVELOPER(PAD) here, the pads play a simple synthesizer.' } },
  actions: transport(UNIT),
  note: 'Click Send all first: the unit cannot send the effects it has now. On the unit, hold [FUNC] and press pad [12] (MFX ASGN) to select the pads that go through the effects.',
  sendParam, receive, toSyx: whole, sendAll: { label: 'Send all', title: `Sends MFX1 and MFX2 to the ${UNIT}`, memory: false, build: whole },
  generator: { parts: FX.map((n) => ({ key: `mfx${n}`, label: `MFX${n}`, groups: [`MFX${n}`] })) }, toCommon, fromCommon,
})];

const base = airDef({ unit: UNIT, pages });
export default {
  ...base, simulate, describe, noSysex: true, sds: false, controllers: false,
  link: (ports) => ({ ...base.link(ports), can: ['cc', 'notes'], note: `The ${UNIT} takes notes for its pads and controllers for its effects. Samples and patterns stay on its memory card.` }),
  linkNeeds: { sysex: `System Exclusive, which the ${UNIT} does not use for its data`, reply: `messages to read its memories, which the ${UNIT} does not have` },
  gapAfter: (b) => ((b[0] & 0xf0) === 0xb0 && (b[1] === CC[1].type || b[1] === CC[2].type) ? TYPE_PAUSE : 0),
  coverage: 'Edits MFX1 and MFX2: all 45 types, CTRL 1-3 and the switches. Not covered: SUB values of types 43-45, samples, pads and patterns. The unit has no MIDI messages for them. Checked with its own OS 1.09 in an emulator, not on hardware.',
  ports: { input: /SP-?606/i, output: /SP-?606/i },
  unitSetup: [
    { name: 'Effect Ctrl Ch', value: 'the channel chosen here, or OMNI', where: 'Hold [FUNC], press pad [11] (MIDI UTIL)', need: 'the effects.', required: true },
    { name: 'Pad Base Ch', value: 'the channel chosen here, 1-9', where: 'Hold [FUNC], press pad [11] (MIDI UTIL)', need: 'notes for the pads.', more: 'Each channel plays four pad banks. The next channel plays the next four.' },
    { name: 'Sync Mode', value: 'REMOTE or SLAVE', where: 'Hold [FUNC], press pad [11] (MIDI UTIL)', need: 'Play and Stop.', more: 'With SLAVE the tempo follows the MIDI clock. "Sync Source" selects MIDI or USB.' },
  ],
  midiNotes: ['Notes 35 to 98 play the pads: 16 notes for each of the four banks of a channel.', 'The knobs CTRL 1-3 send controllers in the EXT mode of the unit only. D BEAM sends controller 16.'],
  _test: { TYPES, VIEW, T, CC, firstOf },
};

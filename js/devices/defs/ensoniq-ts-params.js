// What every byte of an Ensoniq TS-10 and TS-12 program (616 bytes), preset (118) and track set (544) means, and how the units
// show it: read from the TS-10's own display in an emulator, value by value (docs/devices/ensoniq-ts10.md), and checked through
// it (tools/ensoniq/ts/check_editor.mjs).
//
// A program: six voices of 92 bytes, 552-562 its name, 563-566 which voices the four patch selects play, 567-575 its own
// settings, 576-615 its effect. With an option on (byte 567) voices 5 and 6 are gone: their bytes hold a pitch table, a wave
// list or a drum map.
// `at` is where the unit keeps a parameter: [page, soft button, index], what its own parameter message carries. A parameter
// without `at` goes with the whole program.
import { programList } from '../generic/program-list.js';
import { pct, keyName } from './ensoniq-sq-params.js';
import { CLASSES, MAP_WAVES, MAP_VOICES, TYPES, ROM_PROGRAMS, OPTION_START, DEFAULT_VOICE, LISTS, EFFECTS } from './ensoniq-ts-fw.js';

export { keyName, pct };
export const PROGRAM_SIZE = 616, VOICE = 92, VOICES = 6, PLACES = 60, USER_BANKS = 2, NAME = 552, MASKS = 563, OPTION = 567, TABLE_AT = 368, EFFECT = 576, EFFECT_SIZE = 40;
export const PRESET_SIZE = 118, PRESET_TRACK = 21, PRESET_LAYERS = 63, PRESET_EFFECT = 66, PRESET_NAME = 106;
export const TRACKS_SIZE = 544, TRACKS = 12, TRACK = 41, LAYERS = 492, TRACKS_EFFECT = 504;
export const BANKS = ['U0', 'U1', 'R2', 'R3', 'R4'];
export const SELECTS = ['OO', 'O*', '*O', '**'];
const s8 = (v) => (v << 24) >> 24;
const list = (names) => names.map((n, i) => [i, n]);
const OFF_ON = [[0, 'OFF'], [1, 'ON']];

// ------------------------------------------------------------------ how the units show a value
const sign = (v) => (v < 0 ? String(v) : `+${v}`);
export const spct = (v) => sign(v < 0 ? -pct(Math.min(127, -v)) : pct(v));
const near = (show, min, max) => (t) => {
  const want = Number(String(t).replace(/[^-\d.]/g, ''));
  let best = min;
  for (let v = min; v <= max; v++) if (Math.abs(parseFloat(show(v)) - want) < Math.abs(parseFloat(show(best)) - want)) best = v;
  return best;
};
const shown = (show, min, max) => ({ min, max, format: (v) => String(show(v)), parse: near((v) => String(show(v)), min, max) });
const PCT = { bits: 7, ...shown(pct, 0, 127) };
const SPCT = { signed: true, bits: 8, ...shown(spct, -127, 127) };
const plusMinus = (max, min = -max) => ({ signed: true, bits: 8, min, max, format: sign });
const TIME = { min: 0, max: 99 };
const KEYS = Array.from({ length: 88 }, (_, i) => [21 + i, keyName(21 + i)]);
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
const two = (v) => String(v).padStart(2, '0');

export const SOURCES = ['LFO', 'NOISE', 'ENV-1', 'ENV-2', 'MIXER', 'WL+PR', 'PR+VL', 'WHEEL', 'PITCH', 'PEDAL', 'TIMBR', 'XCTRL', 'PRESS', 'KEYBD', 'VELOC', '*OFF*'];
export const OFF = 15;
const SHAPES = ['QUIKRISE', 'CONVEX-1', 'CONVEX-2', 'CONVEX-3', 'LINEAR', 'CONCAVE1', 'CONCAVE2', 'CONCAVE3', 'CONCAVE4', 'LATERISE'];
const SCALES = ['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.0', '1.5', '2.0', '3.0', '4.0', '6.0', '8.0'];
export const FILTERS = ['LO-PASS/2, HI-PASS/2', 'LO-PASS/3, HI-PASS/1', 'LO-PASS/2, LO-PASS/2', 'LO-PASS/3, LO-PASS/1'];

// ------------------------------------------------------------------ waves
export const TRANSWAVE = 13, WAVE_LIST = 14, DRUM_MAP = 15;
const CLASS_NAMES = [...CLASSES.map(([n]) => n), 'WAVE-LIST', 'DRUM-MAP'];
export const wavesOf = (c) => CLASSES[c]?.[1] ?? [];
export const waveName = (c, w) => (c >= WAVE_LIST ? CLASS_NAMES[c] : wavesOf(c)[w] ?? `Wave ${w}`);
export const voiceWave = (d, v) => [d[v * VOICE + 80] & 15, d[v * VOICE + 79]]; // [class, wave]
export const voiceWaveName = (d, v) => waveName(...voiceWave(d, v));
const special = (c) => c === TRANSWAVE || c === WAVE_LIST;
/** Another class starts with its first wave; one with other settings beside the wave clears them, as on the unit. */
export function setVoiceClass(d, v, c) {
  const o = v * VOICE, was = d[o + 80] & 15;
  if (was === c) return;
  d[o + 80] = (d[o + 80] & 0xf0) | c; d[o + 79] = 0;
  if (special(was) || special(c) || c === DRUM_MAP || was === DRUM_MAP) d.set([OFF, 0, 0, c === WAVE_LIST ? 15 : 0], o + 81);
}

// ------------------------------------------------------------------ the options in voices 5 and 6
export const OPTIONS = ['*-NONE-*', 'PITCH-TABLE', 'WAVE-LIST', 'DRUM-MAP'];
export const PITCH_TABLE = 1, LIST = 2, MAP = 3;
export const PITCH_KEYS = [21, 88], MAP_KEYS = [35, 61], STEPS = 16, STEP = 11; // [first key, how many]
export const optionOf = (d) => d[OPTION] & 15;
export const voiceCount = (d) => (optionOf(d) ? 4 : VOICES);
const fromHex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
export const defaultVoice = () => fromHex(DEFAULT_VOICE);
/** None, a pitch table, a wave list or a drum map: what the unit itself puts in the program when one is chosen. */
export function setOption(d, kind) {
  const was = optionOf(d);
  if (was === kind) return;
  d[OPTION] = (d[OPTION] & 0xf0) | kind;
  if (kind) d.set(fromHex([, OPTION_START.pitch, OPTION_START.wavelist, OPTION_START.drum][kind]), TABLE_AT);
  else for (const v of [4, 5]) d.set(defaultVoice(), v * VOICE);
  if (kind) for (let i = 0; i < 4; i++) d[MASKS + i] &= 15;
  for (let v = 0; v < 4; v++) {
    const c = d[v * VOICE + 80] & 15;
    if (kind === MAP) { setVoiceClass(d, v, DRUM_MAP); d[v * VOICE + 87] = d[v * VOICE + 88] = 0; } else if ((c === WAVE_LIST && kind !== LIST) || c === DRUM_MAP) setVoiceClass(d, v, 0);
    if (kind !== PITCH_TABLE && d[v * VOICE + 44] === 2) d[v * VOICE + 44] = 0; // no table left to be CUSTOM from
  }
  if (kind === MAP) d.set([1, 2, 4, 8], MASKS);
}

// ------------------------------------------------------------------ effects
export const FX_SOURCES = ['WHEEL', 'PBEND', 'PEDAL', 'TIMBR', 'XCTRL', 'PRESS', 'KEYBD', 'VELOC', 'KEYDN', 'PATCH', 'SUSTN', 'SOSTU', 'FX-SW', '*OFF*'];
export const effectName = (e) => EFFECTS[e]?.[0] ?? `Effect ${e}`;
const variationBytes = new Map();
/** The 40 bytes of an effect's variation (0 the first). */
export function variation(e, n = 0) {
  const key = e * 100 + n;
  if (!variationBytes.has(key)) variationBytes.set(key, fromHex(EFFECTS[e][6][n][1]));
  return Uint8Array.from(variationBytes.get(key));
}
const NUMBER_OF = new Map(EFFECTS.map((_, e) => [variation(e)[0], e])); // byte 0 is the number of its algorithm
export const effectOf = (d, base) => NUMBER_OF.get(d[base]) ?? 0;
export const setEffect = (d, base, e, n = 0) => d.set(variation(e, n), base);
const variationOf = (d, base) => { const e = effectOf(d, base); return EFFECTS[e][6].findIndex((_, n) => variation(e, n).every((x, i) => x === d[base + i])); };

const many = (kind) => LISTS[kind].length > 40 || new Set(LISTS[kind]).size < LISTS[kind].length; // too long for a list, or steps that read the same
function fieldSpec(kind, lo, hi) {
  if (kind === 'pct') return shown(pct, lo, hi);
  if (kind === 'spct') return { signed: true, ...shown(spct, lo, hi) };
  if (kind === 's') return { signed: true, min: lo, max: hi, format: sign };
  if (kind === 'n' || kind === 'wide') return { min: lo, max: hi };
  const texts = LISTS[kind];
  return many(kind) ? { min: lo, max: hi, format: (v) => texts[v] ?? String(v), parse: (t) => { const i = texts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); return i >= 0 ? i : near((v) => texts[v], lo, hi)(t); } }
    : { options: list(texts).slice(lo, hi + 1) };
}
/** Every effect's fields; two effects share a parameter where all of it agrees. */
let FIELDS = null;
export function effectFields() {
  if (FIELDS) return FIELDS;
  const by = new Map();
  EFFECTS.forEach(([, , , , fields], e) => fields.forEach((f) => {
    const id = JSON.stringify(f);
    if (!by.has(id)) by.set(id, { field: f, effects: new Set() });
    by.get(id).effects.add(e);
  }));
  return (FIELDS = [...by.values()]);
}
/** What a modulator's end reads as: that of the field it moves. */
const targetField = (d, base, mod) => { const [, , , , fields, dests] = EFFECTS[effectOf(d, base)]; return fields[dests[d[base + mod + 1]]?.[1]]; };
function endIO(base, mod, at) { // mod 34 or 28, at 2 the low end or 4 the high
  const o = base + mod + at;
  return {
    get: (d) => { const f = targetField(d, base, mod); if (!f) return 0; const [, , shift, bits, kind] = f; if (kind === 'wide') return (d[o] << 8) | d[o + 1]; return kind === 'spct' || kind === 's' ? s8(d[o]) : (d[o] >> shift) & ((1 << bits) - 1); },
    set: (d, v) => { const f = targetField(d, base, mod); if (!f) return; const [, , shift, , kind] = f; if (kind === 'wide') d.set([(v >> 8) & 255, v & 255], o); else d.set([(v << shift) & 255, 0], o); },
  };
}
/** The effect at `base` (40 bytes, the first its algorithm). `live`: the unit's parameter messages reach it. */
function effectParams(base, section, live) {
  const at = (page, slot, index) => (live ? { at: [page, slot, ...(index === undefined ? [] : [index])] } : {});
  const P = [
    { key: 'fx', section, group: 'Effect', label: 'Effect', offset: base, options: EFFECTS.map(([n], e) => [e, `${two(e)} ${n}`]), help: 'A new effect starts with the unit\'s own settings for it.', get: (d) => effectOf(d, base), set: (d, e) => { if (effectOf(d, base) !== e) setEffect(d, base, e); } },
    { key: 'fxvar', section, group: 'Effect', label: 'Variation', offset: base, options: [[-1, '-']], help: 'The unit\'s own settings for this effect. A dash: changed since.',
      get: (d) => variationOf(d, base), set: (d, n) => { const e = effectOf(d, base); if (n >= 0 && EFFECTS[e][6][n]) setEffect(d, base, e, n); },
      dynamic: (d) => ({ options: [...(variationOf(d, base) < 0 ? [[-1, '-']] : []), ...EFFECTS[effectOf(d, base)][6].map(([n], i) => [i, `${i + 1} ${n}`])] }) },
  ];
  effectFields().forEach(({ field: [name, byte, shift, bits, kind, lo, hi, page, slot, index], effects }, i) => {
    const o = base + byte;
    P.push({ key: `fx${i}`, section, group: 'Effect', label: name, offset: o, shift, bits: Math.min(bits, 8), fx: effects, ...at(page, slot, index), ...fieldSpec(kind, lo, hi),
      ...(kind === 'wide' ? { offset: o - 1, bits: 8, get: (d) => (d[o - 1] << 8) | d[o], set: (d, v) => d.set([(v >> 8) & 255, v & 255], o - 1) } : {}),
      ...(/SPEED$/.test(name) ? { help: 'The unit moves this one itself while a modulator reaches it.' } : {}),
      dynamic: (d) => ({ hidden: !effects.has(effectOf(d, base)) }) });
  });
  [[1, 34, 0], [2, 28, 1]].forEach(([n, mod, more]) => {
    const group = 'Effect modulation', there = (d) => EFFECTS[effectOf(d, base)][2] >= n;
    const where = (slot) => (live ? { at: [0, slot] } : {}); // the page differs with the effect
    const dyn = (slot, more2 = () => ({})) => ({ dynamic: (d) => ({ hidden: !there(d), ...(live ? { at: [EFFECTS[effectOf(d, base)][3] + more, slot] } : {}), ...more2(d) }) });
    P.push({ key: `mod${n}src`, section, group, label: `MOD-${n} source`, offset: base + mod, ...where(0), options: list(FX_SOURCES), ...dyn(0) });
    P.push({ key: `mod${n}dest`, section, group, label: `MOD-${n} destination`, offset: base + mod + 1, ...where(2), options: [[0, '-']], help: 'A new destination starts with its full range.',
      set: (d, v) => { if (d[base + mod + 1] === v) return; d[base + mod + 1] = v; const f = targetField(d, base, mod); if (f) { endIO(base, mod, 2).set(d, f[5]); endIO(base, mod, 4).set(d, f[6]); } },
      ...dyn(2, (d) => ({ options: EFFECTS[effectOf(d, base)][5].map(([name], i) => [i, name]) })) });
    for (const [key, label, byte, slot] of [['min', 'lowest', 2, 3], ['max', 'highest', 4, 5]]) {
      P.push({ key: `mod${n}${key}`, section, group, label: `MOD-${n} ${label}`, offset: base + mod + byte, ...where(slot), min: -128, max: 32767, ...endIO(base, mod, byte),
        ...dyn(slot, (d) => { const f = targetField(d, base, mod); if (!f) return {}; const { options, ...spec } = fieldSpec(f[4], f[5], f[6]); return options ? { options, min: undefined, max: undefined } : { options: undefined, ...spec, format: spec.format ?? String }; }) });
    }
  });
  return P;
}

// ------------------------------------------------------------------ programs
export const TIMES = [['Attack', 1, 1], ['Decay 1', 3, 2], ['Decay 2', 5, 3], ['Decay 3', 7, 4], ['Release', 9, 5]]; // [name, byte, soft button]
export const LEVELS = [['Peak', 2, 1], ['Break 1', 4, 2], ['Break 2', 6, 3], ['Sustain', 8, 4]];
const hide = (shows) => ({ dynamic: (d) => ({ hidden: !shows(d) }) });
const star = (what, by) => ({ label: `${what} *`, options: [[0, '-'], [1, '*']], help: `The star the unit shows behind it: ${by} moves it.` });

export function programParams() {
  const P = [], sources = list(SOURCES);
  const classOptions = (d) => list(CLASS_NAMES).filter(([c]) => c < WAVE_LIST || (c === WAVE_LIST && optionOf(d) === LIST) || (c === DRUM_MAP && optionOf(d) === MAP));
  for (let v = 0; v < VOICES; v++) {
    const o = v * VOICE, k = `v${v + 1}`, section = `voice${v + 1}`;
    const there = (d) => v < 4 || !optionOf(d), cls = (d) => d[o + 80] & 15;
    const add = (key, group, label, at, spec) => P.push({ key: k + key, section, group: `${group} ${v + 1}`, label, voice: v, ...(at ? { at } : {}), ...(v < 4 ? {} : hide(there)), ...spec, offset: o + spec.offset });
    const only = (f) => ({ dynamic: (d) => ({ hidden: !there(d) || !f(cls(d), d) }) });
    const source = (offset, more = {}) => ({ offset, bits: 4, options: sources, ...more });
    const sampled = (c) => !special(c);

    SELECTS.forEach((name, i) => { add(`on${i}`, 'Select voice', name, null, { offset: 0, options: OFF_ON, help: 'Whether the voice plays with these patch select buttons.', get: (d) => (d[MASKS + i] >> v) & 1, set: (d, x) => { d[MASKS + i] = (d[MASKS + i] & ~(1 << v)) | (x << v); } }); P.at(-1).offset = MASKS + i; });

    add('class', 'Wave', 'Wave class', null, { offset: 80, bits: 4, options: list(CLASS_NAMES), set: (d, c) => setVoiceClass(d, v, c), dynamic: (d) => ({ hidden: !there(d), options: classOptions(d) }) });
    add('wave', 'Wave', 'Wave', [0x0b, 0], { offset: 79, options: list(wavesOf(0)), dynamic: (d) => ({ hidden: !there(d) || cls(d) >= WAVE_LIST, options: list(wavesOf(cls(d))) }) });
    add('delay', 'Wave', 'Delay', [0x0b, 2], { offset: 85, min: 0, max: 5001, get: (d) => Math.min(5001, (d[o + 85] << 8) | d[o + 86]), set: (d, x) => d.set([x >> 8, x & 255], o + 85), format: (x) => (x > 5000 ? 'KYUP' : String(x)), parse: (t) => (/k/i.test(t) ? 5001 : parseInt(t, 10)), help: '5001: KYUP, the voice starts when the key is let go.' });
    add('start', 'Wave', 'Sample start offset', [0x0d, 2], { offset: 83, ...PCT, ...only(sampled) });
    add('index', 'Wave', 'Index', [0x0d, 2], { offset: 83, ...PCT, ...only((c) => c === TRANSWAVE) });
    add('startsrc', 'Wave', 'Start / index modsrc', [0x0d, 4], source(81, only((c) => c !== WAVE_LIST)));
    add('startamt', 'Wave', 'Start / index modamt', [0x0d, 5], { offset: 82, ...SPCT, ...only((c) => c !== WAVE_LIST) });
    add('shift', 'Wave', 'Multisample shift', [0x0e, 4], { offset: 84, ...plusMinus(60), ...only((c) => sampled(c) && c !== DRUM_MAP) });
    add('dir', 'Wave', 'Direction', [0x0e, 5], { offset: 81, shift: 7, bits: 1, options: [[0, 'FORWARD'], [1, 'REVERSE']], ...only(sampled) });
    if (v < 4) { // an option takes voices 5 and 6
      const step = { min: 0, max: 15, format: (x) => two(x + 1), parse: (t) => parseInt(t, 10) - 1 };
      add('first', 'Wave', 'Start step', [0x10, 3], { offset: 79, ...step, ...only((c) => c === WAVE_LIST) });
      add('loop', 'Wave', 'Loop start', [0x10, 4], { offset: 83, ...step, ...only((c) => c === WAVE_LIST) });
      add('end', 'Wave', 'End step', [0x10, 5], { offset: 84, ...step, ...only((c) => c === WAVE_LIST) });
      add('listdest', 'Wave', 'Mod destination', [0x11, 2], { offset: 81, shift: 4, bits: 3, options: list(['*--NONE--*', 'START-STEP', 'LOOP-START', 'END-STEP', 'TRAVELER', 'START+LOOP']), ...only((c) => c === WAVE_LIST) });
      add('listsrc', 'Wave', 'Mod source', [0x11, 4], source(81, only((c) => c === WAVE_LIST)));
      add('listamt', 'Wave', 'Mod amount', [0x11, 5], { offset: 82, ...plusMinus(15), ...only((c) => c === WAVE_LIST) });
    }

    const semi = (d) => s8(d[o + 42]), put = (d, x) => { d[o + 42] = x & 255; };
    // what the unit makes of one of them depends on what it last had for the other, so both go, from semitone 0
    const both = { message: (d) => [[1, 0], [0, Math.trunc(semi(d) / 12)], [1, semi(d) % 12]], offset: 42, format: sign };
    add('oct', 'Pitch', 'Octave', [0x12, 0], { ...both, min: -4, max: 4, get: (d) => Math.trunc(semi(d) / 12), set: (d, x) => put(d, x * 12 + (semi(d) % 12)) });
    add('semi', 'Pitch', 'Semitone', [0x12, 1], { ...both, min: -11, max: 11, get: (d) => semi(d) % 12, set: (d, x) => put(d, Math.trunc(semi(d) / 12) * 12 + x) });
    add('fine', 'Pitch', 'Fine', [0x12, 2], { offset: 43, ...SPCT });
    add('table', 'Pitch', 'Pitch table', [0x13, 3], { offset: 44, options: list(['SYSTEM', 'ALL-C4', 'CUSTOM']), help: 'ALL-C4: every key plays the pitch of C4. CUSTOM: the program\'s own pitch table.',
      dynamic: (d) => ({ hidden: !there(d), options: [[0, 'SYSTEM'], [1, 'ALL-C4'], ...(optionOf(d) === PITCH_TABLE || d[o + 44] === 2 ? [[2, 'CUSTOM']] : [])] }) });
    add('bend', 'Pitch', 'Bend', [0x13, 2], { offset: 50, options: Array.from({ length: 27 }, (_, i) => [i, i < 13 ? two(i) : i < 26 ? `${two(i - 13)}H` : 'SYS']), help: 'SYS: the range of the SYSTEM page. H: only the keys held down.' });
    add('pitchsrc', 'Pitch', 'Modsrc', [0x13, 0], source(47));
    add('pitchamt', 'Pitch', 'Modamt', [0x13, 1], { offset: 48, ...plusMinus(99) });
    add('pitchenv', 'Pitch', 'ENV1', [0x13, 4], { offset: 45, ...SPCT });
    add('pitchlfo', 'Pitch', 'LFO', [0x13, 5], { offset: 46, ...SPCT });
    add('glide', 'Pitch', 'Glide mode', [0x12, 4], { offset: 47, shift: 4, bits: 4, options: list(['NONE', 'PEDAL', 'MONO', 'LEGATO', 'TRIGGER', 'MINIMODE']) });
    add('glidetime', 'Pitch', 'Glide time', [0x12, 5], { offset: 49, ...TIME });

    add('filter', 'Filters', 'Filter 1, filter 2', [0x15, 0], { offset: 54, shift: 4, bits: 2, options: list(FILTERS), help: 'Kind and poles of the two filters; the unit has these four pairs.' });
    [[1, 0x14, 51, 52, 53, 54, 55], [2, 0x15, 56, 57, 58, 59, 60]].forEach(([n, page, cut, kbd, env, src, amt]) => {
      add(`fc${n}`, 'Filters', `Filter ${n} cutoff`, [page, 1, 0], { offset: cut, bits: 7, min: 0, max: 127 });
      add(`fc${n}star`, 'Filters', '', [page, 1, 1], { offset: cut, shift: 7, bits: 1, ...star(`Filter ${n} cutoff`, 'BRIGHT') });
      add(`fc${n}key`, 'Filters', `Filter ${n} KBD`, [page, 2], { offset: kbd, ...SPCT });
      add(`fc${n}src`, 'Filters', `Filter ${n} modsrc`, [page, 3], source(src));
      add(`fc${n}amt`, 'Filters', `Filter ${n} modamt`, [page, 4], { offset: amt, ...SPCT });
      add(`fc${n}env`, 'Filters', `Filter ${n} ENV2`, [page, 5], { offset: env, ...SPCT });
    });

    add('vol', 'Output', 'Vol', [0x16, 3], { offset: 64, ...plusMinus(14, -50), unit: 'dB' });
    add('volsrc', 'Output', 'Vol modsrc', [0x16, 4], source(65));
    add('volamt', 'Output', 'Vol modamt', [0x16, 5], { offset: 66, ...SPCT });
    add('scale', 'Output', 'KBD-scale', [0x16, 1], { offset: 61, ...SPCT, min: -128, format: (x) => (x === -128 ? 'ZON' : spct(x)), parse: (t) => (/z/i.test(t) ? -128 : near(spct, -127, 127)(t)), help: 'All the way down: ZON, the voice plays between its low and high key only.' });
    add('low', 'Output', 'Low key', null, { offset: 62, options: KEYS });
    add('high', 'Output', 'High key', null, { offset: 63, options: KEYS });
    add('bus', 'Output', 'Destination bus', [0x17, 2], { offset: 70, bits: 4, options: list(['FX1', 'FX2', 'DRY', 'AUX']) });
    add('pan', 'Output', 'Pan', [0x17, 3], { offset: 68, ...plusMinus(63, -64) });
    add('pansrc', 'Output', 'Pan modsrc', [0x17, 4], source(65, { shift: 4 }));
    add('panamt', 'Output', 'Pan modamt', [0x17, 5], { offset: 69, ...SPCT });
    // (the unit takes no message for those of voices 5 and 6)
    add('timbre', 'Output', 'Timbre', v < 4 ? [0x09, v] : null, { offset: 67, ...plusMinus(63, -64), help: 'How much the program\'s TIMBRE moves this voice\'s volume.' });
    add('priority', 'Output', 'Voice priority', [0x18, 2], { offset: 70, shift: 4, bits: 4, options: list(['LO', 'MED', 'HI']) });
    add('vlow', 'Output', 'Velocity window low', [0x18, 4], { offset: 90, min: 0, max: 127 });
    add('vhigh', 'Output', 'Velocity window high', [0x18, 5], { offset: 91, min: 0, max: 127 });

    add('lforate', 'LFO', 'Rate', [0x19, 0, 0], { offset: 76, bits: 7, ...TIME });
    add('lfostar', 'LFO', '', [0x19, 0, 1], { offset: 76, shift: 7, bits: 1, ...star('Rate', 'RATE') });
    add('lforsrc', 'LFO', 'Rate modsrc', [0x19, 1], source(74));
    add('lforamt', 'LFO', 'Rate modamt', [0x19, 2], { offset: 75, ...SPCT });
    add('lfolevel', 'LFO', 'Depth', [0x19, 3], { offset: 73, ...PCT });
    add('lfolsrc', 'LFO', 'Depth modsrc', [0x19, 4], source(71));
    add('lfolamt', 'LFO', 'Depth modamt', [0x19, 5], { offset: 72, ...SPCT });
    add('lfowave', 'LFO', 'Waveshape', [0x1a, 1], { offset: 71, shift: 4, bits: 4, options: list(['TRIANGLE', 'SINE', 'SINE/TRI', 'POS/SINE', 'POS/TRI', 'SAWTOOTH', 'SQUARE']) });
    add('lforestart', 'LFO', 'Restart mode', [0x1a, 2], { offset: 74, shift: 4, bits: 4, options: OFF_ON });
    add('lfophase', 'LFO', 'Phase', [0x1a, 3], { offset: 78, min: 0, max: 255 });
    add('lfodelay', 'LFO', 'Delay', [0x1a, 4], { offset: 77, ...TIME });
    add('noise', 'LFO', 'Noise rate', [0x1a, 5], { offset: 87, ...PCT });

    add('mix1', 'Mod mixer', 'SRC-1', [0x0a, 1], source(88, { help: 'The modulation source MIXER is SRC-1 plus the shaped SRC-2.' }));
    add('mix2', 'Mod mixer', 'SRC-2', [0x0a, 2], source(89));
    add('mixscale', 'Mod mixer', 'SRC-2 scale', [0x0a, 4], { offset: 89, shift: 4, bits: 4, options: list(SCALES) });
    add('mixshape', 'Mod mixer', 'Shape', [0x0a, 5], { offset: 88, shift: 4, bits: 4, options: list([...SHAPES, 'QUANT-32', 'QUANT-16', 'QUANT-08', 'QUANT-04', 'QUANT-02', 'SMOOTHER']) });

    for (let e = 0; e < 3; e++) {
      const g = `ENV${e + 1} voice`, b = 14 * e, q = `e${e + 1}`, page = 0x1b + 3 * e;
      LEVELS.forEach(([label, x, slot]) => add(`${q}l${slot}`, g, `${label} level`, [page + 1, slot], { offset: b + x, ...PCT }));
      TIMES.forEach(([label, x, slot], i) => {
        const starred = i === 0 || i === 4;
        add(`${q}t${i}`, g, `${label} time`, [page, slot, ...(starred ? [0] : [])], { offset: b + x, bits: 7, ...TIME });
        if (starred) add(`${q}s${i}`, g, '', [page, slot, 1], { offset: b + x, shift: 7, bits: 1, ...star(`${label} time`, i ? 'RELS' : 'ATCK') });
      });
      add(`${q}mode`, g, 'Mode', [page + 2, 0], { offset: b + 13, shift: 4, bits: 4, options: list(['NORMAL', 'FINISH', 'REPEAT']) });
      add(`${q}curve`, g, 'Vel-curve', [page + 2, 2], { offset: b + 13, bits: 4, options: list(SHAPES) });
      add(`${q}lev`, g, 'Vel-lev', [page + 1, 5], { offset: b + 10, ...PCT, help: 'How much key velocity sets the levels.' });
      add(`${q}trk`, g, 'KBDTRK', [page + 2, 3], { offset: b + 12, ...SPCT });
      add(`${q}att`, g, 'Vel-atck', [page + 2, 4], { offset: b + 11, ...PCT, help: 'How much key velocity shortens the attack.' });
      add(`${q}rel`, g, 'Vel-rels', [page + 2, 5], { offset: b, ...SPCT });
    }
  }

  const own = (key, label, spec) => P.push({ key, section: 'program', group: 'Program', label, ...spec });
  own('type', 'Type', { offset: 568, at: [7, 1], options: list(TYPES) });
  own('option', 'Option', { offset: OPTION, bits: 4, options: list(OPTIONS), get: optionOf, set: setOption, help: 'A table, list or map takes the place of voices 5 and 6: their settings are lost.' });
  own('pressure', 'Pressure', { offset: OPTION, shift: 4, bits: 4, at: [7, 3], options: list(['OFF', 'KEY', 'CHAN']) });
  own('patch', 'Patch select', { offset: 569, shift: 7, bits: 1, at: [7, 4], options: list(['LIVE', 'HELD']) });
  own('restrike', 'Restrike', { offset: 569, bits: 7, at: [7, 5], ...TIME });
  [['attack', 'ATCK', 572, 0, 'attack times'], ['bright', 'BRIGHT', 573, 1, 'filter cutoffs'], ['rate', 'RATE', 574, 2, 'LFO rates'], ['release', 'RELS', 571, 3, 'release times']].forEach(([key, label, offset, slot, what]) => own(key, label, { offset, at: [8, slot], ...plusMinus(63, -64), help: `Added to all ${what} with a star.` }));
  own('timbre', 'TIMBRE', { offset: 570, at: [8, 4], min: 0, max: 127, help: 'What the modulation source TIMBR starts at.' });
  own('xctrl', 'XCTRL', { offset: 575, at: [8, 5], min: 0, max: 127, help: 'What the modulation source XCTRL starts at.' });
  P.push(...effectParams(EFFECT, 'program', true));

  // the tables: the whole program goes, as the unit's own messages for them need its cursor on the right key or step
  const table = (kind, key, kitKey, at, section, group, label, spec) => P.push({ key, section, group, label, offset: TABLE_AT + at, ...(kitKey === null ? {} : { kitKey }), ...hide((d) => optionOf(d) === kind), ...spec });
  for (let i = 0; i < PITCH_KEYS[1]; i++) {
    const n = PITCH_KEYS[0] + i, group = `Keys ${Math.floor(n / 12) - 1}`;
    table(PITCH_TABLE, `pt${n}`, null, 2 * i, 'pitch', group, `${keyName(n)} plays`, { options: KEYS });
    table(PITCH_TABLE, `pc${n}`, null, 2 * i + 1, 'pitch', group, `${keyName(n)} cents`, shown(pct, 0, 127));
  }
  for (let s = 0; s < STEPS; s++) {
    const at = STEP * s, group = `Step ${s + 1}`, k = `s${s + 1}`, b = TABLE_AT + at;
    const add = (key, label, off, spec) => table(LIST, k + key, null, at + off, 'list', group, label, spec);
    const word = (off) => ({ min: 0, max: 8333, get: (d) => Math.min(8333, (d[b + off] << 8) | d[b + off + 1]), set: (d, v) => d.set([v >> 8, v & 255], b + off), format: (v) => String(v * 12), parse: (t) => Math.round(parseFloat(t) / 12) }); // shown in steps of 12; much more stops the unit (SYSTEM ERROR 16)
    add('class', 'Wave class', 1, { options: list(CLASS_NAMES.slice(0, WAVE_LIST)), set: (d, c) => { if (d[b + 1] !== c) { d[b + 1] = c; d[b] = 0; } } });
    add('wave', 'Wave', 0, { options: list(wavesOf(0)), dynamic: (d) => ({ hidden: optionOf(d) !== LIST, options: list(wavesOf(d[b + 1])) }) });
    add('start', 'Start', 2, PCT);
    add('trk', 'Pitch KBD-TRK', 2, { shift: 7, bits: 1, options: OFF_ON });
    add('dur', 'Duration', 6, word(6));
    add('vol', 'Vol', 3, { ...plusMinus(14, -50), unit: 'dB' });
    add('xfade', 'Xfade time', 8, word(8));
    add('depth', 'Depth', 10, { bits: 7, min: 0, max: 6, unit: 'dB' });
    add('dir', 'Direction', 10, { shift: 7, bits: 1, options: [[0, 'FORWARD'], [1, 'REVERSE']] });
    add('xpos', 'Transpose', 4, plusMinus(36));
    add('tune', 'Detune', 5, plusMinus(99));
  }
  for (let i = 0; i < MAP_KEYS[1]; i++) {
    const n = MAP_KEYS[0] + i, at = 3 * i, b = TABLE_AT + at, name = keyName(n), group = `Drum ${name}`;
    const add = (key, label, off, spec) => table(MAP, `d${key}${n}`, n, at + off, 'map', group, `${name} ${label}`, spec);
    add('w', 'wave', 0, { shift: 1, bits: 7, options: list(MAP_WAVES), help: 'Not used while the voice is a PATCH: that voice has its own wave.' });
    add('v', 'voice', 1, { options: list(MAP_VOICES), get: (d) => ((d[b] & 1) << 4) | (d[b + 1] >> 4), set: (d, v) => { d[b] = (d[b] & 0xfe) | (v >> 4); d[b + 1] = (d[b + 1] & 15) | ((v & 15) << 4); }, help: 'PATCH: the program\'s voices of that patch select play the wave. The others: the unit\'s own drum voices and their bus.' });
    add('l', 'volume', 1, { bits: 4, min: 0, max: 15, format: sign });
    add('p', 'pitch', 2, { min: -16, max: 15, format: sign, get: (d) => s8(d[b + 2]) >> 3, set: (d, v) => { d[b + 2] = (d[b + 2] & 7) | ((v & 31) << 3); } });
    add('a', 'pan', 2, { bits: 3, options: list(['*VOICE*', 'L------', '-L-----', '--L----', '---C---', '----R--', '-----R-', '------R']) });
  }
  return P;
}

const nameAt = (d, o) => String.fromCharCode(...d.subarray(o, o + 11)).replace(/[^\x20-\x7e]/g, ' ').trim();
function setNameAt(d, o, text) {
  const s = String(text ?? '').toUpperCase().replace(/[^\x20-\x5f]/g, ' ').slice(0, 11).padEnd(11);
  for (let i = 0; i < 11; i++) d[o + i] = s.charCodeAt(i);
  return d;
}
export const programName = (d) => nameAt(d, NAME), setProgramName = (d, t) => setNameAt(d, NAME, t);
export const presetName = (d) => nameAt(d, PRESET_NAME), setPresetName = (d, t) => setNameAt(d, PRESET_NAME, t);

// ------------------------------------------------------------------ presets and tracks
export const STATUS = ['SEND/RECV', 'SEND/----', '----/RECV', 'MIDI-OFF', 'VOICE-OFF', 'LOCAL-OFF', 'MIDI-LOOP', '*-TEMPO-*'];
export const PATCH = ['LIVE', '-OO-', '-O*-', '-*O-', '-**-', 'HELD'];
/** A place as the unit's buttons: the bank, one of ten digits and one of its six soft buttons. */
export const place = (n) => `${Math.floor(n / 6)}-${n % 6}`;
export const NONE = BANKS.length * PLACES, SAMPLED = NONE + 1;
/** The programs of a track or preset: 60 of each bank, U0 and U1 the unit's memory, R2 to R4 its ROM. */
export const programOptions = {
  values: [...Array.from({ length: NONE }, (_, i) => i), NONE],
  label: (v) => (v === NONE ? '-UNDEFINED-' : v === SAMPLED ? 'Sampled sound' : `${BANKS[Math.floor(v / PLACES)]} ${place(v % PLACES)}${v < USER_BANKS * PLACES ? '' : ` ${ROM_PROGRAMS[Math.floor(v / PLACES) - USER_BANKS][v % PLACES]}`}`),
  slot: (v) => (v < USER_BANKS * PLACES ? [Math.floor(v / PLACES), v % PLACES] : null),
};
const LAYER = [[0, 'OFF'], [1, 'LAYERED'], [2, 'SELECTED']];
/** The list of the tracks the keyboard plays: the selected one, then those layered with it; 0 ends it. */
export function layerIO(at, count, me) {
  const read = (d) => { const l = []; for (let i = 0; i < count; i++) if (d[at + i]) l.push(d[at + i]); return l; };
  return {
    alone: (d) => read(d).every((x) => x === me) && read(d).length > 0,
    offset: at,
    get: (d) => { const i = read(d).indexOf(me); return i < 0 ? 0 : i ? 1 : 2; },
    set: (d, v) => {
      const l = read(d), rest = l.filter((x) => x !== me);
      const next = v === 2 ? [me, ...rest] : v === 0 ? rest : l.includes(me) && l[0] !== me ? l : [...rest, me];
      if (!next.length) next.push(me); // one is always selected
      for (let i = 0; i < count; i++) d[at + i] = next[i] ?? 0;
    },
  };
}

/** A track's parameters, over get / set of its fields: a preset packs in bits what the tracks hold in bytes. */
function trackParams(P, t, section, io, layer) {
  const group = `Track ${t + 1}`, k = `t${t + 1}`;
  const add = (key, label, name, spec) => P.push({ key: k + key, section, group, label, ...(name ? io(t, name) : {}), ...spec });
  const p = programList({ object: 'program', ...programOptions });
  const moved = (help) => ({ min: -64, max: 63, format: sign, help });
  add('program', 'Program', 'program', { options: p.options, dynamic: (d, ctx) => { const x = p.dynamic?.(d, ctx) ?? {}; return io(t, 'program').get(d) === SAMPLED ? { ...x, options: [...(x.options ?? p.options), [SAMPLED, programOptions.label(SAMPLED)]] } : x; } });
  add('layer', 'Keyboard', null, { ...layer, options: LAYER, dynamic: (d) => ({ options: layer.alone(d) ? LAYER.slice(2) : LAYER }), help: 'SELECTED: played from the keyboard. LAYERED: plays along with it.' });
  add('volume', 'Mix', 'mix', { min: 0, max: 127 });
  add('pan', 'Pan', 'pan', { min: -64, max: 63, format: sign });
  add('mono', 'Pan mode', 'mono', { options: list(['STEREO', '-MONO-']) });
  add('bus', 'Effect bus', 'bus', { options: list(['VOICE', 'FX1', 'FX2', 'DRY', 'AUX', '*BYP*']), help: 'VOICE: each voice goes to its own bus.' });
  add('mods', 'Effect control', 'mods', { options: list(['NO-CNTRL', 'CNTRL-FX']), help: 'CNTRL-FX: this track\'s controllers move the effect.' });
  add('low', 'Key zone low', 'low', { options: KEYS });
  add('high', 'Key zone high', 'high', { options: KEYS });
  add('vlow', 'Velocity low', 'vlow', { min: 0, max: 127 });
  add('vhigh', 'Velocity high', 'vhigh', { min: 0, max: 127 });
  add('vels', 'Velocity shift', 'vels', { options: Array.from({ length: 16 }, (_, i) => [i, sign((i - 8) * 2)]) });
  add('attack', 'ATCK', 'attack', moved('Added to the program\'s attack times.'));
  add('release', 'RELS', 'release', moved('Added to the program\'s release times.'));
  add('bright', 'BRIT', 'bright', moved('Added to the program\'s filter cutoffs.'));
  add('timbre', 'TIMB', 'timbre', { min: 0, max: 127 });
  add('xctrl', 'XCTL', 'xctrl', { min: 0, max: 127 });
  add('transpose', 'Transpose', 'transpose', { min: -127, max: 127, format: sign });
  add('detune', 'Detune', 'detune', shown(spct, -127, 127));
  add('rate', 'LFO rate', 'rate', moved('Added to the program\'s LFO rates.'));
  for (const [key, label] of [['sust', 'Sustain'], ['sost', 'Sostenuto'], ['pbnd', 'Pitch bend'], ['modw', 'Mod wheel'], ['aoff', 'All notes off'], ['rset', 'Reset controllers']]) add(key, label, key, { options: OFF_ON });
  add('patch', 'Patch select', 'psel', { options: list(PATCH) });
  add('pressure', 'Pressure', 'pres', { options: list(['OFF', 'KEY', 'CHAN']) });
  add('pedal', 'Pedal', 'pedl', { options: list(['OFF', 'VOL+', 'VOL-']) });
  add('status', 'Status', 'stat', { options: list(STATUS) });
  add('channel', 'MIDI channel', 'chan', { options: CHANNELS });
  add('midiprog', 'MIDI program', 'midiprog', { options: Array.from({ length: 128 }, (_, i) => [i, String(i)]) });
  add('midibank', 'MIDI bank', 'midibank', { min: 0, max: 127 });
  add('banksel', 'MIDI bank select', 'banksel', { options: list(['LSB', 'MSB']) });
}
const bitsIO = (offset, shift, bits, { signed = false, bias = 0, flip = false } = {}) => {
  const m = (1 << bits) - 1;
  return { offset, get: (d) => { const v = (d[offset] >> shift) & m; return signed ? (bits === 8 ? s8(v) : v) : flip ? m - v : v - bias; }, set: (d, v) => { const raw = (flip ? m - v : v + bias) & m; d[offset] = (d[offset] & ~(m << shift)) | (raw << shift); } };
};

// ---- the 12 tracks: bytes
const FLAG = { mods: 0, aoff: 1, rset: 2, modw: 4, pbnd: 5, sost: 6, sust: 7 };
const BYTE = { timbre: 4, xctrl: 6, mix: 18, bus: 22, psel: 23, midibank: 26, midiprog: 27, chan: 28, pres: 29, stat: 30, low: 32, high: 34, vlow: 35, vhigh: 36, vels: 37, pedl: 39 };
const SIGNED = { attack: 8, release: 10, bright: 12, rate: 14, pan: 20, transpose: 33, detune: 38 };
const STATUS_FLAGS = [0x7f, 0x1f, 0x7a, 0x1a, 0x55, 0x77, 0x75, 0]; // what the unit keeps behind each status
const byteField = (t, name) => {
  const o = TRACK * t;
  if (name === 'program') return { offset: o, get: (d) => (d[o] < BANKS.length && d[o + 1] < PLACES ? d[o] * PLACES + d[o + 1] : NONE), set: (d, v) => d.set(v >= NONE ? [0, 255] : [Math.floor(v / PLACES), v % PLACES], o) };
  if (name in FLAG) return bitsIO(o + 24, FLAG[name], 1);
  if (name === 'mono') return bitsIO(o + 25, 0, 1);
  if (name === 'banksel') return bitsIO(o + 25, 1, 1);
  if (name === 'stat') return { offset: o + BYTE.stat, get: (d) => d[o + BYTE.stat], set: (d, v) => { d[o + BYTE.stat] = v; d[o + BYTE.stat + 1] = STATUS_FLAGS[v] ?? 0; } };
  return name in SIGNED ? bitsIO(o + SIGNED[name], 0, 8, { signed: true }) : bitsIO(o + BYTE[name], 0, 8);
};
export function tracksParams() {
  const P = [];
  for (let t = 0; t < TRACKS; t++) trackParams(P, t, `track${t + 1}`, byteField, layerIO(LAYERS, TRACKS, t + 1));
  P.push(...effectParams(TRACKS_EFFECT, 'effect', false));
  return P;
}

// ---- a track as a preset or the header of a sequence packs it: 21 bytes
const PACKED = { mix: [2, 0, 7], mods: [2, 7, 1], xctrl: [3, 0, 7], aoff: [3, 7, 1], low: [4, 0, 7], rset: [4, 7, 1], high: [5, 0, 7], sust: [5, 7, 1], vlow: [6, 0, 7], modw: [6, 7, 1], vhigh: [7, 0, 7], pbnd: [7, 7, 1],
  midiprog: [8, 0, 7], midibank: [9, 0, 7], banksel: [9, 7, 1], pan: [10, 0, 7, 64], mono: [10, 7, 1], attack: [11, 0, 7, 64], release: [12, 0, 7, 64], bright: [13, 0, 7, 64], timbre: [14, 0, 7], rate: [15, 0, 7, 64],
  chan: [16, 0, 4], vels: [16, 4, 4], stat: [17, 0, 4], bus: [17, 4, 4], psel: [18, 0, 4], pres: [18, 4, 2], pedl: [18, 6, 2], sost: [19, 7, 1] };
export const packedField = (base) => (t, name) => {
  const o = base + PRESET_TRACK * t;
  if (name === 'program') return {
    offset: o + 20,
    get: (d) => { if (!(d[o + 15] & 0x80)) return SAMPLED; const hi = d[o + 19] & 7; return d[o + 20] < PLACES ? (hi < BANKS.length ? hi : hi - 3) * PLACES + d[o + 20] : NONE; }, // 5 to 7 are the ROM banks again
    set: (d, v) => { if (v === SAMPLED) return; d[o + 15] |= 0x80; d[o + 19] = (d[o + 19] & 0x80) | (v >= NONE ? 0 : Math.floor(v / PLACES)); d[o + 20] = v >= NONE ? 255 : v % PLACES; },
  };
  if (name === 'detune' || name === 'transpose') return bitsIO(o + (name === 'detune' ? 0 : 1), 0, 8, { signed: true });
  const [byte, shift, bits, bias = 0] = PACKED[name];
  return bitsIO(o + byte, shift, bits, { bias });
};
/** Bits that stop the unit when they are set (SYSTEM ERROR 22): the program's bank beyond 7. */
export function safePreset(d, base = 0) { for (let t = 0; t < 3; t++) d[base + PRESET_TRACK * t + 19] &= 0x87; return d; }
export const FIRST_PRESET_TRACK = 13; // the number its tracks have in the list of what the keyboard plays
export function presetParams() {
  const P = [];
  for (let t = 0; t < 3; t++) trackParams(P, t, `track${t + 1}`, packedField(0), layerIO(PRESET_LAYERS, 3, FIRST_PRESET_TRACK + t));
  P.push(...effectParams(PRESET_EFFECT, 'effect', false));
  return P;
}

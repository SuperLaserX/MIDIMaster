// What every byte of an Ensoniq SQ-1 family program (204 bytes) and preset (168 bytes) means, and how the units show it:
// read from their own display routines (docs/devices/ensoniq-sq1.md), checked value by value through them
// (tools/ensoniq/sq1/check_editor.mjs).
//
// A program is one of two kinds, told apart by byte 203: with one of its bits 5-7 set, a standard sound of three voices
// (59 bytes each at 0, 59, 118); with none, a drum sound of 17 zones (10 bytes each from 0). 177-190 its name, 191-192
// glide and restrike, 193-202 its effect, whose number is in byte 203.
import { programList } from '../generic/program-list.js';
import { WAVES, CLASS_START, EXPANSION, ROM_NAMES } from './ensoniq-sq-fw.js';

export const PROGRAM_SIZE = 204, INTERNAL = 80, ROM = 100, VOICE = 59, ZONES = 17, ZONE = 10;
const ALGORITHM = 203, EFFECT = 193, HEADER_EFFECT = 0x98;
export const isDrum = (d) => !(d[ALGORITHM] & 0xe0);
export const s8 = (v) => (v << 24) >> 24;
export const list = (names) => names.map((n, i) => [i, n]);
export const OFF_ON = [[0, 'OFF'], [1, 'ON']];

// ------------------------------------------------------------------ how the units show a value
/** 0-127 shown as 0-99 (15 and 79 round up, as on the units). */
export const pct = (v) => ((v * 100 + 32) >> 7) + (v % 64 === 15 ? 1 : 0);
export const sign = (v) => (v > 0 ? `+${v}` : String(v));
const spct = (v) => sign(v < 0 ? -pct(Math.min(127, -v)) : pct(v));
const nib = (v) => [0, 6, 13, 19, 26, 33, 40, 46, 53, 59, 66, 72, 79, 86, 93, 99][v];
export const near = (show, min, max) => (t) => {
  const want = Number(String(t).replace(/[^-\d.]/g, ''));
  let best = min;
  for (let v = min; v <= max; v++) if (Math.abs(parseInt(show(v), 10) - want) < Math.abs(parseInt(show(best), 10) - want)) best = v;
  return best;
};
const shown = (show, min, max) => ({ min, max, format: (v) => String(show(v)), parse: near((v) => String(show(v)), min, max) });
export const PCT = { bits: 7, ...shown(pct, 0, 127) }; // 0-127 as 0-99
export const TIME = { bits: 7, min: 0, max: 99 };
export const SPCT = { signed: true, bits: 8, ...shown(spct, -127, 127) }; // -127..127 as -99..+99
export const RAW99 = { signed: true, bits: 8, min: -99, max: 99, format: sign };
export const NIB = { bits: 4, ...shown(nib, 0, 15) };
export const SNIB = { signed: true, bits: 4, ...shown((v) => sign(v * 14), -7, 7) };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key names as the units count: A0 (21) to C8 (108), middle C is C4. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const KEYS = Array.from({ length: 88 }, (_, i) => [21 + i, keyName(21 + i)]);

export const CLASSES = ['STRING WAVE', 'BRASS WAVE', 'BASS WAVE', 'BREATH WAVE', 'TUNED PERCS', 'PERCUSSION', 'DRUM WAVE', 'WAVEFORM', 'INHARMONIC', 'TRANSWAVE', 'MULTI-WAVE', '16BIT PIANO', 'EXPANSION'];
const LOOPS = [7, 8]; // WAVEFORM, INHARMONIC: no start, no direction
const TRANSWAVE = 9, MULTI = 10, PIANO = 11, BOARD = 12;
export const FIRST_BOARD_WAVE = 128;
const classOf = (w) => { if (w >= FIRST_BOARD_WAVE) return BOARD; let c = 0; while (c < PIANO && w >= CLASS_START[c + 1]) c++; return c; };
const firstOf = (c) => (c === BOARD ? FIRST_BOARD_WAVE : CLASS_START[c]);
export const waveName = (w) => (w >= FIRST_BOARD_WAVE ? EXPANSION[w - FIRST_BOARD_WAVE] : WAVES[w]) ?? `Wave ${w}`;
const WAVE_LIST = [...WAVES.map((n, i) => [i, n]), ...EXPANSION.map((n, i) => [FIRST_BOARD_WAVE + i, n])];
const BY_CLASS = CLASSES.map((_, c) => WAVE_LIST.filter(([w]) => classOf(w) === c));

export const SOURCES = {
  sq1: ['LFO', 'ENV1', 'ENV2', 'AMP', 'NOISE', 'NOISE2', 'VELOC', 'KEYBD', 'TIMBRE', 'PEDAL', 'PITCH', 'XCTRL', 'WHEEL', 'PRESSR', 'MAX ON', '<OFF>'],
  sq2: ['LFO', 'ENV1', 'ENV2', 'AMP', 'NOISE', 'NOISE2', 'VELOC', 'KEYBD', 'TIMBRE', 'PEDAL', 'PITCH', 'WHEEL', 'WHL+PR', 'PRESSR', 'MAX ON', 'XCTRL'],
};
SOURCES.ks32 = SOURCES.sq2.map((s) => (s === 'NOISE' ? 'NOISE1' : s));
const FX_COMMON = ['CONCERT REVERB', 'HALL REVERB', 'ROOM REVERB', 'WARM CHAMBER', '8-VOICE CHORUS'];
export const EFFECTS = {
  sq1: [...FX_COMMON, 'CHORUS & REVERB', 'FLANGER+REVERB 1', 'FLANGER+REVERB 2', 'PHASE SHIFTER', 'PHASER+REVERB', 'ROTORY SPKR+VERB', 'DIST+CHORUS+VERB', 'CMPRSS+DIST+VERB'],
  ks32: [...FX_COMMON, 'CHORUS + REVERB', 'FLANGER+REVERB 1', 'FLANGER+REVERB 2', 'PHASE SHIFTER', 'PHASER + REVERB', 'ROTARY SPKR+REVB', 'DIST+CHORUS+REVB', 'CMPRSS+DIST+REVB'],
};
const FX_SOURCES = ['KEYBOARD', 'VELOCITY', 'PRESSURE', 'PITCHWHL', 'MODWHEEL', 'MODPEDAL', 'XCONTROL', 'SUS-PEDL', 'TIMBRE', 'RAMP-1', 'RAMP-2', 'RAMP-3', 'RAMP-4', 'RAMP-5', 'RAMP-6', '*OFF*'];
const DEST = {
  A: ['DECAY', 'DAMPING', 'FX1-MIX', 'FX2-MIX', 'NOTHING'],
  B: ['FX1-MIX', 'FX2-MIX', 'RATE', 'DEPTH', 'LEVEL', 'FDBACK', 'CENTER', 'NOTHING'],
  C: ['DECAY', 'DAMPING', 'FX1-MIX', 'FX2-MIX', 'RATE', 'DEPTH', 'LEVEL', 'FDBACK', 'CENTER', 'NOTHING'],
  D: ['DECAY', 'DAMPING', 'FX1-MIX', 'FX2-MIX', 'FDBACK', 'NOTHING'],
};

// ------------------------------------------------------------------ pieces
export const hide = (shows) => ({ dynamic: (d) => ({ hidden: !shows(d) }) });
/** Octave and semitone of one signed byte, as the unit's two fields. */
export function pitchPair(offset, key, group, shows, more = {}) {
  const get = (d) => s8(d[offset]), put = (d, v) => { d[offset] = v & 255; };
  return [
    { key: `${key}oct`, group, label: 'Octave', min: -4, max: 4, format: sign, offset, ...more, get: (d) => Math.trunc(get(d) / 12), set: (d, v) => put(d, v * 12 + (get(d) % 12)), ...shows },
    { key: `${key}semi`, group, label: 'Semitone', min: -11, max: 11, format: sign, offset, ...more, get: (d) => get(d) % 12, set: (d, v) => put(d, Math.trunc(get(d) / 12) * 12 + v), ...shows },
  ];
}

// The expansion board's waves: in a voice, bit 7 of these bytes marks one (and is clear in the other two)
const MARK = [0, 1, 2, 4, 5, 6], CLEAR = [3, 7];
const boardVoice = (d, o) => MARK.every((k) => d[o + k] & 0x80) && CLEAR.every((k) => !(d[o + k] & 0x80));
export const voiceWave = (d, o) => (d[o + 54] & 0x7f) + (boardVoice(d, o) ? FIRST_BOARD_WAVE : 0);
export function setVoiceWave(d, o, w) {
  d[o + 54] = (d[o + 54] & 0x80) | (w & 0x7f);
  if (w >= FIRST_BOARD_WAVE) { for (const k of MARK) d[o + k] |= 0x80; for (const k of CLEAR) d[o + k] &= 0x7f; } else if (boardVoice(d, o)) for (const k of MARK) d[o + k] &= 0x7f;
}
// ... in a drum sound a bit per zone in bytes 170-173 does, valid with 44h 58h behind them
const MASK = 170;
const marked = (d) => d[MASK + 4] === 0x44 && d[MASK + 5] === 0x58;
const maskAt = (n) => [MASK + 3 - (n >> 3), 1 << (n & 7)];
export const zoneWave = (d, n) => { const [at, bit] = maskAt(n); return (d[n * ZONE + 2] & 0x7f) + (marked(d) && d[at] & bit ? FIRST_BOARD_WAVE : 0); };
export function setZoneWave(d, n, w) {
  const [at, bit] = maskAt(n), o = n * ZONE + 2;
  d[o] = (d[o] & 0x80) | (w & 0x7f);
  if (w >= FIRST_BOARD_WAVE) {
    if (!marked(d)) { d.fill(0, MASK, MASK + 4); d[MASK + 4] = 0x44; d[MASK + 5] = 0x58; }
    d[at] |= bit;
  } else if (marked(d)) d[at] &= ~bit;
}
export const zoneUsed = (d, n) => !(d[n * ZONE + 5] === 21 && d[n * ZONE + 6] === 21);

// ------------------------------------------------------------------ effects
/** [algorithms, label, byte after the first effect byte, kind] in the order of the units' pages. */
function effectFields() {
  const all = Array.from({ length: 13 }, (_, i) => i), but = (...x) => all.filter((a) => !x.includes(a));
  const PLAIN = [0, 1, 2, 3], REV = but(4, 8);
  const hi = { shift: 4, ...NIB }, lo = NIB, inv = { shift: 7, bits: 1, options: OFF_ON };
  return [
    [all, 'FX1 mix', 8, PCT, 'How much of bus FX1 goes through the effect.'], [all, 'FX2 mix', 9, PCT, 'How much of bus FX2 goes through the effect.'],
    [REV, 'Decay Time', 0, PCT], [PLAIN, 'Diffusion', 7, PCT],
    [but(...PLAIN, 4, 8, 11), 'HF Damping', 6, hi], [[11], 'Dist Level', 6, hi],
    [PLAIN, 'Detune Rate', 2, TIME], [PLAIN, 'Detune Depth', 3, PCT],
    [PLAIN, 'HF Damping', 6, hi], [PLAIN, 'HF Bandwidth', 6, lo], [[0, 1, 2], 'Low Frequency Decay', 1, RAW99],
    [[4, 5, 11], 'Chorus Rate', 2, TIME], [[4, 5, 11], 'Chorus Depth', 3, PCT], [[4], 'Chorus Center', 7, TIME], [[5, 11], 'Chorus Center', 7, PCT],
    [[6, 7], 'Flange Rate', 2, TIME], [[6, 7], 'Flange Depth', 3, PCT], [[6, 7], 'Flange Center', 7, PCT],
    [[8, 9], 'Phaser Rate', 2, TIME], [[8, 9], 'Phaser Depth', 3, PCT], [[8, 9], 'Phaser Center', 7, PCT],
    [[4, 5, 6, 7, 8, 9, 11], 'Feedback', 1, SPCT], [[8], 'Stereo cross-Feedback', 0, SPCT],
    [[5, 11], 'Chorus Level', 6, lo], [[6, 7], 'Flange Level', 6, lo], [[8, 9], 'Phaser Level', 6, lo], [[6, 7, 8, 9], 'Input invert', 2, inv],
    [[10], 'Slow Speed', 5, { min: 0, max: 99 }], [[10], 'Fast Speed', 2, { min: 0, max: 99 }], [[10], 'Rotor Center', 7, PCT], [[10], 'Rotor Depth', 3, PCT],
    [[10], 'SpeedMode', 4, { shift: 4, bits: 4, options: list(['CONTIN', 'SWITCH', 'TOGGLE']) }], [[10], 'ModSrc', 4, { bits: 4, options: list(FX_SOURCES) }],
    [[12], 'Flange Rate', 2, TIME], [[12], 'Compression', 3, hi], [[12], 'Distortion Level In', 3, { bits: 4, min: 0, max: 15 }], [[12], 'Distortion Level Out', 6, { bits: 4, min: 0, max: 15 }],
    [[12], 'Reverb to Cmprss Feedback', 1, SPCT], [[12], 'Hipass Cutoff', 7, hi], [[12], 'Lopass Cutoff', 7, lo],
    [[0, 1, 2, 3], 'Modulate', 4, { shift: 4, bits: 4, options: list(DEST.A) }], [[4, 8], 'Modulate', 4, { shift: 4, bits: 4, options: list(DEST.B) }],
    [[5, 6, 7, 9, 11], 'Modulate', 4, { shift: 4, bits: 4, options: list(DEST.C) }], [[12], 'Modulate', 4, { shift: 4, bits: 4, options: list(DEST.D) }],
    [but(10), 'by', 4, { bits: 4, options: list(FX_SOURCES) }], [but(10), 'Amount', 5, SPCT],
  ];
}
/** The effect of a program (at 193) or a preset (at 98h): one parameter per field, shown for its algorithms only. `starts`: the
 * ten bytes an effect begins with. */
export function effectParams(names, base, section, fields = effectFields(), starts = null) {
  const at = base + ALGORITHM - EFFECT, algorithm = (d) => d[at] & 31;
  // The effects share their bytes: what another left beyond a field's range goes to the nearest value in it
  const choose = (d, a) => {
    if (starts && algorithm(d) !== a) d.set(starts[a], base); // the KT-76's panel does so too
    d[at] = (d[at] & 0xe0) | a;
    for (const [algorithms, , o, x] of fields) {
      if (!algorithms.includes(a)) continue;
      const bits = x.bits ?? 8, shift = x.shift ?? 0, mask = (1 << bits) - 1, raw = (d[base + o] >> shift) & mask, v = x.signed ? s8(raw << (8 - bits)) >> (8 - bits) : raw;
      const [lo, hi] = x.options ? [0, x.options.length - 1] : [x.min, x.max], near = Math.max(lo, Math.min(hi, v));
      if (near !== v) d[base + o] = (d[base + o] & ~(mask << shift)) | ((near & mask) << shift);
    }
  };
  return [
    { key: 'fx', section, group: 'Effect', label: 'Effect', offset: at, bits: 5, options: list(names), get: algorithm, set: choose },
    ...fields.map(([algorithms, label, o, kind, help], i) => ({ key: `fx${i}`, section, group: 'Effect', label, offset: base + o, ...kind, ...(help ? { help } : {}), fx: algorithms, ...hide((d) => algorithms.includes(algorithm(d))) })),
  ];
}

// ------------------------------------------------------------------ programs
export const ENV_STAGES = ['Initial level', 'Peak level', 'Break level', 'Sustain level', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'];
export const CURVES = list(['QUIKRISE', 'CONVEX', 'LINEAR', 'CONCAVE']);
const BUS = list(['DRY', 'FX1', 'FX2']);

export function programParams(M) {
  const P = [], sources = list(SOURCES[M.sources]);
  for (let v = 0; v < 3; v++) {
    const o = v * VOICE, k = `v${v + 1}`, bit = 0x20 << v;
    const standard = hide((d) => !isDrum(d));
    const add = (key, group, label, spec) => P.push({ key: k + key, section: `voice${v + 1}`, group: `${group} ${v + 1}`, label, ...standard, ...spec, ...(spec.offset === undefined ? {} : { offset: o + spec.offset }) });
    const source = (offset, help) => ({ offset, bits: 4, options: sources, help });
    const kind = (f) => ({ dynamic: (d) => ({ hidden: isDrum(d) || !f(classOf(voiceWave(d, o))) }) });
    add('on', 'Wave', 'Voice on', { offset: 0, get: (d) => (d[ALGORITHM] & bit ? 1 : 0), options: OFF_ON, help: 'A standard sound keeps at least one voice on.',
      set: (d, x) => { const n = x ? d[ALGORITHM] | bit : d[ALGORITHM] & ~bit; if (n & 0xe0) d[ALGORITHM] = n; } });
    P.at(-1).offset = ALGORITHM;
    add('class', 'Wave', 'Wave class', { offset: 54, options: list(CLASSES), get: (d) => classOf(voiceWave(d, o)), help: 'The 16 bit piano and the expansion waves are only in units that have them.',
      set: (d, c) => { if (classOf(voiceWave(d, o)) !== c) setVoiceWave(d, o, firstOf(c)); } });
    add('wave', 'Wave', 'Wave', { offset: 54, options: WAVE_LIST, get: (d) => voiceWave(d, o), set: (d, w) => setVoiceWave(d, o, w), dynamic: (d) => ({ hidden: isDrum(d), options: BY_CLASS[classOf(voiceWave(d, o))] }) });
    add('delay', 'Wave', 'Delay Time', { offset: 58, min: 0, max: 251, format: (x) => (x === 251 ? 'KEYUP' : String(x)), parse: (t) => (/k/i.test(t) ? 251 : parseInt(t, 10)), help: '251: KEYUP, the voice starts when the key is let go.' });
    add('dir', 'Wave', 'Direction', { offset: 54, shift: 7, bits: 1, options: [[0, 'FORWRD'], [1, 'BACKWD']], ...kind((c) => !LOOPS.includes(c) && c !== TRANSWAVE) });
    add('start', 'Wave', 'Start Index', { offset: 57, ...PCT, ...kind((c) => !LOOPS.includes(c)) });
    // the KS-32 moves the start of a sampled wave by velocity only
    add('startsrc', 'Wave', 'Start Mod', { ...source(55, 'Moves the start index.'), ...kind((c) => !LOOPS.includes(c) && c !== MULTI && (!M.startVelocity || c === TRANSWAVE)) });
    add('startamt', 'Wave', 'Start Mod amount', { offset: 56, ...SPCT, dynamic: (d) => { const c = classOf(voiceWave(d, o)); return { hidden: isDrum(d) || LOOPS.includes(c) || c === MULTI, ...(M.startVelocity && c !== TRANSWAVE ? { label: 'Start Mod VELOC' } : {}) }; } });
    add('loop', 'Wave', 'Loop Length', { offset: 56, min: 0, max: 126, ...kind((c) => c === MULTI) });

    P.push(...pitchPair(o + 30, k, `Pitch ${v + 1}`, standard, { section: `voice${v + 1}` }));
    add('fine', 'Pitch', 'Fine', { offset: 31, ...SPCT });
    add('pitchenv', 'Pitch', 'Env1', { offset: 32, ...SPCT, help: 'How far envelope 1 moves the pitch.' });
    add('pitchlfo', 'Pitch', 'LFO', { offset: 33, ...SPCT });
    add('pitchsrc', 'Pitch', 'Mod', source(34));
    add('pitchamt', 'Pitch', 'Mod amount', { offset: 35, ...RAW99 });
    add('glide', 'Pitch', 'Glide', { offset: 34, shift: 4, bits: 2, options: list(['OFF', 'RETRIGGER', 'MINI-MODE', 'LEGATO']) });
    add('track', 'Pitch', 'Keyboard Pitch Tracking', { offset: 36, shift: 7, bits: 1, options: OFF_ON });

    add('lfowave', 'LFO', 'Wave', { offset: 53, bits: 4, options: list(['TRIANGLE', 'SINE', 'SINE/TRI', 'POS/SINE', 'POS/TRI', 'SAWTOOTH', 'SQUARE']) });
    add('lfospeed', 'LFO', 'LFO Speed', { offset: 52, min: 0, max: 99 });
    add('lfolevel', 'LFO', 'Level', { offset: 51, ...PCT });
    add('lfosrc', 'LFO', 'Mod', source(50, 'Moves the LFO\'s level.'));
    add('lfodelay', 'LFO', 'Delay', { offset: 53, shift: 4, ...NIB });
    add('lforestart', 'LFO', 'Restart', { offset: 51, shift: 7, bits: 1, options: OFF_ON });
    add('noise', 'LFO', 'Noise Rate', { offset: 50, shift: 4, ...NIB, help: 'Of the noise modulation sources.' });

    add('filter', 'Filters', 'Filter 1 / 2', { offset: 34, shift: 6, bits: 2, options: list(['2LoPass / 2HiPass', '3LoPass / 1HiPass', '2LoPass / 2LoPass', '3LoPass / 1LoPass']), help: 'Poles and kind of filter 1 and filter 2.' });
    add('fc1', 'Filters', 'FC1 Cutoff', { offset: 36, bits: 7, min: 0, max: 127 });
    add('fc1env', 'Filters', 'FC1 Envelope2', { offset: 38, ...SPCT });
    add('fc1key', 'Filters', 'FC1 Keyboard', { offset: 37, ...SPCT });
    add('fc1src', 'Filters', 'FC1 Mod', source(39));
    add('fc1amt', 'Filters', 'FC1 Mod amount', { offset: 40, ...SPCT });
    add('fc2', 'Filters', 'FC2 Cutoff', { offset: 41, bits: 7, min: 0, max: 127 });
    add('fc2env', 'Filters', 'FC2 Envelope2', { offset: 43, ...SPCT });
    add('fc2key', 'Filters', 'FC2 Keyboard', { offset: 42, ...SPCT });
    add('fc2mod', 'Filters', 'FC1 Mod to FC2', { offset: 41, shift: 7, bits: 1, options: OFF_ON });

    add('vol', 'Output', 'Vol', { offset: 47, ...PCT });
    add('boost', 'Output', 'Boost', { offset: 47, shift: 7, bits: 1, options: OFF_ON });
    add('volsrc', 'Output', 'Mod', source(48));
    add('volamt', 'Output', 'Mod amount', { offset: 49, ...SPCT });
    add('pan', 'Output', 'Pan', { offset: 39, shift: 4, ...SNIB });
    add('bus', 'Output', 'Output Bus', { offset: 48, shift: 4, bits: 2, options: BUS });
    add('scale', 'Output', 'KeybdScale', { offset: 44, ...SPCT, min: -128, format: (x) => (x === -128 ? 'ZONE' : spct(x)), parse: (t) => (/z/i.test(t) ? -128 : near(spct, -127, 127)(t)), help: 'All the way down: ZONE, the voice sounds inside its key range only.' });
    add('low', 'Output', 'Key low', { offset: 45, options: KEYS });
    add('high', 'Output', 'Key high', { offset: 46, options: KEYS });
    add('window', 'Output', 'Vel Window', { offset: 55, shift: 4, bits: 4, options: [...[0, 16, 36, 52, 72, 88, 108, 124].map((x, i) => [i, `> ${String(x).padStart(3, '0')}`]), [8, '<=016'], ...[124, 108, 88, 72, 52, 36].map((x, i) => [9 + i, `<=${String(x).padStart(3, '0')}`]), [15, '<=016 (15)']], help: 'The key velocities this voice sounds for.' });
    add('priority', 'Output', 'Priority', { offset: 48, shift: 6, bits: 2, options: list(['LOW', 'MEDIUM', 'HIGH']) });

    ['ENV1', 'ENV2', 'AMP'].forEach((name, e) => {
      const g = `${name} voice`, at = 10 * e, q = `e${e + 1}`;
      ENV_STAGES.forEach((label, s) => add(`${q}${s < 4 ? 'l' : 't'}${(s % 4) + 1}`, g, label, s < 4 ? { offset: at + 2 * s, ...PCT } : { offset: at + 2 * (s - 4) + 1, ...TIME }));
      add(`${q}trk`, g, 'KeyboardTrk', { offset: at + 8, ...SNIB });
      add(`${q}lev`, g, 'LevV', { offset: at + 9, shift: 4, ...NIB, help: 'How much key velocity sets the levels.' });
      add(`${q}curve`, g, 'VelCurv', { offset: at + 8, shift: 4, bits: 2, options: CURVES });
      add(`${q}att`, g, 'AtckV', { offset: at + 9, ...NIB, help: 'How much key velocity shortens the attack.' });
      add(`${q}mode`, g, 'Mode', { offset: at + 8, shift: 6, bits: 2, options: list(['NORMAL', 'FINISH', 'REPEAT']) });
    });
  }

  for (let z = 0; z < ZONES; z++) {
    const o = z * ZONE, k = `z${z + 1}`, section = `drums${z < 6 ? 1 : z < 12 ? 2 : 3}`, group = `Drum ${z + 1}`;
    const drum = hide(isDrum);
    const add = (key, label, spec) => P.push({ key: k + key, section, group, label, ...drum, ...spec, offset: o + spec.offset });
    add('class', 'Wave class', { offset: 2, options: list(CLASSES).filter(([c]) => c !== TRANSWAVE && c !== MULTI), get: (d) => classOf(zoneWave(d, z)), set: (d, c) => { if (classOf(zoneWave(d, z)) !== c) setZoneWave(d, z, firstOf(c)); } });
    add('wave', 'Wave', { offset: 2, options: WAVE_LIST, get: (d) => zoneWave(d, z), set: (d, w) => setZoneWave(d, z, w), dynamic: (d) => ({ hidden: !isDrum(d), options: BY_CLASS[classOf(zoneWave(d, z))] }) });
    add('low', 'Key low', { offset: 5, options: KEYS });
    add('high', 'Key high', { offset: 6, options: KEYS });
    P.push(...pitchPair(o + 3, k, group, drum, { section }));
    add('fine', 'Fine', { offset: 4, ...NIB });
    add('track', 'Keyboard Pitch Tracking', { offset: 1, shift: 7, bits: 1, options: OFF_ON });
    add('dir', 'Direction', { offset: 2, shift: 7, bits: 1, options: [[0, 'FORWRD'], [1, 'BACKWD']] });
    add('gate', 'Gate Time', { offset: 0, ...TIME });
    add('mode', 'Mode', { offset: 0, shift: 7, bits: 1, options: list(['NORMAL', 'FINISH']) });
    add('release', 'Release Time', { offset: 1, ...TIME });
    add('fc', 'Fc Cutoff', { offset: 7, shift: 4, bits: 4, ...shown((v) => Math.round((v * 127) / 15), 0, 15) });
    add('fcvel', 'Fc LevV', { offset: 7, ...NIB, help: 'How much key velocity opens the filter.' });
    add('vol', 'Vol', { offset: 8, ...PCT });
    add('boost', 'Boost', { offset: 8, shift: 7, bits: 1, options: OFF_ON });
    add('volvel', 'LevV', { offset: 4, shift: 4, ...NIB, help: 'How much key velocity sets the volume.' });
    add('curve', 'VelCurv', { offset: 9, shift: 6, bits: 2, options: CURVES });
    add('pan', 'Pan', { offset: 9, ...SNIB });
    add('bus', 'Output Bus', { offset: 9, shift: 4, bits: 2, options: BUS });
  }
  P.push(
    { key: 'glidetime', section: 'program', group: 'Program', label: 'Glide Time', offset: 191, min: 0, max: 99, ...hide((d) => !isDrum(d)) },
    { key: 'restrike', section: 'program', group: 'Program', label: 'Voice Restrike Decay Time', offset: 192, min: 0, max: 99 },
    ...effectParams(EFFECTS[M.effects], EFFECT, 'program'),
  );
  return P;
}

const unpack = (d) => { let bits = ''; for (let i = 0; i < 14; i++) bits += d[177 + i].toString(2).padStart(8, '0'); return bits.match(/.{7}/g).map((x) => String.fromCharCode(parseInt(x, 2))).join(''); };
export const programName = (d) => unpack(d).replace(/[^\x20-\x7e]/g, ' ').trim();
/** 16 characters of 7 bits; the units centre a name, so this does too. */
export function setProgramName(d, text) {
  const s = String(text ?? '').replace(/[^\x20-\x7e]/g, ' ').trim().slice(0, 16);
  const full = s.padStart(s.length + Math.floor((16 - s.length) / 2)).padEnd(16);
  const bits = full.split('').map((c) => c.charCodeAt(0).toString(2).padStart(7, '0')).join('');
  for (let i = 0; i < 14; i++) d[177 + i] = parseInt(bits.slice(8 * i, 8 * i + 8), 2);
  return d;
}

// ------------------------------------------------------------------ presets (and what heads a sequence)
export const HEADER = 168, TRACKS = 8, TRACK = 14, FIRST_TRACK = 0x20;
/** The ROM sounds' names; where the first units (software 1.0x) hold another sound, that too. */
export const romNames = (M) => ROM_NAMES[M.rom].map((n, i) => (M.rom === 'sq1' && ROM_NAMES.first[i] !== n ? `${n} (1.0x: ${ROM_NAMES.first[i]})` : n));
export const STATUS = ['BOTH', 'LOCAL', 'MIDI', '*EXT*'];
const NONE = 4;
export const trackSound = (h, t) => { const o = FIRST_TRACK + TRACK * t; return h[o] === 255 && h[o + 1] === 255 ? null : { bank: h[o] >> 6, number: h[o + 1] }; };

/** How a track's values are kept and shown; the KT-76 has its own (ensoniq-kt76-params.js). */
const TRACK_KINDS = {
  volume: PCT, timbre: PCT, keys: KEYS, internal: INTERNAL, outputs: ['DRY', 'FX1', 'FX2', 'VOICE', 'CONTROL'],
  pan: { ...SPCT, min: -128, format: (x) => (x === -128 ? 'SOUND' : spct(x)), parse: (x) => (/s/i.test(x) ? -128 : near(spct, -127, 127)(x)), help: 'All the way down: SOUND, the sound\'s own panning.' },
  sustain: () => ({ offset: 9, shift: 7, bits: 1, options: OFF_ON }),
  program: () => ({ offset: 9, bits: 7, options: Array.from({ length: 128 }, (_, i) => [i, String(i + 1)]) }),
};
/** Where a bank (0 INT, 1 ROM) of a program number is among the editor's slots. */
const soundSlot = (bank) => (v) => (bank === 0 ? (v < INTERNAL ? [0, v] : null) : bank === 1 ? [1, v] : null);
export function presetParams(M, K = TRACK_KINDS, effects = effectParams(EFFECTS[M.effects], HEADER_EFFECT, 'effect'), names1 = romNames(M)) {
  // a rack has no sequencer: nothing there shows or takes the tempo
  const P = M.rack ? [] : [{ key: 'tempo', section: 'preset', group: 'Preset', label: 'Tempo', offset: 0x1e, min: 25, max: 250 }];
  const rom = new Map(names1.flatMap((n, i) => [[`1:${i}`, n], ...(K.internal > INTERNAL && i >= INTERNAL ? [[`0:${i}`, n]] : [])]));
  for (let t = 0; t < TRACKS; t++) {
    const o = FIRST_TRACK + TRACK * t, section = `track${t + 1}`, group = `Track ${t + 1}`;
    const add = (key, label, spec) => P.push({ key: `t${t + 1}${key}`, section, group, label, ...spec, offset: spec.offset > 13 ? spec.offset : o + spec.offset });
    const used = (d) => trackSound(d, t) !== null;
    const bankNow = (d) => trackSound(d, t)?.bank ?? 0;
    const numbers = [K.internal, ROM, ROM, ROM].map((count, bank) => ({ count, slot: bank ? soundSlot(bank) : (v) => [0, v] }));
    add('on', 'Track on', { offset: 2 + t, shift: 7, bits: 1, options: OFF_ON });
    P.at(-1).offset = 2 + t;
    add('bank', 'Sound bank', { offset: 0, options: [[0, 'INT'], [1, 'ROM'], [2, 'CARD A'], [3, 'CARD B'], [NONE, 'Not used']], get: (d) => trackSound(d, t)?.bank ?? NONE,
      set: (d, v) => {
        if (v === NONE) { d[o] = d[o + 1] = 255; return; }
        if (!used(d)) d[o] = d[o + 1] = 0;
        d[o] = (d[o] & 0x3f) | (v << 6);
        if (v === 0 && d[o + 1] >= K.internal) d[o + 1] = 0;
      } });
    const names = (ctx) => { const m = new Map(rom); for (const [k, v] of ctx?.names?.program ?? []) if (v) m.set(k, v); return m; };
    const base = programList({ object: 'program', count: ROM });
    add('sound', 'Sound', { offset: 1, options: base.options, get: (d) => trackSound(d, t)?.number ?? 0, set: (d, v) => { if (used(d)) d[o + 1] = v; },
      dynamic: (d, ctx) => ({ hidden: !used(d), options: programList({ object: 'program', ...numbers[bankNow(d)], names: names(ctx) }).options }) });
    if (M.rack) add('msb', 'MIDI bank', { offset: 0, min: 0, max: 63, input: 'number', get: (d) => (used(d) ? d[o] & 0x3f : 0), set: (d, v) => { if (used(d)) d[o] = (d[o] & 0xc0) | v; }, ...hide(used) });
    add('volume', 'Volume', { offset: 2, ...K.volume });
    add('pan', 'Pan', { offset: 3, ...K.pan });
    add('timbre', 'Timbre', { offset: 4, ...K.timbre });
    add('release', 'Release', { offset: 5, signed: true, bits: 8, min: -64, max: 63, format: sign, help: 'Added to the sound\'s release times.' });
    P.push(...pitchPair(o + 11, `t${t + 1}`, group, {}, { section }));
    add('low', 'Key low', { offset: 10, options: K.keys });
    add('high', 'Key high', { offset: 12, options: K.keys });
    add('output', 'Output', { offset: 7, options: list(K.outputs), help: 'VOICE: each voice goes to its own bus. CONTROL (CONTRL-FX): the track that plays the effect\'s controllers.' });
    add('channel', 'MIDI channel', { offset: 8, bits: 4, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]) });
    add('status', 'Status', { offset: 8, shift: 4, bits: 2, options: list(STATUS), help: 'LOCAL: the unit\'s own voices; MIDI: MIDI out; BOTH' });
    add('pressure', 'Pressure', { offset: 8, shift: 6, bits: 2, options: list(['NONE', 'KEY', 'CHANNEL']) });
    add('sustain', 'Sustain pedal', K.sustain(o));
    add('midiprog', 'MIDI program', K.program(o));
  }
  P.push(...effects);
  return P;
}

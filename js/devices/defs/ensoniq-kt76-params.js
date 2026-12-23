// What every byte of an Ensoniq KT-76 program (204 bytes) and preset (168 bytes) means, and how the unit shows it: read from its
// own display routines (docs/devices/ensoniq-kt76.md), checked value by value through them (tools/ensoniq/kt76/check_editor.mjs).
//
// The frame is the SQ-1's (ensoniq-sq-params.js): a standard sound of three voices (59 bytes each at 0, 59, 118) or a drum sound of
// 17 zones (10 bytes each from 0), told apart by byte 203; 177-190 the name, 193-202 the effect, its number in byte 203. The bytes of
// a voice, a zone and the effects are the KT's own. This module is the KT's model object's `P` in ensoniq-sq.js.
import * as SQ from './ensoniq-sq-params.js';
import { WAVES, DRUM_WAVES, EFFECT_NAMES, EFFECT_STARTS, ROM_NAMES } from './ensoniq-kt76-fw.js';

export { PROGRAM_SIZE, INTERNAL, ROM, VOICE, ZONES, ZONE, isDrum, programName, setProgramName, keyName, trackSound, TRACKS, TRACK, FIRST_TRACK, HEADER, STATUS } from './ensoniq-sq-params.js';
const { VOICE, ZONES, ZONE, isDrum, list, sign, hide, pitchPair, OFF_ON, PCT, TIME, SPCT, RAW99, NIB, SNIB, CURVES, keyName } = SQ;

export const ENVELOPES = ['ENV1', 'ENV2', 'ENV3'];
export const SOURCES = { kt76: ['LFO', 'NOISE1', 'NOISE2', 'ENV1', 'ENV2', 'ENV3', 'WHL+PR', 'WHEEL', 'PITCH', 'PEDAL', 'TIMBRE', 'XCTRL', 'PRESSR', 'KEYBD', 'VELOC', '<OFF>'] };
export const EFFECTS = { kt76: EFFECT_NAMES };
export const romNames = () => ROM_NAMES;
/** Internal numbers 80-99 are the ROM's drums. */
export const INTERNAL_ROM = 100;
export const LOW_KEY = 15, HIGH_KEY = 113;
const KEYS = Array.from({ length: HIGH_KEY - LOW_KEY + 1 }, (_, i) => [LOW_KEY + i, keyName(LOW_KEY + i)]);
const FINDER = ['ACPIANOS', 'ELPIANOS', 'ORGANS', 'ALTKEYS', 'SYNLEAD', 'SYNPAD', 'VINTGSYN', 'SYNOTHER', 'GUITARS', 'ALTPLUCK', 'SOLOSTRG', 'STRGSECT', 'SOLOBRAS', 'BRASSECT', 'SOLOSAX', 'SOLOWIND', 'WINDSECT', 'VOCALS', 'ACOUBASS', 'ELECBASS', 'SYNBASS', 'PERCUSSN', 'TUNEPERC', 'MALLET', 'BELL', 'SOUND-FX', 'HYBRDLYR', 'SPLITS', 'UTILITY', 'OTHER', 'CUSTOM'];
const DB = { min: -50, max: 14, input: 'number', format: (v) => `${sign(v)} dB`, parse: (t) => parseInt(String(t).replace(/[^-\d]/g, ''), 10) };
const BUS = list(['DRY', 'FX1', 'FX2', 'LOW']);

// ------------------------------------------------------------------ waves
/** A voice's wave: its class (low half of the voice's first byte) x 128 + its number in the class (byte 54). */
export const voiceWave = (d, o) => ((d[o] & 15) << 7) | (d[o + 54] & 0x7f);
export function setVoiceWave(d, o, w) { d[o] = (d[o] & 0xf0) | (w >> 7); d[o + 54] = (d[o + 54] & 0x80) | (w & 0x7f); }
/** A drum's: class x 32 + number, one byte. */
export const zoneWave = (d, n) => d[n * ZONE + 2];
export const setZoneWave = (d, n, w) => { d[n * ZONE + 2] = w; };
const tidyName = (s) => s.replace(/ +/g, ' ');
const wavesOf = (table, step) => table.map(([, waves], c) => waves.map((n, i) => [c * step + i, tidyName(n)]));
const VOICE_WAVES = wavesOf(WAVES, 128), ZONE_WAVES = wavesOf(DRUM_WAVES, 32);
const NAMES = new Map(VOICE_WAVES.flat()), ZONE_NAMES = new Map(ZONE_WAVES.flat());
export const waveName = (w) => NAMES.get(w) ?? `Wave ${w}`;
export const zoneWaveName = (w) => ZONE_NAMES.get(w) ?? `Wave ${w}`;
const CHOICES = 14; // the panel ends with TRANSWAVE; the OS has two more names
/** A zone that covers no key: both its keys are 0. */
export const zoneUsed = (d, n) => d[n * ZONE + 6] >= LOW_KEY && d[n * ZONE + 6] >= d[n * ZONE + 5];

// ------------------------------------------------------------------ effects
const HZ = ['50', '75', '100', '150', '200', '300', '400', '600', '800', '1200', '1600', '2400', '3200', '4800', '7500', '10K'].map((x, i) => [i, `${x} Hz`]);
const GAIN = Array.from({ length: 16 }, (_, i) => [i, `${sign(2 * i - 18)} dB`]);
const MS = Array.from({ length: 53 }, (_, i) => [i, `${i < 11 ? i : i < 29 ? 10 + 5 * (i - 10) : 100 + 25 * (i - 28)} ms`]);
const REVERBS = ['EARLY REFL', 'AMBIENCE 1', 'AMBIENCE 2', 'INVERSE RM', 'WARM ROOM', 'SMALL HALL', 'DARK PLATE', 'BRITEPLATE', 'MED.HALL', 'MED.ROOM', 'STONEHALL', 'WAREHOUSE', 'STRNGHALL', 'BRITEHALL', 'LONGPLATE', 'CANYON'];
const FX_SOURCES = ['KEYBD', 'VELOC', 'PRESSR', 'PBEND', 'WHEEL', 'PEDAL', 'XCTRL', 'SUSTN', 'TIMBRE', 'RAMP-1', 'RAMP-2', 'RAMP-3', 'RAMP-4', 'RAMP-5', 'RAMP-6', '<OFF>'];
const MIX = ['FX1-MIX', 'FX2-MIX'], CHORUS = ['CH RATE', 'CH DEPT', 'CH CNTR', 'CH FDBK', 'CH LEVL'], EQ = ['EQ FREQ', 'EQ GAIN', 'EQ BW', 'EQ OUT'];
const NOTCH = [...MIX, 'RATE', 'DEPTH', 'CENTER', 'FDBACK', 'NOTCH', 'DECAY'];
/** What the effect's modulation can move, by effect. The unit goes astray on a number beyond its effect's list. */
export const DESTINATIONS = [
  [...MIX, 'EQ1FREQ', 'EQ1GAIN', 'EQ1BW', 'EQ1OUT', 'EQ2FREQ', 'EQ2GAIN', 'EQ2BW', 'EQ2OUT', 'DECAY'], [...MIX, 'DECAY', 'DAMPING'], [...MIX, 'RATE', 'DEPTH', 'CENTER', 'FDBACK'],
  [...MIX, ...EQ, ...CHORUS, 'DECAY'], [...MIX, ...EQ, 'DDL L', 'DDL R', 'DDL RGN', 'SEND', 'DECAY'], [...MIX, 'DDL L', 'DDL R', 'DDL RGN', 'SEND', 'CH RATE', 'CH DEPT', 'CH LEVL', 'CH CNTR', 'DECAY'],
  NOTCH, NOTCH, null, [...MIX, 'FDBACK', 'DECAY', 'DAMPING'], MIX,
  [...MIX, 'FILT FC', 'FILT QC', 'FC+QC', 'DISTORT', 'MIX', ...CHORUS, 'DECAY'], [...MIX, 'VCF FC', 'VCF QC', 'FC+QC', 'ENV ATK', 'ENV DCY', 'ENV SUS', 'ENV REL', 'ENV AMT', 'KBD AMT', 'CH RATE', 'CH DEPT', 'DECAY'],
];
/** [effects, label, byte after the first effect byte, kind, help] in the order of the unit's pages. */
export function effectFields() {
  const all = Array.from({ length: 13 }, (_, i) => i), hi = { shift: 4, ...NIB }, lo = NIB, top = (options) => ({ shift: 7, bits: 1, options });
  const pick = (shift, options) => ({ shift, bits: 4, options }), CH = [3, 11];
  const eq = (algorithms, bus, a, b) => [[algorithms, `FX${bus} EQ frequency`, a, pick(4, HZ)], [algorithms, `FX${bus} EQ gain`, b, pick(4, GAIN)], [algorithms, `FX${bus} EQ bandwidth`, a, pick(0, HZ)], [algorithms, `FX${bus} EQ out`, b, pick(0, GAIN)]];
  return [
    [all, 'FX1 mix', 8, PCT, 'How much of bus FX1 goes through the effect.'], [all, 'FX2 mix', 9, PCT, 'How much of bus FX2 goes through the effect.'],
    [[1], 'Decay Time', 0, PCT], [[1], 'Diffusion', 7, PCT], [[1], 'Detune Rate', 2, TIME], [[1], 'Detune Depth', 3, PCT], [[1], 'HF Damping', 6, hi], [[1], 'HF Bandwidth', 6, lo],
    [[11], 'FX1 L/R Routing', 6, top([[0, 'L+R:DISTWAH-CHO'], [1, 'L:DISTWAH R:CHO']])],
    [[11, 12], 'Fc', 1, hi, 'Filter cutoff'], [[11, 12], 'Qc', 1, lo, 'Filter resonance'], [[11], 'Dist', 7, lo], [[11], 'Mix', 7, hi],
    [[12], 'Trig Mode', 8, top([[0, 'SINGLE'], [1, 'MULTI']])], [[12], 'Attack', 2, hi], [[12], 'Decay', 2, lo], [[12], 'Sustain', 3, hi], [[12], 'Release', 3, lo], [[12], 'Env Amt', 6, hi], [[12], 'Kbd Amt', 6, lo],
    ...eq([0, 3, 4], 1, 1, 7), ...eq([0], 2, 2, 3),
    [[4, 5], 'DDL Time L', 2, { bits: 8, options: MS }], [[4, 5], 'DDL Time R', 3, { bits: 8, options: MS }], [[4], 'DDL Regen', 6, { shift: 4, ...SNIB }], [[4], 'DDL Send', 6, lo], [[5], 'DDL Regen', 1, { shift: 4, ...SNIB }], [[5], 'DDL Send', 1, lo],
    [[2], 'Chorus Rate', 2, TIME], [[2], 'Chorus Depth', 3, PCT], [[2], 'Chorus Center', 7, TIME], [CH, 'Chorus Rate', 3, hi], [CH, 'Chorus Depth', 3, lo], [CH, 'Chorus Center', 2, lo], [CH, 'Feedback', 2, { shift: 4, ...SNIB }],
    [[5, 12], 'Chorus Rate', 7, hi], [[5, 12], 'Chorus Depth', 7, lo], [[3, 5, 11], 'Chorus Level', 6, lo], [[5], 'Chorus Center', 6, hi],
    [[6, 9], 'Flange Rate', 2, TIME], [[6], 'Flange Depth', 3, PCT], [[6], 'Flange Center', 7, PCT], [[7], 'Phaser Rate', 2, TIME], [[7], 'Phaser Depth', 3, PCT], [[7], 'Phaser Center', 7, PCT],
    [[2, 6, 7], 'Feedback', 1, SPCT], [[6, 7], 'Notch Depth', 6, lo], [[6, 7], 'Input Invert', 2, top(OFF_ON)],
    [[8], 'Rotor Speed', 6, top([[0, 'MIN'], [1, 'MAX']])], [[8], 'Inertia', 7, lo], [[8], 'Speed Min', 3, hi], [[8], 'Speed Max', 3, lo], [[8], 'AM Min', 1, hi], [[8], 'AM Max', 1, lo], [[8], 'FM Min', 2, hi], [[8], 'FM Max', 2, lo], [[8], 'Distortion', 6, lo], [[8], 'Filter', 7, hi], [[8], 'Mix', 4, hi],
    [[9], 'Compression', 3, hi], [[9], 'Distortion Level In', 3, { bits: 4, min: 0, max: 15 }], [[9], 'Distortion Level Out', 6, { bits: 4, min: 0, max: 15 }], [[9], 'HiPass Cutoff', 7, hi], [[9], 'LoPass Cutoff', 7, lo], [[9], 'Reverb to Cmprss Feedback', 1, SPCT], [[9], 'Decay Time', 0, PCT], [[9], 'HF Damping', 6, hi],
    [[0, 3, 4, 5, 6, 7, 8, 11, 12], 'Reverb', 0, pick(0, list(REVERBS).map(([v, n]) => [v, `${v + 1} ${n}`]))], [[0, 3, 4, 5, 6, 7, 8, 11, 12], 'Decay Bias', 0, { shift: 4, bits: 4, signed: true, min: -8, max: 7, format: sign }, 'Lengthens or shortens the reverb.'],
    ...DESTINATIONS.flatMap((names, a) => (names ? [[[a], 'Modulate', 4, pick(4, list(names))]] : [])),
    [[8], 'Modulate Speed by', 4, pick(0, list(FX_SOURCES))], [[8], 'Speed switch', 5, top([[0, 'TOGGLE'], [1, 'CONTIN']]), 'TOGGLE: each press changes the speed. CONTIN: the speed follows the controller.'],
    [all.filter((a) => a !== 8), 'by', 4, pick(0, list(FX_SOURCES))], [all.filter((a) => a !== 8), 'Amount', 5, SPCT],
  ];
}
const STARTS = EFFECT_STARTS.map((s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16)));
const effectParams = (base, section) => SQ.effectParams(EFFECT_NAMES, base, section, effectFields(), STARTS);

// ------------------------------------------------------------------ programs
const ENV_STAGES = [['l2', 'Peak level', 2], ['l3', 'Break level', 4], ['l4', 'Sustain level', 6], ['t1', 'Attack time', 1], ['t2', 'Decay 1 time', 3], ['t3', 'Decay 2 time', 5], ['t4', 'Release time', 7]];
export function programParams() {
  const P = [], sources = list(SOURCES.kt76);
  for (let v = 0; v < 3; v++) {
    const o = v * VOICE, k = `v${v + 1}`, bit = 0x20 << v, standard = hide((d) => !isDrum(d));
    const add = (key, group, label, spec) => P.push({ key: k + key, section: `voice${v + 1}`, group: `${group} ${v + 1}`, label, ...standard, ...spec, offset: spec.at ?? o + spec.offset });
    const source = (offset, help, shift = 0) => ({ offset, shift, bits: 4, options: sources, ...(help ? { help } : {}) });
    const classNow = (d) => d[o] & 15, classes = list(WAVES.map(([n]) => n));
    add('on', 'Wave', 'Voice on', { at: 203, get: (d) => (d[203] & bit ? 1 : 0), options: OFF_ON, help: 'A standard sound keeps at least one voice on.', set: (d, x) => { const n = x ? d[203] | bit : d[203] & ~bit; if (n & 0xe0) d[203] = n; },
      dynamic: (d) => ({ hidden: isDrum(d), options: (d[203] & 0xe0) === bit ? [OFF_ON[1]] : OFF_ON }) });
    add('class', 'Wave', 'Wave class', { offset: 0, options: classes.slice(0, CHOICES), get: classNow, set: (d, c) => { if (classNow(d) !== c) setVoiceWave(d, o, c << 7); }, dynamic: (d) => ({ hidden: isDrum(d), options: classes.filter(([c]) => c < CHOICES || c === classNow(d)) }) });
    add('wave', 'Wave', 'Wave', { offset: 54, options: VOICE_WAVES.slice(0, CHOICES).flat(), get: (d) => voiceWave(d, o), set: (d, w) => setVoiceWave(d, o, w), dynamic: (d) => ({ hidden: isDrum(d), options: VOICE_WAVES[classNow(d)] }) });
    add('delay', 'Wave', 'Delay Time', { offset: 58, min: 0, max: 251, format: (x) => (x === 251 ? 'KEYUP' : String(x)), parse: (t) => (/k/i.test(t) ? 251 : parseInt(t, 10)), help: '251: KEYUP, the voice starts when the key is let go.' });
    add('dir', 'Wave', 'Direction', { offset: 54, shift: 7, bits: 1, options: [[0, 'FORWRD'], [1, 'BACKWD']] });
    add('start', 'Wave', 'Start Index', { offset: 57, ...PCT });
    add('startsrc', 'Wave', 'Start Mod', source(55, 'Moves the start index.'));
    add('startamt', 'Wave', 'Start Mod amount', { offset: 56, signed: true, bits: 8, min: -127, max: 127, format: sign });
    add('shift', 'Wave', 'Sample Shift', { offset: 20, signed: true, bits: 8, min: -60, max: 60, format: sign, help: 'Moves the samples along the keyboard: another recording for the same note.' });
    add('shiftmode', 'Wave', 'Shift Mode', { offset: 52, shift: 7, bits: 1, options: [[0, 'SHIFT ALL'], [1, 'STRETCH ONE']] });

    P.push(...pitchPair(o + 30, k, `Pitch ${v + 1}`, standard, { section: `voice${v + 1}` }));
    add('fine', 'Pitch', 'Fine', { offset: 31, ...SPCT });
    add('pitchenv', 'Pitch', 'Env1', { offset: 32, ...SPCT, help: 'How far envelope 1 moves the pitch.' });
    add('pitchlfo', 'Pitch', 'LFO', { offset: 33, ...SPCT });
    add('pitchsrc', 'Pitch', 'Mod', source(34));
    add('pitchamt', 'Pitch', 'Mod amount', { offset: 35, ...RAW99 });
    add('glide', 'Pitch', 'Glide', { offset: 34, shift: 4, bits: 2, options: list(['NONE', 'TRIGGER', 'MINIMODE', 'LEGATO']) });
    add('track', 'Pitch', 'Keyboard Pitch Tracking', { offset: 36, shift: 7, bits: 1, options: OFF_ON });

    add('lfowave', 'LFO', 'Wave', { offset: 53, bits: 4, options: list(['TRIANGLE', 'SINE', 'SINE/TRI', 'POS/SINE', 'POS/TRI', 'SAWTOOTH', 'SQUARE']) });
    add('lfospeed', 'LFO', 'LFO Rate', { offset: 52, ...TIME });
    add('lfolevel', 'LFO', 'Depth', { offset: 51, ...PCT });
    add('lfosrc', 'LFO', 'Mod', source(50, 'Moves the LFO\'s depth.'));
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

    add('vol', 'Output', 'Vol', { offset: 47, signed: true, bits: 8, ...DB });
    add('volsrc', 'Output', 'Mod', source(48));
    add('volamt', 'Output', 'Mod amount', { offset: 49, ...SPCT });
    add('pan', 'Output', 'Pan', { offset: 39, shift: 4, ...SNIB });
    add('pansrc', 'Output', 'Pan Mod', source(0, 'Moves the voice between left and right.', 4));
    add('panamt', 'Output', 'Pan Mod amount', { offset: 10, ...SPCT });
    add('bus', 'Output', 'Output Bus', { offset: 48, shift: 4, bits: 2, options: BUS });
    add('scale', 'Output', 'KeybdScale', { offset: 44, ...SPCT, min: -128, format: (x) => (x === -128 ? 'ZONE' : SPCT.format(x)), parse: (t) => (/z/i.test(t) ? -128 : SPCT.parse(t)), help: 'All the way down: ZONE, the voice sounds inside its key range only.' });
    add('low', 'Output', 'Key low', { offset: 45, options: KEYS });
    add('high', 'Output', 'Key high', { offset: 46, options: KEYS });
    add('window', 'Output', 'Vel Window', { offset: 55, shift: 4, bits: 4, options: [...[0, 16, 36, 52, 72, 88, 108, 124].map((x, i) => [i, `> ${String(x).padStart(3, '0')}`]), [8, '<=016'], ...[124, 108, 88, 72, 52, 36].map((x, i) => [9 + i, `<=${String(x).padStart(3, '0')}`]), [15, '<=016 (15)']], help: 'The key velocities this voice sounds for.' });
    add('priority', 'Output', 'Priority', { offset: 48, shift: 6, bits: 2, options: list(['LOW', 'MEDIUM', 'HIGH']) });

    ENVELOPES.forEach((name, e) => {
      const g = `${name} voice`, at = 10 * e, q = `e${e + 1}`;
      for (const [key, label, b] of ENV_STAGES) add(q + key, g, label, { offset: at + b, ...(key[0] === 'l' ? PCT : TIME) });
      add(`${q}trk`, g, 'KeyboardTrk', { offset: at + 8, ...SNIB });
      add(`${q}lev`, g, 'LevV', { offset: at + 9, shift: 4, ...NIB, help: 'How much key velocity sets the levels.' });
      add(`${q}curve`, g, 'VelCurv', { offset: at + 8, shift: 4, bits: 2, options: CURVES });
      add(`${q}att`, g, 'AtckV', { offset: at + 9, ...NIB, help: 'How much key velocity shortens the attack.' });
      add(`${q}mode`, g, 'Mode', { offset: at + 8, shift: 6, bits: 2, options: list(['NORMAL', 'FINISH', 'REPEAT']) });
    });
  }

  for (let z = 0; z < ZONES; z++) {
    const o = z * ZONE, k = `z${z + 1}`, section = `drums${z < 6 ? 1 : z < 12 ? 2 : 3}`, group = `Drum ${z + 1}`, drum = hide(isDrum);
    const add = (key, label, spec) => P.push({ key: k + key, section, group, label, ...drum, ...spec, offset: o + spec.offset });
    const classNow = (d) => zoneWave(d, z) >> 5;
    // both keys 0: the zone covers none. A low key alone may be 0, from the lowest key on (the unit writes A0)
    const key = (at, other, lowest = []) => ({ offset: at, min: -1, options: [[-1, 'Not used'], ...lowest, ...KEYS], get: (d) => (!zoneUsed(d, z) ? -1 : d[o + at] < LOW_KEY ? 0 : d[o + at]), set: (d, v) => { const used = zoneUsed(d, z); if (v < 0) { d[o + at] = d[o + other] = 0; return; } d[o + at] = v; if (!used || d[o + 6] < d[o + 5]) d[o + other] = Math.max(v, LOW_KEY); } });
    add('class', 'Wave class', { offset: 2, options: list(DRUM_WAVES.map(([n]) => n)), get: classNow, set: (d, c) => { if (classNow(d) !== c) setZoneWave(d, z, c << 5); } });
    add('wave', 'Wave', { offset: 2, options: ZONE_WAVES.flat(), get: (d) => zoneWave(d, z), set: (d, w) => setZoneWave(d, z, w), help: 'KG: the drums of one key group cut each other off.', dynamic: (d) => ({ hidden: !isDrum(d), options: ZONE_WAVES[classNow(d)] }) });
    add('low', 'Key low', { ...key(5, 6, [[0, 'From the lowest']]), help: 'Keys no drum covers play the unit\'s General MIDI drums.' });
    add('high', 'Key high', key(6, 5));
    P.push(...pitchPair(o + 3, k, group, drum, { section }));
    add('fine', 'Fine', { offset: 4, ...NIB });
    add('track', 'Keyboard Pitch Tracking', { offset: 1, shift: 7, bits: 1, options: OFF_ON });
    add('dir', 'Direction', { offset: 8, shift: 7, bits: 1, options: [[0, 'FORWRD'], [1, 'BACKWD']] });
    add('gate', 'Gate Time', { offset: 0, ...TIME });
    add('mode', 'Mode', { offset: 0, shift: 7, bits: 1, options: list(['NORMAL', 'FINISH']) });
    add('release', 'Release Time', { offset: 1, ...TIME });
    add('fc', 'Fc Cutoff', { offset: 7, shift: 4, bits: 4, min: 0, max: 15, format: (v) => String(Math.round((v * 127) / 15)), parse: (t) => Math.max(0, Math.min(15, Math.round((parseInt(t, 10) * 15) / 127))) });
    add('fcvel', 'Fc LevV', { offset: 7, ...NIB, help: 'How much key velocity opens the filter.' });
    add('vol', 'Vol', { offset: 8, ...DB, get: (d) => (d[o + 8] & 0x7f) - 50, set: (d, v) => { d[o + 8] = (d[o + 8] & 0x80) | (v + 50); } });
    add('volvel', 'LevV', { offset: 4, shift: 4, ...NIB, help: 'How much key velocity sets the volume.' });
    add('curve', 'VelCurv', { offset: 9, shift: 6, bits: 2, options: CURVES });
    add('pan', 'Pan', { offset: 9, ...SNIB });
    add('bus', 'Output Bus', { offset: 9, shift: 4, bits: 2, options: BUS });
  }
  const standard = hide((d) => !isDrum(d));
  P.push(
    { key: 'glidetime', section: 'program', group: 'Program', label: 'Glide Time', offset: 191, min: 0, max: 99, ...standard },
    { key: 'restrike', section: 'program', group: 'Program', label: 'Voice Restrike Decay Time', offset: 192, bits: 3, min: 0, max: 7, ...standard },
    { key: 'finder', section: 'program', group: 'Program', label: 'SoundFinder Type', offset: 192, shift: 3, bits: 5, options: list(FINDER), ...standard, help: 'The kind of sound the unit\'s SoundFinder lists it under.' },
    ...effectParams(193, 'program'),
  );
  return P;
}

// ------------------------------------------------------------------ presets
const RAW = { bits: 7, min: 0, max: 127 }, HEADER_EFFECT = 0x98;
// The MIDI program and the pedal switch are in two bytes of a track: the unit takes them from the first
const both = (o, mask, shift) => ({ offset: 6, get: (d) => (d[o + 6] & mask) >> shift, set: (d, v) => { d[o + 6] = (d[o + 6] & ~mask) | (v << shift); d[o + 9] = d[o + 6]; } });
const TRACK_KINDS = {
  volume: RAW, timbre: RAW, keys: KEYS, internal: INTERNAL_ROM, outputs: ['DRY', 'FX1', 'FX2', 'VOICE', 'CONTRL-FX'],
  pan: { signed: true, bits: 8, min: -64, max: 63, format: sign },
  sustain: (o) => ({ ...both(o, 0x80, 7), options: OFF_ON }),
  program: (o) => ({ ...both(o, 0x7f, 0), options: Array.from({ length: 128 }, (_, i) => [i, String(i).padStart(3, '0')]) }),
};
export const presetParams = (M) => SQ.presetParams(M, TRACK_KINDS, effectParams(HEADER_EFFECT, 'effect'), ROM_NAMES);

// ------------------------------------------------------------------ for the translator (ensoniq-sq-translate.js)
const db = (v) => Math.min(1, 10 ** (v / 20));
export const TRANSLATE = {
  family: 'ensoniq-kt76', plain: { 'SAWTOOTH WAVE': 'saw', 'SQUARE WAVE': 'square', 'SINE WAVE': 'sine', 'TRIANGLE WAVE': 'triangle', NOISE: 'noise' },
  fxKind: { reverb: 1, chorus: 2, flanger: 6, phaser: 7, rotary: 8, delay: 4, distortion: 9, overdrive: 9, wah: 11, eq: 0 },
  kindOf: ['reverb', 'reverb', 'chorus', 'chorus', 'delay', 'delay', 'flanger', 'phaser', 'rotary', 'distortion', 'none', 'wah', 'chorus'],
  withReverb: [3, 4, 5, 6, 7, 8, 9, 11, 12], chorusReverb: 3, phaserReverb: 7, everywhere: Infinity, drums: (w) => w < 32 * 7,
  gm: { 35: 'ACOUSTIC KICK', 36: 'PUNCHY KICK', 37: 'SIDESTICK 1', 38: 'REAL SNARE', 39: 'SYNTH CLAPS', 40: 'ROCK SNARE', 42: 'CLOSED HAT 1', 44: 'PEDAL HAT', 46: 'OPEN HAT 1', 49: 'CRASH CYMBAL', 51: 'RIDE CYMBAL', 54: 'TAMBOURINE', 56: 'COWBELL', low: 'DRY TOM', high: 'CONGA HIGH' },
  levelOf: (v) => (v <= -50 ? 0 : db(v)), volumeOf: (x) => (x <= 0.0032 ? -50 : Math.max(-50, Math.min(14, 20 * Math.log10(x)))), panFull: 63, keys: [LOW_KEY, HIGH_KEY],
  emptyZone(d, z) { d.set([0x32, 40, 0, 0, 0, 0, 0, 0xf0, 50, 0x80], z * ZONE); },
};

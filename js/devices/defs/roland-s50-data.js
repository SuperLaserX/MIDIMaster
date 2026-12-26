// The memory of the Roland S-50 (System 2.02): objects, parameters and new records. Every byte and every text was read from its own
// program (8095) run in an emulator (tools/roland/s50); docs/devices/roland-s50.md. Tones are laid out as on the S-550, without a filter.
//
// A place p below is a byte of its memory; the SysEx address is 2 x p in three bytes, because bytes go as two nibbles, high first:
//   0000 the first 16 bytes of each tone (its program keeps them the same as the tones: not used here)
//   0200 patches, 8 x 512 (P1-P8)     1200 function parameters, 256     1300 MIDI parameters, 256     1400 tones, 32 x 128 (11-48)
//   2400 a key of the panel, 2403 a step of the dial     10000 the sound: a word of 12 bits is two bytes of seven
import { byteName } from '../generic/namefield.js';
import * as S550 from './roland-s550-data.js';

export { range, putText, keyName, w24, put24, POINTS, LENGTH, isSub, sourceOf, bankOf, topOf, segsOf, wordsOf, waveAt, rateOf, putPoint, loopOf, freePlace, mostFree, keepSample, KEY_MODES, LOOPS, SEGMENT, SEGMENTS, BANK, TONE, OFF, rec, NAMELEN, nameOf, putName } from './roland-s550-data.js';
const { range, rec, putName, keyName, w24, put24, POINTS, LENGTH, isSub, sourceOf, bankOf, topOf, segsOf, wordsOf, rateOf, putPoint, TONE, OFF } = S550;
export const MODEL = [0x18], ADDR = 3, GAP = 20, FAMILY = 'roland-s50', KEYPAD = 0x2400, BLOCKS = ['Memory'], LETTERS = 'ABCD', KEYTOP = 108, LIVE = true;
export const PATCHES = 8, TONES = 32, PARTS = 4, PATCH = 512, PLAY = 512, LABEL = 12, WAVE = 0x10000, FIRST = 0x28, SECOND = 0xa8, LOWKEY = 0, KEYS = 128, MIDI = 0x100, PADAT = 0x3f, TRIG = 0x81, TRIGS = 8;
export const REGION = { patch: { at: 0x200, size: PATCH, count: PATCHES }, play: { at: 0x1200, size: PLAY, count: 1 }, tone: { at: 0x1400, size: TONE, count: TONES } };

export const numberOf = (key, i) => (key === 'tone' ? String(((i >> 3) + 1) * 10 + (i & 7) + 1) : `P${i + 1}`), blockOf = () => 0, slotOf = (_key, i) => [0, i];
export const labelled = (ctx, key, i) => { const n = ctx?.names?.[key]?.get?.(`0:${i}`); return n === undefined ? numberOf(key, i) : `${numberOf(key, i)}: ${n || (key === 'tone' ? '-- empty --' : '-- no name --')}`; };
/** (The S-50 has no "off" for a key.) */
export const numbered = (ctx, key) => ({ options: range(key === 'tone' ? TONES : PATCHES, (i) => [i, labelled(ctx, key, i)]) });
/** Bank 2 marks a tone without a place in wave memory. */
export const isEmpty = (d) => bankOf(d) > 1 || !segsOf(d);

// ------------------------------------------------------------------ parameters
const signed = (v) => (v > 0 ? `+${v}` : String(v)), list = (...l) => l.map((t, i) => [i, t]), onOff = list('Off', 'On'), help = (t) => ({ help: t });
const make = (section) => (group, offset, key, label, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, ...(section ? { section } : {}), ...more });
const half = { signed: true, min: -64, max: 63, format: (v) => signed(Math.round((v * 100) / 127)), help: 'In cents, as on the unit' }, sg = (n) => ({ signed: true, min: -n, max: n, format: signed }), keys = (lo, hi) => range(hi - lo + 1, (i) => [lo + i, keyName(lo + i)]);
/** The two tables of a patch have a tone for each of the 128 notes of MIDI (the S-550: for 12 to 120). */
function patchParams() {
  const P = make('common'), K = make('keys'), out = [
    P('Patch', 0x12a, 'level', 'Output level'), P('Patch', 0x129, 'octave', 'Octave shift', { ...sg(2), ...help('For its own keyboard, also over MIDI. Notes that come over MIDI stay') }), P('Patch', 0x0c, 'bend', 'Bend range', { max: 12, ...help('In semitones') }), P('Patch', 0x12b, 'modDepth', 'Modulation depth'),
    P('Key mode', 0x13, 'keyMode', 'Key mode', { options: S550.KEY_MODES.map((t, i) => [i, t]), ...help('How the two tones of a key play. Normal: the first tone only') }),
    P('Key mode', 0x14, 'threshold', 'Velocity switch point', help('V-Sw: harder keys play the second tone')), P('Key mode', 0x12d, 'mix', 'Velocity mix ratio', help('Used in key mode V-Mix')), P('Key mode', 0x12c, 'detune', 'Unison detune', { ...half, ...help('In cents. Used in key mode Unison') }),
    P('Aftertouch', 0x12e, 'atAssign', 'Aftertouch to', { options: list('Modulation', 'Volume', 'Bend up', 'Bend down') }), P('Aftertouch', 0x0e, 'atSense', 'Aftertouch sens'),
  ];
  for (let k = 0; k < KEYS; k++) {
    const n = LOWKEY + k, g = `Octave ${Math.floor(n / 12) - 1}`;
    for (const [at, id, t] of [[FIRST, 'a', '1st tone'], [SECOND, 'b', '2nd tone']]) out.push(K(g, at + k, `${id}${n}`, `${keyName(n)} ${t}`, { get: (d) => d[at + k] & 31, set: (d, v) => { d[at + k] = v; }, max: 31, dynamic: (_d, ctx) => numbered(ctx, 'tone'), ...numbered(null, 'tone'), generator: false }));
  }
  return out;
}
function toneParams() {
  const T = make('common'), W = make('wave'), L = make('lfo'), A = make('tva'), pts = range(8, (i) => [i, String(i + 1)]);
  const fact = (key, label, f, t) => W('Sample', 0, key, label, { readOnly: true, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d, ctx) => ({ options: [[0, isEmpty(d) ? '-' : f(d, ctx)]] }), generator: false, ...(t ? help(t) : {}) });
  const at = (k, label, t) => W('Points', POINTS[k], k, label, { max: 0x3ffff, input: 'number', get: (d) => w24(d, POINTS[k]), set: (d, v) => putPoint(d, k, v), generator: false, places: [[POINTS[k], 3], [LENGTH, 3]], ...help(t) });
  return [
    T('Tone', 0x47, 'level', 'Level'), T('Pitch', 0x0c, 'key', 'Original key', { options: keys(12, KEYTOP), ...help('This key plays the sample at its own pitch. The dial of the unit stops at G#6') }), T('Pitch', 0x69, 'follow', 'Pitch follow', { options: onOff, ...help('Off: all keys play the same pitch') }), T('Pitch', 0x25, 'fine', 'Fine tune', half),
    fact('kind', 'Tone', (d, ctx) => (isSub(d) ? `Sub tone of ${labelled(ctx, 'tone', sourceOf(d) & 31)}` : 'Original'), 'A sub tone plays the sample of another tone with its own settings'), fact('hz', 'Sampling rate', (d) => `${rateOf(d) / 1000} kHz`), fact('size', 'Memory', (d) => `${wordsOf(d).toLocaleString('en')} words`), fact('place', 'Wave bank', (d) => `${bankOf(d) & 1 ? 'B' : 'A'}, from ${topOf(d) + 1} of 18`), fact('time', 'Lasts', (d) => `${((w24(d, POINTS.end) + 1 - w24(d, POINTS.start)) / rateOf(d)).toFixed(2)} s`, 'At its original key'),
    W('Points', 0x19, 'mode', 'Loop mode', { options: S550.LOOPS.map((t, i) => [i, t]) }), at('start', 'Start', 'In words from the start of the sample'), at('loop', 'Loop start', 'In words from the start of the sample'), at('end', 'End', 'The last word, also of the loop'), W('Points', 0x58, 'loopTune', 'Loop tune', half),
    A('Amplifier', 0x59, 'aCurve', 'Level curve', { options: range(6, (i) => [i, String(i)]), ...help('Velocity to level') }), A('Amplifier', 0x46, 'aKeyRate', 'Key to rate'), A('Amplifier', 0x48, 'aVelRate', 'Velocity to rate'),
    A('Amplifier envelope', 0x33, 'aSustain', 'Sustain point', { options: pts.slice(0, 7), ...help('Its level is held while the key is down. It must be before the end point') }), A('Amplifier envelope', 0x34, 'aEnd', 'End point', { options: pts.slice(1), ...help('The last point. Its level is always 0') }),
    ...range(8, (i) => A('Amplifier envelope', 0x36 + 2 * i, `aR${i + 1}`, `Rate ${i + 1}`, { min: 1 })), ...range(7, (i) => A('Amplifier envelope', 0x35 + 2 * i, `aL${i + 1}`, `Level ${i + 1}`)),
    A('Screen of the unit', 0x6a, 'aZoom', 'Zoom', { options: range(5, (i) => [i, String(i + 1)]), generator: false, ...help('How its page Envelope draws the envelope') }),
    L('LFO', 0x1c, 'rate', 'Rate'), L('LFO', 0x21, 'lfoPitch', 'Depth', help('Pitch modulation')), L('LFO', 0x1e, 'delay', 'Delay'),
  ];
}
export const TONE_SECTIONS = [['common', 'Tone'], ['wave', 'Sample'], ['tva', 'Amplifier'], ['lfo', 'LFO']];

/** Voices of the four parts for each voice mode. */
export const ALLOCATION = [[8, 4, 2, 2], [8, 4, 4, 0], [8, 6, 0, 2], [8, 8, 0, 0], [12, 0, 2, 2], [12, 0, 4, 0], [14, 0, 0, 2], [16, 0, 0, 0]];
export const F = { tune: 0, knob: 4, pedal: 5, trigger: 0x0e, voices: 0x10, channel: 0x11, patch: 0x19, tone: 0x21, keyboard: 0x2a, level: 0x2b, label: 0x33, control: 0x6f, tablet: 0x71, send: 0x72 };
export const X = { send: 8, program: 0x28, bend: 0x30, mod: 0x38, hold: 0x40, after: 0x48, volume: 0x50, bendRange: 0x58, sendRange: 0x60, on: 0x61, device: 0x62, channel: 0x20, takes: 0x10, gives: 0x18 };
export const PROGRAMS = MIDI + X.takes, PLAY_SECTIONS = [['programs', 'Program numbers'], ['keyboard', 'Keyboard'], ['trigger', 'Trigger play']], PART_COLUMNS = [], partOn = (d, i) => !!ALLOCATION[d[F.voices]]?.[i], partsOf = () => PARTS;
/** The notes of Trigger play: up to eight of status, key and velocity, without gaps. */
export const trigNotes = (d) => { const o = []; for (let k = 0; k < TRIGS && d[TRIG + 3 * k]; k++) o.push([...d.subarray(TRIG + 3 * k, TRIG + 3 * k + 3)]); return o; };
export function putTrig(d, l) { d.fill(0, TRIG, TRIG + 3 * TRIGS); l.slice(0, TRIGS).forEach((x, k) => d.set(x, TRIG + 3 * k)); return d; }
function playParams() {
  const G = make('all'), N = make('programs'), B = make('keyboard'), T = make('trigger'), channels = range(16, (c) => [c, String(c + 1)]), two = (a, b) => ({ places: [[a, 1], [b, 1]], set: (d, v) => { d[a] = v; d[b] = v; } });
  const sw = (P, g, at, key, label, more = {}) => P(g, MIDI + at, key, label, { options: onOff, generator: false, ...more });
  const out = [
    G('Voices', F.voices, 'voices', 'Voice mode', { options: ALLOCATION.map((l, i) => [i, `${i + 1}: ${l.join(' ')}`]), generator: false, ...help('The numbers are the voices of parts A to D') }), G('Tuning', F.tune, 'tune', 'Master tune', half),
    G('Controls', F.knob, 'knob', 'Control knob', { options: list('Bend range', 'Modulation depth', 'Control change') }), G('Controls', F.control, 'control', 'Control change number', { max: 95, ...help('What the control knob sends over MIDI') }), G('Controls', F.pedal, 'pedal', 'Pedal DP-2', { options: list('Trigger play', 'Patch shift') }), G('Controls', F.tablet, 'tablet', 'Tablet DT-100', { options: onOff, generator: false }),
  ];
  for (let i = 0; i < PARTS; i++) {
    const P = make(`p${i}`), k = LETTERS[i], s = (at, key, label, more) => sw(P, 'Receive', at + i, `${key}${k}`, label, more);
    out.push(P('Part', F.patch + i, `patch${k}`, 'Patch', { dynamic: (_d, ctx) => numbered(ctx, 'patch'), ...numbered(null, 'patch'), control: 'program' }), P('Part', F.channel + i, `channel${k}`, 'MIDI channel', { options: channels, ...two(F.channel + i, MIDI + X.channel + i) }), P('Part', F.level + i, `level${k}`, 'Level'),
      P('Part', F.tone + i, `tone${k}`, 'Tone', { dynamic: (_d, ctx) => numbered(ctx, 'tone'), ...numbered(null, 'tone'), generator: false, ...help('Played in place of the patch while the unit shows its page 18 Multi Tone') }),
      s(X.program, 'program', 'Program change'), s(X.bend, 'bend', 'Pitch bend'), s(X.bendRange, 'range', 'Bend range', help('Takes the bend range that comes over MIDI')), s(X.mod, 'mod', 'Modulation'), s(X.hold, 'hold', 'Hold'), s(X.after, 'after', 'Aftertouch'), s(X.volume, 'volume', 'Volume'));
  }
  for (const [g, at, id] of [['Received', X.takes, 'prog'], ['Sent', X.gives, 'gives']]) for (let p = 0; p < PATCHES; p++) out.push(N(g, MIDI + at + p, `${id}${p}`, numberOf('patch', p), { options: range(128, (v) => [v, String(v + 1)]), generator: false }));
  out.push(B('Keyboard', F.keyboard, 'keyboard', 'Plays part', { options: list('A', 'B', 'C', 'D', 'Off'), generator: false }), B('Keyboard', F.send, 'sendChannel', 'MIDI channel', { options: channels, generator: false, ...two(F.send, MIDI + X.send) }),
    ...[[9, 'Program', 'Program change'], [0x0a, 'Bend', 'Pitch bend'], [X.sendRange, 'Range', 'Bend range'], [0x0b, 'Mod', 'Modulation'], [0x0c, 'Hold', 'Hold'], [0x0d, 'After', 'Aftertouch'], [0x0e, 'Volume', 'Volume']].map(([at, key, label]) => sw(B, 'Send', at, `send${key}`, label)));
  out.push(T('Trigger', F.trigger, 'trigger', 'Audio trigger', { options: onOff, generator: false, ...help('A sound at its input plays the notes below. The pedal DP-2 plays them too') }));
  for (let k = 0; k < TRIGS; k++) {
    const o = TRIG + 3 * k, places = [[TRIG, 3 * TRIGS]];
    out.push(T(`Note ${k + 1}`, o + 1, `trigKey${k + 1}`, 'Key', { max: 255, options: [[OFF, 'Off'], ...keys(0, 127)], generator: false, places, get: (d) => trigNotes(d)[k]?.[1] ?? OFF, set: (d, v) => { const l = trigNotes(d); if (v === OFF) l.splice(k, 1); else if (l[k]) l[k][1] = v; else l.push([0x90, v, 100]); putTrig(d, l); }, ...help('The notes have no gaps: a new one takes the first free place') }),
      T(`Note ${k + 1}`, o + 2, `trigVel${k + 1}`, 'Velocity', { generator: false, places, get: (d) => trigNotes(d)[k]?.[2] ?? 0, set: (d, v) => { const l = trigNotes(d); if (l[k]) { l[k][2] = Math.max(1, v); putTrig(d, l); } } }));
  }
  return out;
}
/** The disk label, and the note pad: four lines of 12, which its memory has column by column. */
export const TEXTS = [{ length: 12, label: 'Disk label', help: 'Letters, digits and signs. It is saved with the disk', at: (i) => F.label + i, places: [[F.label, 12]] }, ...range(4, (l) => ({ length: 12, label: `Note pad, line ${l + 1}`, help: 'Letters, digits and signs. Saved with the disk', at: (i) => PADAT + 4 * i + l, places: [[PADAT, 48]] }))];
export const PATCH_PARAMS = patchParams(), TONE_PARAMS = toneParams(), PLAY_PARAMS = playParams();

// ------------------------------------------------------------------ new records, as its own page Prm Init makes them
export const initPatch = (name = 'INIT PATCH') => putName('patch', rec(PATCH, [0x0c, 2], [0x14, 0x40], [0x12a, '7f 40']), name);
export const initTone = (name = 'INIT TONE', i = 0) => putName('tone', rec(TONE, [9, `${i.toString(16)} 01 00 48 02`], [0x19, 2], [0x1c, 0x58], [0x33, '01 02 7f 7f 7f 7f'], [0x39, '00 7f', 6], [0x47, 0x7f], [0x55, 4], [0x59, 2], [0x69, '01 02']), name);
export const initPlay = () => rec(PLAY, [F.knob, 1], [F.voices, '07 00 01 02 03 04 05 06 07 00 01 02 03 04 05 06 07 00 01 02 03 04 05 06 07'], [F.level, 0x7f, 8], [F.label, 0x20, 60], [F.control, 1], [MIDI + 9, 1, 4], [MIDI + X.takes, '00 01 02 03 04 05 06 07', 3], [MIDI + X.program, 1, 32]);
/** What its program never looks at (for a tone: what only the S-550 has), and in the play settings the choice on its page Prm Init (70h). Kept as it came. */
export const SPARE = {
  patch: [0x0d, 0x0f, 0x10, 0x11, 0x12, ...range(FIRST - 0x15, (i) => 0x15 + i), ...range(SECOND - FIRST - KEYS, (i) => FIRST + KEYS + i), ...range(0x129 - SECOND - KEYS, (i) => SECOND + KEYS + i), ...range(PATCH - 0x12f, (i) => 0x12f + i)],
  tone: [8, 0x1a, 0x1b, 0x1d, 0x1f, 0x20, 0x22, 0x23, 0x24, ...range(0x33 - 0x26, (i) => 0x26 + i), 0x45, ...range(0x58 - 0x49, (i) => 0x49 + i), ...range(LENGTH - 0x5a, (i) => 0x5a + i), ...range(TONE - 0x6b, (i) => 0x6b + i)],
};
/** A tone for a sample of `words` words at segment `top` of bank `bank` (0 or 1). */
export function toneFor(name, i, x) { const d = initTone(name, i), s = S550.toneFor(name, i, x); d.set(s.subarray(9, 0x1a), 9); d.set(s.subarray(LENGTH, LENGTH + 3), LENGTH); d[0x0c] = Math.min(KEYTOP, d[0x0c]); return d; }

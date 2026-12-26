// The memory of the Roland S-550 (System 1.13): objects, parameters and new records. Every byte and every text was read from its own
// program (8095) run in an emulator (tools/roland/s550); docs/devices/roland-s550.md. The S-330 has the same records.
//
// A place p below is a byte of its memory; the SysEx address is 2 x p, because bytes go as two nibbles, high first:
//   0000 patches, 32 x 256 (I11-I28, II11-II28)   2000 function parameters, 256; 2100: the same for block II, of which it uses the disk label
//   6000 tones, 64 x 128 (I11-I48, II11-II48)     2200 MIDI parameters, 256
//   8000 the panel                                100000 the sound: a word of 12 bits is two bytes of seven
import { byteName } from '../generic/namefield.js';

// What the shared modules (-common, -wav) ask of a model; the S-50 has its own in roland-s50-data.js.
export const MODEL = [0x1e], ADDR = 4, GAP = 50, FAMILY = 'roland-s550', KEYPAD = 0x8000, BLOCKS = ['Block I', 'Block II'], LETTERS = 'ABCDEFGH', KEYTOP = 108, LIVE = false;

export const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const PATCHES = 32, TONES = 64, PARTS = 8, PATCH = 256, TONE = 128, PLAY = 768, LABEL = 60, LOWKEY = 12, KEYS = 109, SEGMENT = 0x3000, SEGMENTS = 18, BANK = 0x40000, WAVE = 0x100000, OFF = 255;
export const REGION = { patch: { at: 0, size: PATCH, count: PATCHES }, play: { at: 0x2000, size: PLAY, count: 1 }, tone: { at: 0x6000, size: TONE, count: TONES } };

// ------------------------------------------------------------------ names and numbers as the unit shows them
const NAMES = { patch: byteName({ at: 0, length: 12 }), tone: byteName({ at: 0, length: 8 }) };
export const NAMELEN = { patch: 12, tone: 8 }, nameOf = (key, d) => NAMES[key].get(d).trimEnd();
export function putText(d, at, length, t) { const s = [...String(t)].filter((c) => c >= ' ' && c <= '~').join('').slice(0, length).padEnd(length); for (let i = 0; i < length; i++) d[at + i] = s.charCodeAt(i); return d; }
export const putName = (key, d, t) => putText(d, 0, NAMELEN[key], t);
/** I11 ... I28, II11 ... for a patch; I11 ... I48 for a tone: the block, then a bank of eight and the number in it. */
export const numberOf = (key, i) => { const n = key === 'tone' ? 32 : 16; return `${i < n ? 'I' : 'II'}${(((i % n) >> 3) + 1) * 10 + (i & 7) + 1}`; };
export const blockOf = (key, i) => (i < (key === 'tone' ? 32 : 16) ? 0 : 1);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
/** Where the list of names has object i: by block and number in it. */
export const slotOf = (key, i) => { const n = key === 'tone' ? 32 : 16; return [Math.floor(i / n), i % n]; };
export const labelled = (ctx, key, i) => { const n = ctx?.names?.[key]?.get?.(slotOf(key, i).join(':')); return n === undefined ? numberOf(key, i) : `${numberOf(key, i)}: ${n || (key === 'tone' ? '-- empty --' : '-- no name --')}`; };
export const numbered = (ctx, key, off = false) => ({ options: [...(off ? [[OFF, 'Off']] : []), ...range(key === 'tone' ? TONES : PATCHES, (i) => [i, labelled(ctx, key, i)])] });

// ------------------------------------------------------------------ parameters
const signed = (v) => (v > 0 ? `+${v}` : String(v)), list = (...l) => l.map((t, i) => [i, t]), onOff = list('Off', 'On'), help = (t) => ({ help: t });
const make = (section) => (group, offset, key, label, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, ...(section ? { section } : {}), ...more });
const half = { signed: true, min: -64, max: 63, format: signed }, sg = (n) => ({ signed: true, min: -n, max: n, format: signed }), keys = (lo, hi) => range(hi - lo + 1, (i) => [lo + i, keyName(lo + i)]);
export const KEY_MODES = ['Normal', 'V-Sw', 'X-Fade', 'V-Mix', 'Unison'], LOOPS = ['Forward', 'Alternate', '1 Shot', 'Reverse'], FIRST = 0x11, SECOND = 0x7e;

/** The tone of a key: 80h and more is off. The unit keeps bit 5 (the block) in such a byte. */
const toneAt = (o) => ({ max: 255, get: (d) => (d[o] & 0x80 ? OFF : d[o] & 63), set: (d, v) => { d[o] = v === OFF ? 0xdf | (d[o] & 0x20) : v; } });
function patchParams() {
  const P = make('common'), K = make('keys'), out = [
    P('Patch', 0xed, 'level', 'Level'), P('Patch', 0xf3, 'output', 'Output', { options: [...range(8, (i) => [i, `Out ${i + 1}`]), [8, 'Tone']], ...help('Tone: each tone has its own output') }), P('Patch', 0xec, 'octave', 'Octave shift', sg(2)), P('Patch', 0x0c, 'bend', 'Bend range', { max: 12, ...help('In semitones') }),
    P('Key mode', 0x0f, 'keyMode', 'Key mode', { options: KEY_MODES.map((t, i) => [i, t]), ...help('How the two tones of a key play. Normal: the first tone only') }), P('Key mode', 0xf2, 'keyAssign', 'Key assign', { options: list('Rotary', 'Fix'), ...help('Fix: a key played again takes the same voice') }),
    P('Key mode', 0x10, 'threshold', 'Velocity switch point', help('V-Sw: harder keys play the second tone')), P('Key mode', 0xf0, 'mix', 'Velocity mix ratio', help('Used in key mode V-Mix')), P('Key mode', 0xef, 'detune', 'Unison detune', { ...half, ...help('Used in key mode Unison') }),
    P('Aftertouch', 0xf1, 'atAssign', 'Aftertouch to', { options: list('Pitch modulation', 'Volume', 'Bend up', 'Bend down', 'Cutoff') }), P('Aftertouch', 0x0e, 'atSense', 'Aftertouch sens'),
  ];
  for (let k = 0; k < KEYS; k++) {
    const n = LOWKEY + k, g = n === 120 ? 'C9' : `Octave ${Math.floor(n / 12) - 1}`;
    for (const [at, id, t] of [[FIRST, 'a', '1st tone'], [SECOND, 'b', '2nd tone']]) out.push(K(g, at + k, `${id}${n}`, `${keyName(n)} ${t}`, { ...toneAt(at + k), dynamic: (_d, ctx) => numbered(ctx, 'tone', true), ...numbered(null, 'tone', true), generator: false }));
  }
  return out;
}

/** The envelope of the TVA (levels at 35h) or the TVF (6Dh): eight points of a level and the rate that leads to it. */
const point = (at, i) => ({ level: at + 2 * i, rate: at + 2 * i + 1 });
function envelope(P, g, p, at, sustain, end) {
  const pts = range(8, (i) => [i, String(i + 1)]);
  return [
    P(g, sustain, `${p}Sustain`, 'Sustain point', { options: pts.slice(0, 7), ...help('Its level is held while the key is down. It must be before the end point') }), P(g, end, `${p}End`, 'End point', { options: pts.slice(1), ...help('The last point. Its level is always 0') }),
    ...range(8, (i) => P(g, point(at, i).rate, `${p}R${i + 1}`, `Rate ${i + 1}`, { min: 1 })), ...range(8, (i) => P(g, point(at, i).level, `${p}L${i + 1}`, `Level ${i + 1}`)).slice(0, 7),
  ];
}
export const w24 = (d, o) => (d[o] << 16) | (d[o + 1] << 8) | d[o + 2], put24 = (d, o, v) => { d[o] = (v >> 16) & 255; d[o + 1] = (v >> 8) & 255; d[o + 2] = v & 255; };
export const POINTS = { start: 0x10, end: 0x13, loop: 0x16 }, LENGTH = 0x66;
export const isSub = (d) => !!(d[0x0a] & 1), sourceOf = (d) => d[9] & 63, bankOf = (d) => d[0x0d], topOf = (d) => d[0x0e], segsOf = (d) => d[0x0f], wordsOf = (d) => segsOf(d) * SEGMENT, waveAt = (d) => bankOf(d) * BANK + topOf(d) * SEGMENT, rateOf = (d) => (d[0x0b] ? 15000 : 30000);
/** Without a place in wave memory a tone is empty. The unit marks it with bank 4. */
export const isEmpty = (d) => bankOf(d) > 3 || !segsOf(d);
/** Points in words from the start of the tone. The unit keeps the length of the loop too, and works it out again itself. */
export function putPoint(d, k, v) { put24(d, POINTS[k], Math.max(0, Math.min(Math.max(0, wordsOf(d) - 1), v))); put24(d, LENGTH, Math.max(0, w24(d, POINTS.end) - w24(d, POINTS.loop))); }
function toneParams() {
  const T = make('common'), W = make('wave'), L = make('lfo'), F = make('tvf'), A = make('tva');
  const fact = (key, label, f, t) => W('Sample', 0, key, label, { readOnly: true, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d, ctx) => ({ options: [[0, isEmpty(d) ? '-' : f(d, ctx)]] }), generator: false, ...(t ? help(t) : {}) });
  const at = (k, label, t) => W('Points', POINTS[k], k, label, { max: 0x3ffff, input: 'number', get: (d) => w24(d, POINTS[k]), set: (d, v) => putPoint(d, k, v), generator: false, places: [[POINTS[k], 3], [LENGTH, 3]], ...help(t) });
  return [
    T('Tone', 0x47, 'level', 'Level'), T('Tone', 0x08, 'output', 'Output', { options: range(8, (i) => [i, `Out ${i + 1}`]), ...help('Used by patches with output Tone') }), T('Tone', 0x31, 'tvfOn', 'TVF', { options: onOff }), T('Tone', 0x32, 'bender', 'Pitch bender', { options: onOff }), T('Tone', 0x7d, 'after', 'Aftertouch', { options: onOff }),
    T('Pitch', 0x0c, 'key', 'Original key', { options: keys(12, 108), ...help('This key plays the sample at its own pitch. Keys more than two octaves above it are silent') }), T('Pitch', 0x69, 'follow', 'Pitch follow', { options: onOff, ...help('Off: all keys play the same pitch') }), T('Pitch', 0x24, 'shift', 'Pitch shift', sg(24)), T('Pitch', 0x25, 'fine', 'Fine tune', half), T('Pitch', 0x21, 'lfoPitch', 'LFO depth'),
    fact('kind', 'Tone', (d, ctx) => (isSub(d) ? `Sub tone of ${labelled(ctx, 'tone', sourceOf(d))}` : 'Original'), 'A sub tone plays the sample of another tone with its own settings'), fact('hz', 'Sampling rate', (d) => `${rateOf(d) / 1000} kHz`), fact('size', 'Memory', (d) => `${wordsOf(d).toLocaleString('en')} words`), fact('place', 'Wave bank', (d) => `${bankOf(d) & 2 ? 'II' : 'I'}-${bankOf(d) & 1 ? 'B' : 'A'}, from ${topOf(d) + 1} of 18`), fact('time', 'Lasts', (d) => `${((w24(d, POINTS.end) + 1 - w24(d, POINTS.start)) / rateOf(d)).toFixed(2)} s`, 'At its original key'),
    W('Points', 0x19, 'mode', 'Loop mode', { options: LOOPS.map((t, i) => [i, t]) }), at('start', 'Start', 'In words from the start of the sample'), at('loop', 'Loop start', 'In words from the start of the sample'), at('end', 'End', 'The last word, also of the loop'), W('Points', 0x58, 'loopTune', 'Loop tune', half),
    ...[['zoomTime', 0x55, 'Zoom time'], ['zoomLevel', 0x56, 'Zoom level']].map(([k, o, t]) => W('Screen of the unit', o, k, t, { options: range(5, (i) => [i, String(i + 1)]), generator: false, ...help('How its page Loop draws the wave') })),
    L('LFO', 0x20, 'wave', 'Waveform', { options: list('Sine', 'Peak hold'), ...help('Sin and P.H on the unit') }), L('LFO', 0x1c, 'rate', 'Rate'), L('LFO', 0x1e, 'delay', 'Delay'), L('LFO', 0x23, 'offset', 'Offset', half), L('LFO', 0x1d, 'sync', 'Key sync', { options: onOff }), L('LFO', 0x22, 'polarity', 'Polarity', { options: list('+', '-') }),
    F('Filter', 0x26, 'cutoff', 'Cutoff'), F('Filter', 0x27, 'resonance', 'Resonance'), F('Filter', 0x28, 'fFollow', 'Key follow', half), F('Filter', 0x2a, 'lfoTvf', 'LFO depth'), F('Filter', 0x2b, 'fDepth', 'Envelope depth'), F('Filter', 0x2c, 'fPolarity', 'Envelope polarity', { options: list('+', '-') }),
    F('Filter', 0x2d, 'fCurve', 'Level curve', { options: range(6, (i) => [i, String(i)]), ...help('Velocity to envelope depth') }), F('Filter', 0x2e, 'fKeyRate', 'Key to rate'), F('Filter', 0x2f, 'fVelRate', 'Velocity to rate'), ...envelope(F, 'Filter envelope', 'f', 0x6d, 0x6b, 0x6c), F('Screen of the unit', 0x30, 'fZoom', 'Zoom', { options: range(5, (i) => [i, String(i + 1)]), generator: false, ...help('How its page TVF draws the envelope') }),
    A('Amplifier', 0x1a, 'lfoTva', 'LFO depth'), A('Amplifier', 0x59, 'aCurve', 'Level curve', { options: range(6, (i) => [i, String(i)]), ...help('Velocity to level') }), A('Amplifier', 0x46, 'aKeyRate', 'Key to rate'), A('Amplifier', 0x48, 'aVelRate', 'Velocity to rate'), ...envelope(A, 'Amplifier envelope', 'a', 0x35, 0x33, 0x34), A('Screen of the unit', 0x6a, 'aZoom', 'Zoom', { options: range(5, (i) => [i, String(i + 1)]), generator: false, ...help('How its page TVA draws the envelope') }),
  ];
}

/** Voices of the eight parts for each choice of the voice allocation (VAL on its page PLAY). */
export const ALLOCATION = [null, null, [16], [14, 2], [12, 4], [12, 2, 2], [10, 6], [10, 4, 2], [10, 2, 2, 2], [8, 8], [8, 6, 2], [8, 4, 4], [8, 4, 2, 2], [8, 2, 2, 2, 2], [6, 6, 4], [6, 6, 2, 2], [6, 4, 4, 2], [6, 4, 2, 2, 2], [6, 2, 2, 2, 2, 2], [4, 4, 4, 4], [4, 4, 4, 2, 2], [4, 4, 2, 2, 2, 2], [4, 2, 2, 2, 2, 2, 2], [2, 2, 2, 2, 2, 2, 2, 2]];
/** How many parts have voices. */
export const partsOf = (d) => ALLOCATION[d[0x10]]?.length ?? PARTS;
export const BLOCK2 = 0x100, MIDI = 0x200, F = { tune: 0, voices: 0x10, channel: 0x11, patch: 0x19, shown: 0x2a, level: 0x2b, label: 0x33 }, X = { channel: 0x20, program: 0x28, bend: 0x30, mod: 0x38, hold: 0x40, after: 0x48, volume: 0x50, bendRange: 0x58, on: 0x61, device: 0x62, map: 0x63 };
function playParams() {
  const G = make('all'), N = make('programs'), channels = [...range(16, (c) => [c, String(c + 1)]), [16, 'Off']];
  const out = [
    G('Voices', F.voices, 'voices', 'Voice allocation', { options: ALLOCATION.map((l, i) => [i, l ? `${i - 1}: ${l.join(' ')}` : ['Last note priority', 'First note priority'][i]]), generator: false, ...help('The numbers are the voices of parts A to H. With a priority all parts share the 16 voices') }),
    G('Tuning', F.tune, 'tune', 'Master tune', half), G('Tuning', F.shown, 'shown', 'Keyboard shown', { options: range(8, (i) => [i, `Part ${'ABCDEFGH'[i]}`]), generator: false, ...help('The part whose keys its pages Split Disp and 8 Key Disp show') }),
  ];
  for (let i = 0; i < PARTS; i++) {
    const P = make(`p${i}`), k = 'ABCDEFGH'[i], sw = (at, key, label, more = {}) => P('Receive', MIDI + at + i, `${key}${k}`, label, { options: onOff, generator: false, ...more });
    out.push(P('Part', F.patch + i, `patch${k}`, 'Patch', { dynamic: (_d, ctx) => numbered(ctx, 'patch'), ...numbered(null, 'patch'), control: 'program' }), P('Part', F.channel + i, `channel${k}`, 'MIDI channel', { options: channels, places: [F.channel, BLOCK2 + F.channel, MIDI + X.channel].map((o) => [o + i, 1]), set: (d, v) => { d[F.channel + i] = v; d[BLOCK2 + F.channel + i] = v; d[MIDI + X.channel + i] = v; } }), P('Part', F.level + i, `level${k}`, 'Level'),
      sw(X.program, 'program', 'Program change'), sw(X.bend, 'bend', 'Pitch bend'), sw(X.bendRange, 'range', 'Bend range', help('Takes the bend range that comes over MIDI')), sw(X.mod, 'mod', 'Modulation'), sw(X.hold, 'hold', 'Hold'), sw(X.after, 'after', 'Aftertouch'), sw(X.volume, 'volume', 'Volume'));
  }
  for (let p = 0; p < PATCHES; p++) out.push(N(p < 16 ? 'Patches of block I' : 'Patches of block II', MIDI + X.map + p, `prog${p}`, numberOf('patch', p), { options: range(128, (v) => [v, String(v + 1)]), generator: false }));
  return out;
}
/** The programs of the patches, and the sections, columns and texts of the page Play. */
export const PROGRAMS = MIDI + X.map, TONE_SECTIONS = [['common', 'Tone'], ['wave', 'Sample'], ['tvf', 'Filter'], ['tva', 'Amplifier'], ['lfo', 'LFO']], PLAY_SECTIONS = [['programs', 'Program numbers']], PART_COLUMNS = [], partOn = (d, i) => d[F.channel + i] < 16;
export const TEXTS = [[F.label, 'I'], [BLOCK2 + F.label, 'II']].flatMap(([base, b]) => range(5, (l) => ({ length: 12, label: `Disk label ${b}, line ${l + 1}`, help: 'Letters, digits and signs. It is saved with the disk', at: (i) => base + 12 * l + i, places: [[base + 12 * l, 12]] })));
export const PATCH_PARAMS = patchParams(), TONE_PARAMS = toneParams(), PLAY_PARAMS = playParams();

// ------------------------------------------------------------------ new records, as the unit's own after it is switched on
const hex = (t) => t.split(/\s+/).filter(Boolean).map((x) => parseInt(x, 16));
export const rec = (size, ...l) => { const d = new Uint8Array(size); for (const [at, v, n = 1] of l) { const b = typeof v === 'string' ? hex(v) : [v]; for (let i = 0; i < n; i++) d.set(b, at + i * b.length); } return d; };
/** block: 0 or 1. Every key plays the first tone of the block. */
export const initPatch = (name = 'INIT PATCH', block = 0) => putName('patch', rec(PATCH, [0x0c, 2], [0x10, 0x40], [FIRST, 32 * block, 2 * KEYS], [0xed, 0x7f]), name);
export const initTone = (name = 'INIT TONE', i = 0) => putName('tone', rec(TONE, [9, `${i.toString(16)} 01 00 48 04`], [0x19, 2], [0x1c, '58 01'], [0x26, 0x7f], [0x2d, 2], [0x30, '02 01 01 01 02 7f 7f 7f'], [0x38, '7f 00', 7], [0x55, 4], [0x59, 2], [0x69, '01 02 01 02 7f 7f 7f'], [0x70, '7f 00', 6], [0x7c, '7f 01']), name);
export const initPlay = () => rec(PLAY, ...[0, BLOCK2].flatMap((b) => [[b + 4, 1], [b + F.channel, '00 01 02 03 04 05 06 07 00 01 02 03 04 05 06 07'], [b + F.level, 0x7f, 8], [b + F.label, 0x20, LABEL], [b + 0x6f, '01 00 00 00 01']]), [MIDI + 9, 1, 4], [MIDI + 0x10, '00 01 02 03 04 05 06 07', 3], [MIDI + X.program, 1, 32], ...range(PATCHES, (p) => [MIDI + X.map + p, p]));
/** What the program of the unit never looks at: kept as it came. */
export const SPARE = { patch: [0x0d, 0xeb, 0xee, ...range(12, (i) => 0xf4 + i)], tone: [0x1b, 0x1f, 0x29, 0x45, ...range(0x0a, (i) => 0x4b + i), 0x57, ...range(12, (i) => 0x5a + i), 0x7e, 0x7f] };

/** The tone d in the place of `there`: the sample and its points stay those of `there`. */
export function keepSample(d, there) { const o = Uint8Array.from(d); o.set(there.subarray(9, 0x0c), 9); o.set(there.subarray(0x0d, 0x19), 0x0d); o.set(there.subarray(LENGTH, LENGTH + 3), LENGTH); return o; }
/** A tone for a sample of `words` words at segment `top` of bank `bank` (0, 1: block I; 2, 3: block II). */
export function toneFor(name, i, { bank, top, words, rate = 30000, loop = null, key = 60, last = words - 1 }) {
  const d = initTone(name, i); d[0x0a] = 0; d[0x0b] = rate === 15000 ? 1 : 0; d[0x0c] = Math.max(12, Math.min(108, key)); d[0x0d] = bank; d[0x0e] = top; d[0x0f] = Math.ceil(words / SEGMENT); d[0x19] = loop ? (loop.alternate ? 1 : 0) : 2; d[0x47] = 127;
  put24(d, POINTS.start, 0); put24(d, POINTS.end, loop ? loop.end : last); put24(d, POINTS.loop, loop ? loop.start : 0); put24(d, LENGTH, w24(d, POINTS.end) - w24(d, POINTS.loop)); return d;
}
export const loopOf = (d) => { const start = w24(d, POINTS.loop), end = w24(d, POINTS.end); return d[0x19] < 2 && end > start && end < wordsOf(d) ? { start, end, ...(d[0x19] === 1 ? { alternate: true } : {}) } : null; };
/** The first free place for `segs` segments among the tones of one block: { bank, top }, or null. tones: their records. */
export function freePlace(tones, block, segs) {
  for (const bank of [2 * block, 2 * block + 1]) { const used = new Array(SEGMENTS).fill(false); for (const d of tones) if (!isEmpty(d) && bankOf(d) === bank) for (let k = 0; k < segsOf(d); k++) used[topOf(d) + k] = true; for (let t = 0; t + segs <= SEGMENTS; t++) if (used.slice(t, t + segs).every((v) => !v)) return { bank, top: t }; } return null;
}
/** Most segments that are free in one piece. */
export const mostFree = (tones, block) => { for (let n = SEGMENTS; n; n--) if (freePlace(tones, block, n)) return n; return 0; };

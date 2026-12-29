// Kawai XD-5 percussion synthesizer (1990), from its owner's manual and its "Wave list / MIDI data format" (docs/devices/kawai-xd5.md): waves, messages and
// the settings of singles, kits and output patches. A brother of the K4 (kawai-k4-common.js), with machine number 06H.
import { programList } from '../generic/program-list.js';

export const SIZES = { single: 94, kit: 452, output: 8 }, COUNTS = { single: 64, kit: 16, output: 16 }, KEYS = 88, FIRST_KEY = 21; // A-1 as the unit writes it
const words = (s) => s.split('|');
const KICKS = 'DRY KICK|DRY LITE KICK|ULTRA KICK|CAN KICK|BIG ROOM|SURDU|BOB KICK', SNARES = 'STWCOPEQ SN|JAZZ SN|7 MAPLE SN|RADIO SN|DEEP SN|COMPREGGAE|CLANK SN|POP SNARE|CAMEO SNARE|BOB SNARE|X STICK|BOB RIM', TOMS = 'POWER TOM 10|POWER TOM 12|POWER TOM 16|KITCHEN TOM HI|KITCHEN TOM LOW|PLANT TOM';
const CYMBALS = 'HH OPEN|HH CLOSED|HH FOOT|BOB HAT|SIDE CYMBAL|HEAVY EDGE|BELL|LIGHT EDGE', reversed = (s) => words(s).map((n) => `R ${n}`), body = (s) => words(s).map((n) => `B ${n}`);
/** The 256 waves; the unit shows numbers 1 to 256 and these names are Kawai's list. */
export const WAVES = [
  ...words('SINE|SINE 13|BRASS|SQUARE 1|RANDOM|E. PNO 1|E. BASS 1|AC. BASS 1|E. PNO 2|E. PNO 3|E. PNO 4|DBL. REED|SAWTOOTH|E. PNO 5|E. PNO 6|HARMONICS 1|E. BASS 2|E. BASS 3|BELL 1|E. PNO 7|CHIME 1|HARMONICS 2|CHIME 2|ORGAN MELLOW|ORGAN BRIGHT|HARMONICS 5|HIGH HARM 1|HIGH HARM 2|HARMONICS 4|HARMONICS 5|HIGH HARM 3|HIGH HARM 4|FRETLESS BASS|SQUARE 2|OCTAVE SQUARE|PULSE|AC. BASS 2|E. BASS 4|AC. BASS 3|BELL 2|PIANO|SUB WOOFER'),
  ...words(`${KICKS}|${SNARES}|${TOMS}|${CYMBALS}`), ...words('BOB CLAPS|THE SNAP|CONGA OPEN|CONGA SLAP|BOB TOM|BONGO|TIMBALE HI|TIMBALE LO|TABLA|TALKING DRUM|UDU|SLIT DRUM|WOOD BLOCK|XYLOPHONE|CLAVE|BOB CLAVE|CASTANET|COWBELL|AGOGO|BOB COWBELL|TAMBOURINE|TRIANGLE|WUHAN GONG|MARK CHIME|WHISTLE|CUICA|CABASA|SHAKER LOOP|SHAKER 1 SHOT|ANALOG MARACA'),
  ...words('BRASS HIT|TIMPANI|BASS|BOTTLE|ICE BELL|PIPE|NEW DOOR|CLICK|METAL HIT|GLASS MAX|WHITE NOISE'),
  ...reversed(`${KICKS}|${SNARES.replace('COMPREGGAE', 'COMPREGGAE SN')}|${TOMS}|${CYMBALS}`), ...reversed('BOB CLAPS|SNAP|CONGA OPEN|CONGA SLAP|BOB TOM|BONGO|TIMBALE HI|TIMBALE LO|TALKING DRUM|UDU|SLIT DRUM|WOOD BLOCK|XYLOPHONE|CLAVE|BOB CLAVE|CASTANET|COWBELL|AGOGO|BOB COWBELL|TAMBOURINE|WUHAN GONG|MARK CHIME|WHISTLE|CUICA|CABASA|SHAKER 1 SHOT|ANALOG MARACA|BRASS HIT|TIMPANI|BASS|ICE BELL|PIPE|NEW DOOR|CLICK|METAL HIT|GLASS MAX'),
  'SLIT DRUM REPEAT', 'WOOD BLOCK REPEAT', 'METAL HIT REPEAT',
  ...body('DRY KICK|DRY LITE KICK|ULTRA KICK|CAN KICK|BIG ROOM KICK|STWCOPEQ SN|JAZZ SN|7 MAPLE SN|RADIO SN|DEEP SN|COMPREGGAE|CLANK SN|POP SNARE|CAMEO SNARE|BOB SNARE|X STICK|POWER TOM 10|POWER TOM 12|POWER TOM 16|KITCHEN TOM HI|KITCHEN TOM LOW|PLANT TOM|SIDE CYMBAL|HEAVY EDGE|BELL|LIGHT EDGE|CONGA OPEN|CONGA SLAP|BONGO|TIMBALE LO|WUHANGONG|TIMPANI|ICE BELL|PIPE|NEW DOOR|METAL HIT'),
  ...words('SH DRY LITE KICK|SH RADIO SN|SH CLANK SN|SH POWER TOM 10|SH PLANT TOM|SH SIDE CYMBAL|RH DRY KICK|RH 7 MAPLE SN|RH HH OPEN'), ...Array.from({ length: 15 }, (_, i) => `OMNI ${i + 1}`), ...[1, 2, 3, 4].map((n) => `RANDOM NOISE ${n}`),
  'SP1 STANDARD A GROUP', 'SP2 STANDARD B GROUP', 'SP3 LATIN GROUP', 'SP4 HH GROUP',
];

// ------------------------------------------------------------------ messages: F0 40 <channel> <function> 00 06 s1 s2 ... F7
export const checksum = (b) => Array.from(b).reduce((a, x) => a + x, 0xa5) & 127;
export const channel = (ctx) => (ctx?.deviceId ?? 0) & 15;
const head = (ctx, fn) => [0xf0, 0x40, channel(ctx), fn, 0, 6];
const place = (object, card, i) => [(card ? 2 : 0) | (object === 'output' ? 1 : 0), (object === 'kit' ? 64 : 0) + i], withSum = (d) => { const b = Array.from(d, (x) => x & 127); return [...b, checksum(b)]; };
export const request = (object, card, i, ctx) => [...head(ctx, 0), ...place(object, card, i), 0xf7];
export const requestBank = (object, card, ctx) => [...head(ctx, 1), ...place(object, card, 0), 0xf7];
export const buildOne = (object, d, card, i, ctx) => [...head(ctx, 0x20), ...place(object, card, i), ...withSum(d), 0xf7];
export const buildBank = (object, list, card, ctx) => [...head(ctx, 0x21), ...place(object, card, 0), ...list.flatMap(withSum), 0xf7];
export const buildAll = (mem, card, ctx) => [...head(ctx, 0x22), card ? 2 : 0, 0, ...['single', 'kit', 'output'].flatMap((o) => mem[o].flatMap(withSum)), 0xf7];
/** One setting of the sound that plays. sel: a source, filter (0 and 2) or submix; a kit takes its key there. */
export const param = (p, v, ctx) => [...head(ctx, 0x10), p.num, p.key88 === undefined ? ((p.sel ?? 0) << 1) | (v >> 7) : p.key88, v & 127, 0xf7];
/** INT or EXT, then the program change: singles 0-63, kits of the unit 64-79, kits of the card 80-95. */
export const select = (object, card, i, ctx) => [[...head(ctx, 0x30), card ? 2 : 0, 0, 0xf7], [0xc0 | channel(ctx), object === 'kit' ? 64 + (card ? 16 : 0) + i : i]];

export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[4] === 0 && raw[5] === 6;
export const isRequest = (raw) => isOwn(raw) && raw[3] <= 2;
export const statusOf = (raw) => (isOwn(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
function split(object, card, b, from) {
  const n = SIZES[object] + 1, out = [];
  for (let i = 0; i * n < b.length; i++) { const x = b.subarray(i * n, i * n + n); if (checksum(x.subarray(0, n - 1)) !== x[n - 1]) return null; out.push({ object, card, slot: from + i, data: Uint8Array.from(x.subarray(0, n - 1)) }); }
  return out;
}
/** What a dump holds: [{object, card, slot, data}], or null when it is no whole dump. */
export function decode(raw) {
  if (!isOwn(raw) || raw[3] < 0x20 || raw[3] > 0x22 || raw[6] > 3) return null;
  const b = Uint8Array.from(raw).subarray(8, -1), card = raw[6] >> 1, object = raw[6] & 1 ? 'output' : raw[7] & 64 ? 'kit' : 'single', slot = raw[7] & 63, n = SIZES[object] + 1;
  if (raw[3] === 0x20) return b.length === n && slot < COUNTS[object] ? split(object, card, b, slot) : null;
  if (raw[3] === 0x21) return b.length === n * COUNTS[object] ? split(object, card, b, 0) : null;
  let at = 0; const parts = ['single', 'kit', 'output'].map((o) => { const len = (SIZES[o] + 1) * COUNTS[o], x = b.subarray(at, at + len); at += len; return x.length === len ? split(o, card, x, 0) : null; });
  return at === b.length && parts.every(Boolean) ? parts.flat() : null;
}

// ------------------------------------------------------------------ texts
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // C-2 is 0, as the unit writes it
export const slotText = (card, i) => `${card ? 'E' : 'I'}${'ABCD'[i >> 4]}-${(i & 15) + 1}`;
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, 10)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const putName = (d, t) => { const s = String(t ?? '').padEnd(10); for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i) & 127; return d; };
const signed = (v) => (v > 50 ? `+${v - 50}` : String(v - 50)), list = (l) => l.map((t, i) => [i, t]), ON = list(['Off', 'On']), SUBMIX = list([...'ABCDEFGH']), PITCH = Array.from({ length: 116 }, (_, n) => [n, noteName(n)]);
export const WAVE_LIST = WAVES.map((n, i) => [i, `${i + 1} ${n}`]);
const amount = { min: 0, max: 100, bits: 7 }, around = { ...amount, format: signed };
const output = { bits: 4, ...programList({ object: 'output', count: 16, label: (v) => String(v + 1) }), help: 'Where the submix channels go' };

// ------------------------------------------------------------------ settings. num: number of the setting in a message, sel: its source, filter or submix
const modeOf = (d) => d[13] & 3, NORM = (d) => (modeOf(d) === 0 ? { hidden: true } : {}), TWIN = (d) => (modeOf(d) === 1 ? {} : { hidden: true });
export function singleParams() {
  const C = (key, num, offset, label, group, x) => ({ key, section: 'common', group, label, offset, num, sel: 0, ...x });
  const common = [
    C('volume', 10, 10, 'Volume', 'Single', amount), C('output', 11, 11, 'Output patch', 'Single', { ...output, bits: 5 }), C('submix', 12, 12, 'Submix channel', 'Single', { bits: 3, options: SUBMIX }),
    C('mode', 13, 13, 'Source mode', 'Common', { bits: 2, options: list(['NORMAL', 'TWIN', 'DOUBLE']), relayout: true, help: 'NORMAL: sources 1 and 2, filter 1. TWIN: 3 and 4 also, through filter 2. DOUBLE: all four through filter 1. TWIN and DOUBLE play 8 notes' }),
    C('poly', 14, 13, 'Poly mode', 'Common', { shift: 2, bits: 2, options: list(['PLY1', 'PLY2', 'SOLO']), help: 'PLY1: a repeated note cuts off the one before. PLY2: it overlaps it. SOLO: one note at a time' }),
    C('am12', 15, 13, 'AM 1>2', 'Common', { shift: 4, bits: 1, options: ON, control: 'switch', help: 'Ring modulation: source 1 changes source 2' }), C('am34', 16, 13, 'AM 3>4', 'Common', { shift: 5, bits: 1, options: ON, control: 'switch', dynamic: NORM, help: 'Ring modulation: source 3 changes source 4' }),
    ...[0, 1, 2, 3].map((s) => ({ key: `on${s + 1}`, section: 'common', group: 'Sources on', label: `S${s + 1}`, offset: 14, shift: s, bits: 1, options: ON, control: 'switch', stored: true, ...(s > 1 ? { dynamic: NORM } : {}), help: 'No message for this one: it counts after Store' })),
    C('bendTime', 17, 15, 'Time', 'Auto bend', amount), C('bendDepth', 18, 16, 'Depth', 'Auto bend', { ...around, help: 'Where the pitch starts, for the sources with Auto bend on' }), C('bendVel', 19, 17, 'Velocity depth', 'Auto bend', around),
  ];
  const source = (s) => {
    const S = (key, num, offset, label, group, x) => ({ key: `s${s + 1}.${key}`, section: `s${s + 1}`, group, label, offset: offset + s, num, sel: s, ...x, ...(s > 1 ? { dynamic: (d, c) => (modeOf(d) === 0 ? { hidden: true } : x?.dynamic?.(d, c) ?? {}) } : {}) });
    return [
      S('wave', 21, 26, 'Wave', 'DCO', { options: WAVE_LIST, get: (d) => ((d[22 + s] & 1) << 7) | (d[26 + s] & 127), set: (d, v) => { d[22 + s] = v >> 7; d[26 + s] = v & 127; } }),
      S('coarse', 22, 30, 'Coarse', 'DCO', { bits: 6, min: 0, max: 48, format: (v) => (v > 24 ? `+${v - 24}` : String(v - 24)), help: 'Semitones, while Key track is on' }), S('fine', 25, 38, 'Fine', 'DCO', around),
      S('track', 23, 30, 'Key track', 'DCO', { shift: 6, bits: 1, options: ON, control: 'switch', relayout: true, help: 'Off: every key plays the Fixed key' }), S('fixed', 24, 34, 'Fixed key', 'DCO', { bits: 7, options: PITCH, dynamic: (d) => (d[30 + s] & 64 ? { hidden: true } : {}) }),
      S('bend', 26, 42, 'Auto bend', 'DCO', { shift: 1, bits: 1, options: ON, control: 'switch' }),
      S('delay', 20, 18, 'Delay', 'Source', { ...amount, help: 'Time before the source sounds. Source 1 sets it for filter 1 too, source 3 for filter 2' }), S('curve', 27, 42, 'Velocity curve', 'Source', { shift: 2, bits: 3, options: list(words('1|2|3|4|5|6|7|8')) }),
      S('level', 28, 46, 'Level', 'DCA', amount), S('attack', 29, 50, 'Attack', 'DCA', amount), S('decay', 30, 54, 'Decay', 'DCA', amount), S('sustain', 31, 58, 'Sustain', 'DCA', amount), S('release', 32, 62, 'Release', 'DCA', amount),
      S('velLevel', 33, 66, 'Velocity to level', 'DCA modulation', around), S('velDecay', 34, 70, 'Velocity to decay', 'DCA modulation', around),
    ];
  };
  const filter = (f) => {
    const F = (key, num, offset, label, group, x) => ({ key: `f${f + 1}.${key}`, section: `f${f + 1}`, group, label, offset: offset + f, num, sel: 2 * f, ...x, ...(f ? { dynamic: TWIN } : {}) });
    return [
      F('cutoff', 35, 74, 'Cutoff', 'DCF', amount), F('resonance', 36, 76, 'Resonance', 'DCF', { bits: 3, min: 0, max: 7, format: (v) => String(v + 1) }), F('velCutoff', 37, 78, 'Velocity to cutoff', 'DCF', around), F('envDepth', 38, 80, 'Envelope depth', 'DCF', around), F('envVel', 39, 82, 'Velocity to envelope', 'DCF', around),
      F('attack', 40, 84, 'Attack', 'DCF envelope', amount), F('decay', 41, 86, 'Decay', 'DCF envelope', amount), F('sustain', 42, 88, 'Sustain', 'DCF envelope', around), F('release', 43, 90, 'Release', 'DCF envelope', amount), F('velDecay', 44, 92, 'Velocity to decay', 'DCF envelope', around),
    ];
  };
  return [...common, ...[0, 1, 2, 3].flatMap(source), filter(0), filter(1)].flat();
}

export const keyAt = (k) => 12 + 5 * k;
export function kitParams(cardOf) {
  const singles = programList({ object: 'single', count: 64, label: (v) => slotText(cardOf(), v), bankOf: cardOf });
  const out = [{ key: 'volume', section: 'common', group: 'Kit', label: 'Volume', offset: 10, num: 55, sel: 0, ...amount }, { key: 'output', section: 'common', group: 'Kit', label: 'Output patch', offset: 11, num: 56, sel: 0, ...output }];
  for (let k = 0; k < KEYS; k++) {
    const K = (key, num, rel, label, x) => ({ key: `k${k}.${key}`, section: 'keys', group: 'Keys', label: `${noteName(FIRST_KEY + k)} ${label}`, offset: keyAt(k) + rel, num, key88: k, ...x });
    out.push(K('single', 57, 0, 'single', { bits: 6, control: 'list', ...singles }), K('level', 60, 2, 'level', { ...amount, control: 'number' }), K('pitch', 58, 3, 'pitch', { bits: 7, options: PITCH, control: 'list' }), K('tune', 59, 4, 'tune', { ...around, control: 'number' }), K('submix', 61, 1, 'submix', { bits: 3, options: SUBMIX, control: 'list' }));
  }
  return out;
}
const PANS = [...Array.from({ length: 15 }, (_, v) => [v, v === 7 ? 'Centre' : v < 7 ? `Right ${7 - v}` : `Left ${v - 7}`]), ...[1, 2, 3, 4, 5, 6].map((n) => [14 + n, `Individual ${n}`])];
export const outputParams = () => [...'ABCDEFGH'].map((c, i) => ({ key: `pan${c}`, group: 'Submix channels', label: c, offset: i, bits: 5, num: 62, sel: i, options: PANS }));

// ------------------------------------------------------------------ plain contents; the settings are ours, not the unit's
export function initSingle() {
  const d = putName(new Uint8Array(SIZES.single), 'NEW SINGLE'); d[10] = 100; d[14] = 1; d.fill(50, 16, 18);
  for (let s = 0; s < 4; s++) { d[26 + s] = 42; d[30 + s] = 64 | 24; d[34 + s] = 60; d[38 + s] = 50; d[46 + s] = s ? 0 : 100; d[54 + s] = 50; d[58 + s] = 100; d[62 + s] = 50; d[66 + s] = 50; d[70 + s] = 50; }
  for (let f = 0; f < 2; f++) { d[74 + f] = 100; for (const o of [78, 80, 82, 88, 92]) d[o + f] = 50; }
  return d;
}
export function initKit() { const d = putName(new Uint8Array(SIZES.kit), 'NEW KIT'); d[10] = 100; for (let k = 0; k < KEYS; k++) d.set([k & 63, 0, 100, 60, 50], keyAt(k)); return d; }
export const initOutput = () => new Uint8Array(SIZES.output).fill(7);

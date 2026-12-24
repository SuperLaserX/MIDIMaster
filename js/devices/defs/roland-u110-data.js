// Roland U-110: the layout of its patch, parts, program maps and setup, its tones and its messages, all from its own operating
// system (2.03; 2.00 is the same), run in an emulator. docs/devices/roland-u110.md.
//
//   00 01 00  the name being played, 01 14-1C its common settings        00 1p nn  setting nn of part p (one byte each)
//   01 00 00  setup, 12 bytes      01 01 00 / 01 02 00  the patch being played, 2 x 64 bytes
//   02 nn 00  patch memory, 64 patches in 128 blocks of 64 bytes         06 nn 00  program maps, 24 blocks of 64 bytes
//
// Blocks go as half bytes, the low half first; single settings as one plain byte. The device number is the unit's CTRL CHANNEL.
import { dt1, rq1, parseDt1 } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { CARDS as CARD_LIST, TYPES } from './roland-cm32p-tones.js';

export { TYPES };
export const MODEL = [0x23], PARTS = [0, 1, 2, 3, 4, 5];
export const PART = 16, HEAD = 20, PATCH = HEAD + 6 * PART, SLOT = 128, BLOCK = 64, PLACES = 64, SETUP = 12, MAP = 256, MAPS = 6 * MAP;
export const partAt = (p) => HEAD + p * PART;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const two = (n) => String(n).padStart(2, '0');
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);

// ------------------------------------------------------------------ tones
const names = (s) => s.split('|').map((x) => { const i = x.lastIndexOf(':'); return [x.slice(0, i), Number(x.slice(i + 1))]; });
/** The 99 internal tones, [name, type]: what a tone is called and how it plays, as the wave ROM lists them. */
export const TONES = names('A.PIANO 1:3|A.PIANO 2:3|A.PIANO 3:3|A.PIANO 4:3|A.PIANO 5:0|A.PIANO 6:2|A.PIANO 7:0|A.PIANO 8:2|A.PIANO 9:0|A.PIANO 10:2|E.PIANO 1:3|E.PIANO 2:0|E.PIANO 3:2|E.PIANO 4:0|E.PIANO 5:2|VIB 1:0|VIB 2:2|VIB 3:3|BELL 1:0|BELL 2:2|BELL 3:0|BELL 4:2|MARIMBA:0|A.GUITAR 1:0|A.GUITAR 2:2|A.GUITAR 3:1|A.GUITAR 4:1|A.GUITAR 5:4|E.GUITAR 1:4|E.GUITAR 2:0|E.GUITAR 3:0|E.GUITAR 4:2|SLAP 1:0|SLAP 2:2|SLAP 3:0|SLAP 4:2|SLAP 5:4|SLAP 6:4|SLAP 7:0|SLAP 8:2|SLAP 9:0|SLAP 10:2|SLAP 11:4|SLAP 12:4|FINGERED 1:0|FINGERED 2:2|PICKED 1:0|PICKED 2:2|FRETLESS 1:0|FRETLESS 2:2|AC.BASS:3|SYN.BASS 1:3|SYN.BASS 2:0|SYN.BASS 3:0|CHOIR 1:0|CHOIR 2:0|CHOIR 3:1|CHOIR 4:1|STRINGS 1:0|STRINGS 2:0|STRINGS 3:1|STRINGS 4:1|E.ORGAN 1:0|E.ORGAN 2:2|E.ORGAN 3:0|E.ORGAN 4:2|E.ORGAN 5:0|E.ORGAN 6:2|E.ORGAN 7:0|E.ORGAN 8:2|E.ORGAN 9:1|E.ORGAN 10:1|E.ORGAN 11:1|E.ORGAN 12:1|E.ORGAN 13:1|SOFT TP 1:0|SOFT TP 2:2|SOFT TP 3:0|TP / TRB 1:0|TP / TRB 2:0|TP / TRB 3:0|TP / TRB 4:0|TP / TRB 5:2|TP / TRB 6:1|SAX 1:0|SAX 2:0|SAX 3:0|SAX 4:2|SAX 5:1|BRASS 1:0|BRASS 2:0|BRASS 3:1|BRASS 4:1|BRASS 5:1|FLUTE 1:0|FLUTE 2:2|SHAKU 1:0|SHAKU 2:2|DRUMS:5');
export const LAST_TONE = TONES.length - 1;
/** The cards (SN-U110-01 is card 1) by the number the unit shows for them: [name, title, tones]. */
export const CARDS = new Map(CARD_LIST.flatMap((c) => {
  const u = /^SN-U110-(\d+)$/.exec(c[0]);
  return u ? [[Number(u[1]), c]] : c[0] === 'SN-MV30-01' ? [[31, c]] : c[0] === 'SN-MV30-02' ? [[30, c]] : []; // the numbers in the cards themselves
}));
export const MEDIA = upTo(32).map((n) => [n, n ? `${two(n)} ${CARDS.get(n)?.[1] || CARDS.get(n)?.[0] || ''}`.trim() : 'I Internal']);
export const tonesOf = (media) => (media ? CARDS.get(media)?.[2] : TONES) ?? null;
export const toneOf = (media, n) => tonesOf(media)?.[n] ?? null;
/** As the display writes it: I-02:A.PIANO 2, 08-01:FANTASIA. */
export const toneLabel = (media, n) => `${media ? two(media) : 'I'}-${two(n + 1)}${toneOf(media, n) ? `:${toneOf(media, n)[0]}` : ''}`;
const ALL_TONES = upTo(TONES.length).map((n) => [n, two(n + 1)]);
const INTERNAL = TONES.map(([t], n) => [n, `${two(n + 1)} ${t}`]);
/** The tones of a card by name; plain numbers for a card without a list. `now`: the value in use, always there. */
export function toneOptions(media, now) {
  const t = tonesOf(media);
  if (!t) return ALL_TONES;
  const out = media ? t.map(([x], n) => [n, `${two(n + 1)} ${x}`]) : INTERNAL;
  return now >= out.length ? [...out, [now, `${two(now + 1)} (not on this card)`]] : out;
}

// ------------------------------------------------------------------ output modes: the voices of outputs 1-6, as the display writes them
const SINGLE = '31|27 4|23 8|23 4 4|19 12|19 8 4|19 4 4 4|15 16|15 12 4|15 8 8|15 8 4 4|15 4 4 4 4|11 12 8|11 12 4 4|11 8 8 4|11 8 4 4 4|11 4 4 4 4 4|7 8 8 8|7 8 8 4 4|7 8 4 4 4 4'.split('|');
const PAIRS = '31|16 15|16 11 4|16 7 8|16 7 4 4|16 3 4 4 4|8 23|8 19 4|8 15 8|8 15 4 4|8 11 12|8 11 8 4|8 11 4 4 4|8 7 8 8|8 7 8 4 4'.split('|');
export const MODES = [...SINGLE.map((s) => s.split(' ')), ...PAIRS.flatMap((s) => { const [a, ...rest] = s.split(' '); return [[`L${a}`, `R${a}`, ...rest], [`M${a}`, `M${a}`, ...rest]]; })];
/** Chorus and tremolo sound only in the L/R modes. */
export const isStereo = (mode) => MODES[mode]?.[0][0] === 'L';

// ------------------------------------------------------------------ parameters
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEYS = upTo(128).map((n) => [n, `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`]);
export const CHANNELS = upTo(16).map((i) => [i, String(i + 1)]);
const BENDS = [-24, -12, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 12];
const ONOFF = list(['OFF', 'ON']);
export const G = { bas: 'Basic', levl: 'Level', pit: 'Pitch', lfo: 'LFO', out: 'Outputs', fx: 'Chorus and tremolo' };
const amount = (max) => ({ min: 0, max });
const plusMinus = (max, bias, more) => ({ min: -max, max, bias, format: signed, default: 0, ...more });
const FASTER = 'An offset to the tone\'s own envelope. Higher is faster.';
const outputs = (mode) => [...upTo(6).map((i) => { const w = MODES[mode]?.[i]; return [i, w ? `${i + 1} (${w})` : `${i + 1} (not in this mode)`]; }), [6, 'OFF']];

/** [number in the single message, key, label, card, byte, shift, bits, the rest]; in the order of the unit's pages. */
const FIELDS = [
  [0x02, 'media', 'Card', G.bas, 0, 0, 5, { options: MEDIA, relayout: true, help: 'By its number: SN-U110-05 is 05' }],
  [0x03, 'tone', 'Tone', G.bas, 1, 0, 8, { options: ALL_TONES }],
  [0x00, 'out', 'Output Asgn', G.bas, 11, 5, 3, { options: outputs(0), help: 'The number in brackets: how many voices this output has in the patch\'s output mode.' }],
  [0x01, 'ch', 'MIDI Rcv. Ch', G.bas, 2, 0, 4, { options: CHANNELS }],
  [0x15, 'pgm', 'Pgm Change', G.bas, 11, 3, 1, { options: ONOFF, default: 1, help: 'ON: a program change on this part\'s channel chooses its tone, through the map below.' }],
  [0x16, 'map', 'Pgm~Tone Map', G.bas, 11, 0, 3, { options: upTo(6).map((i) => [i, String(i + 1)]) }],
  [0x05, 'lo', 'Key Range Lo', G.bas, 3, 0, 8, { options: KEYS }],
  [0x06, 'hi', 'Key Range Hi', G.bas, 4, 0, 8, { options: KEYS, default: 127 }],
  [0x07, 'level', 'Part Level', G.levl, 5, 0, 8, { ...amount(127), default: 127 }],
  [0x08, 'velo', 'Velo Sens', G.levl, 6, 0, 4, { ...amount(15), default: 15 }],
  [0x0a, 'attack', 'Env Attack', G.levl, 7, 0, 4, plusMinus(7, 8, { help: FASTER })],
  [0x0b, 'release', 'Env Release', G.levl, 7, 4, 4, plusMinus(7, 8, { help: FASTER })],
  [0x09, 'cpLevel', 'Ch.Press Sens', G.levl, 6, 4, 4, { ...amount(15), help: 'Channel aftertouch to the level' }],
  [0x0c, 'coarse', 'Shift Crs.', G.pit, 8, 0, 8, plusMinus(12, 64, { help: 'Semitones' })],
  [0x0d, 'fine', 'Shift Fine', G.pit, 9, 0, 8, plusMinus(50, 64, { help: 'Cents' })],
  [0x04, 'bend', 'Bend Range', G.pit, 2, 4, 4, { ...amount(12), default: 2, help: 'Semitones' }],
  [0x17, 'detune', 'Detune Depth', G.pit, 10, 0, 4, { ...amount(15), default: 6, help: 'How far the two voices of a Detune tone lie apart' }],
  [0x18, 'ppPitch', 'P.Press Sens', G.pit, 10, 4, 4, { options: BENDS.map((v, i) => [i, signed(v)]), default: 8, help: 'Polyphonic aftertouch to the pitch, in semitones' }],
  [0x0e, 'rate', 'LFO Rate', G.lfo, 12, 0, 8, { ...amount(127), default: 50 }],
  [0x11, 'autoDepth', 'Auto Depth', G.lfo, 13, 0, 4, { ...amount(15), help: 'Vibrato that comes by itself' }],
  [0x0f, 'autoDelay', 'Auto Dlay Tim', G.lfo, 15, 4, 4, amount(15)],
  [0x10, 'autoRise', 'Auto Rise Tim', G.lfo, 14, 0, 4, amount(15)],
  [0x13, 'manDepth', 'Man Depth', G.lfo, 13, 4, 4, { ...amount(15), default: 4, help: 'Vibrato added by modulation (controller 1)' }],
  [0x12, 'manRise', 'Man Rise Time', G.lfo, 14, 4, 4, { ...amount(15), default: 2 }],
  [0x14, 'cpLfo', 'Ch.Press Sens', G.lfo, 15, 0, 3, { ...amount(7), help: 'Channel aftertouch to the vibrato' }],
  [0x19, 'ppLfo', 'P.Press Sens', G.lfo, 0, 5, 3, { ...amount(7), help: 'Polyphonic aftertouch to the vibrato' }],
];
const make = (key, label, group, offset, shift, bits, more, extra) => ({ key, label, group, offset, ...(shift || bits < 8 ? { shift, bits } : {}), default: 0, ...more, ...extra });
const field = ([number, key, label, group, byte, shift, bits, more], base, extra) => {
  const p = make(key, label, group, base + byte, shift, bits, more, { number, ...extra });
  const tone = (d) => [d[base] & 31, d[base + 1]];
  if (key === 'tone') p.dynamic = (d) => { const [m, n] = tone(d), t = toneOf(m, n); return { options: toneOptions(m, n), help: t ? `Type: ${TYPES[t[1]]}. ${[1, 2, 3].includes(t[1]) ? 'Two voices a note.' : ''}`.trim() : 'Numbers as on the card' }; };
  if (key === 'detune') p.dynamic = (d) => { const t = toneOf(...tone(d)); return { hidden: !!t && t[1] !== 2 }; };
  if (key === 'out') p.dynamic = (d, ctx) => { const all = d.length >= PATCH ? d : ctx?.data?.performance; return all ? { options: outputs(all[14]) } : {}; };
  return p;
};
export const partParams = FIELDS.map((f) => field(f, 0, {}));
const COMMON = [
  make('mode', 'Output Mode', G.out, 14, 0, 8, { options: MODES.map((m, i) => [i, `${i + 1}: ${m.join(' ')}`]), default: 21, relayout: true, help: 'Voices of outputs 1 to 6. L R: a stereo pair with chorus and tremolo. M M: the same on both, dry.' }, { number: 0x18 }),
  ...[['chRate', 'Chorus Rate', 15], ['chDepth', 'Chorus Depth', 16], ['trRate', 'Tremo. Rate', 17], ['trDepth', 'Tremo. Depth', 18]].map(([key, label, at], i) => make(key, label, G.fx, at, 0, 8, { ...amount(15), default: 7, dynamic: (d) => ({ help: isStereo(d[14]) ? 'For the parts on the L/R outputs' : 'Works only in an output mode with L and R' }) }, { number: 0x19 + i })),
].map((p) => ({ ...p, section: 'common' }));
export const patchParams = [...COMMON, ...PARTS.flatMap((p) => FIELDS.map((f) => { const x = field(f, partAt(p), { section: `part${p}`, part: p }); return { ...x, key: `p${p}_${x.key}` }; }))];

const bit = (key, label, group, n, more) => make(key, label, group, 0, n, 1, { options: ONOFF, default: 1, ...more });
export const setupParams = [
  make('tune', 'Mst. Tune', 'Tuning', 2, 0, 8, { signed: true, min: -99, max: 99, format: signed, help: 'Cents' }),
  make('ctrl', 'Ctrl Channel', 'MIDI', 1, 0, 8, { options: CHANNELS, default: 15, help: 'Program changes here choose patches 1-64. It is also the unit\'s SysEx device number (one less).' }),
  bit('cc', 'Ctrl Change', 'MIDI', 1), bit('pc', 'Pgm Change', 'MIDI', 2), bit('cp', 'Ch Pressure', 'MIDI', 3), bit('pp', 'Poly Press', 'MIDI', 6), bit('pb', 'Pitch Bender', 'MIDI', 4),
  bit('protect', 'Mem. Protect', 'Memory', 0, { default: 0, help: 'ON: the U-110 refuses new patches. Storing from here switches it off.' }),
  make('contrast', 'LCD Contrast', 'Display', 11, 0, 8, { ...amount(15), default: 10 }),
];
const mapGroup = (m, n) => `Map ${m + 1}: Pgm ${(n & ~15) + 1}-${(n | 15) + 1}`;
export const mapParams = upTo(6 * 128).flatMap((i) => {
  const at = 2 * i, m = i >> 7, n = i & 127, extra = { section: `map${m}_${n >> 6}`, block: at >> 6 }, group = mapGroup(m, n);
  return [
    make(`m${at}`, `Pgm ${n + 1} Card`, group, at, 0, 8, { options: MEDIA, relayout: true }, extra),
    { ...make(`t${at}`, `Pgm ${n + 1} Tone`, group, at + 1, 0, 8, { options: ALL_TONES }, extra), dynamic: (d) => ({ options: toneOptions(d[at] & 31, d[at + 1]) }) },
  ];
});
export const mapSections = upTo(12).map((i) => ({ key: `map${i >> 1}_${i & 1}`, label: `Map ${(i >> 1) + 1}: ${i & 1 ? '65-128' : '1-64'}` }));
/** Cards of 16 programs, a row each with card and tone. */
export const mapLayout = upTo(48).map((k) => ({
  group: mapGroup(k >> 3, 16 * (k & 7)), rows: upTo(16).map((i) => { const n = 16 * (k & 7) + i, at = 2 * (128 * (k >> 3) + n); return { label: `Pgm ${n + 1}`, keys: [`m${at}`, `t${at}`] }; }),
}));

// ------------------------------------------------------------------ data
const within = (d, params) => { for (const p of params) writeParam(d, p, readParam(d, p)); return d; };
const fill = (d, params) => { for (const p of params) writeParam(d, p, p.default ?? 0); return d; };
export const getName = (d) => String.fromCharCode(...d.slice(4, 14)).replace(/[^\x20-\x7d]/g, ' ').trimEnd();
export const withName = (d, text) => { const o = Uint8Array.from(d); for (let i = 0; i < 10; i++) o[4 + i] = (text.charCodeAt(i) || 32) & 0x7f; return o; };
/** What the panel offers for a name. */
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-/+*.,:;=!"#$%&\'()<>{}[]_?';
export const initPatch = () => { const d = withName(fill(new Uint8Array(PATCH), patchParams), 'INIT PATCH'); for (const p of PARTS) writeParam(d, patchParams.find((x) => x.key === `p${p}_out`), p ? 6 : 0), writeParam(d, patchParams.find((x) => x.key === `p${p}_ch`), p); return d; };
export const initPart = () => fill(new Uint8Array(PART), partParams);
export const initMaps = () => Uint8Array.from({ length: MAPS }, (_, i) => (i & 1 ? ((i % MAP) >> 1) % TONES.length : 0));
/** The bits not on the page: exclusive on (or nothing here works), the ROM player's mark off. Bytes 3-10: pages the panel remembers. */
export const cleanSetup = (d) => { const o = within(Uint8Array.from(d.slice(0, SETUP)), setupParams); o[0] = (o[0] | 0x20) & 0x7f; return o; };
export const initSetup = () => { const d = fill(new Uint8Array(SETUP), setupParams); d.set([1, 3, 0, 0, 12, 12, 13, 18], 3); return cleanSetup(d); };
export const cleanPatch = (d) => within(Uint8Array.from(d.slice(0, PATCH)), patchParams);
export const cleanPart = (d) => within(Uint8Array.from(d.slice(0, PART)), partParams);
export const cleanMaps = (d) => Uint8Array.from(d.slice(0, MAPS), (v, i) => (i & 1 ? Math.min(v, LAST_TONE) : v & 31));

// ------------------------------------------------------------------ messages
export const nib = (d) => Array.from(d).flatMap((b) => [b & 15, b >> 4]);
export const unnib = (d) => upTo(d.length >> 1).map((i) => (d[2 * i] & 15) | ((d[2 * i + 1] & 15) << 4));
export const write = (dev, addr, data) => dt1(MODEL, dev & 15, addr, Array.from(data));
export const ask = (dev, addr, size) => rq1(MODEL, dev & 15, addr, size === undefined ? 1 : ((size[0] << 14) | (size[1] << 7) | size[2]));
export const REQUEST = {
  setup: (dev) => ask(dev, [1, 0, 0], [0, 0, 32]), patch: (dev) => ask(dev, [1, 1, 0], [0, 2, 0]),
  memory: (dev) => ask(dev, [2, 0, 0], [1, 0, 0]), maps: (dev) => ask(dev, [6, 0, 0], [0, 24, 0]),
};
export const setupMsg = (dev, d) => write(dev, [1, 0, 0], nib(d.slice(0, SETUP)));
/** A patch in two messages; the 12 bytes after it in the unit's memory are left alone. */
const halves = (dev, a, b, d) => [write(dev, a, nib(d.slice(0, BLOCK))), write(dev, b, nib(d.slice(BLOCK, PATCH)))];
export const patchMsgs = (dev, d) => halves(dev, [1, 1, 0], [1, 2, 0], d);
export const placeMsgs = (dev, i, d) => halves(dev, [2, 2 * i, 0], [2, 2 * i + 1, 0], d);
export const mapMsg = (dev, block, d) => write(dev, [6, block, 0], nib(d.slice(block * BLOCK, (block + 1) * BLOCK)));
export const mapMsgs = (dev, d) => upTo(MAPS / BLOCK).map((b) => mapMsg(dev, b, d));
export const nameMsg = (dev, d) => write(dev, [0, 1, 0], nib(d.slice(4, 14)));
/** The byte of a single message: the value as it lies in its bits. */
const rawOf = (p, d) => (d[p.offset] >> (p.shift ?? 0)) & ((1 << (p.bits ?? 8)) - 1);
export const commonMsg = (dev, p, d) => write(dev, [0, 1, p.number], [rawOf(p, d) & 127]);
export const partMsg = (dev, part, p, d) => write(dev, [0, 0x10 + part, p.number], [rawOf(p, d) & 127]);
export const partMsgs = (dev, part, d) => partParams.map((p) => partMsg(dev, part, p, d));

export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12);
/** A message of the unit as {kind, dev, ...}: setup, temp (at), place (i, at), map (at), name, common / part (p, v); null for others. */
export function parse(raw) {
  if (!isOwn(raw) || raw[4] !== 0x12) return null;
  const m = parseDt1(raw, MODEL, 3);
  if (!m?.ok || !m.data.length) return null;
  const [a, b, c] = m.addr, dev = raw[2] & 15, d = Array.from(m.data);
  if (a === 0) {
    if (b === 1 && c === 0) return d.length === 20 ? { kind: 'name', dev, data: unnib(d) } : null;
    if (d.length !== 1) return null;
    const part = b - 0x10, p = b === 1 ? COMMON.find((x) => x.number === c) : part >= 0 && part < 6 ? partParams.find((x) => x.number === c) : null;
    return p ? { kind: b === 1 ? 'common' : 'part', dev, part, p, v: d[0] } : null;
  }
  if (c || d.length & 1 || d.length > 2 * BLOCK) return null;
  const data = unnib(d);
  if (a === 1 && b === 0) return data.length >= SETUP ? { kind: 'setup', dev, data: data.slice(0, SETUP) } : null;
  if (a === 1 && b < 3) return { kind: 'temp', dev, at: (b - 1) * BLOCK, data };
  if (a === 2) return { kind: 'place', dev, i: b >> 1, at: (b & 1) * BLOCK, data };
  if (a === 6 && b < MAPS / BLOCK) return { kind: 'map', dev, at: b * BLOCK, data };
  return null;
}
const put = (d, at, data, size) => { const o = Uint8Array.from(d); data.forEach((v, i) => { if (at + i < size) o[at + i] = v; }); return o; };
const putRaw = (d, offset, p, v) => { const o = Uint8Array.from(d), mask = ((1 << (p.bits ?? 8)) - 1) << (p.shift ?? 0); o[offset] = (o[offset] & ~mask) | ((v << (p.shift ?? 0)) & mask); return o; };
/** The patch being played after message x, or null when it is not about it. */
export function applyPatch(x, d) {
  if (!x || !d) return null;
  if (x.kind === 'temp') return cleanPatch(put(d, x.at, x.data, PATCH));
  if (x.kind === 'name') return put(d, 4, x.data, 14);
  if (x.kind === 'common') return cleanPatch(putRaw(d, x.p.offset, x.p, x.v));
  if (x.kind === 'part') return cleanPatch(putRaw(d, partAt(x.part) + x.p.offset, x.p, x.v));
  return null;
}
export const applyPart = (x, d, part) => {
  if (!x || !d) return null;
  if (x.kind === 'part') return x.part === part ? cleanPart(putRaw(d, x.p.offset, x.p, x.v)) : null;
  if (x.kind !== 'temp') return null;
  const whole = put(new Uint8Array(PATCH), partAt(part), d, PATCH), at = partAt(part);
  return cleanPart(put(whole, x.at, x.data, PATCH).slice(at, at + PART));
};
export const applyMaps = (x, d) => (x?.kind === 'map' && d ? cleanMaps(put(d, x.at, x.data, MAPS)) : null);

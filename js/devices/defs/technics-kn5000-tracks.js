// Technics SX-KN5000: the memories of the sequencer, the composer and the manual sequence pads (MSP), as the unit keeps them and sends
// them. Each has a head and a store of blocks of 256 bytes; the events of a track are a chain of blocks. No page code here.
// How it was found: docs/devices/technics-kn5000.md.
import * as D from './technics-kn5000-data.js';
import * as P from './technics-kn5000-params.js';
import * as I from './technics-kn5000-init.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { writeSmf } from '../../core/midi/smf.js';

const { A, AT } = D, word = (d, o) => d[o] | (d[o + 1] << 8), putWord = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const PPQ = 96;

// ------------------------------------------------------------------ the banks as dumps
/** The parts of a dump: address and number of bytes; the last part has the rest. */
const CUT = { sounds: [[A(0x38, 0, 0), 16], [A(0x38, 0, 0x10)]], msp: [[A(0x48, 0, 0), 32], [A(0x48, 0, 0x20), 736], [A(0x48, 2, 0)]], composer: [[A(0x50, 0, 0), 96], [A(0x50, 0, 0x60), 4960], [A(0x50, 0x27, 0x40)]], sequencer: [[A(0x60, 0, 0), 2048], [A(0x60, 0x10, 0), 20480], [A(0x61, 0x30, 0)]] };
/** What the unit takes as the size in a request. */
const ASK = { sounds: 16, msp: 32, composer: 96, sequencer: 2048 };
export const askBank = (kind) => D.ask(AT[kind], ASK[kind]);
export const bankBlocks = (kind, img) => { let at = 0; return CUT[kind].map(([addr, size]) => { const data = img.subarray(at, size ? at + size : img.length); at += data.length; return { addr, data }; }); };
const TOTAL = { sounds: () => 29354, msp: (d) => 16 * word(d, 0x1c), composer: (d) => 16 * word(d, 0x2e), sequencer: (d) => 0x5800 + 16 * word(d, 0x4e) };
/** A bank from the blocks of a dump, or null when a part is missing. */
export function bankOf(kind, blocks) {
  const parts = CUT[kind].map(([addr, size]) => blocks.find((b) => b.addr === addr && (!size || b.data.length === size))); if (parts.some((p) => !p)) return null;
  const img = new Uint8Array(parts.reduce((n, p) => n + p.data.length, 0)); let at = 0; for (const p of parts) { img.set(p.data, at); at += p.data.length; }
  return TOTAL[kind](img) === img.length ? img : null;
}
export const BANK_ADDRESSES = Object.fromEntries(Object.entries(CUT).map(([k, l]) => [k, l.map(([a]) => a)]));

// ------------------------------------------------------------------ chains of blocks
/** `at`: the first block; `base`: its number; events in the bytes `from` to `to` - 1; `ends`: the marks that end a track. */
const STORE = {
  sequencer: { at: 0x5800, base: 1, count: 1240, from: 5, to: 256, ends: [0x82, 0x84], free: 0 },
  composer: { at: 0x1400, base: 0, count: 340, from: 6, to: 255, ends: [0x83, 0x84], free: 0xffff, guard: 0x87 },
  msp: { at: 0x300, base: 0, count: 57, from: 6, to: 255, ends: [0x83, 0x84], free: 0xffff, guard: 0x87 },
};
export const NONE = 0xffff;
/** The bytes of a track without its end mark: { bytes, end }, or null when the chain is broken. */
export function readChain(kind, img, first) {
  const k = STORE[kind], out = []; let n = first;
  for (let steps = 0; n !== NONE && steps < k.count; steps++) {
    const o = k.at + 256 * (n - k.base); if (n < k.base || o + 256 > img.length || !(img[o] & 128)) return null;
    for (let i = k.from; i < k.to; i++) { const v = img[o + i]; if (k.ends.includes(v)) return { bytes: Uint8Array.from(out), end: v }; out.push(v); }
    n = word(img, o + 3);
  }
  return null;
}
const blocksFor = (kind, s) => { const k = STORE[kind]; return Math.ceil((s.bytes.length + 1) / (k.to - k.from)); };
function writeChain(kind, img, s, numbers) {
  const k = STORE[kind], room = k.to - k.from, all = Uint8Array.of(...s.bytes, s.end);
  numbers.forEach((n, i) => { const o = k.at + 256 * (n - k.base); img.fill(0, o, o + 256); img[o] = 128; putWord(img, o + 1, i ? numbers[i - 1] : k.free); putWord(img, o + 3, numbers[i + 1] ?? NONE); if (k.guard) { img[o + 5] = k.guard; img[o + 255] = k.guard; } img.set(all.subarray(i * room, (i + 1) * room), o + k.from); });
}
function freeBlock(kind, img, n) { const k = STORE[kind], o = k.at + 256 * (n - k.base); img.fill(0, o, o + 256); img.fill(255, o + 1, o + 5); img[o + 5] = k.guard; img[o + 255] = k.guard; }

// ------------------------------------------------------------------ events
const SIZES = { sequencer: { 9: 6, 0xb: 6, 0xc: 6, 0x80: 4, 0x85: 2, 0x86: 2, 0xd0: 3, 0xd1: 3, 0xd2: 4, 0xd3: 3 }, pattern: { 0x90: 6, 0x91: 8, 0xc0: 6, 0xd1: 3, 0xd2: 3, 0xd3: 3, 0xd4: 3, 0xd5: 3, 0xd6: 3, 0xd7: 3 } };
const sizeOf = (kind, st) => { const t = SIZES[kind === 'sequencer' ? kind : 'pattern']; return t[st] ?? t[st >> 4] ?? 0; };
/** The events of a track and its length: { events: [{ tick, bytes }], beats }, or null when a byte is not known. `bytes` has the position in its second byte. */
export function parseTrack(kind, bytes) {
  const events = []; let beats = 0;
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] === 0x81) { beats++; i++; continue; }
    const n = sizeOf(kind, bytes[i]); if (!n || i + n > bytes.length || bytes[i + 1] >= PPQ) return null; const b = bytes.slice(i, i + n); if (b.subarray(1).some((v) => v > 127)) return null;
    events.push({ tick: beats * PPQ + b[1], bytes: b }); i += n;
  }
  return { events, beats };
}
/** Back to bytes: in the order of time, a mark for each beat, at least `beats` long. */
export function buildTrack(events, beats = 0) {
  const out = []; let now = 0; for (const e of events.map((x, i) => [x, i]).sort((a, b) => a[0].tick - b[0].tick || a[1] - b[1]).map(([x]) => x)) { const b = Math.floor(e.tick / PPQ); while (now < b) { out.push(0x81); now++; } out.push(e.bytes[0], e.tick % PPQ, ...e.bytes.subarray(2)); }
  while (now < beats) { out.push(0x81); now++; } return Uint8Array.from(out);
}
/** Names of the wheels and controllers: status, name, centre, bytes. */
export const WHEELS = { sequencer: { 0xd2: ['Pitch bend', 0x2000, 16383], 0xd1: ['Modulation', 0, 127], 0xd3: ['Expression', 127, 127], 0xd0: ['After touch', 0, 127] }, pattern: { 0xd2: ['Pitch bend', 64, 127], 0xd1: ['Modulation', 0, 127], 0xd3: ['Sustain', 0, 127], 0xd4: ['Panning', 64, 127], 0xd5: ['Expression', 127, 127], 0xd6: ['After touch', 0, 127], 0xd7: ['Digital effect', 0, 127] } };
export const wheelsOf = (kind) => WHEELS[kind === 'sequencer' ? kind : 'pattern'];
/** An event for the shared list: a note { tick, note, vel, gate, sev, minor }, a wheel { tick, ctl, value }, or another one { tick, bytes }. */
export function toItem({ tick, bytes: b }) {
  if (b[0] >> 4 === 9) return { tick, note: b[2], vel: b[3], gate: b[4] + PPQ * b[5], st: b[0], ...(b.length === 8 ? { sev: b[6], minor: b[7] } : {}) };
  if (b[0] >> 4 === 0xd) return { tick, ctl: b[0], value: b.length === 4 ? b[2] | (b[3] << 7) : b[2] }; return { tick, bytes: b };
}
export const MAX_GATE = 127 * PPQ + PPQ - 1;
export function fromItem(kind, e) {
  if (e.note !== undefined) {
    const g = Math.max(1, Math.min(MAX_GATE, Math.round(e.gate))), rules = kind !== 'sequencer' && (e.sev || e.minor), st = kind === 'sequencer' ? e.st ?? 0x98 : rules ? 0x91 : 0x90;
    return { tick: e.tick, bytes: Uint8Array.of(st, 0, e.note & 127, Math.max(1, e.vel & 127), g % PPQ, Math.floor(g / PPQ), ...(rules ? [e.sev ?? 0, e.minor ?? 0] : [])) };
  }
  if (e.ctl !== undefined) return { tick: e.tick, bytes: kind === 'sequencer' && e.ctl === 0xd2 ? Uint8Array.of(e.ctl, 0, e.value & 127, e.value >> 7) : Uint8Array.of(e.ctl, 0, e.value & 127) }; return { tick: e.tick, bytes: e.bytes };
}
/** What a note does when the chord is not a major one: low bits semitones, bit 4 down, bit 5 no sound. */
export const RULES = [...Array.from({ length: 13 }, (_, i) => i - 6).map((v) => [v < 0 ? 16 - v : v, v ? `${v > 0 ? '+' : ''}${v}` : '0']), [32, 'No sound']];

// ------------------------------------------------------------------ settings in a track of the sequencer
const MASK = (p) => ((2 ** (p.bits ?? 8) - 1) << (p.shift ?? 0)) & 255, PLACES = new Map(), EMPTY = I.initPanel();
for (const [s, { at, size }] of Object.entries(D.SECTIONS)) for (let i = 0; i < size; i++) PLACES.set(at + i, [Number(s), i]);
const now = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), wide = (p) => p.size === 2 && !p.littleEndian;
/** What a settings event sets: section, byte, value, mask (values of two bytes have no mask). */
export function settingOf(b) { const x = b[0] & 15, two = b[0] >> 4 === 0xc; return { section: b[2] | (x & 4 ? 128 : 0), byte: b[3], value: b[4] | (x & 1 ? 128 : 0), ...(two ? { low: b[5] } : { mask: b[5] | (x & 2 ? 128 : 0) }) }; }
const settingBytes = (kind, s) => Uint8Array.of(kind | (s.value & 128 ? 1 : 0) | ((s.mask ?? 0) & 128 ? 2 : 0) | (s.section & 128 ? 4 : 0), 0, s.section & 127, s.byte, s.value & 127, (s.low ?? s.mask) & 127);
/** The settings of the Panel page that an event sets: [{ p, value }]. A panel with the event's bytes shows the texts. */
export function settingsIn(b) {
  if (![0xb, 0xc].includes(b[0] >> 4)) return []; const s = settingOf(b), base = D.SECTIONS[s.section]; if (!base || s.byte >= base.size) return [];
  if (s.section === 0x9a) return s.byte > 3 && s.byte < 20 && s.mask === 127 ? [{ p: { key: 'trackBend', label: `Bend range of track ${s.byte - 3}`, min: 0, max: 12 }, value: s.value & 127, bend: true }] : [];
  const o = base.at + s.byte, d = EMPTY.slice(); d[o] = s.value; if (s.low !== undefined) d[o + 1] = s.low;
  return P.PANEL.filter((p) => p.offset === o && !p.get && (s.low !== undefined ? wide(p) : (p.size ?? 1) === 1 && (MASK(p) & s.mask) === MASK(p))).map((p) => { const q = now(p, d); return { p: q, value: readParam(d, q) }; }).filter(({ p }) => !p.hidden);
}
/** The event with one of its settings changed. */
export function withSetting(b, { p, bend }, v) {
  const s = settingOf(b); if (bend) return settingBytes(0xb0, { ...s, value: v }); const d = EMPTY.slice(), o = D.SECTIONS[s.section].at + s.byte; d[o] = s.value; if (s.low !== undefined) d[o + 1] = s.low; writeParam(d, p, v);
  return s.low !== undefined ? settingBytes(0xc0, { ...s, value: d[o], low: d[o + 1] }) : settingBytes(0xb0, { ...s, value: d[o] });
}
/** A new event for a setting of the Panel page. */
export function newSetting(p, v) { const d = EMPTY.slice(), [section, byte] = PLACES.get(p.offset); writeParam(d, now(p, d), v); return wide(p) ? settingBytes(0xc0, { section, byte, value: d[p.offset], low: d[p.offset + 1] }) : settingBytes(0xb0, { section, byte, value: d[p.offset] & MASK(p), mask: MASK(p) }); }
/** The settings that can be added: a track of the unit takes these for its own part. */
export const TRACK_SETTINGS = P.PANEL.filter((p) => /^(right[12]|left|part\d+)(Sound|Volume|Pan|Reverb|Dsp|Shift|Tuning)$/.test(p.key) && !p.get);
export const newTempo = (bpm) => Uint8Array.of(0x80, 0, bpm & 127, bpm >> 7), tempoOf = (b) => b[2] | (b[3] << 7);

// ------------------------------------------------------------------ the sequencer: ten songs of sixteen tracks
export const SONGS = 10, TRACKS = 16, SONG_NAME = 16;
export const TRACK_PARTS = [[0, 'Right 1'], [2, 'Right 2'], [1, 'Left'], [0xb, 'Part 4'], [8, 'Part 5'], [9, 'Part 6'], [0xa, 'Part 7'], ...[8, 9, 10, 11].map((n, i) => [3 + i, `Part ${n}`]), [7, 'Part 12'], ...[13, 14, 15, 16].map((n, i) => [0x11 + i, `Part ${n}`]), [0xc, 'Drums'], [0xd, 'Chord'], [0xe, 'Auto play chord'], [0xf, 'Control'], [0x10, 'Rhythm']];
/** The key of the part on the Panel page, for its settings. */
export const partKey = (code) => { const name = TRACK_PARTS.find(([v]) => v === code)?.[1]; return D.PARTS.find((p) => p.label === name)?.key ?? null; };
const songs = (img, n) => (img[0xc7] === n ? [0, 0x800 * (n + 1)] : [0x800 * (n + 1)]), heads = Array.from({ length: SONGS + 1 }, (_, i) => i * 0x800);
/** The song that the unit has open is also in the first 2048 bytes, and those are the newest. */
export function songOf(img, n) {
  const o = songs(img, n)[0]; return { name: Array.from(img.subarray(o + 0x100, o + 0x110), (c) => (c === 95 ? ' ' : String.fromCharCode(c))).join('').trim(), on: word(img, o + 0x1e),
    tracks: Array.from({ length: TRACKS }, (_, t) => { const p = o + 0xd0 + 3 * t, used = !!(img[p] & 128), first = word(img, p + 1), s = used ? readChain('sequencer', img, first) : { bytes: new Uint8Array(0), end: 0x82 }; return { part: img[o + 0x20 + t], used, stream: s, parsed: s && parseTrack('sequencer', s.bytes) }; }) };
}
export const songNamed = (img, n, text) => { const d = img.slice(); for (const o of songs(d, n)) for (let i = 0; i < SONG_NAME; i++) d[o + 0x100 + i] = text.charCodeAt(i) || 95; return d; };
export const withPart = (img, n, t, part) => { const d = img.slice(); for (const o of songs(d, n)) d[o + 0x20 + t] = part; return d; };
/** All tracks in one store, in the order of the songs, as the unit packs them; null when they do not fit. Blocks 1 and 2 belong to no song. */
export function withTracks(img, change) {
  const all = []; for (let n = 0; n < SONGS; n++) songOf(img, n).tracks.forEach((x, t) => { const c = change(n, t), s = c === undefined ? (x.used ? x.stream : null) : c; if (s === null && x.used && c === undefined) all.push({ n, t, broken: true }); else if (s) all.push({ n, t, s }); else all.push({ n, t }); });
  const used = 2 + all.reduce((k, x) => k + (x.s ? blocksFor('sequencer', x.s) : 0), 0); if (used > STORE.sequencer.count) return null;
  const d = new Uint8Array(0x5800 + 256 * used); d.set(img.subarray(0, 0x5a00)); let next = 3;
  for (const { n, t, s } of all) { let first = NONE, last = NONE, end = 5; if (s) { const numbers = Array.from({ length: blocksFor('sequencer', s) }, () => next++); writeChain('sequencer', d, s, numbers); first = numbers[0]; last = numbers.at(-1); end = 5 + (s.bytes.length % 251); } for (const o of songs(d, n)) { const p = o + 0xd0 + 3 * t; d[p] = (d[p] & 127) | (s ? 128 : 0); putWord(d, p + 1, first); putWord(d, o + 0x78 + 2 * t, last); d[o + 0x98 + t] = end; } }
  for (const o of heads) { putWord(d, o + 0xaf, used < 1240 ? used + 1 : NONE); putWord(d, o + 0xb1, 1240 - used); } putWord(d, 0x4e, used * 16); return d;
}
/** A song as a MIDI file: notes, wheels and tempo, a track each. The parts play on the channels 1 to 16 in the order of the tracks. */
export function songFile(img, n) {
  const song = songOf(img, n), tracks = []; let tempo = 500000;
  song.tracks.forEach((x, t) => {
    if (!x.used || !x.parsed) return; const events = [];
    for (const e of x.parsed.events) { const i = toItem(e); if (i.note !== undefined) events.push({ tick: i.tick, bytes: [0x90 | t, i.note, i.vel] }, { tick: i.tick + i.gate, bytes: [0x80 | t, i.note, 64] }); else if (i.ctl !== undefined) events.push({ tick: i.tick, bytes: i.ctl === 0xd2 ? [0xe0 | t, i.value & 127, i.value >> 7] : i.ctl === 0xd0 ? [0xd0 | t, i.value] : [0xb0 | t, i.ctl === 0xd1 ? 1 : 11, i.value] });
      else if (e.bytes[0] === 0x80 && tempoOf(e.bytes)) { const us = Math.round(6e7 / tempoOf(e.bytes)); if (!i.tick) tempo = us; else events.push({ tick: i.tick, bytes: [0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255] }); } }
    if (events.length) tracks.push({ name: `${t + 1} ${TRACK_PARTS.find(([v]) => v === x.part)?.[1] ?? ''}`.trim(), events: events.sort((a, b) => a.tick - b.tick) });
  });
  return writeSmf({ ppq: PPQ, tempo, tracks });
}

// ------------------------------------------------------------------ the composer: three memories of ten patterns, five parts each
export const PATTERN_KINDS = ['Variation 1', 'Variation 2', 'Variation 3', 'Variation 4', 'Intro 1', 'Intro 2', 'Fill in 1', 'Fill in 2', 'Ending 1', 'Ending 2'];
export const PATTERNS = Array.from({ length: 30 }, (_, i) => (i < 12 ? `${'ABC'[i >> 2]}  ${PATTERN_KINDS[i & 3]}` : `${'ABC'[((i - 12) / 6) | 0]}  ${PATTERN_KINDS[4 + ((i - 12) % 6)]}`));
export const PATTERN_PARTS = ['Drums', 'Bass', 'Accomp 1', 'Accomp 2', 'Accomp 3'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], patternAt = (n) => 0x60 + 96 * n;
export const SIGNATURES = [...[1, 2, 3, 4].map((n) => `${n}/2`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}/4`), ...[1, 2, 3, 4].map((n) => `${n}/8`)].map((t, i) => [i, t]);
/** The settings of a pattern: key, name, byte in its entry, list or range. */
export const PATTERN_SETTINGS = [
  { key: 'measures', label: 'Measures', offset: 0x0d, min: 1, max: 16, add: 1 }, { key: 'signature', label: 'Time signature', offset: 0x0c, options: SIGNATURES },
  { key: 'key', label: 'Key', offset: 0x0e, mask: 15, options: [...NOTES.map((n, i) => [i, n]), [12, 'Disable']] }, { key: 'chord', label: 'Chord', offset: 0x0e, mask: 16, options: [[0, 'Major'], [16, 'Minor']] },
  { key: 'bass', label: 'Bass type', offset: 0x0e, mask: 64, options: [[0, 'Normal'], [64, '7th']] }, { key: 'accomp', label: 'Accomp type', offset: 0x0e, mask: 32, options: [[0, 'Normal'], [32, '7th']] },
];
/** The settings of a part: the sound, its panning and the pitch point (the highest key before the chord goes an octave down). */
export const PART_SETTINGS = [{ key: 'sound', label: 'Sound' }, { key: 'pan', label: 'Panning', at: 2, min: 0, max: 127 }, { key: 'point', label: 'Pitch point', at: 5, options: NOTES.map((n, i) => [i, n]) }];
export const partAt = (n, p) => patternAt(n) + [0x18, 0x20, 0x28, 0x30, 0x38][p];
export const patternName = (img, n) => D.nameOf(img, patternAt(n) + 0x40);
export const renamed = (img, at, text) => { const d = img.slice(); D.putName(d, text, at); return d; };
export const patternNameAt = (n) => patternAt(n) + 0x40;
export function patternSetting(img, n, s, v) { const o = patternAt(n) + s.offset; if (v === undefined) { const x = img[o] & (s.mask ?? 255); return s.key === 'key' ? Math.min(12, x) : x + (s.add ?? 0); } const d = img.slice(); d[o] = (d[o] & ~(s.mask ?? 255)) | (v - (s.add ?? 0)); return d; }
export const patternTrack = (img, n, p) => { const s = readChain('composer', img, word(img, patternAt(n) + [0, 4, 6, 8, 10][p])); return s && { stream: s, parsed: parseTrack('composer', s.bytes) }; };
/** The composer with one track changed, packed as the unit packs it: each track starts in its own block, the rest from block 150 on. Null when full. */
export function withPattern(img, n, p, s) {
  const list = Array.from({ length: 150 }, (_, i) => (i === 5 * n + p ? s : readChain('composer', img, i))); if (list.some((x) => !x)) return undefined;
  const used = list.reduce((k, x) => k + blocksFor('composer', x), 0); if (used > STORE.composer.count) return null; const total = Math.ceil((0x1400 + 256 * used) / 1024) * 1024;
  const d = new Uint8Array(total); d.set(img.subarray(0, 0x1400)); for (let i = used; 0x1400 + 256 * i < total; i++) freeBlock('composer', d, i); let next = 150;
  list.forEach((x, i) => writeChain('composer', d, x, [i, ...Array.from({ length: blocksFor('composer', x) - 1 }, () => next++)])); putWord(d, 0x2e, total / 16); return d;
}
/** Beats in a measure (the unit marks each beat of the signature, whatever its note value), and in the whole pattern. */
export const signatureBeats = (img, n) => { const c = img[patternAt(n) + 0x0c]; return c < 4 ? c + 1 : c < 12 ? c - 3 : c - 11; };
export const patternBeats = (img, n) => patternSetting(img, n, PATTERN_SETTINGS[0]) * signatureBeats(img, n);
/** After a change of the measures or the signature: all five tracks as long as the pattern. */
export function fitPattern(img, n) { const beats = patternBeats(img, n); let d = img; for (let p = 0; p < 5 && d; p++) { const t = patternTrack(d, n, p); if (!t?.parsed) return undefined; d = withPattern(d, n, p, { bytes: buildTrack(t.parsed.events.filter((e) => e.tick < beats * PPQ), beats), end: t.stream.end }); } return d; }

// ------------------------------------------------------------------ the pads: two user banks of six, and two banks of pads from anywhere
export const PADS = 12, PAD_BANKS = P.MSP_BANKS.map((t, i) => [i, t]);
export const padAt = (n) => 0x20 + 16 * n, padText = (n) => `User ${n < 6 ? 1 : 2}, pad ${(n % 6) + 1}`;
export const PAD_NAMES = [['Compile bank 1', 0x240], ['Compile bank 2', 0x250], ['User bank 1', 0x280], ['User bank 2', 0x290]];
export const compileAt = (bank, pad) => 0x200 + 16 * bank + 2 * pad;
export const PAD_SETTINGS = [{ key: 'mode', label: 'Play mode', at: 0, mask: 16, options: [[16, 'Sync to rhythm'], [0, 'Instant start']] }, { key: 'sound', label: 'Sound' }, { key: 'pan', label: 'Panning', at: 12, min: 0, max: 127 }, { key: 'dig', label: 'Digital effect', at: 13, flag: true }, { key: 'sus', label: 'Sustain', at: 14, flag: true }];
export const padTrack = (img, n) => { const o = padAt(n); if (!(img[o] & 1)) return { stream: null, parsed: { events: [], beats: 0 } }; const s = readChain('msp', img, word(img, o + 3)); return s && { stream: s, parsed: parseTrack('msp', s.bytes) }; };
export function withPad(img, n, s) {
  const list = Array.from({ length: PADS }, (_, i) => (i === n ? s : padTrack(img, i)?.stream)); if (list.some((x) => x === undefined)) return undefined;
  const used = list.reduce((k, x) => k + (x ? blocksFor('msp', x) : 0), 0); if (used > STORE.msp.count) return null; const total = Math.ceil((0x400 + 256 * used) / 1024) * 1024, d = new Uint8Array(total); d.set(img.subarray(0, 0x300));
  for (let i = used; 0x300 + 256 * i < total && i < STORE.msp.count; i++) freeBlock('msp', d, i); let next = 0;
  list.forEach((x, i) => { const o = padAt(i); d[o] = (d[o] & 0xfe) | (x ? 1 : 0); let first = NONE; if (x) { const numbers = Array.from({ length: blocksFor('msp', x) }, () => next++); writeChain('msp', d, x, numbers); first = numbers[0]; } putWord(d, o + 3, first); }); putWord(d, 0x1c, total / 16); return d;
}
/** Sounds in an entry of a pattern or a pad: number and bank, as the lists of the Panel page have them. */
export const soundIn = (img, o) => (img[o] << 8) | img[o + 1], withSound = (img, o, v) => { const d = img.slice(); d[o] = v >> 8; d[o + 1] = v & 255; return d; };
export const roomLeft = (kind, img) => { const k = STORE[kind]; let used = 0; for (let o = k.at; o + 256 <= img.length; o += 256) if (img[o] & 128) used++; return [used, k.count]; };

// ------------------------------------------------------------------ plain banks for the demo unit, made here
export function initComposer() {
  const d = new Uint8Array(0xac00); d.set([0x48, 0, 0x4b]); d.set([1, 1, 1, 1, 2, 2, 2, 2], 0x15); putWord(d, 0x2e, d.length / 16);
  for (let n = 0; n < 30; n++) { const o = patternAt(n); [0, 4, 6, 8, 10].forEach((w, p) => putWord(d, o + w, 5 * n + p)); d.set([7, 3, 0x20], o + 0x0c); for (let p = 0; p < 5; p++) d.set([p ? 40 : 240, 0, 64, 0, 80, p ? 6 : 0, 127], partAt(n, p)); D.putName(d, PATTERNS[n].replace(/^(.)  /, '$1 ').toLowerCase(), patternNameAt(n)); for (let p = 0; p < 5; p++) writeChain('composer', d, { bytes: buildTrack([], 16), end: 0x83 }, [5 * n + p]); }
  for (let i = 150; 0x1400 + 256 * i < d.length; i++) freeBlock('composer', d, i); return d;
}
export function initMsp() {
  const d = new Uint8Array(1024); d.set([0x48, 0, 0x4b]); putWord(d, 0x1c, 64); for (let n = 0; n < PADS; n++) d.set([16, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 127, 64], padAt(n)); for (const [t, at] of PAD_NAMES) D.putName(d, t, at); freeBlock('msp', d, 0); return d;
}
export function initSequencer() {
  const d = new Uint8Array(0x5a00);
  for (const o of heads) {
    d.set([0x5a, 0x5a, 0x5a, 0x5a, 0, 1, 8, 0, 12], o); d.set([1, 0x2e, 0, 0x20, 5], o + 0x17); d.set([0, 2, 1, 13, 15, 16, 12, 11, 8, 9, 10, 3, 4, 5, 6, 7, ...Array(16).fill(16)], o + 0x20);
    d.fill(255, o + 0x78, o + 0x98); d.fill(5, o + 0x98, o + 0xa8); putWord(d, o + 0xaf, 3); putWord(d, o + 0xb1, 1238); for (let t = 0; t < 16; t++) putWord(d, o + 0xd1 + 3 * t, NONE); d.fill(95, o + 0x100, o + 0x110); d.set([255, 255, 1], o + 0x110);
  }
  putWord(d, 0x4e, 32); d[0x5800] = d[0x5900] = 128; for (const o of [0x5800, 0x5900]) { putWord(d, o + 3, NONE); d[o + 5] = 0x82; } return d;
}

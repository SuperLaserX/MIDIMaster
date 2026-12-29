// Yamaha DTX502: its transfer messages (model 18, group 64) and what they carry: user waves (WAV), songs (MIDI files), user kits with what they use, and
// the whole memory. Found in its operating system 1.30 and run there in an emulator (docs/devices/yamaha-dtx502.md). No DOM.
//
// A transfer: "session on", a start message with number, size and name, the bytes in packets of 1680 (seven to eight bytes, a number and a checksum), each
// answered, "finished", and "session off", which makes the unit keep everything. Deleting messages exist (03) and are never sent: BLOCKED.
import { readAudio } from '../../core/sample/file.js';
import { mono, resample, peak, normalize } from '../../core/sample/edit.js';
import { F, keep, layerAt, readValue, writeValue } from './yamaha-dtx502-params.js';
import { SOURCES, USER_SONGS, WAVES, PRESET_KITS } from './yamaha-dtx502-labels.js';

const HEAD = [0xf0, 0x43, 0x10, 0x7f, 0x18, 0x64], PACKET = 0x690, WAIT = 5000, SAVING = 30000;
export const BLOCKED = 3, ROOM = 0x100000, FILE_COUNT = 110, NAME_MOST = 40;
const n14 = (v) => [v >> 7 & 127, v & 127], n28 = (v) => [v >> 21 & 127, v >> 14 & 127, v >> 7 & 127, v & 127], num = (b, at, n = 2) => Array.from(b.slice(at, at + n)).reduce((a, x) => a * 128 + x, 0);
/** Seven bytes as eight: first their highest bits, that of the first byte highest. */
export function pack(d) { const o = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); o.push(g.reduce((a, x, k) => a | (x >> 7) << (6 - k), 0), ...g.map((x) => x & 127)); } return o; }
export function unpack(d) { const o = []; for (let i = 0; i < d.length; i += 8) for (let k = 1; k < 8 && i + k < d.length; k++) o.push(d[i + k] | (d[i] >> (7 - k) & 1) << 7); return Uint8Array.from(o); }
export const message = (a, b, ...data) => Uint8Array.from([...HEAD, a, b, ...data.flat(), 0xf7]);
/** An answer of the unit: { a, b, data }, or null. */
export const parse = (raw) => (raw?.length >= 9 && HEAD.every((v, i) => raw[i] === v) ? { a: raw[6], b: raw[7], data: raw.slice(8, raw.length - 1) } : null);
export const textOf = (d) => { const e = d.indexOf(0); return String.fromCharCode(...d.subarray(0, e < 0 ? d.length : e)); };
/** One packet: { no, data }, or null when its count or checksum is wrong. */
export function parsePacket(m) { const n = num(m.data, 0), body = m.data.slice(2); if (body.length !== n + 1 || body.reduce((a, x) => a + x, 0) & 127) return null; return { no: body[0], data: unpack(body.slice(1, n)) }; }
export function packet(b, no, bytes) { const body = [no & 127, ...pack(bytes)]; return message(2, b, n14(body.length), body, -body.reduce((a, x) => a + x, 0) & 127); }

// ---------------------------------------------------------------- transfers: io = { send(bytes), waitFor(match, ms), progress(done, all, text) }
const is = (...list) => (raw) => { const m = parse(raw); return !!m && list.some(([a, b]) => m.a === a && m.b === b); };
async function ask(io, bytes, want, ms = WAIT) {
  const wait = io.waitFor(is(...want), ms); io.send(bytes);
  const r = await wait; if (!r) throw new Error('No answer from the DTX502. Is it on, and is its MIDI output connected to this computer?');
  return parse(r);
}
/** Runs a transfer inside a session; the unit shows its own page meanwhile, and keeps what was changed when the session ends. */
export async function session(io, run) {
  await ask(io, message(0, 0, 1), [[0, 2]]);
  try { return await run(); } finally { if (!io.signal?.aborted) await ask(io, message(0, 0, 0), [[0, 2]], SAVING); else try { io.send(message(0, 0, 0)); } catch { /* stopped */ } }
}
const refused = (what) => new Error(`The DTX502 did not take ${what}.`);
async function receive(io, first, start, label) {
  let m = await ask(io, first, [start, [1, 5]], SAVING); if (m.a === 1) throw new Error('The DTX502 could not send it.');
  const size = num(m.data, m.data.length - 4, 4), out = new Uint8Array(size); let at = 0, no = 0;
  while (at < size) {
    m = await ask(io, message(1, 0), [[2, start[1] + 1], [1, 5], [1, 2]]);
    const p = m.a === 2 ? parsePacket(m) : null; if (!p || p.no !== (no & 127) || at + p.data.length > size) { io.send(message(1, 1)); throw new Error('A part of it came damaged. Read it again.'); }
    out.set(p.data, at); at += p.data.length; no++; io.progress?.(at, size, label);
  }
  await ask(io, message(1, 0), [[1, 2]]);
  return out;
}
async function transmit(io, first, b, bytes, label, what) {
  const good = async (msg, ms) => { const m = await ask(io, msg, [[1, 0], [1, 1], [1, 3], [1, 4], [1, 5]], ms); if (m.b !== 0 && m.b !== 3) throw refused(what); return m; };
  await good(first);
  for (let at = 0, no = 0; at < bytes.length; at += PACKET, no++) { await good(packet(b, no, bytes.subarray(at, at + PACKET))); io.progress?.(Math.min(bytes.length, at + PACKET), bytes.length, label); }
  await good(message(1, 2), SAVING);
}
export const readKit = (io, no) => receive(io, message(2, 0, n14(no)), [2, 1], 'User kit');
export const readMemory = (io) => receive(io, message(2, 3), [2, 4], 'Whole memory');
export const writeMemory = (io, bytes) => transmit(io, message(2, 4, n28(bytes.length)), 5, bytes, 'Whole memory', 'this memory');
/** 0: the kit with its waves and songs has room, 1: it has not, 2: no kit file. */
export async function kitFits(io, no, bytes) { const d = pack(bytes.subarray(0, 0x60)); return (await ask(io, message(0, 0x0e, n14(no), n14(d.length), d), [[0, 0x0f]])).data[2]; }
export const writeKit = (io, no, bytes) => transmit(io, message(2, 1, n14(no), n28(bytes.length)), 2, bytes, 'User kit', 'this kit');
/** The unit looks at the place only after it took all the bytes, and then keeps them as a file that nothing uses: so the place is asked for first. */
const sendFile = async (io, b, no, bytes, name) => { if (num((await ask(io, message(0, b + 2, n14(no)), [[0, b + 3]])).data, 2, 4)) throw new Error(`Place ${no + 1} of the DTX502 is in use. Read the list again.`); const t = pack(Array.from(name, (c) => c.charCodeAt(0))); return transmit(io, message(2, b, n14(no), n28(bytes.length), n14(t.length), t), b + 1, bytes, name, name); };
export const writeWave = (io, no, bytes, name) => sendFile(io, 6, no, bytes, name);
export const writeSong = (io, no, bytes, name) => sendFile(io, 8, no, bytes, name);
/** What is free: { files, bytes, waves, songs }. */
export async function room(io) { const a = (await ask(io, message(0, 4), [[0, 5]])).data, b = (await ask(io, message(0, 6), [[0, 7]])).data; return { files: num(a, 0), bytes: num(a, 2, 4), waves: num(b, 6), songs: num(b, 8) }; }
/** The user waves (kind 8) or songs (kind 0Ah) of the unit: [{ no, size, name }], the empty places left out. */
export async function listOf(io, kind, first, count) {
  const out = [];
  for (let no = first; no < first + count; no++) { const d = (await ask(io, message(0, kind, n14(no)), [[0, kind + 1]])).data, size = num(d, 2, 4); if (size) out.push({ no, size, name: textOf(unpack(d.slice(8))) }); io.progress?.(no - first + 1, count, 'Names'); }
  return out;
}
export const listWaves = (io) => listOf(io, 8, 0, WAVES), listSongs = (io) => listOf(io, 0x0a, ...USER_SONGS);

// ---------------------------------------------------------------- the same names without a session: blocks 79 (songs) and 7A (waves)
export const askName = (ctx, h, no) => F.ask(ctx, [h, no, 0]);
/** The unit's checksum of these blocks is that of the address alone, so it says nothing about the name: it is not looked at. */
export function nameIn(raw, h, no) { return raw?.length === 74 && [0xf0, 0x43].every((v, i) => raw[i] === v) && !(raw[2] & 0xf0) && raw[3] === 0x7f && raw[4] === 0x18 && raw[7] === h && raw[8] === no ? { size: num(raw, 10, 4), name: textOf(unpack(raw.slice(14, 72))) } : null; }
/** "05SNARE.WAV" -> "SNARE": the unit writes the number before the name. */
export const plainName = (t) => t.replace(/^\d{2,3}/, '').replace(/\.[^.]*$/, '');

// ---------------------------------------------------------------- files
const tag = (b, o, n = 4) => String.fromCharCode(...b.subarray(o, o + n)), u32 = (b, o) => (b[o] * 2 ** 24) + (b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]), put32 = (b, o, v) => { for (let i = 0; i < 4; i++) b[o + i] = Math.floor(v / 2 ** (24 - 8 * i)) & 255; };
/** 'kit', 'memory' or null. */
export const kindOf = (b) => (b?.length > 24 && tag(b, 0) === 'DTXF' ? { '8J04MKIT': 'kit', '8J04SYST': 'memory' }[tag(b, 8, 8)] ?? null : null);
const COLUMNS = { waves: [], songs: [] }, BASE = 0x6200020, PLACE = { FILES: 0x230, KIT: 0x6209766 - BASE, TRIGGER: 0x6225966 - BASE, CLICK: 0x6227f26 - BASE }, FILE_SIZE = 0x140, OBJECT = { kit: [PLACE.KIT, 50, 0x900], trigger: [PLACE.TRIGGER, 16, 0x25c], click: [PLACE.CLICK, 30, 0x3a] }, STATE = 0x28948;
function chunks(b) { const out = {}; for (let p = 16; p + 8 <= b.length;) { const n = u32(b, p + 4); (out[tag(b, p)] ??= []).push({ at: p + 8, size: n }); if (p + 8 + n > b.length) throw new Error('This file is damaged.'); p += 8 + n; } return out; }
/** A record of the unit's memory (one word for each value) <-> the bytes of a block after another. */
export function fromRecord(key, r) {
  const d = new Uint8Array(F.KIND[key].size); let p = 0;
  for (const b of F.KIND[key].blocks) for (const [off, type] of b.rows) { writeValue(d, b.at + off, type, r[p] << 8 | r[p + 1]); p += 2; }
  return keep(key, d);
}
export function toRecord(key, d) { const o = []; for (const b of F.KIND[key].blocks) for (const [off, type] of b.rows) { const v = readValue(d, b.at + off, type); o.push(v >> 8, v & 255); } return Uint8Array.from(o); }
/** A file of the unit: { kind, bytes, waves: [{ no, name, bytes }], songs, kits: [{ no, data }], triggers, clicks }. */
export function readFile(bytes) {
  const b = Uint8Array.from(bytes), kind = kindOf(b); if (!kind) throw new Error('Not a DTX502 file.');
  const c = chunks(b), out = { kind, bytes: b, ...structuredClone(COLUMNS), kits: [], triggers: [], clicks: [] };
  if (kind === 'kit') {
    const k = c['KIT ']?.[0]; if (!k || k.size !== 0x908) throw new Error('This file is damaged.');
    out.kits.push({ no: u32(b, k.at), at: k.at + 8, data: fromRecord('kit', b.subarray(k.at + 8)) });
    for (const t of c.TRIG ?? []) out.triggers.push({ no: u32(b, t.at) - 14, at: t.at + 8, data: fromRecord('trigger', b.subarray(t.at + 8)) });
    for (const w of c.WAVE ?? []) out.waves.push(...items(b, w, 0x58)); for (const s of c.SONG ?? []) out.songs.push(...items(b, s, 0x48));
    return out;
  }
  const o = c.SYSO?.[0], f = c.SYSF?.[0]; if (!o || !f || u32(b, o.at) !== STATE) throw new Error('This file is damaged.');
  const base = o.at + 4, files = f.at + 4; Object.assign(out, { base, files });
  for (let i = 0; i < FILE_COUNT; i++) {
    const at = base + PLACE.FILES + i * FILE_SIZE, start = u32(b, at), size = u32(b, at + 4), type = b[at + 8]; if (!size || (type !== 1 && type !== 2)) continue;
    const name = textOf(b.subarray(at + 12, at + 12 + 0x40)).replace(/^\d:\\/, ''); (type === 2 ? out.waves : out.songs).push({ no: parseInt(name, 10) - 1, name, bytes: b.slice(files + start, files + start + size) });
  }
  for (const [list, key] of [['kits', 'kit'], ['triggers', 'trigger'], ['clicks', 'click']]) { const [at, n, size] = OBJECT[key]; for (let i = 0; i < n; i++) out[list].push({ no: key === 'kit' ? PRESET_KITS + i : i, at: base + at + i * size, data: fromRecord(key, b.subarray(base + at + i * size)) }); }
  for (const l of [out.waves, out.songs]) l.sort((x, y) => x.no - y.no);
  return out;
}
/** The files in a WAVE or SONG part: each a head (its number, its length, its name), the file itself and, for a wave, the sound as the unit plays it. */
function items(b, part, head) {
  const out = [], magic = head === 0x58 ? 'RIFF' : 'MThd';
  for (let p = part.at; p + head <= part.at + part.size;) {
    const no = u32(b, p), size = u32(b, p + 4), name = textOf(b.subarray(p + 8, p + 0x40)); let at = p + head; if (!size || at + size > part.at + part.size) break;
    if (tag(b, at) !== magic && tag(b, at) !== 'FORM') break;
    out.push({ no, name, bytes: b.slice(at, at + size) }); p = head === 0x58 ? at + size + soundSize(b, p) : at + size;
  }
  return out;
}
const soundSize = (b, p) => u32(b, p + 0x48);
/** The file with another object at one of its places. */
export function putObject(file, key, item, d) { const b = Uint8Array.from(file.bytes); b.set(toRecord(key, d), item.at); return readFile(b); }
/** The waves and songs that a kit file's kit uses and the file does not hold: the unit puts "No Assign" there. */
export function missing(file) {
  const d = file.kits[0].data, waves = new Set(), songs = new Set();
  for (let s = 0; s < SOURCES.length; s++) for (const l of [0, 1]) { const at = layerAt(s, l), v = d[at + 1]; if (d[at] === 7 && v && !file.waves.some((w) => w.no === v - 1)) waves.add(v); if (d[at] === 8 && v > USER_SONGS[0] && !file.songs.some((w) => w.no === v - 1)) songs.add(v); }
  return { waves: [...waves], songs: [...songs], text: [[waves, 'wave'], [songs, 'song']].filter(([x]) => x.size).map(([x, w]) => `${w} ${[...x].join(', ')}`).join(' and ') };
}
/** A kit alone (without waves, songs and trigger setup) as a kit file. */
export function kitFile(d, no = PRESET_KITS) {
  const b = new Uint8Array(16 + 32 + 8 + 0x908); b.set([...'DTXF'].map((c) => c.charCodeAt(0))); b[7] = 8; b.set([...'8J04MKIT'].map((c) => c.charCodeAt(0)), 8);
  b.set([...'SIZE'].map((c) => c.charCodeAt(0)), 16); put32(b, 20, 24); b.set([...'KIT '].map((c) => c.charCodeAt(0)), 48); put32(b, 52, 0x908); put32(b, 56, no); put32(b, 60, 0x900); b.set(toRecord('kit', d), 64);
  return b;
}

// ---------------------------------------------------------------- waves: the unit plays 16-bit WAV files at 44.1 kHz, whatever rate they name
const RATE = 44100, ascii = (t) => String(t).replace(/[^ -~]/g, '_').replace(/[\\/:*?"<>|]/g, '_').trim();
export const fileName = (t, ext) => `${ascii(String(t).replace(/\.[^.]*$/, '')).slice(0, NAME_MOST) || 'FILE'}${ext}`;
function wavChunks(b) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {}; if (b.length < 12 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null; for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); out[tag(b, p)] ??= { at: p + 8, size: Math.min(n, b.length - p - 8) }; p += 8 + n + (n & 1); } return { v, out }; }
/** True when the unit can take the file as it is. */
export function takesWav(b) { const c = wavChunks(b), f = c?.out['fmt ']; return !!f && !!c.out.data?.size && c.v.getUint16(f.at, true) === 1 && [1, 2].includes(c.v.getUint16(f.at + 2, true)) && c.v.getUint32(f.at + 4, true) === RATE && c.v.getUint16(f.at + 14, true) === 16; }
function loopOf(b) { const c = wavChunks(b), s = c?.out.smpl; return s && s.size >= 60 && c.v.getUint32(s.at + 28, true) ? [c.v.getUint32(s.at + 44, true), c.v.getUint32(s.at + 48, true)] : null; }
function makeWav(sides, loop) {
  const n = sides[0].length, ch = sides.length, data = n * ch * 2, extra = loop ? 68 : 0, b = new Uint8Array(44 + data + extra), v = new DataView(b.buffer), put = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, data, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) v.setInt16(44 + 2 * (i * ch + c), Math.max(-32768, Math.min(32767, Math.round(sides[c][i] * 32768))), true);
  if (loop) { const o = 44 + data; put(o, 'smpl'); v.setUint32(o + 4, 60, true); v.setUint32(o + 16, Math.round(1e9 / RATE), true); v.setUint32(o + 20, 60, true); v.setUint32(o + 36, 1, true); v.setUint32(o + 52, loop[0], true); v.setUint32(o + 56, loop[1], true); }
  return b;
}
/** A WAV or AIFF file as the unit takes it: { bytes, text (what was changed), same }. */
export async function toWave(bytes) {
  if (takesWav(bytes)) return { bytes, text: '', same: true };
  const file = readAudio(bytes), done = []; let ch = file.channels, loop = loopOf(bytes); if (!file.frames || !ch.length) throw new Error('There is no sound in the file.');
  if (ch.length > 2) { ch = mono(ch, 'mix'); done.push(`${file.channels.length} channels mixed to one`); }
  if (file.rate !== RATE) { ch = await resample(ch, file.rate, RATE); if (loop) loop = [Math.round(loop[0] * RATE / file.rate), Math.round((loop[1] + 1) * RATE / file.rate) - 1]; done.push(`${file.rate / 1000} kHz changed to 44.1 kHz`); }
  if (peak(ch) > 1) { ch = normalize(ch, 0); done.push('level lowered'); }
  if (loop) { loop[1] = Math.min(loop[1], ch[0].length - 1); if (loop[0] >= loop[1]) loop = null; }
  return { bytes: makeWav(ch, loop), text: done.join(', ') || 'stored as a 16-bit WAV file', same: false };
}
/** A MIDI file that the unit can take: format 0 or 1. */
export function checkMidi(b) { if (tag(b, 0) !== 'MThd' || u32(b, 4) !== 6) throw new Error('Not a MIDI file.'); if (b[9] > 1) throw new Error('The DTX502 plays MIDI files of format 0 and 1 only.'); return b; }

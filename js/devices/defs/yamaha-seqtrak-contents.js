// Yamaha SEQTRAK (2.00.2): whole projects with their patterns, scenes, sounds and recordings, and single recordings, in
// the contents mode of the unit (docs/devices/yamaha-seqtrak.md, "Whole projects and recordings"). An object is a header
// (02 project, 05 recording), then its parts: 0A audio, 09 recordings, 08 elements, 07 sounds, 06 the project. Each part
// comes in pieces of up to 3000 bytes, and each piece is confirmed.
// `io`: send(bytes), waitFor(match, ms) -> message | null, progress(done, total, label) (generic/dumpjob.js startTransfer).

import * as C from './yamaha-seqtrak-common.js';

export const PIECE = 3000, PROJECT = 2, RECORDING = 5, PART = { project: 6, sound: 7, element: 8, recording: 9, audio: 10 };
const MODE = [1, 0x10, 1], CONFIRM = [1, 0x21, 0], NEXT = [1, 0x22, 0], KEEP = [1, 0x30, 0];
const n14 = (n) => [n >> 7, n & 127], num = (d, o = 0) => d[o] * 128 + d[o + 1];
const isAt = (m, at) => at.every((b, i) => m.at[i] === b);
export const n28 = (v) => [(v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127];
export const from28 = (d, o = 0) => d[o] * 2097152 + d[o + 1] * 16384 + d[o + 2] * 128 + d[o + 3];

/** Eight-bit data as the messages carry it: a byte with the high bits before every seven. */
export function pack(b) {
  const out = new Uint8Array(b.length + Math.ceil(b.length / 7));
  for (let i = 0, o = 0; i < b.length; i += 7) { const h = o++; for (let k = 0; k < 7 && i + k < b.length; k++) { out[h] |= (b[i + k] >> 7) << (6 - k); out[o++] = b[i + k] & 127; } }
  return out;
}
export function unpack(d) {
  const out = new Uint8Array(d.length - Math.ceil(d.length / 8));
  for (let i = 0, o = 0; i < d.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < d.length; k++) out[o++] = d[i + 1 + k] | (((d[i] >> (6 - k)) & 1) << 7);
  return out;
}
export const packedSize = (n) => n + Math.ceil(n / 7);

// ------------------------------------------------------------------ the mode
const WHY = { 1: 'a wrong answer', 2: 'no room for another sound', 3: 'no room for another element', 4: 'no room for another recording', 5: 'the recording is not as the unit writes one', 6: 'its storage for recordings does not answer', 7: 'the parts came in a wrong order', 12: 'its storage is full', 9: 'it is not ready for whole projects', 11: 'it is busy', 127: 'it cannot do this now' };
const why = (s) => WHY[s] ?? `error ${s}`;
const change = (m, at) => m?.kind === 'change' && m.model === C.MODEL && isAt(m, at);
const parsed = (raw) => { const m = C.parse(raw); return m && m.model === C.MODEL ? m : null; };
async function ask(io, bytes, match, ms) { const p = io.waitFor((raw) => { const m = parsed(raw); return !!m && match(m); }, ms); io.send(bytes); const raw = await p; return raw ? C.parse(raw) : null; }
const setMode = (io, on, ctx, ms = 6000) => ask(io, C.change(MODE, [on ? 1 : 0], ctx), (m) => change(m, MODE) && m.data[0] === (on ? 1 : 0), ms);
/** Runs run() while the unit is in its contents mode, and leaves the mode in any case. */
export async function inContents(io, ctx, run) {
  // (measured on a unit: it answers only when the mode changes. Still in the mode from an interrupted transfer, it is silent: leave, then enter)
  let on = null; for (let i = 0; i < 3 && !on; i++) { on = await setMode(io, true, ctx); if (!on) await setMode(io, false, ctx, 2000); }
  if (!on) throw new Error('The SEQTRAK did not answer. Stop playing and recording, and open no menu on it.');
  try { return await run(); } finally {
    // (the last word must go out after Stop too)
    const bytes = C.change(MODE, [0], ctx); try { if (!await setMode(io, false, ctx)) (io.last ?? io.send)(bytes); } catch { io.last?.(bytes); }
  }
}

// ------------------------------------------------------------------ reading
const isPart = (m) => m.kind === 'bulk' && m.at[0] >= 2 && m.at[0] <= 10 && m.data.length >= 4;
const refused = (m) => m.kind === 'bulk' && isAt(m, NEXT);
const confirm = (m, ctx) => C.bulk(CONFIRM, [0, ...m.at, m.data[2], m.data[3]], ctx);
/** What the header of an object announces: { sounds, elements, recordings, audio: [bytes] }. */
export function headerOf(d) { const n = from28(d, 6); return { sounds: num(d, 0), elements: num(d, 2), recordings: num(d, 4), audio: Array.from({ length: n }, (_, i) => from28(d, 10 + 4 * i)) }; }
/** An object of the unit: [{ at: [part, number hi, lo], data }] in the order of the unit; null: the unit gives none. */
export async function readObject(io, kind, number, ctx, label = '') {
  const parts = [], start = [kind, ...n14(number)], last = kind === PROJECT ? 6 : kind + 4;
  let pieces = 0, all = 1, said = 0;
  let m = await ask(io, C.blockRequest(start, ctx), (x) => refused(x) || (isPart(x) && isAt(x, start)), 4000);
  for (;;) {
    if (!m) throw new Error('The SEQTRAK stopped sending. Try again.');
    if (refused(m)) throw new Error(`The SEQTRAK does not send it: ${why(m.data[0])}.`);
    if (!m.ok) throw new Error('A piece came damaged. Try again.');
    const total = num(m.data, 0), i = num(m.data, 2), data = Uint8Array.from(m.data.slice(4));
    if (!total) return null;
    if (i === 0) parts.push({ at: [...m.at], list: [], total });
    const part = parts.at(-1);
    if (!part || !isAt(m, part.at) || i !== part.list.length) throw new Error('A piece is missing. Try again.');
    part.list.push(data); pieces++;
    if (parts.length === 1 && i === total - 1) { const h = headerOf(joined(part.list)); all = 1 + h.audio.reduce((a, n) => a + Math.ceil((packedSize(n) + 2) / PIECE), 0) + h.recordings + h.elements + h.sounds + (kind === PROJECT ? 420 : 0); }
    if (pieces - said >= 12 || pieces === all) { said = pieces; io.progress?.(pieces, Math.max(all, pieces), label); }
    const ok = confirm(m, ctx);
    if (part.at[0] === last && i === total - 1) { io.send(ok); break; }
    m = await ask(io, ok, (x) => refused(x) || isPart(x), 4000);
  }
  return parts.map((p) => ({ at: p.at, data: joined(p.list) }));
}
const joined = (list) => { const out = new Uint8Array(list.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of list) { out.set(x, o); o += x.length; } return out; };
/** A list of the unit (0B-0E), page by page: its entries of `size` bytes. */
async function readList(io, at, size, ctx) {
  const got = [];
  for (let i = 0, pages = 1; i < pages; i++) {
    const m = await ask(io, i ? C.bulk(NEXT, [0, ...at, ...n14(i - 1), 0, 0], ctx) : C.blockRequest(at, ctx), (x) => x.kind === 'bulk' && isAt(x, at), 2500);
    if (!m?.ok) throw new Error('The SEQTRAK did not send its list of names.');
    pages = num(m.data, 0); got.push(...m.data.slice(4));
  }
  return Array.from({ length: Math.floor(got.length / size) }, (_, i) => got.slice(i * size, (i + 1) * size));
}
/** The recordings of the unit: [{ number, name, tag, own }] (part 0E, list 2: recorded on the unit, 3: with a name). */
export async function readRecordings(io, ctx) {
  const out = [];
  for (const which of [2, 3]) for (const e of await readList(io, [0x0e, which, 0], ENTRY, ctx)) out.push({ number: num(e), ...namesOf(e.slice(25, 125)), own: e[125] === 2 });
  C.waveNames.clear(); for (const x of out) C.waveNames.set(x.number - C.FIRST_SAMPLE, x.name);
  return out;
}
/** How many of the 2048 user sounds are in use: the unit takes a project part by part and says "no room" only then. */
export async function usedSounds(io, ctx) { let n = 0; for (let main = 0; main < 4; main++) for (let sub = 0; sub < 15; sub++) n += (await readList(io, [0x0c, 0x10 + main, sub], 228, ctx)).length; return n; }
const ENTRY = 128, WORD_AT = 50, WORD = 43;
/** A recording has a name and a word for its sort: two fields of 50 bytes. */
export const namesOf = (d) => ({ name: C.nameOf(d, 0, WORD), tag: C.nameOf(d, WORD_AT, WORD) });

// ------------------------------------------------------------------ writing
/** Sends an object as readObject gives it. Sounds and recordings get new numbers in the unit, which corrects the places
 *  that use them; a project goes into its slot. */
export async function sendObject(io, parts, ctx, label = '') {
  const pieces = parts.reduce((a, p) => a + Math.ceil(p.data.length / PIECE), 0);
  let done = 0, number = null;
  for (const p of parts) {
    const n = Math.ceil(p.data.length / PIECE);
    for (let i = 0; i < n; i++) {
      const m = await ask(io, C.bulk(p.at, [...n14(n), ...n14(i), ...p.data.subarray(i * PIECE, (i + 1) * PIECE)], ctx), (x) => refused(x) || (x.kind === 'bulk' && isAt(x, CONFIRM) && isAt({ at: x.data.slice(1) }, p.at) && num(x.data, 4) === i), 15000);
      if (!m) throw new Error('The SEQTRAK does not answer any more.');
      if (m.data[0]) throw new Error(`The SEQTRAK does not take it: ${why(m.data[0])}.${done && parts.length > 2 ? ' Sounds and samples that it took before may stay in it.' : ''}`);
      number = num(m.data, 6); if (++done % 12 === 0 || done === pieces) io.progress?.(done, pieces, label);
    }
  }
  return number;
}
/** The unit writes what it took into its memory for good (it gives no answer). */
export const keepNow = async (io, ctx) => { io.send(C.change(KEEP, [1], ctx)); await io.wait(1500); };
/** The project alone: the sounds and recordings it uses stay as they are in the unit. */
export const aloneParts = (slot, data) => [{ at: [PROJECT, 0, slot], data: new Uint8Array(10) }, { at: [6, 0, slot], data }];
export const toSlot = (parts, slot) => parts.map((p) => (p.at[0] === PROJECT || p.at[0] === 6 ? { ...p, at: [p.at[0], 0, slot] } : p));
export const projectPart = (parts) => parts?.find((p) => p.at[0] === 6)?.data ?? null;

// ------------------------------------------------------------------ a recording: 16 bits, a channel in each audio part
const LABEL = 23, KIND = 123, RECORD = 126, FRAMES = 0x3c, RATE = 0x24;
const put = (d, o, v, n) => { for (let i = 0; i < n; i++) d[o + i] = (v >>> (8 * i)) & 255; };
const get = (d, o, n) => Array.from({ length: n }, (_, i) => d[o + i] * 256 ** i).reduce((x, y) => x + y, 0);
/** The parts of a recording as { name, tag, rate, channels: [Int16Array] }. */
export function toAudio(parts) {
  const info = parts.find((p) => p.at[0] === 9)?.data, audio = parts.filter((p) => p.at[0] === 10);
  if (!info || !audio.length) throw new Error('The SEQTRAK sent no recording.');
  const record = unpack(info.subarray(RECORD)).subarray(4), frames = get(record, FRAMES, 4);
  const channels = audio.map((p) => { const b = unpack(p.data.subarray(2)), v = new DataView(b.buffer), n = Math.min(frames, b.length >> 1); return Int16Array.from({ length: n }, (_, i) => v.getInt16(2 * i, true)); });
  return { ...namesOf(info.subarray(LABEL, KIND)), rate: get(record, RATE, 4), channels };
}
/** A new recording as the unit writes one. id: 16 bytes of its own. */
export function fromAudio({ name, rate, channels }, id) {
  const frames = channels[0].length, two = channels.length === 2, at = [0x40, 0]; // (a number of its own: the unit gives the next free one)
  const record = Uint8Array.from([0, 0x7f, 1, 0x7f, 0xff, 0x40, 0, 0, 0x3c, 0x40, 0x40, two ? 2 : 1, 0, 2, 5, 1, 0, 0, 0, 1, ...new Array(14).fill(0), 0xff, 0xff, ...new Array(28).fill(0)]);
  put(record, RATE, rate, 4); put(record, 0x30, frames - 1, 4); record.fill(0xff, 0x38, 0x3c); put(record, FRAMES, frames, 4);
  const label = new Uint8Array(RECORD - LABEL); C.setName(label, 0, WORD, name); label[KIND - LABEL] = 3;
  const info = joined([pack(id), Uint8Array.from([0, 0, 0, 0]), label, pack(joined([Uint8Array.from([channels.length, 0, 0, 0]), ...channels.map(() => record)]))]);
  const audio = channels.map((c, i) => { const b = new Uint8Array(2 * frames), v = new DataView(b.buffer); c.forEach((x, k) => v.setInt16(2 * k, x, true)); return { at: [10, ...at], data: joined([Uint8Array.from([0, i]), pack(b)]) }; });
  return [{ at: [RECORDING, ...at], data: Uint8Array.from([0, 0, 0, 0, 0, 0, ...n28(channels.length), ...channels.flatMap(() => n28(2 * frames))]) }, ...audio, { at: [9, ...at], data: info }];
}

// ------------------------------------------------------------------ files: the pieces as the unit sent them
export const FILE_KIND = 'seqtrak-project'; // Branch Library entries (def.files)
export function toFile(parts, ctx) {
  const list = parts.flatMap((p) => { const n = Math.ceil(p.data.length / PIECE); return Array.from({ length: n }, (_, i) => Uint8Array.from(C.bulk(p.at, [...n14(n), ...n14(i), ...p.data.subarray(i * PIECE, (i + 1) * PIECE)], ctx))); });
  return joined(list);
}
/** The stored place (0-7) of a whole project in a file or a Branch Library entry, or null: something else. */
export function slotOf(bytes) {
  const end = bytes?.[0] === 0xf0 ? bytes.indexOf(0xf7) : -1, m = end < 0 ? null : parsed(Array.from(bytes.subarray(0, end + 1)));
  return m?.ok && isPart(m) && m.at[0] === PROJECT ? m.at[2] : null;
}
export function fromFile(bytes) {
  const parts = [];
  let s = -1;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0xf0) s = i;
    if (bytes[i] !== 0xf7 || s < 0) continue;
    const m = parsed(Array.from(bytes.subarray(s, i + 1))); s = -1;
    if (!m) continue;
    if (!m.ok) throw new Error('The file is damaged.');
    if (!isPart(m)) continue;
    const k = num(m.data, 2);
    if (k === 0) parts.push({ at: [...m.at], list: [], total: num(m.data, 0) });
    const p = parts.at(-1);
    if (!p || !isAt(m, p.at) || k !== p.list.length) throw new Error('A piece is missing in the file.');
    p.list.push(Uint8Array.from(m.data.slice(4)));
  }
  if (parts.some((p) => p.list.length !== p.total)) throw new Error('The file is not complete.');
  const out = parts.map((p) => ({ at: p.at, data: joined(p.list) }));
  const h = out[0]?.at[0] === PROJECT && headerOf(out[0].data), n = (x) => out.filter((p) => p.at[0] === x).length;
  if (!h || out.at(-1).at[0] !== 6 || h.sounds !== n(7) || h.elements !== n(8) || h.recordings !== n(9) || h.audio.length !== n(10)) throw new Error('This is no whole project of a SEQTRAK.');
  return out;
}

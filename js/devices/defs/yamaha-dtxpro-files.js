// Yamaha DTX-PRO / DTX-PROX: the file transfers of its app (group 64 of its messages): user waves (WAV) both ways and the unit's own files with
// everything, all kits, one kit with its waves, or the trigger setup. Found in its program 2.10 and run there in an emulator
// (docs/devices/yamaha-dtxpro.md). No DOM.
//
// A transfer: "session on", a start message with place, size and name, the bytes in numbered packets, each answered with the number of the next,
// "finished", "session off". A new wave takes the place of the old one at once. The group 03 (02 to 04) is never sent: BLOCKED.
import { pack, unpack, toWave } from './yamaha-dtx502-files.js';
import { app, parseApp, layerAt, keep, F } from './yamaha-dtxpro-params.js';
import { USER, USER_VOICES, zonesOf, PAD_NAMES } from './yamaha-dtxpro-labels.js';

export const BLOCKED = ['3.2', '3.3', '3.4'], VOICE_LAYERS = 10, ALL = 0, ALL_KITS = 1, ONE_KIT = 2, TRIGGER = 3;
export const PACKET = 0x1330, WAIT = 8000, SAVING = 60000, EMPTY = 'EmptyVoice';
const n14 = (v) => [v >> 7 & 127, v & 127], num14 = (d, at) => d[at] * 128 + d[at + 1], sum = (d) => d.reduce((a, x) => a + x, 0), ascii = (t) => Array.from(t, (c) => c.charCodeAt(0));
/** A number as its four bytes (lowest first), packed. */
export const n32 = (v) => pack([v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]);
export const num32 = (d, at = 0) => { const b = unpack(d.slice(at, at + 5)); return b[0] + b[1] * 256 + b[2] * 65536 + b[3] * 2 ** 24; };
export const textOf = (d) => { const e = d.indexOf(0); return String.fromCharCode(...(e < 0 ? d : d.slice(0, e))); };
export function packet(b, no, bytes) { const body = [...n32(no), ...pack(bytes)]; return app(2, b, ...n14(body.length), ...body, -sum(body) & 127); }
/** One packet { no, data }, or null when its count or checksum is wrong. */
export function parsePacket(m) { const n = num14(m.data, 0), body = m.data.slice(2, 2 + n); return m.data.length === n + 3 && !(sum(m.data.slice(2)) & 127) ? { no: num32(body), data: unpack(body.slice(5)) } : null; }

// ---------------------------------------------------------------- transfers: io = { send(bytes), waitFor(match, ms), progress(done, all, text) }
const REFUSED = { 3: 'It is not a file that the unit takes.', 5: 'The unit could not write it.', 6: 'The unit has no room for it.', 7: 'It waited too long.', 8: 'The unit is not ready for it.' };
async function ask(io, bytes, good, ms = WAIT) {
  const wait = io.waitFor((raw) => { const m = parseApp(raw); return !!m && good(m); }, ms); io.send(bytes);
  const r = await wait; if (!r) throw new Error('No answer from the DTX-PRO. Is it on, and are both its MIDI directions connected?');
  return parseApp(r);
}
const is = (...list) => (m) => list.some(([a, b]) => m.a === a && m.b === b), failed = is([1, 5]);
/** Runs a transfer inside a session: the unit shows its own page meanwhile. */
export async function session(io, run) {
  if (!(await ask(io, app(0, 0, 1), is([0, 2]))).data[0]) throw new Error('The DTX-PRO is busy. Stop the recorder and close the page that works with files, then try again.');
  try { return await run(); } finally { if (io.signal?.aborted) try { io.send(app(1, 4)); io.send(app(0, 0, 0)); } catch { /* stopped */ } else await ask(io, app(0, 0, 0), is([0, 2]), SAVING); }
}
// The unit repeats its last answer when nothing comes for half a second: answers are taken by their number.
async function receive(io, first, start, label) {
  let m = await ask(io, first.message, is(start, [1, 5]), SAVING); if (m.a === 1) throw new Error('The DTX-PRO could not send it.');
  const size = num32(m.data, first.sizeAt), out = new Uint8Array(size); let at = 0;
  for (let no = 0, bad = 0; at < size;) {
    m = await ask(io, bad ? app(1, 5, 0) : app(1, 0, ...n32(no)), (x) => failed(x) || (x.a === 1 && x.b === 2) || (x.a === 2 && x.data.length > 8 && num32(x.data, 2) === no));
    const p = m.a === 2 ? parsePacket(m) : null;
    if (m.a === 1 || (p && at + p.data.length > size) || (!p && ++bad > 2)) { io.send(app(1, 4)); throw new Error('A part of it came damaged. Read it again.'); }
    if (p) { out.set(p.data, at); at += p.data.length; no++; bad = 0; io.progress?.(at, size, label); }
  }
  await ask(io, app(1, 0, ...n32(Math.ceil(size / 0x15e0))), is([1, 2])); return out;
}
async function transmit(io, first, b, bytes, label) {
  const step = async (msg, no) => { const m = await ask(io, msg, (x) => failed(x) || (x.a === 1 && x.b === 0 && num32(x.data) === no), SAVING); if (failed(m)) { const code = m.data[0]; if (!code) return false; throw new Error(`The DTX-PRO did not take "${label}". ${REFUSED[code] ?? `Its answer: ${code}.`}`); } return true; };
  await step(first, 0);
  for (let at = 0, no = 0, bad = 0; at < bytes.length;) {
    if (!(await step(packet(b, no, bytes.subarray(at, at + PACKET)), no + 1))) { if (++bad > 2) { io.send(app(1, 4)); throw new Error('A part of it arrived damaged. Send it again.'); } continue; }
    at += PACKET; no++; bad = 0; io.progress?.(Math.min(bytes.length, at), bytes.length, label);
  }
  if ((await ask(io, app(1, 2), is([1, 3], [1, 5]), SAVING)).b !== 3) throw new Error(`The DTX-PRO did not take all of "${label}".`);
}

// ---------------------------------------------------------------- user voices: 100, each with up to ten waves (layers)
/** A layer of a user voice: { voice, layer, size (0: empty), name, low, high }. */
export async function waveInfo(io, voice, layer) {
  const { data: d } = await ask(io, app(0, 8, voice, layer), (m) => m.a === 0 && m.b === 9 && m.data[0] === voice && m.data[1] === layer);
  return { voice, layer, low: d[2], high: d[3], size: num32(d, 4), name: textOf(Array.from(unpack(d.slice(11)))).replace(/\.wav$/i, '').trimEnd() };
}
/** What the unit holds: { voices: 100 names ('' for an empty one), waves: [as waveInfo] }. */
export async function listWaves(io) {
  const voices = [], waves = [];
  for (let v = 0; v < USER_VOICES; v++) {
    const { data: d } = await ask(io, app(0, 0x12, 4, ...n14(v)), (m) => m.a === 0 && m.b === 0x13 && m.data[0] === 4 && num14(m.data, 1) === v), name = String.fromCharCode(...d.slice(5, 5 + d[4])).trimEnd();
    voices.push(name === EMPTY ? '' : name);
    if (voices[v]) for (let l = 0; l < VOICE_LAYERS; l++) { const w = await waveInfo(io, v, l); if (w.size) waves.push(w); }
    io.progress?.(v + 1, USER_VOICES, 'Names');
  }
  return { voices, waves };
}
export const readWave = (io, voice, layer) => receive(io, { message: app(2, 6, voice, layer), sizeAt: 2 }, [2, 7], 'Wave');
const sendWave = (io, voice, layer, bytes, name) => { const t = pack(ascii(`${name}.wav`)); return transmit(io, app(2, 7, voice, layer, ...n32(bytes.length), ...n14(t.length), ...t), 8, bytes, name); };
/** Sends a wave to a place and reads it back. An old wave of that place comes back when the new one is not taken. */
export async function writeWave(io, voice, layer, bytes, name) {
  const was = await waveInfo(io, voice, layer), old = was.size ? await readWave(io, voice, layer) : null;
  try { await sendWave(io, voice, layer, bytes, name); if (!sameSound(bytes, await readWave(io, voice, layer))) throw new Error('The wave did not come back as it was sent. Send it again.'); } catch (err) {
    if (io.signal?.aborted || !old) throw err;
    try { io.send(app(1, 4)); await sendWave(io, voice, layer, (await fitWave(old)).bytes, was.name); } catch { throw new Error(`${err.message} The old wave is lost.`); }
    throw new Error(`${err.message} The old wave is in its place again.`);
  }
}

// ---------------------------------------------------------------- WAV files
const tag = (b, o) => String.fromCharCode(...b.subarray(o, o + 4)), view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** A WAV file of 16 bits: { rate, channels, sound, loop } ; null for anything else. */
export function wavOf(b) {
  if (!(b?.length > 43) || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') return null; const v = view(b), out = { loop: null };
  for (let p = 12; p + 8 <= b.length;) {
    const t = tag(b, p), n = v.getUint32(p + 4, true), at = p + 8;
    if (t === 'fmt ') { if (v.getUint16(at, true) !== 1 || v.getUint16(at + 14, true) !== 16) return null; out.channels = v.getUint16(at + 2, true); out.rate = v.getUint32(at + 4, true); }
    if (t === 'data') out.sound = b.subarray(at, at + n);
    if (t === 'smpl' && n >= 60 && v.getUint32(at + 28, true)) out.loop = [v.getUint32(at + 44, true), v.getUint32(at + 48, true)];
    p = at + n + (n & 1);
  }
  return out.rate && out.sound ? out : null;
}
/** The loop of the unit ends at the last sample when a wave has none; its fades and tunings are not compared. */
export function sameSound(a, b) { const x = wavOf(a), y = wavOf(b); return !!x && !!y && x.rate === y.rate && x.channels === y.channels && x.sound.length === y.sound.length && x.sound.every((v, i) => v === y.sound[i]) && (!x.loop || String(x.loop) === String(y.loop)); }
const FRAMES = 16, LEAST = 64;
// The loop stands after the sound: when it comes before it, as in the files that the unit gives, the unit cuts off what follows the loop.
/** A WAV or AIFF file as the unit keeps it, 16 bits at 44.1 kHz: { bytes, text (what was changed) }. The unit keeps waves in steps of 16 samples: silence fills the end. */
export async function fitWave(bytes) {
  const w = await toWave(bytes), x = wavOf(w.bytes), size = 2 * x.channels, frames = Math.floor(x.sound.length / size), all = Math.max(LEAST, Math.ceil(frames / FRAMES) * FRAMES), loop = x.loop && x.loop[1] < all && x.loop[0] < x.loop[1] ? x.loop : null;
  const out = new Uint8Array(44 + all * size + (loop ? 68 : 0)), v = view(out), put = (o, t) => out.set(ascii(t), o);
  put(0, 'RIFF'); v.setUint32(4, out.length - 8, true); put(8, 'WAVEfmt '); [[16, 16, 4], [20, 1, 2], [22, x.channels, 2], [24, x.rate, 4], [28, x.rate * size, 4], [32, size, 2], [34, 16, 2], [40, all * size, 4]].forEach(([o, n, k]) => (k === 4 ? v.setUint32(o, n, true) : v.setUint16(o, n, true))); put(36, 'data'); out.set(x.sound.subarray(0, frames * size), 44);
  if (loop) { const o = 44 + all * size; put(o, 'smpl'); [[4, 60], [16, Math.round(1e9 / x.rate)], [20, 60], [36, 1], [52, loop[0]], [56, loop[1]]].forEach(([k, n]) => v.setUint32(o + k, n, true)); }
  return { bytes: out, text: w.text };
}
/** The name of a wave from a file name: 10 letters show as the name of the voice, 16 as that of the wave. */
export const waveName = (t) => String(t).replace(/\.[^.]*$/, '').replace(/[^ -~]/g, '_').replace(/[\\/:*?"<>|.]/g, '_').trim().slice(0, 16) || 'WAVE';

// ---------------------------------------------------------------- the unit's own files (.bin, the same that it saves to a USB drive)
export const readBin = (io, kind, no = 0) => receive(io, { message: app(2, 0, kind, ...n14(no)), sizeAt: 3 }, [2, 1], KINDS[kind][1]);
export const writeBin = (io, kind, no, bytes, name = 'File') => { const t = pack(ascii(`${waveName(name)}.bin`)); return transmit(io, app(2, 1, kind, ...n14(no), ...n32(bytes.length), ...n14(t.length), ...t), 2, bytes, KINDS[kind][1]); };
export const KINDS = [['SYS_', 'Everything'], ['ALLK', 'All kits'], ['ONEK', 'One kit'], ['ONET', 'Trigger setup']], VERSION = 0x513;
const u32 = (b, o) => view(b).getUint32(o, true);
export const kindOf = (b) => { if (!(b?.length > 32) || tag(b, 0) !== 'DTXF' || u32(b, 4) !== 8) return null; const k = KINDS.findIndex(([t]) => t === tag(b, 12)); return k < 0 ? null : k; };
/** Such a file: { kind, bytes, kits: [{ no, data }], triggers, clicks, waves: [{ name, frames, channels, rate }] }. The sounds stay inside. */
export function readFile(bytes) {
  const b = Uint8Array.from(bytes), kind = kindOf(b), out = { kind, bytes: b, kits: [], triggers: [], clicks: [], waves: [] }; if (kind === null) throw new Error('Not a DTX-PRO file.');
  if (u32(b, 8) !== VERSION) throw new Error('This file is from another version of the program.');
  const take = { SCEN: ['kits', 'kit'], TRIG: ['triggers', 'trigger'], 'CLK ': ['clicks', 'click'] };
  for (let p = 16; p + 8 <= b.length;) {
    const t = tag(b, p), n = u32(b, p + 4), no = u32(b, p + 8), size = u32(b, p + 12), at = p + 16; if (p + 8 + n > b.length) throw new Error('This file is damaged.');
    const [list, key] = take[t] ?? []; if (list) { if (size !== F.KIND[key].size) throw new Error('This file is damaged.'); out[list].push({ no, data: keep(key, b.slice(at, at + size)) }); }
    if (t === 'WAVE') out.waves.push({ name: String.fromCharCode(...b.subarray(at, at + 16)).trimEnd(), frames: u32(b, at + 0x100) / 2, channels: u32(b, at + 0x104) & 0xffff, rate: u32(b, at + 0x108) });
    p += 8 + n;
  }
  return out;
}
/** The trigger setup of the editor into the user setup of the unit: its own file with other data. */
export async function storeTrigger(io, d) {
  const b = await readBin(io, TRIGGER), at = b.length - 16 * Math.ceil((d.length + 1) / 16), v = view(b); if (tag(b, at - 16) !== 'TRIG' || v.getUint32(at - 4, true) !== d.length) throw new Error('The unit gave another file than expected.');
  b.set(d, at); await writeBin(io, TRIGGER, 0, b, 'Trigger');
}
/** The user voices of a kit (numbers from 1). */
export function voicesOf(d) { const out = new Set(); for (let pad = 0; pad < PAD_NAMES.length; pad++) for (const z of zonesOf(pad)) for (let l = 0; l < 4; l++) { const at = layerAt(z, l); if (d[at + 0x10] === USER && d[at + 0x11]) out.add(d[at + 0x11]); } return [...out].sort((a, b) => a - b); }

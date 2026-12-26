// The files of a VP-9000 disk (no DOM): its samples are WAV files with Roland's own chunks, its performances .PFM files. Layouts from the
// unit's own loader and saver, run in an emulator (tests/roland-vp9000-emu.test.js). docs/devices/roland-vp9000.md
//
//   VP9SAM<name, 15 characters>.WAV   an encoded sample: fmt, vpfl (sizes), vpsc (tempo, pitch, loop), vmdl ("VP9K" and the 44 settings of
//                                     the sample), vpno (events), vpdt (its analysis), LIST, rdmd, data
//   VP9RAW<name>.WAV                  a sample that is not encoded: fmt, vmdl, data
//   VP9PFM<name, 16>.PFM              a performance as the unit's memory holds it (B10h bytes), 3 blocks of other settings, 1024 sample names
//
// For any sample editor the sound goes out as a plain WAV file with its loop; vp9000.json keeps everything round the sound. With the
// unchanged sound it makes the same file again, byte for byte. A changed sound cannot keep the analysis of the old one: it becomes a file
// that is not encoded, with the same settings, and the unit encodes it again.
import { checkOf, fromB64, toB64, readSound } from '../../core/sample/keep.js';
import { resample, peak, normalize, toDb, mono } from '../../core/sample/edit.js';
import * as D from './roland-vp9000-data.js';

export const SIDECAR = 'vp9000.json', FORMAT = 'roland-vp9000', RATES = [8000, 11025, 15000, 16000, 22050, 24000, 30000, 32000, 44100, 48000]; // the rates the loader takes
const { range, S, W } = D, le = (v, n) => range(n, (i) => Math.floor(v / 256 ** i) & 255), ascii = (t) => Array.from(t, (c) => c.charCodeAt(0)), tag = (b, a, n = 4) => String.fromCharCode(...b.subarray(a, a + n));
const u16 = (b, a) => b[a] | (b[a + 1] << 8), u32 = (b, a) => (u16(b, a) + u16(b, a + 2) * 65536), concat = (l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let a = 0; for (const x of l) { o.set(x, a); a += x.length; } return o; };
const chunk = (id, body) => concat([ascii(id), le(body.length, 4), body, body.length & 1 ? [0] : []]);
const riff = (l) => { const body = concat([ascii('WAVE'), ...l]); return concat([ascii('RIFF'), le(body.length, 4), body]); };

/** A WAV file: { chunks: { id: [from, size] }, order, channels, rate, bits, frames, encoded, packed (RDAC: the unit's own compression) }. */
export function parse(b) {
  if (b.length < 12 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'WAVE') throw new Error('This is not a WAV file.');
  const chunks = {}, order = [];
  for (let a = 12; a + 8 <= b.length;) { const id = tag(b, a), size = Math.min(u32(b, a + 4), b.length - a - 8); if (!chunks[id]) { chunks[id] = [a + 8, size]; order.push(id); } a += 8 + size + (size & 1); }
  const f = chunks['fmt ']?.[0], data = chunks.data; if (!f || !data) throw new Error('The WAV file is not complete.');
  const channels = u16(b, f + 2), bits = u16(b, f + 14), v = chunks.vpfl;
  return { chunks, order, format: u16(b, f), channels, rate: u32(b, f + 4), bits, frames: Math.floor(data[1] / Math.max(1, (channels * bits) / 8)), encoded: !!chunks.vpsc, packed: !!v && v[1] >= 0x2c && tag(b, v[0] + 0x28) === 'RDAC' };
}
/** The data for the page Samples: the settings and facts that the file holds. */
export function settingsOf(b, base = D.initSound(), name = '') {
  const w = parse(b), d = Uint8Array.from(base), m = w.chunks.vmdl, v = w.chunks.vpsc?.[0], n = w.chunks.vpno?.[0];
  if (m && m[1] >= 0x30 && tag(b, m[0]) === 'VP9K') d.set(b.subarray(m[0] + 4, m[0] + 0x30), S); d[W + 8] = w.channels > 1 ? 1 : 0; d[W + 9] = v ? b[v + 1] : 0; D.put7(d, W + 0x14, 4, v ? u32(b, v + 4) : w.frames); D.put7(d, W + 0x12, 2, n ? u32(b, n + 4) : 0);
  if (v) { const t = Math.trunc(u16(b, v + 8) / 10); d.set([t >> 12, (t >> 8) & 15, (t >> 4) & 15, t & 15], W + 0x19); d[W + 6] = b[v + 10]; d[W + 0x18] = b[v + 11]; d[W + 4] = b[v + 14] & 7; d[W + 5] = b[v + 14] >> 3; D.put7(d, W + 0x0a, 4, u32(b, v + 16) >>> 4); D.put7(d, W + 0x0e, 4, u32(b, v + 20) >>> 4); d[W + 7] = Math.max(0, Math.min(100, (u32(b, v + 24) | 0) + 50)); D.put7(d, W, 4, u32(b, v + 28)); }
  if (name) D.setText(d, S + 0x2c, 15, name); return d;
}
/** Is it a file that the unit wrote? */
export const isOwn = (b) => { try { return !!parse(b).chunks.vmdl; } catch { return false; } };
/** The same file with the settings of the page Samples (d). An encoded file takes the tempo and pitch too, as when the unit saves it. */
export function withSettings(b, d) {
  const w = parse(b), out = [], own = concat([ascii('VP9K'), d.slice(S, S + 0x2c)]);
  for (const id of w.order) {
    const [a, n] = w.chunks[id]; let body = b.slice(a, a + n); if (id === 'vmdl') continue;
    if (id === 'vpsc') { body[10] = d[W + 6]; body[14] = (d[W + 5] << 3) | d[W + 4]; body.set(le((d[W + 7] - 50) >>> 0, 4), 24); body.set(le(D.bits7(d, W, 4), 4), 28); }
    out.push(chunk(id, body)); if (id === (w.encoded ? 'vpsc' : 'fmt ')) out.push(chunk('vmdl', own));
  }
  return riff(out);
}
const loopOf = (b, w) => { const v = w.chunks.vpsc?.[0], m = w.chunks.vmdl?.[0]; if (!v || !m || !b[m + 4 + 0x24]) return null; const start = u32(b, v + 16) >>> 4, end = u32(b, v + 20) >>> 4; return end > start && end < w.frames ? { start, end } : null; };
/** The sound alone, for any sample editor: the same sound data, with the loop when the sample is looped. null: compressed by the unit. */
export function plainWav(b) {
  const w = parse(b), [a, n] = w.chunks.data; if (w.packed || w.format !== 1) return null; const f = w.chunks['fmt '][0], loop = loopOf(b, w), l = [chunk('fmt ', b.slice(f, f + 16)), chunk('data', b.subarray(a, a + n))];
  if (loop) l.push(chunk('smpl', [...le(0, 8), ...le(Math.round(1e9 / w.rate), 4), ...le(60, 4), ...le(0, 12), ...le(1, 4), ...le(0, 4), ...le(0, 8), ...le(loop.start, 4), ...le(loop.end, 4), ...le(0, 8)])); return riff(l);
}
/** What vp9000.json keeps of a file: all of it but the sound. */
export function keep(b, file, path) { const w = parse(b), [a, n] = w.chunks.data; return { file, path, head: toB64(b.subarray(0, a)), tail: toB64(b.subarray(a + n)), bytes: n, check: checkOf(b.subarray(a, a + n)) }; }
export const sidecar = (name, sounds) => new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: 1, about: 'Files of a Roland VP-9000 without their sound. Keep this file with the WAV files: together they make the same files again.', name, sounds }));
export function readSide(bytes) { let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j; }
/** The unit's own file again from a WAV file with the same sound, or null. */
export function restore(kept, b) {
  let w; try { w = parse(b); } catch { return null; } const [a, n] = w.chunks.data, head = fromB64(kept.head), f = tag(head, 12) === 'fmt ' ? 20 : -1, g = w.chunks['fmt '][0]; if (n !== kept.bytes || checkOf(b.subarray(a, a + n)) !== kept.check) return null;
  if (f > 0 && !(u16(head, f + 2) === w.channels && u32(head, f + 4) === w.rate && u16(head, f + 14) === w.bits && u16(b, g) === 1)) return null; return concat([head, b.subarray(a, a + n), fromB64(kept.tail)]);
}
/** The start of a kept file, enough to take its settings from. */
export const restoreHead = (kept) => fromB64(kept.head);
/** A plain file of the unit with this sound (demo mode, tests). */
export function demoWav(x, two = false, rate = 44100) { const n = two ? 2 : 1, data = new Uint8Array(2 * n * x.length), v = new DataView(data.buffer); x.forEach((s, i) => { for (let k = 0; k < n; k++) v.setInt16(2 * (i * n + k), s, true); }); return plainFile(data, n, rate, null); }
const plainFile = (data, n, rate, settings) => riff([chunk('fmt ', [...le(1, 2), ...le(n, 2), ...le(rate, 4), ...le(rate * 2 * n, 4), ...le(2 * n, 2), ...le(16, 2)]), chunk('vmdl', settings || concat([ascii('VP9K'), D.initSound().slice(S, S + 0x2c)])), chunk('data', data)]);
/** Any sound as a file of the unit that is not encoded: { bytes, text: what was done }. like: a file or the head of one whose settings it gets. */
export async function fromSound(file, like = null, say = () => true) {
  const s = await readSound(file), done = [], rate = RATES.includes(s.rate) ? s.rate : RATES.find((r) => r > s.rate) ?? 48000; let ch = s.channels.length > 2 ? mono(s.channels, 'mix') : s.channels;
  if (ch !== s.channels) done.push(`${s.channels.length} channels mixed to one`); if (rate !== s.rate) { ch = await resample(ch, s.rate, rate, say); if (!ch) return null; done.push(`${s.rate} Hz changed to ${rate}`); }
  const top = peak(ch); if (top > 1) { ch = normalize(ch, 0); done.push(`level lowered by ${Math.max(0.1, toDb(top)).toFixed(1)} dB`); }
  const n = ch.length, frames = ch[0].length, data = new Uint8Array(2 * n * frames), v = new DataView(data.buffer); ch.forEach((c, k) => { for (let i = 0; i < frames; i++) v.setInt16(2 * (i * n + k), Math.max(-32768, Math.min(32767, Math.round(c[i] * 32768))), true); });
  const m = like && (() => { try { const w = parse(like); return w.chunks.vmdl && like.slice(w.chunks.vmdl[0], w.chunks.vmdl[0] + 0x30); } catch { return null; } })();
  return { bytes: plainFile(data, n, rate, m), text: done.join(', ') };
}

// ------------------------------------------------------------------ names on the disk
const PREFIX = /^VP9(SAM|RAW|PFM)(.*)\.(WAV|VPW|VP9|PFM)$/i;
/** { kind: 'SAM' | 'RAW' | 'PFM' | '' (another WAV or AIFF file), name } of a file name, or null. */
export function named(file) { const base = file.replace(/^.*[\\/]/, ''), m = PREFIX.exec(base); if (m) return { kind: m[1].toUpperCase(), name: m[2].trimEnd() }; return /\.(wav|aif|aiff)$/i.test(base) ? { kind: '', name: base.replace(/\.[^.]*$/, '') } : /\.pfm$/i.test(base) ? { kind: 'PFM', name: base.slice(0, -4) } : null; }
export const cleanName = (name, n = 15) => String(name).replace(/[^ -~]|["*/:<>?\\|]/g, '_').slice(0, n);
export const fileName = (kind, name) => `VP9${kind}${cleanName(name, kind === 'PFM' ? 16 : 15).padEnd(kind === 'PFM' ? 16 : 15)}.${kind === 'PFM' ? 'PFM' : 'WAV'}`;

// ------------------------------------------------------------------ .PFM
export const PFM = 0xb10, NAMES = 0xe5e, PFMSIZE = NAMES + 15 * D.SAMPLES;
const CS = 0x78, PS = 0x74, KS = 0x1c, partFile = (i) => CS + i * (PS + D.KEYS * KS), at = (i) => D.partAt(i);
export function readPfm(b) {
  if (b.length < PFM) throw new Error('This is not a performance file of the VP-9000.'); const d = D.initPerf(), num = (o, a) => D.put7(d, o, 2, Math.min(1023, (b[a] << 8) | b[a + 1]));
  d.set(b.subarray(0, 0x4c), 0); d.set([b[0x4c] >> 4, b[0x4c] & 15, b[0x4d] >> 4, b[0x4d] & 15], 0x4c); d.set(b.subarray(0x4e, 0x76), 0x50);
  for (let i = 0; i < D.PARTS; i++) { const f = partFile(i); d.set(b.subarray(f, f + D.PART), at(i)); num(at(i), f); for (let k = 0; k < D.KEYS; k++) { const g = f + PS + k * KS; d.set(b.subarray(g, g + KS), D.keyAt(i, k)); num(D.keyAt(i, k), g); } }
  if (d.some((x) => x > 127)) throw new Error('This performance file is damaged.'); return d;
}
/** The names of the samples that the file expects: [1024]. */
export const pfmNames = (b) => (b.length >= PFMSIZE ? range(D.SAMPLES, (n) => tag(b, NAMES + 15 * n, 15).replace(/[^ -~]/g, ' ').trimEnd()) : []);
/** The file with the performance d in it; everything after it stays. */
export function writePfm(b, d) {
  const o = Uint8Array.from(b), num = (a, from) => { const v = D.bits7(d, from, 2); o[a] = v >> 8; o[a + 1] = v & 255; };
  o.set(d.subarray(0, 0x4c), 0); o[0x4c] = (d[0x4c] << 4) | d[0x4d]; o[0x4d] = (d[0x4e] << 4) | d[0x4f]; o.set(d.subarray(0x50, 0x78), 0x4e);
  for (let i = 0; i < D.PARTS; i++) { const f = partFile(i); o.set(d.subarray(at(i), at(i) + D.PART), f); num(f, at(i)); for (let k = 0; k < D.KEYS; k++) { const g = f + PS + k * KS; o.set(d.subarray(D.keyAt(i, k), D.keyAt(i, k) + KS), g); num(g, D.keyAt(i, k)); } }
  return o;
}
export const isPfm = (b) => b.length >= PFMSIZE;

// The samples of the electribe sampler: its card file e2sSample.all, and the single WAV files that it writes. No MIDI message
// carries a sample. The file is a table of 1020 places (one for each sample number) and WAV files, each with a chunk "korg"
// that holds the unit's own settings. From the unit's program (tools/korg/e2, tests/korg-e2-emu.test.js) and from what
// Oe2sSLE (Jonathan Taquet) tells about the format. docs/devices/korg-electribe-sampler.md.
import { FIRST_SAMPLE, USER_SAMPLE, three } from './korg-e2-data.js';

const HEAD = 0x1000, PLACES = 1020, ESLI = 1172, TAG = [...'e2s sample all\x1a\0'].map((c) => c.charCodeAt(0));
/** Sample values: 18-998, shown as 019-999; from FIRST on they are the user's. ROOM: bytes of all WAV files. */
export const LOWEST = FIRST_SAMPLE, FIRST = USER_SAMPLE, LAST = 998, ROOM = 26214396, TOP_RATE = 48000;
export const CATEGORIES = ['Analog', 'Audio In', 'Kick', 'Snare', 'Clap', 'HiHat', 'Cymbal', 'Hits', 'Shots', 'Voice', 'SE', 'FX', 'Tom', 'Perc.', 'Phrase', 'Loop', 'PCM', 'User'];
const text = (b, o, n) => { let t = ''; for (let i = 0; i < n && b[o + i]; i++) t += String.fromCharCode(b[o + i]); return t; };
const r16 = (b, o) => b[o] | b[o + 1] << 8, r32 = (b, o) => (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0, w16 = (b, o, v) => { b[o] = v; b[o + 1] = v >> 8; }, w32 = (b, o, v) => { w16(b, o, v); w16(b, o + 2, v >>> 16); };
const put = (b, o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };

// ------------------------------------------------------------------ one sample: { wav: the whole WAV file }
/** The parts of a WAV file: { fmt, data: [from, length], esli } (offsets), or null. */
function chunks(b) {
  if (!b || text(b, 0, 4) !== 'RIFF' || text(b, 8, 4) !== 'WAVE') return null;
  const out = {};
  for (let p = 12; p + 8 <= b.length;) {
    const id = text(b, p, 4), n = r32(b, p + 4); if (p + 8 + n > b.length) break;
    if (id === 'fmt ' && n >= 16) out.fmt = p + 8; if (id === 'data') out.data = [p + 8, n];
    if (id === 'korg' && n >= 8 + ESLI && text(b, p + 8, 4) === 'esli' && r32(b, p + 12) === ESLI) out.esli = p + 16;
    p += 8 + n + (n & 1);
  }
  return out.fmt && out.data ? out : null;
}
/** A WAV file with the unit's own settings, 16 bits, one or two channels -> a sample, or null. */
export function ownSample(b) {
  const c = chunks(b); if (!c?.esli || r16(b, c.fmt) !== 1 || r16(b, c.fmt + 14) !== 16 || ![1, 2].includes(r16(b, c.fmt + 2)) || c.data[1] < 4) return null;
  return { wav: Uint8Array.from(b.subarray(0, 8 + r32(b, 4))), n: r16(b, c.esli) };
}
const at = (s) => { const c = chunks(s.wav); return { ...c, e: c.esli, ch: r16(s.wav, c.fmt + 2) }; };
export const labelOf = (s) => three(s.n + 1);
/** Its settings; positions in sample frames. loop: null, or the frame it goes back to. */
export function read(s) {
  const { e, ch, data } = at(s), b = s.wav, w = 2 * ch, start = r32(b, e + 0x28) / w, end = start + r32(b, e + 0x30) / w, loop = start + r32(b, e + 0x2c) / w;
  return { name: text(b, e + 2, 16).trimEnd(), category: r16(b, e + 0x12), stereo: ch === 2, frames: data[1] / w, rate: r32(b, e + 0x48), start: Math.floor(start), end: Math.floor(end), loop: !b[e + 0x34] && loop < end ? Math.floor(loop) : null, tune: b[e + 0x4d] << 24 >> 24, loud: !!b[e + 0x42], slices: b[e + 0x490] };
}
/** The same sample with other settings (as read() names them). */
export function change(s, p) {
  const { e, ch } = at(s), b = Uint8Array.from(s.wav), w = 2 * ch, r = { ...read(s), ...p };
  if (p.name !== undefined) { b.fill(0, e + 2, e + 18); put(b, e + 2, p.name.replace(/[^ -~]/g, '_').slice(0, 16)); }
  if (p.category !== undefined) w16(b, e + 0x12, p.category); if (p.tune !== undefined) b[e + 0x4d] = p.tune & 255; if (p.loud !== undefined) b[e + 0x42] = p.loud ? 1 : 0;
  if (p.start !== undefined || p.end !== undefined || p.loop !== undefined) {
    const on = r.loop !== null, was = r32(b, e + 0x28) / w;
    w32(b, e + 0x28, r.start * w); w32(b, e + 0x30, (r.end - r.start) * w); w32(b, e + 0x2c, on ? Math.max(0, r.loop - r.start) * w : (r.end - r.start) * w); b[e + 0x34] = on ? 0 : 1;
    if (r.start !== was) for (let i = 0; i < 64; i++) { const o = e + 0x50 + 16 * i; if (r32(b, o + 4)) w32(b, o, r32(b, o) + was - r.start); } // (slices count from Start)
  }
  return { ...s, wav: b };
}
const withNumber = (s) => { const { e } = at(s), b = Uint8Array.from(s.wav); if (r16(b, e) !== s.n) { w16(b, e, s.n); w16(b, e + 0x14, s.n + 50); w16(b, e + 0x4e, s.n); } return b; };
export const soundOf = (s) => { const { data: [o, n], ch } = at(s), v = new DataView(s.wav.buffer, s.wav.byteOffset + o, n), frames = n / 2 / ch; return Array.from({ length: ch }, (_, c) => Int16Array.from({ length: frames }, (_x, i) => v.getInt16(2 * (i * ch + c), true))); };
/** The WAV file of a sample, as the unit writes it. Imported again unchanged, it gives the same bytes. */
export const wavOfSample = (s) => withNumber(s);
/** The unit keeps the rate also as a number of 3072 steps an octave. */
export const periodOf = (rate) => Math.max(0, Math.min(65535, Math.round(63132 - Math.log2(rate) * 3072)));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** 16-bit channels -> a sample, with the settings that the unit's own WAV import gives. old: the one it replaces (its name, category and level stay). */
export function sampleFrom(channels, rate, { name = '', loop = null, old = null, n = FIRST } = {}) {
  const ch = channels.length, frames = channels[0].length, w = 2 * ch, size = frames * w; if (frames < 3) throw new Error('The sound is too short.');
  if (old && read(old).rate === rate && read(old).stereo === (ch === 2)) { const was = soundOf(old); if (was.every((x, c) => same(x, channels[c]))) return { ...old }; }
  const b = new Uint8Array(size + 0x4d0), v = new DataView(b.buffer); let o = 0; const w4 = (t) => { put(b, o, t); o += 4; }, d4 = (x) => { v.setUint32(o, x, true); o += 4; }, d2 = (x) => { v.setUint16(o, x, true); o += 2; };
  w4('RIFF'); d4(size + 0x4c8); w4('WAVE'); w4('fmt '); d4(16); d2(1); d2(ch); d4(rate); d4(rate * w); d2(w); d2(16); w4('data'); d4(size);
  for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) d2(channels[c][i] & 0xffff);
  w4('korg'); d4(ESLI + 8); w4('esli'); d4(ESLI);
  const e = o, was = old ? read(old) : null; w16(b, e, n); put(b, e + 2, (was?.name ?? name).replace(/[^ -~]/g, '_').slice(0, 16)); w16(b, e + 0x12, was?.category ?? 17); w16(b, e + 0x14, n + 50); b[e + 0x19] = 0x7f; b[e + 0x1b] = 1;
  w16(b, e + 0x22, periodOf(rate)); w16(b, e + 0x24, 0xffff); w32(b, e + 0x2c, size - w); w32(b, e + 0x30, size - w); b[e + 0x34] = 1; w32(b, e + 0x3c, size); b[e + 0x40] = 1; b[e + 0x41] = ch === 2 ? 1 : 0; b[e + 0x42] = was?.loud ? 1 : 0; b[e + 0x43] = 1; w16(b, e + 0x44, 0x4b0); w32(b, e + 0x48, rate); w16(b, e + 0x4e, n);
  const s = { wav: b, n }; if (was?.tune) b[e + 0x4d] = was.tune & 255;
  const to = loop ? Math.min(loop.end, frames - 1) : 0; return loop && loop.start < to ? change(s, { end: to, loop: loop.start }) : s;
}

// ------------------------------------------------------------------ the file
export const isCard = (b) => b?.length >= HEAD && TAG.every((v, i) => b[i] === v);
/** -> { samples, bad: labels of what cannot be read } */
export function openCard(b) {
  if (!isCard(b)) throw new Error('This is not a sample file of the electribe sampler (e2sSample.all).');
  const samples = [], bad = [];
  for (let i = 0; i < PLACES; i++) {
    const o = r32(b, 0x10 + 4 * i); if (!o) continue;
    const s = o >= HEAD && o + 12 < b.length && o + 8 + r32(b, o + 4) <= b.length ? ownSample(b.subarray(o, o + 8 + r32(b, o + 4))) : null;
    if (s) samples.push({ ...s, n: i }); else bad.push(three(i + 1));
  }
  return { samples, bad };
}
export const room = (samples) => { const used = samples.reduce((n, s) => n + s.wav.length, 0); return { used: used / ROOM, seconds: Math.max(0, ROOM - used - 0x4d0) / 2 / 44100 }; };
export function buildCard(samples) {
  const list = [...samples].sort((x, y) => x.n - y.n).map((s) => ({ n: s.n, wav: withNumber(s) })), size = list.reduce((n, s) => n + s.wav.length + (s.wav.length & 1), 0);
  if (size > ROOM) throw new Error('The samples do not fit in the unit. Remove one, or use mono or a lower rate.');
  const out = new Uint8Array(HEAD + size); out.set(TAG); let o = HEAD;
  for (const s of list) { w32(out, 0x10 + 4 * s.n, o); out.set(s.wav, o); o += s.wav.length + (s.wav.length & 1); }
  return out;
}

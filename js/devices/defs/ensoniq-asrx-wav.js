// The Sample files page of the ASR-X: it saves samples as AIFF files on DOS floppies and loads AIFF and WAV files. Here they are WAV
// files on the computer, and go back as the unit's own AIFF files, to which its saved sounds point by name.
// Read from its own software 2.67 and tried with it on a disk image in the emulator (tools/ensoniq/asrx/check_wav.mjs);
// docs/devices/samples-as-wav.md. Nothing here goes over MIDI.
//
// The unit's AIFF file: APPL 'ENSQ' (loop mode, tuning, loop flag), COMM, INST, MARK, SSND, all 16-bit.
//   loop mode: 0 none, 1 backward, 2 forward, 3 there and back. The mark of the loop's end is its last frame (other programs mean the one after it).
//   tuning: 256 steps a semitone, down from the key: STEPS(rate) - 256 * base note. INST always says key 60, so the base note is only in the tuning.
//   The unit rounds the rate to its steps: 44.1 kHz becomes 44102.31.
// A WAV file made from one holds the first bytes of that AIFF file in a chunk 'ensq': unchanged, it becomes the same file again, byte for byte.
import { samplesPage } from '../../core/sample/page.js';
import { readAudio, wavBytes } from '../../core/sample/file.js';
import { aiffToWav } from '../../core/wav.js';

export const RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000];
export const USE = { key: 'unit', label: 'ASR-X', rates: { min: 4000, max: 96000 }, choices: RATES.slice(1), bits: [16], also: [8], float: false, channels: 2, plain: true, aiff: true };
export const NAME = {
  length: 8, upper: true, gap: '', chars: (c) => (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || "!#$%&'()-@^_{}".includes(String.fromCharCode(c)),
  help: 'Up to 8 characters: A to Z, 0 to 9, - _ ! # $ % & \' ( ) @ ^ { }',
};

const CLOCK = 1e6 / 33.6; // the rate of no steps
const steps = (rate) => Math.round(3072 * Math.log2(rate / CLOCK));
/** A rate as the unit rounds it: the usual one it was. A very high or low one is only its way to write a low or high key: moved by octaves. */
export function plainRate(rate) { if (rate > 200000) while (rate > 96100) rate /= 2; while (rate < 3900 && rate > 0) rate *= 2; return RATES.concat(88200, 96000).find((r) => steps(r) === steps(rate)) ?? Math.round(rate); }
const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
function chunks(b, little) {
  const v = view(b); const out = {};
  for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, little); out[tag(b, p)] ??= { at: p + 8, size: Math.min(n, b.length - p - 8) }; p += 8 + n + (n & 1); }
  return out;
}
const isAiff = (b) => b.length > 12 && tag(b, 0) === 'FORM' && tag(b, 8) === 'AIFF';
function marks(b, c) { const v = view(b); const out = new Map(); if (c.MARK) for (let i = 0, p = c.MARK.at + 2; i < v.getUint16(c.MARK.at) && p + 7 <= b.length; i++) { out.set(v.getUint16(p), v.getUint32(p + 2)); if (b[p + 6] === 8 && tag(b, p + 7) + tag(b, p + 11) === 'end loop') out.unit = true; p += 6 + ((b[p + 6] + 2) & ~1); } return out; }
const rateAt = (v, o) => (v.getUint32(o + 2) * 2 ** 32 + v.getUint32(o + 6)) * 2 ** ((v.getUint16(o) & 0x7fff) - 16383 - 63);
function putRate(v, o, rate) { const e = Math.floor(Math.log2(rate)); const m = BigInt(rate) << BigInt(63 - e); v.setUint16(o, 16383 + e); v.setUint32(o + 2, Number(m >> 32n)); v.setUint32(o + 6, Number(m & 0xffffffffn)); }

/** Base note, cents (as in 'smpl': 2 ** 32 a semitone) and loop of an AIFF file as the unit takes them, or null: not an AIFF file. */
function aiffFacts(b) {
  if (!isAiff(b)) return null;
  const c = chunks(b, false); const v = view(b); if (!c.COMM || !c.SSND) return null;
  const m = marks(b, c); const inst = c.INST?.size >= 14 ? c.INST.at : 0; const own = c.APPL?.size >= 14 && tag(b, c.APPL.at) === 'ENSQ' ? c.APPL.at : 0;
  const frames = v.getUint32(c.COMM.at + 2); const rate = plainRate(rateAt(v, c.COMM.at + 8));
  let note = 60; let part = 0; let loop = null;
  if (own) { const t = steps(rate) - v.getInt16(own + 6); note = Math.floor(t / 256); part = t & 255; } else if (inst) { const n = v.getInt8(inst); if (n >= 0) note = n; }
  if (inst) {
    const mode = v.getUint16(inst + 8); const kind = own && v.getUint16(own + 8) === mode ? v.getUint16(own + 4) : [0, 2, 3][mode] ?? 0;
    const start = m.get(v.getUint16(inst + 10)); const end = m.get(v.getUint16(inst + 12)) - (own || m.unit ? 0 : 1);
    if (kind && start <= end && end < frames) loop = { type: { 1: 2, 2: 0, 3: 1 }[kind] ?? 0, start, end };
  }
  return { own: !!own, rate, frames, note: Math.max(0, Math.min(127, note)), part, loop };
}
/** The same of a WAV file. */
function wavFacts(b) {
  const c = chunks(b, true); const v = view(b); const f = c['fmt '].at; const frames = Math.floor(c.data.size / v.getUint16(f + 12, true)); let note = 60; let part = 0; let loop = null;
  if (c.smpl?.size >= 36) {
    const s = c.smpl.at; note = Math.min(127, v.getUint32(s + 12, true)); part = Math.min(255, Math.round(v.getUint32(s + 16, true) / 2 ** 24));
    if (v.getUint32(s + 28, true) && c.smpl.size >= 60) { const l = { type: v.getUint32(s + 40, true), start: v.getUint32(s + 44, true), end: v.getUint32(s + 48, true) }; if (l.type < 3 && l.start <= l.end && l.end < frames) loop = l; }
  }
  return { rate: v.getUint32(f + 4, true), frames, note, part, loop };
}
const same = (a, b) => ['rate', 'frames', 'note', 'part'].every((k) => a[k] === b[k]) && ['type', 'start', 'end'].every((k) => a.loop?.[k] === b.loop?.[k]);
const chunk = (id, body) => { const o = new Uint8Array(8 + body.length + (body.length & 1)); put(o, 0, id); view(o).setUint32(4, body.length, true); o.set(body, 8); return o; };
function join(list) { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of list) { o.set(x, p); p += x.length; } return o; }

/** A file of the unit's disk as a WAV file, loop and base note with it. A WAV file stays as it is. */
export function toWav(b) {
  const f = aiffFacts(b); if (!f) return isAiff(b) ? b : tag(b, 0) === 'FORM' ? aiffToWav(b) : b;
  const w = aiffToWav(b); const v = view(w); const size = v.getUint32(40, true); const out = [w.slice(0, 44 + size + (size & 1))];
  const h = view(out[0]); h.setUint32(24, f.rate, true); h.setUint32(28, f.rate * h.getUint16(32, true), true);
  const s = new Uint8Array(f.loop ? 60 : 36); const x = view(s); x.setUint32(8, Math.round(1e9 / f.rate), true); x.setUint32(12, f.note, true); x.setUint32(16, f.part * 2 ** 24, true);
  if (f.loop) { x.setUint32(28, 1, true); x.setUint32(40, f.loop.type, true); x.setUint32(44, f.loop.start, true); x.setUint32(48, f.loop.end, true); }
  out.push(chunk('smpl', s));
  const c = chunks(b, false).SSND; if (f.own && c.at + 8 + size === b.length) out.push(chunk('ensq', b.slice(0, c.at + 8)));
  const all = join(out); view(all).setUint32(4, all.length - 8, true); return all;
}

/** A WAV file as the unit's AIFF file. An AIFF file stays as it is. */
export function toAiff(b) {
  if (tag(b, 0) === 'FORM') return b;
  let c = chunks(b, true); let v = view(b); const f = c['fmt '].at;
  if (v.getUint16(f, true) !== 1 || v.getUint16(f + 14, true) !== 16) { const s = readAudio(b); const plain = wavBytes({ ...s, bits: 16 }); const w = join([plain, ...(c.smpl ? [chunk('smpl', b.slice(c.smpl.at, c.smpl.at + c.smpl.size))] : [])]); view(w).setUint32(4, w.length - 8, true); return toAiff(w); }
  const facts = wavFacts(b); const ch = v.getUint16(f + 2, true); const n = facts.frames * ch * 2; const sound = new Uint8Array(n); const from = c.data.at;
  for (let i = 0; i < n; i += 2) { sound[i] = b[from + i + 1]; sound[i + 1] = b[from + i]; }
  if (c.ensq) { const head = b.slice(c.ensq.at, c.ensq.at + c.ensq.size); const whole = join([head, sound]); const was = aiffFacts(whole); const k = was?.own ? chunks(whole, false) : null; if (k && view(whole).getUint16(k.COMM.at) === ch && k.SSND.size === n + 8 && same(was, facts)) return whole; }
  // The unit keeps a base note of 21 to 108 from INST; anything else only fits into its own tuning
  const own = facts.part || facts.note < 21 || facts.note > 108 || facts.loop?.type === 2; const mode = !facts.loop ? 0 : { 0: 2, 1: 3, 2: 1 }[facts.loop.type]; const play = { 0: 0, 1: 0, 2: 1, 3: 2 }[mode];
  const o = new Uint8Array((own ? 172 : 124) + n); v = view(o); put(o, 0, 'FORM'); v.setUint32(4, o.length - 8); put(o, 8, 'AIFF'); let p = 12;
  if (own) { put(o, p, 'APPL'); v.setUint32(p + 4, 40); put(o, p + 8, 'ENSQ'); v.setUint16(p + 12, mode); v.setInt16(p + 14, Math.max(-32768, Math.min(32767, steps(facts.rate) - 256 * facts.note - facts.part))); v.setUint16(p + 16, play); p += 48; }
  put(o, p, 'COMM'); v.setUint32(p + 4, 18); v.setUint16(p + 8, ch); v.setUint32(p + 10, facts.frames); v.setUint16(p + 14, 16); putRate(v, p + 16, facts.rate); p += 26;
  put(o, p, 'INST'); v.setUint32(p + 4, 20); o[p + 8] = own ? 60 : facts.note; o[p + 11] = 127; o[p + 13] = 127; v.setUint16(p + 16, play); v.setUint16(p + 20, 1); p += 28;
  put(o, p, 'MARK'); v.setUint32(p + 4, 34); v.setUint16(p + 8, 2); v.setUint32(p + 12, facts.loop?.start ?? 0); o[p + 16] = 8; put(o, p + 17, 'beg loop'); v.setUint16(p + 26, 1); v.setUint32(p + 28, facts.loop?.end ?? facts.frames - 1); o[p + 32] = 8; put(o, p + 33, 'end loop'); p += 42;
  put(o, p, 'SSND'); v.setUint32(p + 4, n + 8); o.set(sound, p + 16); return o;
}
/** What goes onto the disk under this name: the unit reads both kinds. Its WAV reader takes the low half of the cents for a tuning: they are left out. */
export function onDisk(name, b) {
  if (!/\.wave?$/i.test(name)) return toAiff(b);
  if (tag(b, 0) !== 'RIFF') return b;
  const c = chunks(b, true).smpl; if (!(c?.size >= 36) || !view(b).getUint16(c.at + 16, true)) return b;
  const o = b.slice(); view(o).setUint16(c.at + 16, 0, true); return o;
}

function demoFiles() {
  const make = (rate, s, fn, ch = 1) => Array.from({ length: ch }, (_, c) => Float32Array.from({ length: Math.round(rate * s) }, (_x, i) => fn(i / rate, c)));
  const wav = (channels, rate, bits = 16) => wavBytes({ channels, rate, bits });
  const looped = (w, note, start, end) => { const s = new Uint8Array(60); const x = view(s); x.setUint32(12, note, true); x.setUint32(28, 1, true); x.setUint32(44, start, true); x.setUint32(48, end, true); const o = join([w, chunk('smpl', s)]); view(o).setUint32(4, o.length - 8, true); return o; };
  return {
    'WAVES/KICK.AIF': toAiff(wav(make(44100, 0.5, (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)), 44100)),
    'WAVES/TONEA3.AIF': toAiff(looped(wav(make(44100, 1, (t) => 0.5 * Math.sin(2 * Math.PI * 220 * t)), 44100), 57, 22050, 44099)),
    'WAVES/WIDE.WAV': wav(make(48000, 1, (t, c) => 0.4 * Math.sin(2 * Math.PI * (330 + c) * t), 2), 48000, 24),
  };
}

export const sampleFiles = samplesPage({
  key: 'samplefiles', label: 'Sample files', model: 'ASR-X', medium: 'disk', path: [], pickerId: 'ensoniq-asrx-samples', loops: true, replace: true,
  sameLength: 'The ASR-X loads a saved sound only when its samples have the length they had.',
  codec: { ext: 'AIF', wav: toWav, disk: onDisk, rate: plainRate },
  uses: [USE], kinds: [['unit', 'ASR-X', USE]], name: NAME, backup: 'BACKUP', keep: [],
  open: ['On the ASR-X, save the samples on a floppy disk.', 'Put the disk into the drive of this computer.', 'Press "Open the disk..." here and select the disk, or a folder of it.'],
  close: ['Eject the disk safely on this computer.', 'Put it into the ASR-X.'],
  openNote: 'The ASR-X saves samples as AIFF files on a DOS floppy. "Save as WAV" makes WAV files of them with loop and base note. A file that goes back becomes an AIFF file of the unit again; an unchanged one is the same as before, byte for byte. No sound can be sent over MIDI. A saved sound finds its samples by file name: keep the name, and replace the file. The new file must have the same length. The sound keeps its own rate, loop and base note. If the browser refuses the disk itself, select a folder of it, or use a copy of the disk. Samples can also be prepared without the disk and saved on this computer.',
  guide: [
    { title: 'Load a sample', steps: ['Press [Disk Load]. Select Floppy Disk and press [Enter/Yes].', 'Turn the Parameter knob to 1-AIF WAVE, or to 1-WAV WAVE for a WAV file.', 'Select the file with the Value knob and press [Enter/Yes]. The sample is then in the ScratchPad.'], note: 'The unit lists the files of the folder WAVES and those in no folder.' },
    { title: 'Save a sample', steps: ['Load or record the sample: the unit saves the one in the ScratchPad.', 'Press [Disk Save]. Select Floppy Disk and press [Enter/Yes].', 'Turn the Parameter knob to 1-AIF WAVE and set the name with the Value knob.', 'Press [Enter/Yes]. The file goes into the folder WAVES.'], note: '1-SOUND and ALL-SOUNDS save sounds together with their samples.' },
  ],
  limitsNote: 'The ASR-X has 2 MB of memory, more with a memory module.', demo: demoFiles,
});

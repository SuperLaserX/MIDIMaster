// The disks of the Roland S-550 (720 KB, no file system): their samples as WAV files and back to the same bytes, new disks, and the disks of
// the S-50. No DOM. Read from the S-550's own program (System 1.13, its Convert utility for the S-50) in an emulator, and compared with what
// it saves itself; docs/devices/roland-s550.md.
//
//   0: 4 zeros, "S550 MT25B", 0, 4, 15 spaces, FE; texts from 20; its program from 200 (a disk without one cannot start the unit)
//   FC00 patches, 16 x 256    10C00 function parameters    10D00 MIDI parameters    10E00 tones, 32 x 128    11E00 the first 16 bytes of each tone
//   12000 the sound: bank A, then bank B, 18 segments of 12,288 words each; two words in three bytes: w1 >> 4, w1 & 15 | w2 & 15, w2 >> 4
// A disk is one block: its patches name tones 0 to 31, its tones banks 0 and 1. Block II of the unit adds 32 and 2.
// An S-50 disk has "S-50 MT25A" and 8 patches of 512 bytes at FC00; tones and sound are the same.
import { wavOf, exactValues, openFiles, readSound, toValues, checkOf, toB64, fromB64 } from '../../core/sample/keep.js';
import { isHfe, fromHfe, toHfe } from '../../core/disk/hfe.js';
import * as D from './roland-s550-data.js';
import { trimmed, withTail, toneOf, toUnsigned, toUnit } from './roland-s550-wav.js';

const { range, PATCH, TONE, SEGMENT, SEGMENTS, F, X } = D;
export const SIZE = 737280, SIDECAR = 'disk.json', FORMAT = 'roland-s550-disk', AT = { patch: 0xfc00, func: 0x10c00, midi: 0x10d00, tone: 0x10e00, list: 0x11e00, sound: 0x12000 }, DISK_PATCHES = 16, DISK_TONES = 32;
export const LAYOUT = { name: 'S-550', tracks: 80, sides: 2, sectors: range(9, (i) => [i + 1, 512]), order: [5, 1, 6, 2, 7, 3, 8, 4, 9], rate: 250, gap: [32, 84], drive: 0 };
const ascii = (t) => [...t].map((c) => c.charCodeAt(0)), IDS = { 'S550 MT25B': 'S-550', 'S-50 MT25A': 'S-50', 'S-51 MT25A': 'S-50' };
const pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer()), plain = (t) => t.replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '').trim() || 'Sample';

// ------------------------------------------------------------------ the parts of an image
export const patchOf = (b, i) => b.slice(AT.patch + PATCH * i, AT.patch + PATCH * (i + 1)), toneOfDisk = (b, i) => b.slice(AT.tone + TONE * i, AT.tone + TONE * (i + 1));
export const labelOf = (b) => String.fromCharCode(...b.subarray(AT.func + F.label, AT.func + F.label + D.LABEL)).replace(/[^ -~]/g, ' ');
const eachKey = (d, f) => { for (const o of [D.FIRST, D.SECOND]) for (let k = 0; k < D.KEYS; k++) d[o + k] = f(d[o + k]); return d; };
/** A patch or a tone of the unit as a disk has it, and back for block 0 or 1. */
export const patchToDisk = (d) => eachKey(Uint8Array.from(d), (v) => (v & 0x80 ? 0xdf : v & 31)), patchToBlock = (d, block) => eachKey(Uint8Array.from(d), (v) => (v & 0x80 ? 0xdf : v & 31) | (block << 5));
export const toneToDisk = (d) => { const o = Uint8Array.from(d); o[9] &= 31; if (o[0x0d] < 4) o[0x0d] &= 1; return o; }, toneToBlock = (d, block) => { const o = Uint8Array.from(d); o[9] = (o[9] & 31) | (block << 5); if (o[0x0d] < 4) o[0x0d] = (o[0x0d] & 1) | (block << 1); return o; };
export function putPatch(b, i, d) { b.set(patchToDisk(d), AT.patch + PATCH * i); return b; }
export function putTone(b, i, d) { const o = toneToDisk(d); b.set(o, AT.tone + TONE * i); b.set(o.subarray(0, 16), AT.list + 16 * i); return b; }
/** Words of the sound from segment `top` of a bank, signed as the unit has them. They start at an even word. */
export function wordsAt(b, bank, top, n) { const o = new Uint16Array(n); let p = AT.sound + ((bank & 1) * SEGMENTS + top) * SEGMENT * 1.5; for (let i = 0; i < n; i += 2, p += 3) { o[i] = (b[p] << 4) | (b[p + 1] >> 4); if (i + 1 < n) o[i + 1] = (b[p + 2] << 4) | (b[p + 1] & 15); } return o; }
export function putWords(b, bank, top, w) { let p = AT.sound + ((bank & 1) * SEGMENTS + top) * SEGMENT * 1.5; for (let i = 0; i < w.length; i += 2, p += 3) { const x = w[i], y = w[i + 1] ?? 0; b[p] = x >> 4; b[p + 1] = ((x & 15) << 4) | (y & 15); b[p + 2] = y >> 4; } return b; }
const inside = (d) => !D.isEmpty(d) && D.topOf(d) + D.segsOf(d) <= SEGMENTS;
export const tonesOf = (b) => range(DISK_TONES, (i) => toneOfDisk(b, i)), samplesOf = (b) => tonesOf(b).map((d, i) => ({ i, d })).filter(({ d }) => inside(d) && !D.isSub(d));
/** The values of a sample, unsigned. */
export const valuesOf = (b, d) => toUnsigned(wordsAt(b, D.bankOf(d), D.topOf(d), D.wordsOf(d)));
const store = (b, d, values) => { const w = new Uint16Array(D.wordsOf(d)); w.set(toUnit(values.subarray(0, w.length))); return putWords(b, D.bankOf(d), D.topOf(d), w); };

// ------------------------------------------------------------------ a new disk; the disks of the S-50
const line = (b, i, t) => b.set(ascii(t.padEnd(31)), 0x20 + 32 * i);
/** An empty disk without a program: the unit loads it, but cannot start from it. */
export function blank(label = '') {
  const b = new Uint8Array(SIZE); b.set([0, 0, 0, 0, ...ascii('S550 MT25B'), 0, 4, ...ascii(' '.repeat(15)), 0xfe]); line(b, 0, 'S-550 sound disk. No system.');
  const p = D.initPlay(); D.putText(p, F.label, D.LABEL, label); b.set(p.subarray(0, 256), AT.func); b.set(p.subarray(D.MIDI), AT.midi); for (let i = 0; i < DISK_PATCHES; i++) putPatch(b, i, D.initPatch('')); for (let i = 0; i < DISK_TONES; i++) putTone(b, i, D.initTone('', i)); return b;
}
// The pieces of a patch: [place in the S-50's 512 bytes, place in the S-550's 256, bytes]
const PIECES = [[0, 0, 0x0f], [0x13, 0x0f, 2], [0x34, 0x11, D.KEYS], [0xb4, 0x7e, D.KEYS], [0x128, 0xeb, 7]];
export const patchFrom50 = (s) => { const o = new Uint8Array(PATCH); for (const [a, b, n] of PIECES) o.set(s.subarray(a, a + n), b); return o; };
export function patchTo50(d, onto) { const o = Uint8Array.from(onto ?? new Uint8Array(512)); for (const [a, b, n] of PIECES) for (let i = 0; i < n; i++) { const v = d[b + i]; o[a + i] = (b === D.FIRST || b === D.SECOND) && v > 0x7f ? 0x1f : v; } return o; }
/** What the S-550's Convert sets in a tone of the S-50, whose program does not have these settings. */
export function toneFrom50(s) {
  const o = Uint8Array.from(s), set = (at, ...v) => o.set(v, at); set(0x1a, 0); set(0x1d, 1); set(0x20, 0); set(0x22, 0, 0, 0); set(0x26, 0x7f, 0, 0); set(0x2a, 0, 0, 0, 2, 0, 0, 2, 1, 1); set(0x6b, 1, 2, 0x7f, 0x7f, 0x7f, 0x7f, 0, 0x7f, 0, 0x7f, 0, 0x7f, 0, 0x7f, 0, 0x7f, 0, 0x7f, 1);
  if (o[0x0c] < 12 || o[0x0c] > 108) o[0x0c] = 0x48; if (o[0x0d] > 1) o[0x0d] = 4; return o;
}
function from50(s) { const b = blank(); b.set(s.subarray(AT.func + F.label, AT.func + F.label + D.LABEL), AT.func + F.label); for (let i = 0; i < 8; i++) b.set(patchFrom50(s.subarray(AT.patch + 512 * i, AT.patch + 512 * (i + 1))), AT.patch + PATCH * i); for (let i = 0; i < DISK_TONES; i++) putTone(b, i, toneFrom50(toneOfDisk(s, i))); b.set(s.subarray(AT.sound), AT.sound); return b; }
/** An image for the S-50: patches 1 to 8, all tones and all sound. onto: the S-50 image it came from; what the S-550 does not know stays as it is there. */
export function to50(b, onto = null) {
  const o = onto ? Uint8Array.from(onto) : new Uint8Array(SIZE); if (!onto) { o.set([0, 0, 0, 0, ...ascii('S-50 MT25A'), 0, 1, ...ascii(' '.repeat(15)), 0xfe]); line(o, 0, 'S-50 sound disk. No system.'); const p = D.initPlay(); for (const [at, v] of [[4, 0], [0x10, 0], [0x6f, 0], [0x73, 0]]) p[at] = v; o.set(p.subarray(0, 256), AT.func); o.set(p.subarray(D.MIDI), AT.midi); }
  for (let i = 0; i < 8; i++) { const at = AT.patch + 512 * i; o.set(patchTo50(patchOf(b, i), o.subarray(at, at + 512)), at); } o.set(b.subarray(AT.func + F.label, AT.func + F.label + D.LABEL), AT.func + F.label); o.set(b.subarray(AT.tone), AT.tone); return o;
}

/** A disk image or HFE file: { image: as an S-550 disk, kind: 'S-550' | 'S-50', was: the S-50's own image or null, system: has a program, bad: unreadable sectors }. */
export function openDisk(bytes) {
  const r = isHfe(bytes) ? fromHfe(bytes, LAYOUT) : { bytes: Uint8Array.from(bytes), bad: [] }, b = r.bytes; if (b.length !== SIZE) throw new Error('This is not an image of an S-550 disk: 737,280 bytes, or an HFE file.');
  const kind = IDS[String.fromCharCode(...b.subarray(4, 14))]; if (!kind) throw new Error('This is not a disk of the S-550 or S-50.'); const old = kind === 'S-50'; return { image: old ? from50(b) : b, kind, was: old ? b : null, system: !old && b.subarray(0x200, AT.patch).some((v) => v), bad: r.bad };
}
export const hfeOf = (b) => toHfe(b, LAYOUT);

// ------------------------------------------------------------------ WAV files
/** The WAV files and disk.json: [{ name, bytes }]. Together they are the disk. */
export async function toFiles(d, name = 'Disk', numberOf = D.numberOf) {
  const files = [], sounds = [], rest = d.image.slice(), was = d.was?.slice() ?? null;
  for (const { i, d: t } of samplesOf(d.image)) { const v = trimmed(valuesOf(d.image, t), t), l = D.loopOf(t), file = `${numberOf('tone', i)} ${plain(D.nameOf('tone', t))}.wav`; files.push({ name: file, bytes: wavOf(v, D.rateOf(t), l && l.end < v.length ? l : null, 12) }); sounds.push({ file, tone: i, words: v.length, check: checkOf(v) }); store(rest, t, new Uint16Array()); }
  if (was) was.fill(0, AT.sound); // (the sound is the same as in the other)
  const pack = async (b) => toB64(await pipe(b, new CompressionStream('gzip')));
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify({ format: FORMAT, version: 1, about: 'A disk of a Roland S-550 or S-50. Keep this file with the WAV files: together they make the same disk again.', name, kind: d.kind, sounds, rest: await pack(rest), ...(was ? { was: await pack(was) } : {}) })) }); return files;
}
function readSide(bytes) { let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j; }
const sameLoop = (a, b) => (!a && !b) || !!(a && b && a.start === b.start && a.end === b.end && !a.alternate === !b.alternate);
/** Any sound as words at 30 or 15 kHz: the nearest that keeps it, or `most`. null: stopped. */
async function toWords(bytes, say, most = 30000) {
  const s = await readSound(bytes), rate = s.rate <= 15000 ? 15000 : most, v = await toValues(s, { rate, bits: 12, say }); if (!v) return null; const loop = v.loop && v.loop.end > v.loop.start + 1 ? v.loop : null, done = [], note = s.loop?.note;
  if (rate !== s.rate) done.push(`${s.rate} Hz changed to ${rate}`); if (s.channels.length > 1) done.push(`${s.channels.length} channels mixed to one`); if (v.lowered) done.push(`level lowered by ${Math.max(0.1, v.lowered).toFixed(1)} dB`); return { values: v.samples, loop, rate, key: note >= 12 && note <= 108 ? note : null, text: done.join(', ') };
}
const place = (tones, d) => { const p = D.freePlace(tones, 0, D.segsOf(d)); if (p) { d[0x0d] = p.bank; d[0x0e] = p.top; } return !!p; };

/** Picked WAV, AIFF, ZIP and JSON files: the disk they were made from, with changed sounds in their places, or a new one. -> { d, name, changed, made, ignored } or null (stopped). */
export async function fromFiles(picked, { say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSide); if (sides.length > 1) throw new Error(`Select the files of one disk. ${sides.length} files ${SIDECAR} were selected.`); if (!audio.length && !sides.some((s) => !s.sounds?.length)) throw new Error('No WAV or AIFF file was selected.');
  if (!sides.length) return newDisk(audio, ignored, say);
  const [side] = sides, unpack = async (t) => pipe(fromB64(t), new DecompressionStream('gzip')); let image, was = null; try { image = await unpack(side.rest); if (side.was) was = await unpack(side.was); } catch { throw new Error(`${SIDECAR} is damaged.`); } if (image.length !== SIZE || (was && was.length !== SIZE)) throw new Error(`${SIDECAR} is damaged.`);
  const key = (t) => t.toLowerCase(), changed = [], took = new Set(), missing = side.sounds.filter((s) => !audio.some((a) => key(a.name) === key(s.file))); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((s) => s.file).join(', ')}${missing.length > 3 ? ' ...' : ''}.`);
  const tones = tonesOf(image), put = []; let n = 0;
  for (const m of side.sounds) {
    if (!say(n / side.sounds.length)) return null; const t = tones[m.tone], file = audio.find((a) => key(a.name) === key(m.file)); if (!t || !inside(t)) throw new Error(`${SIDECAR} is damaged.`); took.add(file);
    const values = exactValues(file.bytes, D.rateOf(t), 12), same = values?.length === m.words && checkOf(values) === m.check, l0 = D.loopOf(t), l = l0 && l0.end < m.words ? l0 : null; let loop = null; try { loop = (await readSound(file.bytes)).loop ?? null; } catch { /* told below */ }
    if (values?.length === m.words && sameLoop(l, loop)) { put.push([t, values]); if (!same) changed.push(`${m.file}: other sound`); n++; continue; }
    const v = await toWords(file.bytes, (x) => say((n + x) / side.sounds.length), D.rateOf(t)); if (!v) return null; n++; const most = SEGMENTS * SEGMENT; if (v.values.length > most) throw new Error(`${m.file} is too long: ${(most / v.rate).toFixed(1)} seconds fit at ${v.rate} Hz.`);
    const o = toneOf('', m.tone, v, t), old = D.segsOf(t); o[0x0d] = t[0x0d]; o[0x0e] = t[0x0e]; if (D.segsOf(o) <= old) o[0x0f] = old; else { const others = tones.map((x, i) => (i === m.tone || (D.isSub(x) && D.sourceOf(x) === m.tone) ? new Uint8Array(TONE) : x)); if (!place(others, o)) throw new Error(`${m.file} is longer now and does not fit on the disk.`); }
    tones.forEach((x, i) => { if (i === m.tone || D.isEmpty(x) || !D.isSub(x) || D.sourceOf(x) !== m.tone) return; x[0x0b] = o[0x0b]; x.set(o.subarray(0x0d, 0x10), 0x0d); for (const p of ['start', 'end', 'loop']) D.putPoint(x, p, D.w24(o, D.POINTS[p])); putTone(image, i, x); });
    tones[m.tone] = o; putTone(image, m.tone, o); put.push([o, withTail(v.values, v.loop)]); changed.push(`${m.file}: ${[same ? 'other loop' : 'other sound', l && !v.loop ? 'no loop in the file' : '', v.text].filter(Boolean).join(', ')}`);
  }
  for (const [t, v] of put) store(image, t, v); if (was) { was.set(image.subarray(AT.sound), AT.sound); if (changed.length) was.set(image.subarray(AT.tone, AT.sound), AT.tone); }
  return { d: { image, kind: side.kind === 'S-50' ? 'S-50' : 'S-550', was, system: !was && image.subarray(0x200, AT.patch).some((v) => v), bad: [] }, name: side.name, changed, made: [], ignored: [...ignored, ...audio.filter((a) => !took.has(a)).map((a) => a.name)] };
}
/** A new disk: a tone for each sound, a patch for each of the first 16; the parts play the first 8 patches on channels 1 to 8. */
export async function newDisk(audio, ignored = [], say = () => true, label = 'NEW DISK') {
  const sorted = [...audio].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })); if (sorted.length > DISK_TONES) throw new Error(`Select ${DISK_TONES} sounds at most. ${sorted.length} were selected.`);
  for (const rate of [30000, 15000]) {
    const b = blank(label), tones = [], sounds = [], made = [], used = new Set(); let n = 0, fits = true;
    for (const f of sorted) {
      const v = await toWords(f.bytes, (x) => say((n + x) / sorted.length), rate); if (!v) return null; n++; const values = withTail(v.values, v.loop), base = D.nameOf('tone', D.putName('tone', new Uint8Array(8), f.name.replace(/\.[^.]*$/, '').trim())).trim() || 'SAMPLE'; let name = base; for (let i = 2; used.has(name); i++) name = `${base.slice(0, 7 - String(i).length)} ${i}`; used.add(name);
      if (v.values.length > SEGMENTS * SEGMENT) { fits = false; break; } const d = toneOf(name, tones.length, v, null); if (!place(tones, d)) { fits = false; break; } tones.push(d); sounds.push(values); made.push(`${f.name}: "${name}", ${v.values.length.toLocaleString('en')} words${v.text ? `, ${v.text}` : ''}`);
    }
    if (!fits) continue; tones.forEach((d, i) => { putTone(b, i, d); store(b, d, sounds[i]); if (i < DISK_PATCHES) { const p = D.initPatch(D.nameOf('tone', d)); p.fill(i, D.FIRST, D.FIRST + D.KEYS); putPatch(b, i, p); } }); b[AT.midi + X.on] = 1; range(8, (i) => { b[AT.func + F.patch + i] = i; });
    return { d: { image: b, kind: 'S-550', was: null, system: false, bad: [] }, name: 'New disk', changed: [], made, ignored };
  }
  throw new Error('The sounds are too long for one disk: 14.7 seconds fit at 30 kHz, 29.4 at 15 kHz, and 7.3 or 14.7 for one sound.');
}

// ------------------------------------------------------------------ a disk and a block of the unit
/** The segments its tones use: [[bank, segment]], in order. */
export const usedSegments = (tones) => { const l = new Set(); for (const d of tones) if (inside(d)) for (let k = 0; k < D.segsOf(d); k++) l.add((D.bankOf(d) & 1) * SEGMENTS + D.topOf(d) + k); return [...l].sort((a, b) => a - b).map((k) => [Math.floor(k / SEGMENTS), k % SEGMENTS]); };
/** A disk of what a block holds. play: the play settings; patches, tones: its records as the unit has them. The sound goes in with putWords. */
export function blockDisk(block, { play, patches, tones }) {
  const b = blank(); b.set(play.subarray(0, 256), AT.func); b.set(play.subarray(D.MIDI), AT.midi); if (block) b.set(play.subarray(D.BLOCK2 + F.label, D.BLOCK2 + F.label + D.LABEL), AT.func + F.label); patches.forEach((d, i) => putPatch(b, i, d)); tones.forEach((d, i) => putTone(b, i, d)); return b;
}

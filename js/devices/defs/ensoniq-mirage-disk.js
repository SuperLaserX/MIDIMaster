// The sounds of an Ensoniq Mirage disk image as WAV files, and the same disk from them again. No DOM. The form of the disk was read
// from the Mirage's own OS 3.2 and 3.1 and is run there: docs/devices/ensoniq-mirage.md, "Sound disks".
//
// A raw image: 80 tracks of five sectors of 1024 bytes (0-4) and one of 512 (5). Six sounds of 13 tracks from track 2 on: lower 1,
// upper 1, lower 2 ... Sectors 0-4 only: the first sector holds the settings (625 bytes), the 64 after it 65536 samples of 8 bits.
// Settings: a byte, 8 wavesamples of 24 bytes, a list of 32 bytes for each (the tables the sound chip plays), 4 programs of 36.
// A wavesample uses pages of 256 samples; several may share pages. The value 00 stops the sound chip, so the OS keeps 16 of them:
// after the last sample, or, with a loop, after the loop's end. The 16 samples that stood there wait at the end of the last page.
import { loopInfo } from '../../core/sample/loops.js';
import { wavOf, exactValues, readSound, toValues, openFiles, checkOf, toB64, fromB64, khz } from '../../core/sample/keep.js';
import { isHfe, fromHfe, touches } from '../../core/disk/hfe.js';

export const DISK = 450560, TRACK = 5632, SOUNDS = 6, WAVES = 8, MEMORY = 65536, PAGE = 256, MARK = 16, SETTINGS = 625, SIDECAR = 'disk.json';
const FORMAT = 'ensoniq-mirage-disk', SECTOR = 1024, SILENCE = 0x80, WAVE_AT = 1, WAVE = 24, LIST_AT = 193, LIST = 32, PROGRAM_AT = 481, PROGRAM = 36;
/** Where the settings of a lower / upper sound are in the unit's memory: the pointers in them count from there. */
const BASE = [0xb31d, 0xb58e], HALF = ['Lower', 'Upper'], LOWEST = 8000;
export const KEYS = 61, FIRST_KEY = 36, LOWER_TOP = 0x1e;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), w2 = (b, p) => (b[p] << 8) | b[p + 1], put2 = (b, p, v) => { b[p] = v >> 8; b[p + 1] = v; };
const num = (n) => n.toLocaleString('en');
/** The disk on the drive, for HFE files: gaps and order as in files of disks that OS 3.2 formatted. */
export const LAYOUT = { name: 'Mirage', tracks: 80, sides: 1, sectors: [...upTo(5).map((n) => [n, SECTOR]), [5, 512]], order: upTo(6), rate: 250, gap: [32, 30], drive: 7 };
export const soundName = (s) => `${HALF[s & 1]} ${(s >> 1) + 1}`;

// ------------------------------------------------------------------ pitch
/** Samples a second at the note 36 (lower) or 60 (upper) with [67] = 4 and [68] = 80; the chip steps 293.05 / 512 samples 29412 times a second. */
const CHIP = 1e6 / 34, BASE_RATE = (CHIP * 293.05) / 512;
const octaves = (d, half) => d[9] - 4 + (d[10] - 128) / 256 - (half ? 2 : 0);
/** The note where the wavesample plays nearest to 29.4 kHz, and the rate it plays at there. */
export function tuning(d, half) {
  const exact = FIRST_KEY + 12 * (Math.log2(CHIP / BASE_RATE) - octaves(d, half)), note = Math.max(0, Math.min(127, Math.round(exact)));
  return { note, rate: Math.round(CHIP * 2 ** ((note - exact) / 12)) };
}
/** [67] and [68] that play `rate` at `note`. */
export function tuneFor(rate, note, half) {
  const t = Math.round(256 * (Math.log2(rate / BASE_RATE) - (note - FIRST_KEY) / 12 + (half ? 2 : 0) + 4) + 128), v = Math.max(0, Math.min(0x7ff, t));
  return [v >> 8, v & 0xff];
}

// ------------------------------------------------------------------ the settings
/** The tables of pages from..to as the OS lists them. one: the first may not pass `to` (a loop). -> { list, whole: it is one table } */
function tables(from, to, half, one) {
  const list = []; let p = from, first = one;
  for (;;) {
    let b = Math.min(7, 31 - Math.clz32((p | 0x80) & -(p | 0x80))); while (first && p + (1 << b) - 1 > to) b--;
    list.push(p, (b * 9) | (half ? 0x40 : 0)); const last = p + (1 << b) - 1;
    if (last >= to) return { list, whole: first };
    p = last + 1; first = false;
  }
}
/** One wavesample's settings with other pages: { start, end, loop: { start, end, fine } or null } (pages; fine: the last sample in the page). */
export function setPages(d, half, w, { start, end, loop }) {
  const at = WAVE_AT + WAVE * w, list = LIST_AT + LIST * w, ptr = (n) => BASE[half] + list + n;
  const a = tables(start, loop && loop.start !== start ? loop.end : end, half, false), l = loop && tables(loop.start, loop.end, half, true), lead = loop && loop.start !== start ? a.list : [];
  const all = loop ? [...lead, ...l.list] : a.list; d.set(all, list);
  put2(d, at, ptr(0)); if (loop) put2(d, at + 4, ptr(lead.length)); put2(d, at + 2, ptr(all.length)); put2(d, at + 6, ptr(all.length));
  d[at + 8] = loop ? 1 : 0; d[at + 15] = start; d[at + 16] = end; d[at + 17] = loop ? loop.start : Math.max(0, end - 1); d[at + 18] = loop ? loop.end : Math.max(0, end - 1); d[at + 19] = loop ? loop.fine : 0xff;
  d[at + 20] = loop && l.whole && loop.fine === 0xff ? 1 : 0;
}
const lastTable = (loop) => tables(loop.start, loop.end, 0, true).list.at(-2);
/** What the OS allows for the last sample of a loop: in a last table of one page not under 80, in the last page not over DF. */
const allowed = (loop, end) => !(lastTable(loop) === loop.end && loop.fine < 0x80) && !(loop.end === end && loop.fine > 0xdf) && loop.end <= end;

/** A wavesample as read, or null when its settings make no sense. */
function readWave(d, half, w) {
  const x = d.subarray(WAVE_AT + WAVE * w, WAVE_AT + WAVE * (w + 1)), start = x[15], end = x[16], loop = x[8] === 1 ? { start: x[17], end: x[18], fine: x[19] } : null;
  if (x[8] > 1 || w2(x, 0) !== BASE[half] + LIST_AT + LIST * w || start > end || x[9] > 7 || x[14] >= KEYS + 3) return null;
  if (loop && (loop.start < start || loop.end < loop.start || loop.end > end)) return null;
  return { w, start, end, loop, top: x[14], ...tuning(x, half) };
}

// ------------------------------------------------------------------ the disk
const settingsAt = (s) => (2 + 13 * s) * TRACK;
const partAt = (s, i) => { const n = i + 1; return (2 + 13 * s + Math.floor(n / 5)) * TRACK + (n % 5) * SECTOR; };
export function memoryOf(b, s) { const m = new Uint8Array(MEMORY); for (const i of upTo(64)) { const p = partAt(s, i); m.set(b.subarray(p, p + SECTOR), i * SECTOR); } return m; }
export function putMemory(b, s, m) { for (const i of upTo(64)) b.set(m.subarray(i * SECTOR, (i + 1) * SECTOR), partAt(s, i)); }
export const settingsOf = (b, s) => b.slice(settingsAt(s), settingsAt(s) + SETTINGS);
/** Sector 5 of track 32 says which sounds the disk holds: bit s + 1, the same byte 512 times. */
const TABLE = 32 * TRACK + 5 * SECTOR, holds = (b, s) => !!(b[TABLE + 511] & (2 << s));
export const putSettings = (b, s, d) => b.set(d.subarray(0, SETTINGS), settingsAt(s));

/** What the unit starts from this disk: the byte 802B of its OS, or null. */
function system(b) {
  if (b[8] !== 0x7e || b[11] !== 0x7e) return null;
  return b[0x2c] === 0x53 && b[0x2d] === 0x52 && (b[0x2b] === 0x32 || b[0x2b] === 0x31) ? `OS 3.${b[0x2b] & 15}` : 'another program';
}
/** A raw image or an HFE file -> { b, os, bad: the sectors that cannot be read (hfe.js), noList: the one that lists the sounds is one of them, sounds: [{ s, name, d, waves: [readWave], there: the disk holds it, unread, ok: its settings make sense }] } */
export function openDisk(bytes) {
  const { bytes: b, bad } = isHfe(bytes) ? fromHfe(bytes, LAYOUT) : { bytes, bad: [] };
  if (b.length !== DISK) throw new Error(`This is not a disk image of the Mirage. A raw image has ${num(DISK)} bytes.`);
  const sounds = upTo(SOUNDS).map((s) => {
    const d = settingsOf(b, s), waves = upTo(WAVES).map((w) => readWave(d, s & 1, w)), there = touches(bad, TABLE + 511, 1) || holds(b, s);
    const unread = there && upTo(65).some((i) => touches(bad, partAt(s, i - 1), SECTOR)), ok = there && !unread && waves.every(Boolean);
    return { s, name: soundName(s), d, waves: ok ? waves : [], there, unread, ok };
  });
  return { b, bad, noList: touches(bad, TABLE + 511, 1), os: system(b), sounds };
}

// ------------------------------------------------------------------ samples of a wavesample
const inEnd = (x) => (x.end + 1) * PAGE - MARK, zeros = (m, from, n) => { for (let i = 0; i < n; i++) if (m[from + i]) return false; return true; };
/** The samples of a wavesample as one plain sound. marks: the 16 end values were found and are left out; the loop in samples. */
export function samplesOf(m, x) {
  const from = x.start * PAGE, to = (x.end + 1) * PAGE, end = inEnd(x); let v = m.slice(from, to), marks = false, loop = null;
  if (x.loop) {
    const last = x.loop.end * PAGE + x.loop.fine; loop = { start: (x.loop.start - x.start) * PAGE, end: last - from };
    if (last + 1 + MARK <= end && zeros(m, last + 1, MARK)) { v.set(m.subarray(end, to), last + 1 - from); v = v.subarray(0, end - from); marks = true; }
  } else if (zeros(m, end, MARK)) { v = v.subarray(0, end - from); marks = true; }
  if (marks) { let n = v.length; while (n > (loop ? loop.end + 1 : 1) && !v[n - 1]) n--; v = v.slice(0, n); }
  return { v, marks, loop };
}
/** The bytes of a wavesample's pages for a plain sound: the reverse of samplesOf. */
export function pagesOf(x, v, loop, marks = true) {
  const from = x.start * PAGE, p = new Uint8Array((x.end - x.start + 1) * PAGE); p.set(v); if (!marks) return p;
  if (loop) { const at = loop.end + 1, end = p.length - MARK; p.set(p.slice(at, at + MARK), end); p.fill(0, at, at + MARK); if (from + p.length > MEMORY) throw new Error('A wavesample is too long.'); }
  return p;
}

// ------------------------------------------------------------------ WAV files
const pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer());
const span = (x) => `${x.start}-${x.end}-${x.loop ? `${x.loop.start}.${x.loop.end}.${x.loop.fine}` : ''}`;
function wavFile(v, rate, loop, note) {
  const b = wavOf(v, rate, loop ?? { start: 0, end: 0 }, 8), n = v.length * 2 + 44, view = new DataView(b.buffer, b.byteOffset, b.byteLength); view.setUint32(n + 8 + 12, note, true);
  if (loop) return b;
  view.setUint32(n + 4, 36, true); view.setUint32(n + 8 + 28, 0, true); view.setUint32(4, n + 8 + 36 - 8, true); return b.slice(0, n + 8 + 36); // the note alone
}
/** Wavesamples with the same pages and loop are one sound: [[wave, ...]]. */
export const groups = (sound) => [...sound.waves.reduce((m, x) => m.set(span(x), [...(m.get(span(x)) ?? []), x]), new Map()).values()];
/** The wavesample numbers of a file: 1+4, 2-8. */
export const numbers = (g) => g.map((x) => x.w + 1).reduce((r, n) => { const l = r.at(-1); if (l && l[1] === n - 1) l[1] = n; else r.push([n, n]); return r; }, []).map(([a, z]) => (a === z ? a : z === a + 1 ? `${a}+${z}` : `${a}-${z}`)).join('+');
/** The WAV files and disk.json: [{ name, bytes }]. Together they are the disk. With sectors that cannot be read: the WAV files alone. */
export async function toFiles(d, name = 'Disk') {
  const files = [], sounds = [], rest = d.b.slice();
  for (const s of d.sounds.filter((x) => x.ok)) {
    const m = memoryOf(d.b, s.s), left = m.slice();
    for (const g of groups(s)) {
      const x = g[0], { v, marks, loop } = samplesOf(m, x), file = `${s.name}/Wavesample ${numbers(g)}.wav`;
      files.push({ name: file, bytes: wavFile(v, x.rate, loop, x.note) }); sounds.push({ file, sound: s.s, waves: g.map((y) => y.w), rate: x.rate, words: v.length, marks, check: checkOf(v) }); left.fill(0, x.start * PAGE, (x.end + 1) * PAGE);
    }
    putMemory(rest, s.s, left);
  }
  if (d.bad.length) return files;
  const side = { format: FORMAT, version: 1, about: 'A disk of an Ensoniq Mirage. Keep this file with the WAV files: together they make the same disk again.', name, sounds, rest: toB64(await pipe(rest, new CompressionStream('gzip'))) };
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify(side)) }); return files;
}
function readSide(bytes) {
  let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j;
}

/**
 * A loop as the Mirage plays it: from the first sample of a page. The sound goes on into the loop until a page begins, so nothing is
 * lost; a loop end the OS does not take is moved on by whole turns. room: samples from the first page (`from`) on. -> { v, loop (pages of
 * the memory) } or null: no room.
 */
export function fitLoop(v, loop, room, from = 0) {
  const n = loop.end - loop.start + 1, first = Math.ceil(loop.start / PAGE), end = from + room / PAGE - 1; let turn = null;
  for (let page = first; page < first + 3; page++) for (let last = page * PAGE + n - 1; last < room - MARK; last += n) {
    const l = { start: from + page, end: from + (last >> 8), fine: last & 255 }; if (last + 1 + MARK > room - MARK || !allowed(l, end)) continue;
    if (!turn || last < turn.last) turn = { l, last }; break;
  }
  if (!turn) return null;
  const out = new Uint8Array(turn.last + 1); out.set(v.subarray(0, Math.min(loop.end + 1, out.length))); for (let i = loop.end + 1; i < out.length; i++) out[i] = out[i - n];
  return { v: out, loop: turn.l };
}
const noStop = (v) => Uint8Array.from(v, (x) => x || 1); // 00 stops the sound chip
/** Any sound as samples of the Mirage, at `rate` or, when it is too long for `room`, at a lower one. -> { v, loop (pages) or null, rate, text } or null (stopped). */
async function convert(file, given, rate, room, from, say) {
  const sound = Math.abs(Math.log2(given.rate / rate)) < 1 / 256 ? { ...given, rate } : given; // nearer than the unit can be tuned
  const l = sound.loop, use = l && l.end > l.start && !l.alternate ? l : null, frames = use ? use.end + 1 : sound.frames, done = []; let r = rate;
  for (let i = 0; i < 40; i++) {
    const need = Math.round((frames * r) / sound.rate) + (use ? 0 : MARK); if (need > room) { r = Math.floor(Math.min(r * 0.995, (r * room) / need)); if (r < LOWEST) break; continue; }
    const c = await toValues({ ...sound, loop: use }, { rate: r, bits: 8, say }); if (!c) return null;
    const v = noStop(c.samples), fit = c.loop ? fitLoop(v, c.loop, room, from) : null; if (c.loop && !fit) { r = Math.floor(r * 0.98); if (r < LOWEST) break; continue; }
    if (r !== sound.rate) done.push(`${num(sound.rate)} Hz changed to ${num(r)} Hz`); if (sound.channels.length > 1) done.push(`${sound.channels.length} channels mixed to one`); if (c.lowered) done.push(`level lowered by ${Math.max(0.1, c.lowered).toFixed(1)} dB`); if (l && !use) done.push('a loop back and forth was left out');
    const kept = fit && (fit.loop.start - from) * PAGE === c.loop.start && fit.v.length === c.loop.end + 1; // a loop that stands as it is: what comes after it stays, too
    return { v: kept ? v.subarray(0, room - MARK) : fit?.v ?? v, loop: fit?.loop ?? null, rate: r, text: done.join(', ') };
  }
  throw new Error(`${file} is too long: ${(frames / sound.rate).toFixed(2)} s. ${num(room - MARK)} samples fit, ${((room - MARK) / LOWEST).toFixed(2)} s at ${khz(LOWEST)}.`);
}
const inside = (x) => x.loop && { start: (x.loop.start - x.start) * PAGE, end: (x.loop.end - x.start) * PAGE + x.loop.fine }; // a loop as samples of the sound

/** The disk from picked files: { bytes, name, changed: [texts], made: [texts], ignored }. Without disk.json: a new disk of the sounds. */
export async function fromFiles(picked, { say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSide, true);
  if (sides.length > 1) throw new Error(`Select the files of one disk. ${sides.length} files ${SIDECAR} were selected.`);
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  if (!sides.length) return newDisk(audio, ignored, say);
  const side = sides[0]; let b; try { b = await pipe(fromB64(side.rest), new DecompressionStream('gzip')); } catch { b = null; } if (b?.length !== DISK) throw new Error(`${SIDECAR} is damaged.`);
  const key = (t) => String(t).replace(/\\/g, '/').toLowerCase(), find = (f) => audio.find((x) => key(x.name) === key(f)) ?? audio.find((x) => key(x.name).endsWith(`/${key(f)}`));
  const missing = side.sounds.filter((s) => !find(s.file)); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((s) => s.file).join(', ')}${missing.length > 3 ? ' ...' : ''}. Keep the folders.`);
  const d = openDisk(b), changed = [], took = new Set(); let n = 0;
  for (const s of d.sounds.filter((x) => x.ok)) {
    const mine = side.sounds.filter((x) => x.sound === s.s); if (!mine.length) continue;
    const m = memoryOf(b, s.s), settings = s.d.slice(), other = [];
    for (const f of mine) {
      if (!say(n / side.sounds.length)) return null; n++;
      const file = find(f.file), x = s.waves[f.waves[0]], values = exactValues(file.bytes, f.rate, 8), same = values?.length === f.words && checkOf(values) === f.check; took.add(file);
      const old = inside(x), info = loopInfo(file.bytes), l = info?.loops[0] ?? null, sameLoop = info && !info.loops.length ? !old : !l ? true : !!old && l.start === old.start && l.end === old.end && l.type === 0;
      if (values?.length === f.words && sameLoop) { // the same length and loop: every other byte stays
        const put = f.marks && !same ? noStop(values) : values; if (same) m.set(pagesOf(x, put, old, f.marks), x.start * PAGE); else { other.push({ f, x, p: pagesOf(x, put, old, f.marks) }); changed.push(`${f.file}: other sound`); } continue;
      }
      const sound = await readSound(file.bytes);
      const c = await convert(f.file, sound, f.rate, (x.end - x.start + 1) * PAGE, x.start, (y) => say((n - 1 + y) / side.sounds.length)); if (!c) return null;
      const where = { start: x.start, end: x.end, loop: c.loop };
      for (const w of f.waves) { setPages(settings, s.s & 1, w, where); if (c.rate !== f.rate) { const q = WAVE_AT + WAVE * w, t = Math.max(0, Math.min(0x7ff, settings[q + 9] * 256 + settings[q + 10] + Math.round(256 * Math.log2(c.rate / f.rate)))); settings[q + 9] = t >> 8; settings[q + 10] = t; } }
      other.push({ f, x, p: pagesOf(where, c.v, inside(where)) });
      changed.push(`${f.file}: ${[same ? 'other loop' : c.v.length === f.words ? 'other sound' : `${num(f.words)} samples became ${num(c.v.length)}`, old && !c.loop ? 'no loop in the file' : '', c.text].filter(Boolean).join(', ')}`);
    }
    const by = new Map(); // changed pages: two files that share them must agree
    for (const { f, x, p } of other) {
      for (let i = 0; i < p.length; i++) { const at = x.start * PAGE + i, was = by.get(at >> 8); if (was && was !== f && m[at] !== p[i]) throw new Error(`"${was.file}" and "${f.file}" share memory. Change only one of them.`); m[at] = p[i]; }
      for (let q = x.start; q <= x.end; q++) by.set(q, f);
      const others = s.waves.filter((y) => !f.waves.includes(y.w) && y.start <= x.end && y.end >= x.start).map((y) => y.w + 1);
      if (others.length) { const i = changed.findIndex((t) => t.startsWith(`${f.file}:`)); changed[i] += `. It shares memory with wavesample ${others.join(', ')}`; }
    }
    putMemory(b, s.s, m); if (other.length) putSettings(b, s.s, settings);
  }
  return { bytes: b, name: side.name, changed, made: [], ignored: [...ignored, ...audio.filter((a) => !took.has(a)).map((a) => a.name)] };
}

// ------------------------------------------------------------------ a new disk
const FILTER = 99 << 1;
/** Settings of a sound with nothing in it: a plain program four times, wavesamples of one silent page that no key plays. */
export function plainSettings(half) {
  const d = new Uint8Array(SETTINGS), p = new Uint8Array(PROGRAM); d[0] = 0x50; d.fill(0xff, LIST_AT, PROGRAM_AT);
  p[1] = 14; p[6] = FILTER; p[8] = 0; p[13] = 31; p[15] = 31; p[16] = 12; p[23] = 31; p[25] = 31; p[26] = 10; for (const i of upTo(4)) d.set(p, PROGRAM_AT + PROGRAM * i);
  for (const w of upTo(WAVES)) { const at = WAVE_AT + WAVE * w; d.set([4, 0x80, 63, FILTER, FILTER, half ? KEYS - 1 : LOWER_TOP], at + 9); setPages(d, half, w, { start: 0xff, end: 0xff, loop: null }); }
  return d;
}
/** A sound disk without sounds and without an operating system. */
export function emptyDisk() {
  const b = new Uint8Array(DISK), m = new Uint8Array(MEMORY).fill(SILENCE); m.fill(0, MEMORY - MARK);
  for (const s of upTo(SOUNDS)) { putMemory(b, s, m); putSettings(b, s, plainSettings(s & 1)); } return b;
}
/** list: [{ v, loop, rate, note, top }] into one half: each on its own pages, up to its top key. */
export function putSound(b, s, list) {
  const half = s & 1, d = plainSettings(half), m = memoryOf(emptyDisk(), s); let page = 0;
  list.forEach((x, w) => {
    const end = page + x.pages - 1, where = { start: page, end, loop: x.loop }, at = WAVE_AT + WAVE * w; if (end > 255) throw new Error('The sound does not fit.');
    setPages(d, half, w, where); d.set(tuneFor(x.rate, x.note, half), at + 9); d[at + 14] = x.top; m.set(pagesOf(where, x.v, inside(where)), page * PAGE); page = end + 1;
  });
  const last = list.length - 1, own = readWave(d, half, last); // the wavesamples that are left are the last one again
  for (const w of upTo(WAVES).slice(list.length)) { d.copyWithin(WAVE_AT + WAVE * w, WAVE_AT + WAVE * last, WAVE_AT + WAVE * (last + 1)); setPages(d, half, w, own); }
  putMemory(b, s, m); putSettings(b, s, d); b.fill(b[TABLE] | (2 << s), TABLE, TABLE + 512);
}
/** The files of one half together in 256 pages: at 29.4 kHz at most, all at a lower rate when they are too long. */
async function halfOf(items, say) {
  const natural = items.map((x) => Math.min(x.sound.rate, Math.round(CHIP))), pagesAt = (k) => items.map((x, i) => { const l = x.sound.loop, f = l && !l.alternate ? l.end + 1 + 2 * PAGE : x.sound.frames; return Math.ceil(((f * natural[i] * k) / x.sound.rate + 2 * MARK) / PAGE) || 1; });
  let k = 1, pages = pagesAt(1); while (pages.reduce((a, p) => a + p, 0) > 256) { k *= 0.99; pages = pagesAt(k); if (Math.max(...natural) * k < LOWEST) throw new Error(`${items.map((x) => x.f.name).slice(0, 3).join(', ')}${items.length > 3 ? ' ...' : ''}: too long. A sound holds ${num(MEMORY)} samples, ${(MEMORY / LOWEST).toFixed(1)} s at ${khz(LOWEST)}.`); }
  const out = []; let from = 0; for (const [i, x] of items.entries()) { const c = await convert(x.f.name, x.sound, Math.max(1, Math.floor(natural[i] * k)), pages[i] * PAGE, from, say); if (!c) return null; from += pages[i]; out.push({ ...c, pages: pages[i], note: x.note, top: x.top }); }
  return out;
}
async function newDisk(audio, ignored, say) {
  const b = emptyDisk(), made = [], sorted = [...audio].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })), items = [];
  if (sorted.length > 48) throw new Error(`${sorted.length} files were selected. A disk holds 48.`);
  for (const f of sorted) { const sound = await readSound(f.bytes).catch((e) => { throw new Error(`${f.name}: ${e.message}`); }), i = loopInfo(f.bytes); items.push({ f, sound, own: i && i.note >= 12 && i.note <= 120 ? i.note : null }); }
  if (sorted.length <= 3) { // a sound for each file, over the whole keyboard: the same samples in both halves
    for (const [i, x] of items.entries()) {
      const note = x.own ?? 60, lower = await halfOf([{ ...x, note, top: LOWER_TOP }], (y) => say((i + y) / items.length)); if (!lower) return null;
      putSound(b, 2 * i, lower); putSound(b, 2 * i + 1, [{ ...lower[0], top: KEYS - 1 }]); made.push(`${x.f.name}: sound ${i + 1}, lower and upper. ${num(lower[0].v.length)} samples${lower[0].text ? `, ${lower[0].text}` : ''}`);
    }
    return { bytes: b, name: 'New disk', changed: [], made, ignored };
  }
  for (let g = 0; g * 16 < items.length; g++) { // up to 16 in a sound, side by side on the keys
    const list = items.slice(16 * g, 16 * g + 16), tuned = list.every((x) => x.own !== null) && new Set(list.map((x) => x.own)).size === list.length;
    if (tuned) { list.sort((x, y) => x.own - y.own); list.forEach((x, i) => { x.note = x.own; x.top = i === list.length - 1 ? KEYS - 1 : Math.max(i, Math.min(KEYS - 1, Math.floor((x.own + list[i + 1].own) / 2) - FIRST_KEY)); }); }
    else list.forEach((x, i) => { const wide = Math.max(2, Math.floor(KEYS / list.length)); x.note = FIRST_KEY + i * wide; x.top = i === list.length - 1 ? KEYS - 1 : (i + 1) * wide - 1; });
    const cut = Math.ceil(list.length / 2);
    for (const [half, part] of [list.slice(0, cut), list.slice(cut)].entries()) {
      const r = await halfOf(part, (y) => say((16 * g + (half * cut) + y) / items.length)); if (!r) return null; putSound(b, 2 * g + half, r);
      r.forEach((c, i) => made.push(`${part[i].f.name}: ${soundName(2 * g + half)}, wavesample ${i + 1}, up to key ${part[i].top + 1}. ${num(c.v.length)} samples${c.text ? `, ${c.text}` : ''}`));
    }
  }
  return { bytes: b, name: 'New disk', changed: [], made, ignored };
}

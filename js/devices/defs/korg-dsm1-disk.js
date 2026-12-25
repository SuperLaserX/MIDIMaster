// The floppy disks of the Korg DSM-1 as images: their multisounds as WAV files, and the disk from them again. No DOM, no MIDI.
// Read from disks its own program 1.3 formatted and wrote in the emulator (tools/korg/dsm1/floppy.mjs); docs/devices/korg-dsm1.md.
//
// 80 tracks, 2 sides, 10 sectors of 1024 bytes (1.6 MB). Sector n = track * 20 + side * 10 + place from 0. Sector 0: 42 15 at 37Fh, then
// the kind of disk: 1 PERFORM (one SYSTEM: all of the memory), 2 WORK (up to 128 files). Sectors 1 and 2: a byte for each of the 1600
// sectors, 0 free, 2 to 4 the disk's own, else the number of the file (5 up) in it; a file has its sectors in rising order.
// WORK: sectors 3 and 4 hold 128 entries of 16 bytes: used, file number, 0, sum of the name, name 8, kind 3 ("MSD"), 0. A multisound's
// file: its settings (301 bytes, korg-dsm1-params.js), 48 bytes, 450 words; then 682 words a sector.
// PERFORM: sector 9 begins with the number of multisounds; from byte 1 the lists of the four banks (113 bytes: count, 8 x name 8, length 3, start 3); the settings of four
// multisounds in the two sectors from SETTINGS (1024 + 180 bytes); the 262144 words of bank b from sector 60 + 385 * b.
// Two words of 12 bits are three bytes: the upper 8 bits of the first, its lower 4 and those of the second, the upper 8 of the second.
// Values are unsigned, 800h is silence (the program averages them without a sign, 2EDB).
import * as P from './korg-dsm1-params.js';
import { wavOf, exactValues, openFiles, readSound, toValues, checkOf, toB64, fromB64 } from '../../core/sample/keep.js';
import { loopInfo } from '../../core/sample/loops.js';
import { isHfe, fromHfe, touches, badText } from '../../core/disk/hfe.js';

export const SECTOR = 1024, DISK = 1600 * SECTOR, SIDECAR = 'disk.json', FORMAT = 'korg-dsm1-disk', WORK = 2, PERFORM = 1, MODEL = 'DSM-1';
const { BANKS, PER_BANK, SOUND_AT, SOUND_SIZE, MS_SIZE, WORDS, RATES, soundsOf } = P;
const TABLE = 0x400, DIR = 0xc00, FILES = 128, HEAD = 349, FIRST = 450, FULL = 682, MARK = 0x37f, SILENCE = 0x800, SHORTEST = 16;
const LISTS = 9 * SECTOR + 1, LIST = 113, ENTRY = 14, SETTINGS = [[12, 16], [10, 14], [18, 22], [26, 20]], WAVES = 60, BANK = 385;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The disk on the drive, for HFE files: order and gap as the unit formats it (the floppy controller's command 4D 03 0A 74). */
export const LAYOUT = { name: MODEL, tracks: 80, sides: 2, sectors: upTo(10).map((i) => [i + 1, SECTOR]), order: upTo(10).map((i) => i + 1), rate: 500, gap: [146, 116], drive: 1 };
const w3 = (b, p) => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16), put3 = (b, p, v) => { b[p] = v; b[p + 1] = v >> 8; b[p + 2] = v >> 16; };
/** Eight characters the unit has. */
const plainName = (t) => text(P.withMsName(new Uint8Array(MS_SIZE), String(t).trim()), 0);
const text = (b, p, n = 8) => String.fromCharCode(...b.subarray(p, p + n)).replace(/[^ -~]/g, ' ').trim();
const hzOf = (d, i) => RATES[d[SOUND_AT + i * SOUND_SIZE + 17] & 3] * 1000, at = (i, o) => SOUND_AT + i * SOUND_SIZE + o;

/** The words of a disk one after the other: places = [[first byte, words]]. */
function readWords(b, places, count) {
  const o = new Uint16Array(count); let k = 0;
  for (const [p, n] of places) for (let i = 0; i < n && k < count; i++, k++) { const q = p + (i >> 1) * 3; o[k] = i & 1 ? (b[q + 2] << 4) | (b[q + 1] & 15) : (b[q] << 4) | (b[q + 1] >> 4); }
  return o;
}
function writeWords(b, places, values) {
  let k = 0;
  for (const [p, n] of places) for (let i = 0; i < n && k < values.length; i++, k++) { const q = p + (i >> 1) * 3, v = values[k]; if (i & 1) { b[q + 1] = (b[q + 1] & 0xf0) | (v & 15); b[q + 2] = v >> 4; } else { b[q] = v >> 4; b[q + 1] = (b[q + 1] & 15) | ((v & 15) << 4); } }
}
const bankPlaces = (bank) => upTo(BANK).map((i) => [(WAVES + bank * BANK + i) * SECTOR, FULL]);
const filePlaces = (sectors) => sectors.map((s, i) => (i ? [s * SECTOR, FULL] : [s * SECTOR + HEAD, FIRST]));
const sectorsFor = (words) => 1 + Math.ceil(Math.max(0, words - FIRST) / FULL);
const ownSectors = (b, id) => upTo(1600).filter((s) => b[TABLE + (s < 800 ? s : SECTOR + s - 800)] === id);
const setSector = (b, s, id) => { b[TABLE + (s < 800 ? s : SECTOR + s - 800)] = id; };

/** The sounds of a multisound: [{ i, from, size, rate, loop }], from its settings; null when they do not agree with its length. */
export function soundsIn(d, words) {
  let from = 0; const list = [];
  for (const i of upTo(soundsOf(d))) {
    const size = w3(d, at(i, 5)), start = w3(d, at(i, 11)) - from, len = w3(d, at(i, 14));
    list.push({ i, from, size, rate: hzOf(d, i), loop: start >= 0 && len > 1 && start + len <= size ? { start, end: start + len - 1 } : null }); from += size;
  }
  return list.length && from <= words ? list : null;
}

/** A raw image or an HFE file, opened: { b, bad: the sectors that cannot be read (hfe.js), kind, sets: [{ key, bank, slot, id, name, words, d, sounds, unread }], others: names of other files, free, empty }. */
export function openDisk(file) {
  const { bytes: raw, bad } = isHfe(file) ? fromHfe(file, LAYOUT) : { bytes: file, bad: [] };
  const lists = bad.filter((x) => x.at < 5 * SECTOR || (raw[MARK + 2] === PERFORM && x.at === 9 * SECTOR)); if (lists.length) throw new Error(`The list of what is on the disk cannot be read. ${badText(lists).join('. ')}.`);
  if (raw.length === DISK / 2) throw new Error(`This is an image of 800 KB, as the DSS-1 has. This page takes the 1.6 MB disks of the ${MODEL}.`);
  if (raw.length !== DISK || raw[MARK] !== 0x42 || raw[MARK + 1] !== 0x15 || ![PERFORM, WORK].includes(raw[MARK + 2])) throw new Error(`This is not a disk image of the ${MODEL}. It has ${DISK.toLocaleString('en')} bytes: 80 tracks, 2 sides, 10 sectors of 1,024 bytes.`);
  const b = raw, kind = b[MARK + 2], sets = [], others = [];
  if (kind === WORK) {
    for (const i of upTo(FILES)) {
      const p = DIR + 16 * i; if (!b[p]) continue; const id = b[p + 1], ext = text(b, p + 12, 3), name = text(b, p + 4), sectors = ownSectors(b, id);
      const d = ext === 'MSD' && sectors.length ? b.slice(sectors[0] * SECTOR, sectors[0] * SECTOR + MS_SIZE) : null, words = d ? w3(d, 8) : 0;
      if (ext === 'MSD' && sectors.some((s) => touches(bad, s * SECTOR, SECTOR))) { sets.push({ key: `F${id}`, id, name, words, d, sounds: null, unread: true }); continue; }
      if (!d || !words || words > WORDS || sectorsFor(words) > sectors.length) { others.push(`${name}.${ext}`); continue; }
      sets.push({ key: `F${id}`, id, name, words, d, sounds: soundsIn(d, words) });
    }
    return { b, bad, kind, sets, others, free: upTo(1600).filter((s) => !b[TABLE + (s < 800 ? s : SECTOR + s - 800)]).length };
  }
  if (b[MARK + 4]) return { b, bad, kind, sets, others, empty: true, free: 0 }; // formatted, no SYSTEM saved
  for (const bank of upTo(BANKS)) for (const slot of upTo(Math.min(PER_BANK, b[LISTS + LIST * bank]))) {
    const l = LISTS + LIST * bank + 1 + ENTRY * slot, d = readSettings(b, bank, slot), words = w3(b, l + 8), start = w3(b, l + 11);
    if (start + words > WORDS) { others.push(text(b, l)); continue; }
    const places = bankPlaces(bank).slice(Math.floor(start / FULL), Math.ceil((start + words) / FULL)), unread = settingBytes(bank, slot).some((p) => touches(bad, p, 1)) || places.some(([p]) => touches(bad, p, SECTOR));
    sets.push({ key: `B${bank + 1}-${slot + 1}`, bank, slot, start, name: text(b, l), words, d, sounds: !unread && w3(d, 8) === words ? soundsIn(d, words) : null, unread });
  }
  return { b, bad, kind, sets, others, free: 0 };
}
const settingBytes = (bank, slot) => { const s = SETTINGS[bank][slot >> 2] * SECTOR, o = MS_SIZE * (slot & 3); return upTo(MS_SIZE).map((i) => s + o + i); }; // (the second sector follows the first)
const readSettings = (b, bank, slot) => Uint8Array.from(settingBytes(bank, slot), (p) => b[p]);
/** All words of a multisound. */
export function wordsOf(d, set) {
  return set.id ? readWords(d.b, filePlaces(ownSectors(d.b, set.id)), set.words) : readWords(d.b, bankPlaces(set.bank), set.start + set.words).slice(set.start);
}
/** Other settings and words for a multisound, of any length. The rest of the disk stays; what follows in a bank moves up or down. */
export function putSet(d, set, settings, values) {
  const { b } = d, n = values.length; if (n > WORDS) throw new Error(`"${set.name}" has ${n.toLocaleString('en')} words. A bank holds ${WORDS.toLocaleString('en')}.`);
  if (set.id) {
    const had = ownSectors(b, set.id), need = sectorsFor(n), head = b.slice(had[0] * SECTOR, had[0] * SECTOR + HEAD); let sectors = had;
    if (had.length !== need) {
      const can = upTo(1600).filter((s) => { const x = b[TABLE + (s < 800 ? s : SECTOR + s - 800)]; return !x || x === set.id; });
      if (can.length < need) throw new Error(`The disk is full: "${set.name}" needs ${need - can.length} KB more.`);
      sectors = had.length > need ? had.slice(0, need) : [...had, ...can.filter((s) => !had.includes(s)).slice(0, need - had.length)].sort((x, y) => x - y);
      for (const s of had) setSector(b, s, 0); for (const s of sectors) { setSector(b, s, set.id); b.fill(0, s * SECTOR, (s + 1) * SECTOR); }
    }
    head.set(settings); b.set(head, sectors[0] * SECTOR); writeWords(b, filePlaces(sectors), values); return;
  }
  const l = LISTS + LIST * set.bank + 1 + ENTRY * set.slot, by = n - set.words, places = bankPlaces(set.bank);
  if (by) {
    const all = readWords(b, places, WORDS), end = set.start + set.words; let last = end;
    for (const s of upTo(b[LISTS + LIST * set.bank])) { const p = LISTS + LIST * set.bank + 1 + ENTRY * s; if (s !== set.slot && w3(b, p + 11) >= end) { last = Math.max(last, w3(b, p + 11) + w3(b, p + 8)); put3(b, p + 11, w3(b, p + 11) + by); } }
    if (last + by > WORDS) throw new Error(`Bank ${set.bank + 1} is full: "${set.name}" is ${(last + by - WORDS).toLocaleString('en')} words too long.`);
    const next = all.slice(); next.set(all.subarray(end, last), end + by); if (by < 0) next.fill(SILENCE, last + by, last); writeWords(b, places, next); put3(b, l + 8, n);
  }
  const all = readWords(b, places, set.start + n); all.set(values, set.start); writeWords(b, places, all);
  settingBytes(set.bank, set.slot).forEach((p, i) => { b[p] = settings[i]; });
}

/** A WORK disk as the unit formats it. */
export function emptyDisk() {
  const b = new Uint8Array(DISK); b.set([0x42, 0x15, WORK], MARK); b.set([2, 3, 3, 4, 4], TABLE); upTo(FILES).forEach((i) => { b[DIR + 16 * i + 1] = 5 + i; }); return b;
}
const nameBytes = (name) => Uint8Array.from((plainName(name) || 'SAMPLE').padEnd(8).slice(0, 8), (c) => c.charCodeAt(0));
/** A multisound more on a WORK disk. */
export function addSet(b, name, settings, values) {
  const i = upTo(FILES).find((k) => !b[DIR + 16 * k]); if (i === undefined) throw new Error(`The disk is full: it holds ${FILES} multisounds.`);
  const p = DIR + 16 * i, id = b[p + 1], free = upTo(1600).filter((s) => !b[TABLE + (s < 800 ? s : SECTOR + s - 800)]), need = sectorsFor(values.length), n = nameBytes(name);
  if (free.length < need) throw new Error(`The disk is full: "${name}" needs ${need} KB, ${free.length} KB are free.`);
  const sectors = free.slice(0, need); for (const s of sectors) { setSector(b, s, id); b.fill(0, s * SECTOR, (s + 1) * SECTOR); }
  b.set(settings, sectors[0] * SECTOR); b.set(n, sectors[0] * SECTOR); writeWords(b, filePlaces(sectors), values);
  b[p] = 1; b[p + 2] = 0; b[p + 3] = n.reduce((x, y) => x + y, 0); b.set(n, p + 4); b.set([0x4d, 0x53, 0x44, 0], p + 12);
}
/** The names already on the disk (the unit keeps one file for each name). */
const namesOn = (b) => new Set(upTo(FILES).filter((i) => b[DIR + 16 * i]).map((i) => text(b, DIR + 16 * i + 4)));

// ------------------------------------------------------------------ WAV files
const pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer());
const plain = (t, other) => t.replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '').trim() || other;
export const soundWav = (values, s) => wavOf(values.subarray(s.from, s.from + s.size), s.rate, s.loop, 12);
/** The WAV files and disk.json: [{ name, bytes }]. Together they are the disk. With sectors that cannot be read: the WAV files alone. */
export async function toFiles(d, name = 'Disk') {
  const files = [], sounds = [], used = new Set(), copy = { b: d.b.slice() };
  for (const set of d.sets.filter((x) => x.sounds)) {
    const base = `${set.id ? '' : `Bank ${set.bank + 1}/${set.slot + 1} `}${plain(set.name, 'Multisound')}`; let dir = base; for (let i = 2; used.has(dir.toLowerCase()); i++) dir = `${base} (${i})`; used.add(dir.toLowerCase());
    const values = wordsOf(d, set), left = values.slice();
    for (const s of set.sounds.filter((x) => x.size)) {
      const file = `${dir}/${String(s.i + 1).padStart(2, '0')} ${plain(set.name, 'Sound')}.wav`; files.push({ name: file, bytes: soundWav(values, s) });
      sounds.push({ file, set: set.key, sound: s.i, words: s.size, check: checkOf(values.subarray(s.from, s.from + s.size)) }); left.fill(0, s.from, s.from + s.size);
    }
    putSet(copy, set, set.d, left);
  }
  if (d.bad.length) return files;
  const side = { format: FORMAT, version: 1, about: `A disk of a Korg ${MODEL}. Keep this file with the WAV files: together they make the same disk again.`, name, sounds, rest: toB64(await pipe(copy.b, new CompressionStream('gzip'))) };
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify(side)) }); return files;
}
function readSide(bytes) {
  let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (j?.format !== FORMAT) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j;
}
/** Any sound as words: the unit's nearest rate at or above the file's. -> { values, rate (its place in RATES), loop, text } or null (stopped). */
async function toWords(bytes, say) {
  const s = await readSound(bytes), rates = [...RATES].sort((a, b) => a - b), k = rates.find((r) => r * 1000 >= s.rate) ?? rates.at(-1), v = await toValues(s, { rate: k * 1000, bits: 12, say }); if (!v) return null;
  let values = v.samples; if (values.length < SHORTEST) { values = new Uint16Array(SHORTEST).fill(SILENCE); values.set(v.samples); }
  const l = v.loop, loop = l && l.end > l.start && !l.alternate ? { start: l.start, end: l.end } : null, done = [];
  if (k * 1000 !== s.rate) done.push(`${s.rate} Hz changed to ${k} kHz`); if (s.channels.length > 1) done.push(`${s.channels.length} channels mixed to one`); if (v.lowered) done.push(`level lowered by ${Math.max(0.1, v.lowered).toFixed(1)} dB`); if (l && !loop) done.push('a loop back and forth was left out');
  return { values, rate: RATES.indexOf(k), loop, text: done.join(', ') };
}
/** The points of sound i for `words` words from word `from`. Without a loop it stays on its last word, as the unit's own sounds of one pass do. */
export function setSound(d, i, from, words, loop) {
  put3(d, at(i, 5), words); put3(d, at(i, 8), from); put3(d, at(i, 11), from + (loop ? loop.start : words - 1)); put3(d, at(i, 14), loop ? loop.end - loop.start + 1 : 1);
}
const loopText = (l) => (l ? `${l.start}-${l.end}` : '');

/** The disk from picked files: { bytes, name, changed: [texts], made: [names], ignored }. Without disk.json: a new WORK disk, a multisound for each sound. */
export async function fromFiles(picked, { say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSide, true);
  if (sides.length > 1) throw new Error(`Select the files of one disk. ${sides.length} files ${SIDECAR} were selected.`);
  if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  if (!sides.length) return newDisk(audio, ignored, say);
  const side = sides[0]; let b; try { b = await pipe(fromB64(side.rest), new DecompressionStream('gzip')); } catch { b = null; } if (b?.length !== DISK) throw new Error(`${SIDECAR} is damaged.`);
  const key = (t) => String(t).replace(/\\/g, '/').toLowerCase(), tail = (t) => key(t).split('/').slice(-1)[0], alone = (f) => side.sounds.filter((x) => tail(x.file) === tail(f)).length === 1;
  const find = (f) => audio.find((x) => key(x.name) === key(f)) ?? audio.find((x) => key(x.name).endsWith(`/${key(f)}`)) ?? (alone(f) ? audio.find((x) => tail(x.name) === tail(f)) : null);
  const missing = side.sounds.filter((s) => !find(s.file)); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((s) => s.file).join(', ')}${missing.length > 3 ? ' ...' : ''}.`);
  const d = openDisk(b), changed = [], jobs = [], took = new Set(); let n = 0;
  for (const set of d.sets.filter((x) => x.sounds)) {
    const old = wordsOf(d, set), settings = set.d.slice(), parts = []; let from = 0, other = false;
    for (const s of set.sounds) {
      const m = side.sounds.find((x) => x.set === set.key && x.sound === s.i), move = from - s.from;
      const shift = () => { if (move) for (const o of [8, 11]) put3(settings, at(s.i, o), Math.max(0, w3(settings, at(s.i, o)) + move)); };
      if (!m) { shift(); parts.push(old.subarray(s.from, s.from + s.size)); from += s.size; continue; }
      if (!say(n++ / side.sounds.length)) return null;
      const file = find(m.file), info = loopInfo(file.bytes), values = exactValues(file.bytes, s.rate, 12); took.add(file);
      const as = values?.length === s.size, same = as && checkOf(values) === m.check; let loop = s.loop;
      if (as) { const l = info ? (await readSound(file.bytes)).loop : null; if (info && l && !l.alternate) loop = { start: l.start, end: l.end }; else if (info && !l) loop = null; }
      if (as && loopText(loop) === loopText(s.loop)) { shift(); parts.push(values); from += s.size; if (!same) { other = true; changed.push(`${m.file}: other sound`); } continue; }
      other = true;
      if (as) { const start = w3(settings, at(s.i, 8)) + move; setSound(settings, s.i, from, s.size, loop); put3(settings, at(s.i, 8), Math.max(0, start)); parts.push(values); from += s.size; changed.push(`${m.file}: ${same ? 'other loop' : 'other sound and loop'}`); continue; }
      const v = await toWords(file.bytes, (x) => say((n - 1 + x) / side.sounds.length)); if (!v) return null;
      setSound(settings, s.i, from, v.values.length, v.loop); settings[at(s.i, 17)] = (settings[at(s.i, 17)] & ~3) | v.rate; parts.push(v.values); from += v.values.length;
      changed.push(`${m.file}: ${[v.values.length === s.size ? 'other sound' : `${s.size} words became ${v.values.length}`, s.loop && !v.loop ? 'no loop in the file' : '', v.text].filter(Boolean).join(', ')}`);
    }
    parts.push(old.subarray(set.sounds.reduce((x, s) => x + s.size, 0))); const values = new Uint16Array(parts.reduce((x, p) => x + p.length, 0)); let q = 0; for (const p of parts) { values.set(p, q); q += p.length; }
    if (other) { put3(settings, 8, values.length); settings[12] = P.highestShift(settings); } jobs.push({ set, settings, values });
  }
  jobs.sort((x, y) => x.values.length - x.set.words - y.values.length + y.set.words); // what got shorter first: its room is used
  for (const { set, settings, values } of jobs) putSet(d, set.id ? set : openDisk(b).sets.find((x) => x.key === set.key), settings, values);
  return { bytes: b, name: side.name, changed, made: [], ignored: [...ignored, ...audio.filter((a) => !took.has(a)).map((a) => a.name)] };
}
async function newDisk(audio, ignored, say) {
  const b = emptyDisk(), made = [], sorted = [...audio].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })); let n = 0;
  for (const f of sorted) {
    const v = await toWords(f.bytes, (x) => say((n + x) / sorted.length)); if (!v) return null; n++; if (v.values.length > WORDS) throw new Error(`${f.name} has ${v.values.length.toLocaleString('en')} words. A multisound holds ${WORDS.toLocaleString('en')}.`);
    const base = plainName(f.name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '')).trim() || 'SAMPLE', on = namesOn(b); let name = base.slice(0, 8).trim(); for (let i = 2; on.has(name); i++) name = base.slice(0, 8 - String(i).length) + i;
    const d = P.withMsName(P.initMultisound(), name), info = loopInfo(f.bytes); setSound(d, 0, 0, v.values.length, v.loop); put3(d, 8, v.values.length); d[11] = 0x41; d[at(0, 17)] = v.rate;
    if (info && info.note >= 24 && info.note <= 108) d[at(0, 1)] = info.note; d[12] = P.highestShift(d); addSet(b, name, d, v.values);
    made.push(`${f.name}: "${name}", ${v.values.length.toLocaleString('en')} words${v.text ? `, ${v.text}` : ''}`);
  }
  return { bytes: b, name: 'New disk', changed: [], made, ignored };
}

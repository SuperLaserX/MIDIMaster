// Floppy disks of the DJ-70 and DJ-70 MkII ("S770 MR25A": 1.44 MB or 720 KB) as WAV files, and disks from them again. No DOM.
// Read from what the units' own programs save and load in an emulator (docs/devices/roland-dj70.md). A volume may go on over several disks.
//
//   000  head: name of the format, flags at 0F (bit 0: 720 KB, bit 2: a volume is on it), 100: number of this disk, 101: the last
//        one, 104: the number of the set, 106-10F: how many volumes, performances, patches, partials, samples, 110: blocks of sound,
//        112/113: blocks on the last disk and which that is, 114: where the phrases begin, 180: name of the volume and its performances
//   200 600 A00 E00   blocks of sound that each performance, patch, partial, sample uses
//   1200 1600 1E00 2E00   their names          4E00 8E00 10E00 18E00   their records (as in memory; places count from 0)
//   The S-760 ("s770" below) has 32h / 33h at 0F, the last disk at 101 of every disk, FFFF from 112 on, and first the second parts of its
//   performances (1F800, 64 x 80h) and patches (21800, 128 x 80h): its sound begins with block 5.
//   1F800  the sound in blocks of 4,608 words (low byte first), then the part settings of the performances and, from a MkII, its phrases
import { wavOf, openFiles, readSound, toValues, exactValues, checkOf, toB64, fromB64 } from '../../core/sample/keep.js';
import { isHfe, fromHfe, badText } from '../../core/disk/hfe.js';
import * as DJ70 from './roland-dj70-data.js';
import { trimmed, withTail } from './roland-dj70-wav.js';

const { range, SEGMENT } = DJ70;
export const HD = 1474560, DD = 737280, SIDECAR = 'disk.json', FORMAT = 'roland-dj70-disk', BLOCK = 2 * SEGMENT, SOUND = 0x1f800, EXTRA = 0x4000;
export const LAYOUTS = { [HD]: { name: 'DJ-70', tracks: 80, sides: 2, sectors: range(18, (i) => [i + 1, 512]), order: range(18, (i) => i + 1), rate: 500, gap: [146, 108], drive: 1 }, [DD]: { name: 'DJ-70', tracks: 80, sides: 2, sectors: range(9, (i) => [i + 1, 512]), order: range(9, (i) => i + 1), rate: 250, gap: [146, 80], drive: 0 } };
const KINDS = { perf: { n: 0x108, use: 0x200, name: 0x1200, at: 0x4e00, size: 256, most: 64 }, patch: { n: 0x10a, use: 0x600, name: 0x1600, at: 0x8e00, size: 256, most: 128 }, partial: { n: 0x10c, use: 0xa00, name: 0x1e00, at: 0x10e00, size: 128, most: 255 }, sample: { n: 0x10e, use: 0xe00, name: 0x2e00, at: 0x18e00, size: 48, most: 512 } };
const MAGIC = [...'S770 MR25A'].map((c) => c.charCodeAt(0)), MID = 0x8000, w16 = (b, p) => b[p] | (b[p + 1] << 8), put16 = (b, p, v) => { b[p] = v & 255; b[p + 1] = (v >> 8) & 255; };
export const blocksOn = (size) => Math.floor((size - SOUND) / BLOCK); // 146 or 66
const isDisk = (b) => (b.length === HD || b.length === DD) && MAGIC.every((v, i) => b[4 + i] === v);

/** The tools for a unit's disks. D: its records; model: its name; s770: the format of the S-760. */
export function diskKit({ D = DJ70, model = 'DJ-70', format = FORMAT, s770 = false } = {}) {
const { WAVE_AT, POINTS, nameOf, putName } = D, LEAD = s770 ? 5 : 0, isKind = (b) => (b[0x0f] & 0xfe) === 0x32 === s770;
/** A record from a disk as the memory has it (places from the start of wave memory), and back. */
const inMemory = (d) => { const o = Uint8Array.from(d); for (const p of Object.values(POINTS)) { const v = (o[p + 1] | (o[p + 2] << 8) | (o[p + 3] << 16)) + WAVE_AT + D.segOf(o) * SEGMENT; o[p + 1] = v & 255; o[p + 2] = (v >> 8) & 255; o[p + 3] = (v >> 16) & 255; } return o; };
const onDisk = (d, seg) => { const o = Uint8Array.from(d); put16(o, 0x28, seg); for (const [k, p] of Object.entries(POINTS)) { const v = Math.max(0, D.pointOf(d, k)); o[p + 1] = v & 255; o[p + 2] = (v >> 8) & 255; o[p + 3] = (v >> 16) & 255; } return o; };

/** Raw images or HFE files of one set of disks, opened: { disks: [bytes], size, name, count, samples: [{ i, d, seg, segs, there }], perfs, patches, partials, total, song, bad }. */
function openDisks(files) {
  const bad = [], disks = files.map((f) => {
    if (!isHfe(f)) return f; let r = null, why = null; for (const l of [LAYOUTS[HD], LAYOUTS[DD]]) { try { const x = fromHfe(f, l); if (!r || x.bad.length < r.bad.length) r = x; } catch (e) { why ??= e; } } if (!r) throw why; bad.push(...r.bad); return r.bytes;
  });
  if (bad.length) throw new Error(`${bad.length} sectors of the disk cannot be read. ${badText(bad).slice(0, 4).join('. ')}.`);
  for (const b of disks) if (!isDisk(b)) throw new Error(`This is not a disk image of the ${model}. It has ${HD.toLocaleString('en')} or ${DD.toLocaleString('en')} bytes and begins with "S770 MR25A".`);
  if (!disks.every(isKind)) throw new Error(s770 ? `This is not a sound disk of the ${model}. Disks of the DJ-70 are opened on its own page.` : 'This is a disk of another Roland sampler (S-750, S-760, S-770).');
  if (disks.some((b) => (!s770 && !(b[0x0f] & 4)) || b[0x100] === 0xff)) throw new Error('The disk is formatted, but no volume is saved on it.');
  disks.sort((x, y) => x[0x100] - y[0x100]); const [a] = disks, last = a[s770 ? 0x101 : 0x113], size = a.length;
  if (a[0x100]) throw new Error(`This is disk ${a[0x100] + 1} of a set. Open all of its disks together.`);
  if (disks.some((b, i) => w16(b, 0x104) !== w16(a, 0x104) || b.length !== size || b[0x100] !== i)) throw new Error('These disks are not of one set, or one is there twice.');
  if (disks.length !== last + 1) throw new Error(`The volume is on ${last + 1} disks. Open all of them together: ${disks.length} selected.`);
  const count = (k) => Math.min(KINDS[k].most, w16(a, KINDS[k].n)), record = (k, i) => a.slice(KINDS[k].at + i * KINDS[k].size, KINDS[k].at + (i + 1) * KINDS[k].size), most = (n) => (s770 ? range(count('sample'), (i) => record('sample', i)).reduce((x, d) => Math.max(x, D.segOf(d) + D.segsOf(d)), n) : n), total = most(w16(a, 0x110) + LEAD), names = (k) => range(count(k), (i) => nameOf(record(k, i)));
  const samples = range(count('sample'), (i) => { const d = inMemory(record('sample', i)), seg = D.segOf(d), segs = D.segsOf(d); return { i, d, seg, segs, there: segs > 0 && seg + segs <= total }; });
  const at = s770 || a[0x114] === 0xff && a[0x115] === 0xff ? null : w16(a, 0x114);
  return { disks, size, name: nameOf(a.subarray(0x180, 0x190)), samples, perfs: names('perf'), patches: names('patch'), partials: names('partial'), total, song: at };
}
/** On the disks after the first the unit leaves its records as the memory has them. */
const laterRecords = (b) => { const o = KINDS.sample; for (let i = 0; i < w16(b, o.n); i++) b.set(inMemory(b.subarray(o.at + 48 * i, o.at + 48 * i + 48)), o.at + 48 * i); };
const placeOf = (d, block) => { const per = blocksOn(d.size); return [d.disks[Math.floor(block / per)], SOUND + (block % per) * BLOCK]; };
/** All words of a sample, unsigned. */
function wordsOf(d, s) { const o = new Uint16Array(s.segs * SEGMENT); for (let k = 0; k < s.segs; k++) { const [b, p] = placeOf(d, s.seg + k); for (let i = 0; i < SEGMENT; i++) o[k * SEGMENT + i] = w16(b, p + 2 * i) ^ MID; } return o; }
function putWords(d, s, values) { for (let k = 0; k < s.segs; k++) { const [b, p] = placeOf(d, s.seg + k); for (let i = 0; i < SEGMENT; i++) put16(b, p + 2 * i, (values[k * SEGMENT + i] ?? MID) ^ MID); } }
/** What follows the sound: the part settings of the performances, and the phrases of a MkII (null: none). */
const after = (d) => { if (s770) return { ext: d.disks[0].slice(SOUND, SOUND + LEAD * BLOCK), song: null }; const b = d.disks.at(-1), at = SOUND + d.disks[0][0x112] * BLOCK; return { ext: b.slice(at, at + EXTRA), song: d.song === null ? null : b.slice(SOUND + d.song * BLOCK, SOUND + d.song * BLOCK + EXTRA) }; };

/** Blocks of sound that an object uses: each sample once. */
function usage(head) {
  const rec = (k, i) => head.subarray(KINDS[k].at + i * KINDS[k].size, KINDS[k].at + (i + 1) * KINDS[k].size), n = (k) => w16(head, KINDS[k].n);
  const samples = (d) => new Set(range(4, (i) => w16(d, D.blockAt(i))).filter((v) => v < n('sample'))), join = (l) => new Set(l.flatMap((s) => [...s]));
  const partials = range(n('partial'), (i) => samples(rec('partial', i))), patches = range(n('patch'), (i) => join([...new Set(rec('patch', i).subarray(0x20, 0x78))].filter((v) => v < partials.length).map((v) => partials[v]))), perfs = range(n('perf'), (i) => join([...new Set(rec('perf', i).subarray(0x10, 0x30))].filter((v) => v < patches.length).map((v) => patches[v])));
  const size = range(n('sample'), (i) => w16(rec('sample', i), 0x2a)), sum = (s) => [...s].reduce((x, v) => x + size[v], 0); return { perf: perfs.map(sum), patch: patches.map(sum), partial: partials.map(sum), sample: size };
}
/** A set of disks: head: the first 1F800 bytes with everything but the sound; sounds: [{ d, values }] for every sample. */
function lay(head0, size, sounds, { ext, song }) {
  const head = Uint8Array.from(head0), per = blocksOn(size); let seg = LEAD;
  sounds.forEach(({ d }, i) => { const segs = D.segsOf(d); head.set(onDisk(d, seg), KINDS.sample.at + 48 * i); head.set(d.subarray(0, 16), KINDS.sample.name + 16 * i); seg += segs; });
  const tail = s770 ? 0 : 2 + (song ? 2 : 0), count = Math.max(1, Math.ceil(seg / per)), left = seg - (count - 1) * per; if (left + tail > per) throw new Error(`The end of the volume does not fit on disk ${count}. Make one sound shorter or longer by ${Math.ceil((tail * SEGMENT) / 1000)},000 words, or take one away.`);
  if (count > 16) throw new Error('The sounds are too long for a volume of the unit.');
  put16(head, 0x110, seg - LEAD); if (s770) head.fill(0xff, 0x112, 0x118); else { head[0x112] = left; head[0x113] = count - 1; put16(head, 0x114, song ? left + 2 : 0xffff); } for (const [k, l] of Object.entries(usage(head))) { head.fill(0xff, KINDS[k].use, KINDS[k].use + 0x200); l.forEach((v, i) => put16(head, KINDS[k].use + 2 * i, v)); }
  head[0x101] = count - 1;
  const disks = range(count, (k) => { const b = new Uint8Array(size).fill(0x0f); b.set(head); b[0x100] = k; if (k && !s770) { b[0x101] = 0xff; b.fill(0xff, 0x112, 0x118); laterRecords(b); } return b; }), d = { disks, size }; seg = LEAD;
  sounds.forEach(({ d: r, values }) => { const segs = D.segsOf(r); putWords(d, { seg, segs }, values); seg += segs; });
  if (s770) { disks[0].set(ext, SOUND); return disks; } disks.at(-1).set(ext, SOUND + left * BLOCK); if (song) disks.at(-1).set(song, SOUND + (left + 2) * BLOCK); return disks;
}

// ------------------------------------------------------------------ WAV files
const pipe = async (b, stream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer()), plain = (t) => t.replace(/[\\/:*?"<>|]/g, '-').replace(/[. ]+$/, '').trim() || 'Sample';
/** The WAV files and disk.json: [{ name, bytes }]. Together they are the disks. */
async function toFiles(d, name = 'Disk') {
  const files = [], sounds = [], copy = { ...d, disks: d.disks.map((b) => b.slice()) };
  for (const s of d.samples.filter((x) => x.there)) {
    const values = wordsOf(d, s), v = trimmed(values, s.d), l = D.loopOf(s.d), file = `${String(s.i + 1).padStart(3, '0')} ${plain(nameOf(s.d))}.wav`; files.push({ name: file, bytes: wavOf(v, D.rateOf(s.d), l && l.end < v.length ? l : null, 16) });
    sounds.push({ file, sample: s.i, words: v.length, check: checkOf(v) }); putWords(copy, s, []);
  }
  const rest = []; for (const b of copy.disks) rest.push(toB64(await pipe(b, new CompressionStream('gzip'))));
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(JSON.stringify({ format, version: 1, about: `Disks of a Roland ${model}. Keep this file with the WAV files: together they make the same disks again.`, name, sounds, rest })) }); return files;
}
function readSide(bytes) { let j; try { j = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; } if (j?.format !== format) return null; if (j.version !== 1) throw new Error(`${SIDECAR} was made by a newer version of this program.`); return j; }
/** Any sound as words of the unit: the rate of the file, or the unit's nearest above it. null: stopped. */
async function toWords(bytes, say) {
  const s = await readSound(bytes), up = [...D.RATES].sort((a, b) => a - b), rate = up.find((r) => r >= s.rate) ?? up.at(-1), v = await toValues(s, { rate, bits: 16, say }); if (!v) return null; const loop = v.loop && v.loop.end - v.loop.start > 3 ? v.loop : null, done = [];
  if (rate !== s.rate) done.push(`${s.rate} Hz changed to ${rate}`); if (s.channels.length > 1) done.push(`${s.channels.length} channels mixed to one`); if (v.lowered) done.push(`level lowered by ${Math.max(0.1, v.lowered).toFixed(1)} dB`); return { values: withTail(v.samples, loop), words: v.samples.length, loop, rate, text: done.join(', ') };
}
const recordFor = (name, v, key) => { const d = D.initSample(name, v.words, { rate: v.rate, loop: v.loop, key }), n = D.segmentsFor(v.values.length); put16(d, 0x2a, n); return d; };
const sameLoop = (a, b) => (!a && !b) || (a && b && a.start === b.start && a.end === b.end && !a.alternate === !b.alternate);

/** Picked WAV, AIFF, ZIP and JSON files: the disks they were made from, with changed sounds in their places, or a new volume. -> { disks, name, changed, made, ignored } or null (stopped). */
async function fromFiles(picked, { size = HD, say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSide); if (sides.length > 1) throw new Error(`Select the files of one volume. ${sides.length} files ${SIDECAR} were selected.`); if (!audio.length) throw new Error('No WAV or AIFF file was selected.');
  if (!sides.length) return newVolume(audio, ignored, size, say);
  const [side] = sides, disks = []; try { for (const r of side.rest) disks.push(await pipe(fromB64(r), new DecompressionStream('gzip'))); } catch { throw new Error(`${SIDECAR} is damaged.`); }
  const d = openDisks(disks), key = (t) => t.toLowerCase(), changed = [], took = new Set(), missing = side.sounds.filter((s) => !audio.some((a) => key(a.name) === key(s.file))); if (missing.length) throw new Error(`${missing.length === 1 ? 'A WAV file is' : `${missing.length} WAV files are`} missing: ${missing.slice(0, 3).map((s) => s.file).join(', ')}${missing.length > 3 ? ' ...' : ''}.`);
  const sounds = d.samples.map((s) => ({ d: s.d, values: null })); let longer = false, n = 0;
  for (const m of side.sounds) {
    if (!say(n++ / side.sounds.length)) return null; const s = d.samples[m.sample], file = audio.find((a) => key(a.name) === key(m.file)); if (!s) throw new Error(`${SIDECAR} is damaged.`); took.add(file);
    const values = exactValues(file.bytes, D.rateOf(s.d), 16), same = values?.length === m.words && checkOf(values) === m.check, was = D.loopOf(s.d); let loop = null; try { loop = (await readSound(file.bytes)).loop ?? null; } catch { /* told below */ }
    if (same && sameLoop(was && was.end < m.words ? was : null, loop)) { sounds[m.sample].values = values; continue; }
    if (values?.length === m.words && sameLoop(was && was.end < m.words ? was : null, loop)) { sounds[m.sample].values = values; changed.push(`${m.file}: other sound`); continue; }
    const v = await toWords(file.bytes, (x) => say((n - 1 + x) / side.sounds.length)); if (!v) return null; const r = recordFor(nameOf(s.d), v, s.d[0x2d]); r.set(s.d.subarray(0x25, 0x28), 0x25); r.set(s.d.subarray(0x2e), 0x2e); if (D.segsOf(r) < s.segs) put16(r, 0x2a, s.segs); // (the same place on the disk)
    if (D.segsOf(r) !== s.segs) longer = true; sounds[m.sample] = { d: r, values: v.values }; changed.push(`${m.file}: ${[same ? 'other loop' : 'other sound', was && !v.loop ? 'no loop in the file' : '', v.text].filter(Boolean).join(', ')}`);
  }
  sounds.forEach((x, i) => { if (!x.values) x.values = d.samples[i].there ? wordsOf(d, d.samples[i]) : []; });
  if (longer) { const seg0 = sounds.map((x) => ({ d: Uint8Array.from(x.d), values: x.values })); return { disks: lay(d.disks[0].subarray(0, SOUND), d.size, seg0, after(d)), name: side.name, changed, made: [], ignored: rest() }; }
  d.samples.forEach((s, i) => { if (!s.there) return; putWords(d, s, sounds[i].values); if (sounds[i].d !== s.d) d.disks.forEach((b, k) => { const r = onDisk(sounds[i].d, s.seg); b.set(k && !s770 ? inMemory(r) : r, KINDS.sample.at + 48 * i); }); });
  return { disks: d.disks, name: side.name, changed, made: [], ignored: rest() };
  function rest() { return [...ignored, ...audio.filter((a) => !took.has(a)).map((a) => a.name)]; }
}
const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
/** A volume of the sounds: for each a sample, a partial and a patch that plays it on all keys; performance 1 has the first 16 patches on channels 1-16. */
async function newVolume(audio, ignored, size, say, name = 'NEW VOLUME') {
  const sorted = [...audio].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })), sounds = [], made = [], used = new Set(); if (sorted.length > 128) throw new Error(`Select 128 sounds at most, one for each patch. ${sorted.length} were selected.`); let n = 0;
  for (const f of sorted) {
    const v = await toWords(f.bytes, (x) => say((n + x) / sorted.length)); if (!v) return null; n++; const base = nameOf(putName(new Uint8Array(16), f.name.replace(/\.[^.]*$/, '').trim() || 'SAMPLE')).trim(); let t = base; for (let i = 2; used.has(t); i++) t = `${base.slice(0, 11 - String(i).length)} ${i}`; used.add(t);
    const s = await readSound(f.bytes), key = s.loop && s.loop.note >= 21 && s.loop.note <= 108 ? s.loop.note : 60; sounds.push({ d: recordFor(t, v, key), values: v.values }); made.push(`${f.name}: "${t}", ${v.words.toLocaleString('en')} words${v.text ? `, ${v.text}` : ''}`);
  }
  const head = new Uint8Array(SOUND).fill(0x0f), id = sounds.reduce((x, s) => (x * 31 + s.values.length) & 0xffff, 0x1234); head.fill(0xff, 0, 0x1200); head.fill(0, 0x1200, 0x4e00);
  head.set([0, 0, 0, 0, ...MAGIC, 0, (s770 ? 0x32 : 0x3e) | (size === DD ? 1 : 0), ...ascii(' '.repeat(15)), 0]); head.set([...ascii(s770 ? ' S-760 Sound Disk     Ver. 2.24' : ' DJ-70   Sound Disk   Ver.01.04'), 0], 0x20); head.set([...ascii('       Copyright   Roland      '), 0], 0x40);
  put16(head, 0x102, 1); put16(head, 0x104, id); put16(head, 0x106, 1); for (const [k, c] of [['perf', 1], ['patch', sounds.length], ['partial', sounds.length], ['sample', sounds.length]]) put16(head, KINDS[k].n, c); if (!s770) put16(head, 0x116, 227); head.set(putName(new Uint8Array(16), name), 0x180); head[0x1a0] = 0;
  const put = (k, i, d) => { const o = KINDS[k], end = o.at + (i + 1) * o.size, s = Math.ceil(end / 512) * 512; for (let p = end; p < s; p++) if (head[p] === 0x0f) head[p] = 0; head.set(d, o.at + i * o.size); head.set(d.subarray(0, 16), o.name + 16 * i); };
  const perf = D.initPerf(name), own = perf.length - 256, ext = new Uint8Array(s770 ? LEAD * BLOCK : EXTRA); if (s770) ext.fill(0x0f, EXTRA + 0x2000); for (let i = 0; i < 64; i++) ext.set(D.initPerf().subarray(256), own * i);
  sounds.forEach(({ d }, i) => { const p = D.initPartial(nameOf(d)), t = D.initPatch(nameOf(d), 100); put16(p, 0x10, i); t.fill(i < 255 ? i : 255, 0x20, 0x78); t[0x10] = i; put('partial', i, p); put('patch', i, t); put('sample', i, d); if (i < 16) { perf[0x10 + i] = i; if (s770) perf[0x40 + i] |= 0x80; else ext[0xe0 + i] = 0xc0 | i; } });
  put('perf', 0, perf.subarray(0, 256)); if (s770) ext.set(perf.subarray(256)); return { disks: lay(head, size, sounds, { ext, song: null }), name: 'New volume', changed: [], made, ignored };
}
/** The disks laid out again from their own contents (for the tests: equal to what the unit wrote). */
const again = (d) => lay(d.disks[0].subarray(0, SOUND), d.size, d.samples.map((s) => ({ d: s.d, values: s.there ? wordsOf(d, s) : [] })), after(d));
return { openDisks, wordsOf, toFiles, fromFiles, again };
}
export const { openDisks, wordsOf, toFiles, fromFiles, again } = diskKit();

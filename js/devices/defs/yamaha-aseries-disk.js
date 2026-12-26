// Yamaha A3000, A4000 and A5000: the files of their disks. A floppy is a plain PC disk (FAT12); hard disks have a file system of their own (yamaha-sfs.js) with the same files. YAMAHA.SYM lists what each file is: the file with the
// ending .004 is entry 5 of the list, e.g. "\SMPL\sine wave". A file holds one object: a head of 48 bytes, the object's record and, in a
// SMPL file, the words of the wave. A volume that is larger than a floppy goes over several: the name of each ends with its number (01, 02 ...),
// \A3000F.SYM is on each but the last, \A3000E.SYM on the last, and a wave may be in parts, a part on each. PRF3 is the settings of the unit. The A4000 and A5000
// write longer records, with what the A3000 knows first, so that it can read them too. Proved by letting the OS 2.00 and 1.50 write disks and load
// disks made here (tests/yamaha-a3000-emu.test.js, tests/yamaha-a4000-emu.test.js).
import { make as wire } from './yamaha-aseries-wire.js';
import { make as sound } from './yamaha-aseries-sound.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const { u16, p16, u32, p32 } = W;
const { upgrade } = sound(M), VERSION = M.fileVersion;
const HEAD = 0x30, REC = 0x48, WAVE = 0xcc, SYM = 'YAMAHA.SYM', ENTRIES = 257, ENTRY = 38, FIRST = 4, FOLDERS = 225, OEM = 'YAMAHA  ';
const MAGIC = 'FSFSDEV3SPLX';
/** What a file holds, by its four letters: the kind of record, the folder it is listed in, the version it is written with. */
const KINDS = {
  SMPL: { type: W.WD, tag: 'WD', folder: 'SMPL', version: 3 }, SBNK: { type: W.SP, tag: 'SP', folder: 'SBNK', version: VERSION }, SBAC: { type: W.SB, tag: 'SB', folder: 'SBAC', version: VERSION },
  PRF3: { type: W.SY, tag: 'SY', folder: 'PRF3', version: VERSION }, PROG: { type: W.PG, tag: 'PG', folder: 'PROG', version: VERSION }, SEQU: { type: W.SQ, tag: 'SQ', folder: 'SEQU', version: 2 },
};
const kindOf = (type) => Object.keys(KINDS).find((k) => KINDS[k].type === type);
/** The settings are kept as the unit has them in its memory: 32 bytes of that memory before them, FFh after them. */
const PRF = M.later ? 0x1000 : 0x400, PRF_AT = 0x20, PRF_HEAD = M.later ? [0xde, 0xad, 0xfa, 0xce, 0, 0, 0, 0, 0x30, 0x31, 0x35, 0x30, 0x41, 0, 1, 0] : [0x21, 0x52, 0x05, 0x31, 0, 3, 0xca, 0xc8, 0x30, 0x32, 0x30, 0x30, 0x41, 0, 0, 0], SETTINGS = M.later ? 'SYSTEM2' : 'SYSTEM';
/** The pieces of a record after its first 64 bytes, in the order of a file: what the A3000 knows, then the rest. -> [pieces, how many are the A3000's] */
function pieces(type, d) {
  const p = (a, z) => d.subarray(a, z), S = W.SIZE; if (!M.later || type === W.SQ) return [[p(0x40)], 1];
  if (type === W.SP) return [[p(0x40, 0x12c), p(0x12c)], 1]; if (type === W.PG) return [[p(0x40, 0xe8), p(S.PG), p(0xe8, S.PG)], 2]; return [[p(0x40, 0xfc), p(M.flags, S.SB), p(S.SB), p(0xfc, M.flags)], 3];
}
const lengths = (l) => l.reduce((a, x) => a + x.length, 0);
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i) & 255; };

/** A SMPL file has 52 bytes more after its record: a pointer, then what a sample made from the wave starts with. */
const EXTRA = 0x34, EX = { rate: 4, key: 6, fine: 7, pitch: 8, level: 12, mode: 13, start: 22, length: 26, loopStart: 30, loopLength: 34 };
/** Those bytes, from the sample that uses the wave (side 1: as its right channel). */
function extraOf(sp, side = 0) {
  const b = new Uint8Array(EXTRA), s = side ? 1 : 0; p16(b, EX.rate, u16(sp, 0xa0 + 2 * s)); b[EX.key] = sp[0x9e + s]; b[EX.fine] = sp[0xa4 + s]; p16(b, EX.pitch, u16(sp, 0xa6 + 2 * s));
  b[EX.level] = sp[0xac]; b[EX.mode] = sp[0xad]; [EX.start, EX.length, EX.loopStart, EX.loopLength].forEach((o, i) => p32(b, o, u32(sp, 0xb0 + 8 * i + 4 * s))); return b;
}

/** One object file -> { kind, type, name, data: the record as MIDI has it, extra (a wave's 52 bytes), head: the 48 first bytes }; null: not a file of this kind. */
function readObject(b) {
  if (b.length < HEAD + REC || ascii(b, 0, 12) !== MAGIC) return null;
  const kind = ascii(b, 12, 4), K = KINDS[kind], size = u32(b, 0x18), head = b.slice(0, HEAD);
  if (!K) return { kind, type: null, name: '', head };
  if (K.tag === 'SY' && u32(b, 0x14) !== VERSION) return { kind, type: null, name: '', head }; // (settings of the other units)
  if (K.tag === 'SY') { if (b.length < HEAD + PRF_AT + W.SIZE.SY) throw new Error('The file is cut off.'); return { kind, type: W.SY, name: SETTINGS, data: b.slice(HEAD + PRF_AT, HEAD + PRF_AT + W.SIZE.SY), keep: b.slice(HEAD, HEAD + PRF_AT), head }; }
  if (size < REC || HEAD + size > b.length) throw new Error('The file is cut off.');
  const full = M.later && K.tag !== 'WD' && u32(b, 0x14) >= 4 ? Math.max(size, u32(b, 0x1c)) : size; if (HEAD + full > b.length) throw new Error('The file is cut off.'); const r = b.subarray(HEAD, HEAD + full);
  if (K.tag !== 'WD') {
    let data = new Uint8Array(full - 8); data.set(r.subarray(0, 0x40)); if (full > size) { let at = REC; for (const x of pieces(K.type, data)[0]) { x.set(r.subarray(at, at + x.length)); at += x.length; } } else data.set(r.subarray(REC), 0x40); data[1] = 0x40 | (data[1] & 1); if (K.tag === 'SQ') p32(data, 0x14, data.length); else if (full === size) data = upgrade(data);
    return { kind, type: K.type, name: W.nameOf(data), data, head };
  }
  const from = u32(b, 0x10), total = u32(b, 0x1c), bytes = u32(b, 0x20) || total, at = u32(b, 0x24), words = u32(r, 0x14), extra = b.slice(HEAD + REC, HEAD + REC + EXTRA); if (from + bytes > b.length) throw new Error('The wave is cut off.');
  const data = new Uint8Array(W.SIZE.WD + bytes); data.set(r.subarray(0, 0x40)); data.set(b.subarray(from, from + bytes), W.SIZE.WD);
  if (bytes < total) return { kind, type: K.type, name: W.nameOf(data), data, extra, head, part: { at, bytes, total } }; // (a wave on several disks)
  if (words * 2 !== bytes) p32(data, 0x14, bytes >> 1); return { kind, type: K.type, name: W.nameOf(data), data, extra, head };
}
/** The file of an object. extra: the 52 bytes of a wave (needed); head: the head it came with, if any; part: { at, bytes } of a wave on several disks. */
function writeObject(o, part = null, from = WAVE) {
  const kind = kindOf(o.type), K = KINDS[kind], d = o.data, wave = K.tag === 'WD', total = wave ? 2 * u32(d, 0x14) : 0, at = part?.at ?? 0, bytes = part?.bytes ?? total;
  if (K.tag === 'SY') { const f = new Uint8Array(HEAD + PRF).fill(255); f.fill(0, 0, HEAD + PRF_AT); if (o.head) f.set(o.head); put(f, 0, MAGIC + kind); p32(f, 0x14, K.version); p32(f, 0x18, M.later ? 0x36 : PRF + 8); if (M.later) p32(f, 0x1c, PRF + 8); f.set(o.keep ?? PRF_HEAD, HEAD); f.set(d, HEAD + PRF_AT); return f; }
  const [l, first] = wave ? [[], 0] : pieces(o.type, d), size = wave ? REC + EXTRA : REC + lengths(l.slice(0, first)), whole = wave ? 0 : REC + lengths(l), more = M.later && !wave && o.type !== W.SQ;
  const b = new Uint8Array(wave ? from + bytes : HEAD + whole); if (o.head) b.set(o.head); if (wave && !o.extra) throw new Error(`No sample uses the wave ${o.name}.`);
  put(b, 0, MAGIC + kind); p32(b, 0x10, wave ? from : 0); p32(b, 0x14, o.head && !M.later ? u32(o.head, 0x14) : K.version); p32(b, 0x18, size); p32(b, 0x1c, M.later && !wave ? whole : total); p32(b, 0x20, bytes); p32(b, 0x24, at);
  if (wave) { p16(b, 0x28, u16(o.extra, EX.rate)); if (!o.head) p16(b, 0x2a, 2); }
  b.set(d.subarray(0, 0x40), HEAD); b[HEAD] = o.type; b[HEAD + 1] = wave ? 0x40 | d[1] : 0x0c; b.fill(0, HEAD + 0x12, HEAD + 0x14); b.fill(0, HEAD + 0x3c, HEAD + 0x40);
  if (wave) { b.set(o.extra, HEAD + REC); b.set(d.subarray(W.SIZE.WD + at, W.SIZE.WD + at + bytes), from); } else { let p = HEAD + REC; for (const x of l) { b.set(x, p); p += x.length; } }
  return b;
}

// ---- the list of the disk ---------------------------------------------------------------------------------------------
/** YAMAHA.SYM -> { label, entries: Map(number of the ending -> { folder, name }) }. */
function readList(b) {
  const at = (i) => { const o = i * ENTRY; if (o + ENTRY > b.length || b[o] === 0xff) return ''; let s = ''; for (let k = 1; k < ENTRY && b[o + k]; k++) s += String.fromCharCode(b[o + k]); return s; };
  const entries = new Map(); for (let i = 1; i < ENTRIES; i++) { const m = /^\\([^\\]+)\\(.+)$/.exec(at(i)); if (m) entries.set(i - 1, { folder: m[1], name: m[2].trimEnd() }); }
  const marks = [...Array(FOLDERS).keys()].flatMap((i) => /^\\A3000([EF])\.SYM/.exec(at(i))?.[1] ?? []); return { label: at(0).trimEnd(), entries, marks };
}
const dosNameOf = (name, no) => `${W.clean(name).slice(0, 8).toUpperCase().replace(/[^A-Z0-9]/g, '_').padEnd(8, '_')}.${String(no).padStart(3, '0')}`;
const two = (n) => String(n).padStart(2, '0');
/** The files of one disk. items: [{ o, part? }]; set: { no, last } when it is one of several. */
function oneDisk(items, label, set = null) {
  const list = new Uint8Array(ENTRIES * ENTRY), entry = (i, s) => { list.fill(0, i * ENTRY, (i + 1) * ENTRY); put(list, i * ENTRY + 1, s.slice(0, ENTRY - 1)); };
  for (let i = 0; i < ENTRIES; i++) list[i * ENTRY] = 0xff;
  if (items.length > FOLDERS - FIRST) throw new Error(`A disk holds at most ${FOLDERS - FIRST} objects.`);
  const mark = set ? `A3000${set.last ? 'E' : 'F'}` : 'A3000', name = W.clean(label); entry(0, set ? `${name.slice(0, 14).padEnd(14)}${two(set.no)}` : name.slice(0, 16).padEnd(16)); entry(3, `\\${mark}.SYM`);
  const files = [{ name: SYM, bytes: list }, { name: `${mark}_S${set ? '' : 'Y'}`.padEnd(8, '_').slice(0, 8) + '.002', bytes: new Uint8Array(0) }], folders = ['OTHERS'];
  items.forEach(({ o, part }, i) => {
    const K = KINDS[kindOf(o.type)], n = FIRST + i; entry(n, `\\${K.folder}\\${W.clean(o.name).padEnd(16).slice(0, 16)}${part ? two(part.no) : ''}`); if (!folders.includes(K.folder)) folders.push(K.folder);
    files.push({ name: dosNameOf(o.name, n - 1), bytes: writeObject(o, part) });
  });
  folders.forEach((f, i) => entry(FOLDERS + i, `\\${f}`)); return files;
}
/** The files of a disk with these objects: [{ name, bytes }] for buildFloppy(files, '1440', { oem: OEM }). */
const diskFiles = (objects, label = 'MIDIMaster') => oneDisk(objects.map((o) => ({ o })), label);

const SECTOR = 512, sectors = (n) => Math.ceil(n / SECTOR) * SECTOR, sizeOf = (o) => (o.type === W.WD ? WAVE + 2 * u32(o.data, 0x14) : o.type === W.SY ? HEAD + PRF : HEAD + o.data.length + 8);
/** The same over as many disks as they need: [files of a disk]. room: the bytes of an empty disk. All but the waves come first, then the waves in the order
 *  the programs play them, so that the unit asks for each disk once. */
function volumeDisks(objects, label = 'MIDIMaster', room = 2847 * SECTOR) {
  const free0 = room - sectors(ENTRIES * ENTRY), max = FOLDERS - FIRST; if (objects.length <= max && objects.reduce((a, o) => a + sectors(sizeOf(o)), 0) <= free0) return [diskFiles(objects, label)];
  const waves = [], add = (n) => { const w = objects.find((o) => o.type === W.WD && o.name === n); if (w && !waves.includes(w)) waves.push(w); }, find = (type, name) => objects.find((o) => o.type === type && o.name === name);
  const play = (o) => { if (!o) return; const d = o.data; if (o.type === W.SP) { for (const at of [0x40, 0x50]) add(W.text(d, at)); } else if (o.type === W.SB) for (const n of W.members(d)) play(find(W.SP, n)); else if (o.type === W.PG) for (const x of W.links(d)) play(find(x.type, x.name)); };
  for (const type of [W.PG, W.SB, W.SP]) for (const o of objects) if (o.type === type) play(o); for (const o of objects) if (o.type === W.WD && !waves.includes(o)) waves.push(o);
  const disks = [[]]; let free = free0; const next = () => { disks.push([]); free = free0; };
  for (const o of [...objects.filter((x) => x.type !== W.WD), ...waves]) {
    const size = sizeOf(o); if (size <= free && disks.at(-1).length < max) { disks.at(-1).push({ o }); free -= sectors(size); continue; }
    if (o.type !== W.WD) { next(); disks.at(-1).push({ o }); free -= sectors(size); continue; }
    for (let at = 0, no = 1, left = size - WAVE; left > 0; no++) { if (free < 0x500 || disks.at(-1).length >= max) next(); const bytes = Math.min(left, (free - 0x100) & ~(SECTOR - 1)); disks.at(-1).push({ o, part: { at, bytes, no } }); free -= sectors(WAVE + bytes); at += bytes; left -= bytes; }
  }
  if (disks.length > 99) throw new Error('This needs more than 99 disks.'); return disks.map((l, i) => oneDisk(l, label, { no: i + 1, last: i === disks.length - 1 }));
}
/** Files of an opened disk -> { label, objects, others: names of files that hold something else, bad: [name, why], set: { no, last } | null }. A wave of which this
 *  disk has a part is an object with `part`; joinDisks() puts them together. */
function readDisk(files) {
  const sym = files.find((f) => f.name.toUpperCase() === SYM); if (!sym) throw new Error(`This is not a disk of the ${M.name}: it has no list (YAMAHA.SYM).`);
  const { label, entries, marks } = readList(sym.bytes), objects = [], others = [], bad = [], set = marks.length ? { no: Number(/\d\d$/.exec(label)?.[0] ?? 1), last: marks.includes('E') } : null;
  for (const f of files) {
    if (f === sym || !f.bytes.length) continue;
    try { const o = readObject(f.bytes), e = entries.get(Number(/\.(\d+)$/.exec(f.name)?.[1])); if (o?.type) objects.push({ ...o, file: f.name, listed: e?.name ?? null }); else others.push(e ? `${e.folder}: ${e.name}` : f.name); } catch (err) { bad.push([f.name, err.message]); }
  }
  return { label: set ? label.replace(/\s*\d\d$/, '') : label, objects, others, bad, set };
}
/** The numbers of the disks that are not among these: a volume over several disks is whole when the last one and all before it are there. */
function missingDisks(disks) {
  const l = disks.filter((d) => d.set); if (!l.length) return []; const have = new Set(l.map((d) => d.set.no)), end = l.find((d) => d.set.last)?.set.no ?? Math.max(...have) + 1; return Array.from({ length: end }, (_, i) => i + 1).filter((n) => !have.has(n));
}
/** Several opened disks as one. A wave of which a part is missing goes to `bad`. */
function joinDisks(disks) {
  const objects = [], parts = new Map(), bad = disks.flatMap((d) => d.bad); for (const o of disks.flatMap((d) => d.objects)) { if (!o.part) { if (!objects.some((x) => x.type === o.type && x.name === o.name)) objects.push(o); } else parts.set(o.name, [...(parts.get(o.name) ?? []), o]); }
  for (const [name, l] of parts) {
    const total = l[0].part.total, d = new Uint8Array(W.SIZE.WD + total); d.set(l[0].data.subarray(0, W.SIZE.WD)); p32(d, 0x14, total >> 1); let at = 0;
    for (const o of [...l].sort((a, b) => a.part.at - b.part.at)) { if (o.part.at !== at || at + o.part.bytes > total) continue; d.set(o.data.subarray(W.SIZE.WD), W.SIZE.WD + at); at += o.part.bytes; }
    if (at < total) bad.push([name, 'a part of this wave is on another disk']); else objects.push({ kind: 'SMPL', type: W.WD, name, data: d, extra: l[0].extra });
  }
  return { label: disks[0].label, objects, others: disks.flatMap((d) => d.others), bad };
}

// ---- hard disks (yamaha-sfs.js)
/** The folders of a volume, and where the unit puts the words of a wave in a file there. */
const VOLUME = ['SMPL', 'SBNK', 'SBAC', 'SEQU', 'PROG'], HARD_WAVE = 0x200;
/** Objects as the files of a volume: { files: [{ folder, name, bytes }], settings: the file of the unit's settings or null }. */
function volumeFiles(objects) { const l = objects.map((o) => ({ folder: KINDS[kindOf(o.type)].folder, name: W.clean(o.name).padEnd(16).slice(0, 16), bytes: writeObject(o, null, HARD_WAVE) })); return { files: l.filter((f) => f.folder !== 'PRF3'), settings: l.find((f) => f.folder === 'PRF3') ?? null }; }
/** The files of a volume -> { objects, others, bad }, as readDisk() gives them. */
function readVolume(files) { const objects = [], others = [], bad = []; for (const f of files) try { const o = readObject(f.bytes); if (o?.type && !o.part) objects.push({ ...o, file: f.name.trimEnd(), listed: f.name.trimEnd() }); else others.push(`${f.folder}: ${f.name.trimEnd()}`); } catch (e) { bad.push([f.name.trimEnd(), e.message]); } return { objects, others, bad }; }

return { SETTINGS, VOLUME, readVolume, volumeFiles, ENTRIES, ENTRY, EX, EXTRA, FIRST, FOLDERS, HEAD, KINDS, OEM, REC, SYM, WAVE, diskFiles, dosNameOf, extraOf, joinDisks, missingDisks, readDisk, readList, readObject, volumeDisks, writeObject };
});

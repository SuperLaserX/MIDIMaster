// Roland TR-8S user samples over USB (TR-8S CTRL): the block commands, the sample records, the sample memory, the
// import (convert, name, place, write) and a simulator. Research: docs/devices/roland-tr-8s.md ("Commands", "Writing
// samples over USB"); design: intdocs/TR8S_SAMPLES.md.
//
// A command is a DT1 to 50 00 00 cc whose data are 7-bit numbers (4 bytes each, high first). The unit answers on the
// same address with a status byte (00 = OK). Reads (31 system, 41 patterns, 51 kits, 61 tone headers, 71 sample
// records, 73 sample memory) then send the data as DT1s to 50 00 01 nn (2^nn bytes, 7-in-8 packed, largest first).
// Writes (30 40 50 60 70 72, checked on the unit 2026-12-14) take the data from the host the same way, and the unit
// answers each chunk on 50 00 01 10 with its progress 0-100 (100 = all received; above 100 = refused). 72 writes the
// sample memory (flash) in whole 128 KiB blocks (status 01 for any other size); 70 / 60 write a sample's record and
// header, and the sample plays at once.
// 21-24 (sent 2026-12-14, OS 3.00; the maker's editor builds them but never sends them): 21 / 22 / 23 answer the unit's
// own count of its sample memory and slots, 24 deletes a user sample. The unit counts a user sample only when its tone
// header has Type 2: a deleted one keeps its name and audio (24 sets Type 0 / Category 1 and clears Address and Size).
// 20 answers 101 to every form tried and changes nothing: unknown, not used.

import { checksum } from '../../core/midi/roland.js';

import { SLOTS, TR8S, modelOf } from './roland-tr-models.js';

export const MODEL = [0x00, 0x00, 0x00, 0x45];
export const DEV = 0x10;
export const USER_FIRST = 624; // tone numbers are 0-based here; the unit shows 1-1024 (user samples 625-1024)
export const USER_COUNT = 400;
export const MEM_START = 0xD00000;
export const MEM_END = 0x4000000;
export const BLOCK = 0x20000;
export const HEADER_SIZE = 36;
export const RECORD_SIZE = 64;
export const NAME_LEN = 16;
export const MAX_BYTES = 180 * 44100 * 2; // the unit's own import: about 180 s of mono 44.1 kHz a file
export const CMD = { readSystem: 0x31, readPatterns: 0x41, readKits: 0x51, readHeaders: 0x61, readRecords: 0x71, readMemory: 0x73, writeSystem: 0x30, writePatterns: 0x40, writeKits: 0x50, writeHeaders: 0x60, writeRecords: 0x70, writeMemory: 0x72, unitId: 0x14, saveSample: 0x03, writeKit: 0x02, writePattern: 0x01, memoryInfo: 0x21, freeSlots: 0x22, nextSlot: 0x23, deleteSample: 0x24 };
// the system update commands: never sent by this editor
export const FORBIDDEN = new Set([0x10, 0x11, 0x12, 0x13, 0x74, 0x75]);
export const BLOCK_SIZES = { 0x31: 0x2F0, 0x41: 0x5FB8, 0x51: 0x520, 0x61: HEADER_SIZE, 0x71: RECORD_SIZE };

// The unit's sample categories (tone header Category): 21 fixed, then USER01-32 (named in the system's category names).
export const CATEGORIES = ['IMPORT', 'BD', 'SD', 'TOM', 'RS', 'HC', 'CH/OH', 'CC/RC', 'PERC1', 'PERC2', 'PERC3', 'PERC4', 'PERC5', 'FX/HIT', 'VOICE', 'SYNTH1', 'SYNTH2', 'BASS', 'SCALED', 'CHORD', 'OTHERS',
  ...Array.from({ length: 32 }, (_, i) => `USER${String(i + 1).padStart(2, '0')}`)];
export const GAINS = Array.from({ length: 37 }, (_, i) => `${i - 18 > 0 ? '+' : ''}${i - 18} dB`);
export const NAME_CHARS = [32, 125]; // letters, digits, space and the symbols of the unit's name screen (no ~)

// ------------------------------------------------------------------ messages
export const n7 = (v, n = 4) => Array.from({ length: n }, (_, k) => Math.floor(v / 128 ** (n - 1 - k)) % 128);
export function dt1(addr, data, dev = DEV) {
  const body = [...addr, ...data];
  return [0xf0, 0x41, dev & 0x7f, ...MODEL, 0x12, ...body, checksum(body), 0xf7];
}
export function rq1(addr, size, dev = DEV) {
  const body = [...addr, ...n7(size)];
  return [0xf0, 0x41, dev & 0x7f, ...MODEL, 0x11, ...body, checksum(body), 0xf7];
}
export function command(cmd, args = [], dev = DEV) {
  if (FORBIDDEN.has(cmd)) throw new Error(`command ${cmd.toString(16)} is a system update command: never sent`);
  return dt1([0x50, 0, 0, cmd], args, dev);
}

/** A DT1 of this model: {dev, addr: [4], data: [...]}, or null. */
export function parse(raw) {
  if (!raw || raw.length < 14 || raw[0] !== 0xf0 || raw[1] !== 0x41) return null;
  for (let i = 0; i < 4; i++) if (raw[3 + i] !== MODEL[i]) return null;
  if (raw[7] !== 0x12 && raw[7] !== 0x11) return null;
  return { dev: raw[2], cmd: raw[7], addr: Array.from(raw.slice(8, 12)), data: Array.from(raw.slice(12, raw.length - 2)) };
}
const at = (p, a, b, c) => p && p.cmd === 0x12 && p.addr[0] === a && p.addr[1] === b && p.addr[2] === c;
export const isStatus = (raw, cmd) => { const p = parse(raw); return at(p, 0x50, 0, 0) && p.addr[3] === cmd; };
export const isChunk = (raw) => { const p = parse(raw); return at(p, 0x50, 0, 1) && p.addr[3] <= 0x0a; };
export const isProgress = (raw) => { const p = parse(raw); return at(p, 0x50, 0, 1) && p.addr[3] === 0x10; };

/** 7-in-8 packing: a byte of high bits (bit k = bit 7 of byte k), then up to 7 bytes with bit 7 cleared. */
export function pack7(bytes) {
  const out = [];
  for (let g = 0; g < bytes.length; g += 7) {
    let hi = 0;
    const grp = bytes.subarray ? bytes.subarray(g, g + 7) : bytes.slice(g, g + 7);
    for (let k = 0; k < grp.length; k++) if (grp[k] & 0x80) hi |= 1 << k;
    out.push(hi);
    for (const b of grp) out.push(b & 0x7f);
  }
  return out;
}
export function unpack7(packed) {
  const out = [];
  for (let g = 0; g < packed.length; g += 8) {
    const hi = packed[g];
    for (let k = 1; k < 8 && g + k < packed.length; k++) out.push(packed[g + k] | ((hi >> (k - 1)) & 1 ? 0x80 : 0));
  }
  return Uint8Array.from(out);
}
/** The pieces a transfer is cut into: 1024 bytes while they fit, then the largest power of two that fits. */
export function chunkPlan(length) {
  const out = [];
  let pos = 0;
  while (pos < length) {
    let n = 0x400;
    while (pos + n > length) n >>= 1;
    out.push({ nn: Math.log2(n), offset: pos, size: n });
    pos += n;
  }
  return out;
}
export const chunkMessage = (nn, bytes, dev = DEV) => dt1([0x50, 0, 1, nn], pack7(bytes), dev);

// ------------------------------------------------------------------ the unit's structures (little-endian)
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const put32 = (b, o, v) => { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255; };

/** A tone header (36 bytes): name (16, NUL padded by the unit's import), category, type (2 = sample), loop. */
export function decodeHeader(b) {
  let name = '';
  for (let i = 0; i < NAME_LEN && b[i]; i++) name += String.fromCharCode(b[i]);
  return { name: name.replace(/\s+$/, ''), category: b[16], type: b[17], loop: b[18], raw: Uint8Array.from(b.subarray ? b.subarray(0, HEADER_SIZE) : b.slice(0, HEADER_SIZE)) };
}
export function encodeHeader({ name = '', category = 0, type = 2, loop = 0, raw = null }) {
  const b = raw ? Uint8Array.from(raw) : new Uint8Array(HEADER_SIZE);
  const s = cleanName(name);
  for (let i = 0; i < NAME_LEN; i++) b[i] = i < s.length ? s.charCodeAt(i) : 0;
  b[16] = category; b[17] = type; b[18] = loop ? 1 : 0;
  return b;
}

/** A sample record (64 bytes): addresses, size of one channel in bytes, start / end / end max in frames, rate, channels,
 *  gain (0-36 = -18 ... +18 dB), the unit's 96-bit ID and an import counter. */
export function decodeRecord(b) {
  return {
    address: u32(b, 0), addressR: u32(b, 4), size: u32(b, 8), start: u32(b, 12), end: u32(b, 16), endMax: u32(b, 20), rate: u32(b, 24),
    channels: b[28], gain: b[29] - 18, id: Uint8Array.from(b.slice(32, 44)), counter: u32(b, 44), raw: Uint8Array.from(b.slice(0, RECORD_SIZE)),
  };
}
export function encodeRecord(r) {
  const b = r.raw ? Uint8Array.from(r.raw) : new Uint8Array(RECORD_SIZE);
  put32(b, 0, r.address); put32(b, 4, r.addressR ?? (r.channels === 2 ? r.address + r.size : r.address)); put32(b, 8, r.size);
  put32(b, 12, r.start); put32(b, 16, r.end); put32(b, 20, r.endMax); put32(b, 24, r.rate);
  b[28] = r.channels; b[29] = Math.max(0, Math.min(36, (r.gain ?? 0) + 18));
  if (r.id) b.set(r.id.subarray(0, 12), 32);
  if (r.counter !== undefined) put32(b, 44, r.counter);
  return b;
}
/** The unit's ID as command 14 answers it (24 nibbles: three 32-bit words, high first) in the record's order. */
export function idFromNibbles(nib) {
  const out = new Uint8Array(12);
  for (let w = 0; w < 3; w++) {
    let v = 0;
    for (let k = 0; k < 8; k++) v = v * 16 + (nib[w * 8 + k] & 15);
    put32(out, w * 4, v);
  }
  return out;
}

export const frames = (r) => (r.size ? r.size / 2 : 0);
export const seconds = (r) => (r.rate ? frames(r) / r.rate : 0);
export const audioBytes = (r) => r.size * (r.channels === 2 ? 2 : 1);
export const blocksOf = (bytes) => Math.ceil(bytes / BLOCK);
export const toneLabel = (t) => String(t + 1).padStart(4, '0');

/**
 * Every user slot: [{tone, header, record, used, deleted}] from the 400 headers and records (Uint8Arrays of 36 / 64
 * bytes). used: a sample as the unit counts it (header Type 2, commands 21-23) with audio; deleted: a slot the unit
 * counts as free that still has a deleted sample's name or record (the unit's delete keeps them).
 */
export function userSlots(headers, records) {
  return headers.map((h, i) => {
    const header = decodeHeader(h);
    const record = decodeRecord(records[i]);
    const used = header.type === 2 && record.size > 0;
    return { tone: USER_FIRST + i, header, record, used, deleted: !used && header.type !== 2 && !!(header.name || record.size || record.endMax) };
  });
}

/** What the unit answers to 21 / 22 / 23 for these slots: free bytes, the largest free run, the end of the used area,
 *  the free slots and the first free slot (where its own import puts the next sample). Checked on the unit 2026-12-14. */
export function unitCounts(slots) {
  const m = memoryMap(slots);
  const free = slots.filter((s) => s.header.type !== 2);
  return { free: m.free, largest: m.gaps.reduce((a, g) => Math.max(a, g.end - g.start), 0), top: m.used.reduce((a, u) => Math.max(a, u.end), MEM_START), freeSlots: free.length, nextSlot: free.length ? free[0].tone : null };
}

/**
 * A deleted sample's record as it was: the unit's delete (24) clears Address and Size but keeps Address R and End Max
 * (size = (end max + 1) x 2 for every sample on the unit; stereo: Address R = Address + Size). Null if nothing is left.
 */
export function recoverRecord(record) {
  const size = record.size || (record.endMax ? (record.endMax + 1) * 2 : 0);
  if (!size) return null;
  const address = record.address || (record.channels === 2 ? record.addressR - size : record.addressR);
  return { ...record, size, address, addressR: record.channels === 2 ? address + size : address };
}
const rangeOf = (r) => ({ start: r.address, end: r.address + blocksOf(audioBytes(r)) * BLOCK });
const overlap = (a, b) => a.start < b.end && b.start < a.end;

/**
 * Which deleted samples can come back: [{tone, slot, record, header, problem}] for `tones` (all deleted ones when
 * omitted). Not when its audio lies outside the sample memory, a sample now uses that memory, or a later deleted sample
 * (higher import number) or another one restored with it overlaps it.
 */
export function planRestore(slots, tones = null) {
  const used = memoryMap(slots).used;
  const deleted = slots.filter((s) => s.deleted).map((s) => ({ s, r: recoverRecord(s.record) }));
  const want = tones ? deleted.filter((d) => tones.includes(d.s.tone)) : deleted;
  const taken = [];
  return want.map(({ s, r }) => {
    const row = { tone: s.tone, slot: s, record: r, header: null, problem: null };
    const range = r && rangeOf(r);
    if (!r || r.address < MEM_START || r.address % BLOCK || range.end > MEM_END) row.problem = 'nothing left to restore';
    else if (used.some((u) => overlap(u, range))) row.problem = 'its memory holds another sample now';
    else if (deleted.some((d) => d.s !== s && d.r && d.r.counter > r.counter && overlap(rangeOf(d.r), range))) row.problem = 'a later sample overwrote its audio';
    else if (taken.some((t) => overlap(t, range))) row.problem = 'overlaps another sample restored with it';
    else {
      taken.push(range);
      row.header = { name: s.header.name || `Sample ${toneLabel(s.tone)}`, category: guessCategory(s.header.name), type: 2, loop: s.header.loop, raw: s.header.raw };
    }
    return row;
  });
}

/**
 * The sample memory as the status bar and the Samples page show it (queue row 67): the unit's own count (21-23; the
 * same count from the slots when the unit was not asked) and the deleted samples' share apart: `deleted` entries,
 * `restorable` of them holding `held` bytes of the free memory (whole blocks); `clear` = free memory no deleted sample
 * holds (where an import goes first). `same`: the unit's count equals the one from the slots.
 */
export function memorySummary(slots, unit = null) {
  const c = unitCounts(slots);
  const u = unit ?? c;
  const rest = planRestore(slots).filter((r) => !r.problem);
  const held = rest.reduce((a, r) => { const x = rangeOf(r.record); return a + x.end - x.start; }, 0);
  const total = MEM_END - MEM_START;
  return {
    total, used: total - u.free, free: u.free, largest: u.largest, top: u.top,
    slots: USER_COUNT, samples: USER_COUNT - u.freeSlots, freeSlots: u.freeSlots, nextSlot: u.nextSlot,
    deleted: slots.filter((s) => s.deleted).length, restorable: rest.length, held, clear: Math.max(0, u.free - held),
    fromUnit: !!unit, same: !unit || (unit.free === c.free && unit.largest === c.largest && unit.freeSlots === c.freeSlots && unit.nextSlot === c.nextSlot),
  };
}
/**
 * The unit's UTILITY SAMPLE:Optimize (Reference manual p. 44): what it does with deleted samples. null: not checked yet
 * (queue row 67: `tools/roland/tr8s/live.mjs optimizecheck`); 'kept': their entries and audio stay (restorable unless
 * a moved sample takes their memory); 'removed': it clears them. The Samples page's advice follows it.
 */
export const OPTIMIZE = { deleted: 'kept' }; // checked on the unit 2026-12-15 (row 67): entries and audio kept; it moved a live sample into unused free memory and left the old copy
/** The Samples page's advice on Optimize: [short text, details] when the free memory is in more than one run. */
export function optimizeAdvice(m, model = TR8S) {
  if (!m || m.largest >= m.free) return null;
  const del = !m.deleted ? ''
    : OPTIMIZE.deleted === 'removed' ? ` It removes deleted samples: restore the ones you want first (${m.deleted} now).`
      : OPTIMIZE.deleted === 'kept' ? ' Deleted samples stay restorable unless a moved sample takes their memory.'
        : ` Whether it keeps deleted samples is not checked yet: restore the ones you want first (${m.deleted} now).`;
  return [`Free memory is split: the largest run is ${mib1(m.largest)} of ${mib1(m.free)} MiB.`,
    `${model.texts.optimize}${del}`];
}

/**
 * Before the editor writes sample memory of a unit of a model nobody has checked (the TR-6S): its own count (21-23) must
 * equal the count from the editor's memory layout. Returns why not, or null.
 */
export function layoutProblem(slots, unit, model = TR8S) {
  if (model.checked || (unit && memorySummary(slots, unit).same)) return null;
  return `Nothing sent: the ${model.name} does not count its sample memory as the editor does. Use its SD card import.`;
}

/** The sample memory last read from the unit (the connect task, the status bar's ↻, every read of the Samples page). */
export const memoryState = TR8S.memory;
export function noteMemory(slots, unit = null, state = memoryState) {
  Object.assign(state, { slots, unit, summary: slots ? memorySummary(slots, unit) : null, at: Date.now() });
  return state.summary;
}
const mib1 = (n) => (n / 1048576).toFixed(1);
/** The status bar's gauges for a memorySummary: [{label, value, title, warn}] (short labels, the rest in the title). */
export function memoryGauges(m, model = TR8S) {
  if (!m) return [];
  const differs = m.same ? '' : ' The editor\'s count from the sample list differs: read again.';
  const out = [
    { key: 'samples', label: 'Samples', value: `${m.samples}/${m.slots}`, warn: !m.same,
      title: `${m.samples} user samples as the ${model.name} counts them; ${m.freeSlots} free slots${m.nextSlot != null ? `, its own import goes into ${toneLabel(m.nextSlot)} next` : ''}.${differs}` },
    { key: 'free', label: 'Free', value: `${mib1(m.free)} MiB`,
      title: `Free sample memory as the ${model.name} counts it: ${mib1(m.free)} of ${mib1(m.total)} MiB (${mib1(m.used)} MiB used). Largest free run ${mib1(m.largest)} MiB: a sample needs one run; UTILITY SAMPLE:Optimize joins them.` },
  ];
  if (m.deleted) {
    out.push({ key: 'deleted', label: 'Deleted', value: String(m.deleted),
      title: `${m.deleted} deleted sample${m.deleted > 1 ? 's keep their names' : ' keeps its name'} and audio in free memory: ${m.restorable} can be restored (Samples page, Show: deleted), ${mib1(m.held)} MiB and ${m.restorable} slot${m.restorable === 1 ? '' : 's'}. New samples go into the other ${mib1(m.clear)} MiB first.` });
  }
  return out;
}

/**
 * What changed in the user slots between two reads (before and after the unit's SAMPLE:Optimize, or any other step):
 * `samples` (each sample of `before`, found again by its import number, size, rate, channels and name: `after` null
 * when gone; `moved` when its slot or address changed), `added` (samples not in `before`), `deleted` (each deleted
 * entry of `before`: 'kept', 'cleared' (slot empty), 'used' (a sample there now) or 'changed'), `other` (other slots
 * whose header or record changed) and `same` (nothing changed).
 */
export function compareSlots(before, after) {
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const key = (s) => `${s.record.counter}:${s.record.size}:${s.record.rate}:${s.record.channels}:${s.header.name}`;
  const at = (tone) => after.find((s) => s.tone === tone);
  const free = new Set(after.filter((s) => s.used));
  const samples = before.filter((s) => s.used).map((s) => {
    const same = at(s.tone);
    const a = same && free.has(same) && key(same) === key(s) ? same : [...free].find((x) => key(x) === key(s)) ?? null;
    if (a) free.delete(a);
    return { before: s, after: a, moved: !!a && (a.tone !== s.tone || a.record.address !== s.record.address), settings: !!a && !(eq(a.header.raw, s.header.raw) && eq(a.record.raw.subarray(8), s.record.raw.subarray(8))) };
  });
  const added = [...free];
  const empty = (s) => s.header.raw.every((b) => !b) && s.record.raw.every((b) => !b);
  const deleted = before.filter((s) => s.deleted).map((s) => {
    const a = at(s.tone);
    const state = eq(a.header.raw, s.header.raw) && eq(a.record.raw, s.record.raw) ? 'kept' : empty(a) ? 'cleared' : a.used ? 'used' : 'changed';
    return { before: s, after: a, state };
  });
  const seen = new Set([...samples.map((x) => x.before.tone), ...deleted.map((x) => x.before.tone), ...added.map((s) => s.tone)]);
  const other = before.filter((s) => !seen.has(s.tone)).map((s) => ({ before: s, after: at(s.tone) }))
    .filter((x) => !(eq(x.after.header.raw, x.before.header.raw) && eq(x.after.record.raw, x.before.record.raw)));
  const same = samples.every((x) => x.after && !x.moved && !x.settings) && !added.length && deleted.every((x) => x.state === 'kept') && !other.length;
  return { samples, added, deleted, other, same };
}

/** True for bytes that read as erased flash (all FF): what a block holds after the unit erased it. */
export const looksErased = (bytes) => bytes.length > 0 && bytes.every((b) => b === 0xff);

/**
 * Before a restore: the first 1 KiB of each row's audio (planRestore rows without a problem) read from the unit; a row
 * whose audio reads as erased flash gets the problem 'its audio is erased' (whatever erased it: the unit's own Optimize
 * or import may). Returns the rows.
 */
export async function checkRestoreAudio(io, rows, { dev = DEV } = {}) {
  for (const r of rows.filter((x) => !x.problem)) {
    const n = Math.min(1024, audioBytes(r.record));
    const b = await readBlock(io, CMD.readMemory, [...n7(r.record.address), ...n7(n)], n, { dev, timeout: 5000 });
    if (looksErased(b)) r.problem = 'its audio is erased';
  }
  return rows;
}

/** The sample memory: the samples' block ranges, the holes between them and the free end. */
export function memoryMap(slots) {
  const used = slots.filter((s) => s.used).map((s) => ({ tone: s.tone, start: s.record.address, end: s.record.address + blocksOf(audioBytes(s.record)) * BLOCK, bytes: audioBytes(s.record) }))
    .sort((a, b) => a.start - b.start);
  const gaps = [];
  let pos = MEM_START;
  for (const u of used) {
    if (u.start > pos) gaps.push({ start: pos, end: u.start });
    pos = Math.max(pos, u.end);
  }
  if (pos < MEM_END) gaps.push({ start: pos, end: MEM_END });
  const total = MEM_END - MEM_START;
  const free = gaps.reduce((a, g) => a + g.end - g.start, 0);
  const audio = used.reduce((a, u) => a + u.bytes, 0);
  const taken = used.reduce((a, u) => a + u.end - u.start, 0);
  const tail = gaps.length && gaps[gaps.length - 1].end === MEM_END ? gaps[gaps.length - 1].end - gaps[gaps.length - 1].start : 0;
  return { used, gaps, total, free, audio, taken, rounding: taken - audio, tail, holes: free - tail, count: used.length };
}

/** First fit: the lowest block-aligned address with `bytes` free, taken out of `gaps` (changed in place); or null. */
export function allocate(gaps, bytes) {
  const need = blocksOf(bytes) * BLOCK;
  for (const g of gaps) {
    const start = Math.ceil((g.start - MEM_START) / BLOCK) * BLOCK + MEM_START;
    if (g.end - start >= need) {
      g.start = start + need;
      return start;
    }
  }
  return null;
}

// ------------------------------------------------------------------ names and categories
/** A name the unit can show: its characters (space ... }), at most 16. Accents dropped, others become '_'. */
export function cleanName(s) {
  const t = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  let out = '';
  for (const ch of t) {
    const c = ch.charCodeAt(0);
    out += c >= NAME_CHARS[0] && c <= NAME_CHARS[1] ? ch : ch === '~' ? '-' : '_';
  }
  return out.slice(0, NAME_LEN);
}
/** The sample name for a file: its base name, cleaned, made unique against `taken` (a Set, updated). */
export function uniqueName(fileName, taken) {
  const base = cleanName(String(fileName).replace(/\.[^.]*$/, '').replace(/[_]+/g, ' ').trim()).trim() || 'Sample';
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    const suffix = ` ${n}`;
    name = base.slice(0, NAME_LEN - suffix.length).trimEnd() + suffix;
  }
  taken.add(name.toLowerCase());
  return name;
}
const GUESS = [
  [/\b(kick|kik|bd|bassdrum|bass drum)\b|kick/i, 1], [/\b(snare|sd|snr)\b|snare/i, 2], [/\btom|\b(lt|mt|ht)\b/i, 3], [/\b(rim|rimshot|rs|stick)\b|rimshot/i, 4],
  [/\b(clap|hc|handclap)\b|clap/i, 5], [/\b(hat|hh|ch|oh|hihat)\b|hihat|hi-hat/i, 6], [/\b(crash|ride|cymbal|cym|cc|rc|china|splash)\b/i, 7],
  [/\b(perc|conga|bongo|shaker|tamb|cowbell|clave|block|agogo|cabasa|maraca|guiro|triangle|timbale)/i, 8], [/\b(fx|hit|sfx|riser|noise|impact|sweep)\b/i, 13],
  [/\b(vox|voice|vocal|choir)\b/i, 14], [/\b(bass|808|sub)\b/i, 17], [/\b(chord|stab)\b/i, 19], [/\b(synth|lead|pad|pluck|arp)\b/i, 15],
];
/** The category a file name suggests (the unit's fixed ones), or 0 (IMPORT). */
export function guessCategory(fileName) {
  const s = String(fileName).replace(/\.[^.]*$/, '').replace(/[_\-.]+/g, ' ');
  for (const [re, c] of GUESS) if (re.test(s)) return c;
  return 0;
}

// ------------------------------------------------------------------ conversion
function lowpass(taps, fc) { // windowed sinc (Blackman), fc in cycles per sample
  const h = new Float64Array(taps);
  const m = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - m;
    const s = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = s * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}
/** Decimate by an integer factor with a lowpass first (96 -> 48 kHz: factor 2). */
export function decimate(x, factor) {
  if (factor === 1) return Float32Array.from(x);
  const h = lowpass(63, 0.45 / factor);
  const m = (h.length - 1) / 2;
  const out = new Float32Array(Math.floor(x.length / factor));
  for (let o = 0; o < out.length; o++) {
    const c = o * factor;
    let s = 0;
    for (let k = 0; k < h.length; k++) { const i = c + k - m; if (i >= 0 && i < x.length) s += h[k] * x[i]; }
    out[o] = s;
  }
  return out;
}
function resample(x, from, to) { // linear, for the rare rates no integer factor reaches
  const n = Math.max(1, Math.round((x.length * to) / from));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i * from) / to;
    const a = Math.floor(p);
    const f = p - a;
    out[i] = (x[a] ?? 0) * (1 - f) + (x[a + 1] ?? x[a] ?? 0) * f;
  }
  return out;
}
export const TRIM_DB = -60;
/**
 * What a decoded file becomes on the unit: {rate, channels: [Float32Array], frames, trimmed, steps}.
 * opts: halfRate (96 / 88.2 kHz -> 48 / 44.1 kHz), trim (silence at both ends, below -60 dBFS), mono (L+R mixed),
 * normalize (peak to -0.1 dBFS). Rates above 96 kHz come down to 48 / 44.1 kHz; others are kept as the unit keeps them.
 */
export function convert(decoded, { halfRate = true, trim = true, mono = false, normalize = false } = {}) {
  let ch = decoded.channels.slice(0, 2).map((c) => Float32Array.from(c));
  let rate = decoded.sampleRate;
  const steps = [];
  if (decoded.channels.length > 2) steps.push(`${decoded.channels.length} channels: the first two kept`);
  if (mono && ch.length === 2) { const m = new Float32Array(ch[0].length); for (let i = 0; i < m.length; i++) m[i] = (ch[0][i] + ch[1][i]) / 2; ch = [m]; steps.push('mono'); }
  let factor = 1;
  if (rate > 96000) factor = rate % 48000 === 0 ? rate / 48000 : rate % 44100 === 0 ? rate / 44100 : 0;
  else if (halfRate && (rate === 96000 || rate === 88200)) factor = 2;
  if (factor > 1) { ch = ch.map((c) => decimate(c, factor)); steps.push(`${rate / 1000} -> ${rate / factor / 1000} kHz`); rate /= factor; }
  else if (factor === 0) { ch = ch.map((c) => resample(c, rate, 48000)); steps.push(`${rate / 1000} -> 48 kHz`); rate = 48000; }
  let trimmed = 0;
  if (trim) {
    const th = 10 ** (TRIM_DB / 20);
    const loud = (i) => ch.some((c) => Math.abs(c[i]) > th);
    const n = ch[0].length;
    let a = 0;
    while (a < n && !loud(a)) a++;
    let b = n - 1;
    while (b > a && !loud(b)) b--;
    const fade = Math.round(rate * 0.005); // 5 ms kept after the last sound, faded out
    b = Math.min(n - 1, b + fade);
    if (a >= n) { a = 0; b = Math.min(n - 1, Math.round(rate * 0.01)); }
    trimmed = n - (b - a + 1);
    if (trimmed > 0) {
      const cutEnd = b < n - 1;
      ch = ch.map((c) => c.slice(a, b + 1));
      if (cutEnd) for (const c of ch) for (let i = 0; i < Math.min(fade, c.length); i++) c[c.length - 1 - i] *= i / fade;
      steps.push('trimmed');
    }
  }
  if (normalize) {
    let peak = 0;
    for (const c of ch) for (const v of c) peak = Math.max(peak, Math.abs(v));
    if (peak > 0) { const g = 0.9886 / peak; for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= g; steps.push('normalized'); }
  }
  return { rate, channels: ch, frames: ch[0].length, trimmed, steps };
}
/** The unit's audio bytes: 16-bit little-endian, the left channel's samples then the right's (scaled by 32768 as the
 *  WAV reader and pcmToChannels read them, so a 16-bit sample read back and sent again is the same, bit for bit). */
export function pcmBytes(conv) {
  const n = conv.frames;
  const out = new Uint8Array(n * 2 * conv.channels.length);
  let o = 0;
  for (const c of conv.channels) {
    for (let i = 0; i < n; i++) {
      const v = Math.max(-32768, Math.min(32767, Math.round(c[i] * 32768)));
      out[o++] = v & 255; out[o++] = (v >> 8) & 255;
    }
  }
  return out;
}
/** Planar float channels from the unit's audio bytes. */
export function pcmToChannels(bytes, channels) {
  const per = Math.floor(bytes.length / 2 / channels);
  return Array.from({ length: channels }, (_, c) => {
    const x = new Float32Array(per);
    for (let i = 0; i < per; i++) { const o = (c * per + i) * 2; x[i] = ((bytes[o] | (bytes[o + 1] << 8)) << 16 >> 16) / 32768; }
    return x;
  });
}

// ------------------------------------------------------------------ the import plan
/**
 * files: [{name, decoded: {sampleRate, channels, frames}, category?, convert?: {...}}]; slots: userSlots(); opts: the
 * conversions. Each row: {file, name, category, conv, bytes, blocks, tone, address, problem}. Rows without a problem
 * have a free slot and memory (first fit in the order given). Empty slots and memory no deleted sample holds go first,
 * so deleted samples stay restorable as long as there is room.
 */
export function planImport(files, slots, opts = {}) {
  const map = memoryMap(slots);
  let gaps = map.gaps.map((g) => ({ ...g }));
  const held = planRestore(slots).filter((r) => !r.problem).map((r) => rangeOf(r.record));
  const cut = (list, s, e) => list.flatMap((g) => (e <= g.start || s >= g.end ? [g] : [g.start < s ? { start: g.start, end: s } : null, e < g.end ? { start: e, end: g.end } : null].filter(Boolean)));
  const place = (bytes) => {
    let a = allocate(held.reduce((l, h) => cut(l, h.start, h.end), gaps.map((g) => ({ ...g }))), bytes);
    if (a === null) a = allocate(gaps.map((g) => ({ ...g })), bytes);
    if (a !== null) gaps = cut(gaps, a, a + blocksOf(bytes) * BLOCK);
    return a;
  };
  const freeTones = [...slots.filter((s) => !s.used && !s.deleted), ...slots.filter((s) => s.deleted)].map((s) => s.tone);
  const taken = new Set(slots.filter((s) => s.used).map((s) => s.header.name.toLowerCase()));
  const rows = [];
  for (const f of files) {
    const conv = f.conv || convert(f.decoded, { ...opts, ...(f.convert || {}) });
    const bytes = conv.frames * 2 * conv.channels.length;
    const row = { file: f.name, name: f.unitName ? cleanName(f.unitName) : uniqueName(f.name, taken), category: f.category ?? (opts.guess === false ? 0 : guessCategory(f.name)), conv, bytes, blocks: blocksOf(bytes), tone: null, address: null, problem: null };
    if (f.settings) row.settings = fitSettings(f.settings, f.decoded?.frames ?? conv.frames, conv.frames);
    if (f.unitName) taken.add(row.name.toLowerCase());
    if (!conv.frames) row.problem = 'no audio';
    else if (bytes > MAX_BYTES) row.problem = `too long for the unit (${(conv.frames / conv.rate).toFixed(1)} s; about 180 s of mono 44.1 kHz at most)`;
    else if (!freeTones.length) row.problem = 'no free sample slot (400 in use)';
    else {
      const a = place(bytes);
      if (a === null) row.problem = `not enough memory (${(row.blocks * BLOCK / 1048576).toFixed(2)} MiB needed)`;
      else { row.address = a; row.tone = freeTones.shift(); }
    }
    rows.push(row);
  }
  const ok = rows.filter((r) => !r.problem);
  return { rows, map, bytes: ok.reduce((a, r) => a + r.blocks * BLOCK, 0), count: ok.length, freeSlots: freeTones.length };
}

/**
 * A sample's own settings (loop, gain, start / end in frames: e.g. kept with a TR-8S sample in the Head Library) for
 * the audio as it is sent: start / end scaled when a conversion changed the length, kept inside it.
 */
export function fitSettings(s, fromFrames, frames) {
  const k = fromFrames ? frames / fromFrames : 1;
  const last = Math.max(0, frames - 1);
  let start = Math.min(last, Math.max(0, Math.round((s.start ?? 0) * k)));
  let end = s.end == null ? last : Math.min(last, Math.max(0, Math.round(s.end * k)));
  if (end <= start) { start = 0; end = last; }
  return { loop: s.loop ? 1 : 0, gain: Math.max(-18, Math.min(18, Math.round(s.gain ?? 0))), start, end };
}

/** The record and header a planned row writes (id: the unit's 12-byte ID; counter: the import number). */
export function rowRecords(row, id, counter) {
  const n = row.conv.frames;
  const s = row.settings ?? { loop: 0, gain: 0, start: 0, end: n - 1 };
  const record = encodeRecord({ address: row.address, size: n * 2, start: s.start, end: s.end, endMax: n - 1, rate: row.conv.rate, channels: row.conv.channels.length, gain: s.gain, id, counter });
  const header = encodeHeader({ name: row.name, category: row.category, type: 2, loop: s.loop });
  return { record, header };
}

// ------------------------------------------------------------------ the SD card (the unit's own import)
// The fallback when USB is not at hand: the files go into ROLAND/TR-8S/SAMPLE/<folder>/ on the card (one level, at
// most 256 files a folder: Reference manual p. 41), the unit's UTILITY SAMPLE:Import FOLDER takes them (each sample
// named after its file), and the editor then finds them (new import numbers, name and length) and applies the planned
// names, categories, settings and kit over USB.
export const cardPath = (model = TR8S) => ['ROLAND', model.name, 'SAMPLE'];
export const CARD_FOLDER = cardPath();
export const CARD_MAX_FILES = 256;
/** A file name for the card: the sample name with the characters a FAT card refuses as '_', unique in the folder. */
export function cardFileName(name, taken) {
  const base = cleanName(name).replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '').trim() || 'Sample';
  let out = base;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base.slice(0, NAME_LEN - String(n).length - 1)}_${n}`;
  taken.add(out.toLowerCase());
  return out;
}
/** A card folder name: letters, digits, space, _ and -, at most 16 (the unit's screen). */
export const cardFolderName = (s) => String(s ?? '').replace(/[^A-Za-z0-9 _-]/g, '_').trim().slice(0, 16) || 'IMPORT';

/**
 * The card files of an import plan (rows without a problem, at most 256) and what to apply after the unit's import:
 * { folder, files: [{ path, file, bytes }], plan: { folder, counter, known, made, rows: [...], kit, mode } }. counter:
 * the largest import number on the unit now; known: [tone, import number] of each sample on the unit now (a sample
 * not among them afterwards is new; the import numbers look like the unit's running time, so they may restart).
 */
export function cardImport(plan, slots, { folder = 'IMPORT', kit = -1, mode = 'category', model = TR8S } = {}) {
  const dir = cardFolderName(folder);
  const taken = new Set();
  // with the unit's samples unknown (slots null: not connected) only the files the unit cannot take at all are left out
  const rows = plan.rows.filter((r) => r.conv?.frames && (slots ? !r.problem : !/too long|no audio/.test(r.problem || ''))).slice(0, CARD_MAX_FILES);
  const files = [];
  const out = [];
  for (const r of rows) {
    const file = cardFileName(r.name, taken);
    const n = r.conv.frames;
    const pcm = pcmBytes(r.conv);
    const bytes = wavBytes({ channels: r.conv.channels.length, rate: r.conv.rate }, pcm);
    files.push({ path: [...cardPath(model), dir, `${file}.wav`].join('/'), file: `${file}.wav`, bytes });
    const s = r.settings ?? { loop: 0, gain: 0, start: 0, end: n - 1 };
    out.push({ file, name: r.name, category: r.category, frames: n, rate: r.conv.rate, channels: r.conv.channels.length, ...s });
  }
  const counter = slots ? slots.reduce((m, s) => Math.max(m, s.used ? s.record.counter : 0), 0) : null;
  const known = slots ? slots.filter((s) => s.used).map((s) => [s.tone, s.record.counter]) : null;
  return { folder: dir, files, plan: { folder: dir, counter, known, made: new Date().toISOString(), rows: out, kit, mode } };
}

/**
 * The samples the unit's import made for a card plan: each planned row matched to a slot imported since (not among
 * plan.known; older plans: import number above plan.counter) with the same length, rate and channels, by the file's
 * name first (counter null: the plan was made without the unit, so by name and length only). Returns
 * { matches: [{ row, slot }], missing: [row] }.
 */
export function matchCardImport(plan, slots) {
  const known = plan.counter != null || Array.isArray(plan.known);
  const before = Array.isArray(plan.known) ? new Map(plan.known) : null;
  const isNew = (s) => (before ? before.get(s.tone) !== s.record.counter : s.record.counter > plan.counter);
  const fresh = slots.filter((s) => s.used && (!known || isNew(s)));
  const free = new Set(fresh);
  // the length as the unit counts it (a frame or two of slack: the unit's own import is not checked yet)
  const same = (r, s) => Math.abs(frames(s.record) - r.frames) <= Math.max(2, r.frames * 0.002) && s.record.rate === r.rate && (s.record.channels === 2 ? 2 : 1) === r.channels;
  const norm = (x) => String(x).trim().toLowerCase();
  const matches = [];
  const missing = [];
  const pass = (rows, test) => rows.filter((r) => {
    const s = [...free].find((x) => same(r, x) && test(r, x));
    if (!s) return true;
    free.delete(s);
    matches.push({ row: r, slot: s });
    return false;
  });
  let left = pass(plan.rows, (r, s) => norm(s.header.name) === norm(r.file).slice(0, NAME_LEN));
  if (known) {
    left = pass(left, (r, s) => norm(r.file).startsWith(norm(s.header.name)) || norm(s.header.name).startsWith(norm(r.file).slice(0, 8)));
    left = pass(left, () => true);
  }
  missing.push(...left);
  matches.sort((a, b) => plan.rows.indexOf(a.row) - plan.rows.indexOf(b.row));
  return { matches, missing };
}

/** Give matched samples the planned name, category, loop, gain, start / end, and save them (60, 70, 03). */
export async function applyCardImport(io, matches, { dev = DEV } = {}) {
  for (const { row, slot } of matches) {
    const last = frames(slot.record) - 1;
    const header = encodeHeader({ ...slot.header, name: row.name, category: row.category, type: slot.header.type || 2, loop: row.loop });
    const record = encodeRecord({ ...slot.record, gain: row.gain, start: Math.min(row.start, last), end: Math.min(row.end, last) });
    await writeRecord(io, slot.tone, record, { dev });
    await writeHeader(io, slot.tone, header, { dev });
    await saveTones(io, [slot.tone], { dev });
  }
}

// ------------------------------------------------------------------ transfers
// io: send(bytes), on(fn(raw)) -> off (every incoming SysEx), waitFor(match, ms) -> raw or null, progress?(done,
// total, text), signal? (an AbortSignal). makeIo() adds waitFor to {send, on}; startTransfer's io gets `on` from
// the transport (ioForJob). model: the unit it serves (roland-tr-models.js; the TR-8S when not given).
const STOPPED = () => Object.assign(new Error('Stopped.'), { cancelled: true });
const hex = (cmd) => cmd.toString(16).toUpperCase().padStart(2, '0');

export function makeIo(base) {
  return {
    ...base,
    waitFor: base.waitFor || ((match, ms) => new Promise((resolve) => {
      let off = null;
      const t = setTimeout(() => { off?.(); resolve(null); }, ms);
      off = base.on((raw) => { if (match(raw)) { clearTimeout(t); off(); resolve(raw); } });
    })),
  };
}
/** A startTransfer job's io (generic/dumpjob.js) with the incoming SysEx of the device's transport. */
export const ioForJob = (g, io, model = TR8S) => ({ ...io, model, on: (fn) => g.transport.on('sysex', fn) });

/** A read command: the bytes (status 00 and `expect` bytes), else an error. */
export function readBlock(io, cmd, args, expect, { timeout = 3000, dev = DEV, onBytes = null } = {}) {
  return new Promise((resolve, reject) => {
    const out = new Uint8Array(expect);
    let got = 0;
    let status = null;
    let timer = null;
    let off = null;
    const onAbort = () => finish(STOPPED());
    const finish = (err) => {
      clearTimeout(timer); off?.(); io.signal?.removeEventListener?.('abort', onAbort);
      if (err) reject(err); else resolve(out);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error(status === null
        ? `the ${modelOf(io).name} did not answer command ${hex(cmd)} (check that input and output are ${modelOf(io).name} CTRL)`
        : `the ${modelOf(io).name} sent ${got} of ${expect} bytes (command ${hex(cmd)})`)), timeout);
    };
    off = io.on((raw) => {
      if (isStatus(raw, cmd)) {
        status = parse(raw).data[0];
        if (status) finish(new Error(`the ${modelOf(io).name} refused command ${hex(cmd)} (status ${status})`)); else if (!expect) finish(); else arm();
      } else if (isChunk(raw) && status === 0) {
        const p = parse(raw);
        const bytes = unpack7(p.data).subarray(0, 1 << p.addr[3]);
        out.set(bytes.subarray(0, Math.max(0, expect - got)), got);
        got += bytes.length;
        onBytes?.(Math.min(got, expect), expect);
        if (got >= expect) finish(); else arm();
      }
    });
    io.signal?.addEventListener?.('abort', onAbort, { once: true });
    arm();
    io.send(command(cmd, args, dev));
  });
}

/** A write command: the status, then the data in chunks, each answered with the unit's progress. */
export async function writeBlock(io, cmd, args, bytes, { timeout = 5000, dev = DEV, onBytes = null } = {}) {
  const sw = io.waitFor((raw) => isStatus(raw, cmd), timeout);
  io.send(command(cmd, args, dev));
  const s = await sw;
  if (io.signal?.aborted) throw STOPPED();
  if (!s) throw new Error(`the ${modelOf(io).name} did not answer command ${hex(cmd)} (check that input and output are ${modelOf(io).name} CTRL)`);
  const st = parse(s).data[0];
  if (st) throw new Error(`the ${modelOf(io).name} refused command ${hex(cmd)} (status ${st}${cmd === CMD.writeMemory ? ': the sample memory takes whole 128 KiB blocks' : ''})`);
  let last = 0;
  for (const c of chunkPlan(bytes.length)) {
    const pw = io.waitFor(isProgress, timeout);
    io.send(chunkMessage(c.nn, bytes.subarray(c.offset, c.offset + c.size), dev));
    const r = await pw;
    if (io.signal?.aborted) throw STOPPED();
    if (!r) throw new Error(`no answer from the ${modelOf(io).name} after ${c.offset + c.size} of ${bytes.length} bytes (command ${hex(cmd)})`);
    last = parse(r).data[0];
    onBytes?.(c.offset + c.size, bytes.length);
    if (last > 100) throw new Error(`the ${modelOf(io).name} refused the data of command ${hex(cmd)} (code ${last})`);
    if (last === 100) break;
  }
  if (last !== 100) throw new Error(`the ${modelOf(io).name} did not confirm the data of command ${hex(cmd)} (last progress ${last})`);
  return true;
}

const split = (bytes, size) => Array.from({ length: bytes.length / size }, (_, i) => bytes.subarray(i * size, (i + 1) * size));

/** The 400 user slots read from the unit (two block reads, about 1 s). */
export async function readUserSlots(io, opts = {}) {
  const h = await readBlock(io, CMD.readHeaders, [...n7(USER_FIRST), ...n7(USER_COUNT)], USER_COUNT * HEADER_SIZE, opts);
  const r = await readBlock(io, CMD.readRecords, [...n7(USER_FIRST), ...n7(USER_COUNT)], USER_COUNT * RECORD_SIZE, opts);
  return userSlots(split(h, HEADER_SIZE), split(r, RECORD_SIZE));
}
/** The unit's 12-byte ID (command 14), in the record's byte order. */
export async function readUnitId(io, { timeout = 3000, dev = DEV } = {}) {
  const w = io.waitFor((raw) => isStatus(raw, CMD.unitId), timeout);
  io.send(command(CMD.unitId, [0], dev));
  const r = await w;
  if (!r) throw new Error(`the ${modelOf(io).name} did not answer the ID request (command 14)`);
  return idFromNibbles(parse(r).data);
}
/** A command answered by its data on its own address (21 22 23 24): the data, else an error. */
async function ask(io, cmd, args, { timeout = 1000, dev = DEV } = {}) {
  const w = io.waitFor((raw) => isStatus(raw, cmd), timeout);
  io.send(command(cmd, args, dev));
  const r = await w;
  if (!r) throw new Error(`the ${modelOf(io).name} did not answer command ${hex(cmd)}`);
  return parse(r).data;
}
const num7 = (d, at, n) => d.slice(at, at + n).reduce((v, b) => v * 128 + b, 0);
/** The unit's own count (21, 22, 23): {free, largest, top, freeSlots, nextSlot} as unitCounts() gives them. */
export async function readUnitCounts(io, opts = {}) {
  const m = await ask(io, CMD.memoryInfo, [0], opts);
  const f = await ask(io, CMD.freeSlots, [0], opts);
  const n = await ask(io, CMD.nextSlot, [0], opts);
  return { free: num7(m, 0, 4), largest: num7(m, 4, 4), top: num7(m, 8, 4), freeSlots: num7(f, 0, 2), nextSlot: f.length && num7(f, 0, 2) ? num7(n, 0, 2) : null };
}
/** A sample's audio as the unit holds it (16-bit, left then right). */
export const readAudio = (io, record, opts = {}) => readBlock(io, CMD.readMemory, [...n7(record.address), ...n7(audioBytes(record))], audioBytes(record), { timeout: 5000, ...opts });

/**
 * Save user samples' headers and records (command 03 with the tone: no answer). 60 / 70 change the unit's working
 * copy only: checked on the unit with a power cycle (2026-12-14), a sample saved with 03 was kept, one without was
 * gone. Each save is followed by a read of the tone header, so the next command waits for it.
 */
export async function saveTones(io, tones, { dev = DEV } = {}) {
  for (const t of tones) {
    io.send(command(CMD.saveSample, n7(t, 2), dev));
    await readBlock(io, CMD.readHeaders, [...n7(t), ...n7(1)], HEADER_SIZE, { dev, timeout: 10000 });
  }
}

/** Write one tone's header / record (the unit uses them at once; saveTones keeps them). */
export const writeHeader = (io, tone, header, opts) => writeBlock(io, CMD.writeHeaders, [...n7(tone), ...n7(1)], header, opts);
export const writeRecord = (io, tone, record, opts) => writeBlock(io, CMD.writeRecords, [...n7(tone), ...n7(1)], record, opts);
/** Write audio into whole blocks from `address` (padded with zeros). */
export function writeAudio(io, address, bytes, opts) {
  const padded = new Uint8Array(blocksOf(bytes.length) * BLOCK);
  padded.set(bytes);
  return writeBlock(io, CMD.writeMemory, [...n7(address), ...n7(padded.length)], padded, opts);
}

/**
 * Import planned rows: for each, the audio (72), the record (70), the header (60). The ID and the import counters come
 * from the unit's samples (or command 14 when it has none). Returns [{row, ok, error}]; stops at the first error.
 */
export async function importRows(io, plan, slots, { dev = DEV } = {}) {
  const rows = plan.rows.filter((r) => !r.problem);
  const withId = slots.find((s) => s.used);
  const id = withId ? withId.record.id : await readUnitId(io, { dev });
  let counter = slots.reduce((m, s) => Math.max(m, s.used ? s.record.counter : 0), 0);
  const total = rows.reduce((a, r) => a + r.blocks * BLOCK, 0);
  let done = 0;
  const out = [];
  for (const row of rows) {
    const { record, header } = rowRecords(row, id, ++counter);
    io.progress?.(done, total, `${toneLabel(row.tone)} ${row.name}`);
    await writeAudio(io, row.address, pcmBytes(row.conv), { dev, onBytes: (n) => io.progress?.(done + n, total, `${toneLabel(row.tone)} ${row.name}`) });
    await writeRecord(io, row.tone, record, { dev });
    await writeHeader(io, row.tone, header, { dev });
    await saveTones(io, [row.tone], { dev });
    done += row.blocks * BLOCK;
    out.push({ row, record: decodeRecord(record), header: decodeHeader(header) });
  }
  io.progress?.(total, total, 'done');
  return out;
}

/**
 * Delete user samples with the unit's own delete (24 with the tone: 00 done, 01 not a user sample), then save them
 * (03). The name, the audio and most of the record stay until overwritten: planRestore / restoreTones bring them back.
 */
export async function deleteTones(io, tones, { dev = DEV } = {}) {
  for (const t of tones) {
    const st = (await ask(io, CMD.deleteSample, n7(t, 2), { dev, timeout: 3000 }))[0];
    if (st) throw new Error(`the ${modelOf(io).name} refused to delete sample ${toneLabel(t)} (status ${st})`);
  }
  await saveTones(io, tones, { dev });
}

/** Bring deleted samples back (planRestore rows without a problem): record and header written (70, 60) and saved. */
export async function restoreTones(io, rows, { dev = DEV } = {}) {
  const ok = rows.filter((r) => !r.problem);
  for (const r of ok) {
    await writeRecord(io, r.tone, encodeRecord(r.record), { dev });
    await writeHeader(io, r.tone, encodeHeader(r.header), { dev });
  }
  await saveTones(io, ok.map((r) => r.tone), { dev });
  return ok.length;
}

// ------------------------------------------------------------------ kits: which instruments use a sample, assigning
// The kit as command 51 sends it (1312 bytes): the name first, each instrument's INST TONE as a 16-bit number at 388 +
// 52 x instrument (found in the unit's kits: kit 125 BD 194, LT 486, RC 435, the same as RQ1 10 7C 1i 00).
export const KITS = 128;
export const KIT_SIZE = 0x520;
export const INST_TONE_AT = 388;
export const INST_STRIDE = 52;
export const INSTRUMENTS = SLOTS;
export const kitName = (k) => decodeHeader(k).name;
/** The tones of a kit's instruments (model: the unit's). */
export const kitTones = (k, model = TR8S) => model.instruments.map((_, i) => k[INST_TONE_AT + INST_STRIDE * i] | (k[INST_TONE_AT + INST_STRIDE * i + 1] << 8));
export const kitLabel = (i) => String(i + 1).padStart(3, '0');

/** All 128 kits (one block read, about 2 s): [{index, name, tones: [one an instrument]}]. */
export async function readKits(io, opts = {}) {
  const b = await readBlock(io, CMD.readKits, [...n7(0), ...n7(KITS)], KITS * KIT_SIZE, { timeout: 5000, ...opts });
  return split(b, KIT_SIZE).map((k, index) => ({ index, name: kitName(k), tones: kitTones(k, modelOf(io)) }));
}
/** tone -> [{kit, inst}] for every user sample a kit uses. */
export function usedBy(kits) {
  const m = new Map();
  for (const k of kits || []) k.tones.forEach((t, inst) => { if (t >= USER_FIRST) { if (!m.has(t)) m.set(t, []); m.get(t).push({ kit: k.index, inst }); } });
  return m;
}
/**
 * Which instrument each sample goes on: by its category (BD on BD, TOM on LT / MT / HT, CH/OH on CH then OH ...;
 * the others on the instruments left, in order) or in order (BD, SD, LT ...). At most one an instrument (11; the TR-6S 6).
 */
export function assignPlan(samples, mode = 'category', model = TR8S) {
  const free = new Set(model.instruments.keys());
  const out = [];
  const rest = [];
  for (const s of samples) {
    const inst = mode === 'category' ? (model.prefer[s.category] || []).find((i) => free.has(i)) : undefined;
    if (inst === undefined) rest.push(s); else { free.delete(inst); out.push({ inst, tone: s.tone }); }
  }
  for (const s of rest) { const inst = [...free][0]; if (inst === undefined) break; free.delete(inst); out.push({ inst, tone: s.tone }); }
  return out.sort((a, b) => a.inst - b.inst);
}
/** INST TONE of instrument `inst` (0-10) of kit `kit` (0-127): a DT1 (4 nibbles). */
export const instToneMessage = (kit, inst, tone, dev = DEV) => dt1([0x10, kit, 0x10 + inst, 0], [(tone >> 12) & 15, (tone >> 8) & 15, (tone >> 4) & 15, tone & 15], dev);
/** WRITE kit (02): save kit `kit` (checked: a renamed kit kept over a power cycle). */
export const writeKitMessage = (kit, dev = DEV) => command(CMD.writeKit, n7(kit, 2), dev);

/** Put samples on a kit's instruments and save the kit; resolves with the kit as read back. */
export async function assignTones(io, kit, pairs, { dev = DEV } = {}) {
  for (const p of pairs) io.send(instToneMessage(kit, p.inst, p.tone, dev));
  io.send(writeKitMessage(kit, dev));
  const b = await readBlock(io, CMD.readKits, [...n7(kit), ...n7(1)], KIT_SIZE, { dev, timeout: 10000 });
  const tones = kitTones(b, modelOf(io));
  const wrong = pairs.filter((p) => tones[p.inst] !== p.tone);
  if (wrong.length) throw new Error(`kit ${kitLabel(kit)}: ${wrong.map((p) => modelOf(io).instruments[p.inst]).join(', ')} did not take the sample`);
  return { index: kit, name: kitName(b), tones };
}

// ------------------------------------------------------------------ the unit's WAV export
export function wavBytes(record, audio) {
  const ch = record.channels === 2 ? 2 : 1;
  const per = audio.length / 2 / ch;
  const data = new Uint8Array(per * 2 * ch);
  for (let i = 0; i < per; i++) {
    for (let c = 0; c < ch; c++) {
      const s = (c * per + i) * 2;
      const d = (i * ch + c) * 2;
      data[d] = audio[s]; data[d + 1] = audio[s + 1];
    }
  }
  const out = new Uint8Array(44 + data.length);
  const v = new DataView(out.buffer);
  const tag = (o, s) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + data.length, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, record.rate, true);
  v.setUint32(28, record.rate * 2 * ch, true); v.setUint16(32, 2 * ch, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, data.length, true);
  out.set(data, 44);
  return out;
}

// ------------------------------------------------------------------ simulator (tests, demo)
/**
 * The block commands of a TR-8S: reads and writes of headers, records, sample memory (sparse 128 KiB blocks, erased =
 * FF) and the unit's ID. handle(bytes) -> [replies]. Fixture data have the ID zeroed (never the user's).
 */
export class SampleSim {
  constructor({ headers = null, records = null, id = new Uint8Array(12), dev = DEV } = {}) {
    this.headers = headers || Array.from({ length: 1024 }, () => new Uint8Array(HEADER_SIZE));
    this.records = records || Array.from({ length: 1024 }, () => new Uint8Array(RECORD_SIZE));
    this.kits = Array.from({ length: KITS }, (_, i) => { const k = new Uint8Array(KIT_SIZE); k.set(encodeHeader({ name: `Kit ${i + 1}` }).subarray(0, 16)); return k; });
    this.blocks = new Map();
    this.id = id;
    this.dev = dev;
    this.pending = null; // a write waiting for its data
    this.log = [];
    this.saveAll();
  }

  memRead(addr, n) {
    const out = new Uint8Array(n).fill(0xff);
    for (let i = 0; i < n; i++) { const a = addr + i; const b = this.blocks.get(Math.floor(a / BLOCK)); if (b) out[i] = b[a % BLOCK]; }
    return out;
  }

  memWrite(addr, bytes) {
    for (let i = 0; i < bytes.length; i++) {
      const a = addr + i;
      const k = Math.floor(a / BLOCK);
      if (!this.blocks.has(k)) this.blocks.set(k, new Uint8Array(BLOCK).fill(0xff));
      this.blocks.get(k)[a % BLOCK] = bytes[i];
    }
  }

  reply(cmd, status) { return dt1([0x50, 0, 0, cmd], [status], this.dev); }

  sendData(bytes) {
    return chunkPlan(bytes.length).map((c) => chunkMessage(c.nn, bytes.subarray(c.offset, c.offset + c.size), this.dev));
  }

  handle(bytes) {
    const p = parse(bytes);
    // INST TONE of a kit (10 kk 1i 00, 4 nibbles); WRITE kit is a command below (no answer)
    if (p && p.cmd === 0x12 && p.addr[0] === 0x10 && p.addr[2] >= 0x10 && p.addr[2] <= 0x1a && p.addr[3] === 0 && p.data.length >= 4) {
      const k = this.kits[p.addr[1]];
      const o = INST_TONE_AT + INST_STRIDE * (p.addr[2] - 0x10);
      const t = p.data.slice(0, 4).reduce((v, n) => v * 16 + (n & 15), 0);
      k[o] = t & 255; k[o + 1] = t >> 8;
      return [];
    }
    if (!p || p.cmd !== 0x12 || p.addr[0] !== 0x50 || p.addr[1] !== 0) return [];
    if (p.addr[2] === 1 && this.pending) return this.take(p);
    if (p.addr[2] !== 0) return [];
    const cmd = p.addr[3];
    const num = (k) => p.data.slice(k * 4, k * 4 + 4).reduce((v, b) => v * 128 + b, 0);
    this.log.push(cmd);
    if (cmd === CMD.unitId) {
      const nib = [];
      for (let w = 0; w < 3; w++) { const v = u32(this.id, w * 4); for (let k = 7; k >= 0; k--) nib.push((v >>> (k * 4)) & 15); }
      return [dt1([0x50, 0, 0, cmd], nib, this.dev)];
    }
    if (cmd === CMD.readHeaders || cmd === CMD.readRecords || cmd === CMD.readKits) {
      const [first, count] = [num(0), num(1)];
      const src = cmd === CMD.readHeaders ? this.headers : cmd === CMD.readKits ? this.kits : this.records;
      if (first + count > src.length || !count) return [this.reply(cmd, 1)];
      const all = new Uint8Array(count * src[0].length);
      for (let i = 0; i < count; i++) all.set(src[first + i], i * src[0].length);
      return [this.reply(cmd, 0), ...this.sendData(all)];
    }
    if (cmd === CMD.readMemory) {
      const [a, n] = [num(0), num(1)];
      if (a + n > MEM_END) return [this.reply(cmd, 1)];
      return [this.reply(cmd, 0), ...this.sendData(this.memRead(a, n))];
    }
    if (cmd === CMD.writeHeaders || cmd === CMD.writeRecords) {
      const [first, count] = [num(0), num(1)];
      if (first + count > 1024 || !count) return [this.reply(cmd, 1)];
      this.pending = { cmd, first, size: count * (cmd === CMD.writeHeaders ? HEADER_SIZE : RECORD_SIZE), buf: [] };
      return [this.reply(cmd, 0)];
    }
    if (cmd === CMD.writeMemory) {
      const [a, n] = [num(0), num(1)];
      if (!n) return [this.reply(cmd, 0)];
      if (n % BLOCK || a % BLOCK || a < MEM_START || a + n > MEM_END) return [this.reply(cmd, 1)];
      this.pending = { cmd, first: a, size: n, buf: [] };
      return [this.reply(cmd, 0)];
    }
    if (cmd === CMD.saveSample) {
      const t = p.data[0] * 128 + p.data[1];
      if (t >= USER_FIRST && t < USER_FIRST + USER_COUNT) { this.flash.headers[t] = Uint8Array.from(this.headers[t]); this.flash.records[t] = Uint8Array.from(this.records[t]); }
      return [];
    }
    // the unit's own count and delete, as OS 3.00 answers them (2026-12-14); 20 answers 101 to everything tried
    if (cmd === 0x20) return [this.reply(cmd, 0x65)];
    if (cmd === CMD.memoryInfo || cmd === CMD.freeSlots || cmd === CMD.nextSlot) {
      const c = unitCounts(userSlots(this.headers.slice(USER_FIRST), this.records.slice(USER_FIRST)));
      const data = cmd === CMD.memoryInfo ? [...n7(c.free), ...n7(c.largest), ...n7(c.top)] : n7(cmd === CMD.freeSlots ? c.freeSlots : c.nextSlot ?? 0, 2);
      return [dt1([0x50, 0, 0, cmd], data, this.dev)];
    }
    if (cmd === CMD.deleteSample) {
      const t = p.data.length === 2 ? p.data[0] * 128 + p.data[1] : -1;
      if (t < USER_FIRST || t >= USER_FIRST + USER_COUNT) return [this.reply(cmd, 1)];
      const h = Uint8Array.from(this.headers[t]);
      const r = Uint8Array.from(this.records[t]);
      h[16] = 1; h[17] = 0; r.fill(0, 0, 4); r.fill(0, 8, 12);
      this.headers[t] = h; this.records[t] = r;
      return [this.reply(cmd, 0)];
    }
    if (FORBIDDEN.has(cmd)) throw new Error(`the simulator got system update command ${cmd.toString(16)}`);
    return [];
  }

  /** Every header and record as saved (the state a power cycle comes back to). */
  saveAll() { this.flash = { headers: this.headers.map((x) => Uint8Array.from(x)), records: this.records.map((x) => Uint8Array.from(x)) }; }

  /** Switch off and on: headers and records written since their last save (03) are back as saved; the memory stays. */
  powerCycle() {
    this.headers = this.flash.headers.map((x) => Uint8Array.from(x));
    this.records = this.flash.records.map((x) => Uint8Array.from(x));
    this.pending = null;
  }

  take(p) {
    const w = this.pending;
    for (const b of unpack7(p.data).subarray(0, 1 << p.addr[3])) w.buf.push(b);
    const pct = Math.min(100, Math.floor((w.buf.length * 100) / w.size));
    if (w.buf.length < w.size) return [dt1([0x50, 0, 1, 0x10], [pct], this.dev)];
    const data = Uint8Array.from(w.buf.slice(0, w.size));
    if (w.cmd === CMD.writeMemory) this.memWrite(w.first, data);
    else {
      const dst = w.cmd === CMD.writeHeaders ? this.headers : this.records;
      for (let i = 0; i < data.length / dst[0].length; i++) dst[w.first + i] = data.slice(i * dst[0].length, (i + 1) * dst[0].length);
    }
    this.pending = null;
    return [dt1([0x50, 0, 1, 0x10], [100], this.dev)];
  }
}

/** An io over a SampleSim (tests, the demo): the simulator's replies arrive as incoming SysEx a moment later. */
export function simIo(sim) {
  const listeners = new Set();
  return makeIo({
    model: sim.model,
    send(bytes) {
      const replies = sim.handle(Array.from(bytes));
      queueMicrotask(() => { for (const r of replies) for (const l of [...listeners]) l(Uint8Array.from(r)); });
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  });
}

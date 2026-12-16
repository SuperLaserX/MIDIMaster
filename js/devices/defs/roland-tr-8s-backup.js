// Roland TR-8S: the user samples in the complete dump (row 69, the user: "Complete dump should include all samples").
// The complete dump reads each used sample's audio (command 73, as the Samples page's export does) as optional steps
// at its end; after the dump they become one Branch Library entry of kind 'tr8s-samples': a stored ZIP of
// samples.json (each sample's slot, name, category, loop, gain, start / end, rate, channels and its header and record
// bytes) and one WAV a sample. "Send to the TR-8S" puts them back through the Samples page's import path (planImport,
// importRows): each sample into its own slot when that slot is free (a kit plays a sample by its slot), the samples
// already on the unit skipped. Deleted samples are not part of it. Pure functions (no page): tests/roland-tr8s-row69.

import * as S from './roland-tr-8s-samples.js';
import { readZip, isZip } from '../../core/disk/zip.js';

export const KIND = 'tr8s-samples';
export const MANIFEST = 'samples.json';
export const FORMAT = 'MIDIMaster TR-8S user samples';
const READ_RATE = 100000; // bytes a second of command 73 (about 110 KB/s measured, row 67)

const hexOf = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => Uint8Array.from(String(s || '').match(/../g) ?? [], (x) => parseInt(x, 16));
const mib = (n) => (n / 1048576).toFixed(1);
const safe = (s) => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || 'sample';

// ------------------------------------------------------------------ the ZIP
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** A stored (uncompressed) ZIP of [{name, bytes}] as bytes (UTF-8 names). */
export function zipBytes(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x800, true);
    head.setUint32(14, crc, true); head.setUint32(18, f.bytes.length, true); head.setUint32(22, f.bytes.length, true); head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, f.bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true);
    c.setUint32(16, crc, true); c.setUint32(20, f.bytes.length, true); c.setUint32(24, f.bytes.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + f.bytes.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ------------------------------------------------------------------ the dump: one step a sample
/** The user samples to back up (used slots, as the unit counts them). */
export const usedSlots = (slots) => (slots || []).filter((s) => s.used);
/** The size of the samples' audio. */
export const audioTotal = (slots) => usedSlots(slots).reduce((a, s) => a + S.audioBytes(s.record), 0);
/** The group name of the dump dialog's checkbox: "User samples (24, 3.0 MiB)". */
export const groupLabel = (slots) => `User samples (${usedSlots(slots).length}, ${mib(audioTotal(slots))} MiB)`;

/** The audio bytes of a step's replies (chunks after a status 00), or null when the unit refused or sent too little. */
export function audioOf(messages, size) {
  const out = new Uint8Array(size);
  let got = 0;
  let ok = false;
  for (const raw of messages) {
    if (S.isStatus(raw, S.CMD.readMemory)) { if (S.parse(raw).data[0]) return null; ok = true; continue; }
    if (!ok || !S.isChunk(raw)) continue;
    const p = S.parse(raw);
    const b = S.unpack7(p.data).subarray(0, 1 << p.addr[3]);
    out.set(b.subarray(0, Math.max(0, size - got)), got);
    got += b.length;
  }
  return ok && got >= size ? out : null;
}
const bytesIn = (messages) => {
  let ok = false;
  let got = 0;
  for (const raw of messages) {
    if (S.isStatus(raw, S.CMD.readMemory)) { if (S.parse(raw).data[0]) return -1; ok = true; } else if (ok && S.isChunk(raw)) got += 1 << S.parse(raw).addr[3];
  }
  return got;
};

/**
 * Complete-dump steps (generic/fulldump.js) reading each used sample's audio, optional together (one checkbox with
 * the count and size). step.sample: the slot; the replies become the samples entry (samplesEntry) after the dump.
 */
export function sampleSteps(slots, devOf = () => S.DEV) {
  const used = usedSlots(slots);
  const group = groupLabel(slots);
  return used.map((s) => {
    const size = S.audioBytes(s.record);
    return {
      label: `Sample ${S.toneLabel(s.tone)} ${s.header.name}`, group, optional: true, silentOk: true, sample: s,
      bytes: (ctx) => S.command(S.CMD.readMemory, [...S.n7(s.record.address), ...S.n7(size)], devOf(ctx)),
      accept: (raw) => S.isStatus(raw, S.CMD.readMemory) || S.isChunk(raw),
      expect: (got) => { const n = bytesIn(got); return n < 0 || n >= size; },
      timeout: 5000, quiet: 3000, seconds: Math.max(0.2, size / READ_RATE),
    };
  });
}

/** One sample's file name in the ZIP: "0625 Kick.wav". */
export const wavName = (s, taken = new Set()) => {
  let n = `${S.toneLabel(s.tone)} ${safe(s.header.name)}.wav`;
  for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${S.toneLabel(s.tone)} ${safe(s.header.name)} ${k}.wav`;
  taken.add(n.toLowerCase());
  return n;
};

/**
 * The entry for samples read: [{slot, audio}] -> {name, bytes (the ZIP), notes, count, size}. categories: the names of
 * the 32 USER categories (optional, kept in samples.json for the record).
 */
export function samplesEntry(list, { model = 'TR-8S', when = new Date().toLocaleString(), categories = null } = {}) {
  const taken = new Set();
  const files = [];
  const samples = list.map(({ slot, audio }) => {
    const r = slot.record;
    const h = slot.header;
    const file = wavName(slot, taken);
    files.push({ name: file, bytes: S.wavBytes(r, audio) });
    return {
      tone: slot.tone, number: S.toneLabel(slot.tone), name: h.name, category: h.category, loop: h.loop ? 1 : 0,
      gain: r.gain, start: r.start, end: r.end, endMax: r.endMax, rate: r.rate, channels: r.channels === 2 ? 2 : 1,
      frames: S.frames(r), bytes: audio.length, counter: r.counter, file, header: hexOf(h.raw), record: hexOf(r.raw),
    };
  });
  const manifest = { format: FORMAT, version: 1, model, made: new Date().toISOString(), samples, ...(categories ? { categories } : {}) };
  const bytes = zipBytes([{ name: MANIFEST, bytes: new TextEncoder().encode(JSON.stringify(manifest, null, 1)) }, ...files]);
  const size = list.reduce((a, x) => a + x.audio.length, 0);
  const names = samples.slice(0, 6).map((s) => `${s.number} ${s.name}`).join(', ');
  return {
    name: 'User samples', bytes, count: samples.length, size,
    notes: `${model} complete dump, ${when}: ${samples.length} user sample${samples.length === 1 ? '' : 's'} (${mib(size)} MiB of audio): ${names}${samples.length > 6 ? ', ...' : ''}`,
  };
}

/** A ZIP whose directory names samples.json (a samples backup; read in full when it is sent). */
export function looksLikeBackup(bytes) {
  if (!bytes || !isZip(bytes)) return false;
  const tail = bytes.subarray(Math.max(0, bytes.length - 0x20000));
  const want = new TextEncoder().encode(MANIFEST);
  outer: for (let i = 0; i + want.length <= tail.length; i++) {
    for (let k = 0; k < want.length; k++) if (tail[i + k] !== want[k]) continue outer;
    return true;
  }
  return false;
}

const zipSource = (bytes, name = 'samples.zip') => ({ size: bytes.length, name, read: async (o, n) => bytes.subarray(o, o + n) });
async function readManifest(bytes) {
  const z = await readZip(zipSource(bytes));
  const e = z.entries.find((x) => x.name === MANIFEST);
  if (!e) throw new Error('This ZIP has no samples.json: not a TR-8S samples backup.');
  const m = JSON.parse(new TextDecoder().decode(await z.read(e)));
  // the Samples page's ZIP export (a list: number 625-1024, category as text, loop true / false) goes back the same way
  if (Array.isArray(m) && m.every((x) => x && x.file && x.number)) {
    return { format: FORMAT, version: 0, samples: m.map((x) => ({ tone: x.number - 1, number: S.toneLabel(x.number - 1), name: x.name, category: Math.max(0, S.CATEGORIES.indexOf(x.category)), loop: x.loop ? 1 : 0, gain: x.gain ?? 0, start: x.start ?? 0, end: x.end, rate: x.rate, channels: x.channels === 2 ? 2 : 1, file: x.file })) };
  }
  if (m.format !== FORMAT || !Array.isArray(m.samples)) throw new Error('samples.json is not a TR-8S samples backup.');
  return m;
}

/** The entry's samples with their audio as the unit holds it (16-bit, left then right): [{...sample, audio}]. */
export async function readEntry(bytes) {
  const z = await readZip(zipSource(bytes));
  const m = await readManifest(bytes);
  const out = [];
  for (const s of m.samples) {
    const e = z.entries.find((x) => x.name === s.file);
    if (!e) throw new Error(`${s.file} is missing from the backup.`);
    const audio = unitAudio(await z.read(e), s.channels);
    out.push({ ...s, frames: s.frames ?? audio.length / 2 / (s.channels === 2 ? 2 : 1), audio });
  }
  return out;
}

/** A WAV (16-bit PCM, as wavBytes writes it) back to the unit's layout: each channel in turn. */
export function unitAudio(wav, channels) {
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let o = 12;
  let data = null;
  while (o + 8 <= wav.length) {
    const id = String.fromCharCode(wav[o], wav[o + 1], wav[o + 2], wav[o + 3]);
    const n = v.getUint32(o + 4, true);
    if (id === 'data') { data = wav.subarray(o + 8, o + 8 + n); break; }
    o += 8 + n + (n & 1);
  }
  if (!data) throw new Error('A WAV of the backup has no data.');
  const ch = channels === 2 ? 2 : 1;
  const per = Math.floor(data.length / 2 / ch);
  const out = new Uint8Array(per * 2 * ch);
  for (let i = 0; i < per; i++) {
    for (let c = 0; c < ch; c++) {
      const s = (i * ch + c) * 2;
      const d = (c * per + i) * 2;
      out[d] = data[s]; out[d + 1] = data[s + 1];
    }
  }
  return out;
}

// ------------------------------------------------------------------ putting them back
const sameAudio = (u, s) => u.record.rate === s.rate && (u.record.channels === 2 ? 2 : 1) === s.channels && S.frames(u.record) === s.frames;
/**
 * The plan to put a backup's samples on the unit (slots: userSlots read now). A sample already there (same slot, name
 * and audio size, or the same import number and size) is skipped; the others go through planImport, each into its own
 * slot when that slot is free (else a free one: moved), with its name, category, loop, gain and start / end.
 * -> {plan (planImport's, rows in list order), skipped: [sample], moved: [{sample, tone}], rows: [{sample, row}]}
 */
export function restorePlan(list, slots) {
  const used = slots.filter((s) => s.used);
  const skipped = [];
  const todo = [];
  for (const s of list) {
    const here = used.find((u) => (u.tone === s.tone && u.header.name === s.name && sameAudio(u, s)) || (s.counter && u.record.counter === s.counter && sameAudio(u, s) && u.header.name === s.name));
    if (here) skipped.push(s); else todo.push(s);
  }
  const files = todo.map((s) => {
    const channels = S.pcmToChannels(s.audio, s.channels);
    return { name: s.file, unitName: s.name, category: s.category, conv: { rate: s.rate, channels, frames: channels[0].length }, decoded: { frames: channels[0].length }, settings: { loop: s.loop, gain: s.gain, start: s.start, end: s.end } };
  });
  const plan = S.planImport(files, slots);
  // each sample into its own slot when that slot is free on the unit (the kits find it there)
  const free = new Set(slots.filter((s) => !s.used).map((s) => s.tone));
  const ok = plan.rows.filter((r) => !r.problem);
  todo.forEach((s, i) => {
    const row = plan.rows[i];
    if (row.problem || row.tone === s.tone || !free.has(s.tone)) return;
    const other = ok.find((r) => r !== row && r.tone === s.tone);
    if (other) other.tone = row.tone;
    row.tone = s.tone;
  });
  const rows = todo.map((s, i) => ({ sample: s, row: plan.rows[i] }));
  const moved = rows.filter((x) => !x.row.problem && x.row.tone !== x.sample.tone).map((x) => ({ sample: x.sample, tone: x.row.tone }));
  return { plan, skipped, moved, rows };
}

/** Put the planned samples on the unit (the Samples page's import: audio, record, header, saved). */
export const restore = (io, rp, slots, opts = {}) => S.importRows(io, rp.plan, slots, opts);

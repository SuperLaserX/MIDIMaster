// The Zip disks of the Roland SP-808 and SP-808EX as image files (no DOM): pads with their samples as WAV, pad banks, effect
// patches, and changes written into a copy of the image. Nothing here touches a drive. docs/devices/roland-sp-808.md, "The disk".
//
// A disk is a FAT volume with 32 KB clusters, after a partition table or alone. SONGLIST.VS2 has the sample rate. The directory
// SONG0000.VS2 holds everything: SAMPLE__ (64 banks of 16 pads, 32 bytes each), PADBANK_ (64 names, 16 bytes each), WAVELIST (2048
// takes, 8 bytes each), TAKEnnnn (sound in R-DAC, 32760 bytes of each 32 KB block), EFFECT__ (100 patches of 256 bytes) and, on
// disks of the SP-808EX, EFFECT1_ (patches D01-D50 first).
// The places of the fields in a pad and in the wave list were first read in SP-808 Disk Studio (vs2.py; its MIT License stands in
// roland-rdac.js) and then checked with the unit's own system. The code is our own.
import { BlobSource, u16le } from '../../core/disk/source.js';
import { openVolume } from '../../core/disk/image.js';
import { resample } from '../../core/sample/edit.js';
import { writeWav } from '../../core/wav.js';
import { decodeFrames, encodeFrames, FRAME, FRAME_SAMPLES } from './roland-rdac.js';

export const BANKS = 64, PADS = 16, TAKES = 2048;
const BLOCK = 32768, USED = 32760, PAD = 32, BANK = 16, PAGE = 65536, NONE = 0xffff;
const u16 = (b, at) => (b[at] << 8) | b[at + 1], u32 = (b, at) => (u16(b, at) * 65536) + u16(b, at + 2);
const w16 = (b, at, v) => { b[at] = v >> 8; b[at + 1] = v; }, w32 = (b, at, v) => { w16(b, at, Math.floor(v / 65536)); w16(b, at + 2, v % 65536); };

/** An image that takes changes without touching the file: changed pages stay in memory. */
export class Changed {
  constructor(blob, name) { this.blob = blob; this.src = new BlobSource(blob, name); this.size = blob.size; this.name = name; this.pages = new Map(); }
  async read(offset, length) {
    const out = await this.src.read(offset, length), end = offset + out.length;
    for (let p = Math.floor(offset / PAGE); p * PAGE < end; p++) {
      const page = this.pages.get(p); if (!page) continue;
      const from = Math.max(offset, p * PAGE), to = Math.min(end, p * PAGE + page.length); out.set(page.subarray(from - p * PAGE, to - p * PAGE), from - offset);
    }
    return out;
  }
  async write(offset, bytes) {
    if (offset < 0 || offset + bytes.length > this.size) throw new Error('The disk image is too short.');
    for (let p = Math.floor(offset / PAGE); p * PAGE < offset + bytes.length; p++) {
      if (!this.pages.has(p)) this.pages.set(p, Uint8Array.from(await this.src.read(p * PAGE, PAGE)));
      const from = Math.max(offset, p * PAGE), to = Math.min(offset + bytes.length, (p + 1) * PAGE); this.pages.get(p).set(bytes.subarray(from - offset, to - offset), from - p * PAGE);
    }
  }
  /** The image with its changes, the unchanged parts still on the disk of the computer. */
  toBlob() {
    const parts = []; let at = 0;
    for (const p of [...this.pages.keys()].sort((a, b) => a - b)) { const start = p * PAGE, page = this.pages.get(p); if (start > at) parts.push(this.blob.slice(at, start)); parts.push(page); at = start + page.length; }
    if (at < this.size) parts.push(this.blob.slice(at));
    return new Blob(parts, { type: 'application/octet-stream' });
  }
}

const FILES = { samples: ['SAMPLE__.VS2', BANKS * PADS * PAD], banks: ['PADBANK_.VS2', BANKS * BANK], waves: ['WAVELIST.VS2', 2 + 8 * TAKES], effects: ['EFFECT__.VS2', 25600], effects1: ['EFFECT1_.VS2', 25600] };
/** Opens an image: a Blob or File. Throws a text for the user when it is no such disk. */
export async function openDisk(blob, name = blob.name ?? 'disk') {
  const image = new Changed(blob, name); let vol;
  try { vol = await openVolume(image); } catch { vol = null; }
  const root = vol?.kind === 'FAT' ? await vol.list() : [], find = (l, n) => l.find((e) => e.shortName === n);
  const songs = root.filter((e) => e.isDir && /^SONG\d{4}\.VS2$/.test(e.shortName)), head = find(root, 'SONGLIST.VS2');
  if (!head || !songs.length) throw new Error('This is not an image of an SP-808 disk.');
  if (vol.clusterSize !== BLOCK) throw new Error('The disk has another cluster size than the disks of the SP-808.');
  const d = new Disk(image, vol, name), all = await vol.fileSource(head).read(0, 0x142);
  for (const dir of songs) {
    const list = await vol.list(dir), entry = {}, data = {};
    for (const [key, [file, size]] of Object.entries(FILES)) { const e = find(list, file); if (e && e.size >= size) { entry[key] = e; data[key] = await vol.fileSource(e).read(0, size); } }
    if (!data.samples || !data.waves || !data.banks) continue;
    const n = Number(dir.shortName.slice(4, 8)), code = all[2 + 20 * n + 18];
    const set = { n, dir, entry, data, rate: code === 2 ? 32000 : 44100, takes: new Map(list.filter((e) => /^TAKE\d{4}\.VS2$/.test(e.shortName)).map((e) => [Number(e.shortName.slice(4, 8)), e])) };
    d.oldPlaces(set); d.sets.push(set);
  }
  if (!d.sets.length) throw new Error('The disk has no complete set of pad banks.');
  return d;
}

class Disk {
  constructor(image, vol, name) { this.image = image; this.vol = vol; this.name = name; this.sets = []; this.cache = new Map(); }
  get changed() { return this.image.pages.size > 0; }
  get ex() { return this.sets.some((s) => s.data.effects1); }
  toBlob() { return this.image.toBlob(); }

  // ---------------------------------------------------------------- the file system
  /** Writes into a file that is there. Bytes that are the same are not written. */
  async put(entry, at, bytes) {
    for (const e of this.vol.extents(entry.cluster, entry.size)) {
      const from = Math.max(at, e.fileOffset), to = Math.min(at + bytes.length, e.fileOffset + e.length); if (to <= from) continue;
      const part = bytes.subarray(from - at, to - at), pos = e.sourceOffset + from - e.fileOffset, now = await this.image.read(pos, part.length);
      if (part.some((b, i) => b !== now[i])) await this.image.write(pos, part);
    }
  }
  entryOf(c) { const f = this.vol.fat; if (this.vol.bits === 16) return u16le(f, 2 * c); const o = c + (c >> 1), v = u16le(f, o); return c & 1 ? v >> 4 : v & 0xfff; }
  setEntry(c, v) { const f = this.vol.fat; if (this.vol.bits === 16) { f[2 * c] = v; f[2 * c + 1] = v >> 8; return; } const o = c + (c >> 1), w = u16le(f, o), n = c & 1 ? (w & 0x000f) | (v << 4) : (w & 0xf000) | v; f[o] = n; f[o + 1] = n >> 8; }
  free() { const out = []; for (let c = 2; c < this.vol.clusterCount + 2; c++) if (!this.entryOf(c)) out.push(c); return out; }
  /** Seconds of new mono sound that still fit. */
  space(set) { return (this.free().length * (USED / FRAME) * FRAME_SAMPLES) / set.rate; }

  // ---------------------------------------------------------------- pads and banks
  /** Pads of an older disk have places as cluster and byte (bit 7 of byte 1Bh off). In memory they get units, as in the unit. */
  oldPlaces(set) {
    const b = set.data.samples, w = set.data.waves;
    for (let at = 0; at < b.length; at += PAD) {
      const wave = u16(b, at + 12), e = set.takes.get(wave); if (b[at + 27] & 0x80 || wave === NONE || !e) continue;
      const chain = this.vol.chain(e.cluster), unit = w[2 + 8 * wave] & 0x80 ? FRAME : 2 * FRAME;
      for (const o of [0, 4, 8, 16, 20]) { const k = chain.indexOf(u16(b, at + o)); w32(b, at + o, k < 0 ? 0xffffffff : k * Math.floor(USED / unit) + Math.floor(u16(b, at + o + 2) / unit)); }
      b[at + 27] |= 0x80;
    }
  }
  pad(set, i) {
    const b = set.data.samples.subarray(PAD * i, PAD * (i + 1)), wave = u16(b, 12), f = b[14];
    return { i, bank: Math.floor(i / PADS), no: i % PADS, wave: wave === NONE ? null : wave, start: u32(b, 0), end: u32(b, 4), loop: u32(b, 8), loopMode: f & 3, play: (f >> 2) & 3, mute: (f >> 4) & 7, mono: f > 127, level: b[15], note: b[25], beats: b[26] };
  }
  pads(set) { return Array.from({ length: BANKS * PADS }, (_, i) => this.pad(set, i)).filter((p) => p.wave !== null && set.takes.has(p.wave) && p.end > p.start); }
  /** The tempo that the unit shows for a pad, or null: outside 20 to 500, or without a number of notes. */
  tempo(set, p) {
    const from = p.loopMode === 2 && p.play !== 2 ? p.loop : p.start, bpm = (p.beats * 4 * 0.5 ** p.note * set.rate * 60) / (FRAME_SAMPLES * (p.end - from));
    return p.beats && p.note < 5 && bpm >= 20 && bpm <= 500 ? bpm : null;
  }
  /** The unit refuses changes in a protected bank, so this does too. */
  unlocked(set, k) { if (this.bank(set, k).protect) throw new Error(`Bank ${k + 1} is protected.`); }
  /** Changes settings of a pad: { level, play, loopMode, mute, note, beats }. */
  async setPad(set, i, more) {
    this.unlocked(set, Math.floor(i / PADS));
    const b = set.data.samples, at = PAD * i, p = { ...this.pad(set, i), ...more };
    b[at + 14] = (p.loopMode & 3) | ((p.play & 3) << 2) | ((p.mute & 7) << 4) | (b[at + 14] & 0x80); b[at + 15] = Math.max(0, Math.min(100, p.level)); b[at + 25] = p.note; b[at + 26] = Math.max(0, Math.min(255, p.beats));
    if (more.loop !== undefined) w32(b, at + 8, more.loop);
    await this.put(set.entry.samples, at, b.subarray(at, at + PAD));
  }
  bankName(set, k) { return Array.from(set.data.banks.subarray(BANK * k, BANK * k + 10), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd(); }
  /** What a bank keeps besides its name: the pads (0-15) of the D BEAM and the foot switch, and the protection. */
  bank(set, k) { const b = set.data.banks.subarray(BANK * k, BANK * (k + 1)); return { upper: b[10], lower: b[11], foot: b[12], protect: b[13] !== 0 }; }
  async setBank(set, k, more) {
    if (more.protect === undefined) this.unlocked(set, k);
    const b = set.data.banks, at = BANK * k, p = { ...this.bank(set, k), ...more };
    b[at + 10] = p.upper; b[at + 11] = p.lower; b[at + 12] = p.foot; b[at + 13] = p.protect ? 1 : 0; await this.put(set.entry.banks, at, b.subarray(at, at + BANK));
  }
  async setBankName(set, k, text) {
    if (text === this.bankName(set, k)) return; this.unlocked(set, k); const b = set.data.banks, at = BANK * k;
    for (let i = 0; i < 10; i++) { const c = text.charCodeAt(i); b[at + i] = c >= 32 && c < 127 ? c : 32; }
    await this.put(set.entry.banks, at, b.subarray(at, at + BANK));
  }

  // ---------------------------------------------------------------- sound
  /** A take as Int16Array per channel. The last one read stays in memory: several pads often share a take. */
  async take(set, wave) {
    const key = `${set.n}/${wave}`; if (this.cache.has(key)) return this.cache.get(key);
    const e = set.takes.get(wave), at = 2 + 8 * wave, w = set.data.waves, stereo = !(w[at] & 0x80), unit = stereo ? 2 * FRAME : FRAME, chain = this.vol.chain(e.cluster);
    const raw = new Uint8Array(chain.length * USED); let n = 0;
    for (const [i, c] of chain.entries()) { const size = i === chain.length - 1 ? Math.min(USED, u16(w, at + 6)) : USED; raw.set(await this.image.read(this.vol.clusterOffset(c), size), n); n += size; }
    const units = Math.floor(n / unit), out = Array.from({ length: stereo ? 2 : 1 }, () => new Int16Array(units * FRAME_SAMPLES));
    out.forEach((x, c) => decodeFrames(raw, c * FRAME, units, unit, x, 0));
    this.cache.clear(); this.cache.set(key, out); return out;
  }
  /** The sound a pad plays: { channels, rate, loop }. */
  async sound(set, p) {
    const from = p.start * FRAME_SAMPLES, to = p.end * FRAME_SAMPLES, channels = (await this.take(set, p.wave)).map((x) => x.subarray(from, to)), n = channels[0].length;
    const loop = n && p.loopMode ? { start: p.loopMode === 2 && p.loop > p.start && p.loop < p.end ? (p.loop - p.start) * FRAME_SAMPLES : 0, end: n - 1 } : null;
    return { channels, rate: set.rate, loop };
  }
  async wav(set, p) { const s = await this.sound(set, p); return new Uint8Array(writeWav(s.channels, s.rate, s.loop)); }
  /** B01-P05 Name.wav: the place of the pad is in the name, so the file finds its way back. */
  wavName(set, p) { const n = this.bankName(set, p.bank).replace(/[^A-Za-z0-9 _+-]/g, '').trim(); return `B${String(p.bank + 1).padStart(2, '0')}-P${String(p.no + 1).padStart(2, '0')}${n ? ` ${n}` : ''}.wav`; }

  /**
   * Puts a sound on a pad: { channels: Float32Array[] (-1..1), rate, loop }. The sound of the pad as it is: nothing changes
   * (false). Another loop alone: only the loop changes. Another sound: a new take; the old one stays for other pads.
   */
  async putSound(set, i, sound, say = () => true) {
    const now = this.pad(set, i), there = now.wave !== null && set.takes.has(now.wave) && now.end > now.start ? await this.sound(set, now) : null;
    let ch = sound.channels.slice(0, 2); if (sound.rate !== set.rate) ch = await resample(ch, sound.rate, set.rate, say); if (!ch) return null;
    const scale = set.rate / sound.rate, pcm = ch.map((x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))), n = pcm[0].length; if (!n) throw new Error('There is no sound in the file.');
    const loopUnits = sound.loop ? Math.round((sound.loop.start * scale) / FRAME_SAMPLES) : null;
    const loopOf = (start) => (loopUnits === null ? { loopMode: 0 } : { loopMode: loopUnits ? 2 : 1, loop: start + loopUnits });
    if (there && there.channels.length === pcm.length && there.channels.every((x, c) => x.length === n && x.every((v, k) => v === pcm[c][k]))) {
      const was = there.loop ? there.loop.start / FRAME_SAMPLES : null; if (was === loopUnits) return false;
      await this.setPad(set, i, loopOf(now.start)); return true;
    }
    this.unlocked(set, now.bank);
    // the take: units of 16 samples a channel, 32760 bytes in each cluster
    const units = Math.ceil(n / FRAME_SAMPLES), stereo = pcm.length === 2, unit = stereo ? 2 * FRAME : FRAME, raw = new Uint8Array(units * unit);
    pcm.forEach((x, c) => { const full = new Int16Array(units * FRAME_SAMPLES); full.set(x); encodeFrames(full, raw, c * FRAME, unit); });
    const need = Math.ceil(raw.length / USED), clusters = this.free().slice(0, need), w = set.data.waves;
    if (clusters.length < need) throw new Error('The disk has no space for this sound.');
    let wave = 0; while (wave < TAKES && (u16(w, 2 + 8 * wave + 2) !== NONE || set.takes.has(wave))) wave++;
    if (wave === TAKES) throw new Error('The disk has no free take.');
    const place = await this.freeEntry(set.dir); if (place === null) throw new Error('The directory of the disk is full.');
    for (let k = 0; k < need; k++) { const block = new Uint8Array(BLOCK); block.set(raw.subarray(k * USED, (k + 1) * USED)); await this.image.write(this.vol.clusterOffset(clusters[k]), block); }
    const last = this.vol.bits === 16 ? 0xffff : 0xfff; clusters.forEach((c, k) => this.setEntry(c, clusters[k + 1] ?? last));
    for (let at = this.vol.fatOffset; at < this.vol.rootOffset; at += this.vol.fatBytes) { const old = await this.image.read(at, this.vol.fat.length); if (old.some((b, k) => b !== this.vol.fat[k])) await this.image.write(at, this.vol.fat); }
    const name = `TAKE${String(wave).padStart(4, '0')}`, e = new Uint8Array(32), model = await this.image.read(place.like ?? place.at, 32);
    for (const [k, c] of [...`${name}VS2 `].entries()) e[k] = c.charCodeAt(0);
    if (place.like) e.set(model.subarray(22, 26), 22); // the date of the entry before it
    e[26] = clusters[0]; e[27] = clusters[0] >> 8; const size = need * BLOCK; e[28] = size; e[29] = size >> 8; e[30] = size >> 16; e[31] = size >>> 24;
    await this.image.write(place.at, e); set.takes.set(wave, { name: `${name}.VS2`, shortName: `${name}.VS2`, isDir: false, size, cluster: clusters[0] });
    const at = 2 + 8 * wave; w16(w, at, stereo ? 0 : 0x8000); w16(w, at + 2, clusters[0]); w16(w, at + 4, clusters[need - 1]); w16(w, at + 6, raw.length - (need - 1) * USED); w16(w, 0, u16(w, 0) + 1);
    await this.put(set.entry.waves, 0, w.subarray(0, 2)); await this.put(set.entry.waves, at, w.subarray(at, at + 8));
    // the pad: its settings stay, its places are those of the new take
    const b = set.data.samples, r = PAD * i; if (now.wave === null) b.set([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 100, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 60, 2, 4, 0x80, 0, 0, 0, 0], r);
    w32(b, r, 0); w32(b, r + 4, units); w32(b, r + 8, 0); w16(b, r + 12, wave); w32(b, r + 16, 0); w32(b, r + 20, units); b[r + 14] = (b[r + 14] & 0x7c) | (stereo ? 0 : 0x80);
    await this.setPad(set, i, loopOf(0)); return true;
  }
  /** The first free entry of a directory, and the entry of a take before it: { at, like }. */
  async freeEntry(dir) {
    let like = null;
    for (const c of this.vol.chain(dir.cluster)) {
      const at = this.vol.clusterOffset(c), raw = await this.image.read(at, BLOCK);
      for (let p = 0; p + 32 <= raw.length; p += 32) { if (raw[p] === 0 || raw[p] === 0xe5) return { at: at + p, like }; if (raw[p] === 0x54 && raw[p + 1] === 0x41) like = at + p; }
    }
    return null;
  }

  // ---------------------------------------------------------------- effect patches
  /** Patch n: 0 the master effect, 1-99, 100-149 (D01-D50 of the SP-808EX). */
  patch(set, n) { const b = n < 100 ? set.data.effects : set.data.effects1, k = n % 100; return b ? Uint8Array.from(b.subarray(256 * k, 256 * (k + 1))) : null; }
  async putPatch(set, n, bytes) { const key = n < 100 ? 'effects' : 'effects1', at = 256 * (n % 100); if (!set.data[key]) throw new Error('The disk has no such patch.'); set.data[key].set(bytes, at); await this.put(set.entry[key], at, bytes); }
}

/** The two effect files alone, with the same patch() and putPatch(). */
export class EffectFile {
  constructor(bytes, name) { if (bytes.length !== 25600) throw new Error('An effect file has 25600 bytes.'); this.bytes = Uint8Array.from(bytes); this.name = name; this.second = /^EFFECT1_/i.test(name); this.changed = false; }
  patch(_set, n) { return Uint8Array.from(this.bytes.subarray(256 * n, 256 * (n + 1))); }
  async putPatch(_set, n, bytes) { if (bytes.every((b, i) => b === this.bytes[256 * n + i])) return; this.bytes.set(bytes, 256 * n); this.changed = true; }
}

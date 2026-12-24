// The sounds of a MidiDisk sound disk as WAV files, and a sound disk from WAV files (E-mu SP-12; the SP-1200's ROM
// loads the same file). No DOM. The disk image itself stays as it is: this is an addition.
//
// A WAV file holds one sound as the unit's memory holds it: every sample of the sound's place in the memory, its 12
// bits in the upper bits of 16, at the unit's rate, with the unit's loop as `smpl` data. What a WAV file cannot hold is
// in one small text file beside them (sounds.json): the disk's four settings blocks as they are, the samples of the
// sound memory that belong to no sound, and what follows the file. With it the same WAV files give the same disk
// again, byte for byte. Other WAV files become new sounds, laid out as the unit lays out a sound that it samples.
//
// The settings of a sound, from the SP-12's own program (OS 2.6) and seen at work in the emulator (the unit sampling,
// SET-UP 19 "Truncate", SET-UP 17 and 18; tools/emu/mididisk/check_wav.mjs). File offsets; the unit's memory address
// is the offset + 6BEFh:
//   01h + 4n   start and length of sound n's place in its memory part, in samples (n = 0-31; 24-31 are User 1-8)
//   89h, 8Bh   samples used in the second and the first memory part       8Dh  the sound sampled last (0: none)
//   8Eh        "Default Decay" (0-31)
//   8Fh + 10n  byte 0: bit 7 = decay (else tune), bits 6-3 = mix level (inverted), bits 2-0 = output channel - 1
//              byte 1: bits 7-3 = the tune or decay value (16 = middle), bits 2-0 = memory bank (7 first part, 6 second)
//              bytes 2-3: where it starts to play; 4-5: NOT (samples it plays); 6-7: where the loop starts (0: none);
//              8-9: NOT (samples of the loop; 2 with no loop). The loop is the end of what plays.
//   1CFh + 10n the 5 samples that were at the play start (low 4 bits, high 8 bits): the unit keeps 5 samples of
//              silence there in the memory, and puts these back when the start moves. The unit's program works out
//              10n in 8 bits, so for sounds 26-31 (User 3-8) they are at 1CFh + 10n - 256 (firstAt() below)
//   30Fh       the top of the saving unit's memory (FFFFh with the Turbo memory); from here on the unit's loads take nothing
// A sound that the unit samples has 5 samples of silence first and plays all but its last 10 samples.
//
// The rate: the unit's program takes 2604 samples for 0.1 s ("Length: 2.5 secs" is 65100 samples), so 26040 a second.

import { wavOf, exactValues, readSound, toValues, openFiles, checkOf as sum, toB64 as b64, fromB64 as unb64 } from '../../core/sample/keep.js';
import { BLOCK, SOUNDS, describeDisk, soundBlocks, soundName } from './emu-mididisk.js';

export const RATE = 26040;
export const SIDECAR = 'sounds.json';
export const FORMAT = 'mididisk-sounds';
export const HEAD = 4 * BLOCK;
const TABLE = 0x01, LAST = 0x8d, DECAY = 0x8e, ENTRY = 0x8f, FIRST = 0x1cf, TOP = 0x30f;
const SIZE = (bank) => 0x81 + 2 * (bank - 2);
/** Where the unit keeps the 5 samples of sound n's play start: it works out 10n in 8 bits (User 3-8 are below User 1). */
const firstAt = (n) => FIRST + ((10 * n) & 0xff);
const MID = 0x800, LEAD = 5, TAIL = 10, NO_LOOP = 2, USER = 24;
/** The most samples of one memory part: the unit takes a new sound only while the part's use stays below 10000h (8000h without the Turbo memory). */
export const ROOM = { turbo: 0xfffe, standard: 0x7ffe };

const w16 = (b, at) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8);
const put16 = (b, at, v) => { b[at] = v & 0xff; b[at + 1] = (v >> 8) & 0xff; };
const not16 = (v) => ~v & 0xffff;
// samples of a memory part as the disk packs them: two samples in three bytes (the upper 8 bits of each, then both lower halves)
const getS = (b, k) => { const at = 3 * (k >> 1); return (b[at + (k & 1)] << 4) | (k & 1 ? b[at + 2] >> 4 : b[at + 2] & 15); };
const setS = (b, k, v) => { const at = 3 * (k >> 1); b[at + (k & 1)] = v >> 4; b[at + 2] = k & 1 ? (b[at + 2] & 0x0f) | ((v & 15) << 4) : (b[at + 2] & 0xf0) | (v & 15); };

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Seconds of the unit's memory, as text: "1.25". */
export const seconds = (samples) => (Math.round((samples * 100) / RATE) / 100).toFixed(2);

/** The two memory parts of a sound file: where their samples are in the image, and how many the blocks hold. */
function layout(b) {
  const part = (bank, at) => { const size = w16(b, SIZE(bank)), bytes = soundBlocks(size) * BLOCK; return { bank, at, bytes, size, held: (bytes * 2) / 3 }; };
  const first = part(7, HEAD), second = part(6, HEAD + first.bytes);
  return { parts: [first, second], end: second.at + second.bytes };
}
/** True when the saving unit had the Turbo memory (two parts of 2.5 s, else one of 1.2 s). */
export const turboOf = (bytes) => w16(bytes, TOP) > 0x9fff || w16(bytes, SIZE(6)) > 0;

/**
 * Every sound of a sound file that has a place in the memory:
 * [{number, label, bank, part: 0 | 1 | -1, start, samples, from, to, loop: {start, samples} | null, mode: 'tune' | 'decay', value, channel}]
 * from / to: what plays, in samples from the sound's start; loop.start the same. part -1: not in the user memory.
 */
export function soundTable(bytes) {
  const out = [];
  for (let n = 0; n < 32; n++) {
    const start = w16(bytes, TABLE + 4 * n), samples = w16(bytes, TABLE + 4 * n + 2);
    if (!samples) continue;
    const e = ENTRY + 10 * n, b0 = bytes[e], b1 = bytes[e + 1], bank = b1 & 7;
    const from = (w16(bytes, e + 2) - start) & 0xffff, loopAt = w16(bytes, e + 6), loopN = not16(w16(bytes, e + 8));
    out.push({
      number: n, label: soundName(n), bank, part: bank === 7 ? 0 : bank === 6 ? 1 : -1, start, samples,
      from, to: from + not16(w16(bytes, e + 4)), loop: loopAt === 0 && loopN === NO_LOOP ? null : { start: (loopAt - start) & 0xffff, samples: loopN },
      mode: b0 & 0x80 ? 'decay' : 'tune', value: b1 >> 3, channel: (b0 & 7) + 1,
    });
  }
  return out;
}

/**
 * What the page shows of a sound disk: {sounds: soundTable() with seconds, use: [{part, used, room}], turbo,
 * own: the disk has settings for the unit's own 24 sounds}. Function 35 of an SP-12 takes the settings of all 32
 * sounds from the disk, so a disk without them (own: false) is one for the SP-1200's ROM, or for function 36.
 */
export function soundsInfo(bytes) {
  const turbo = turboOf(bytes), room = turbo ? ROOM.turbo : ROOM.standard;
  let own = false;
  for (let n = 0; n < USER && !own; n++) { const e = ENTRY + 10 * n; own = w16(bytes, e + 2) !== 0 || w16(bytes, e + 4) !== not16(NO_LOOP) || w16(bytes, e + 6) !== 0 || w16(bytes, e + 8) !== not16(NO_LOOP); }
  return {
    sounds: soundTable(bytes).map((s) => ({ ...s, seconds: seconds(s.samples) })), turbo, own,
    use: [{ part: 1, used: w16(bytes, SIZE(7)), room }, ...(turbo ? [{ part: 2, used: w16(bytes, SIZE(6)), room }] : [])],
  };
}
/** "0.70 s of 2.51 s in part 1, 2.50 s of 2.51 s in part 2" */
export const useText = (use) => use.map((u) => `${seconds(u.used)} s of ${(Math.floor((u.room * 100) / RATE) / 100).toFixed(2)} s${use.length > 1 ? ` in part ${u.part}` : ''}`).join(', ');

// ------------------------------------------------------------------------------------------------ disk -> WAV files
/**
 * The sounds of a sound disk as WAV files, with the text file that keeps the rest:
 * {files: [{name, bytes}] (the WAV files, then sounds.json), sounds: how many}. Throws a text for the user.
 */
export function exportSounds(bytes, { disk = 'Disk' } = {}) {
  const d = describeDisk(bytes);
  if (d.type !== 'sounds') throw new Error('This disk holds no sounds.');
  if (!d.complete) throw new Error('The sound file on this disk is not complete.');
  const lay = layout(bytes), covered = lay.parts.map((p) => new Uint8Array(p.held));
  const files = [], sounds = [];
  for (const s of soundTable(bytes)) {
    const p = lay.parts[s.part];
    if (!p) continue; // one of the unit's own sounds: its samples are not on the disk
    const n = Math.max(0, Math.min(s.samples, p.held - s.start));
    if (!n) continue;
    const mem = bytes.subarray(p.at, p.at + p.bytes), values = new Uint16Array(n);
    for (let i = 0; i < n; i++) values[i] = getS(mem, s.start + i);
    covered[s.part].fill(1, s.start, s.start + n);
    const loop = s.loop && s.loop.samples > 0 && s.loop.start + s.loop.samples <= n ? { start: s.loop.start, end: s.loop.start + s.loop.samples - 1 } : null;
    const file = `${s.label}.wav`;
    files.push({ name: file, bytes: wavOf(values, RATE, loop) });
    sounds.push({ sound: s.label, number: s.number, file, part: s.part + 1, start: s.start, samples: n, check: sum(values), plays: [s.from, s.to], loop: s.loop ? [s.loop.start, s.loop.samples] : null, [s.mode]: s.value, channel: s.channel });
  }
  const rest = [];
  lay.parts.forEach((p, k) => {
    const mem = bytes.subarray(p.at, p.at + p.bytes);
    for (let a = 0; a < p.held;) {
      if (covered[k][a]) { a++; continue; }
      let z = a; while (z < p.held && !covered[k][z]) z++;
      const v = new Uint8Array(2 * (z - a));
      for (let i = a; i < z; i++) put16(v, 2 * (i - a), getS(mem, i));
      rest.push({ part: k + 1, at: a, samples: b64(v) });
      a = z;
    }
  });
  const side = {
    format: FORMAT, version: 1,
    about: 'The sounds of an E-mu SP-12 sound disk as WAV files. Keep this file with them: with it they make the same disk again.',
    disk, rate: RATE, bits: 12, sounds, header: b64(bytes.subarray(0, HEAD)), rest, after: b64(bytes.subarray(lay.end)),
  };
  files.push({ name: SIDECAR, bytes: new TextEncoder().encode(`${JSON.stringify(side, null, 1)}\n`) });
  return { files, sounds: sounds.length };
}

/** The text file of exportSounds() as an object, or null when the bytes are something else. Throws for a newer version. */
export function readSidecar(bytes) {
  let side;
  try { side = JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
  if (!side || side.format !== FORMAT) return null;
  if (!(side.version <= 1) || !Array.isArray(side.sounds)) throw new Error('The settings file is from a newer version of the app, or is damaged.');
  return side;
}

/**
 * The disk of a text file and its WAV files (name in lower case -> bytes): {bytes, changed: [sound names]}, or null
 * when a file is missing or has another length or form (then the files are taken as new sounds). A WAV file with the
 * same length and other samples is a changed sound: it keeps its place and settings.
 */
function rebuild(side, wavs) {
  const head = unb64(side.header);
  if (head.length !== HEAD || head[0] !== SOUNDS) throw new Error('The settings file is damaged.');
  const lay = layout(head), after = unb64(side.after);
  const out = new Uint8Array(lay.end + after.length);
  out.set(head); out.set(after, lay.end);
  const mem = lay.parts.map((p) => out.subarray(p.at, p.at + p.bytes));
  for (const r of side.rest || []) {
    const p = lay.parts[r.part - 1], v = unb64(r.samples);
    if (!p || r.at < 0 || r.at + v.length / 2 > p.held) throw new Error('The settings file is damaged.');
    for (let i = 0; i < v.length / 2; i++) setS(mem[r.part - 1], r.at + i, w16(v, 2 * i));
  }
  const changed = [];
  for (const s of side.sounds) {
    const p = lay.parts[s.part - 1], file = wavs.get(String(s.file).toLowerCase());
    const values = file && exactValues(file, RATE);
    if (!p || !values || values.length !== s.samples || s.start + s.samples > p.held) return null;
    for (let i = 0; i < values.length; i++) setS(mem[s.part - 1], s.start + i, values[i]);
    if (sum(values) === s.check) continue;
    changed.push(s.sound);
    // as the unit keeps a sound: the 5 samples at the play start go into the table, and silence is in their place
    const at = w16(out, ENTRY + 10 * s.number + 2);
    if (at >= s.start && at + LEAD <= s.start + s.samples) {
      const keep = firstAt(s.number);
      for (let i = 0; i < LEAD; i++) { const v = getS(mem[s.part - 1], at + i); out[keep + 2 * i] = v & 15; out[keep + 2 * i + 1] = v >> 4; setS(mem[s.part - 1], at + i, MID); }
    }
  }
  return { bytes: out, changed };
}

// ------------------------------------------------------------------------------------------------ WAV files -> a new disk
/** The settings blocks of a unit with no sounds at all (as "Clear All Memory" leaves them, with no sound ROMs). */
export function emptyHead(turbo = true) {
  const head = new Uint8Array(HEAD);
  head[0] = SOUNDS; head[DECAY] = 0x1f;
  for (let n = 0; n < 32; n++) clearEntry(head, n, n | 6);
  put16(head, TOP, turbo ? 0xffff : 0x9fff);
  return head;
}
function clearEntry(head, n, b0) {
  const e = ENTRY + 10 * n;
  put16(head, TABLE + 4 * n, 0); put16(head, TABLE + 4 * n + 2, 0);
  head[e] = b0; head[e + 1] = 0x80;
  put16(head, e + 2, 0); put16(head, e + 4, not16(NO_LOOP)); put16(head, e + 6, 0); put16(head, e + 8, not16(NO_LOOP));
}

/**
 * A sound disk with new user sounds. list: [{name, samples: Uint16Array of 12-bit values, loop: {start, end} | null,
 * slot: 0-7 | undefined, keep: {b0, value} | undefined}], 8 at most. base: the settings blocks to start from (a sound
 * disk of the unit: its own 24 sounds keep their settings), or null for none. Every user sound of the base is
 * replaced. -> {bytes, sounds: [{label, name, number, part, start, samples, frames}], use, turbo}
 * Throws a text for the user when the sounds do not fit: nothing is cut.
 */
export function makeDisk(list, { base = null, turbo = true } = {}) {
  if (!list.length) throw new Error('No sounds were given.');
  if (list.length > 8) throw new Error(`A disk holds 8 user sounds. ${list.length} files were selected.`);
  if (base && (base.length < HEAD || base[0] !== SOUNDS)) throw new Error('The disk in the drive holds no sounds.');
  const room = turbo ? ROOM.turbo : ROOM.standard, banks = turbo ? [7, 6] : [7];
  // each sound's place: 5 samples of silence (the unit keeps them at a sound's start), the sound, and 10 that never play
  const items = list.map((s) => {
    const n = s.samples.length;
    let silent = n >= LEAD; for (let i = 0; i < LEAD && silent; i++) silent = s.samples[i] === MID;
    const lead = silent ? 0 : LEAD, plays = (lead + n + 1) & ~1, size = plays + TAIL;
    if (!n) throw new Error(`"${s.name}" has no sound.`);
    if (size > room) throw new Error(`"${s.name}" is ${seconds(n)} s long. One sound can be ${(Math.floor(((room - LEAD - TAIL) * 100) / RATE) / 100).toFixed(2)} s at most.`);
    return { ...s, n, lead, plays, size };
  });
  // the unit's own rule for a new sound: the fuller part if the sound fits there, else the other one
  const unitRule = () => {
    const used = banks.map(() => 0), where = [];
    for (const it of items) {
      const order = used.map((u, k) => k).sort((a, b) => used[b] - used[a] || a - b);
      const k = order.find((x) => used[x] + it.size <= room);
      if (k === undefined) return null;
      where.push({ k, start: used[k] }); used[k] += it.size;
    }
    return where;
  };
  const anyFit = () => {
    for (let mask = 0; mask < 1 << (banks.length > 1 ? items.length : 0); mask++) {
      const used = banks.map(() => 0), where = items.map((it, i) => { const k = (mask >> i) & 1, start = used[k]; used[k] += it.size; return { k, start }; });
      if (used.every((u) => u <= room)) return where;
    }
    return null;
  };
  const where = unitRule() || anyFit();
  if (!where) {
    const need = items.reduce((a, it) => a + it.size, 0);
    throw new Error(`The sounds need ${seconds(need)} s. The unit has ${banks.length > 1 ? `2 parts of ${(Math.floor((room * 100) / RATE) / 100).toFixed(2)} s, and a sound cannot go over both` : `${(Math.floor((room * 100) / RATE) / 100).toFixed(2)} s`}. Take fewer or shorter sounds.`);
  }
  // which user sound each one is: its own slot where it has one, else the next free one
  const taken = new Set(items.filter((it) => it.slot >= 0 && it.slot < 8).map((it) => it.slot));
  if (taken.size !== items.filter((it) => it.slot >= 0 && it.slot < 8).length) throw new Error('Two files have the same user sound number.');
  let free = 0;
  const slots = items.map((it) => { if (it.slot >= 0 && it.slot < 8) return it.slot; while (taken.has(free)) free++; taken.add(free); return free; });

  const head = base ? Uint8Array.from(base.subarray(0, HEAD)) : emptyHead(turbo);
  if (!w16(head, TOP)) put16(head, TOP, turbo ? 0xffff : 0x9fff);
  for (let n = USER; n < 32; n++) clearEntry(head, n, base ? head[ENTRY + 10 * n] : n | 6);
  for (const bank of [2, 3, 4, 5, 6, 7]) put16(head, SIZE(bank), 0);
  head[LAST] = 0;
  const used = banks.map((_, k) => where.reduce((a, w, i) => (w.k === k ? Math.max(a, w.start + items[i].size) : a), 0));
  const mem = used.map((u) => { const m = new Uint8Array(soundBlocks(u) * BLOCK); for (let i = 0; i < (m.length * 2) / 3; i++) setS(m, i, MID); return m; });
  const sounds = [];
  items.forEach((it, i) => {
    const { k, start } = where[i], n = USER + slots[i], e = ENTRY + 10 * n, m = mem[k];
    for (let j = 0; j < it.n; j++) setS(m, start + it.lead + j, it.samples[j] & 0xfff);
    put16(head, TABLE + 4 * n, start); put16(head, TABLE + 4 * n + 2, it.size);
    if (it.keep) head[e] = it.keep.b0;
    head[e + 1] = (((it.keep?.value ?? 16) & 31) << 3) | banks[k];
    put16(head, e + 2, start);
    // a loop of the WAV file: the unit's loop is the end of what plays, so the sound plays up to the loop's end
    const loop = it.loop && it.loop.end < it.n && it.loop.end - Math.max(it.loop.start, NO_LOOP - it.lead) >= 2 ? { start: it.lead + Math.max(it.loop.start, NO_LOOP - it.lead), end: it.lead + it.loop.end + 1 } : null;
    put16(head, e + 4, not16(loop ? loop.end : it.plays));
    put16(head, e + 6, loop ? start + loop.start : 0); put16(head, e + 8, not16(loop ? loop.end - loop.start : NO_LOOP));
    for (let j = 0; j < LEAD; j++) { head[firstAt(n) + 2 * j] = 0; head[firstAt(n) + 2 * j + 1] = MID >> 4; }
    sounds.push({ label: soundName(n), name: it.name, number: n, part: k + 1, start, samples: it.size, frames: it.n, loop: !!loop });
  });
  banks.forEach((bank, k) => put16(head, SIZE(bank), used[k]));
  const out = new Uint8Array(HEAD + mem.reduce((a, m) => a + m.length, 0));
  out.set(head); let at = HEAD; for (const m of mem) { out.set(m, at); at += m.length; }
  sounds.sort((a, b) => a.number - b.number);
  return { bytes: out, sounds, turbo, use: banks.map((_, k) => ({ part: k + 1, used: used[k], room })) };
}

/**
 * A sound file (WAV or AIFF: any rate, 8 to 32 bits or float, any channels) as the unit takes it: one channel, the
 * unit's rate, 12 bits. -> {samples: Uint16Array, loop: {start, end} | null, lowered: the level had to come down,
 * changed: the rate, the bits or the channels were not the unit's}; null when say() stopped it. Throws for a file
 * that is no sound, or one too long for a memory part (`most` samples; nothing is cut).
 */
export async function audioToSamples(bytes, { most = ROOM.turbo - LEAD - TAIL, say = () => true } = {}) {
  const sound = await readSound(bytes);
  const frames = Math.round((sound.frames * RATE) / sound.rate);
  if (frames > most) throw new Error(`It is ${seconds(frames)} s long. One sound can be ${(Math.floor((most * 100) / RATE) / 100).toFixed(2)} s at most.`);
  const r = await toValues(sound, { rate: RATE, say });
  return r && { ...r, lowered: r.lowered > 0, changed: sound.rate !== RATE || sound.channels.length !== 1 || sound.bits !== 16 || sound.float };
}

const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });

/**
 * A sound disk from picked files: WAV / AIFF files, a ZIP of them, with or without the text file of exportSounds().
 * opts: {model: 'sp12' | 'sp1200', base: the bytes of a sound disk of the unit or null, say(done 0..1)}.
 * -> {bytes, name, exact, changed: [sound names], sounds: [...], use, ignored: [file names], lowered: [file names], text}
 *   exact: the files of exportSounds() with nothing changed: the disk is the one they came from.
 * Throws a text for the user. An SP-12 takes the settings of all 32 sounds from a sound disk (function 35), so for it
 * a new disk needs one of its own sound disks (or the text file) to start from; the SP-1200's ROM keeps only the user
 * sounds, so there a disk can start from nothing.
 */
export async function diskFromFiles(picked, { model = 'sp12', base = null, say = () => true } = {}) {
  const { audio, sides, ignored } = await openFiles(picked, readSidecar);
  if (sides.length > 1) throw new Error(`Select the files of one disk: ${sides.length} settings files were found.`);
  if (!audio.length) throw new Error('No WAV files were selected.');
  const side = sides[0] || null, sideHead = side ? unb64(side.header) : null;
  if (side && (sideHead.length !== HEAD || sideHead[0] !== SOUNDS)) throw new Error('The settings file is damaged.');
  const not = ignored.length ? ` Not used: ${ignored.join(', ')}.` : '';
  if (side) {
    const wavs = new Map(audio.map((f) => [f.name.toLowerCase(), f.bytes]));
    const same = side.sounds.length === audio.length && side.sounds.every((s) => wavs.has(String(s.file).toLowerCase()));
    const r = same ? rebuild(side, wavs) : null;
    if (r) {
      const info = soundsInfo(r.bytes), name = String(side.disk || 'Sounds');
      const text = r.changed.length ? `${plural(info.sounds.filter((s) => s.part >= 0).length, 'sound')}; changed: ${r.changed.join(', ')}. The other sounds and all settings are as before.` : 'The same disk as the one the files came from.';
      return { bytes: r.bytes, name, exact: !r.changed.length, changed: r.changed, sounds: info.sounds, use: info.use, ignored, lowered: [], text: `${text}${not}` };
    }
  }
  const head = side ? sideHead : base && describeDisk(base).type === 'sounds' ? base : null;
  if (!head && model !== 'sp1200') throw new Error('Put a sound disk of this unit in the drive first. The new disk takes the settings of the unit\'s own 24 sounds from it. To make one, save the sounds on the unit (function 32).');
  const turbo = model === 'sp1200' || turboOf(head);
  const most = (turbo ? ROOM.turbo : ROOM.standard) - LEAD - TAIL;
  const list = [], lowered = [];
  audio.sort(byName);
  for (const [i, f] of audio.entries()) {
    let r;
    try { r = await audioToSamples(f.bytes, { most, say: (x) => say((i + x) / audio.length) }); } catch (err) { throw new Error(`${f.name}: ${err.message}`); }
    if (!r) return null;
    if (r.lowered) lowered.push(f.name);
    const was = side?.sounds.find((s) => String(s.file).toLowerCase() === f.name.toLowerCase());
    const user = /^user ([1-8])\.[a-z]+$/i.exec(f.name);
    const item = { name: f.name, samples: r.samples, loop: r.loop };
    if (was && was.number >= USER) { item.slot = was.number - USER; item.keep = { b0: head[ENTRY + 10 * was.number], value: head[ENTRY + 10 * was.number + 1] >> 3 }; } else if (user) item.slot = Number(user[1]) - 1;
    list.push(item);
  }
  const slots = list.filter((x) => x.slot !== undefined).map((x) => x.slot);
  if (new Set(slots).size !== slots.length) for (const x of list) if (!x.keep) delete x.slot; // two files named for one user sound: in the order of their names
  const made = makeDisk(list, { base: head, turbo });
  const text = `${plural(made.sounds.length, 'sound')}. Memory used: ${useText(made.use)}.${lowered.length ? ` Level lowered: ${lowered.join(', ')}.` : ''}${not}`;
  return { ...made, name: side ? String(side.disk || 'Sounds') : 'Sounds from WAV', exact: false, changed: [], ignored, lowered, text };
}

// Sequential Circuits Prophet 2000 / 2002 / 2002+ (1985-1987): the messages and the three records of its OS (v3.0,
// v3.1 for the 2002, v4.x, v4.3B for the 2000 and the 2002+; one 6809 OS, the same MIDI receiver in every version).
// Everything here is from the OS code (the 4.3B listing re/sequential/prophet2000/work/p43b.c.lst, the receiver at
// FB32, the senders at F47C-F52E) and was run in an emulator of it (tools/sequential/p2k_emu.mjs,
// tools/sequential/check_p2000.mjs); the names are the parameter matrix's (the panel) and the "Prophet 2000 System
// Exclusive" document's labels (in the owner's manual CM2000C, pages 8-16 to 8-28). docs/devices/seq-prophet2000.md.
//
//   F0 01 00 pp F7        request: pp 00-0F sound 1-16, 40-4B preset 1-12, 60-6F map 1-16; the OS makes it the
//                         current sound / preset / map and answers with its dump (a preset request also sends the
//                         preset's program change when MIDI option 3 is on)
//   F0 01 11 pp <data> F7 a dump: each byte as two, the low nibble then the high nibble in bits 3-6 (b1 = v & 0F,
//                         b2 = (v >> 1) & 78; the OS rebuilds b1 | b2 << 1). pp 00-3F a sound (76 bytes), 40-5F a
//                         preset (47), 60-7D a map (22). A dump ALWAYS goes into the current sound / preset / map: the
//                         number is ignored (pp 30-3F: a sound with its memory positions and map settings taken as
//                         sent; 00-2F keeps the current sound's positions, root key and map settings)
//   F0 01 11 7E ss F7     delete: ss 00-0F a sound, 10 memory half A, 11 half B, 12 all
//   F0 01 11 7F ss F7     recover memory of sound ss
//   F0 01 7A nn F7        baud rate: 500000 / nn (10h normal, 08 double); nn below 4 ignored
//   F0 01 7E F7           all eight MIDI options on (until another preset is selected)
//   F0 7E cc 03 ss 00 F7  Sample Dump request of sound ss (00-0F; the OS makes it the current sound)
//   F0 7E cc 01 ...       Sample Dump header: the sample goes into the current sound's memory (number and rate ignored)

export const MANUFACTURER = 0x01;
export const SOUND_SIZE = 76;
export const PRESET_SIZE = 47;
export const MAP_SIZE = 22;
export const SOUNDS = 16;
export const PRESETS = 12;
export const MAPS = 16;

// ------------------------------------------------------------------ framing
/** Two bytes a byte: the low nibble, then the high nibble in bits 3-6 (F491: andb #78 after asrb). */
export function encodeBytes(bytes) {
  const out = [];
  for (const v of bytes) out.push(v & 0x0f, (v >> 1) & 0x78);
  return out;
}
/** The OS's receive (FC80): b1 | b2 << 1. */
export function decodeBytes(raw, from, count) {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) out[i] = (raw[from + 2 * i] | (raw[from + 2 * i + 1] << 1)) & 0xff;
  return out;
}
export const request = (pp) => [0xf0, MANUFACTURER, 0x00, pp & 0x7f, 0xf7];
export const requestSound = (n) => request(n);
export const requestPreset = (n) => request(0x40 + n);
export const requestMap = (n) => request(0x60 + n);
const dump = (pp, bytes) => [0xf0, MANUFACTURER, 0x11, pp & 0x7f, ...encodeBytes(bytes), 0xf7];
/** A sound dump; `force` sends it as 30h + n so the OS takes the memory positions and map settings as they are. */
export const soundFrame = (data, n = 0, force = false) => dump((force ? 0x30 : 0) + (n & 15), data.subarray(0, SOUND_SIZE));
export const presetFrame = (data, n = 0) => dump(0x40 + (n % PRESETS), data.subarray(0, PRESET_SIZE));
export const mapFrame = (data, n = 0) => dump(0x60 + (n & 15), data.subarray(0, MAP_SIZE));
export const deleteFrame = (ss) => [0xf0, MANUFACTURER, 0x11, 0x7e, ss & 0x7f, 0xf7];
export const recoverFrame = (ss) => [0xf0, MANUFACTURER, 0x11, 0x7f, ss & 0x7f, 0xf7];
export const baudFrame = (nn) => [0xf0, MANUFACTURER, 0x7a, nn & 0x7f, 0xf7];
export const OPTIONS_ON = [0xf0, MANUFACTURER, 0x7e, 0xf7];

const is11 = (raw) => raw?.[0] === 0xf0 && raw[1] === MANUFACTURER && raw[2] === 0x11 && raw.length >= 5;
export const isSound = (raw) => is11(raw) && raw[3] < 0x40 && raw.length === 4 + 2 * SOUND_SIZE + 1;
export const isPreset = (raw) => is11(raw) && raw[3] >= 0x40 && raw[3] < 0x60 && raw.length === 4 + 2 * PRESET_SIZE + 1;
export const isMap = (raw) => is11(raw) && raw[3] >= 0x60 && raw[3] < 0x7e && raw.length === 4 + 2 * MAP_SIZE + 1;
export const isRequest = (raw) => raw?.[0] === 0xf0 && raw[1] === MANUFACTURER && raw[2] === 0x00 && raw.length >= 4 && raw.length <= 5;
export const soundOf = (raw) => decodeBytes(raw, 4, SOUND_SIZE);
export const presetOf = (raw) => decodeBytes(raw, 4, PRESET_SIZE);
export const mapOf = (raw) => decodeBytes(raw, 4, MAP_SIZE);
/** The number a dump says it came from (00-0F, 0-11, 0-15; the OS answers with the current one's number). */
export const dumpNumber = (raw) => (raw[3] < 0x40 ? raw[3] & 15 : raw[3] < 0x60 ? raw[3] - 0x40 : raw[3] - 0x60);

// ------------------------------------------------------------------ memory
/** The sound's eight word addresses (3 bytes each, high first): bytes 20-43. Dumps carry bits 0-18 (F48B: the high
 *  bytes ANDed with 07); bit 19 marks the second 512K memory of a 1M-word unit inside the OS (FD7E). */
export const ADDRESSES = [
  [20, 'sbeg', 'Memory Beginning', 'Where the sound\'s memory starts (a 1K-word boundary).'],
  [23, 'start', 'Start', 'The playback start point (START on the matrix).'],
  [26, 'sust', 'Sustain Loop Start', ''],
  [29, 'susend', 'Sustain Loop End', ''],
  [32, 'relst', 'Release Loop Start', ''],
  [35, 'rend', 'Release Loop End', ''],
  [38, 'send', 'End', 'The playback end point (END on the matrix).'],
  [41, 'sfin', 'Memory Finish', 'The last word of the sound\'s memory (a 1K boundary - 1).'],
];
export const getAddr = (d, o) => (d[o] << 16) | (d[o + 1] << 8) | d[o + 2];
export const setAddr = (d, o, a) => { d[o] = (a >> 16) & 0xff; d[o + 1] = (a >> 8) & 0xff; d[o + 2] = a & 0xff; };
/** SAMSTAT (byte 44): the bits the OS keeps (bits 6-7 are never stored). */
export const STAT = { SUSTAIN_LOOP: 1, RELEASE_LOOP: 2, BACK_FORTH: 4, REVERSE: 8, NOT_DELETED: 16, SAMPLED: 32 };
/** Sample rates: SRATE (byte 72) FF, 00, 01; the Sample Dump periods (F7FF). */
export const RATES = [[0xff, 15625, 64000, '16'], [0x00, 31250, 32000, '31'], [0x01, 41667, 24000, '42']];
export const rateOf = (srate) => (RATES.find((r) => r[0] === srate) ?? RATES[1])[1];

// ------------------------------------------------------------------ Sample Dump Standard (12-bit, 60 words a packet)
// The OS's sender (F52E): the header with 12 bits, the period of the sound's rate, length = SFIN - SBEG (it then sends
// SFIN - SBEG + 1 words: the whole memory of the sound), the sustain loop relative to SBEG, loop type 00; it waits
// about 2.7 s for ACK / WAIT / CANCEL (anything else ends it; nothing: it starts anyway), then 60 words a packet, each
// word (v >> 5, v << 2 & 7C; the last packet short: F701 pads it with fewer bytes than it lacks), and waits about 20 ms after each for ACK (next), WAIT (holds), NAK (resends: only the
// last packet's NAK is matched in 4.3B, F6B6), timeout: next. Its receiver (FDB9): any format (2, 3 or 4 bytes a word;
// above 12 bits the 13th bit rounds), ACK after the header and each good packet, NAK on a bad checksum, CANCEL when the
// sound's memory is full (no handshake for that packet); the header's length and loop are clamped into the sound's
// memory (SEND = SBEG + length, the loop into it, both loops at the sustain loop, START = SBEG, SAMSTAT 31h).
export const sdsRequest = (n, ch = 0) => [0xf0, 0x7e, ch & 0x7f, 0x03, n & 0x7f, 0x00, 0xf7];
const lsb3 = (v) => [v & 0x7f, (v >> 7) & 0x7f, (v >> 14) & 0x7f];
export function sdsHeader({ number = 0, bits = 12, period = 32000, length, loopStart = 0, loopEnd = 0, loopType = 0, ch = 0 }) {
  return [0xf0, 0x7e, ch & 0x7f, 0x01, number & 0x7f, (number >> 7) & 0x7f, bits, ...lsb3(period), ...lsb3(length), ...lsb3(loopStart), ...lsb3(loopEnd), loopType & 0x7f, 0xf7];
}
export function parseSdsHeader(raw) {
  const r3 = (o) => raw[o] | (raw[o + 1] << 7) | (raw[o + 2] << 14);
  return { ch: raw[2], number: raw[4] | (raw[5] << 7), bits: raw[6], period: r3(7), length: r3(10), loopStart: r3(13), loopEnd: r3(16), loopType: raw[19] };
}
export const isSdsHeader = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x01 && raw.length === 21;
// any length: the OS's last packet is short (F701: it pads with words-left - 1 BYTES, so 121 - y data bytes)
export const isSdsPacket = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x02 && raw.length >= 8 && raw.length <= 127;
export const handshake = (kind, packet = 0, ch = 0) => [0xf0, 0x7e, ch & 0x7f, { ack: 0x7f, nak: 0x7e, cancel: 0x7d, wait: 0x7c }[kind], packet & 0x7f, 0xf7];
export const WORDS_PER_PACKET = 60;
/** A 12-bit packet: 60 words (offset binary 0-FFF, 800h = silence), two bytes each, left-justified. */
export function sdsPacket(words, from, k, ch = 0) {
  const body = [];
  for (let i = 0; i < WORDS_PER_PACKET; i++) {
    const w = from + i < words.length ? words[from + i] & 0xfff : 0;
    body.push((w >> 5) & 0x7f, (w << 2) & 0x7c);
  }
  const msg = [0xf0, 0x7e, ch & 0x7f, 0x02, k & 0x7f, ...body];
  let x = 0;
  for (let i = 1; i < msg.length; i++) x ^= msg[i];
  msg.push(x & 0x7f, 0xf7);
  return msg;
}
export function sdsPacketOk(raw) {
  let x = 0;
  for (let i = 1; i < raw.length - 2; i++) x ^= raw[i];
  return (x & 0x7f) === raw[raw.length - 2];
}
/** Words of a packet in any format, as the OS reads them (FE90): the top 12 bits, the 13th rounding. */
export function sdsPacketWords(raw, bits = 12) {
  const per = bits <= 14 ? 2 : bits <= 21 ? 3 : 4;
  const out = [];
  for (let i = 5; i + per <= raw.length - 2; i += per) {
    const v = (raw[i] << 5) | (raw[i + 1] >> 2); // 12 bits
    const round = (raw[i + 1] >> 1) & 1;
    out.push(Math.min(0xfff, v + (bits > 12 ? round : 0)));
  }
  return out;
}
/** Float samples (-1..1) to 12-bit offset-binary words. */
export const toWords = (f32) => Uint16Array.from(f32, (x) => Math.max(0, Math.min(4095, Math.round((Math.max(-1, Math.min(1, x)) + 1) * 2047.5))));
export const fromWords = (words) => Float32Array.from(words, (w) => (w - 2048) / 2048);
/** Transfer time over MIDI at 31250 baud: 127 bytes a 60-word packet. */
export const sdsSeconds = (n) => (Math.ceil(n / WORDS_PER_PACKET) * 127 * 10) / 31250;

// ------------------------------------------------------------------ Sample Dump sessions (the editor's side)
// io: { send(bytes), wait(pred, ms) -> Promise<raw | null>, sleep(ms) }; both the Samples page (the MIDI port) and
// tools/sequential/check_p2000.mjs (the emulator) run these.
const HS = { 0x7f: 'ack', 0x7e: 'nak', 0x7d: 'cancel', 0x7c: 'wait' };
const isHs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw.length === 6 && HS[raw[3]] !== undefined;

/** Send 12-bit words to the current sound by Sample Dump. Returns {packets, words, cancelled, openLoop}. */
// The OS reads the header's length as the last word's index (FE70: it takes SEND - SBEG + 1 words, SEND = SBEG +
// length; its own header says SFIN - SBEG for SFIN - SBEG + 1 words), so the editor sends length = words - 1; the
// OS answers the packet that fills it with CANCEL (FF1A), which ends a send normally.
export async function sdsSend(io, words, { ch = 0, period = 32000, loopStart = 0, loopEnd = 0, onProgress, cancelled = () => false } = {}) {
  io.send(sdsHeader({ number: 0, period, length: Math.max(0, words.length - 1), loopStart, loopEnd, ch }));
  let r = await io.wait(isHs, 2500);
  if (r && HS[r[3]] === 'cancel') throw new Error('The Prophet refused the sample (CANCEL after the header).');
  let openLoop = !r;
  const packets = Math.ceil(words.length / WORDS_PER_PACKET);
  let k = 0, tries = 0;
  while (k < packets) {
    if (cancelled()) { io.send(handshake('cancel', k, ch)); throw new Error('Cancelled'); }
    io.send(sdsPacket(words, k * WORDS_PER_PACKET, k, ch));
    if (openLoop) { await io.sleep(45); k++; onProgress?.(k / packets); continue; }
    r = await io.wait(isHs, 250);
    while (r && HS[r[3]] === 'wait') r = await io.wait(isHs, 30000);
    if (!r) { openLoop = true; k++; onProgress?.(k / packets); continue; }
    const kind = HS[r[3]];
    if (kind === 'cancel') { // it has all it takes: the whole sample, or its memory is full
      const sent = Math.min(words.length, (k + 1) * WORDS_PER_PACKET);
      onProgress?.(1);
      return { packets: k + 1, words: sent, cancelled: sent < words.length, openLoop };
    }
    if (kind === 'nak') { if (++tries > 5) throw new Error(`Packet ${k} failed five times.`); continue; }
    tries = 0; k++; onProgress?.(k / packets);
  }
  return { packets, words: words.length, cancelled: false, openLoop };
}

/** Ask the Prophet for sound n by Sample Dump. Returns {header, words}. The OS sends SFIN - SBEG + 1 words (its header
 *  says SFIN - SBEG), so up to length + 1 words are taken. */
export async function sdsReceive(io, n, { ch = 0, onProgress, cancelled = () => false } = {}) {
  io.send(sdsRequest(n, ch));
  const h = await io.wait(isSdsHeader, 4000);
  if (!h) throw new Error('No Sample Dump header came back (a sound that was never sampled answers CANCEL).');
  const header = parseSdsHeader(h);
  const want = header.length + 1;
  const words = new Uint16Array(want);
  let filled = 0, expect = 0;
  io.send(handshake('ack', 0, ch));
  while (filled < want) {
    if (cancelled()) { io.send(handshake('cancel', expect, ch)); throw new Error('Cancelled'); }
    const p = await io.wait(isSdsPacket, filled >= header.length ? 300 : 3000);
    if (!p) { if (filled >= header.length) break; throw new Error('The sample data stopped arriving.'); }
    if (!sdsPacketOk(p) || p[4] !== (expect & 0x7f)) { io.send(handshake('nak', p[4], ch)); continue; }
    for (const w of sdsPacketWords(p, header.bits)) if (filled < want) words[filled++] = w;
    io.send(handshake('ack', p[4], ch));
    expect++;
    onProgress?.(filled / want);
  }
  return { header, words: words.subarray(0, filled) };
}

// ------------------------------------------------------------------ the sample memory and a new sample's room
// Sounds 1-8 live in memory half A, 9-16 in half B (half = 128K words on a 256K-word unit, 256K on a 512K one; a
// 1M-word unit holds two such memories, the OS's 5347 / program changes 12-23 pick one: MIDI works on the one
// selected). The OS keeps each half's used memory as a count (525B / 525D, 256-word units): a delete (7E) or a recover
// (7F) moves every sound above down and fixes it, a sound dump with forced positions (30h + n) does not, so the editor
// follows the System Exclusive document's recipe: delete, the forced dump at the top of the half with SFIN 1K above,
// then recover (which trims SFIN to the 1K after SEND and counts it). Each delete / recover takes a few seconds and the
// OS answers ACK (F0 7E cc 7F 00 F7) when done.
export const halfOf = (n) => (n < 8 ? 0 : 1);
/** Half size in words from the sounds' positions: any sound 9-16 at 40000h or above means 512K. */
export function halfWords(sounds) {
  const b = sounds.slice(8).filter(Boolean).map((d) => getAddr(d, 20) & 0x7ffff);
  return b.some((a) => a >= 0x40000) ? 0x40000 : 0x20000;
}
/** The first free word of a half: above every sound of the half that is not deleted (SAMSTAT bit 4). */
export function halfTop(sounds, half, words) {
  const base = half * words;
  let top = base;
  sounds.forEach((d, n) => { if (d && halfOf(n) === half && d[44] & STAT.NOT_DELETED) top = Math.max(top, (getAddr(d, 41) & 0x7ffff) + 1); });
  return top;
}
/** Words a sound's memory holds (0 for a deleted one). */
export const memWords = (d) => (d[44] & STAT.NOT_DELETED ? getAddr(d, 41) - getAddr(d, 20) + 1 : 0);

/** The forced record for a new sample of `len` words at `top` (SFIN 1K above the 1K boundary after it). */
export function allocate(d, top, len, { rate = 0x00, loop = null } = {}) {
  const r = Uint8Array.from(d);
  const end = top + len - 1;
  const ls = loop ? top + loop.start : top, le = loop ? top + loop.end : end;
  for (const [o, a] of [[20, top], [23, top], [26, ls], [29, le], [32, ls], [35, le], [38, end], [41, top + (Math.ceil(len / 1024) + 1) * 1024 - 1]]) setAddr(r, o, a);
  r[44] = STAT.NOT_DELETED | STAT.SAMPLED | (loop ? STAT.SUSTAIN_LOOP : 0);
  r[72] = rate;
  return r;
}

/** Ask for a sound's record (the OS makes it the current sound). */
export async function readSound(io, n, ms = 1500) {
  io.send(requestSound(n));
  const m = await io.wait((raw) => isSound(raw), ms);
  if (!m) throw new Error(`Sound ${n + 1} did not answer.`);
  return soundOf(m);
}
const isAck = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw.length === 6 && raw[3] === 0x7f;

/**
 * A new sample into sound n: room made when its memory is too small (delete, forced dump at the top of its half,
 * recover), the words by Sample Dump, then its record with the rate and the loop. words: 12-bit offset binary.
 * opts: {rate (SRATE byte FF / 00 / 01), loop {start, end} | null, ch, status(text), onProgress, cancelled, sounds}
 */
export async function sendSample(io, n, words, { rate = 0x00, loop = null, ch = 0, status = () => {}, onProgress, cancelled, sounds = null } = {}) {
  const len = words.length;
  status(`Reading sound ${n + 1}`);
  let s = await readSound(io, n);
  if (!(memWords(s) >= len)) {
    status('Reading the other sounds');
    const all = sounds ? sounds.slice() : [];
    for (let k = 0; k < SOUNDS; k++) if (!all[k] || k === n) all[k] = k === n ? s : await readSound(io, k);
    const hw = halfWords(all);
    const half = halfOf(n);
    status(`Deleting sound ${n + 1} to make room`);
    io.send(deleteFrame(n));
    if (!(await io.wait(isAck, 20000))) throw new Error('The Prophet did not finish the delete.');
    for (let k = 0; k < SOUNDS; k++) if (halfOf(k) === half) all[k] = await readSound(io, k);
    const top = halfTop(all.map((d, k) => (k === n ? null : d)), half, hw);
    // the OS clears the last three words of half A's 256K (3FFFD-3FFFF) after every Sample Dump it takes (AB8B)
    const limit = Math.min((half + 1) * hw, top < 0x40000 ? 0x3fc00 : 0x80000);
    if (top + len > limit) throw new Error(`Not enough free memory in half ${half ? 'B' : 'A'}: ${Math.max(0, limit - top)} words free, ${len} needed.`);
    status('Making room');
    await readSound(io, n); // the current sound again
    io.send(soundFrame(allocate(all[n], top, len, { rate, loop }), n, true));
    await io.sleep(200);
    io.send(recoverFrame(n));
    if (!(await io.wait(isAck, 20000))) throw new Error('The Prophet did not finish recovering the memory.');
    s = await readSound(io, n);
  } else await io.sleep(50);
  status(`Sending ${len} words`);
  const period = (RATES.find((r) => r[0] === rate) ?? RATES[1])[2];
  const sent = await sdsSend(io, words, { ch, period, loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? len - 1, onProgress, cancelled });
  status('Setting the rate and the loop');
  s = await readSound(io, n);
  const d = Uint8Array.from(s);
  d[72] = rate;
  d[44] = (d[44] & ~(STAT.SUSTAIN_LOOP | STAT.RELEASE_LOOP | STAT.BACK_FORTH | STAT.REVERSE)) | (loop ? STAT.SUSTAIN_LOOP : 0);
  io.send(soundFrame(d, n));
  await io.sleep(150);
  return { ...sent, record: await readSound(io, n) };
}

/** A sound's sample from the Prophet: START..SEND of the words its Sample Dump carries, the sustain loop as the loop. */
export async function receiveSample(io, n, opts = {}) {
  const s = await readSound(io, n);
  if (!(s[44] & STAT.SAMPLED)) throw new Error(`Sound ${n + 1} holds no sample.`);
  const { header, words } = await sdsReceive(io, n, opts);
  const b = getAddr(s, 20), st = getAddr(s, 23) - b, en = getAddr(s, 38) - b;
  const cut = words.subarray(Math.max(0, st), Math.min(words.length, en + 1));
  const loop = s[44] & STAT.SUSTAIN_LOOP ? { start: getAddr(s, 26) - b - st, end: getAddr(s, 29) - b - st } : null;
  return { record: s, header, all: words, words: cut, rate: rateOf(s[72]), loop };
}

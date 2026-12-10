// Sequential Circuits Prophet 2000 / 2002 / 2002+ (1985-1987): the messages and the three records of its OS (v3.0,
// v3.1 for the 2002, v4.x, v4.3B for the 2000 and the 2002+; one 6809 OS, the same MIDI receiver in every version).
// Everything here is from the OS code (the 4.3B listing re/sequential/prophet2000/work/p43b.c.lst, the receiver at
// FB32, the senders at F47C-F52E) and was run in an emulator of it (tools/sequential/p2k_emu.mjs,
// tools/sequential/check_p2000.mjs); the names are the parameter matrix's (the panel) and the "Prophet 2000 System
// Exclusive" document's labels (in the owner's manual CM2000C, pages 8-16 to 8-28). docs/devices/seq-prophet2000.md.
//
//   F0 01 00 pp F7        request: pp 00-0F sound 1-16, 40-4B preset 1-12, 60-6F map 1-16; the OS makes it the
//                         current sound / preset / map and answers with its dump; a preset request answers with the
//                         preset that was current and selects the new one after (ask twice to read one), and sends
//                         the preset's program change when MIDI option 3 is on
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
/** Drop handshakes still waiting: the OS's CANCEL that ended the last Sample Dump, or its ACKs (they look like a
 *  delete's or recover's ACK, which carries the last packet number, F0 7E cc 7F pp F7). */
export async function flushHandshakes(io) { for (let i = 0; i < 400 && (await io.wait(isHs, 0)); i++) { /* dropped */ } }

/** Send 12-bit words to the current sound by Sample Dump. Returns {packets, words, cancelled, openLoop}. */
// The OS reads the header's length as the last word's index (FE70: it takes SEND - SBEG + 1 words, SEND = SBEG +
// length; its own header says SFIN - SBEG for SFIN - SBEG + 1 words), so the editor sends length = words - 1; the
// OS answers the packet that fills it with CANCEL (FF1A), which ends a send normally.
export async function sdsSend(io, words, { ch = 0, period = 32000, loopStart = 0, loopEnd = 0, onProgress, cancelled = () => false } = {}) {
  await flushHandshakes(io);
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

/**
 * Two damaged Sample Dump messages Prophet2012 repairs (FUN_0049ca80, "!!! DUMP_HEADER corrupted -> fix !!!" and
 * "!!! fixed data packet !!!"): a header that lost its channel byte (F0 7E 01 ..., 20 bytes) and a data packet that
 * lost "7E cc" (F0 02 kk ..., 125 bytes). The OS sends both whole (its sender F52E, run in the emulator); the losses
 * come from the MIDI path. A header that lost "F0 7E cc" (Prophet2012's third repair) has no status byte, so a browser
 * never delivers it. The packet's checksum still decides whether the repaired packet is taken.
 */
export function repairSds(raw, ch = 0) {
  if (raw?.[0] !== 0xf0) return raw;
  if (raw.length === 20 && raw[1] === 0x7e && raw[2] === 0x01 && raw[19] === 0xf7) return Uint8Array.from([0xf0, 0x7e, ch & 0x7f, ...raw.subarray(2)]);
  if (raw.length === 125 && raw[1] === 0x02 && raw[124] === 0xf7) return Uint8Array.from([0xf0, 0x7e, ch & 0x7f, ...raw.subarray(1)]);
  return raw;
}

/** Ask the Prophet for sound n by Sample Dump. Returns {header, words, tries}. The OS sends SFIN - SBEG + 1 words (its
 *  header says SFIN - SBEG), so up to length + 1 words are taken. The OS resends only its last packet after a NAK
 *  (F6B6), so a damaged packet or missing words make the editor stop the dump (CANCEL) and ask for the sample again,
 *  up to `tries` times (Prophet2012's "only received %d of %d words -> retry"). */
export async function sdsReceive(io, n, { ch = 0, onProgress, cancelled = () => false, tries = 3 } = {}) {
  let chRx = ch; // a packet that lost "7E cc" gets the channel of the header that came (the OS's own, <80>)
  const fix = (raw) => repairSds(raw, chRx);
  const get = async (pred, ms) => { const r = await io.wait((x) => pred(fix(x)), ms); return r && fix(r); };
  let last = null;
  for (let attempt = 1; attempt <= tries; attempt++) {
    io.send(sdsRequest(n, ch));
    const h = await get(isSdsHeader, 4000);
    if (!h) throw new Error('No Sample Dump header came back (a sound that was never sampled answers CANCEL).');
    const header = parseSdsHeader(h);
    chRx = h[2];
    const want = header.length + 1;
    const words = new Uint16Array(want);
    let filled = 0, expect = 0, bad = null;
    io.send(handshake('ack', 0, ch));
    while (filled < want) {
      if (cancelled()) { io.send(handshake('cancel', expect, ch)); throw new Error('Cancelled'); }
      let p = await get(isSdsPacket, filled >= header.length ? 300 : 3000);
      if (!p) { if (filled >= header.length) break; bad = `the data stopped after ${filled} of ${want} words`; break; }
      if (!sdsPacketOk(p) || p[4] !== (expect & 0x7f)) {
        // a NAK is honoured for the last packet only: take its resend, else start again
        io.send(handshake('nak', p[4], ch));
        const again = await get(isSdsPacket, 300);
        if (again && again[4] === (expect & 0x7f) && sdsPacketOk(again)) p = again;
        else { bad = `packet ${expect} was damaged`; break; }
      }
      for (const w of sdsPacketWords(p, header.bits)) if (filled < want) words[filled++] = w;
      io.send(handshake('ack', p[4], ch));
      expect++;
      onProgress?.(filled / want);
    }
    if (!bad) return { header, words: words.subarray(0, filled), tries: attempt };
    last = bad;
    io.send(handshake('cancel', expect, ch));
    while (await get(isSdsPacket, 200)) { /* the rest of the dump that was on its way */ }
    await io.sleep(100);
  }
  throw new Error(`The sample did not arrive whole (${last}; tried ${tries} times).`);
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
/** Send a delete (7E) or recover (7F) and wait for the OS's ACK when it is done (a few seconds). */
export async function memoryCommand(io, frame, what) {
  await flushHandshakes(io);
  io.send(frame);
  if (!(await io.wait(isAck, 30000))) throw new Error(`The Prophet did not finish ${what}.`);
}

/**
 * A new sample into sound n: room made when its memory is too small (delete, forced dump at the top of its half,
 * recover), the words by Sample Dump, then its record with the rate and the loop. words: 12-bit offset binary.
 * opts: {rate (SRATE byte FF / 00 / 01), loop {start, end} | null, ch, status(text), onProgress, cancelled, sounds}
 */
export async function sendSample(io, n, words, { rate = 0x00, loop = null, ch = 0, status = () => {}, onProgress, cancelled, sounds = null, rootKey = null } = {}) {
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
    await memoryCommand(io, deleteFrame(n), 'the delete');
    for (let k = 0; k < SOUNDS; k++) if (halfOf(k) === half) all[k] = await readSound(io, k);
    const top = halfTop(all.map((d, k) => (k === n ? null : d)), half, hw);
    // the OS clears the last three words of half A's 256K (3FFFD-3FFFF) after every Sample Dump it takes (AB8B)
    const limit = Math.min((half + 1) * hw, top < 0x40000 ? 0x3fc00 : 0x80000);
    if (top + len > limit) throw new Error(`Not enough free memory in half ${half ? 'B' : 'A'}: ${Math.max(0, limit - top)} words free, ${len} needed.`);
    status('Making room');
    await readSound(io, n); // the current sound again
    io.send(soundFrame(allocate(all[n], top, len, { rate, loop }), n, true));
    await io.sleep(200);
    await memoryCommand(io, recoverFrame(n), 'recovering the memory');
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
  // a root key is taken only with the positions (30h + n): those of the record just read
  if (rootKey != null) d[46] = Math.max(21, Math.min(108, rootKey));
  io.send(soundFrame(d, n, rootKey != null));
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

// ------------------------------------------------------------------ the whole unit: backup and restore (Prophet2012's
// "Transfer to PC" / "Transfer to Prophet"), with the OS's own memory bookkeeping
/** A preset request answers with the preset that is current, then selects the requested one (FBE7: 532D and 9BC7
 *  mark it for the main loop, F4C1 sends <47>, the current one): asked twice, the second answer is the preset asked
 *  for (Prophet2012 asks twice too: "Select preset %d", then "Get preset %d parameters"). */
export async function readPreset(io, n, ms = 1500) {
  for (let k = 0; k < 2; k++) {
    io.send(requestPreset(n));
    const m = await io.wait((raw) => isPreset(raw), ms);
    if (!m) throw new Error(`Preset ${n + 1} did not answer.`);
    if (k) return presetOf(m);
  }
  return null;
}
export async function readMap(io, n, ms = 1500) {
  io.send(requestMap(n));
  const m = await io.wait((raw) => isMap(raw), ms);
  if (!m) throw new Error(`Map ${n + 1} did not answer.`);
  return mapOf(m);
}
/** A record with its eight memory positions moved so that SBEG = `sbeg` (the relative positions kept). */
export function relocate(d, sbeg) {
  const r = Uint8Array.from(d);
  const delta = sbeg - getAddr(d, 20);
  for (const [o] of ADDRESSES) setAddr(r, o, (getAddr(d, o) + delta) & 0x7ffff);
  return r;
}
const memLen = (d) => getAddr(d, 41) - getAddr(d, 20) + 1;

/** Everything the unit keeps over MIDI: the 16 sound records, 12 presets, 16 maps and the memory of every sampled
 *  sound (SBEG..SFIN, by Sample Dump). opts: {ch, status(text), onProgress(f), cancelled(), samples: true} */
export async function backupAll(io, { ch = 0, status = () => {}, onProgress = () => {}, cancelled = () => false, samples = true } = {}) {
  const sounds = [], presets = [], maps = [], words = [];
  status('Reading the sounds, presets and maps');
  for (let n = 0; n < SOUNDS; n++) sounds[n] = await readSound(io, n);
  for (let n = 0; n < PRESETS; n++) presets[n] = await readPreset(io, n);
  for (let n = 0; n < MAPS; n++) maps[n] = await readMap(io, n);
  const todo = samples ? sounds.map((d, n) => (d[44] & STAT.SAMPLED ? n : -1)).filter((n) => n >= 0) : [];
  const total = todo.reduce((a, n) => a + memLen(sounds[n]), 0) || 1;
  let done = 0;
  for (const n of todo) {
    if (cancelled()) throw new Error('Cancelled');
    status(`Reading the sample of sound ${n + 1}`);
    const r = await sdsReceive(io, n, { ch, cancelled, onProgress: (f) => onProgress((done + f * memLen(sounds[n])) / total) });
    words[n] = r.words;
    done += memLen(sounds[n]);
    sounds[n] = await readSound(io, n); // the Sample Dump request made it current; nothing changed
  }
  onProgress(1);
  return { sounds, presets, maps, words, names: [], settings: null };
}

/**
 * Restore a backup into the unit. Prophet2012 deletes everything, then sends each sound as 30h + n with positions it
 * lays out itself and its sample; it never recovers, so the OS's used count of each half stays 0 after the delete and
 * the next SIZE or recording on the panel allocates over sound 1 (the OS keeps the count only on delete / recover,
 * 525B / 525D). The editor follows the System Exclusive document's recipe for each sampled sound instead: memory
 * given at the top of its half (30h + n), recovered (the count right), the words by Sample Dump, then the backed-up
 * record moved to the new memory (30h + n). Sounds that hold no sample get their settings, root key and map slots on
 * their deleted memory. Then the maps and presets (each selected by its request first), and preset 1 selected.
 * opts: {ch, half (words a memory half: 0x20000 / 0x40000), status, onProgress, cancelled}
 */
export async function restoreAll(io, b, { ch = 0, half = 0x40000, status = () => {}, onProgress = () => {}, cancelled = () => false } = {}) {
  status('Deleting all sample memory');
  await memoryCommand(io, deleteFrame(0x12), 'deleting the memory');
  const top = [0, half];
  const sampled = (n) => b.sounds[n] && b.sounds[n][44] & STAT.SAMPLED && b.words[n]?.length;
  const total = Array.from({ length: SOUNDS }, (_, n) => (sampled(n) ? memLen(b.sounds[n]) : 0)).reduce((a, x) => a + x, 0) || 1;
  let done = 0;
  for (let n = 0; n < SOUNDS; n++) {
    if (cancelled()) throw new Error('Cancelled');
    const src = b.sounds[n];
    if (!src) continue;
    const cur = await readSound(io, n); // it becomes the current sound
    if (!sampled(n)) {
      const d = Uint8Array.from(src);
      d.set(cur.subarray(20, 44), 20);
      d[44] = (src[44] & 0x0f) | (cur[44] & (STAT.NOT_DELETED | STAT.SAMPLED));
      io.send(soundFrame(d, n, true));
      await io.sleep(150);
      continue;
    }
    const hf = halfOf(n);
    const len = memLen(src);
    const limit = (hf + 1) * half;
    if (top[hf] + len > limit) throw new Error(`Sound ${n + 1} does not fit: half ${hf ? 'B' : 'A'} holds ${half} words (choose the memory size on the Samples page).`);
    const words = new Uint16Array(len).fill(0x800);
    words.set(b.words[n].subarray(0, len));
    status(`Sound ${n + 1}: making room`);
    io.send(soundFrame(allocate(cur, top[hf], len, { rate: src[72] }), n, true));
    await io.sleep(200);
    await memoryCommand(io, recoverFrame(n), 'recovering the memory');
    status(`Sound ${n + 1}: sending ${len} words`);
    const period = (RATES.find((r) => r[0] === src[72]) ?? RATES[1])[2];
    const sb = getAddr(src, 20);
    await sdsSend(io, words, { ch, period, loopStart: getAddr(src, 26) - sb, loopEnd: getAddr(src, 29) - sb, cancelled, onProgress: (f) => onProgress((done + f * len) / total) });
    const after = await readSound(io, n);
    const d = relocate(src, getAddr(after, 20));
    if (getAddr(after, 41) > getAddr(d, 41)) setAddr(d, 41, getAddr(after, 41)); // the recovered 1K block's end
    io.send(soundFrame(d, n, true));
    await io.sleep(150);
    top[hf] = getAddr(d, 41) + 1;
    done += len;
  }
  status('Sending the maps and presets');
  for (let n = 0; n < MAPS; n++) if (b.maps[n]) { await readMap(io, n); io.send(mapFrame(b.maps[n], n)); await io.sleep(60); }
  for (let n = 0; n < PRESETS; n++) if (b.presets[n]) { await readPreset(io, n); io.send(presetFrame(b.presets[n], n)); await io.sleep(60); }
  await readPreset(io, 0);
  onProgress(1);
}

/** A sound with its memory (a .p2s file, or one sound of a backup) into sound n: the words (SBEG..SFIN; padded with
 *  silence to the record's memory) sent with the Samples page's flow, then the record moved to the new memory and
 *  sent as 30h + n (its settings, loops, root key and map slots). */
export async function sendSound(io, n, src, words, { ch = 0, status = () => {}, onProgress, cancelled, sounds = null } = {}) {
  const len = memLen(src);
  const w = new Uint16Array(len).fill(0x800);
  w.set(words.subarray(0, len));
  const res = await sendSample(io, n, w, { rate: src[72], ch, status, onProgress, cancelled, sounds });
  const d = relocate(src, getAddr(res.record, 20));
  if (getAddr(res.record, 41) > getAddr(d, 41)) setAddr(d, 41, getAddr(res.record, 41));
  d[44] = (src[44] & 0x0f) | STAT.NOT_DELETED | STAT.SAMPLED;
  status('Setting the sound');
  await readSound(io, n);
  io.send(soundFrame(d, n, true));
  await io.sleep(150);
  return readSound(io, n);
}

// ------------------------------------------------------------------ copies through the unit (Prophet2012's Copy Sound,
// "Copy Parameters to all", the map copy with "Copy Sound Mappings")
/** The analog settings Prophet2012 copies ("Copy Parameters to all", FUN_004b1810): envelopes, filter, velocity
 *  (bytes 0-19) and the velocity sample start (45). */
export const SETTING_BYTES = [...Array.from({ length: 20 }, (_, i) => i), 45];
/** Copy sound `from`'s settings into each of `to` (a dump 00-2F each: the unit keeps their samples and map slots). */
export async function copySettings(io, from, to, { status = () => {} } = {}) {
  const src = await readSound(io, from);
  for (const n of to) {
    if (n === from) continue;
    status(`Sound ${n + 1}`);
    const d = await readSound(io, n);
    for (const o of SETTING_BYTES) d[o] = src[o];
    io.send(soundFrame(d, n));
    await io.sleep(120);
  }
}
/**
 * Copy sound `from` to sound `to`: its settings; with `mapping`, also the loop modes, root key, tuning, rate and the
 * eight map slots (sent as 30h + n with the destination's own positions, just read); with `sample`, its sample too
 * (read by Sample Dump and sent with the Samples page's flow, the loops kept relative to START).
 */
export async function copySound(io, from, to, { mapping = false, sample = false, ch = 0, status = () => {}, onProgress, cancelled } = {}) {
  let src = await readSound(io, from);
  if (sample && src[44] & STAT.SAMPLED) {
    status(`Reading the sample of sound ${from + 1}`);
    const r = await receiveSample(io, from, { ch, cancelled, onProgress: (f) => onProgress?.(f / 2) });
    await sendSample(io, to, r.words, { rate: src[72], loop: r.loop, ch, status, cancelled, onProgress: (f) => onProgress?.(0.5 + f / 2) });
    src = r.record;
  }
  const d = await readSound(io, to);
  for (const o of SETTING_BYTES) d[o] = src[o];
  if (mapping || sample) {
    d[44] = (d[44] & ~0x0f) | (src[44] & 0x0f);
    d[46] = src[46]; d[47] = src[47]; d[72] = src[72];
    d.set(src.subarray(48, 72), 48);
    if (sample) { // the relative positions of START, the loops and END
      const sb = getAddr(src, 23), db = getAddr(d, 23);
      for (const o of [26, 29, 32, 35, 38]) setAddr(d, o, Math.min(getAddr(d, 41), db + getAddr(src, o) - sb));
    }
  }
  io.send(soundFrame(d, to, mapping || sample));
  await io.sleep(150);
  return readSound(io, to);
}
/** Copy map `from` (its scalings) to map `to`; with `mapping` (both maps in the same half), also each of the half's 8
 *  sounds' key mapping in that map (transposition, high key, relative mix: bytes 48 / 56 / 64 + the slot). */
export async function copyMap(io, from, to, { mapping = false, status = () => {} } = {}) {
  const m = await readMap(io, from);
  await readMap(io, to);
  io.send(mapFrame(m, to));
  await io.sleep(80);
  if (!mapping || from >> 3 !== to >> 3) return;
  const a = from & 7, z = to & 7, base = (from >> 3) * 8;
  for (let k = 0; k < 8; k++) {
    status(`Sound ${base + k + 1}`);
    const d = await readSound(io, base + k);
    for (const o of [48, 56, 64]) d[o + z] = d[o + a];
    io.send(soundFrame(d, base + k, true));
    await io.sleep(150);
  }
}

// ------------------------------------------------------------------ Prophet2012's files (read from its code, FUN_0049b310 /
// 0049b4f0, 004aefd0 / 004af410, 004990b0 / 00499440, 00486f40 / 004872d0). Records are kept as the dumps carry them
// (two bytes a byte, low nibble first); words are 12-bit offset binary in 16-bit little-endian.
//   .p2k  "P2K01", 16 sounds x 152, 12 presets x 94, 16 maps x 44, per sound a 32-bit count (SFIN - SBEG when SAMSTAT
//         is not 0, else 0) and that many words from SBEG, 16 names x 255 (NUL-terminated), 34 settings bytes (byte 0:
//         its "Stereo mode")
//   .p2s  one sound: 152 bytes, the 32-bit count, the words, a name of 255 bytes
//   .p2p  one preset: 94 bytes;  .p2m  one map: 44 bytes
const P2K_MAGIC = [0x50, 0x32, 0x4b, 0x30, 0x31]; // "P2K01"
const enc = (d) => Uint8Array.from(encodeBytes(d));
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const nameBytes = (s) => { const b = new Uint8Array(255); const t = String(s ?? '').slice(0, 254); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 0x7f; return b; };
const nameOf = (b) => { let s = ''; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s; };
const p2Count = (d) => (d[44] ? Math.max(0, getAddr(d, 41) - getAddr(d, 20)) : 0);
function wordsBytes(words, count) {
  const out = new Uint8Array(count * 2);
  for (let i = 0; i < count; i++) { const w = words && i < words.length ? words[i] & 0xfff : 0x800; out[2 * i] = w & 0xff; out[2 * i + 1] = w >> 8; }
  return out;
}
const readWords = (b, o, count) => Uint16Array.from({ length: count }, (_, i) => (b[o + 2 * i] | (b[o + 2 * i + 1] << 8)) & 0xfff);
const cat = (parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

export function writeP2k({ sounds, presets, maps, words = [], names = [], settings = null }) {
  const parts = [Uint8Array.from(P2K_MAGIC)];
  for (let n = 0; n < SOUNDS; n++) parts.push(enc(sounds[n] ?? new Uint8Array(SOUND_SIZE)));
  for (let n = 0; n < PRESETS; n++) parts.push(enc(presets[n] ?? new Uint8Array(PRESET_SIZE)));
  for (let n = 0; n < MAPS; n++) parts.push(enc(maps[n] ?? new Uint8Array(MAP_SIZE)));
  for (let n = 0; n < SOUNDS; n++) {
    const c = sounds[n] ? p2Count(sounds[n]) : 0;
    parts.push(Uint8Array.from([c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff, (c >>> 24) & 0xff]), wordsBytes(words[n], c));
  }
  for (let n = 0; n < SOUNDS; n++) parts.push(nameBytes(names[n]));
  parts.push(settings ? Uint8Array.from(settings).subarray(0, 34) : new Uint8Array(34));
  return cat(parts);
}
export function parseP2k(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!P2K_MAGIC.every((c, i) => b[i] === c)) throw new Error('Not a Prophet2012 data file (no "P2K01").');
  let o = 5;
  const take = (n, size) => Array.from({ length: n }, () => { const d = decodeBytes(b, o, size); o += 2 * size; return d; });
  const sounds = take(SOUNDS, SOUND_SIZE), presets = take(PRESETS, PRESET_SIZE), maps = take(MAPS, MAP_SIZE);
  const words = [];
  for (let n = 0; n < SOUNDS; n++) {
    const c = u32(b, o); o += 4;
    if (o + 2 * c > b.length) throw new Error(`The file ends inside sound ${n + 1}'s sample.`);
    words[n] = readWords(b, o, c); o += 2 * c;
  }
  const names = [];
  for (let n = 0; n < SOUNDS; n++) { names.push(o + 255 <= b.length ? nameOf(b.subarray(o, o + 255)) : ''); o += 255; }
  const settings = o + 34 <= b.length ? b.slice(o, o + 34) : null;
  return { sounds, presets, maps, words, names, settings };
}
export const writeP2s = (sound, words, name = '') => {
  const c = p2Count(sound);
  return cat([enc(sound), Uint8Array.from([c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff, (c >>> 24) & 0xff]), wordsBytes(words, c), nameBytes(name)]);
};
export function parseP2s(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 156) throw new Error('Not a Prophet2012 sound file (too short).');
  const sound = decodeBytes(b, 0, SOUND_SIZE);
  const c = u32(b, 152);
  if (156 + 2 * c > b.length) throw new Error('Not a Prophet2012 sound file (the sample is cut short).');
  return { sound, words: readWords(b, 156, c), name: nameOf(b.subarray(156 + 2 * c, 156 + 2 * c + 255)) };
}
export const writeP2p = (preset) => enc(preset.subarray(0, PRESET_SIZE));
export const writeP2m = (map) => enc(map.subarray(0, MAP_SIZE));
export function parseP2p(bytes) { const b = new Uint8Array(bytes); if (b.length !== 2 * PRESET_SIZE) throw new Error('Not a Prophet2012 preset file (94 bytes).'); return decodeBytes(b, 0, PRESET_SIZE); }
export function parseP2m(bytes) { const b = new Uint8Array(bytes); if (b.length !== 2 * MAP_SIZE) throw new Error('Not a Prophet2012 map file (44 bytes).'); return decodeBytes(b, 0, MAP_SIZE); }

// ------------------------------------------------------------------ what a map plays (the OS's own tables)
/**
 * The keys of map m (0-15) as the OS lays them out for a preset (A4F2, then A59F): each sampled sound of the map's
 * half that is in the map (transposition below 58h) marks one key: the note its root plays at + 12 (31 kHz), + 7
 * (42 kHz) or + 24 (16 kHz), or, when its high key is lower, the high key raised to at least the note - 30 / - 35 /
 * - 18 (and to A-1); a later sound takes a key an earlier one marked. Then every key without a mark takes the sound of
 * the next marked key above it. Returns 88 entries for keys 21-108: the sound (0-15) or -1.
 */
export function keyMap(sounds, m) {
  const half = m >> 3, slot = m & 7;
  const t = new Array(88).fill(0xff);
  for (let k = 0; k < 8; k++) {
    const n = half * 8 + k, s = sounds[n];
    if (!s || !(s[44] & STAT.SAMPLED)) continue;
    let high = Math.max(0x15, Math.min(0x6c, s[56 + slot]));
    const tr = s[48 + slot] > 127 ? s[48 + slot] - 256 : s[48 + slot];
    if (tr >= 0x58) continue;
    const note = (tr + s[46]) & 0xff;
    const [off, add] = s[72] === 0x00 ? [-30, 12] : s[72] === 0x01 ? [-35, 7] : [-18, 24];
    const top = (note + add) & 0xff;
    let mark;
    if (top < high) mark = top;
    else {
      let low = (note + off) & 0xff;
      if ((low > 127 ? low - 256 : low) < 0x15) low = 0x15;
      mark = low > high ? low : high;
    }
    if (mark >= 21 && mark <= 108) t[mark - 21] = n;
  }
  let last = 0xff;
  for (let i = 87; i >= 0; i--) { if (t[i] === 0xff) t[i] = last; last = t[i]; }
  return t.map((x) => (x === 0xff ? -1 : x));
}

/** The map's scaling as the OS applies it (A5BF / A67A): for each scaled byte, the map byte times the sound's byte /
 *  128, an overflow (the product 8000h or more) giving the maximum, then clamped to the panel's range for that setting
 *  (the parameter matrix's minimum / maximum, D96E / D9B0). [sound byte, minimum, maximum] by record byte. */
export const SCALED = {
  0: [0, 1, 63], 1: [1, 1, 63], 2: [2, 1, 63], 3: [3, 0, 255], 4: [4, 0, 62], 5: [5, 0, 255],
  6: [6, 1, 63], 7: [7, 1, 63], 8: [8, 1, 63], 9: [9, 0, 255], 10: [10, 0, 62], 11: [11, 0, 255],
  16: [16, 0, 255], 17: [17, 0, 255], 18: [18, 0, 255], 19: [19, 0, 255], 21: [45, 0, 255],
};
/** The 22-byte record a voice plays sound `s` with in map `m` (the OS's table at 5B9E / 5C4E): bytes 0-11 and 16-19 as
 *  the sound's, 12-13 resonance and 14-15 cut-off as words (map x word / 128, at most 3FFF / 7FFF), 20 the sample
 *  status with bit 3 (reverse) set when the map's REVERSE has bit 7 clear (the sound's own bit 3 cleared, A759), 21
 *  the velocity sample start (sound byte 45). */
export function scaledSound(map, s) {
  const r = new Uint8Array(MAP_SIZE);
  for (const [o, [src, lo, hi]] of Object.entries(SCALED)) {
    const p = map[o] * s[src];
    r[o] = p >= 0x8000 ? hi : Math.max(lo, Math.min(hi, p >> 7));
  }
  const word = (m, at, max) => {
    const w = ((m * s[at] + ((m * s[at + 1]) >> 8)) << 1) & 0xffff;
    return Math.min(max, w);
  };
  const res = word(map[12], 12, 0x3fff), cut = word(map[14], 14, 0x7fff);
  r[12] = res >> 8; r[13] = res & 0xff; r[14] = cut >> 8; r[15] = cut & 0xff;
  r[20] = (s[44] & 0xf7) ^ (map[20] & 0x80 ? 0 : 0x08);
  return r;
}

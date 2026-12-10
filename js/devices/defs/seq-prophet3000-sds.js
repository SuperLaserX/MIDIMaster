// Sequential Circuits Prophet 3000 (1987-1988; OS 2.04A, 13 Dec 1988): what travels over MIDI besides notes and
// program changes. From the OS's own code (the system disk's OS image, docs/devices/seq-prophet3000.md) and run in
// an emulator of it (tools/sequential/p3k_emu.py, check_p3000.mjs).
//
// The Prophet 3000 has one System Exclusive message of its own, F0 01 7E (turns its four MIDI receive options on),
// and the Sample Dump Standard, both ways, for the panel's CURRENT RANGE only (the range chosen on its EDIT SOUND
// page, Range/Root; a stereo range is its left channel). Presets, maps, the sample and analog parameters, names and
// the MIDI settings never travel: they live in its memory and on its disks.
//
//   F0 7E cc 03 ss ss F7   dump request: cc and the sample number are not read; the current range is sent.
//   the dump it sends      F0 7E <its channel> 01 xx 00 10 <period> <length> <loop start> <loop end> <type> F7:
//                          xx is a byte the OS never sets (a leftover register: any value; at 80h and above it
//                          breaks the header, so the editor asks again), 16 bits, the period of the range's rate,
//                          length = the range's memory less one word (its block's last word is not sent), the
//                          RELEASE loop relative to the block's first word (sent even when that loop is off), type
//                          00 FORWARD or 01 BACK/FORWARD; then it waits about 3.8 s for an answer: ACK starts the
//                          packets, WAIT holds until the next message, anything else ends it, nothing = open loop.
//                          Packets of 40 words (3 bytes a word, left-justified, offset binary; zeros (8000h) after
//                          the last word); after each it waits about 35 ms: ACK or nothing sends the next, NAK with
//                          the number of the packet just sent sends it again, WAIT holds, anything else ends it.
//   a dump it takes        F0 7E cc 01 ...: the number, channel and period are not read (the range keeps its
//                          rate); it answers ACK 00; the words go into the range's memory from its first word, at
//                          most its memory less one word (a longer sample is cut); a good packet is answered ACK
//                          <next packet's number>, a bad checksum NAK <this number> (then the same packet is taken
//                          again); after the last word it sends CANCEL and stops reading. Formats up to 14 bits are
//                          2 bytes a word, 15 bits and up 3 bytes.
//   F0 7E cc 7F/7E/7D/7C pp F7  ACK / NAK / CANCEL / WAIT.

export const WORDS_PER_PACKET = 40;
/** Sample memory: 1M words of 16 bits in the standard unit (2 MB; the OS probes 2, 3 and 4M words at power-up). */
export const MEMORY_WORDS = 0x100000;

/** The range's rate (its block's byte 2: 0-3, the RECORDING SETUP page's "Rate: 16.0 / 32.0 / 44.1 / 48.0 kHz") and the
 *  period the OS puts in a dump header (its table at 42FE8: 62500, 31250, 22676, 20833 ns). */
export const RATES = [
  { rate: 0, hz: 16000, period: 62500, text: '16.0 kHz' },
  { rate: 1, hz: 32000, period: 31250, text: '32.0 kHz' },
  { rate: 2, hz: 44100, period: 22676, text: '44.1 kHz' },
  { rate: 3, hz: 48000, period: 20833, text: '48.0 kHz' },
];
export const rateOf = (rate) => RATES.find((r) => r.rate === rate) ?? RATES[2];
/** The rate a header's period stands for (the nearest of the four: for headers from the unit, which are exact). */
export function rateFromPeriod(ns) {
  let best = RATES[2];
  for (const r of RATES) if (Math.abs(r.period - ns) < Math.abs(best.period - ns)) best = r;
  return best.rate;
}

/** Loop types: the dump carries the range's RELEASE loop ("Rel. Loop", EDIT RELEASE LOOP): 00 FORWARD, 01 BACK/FORWARD. */
export const LOOP = { FORWARD: 0x00, BACK_FORTH: 0x01, OFF: 0x7f };
export const loopText = (t) => (t === LOOP.FORWARD ? 'FORWARD' : t === LOOP.OFF ? 'no loop' : 'BACK/FORWARD');

const lsb3 = (v) => [v & 0x7f, (v >> 7) & 0x7f, (v >> 14) & 0x7f];
export const sdsRequest = (ch = 0, n = 0) => [0xf0, 0x7e, ch & 0x7f, 0x03, n & 0x7f, (n >> 7) & 0x7f, 0xf7];
export function sdsHeader({ number = 0, bits = 16, period = 22676, length, loopStart = 0, loopEnd = 0, loopType = LOOP.FORWARD, ch = 0 }) {
  return [0xf0, 0x7e, ch & 0x7f, 0x01, number & 0x7f, (number >> 7) & 0x7f, bits & 0x7f, ...lsb3(period), ...lsb3(length), ...lsb3(loopStart), ...lsb3(loopEnd), loopType & 0x7f, 0xf7];
}
export function parseSdsHeader(raw) {
  const r3 = (o) => raw[o] | (raw[o + 1] << 7) | (raw[o + 2] << 14);
  return { ch: raw[2], number: raw[4] | (raw[5] << 7), bits: raw[6], period: r3(7), length: r3(10), loopStart: r3(13), loopEnd: r3(16), loopType: raw[19] };
}
export const isSdsHeader = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x01 && raw.length === 21;
export const isSdsPacket = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x02 && raw.length === 127;
export const isSdsRequest = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x03 && raw.length === 7;
const HS = { 0x7f: 'ack', 0x7e: 'nak', 0x7d: 'cancel', 0x7c: 'wait' };
export const isHandshake = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw.length === 6 && HS[raw[3]] !== undefined;
export const handshakeKind = (raw) => (isHandshake(raw) ? HS[raw[3]] : null);
export const handshake = (kind, packet = 0, ch = 0) => [0xf0, 0x7e, ch & 0x7f, { ack: 0x7f, nak: 0x7e, cancel: 0x7d, wait: 0x7c }[kind], packet & 0x7f, 0xf7];
export const isSds = (raw) => isSdsHeader(raw) || isSdsPacket(raw) || isSdsRequest(raw) || isHandshake(raw);

/** F0 01 7E: the Prophet 3000 turns on its four MIDI receive options (MIDI MESSAGE ENABLE/DISABLE: Preset Select,
 *  Pitch Wheel, Pressure, Midi Cntrlrs); nothing else (the OS acts on the 7E: no F7 needed, one is sent). */
export const OPTIONS_ON = [0xf0, 0x01, 0x7e, 0xf7];
export const isOptionsOn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x7e && (raw.length === 3 || (raw.length === 4 && raw[3] === 0xf7));

/** A 16-bit packet: 40 words, 3 bytes each (the top 7 bits, the next 7, the last 2 in bits 6-5), offset binary
 *  (8000h = silence); silence after the last word, as the OS pads its own. */
export function sdsPacket(words, from, k, ch = 0) {
  const body = [];
  for (let i = 0; i < WORDS_PER_PACKET; i++) {
    const w = from + i < words.length ? words[from + i] & 0xffff : 0x8000;
    body.push((w >> 9) & 0x7f, (w >> 2) & 0x7f, (w << 5) & 0x60);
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
/** The words of a packet as the OS reads them (42F82 / 42F9C): 3 bytes a word for formats of 15 bits and more
 *  (bits 15-9, 8-2, 1-0), 2 bytes for 14 bits and fewer (bits 15-9, 8-2). Offset binary words. */
export function packetWords(raw, bits = 16) {
  const per = bits > 14 ? 3 : 2;
  const out = [];
  for (let i = 5; i + per <= raw.length - 2; i += per) out.push(((raw[i] << 9) | (raw[i + 1] << 2) | (per === 3 ? raw[i + 2] >> 5 : 0)) & 0xffff);
  return out;
}
/** Float samples (-1..1) to 16-bit offset-binary words, and back. */
export const toWords = (f32) => Uint16Array.from(f32, (x) => Math.max(0, Math.min(65535, Math.round((Math.max(-1, Math.min(1, x)) + 1) * 32767.5))));
export const fromWords = (words) => Float32Array.from(words, (w) => (w - 32768) / 32768);
/** About how long a transfer takes: 127 bytes a packet at 3125 bytes a second. */
export const sdsSeconds = (n) => Math.ceil(n / WORDS_PER_PACKET) * 0.041 + 4;

/** The range a header describes (as the unit sends it): its memory, rate, release loop. `length` is the range's memory
 *  less one word: the most a sample sent to it can hold. */
export function rangeFromHeader(h) {
  const r = rateOf(rateFromPeriod(h.period));
  return { length: h.length, rate: r.rate, hz: r.hz, loopStart: h.loopStart, loopEnd: h.loopEnd, loopType: h.loopType === LOOP.FORWARD ? LOOP.FORWARD : LOOP.BACK_FORTH };
}

/** What the OS makes of a sample it takes into a range of `room` words (the header read's length): the words kept
 *  (at most `room`), the range's end point (relative to its first word: the sample's length, or `room` when cut), its
 *  RELEASE loop (relative; clamped only when the sample is cut: a start past the end goes to the first word, an end
 *  past it to the end), the release loop turned on with its direction (FORWARD for type 00, else BACK/FORWARD), the
 *  sustain loop turned off, the start point at the first word; the rate and the rest of the range as they were. */
export function rangeAfterReceive(h, room) {
  const cut = h.length > room;
  const kept = cut ? room : h.length;
  const ls = cut && h.loopStart >= room ? 0 : h.loopStart;
  const le = cut && h.loopEnd > room ? room : h.loopEnd;
  return { kept, start: 0, end: kept, relStart: ls, relEnd: le, releaseLoop: true, forward: h.loopType === 0, sustainLoop: false };
}

/** The header the editor sends: `words` (already fitted to the range), the range's rate, its release loop. The unit
 *  turns the release loop on for every sample it takes (there is no "no loop" in what it reads): without a loop the
 *  editor puts both loop points on the sample's last word. */
export function headerFor(words, { rate = 2, loop = null, ch = 0 } = {}) {
  const len = words.length;
  const lp = loop && loop.end > loop.start ? { start: Math.max(0, Math.min(len - 1, loop.start)), end: Math.max(0, Math.min(len - 1, loop.end)), type: loop.type === LOOP.BACK_FORTH ? LOOP.BACK_FORTH : LOOP.FORWARD } : null;
  const last = Math.max(0, len - 1);
  return sdsHeader({ number: 0, bits: 16, period: rateOf(rate).period, length: len, loopStart: lp ? lp.start : last, loopEnd: lp ? lp.end : last, loopType: lp ? lp.type : LOOP.FORWARD, ch });
}

// ------------------------------------------------------------------ the flows (the editor's side)
// io: { send(bytes), wait(pred, ms) -> Promise<raw | null>, sleep(ms) }: the Samples page (the MIDI port) and
// tools/sequential/check_p3000.mjs (the OS in an emulator) both run these.

/** The OS answers the header it sends within about 100 ms (it polls for the answer between 100 ms delays), and it
 *  swallows a message arriving while it still waits: after a CANCEL the next request waits this long. */
export const AFTER_CANCEL_MS = 250;

/** Ask for the current range and return its header (raw) and the first messages after it, as they come: the header
 *  goes out at once; when the byte the OS leaves unset is 80h or more the header is broken on the way, so a request
 *  with no header within `ms` is cancelled and sent again (`tries` times). */
async function requestHeader(io, { ch = 0, ms = 500, tries = 10 } = {}) {
  for (let t = 0; t < tries; t++) {
    io.send(sdsRequest(ch));
    const h = await io.wait(isSdsHeader, ms);
    if (h) return h;
    io.send(handshake('cancel', 0, ch));
    // a little longer each time, unevenly: the unset byte changes every few ms with the OS's idle loop (about half
    // the time it is 80h or more)
    await io.sleep?.(AFTER_CANCEL_MS + 37 * t + ((t * 13) % 7));
  }
  return null;
}

/** Only the header of the current range (its memory, rate and release loop): the request, the header, then CANCEL
 *  (the unit stops at once). null when nothing answers. */
export async function readHeader(io, { ch = 0, ms = 500, tries = 10 } = {}) {
  const h = await requestHeader(io, { ch, ms, tries });
  if (!h) return null;
  io.send(handshake('cancel', 0, ch));
  await io.sleep?.(AFTER_CANCEL_MS);
  return parseSdsHeader(h);
}

/** Read the current range by Sample Dump: {header, words}. Each packet is answered with ACK (closed loop). */
export async function receiveSample(io, { ch = 0, onProgress, cancelled = () => false } = {}) {
  const h = await requestHeader(io, { ch });
  if (!h) throw new Error('The Prophet 3000 did not answer. Check both MIDI cables, and that a preset with a sample is loaded.');
  const header = parseSdsHeader(h);
  const want = header.length;
  const words = new Uint16Array(want);
  let filled = 0;
  io.send(handshake('ack', 0, ch));
  let first = true;
  while (filled < want) {
    if (cancelled()) { io.send(handshake('cancel', 0, ch)); await io.sleep?.(AFTER_CANCEL_MS); throw new Error('Cancelled'); }
    const p = await io.wait(isSdsPacket, first ? 6000 : 3000);
    if (!p) throw new Error('The sample data stopped arriving.');
    // a damaged packet cannot be asked for again: the unit runs a packet or two ahead of the cable and passes over
    // a NAK of an older one
    if (!sdsPacketOk(p)) { io.send(handshake('cancel', p[4], ch)); await io.sleep?.(AFTER_CANCEL_MS); throw new Error('A packet arrived damaged. Read the range again.'); }
    first = false;
    for (const w of packetWords(p, header.bits)) if (filled < want) words[filled++] = w;
    io.send(handshake('ack', p[4], ch));
    onProgress?.(filled / want);
  }
  return { header, words };
}

/** Send 16-bit offset-binary words into the current range (fit them to the range first: `fitToRange`). The unit
 *  answers the header with ACK, each packet with ACK (NAK: the packet is sent again) and the last one with CANCEL.
 *  Returns {packets, words}. */
export async function sendSample(io, words, { rate = 2, loop = null, ch = 0, onProgress, cancelled = () => false } = {}) {
  io.send(headerFor(words, { rate, loop, ch }));
  let r = await io.wait(isHandshake, 2000);
  if (!r) throw new Error('The Prophet 3000 did not answer the sample. Check both MIDI cables.');
  if (handshakeKind(r) !== 'ack') throw new Error('The Prophet 3000 refused the sample.');
  const packets = Math.ceil(words.length / WORDS_PER_PACKET);
  for (let k = 0; k < packets; k++) {
    if (cancelled()) { io.send(handshake('cancel', k, ch)); throw new Error('Cancelled. The range holds the part sent so far: send the sample again.'); }
    let tries = 0;
    for (;;) {
      io.send(sdsPacket(words, k * WORDS_PER_PACKET, k, ch));
      r = await io.wait(isHandshake, 2000);
      if (!r) throw new Error(`The Prophet 3000 stopped answering after packet ${k + 1} of ${packets}.`);
      if (handshakeKind(r) === 'nak' && ++tries < 3) continue;
      break;
    }
    const kind = handshakeKind(r);
    if (kind === 'cancel') {
      if (k === packets - 1) { onProgress?.(1); return { packets, words: words.length }; }
      return { packets: k + 1, words: Math.min(words.length, (k + 1) * WORDS_PER_PACKET), cut: true };
    }
    if (kind !== 'ack') throw new Error(`The Prophet 3000 did not take packet ${k + 1} (it answered ${kind}).`);
    onProgress?.((k + 1) / packets);
  }
  return { packets, words: words.length };
}

/** Fit float audio to a range: resampled from `fileRate` to the range's rate, cut to its room; the loop (file
 *  frames) moved with it. -> {words, loop, cut} */
export function fitToRange(f32, fileRate, range, loop, resample) {
  const hz = rateOf(range.rate).hz;
  const ratio = hz / fileRate;
  let x = resample(f32, fileRate, hz);
  const cut = x.length > range.length;
  if (cut) x = x.subarray(0, range.length);
  const words = toWords(x);
  let lp = null;
  if (loop && loop.end > loop.start) {
    const s = Math.round(loop.start * ratio), e = Math.min(words.length - 1, Math.round(loop.end * ratio));
    if (e > s && s < words.length) lp = { start: s, end: e, type: loop.type ?? LOOP.FORWARD };
  }
  return { words, loop: lp, cut };
}

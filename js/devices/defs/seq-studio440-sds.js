// Sequential Circuits Studio 440 (1986-1987, OS 2.30 by PointSource, 1992): what travels over MIDI. From the OS's own
// source (the "unreleased v2.21" archive, which is the 2.30 build: its CODE.IMG equals the released v2.30 EPROM;
// SYSEXCL, PERF_MID, SEQ_MIDI, LEVEL6) and run in an emulator of it (tools/sequential/s440_emu.py, check_s440.mjs).
// docs/devices/seq-studio440.md.
//
// The 440 has no System Exclusive messages of its own: its MIDI receiver (SYS_EX_IN, 117D6) takes only the Sample
// Dump Standard's dump request and dump header (and records any SysEx into a sequence while recording). Its 32 sounds'
// settings, kits, sequences and songs live in its memory and on disk only. What the editor exchanges:
//
//   F0 7E cc 03 ss ss F7   dump request: cc = the 440's MIDI IN channel (0-15; CHANNELS screen "IN:"), ss ss the sample
//                          number (0-31 = sounds 1-32, low 7 bits first; the high byte must be 0). The 440 makes it the
//                          current sound and sends it; a deleted sound gets no answer ("Sample not there - can't dump
//                          it" on its screen). Ignored while the sequencer runs.
//   F0 7E cc 01 ...        dump header (21 bytes): the 440 answers WAIT at once, deletes the sound in that slot when
//                          there is one ("Target sound is being deleted..."), then ACK; CANCEL when the sample does not
//                          fit ("Sample too large - unable to rcv"), the number is above 31 ("Sample number is out of
//                          range"; unless its "Rcv samp number" option is "current snd") or the length is 0.
//   F0 7E cc 02 kk <120> xx F7  data packets: ACK after each (after the last word in the last one); the 440 never sends
//                          NAK and ignores the checksum and the packet number. Any status byte in a packet, or a
//                          message other than a packet, ends the receive with CANCEL ("MIDI dump halted by inapprop
//                          data"); its STOP switch does too.
//   F0 7E cc 7F/7E/7D/7C pp F7  ACK / NAK / CANCEL / WAIT: when the 440 sends, ACK or NAK sends the next packet (no
//                          packet is sent again), WAIT holds until another message, CANCEL stops ("MIDI dump halted by
//                          the receiver"); without any answer it waits 2 s after the header and then sends a packet
//                          every 60 ms (open loop); in closed loop it waits up to 2 s for each answer.

export const SOUNDS = 32;
/** Sample memory: 512K words of 12 bits (the OS allocates in 1K-word blocks; FREE_SAM_RAM starts at 200h blocks). */
export const MEMORY_WORDS = 0x80000;
export const WORDS_PER_PACKET = 60;

/** The 440's sample rates (S_RATE 0-2, its RATE screen "16" / "31" / "42" KHz) and the periods its dump header carries
 *  (SAM_PERIOD_TBL, 1208E: 64000, 32000, 24000 ns). */
export const RATES = [
  { rate: 0, hz: 15625, period: 64000, text: '16 KHz' },
  { rate: 1, hz: 31250, period: 32000, text: '31 KHz' },
  { rate: 2, hz: 41667, period: 24000, text: '42 KHz' },
];
/** The rate the 440 gives a received sample (SDS_IN_EXEC: a period of 50000 ns or more is 16 KHz, 28571 ns (6F9Bh) or
 *  more is 31 KHz, anything shorter 42 KHz). */
export const rateFromPeriod = (ns) => (ns >= 50000 ? 0 : ns >= 0x6f9b ? 1 : 2);
export const rateOf = (rate) => RATES.find((r) => r.rate === rate) ?? RATES[1];
/** The 440's rate nearest a file's rate (as it would take that period). */
export const nearestRate = (hz) => rateFromPeriod(Math.round(1e9 / Math.max(1, hz)));

/** SDS loop types and the 440's own LOOP TYPE screen texts. A received loop becomes a release loop: "RELEASE --> -->"
 *  (S_LOOP_TYPE 90h) or "RELEASE <--->" (D0h); 7F or equal loop points: "LOOP OFF" (10h). When it sends, a sustain or
 *  release loop goes out as 00 / 01, LOOP OFF as 7F with both loop points at the end. */
export const LOOP = { FORWARD: 0x00, BACK_FORTH: 0x01, OFF: 0x7f };
export const LOOP_TEXT = { 0x00: '--> --> (forward)', 0x01: '<---> (back and forth)', 0x7f: 'LOOP OFF' };
export const loopText = (t) => LOOP_TEXT[t] ?? `type ${t} (taken as <--->)`;

const lsb3 = (v) => [v & 0x7f, (v >> 7) & 0x7f, (v >> 14) & 0x7f];
export const sdsRequest = (n, ch = 0) => [0xf0, 0x7e, ch & 0x7f, 0x03, n & 0x7f, (n >> 7) & 0x7f, 0xf7];
/** A dump header. length = the number of words (the 440 reads it so and sends it so). */
export function sdsHeader({ number = 0, bits = 12, period = 32000, length, loopStart = 0, loopEnd = 0, loopType = LOOP.FORWARD, ch = 0 }) {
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
/** Any Sample Dump message (on any channel). */
export const isSds = (raw) => isSdsHeader(raw) || isSdsPacket(raw) || isSdsRequest(raw) || isHandshake(raw);

/** A 12-bit packet: 60 words (offset binary 0-FFF, 800h = silence), two bytes each, left-justified (the 440's
 *  SEND_SDS_PACKET: the top 7 bits, then the next 5 and two zero bits); zeros after the last word. */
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
/** The words of a packet in any format, as the 440 keeps them (SDSILRD_20): the top 12 bits (bits below the
 *  header's format masked off), from the first two bytes of each word. */
export function packetWords(raw, bits = 12) {
  const per = Math.max(1, Math.ceil(bits / 7));
  const mask = bits >= 12 ? 0xfff : (0xfff << (12 - bits)) & 0xfff;
  const out = [];
  for (let i = 5; i + per <= 125; i += per) {
    const v = ((raw[i] << 9) | ((raw[i + 1] ?? 0) << 2)) >> 4;
    out.push(v & mask);
  }
  return out;
}
/** Float samples (-1..1) to 12-bit offset-binary words, and back. */
export const toWords = (f32) => Uint16Array.from(f32, (x) => Math.max(0, Math.min(4095, Math.round((Math.max(-1, Math.min(1, x)) + 1) * 2047.5))));
export const fromWords = (words) => Float32Array.from(words, (w) => (w - 2048) / 2048);
/** About how long a transfer takes: 127 bytes a packet at 3125 bytes a second, plus the 440's turn-around. */
export const sdsSeconds = (n) => Math.ceil(n / WORDS_PER_PACKET) * 0.043 + 0.2;

/** The header the editor sends for `words` at the 440's rate `rate` with `loop` ({start, end, type}: type 0 forward,
 *  1 back and forth; null: no loop). */
export function headerFor(n, words, { rate = 1, loop = null, ch = 0 } = {}) {
  const len = words.length;
  const lp = loop && loop.end > loop.start ? { start: Math.max(0, Math.min(len - 1, loop.start)), end: Math.max(0, Math.min(len - 1, loop.end)), type: loop.type === LOOP.BACK_FORTH ? LOOP.BACK_FORTH : LOOP.FORWARD } : null;
  return sdsHeader({ number: n, period: rateOf(rate).period, length: len, loopStart: lp ? lp.start : len - 1, loopEnd: lp ? lp.end : len - 1, loopType: lp ? lp.type : LOOP.OFF, ch });
}

/** What the 440 makes of a header it takes (SDS_IN_EXEC): the rate, the playback end (length - 1, START = the sample's
 *  beginning), the loop points clamped to the end, the loop type byte (S_LOOP_TYPE: 10h LOOP OFF for type 7F or equal
 *  points, 90h "RELEASE --> -->" for 00, D0h "RELEASE <--->" for anything else) in both parameter sets, the 1K-word
 *  blocks it gives the sample, and the name "MIDIdata". */
export function soundFromHeader(h) {
  const end = h.length - 1;
  const ls = Math.min(h.loopStart, end), le = Math.min(h.loopEnd, end);
  const type = h.loopType === 0x7f || ls === le ? 0x10 : h.loopType === 0 ? 0x90 : 0xd0;
  return { rate: rateFromPeriod(h.period), start: 0, end, loopStart: ls, loopEnd: le, loopType: type, blocks: Math.ceil(h.length / 1024), name: 'MIDIdata' };
}
/** The 440's S_LOOP_TYPE byte in words: bit 7 loop on, 6 back and forth, 5 reverse playback, 4 release (else sustain)
 *  loop (its LOOP TYPE and DIRECTION screens). */
export function loopTypeName(b) {
  if (!(b & 0x80)) return 'LOOP OFF';
  return `${b & 0x10 ? 'RELEASE' : 'SUSTAIN'} ${b & 0x40 ? '<--->' : '--> -->'}`;
}

// ------------------------------------------------------------------ the flows (the editor's side)
// io: { send(bytes), wait(pred, ms) -> Promise<raw | null>, sleep(ms) }: the Samples page (the MIDI port) and
// tools/sequential/check_s440.mjs (the 440's OS in an emulator) both run these.

/** Why the 440 refused a header, from its CANCEL (it shows the reason on its screen). */
function refusal(h, words) {
  if (!words) return 'The Studio 440 refused the sample: its length is 0.';
  if (h.number > 31) return 'The Studio 440 refused the sample: the sample number is above 32 ("Sample number is out of range").';
  return 'The Studio 440 refused the sample: it does not fit in its free memory ("Sample too large - unable to rcv"). Delete sounds on the unit to make room.';
}

/** Send 12-bit words into sound n (0-31). Returns {packets, words}. The 440 answers WAIT at once, deletes the sound
 *  already in the slot (seconds), then ACK; each packet is answered with ACK. */
export async function sendSample(io, n, words, { rate = 1, loop = null, ch = 0, onProgress, cancelled = () => false, status = () => {} } = {}) {
  const head = headerFor(n, words, { rate, loop, ch });
  io.send(head);
  let r = await io.wait(isHandshake, 1500);
  if (!r) throw new Error('The Studio 440 did not answer. Check that the MIDI channel here is its MIDI IN channel (SYSTEM MIDI 1, CHANNELS "IN:"), that both MIDI cables are connected and that its sequencer is stopped.');
  if (handshakeKind(r) === 'wait') {
    status('The Studio 440 is making room for the sample');
    r = await io.wait((raw) => isHandshake(raw) && handshakeKind(raw) !== 'wait', 60000);
    if (!r) throw new Error('The Studio 440 did not finish making room (no ACK within a minute).');
  }
  if (handshakeKind(r) === 'cancel') throw new Error(refusal(parseSdsHeader(head), words.length));
  const packets = Math.ceil(words.length / WORDS_PER_PACKET);
  for (let k = 0; k < packets; k++) {
    if (cancelled()) { io.send(handshake('cancel', k, ch)); throw new Error('Cancelled. The Studio 440 keeps the part it received: delete that sound on the unit or send the sample again.'); }
    io.send(sdsPacket(words, k * WORDS_PER_PACKET, k, ch));
    r = await io.wait(isHandshake, 2000);
    if (!r) throw new Error(`The Studio 440 stopped answering after packet ${k + 1} of ${packets}.`);
    if (handshakeKind(r) === 'cancel') throw new Error('The Studio 440 stopped the transfer (its STOP switch, or a message it did not expect).');
    onProgress?.((k + 1) / packets);
  }
  return { packets, words: words.length };
}

/** Read sound n (0-31) by Sample Dump: {header, words}. The 440 sends the current parameter set's START to END
 *  (ALT PARAMS decides which set) with the loop relative to START. Closed loop: each packet is answered with ACK. */
export async function receiveSample(io, n, { ch = 0, onProgress, cancelled = () => false, ms = 1500 } = {}) {
  io.send(sdsRequest(n, ch));
  const h = await io.wait(isSdsHeader, ms);
  if (!h) throw new Error(`Sound ${n + 1} did not answer: it is empty (deleted) on the Studio 440, or the MIDI channel is not its MIDI IN channel.`);
  const header = parseSdsHeader(h);
  const want = header.length;
  const words = new Uint16Array(want);
  let filled = 0;
  io.send(handshake('ack', 0, ch));
  while (filled < want) {
    if (cancelled()) { io.send(handshake('cancel', 0, ch)); throw new Error('Cancelled'); }
    const p = await io.wait(isSdsPacket, 3000);
    if (!p) throw new Error('The sample data stopped arriving.');
    for (const w of packetWords(p, header.bits)) if (filled < want) words[filled++] = w;
    io.send(handshake('ack', p[4], ch));
    onProgress?.(filled / want);
  }
  return { header, words };
}

/** Only the header of sound n (its length, rate and loop): the request, the header, then CANCEL (the 440 shows "MIDI
 *  dump halted by the receiver" and goes on). null when the sound is empty. After its header the 440 reads no MIDI for
 *  about 40 ms (SCAN_SWITCHES waits for 1000 scans with every switch up), then its handshake parser takes everything
 *  waiting, so a request sent before it has left the transfer is lost: the next one waits 150 ms. */
export async function readHeader(io, n, { ch = 0, ms = 600 } = {}) {
  io.send(sdsRequest(n, ch));
  const h = await io.wait(isSdsHeader, ms);
  if (!h) return null;
  io.send(handshake('cancel', 0, ch));
  await io.sleep?.(150);
  return parseSdsHeader(h);
}

// Sequential Circuits Studio 440 (1986-1987): a 12-bit sampling drum machine and sequencer (32 sounds in 512K words,
// 8 pads in 4 user kits and 4 preset banks, a pattern / song sequencer with SMPTE, a 3.5" disk and SCSI).
// OS 2.30 (PointSource, 1992), 2.20 (PointSource, with Sample Dump) and 2.10 (Sequential, 1988).
//
// The 440 has no System Exclusive of its own: over MIDI it sends and takes its samples by the Sample Dump Standard
// (OS 2.13 and later; 2.10 has none), plays its pads and sounds from notes (pad keys, pitch keys, mapped mode), takes
// program changes 1-16 (its MIDI programs: the two kits on the keys and the controller routings), mod wheel, breath,
// foot, volume, hold pedal and pressure, and records any SysEx into a sequence. Its sounds' settings (envelopes,
// filter, tuning, loop and start points, names), kits, sequences, songs and system settings live in its memory and on
// disk only: no message reads or writes them (docs/devices/seq-studio440.md, "Not over MIDI", with the evidence).
// Everything here is from the OS's own source (the 2.30 build) and was run through the OS in an emulator
// (tools/sequential/s440_emu.py, check_s440.mjs).
import * as S from './seq-studio440-sds.js';

export * from './seq-studio440-sds.js';

/** The 440 numbers its sounds 1-32 ("Rcvng sample #12"; "#12" on its screens). */
export const soundName = (n) => `Sound ${n + 1}`;

// ------------------------------------------------------------------ the pads (PERF_MID, SEQ_MIDI)
/** MIDI keys 35-60 (POLY / OMNI mode) and the pads they play (KEY_CONV_TBL, 3AB4 in 2.30: 0-7 the left kit's PAD1-8, 8-15 the
 *  right kit's). Key 61 toggles ALT PARAMS; keys 65-96 are the 32 pitch keys (a held pitch key plays the pad keys at
 *  that pitch, 0-31); keys below 35 and 62-64 are ignored. */
export const KEY_PADS = [0, 0, 7, 1, 7, 1, 2, 5, 2, 5, 3, 4, 3, 8, 6, 9, 6, 10, 11, 11, 12, 12, 13, 13, 14, 15];
export const FIRST_PAD_KEY = 35;
export const ALT_PARAMS_KEY = 61;
export const FIRST_PITCH_KEY = 65;
/** The keys the 440 sends for a pad hit (PAD_CONV_TBL, 425C in XMIT_LIVE, 41F4): left kit PAD1-8, right kit PAD1-8; the
 *  pitch key (65 + pitch) goes first. */
export const PAD_SEND_KEYS = [[36, 40, 43, 47, 46, 44, 49, 39], [48, 50, 52, 53, 55, 57, 59, 60]];
/** Every key that plays pad p (0-7) of side s (0 left, 1 right). */
export const keysOfPad = (s, p) => KEY_PADS.map((pad, i) => (pad === s * 8 + p ? FIRST_PAD_KEY + i : -1)).filter((k) => k >= 0);
/** Kits and banks as the 440 names them (its PROG screen "L:x R:x" from "1234ABCD"; KT:1-4 user kits, BK:A-D preset
 *  banks): a preset bank plays sounds in order (bank A PAD1-8 = sounds 1-8 ... bank D = 25-32); a user kit's sounds are
 *  set on the unit (at power-up kit 1 holds 1a-8a, the ALT PARAMS versions, and so on). */
export const KITS = ['1', '2', '3', '4', 'A', 'B', 'C', 'D'];
export const kitText = (k) => (k < 4 ? `KT:${KITS[k]}` : `BK:${KITS[k]}`);
export function padSound(kit, pad) {
  const n = (kit % 4) * 8 + pad + 1;
  return kit >= 4 ? `#${n}` : `#${n}a (at power-up)`;
}

// ------------------------------------------------------------------ the cue message the 440 sends
/** F0 01 10 ss vv pp aa ll F7: sent to the SMPTE board's MIDI out on every live pad hit while the transport is stopped
 *  (XMIT_LIVE -> TRY_MTC, SEQ_MIDI; the 6803 passes a SysEx from the 68000 straight out): ss = sound 0-63 (n * 2, + 1
 *  for the ALT PARAMS version: "1A"-"32B" in the source's cue list), velocity, pitch 0-31, pan 0-31, level 0-31. For a
 *  cue-sheet program to record. */
export const isCue = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x10 && raw.length === 9;
export const cueText = (raw) => `Studio 440 pad hit: sound ${(raw[3] >> 1) + 1}${raw[3] & 1 ? 'a' : ''}, velocity ${raw[4]}, pitch ${raw[5]}, pan ${raw[6]}, level ${raw[7]}`;

// ------------------------------------------------------------------ Branch Library items
/** One item a sample: its header and the packets after it. */
function sampleItems(msgs) {
  const out = [];
  let cur = null;
  msgs.forEach((m, i) => {
    if (S.isSdsHeader(m)) {
      const h = S.parseSdsHeader(m);
      const r = S.rateOf(S.rateFromPeriod(h.period));
      cur = { key: String(i), label: `${h.number < 32 ? soundName(h.number) : `Sample ${h.number + 1}`}: ${h.length} words (${(h.length / r.hz).toFixed(2)} s, ${r.text}), ${h.loopType === S.LOOP.OFF ? 'no loop' : `loop ${h.loopStart}-${h.loopEnd}`}`, name: '', msgs: [m] };
      out.push(cur);
    } else if (S.isSdsPacket(m) && cur) cur.msgs.push(m);
    else if (isCue(m)) out.push({ key: String(i), label: cueText(m), name: '', msgs: [m] });
  });
  return out;
}

// ------------------------------------------------------------------ demo mode (answers as the OS does)
function simulate() {
  const tone = (n, len) => Uint16Array.from({ length: len }, (_, i) => (2048 + Math.round(1400 * Math.sin((i * (n + 2) * Math.PI) / 50) * Math.exp(-i / (len * 0.6)))) & 0xfff);
  const st = {
    ch: 0,
    sounds: Array.from({ length: S.SOUNDS }, (_, n) => (n < 6 ? { words: tone(n, 3000 + n * 700), rate: n % 3, loopStart: 1000, loopEnd: 2500 + n * 100, loopType: n % 2 ? 0x90 : 0x10 } : null)),
    rx: null,
  };
  const used = () => st.sounds.reduce((a, s) => a + (s ? Math.ceil(s.words.length / 1024) : 0), 0);
  const hs = (kind) => S.handshake(kind, 0, st.ch);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) return [];
      if (b[0] !== 0xf0) return [];
      if (b[1] !== 0x7e || b[2] !== st.ch) return []; // no SysEx of its own, no identity reply; Sample Dump on its channel only
      if (S.isSdsRequest(b)) { // header and every packet (the 440 goes open loop when nobody answers)
        const n = b[4] | (b[5] << 7);
        const s = n < 32 ? st.sounds[n] : null;
        if (!s) return [];
        const len = s.words.length;
        const on = s.loopType & 0x80;
        const out = [S.sdsHeader({ number: n, period: S.rateOf(s.rate).period, length: len, loopStart: on ? s.loopStart : len - 1, loopEnd: on ? s.loopEnd : len - 1, loopType: on ? (s.loopType & 0x40 ? 1 : 0) : 0x7f, ch: st.ch })];
        for (let k = 0; k * S.WORDS_PER_PACKET < len; k++) out.push(S.sdsPacket(s.words, k * S.WORDS_PER_PACKET, k, st.ch));
        return out;
      }
      if (S.isSdsHeader(b)) {
        const h = S.parseSdsHeader(b);
        if (h.number > 31 || !h.length) return [hs('cancel')];
        const old = st.sounds[h.number];
        if (used() - (old ? Math.ceil(old.words.length / 1024) : 0) + Math.ceil(h.length / 1024) > 512) return [hs('cancel')];
        st.rx = { h, words: new Uint16Array(h.length), filled: 0 };
        return [hs('wait'), hs('ack')];
      }
      if (S.isSdsPacket(b) && st.rx) {
        for (const w of S.packetWords(b, st.rx.h.bits)) if (st.rx.filled < st.rx.words.length) st.rx.words[st.rx.filled++] = w;
        if (st.rx.filled >= st.rx.words.length) {
          const snd = S.soundFromHeader(st.rx.h);
          st.sounds[st.rx.h.number] = { words: st.rx.words, rate: snd.rate, loopStart: snd.loopStart, loopEnd: snd.loopEnd, loopType: snd.loopType };
          st.rx = null;
        }
        return [S.handshake('ack', b[4], st.ch)];
      }
      if (S.handshakeKind(b) === 'cancel') st.rx = null;
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const SAMPLE_STEP_TIMEOUT = 1500; // a deleted sound gets no answer: the request is answered at once when it is there
export default {
  simulate,
  unitSetup: [
    { name: 'IN TO', value: 'SOUNDS', where: 'SYSTEM MIDI 1', need: 'playing the pads and MIDI programs from here.', more: 'The 440 goes back to SEQUENCER at every power-on.' },
    { name: 'MIDI MODE', value: 'POLY or OMNI', where: 'SYSTEM MIDI 1', need: 'playing the pads and MIDI programs from here.' },
  ],
  coverage: 'Reads and sends the Studio 440\'s 32 samples (WAV / AIFF or Head Library samples at 16, 31 or 42 KHz in 12 bits, with their loop) by Sample Dump as its OS does, plays its pads, pitch keys and MIDI programs, and keeps every sample in the Branch Library. Its sounds\' settings, kits, sequences and songs are not over MIDI (the unit and its disks only). Checked by running its v2.30 OS in an emulator.',
  // the editor's own Samples page replaces the generic Sample Dump page (js/devices/generic/module.js)
  sds: false,
  // its own message: the pad-hit cue (the samples are universal Sample Dump messages, kept as WAV samples instead)
  recognise: (raw) => isCue(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x10,
  isRequest: (raw) => S.isSdsRequest(raw),
  describe: (raw) => {
    if (isCue(raw)) return cueText(raw);
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e) return null;
    if (S.isSdsRequest(raw)) { const n = raw[4] | (raw[5] << 7); return `Studio 440 Sample Dump request: ${n < 32 ? soundName(n) : `sample ${n + 1} (not answered: above 32)`}`; }
    if (S.isSdsHeader(raw)) { const h = S.parseSdsHeader(raw); return `Sample Dump header: ${h.number < 32 ? soundName(h.number) : `sample ${h.number + 1}`}, ${h.length} words, ${S.rateOf(S.rateFromPeriod(h.period)).text}, ${S.loopText(h.loopType)}`; }
    if (S.isSdsPacket(raw)) return `Sample Dump packet ${raw[4]}`;
    if (S.isHandshake(raw)) return `Sample Dump ${S.handshakeKind(raw).toUpperCase()} (packet ${raw[4]})`;
    return null;
  },
  libraryItems: (msgs) => sampleItems(msgs),
  // the complete dump: every sound by Sample Dump; nobody answers its packets, so the 440 waits 2 s and then sends one
  // every 60 ms (about 1000 words a second; a full memory, 512K words, about 9 minutes)
  fullDump: Array.from({ length: S.SOUNDS }, (_, n) => ({
    // gap: the 440 leaves a transfer 60 ms after its last packet and swallows what comes meanwhile
    label: soundName(n), bytes: (ctx) => S.sdsRequest(n, ctx.channel), timeout: SAMPLE_STEP_TIMEOUT, quiet: 2600, seconds: 4, gap: 300,
    silentOk: true, entry: 'Samples',
    accept: (raw) => S.isSdsHeader(raw) || S.isSdsPacket(raw),
    expect: (got) => { const h = got.find(S.isSdsHeader); return !!h && got.filter(S.isSdsPacket).length * S.WORDS_PER_PACKET >= S.parseSdsHeader(h).length; },
  })),
  fullDumpPace: 'The 440 sends its samples without handshakes here: about 1000 words a second (a full memory takes about 9 minutes). Deleted sounds do not answer.',
  requests: Array.from({ length: S.SOUNDS }, (_, n) => ({ label: `${soundName(n)} (Sample Dump)`, bytes: (ctx) => S.sdsRequest(n, ctx.channel), needs: 'reply' })),
  // a sample sent back: on the 440's MIDI IN channel, each message after the answer to the one before (WAIT while it
  // makes room, then ACK; ACK after each packet)
  rewriteOnSend: (bytes, ctx) => {
    if (!(S.isSdsHeader(bytes) || S.isSdsPacket(bytes)) || bytes[2] === (ctx?.channel ?? 0)) return null;
    const m = Array.from(bytes);
    m[2] = ctx.channel & 0x7f;
    if (S.isSdsPacket(m)) { let x = 0; for (let i = 1; i < m.length - 2; i++) x ^= m[i]; m[m.length - 2] = x & 0x7f; }
    return [m];
  },
  awaitOnSend: (bytes) => {
    if (S.isSdsHeader(bytes)) return { answer: (raw) => S.isHandshake(raw) && S.handshakeKind(raw) !== 'wait', ok: (raw) => S.handshakeKind(raw) === 'ack', timeout: 60000 };
    if (S.isSdsPacket(bytes)) return { answer: (raw) => S.isHandshake(raw), ok: (raw) => S.handshakeKind(raw) === 'ack', timeout: 3000 };
    return null;
  },
  pages: [
    {
      key: 's440-samples', label: 'Samples', icon: '∿',
      view: (root, g) => {
        let v = null;
        import('./seq-studio440-samples.js').then((m) => { v = m.samplesPage(root, g); }).catch((err) => g.error(err, 'Samples page'));
        return { destroy: () => v?.destroy?.() };
      },
    },
    {
      key: 's440-pads', label: 'Pads', icon: '▦',
      view: (root, g) => {
        let v = null;
        import('./seq-studio440-pads.js').then((m) => { v = m.padsPage(root, g); }).catch((err) => g.error(err, 'Pads page'));
        return { destroy: () => v?.destroy?.() };
      },
    },
  ],
  objects: [],
};

export const _test = { simulate, sampleItems };

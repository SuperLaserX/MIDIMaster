// Sequential Circuits Prophet 3000 (1987-1988): a 16-bit stereo sampler, 8 voices, 2 MB of sample memory, 16 / 32 /
// 44.1 / 48 kHz, a remote control panel; its OS loads from floppy (OS 2.04A, 13 Dec 1988, the last on file).
//
// Over MIDI it plays its presets from notes (Modes 1 / 3 / 4), takes program changes 1-128 (preset select), pitch
// bend, pressure and a few controllers (64 its release switch, 7 volume, two assignable ones, 123 all notes off, 125 /
// 127 / 126 Mode 1 / 3 / 4), one System Exclusive message of its own (F0 01 7E: its four receive options on) and the
// Sample Dump Standard both ways for the panel's current range. Its presets, maps, sample and analog parameters,
// names and MIDI settings never travel: they live in its memory and on its disks. Everything here is from the OS's own
// code and was run through it in an emulator (tools/sequential/p3k_emu.py, check_p3000.mjs);
// docs/devices/seq-prophet3000.md.
import * as S from './seq-prophet3000-sds.js';

export * from './seq-prophet3000-sds.js';

/** Presets 1-128: program change 0-127 (the OS adds one: 43532). Names never travel (disk only). */
export const PRESETS = 128;
export const presetLabel = (n) => `Preset ${n + 1}`;
/** The MIDI modes and the controllers that select them (any value; 43404): the MIDI MAIN page's Mode. */
export const MODES = [
  { cc: 125, mode: 1, text: 'Mode 1 (Omni)', help: 'Plays the current preset from every MIDI channel.' },
  { cc: 127, mode: 3, text: 'Mode 3 (Poly)', help: 'Plays the current preset from the base channel only.' },
  { cc: 126, mode: 4, text: 'Mode 4 (Multi)', help: 'Each MIDI channel plays the preset and voices set for it on the unit (MIDI MODE 4 - MULTI ROUTING). The unit then listens only on the channels that table uses: with an empty table it ignores every note and controller, Mode messages included, until its mode is changed on its panel.' },
];
export const modeMessage = (m, ch = 0) => [0xb0 | (ch & 15), m.cc, 0];
export const ALL_NOTES_OFF = (ch = 0) => [0xb0 | (ch & 15), 123, 0];
/** CC 64: the release switch (the envelopes' second release rate while the value has bit 6 set: 433E8). */
export const releaseSwitch = (on, ch = 0) => [0xb0 | (ch & 15), 64, on ? 127 : 0];

const DESC_OPTIONS = 'Prophet 3000: turn on Preset Select, Pitch Wheel, Pressure and Midi Cntrlrs (MIDI MESSAGE ENABLE/DISABLE)';

/** A header the unit sent is a range only when its period is one of its four rates (with no preset loaded the OS still
 *  answers, from an empty pointer: nonsense). */
export const validHeader = (h) => !!h && S.RATES.some((r) => r.period === h.period) && h.length > 0;

function headerText(h) {
  const r = S.rateOf(S.rateFromPeriod(h.period));
  return `${h.length} words (${(h.length / r.hz).toFixed(2)} s, ${r.text}), release loop ${h.loopStart}-${h.loopEnd} ${S.loopText(h.loopType)}`;
}

// ------------------------------------------------------------------ Branch Library items
/** One item a sample: its header and the packets after it. */
function sampleItems(msgs) {
  const out = [];
  let cur = null;
  msgs.forEach((m, i) => {
    if (S.isSdsHeader(m)) {
      cur = { key: String(i), label: `Current range: ${headerText(S.parseSdsHeader(m))}`, name: '', msgs: [m] };
      out.push(cur);
    } else if (S.isSdsPacket(m) && cur) cur.msgs.push(m);
  });
  return out;
}

// ------------------------------------------------------------------ demo mode (answers as the OS does)
function simulate() {
  const len = 22050;
  const words = Uint16Array.from({ length: len }, (_, i) => (32768 + Math.round(20000 * Math.sin((i * 2 * Math.PI * 220) / 44100) * Math.exp(-i / 15000))) & 0xffff);
  const st = { ch: 0, range: { words, rate: 2, relStart: 11025, relEnd: 22000, forward: true }, rx: null, preset: 0, mode: 1, options: true };
  const hs = (kind, k = 0) => S.handshake(kind, k, st.ch);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) { if (st.options) st.preset = b[1] & 0x7f; return []; }
      if ((b[0] & 0xf0) === 0xb0) { const m = MODES.find((x) => x.cc === b[1]); if (m) st.mode = m.mode; return []; }
      if (b[0] !== 0xf0) return [];
      if (S.isOptionsOn(b)) { st.options = true; return []; }
      if (b[1] !== 0x7e) return [];
      if (S.isSdsRequest(b)) {
        const rg = st.range;
        const n = rg.words.length - 1;
        const out = [S.sdsHeader({ number: 0x58, period: S.rateOf(rg.rate).period, length: n, loopStart: rg.relStart, loopEnd: rg.relEnd, loopType: rg.forward ? 0 : 1, ch: st.ch })];
        for (let k = 0; k * S.WORDS_PER_PACKET < n; k++) out.push(S.sdsPacket(rg.words.subarray(0, n), k * S.WORDS_PER_PACKET, k, st.ch));
        return out;
      }
      if (S.isSdsHeader(b)) {
        st.rx = { h: S.parseSdsHeader(b), filled: 0, room: st.range.words.length - 1 };
        return [hs('ack', 0)];
      }
      if (S.isSdsPacket(b) && st.rx) {
        const rx = st.rx;
        const want = Math.min(rx.h.length, rx.room);
        for (const w of S.packetWords(b, rx.h.bits)) if (rx.filled < want) st.range.words[rx.filled++] = w;
        if (rx.filled >= want) {
          const a = S.rangeAfterReceive(rx.h, rx.room);
          Object.assign(st.range, { relStart: a.relStart, relEnd: a.relEnd, forward: a.forward });
          st.rx = null;
          return [hs('cancel', b[4])];
        }
        return [hs('ack', (b[4] + 1) & 0x7f)];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const dumpSeen = { header: false }; // the complete dump's step: whether its header came (packets count only after it)
export default {
  simulate,
  unitSetup: [
    { name: 'MIDI MODE 4 - MULTI ROUTING', value: 'a channel for each part', where: 'MIDI (or MASTER), then MODE-4: page p92', need: 'Mode 4 (Multi).', more: 'Set it before choosing Mode 4: with an empty table the unit ignores MIDI until its mode is changed on the panel.' },
  ],
  coverage: 'Reads and sends the Prophet 3000\'s current range (WAV / AIFF or Head Library samples fitted to the range\'s own rate and length, 16 bits, with a release loop) by Sample Dump as its OS does, selects presets 1-128 by program change, sets its MIDI mode and turns its MIDI receive options on; the range is kept in the Branch Library. Presets, maps, sample settings and names stay on the unit and its disks. Checked by running its OS 2.04A in an emulator.',
  // the editor's own Samples page replaces the generic Sample Dump page (js/devices/generic/module.js)
  sds: false,
  // its own message: F0 01 7E (a command: never data, so also a "request" that imports leave out)
  recognise: (raw) => S.isOptionsOn(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x7e,
  isRequest: (raw) => S.isSdsRequest(raw) || S.isOptionsOn(raw),
  describe: (raw) => {
    if (S.isOptionsOn(raw)) return DESC_OPTIONS;
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e) return null;
    if (S.isSdsRequest(raw)) return 'Prophet 3000 Sample Dump request: the current range (the number is not read)';
    if (S.isSdsHeader(raw)) return `Sample Dump header: ${headerText(S.parseSdsHeader(raw))}`;
    if (S.isSdsPacket(raw)) return `Sample Dump packet ${raw[4]}`;
    if (S.isHandshake(raw)) return `Sample Dump ${S.handshakeKind(raw).toUpperCase()} (packet ${raw[4]})`;
    return null;
  },
  libraryItems: (msgs) => sampleItems(msgs),
  // the complete dump: the current range is all the unit can be asked for. Nobody answers its packets here, so it
  // waits about 3.8 s and then sends them open loop (about 1000 words a second)
  // A header the OS breaks (its unset byte at 80h or more: about half the time) leaves packets without a header:
  // they are not taken, and the request goes out again after a CANCEL that ends the dump the OS is waiting to send
  // (a CANCEL with nothing pending is ignored).
  fullDump: [{
    label: 'Current range', bytes: (ctx) => { dumpSeen.header = false; return [S.handshake('cancel', 0, ctx.channel), S.sdsRequest(ctx.channel)]; }, timeout: 1200, retry: 9, quiet: 5000, seconds: 30, gap: 300,
    accept: (raw) => { if (S.isSdsHeader(raw)) { dumpSeen.header = true; return true; } return dumpSeen.header && S.isSdsPacket(raw); },
    expect: (got) => { const h = got.find(S.isSdsHeader); return !!h && got.filter(S.isSdsPacket).length * S.WORDS_PER_PACKET >= S.parseSdsHeader(h).length; },
  }],
  fullDumpPace: 'Only the current range can be asked for (choose it on the unit: EDIT, SOUND, Range/Root); presets, other ranges and settings are on its disks only. It sends about 1000 words a second, after a wait of about 4 seconds.',
  requests: [{ label: 'Current range (Sample Dump)', bytes: (ctx) => S.sdsRequest(ctx.channel), needs: 'reply' }],
  // a stored sample sent back: each message after the answer to the one before (ACK after the header and each
  // packet; CANCEL after the last word)
  awaitOnSend: (bytes) => {
    if (S.isSdsHeader(bytes)) return { answer: (raw) => S.isHandshake(raw), ok: (raw) => S.handshakeKind(raw) === 'ack', timeout: 3000 };
    if (S.isSdsPacket(bytes)) return { answer: (raw) => S.isHandshake(raw), ok: (raw) => S.handshakeKind(raw) !== 'nak', timeout: 3000 };
    return null;
  },
  pages: [
    {
      key: 'p3k-samples', label: 'Samples', icon: '∿',
      view: (root, g) => {
        let v = null;
        import('./seq-prophet3000-samples.js').then((m) => { v = m.samplesPage(root, g); }).catch((err) => g.error(err, 'Samples page'));
        return { destroy: () => v?.destroy?.() };
      },
    },
    {
      key: 'p3k-presets', label: 'Presets', icon: '▤',
      view: (root, g) => {
        let v = null;
        import('./seq-prophet3000-presets.js').then((m) => { v = m.presetsPage(root, g); }).catch((err) => g.error(err, 'Presets page'));
        return { destroy: () => v?.destroy?.() };
      },
    },
  ],
  objects: [],
};

export const _test = { simulate, sampleItems, headerText };

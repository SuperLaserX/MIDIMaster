// The classic Korg TRITON design: SysEx messages, the unit's mode, asking and the MIDI connection, as each OS's parser
// reads them (Rack 1.5.2: 0x0059756C, re/korg/triton/work/rack_notes.txt; TRITON 2.5.3: 0x005A0FCC; TRITON STUDIO 2.0.2:
// 0x0C2315CC; TRITON Extreme 1.0.6), which wins over Korg's MIDI Implementations where they differ. docs/devices/
// korg-triton-rack.md, korg-triton.md, korg-triton-studio.md, korg-triton-extreme.md.
//
// F0 42 3g 50 ff ... F7 (g: the global channel). Requests and their dumps:
//   12 mode -> 42 mode, option (bit 0: EXB-MOSS), setup 1 (Note Receive, MIDI Clock), setup 2 (Memory Protect)
//   10 00 current program -> 40 t (t 0: 540 bytes, 1: an EXB-MOSS program, 604)      19 00 current combination -> 49 00
//   1C kb n 00 programs -> 4C v kb n (kb = kind | bank; kind 0 all, 10h a bank, 20h one; banks 0-4 A-E, 5 F, 6-13 EXB)
//   1D kb n 00 combinations -> 4D 00 kb n (banks 0-4 A-E, 5-12 EXB A-H)
//   18 00 the multis -> 48 00 size4 (the whole multi memory: korg-triton-seq.js)     0E 00 global -> 51 00
//   0D kind n 00 drum kits -> 52 kind n 00 (kind 0: 0-63, 2: 0-143, 1: one, 10h: + 128)
//   34 kind msb lsb arpeggio patterns -> 69 (kind 0: 0-231, 20h: 0-327, 40h: one)     0F 00 all data -> 50
//   11 bank n / 1A bank n: write the current program / combination -> 21 done, 22 error
//   4E mode -> 23     41 mode 00 group 00 index vh vl parameter change (in the unit's mode, else 24 02)
//   53 kit key msb index vh vl drum kit key (Global mode)     6D ab msb lsb step tone 00 index vh vl arpeggio pattern
// The TRITON STUDIO: a kind for its own sizes (1C / 4C / 1D / 4D 30h all banks, 34 / 69 60h 507 patterns, 0E / 51 and 0F
// / 50 1: kind 0 is the TRITON's layout), and its songs in three messages, which its MIDI Implementation leaves out:
//   6E 00 01 7F (more follows), 48 or 50, 6F 00 size4: each song's 484 further bytes, in the order of the song list
// A 48 or 50 with no 6E just before it is taken too, and every song then gets those bytes at their defaults.
// The TRITON Extreme as the STUDIO, with its 6E 00 kind: 1 a 6F follows the 48 or 50, 2 the dump that comes next (40, 49, 4C,
// 4D, 48, 50) has Valve Force settings. Without a kind 2 just before it the OS puts its defaults over that dump's; any other
// message between them undoes it. A song dump: 6E 2, 6E 1, 48 or 50, 6F.
// The KARMA (family 5D): the same messages; its program, combination, sequencer and all data dumps are 72, 73, 74 and 75, and
// this code takes them for 4C, 4D, 48 and 50 with the records in the editor's layout (korg-karma-codec.js). Its own:
//   38 kind bank n user GEs -> 6E kind bank n 00 data and checksum (kind 0 a bank of 32, 1 one, 2 the templates; not in its MIDI
//   Implementation)     3A 00 msb lsb 00 a GE's name and its 16 parameters' names and ranges -> 71
// It has no arpeggio patterns (34, 69, 6D) and does not take 41 in Global mode. docs/devices/korg-karma.md.
// Answers: 23 load completed, 24 load error, 26 format error. Data 7-in-8 packed; values 14-bit two's complement.

import { pack, unpack } from './korg-microx-midi.js';
import { banksFor, perModel, TRITON_RACK } from './korg-triton-model.js';

export { pack, unpack };

/** The messages, the unit's state and the connection of a model. */
export const midiFor = perModel((MODEL) => {
  const { bankSelect, combiBankSelect, ALL_BANKS, COMBI_BANKS } = banksFor(MODEL);
  const W = MODEL.words;
  const FAMILY = MODEL.family;
  /** The KARMA's own numbers and records; a TRITON's as they are. */
  const K = MODEL.karma;
  const wireFn = K ? K.fnToWire : (f) => f;
  const ownFn = K ? K.fnFromWire : (f) => f;
  const toWire = K ? K.dumpToWire : (_f, _a, _kb, d) => d;
  
  const MODES = { 0: 'Combi Play', 1: 'Combi Edit', 2: 'Prog Play', 3: 'Prog Edit', 4: MODEL.cues ? 'Sequencer' : 'Multi', 5: MODEL.cues ? 'Song Play' : 'Demo/SNG', 6: 'Sampling', 7: 'Global', 8: MODEL.fileMode };
  const GLOBAL_MODE = 7;
  /** Whether the model is one whose songs come in three messages (the STUDIO, the Extreme). */
  const THREE = !!MODEL.songExtra;
  const OWN_KIND = THREE ? 1 : 0;
  const KIND = { all: THREE ? 0x30 : 0, bank: 0x10, one: 0x20 };
  const ARPS_KIND = THREE ? 0x60 : MODEL.exb ? 0x20 : 0;

  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const v14 = (v) => [(v >> 7) & 0x7f, v & 0x7f];
  const s14 = (hi, lo) => { const v = (hi << 7) | lo; return v & 0x2000 ? v - 0x4000 : v; };
  const size4 = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ch(ctx), FAMILY, wireFn(f)];
  /** The kind byte and number of one drum kit (bit 7 of the number in bit 4 of the kind). */
  const oneKit = (n) => [1 | ((n >> 7) << 4), n & 0x7f];

  const msg = Object.freeze({
    modeRequest: (ctx) => [...hdr(ctx, 0x12), 0xf7],
    mode: (ctx, m) => [...hdr(ctx, 0x4e), m, 0xf7],
    programRequest: (ctx) => [...hdr(ctx, 0x10), 0, 0xf7],
    combiRequest: (ctx) => [...hdr(ctx, 0x19), 0, 0xf7],
    globalRequest: (ctx) => [...hdr(ctx, 0x0e), OWN_KIND, 0xf7],
    allDataRequest: (ctx) => [...hdr(ctx, 0x0f), OWN_KIND, 0xf7],
    seqRequest: (ctx) => [...hdr(ctx, 0x18), 0, 0xf7],
    programsRequest: (ctx, kind, bank, n = 0) => [...hdr(ctx, 0x1c), kind | bank, n, 0, 0xf7],
    combisRequest: (ctx, kind, bank, n = 0) => [...hdr(ctx, 0x1d), kind | bank, n, 0, 0xf7],
    kitRequest: (ctx, n) => [...hdr(ctx, 0x0d), ...oneKit(n), 0, 0xf7],
    kitsRequest: (ctx) => [...hdr(ctx, 0x0d), MODEL.exb ? 2 : 0, 0, 0, 0xf7],
    arpRequest: (ctx, n) => [...hdr(ctx, 0x34), 0x40, n >> 7, n & 0x7f, 0xf7],
    arpsRequest: (ctx) => [...hdr(ctx, 0x34), ARPS_KIND, 0, 0, 0xf7],
    /** The current program: 540 bytes, or 604 for an EXB-MOSS program. */
    program: (ctx, d) => { const moss = d.length > MODEL.size.program ? 1 : 0; return [...hdr(ctx, 0x40), moss, ...pack(toWire(0x40, moss, 0, d)), 0xf7]; },
    combi: (ctx, d) => [...hdr(ctx, 0x49), 0, ...pack(toWire(0x49, 0, 0, d)), 0xf7],
    global: (ctx, d) => [...hdr(ctx, 0x51), OWN_KIND, ...pack(d), 0xf7],
    programs: (ctx, d, kind, bank, n = 0) => [...hdr(ctx, 0x4c), bank === 5 ? 1 : 0, kind | bank, n, ...pack(toWire(0x4c, 0, kind | bank, d)), 0xf7],
    combis: (ctx, d, kind, bank, n = 0) => [...hdr(ctx, 0x4d), 0, kind | bank, n, ...pack(toWire(0x4d, 0, kind | bank, d)), 0xf7],
    kit: (ctx, d, n) => [...hdr(ctx, 0x52), ...oneKit(n), 0, ...pack(d), 0xf7],
    arp: (ctx, d, n) => [...hdr(ctx, 0x69), 0x40, n >> 7, n & 0x7f, ...pack(d), 0xf7],
    seq: (ctx, d, size) => [...hdr(ctx, 0x48), 0, ...size4(size), ...pack(d), 0xf7],
    /** The STUDIO's messages around a 48 or 50 (the Extreme's 6E is a byte shorter). */
    songsFollow: (ctx) => [...hdr(ctx, 0x6e), 0, 1, ...(MODEL.valve ? [] : [0x7f]), 0xf7],
    /** The Extreme's: the next dump has Valve Force settings. */
    valveFollows: (ctx) => [...hdr(ctx, 0x6e), 0, 2, 0xf7],
    songExtras: (ctx, d) => [...hdr(ctx, 0x6f), 0, ...size4(d.length), ...pack(d), 0xf7],
    writeProgram: (ctx, bank, n) => [...hdr(ctx, 0x11), bank, n, 0xf7],
    writeCombi: (ctx, bank, n) => [...hdr(ctx, 0x1a), bank, n, 0xf7],
    /** 41: mode, group and index, each number in two bytes of 7 bits (the KARMA's indexes go past 127). */
    param: (ctx, mm, sg, si, v) => [...hdr(ctx, 0x41), mm, sg >> 7, sg & 127, si >> 7, si & 127, ...v14(v), 0xf7],
    paramId: (raw) => [raw[5], (raw[6] << 7) | raw[7], (raw[8] << 7) | raw[9]],
    /** 53: the key byte is the key played, not the kit's (kitShift). */
    kitParam: (ctx, kit, key, index, v) => [...hdr(ctx, 0x53), kit & 0x7f, key, kit >> 7, index, ...v14(v), 0xf7],
    arpParam: (ctx, pat, step, tone, index, v) => [...hdr(ctx, 0x6d), 0, pat >> 7, pat & 0x7f, step, tone, 0, index, ...v14(v), 0xf7],
    ...(K ? {
      /** User GEs: one (n 0-319), a bank (0-9), the templates. */
      geRequest: (ctx, n) => [...hdr(ctx, K.FN.geRequest), 1, Math.floor(n / K.GE.bank), n % K.GE.bank, 0xf7],
      geBankRequest: (ctx, bank) => [...hdr(ctx, K.FN.geRequest), 0, bank, 0, 0xf7],
      geTemplatesRequest: (ctx) => [...hdr(ctx, K.FN.geRequest), 2, 0, 0, 0xf7],
      ge: (ctx, d, n) => [...hdr(ctx, K.FN.geDump), 1, Math.floor(n / K.GE.bank), n % K.GE.bank, 0, ...pack(K.withGeChecksum(d)), 0xf7],
      geBank: (ctx, d, bank) => [...hdr(ctx, K.FN.geDump), 0, bank, 0, 0, ...pack(K.withGeChecksum(d)), 0xf7],
      geTemplates: (ctx, d) => [...hdr(ctx, K.FN.geDump), 2, 0, 0, 0, ...pack(K.withGeChecksum(d, true)), 0xf7],
      /** What a GE's parameters are (n as the unit counts all GEs: the user ones from 1190). */
      geNamesRequest: (ctx, n) => [...hdr(ctx, K.FN.nameRequest), 0, n >> 7, n & 0x7f, 0, 0xf7],
    } : {}),
    masterVolume: (ctx, v) => [0xf0, 0x7f, ch(ctx), 0x04, 0x01, v & 0x7f, (v >> 7) & 0x7f, 0xf7],
  });

  const isMsg = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === FAMILY;
  const fn = (raw) => (isMsg(raw) ? ownFn(raw[4]) : -1);
  /** Bytes before the packed data of each dump. */
  const HEAD = { 0x40: 6, 0x49: 6, 0x51: 6, 0x50: 11, 0x4c: 8, 0x4d: 8, 0x48: 10, 0x52: 8, 0x69: 8, ...(THREE ? { 0x6f: 10 } : {}), ...(K ? { [K.FN.geDump]: 9 } : {}) };
  if (!MODEL.arpUsers) delete HEAD[0x69];
  /** A 6E that says a 6F follows; the Extreme's that says the next dump has Valve Force settings. */
  const isSongMark = (raw) => fn(raw) === 0x6e && raw[6] === 1;
  const isValveMark = (raw) => fn(raw) === 0x6e && raw[6] === 2;
  /** A sound's dump as this model takes it whole: on the Extreme behind the mark for its Valve Force settings. */
  const marked = (ctx, m) => (MODEL.valve ? [msg.valveFollows(ctx), m] : [m]);
  const isDump = (raw) => HEAD[fn(raw)] !== undefined;
  const dumpData = K ? (raw) => { const f = fn(raw); return K.dumpFromWire(f, raw[5], raw[6], unpack(raw.slice(HEAD[f], -1))); } : (raw) => unpack(raw.slice(HEAD[fn(raw)], -1));
  /** What a 71 says of a GE: { n, name, template, params: [{ name, min, max, init }] } (16; a parameter without a name is none). */
  function geNamesOf(raw) {
    if (!K || fn(raw) !== K.FN.names || raw[5] !== 0) return null;
    const d = unpack(raw.slice(9, -1));
    if (d.length < 33 + 16 * 42) return null;
    const text = (at, n) => { const s = d.subarray(at, at + n); const end = s.indexOf(0); return String.fromCharCode(...(end < 0 ? s : s.subarray(0, end))).trim(); };
    const s16 = (o) => { const v = (d[o] << 8) | d[o + 1]; return v & 0x8000 ? v - 0x10000 : v; };
    return { n: (raw[6] << 7) | raw[7], name: text(0, 32), template: d[32] === 1, params: Array.from({ length: 16 }, (_, i) => { const at = 33 + 42 * i; const name = text(at, 36); return name ? { name, min: s16(at + 36), max: s16(at + 38), init: s16(at + 40) } : null; }) };
  }
  /** The size a 48 / 50 states (its event memory's bytes: the OS counts only those), or null. */
  function seqSizeOf(raw) {
    const at = { 0x48: 6, 0x50: 7, 0x6f: 6 }[fn(raw)];
    return at ? (raw[at] << 21) | (raw[at + 1] << 14) | (raw[at + 2] << 7) | raw[at + 3] : null;
  }
  /** Where a stored-item dump belongs: {object, bank, n, all: 0 one item, 1 a bank, 2 the whole kind}, or null. */
  function dumpWhere(raw) {
    const f = fn(raw);
    if (f === 0x4c || f === 0x4d) {
      const kind = raw[6] >> 4;
      return { object: f === 0x4d ? 'combination' : (raw[6] & 15) === 5 ? 'mossprogram' : 'program', bank: raw[6] & 15, n: kind === 2 ? raw[7] : 0, all: kind === 2 ? 0 : kind === 1 ? 1 : 2, small: THREE && kind === 0 };
    }
    if (f === 0x52) { const one = (raw[5] & 0xef) === 1; return { object: 'drumkit', bank: 0, n: one ? ((raw[5] & 0x10) << 3) | raw[6] : 0, all: one ? 0 : 2 }; }
    if (K && f === K.FN.geDump) return raw[5] > 1 ? null : { object: 'userge', bank: raw[6], n: raw[5] ? raw[7] : 0, all: raw[5] ? 0 : 1 };
    if (f === 0x69 && MODEL.arpUsers) { const one = raw[5] === 0x40; return { object: 'arppattern', bank: 0, n: one ? ((raw[6] & 3) << 7) | raw[7] : 0, all: one ? 0 : 2 }; }
    return null;
  }

  const PLACES = { drumkit: MODEL.kits, arppattern: MODEL.arpUsers };
  /** Why a dump must never go to the unit, or null: it names a bank or number the model does not have. The OS puts it at that place all the
   *  same, over other data (KARMA 0x0C1A4D6C, 0x0C19CDE4; TRITON 0x00598238). */
  function never(raw) {
    const w = isDump(raw) ? dumpWhere(raw) : null;
    if (!w || w.object === 'userge') return null; // (the KARMA's OS checks a GE's)
    const banks = { program: ALL_BANKS, mossprogram: ALL_BANKS, combination: COMBI_BANKS }[w.object];
    return (banks ? w.all < 2 && !banks.includes(w.bank) : w.n >= PLACES[w.object]) ? `a dump for a memory the ${MODEL.name} does not have: it overwrites other data` : null;
  }

  // ------------------------------------------------------------------ texts
  const NAMES = {
    0x12: 'mode request', 0x10: 'current program request', 0x19: 'current combination request', 0x0e: 'global request', 0x0f: 'all data request',
    0x1c: 'program dump request', 0x1d: 'combination dump request', 0x18: `${W.memory} request`, 0x0d: 'drum kit dump request', 0x34: 'arpeggio pattern dump request',
    0x40: 'current program dump', 0x49: 'current combination dump', 0x51: 'global dump', 0x50: 'all data dump', 0x4c: 'program dump', 0x4d: 'combination dump',
    0x48: `${W.memory} dump`, 0x52: 'drum kit dump', 0x69: 'arpeggio pattern dump', 0x11: 'program write request', 0x1a: 'combination write request',
    0x41: 'parameter change', 0x53: 'drum kit parameter change', 0x6d: 'arpeggio pattern parameter change', 0x42: 'mode data', 0x4e: 'mode change',
    0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed', 0x24: 'data load error', 0x26: 'MIDI IN data format error',
    ...(K ? { [K.FN.geRequest]: 'user GE dump request', [K.FN.geDump]: 'user GE dump', [K.FN.nameRequest]: 'GE parameter request', [K.FN.names]: 'GE parameter dump', [K.FN.smfRequest]: 'track as MIDI file request', [K.FN.smf]: 'track as MIDI file' } : {}),
    ...(THREE ? { 0x6e: 'song dump start', 0x6f: `song ${MODEL.audioTracks ? 'audio track and ' : ''}Tone Adjust dump` } : {}),
  };
  /** What a refusal's code means (22 / 24: MIDI Implementation *15, *16). */
  const CODES = { 0: 'its Memory Protect is on', 1: 'it has no such bank or number', 2: 'it is in another mode', 3: 'its memory is full', 0x40: 'it does not take this message' };
  const refusalText = (raw) => CODES[raw?.[5]] ?? 'an error';
  const describeFor = (model) => (raw) => {
    if (!isMsg(raw)) return raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 0x04 && raw[4] === 0x01 ? `Master volume ${raw[5] | (raw[6] << 7)}` : null;
    const who = model.name;
    const f = fn(raw);
    const n = NAMES[f];
    if (!n) return `${who} function ${raw[4].toString(16).toUpperCase()}`;
    if (f === 0x41) return `${who} parameter change (${MODES[raw[5]] ?? `mode ${raw[5]}`}, group ${(raw[6] << 7) | raw[7]}, index ${(raw[8] << 7) | raw[9]})`;
    if (f === 0x4e || f === 0x42) return `${who} ${n} (${MODES[raw[5]] ?? raw[5]})`;
    if (f === 0x22 || f === 0x24) return `${who} ${n}: ${refusalText(raw)}`;
    if (isValveMark(raw)) return `${who} Valve Force mark (the next dump has the tube's settings)`;
    return `${who} ${n}${isDump(raw) ? ` (${raw.length} bytes)` : ''}`;
  };

  // ------------------------------------------------------------------ the unit's state
  /** What the definition knows of the unit: its mode (a parameter change is taken only in its own mode), whether it has
   *  the EXB-MOSS board, the mode data's settings; `last`: the last change sent (a refusal soon after repeats it whole). */
  const unit = { mode: null, moss: null, setup: null, protect: null, known: false, api: null, last: null, longEnd: null };
  function noteModeData(raw) {
    if (fn(raw) !== 0x42 || raw.length < 10) return false;
    Object.assign(unit, { mode: raw[5], moss: !!(raw[6] & 1), setup: raw[7], protect: raw[8], known: true });
    return true;
  }
  /** The unit's own mode messages move the remembered mode. */
  function noteUnit(raw) {
    if (fn(raw) === 0x42) noteModeData(raw);
    else if (fn(raw) === 0x4e) unit.mode = raw[5];
  }
  /** The mode change to `mm` (none when the unit is in a mode of `want`). */
  function enterMode(ctx, mm, want = [mm]) {
    if (want.includes(unit.mode)) return [];
    unit.mode = mm;
    return [msg.mode(ctx, mm)];
  }
  /** Bank select and program change on the global channel (a multi: Song Select, which it takes with an external clock). */
  function selectMessages(ctx, object, bank, n) {
    if (object === 'multi') return [[0xf3, n & 0x7f]];
    const [msb, lsb] = object === 'combination' ? combiBankSelect(bank) : bankSelect(bank);
    const c = ch(ctx);
    return [[0xb0 | c, 0x00, msb], [0xb0 | c, 0x20, lsb], [0xc0 | c, n & 0x7f]];
  }

  // ------------------------------------------------------------------ asking
  /** Bytes on the wire of `size` data bytes in a dump. */
  const wireOf = (size) => Math.ceil((size * 8) / 7) + 16;
  const LONG_REPLY = 2000;
  /** A request waits this long after a long reply's last byte (the microX, its descendant, drops one that comes at once). */
  const QUIET_AFTER_LONG = 100;
  /** The time `n` reply bytes may take over MIDI (31 250 baud, or the slower speed set), with the setting's base. */
  function replyTimeout(api, n) {
    const s = api?.g?.client?.s || {};
    return (s.timeout ?? 2500) + (n / Math.min(s.replyBps || s.bytesPerSecond || 2900, 3000)) * 1300 + 1500;
  }
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  /** Send request `bytes` and return the dump `want` (size: its data bytes, for the timeout); a refusal says why.
   *  watch(raw): sees every message until then. */
  async function ask(api, bytes, want, size = 200, watch = null) {
    unit.api = api;
    const quiet = (unit.longEnd ?? -Infinity) + QUIET_AFTER_LONG - nowMs();
    if (quiet > 0) await new Promise((res) => setTimeout(res, quiet));
    const reply = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, r) => { const w = watch?.(r) ?? want; return [w, 0x24].includes(fn(r)); }, timeout: replyTimeout(api, wireOf(size)) });
    const r = reply.raw ?? reply;
    if (r.length >= LONG_REPLY) unit.longEnd = nowMs();
    if (fn(r) === 0x24) throw new Error(`The ${api.g?.def?.unitName || MODEL.name} refused the request: ${refusalText(r)}.`);
    return r;
  }
  /** The sequencer memory: { seq, extra } the 48 (or null) and, from a STUDIO that says more follows (6E), the 6F. */
  async function askSeq(api, size) {
    if (!THREE) return { seq: await ask(api, msg.seqRequest(api.ctx), 0x48, size), extra: null };
    let seq = null;
    let more = false;
    const last = await ask(api, msg.seqRequest(api.ctx), 0x6f, size, (r) => { if (isSongMark(r)) more = true; if (fn(r) === 0x48) { seq = r; return more ? null : 0x48; } return null; });
    return fn(last) === 0x48 ? { seq: last, extra: null } : { seq, extra: last };
  }
  // one conversation at a time: a read may change the mode, and a write of the multi memory is a read and a send
  let busy = Promise.resolve();
  const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };
  /** The unit's mode (12 -> 42), for use inside a serial job. No answer is an error: nothing is there to read. */
  async function modeNow(api) { noteModeData(await ask(api, msg.modeRequest(api.ctx), 0x42)); return unit.mode; }
  const readMode = serial(modeNow);

  // ------------------------------------------------------------------ identity and connection
  // F0 7E 0g 06 02 42 50 00 mm 00 nn 00 vv 00 F7: family 50 (every TRITON), the model's member (korg-triton-model.js); nn /
  // vv the version's bytes.
  function parseIdentity(raw, model = MODEL) {
    if (!raw || raw.length < 15 || raw[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 0x06 || raw[4] !== 0x02 || raw[5] !== 0x42) return null;
    if (raw[6] !== FAMILY || raw[7] !== 0 || !model.members.includes(raw[8])) return null;
    return { channel: raw[2] & 15, member: raw[8], version: Array.from(raw.slice(10, 14)) };
  }
  const identityFor = (model) => (raw) => !!parseIdentity(raw, model);
  const describeIdentityFor = (model) => (raw) => { const i = parseIdentity(raw, model); return i ? `Korg ${model.name} (global channel ${i.channel + 1})` : null; };
  const REQUESTS = [0x12, 0x10, 0x19, 0x0e, 0x0f, 0x1c, 0x1d, 0x18, 0x0d, 0x34, ...(K ? [K.FN.geRequest, K.FN.nameRequest, K.FN.smfRequest] : [])];
  const isRequest = (raw) => REQUESTS.includes(fn(raw)) || (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x01);
  const isOwnFor = (model) => (raw) => isMsg(raw) || !!parseIdentity(raw, model);
  /** Whether the messages hold a whole song dump. */
  const seqComplete = (list) => list.some((r) => fn(r) === (list.some(isSongMark) ? 0x6f : 0x48));
  const CAN = ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'];
  /** The Extreme has USB MIDI beside its MIDI sockets (both take and send every message; each input keeps its own mark). */
  function usbOrDin(model, output, input) {
    const isUsb = (name) => model.port.test(name || '');
    const usb = output ? isUsb(output) : isUsb(input);
    const mixed = !!output && !!input && isUsb(output) !== isUsb(input) ? ' The input and the output are on different connections: select the same one, answers go back where the request came from.' : '';
    if (usb) return { key: 'usb', label: `USB (${model.name})`, short: 'USB', can: CAN, note: `USB: every message both ways (its USB B socket; MIDI Clock "External USB" for a song's Play). Samples and media files do not travel over MIDI.${mixed}` };
    return { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: CAN, note: `MIDI IN / OUT: every message both ways; a program takes about 0.2 s, a bank of 128 about 25 s, everything ${model.times.all}. MIDI Clock "External MIDI" for a song's Play.${mixed}` };
  }
  const link = (model) => ({ output = '', input = '' } = {}) => (model.usb ? usbOrDin(model, output, input) : {
    key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: CAN,
    note: `MIDI IN / OUT (the ${model.name} has no USB${model.cues ? '; its TO HOST socket is a serial one for a computer of its time' : ''}): a program takes about 0.2 s, a bank of 128 about 25 s, everything ${model.times.all}.`,
  });
  const LINK_NEEDS = Object.freeze({ reply: `a two-way connection (${MODEL.usb ? 'USB, or ' : ''}MIDI IN and OUT)`, sysex: 'a connection that carries SysEx' });
  /** Over MIDI the next message waits for this one's time on the wire. */
  const gapAfter = (bytes, ctx) => (ctx?.link?.key === 'din' && bytes?.length && bytes[0] === 0xf0 ? Math.ceil((bytes.length * 10 * 1000) / 31250) + 20 : 0);
  return {
    MODES, GLOBAL_MODE, KIND, s14, msg, isMsg, fn, isDump, isSongMark, isValveMark, marked, dumpData, seqSizeOf, dumpWhere, never, NAMES, refusalText, describeFor,
    unit, noteModeData, noteUnit, enterMode, selectMessages, wireOf, replyTimeout, ask, askSeq, seqComplete, serial, modeNow, readMode,
    parseIdentity, identityFor, describeIdentityFor, isRequest, isOwnFor, link, LINK_NEEDS, gapAfter, geNamesOf, REQUESTS,
  };
});
export const {
  MODES, GLOBAL_MODE, KIND, s14, msg, isMsg, fn, isDump, dumpData, seqSizeOf, dumpWhere, NAMES, refusalText, describeFor,
  unit, noteModeData, noteUnit, enterMode, selectMessages, wireOf, replyTimeout, ask, serial, modeNow, readMode,
  parseIdentity, identityFor, describeIdentityFor, isRequest, isOwnFor, link, LINK_NEEDS, gapAfter,
} = midiFor(TRITON_RACK);

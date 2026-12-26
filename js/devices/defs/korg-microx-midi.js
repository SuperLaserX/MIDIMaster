// Korg microX: SysEx messages, the unit's mode, reading and the USB / DIN connections. From the OS 1.05 image
// (re/korg/microx/work/fw_params.md) and Korg's microX Editor 1.0.5 (read statically: work/dll/korg_editor.md),
// checked on a microX (OS 1.0.1) over USB. See docs/devices/korg-microx.md.
//
// SysEx F0 42 3g 7A ff ... F7 (g = the global MIDI channel). Requests and the dumps they answer:
//   12 mode request -> 42 mode data          10 / 19 / 16 current program / combination / multi -> 40 / 49 / 4A
//   0E 00 global -> 51 (850 bytes)           0F 00 all data -> 50 (global, kits, arp patterns, combis, programs,
//   1C (t<<4|bank) num 00 programs -> 4C       multis, external control sets)
//   1D (t<<4|bank) num 00 combinations -> 4D 18 t num 00 multis -> 48      0D t kit 00 drum kits -> 52
//   34 (t<<6) numHi numLo arpeggio patterns -> 69                         1E t num 00 external control sets -> 6E
//   (t: 0 all, 1 one bank or one item, 2 one program / combination). Dumps go back with the same headers.
//   11 bank num / 1A bank num / 17 00 num: write the current program / combination / multi -> 21 done, 22 error.
//   4E mm: mode change (0 Combi Play, 1 Combi Edit, 2 Prog Play, 3 Prog Edit, 4 Multi, 6 Global) -> 23.
//   41 mm 00 sg ih il vh vl: parameter change (mm must be the unit's mode, else 24 02); 53 kit key 00 param vh vl
//   drum kit; 6D 00 patHi patLo step tone 00 param vh vl arpeggio pattern; 6F set 00 param vh vl ext. control.
//   Values: 14-bit two's complement. Replies 23 data load completed, 24 data load error.
// Dumps are 7-in-8 packed (each group of 8 starts with the high bits of the next 7 bytes).
//
// The TRITON Le (family 63; Korg's TRITON Le MIDI Implementation 1.5, re/korg/triton/dl) speaks the same messages with
// its own family byte, less the multi and external control ones (16 / 17 / 1E / 4A / 6E / 6F): 18 asks for the whole
// sequencer (48: 00, a 4-byte size, CSeqdataMgr, cue lists, sequence data), 50 starts 00 00 and the same 4-byte size,
// 42 is short (mode, note receive and clock, memory protect bits), and mode 4 is the Sequencer (5 Sampling, 7 Disk).

import { SIZE } from './korg-microx-params.js';
import { MICROX, ALL_MODELS, countsOf } from './korg-microx-model.js';

export const MODEL = 0x7a;
/** The TRITON Le's and the TR's family byte. */
export const LE_FAMILY = 0x63;
const familyOfModel = (model) => model?.family ?? MODEL;
const FAMILY_BY_ID = Object.fromEntries(ALL_MODELS.map((m) => [m.id, familyOfModel(m)]));
/** The family byte a message goes out with: the device page's model (ctx.entry), else the microX's. */
export const familyOf = (ctx) => FAMILY_BY_ID[ctx?.entry?.id] ?? MODEL;
/** Identity reply member: 09 the microX, 01 the X50 (same family 7A). */
export const MEMBER = { microX: 9, X50: 1 };
export const MODES = { 0: 'Combi Play', 1: 'Combi Edit', 2: 'Prog Play', 3: 'Prog Edit', 4: 'Multi', 6: 'Global' };
/** The TRITON Le's modes (MIDI Implementation *17). */
export const LE_MODES = { 0: 'Combi Play', 1: 'Combi Edit', 2: 'Prog Play', 3: 'Prog Edit', 4: 'Sequencer', 5: 'Sampling', 6: 'Global', 7: 'Disk' };
export const modesOf = (model) => (familyOfModel(model) === LE_FAMILY ? LE_MODES : MODES);
export const PROG_BANKS = 5; // A..E (the X50: A..D)
export const COUNTS = { program: 640, combination: 384, multi: 128, drumkit: 40, arppattern: 251, extcontrol: 64 };

// ------------------------------------------------------------------ 7-in-8 packing
export function unpack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 8) {
    const hi = b[k];
    for (let i = 1; i < 8 && k + i < b.length; i++) out.push(b[k + i] | (((hi >> (i - 1)) & 1) << 7));
  }
  return Uint8Array.from(out);
}
export function pack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 7) {
    const g = Array.from(b.slice(k, k + 7));
    out.push(g.reduce((a, x, i) => a | (((x >> 7) & 1) << i), 0), ...g.map((x) => x & 0x7f));
  }
  return out;
}

// ------------------------------------------------------------------ messages
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const v14 = (v) => [(v >> 7) & 0x7f, v & 0x7f];
/** The 4-byte size of the TRITON Le's sequence data (bits 21-27 first). */
const size4 = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
/** The 53 key byte for a kit dump slot (the key played by MIDI note `slot`), or null past slot 115. */
export const kitKey = (slot) => (slot >= 0 && slot <= 115 ? slot + 12 : null);
/** The messages with the family byte `family(ctx)`. */
const makeMsg = (family) => {
  const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ch(ctx), family(ctx), f];
  return {
    modeRequest: (ctx) => [...hdr(ctx, 0x12), 0xf7],
    mode: (ctx, m) => [...hdr(ctx, 0x4e), m, 0xf7],
    programRequest: (ctx) => [...hdr(ctx, 0x10), 0, 0xf7],
    combiRequest: (ctx) => [...hdr(ctx, 0x19), 0, 0xf7],
    multiRequest: (ctx) => [...hdr(ctx, 0x16), 0, 0xf7],
    globalRequest: (ctx) => [...hdr(ctx, 0x0e), 0, 0xf7],
    allDataRequest: (ctx) => [...hdr(ctx, 0x0f), 0, 0xf7],
    programsRequest: (ctx, t = 0, bank = 0, n = 0) => [...hdr(ctx, 0x1c), (t << 4) | bank, n, 0, 0xf7],
    combisRequest: (ctx, t = 0, bank = 0, n = 0) => [...hdr(ctx, 0x1d), (t << 4) | bank, n, 0, 0xf7],
    multisRequest: (ctx, t = 0, n = 0) => [...hdr(ctx, 0x18), t, n, 0, 0xf7],
    kitsRequest: (ctx, t = 0, n = 0) => [...hdr(ctx, 0x0d), t, n, 0, 0xf7],
    arpsRequest: (ctx, t = 0, n = 0) => [...hdr(ctx, 0x34), t << 6, (n >> 7) & 0x7f, n & 0x7f, 0xf7],
    // the unit reads the set number from the second byte (live 2026-12-21; Korg's editor puts it in the third)
    extRequest: (ctx, t = 0, n = 0) => [...hdr(ctx, 0x1e), t, n, 0, 0xf7],
    program: (ctx, d) => [...hdr(ctx, 0x40), 0, ...pack(d), 0xf7],
    combi: (ctx, d) => [...hdr(ctx, 0x49), 0, ...pack(d), 0xf7],
    multi: (ctx, d) => [...hdr(ctx, 0x4a), 0, ...pack(d), 0xf7],
    global: (ctx, d) => [...hdr(ctx, 0x51), 0, ...pack(d), 0xf7],
    programs: (ctx, d, t = 0, bank = 0, n = 0) => [...hdr(ctx, 0x4c), 1, (t << 4) | bank, n, ...pack(d), 0xf7],
    combis: (ctx, d, t = 0, bank = 0, n = 0) => [...hdr(ctx, 0x4d), 0, (t << 4) | bank, n, ...pack(d), 0xf7],
    multis: (ctx, d, t = 0, n = 0) => [...hdr(ctx, 0x48), t, n, 0, ...pack(d), 0xf7],
    kits: (ctx, d, t = 0, n = 0) => [...hdr(ctx, 0x52), t, n, 0, ...pack(d), 0xf7],
    arps: (ctx, d, t = 0, n = 0) => [...hdr(ctx, 0x69), t << 6, (n >> 7) & 0x7f, n & 0x7f, ...pack(d), 0xf7],
    exts: (ctx, d, t = 0, n = 0) => [...hdr(ctx, 0x6e), t, n, 0, ...pack(d), 0xf7],
    allData: (ctx, d) => [...hdr(ctx, 0x50), 1, 0, ...pack(d), 0xf7],
    writeProgram: (ctx, bank, n) => [...hdr(ctx, 0x11), bank, n, 0xf7],
    writeCombi: (ctx, bank, n) => [...hdr(ctx, 0x1a), bank, n, 0xf7],
    writeMulti: (ctx, n) => [...hdr(ctx, 0x17), 0, n, 0xf7],
    param: (ctx, mm, sg, si, v) => [...hdr(ctx, 0x41), mm, 0, sg, (si >> 7) & 0x7f, si & 0x7f, ...v14(v), 0xf7],
    /** 53 for the key in slot `key` of the kit dump: the unit takes the key byte as slot + 12 (live 2026-12-21; bytes
     *  0-12 all land on slot 0, so slots 116-127 cannot be reached this way: kitKey gives null). */
    kitParam: (ctx, kit, key, param, v) => [...hdr(ctx, 0x53), kit, kitKey(key), 0, param, ...v14(v), 0xf7],
    arpParam: (ctx, pat, step, tone, param, v) => [...hdr(ctx, 0x6d), 0, (pat >> 7) & 0x7f, pat & 0x7f, step, tone, 0, param, ...v14(v), 0xf7],
    extParam: (ctx, set, param, v) => [...hdr(ctx, 0x6f), set, 0, param, ...v14(v), 0xf7],
    /** Universal master volume (Korg's editor: F0 7F 0g 04 01 lsb msb F7). */
    masterVolume: (ctx, v) => [0xf0, 0x7f, ch(ctx), 0x04, 0x01, v & 0x7f, (v >> 7) & 0x7f, 0xf7],
    /** The TRITON Le's sequencer (18 -> 48) and all data (50 00 00 size): `size` the sequence data's bytes. */
    seqRequest: (ctx) => [...hdr(ctx, 0x18), 0, 0xf7],
    seq: (ctx, d, size) => [...hdr(ctx, 0x48), 0, ...size4(size), ...pack(d), 0xf7],
    allDataLe: (ctx, d, size) => [...hdr(ctx, 0x50), 0, 0, ...size4(size), ...pack(d), 0xf7],
  };
};
export const msg = Object.freeze(makeMsg(familyOf));

/** The messages as a model's editor sends them: Korg's editor puts its model flag (1 the microX, 0 the X50) in byte
 *  5 of the program dump (4C) and the all data dump (50); everything else is the same. The TRITON Le's carry its own
 *  family byte, 00 in the 4C's byte 5. */
const MSG_X50 = Object.freeze({
  ...msg,
  programs: (ctx, d, t = 0, bank = 0, n = 0) => [0xf0, 0x42, 0x30 | ch(ctx), MODEL, 0x4c, 0, (t << 4) | bank, n, ...pack(d), 0xf7],
  allData: (ctx, d) => [0xf0, 0x42, 0x30 | ch(ctx), MODEL, 0x50, 0, 0, ...pack(d), 0xf7],
});
const LE_MSG = makeMsg(() => LE_FAMILY);
const MSG_LE = Object.freeze({
  ...LE_MSG,
  programs: (ctx, d, t = 0, bank = 0, n = 0) => [0xf0, 0x42, 0x30 | ch(ctx), LE_FAMILY, 0x4c, 0, (t << 4) | bank, n, ...pack(d), 0xf7],
  allData: LE_MSG.allDataLe,
});
export const msgFor = (model) => (familyOfModel(model) === LE_FAMILY ? MSG_LE : model?.allFlag === 0 ? MSG_X50 : msg);

const FAMILIES = new Set([MODEL, LE_FAMILY]);
/** A message of the family (microX / X50 7A, TRITON Le 63). */
export const isMx = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && FAMILIES.has(raw[3]);
/** A message of one model's family byte. */
export const isMxOf = (model) => (raw) => isMx(raw) && raw[3] === familyOfModel(model);
export const isLe = (raw) => isMx(raw) && raw[3] === LE_FAMILY;
export const fn = (raw) => (isMx(raw) ? raw[4] : -1);
/** Bytes before the packed data of each dump (the TRITON Le's 48 and 50 carry a 4-byte size: LE_HEAD). */
const HEAD = { 0x40: 6, 0x49: 6, 0x4a: 6, 0x51: 6, 0x50: 7, 0x4c: 8, 0x4d: 8, 0x48: 8, 0x52: 8, 0x69: 8, 0x6e: 8 };
const LE_HEAD = { 0x48: 10, 0x50: 11 };
/** What the sequencer memory holds before the songs (korg-tritonle-seq.js HEAD). */
const SEQ_HEAD = 5412;
const headOf = (raw) => (isLe(raw) && LE_HEAD[raw[4]] ? LE_HEAD[raw[4]] : HEAD[fn(raw)]);
export const DUMP_OBJECT = { 0x40: 'program', 0x49: 'combination', 0x4a: 'multi', 0x51: 'global', 0x4c: 'program', 0x4d: 'combination', 0x48: 'multi', 0x52: 'drumkit', 0x69: 'arppattern', 0x6e: 'extcontrol' };
export const isDump = (raw) => headOf(raw) !== undefined;
export const dumpData = (raw) => unpack(raw.slice(headOf(raw), -1));
/** The sequence data size in a TRITON Le 48 / 50 header, or null. */
export function seqSizeOf(raw) {
  if (!isLe(raw) || !LE_HEAD[raw[4]]) return null;
  const at = LE_HEAD[raw[4]] - 4;
  return (raw[at] << 21) | (raw[at + 1] << 14) | (raw[at + 2] << 7) | raw[at + 3];
}
/** {t, bank, n} of a dump of stored items (4C / 4D / 48 / 52 / 69 / 6E): t 0 all, 1 bank or one item, 2 one item. */
export function dumpWhere(raw) {
  const f = fn(raw);
  if (f === 0x4c || f === 0x4d) return { t: raw[6] >> 4, bank: raw[6] & 15, n: raw[7] };
  if (f === 0x69) return { t: raw[5] >> 6, bank: 0, n: (raw[6] << 7) | raw[7] };
  if (f === 0x48 && isLe(raw)) return null; // the TRITON Le's whole sequencer
  if (f === 0x48 || f === 0x52 || f === 0x6e) return { t: raw[5], bank: 0, n: raw[6] };
  return null;
}

/** Why a dump must never go to the unit, or null: it names a bank or number the model does not have (the OSs of this design put such a dump
 *  at that place all the same, over other data: docs/devices/korg-karma.md). */
export const neverFor = (model) => (raw) => {
  const w = isMxOf(model)(raw) ? dumpWhere(raw) : null;
  if (!w || w.t === 0) return null;
  const object = DUMP_OBJECT[raw[4]];
  const count = countsOf(model)[object];
  const out = object === 'program' || object === 'combination' ? w.bank >= count / 128 : w.n >= count;
  return out ? `a dump for a memory the ${model.name} does not have: it overwrites other data` : null;
};

export const NAMES = {
  0x12: 'mode request', 0x10: 'current program request', 0x19: 'current combination request', 0x16: 'current multi request',
  0x0e: 'global request', 0x0f: 'all data request', 0x1c: 'program dump request', 0x1d: 'combination dump request',
  0x18: 'multi dump request', 0x0d: 'drum kit dump request', 0x34: 'arpeggio pattern dump request', 0x1e: 'external control dump request',
  0x40: 'current program dump', 0x49: 'current combination dump', 0x4a: 'current multi dump', 0x51: 'global dump', 0x50: 'all data dump',
  0x4c: 'program dump', 0x4d: 'combination dump', 0x48: 'multi dump', 0x52: 'drum kit dump', 0x69: 'arpeggio pattern dump',
  0x6e: 'external control dump', 0x11: 'program write request', 0x1a: 'combination write request', 0x17: 'multi write request',
  0x41: 'parameter change', 0x53: 'drum kit parameter change', 0x6d: 'arpeggio pattern parameter change', 0x6f: 'external control parameter change',
  0x42: 'mode data', 0x4e: 'mode change', 0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed', 0x24: 'data load error',
};
/** The TRITON Le's names where its messages differ. */
const LE_NAMES = { ...NAMES, 0x18: 'sequence data request', 0x48: 'sequence data dump', 0x26: 'MIDI IN data format error' };
/** def.describe for a model (the messages are the same; the name is the model's). */
export const describeFor = (model) => (raw) => {
  if (!isMxOf(model)(raw)) {
    if (raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 0x04 && raw[4] === 0x01) return `Master volume ${raw[5] | (raw[6] << 7)}`;
    return null;
  }
  const who = model.name;
  const modes = modesOf(model);
  const n = (isLe(raw) ? LE_NAMES : NAMES)[raw[4]];
  if (!n) return `${who} function ${raw[4].toString(16).toUpperCase()}`;
  if (raw[4] === 0x41) return `${who} parameter change (${modes[raw[5]] ?? `mode ${raw[5]}`}, group ${raw[7]}, index ${(raw[8] << 7) | raw[9]})`;
  if (raw[4] === 0x4e || raw[4] === 0x42) return `${who} ${n} (${modes[raw[5]] ?? raw[5]})`;
  return `${who} ${n}${isDump(raw) ? ` (${raw.length} bytes)` : ''}`;
};
export const describe = describeFor(MICROX);

// ------------------------------------------------------------------ the unit's state
// The 42 mode data: [5] mode, [6..9] 06, global RAM 0x34A & 7F (bit 0 Local Control, bits 1-2 MIDI Clock, bit 4 Bank
// Map GM, bit 5 Power On Mode Memorize, bit 6 not shown), 0x34B (MIDI filters bits 0-5, Note Receive bits 6-7), 0;
// [10..13] 02, program bank (0-4 A-E, 5 G, 6 g(d)), number, 0; [14..17] 00, combination bank, number, 0;
// [18..21] 04, 0, multi, 0; [22..25] 21 00 00 00.
// The definition remembers the mode it set or read: a parameter change (41) is taken only in its own mode, so before an
// edit the unit is switched (4E) and the object sent whole (so its edit buffer is what the page shows).
export const unit = { mode: null, flags: null, filters: null, program: null, combination: null, multi: null, api: null, last: null, known: false, longEnd: null, setup: null, protect: null };

/** The TRITON Le's 42 (*19): [5] mode, [7] note receive (bits 0-1: 0 even, 1 odd, 2 all) and clock (bit 3: external),
 *  [8] memory protect bits (0 programs, 1 combinations, 2 sequencer, 3 drum kits, 4 arpeggio patterns). */
function noteLeModeData(raw) {
  if (raw.length < 10) return false;
  unit.mode = raw[5];
  unit.setup = raw[7];
  unit.protect = raw[8];
  unit.known = true;
  return true;
}
export function noteModeData(raw) {
  if (fn(raw) === 0x42 && isLe(raw)) return noteLeModeData(raw);
  if (fn(raw) !== 0x42 || raw.length < 22) return false;
  unit.mode = raw[5];
  unit.flags = raw[7];
  unit.filters = raw[8];
  unit.program = [raw[11], raw[12]];
  unit.combination = [raw[15], raw[16]];
  unit.multi = raw[20];
  unit.known = true;
  return true;
}
/** What the unit sent on its own: mode changes and mode data move the remembered mode. */
export function noteUnit(raw) {
  const f = fn(raw);
  if (f === 0x42) noteModeData(raw);
  else if (f === 0x4e) unit.mode = raw[5];
}
/** Bank Map (GLOBAL > Preference): GM puts banks A-E behind bank select MSB 3Fh. */
export const bankMapGM = () => !!(unit.flags != null && (unit.flags & 0x10));

/**
 * The messages that put the unit in mode `mm` with the object's edit buffer as the editor has it (or [] when it is
 * there). want: the modes that already do (e.g. [0, 1] for a combination dump).
 */
export function enterMode(ctx, mm, dump, want = [mm]) {
  if (want.includes(unit.mode)) return [];
  unit.mode = mm;
  return dump ? [msg.mode(ctx, mm), dump] : [msg.mode(ctx, mm)];
}

/** Program / combination select on the global channel: bank select (banks A-E: MSB 0, or 3Fh with Bank Map GM;
 *  G: 79h, g(d): 78h) and program change. A multi is chosen with Song Select (F3). */
export function selectMessages(ctx, object, bank, n, model = MICROX) {
  const c = ch(ctx);
  if (object === 'multi') return [[0xf3, n & 0x7f]];
  const gm = model.gmBank ?? 5; // the GM bank's number (the TRITON Le: 4, after A-D)
  const msb = bank === gm ? 0x79 : bank === gm + 1 ? 0x78 : bankMapGM() ? 0x3f : 0;
  const lsb = bank >= gm ? 0 : bank;
  return [[0xb0 | c, 0x00, msb], [0xb0 | c, 0x20, lsb], [0xc0 | c, n & 0x7f]];
}

// ------------------------------------------------------------------ asking
/** Reply sizes on the wire, for the timeouts. */
export const REPLY_BYTES = {
  0x42: 30, 0x40: 520, 0x49: 640, 0x4a: 1410, 0x51: 980, 0x50: 1025640, 0x4c: 324770, 0x4d: 238750, 0x48: 178480,
  0x52: 187990, 0x69: 91810, 0x6e: 2940,
};
/** A reply this long (bytes on the wire) leaves the unit busy for a moment after its last byte. */
const LONG_REPLY = 2000;
/** The unit drops a request that comes the moment it has sent a long dump (checked over USB: a request right after all
 *  drum kits got no answer; 50 ms later it did): a request waits this long after the end of a long reply. */
export const QUIET_AFTER_LONG = 100;
/** Bytes per second a reply may be timed at: the reply speed (replyBps: measured, else the setting), never the send
 *  pace (a measured "back to back" send is 1 000 000 bytes/s: a 21 s bank over DIN got a 4 s timeout, row 78), and over
 *  DIN MIDI never above 3000 (the wire's 3125 less a margin). */
export function replyPace(api) {
  const s = api?.g?.client?.s || {};
  const bps = s.replyBps || s.bytesPerSecond || 2900;
  return api?.ctx?.link?.key === 'din' ? Math.min(bps, 3000) : bps;
}
/** The time `n` reply bytes may take, with the setting's base and a margin (ms). */
export const replyTimeout = (api, n) => (api?.g?.client?.s?.timeout ?? 2500) + (n / replyPace(api)) * 1300 + 1500;
const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Request `bytes`, wait for function `want` (or a refusal); `size`: the reply's size when not the whole kind. */
export async function ask(api, bytes, want, size) {
  const c = api.g.client;
  unit.api = api;
  const n = size ?? REPLY_BYTES[want] ?? 200;
  const quiet = (unit.longEnd ?? -Infinity) + QUIET_AFTER_LONG - nowMs();
  if (quiet > 0) await new Promise((res) => setTimeout(res, quiet));
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => [want, 0x24].includes(fn(r)), timeout: replyTimeout(api, n) });
  const r = reply.raw ?? reply;
  if (r.length >= LONG_REPLY) unit.longEnd = nowMs();
  if (fn(r) !== want) throw new Error(`The ${api.g?.def?.unitName || 'microX'} refused the request (data load error).`);
  return r;
}

// Reads may switch the unit's mode or selection, so one runs at a time.
let busy = Promise.resolve();
export const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };

/** The unit's mode (12 -> 42), for use inside a serial read (calling readMode there would wait for itself). */
export async function modeNow(api) {
  try { noteModeData(await ask(api, msg.modeRequest(api.ctx), 0x42)); } catch (err) { if (err?.cancelled) throw err; /* no reply: keep what is known */ }
  return unit.mode;
}
export const readMode = serial(modeNow);

// ------------------------------------------------------------------ identity
// Identity reply F0 7E 0g 06 02 42 7A 00 mm 00 v1 v2 v3 v4 F7: family 7A 00, member 09 the microX, 01 the X50 (Korg's
// editor accepts only its own model's member); g is the global MIDI channel. The microX here answers
// F0 7E 00 06 02 42 7A 00 09 00 01 00 01 08 F7 on USB and on MIDI OUT alike.
/** Family 63's members (MIDI Implementation 1-4-1): 01, 0A, 13 the TRITON Le 61, 76, 88; 19, 22, 2B the TR 61, 76, 88. */
export const LE_MEMBERS = { 0x01: 'TRITON Le 61', 0x0a: 'TRITON Le 76', 0x13: 'TRITON Le 88', 0x19: 'TR 61', 0x22: 'TR 76', 0x2b: 'TR 88' };
export function parseIdentity(raw) {
  if (!raw || raw.length < 15 || raw[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 0x06 || raw[4] !== 0x02 || raw[5] !== 0x42 || raw[7] !== 0) return null;
  if (raw[6] === LE_FAMILY) {
    const name = LE_MEMBERS[raw[8]];
    return name ? { model: ALL_MODELS.find((m) => m.members?.includes(raw[8])).key, name, member: raw[8], channel: raw[2] & 15, version: Array.from(raw.slice(10, 14)) } : null;
  }
  if (raw[6] !== MODEL) return null;
  const model = raw[8] === MEMBER.microX ? 'microX' : raw[8] === MEMBER.X50 ? 'X50' : null;
  return model ? { model, channel: raw[2] & 15, version: Array.from(raw.slice(10, 14)) } : null;
}
/** def.identity of a model: its own member only (the two share the OS, but the X50 has 4 program banks and no
 *  external control sets). */
export const identityFor = (model) => (raw) => parseIdentity(raw)?.model === model.key;
export const isIdentity = identityFor(MICROX);
export const describeIdentity = (raw) => { const i = parseIdentity(raw); return i ? `Korg ${i.name || i.model} (global channel ${i.channel + 1})` : null; };
/** def.describeIdentity of a model: its own member's reply only (the other model's belongs to the other definition). */
export const describeIdentityFor = (model) => (raw) => (identityFor(model)(raw) ? describeIdentity(raw) : null);
/** def.prefer of a model, for messages both definitions read (one 7A header): the model flag the unit puts in byte 5 of
 *  a program (4C) or all data (50) dump (1 the microX, as its own dumps here; 0 the X50, as Korg's editor), and the
 *  external control sets (1E / 6E / 6F) only the microX has. The TRITON Le and the TR (one 63 header, the same dumps):
 *  an identity reply, or where the sequencer memory (48, or the end of a 50) says its events start (each OS its own). */
export const preferFor = (model) => (msgs) => {
  let s = 1;
  for (const m of msgs) {
    const f = fn(m);
    if (model.eventStart) {
      const id = parseIdentity(m);
      if (id) s += id.model === model.key ? 4 : -4;
      if (isLe(m) && (f === 0x48 || f === 0x50)) s += startScore(model, m, f);
      continue;
    }
    if (f === 0x4c || f === 0x50) s += m[5] === model.allFlag ? 1 : -1;
    else if (f === 0x1e || f === 0x6e || f === 0x6f) s += model.ext ? 1 : -1;
  }
  return s;
};
function startScore(model, m, f) {
  const d = dumpData(m);
  const at = f === 0x48 ? 0 : d.length - (seqSizeOf(m) + SEQ_HEAD);
  if (at < 0 || at + 4 > d.length) return 0;
  const start = ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
  const owner = ALL_MODELS.find((x) => x.eventStart === start);
  return owner ? (owner.key === model.key ? 2 : -2) : 0;
}
export const identityRequest = () => [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
const REQUESTS = [0x12, 0x10, 0x19, 0x16, 0x0e, 0x0f, 0x1c, 0x1d, 0x18, 0x0d, 0x34, 0x1e];
/** def.isRequest: what asks the microX for a reply. */
export const isRequest = (raw) => REQUESTS.includes(fn(raw)) || (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x01);
/** def.isOwn of a model: its family's SysEx and its identity replies (the microX and X50 share one family). */
export const isOwnFor = (model) => (raw) => isMxOf(model)(raw) || (!!parseIdentity(raw) && raw[6] === familyOfModel(model));
export const isOwn = isOwnFor(MICROX);
export const portsFor = (model) => Object.freeze({ input: model.port, output: model.port });
export const PORTS = portsFor(MICROX);

// ------------------------------------------------------------------ connections
// USB (Korg's driver: input "microX 1 KEYBOARD", output "microX 1 SOUND"; the plain class driver names them
// "microX") and MIDI IN / OUT both carry everything. MIDI Clock can follow either (GLOBAL > MIDI: Ext-MIDI, Ext-USB,
// Auto). Over DIN the dumps take their time on the wire (all data: about 5 1/2 minutes at 31 250 baud).
const LINK_CAN = ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'];
const USB_NAMES = /micro\s*x|\bx\s*-?\s*50\b/i;
/** def.link of a model: USB (Korg's driver names the ports "<model> 1 KEYBOARD" / "<model> 1 SOUND") or MIDI IN / OUT. */
export const linkFor = (model) => ({ output = '', input = '' } = {}) => {
  // the TRITON Le: MIDI IN / OUT only (all data without songs about 3 1/4 minutes; the songs add their size)
  if (model.usb === false) return { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: LINK_CAN, note: `MIDI IN / OUT (the ${model.name} has no USB MIDI): every message both ways at 31 250 baud (all data about 3 1/4 minutes, plus the songs).` };
  const isUsb = (name) => (model.song ? model.port : USB_NAMES).test(name || '');
  const usb = output ? isUsb(output) : isUsb(input);
  const mixed = !!output && !!input && isUsb(output) !== isUsb(input);
  const note = mixed ? ' The input and the output are on different connections.' : '';
  if (model.song) {
    // the TR (Operation Guide: while it transmits over USB, nothing goes out of MIDI OUT; its songs come on top)
    if (usb) return { key: 'usb', label: `USB (${model.name})`, short: 'USB', can: LINK_CAN, note: `USB: every message both ways; the ${model.name} sends nothing from its MIDI OUT meanwhile.${note}` };
    return { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: LINK_CAN, note: `MIDI IN / OUT: every message both ways at 31 250 baud (all data about 3 1/4 minutes, plus the songs). MIDI OUT is silent while the ${model.name} sends over USB: unplug its USB cable.${note}` };
  }
  const all = model.ext ? 'about 16 s' : 'about 15 s';
  const din = model.ext ? 'about 5 1/2 minutes' : 'about 5 minutes';
  if (usb) return { key: 'usb', label: `USB (${model.name})`, short: 'USB', can: LINK_CAN, note: `USB: every message both ways, dumps at about 63 kB/s (all data in ${all}).${note}` };
  return { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: LINK_CAN, note: `MIDI IN / OUT: every message both ways at 31 250 baud (all data takes ${din}).${note}` };
};
export const link = linkFor(MICROX);
/** Over DIN the next message waits for this one's time on the wire (a dump into the microX is taken as it arrives). */
export function gapAfter(bytes, ctx) {
  if (ctx?.link?.key !== 'din' || !bytes?.length || bytes[0] !== 0xf0) return 0;
  return Math.ceil((bytes.length * 10 * 1000) / 31250) + 20;
}
export const LINK_NEEDS = Object.freeze({ reply: 'a two-way connection (USB, or MIDI IN and OUT)', sysex: 'a connection that carries SysEx' });

export { SIZE };

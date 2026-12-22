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

import { SIZE } from './korg-microx-params.js';
import { MICROX } from './korg-microx-model.js';

export const MODEL = 0x7a;
/** Identity reply member: 09 the microX, 01 the X50 (same family 7A). */
export const MEMBER = { microX: 9, X50: 1 };
export const MODES = { 0: 'Combi Play', 1: 'Combi Edit', 2: 'Prog Play', 3: 'Prog Edit', 4: 'Multi', 6: 'Global' };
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
const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ch(ctx), MODEL, f];
const v14 = (v) => [(v >> 7) & 0x7f, v & 0x7f];
/** The 53 key byte for a kit dump slot (the key played by MIDI note `slot`), or null past slot 115. */
export const kitKey = (slot) => (slot >= 0 && slot <= 115 ? slot + 12 : null);
export const msg = {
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
};

/** The messages as a model's editor sends them: Korg's editor puts its model flag (1 the microX, 0 the X50) in byte
 *  5 of the program dump (4C) and the all data dump (50); everything else is the same. */
const MSG_X50 = Object.freeze({
  ...msg,
  programs: (ctx, d, t = 0, bank = 0, n = 0) => [...hdr(ctx, 0x4c), 0, (t << 4) | bank, n, ...pack(d), 0xf7],
  allData: (ctx, d) => [...hdr(ctx, 0x50), 0, 0, ...pack(d), 0xf7],
});
export const msgFor = (model) => (model?.allFlag === 0 ? MSG_X50 : msg);

export const isMx = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === MODEL;
export const fn = (raw) => (isMx(raw) ? raw[4] : -1);
/** Bytes before the packed data of each dump. */
const HEAD = { 0x40: 6, 0x49: 6, 0x4a: 6, 0x51: 6, 0x50: 7, 0x4c: 8, 0x4d: 8, 0x48: 8, 0x52: 8, 0x69: 8, 0x6e: 8 };
export const DUMP_OBJECT = { 0x40: 'program', 0x49: 'combination', 0x4a: 'multi', 0x51: 'global', 0x4c: 'program', 0x4d: 'combination', 0x48: 'multi', 0x52: 'drumkit', 0x69: 'arppattern', 0x6e: 'extcontrol' };
export const isDump = (raw) => HEAD[fn(raw)] !== undefined;
export const dumpData = (raw) => unpack(raw.slice(HEAD[fn(raw)], -1));
/** {t, bank, n} of a dump of stored items (4C / 4D / 48 / 52 / 69 / 6E): t 0 all, 1 bank or one item, 2 one item. */
export function dumpWhere(raw) {
  const f = fn(raw);
  if (f === 0x4c || f === 0x4d) return { t: raw[6] >> 4, bank: raw[6] & 15, n: raw[7] };
  if (f === 0x69) return { t: raw[5] >> 6, bank: 0, n: (raw[6] << 7) | raw[7] };
  if (f === 0x48 || f === 0x52 || f === 0x6e) return { t: raw[5], bank: 0, n: raw[6] };
  return null;
}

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
/** def.describe for a model (the messages are the same; the name is the model's). */
export const describeFor = (model) => (raw) => {
  if (!isMx(raw)) {
    if (raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 0x04 && raw[4] === 0x01) return `Master volume ${raw[5] | (raw[6] << 7)}`;
    return null;
  }
  const who = model.name;
  const n = NAMES[raw[4]];
  if (!n) return `${who} function ${raw[4].toString(16).toUpperCase()}`;
  if (raw[4] === 0x41) return `${who} parameter change (${MODES[raw[5]] ?? `mode ${raw[5]}`}, group ${raw[7]}, index ${(raw[8] << 7) | raw[9]})`;
  if (raw[4] === 0x4e || raw[4] === 0x42) return `${who} ${n} (${MODES[raw[5]] ?? raw[5]})`;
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
export const unit = { mode: null, flags: null, filters: null, program: null, combination: null, multi: null, api: null, last: null, known: false };

export function noteModeData(raw) {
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
export function selectMessages(ctx, object, bank, n) {
  const c = ch(ctx);
  if (object === 'multi') return [[0xf3, n & 0x7f]];
  const msb = bank === 5 ? 0x79 : bank === 6 ? 0x78 : bankMapGM() ? 0x3f : 0;
  const lsb = bank >= 5 ? 0 : bank;
  return [[0xb0 | c, 0x00, msb], [0xb0 | c, 0x20, lsb], [0xc0 | c, n & 0x7f]];
}

// ------------------------------------------------------------------ asking
/** Reply sizes on the wire, for the timeouts. */
export const REPLY_BYTES = {
  0x42: 30, 0x40: 520, 0x49: 640, 0x4a: 1410, 0x51: 980, 0x50: 1025640, 0x4c: 324770, 0x4d: 238750, 0x48: 178480,
  0x52: 187990, 0x69: 91810, 0x6e: 2940,
};
/** Request `bytes`, wait for function `want` (or a refusal); `size`: the reply's size when not the whole kind. */
export async function ask(api, bytes, want, size) {
  const c = api.g.client;
  unit.api = api;
  const n = size ?? REPLY_BYTES[want] ?? 200;
  const timeout = (c.s?.timeout ?? 2500) + (n / (c.s?.bytesPerSecond ?? 2900)) * 1000 + 1500;
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => [want, 0x24].includes(fn(r)), timeout });
  const r = reply.raw ?? reply;
  if (fn(r) !== want) throw new Error(`The ${api.g?.def?.unitName || 'microX'} refused the request (data load error).`);
  return r;
}

// Reads may switch the unit's mode or selection, so one runs at a time.
let busy = Promise.resolve();
export const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };

/** The unit's mode (12 -> 42), for use inside a serial read (calling readMode there would wait for itself). */
export async function modeNow(api) {
  try { noteModeData(await ask(api, msg.modeRequest(api.ctx), 0x42)); } catch { /* no reply: keep what is known */ }
  return unit.mode;
}
export const readMode = serial(modeNow);

// ------------------------------------------------------------------ identity
// Identity reply F0 7E 0g 06 02 42 7A 00 mm 00 v1 v2 v3 v4 F7: family 7A 00, member 09 the microX, 01 the X50 (Korg's
// editor accepts only its own model's member); g is the global MIDI channel. The microX here answers
// F0 7E 00 06 02 42 7A 00 09 00 01 00 01 08 F7 on USB and on MIDI OUT alike.
export function parseIdentity(raw) {
  if (!raw || raw.length < 15 || raw[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 0x06 || raw[4] !== 0x02 || raw[5] !== 0x42 || raw[6] !== MODEL || raw[7] !== 0) return null;
  const model = raw[8] === MEMBER.microX ? 'microX' : raw[8] === MEMBER.X50 ? 'X50' : null;
  return model ? { model, channel: raw[2] & 15, version: Array.from(raw.slice(10, 14)) } : null;
}
/** def.identity of a model: its own member only (the two share the OS, but the X50 has 4 program banks and no
 *  external control sets). */
export const identityFor = (model) => (raw) => parseIdentity(raw)?.model === model.key;
export const isIdentity = identityFor(MICROX);
export const describeIdentity = (raw) => { const i = parseIdentity(raw); return i ? `Korg ${i.model} (global channel ${i.channel + 1})` : null; };
export const identityRequest = () => [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
const REQUESTS = [0x12, 0x10, 0x19, 0x16, 0x0e, 0x0f, 0x1c, 0x1d, 0x18, 0x0d, 0x34, 0x1e];
/** def.isRequest: what asks the microX for a reply. */
export const isRequest = (raw) => REQUESTS.includes(fn(raw)) || (raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x01);
/** def.isOwn: the microX's SysEx and its identity reply. */
export const isOwn = (raw) => isMx(raw) || !!parseIdentity(raw);
export const portsFor = (model) => Object.freeze({ input: model.port, output: model.port });
export const PORTS = portsFor(MICROX);

// ------------------------------------------------------------------ connections
// USB (Korg's driver: input "microX 1 KEYBOARD", output "microX 1 SOUND"; the plain class driver names them
// "microX") and MIDI IN / OUT both carry everything. MIDI Clock can follow either (GLOBAL > MIDI: Ext-MIDI, Ext-USB,
// Auto). Over DIN the dumps take their time on the wire (all data: about 5 1/2 minutes at 31 250 baud).
const LINK_CAN = ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'];
const isUsb = (name) => /micro\s*x|\bx\s*-?\s*50\b/i.test(name || '');
/** def.link of a model: USB (Korg's driver names the ports "<model> 1 KEYBOARD" / "<model> 1 SOUND") or MIDI IN / OUT. */
export const linkFor = (model) => ({ output = '', input = '' } = {}) => {
  const usb = output ? isUsb(output) : isUsb(input);
  const mixed = !!output && !!input && isUsb(output) !== isUsb(input);
  const note = mixed ? ' The input and the output are on different connections.' : '';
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

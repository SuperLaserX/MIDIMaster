// Ketron SD2: settings <-> messages. F0 26 7B <code> [00] data F7, controllers, NRPN and RPN, and four Roland GS addresses that its
// OS takes for what Ketron's own messages cannot reach (docs/devices/ketron-sd2.md).
import { BANKS } from './ketron-sd2-data.js';
import { NO_CHANNEL, PAGES, take, upTo, valuesOf } from './ketron-sd2-params.js';

const { parts, master, drums } = PAGES;
export const DRUM_CHANNEL = 9;
const u8 = (l) => Uint8Array.from(l);
export const sx = (code, ...data) => u8([0xf0, 0x26, 0x7b, code, 0, ...data, 0xf7]);
const scaleMessage = (part, values) => u8([0xf0, 0x26, 0x7b, 0x0a, part, ...values, 0xf7]);
const gs = (lo, v) => u8([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x01, lo, v, (128 - ((0x41 + lo + v) & 127)) & 127, 0xf7]);
export const reset = () => sx(0x0e, 0);
const port = (n) => sx(0x30, n), rxMessage = (part, ch) => sx(0x12, part, ch);
const nrpn = (ch, msb, lsb, v) => [[0xb0 | ch, 99, msb], [0xb0 | ch, 98, lsb], [0xb0 | ch, 6, v]], rpn = (ch, n, v) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, n], [0xb0 | ch, 6, v]];

// ---------------------------------------------------------------- one wire
const partOf = (w) => Number(w.key.split(':')[0]), kindOf = (w) => w.key.split(':')[1];
/** Channel messages for a part, or null where the setting has a message of its own. */
function onChannel(w, d, ch) {
  const kind = kindOf(w), v = valuesOf(w, d), m = /^(cc|nrpn|rpn)(\d+)$/.exec(kind), n = m && Number(m[2]);
  if (!m) return kind === 'mode' ? [[0xb0 | ch, v[0] ? 126 : 127, 0]] : null;
  return m[1] === 'cc' ? [[0xb0 | ch, n, v[0]]] : m[1] === 'nrpn' ? nrpn(ch, n >> 8, n & 127, v[0]) : rpn(ch, n, v[0]);
}
function direct(w, d) {
  const part = partOf(w), kind = kindOf(w), v = valuesOf(w, d);
  return kind === 'fx' ? [sx(0x0b, part, v[0])] : kind === 'scale' ? [scaleMessage(part, v)] : [sx(Number(kind.slice(1)), part, v[0])];
}
/** Bank select takes a part away from the drums or gives it to them, and the drum message sets program 1: so in this order. */
const soundOn = (w, d, ch) => { const part = partOf(w), [k, program] = valuesOf(w, d), b = BANKS[k] ?? BANKS[0]; return [[0xb0 | ch, 0, b.bank], ...(b.bank === 4 ? [] : [sx(0x0f, part, b.drum)]), [0xc0 | ch, program]]; };
const channelled = (w, d, ch) => (kindOf(w) === 'sound' ? soundOn(w, d, ch) : onChannel(w, d, ch));
/** Parts 17 to 32 hear channel messages, and take a new channel, only while the unit listens to its second port. */
const ported = (part, msgs) => (part < 16 ? msgs : [port(1), ...msgs, port(0)]);

const rxOf = (d, i) => d[parts.rx(i)], bankOf = (i) => upTo(16, i & 16);
/**
 * One setting of a part. Where other parts share its channel, they are Off for that moment; a part that is Off gets a channel for it.
 */
function partMessages(w, d) {
  const i = partOf(w);
  if (kindOf(w) === 'rx') return ported(i, [rxMessage(i, rxOf(d, i))]);
  const off = rxOf(d, i) === NO_CHANNEL, ch = off ? i & 15 : rxOf(d, i), msgs = channelled(w, d, ch);
  if (!msgs) return direct(w, d);
  const others = bankOf(i).filter((k) => k !== i && rxOf(d, k) === ch);
  return ported(i, [...others.map((k) => rxMessage(k, NO_CHANNEL)), ...(off ? [rxMessage(i, ch)] : []), ...msgs, ...(off ? [rxMessage(i, NO_CHANNEL)] : []), ...others.map((k) => rxMessage(k, ch))]);
}
/** All parts: each on a channel of its own first, and on the channels of the page at the end. */
function allParts(d) {
  const of = (i, f) => parts.wires.filter((w) => partOf(w) === i && kindOf(w) !== 'rx').flatMap(f), out = [];
  for (const b of [0, 16]) {
    const own = upTo(16, b).flatMap((i) => [rxMessage(i, i & 15)]), set = upTo(16, b).flatMap((i) => of(i, (w) => channelled(w, d, i & 15) ?? direct(w, d)));
    out.push(...ported(b, [...own, ...set, ...upTo(16, b).filter((i) => rxOf(d, i) !== (i & 15)).map((i) => rxMessage(i, rxOf(d, i)))]));
  }
  return out;
}
function masterWire(w, d, ch) {
  const v = valuesOf(w, d), m = /^(x|cc|gs)(.+)$/.exec(w.key);
  return m[1] === 'x' ? sx(Number(m[2]), ...v) : m[1] === 'cc' ? [0xb0 | ch, Number(m[2]), v[0]] : gs(parseInt(m[2], 16), v[0]);
}
const drumWire = (w, d) => { const [msb, n] = w.key.slice(1).split(':').map(Number); return nrpn(DRUM_CHANNEL, msb, n, valuesOf(w, d)[0]); };

/** page: 'parts' | 'master' | 'drums' */
export function messagesOf(page, w, d, ch = 0) {
  if (page === 'parts') return partMessages(w, d);
  if (page === 'drums') return drumWire(w, d);
  return [w, ...(w.follow ?? [])].map((x) => masterWire(x, d, ch)); // (a new program brings values of its own: ours follow)
}
export const allOf = (page, d, ch = 0) => (page === 'parts' ? allParts(d) : page === 'drums' ? drums.wires.flatMap((w) => drumWire(w, d)) : master.wires.map((w) => masterWire(w, d, ch)));

// ---------------------------------------------------------------- what a message sets: for files and the demo unit
/** {code, data} of a message F0 26 7B. */
export function parseSx(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x26 || raw[2] !== 0x7b || raw.length < 6 || raw[raw.length - 1] !== 0xf7) return null;
  return raw[3] === 0x0a ? { code: 0x0a, data: Array.from(raw.slice(4, -1)) } : raw[4] ? null : { code: raw[3], data: Array.from(raw.slice(5, -1)) };
}
export const parseGs = (raw) => (raw?.length === 11 && [0xf0, 0x41, undefined, 0x42, 0x12, 0x40, 0x01].every((b, i) => b === undefined || raw[i] === b) && raw[10] === 0xf7 ? { lo: raw[7], v: raw[8] } : null);
const PART_CODES = new Set([0x3e, 0x3f, 0x40, 0x41, 0x42, 0x43, 0x44, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65]);

/** A reader of messages: images of the three pages, and which of their settings were set. */
export class Unit {
  constructor() { this.pages = Object.fromEntries(Object.keys(PAGES).map((k) => [k, PAGES[k].init()])); this.port = 0; this.number = new Map(); this.bank = new Map(); this.set = new Set(); this.unknown = []; }
  put(page, key, values) {
    const P = PAGES[page], w = P.byKey.get(key), d = this.pages[page]; if (!w || values.some((v) => !(v >= 0))) return false;
    const type = page === 'master' && P.params.find((p) => p.wire === w && /\.type$/.test(p.key));
    if (type) type.set(d, values[0]); else if (key.endsWith(':sound')) take(w, d, values); else for (const [i, o] of w.at.entries()) if (!w.take) { const p = P.params.find((q) => q.offset === o); if (p.set) p.set(d, values[i]); else d[o] = values[i]; }
    if (w.take) w.take(d, values);
    this.set.add(`${page}|${key}`); return true;
  }
  /** The parts that hear a channel on the port that is open. */
  hears(ch) { return bankOf(this.port * 16).filter((i) => rxOf(this.pages.parts, i) === ch); }
  each(ch, f) { const l = this.hears(ch); return l.length > 0 && l.map(f).every(Boolean); }
  handle(raw) { const ok = this.read(raw); if (!ok) this.unknown.push(raw); return ok; }
  read(raw) {
    const b = Array.from(raw), ch = b[0] & 15, s = parseSx(b), g = parseGs(b);
    if (g) return this.put('master', `gs${g.lo.toString(16)}`, [g.v]);
    if (s) return this.sysex(s);
    if ((b[0] & 0xf0) === 0xc0) return this.each(ch, (i) => { const at = parts.byKey.get(`${i}:sound`).at, d = this.pages.parts, bank = this.bank.get(i) ?? 0, drum = BANKS[d[at[0]]].drum, k = BANKS.findIndex((x) => x.bank === bank && (x.bank === 4 || x.drum === drum)); return this.put('parts', `${i}:sound`, [k < 0 ? 0 : k, b[1]]); });
    if ((b[0] & 0xf0) !== 0xb0) return b[0] < 0xf0;
    const [, n, v] = b, at = `${this.port}:${ch}`, now = this.number.get(at) ?? {};
    if (n === 0) return this.each(ch, (i) => { this.bank.set(i, v); if (v === 4) this.pages.parts[parts.byKey.get(`${i}:sound`).at[0]] = 6; return true; });
    if ([98, 99, 100, 101].includes(n)) { this.number.set(at, n > 99 ? { kind: 'rpn', msb: n === 101 ? v : now.msb, lsb: n === 100 ? v : now.lsb } : { kind: 'nrpn', msb: n === 99 ? v : now.msb, lsb: n === 98 ? v : now.lsb }); return true; }
    if (n === 6) return now.kind === 'nrpn' && now.msb >= 0x18 ? this.put('drums', `d${now.msb}:${now.lsb}`, [v]) : this.each(ch, (i) => this.put('parts', `${i}:${now.kind}${now.kind === 'rpn' ? now.lsb : now.msb << 8 | now.lsb}`, [v]));
    if (n === 126 || n === 127) return this.each(ch, (i) => this.put('parts', `${i}:mode`, [127 - n]));
    if (master.byKey.has(`cc${n}`)) return this.put('master', `cc${n}`, [v]);
    return this.each(ch, (i) => this.put('parts', `${i}:cc${n}`, [v]));
  }
  sysex({ code, data }) {
    const [part, v] = data, d = this.pages.parts;
    if (code === 0x0a) return data.length === 13 && upTo(32).filter((i) => part === 0x7f || part === i).map((i) => this.put('parts', `${i}:scale`, data.slice(1))).every(Boolean);
    if (code === 0x30) { this.port = part & 1; return true; }
    if (code === 0x0e) { const keep = this.pages.master; this.pages = Object.fromEntries(Object.keys(PAGES).map((k) => [k, PAGES[k].init()])); for (const w of master.wires) if (!/^(x[012]|cc8|gs|x11[6-9])/.test(w.key) || w.key === 'x12' || w.key === 'x17') for (const o of w.at) this.pages.master[o] = keep[o]; this.bank.clear(); return true; }
    if (code === 0x12) return part >> 4 === this.port && v <= NO_CHANNEL && this.put('parts', `${part}:rx`, [v]);
    if (code === 0x0f) { if (!(part < 32)) return false; const at = parts.byKey.get(`${part}:sound`).at; d[at[0]] = v ? 5 : 0; d[at[1]] = 0; return true; }
    if (code === 0x0b) return this.put('parts', `${part}:fx`, [v]);
    if (PART_CODES.has(code)) return this.put('parts', `${part}:x${code}`, [v]);
    return this.put('master', `x${code}`, data);
  }
}

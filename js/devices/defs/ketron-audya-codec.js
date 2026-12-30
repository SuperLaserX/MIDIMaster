// Ketron Audya: settings <-> messages. F0 26 7B <code> 00 data F7, F0 26 7B <code> 03 data F7, controllers, RPN and NRPN, and the
// buttons F0 26 7C 03 and foot switches F0 26 79 03 (docs/devices/ketron-audya.md).
import { BANKS, DRUMS, GROOVE } from './ketron-audya-data.js';
import { GM, KEYBOARD, PAGES, take, upTo, valuesOf, VOICETRON } from './ketron-audya-params.js';

const u8 = (l) => Uint8Array.from(l), msg = (code, sub, ...data) => u8([0xf0, 0x26, 0x7b, code, sub, ...data, 0xf7]);
export const sx = (code, ...data) => msg(code, 0, ...data), sy = (code, ...data) => msg(code, 3, ...data);
export const button = (n, down) => u8([0xf0, 0x26, 0x7c, 3, n, down ? 127 : 0, 0xf7]), foot = (n, on) => u8([0xf0, 0x26, 0x79, 3, n, on ? 127 : 0, 0xf7]);
const run = (a, b) => upTo(b - a + 1, a);
/**
 * Buttons that this editor never presses and never lets out of a file. The display decides what most of them do: in the Disk menu the
 * F keys delete and format, on other pages they save, and Enter and the USER keys say yes to it. 39 .. 7F have no name in the manual.
 */
export const NO_BUTTON = new Map([[0x1c, 'Save'], [0x1e, 'Enter'], [0x3b, 'Disk'], [0x7a, 'Record'], [0x10, 'User'], ...run(0x20, 0x2e).map((n) => [n, `F${n - 0x1f}`]), ...[0x39, 0x56, 0x77, 0x7d, 0x7e, 0x7f].map((n) => [n, 'a button without a name'])]);
export const NO_FOOT = new Set([0x7e, 0x7f]);
/** Buttons of the SD series (F0 26 7C tab status): the OS's own table, tab -> button. Tabs that are not here do nothing. */
const SD_TABS = new Map([...run(0, 15).map((n) => [n, n]), ...Object.entries({ 0x10: 0x3f, 0x11: 0x5a, 0x13: 0x57, 0x15: 0x15, 0x18: 0x11, 0x19: 0x52, 0x1b: 0x4b, 0x1c: 0x55, 0x1d: 0x62, 0x1e: 0x63, 0x1f: 0x64, 0x22: 0x74, 0x23: 0x5d, 0x2c: 0x67, 0x2d: 0x68, 0x2e: 0x69, 0x2f: 0x6a, 0x32: 0x12, 0x34: 0x72, 0x38: 0x6b, 0x39: 0x6b, 0x3a: 0x6b, 0x3b: 0x6c, 0x40: 0x70, 0x41: 0x6f, 0x45: 0x4a, 0x48: 0x6d, 0x49: 0x1a, 0x4a: 0x7b, 0x4b: 0x50, 0x4c: 0x51, 0x4d: 0x78, 0x50: 0x65, 0x51: 0x66, 0x53: 0x16, 0x59: 0x17, 0x5a: 0x18, 0x5b: 0x58, 0x5d: 0x35, 0x5e: 0x6e, 0x5f: 0x1f, 0x6a: 0x1e, 0x6b: 0x31, 0x6c: 0x32, 0x6d: 0x34, 0x6e: 0x33, 0x6f: 0x79 }).map(([k, v]) => [Number(k), v]), ...run(0, 9).flatMap((n) => [[0x60 + n, 0x40 + n], [0x70 + n, 0x20 + n]])]);
/** Song number 1 to 255: the OS keeps only 8 bits of it, though the manual says 9999. */
export const songMessage = (n) => sx(0x0b, Math.floor(n / 100), n % 100);
/** Registration 1 up, on the channel of the part Registration. */
export const registrationMessages = (n, ch) => [[0xb0 | ch, 0, (n - 1) >> 7], [0xc0 | ch, (n - 1) & 127]];
const nrpn = (ch, msb, lsb, v) => [[0xb0 | ch, 99, msb], [0xb0 | ch, 98, lsb], [0xb0 | ch, 6, v]], rpn = (ch, n, v) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, n], [0xb0 | ch, 6, v]];

// ---------------------------------------------------------------- the parts
const partOf = (w) => Number(w.key.split(':')[0]), kindOf = (w) => w.key.split(':')[1];
const isGm = (P) => P.parts === GM, rxMessage = (P, i, v) => sx(isGm(P) ? 0x12 : 0x13, P.parts[i].id, v);
/** Voice or drums first: that message sets the bank to 0. Bank 4 makes the part a drum part by itself. The OS refuses the message for part 10, which keeps the drums. */
function soundOn(P, w, d, ch) {
  const part = P.parts[partOf(w)], [k, program] = valuesOf(w, d), b = BANKS[k], free = isGm(P) && part.kind !== 'drum';
  if (k === VOICETRON) return [sx(0x33, part.id, 1)];
  return [...(free && k !== GROOVE ? [sx(0x0f, part.id, k === DRUMS ? 1 : 0)] : []), [0xb0 | ch, 0, b.bank], [0xc0 | ch, program]];
}
/** Messages of a setting on the part's channel, or null where it has one that names the part. */
function channelled(P, w, d, ch) {
  const kind = kindOf(w), v = valuesOf(w, d)[0], m = /^(cc|nrpn|rpn)(\d+)$/.exec(kind), n = m && Number(m[2]);
  if (kind === 'sound') return soundOn(P, w, d, ch);
  if (kind === 'mode') return [[0xb0 | ch, v ? 126 : 127, 0]];
  return !m ? null : m[1] === 'cc' ? [[0xb0 | ch, n, v]] : m[1] === 'nrpn' ? nrpn(ch, n >> 8, n & 127, v) : rpn(ch, n, v);
}
const direct = (P, w, d) => { const id = P.parts[partOf(w)].id, v = valuesOf(w, d)[0], gm = isGm(P), code = { rx: gm ? 0x12 : 0x13, tx: gm ? 0x18 : 0x19, x26: 0x1a }[kindOf(w)]; return [sx(code, id, v)]; };
/**
 * One setting of a part. Where other parts share its channel, they are Off for that moment. A part that is Off gets a channel that no
 * other part has, for that moment; where all sixteen are taken, it gets the first, and the parts on that wait.
 */
function partMessages(P, w, d) {
  const i = partOf(w), rx = P.rx.map((o) => d[o]), off = !rx[i], ch = off ? upTo(16, 1).reverse().find((c) => !rx.includes(c)) ?? 1 : rx[i], msgs = channelled(P, w, d, ch - 1);
  if (!msgs) return direct(P, w, d);
  const others = rx.flatMap((c, k) => (k !== i && c === ch ? [k] : []));
  return [...others.map((k) => rxMessage(P, k, 0)), ...(off ? [rxMessage(P, i, ch)] : []), ...msgs, ...(off ? [rxMessage(P, i, 0)] : []), ...others.map((k) => rxMessage(P, k, ch))];
}
/** All parts: each alone on channel 1 first, and on the channels of the page at the end. */
function allParts(P, d) {
  const parts = P.parts.map((_, i) => i), out = parts.map((i) => rxMessage(P, i, 0));
  for (const i of parts) {
    const own = P.wires.filter((w) => partOf(w) === i && kindOf(w) !== 'rx'), on = own.flatMap((w) => channelled(P, w, d, 0) ?? []);
    out.push(...own.flatMap((w) => (channelled(P, w, d, 0) ? [] : direct(P, w, d))), ...(on.length ? [rxMessage(P, i, 1), ...on, rxMessage(P, i, 0)] : []));
  }
  return [...out, ...parts.filter((i) => d[P.rx[i]]).map((i) => rxMessage(P, i, d[P.rx[i]]))];
}

// ---------------------------------------------------------------- the other pages
function wireMessages(page, w, d) {
  if (w.local) return [];
  const v = valuesOf(w, d), m = /^(x|y|n|d|bar)(\d+)(?:[.:](\d+))?$/.exec(w.key), n = m && Number(m[2]);
  if (w.key === 'scale') return [u8([0xf0, 0x26, 0x7b, 0x0a, ...v, 0xf7])];
  if (m[1] === 'n' || m[1] === 'd') return nrpn(d[PAGES[page].at.channel] - 1, n, Number(m[3]), v[0]);
  return [m[1] === 'bar' ? sx(0x40, 0x40 + n, v[0]) : (m[1] === 'x' ? sx : sy)(n, ...v)];
}
export const messagesOf = (page, w, d) => (PAGES[page].parts ? partMessages(PAGES[page], w, d) : wireMessages(page, w, d));
/** The whole page. Settings that recall a preset are left out: it would change the others. */
export const allOf = (page, d) => (PAGES[page].parts ? allParts(PAGES[page], d) : PAGES[page].wires.filter((w) => !w.once).flatMap((w) => wireMessages(page, w, d)));

// ---------------------------------------------------------------- what a message sets: for files, names of messages and the demo unit
/** { code, sub, data } of a message F0 26 7B. */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x26 || raw[2] !== 0x7b || raw.length < 7 || raw[raw.length - 1] !== 0xf7) return null;
  return raw[3] === 0x0a && raw[4] !== 3 | raw.length === 18 ? { code: 0x0a, sub: 0, data: Array.from(raw.slice(4, -1)) } : { code: raw[3], sub: raw[4], data: Array.from(raw.slice(5, -1)) };
}
/** { kind: 'button' | 'foot', n, on } of a press; n is null where the unit does nothing. The OS reads any foot switch message, whatever its fourth byte. */
export function parsePress(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x26 || (raw[2] !== 0x7c && raw[2] !== 0x79)) return null;
  if (raw[2] === 0x79) return { kind: 'foot', n: raw[4] ?? null, on: raw[5] === 127 };
  return raw[3] === 3 && raw.length !== 6 ? { kind: 'button', n: raw[4] ?? null, on: raw[5] === 127 } : { kind: 'button', n: SD_TABS.get(raw[3]) ?? null, on: raw[4] === 127 };
}
/** Why a message must not go out, or null. */
export function blocked(raw) {
  const p = parsePress(raw), s = parse(raw);
  if (p?.kind === 'button' && NO_BUTTON.has(p.n)) return `it presses ${NO_BUTTON.get(p.n)}, which can save, delete, format or record`;
  if (p?.kind === 'foot' && NO_FOOT.has(p.n)) return 'it is a foot switch function without a name';
  if (s?.sub === 3 && (s.code === 0x60 || s.code === 0x61)) return 'it loads a style by name, and the unit can lose its present style if there is no such file';
  return raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 ? 'it loads data into the unit in a way that is not known' : null;
}
const PARTS = { gm: PAGES.gm, keyboard: PAGES.keyboard };

/** A reader of messages: images of the pages, and which of their settings were set. input: the pages of the parts that hear channel messages. */
export class Unit {
  constructor(input = 'gm') { this.input = input; this.pages = Object.fromEntries(Object.keys(PAGES).map((k) => [k, PAGES[k].init()])); this.number = new Map(); this.bank = new Map(); this.set = new Set(); this.unknown = []; this.pressed = []; }
  put(page, key, values) {
    const P = PAGES[page], w = P.byKey.get(key); if (!w || values.length < 1 || values.some((v) => !(v >= 0))) return false;
    const list = P.params.filter((p) => p.wire === w); if (!w.take && (values.length !== w.at.length || list.some((p, i) => (p.options && !p.dynamic ? !p.options.some(([v]) => v === values[i]) : values[i] < p.min || values[i] > p.max)))) return false;
    take(w, this.pages[page], values); this.set.add(`${page}|${key}`); return true;
  }
  hears(ch) { const P = PARTS[this.input]; return P.rx.flatMap((o, i) => (this.pages[this.input][o] === ch + 1 ? [i] : [])); }
  /** True where a part hears the channel and all of them take the message. */
  each(ch, f) { const l = this.hears(ch); return l.length > 0 && l.map(f).every(Boolean); }
  handle(raw) { const ok = this.read(Array.from(raw)); if (!ok) this.unknown.push(raw); return ok; }
  kind(i, to) { // what a GM part plays; part 10 keeps the drums
    const P = PAGES.gm, d = this.pages.gm; if (!(i >= 0 && i < 16) || i === 9) return false;
    const at = P.at(i, 'bank'), now = BANKS[d[at]]?.kind ?? 'voicetron'; if (to === 'voicetron') { for (const k of upTo(16)) if (d[P.at(k, 'bank')] === VOICETRON) d[P.at(k, 'bank')] = 0; d[at] = VOICETRON; } else if (to === 'drum' ? now !== 'drum' && now !== 'groove' : now !== 'voice') d[at] = to === 'drum' ? DRUMS : 0;
    if (to === 'voicetron' || BANKS[d[at]]?.bank === 0) d[at + 1] = 0; this.set.add(`gm|${i}:sound`); return true;
  }
  read(b) {
    const ch = b[0] & 15, s = parse(b), press = parsePress(b);
    if (press) { if (press.n !== null) this.pressed.push(press); return press.n !== null; }
    if (s) return this.sysex(s);
    const P = PARTS[this.input], own = this.input;
    if ((b[0] & 0xf0) === 0xc0) return this.each(ch, (i) => { const at = P.at(i, 'bank'), d = this.pages[own]; if (at === undefined) return P.parts[i].title === 'Registration'; const cc = this.bank.get(`${own}${i}`) ?? 0, kind = BANKS[d[at]]?.kind, k = BANKS.findIndex((x) => x.bank === cc && (cc !== 0 || (x.kind === 'voice') === (kind === 'voice'))); return this.put(own, `${i}:sound`, [k < 0 ? 0 : k, b[1]]); });
    if ((b[0] & 0xf0) !== 0xb0) return b[0] < 0xf0;
    const [, n, v] = b, now = this.number.get(ch) ?? {};
    if (n === 0) return this.each(ch, (i) => { this.bank.set(`${own}${i}`, v); const at = P.at(i, 'bank'); if (v === 4 && at !== undefined) this.pages[own][at] = GROOVE; return true; });
    if ([98, 99, 100, 101].includes(n)) { this.number.set(ch, n > 99 ? { kind: 'rpn', msb: n === 101 ? v : now.msb, lsb: n === 100 ? v : now.lsb } : { kind: 'nrpn', msb: n === 99 ? v : now.msb, lsb: n === 98 ? v : now.lsb }); return true; }
    if (n === 6 && now.kind === 'nrpn' && now.msb >= 0x60) return this.put('voicetron', `n${now.msb}.${now.lsb}`, [v]);
    if (n === 6 && now.kind === 'nrpn' && now.msb >= 0x18) return this.put('drums', `d${now.msb}:${now.lsb}`, [v]);
    const key = n === 6 ? `${now.kind}${now.kind === 'rpn' ? now.lsb : now.msb << 8 | now.lsb}` : n === 126 || n === 127 ? 'mode' : `cc${n}`;
    return this.each(ch, (i) => this.put(own, `${i}:${key}`, [key === 'mode' ? 127 - n : v]));
  }
  sysex({ code, sub, data }) {
    const [part, v] = data, on = (page, id) => PAGES[page].parts.findIndex((p) => p.id === id), first = (key, values) => ['effects', 'master', 'micro', 'voicetron'].some((k) => this.put(k, key, values));
    if (sub === 0) {
      if (code === 0x0a && data.length === 13) return this.put('master', 'scale', data);
      if (code === 0x12 || code === 0x18 || code === 0x1a) return data.length === 2 && this.put('gm', `${on('gm', part)}:${code === 0x12 ? 'rx' : code === 0x18 ? 'tx' : 'x26'}`, [v]);
      if (code === 0x13 || code === 0x19) return data.length === 2 && this.put('keyboard', `${on('keyboard', part)}:${code === 0x13 ? 'rx' : 'tx'}`, [v]);
      if (code === 0x0f) return v < 2 && this.kind(part, v ? 'drum' : 'voice');
      if (code === 0x33) return v < 2 && this.kind(part, v ? 'voicetron' : 'voice');
      if (code === 0x40) return this.put('master', `bar${part - 0x40}`, [v]);
      if (code === 0x0b) return data.length === 2 && data.every((x) => x < 100);
      return first(`x${code}`, data);
    }
    if (sub !== 3) return false;
    return first(`y${code}`, data);
  }
}

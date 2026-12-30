// Ketron SD7, SD9, SD40, SD60 and SD90: settings <-> messages (docs/devices/ketron-sd9.md). The wires are explained in ketron-sd-params.js.
import { GROOVE, take, upTo, valuesOf } from './ketron-sd-params.js';

const u8 = (l) => Uint8Array.from(l), run = (a, b) => upTo(b - a + 1, a);
/** F0 26 7B code type data F7: type 5 for effects and voices, type 0 for the keyboard. */
export const sx = (code, ...data) => u8([0xf0, 0x26, 0x7b, code, 5, ...data, 0xf7]), sz = (code, ...data) => u8([0xf0, 0x26, 0x7b, code, 0, ...data, 0xf7]);
const gs = (page, addr, v) => u8([0xf0, 0x41, 0, 0x42, 0x12, 0x40, page, addr, v, (128 - ((0x40 + page + addr + v) & 127)) & 127, 0xf7]);
/** GS numbers the parts with that of channel 10 first. */
const gsPart = (place) => (place === 9 ? 0 : place < 9 ? place + 1 : place), placeOf = (x) => (x === 0 ? 9 : x < 10 ? x - 1 : x);
const nrpn = (ch, msb, lsb, v) => [[0xb0 | ch, 99, msb], [0xb0 | ch, 98, lsb], [0xb0 | ch, 6, v]], rpn = (ch, n, v) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, n], [0xb0 | ch, 6, v]];
export const button = (n, down) => u8([0xf0, 0x26, 0x7c, 3, n, down ? 127 : 0, 0xf7]), foot = (n, on) => u8([0xf0, 0x26, 0x79, 5, n >> 7, n & 127, on ? 127 : 0, 0xf7]);
export const MIDI_RESET = sx(0x39, 1);
/**
 * Buttons that this editor never presses and never lets out of a file: the display decides what most of them do, and in some menus they
 * delete, format or save. The rest have no function in the unit's own table.
 */
const RISKY = [[0x1c, 'Save'], [0x1e, 'Enter'], [0x3b, 'Disk'], [0x7a, 'Record'], [0x10, 'User'], ...run(0x20, 0x2e).map((n) => [n, `F${n - 0x1f}`])];
export const NO_BUTTON = new Map([...RISKY, ...[0x33, 0x34, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x4c, 0x4d, 0x4e, 0x56, 0x5f, 0x76, 0x77, 0x79, 0x7d, 0x7e, 0x7f].map((n) => [n, 'a button without a function'])]);
export const NO_FOOT = new Map([[0x32, 'Enter'], [0x8c, 'Text Record'], [0x8f, 'a function without a name'], [0x90, 'Record']]);
/** Buttons as tabs (F0 26 7C tab status): the unit's own table, tab -> button. Tabs that are not here do nothing. */
const TABS = new Map([...run(0, 15).map((n) => [n, n]), ...Object.entries({ 0x10: 0x3f, 0x11: 0x5a, 0x13: 0x57, 0x15: 0x15, 0x18: 0x11, 0x19: 0x52, 0x1b: 0x4b, 0x1c: 0x55, 0x1d: 0x62, 0x1e: 0x63, 0x1f: 0x64, 0x22: 0x74, 0x23: 0x5d, 0x2c: 0x67, 0x2d: 0x68, 0x2e: 0x69, 0x2f: 0x6a, 0x32: 0x12, 0x34: 0x72, 0x38: 0x6b, 0x39: 0x6b, 0x3a: 0x6b, 0x3b: 0x6c, 0x40: 0x70, 0x41: 0x6f, 0x45: 0x4a, 0x48: 0x6d, 0x49: 0x1a, 0x4a: 0x7b, 0x4b: 0x50, 0x4c: 0x51, 0x4d: 0x78, 0x50: 0x65, 0x51: 0x66, 0x53: 0x16, 0x59: 0x17, 0x5a: 0x18, 0x5b: 0x58, 0x5d: 0x35, 0x5e: 0x6e, 0x5f: 0x1f, 0x6a: 0x1e, 0x6b: 0x31, 0x6c: 0x32, 0x6d: 0x30, 0x6e: 0x2f, 0x6f: 0x79 }).map(([k, v]) => [Number(k), v]), ...run(0, 9).flatMap((n) => [[0x60 + n, 0x40 + n], [0x70 + n, 0x20 + n]])]);
/** Bank select and program on a channel 1 to 16. */
export const programMessages = (ch, bank, program) => [[0xb0 | ch - 1, 0, bank], [0xc0 | ch - 1, program]];
/** Registration 1 to 1024 of bank 1 to 4, on the channel of the part Registration. */
export const registrationMessages = (ch, bank, n) => programMessages(ch, (bank - 1) << 3 | (n - 1) >> 7, (n - 1) & 127);

// ---------------------------------------------------------------- settings -> messages
const partOf = (w) => Number(w.key.split(':')[0]), kindOf = (w) => w.key.split(':')[1], ALL_ON = 127;
/** A setting of a part. Settings on a channel need one: a keyboard part that is Off gets nothing. */
function partMessages(BANKS, P, w, d, channels = P.channels(d)) {
  const i = partOf(w), kind = kindOf(w), v = valuesOf(w, d), ch = channels[i] - 1, m = /^(cc|nrpn|rpn|v|r)(\d+)$/.exec(kind), n = m && Number(m[2]);
  if (w.local) return [];
  if (kind === 'x26') return [sx(26, i, v[0] ? ALL_ON : 0)]; const program = () => { const [k, n] = valuesOf(P.byKey.get(`${i}:sound`), d); return programMessages(ch + 1, BANKS[k].bank, n); }, drums = () => d[P.at(i, 'bank')] === GROOVE;
  // A part that does not drive the Voicetron becomes a voice part by this message, also one that had a sound of the bank Grooves.
  if (kind === 'x51') return [sz(51, i, v[0]), ...(!v[0] && drums() ? program() : [])]; if (kind === 'efx') { const [code, id] = P.parts[i].efx; return [sx(code, id, v[0] ? ALL_ON : 0)]; }
  if (m?.[1] === 'v' || m?.[1] === 'r') return [gs((m[1] === 'v' ? 0x10 : 0x20) | gsPart(P.parts[i].place), n, v[0])];
  if (ch < 0) return [];
  if (kind === 'sound') return [...(P.byKey.has(`${i}:x51`) && P.parts[i].kind === 'voice' && !drums() && !d[P.at(i, 'voicetron')] ? [sz(51, i, 0)] : []), ...program()];
  if (kind === 'mode') return [[0xb0 | ch, v[0] ? 126 : 127, 0]];
  return m[1] === 'cc' ? [[0xb0 | ch, n, v[0]]] : m[1] === 'nrpn' ? nrpn(ch, 1, n, v[0]) : rpn(ch, n, v[0]);
}
function wireMessages(P, w, d, channel = P.at.channel === undefined ? 1 : d[P.at.channel]) {
  if (w.local) return [];
  const [v] = valuesOf(w, d), [, t, a, b] = /^([a-z])(\d+)(?:\.(\d+))?$/.exec(w.key), n = Number(a);
  if (t === 's') return [b === undefined ? sx(n, v) : sx(n, v, Number(b))];
  return t === 'z' ? [sz(n, v)] : t === 'g' ? [gs(1, n, v)] : t === 'c' ? [[0xb0 | channel - 1, n, v]] : nrpn(channel - 1, n, Number(b), v);
}
// ---------------------------------------------------------------- what a message sets: for files, names of messages and the demo unit
/** { code, sub, data } of a message F0 26 7B. */
export const parse = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x26 && raw[2] === 0x7b && raw.length >= 7 && raw[raw.length - 1] === 0xf7 ? { code: raw[3], sub: raw[4], data: Array.from(raw.slice(5, -1)) } : null);
const parseGs = (raw) => { const g = raw?.length === 11 && raw[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x42 && raw[4] === 0x12 && raw[5] === 0x40 ? { page: raw[6], addr: raw[7], v: raw[8] } : null; return g && gs(g.page, g.addr, g.v)[9] === raw[9] ? g : null; };
/** { kind, n, on } of a press; n is null where the unit does nothing. `odd`: a form with other numbers, which this editor does not use. */
export function parsePress(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x26 || (raw[2] !== 0x7c && raw[2] !== 0x79)) return null;
  if (raw[2] === 0x79) return raw[3] === 5 && raw.length === 8 ? { kind: 'foot', n: raw[4] * 128 + raw[5] < 176 ? raw[4] * 128 + raw[5] : null, on: raw[6] === 127 } : { kind: 'foot', n: null, odd: true, on: false };
  if (raw.length === 6) return { kind: 'button', n: TABS.get(raw[3]) ?? null, on: raw[4] === 127 };
  return raw[3] === 3 && raw.length === 7 ? { kind: 'button', n: raw[4], on: raw[5] === 127 } : { kind: 'button', n: null, odd: true, on: false };
}
/** Why a message must not go out, or null. */
export function blocked(raw) {
  const p = parsePress(raw), no = p?.n !== null && (p?.kind === 'button' ? NO_BUTTON : p && NO_FOOT)?.get(p.n);
  if (p?.odd) return 'it presses a button or foot switch with a number that the editor does not know';
  return no ? `it presses ${no}, which can save, delete, format or record, or does nothing` : null;
}
const LATER = ['effects', 'efx', 'micro', 'voicetron'];
/** The messages of a unit's pages (setOf in ketron-sd-params.js), and a reader of them. */
export function codec({ BANKS, PAGES }) {
  const messagesOf = (page, w, d) => (PAGES[page].parts ? partMessages(BANKS, PAGES[page], w, d) : wireMessages(PAGES[page], w, d));
  /** A whole page. Settings that recall a preset are left out: it would change the others. `file`: on the channels of the start values. */
  const allOf = (page, d, file = false) => {
    const P = PAGES[page], start = file && P.init(), wires = P.wires.filter((w) => !w.once);
    return P.parts ? wires.flatMap((w) => partMessages(BANKS, P, w, d, P.channels(start || d))) : wires.flatMap((w) => wireMessages(P, w, d, P.at.channel === undefined ? 1 : (start || d)[P.at.channel]));
  };
  /** A reader of messages: images of the pages, and which of their settings were set. input: the MIDI input, 'gm' or 'keyboard'. */
  class Unit {
    constructor(input = 'gm') { this.input = input; this.pages = Object.fromEntries(Object.keys(PAGES).map((k) => [k, PAGES[k].init()])); this.number = new Map(); this.bank = new Map(); this.set = new Set(); this.unknown = []; this.pressed = []; }
    put(page, key, values) {
      const P = PAGES[page], w = P.byKey.get(key); if (!w || w.local || values.length !== w.at.length) return false;
      const l = P.params.filter((p) => p.wire === w); if (l.some((p, i) => (p.options && !p.dynamic ? !p.options.some(([v]) => v === values[i]) : !(values[i] >= p.min && values[i] <= p.max)))) return false;
      take(w, this.pages[page], values); this.set.add(`${page}|${key}`); return true;
    }
    hears(ch) { return PAGES[this.input].channels(this.pages[this.input]).flatMap((c, i) => (c === ch + 1 ? [i] : [])); }
    handle(raw) { const ok = this.read(Array.from(raw)); if (!ok) this.unknown.push(raw); return ok; }
    read(b) {
      const press = parsePress(b), s = parse(b), g = parseGs(b), ch = b[0] & 15, own = this.input;
      if (press) { if (press.n !== null) this.pressed.push(press); return press.n !== null; }
      if (s) return this.sysex(s); if (g?.page === 1) return own === 'gm' && this.put('effects', `g${g.addr}`, [g.v]);
      if (g) { const i = PAGES[own].parts.findIndex((p) => p.place === placeOf(g.page & 15)), bend = g.page >> 4 === 2 && g.addr === 0x10; return i >= 0 && (bend ? this.put(own, `${i}:rpn0`, [g.v - 64]) : g.page >> 4 === 1 || g.page >> 4 === 2 ? this.put(own, `${i}:${g.page < 0x20 ? 'v' : 'r'}${g.addr}`, [g.v]) : false); }
      const parts = this.hears(ch), micro = own === 'keyboard' && ch + 1 === this.pages.micro[PAGES.micro.at.channel], each = (f) => parts.length > 0 && parts.map(f).every(Boolean);
      if ((b[0] & 0xf0) === 0xc0) return each((i) => { const at = PAGES[own].at(i, 'bank'), cc = this.bank.get(i) ?? 0, kind = PAGES[own].parts[i].kind[0], k = BANKS.findIndex((x) => x.bank === cc && x.takes.includes(kind)); return at !== undefined && k >= 0 && this.put(own, `${i}:sound`, [k, b[1]]); });
      if ((b[0] & 0xf0) !== 0xb0) return b[0] < 0xf0;
      const [, n, v] = b, now = this.number.get(ch) ?? {};
      if (n === 0) return each((i) => { this.bank.set(i, v); return true; });
      if (n >= 98 && n <= 101) { this.number.set(ch, n > 99 ? { kind: 'rpn', msb: n === 101 ? v : now.msb, lsb: n === 100 ? v : now.lsb } : { kind: 'nrpn', msb: n === 99 ? v : now.msb, lsb: n === 98 ? v : now.lsb }); return true; }
      if (micro) return n === 6 && now.kind === 'nrpn' ? this.put(now.msb === 0x70 ? 'micro' : 'voicetron', `n${now.msb}.${now.lsb}`, [v]) : this.put('micro', `c${n}`, [v]);
      if (n === 6 && now.kind === 'nrpn' && now.msb !== 1) return own === 'gm' && (now.msb < 0x20 ? this.put('drums', `n${now.msb}.${now.lsb}`, [v]) : ch === 0 && ['effects', 'efx'].some((k) => this.put(k, `n${now.msb}.${now.lsb}`, [v])));
      const key = n === 6 ? `${now.kind}${now.lsb}` : n === 126 || n === 127 ? 'mode' : `cc${n}`;
      return each((i) => this.put(own, `${i}:${key}`, [key === 'mode' ? 127 - n : v]));
    }
    sysex({ code, sub, data }) {
      const [a, b] = data;
      if (sub === 5 && code === 26) return data.length === 2 && this.put('gm', `${a}:x26`, [b ? ALL_ON : 0]);
      if (sub === 5 && [25, 27, 28].includes(code)) { const i = PAGES.keyboard.parts.findIndex((p) => p.efx?.[0] === code && p.efx[1] === a); return data.length === 2 && this.put('keyboard', `${i}:efx`, [b ? ALL_ON : 0]); }
      if (sub === 5 && code === 0x39) return true;
      if (sub === 0 && code === 51) return data.length === 2 && this.put('gm', `${a}:x51`, [b]);
      if (sub === 5 && data.length === 2) return this.put('efx', `s${code}.${b}`, [a]);
      return data.length === 1 && (sub === 5 || sub === 0) && LATER.some((k) => this.put(k, `${sub ? 's' : 'z'}${code}`, [a]));
    }
  }
  return { messagesOf, allOf, Unit };
}

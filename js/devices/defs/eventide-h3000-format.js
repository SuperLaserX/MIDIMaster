// Eventide H3000 / H3500: the messages and the stored forms, as the OS (2.17) makes and reads them.
//
// SysEx F0 1C 60 <device number> <mode> ... F7 carries lines of text. A line ":LLAAAA00<data>CC" writes memory, "|AAAACC" calls a routine:
// the unit writes and calls whatever address it is told and does not check a line's sum. So this file builds the three dumps the unit
// itself sends, and nothing else; `parse` takes a message only if building it again from what was read gives the same bytes.
//   current   the loaded program: memory page A0, the program from 0000, then the call that loads it again
//   presets   the stored presets: the chain of records from 0300, then (a message of its own) the call that lists them again
//   map       the program change map: 128 words from 0180
//
// A stored preset is packed: it names the algorithm's own start program and lists what differs from it (`pack`, `unpack`).

export const PAGE_CURRENT = [0x68ab, 0xa0], PAGE_PRESETS = [0x68cb, 0xa0];
const RELOAD = 0xfdce, RELIST = 0xfc64;
export const MAP_AT = 0x180, MAP_SIZE = 0x100, PRESETS_AT = 0x300, PRESETS_END = 0x2000;
const LINE = 32;
const hex = (v, n) => v.toString(16).toUpperCase().padStart(n, '0');
const text = (s) => Array.from(s, (c) => c.charCodeAt(0));
const EOL = '\r\n';
const sum = (bytes) => (-bytes.reduce((a, b) => a + b, 0)) & 255;

const record = (at, data) => { const head = [data.length, at >> 8, at & 255, 0]; return `:${[...head, ...data].map((v) => hex(v, 2)).join('')}${hex(sum([...head, ...data]), 2)}${EOL}`; };
const lines = (at, data) => { let s = ''; for (let i = 0; i < data.length; i += LINE) s += record(at + i, [...data.slice(i, i + LINE)]); return s; };
const call = (at) => `|${hex(at, 4)}${hex(sum([at >> 8, at & 255]), 2)}${EOL}`;
const wrap = (dev, mode, body) => [0xf0, 0x1c, 0x60, dev & 0x7f, mode, ...text(body), 0xf7];
const page = ([at, v]) => record(at, [v]);

export const lengthOf = (d) => (d[2] << 8) | d[3];
export const currentDump = (dev, d) => wrap(dev, 0, page(PAGE_CURRENT) + lines(0, d.slice(0, lengthOf(d))) + call(RELOAD));
export const mapDump = (dev, d) => wrap(dev, 0, page(PAGE_CURRENT) + lines(MAP_AT, d.slice(0, MAP_SIZE)));
/** The preset memory as the unit sends it: its records (header and body, `chain`), then the call that lists them again. */
export const presetsDump = (dev, records) => {
  let at = PRESETS_AT, body = page(PAGE_PRESETS);
  for (const r of records) { body += lines(at, r); at += r.length; }
  return [wrap(dev, 1, body), wrap(dev, 0, call(RELIST))];
};

// ------------------------------------------------------------------ reading
function readLines(raw) {
  const s = String.fromCharCode(...raw.slice(5, -1)), out = [];
  for (const l of s.split(EOL).slice(0, -1)) {
    const m = /^([:|])((?:[0-9A-F]{2})+)$/.exec(l); if (!m) return null;
    const b = m[2].match(/../g).map((x) => parseInt(x, 16));
    if (b.reduce((a, v) => a + v, 0) & 255) return null;
    if (m[1] === '|') { if (b.length !== 3) return null; out.push({ call: (b[0] << 8) | b[1] }); continue; }
    if (b.length !== b[0] + 5 || b[3] !== 0) return null;
    out.push({ at: (b[1] << 8) | b[2], data: b.slice(4, -1) });
  }
  return s.endsWith(EOL) || !s ? out : null;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const isPage = (l, p) => l?.at === p[0] && l.data.length === 1 && l.data[0] === p[1];
/** Splits a preset area into its records; null when the chain is damaged or has no end. */
export function chain(area) {
  const out = []; let i = 0;
  while (i + 8 <= area.length) {
    const n = (area[i + 2] << 8) | area[i + 3], id = (area[i] << 8) | area[i + 1];
    if (n < 8 || i + n > area.length) return null;
    out.push(Uint8Array.from(area.slice(i, i + n))); i += n;
    if (id === 0xffff) return i === area.length ? out : null;
  }
  return null;
}
/** What a message is: { kind: 'current' | 'presets' | 'relist' | 'map', dev, ... }, or null. */
export function parse(raw) {
  if (!raw || raw.length < 8 || raw[0] !== 0xf0 || raw[1] !== 0x1c || raw[2] !== 0x60 || raw.at(-1) !== 0xf7 || raw.length > 40000) return null;
  const dev = raw[3], l = readLines(raw); if (!l?.length || raw[3] > 127) return null;
  let r = null, again = null;
  if (l.length === 1 && l[0].call === RELIST) { r = { kind: 'relist' }; again = wrap(dev, 0, call(RELIST)); }
  else if (isPage(l[0], PAGE_CURRENT) && l[1]?.at === 0 && l.at(-1).call === RELOAD) {
    const data = Uint8Array.from(l.slice(1, -1).flatMap((x) => x.data ?? []));
    if (data.length >= 0x20 && lengthOf(data) === data.length && data.length < MAP_AT) { r = { kind: 'current', data }; again = currentDump(dev, data); }
  } else if (isPage(l[0], PAGE_CURRENT) && l[1]?.at === MAP_AT) {
    const data = Uint8Array.from(l.slice(1).flatMap((x) => x.data ?? []));
    if (data.length === MAP_SIZE) { r = { kind: 'map', data }; again = mapDump(dev, data); }
  } else if (isPage(l[0], PAGE_PRESETS) && l[1]?.at === PRESETS_AT) {
    const area = l.slice(1).flatMap((x) => x.data ?? []), records = area.length <= PRESETS_END - PRESETS_AT ? chain(area) : null;
    if (records && validChain(records)) { r = { kind: 'presets', records }; again = presetsDump(dev, records)[0]; }
  }
  return r && same(again, raw) ? { ...r, dev } : null;
}

// ------------------------------------------------------------------ the preset memory
export const FIRST = Uint8Array.of(0xaa, 0x55, 0, 8, 0xf9, 0, 0, 0), LAST = Uint8Array.of(0xff, 0xff, 0, 8, 0xfa, 0, 0, 0);
const PACKED = 3;
/** Identifier of a program number: 0-199 in the high byte, then 200 numbers for each high byte from C8 (200-399), C9 (400-599), CA, CB. */
export const idOf = (n) => (n < 200 ? n << 8 : ((0xc7 + Math.floor(n / 200)) << 8) | (n % 200));
export const numberOf = (id) => { const h = id >> 8, l = id & 255; return h < 0xc8 ? (l ? null : h) : h < 0xcc && l < 200 ? (h - 0xc7) * 200 + l : null; };
const validSum = (r) => !(r.reduce((a, b) => a + b, 0) & 255);
/** First and last mark in place, every record's sum right, no number twice. */
export function validChain(records) {
  if (records.length < 2 || !same(records[0], FIRST) || !same(records.at(-1), LAST)) return false;
  const ids = records.slice(1, -1).map((r) => (r[0] << 8) | r[1]);
  return new Set(ids).size === ids.length && records.every(validSum);
}
const seal = (r) => { r[4] = 0; r[4] = sum([...r]); return r; };

/** Program (header and body) from a stored record: the start program `base` with the record's differences. `baseOf(id)`: the start program of an algorithm. */
export function unpack(r, baseOf) {
  const id = (r[0] << 8) | r[1];
  let d;
  if (r[5] & 1) {
    const base = baseOf((r[8] << 8) | r[9]); if (!base) return null;
    d = Uint8Array.from(base); let o = 8, i = 10;
    while (i < r.length) { const c = r[i++]; o += c >> 3; for (let k = c & 7; k; k--) { if (o >= d.length || i >= r.length) return null; d[o++] = r[i++]; } }
    if (o !== d.length) return null;
  } else d = Uint8Array.from(r);
  d.set([id >> 8, id & 255, d.length >> 8, d.length & 255, 0, 0, 0, 0]);
  return d;
}
/** The record of program `d` under number id, packed as the OS packs it. */
export function pack(d, id, baseOf) {
  const alg = d[8] << 8, base = baseOf(alg); if (!base || base.length !== d.length) return null;
  const out = [id >> 8, id & 255, 0, 0, 0, PACKED, 0, 0, alg >> 8, 0];
  let o = 8;
  while (o < d.length) {
    let skip = 0; while (skip < 31 && o < d.length && d[o] === base[o]) { o++; skip++; }
    const lit = []; while (lit.length < 7 && o < d.length && d[o] !== base[o]) lit.push(d[o++]);
    out.push((skip << 3) | lit.length, ...lit);
  }
  out[2] = out.length >> 8; out[3] = out.length & 255;
  return seal(Uint8Array.from(out));
}

// ------------------------------------------------------------------ controllers
const NRPN = (c, n, v) => [[0xb0 | c, 99, (n >> 7) & 127], [0xb0 | c, 98, n & 127], [0xb0 | c, 6, (v >> 7) & 127], [0xb0 | c, 38, v & 127]];
/** NRPN n with a signed 14-bit value. */
export const nrpn = (c, n, v) => NRPN(c & 15, n, v);
export const FUNCTIONS = 0x2000;
/** Function numbers (NRPN 2000h +) a message may carry; 24-27 press keys on the wrong page in OS 2.17 and change the patches. */
export const FN = { leftIn: 0, rightIn: 1, leftOut: 2, rightOut: 3, bypass: 4, bank: 5, soft: 16 };
/** The program change with a long number: F0 7F <device> 02 01 <channel> 0 0 0 0 <bank> 0 F7. */
export const bankMessage = (dev, c, bank) => [0xf0, 0x7f, dev & 0x7f, 2, 1, c & 15, 0, 0, 0, 0, bank & 127, 0, 0xf7];

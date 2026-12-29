// Yamaha DTX900: the files of its USB memory (.T3A everything, .T3K kits, .T3T triggers, .T3H chains, .T3C click, .T3U utility, .T3S songs, .T3V voices),
// as its operating system 1.10 writes them (docs/devices/yamaha-dtx900.md). The records stand in a box as in the RS7000's files, with data in steps of 16 bytes.
// A kit, trigger, chain, click or utility record has the bytes of the SysEx blocks, one after the other.
import { readBox, boxHead } from './yamaha-rs7000-files.js';
import { F, init, keep, KITS } from './yamaha-dtx900-params.js';

const T = 'Ver 02.00       ';
/** Kind: [word in the head, ending, what it holds]. */
export const KINDS = { all: ['ALL', 'T3A', ['UTL', 'CLC', 'TRI', 'KIT', 'CHN', 'SNG', 'VCE']], kits: ['KIT', 'T3K', ['KIT']], triggers: ['TRIGGER', 'T3T', ['TRI']], chains: ['CHAIN', 'T3H', ['CHN']], click: ['CLICK', 'T3C', ['CLC']], utility: ['UTILITY', 'T3U', ['UTL']], songs: ['SONG', 'T3S', ['SNG']], voices: ['VOICE', 'T3V', ['VCE']] };
/** Record: [the object of the editor, how many the unit keeps]. */
export const RECORDS = { UTL: ['system', 1], CLC: ['click', 1], TRI: ['trigger', 5], KIT: ['kit', KITS], CHN: ['chain', 64], SNG: ['song', 50], VCE: ['voice', 1016] };
export const ACCEPT = Object.values(KINDS).map(([, x]) => `.${x.toLowerCase()}`).join(',');
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const w32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3], put32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >> 16; b[o + 2] = v >> 8; b[o + 3] = v; };
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const pad = (n, to = 16) => Math.ceil(n / to) * to;
const joined = (...l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
export const headOf = (kind) => ` 8F13 ${KINDS[kind][0]}`.padEnd(16);

/** Which kind of file it is, or null. */
export const kindOf = (b) => (b?.length > 0x200 && ascii(b, 0x30, 4) === 'YSFC' ? Object.keys(KINDS).find((k) => ascii(b, 0, 16) === headOf(k)) ?? null : null);

/** A file as { kind, UTL: [{ no, name, data }], CLC, TRI, KIT, CHN, SNG, VCE } (only what the kind holds). */
export function readFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), kind = kindOf(b);
  if (!kind) throw new Error('Not a DTX900 file (.T3A, .T3K, .T3T, .T3H, .T3C, .T3U, .T3S or .T3V).');
  if (ascii(b, 16, 9) !== 'Ver 02.00') throw new Error(`This file is of another version (${ascii(b, 16, 16).trim()}): the editor reads those of operating system 1.10.`);
  const box = readBox(b), out = { kind };
  for (const t of KINDS[kind][2]) {
    out[t] = (box.get(t) ?? []).map(({ no, name, data }) => ({ no, name, data }));
    const key = RECORDS[t][0], size = F.KIND[key]?.size;
    if (size && out[t].some((r) => r.data.length !== size)) throw new Error('The file is damaged or from another system version.');
  }
  return out;
}
/** Bytes of such a file. The first record links to all others, as the unit writes it. */
export function writeFile({ kind, ...sets }) {
  const order = KINDS[kind][2], rows = [], kinds = new Map([['ROT', []]]);
  let id = 1;
  for (const t of order) kinds.set(t, [...(sets[t] ?? [])].sort((a, b) => a.no - b.no).map((r) => { const x = { ...r, id: id++ }; rows.push([t, x]); return x; }));
  const links = joined(new Uint8Array(0), ...rows.map(([t, x]) => { const l = new Uint8Array(32).fill(255); put(l, 0, `E${t}`); put32(l, 4, x.id); put32(l, 8, x.no); put(l, 16, x.name.padEnd(16).slice(0, 16)); return l; }));
  kinds.set('ROT', [{ no: 0, id: 0, name: 'root', data: new Uint8Array(0), links }]);
  const table = new Uint8Array(0x180), entries = [], data = [];
  let n = 0x200, k = 0;
  const add = (t, size) => { put(table, k, t); put32(table, k + 4, n); k += 8; n += size; };
  for (const [t, list] of kinds) {
    const e = new Uint8Array(32 + 32 * list.length).fill(255), recs = [];
    let o = 32, at = list.reduce((s, x) => s + 32 + (x.links?.length ?? 0), 32);
    put(e, 0, `E${t}`); put32(e, 4, e.length);
    list.forEach((x, i) => {
      const p = 32 + 32 * i, l = x.links ?? new Uint8Array(0), r = new Uint8Array(32 + l.length).fill(255);
      put(e, p, x.name.padEnd(16).slice(0, 16)); put32(e, p + 16, x.no); put32(e, p + 20, x.data.length); put32(e, p + 24, o); put32(e, p + 28, x.id);
      put32(r, 0, x.id); put32(r, 4, l.length / 32); put32(r, 8, at); r.set(l, 32);
      recs.push(r); o += r.length; at += pad(x.data.length);
    });
    const head = new Uint8Array(32).fill(255); put(head, 0, `D${t}`); put32(head, 4, at);
    entries.push([`E${t}`, e]); data.push([`D${t}`, joined(head, ...recs, ...list.map((x) => { const b = new Uint8Array(pad(x.data.length)).fill(255); b.set(x.data); return b; }))]);
  }
  for (const [t, b] of [...entries, ...data]) add(t, b.length);
  const first = boxHead(headOf(kind)); put(first, 16, T);
  return joined(first, table, ...[...entries, ...data].map(([, b]) => b));
}

/** The editor's data of a record: every value inside its range. */
export const dataOf = (t, r) => keep(RECORDS[t][0], Uint8Array.from(r.data));
const FILE_NAMES = { UTL: 'utility', CLC: 'click' };
/** A record of an object of the editor. */
export const recordOf = (t, no, data) => ({ no, name: FILE_NAMES[t] ?? F.nameOf(RECORDS[t][0])(data), data: Uint8Array.from(data) });
/** What the unit has at the start: 50 user kits, 5 trigger setups, 64 chains. */
export function emptySet(t) {
  const [key, count] = RECORDS[t];
  return t === 'SNG' || t === 'VCE' ? [] : Array.from({ length: count }, (_, no) => recordOf(t, no, init(key)));
}

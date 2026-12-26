// The files that the FR-8x writes to a USB stick: all sets (.FRS), a bank of user programs (.UPB), one set (.SET). Made from the headers in its
// own update file and compared with the memory of the running OS (tests/roland-fr8x-emu.test.js, docs/devices/roland-fr-8x.md).
//
//   EF BB BF, the length of the text (4 bytes, high first), an XML text with the size and place of each part, then the parts
// A set holds two parts that no MIDI message reaches (O_R and ORR, registers of an older model): they stay as the file has them. For this
// reason a file is only saved from a file that was opened.
import * as D from './roland-fr8x-data.js';

/** The parts of a set in a file: [name of the element, [blocks of it], address in the unit, how many, how many of them the unit answers for] */
const PARTS = {
  SC: [['com', 0]], OB_R: [['tb', 0xe0000], ['dp', 0xe0400], ['vc', 0xe0420], ['vr', 0xe0440]], OBC_R: [['tc', 0x100000], ['dl', 0x100400], ['vc', 0x100420], ['vr', 0x100440]], OFB_R: [['tf', 0x120000], ['dl', 0x120400], ['vc', 0x120420], ['vr', 0x120440]],
  TR: [['tre', 0x20000]], BR: [['bas', 0x40000]], BCR: [['bch', 0x60000]], OBR: [['ob', 0x80000]], OBCR: [['oc', 0xa0000]], OFBR: [['of', 0xc0000]], ORCH1: [['vu', 0x140400], ['vc', 0x140420], ['vr', 0x140440], ['o1', 0x140000]], ORCH2: [['o2', 0x160000]], SC2: [['sc2', 0x180000]],
};
const even = (n) => 2 * Math.ceil(n / 2), COUNT = Object.fromEntries(D.SET_BLOCKS.map(([, a, n]) => [a, n]));

// ------------------------------------------------------------------ a whole set as the editor holds it: every block in the unit's order
let at = 0;
export const WHOLE = D.SET_BLOCKS.flatMap(([k, a, n]) => D.range(n, (i) => { const b = { k, a: a + 0x800 * i, at, n: D.SIZE[k] }; at += b.n; return b; }));
export const WHOLESIZE = at;
const byAddress = new Map(WHOLE.map((b) => [b.a, b]));
export const wholeMessages = (w, s, dev) => WHOLE.flatMap((b) => D.blockMessages(b.k, D.setBase(s) + b.a, w.slice(b.at, b.at + b.n), dev));
export function initWhole() { const w = new Uint8Array(WHOLESIZE); for (const b of WHOLE) w.set(D.initBlock(b.k), b.at); for (const key of Object.keys(D.OBJECTS)) if (D.OBJECTS[key].head) for (let n = 0; n < D.OBJECTS[key].count; n++) putObject(w, key, D.initData(key, 0, n), n); return w; }
/** Register n of object `key` out of a whole set, for set s of the unit; and back into it. */
export function getObject(w, key, s, n) { const d = D.initData(key, s, n); for (const b of D.OBJECTS[key].blocks) { const x = spot(key, b, n); d.set(w.subarray(x, x + b.n), b.at); } return d; }
export function putObject(w, key, d, n = D.regOf(d)) { for (const b of D.OBJECTS[key].blocks) w.set(d.subarray(b.at, b.at + b.n), spot(key, b, n)); return w; }
function spot(key, b, n) { const a = D.addressOf(key, b, 0, n) - D.setBase(0), base = b.k ? a : a - (a % 0x100 === 0xdd ? 0xdd : 0), x = byAddress.get(b.k ? a : base); return x.at + a - x.a; }
export const wholeName = (w) => D.nameOf('set', getObject(w, 'set', 0, 0));
/** The name of a user program: 20 characters. */
const PROGRAM = [0xa7, 20];
export const programName = (w) => String.fromCharCode(...w.subarray(PROGRAM[0], PROGRAM[0] + PROGRAM[1])).replace(/[^\x20-\x7e]/g, ' ').trim();

// ------------------------------------------------------------------ the files
const KINDS = { Roland_Fr: 'sets', Roland_Fr_UPB: 'programs', Roland_Fr_Set: 'set' };
/** What a file is: { kind, sets: [place], size, parts: {name: place in a set}, presets }, or null when it is none of these files. */
export function parse(b) {
  if (!(b?.length > 64) || b[0] !== 0xef || b[1] !== 0xbb || b[2] !== 0xbf) return null; const n = b[3] * 2 ** 24 + b[4] * 65536 + b[5] * 256 + b[6]; if (n > 65536 || 7 + n > b.length) return null;
  const text = String.fromCharCode(...b.subarray(7, 7 + n)), kind = KINDS[/<(Roland_Fr\w*)>/.exec(text)?.[1]]; if (!kind) return null; const el = (s) => { const m = /<(\w+) size="(\d+)" number="(\d+)" offset="(\d+)"/.exec(s); return m && { name: m[1], size: +m[2], n: +m[3], at: +m[4] }; };
  const from = text.indexOf('<SET '), end = text.indexOf('</SET>'); if (from < 0 || end < 0) return null; const set = el(text.slice(from)), parts = {}; for (const m of text.slice(from + 5, end).matchAll(/<\w+ size="\d+" number="\d+" offset="\d+"/g)) { const p = el(m[0]); parts[p.name] = p; }
  for (const [name, blocks] of Object.entries(PARTS)) { const p = parts[name]; if (!p) { if (name === 'SC2') continue; return null; } if (p.size !== blocks.reduce((s, [k]) => s + even(D.PACKED[k]), 0) || p.n < COUNT[blocks[0][1]] || p.at + p.size * p.n > set.size) return null; }
  const start = 7 + n + set.at; if (start + set.size * set.n > b.length) return null; const tw = el(text.slice(Math.max(0, text.indexOf('<VTW_PRESET '))));
  return { kind, sets: D.range(set.n, (i) => start + set.size * i), size: set.size, parts, presets: tw?.name === 'VTW_PRESET' && tw.size === 4064 ? 7 + n + tw.at : null };
}
const each = (file, i, f) => { for (const [name, blocks] of Object.entries(PARTS)) { const p = file.parts[name]; if (!p) continue; let o = 0; for (const [k, a] of blocks) { for (let r = 0; r < COUNT[a]; r++) f(k, byAddress.get(a + 0x800 * r), file.sets[i] + p.at + p.size * r + o); o += even(D.PACKED[k]); } } };
/** Set i of a file, as the editor holds a whole set. */
export function readSet(b, file, i) { const w = initWhole(); each(file, i, (k, x, pos) => w.set(D.unpackBlock(k, b, pos), x.at)); return w; }
/** Writes a whole set into a file at place i. What the editor does not know stays. */
export function writeSet(b, file, i, w) { each(file, i, (k, x, pos) => D.packBlock(k, w.subarray(x.at, x.at + x.n), b, pos)); return b; }
/** The sounds of the tone wheel organ that a file of all sets holds: [{ name, group, data }], data for the page Organ (set s, register n). */
export function organPresets(b, file, s = 0, n = 0) {
  if (file.presets === null) return []; const out = [], row = (pos, k, len, group) => { const d = D.initData('organ', s, n), o = D.OBJECTS.organ.blocks; const drawbars = D.unpackBlock(k, b, pos); if (k === 'vu') d.set(drawbars, o[0].at); else if (k === 'dl') d.set(drawbars, o[0].at); else { d.fill(0, o[0].at, o[0].at + 9); d[o[0].at] = drawbars[0]; d[o[0].at + 2] = drawbars[1]; } d.set(D.unpackBlock('vc', b, pos + len), o[1].at); d.set(D.unpackBlock('vr', b, pos + len + 18), o[2].at); out.push({ group, name: D.nameOf('organ', d), data: d }); };
  for (let i = 0; i < 32; i++) row(file.presets + 58 * i, 'vu', 18, 'Upper'); for (let i = 0; i < 32; i++) row(file.presets + 1856 + 48 * i, 'dl', 8, 'Lower'); for (let i = 0; i < 16; i++) row(file.presets + 3392 + 42 * i, 'dp', 2, 'Pedal'); return out;
}
/** Only for the demo and the tests: a file made here, with the parts no message reaches empty. */
export function makeFile(wholes, kind = 'programs') {
  const SIZES = { SC: 1, O_R: [86, 26], OB_R: 7, OBC_R: 8, OFB_R: 8, TR: 16, BR: 16, BCR: 16, ORR: [64, 26], OBR: 7, OBCR: 8, OFBR: 8, ORCH1: 28, ORCH2: 28, SC2: 1 }; let pos = 0, x = '';
  for (const [name, v] of Object.entries(SIZES)) { if (name === 'SC2' && kind === 'set') continue; const [size, n] = Array.isArray(v) ? v : [PARTS[name].reduce((s, [k]) => s + even(D.PACKED[k]), 0), v]; x += `\t\t<${name} size="${size}" number="${n}" offset="${pos}"/>\n`; pos += size * n; }
  const tag = kind === 'set' ? 'Roland_Fr_Set' : 'Roland_Fr_UPB', text = `<?xml version="1.0" encoding="utf-8"?>\n<${tag}>\n\t<SET size="${pos}" number="${wholes.length}" offset="0">\n${x}\t</SET>\n</${tag}>\n`, b = new Uint8Array(7 + text.length + pos * wholes.length);
  b.set([0xef, 0xbb, 0xbf, 0, 0, text.length >> 8, text.length & 255]); for (let i = 0; i < text.length; i++) b[7 + i] = text.charCodeAt(i); const f = parse(b); wholes.forEach((w, i) => writeSet(b, f, i, w)); return b;
}

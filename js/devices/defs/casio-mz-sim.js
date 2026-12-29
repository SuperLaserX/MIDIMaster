// Demo mode: an MZ-2000 in memory, built from the MIDI Implementation. What a preset of an effect sets is not in the document, so the values
// here are our own, and so are the bytes of the whole sets.

import { CMD } from './casio-codec.js';
import { AREA, SYSTEM, fxTypeOf } from './casio-mz-codec.js';
import { TYPES } from './casio-mz-data.js';
import * as P from './casio-mz-params.js';

const { X } = P;
/** images: every page with a fixed place; sets: [{cat, block, size}] that go as a whole. */
export function simulate({ images, sets }) {
  const mem = new Map(), whole = new Map(sets.map(({ cat, block, size }, n) => [`${cat}:${block}`, Uint8Array.from({ length: size }, (_, i) => (i * 5 + n) & 255)])), at = (cat, param, block) => `${cat}:${param}:${block}`, log = [];
  for (const im of images) { const d = im.init(); for (const r of im.out ?? im.runs) mem.set(at(r.cat, r.param, r.block), { bits: r.bits, v: Array.from({ length: r.count }, (_, i) => P.stored(d, r, i)) }); }
  const text = (t, n) => Array.from(t.padEnd(n).slice(0, n), (c) => c.charCodeAt(0));
  /** An effect takes its place: its preset sets its name and values. */
  function load(place, type, num) {
    for (const k of [...mem.keys()]) { const [c, , b] = k.split(':').map(Number); if (fxTypeOf(c) !== null && b === place) mem.delete(k); }
    for (const [param, v] of [[0x98, type ? 0x1f00 : 0x2f00], [0x99, type], [0x9a, num]]) mem.set(at(AREA.patch, param, place), { bits: 16, v: [v] });
    const t = TYPES.get(type), c = 3 + 16 * type; if (!t) return;
    mem.set(at(c, 0, place), { bits: 7, v: text(t.presets[num]?.[1] ?? '', 16) }); if (t.settings.length) mem.set(at(c, 1, place), { bits: 1, v: [1] });
    for (const s of t.settings) mem.set(at(c, s.n, place), { bits: s.bits, v: [s.min + ((num * 7 + s.n * 11) % (s.max - s.min + 1))] });
  }
  for (let i = 0; i < 20; i++) load(i, i < 16 ? [0x0900, 1, 1, 1][i & 3] : [0x0201, 0x0902, 0x0c00, 0x0012][i - 16], i % 4 || i > 15 ? 0 : i >> 2);
  let sending = null, coming = [];
  const next = () => { if (!sending?.length) { sending = null; return null; } return [sending[0]]; };
  function handle(raw) {
    const m = X.parse(raw); if (!m) return null;
    if (m.system !== undefined) { log.push([m.system, m.value]); if (m.system === SYSTEM.clearDsp && m.value === 127) for (let i = 0; i < 16; i++) load(i, 0, 0); return null; }
    if (m.cmd === CMD.askBulk) { const d = whole.get(`${m.cat}:${m.block}`); if (!d) return [X.control(CMD.reject)]; sending = X.writeSet(m.cat, m.block, d); return next(); }
    if (m.cmd === CMD.ack) { sending?.shift(); return next(); }
    if (m.cmd === CMD.error) return next();
    if (m.cmd === CMD.bulk) { if (!m.crc) return m.hand ? [X.control(CMD.error)] : null; if (m.offset === 0) coming = []; coming.push(raw); const [s] = X.sets(coming); if (s.good) whole.set(`${s.cat}:${s.block}`, s.data); return m.hand ? [X.control(CMD.ack)] : null; }
    const p = X.readParam(raw); if (!p) return null; const place = mem.get(at(p.cat, p.param, p.blocks[0]));
    if (m.cmd === CMD.ask) return place && [X.setParam({ ...p }, place.v.slice(p.index, p.index + p.count), place.bits)];
    const v = p.values();
    if (p.cat === AREA.patch && p.param === 0x9d) { const f = (id, n = 0) => mem.get(at(AREA.macro, id, (p.index << 7) | n)); f(0).v = text(`Macro ${v[0]}`, 32); f(3).v = [0x0900]; f(4).v = [v[0] % 16]; return null; }
    if (!place) return null; v.forEach((x, i) => { place.v[p.index + i] = x; });
    if (p.cat === AREA.patch && (p.param === 0x99 || p.param === 0x9a)) load(p.blocks[0], mem.get(at(AREA.patch, 0x99, p.blocks[0])).v[0], p.param === 0x9a ? v[0] : 0);
    return null;
  }
  return { state: { mem, whole, log, at }, handle };
}

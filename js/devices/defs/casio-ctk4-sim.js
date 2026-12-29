// Demo mode: a CTK-4000 or CTK-4200 in memory, built from the MIDI Implementation. What a stored set holds is not in the document, so the
// sets here are bytes of our own.

import { CMD } from './casio-codec.js';
import * as P from './casio-ctk4-params.js';

const { X, CAT, SCALES } = P;
export function simulate({ name, mixer, scale, stored }) {
  const now = mixer.init(), scales = Array.from({ length: SCALES.count }, () => scale.init()), sets = new Map(), id = (c, n) => `${c}:${n}`, heard = [];
  for (const { cat, first, count } of stored) for (let n = 0; n < Math.min(count, 3); n++) sets.set(id(cat, first + n), Uint8Array.from({ length: 299 }, (_, i) => (i * 7 + n) & 255));
  scales.forEach((d, i) => P.put(d, scale.runs[0], 4, 128 - 10 * i));
  const imageOf = (p) => (p.mem ? null : p.cat === CAT.patch && !p.number ? [mixer, now] : p.cat === CAT.scale && scales[p.number - SCALES.first] ? [scale, scales[p.number - SCALES.first]] : null);
  let sending = null, coming = [];
  const next = () => { const { cat, number, d } = sending, at = sending.at; if (at * 128 >= d.length) { sending = null; return [X.control(CMD.setEnd, cat, 0, number), X.control(CMD.end, cat, 0, number)]; } sending.at++; return [X.packet(cat, 0, number, at, d.slice(at * 128, at * 128 + 128))]; };
  function handle(raw) {
    if (raw[0] === 0xf0 && raw[1] === 0x7f) { heard.push(Uint8Array.from(raw)); P.takeUniversal(mixer, now, raw); return null; }
    const m = X.parse(raw); if (!m) return null;
    if (m.cmd === CMD.askBulk) { const d = !m.mem && sets.get(id(m.cat, m.number)); if (!d) return [X.control(CMD.reject, m.cat, m.mem, m.number)]; sending = { cat: m.cat, number: m.number, d, at: 0 }; return next(); }
    if (m.cmd === CMD.ack) return sending ? next() : null;
    if (m.cmd === CMD.error) { if (sending) sending.at--; return sending ? next() : null; }
    if (m.cmd === CMD.bulk) { if (!m.crc) return [X.control(CMD.error, m.cat, m.mem, m.number)]; coming.push(raw); return [X.control(CMD.ack, m.cat, m.mem, m.number)]; }
    if (m.cmd === CMD.setEnd) { const [s] = X.sets([...coming, raw]); coming = []; if (s?.complete && s.good && !s.mem) sets.set(id(s.cat, s.number), s.data); return null; }
    const p = X.readParam(raw); if (!p) return null;
    if (m.cmd === CMD.ask) {
      if (p.cat === CAT.system && p.param === 0) return [X.setParam(p, Array.from(name.padEnd(8).slice(p.index, p.index + p.count), (c) => c.charCodeAt(0)), 7)];
      const [im, d] = imageOf(p) ?? [], r = im?.byPlace.get(P.placeOf(p.cat, p.param, p.blocks[0]));
      return r && p.index + p.count <= r.count ? [X.setParam(p, Array.from({ length: p.count }, (_, i) => P.stored(d, r, p.index + i)), r.bits)] : null; // the document names no answer for a parameter it does not list
    }
    const x = imageOf(p); if (x) P.take(x[0], x[1], raw, p.mem, p.number);
    return null;
  }
  return { state: { now, scales, sets, heard }, handle };
}

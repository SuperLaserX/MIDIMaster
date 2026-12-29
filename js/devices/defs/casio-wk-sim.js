// Demo mode: a WK-3800 or PX-575R in memory, built from the MIDI Implementation. What a stored set holds is not in the document, so the
// sets here are bytes of our own, and which type a DSP number has is our own too.

import { CMD } from './casio-codec.js';
import { CTL, X } from './casio-wk-codec.js';
import { TYPES } from './casio-wk-data.js';
import * as P from './casio-wk-params.js';

const { CAT } = P;
/** images: { mixer, organ, dsp, setup }; tones: one image per part; stored: [{cat, first, count}]; version: the model's number. */
export function simulate({ images, tones, stored, version }) {
  const all = [...Object.values(images), ...tones], now = new Map(all.map((im) => [im, im.init()])), sets = new Map(), id = (c, n) => `${c}:${n}`, saved = [], kept = new Map(), types = [...TYPES.keys()];
  for (const { cat, first, count } of stored) for (let n = 0; n < Math.min(count, 3); n++) sets.set(id(cat, first + n), Uint8Array.from({ length: 300 }, (_, i) => (i * 7 + n) & 255));
  const nameTone = (part, n) => tones[part].nameField.set(now.get(tones[part]), kept.get(n) ?? `Tone${n}`), loadDsp = (n) => { const im = images.dsp, d = now.get(im); P.put(d, im.type, 0, types[n % types.length]); im.nameField.set(d, `DSP ${n}`); };
  tones.forEach((_, part) => nameTone(part, 0)); loadDsp(14);
  let sending = null, coming = [];
  const next = () => { const { cat, number, d } = sending, at = sending.at; if (at * 128 >= d.length) { sending = null; return [X.control(CTL.setEnd, cat, number), X.control(CTL.end, cat, number)]; } sending.at++; return [X.packet(cat, number, at, d.slice(at * 128, at * 128 + 128))]; };
  function handle(raw) {
    const m = X.parse(raw); if (!m) return null;
    if (m.cmd === CMD.askBulk) { const d = sets.get(id(m.cat, m.number)); if (!d) return [X.control(CTL.reject, m.cat, m.number)]; sending = { cat: m.cat, number: m.number, d, at: 0 }; return next(); }
    if (m.cmd === CMD.ack) return sending ? next() : null;
    if (m.cmd === CMD.error) { if (sending) sending.at--; return sending ? next() : null; }
    if (m.cmd === CMD.bulk) { if (!m.crc) return [X.control(CTL.error, m.cat, m.number)]; coming.push(raw); return [X.control(CTL.ack, m.cat, m.number)]; }
    if (m.cmd === CMD.setEnd) { const [s] = X.sets([...coming, raw]); coming = []; if (s?.complete && s.good) sets.set(id(s.cat, s.number), s.data); return null; }
    const p = X.readParam(raw); if (!p) return null;
    if (m.cmd === CMD.ask) {
      if (p.cat === CAT.system && p.param === 0) return [X.setParam(p, version, 14)];
      for (const im of all) { const r = im.byPlace.get(P.placeOf(p.cat, p.param, p.blocks[0])); if (r) return [X.setParam(p, P.stored(now.get(im), r), r.bits)]; }
      return null; // the document names no answer for a parameter it does not list
    }
    if (p.cat === CAT.system && p.param === 0x28) { const v = p.values(32)[0], part = Math.floor(v / 2 ** 24); saved.push(v); if (((v >> 16) & 255) === CAT.tone) kept.set(v & 65535, tones[part].nameField.get(now.get(tones[part]))); return null; }
    for (const im of all) if (im !== images.dsp || p.param !== 0x32) P.take(im, now.get(im), raw);
    if (p.cat === CAT.patch && p.param === P.TONE_NUMBER) nameTone(p.blocks[0], p.values(14)[0]);
    if (p.cat === CAT.patch && p.param === P.DSP_NUMBER) loadDsp(p.values(8)[0]);
    return null;
  }
  return { state: { now, sets, saved, kept }, handle };
}

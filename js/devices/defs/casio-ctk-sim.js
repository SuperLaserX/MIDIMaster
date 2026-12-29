// Demo mode: a CTK, WK or AT keyboard in memory, built from the MIDI Implementation. What a stored set holds is not in the document,
// so the sets here are bytes of our own; the built-in DSPs have their names and types, with settings of our own.

import { CMD } from './casio-codec.js';
import * as P from './casio-ctk-params.js';
import { PRESETS, TYPES } from './casio-ctk-data.js';

const { X, CAT, MEM } = P;
/** images: { mixer, tone, organ?, dsp, scale? }; stored: [{cat, count}]; models: the name it answers with. */
export function simulate({ name, images, stored, organAt = 100 }) {
  const now = Object.fromEntries(Object.entries(images).map(([k, im]) => [k, im.init()])), sets = new Map(), id = (c, n) => `${c}:${n}`, system = new Map(), names = new Map(), tones = new Map(), heard = [];
  for (const { cat, count, first = 0 } of stored) for (let n = first; n < first + Math.min(count, 6); n++) { sets.set(id(cat, n), Uint8Array.from({ length: 60 }, (_, i) => (i * 7 + n) & 255)); names.set(id(cat, n), `Demo ${n - first + 1}`); }
  const dspOf = (type, text) => { const d = images.dsp.init(); P.setDspType(images.dsp, d, TYPES[type - 1]); images.dsp.nameField.set(d, text); return d; };
  const load = (n) => { if (n && n <= 200) now.dsp = n <= 100 ? dspOf(PRESETS[n - 1].type, PRESETS[n - 1].name) : dspOf(1 + (n % 14), names.get(id(CAT.dsp, n - 101)) ?? ''); };
  const toneAt = (n) => { if (!sets.has(id(CAT.tone, n))) return null; if (!tones.has(n)) { const im = images[n >= organAt && images.organ ? 'organ' : 'tone'], d = im.init(); P.put(d, im.runs[0], 0, 2); tones.set(n, [im, d]); } return tones.get(n); };
  const places = (p) => (p.mem === MEM.store ? (p.cat === CAT.tone ? [toneAt(p.number)].filter(Boolean) : []) : p.mem === MEM.now && !p.number ? Object.entries(images).map(([k, im]) => [im, now[k]]) : []);
  function readSystem(p) {
    const text = (t, n) => Array.from(t.padEnd(n).slice(0, n), (c) => c.charCodeAt(0)).slice(p.index, p.index + p.count), key = id(system.get(0x19) ?? 0, system.get(0x1b) ?? 0);
    return p.param === 0 ? [text(name, 8), 7] : p.param === 0x21 ? [text(names.get(key) ?? '', 16), 8] : p.param === 0x1d ? [[sets.has(key) ? 1 : 0], 1] : null;
  }
  let coming = [];
  function handle(raw) {
    if (raw[0] === 0xf0 && raw[1] === 0x7f) { heard.push(Uint8Array.from(raw)); return null; }
    const m = X.parse(raw); if (!m) return null;
    if (m.cmd === CMD.session) return [X.frame(CMD.ack, [0, 0, 0, 0])];
    if (m.cmd === CMD.askBulk) { const d = m.mem === MEM.store && sets.get(id(m.cat, m.number)); if (!d) return [X.frame(CMD.error, [1])]; const out = []; for (let i = 0; i < d.length; i += 128) out.push(X.packet(CMD.bulk, m.cat, m.mem, m.number, d.slice(i, i + 128))); return [...out, X.setEnd(m.cat, m.mem, m.number)]; }
    if (m.cmd === CMD.data) { coming.push(raw); return null; }
    if (m.cmd === CMD.setEnd) { const [s] = X.sets([...coming, raw]); coming = []; if (s?.complete && s.good && s.mem === MEM.store) sets.set(id(s.cat, s.number), s.data); return null; }
    if (m.cmd === CMD.ask) {
      const p = X.readParam(raw), sys = p.cat === CAT.system ? readSystem(p) : null; if (sys) return [X.setParam(p, ...sys)];
      for (const [im, d] of places(p)) { const r = im.byPlace.get(`${p.cat}:${p.param}:${p.blocks[0]}`); if (r && p.index + p.count <= r.count) return [X.setParam(p, Array.from({ length: p.count }, (_, i) => P.stored(d, r, p.index + i)), r.bits)]; }
      return [X.frame(CMD.error, [1])];
    }
    if (m.cmd === CMD.set) {
      const p = X.readParam(raw); if (p.cat === CAT.system) { system.set(p.param, p.param === 0x1b ? p.values(14)[0] : p.values(7)[0]); return null; }
      for (const [im, d] of places(p)) P.take(im, d, raw, p.mem, p.number);
      if (p.cat === CAT.patch && p.param === 0x83) load(p.values(8)[0]);
    }
    return null;
  }
  return { state: { now, sets, names, tones, heard }, handle };
}

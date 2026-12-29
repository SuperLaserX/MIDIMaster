// Demo mode: a PX-5S in memory, built from its MIDI Implementation. Tones carry the unit's names, with neutral settings;
// what a stored set holds is not in the document, so the sets here are bytes of our own.

import * as P from './casio-px-5s-params.js';
import * as D from './casio-px-5s-data.js';
import { CMD } from './casio-codec.js';

const { X, CAT, MEM } = P;
const HOLDS = { [CAT.stage]: [100, 700], [CAT.tone]: [350, 120], [CAT.drums]: [20, 3000], [CAT.hex]: [150, 420], [CAT.arpeggio]: [100, 200], [CAT.phrase]: [3, 300], [CAT.song]: [10, 400] };

export function simulate() {
  const stage = P.STAGE.init(), setup = P.SETUP.init(), sets = new Map(), system = new Map(), id = (c, n) => `${c}:${n}`, names = new Map();
  for (const [cat, [count, size]] of Object.entries(HOLDS)) for (let n = 0; n < count; n++) { sets.set(id(cat, n), Uint8Array.from({ length: Math.min(size, 60) }, (_, i) => (i * 7 + n) & 255)); names.set(id(cat, n), n ? 'Untitled' : { 2: 'Demo Stage', 3: 'Demo Keys', 6: 'Demo Kit', 9: 'Demo Layers', 34: 'Demo Arp', 35: 'Demo Phrase', 36: 'Demo Song' }[cat]); }
  const zones = [0, 1, 2, 3].map(() => Object.fromEntries(Object.entries(P.TONES).map(([k, im]) => [k, im.init()]))), bank = new Array(16).fill(64), chosen = [0, 1, 2, 3].map(() => null);
  const imagesOf = (cat, number) => (cat === CAT.stage ? [[P.STAGE, stage]] : cat === CAT.setup ? [[P.SETUP, setup]] : [CAT.tone, CAT.hex, CAT.drums].includes(cat) && zones[number] ? Object.entries(P.TONES).map(([k, im]) => [im, zones[number][k]]) : []);
  const select = (z, msb, program) => {
    const wide = [70, 98].includes(msb), n = program + (wide ? 128 : 0), g = P.GROUPS.find((x) => x.msb === msb - (wide ? 1 : 0)); if (!g || !zones[z] || n >= g.user[0] + g.user[1]) return;
    const im = P.TONES[g.kind], user = n >= g.user[0], d = im.init(); im.nameField.set(d, (user ? names.get(id(CAT.tone, g.first + n - g.user[0])) : D.TONES[msb][n]) ?? '');
    if (g.kind === 'hex') for (let i = 0; i < 1 + (n % 3); i++) for (const p of im.params) { if (p.section === `l${i}` && p.label === 'On') P.putAt(d, p.run, 0, 1); if (p.section === `l${i}` && p.label === 'Wave') P.putAt(d, p.run, 0, 11 + 9 * n + i); }
    zones[z][g.kind] = d; chosen[z] = g;
    for (const [k, other] of Object.entries(P.TONES)) if (k !== g.kind) for (const m of P.writeAll(im, d, z)) P.take(other, zones[z][k], m, z); // the settings every kind has
  };
  select(0, 64, 0);
  const psName = () => names.get(id(system.get(0xa7) ?? 0, system.get(0xa9) ?? 0)) ?? '';
  function readSystem(m) {
    const text = (t, n) => Array.from(t.padEnd(n).slice(0, n), (c) => c.charCodeAt(0)), part = (l) => l.slice(m.index, m.index + m.count);
    if (m.param === 0) return [part(text('PX-5S', 8)), 7]; if (m.param === 0xb1) return [part(text(psName(), 16)), 8];
    if (m.param === 0xaf) return [[sets.has(id(system.get(0xa7), system.get(0xa9))) ? 1 : 0], 1];
    return null;
  }
  let coming = [];
  function handle(raw) {
    if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 0) { bank[raw[0] & 15] = raw[2]; return null; }
    if ((raw[0] & 0xf0) === 0xc0) { if (bank[raw[0] & 15] !== 0x70) select(raw[0] & 15, bank[raw[0] & 15], raw[1]); return null; }
    const m = X.parse(raw); if (!m) return null;
    if (m.cmd === CMD.session) return [X.frame(CMD.ack, [0, 0, 0, 0])];
    if (m.cmd === CMD.askBulk) {
      const d = m.mem === MEM.user && sets.get(id(m.cat, m.number)); if (!d) return [X.frame(CMD.error, [1])];
      const out = []; for (let i = 0; i < d.length; i += 128) out.push(X.packet(CMD.bulk, m.cat, m.mem, m.number, d.slice(i, i + 128))); return [...out, X.setEnd(m.cat, m.mem, m.number)];
    }
    if (m.cmd === CMD.data) { coming.push(raw); return null; }
    if (m.cmd === CMD.setEnd) { const [s] = X.sets([...coming, raw]); coming = []; if (s?.complete && s.good && s.mem === MEM.user) sets.set(id(s.cat, s.number), s.data); return null; }
    if (m.cmd === CMD.ask) {
      const p = X.readParam(raw), sys = p.cat === CAT.system && p.mem === MEM.now ? readSystem(p) : null;
      if (sys) return [X.setParam(p, ...sys)];
      if (p.mem !== MEM.now) return null;
      for (const [im, d] of imagesOf(p.cat, p.number)) { const r = im.byPlace.get(`${p.cat}:${p.param}:${p.blocks[0]}:${p.blocks[1]}`); if (r && p.index + p.count <= r.count) return [X.setParam(p, Array.from({ length: p.count }, (_, i) => P.stored(d, r, p.index + i)), r.bits)]; }
      return [X.frame(CMD.error, [1])];
    }
    if (m.cmd === CMD.set && m.mem === MEM.now) {
      const p = X.readParam(raw); if (p.cat === CAT.system) { system.set(p.param, p.values(14)[0] ?? p.values(7)[0]); return null; }
      if (p.cat === CAT.setup && p.param === 0) { P.STAGE.nameField.set(stage, names.get(id(CAT.stage, p.values(8)[0])) ?? ''); return null; }
      for (const [im, d] of imagesOf(p.cat, p.number)) P.take(im, d, raw);
      if (p.cat === CAT.tone && p.param === 0x4e) for (const [im, d] of imagesOf(p.cat, p.number)) if (im.dsp) P.dspStart(p.values(14)[0]).forEach((v, i) => P.putAt(d, im.dsp.values, i, v));
    }
    return null;
  }
  return { state: { stage, setup, zones, sets, names, chosen }, handle };
}

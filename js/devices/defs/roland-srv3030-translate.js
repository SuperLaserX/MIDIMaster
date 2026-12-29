// Roland SRV-3030: programs from and to other devices. Unit A carries the reverb; a second reverb in unit B is not described.
import { emptyReport } from '../../core/mainlib/common.js';
import { shownNumber } from '../../core/model/memmap.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import * as P from './roland-srv3030-model.js';

const { AT, T } = P, FAMILY = 'roland-srv3030', EFFECTS = ['Resonator', 'Phaser', 'Flanger'], BANDS = [['LOW', 'low', 250], ['MID', 'mid', 1000], ['HI', 'high', 4000]];
/** The number that an entry of a table shows, in Hz, ms or dB. */
const numbers = new Map(), numberOf = (text) => { const x = shownNumber(text), k = /kHz/.test(text) || / s$/.test(text) ? 1000 : 1; return x ? (x.n ?? x) * k : NaN; };
const rowOf = (l) => { if (!numbers.has(l)) numbers.set(l, l.map(numberOf)); return numbers.get(l); };
const nearest = (l, v, log = false) => { const f = (x) => (log ? Math.log(Math.max(1, x)) : x); let best = 0, gap = Infinity; rowOf(l).forEach((x, i) => { const g = Math.abs(f(x) - f(v)); if (g < gap) { gap = g; best = i; } }); return best; };
const at = (type, key) => AT.block[0] + P.field(type, key)[0], num = Number.isFinite;

export function toCommon(d) {
  const type = P.typeOf(d, 0), fx = {}, v = (k) => d[at(type, k)], wet = d[AT.mix] / 100, ms = (k) => rowOf(T.delay)[v(k)];
  if (wet > 0 && d[AT.output] > 0) {
    fx.reverb = { type: type === 0 ? P.VARIATIONS[v('variation')] ?? 'Hall' : ['', 'Gate reverb', 'Ambience', 'Non-linear reverb'][type], level: wet * v('level') / 100 };
    if (type !== 2) { fx.reverb.preDelayMs = ms('preDelay'); fx.reverb.preDelay = Math.min(1, ms('preDelay') / 160); }
    if (type === 0) { const s = v('time') + d[at(0, 'time') + 1] / 100; fx.reverb.seconds = s; fx.reverb.time = Math.min(1, s / 25); }
    if (type === 1) fx.reverb.gateMs = rowOf(T.gate)[v('hold')] + rowOf(T.gate)[v('gateRelease')];
    if (type === 3) fx.reverb.gateMs = [1, 2, 3, 4].reduce((a, i) => a + 100 * v(`time${i}`) + d[at(3, `time${i}`) + 1], 0) * v('ratio') / 100;
    if (type !== 3) fx.reverb.damping = Math.min(1, -rowOf(T.damp)[v('highGain')] / 36);
  }
  if (d[AT.fxRoute]) fx.chorus = { type: EFFECTS[d[AT.fx]] ?? 'Flanger', rate: d[253] / 100, depth: d[256] / 100, feedback: d[247] / 100, level: d[250] / 100 };
  const e = AT.eq[0], bands = BANDS.map(([name, key], i) => ({ name, kind: i === 1 || d[e + 3 * i + 2] ? 'peak' : i ? 'highshelf' : 'lowshelf', hz: rowOf(T[key])[d[e + 3 * i]], gain: rowOf(T.gain)[d[e + 3 * i + 1]], q: d[e + 3 * i + 2] ? Number(T.shelfQ[d[e + 3 * i + 2]]) : 0.7 }));
  if (bands.some((b) => b.gain)) fx.eq = { type: '3-band EQ', bands };
  const data = d.slice(0, P.SIZE); return { model: 1, kind: 'effect', name: P.nameOf(d), effects: fx, extra: { family: FAMILY, data: Array.from(data), match: hashBytes(data.slice(P.NAME)) } };
}

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.data?.length === P.SIZE) { r.mapped.push('Program (exact, SRV-3030)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const fx = c?.effects || {}, rv = fx.reverb && (fx.reverb.level ?? 1) > 0 ? fx.reverb : null, name = String(rv?.type || ''), type = /non ?-?lin|reverse|inverse/i.test(name) ? 3 : /gate/i.test(name) ? 1 : /ambien/i.test(name) ? 2 : 0, used = new Set(), d = P.first(String(c?.name ?? 'Init').replace(/[^\x20-\x7e]/g, ' '), type);
  const put = (key, v) => { d[at(type, key)] = v; };
  if (rv) {
    used.add('reverb'); d[AT.mix] = clamp((rv.level ?? 0.5) * 100, 1, 100);
    if (type < 2) P.setVariation(d, 0, Math.max(0, P.VARIATIONS.findIndex((t) => t.toLowerCase() === name.toLowerCase())) || (/plate/i.test(name) ? 7 : /room|studio|booth/i.test(name) ? 1 : 3));
    if (type === 0) { const s = num(rv.seconds) ? Math.abs(rv.seconds) : num(rv.time) ? rv.time * 25 : null; if (s) { const h = clamp(s * 100, 1, 10099); put('time', Math.floor(h / 100)); d[at(0, 'time') + 1] = h % 100; } }
    if (type !== 2) { const pd = num(rv.preDelayMs) ? rv.preDelayMs : num(rv.preDelay) ? rv.preDelay * 160 : null; if (pd !== null) put('preDelay', nearest(T.delay, Math.max(1, pd))); }
    if (type !== 3 && num(rv.damping)) put('highGain', nearest(T.damp, -36 * rv.damping));
    if (type === 1 && num(rv.gateMs)) { put('hold', nearest(T.gate, rv.gateMs * 0.8)); put('gateRelease', nearest(T.gate, rv.gateMs * 0.2)); }
    if (type === 3 && num(rv.gateMs)) [0.1, 0.5, 0.25, 0.15].forEach((k, i) => { const t = clamp(Math.min(1200, rv.gateMs) * k, 1, 1299); put(`time${i + 1}`, Math.floor(t / 100)); d[at(3, `time${i + 1}`) + 1] = t % 100; });
    r.approximated.push(`Reverb (${name || 'reverb'}): ${P.TYPES[type]}, with its time, pre-delay and damping`);
  } else d[AT.mix] = 0;
  const ch = fx.chorus && (fx.chorus.level ?? 1) > 0 ? fx.chorus : null;
  if (ch) {
    used.add('chorus'); d[AT.fxRoute] = 3; d[AT.fx] = /phas/i.test(ch.type) ? 1 : /reson/i.test(ch.type) ? 0 : 2; for (const [o, v] of [[253, num(ch.rate) ? ch.rate : num(ch.hz) ? ch.hz / 10 : null], [256, ch.depth], [247, num(ch.feedback) ? Math.abs(ch.feedback) : null], [250, ch.level]]) if (num(v)) d[o] = clamp(v * 100, 0, 100);
    if (!rv) d[AT.mix] = 50; r.approximated.push(`${/phas/i.test(ch.type) ? 'Phaser' : 'Chorus'}: rate, depth and resonance`);
  }
  const bands = (fx.eq?.bands || []).filter((b) => b?.hz > 0 && num(b.gain));
  if (bands.length) {
    used.add('eq'); BANDS.forEach(([band, key, hz], i) => {
      const b = bands.find((y) => String(y.name || '').toUpperCase() === band) || bands.reduce((a, y) => (Math.abs(Math.log(y.hz / hz)) < Math.abs(Math.log(a.hz / hz)) ? y : a)), q = i !== 1 && b.kind && b.kind !== 'peak' ? 0 : nearest(T.shelfQ, num(b.q) ? b.q : 1) || 1;
      for (const e of AT.eq) d.set([nearest(T[key], b.hz, true), nearest(T.gain, clamp(b.gain * 10, -120, 120) / 10), q], e + 3 * i);
    }); r.approximated.push('EQ: each band from the source band of its name, else the nearest by frequency');
  }
  for (const k of Object.keys(fx)) if (!used.has(k) && fx[k] && (fx[k].level ?? 1) > 0) r.dropped.push(`Effect ${k}`);
  return { data: P.fitAll(d), report: tidy(r) };
}

// Sonicware Liven XFM sounds <-> the shared model, through the 4-operator DX voice (yamaha-dx4.js). A sound carries its own bytes in
// extra.xfm, so it comes back as it was.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { ALGORITHMS4, RATIOS, NAME4, VCED4, dx4Translator, opBase4 } from './yamaha-dx4.js';
import * as D from './sonicware-liven-xfm-data.js';
import { ALGORITHMS, matrixOf, feedback, setFeedback, ratio, setRatio, ownDrawing } from './sonicware-liven-xfm-params.js';

const FULL = 127, FROM = 0x5c, OPS = [0, 1, 2, 3], OUT0 = 63; // level 63 is 0 dB
const orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r]))), ORDERS = orders(OPS);
/** The DX algorithm nearest to the connections: [number 0-7, our operator (0-3) for DX OP1..OP4, how many connections differ]. */
export function nearestDx(d) {
  const m = matrixOf(d), used = (i) => m[i] > 0; let best = null;
  ALGORITHMS4.forEach((a, n) => { for (const o of ORDERS) {
    let miss = 0; for (const f of OPS) { if (used(16 + o[f]) !== a.carriers.includes(f + 1)) miss += 2; for (const t of OPS) if (f !== t && used(4 * o[t] + o[f]) !== a.mods.some(([x, y]) => x === f + 1 && y === t + 1)) miss++; }
    if (feedback(d, o[3]) === 0 && OPS.some((i) => feedback(d, i))) miss += 0.5; if (!best || miss < best[2]) best = [n, o, miss];
  } });
  return best;
}
const near = (r) => RATIOS.reduce((b, x, i) => (Math.abs(Math.log(x / r)) < Math.abs(Math.log(RATIOS[b] / r)) ? i : b), 0);
const rate = (t, top) => clamp(top - (t * top) / 127, 1, top), time = (r, top) => clamp(((top - r) * 127) / top, 0, 127);

export function toVced(d) {
  const v = new Uint8Array(VCED4 + 1), [alg, order] = nearestDx(d), m = matrixOf(d), a = ALGORITHMS4[alg];
  order.forEach((o, i) => {
    const t = opBase4(i + 1), at = 8 * o, peak = Math.max(1, d[0x28 + at], d[0x29 + at]), targets = a.mods.filter(([f]) => f === i + 1).map(([, x]) => m[4 * order[x - 1] + o]);
    const amount = (a.carriers.includes(i + 1) ? m[16 + o] : Math.max(0, ...targets)) / FULL;
    v[t] = rate(d[0x24 + at], 31); v[t + 1] = rate(d[0x25 + at], 31); v[t + 4] = clamp((15 * d[0x29 + at]) / peak, 0, 15); v[t + 2] = d[0x2a + at] < d[0x29 + at] ? rate(d[0x26 + at], 31) : 0; v[t + 3] = clamp(15 - (d[0x27 + at] * 14) / 127, 1, 15);
    v[t + 6] = d[0x74 + o] ? clamp((d[0x74 + o] * 3) / 127, 1, 3) : 0; v[t + 9] = clamp((d[0x70 + o] * 7) / 127, 0, 7);
    v[t + 10] = clamp((99 * d[0x16 + 4 * o] * amount * peak) / (OUT0 * 127), 0, 99); v[t + 11] = near(ratio(d, o)); v[t + 12] = clamp(3 + ((d[0x17 + 4 * o] << 24) >> 24) / 21, 0, 6);
  });
  const fb = Math.max(0, feedback(d, order[3])); v[52] = alg; v[53] = clamp((fb * 7) / 630, 0, 7); v[54] = 35; v[59] = 2; v[60] = 0; v[62] = 24; v[64] = 2; v[67] = 99; v[68] = 1;
  const nm = D.soundName(d).padEnd(10, ' '); for (let i = 0; i < 10; i++) v[NAME4 + i] = nm.charCodeAt(i); v.fill(99, 87, 90); v.fill(50, 90, 93); v[VCED4] = 15; return v;
}
export function fromVced(v, r = emptyReport()) {
  const d = D.initSound(), a = ALGORITHMS4[v[52] & 7]; d.fill(0, FROM, FROM + 20);
  a.mods.forEach(([f, t]) => { d[FROM + 4 * (t - 1) + f - 1] = FULL; }); a.carriers.forEach((c) => { d[FROM + 16 + c - 1] = FULL; });
  let scaled = false, lfo = false, seconds = false;
  for (const o of OPS) {
    const t = opBase4(o + 1), at = 8 * o, d1l = clamp((v[t + 4] * 127) / 15, 0, 127); setRatio(d, o, clamp(RATIOS[v[t + 11] & 63], 50, 3200));
    d[0x16 + 4 * o] = clamp((v[t + 10] * OUT0) / 99, 0, 127); d[0x17 + 4 * o] = ((v[t + 12] - 3) * 7) & 255; d[0x24 + at] = time(v[t], 31); d[0x25 + at] = time(v[t + 1], 31); d[0x26 + at] = v[t + 2] ? time(v[t + 2], 31) : 0; d[0x27 + at] = time(v[t + 3], 15);
    d[0x28 + at] = 127; d[0x29 + at] = d1l; d[0x2a + at] = v[t + 2] ? 0 : d1l; if (v[t + 2]) seconds = true; d[0x70 + o] = clamp((v[t + 9] * 127) / 7, 0, 127); d[0x74 + o] = clamp((v[t + 6] * 127) / 3, 0, 127); if (v[t + 5]) scaled = true; if (v[t + 8]) lfo = true;
  }
  setFeedback(d, 3, clamp(((v[53] & 7) * 630) / 7, 0, 630)); r.mapped.push('the algorithm, ratios and velocity'); r.approximated.push('levels and envelope times');
  if (seconds) r.approximated.push('the second decay as the sustain time'); if (scaled) r.dropped.push('level scaling'); if ((v[56] && v[60]) || (lfo && v[57])) r.dropped.push('the LFO (on the unit it belongs to the track)'); if (v[62] !== 24) r.dropped.push('the transposition'); if (v[63]) r.dropped.push('the mono mode (on the unit it belongs to the track)');
  const s = D.cleanName(String.fromCharCode(...v.slice(NAME4, NAME4 + 10)).trim()); D.setSoundName(d, s || 'INIT'); return d;
}
const TR = dx4Translator({ model: 'Liven XFM', init: () => toVced(D.initSound()), aced: false, at: false, size: VCED4 + 1 });
export function toCommon(data) { const d = Uint8Array.from(data), c = TR.toCommon(toVced(d)); return { ...c, name: D.soundName(d), extra: { ...c.extra, xfm: toBase64(d), match: hashBytes(d) } }; }
export function fromCommon(c) {
  if (c?.extra?.xfm) { const r = emptyReport(), d = new Uint8Array(D.SOUND); d.set(fromBase64(c.extra.xfm).subarray(0, D.SOUND)); r.mapped.push('the whole sound (a Liven XFM sound)'); return { data: d, report: r }; }
  const { data, report } = TR.fromCommon(c, null), d = fromVced(data, report); report.mapped = report.mapped.filter((x) => !/^every voice/.test(x)); if (c?.name) D.setSoundName(d, String(c.name)); return { data: d, report: tidy(report) };
}
export const _test = { ALGORITHMS, ownDrawing };

// Yamaha RX5 voices, copies and chains <-> the shared model (core/mainlib/common.js). A voice has the envelope of the PTX8 (the same wave
// chips), so its translator does the work. Its wave is fixed: each of the 24 sounds is its own.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { voiceToCommon as fromPtx, voiceFromCommon as toPtx } from './yamaha-ptx8-translate.js';

const FAMILY = 'yamaha-rx5', KEY = { voice: 'voice', copies: 'copies', chain: 'chain' };
const extra = (kind, d) => ({ family: `${FAMILY}-${kind}`, model: FAMILY, [KEY[kind]]: toBase64(d), match: hashBytes(d) });
const own = (kind, c, r) => { if (c?.extra?.family !== `${FAMILY}-${kind}` || !c.extra[KEY[kind]]) return null; r.mapped.push(`the whole ${kind}`); return fromBase64(c.extra[KEY[kind]]); };
/** The 12 bytes in the places of a PTX8 voice, and back. */
const widen = (d) => { const v = new Uint8Array(16); v.set(d.subarray(0, 2)); v[0] &= 7; v[2] = d[0] & 0x40; v.set(d.subarray(2, 12), 3); return v; };
const shorten = (v, base) => { const d = Uint8Array.from(base); d[0] = (base[0] & 0xf8) | (v[0] & 7); d[1] = v[1]; d.set(v.subarray(3, 13), 2); return d; };

export function voiceToCommon(d) {
  const c = fromPtx(widen(d));
  return { ...c, name: 'RX5 voice', osc: c.osc.map(({ wave: _w, ...o }) => o), extra: extra('voice', d) };
}
export function voiceFromCommon(c, base) {
  const r = emptyReport(), whole = own('voice', c, r);
  if (whole) return { data: whole, report: r };
  const x = toPtx({ ...c, extra: null }, widen(base)), wave = (t) => !/^Wave/.test(t), report = { ...x.report };
  for (const k of ['mapped', 'approximated', 'dropped']) report[k] = (report[k] ?? []).filter(wave);
  report.dropped.push('Wave: each voice has its own, fixed one');
  return { data: shorten(x.data, base), report };
}
/** Copies and chains: only another RX5 takes them. */
export const keepToCommon = (kind, name) => (d) => ({ model: COMMON_MODEL, kind: 'sequence', name, extra: extra(kind, d) });
export const keepFromCommon = (kind) => (c, base) => {
  const r = emptyReport(), whole = own(kind, c, r);
  if (whole) return { data: whole, report: r };
  r.dropped.push(`${kind} of another model (they do not translate)`);
  return { data: Uint8Array.from(base), report: r };
};

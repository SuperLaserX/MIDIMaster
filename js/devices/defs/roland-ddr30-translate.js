// Roland DDR-30 drum sets and drum sounds <-> the shared model (core/mainlib/common.js): rhythm notes with a sound each (level, pitch, decay, pitch bend).
// The waves are samples of the unit, so another drum unit's sound comes over by its shape, onto the voice for its note. The same unit gets every byte back.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './roland-ddr30-model.js';

const { upTo, VOICES } = P, FAMILY = 'roland-ddr30', num = (v) => typeof v === 'number' && Number.isFinite(v), IO = upTo(VOICES).map((v) => paramIO(P.settings(P.soundAt(v))));
const extra = (what, d) => ({ family: FAMILY, model: FAMILY, what, data: toBase64(d), match: hashBytes(d) });
function noteOf(d, v) {
  const g = (k) => IO[v].get(d, k), env = { attack: 0, decay: g('decay') / 99, sustain: 0, release: 0 };
  return {
    note: P.NOTES[v], label: P.SHORT[v], name: `${P.NAMES[v]} ${g('source')}`, level: g('level') / 99, pan: 0, coarse: g('pitch'), fine: 0,
    sound: { osc: [{ on: true, wave: `rom:${P.NAMES[v]} ${g('source')}`, coarse: g('pitch'), fine: 0, level: 1 }], amp: { level: g('level') / 99, velocity: g('sens') / 99, env }, pitch: { envDepth: g('bend') / 99, env: { attack: 0, decay: g('bendDecay') / 99 } } },
  };
}
const kitWith = (one) => { const d = P.firstKit(); d.set(one.slice(1), P.soundAt(one[0])); return d; };
export const toCommon = (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: '', notes: upTo(VOICES).map((v) => noteOf(d, v)), effects: {}, extra: extra('kit', d) });
export const soundToCommon = (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: '', notes: [noteOf(kitWith(d), d[0])], effects: {}, extra: extra('sound', d) });

/** The voice for a note of General MIDI drums: toms from high to low are TM1 to TM4. */
const FOR = [[0, [35, 36]], [1, [38, 40, 37, 39]], [2, [50, 48]], [3, [47, 45]], [4, [43]], [5, [41]]];
const own = (c, what, size) => { const x = c?.extra?.family === FAMILY && c.extra.what === what ? fromBase64(c.extra.data) : null; return x?.length === size ? x : null; };
function put(d, v, n, r) {
  const set = (k, x) => IO[v].set(d, k, x), s = n.sound ?? {}, e = s.amp?.env, level = n.level ?? s.amp?.level, semis = num(n.coarse) ? n.coarse : s.osc?.find(Boolean)?.coarse;
  if (num(level)) { set('level', clamp(Math.round(level * 99), 0, 99)); r.mapped.push('level'); }
  if (num(semis)) { set('pitch', clamp(Math.round(semis), -24, 24)); r.mapped.push('pitch'); }
  if (num(e?.decay)) { set('decay', clamp(Math.round((e.sustain > 0.5 ? 1 : e.decay) * 99), 1, 99)); r.approximated.push('envelope: its decay'); }
  if (num(s.pitch?.envDepth)) { set('bend', clamp(Math.round(Math.abs(s.pitch.envDepth) * 99), 0, 99)); if (num(s.pitch.env?.decay)) set('bendDecay', clamp(Math.round(s.pitch.env.decay * 99), 1, 99)); r.approximated.push('pitch bend'); }
  if (n.pan) r.dropped.push('pan'); if (s.filter) r.dropped.push('filters');
}
const lost = (c, r) => { r.dropped.push('the waves: it plays its own samples'); if (Object.values(c?.effects ?? {}).some((x) => x?.level)) r.dropped.push('effects'); if (c?.name) r.dropped.push('the name (it has numbers only)'); };
export function fromCommon(c, base) {
  const r = emptyReport(), whole = own(c, 'kit', P.KIT), one = own(c, 'sound', P.ONE), d = Uint8Array.from(base?.length === P.KIT ? base : P.firstKit());
  if (whole) { r.mapped.push('the whole drum set'); return { data: whole, report: r }; }
  if (one) { d.set(one.slice(1), P.soundAt(one[0])); r.mapped.push(`the drum sound, as ${P.NAMES[one[0]]}`); return { data: d, report: r }; }
  const notes = (c?.notes ?? []).filter((n) => num(n?.note)); if (!notes.length) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  const used = new Set(), ours = notes.length <= VOICES && notes.every((n) => P.NOTES.includes(n.note)) && notes.some((n) => n.note === 42 && /tom/i.test(n.name ?? '')); // a set of this unit has a tom on 42
  for (const [v, list] of FOR) { const n = ours ? notes.find((x) => x.note === P.NOTES[v]) : list.map((k) => notes.find((x) => x.note === k && !used.has(x))).find(Boolean); if (n) { used.add(n); put(d, v, n, r); } }
  if (used.size < notes.length) r.dropped.push(`${notes.length - used.size} more drum note(s): it has a bass drum, a snare drum and four toms`);
  lost(c, r); return { data: d, report: tidy(r) };
}
export function soundFromCommon(c, base) {
  const r = emptyReport(), one = own(c, 'sound', P.ONE); if (one) { r.mapped.push('the whole drum sound'); return { data: one, report: r }; }
  const from = own(c, 'kit', P.KIT), v0 = base?.length === P.ONE ? base[0] : 0; if (from) { r.approximated.push(`only the ${P.NAMES[v0].toLowerCase()} of the set`); return { data: Uint8Array.from([v0, ...P.soundOf(from, v0)]), report: r }; }
  const d = Uint8Array.from(base?.length === P.ONE ? base : P.firstSound(0)), n = (c?.notes ?? []).find((x) => num(x?.note)); if (!n) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  const k = kitWith(d); put(k, d[0], n, r); d.set(P.soundOf(k, d[0]), 1); if (c.notes.length > 1) r.dropped.push(`${c.notes.length - 1} more drum note(s)`); lost(c, r); return { data: d, report: tidy(r) };
}

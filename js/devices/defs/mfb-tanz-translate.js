// The sounds of the MFB Tanzmaus and Tanzbär Lite to and from the common sound format: a rhythm kit. Drums with a tune are a tone with a decay (the snare
// with noise), the others go by name. How far the knobs reach in semitones or seconds is not known: amounts go by their position.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';

const num = Number.isFinite, COARSE = { BD: -36, SD: -18, TT: -30, CO: -20, CB: -6, CL: 0, SP1: 0, SP2: 0 }, FAMILY = 'mfb-tanz'; // the left end of Tune, a guess; 24 semitones over the knob
const GM = { 35: 'BD', 36: 'BD', 37: 'RS', 38: 'SD', 40: 'SD', 39: 'CP', 41: 'TT', 43: 'TT', 45: 'TT', 47: 'TT', 48: 'TT', 50: 'TT', 56: 'CB', 62: 'CO', 63: 'CO', 64: 'CO', 75: 'CL', 76: 'CL', 49: 'CY', 51: 'CY', 52: 'CY', 53: 'CY', 55: 'CY', 57: 'CY', 59: 'CY', 46: 'OH', 42: 'HH', 44: 'HH' };

export function soundsToCommon(M, CC, at, d) {
  const notes = M.tracks.map((t) => {
    const u = (k) => (at.has(`${t.key}.${k}`) ? d[at.get(`${t.key}.${k}`)] / 127 : null), has = (k) => u(k) !== null, dist = u('dist'), pan = u('pan');
    const sound = !t.params.length ? null : {
      osc: has('tune') || t.key === 'BD' ? [{ on: true, wave: t.key.startsWith('SP') ? 'sample' : 'sine', coarse: COARSE[t.key] === undefined ? 0 : COARSE[t.key] + Math.round(24 * (u('tune') ?? 0)), fine: 0, level: 1 }, ...(has('noise') ? [{ on: true, wave: 'noise', level: u('noise') }] : [])] : [{ on: true, wave: 'noise', level: 1 }],
      amp: { level: 1, env: { attack: u('attack') ?? 0, decay: u('decay') ?? 0.3, sustain: 0, release: 0 } }, ...(has('filter') ? { filter: { on: true, type: 'bp', cutoff: u('filter'), resonance: 0 } } : {}), ...(dist ? { effects: { distortion: { type: 'Distortion', level: dist } } } : {}),
    };
    return { note: t.gm, label: t.name, name: t.name, level: 1, pan: pan === null ? 0 : pan < 0.34 ? -1 : pan < 0.67 ? 0 : 1, ...(sound ? { sound } : {}) };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: '', notes, extra: { family: FAMILY, model: M.id, kit: toBase64(d), match: hashBytes(d) } };
}
export function soundsFromCommon(M, CC, at, c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.model === M.id && c.extra.kit ? fromBase64(c.extra.kit) : null;
  if (mine?.length === CC.length) { r.mapped.push('all sounds (the same settings)'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base), taken = new Set(); let lost = 0;
  const put = (t, n) => {
    const set = (k, v) => { const i = at.get(`${t.key}.${k}`); if (i !== undefined && num(v)) d[i] = clamp(Math.round(v * 127), 0, 127); }, x = n.sound, tone = (x?.osc ?? []).find((o) => o && o.on !== false && o.wave !== 'noise'), noise = (x?.osc ?? []).find((o) => o?.wave === 'noise' && o.on !== false), e = x?.amp?.env;
    if (x) {
      if (t.key in COARSE && num(tone?.coarse)) set('tune', (tone.coarse - COARSE[t.key]) / 24); set('noise', noise ? noise.level ?? 1 : 0); if (num(e?.decay)) set('decay', (e.sustain ?? 0) > 0.5 ? 1 : e.decay); set('attack', e?.attack); if (x.filter) set('filter', x.filter.cutoff);
      const bad = Object.values(x.effects ?? {}).find((f) => f?.level > 0 && /dist|drive|fuzz/i.test(f.type ?? '')); set('dist', bad ? bad.level : 0);
    }
    if (num(n.pan)) set('pan', n.pan < -0.33 ? 0 : n.pan > 0.33 ? 1 : 0.5); r.approximated.push(`${t.name}: ${x ? 'its tone and decay' : 'the sound of this unit'}`);
  };
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const text = [n.name, n.label].filter(Boolean).join(' '), t = M.tracks.find((x) => !taken.has(x.key) && text.toLowerCase().includes(x.name.toLowerCase())) ?? M.tracks.find((x) => !taken.has(x.key) && x.key === (GM[gmNoteOf(text) ?? n.note] ?? GM[n.note]));
    if (!t) { lost += 1; continue; } taken.add(t.key); put(t, n);
  }
  if (!taken.size && c?.osc?.length) { put(M.tracks[0], { sound: c }); r.approximated.push('one sound: it becomes the bass drum, the others stay'); } else if (!taken.size) r.dropped.push('no drum sounds in the source');
  if (lost) r.dropped.push(`${lost} drum${lost > 1 ? 's' : ''} without a place here`); if (c?.name) r.dropped.push('the name (the sounds have none)');
  return { data: d, report: tidy(r) };
}
/** A part of the unit that goes to no other kind of unit. */
export const native = (M, what, size, init, name) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: M.id, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.model === M.id ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push(what === 'pattern' ? 'Patterns of another model: their notes come as a MIDI file on the Pattern page' : 'Settings of another model'); return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});

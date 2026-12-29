// Programs of the Drum Station to and from the common sound format: 27 rhythm notes, the TR-808 and the TR-909. Drums and congas are a tone (the snare
// with noise) and a decay; the others go by name and level. How far its knobs reach in semitones or seconds is not known: amounts go by their position.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as P from './novation-drumstation-data.js';

export const FAMILY = 'novation-drum-station';
const num = Number.isFinite, COARSE = { BD: -36, SD: -18, LT: -30, MT: -26, HT: -22, C1: -20, C2: -16, C3: -12 }; // the left end of Tune, a guess; 24 semitones over the knob
const pan = (v) => (v < P.STEREO ? (v - 4) / 4 : 0);

export function programToCommon(d) {
  const kit = d[P.KIT] & 1 ? 909 : 808, list = [...P.SOUNDS].sort((a, b) => (b.kit === kit) - (a.kit === kit)); // the kit on the General MIDI notes comes first
  const notes = list.map((s) => {
    const g = (k) => P.getIn(d, `${s.id}.${k}`), u = (k) => g(k) / 127, dist = g('dist'), level = u('level'), decay = s.has.includes('decay') ? u('decay') : s.has.includes('snappy') ? 0.3 : 0.25;
    const sound = s.code in COARSE ? {
      osc: [{ on: true, wave: 'sine', coarse: COARSE[s.code] + Math.round(24 * u('tune')), fine: 0, level: 1 }, ...(s.code === 'SD' ? [{ on: true, wave: 'noise', level: u('snappy') }] : [])],
      amp: { level, env: { attack: 0, decay, sustain: 0, release: 0 } }, ...(dist ? { effects: { distortion: { type: 'Distortion', level: dist / 15 } } } : {}),
    } : null;
    return { note: P.mainNote(d, s.index), label: s.name, name: `${s.kit} ${s.name}`, level, pan: pan(g('out')), ...(sound ? { sound } : {}) };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: '', notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(d), match: hashBytes(d) } };
}

const GM = { 35: 'BD', 36: 'BD', 37: 'RS', 38: 'SD', 40: 'SD', 39: 'CP', 41: 'LT', 43: 'LT', 45: 'MT', 47: 'MT', 48: 'HT', 50: 'HT', 42: 'CH', 44: 'CH', 46: 'OH', 49: 'CC', 52: 'CC', 55: 'CC', 57: 'CC', 51: 'RC', 53: 'RC', 59: 'RC', 56: 'CB', 62: 'C3', 63: 'C2', 64: 'C1', 70: 'MA', 75: 'CL' };
export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
  if (mine?.length === P.PROGRAM) { r.mapped.push('the whole program (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = Uint8Array.from(base?.length === P.PROGRAM ? base : P.initProgram()), own = d[P.KIT] & 1 ? 909 : 808, taken = new Set(); let lost = 0;
  const put = (s, n) => {
    const set = (k, v, max = 127) => { if (num(v) && P.paramOf(`${s.id}.${k}`)) P.setIn(d, `${s.id}.${k}`, clamp(v * max, 0, max)); }, x = n.sound, tone = (x?.osc || []).find((o) => o && o.on !== false && o.wave !== 'noise'), noise = (x?.osc || []).find((o) => o?.wave === 'noise' && o.on !== false), e = x?.amp?.env;
    set('level', n.level ?? x?.amp?.level); if (num(n.pan)) P.setIn(d, `${s.id}.out`, clamp(Math.round(4 + 4 * n.pan), 0, 8));
    if (s.code in COARSE && num(tone?.coarse)) set('tune', (tone.coarse - COARSE[s.code]) / 24); if (s.code === 'SD' && x) set('snappy', noise ? noise.level ?? 1 : 0); if (num(e?.decay)) set('decay', (e.sustain ?? 0) > 0.5 ? 1 : e.decay);
    const bad = Object.values(x?.effects || {}).find((f) => f?.level > 0 && /dist|drive|fuzz/i.test(f.type ?? '')); if (x) P.setIn(d, `${s.id}.dist`, bad ? clamp(bad.level * 15, 1, 15) : 0);
    if (x?.filter && (x.filter.cutoff ?? 1) < 1) r.dropped.push('the filter of a sound'); r.approximated.push(`${s.label}: ${x ? 'its tone, decay and level' : 'the sound of this unit, with its level'}`);
  };
  for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
    const text = [n.name, n.label].filter(Boolean).join(' '), named = P.SOUNDS.find((x) => text.toLowerCase().includes(x.name.toLowerCase())), code = named?.code ?? GM[gmNoteOf(text) ?? n.note] ?? GM[n.note], want = /909/.test(text) ? 909 : /808/.test(text) ? 808 : own;
    const s = code && [want, 808, 909].map((k) => P.SOUNDS.find((x) => x.kit === k && x.code === code)).find((x) => x && !taken.has(x.id)); if (!s) { lost += 1; continue; }
    taken.add(s.id); put(s, n);
  }
  if (!taken.size && c?.osc?.length) { put(P.SOUNDS.find((s) => s.kit === own && s.code === 'BD'), { sound: c }); r.approximated.push('one sound: it becomes the bass drum, the others stay'); } else if (!taken.size) r.dropped.push('no drum sounds in the source');
  if (lost) r.dropped.push(`${lost} drum${lost > 1 ? 's' : ''} without a place here`); if (c?.name) r.dropped.push('the name (programs have numbers only)');
  return { data: P.usable(d), report: tidy(r) };
}

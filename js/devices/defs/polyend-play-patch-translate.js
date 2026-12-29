// Polyend Play+ patches to and from the shared model: polyend-patch-translate.js with the names of the Play+. PERC is a drum kit of six
// voices, so it is a rhythm set there.
import { COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import PLAY from './polyend-play-patch.js';
import { patchTranslator } from './polyend-patch-translate.js';

const FAMILY = 'polyend-play-plus', PERC = 6, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const other = (e, n, g) => {
  const two = e.name === 'VAP' || e.name === 'WTFM';
  return [n === 'Env Amount' ? 'Env Amt' : n === 'Frequency' && two ? 'Ratio' : n, g === 'Filter envelope' && two ? 'Envelope 1' : g];
};
/** The six voices: group, mixer name, the note the unit plays it with, General MIDI notes and words that mean it, its decays. */
const DRUMS = [
  { group: 'Kick (C4)', mix: 'Kick', note: 60, gm: [35, 36], word: /kick|bass ?drum|\bbd\b/i, decay: ['Body Decay'] },
  { group: 'Snare (D4)', mix: 'Snare', note: 62, gm: [37, 38, 40], word: /snare|\bsd\b|rim/i, decay: ['Body Decay', 'Snap Decay'] },
  { group: 'Hihat (E4-G4)', mix: 'Hihat', note: 64, gm: [42, 44, 46], word: /hat|\bhh\b|\b[co]h\b/i, decay: ['Closed Decay'] },
  { group: 'Tom (C0-B3,C5+)', mix: 'Tom', note: 59, gm: [41, 43, 45, 47, 48, 50], word: /tom|\b[lmh]t\b/i, decay: ['Body Decay'] },
  { group: 'Cymbal (A4)', mix: 'Cymbal', note: 69, gm: [49, 51, 52, 53, 55, 57, 59], word: /cymbal|crash|ride|\bc[yr]\b/i, decay: ['Body Decay'] },
  { group: 'Percussion (B4)', mix: 'Percussion', note: 71, gm: [39, 54, 56, 70, 82], word: /clap|perc|shaker|maraca|cowbell|\bcp\b/i, decay: ['Decay'] },
];
/** For the codec of the Play+, the Tracker Mini or the Tracker+: they keep the same patches, so one of them reads another's whole. */
export function playTranslator(X, unit) {
  const VOICES = DRUMS.map((v) => ({ ...v, group: X.ENGINES.find((e) => e.id === PERC).specs.find((s) => s.group?.startsWith(`${v.mix} (`)).group }));
  const at = (n, g) => X.ENGINES.find((e) => e.id === PERC).specs.findIndex((s) => s.name === n && s.group === g);
  const value = (d, n, g) => { const i = at(n, g); return i < 0 ? null : X.valueOf(d, i); }, knob = (d, n, g) => { const i = at(n, g); return X.toKnob(X.specOf(d, i), X.valueOf(d, i)); };
  const put = (d, n, g, v) => { const i = at(n, g); if (i < 0 || !Number.isFinite(v)) return false; const s = X.specOf(d, i); X.setValue(d, i, clamp(v, s.lo, s.hi)); return true; }, turn = (d, n, g, t) => { const i = at(n, g); if (i < 0 || !Number.isFinite(t)) return false; X.setValue(d, i, X.fromKnob(X.specOf(d, i), clamp(t, 0, 1))); return true; };
  const mixer = (v) => [`${v.mix === 'Percussion' ? 'Perc' : v.mix} `, `Mixer: ${v.mix}`], semis = (hz) => 12 * Math.log2(hz / 440) + 9;

  function sound(d, v) {
    const g = v.group, mix = value(d, 'Tone/Noise Mix', g) ?? value(d, 'Body/Snap Mix', g), hz = value(d, 'Tone Pitch', g), note = value(d, 'Pitch', g), noise = mix == null ? (v.mix === 'Percussion' ? 1 : 0) : clamp(1 + mix, 0, 1), tone = v.mix === 'Percussion' ? 0 : mix == null ? 1 : clamp(1 - mix, 0, 1);
    return {
      osc: [{ on: tone > 0, wave: hz == null ? 'sine' : 'square', ...(note != null ? { coarse: Math.round(note) - 60 } : hz != null ? { coarse: Math.round(semis(hz)) } : {}), level: tone }, { on: noise > 0, wave: 'noise', level: noise }],
      amp: { level: 1, env: { attack: 0, decay: knob(d, v.decay[0], g), sustain: 0, release: 0 } },
    };
  }
  const drums = {
    is: (d) => X.engineOf(d).id === PERC,
    toCommon(d) {
      const notes = VOICES.map((v) => { const [n, g] = mixer(v); return { note: v.note, label: v.mix, name: v.mix, level: clamp(value(d, `${n}Level`, g) / 2, 0, 1), pan: value(d, `${n}Panning`, g), sound: sound(d, v) }; }), bytes = X.writePatch(d);
      return { model: COMMON_MODEL, kind: 'rhythm', name: X.nameOf(d), voice: { mode: 'poly' }, ...notes[0].sound, notes, extra: { family: FAMILY, model: FAMILY, engine: 'PERC', sound: toBase64(bytes), match: hashBytes(bytes) } };
    },
    fromCommon(c, base, r) {
      const d = base?.[0] === PERC ? Uint8Array.from(base) : X.initPatch(PERC), used = new Set(); X.setName(d, String(c.name ?? '').slice(0, 40)); r.mapped.push('name');
      for (const v of VOICES) {
        const i = c.notes.findIndex((x, k) => !used.has(k) && v.word.test(`${x.name ?? ''} ${x.label ?? ''}`)), k = i >= 0 ? i : c.notes.findIndex((x, j) => !used.has(j) && !VOICES.some((o) => o.word.test(`${x.name ?? ''} ${x.label ?? ''}`)) && v.gm.includes(x.note)); if (k < 0) continue; used.add(k);
        const x = c.notes[k], s = x.sound ?? {}, [n, g] = mixer(v), osc = (s.osc ?? []).filter((o) => o && o.on !== false), tone = osc.find((o) => o.wave !== 'noise'), noise = osc.find((o) => o.wave === 'noise');
        if (x.level != null) put(d, `${n}Level`, g, 2 * x.level); if (Number.isFinite(x.pan)) put(d, `${n}Panning`, g, x.pan);
        if (s.amp?.env?.decay != null) for (const q of v.decay) turn(d, q, v.group, s.amp.env.decay);
        if (tone && Number.isFinite(tone.coarse) && !String(tone.wave).includes(':')) { put(d, 'Pitch', v.group, 60 + tone.coarse); put(d, 'Tone Pitch', v.group, 440 * 2 ** ((tone.coarse - 9) / 12)); }
        const a = tone ? tone.level ?? 1 : 0, b = noise ? noise.level ?? 1 : 0; if (a + b > 0) { const m = (b - a) / Math.max(a, b); put(d, 'Tone/Noise Mix', v.group, m); put(d, 'Body/Snap Mix', v.group, m); }
        r.approximated.push(`${x.name || x.label || `note ${x.note}`} -> ${v.mix}: level, pan, pitch, decay`);
      }
      if (used.size < c.notes.length) r.dropped.push(`${c.notes.length - used.size} more drum sounds`);
      return d;
    },
  };
  return patchTranslator(X, { family: FAMILY, unit, other, drums });
}
export const { toCommon, fromCommon } = playTranslator(PLAY, 'Play+');

// Memories of the Boss GX-100 and GX-10 <-> the shared model's effects (core/mainlib/common.js). The whole memory travels in
// `extra`, so a unit of either model gets every byte. For another device only the kinds of effects that are on can be told:
// Roland's document gives the settings of an effect as numbers without names.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { byteName } from '../generic/namefield.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { FX_TYPES, FX_COUNT } from './boss-gx100-params.js';

const NAME = byteName({ at: 0, length: 16 });
export const nameOf = (d) => NAME.get(Uint8Array.from(d));
export const setName = (d, t) => NAME.set(d, t);
/** FX types -> [part of the shared model, name there]; the first one that is on counts. */
const KINDS = [
  [/COMP/, 'dynamics', 'compressor'], [/^NOISE SUPPRESSOR$/, 'dynamics', 'gate'], [/^(OVERDRIVE|BASS OVERDRIVE|X-OD|X-BASS OD|BOOSTER)$/, 'distortion', 'Overdrive'], [/^(DISTORTION|BASS DISTORTION|X-DS|METAL|BASS METAL)$/, 'distortion', 'Distortion'], [/FUZZ/, 'distortion', 'Fuzz'],
  [/CHORUS/, 'modulation', 'Chorus'], [/FLANGER/, 'modulation', 'Flanger'], [/PHASER/, 'modulation', 'Phaser'], [/^CLASSIC-VIBE$/, 'modulation', 'Uni-V'], [/^VIBRATO/, 'modulation', 'Vibrato'], [/^TREMOLO$/, 'modulation', 'Tremolo'], [/^PAN$/, 'modulation', 'Auto pan'], [/^ROTARY$/, 'modulation', 'Rotary'], [/^RING MODULATOR$/, 'modulation', 'Ring modulator'], [/WAH/, 'modulation', 'Wah'],
  [/PITCH SHIFTER/, 'pitch', 'Pitch shifter'], [/HARMONIST/, 'pitch', 'Harmonist'], [/^OCTAVE/, 'pitch', 'Octave'], [/DELAY|^SPACE ECHO$/, 'delay', 'Delay'], [/REVERB/, 'reverb', 'Reverb'], [/^TERA ECHO$/, 'reverb', 'TERA ECHO'],
];
const kindOf = (type) => KINDS.find(([re]) => re.test(FX_TYPES[type] ?? ''));

export function gx100Translator(P, family) {
  const items = Array.from({ length: FX_COUNT }, (_, i) => i + 1), on = (d) => items.filter((n) => P.isOn(d, n)), summary = (d) => on(d).map((n) => FX_TYPES[P.typeOf(d, n)]).join(', ') || 'No effect on';
  function toCommon(d) {
    const effects = {}, stages = [];
    for (const n of on(d)) { const k = kindOf(P.typeOf(d, n)); if (!k) continue; if (k[1] === 'dynamics') { if (!stages.some((s) => s.type === k[2])) stages.push({ type: k[2] }); } else effects[k[1]] ??= { type: k[2], level: 1 }; }
    if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family, model: P.model, type: summary(d), data, match: hashBytes(data) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === family && Array.isArray(x.data) && x.data.length === P.PATCH.size) { r.mapped.push('Memory (exact)'); const d = Uint8Array.from(x.data, (b) => b & 127); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = P.blank(); if (c?.name) { setName(d, c.name); r.mapped.push('Name'); }
    for (const [k, e] of Object.entries(c?.effects ?? {})) if (e && (e.level ?? 1) > 0) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}: Roland does not name the effect settings of the ${P.model}`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, summary };
}

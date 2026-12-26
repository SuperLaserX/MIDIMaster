// Yamaha PTX8 voices, memories and chains <-> the shared model (core/mainlib/common.js).
//
// A voice is one drum wave with its pitch and an envelope of rates. Assumption: rates run evenly from 1 to 99, a higher one is faster, and
// levels are taken as fractions. A memory is eight pads that name voices by number: which wave each has is in the
// unit's voices, so the names are those of its factory voices.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import * as P from './yamaha-ptx8-data.js';

const FAMILY = 'yamaha-ptx8', norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const FEATS = optionFeatures('osc-wave', P.WAVES.map((n, i) => [i, n]), FAMILY);
const time = (rate) => 1 - (Math.max(1, rate) - 1) / 98, rate = (t) => clamp(99 - 98 * (t ?? 0), 1, 99);
/** Drum names of other units, in the words of these waves. */
const KIND = [[/rim|stick|clave|block/i, 8], [/snare|snr|\bsd\b|clap/i, 4], [/kick|kik|bass ?drum|\bbd\b/i, 0], [/tom/i, 11]];
const waveFor = (name) => { const same = P.WAVES.findIndex((w) => norm(w) === norm(name)); return same >= 0 ? same : KIND.find(([re]) => re.test(name))?.[1] ?? -1; };
const OWN = ['voice', 'program', 'chains', 'memory'].reduce((o, k) => ({ ...o, [k]: k === 'voice' ? FAMILY : `${FAMILY}-${k}` }), {});
const extra = (kind, d) => ({ family: OWN[kind], model: FAMILY, [kind]: toBase64(d), match: hashBytes(d) });
const own = (kind, c, r) => { if (c?.extra?.family !== OWN[kind] || !c.extra[kind]) return null; r.mapped.push(`the whole ${kind === 'program' ? 'memory' : kind}`); return fromBase64(c.extra[kind]); };

export function voiceToCommon(d) {
  const pitch = P.voicePitch(d);
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.waveName(d), voice: { mode: 'mono' },
    osc: [{ wave: `rom:${P.waveName(d)}`, coarse: Math.trunc(pitch / 10), fine: (pitch % 10) * 10 || 0, level: 1 }],
    amp: { level: d[12] / 31, env: { attack: time(d[3]), decay: time(d[4]), sustain: d[7] / 60, release: time(d[5]) } },
    extra: extra('voice', d),
  };
}
export function voiceFromCommon(c, base) {
  const r = emptyReport(), choices = [], whole = own('voice', c, r);
  if (whole) return { data: whole, report: r, choices };
  const d = Uint8Array.from(base), a = c.amp || {}, on = (c.osc || []).filter((o) => o && o.on !== false), o = [...on].sort((x, y) => (y.level ?? 1) - (x.level ?? 1))[0] ?? {};
  if (on.length > 1) r.dropped.push(`${on.length - 1} oscillator(s): a voice has one wave`);
  const id = String(o.wave || ''), name = id.startsWith('rom:') ? id.slice(4) : c.name || '', w = waveFor(name);
  if (w >= 0) { P.setWave(d, w); (norm(P.WAVES[w]) === norm(name) ? r.mapped : r.approximated).push(`Wave ${name} → ${P.WAVES[w]}`); }
  else P.setWave(d, Number(placeFeatureReported(r, choices, 'Wave', 'osc-wave', id || 'saw', FEATS, FEATS[Math.max(0, nearestName(name, P.WAVES))].id, { apply: (x, v) => P.setWave(x, Number(v ?? 0)) }) ?? 0));
  const coarse = typeof o.coarse === 'number' ? o.coarse : 0, p = clamp(10 * coarse + (o.fine ?? 0) / 10, P.PITCH_LOW, P.PITCH_HIGH);
  d[0] = Math.floor((p + 360) / 120); d[1] = (p + 360) % 120;
  if (a.env) { d[3] = rate(a.env.attack); d[4] = rate(a.env.decay); d[7] = clamp((a.env.sustain ?? 0) * 60, 1, 60); d[5] = rate(a.env.release); r.approximated.push('Envelope'); }
  if (a.level !== undefined) { d[12] = clamp(a.level * 31, 0, 31); r.mapped.push('Level'); }
  if (c.filter && ((c.filter.cutoff ?? 1) < 1 || c.filter.envDepth)) r.dropped.push('Filter (there is none)');
  const ph = c.pitch || {}, f = c.filter || {};
  if (ph.lfo1 || ph.lfo2 || f.lfo1 || f.lfo2 || a.lfo1 || a.lfo2) r.dropped.push('LFO (there is none)');
  if (ph.envDepth) r.dropped.push('Pitch envelope (see Bend)');
  if (a.pan) r.dropped.push('Pan (there is none)');
  if (c.voice?.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (on.some((x) => x.sync)) r.dropped.push('Oscillator sync');
  if (on.some((x) => x.pulseWidth !== undefined || x.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (Object.values(c.effects || {}).some((e) => e && e.on !== false && (e.level ?? 1) > 0)) r.dropped.push('Effects (there are none)');
  return { data: d, report: tidy(r), choices };
}

export const programToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'rhythm', name: 'PTX8 memory',
  notes: P.each(8, (p) => { const v = P.padPitch(d, p); return { note: d[0x48 + p], label: `Pad${p + 1}`, name: P.WAVES[P.FACTORY[d[p] & 63]], coarse: Math.trunc(v / 10), fine: (v % 10) * 10 || 0 }; }),
  extra: extra('program', d),
});
/** Another kit: its first drums on the eight pads. The voices are found by their number in the unit's factory order. */
export function programFromCommon(c, base) {
  const r = emptyReport(), whole = own('program', c, r);
  if (whole) return { data: whole, report: r };
  const d = Uint8Array.from(base), list = (c?.notes ?? []).filter((x) => typeof x?.note === 'number' && waveFor(String(x.name || x.sound || x.label || '')) >= 0);
  if ((c?.notes?.length ?? 0) > Math.min(8, list.length)) r.dropped.push(`${c.notes.length - Math.min(8, list.length)} sound(s): a memory has eight pads, of bass drums, snares, rims and toms`);
  list.slice(0, 8).forEach((x, p) => {
    d[p] = P.FACTORY.indexOf(waveFor(String(x.name || x.sound || x.label))); d[0x48 + p] = x.note & 127;
    P.setPadPitch(d, p, clamp(10 * (typeof x.coarse === 'number' ? x.coarse : 0) + (x.fine ?? 0) / 10, -300, 200));
    r.approximated.push(`${x.name || x.sound || x.label} → Pad${p + 1}, voice ${d[p] + 1}`);
  });
  return { data: d, report: r };
}
/** Chains and whole memories: only the PTX8 itself takes them. */
export const keepToCommon = (kind, name) => (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: extra(kind, d) });
export const keepFromCommon = (kind) => (c, base) => {
  const r = emptyReport(), whole = own(kind, c, r);
  if (whole) return { data: whole, report: r };
  r.dropped.push(`${kind} of another model (they do not translate)`);
  return { data: Uint8Array.from(base), report: r };
};

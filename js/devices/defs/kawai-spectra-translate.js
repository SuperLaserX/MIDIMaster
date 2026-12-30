// Kawai Spectra KC10 singles and multis <-> the shared model of the Head Library (core/mainlib/common.js). A single: a wave of two sounds with an envelope each,
// no filter. A multi: up to four singles of the unit by their numbers. The own bytes travel along and come back whole.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';

/** K: the lists and messages of kawai-spectra-data.js; family: whose own bytes come back whole; name: the unit. */
export function spectraTranslate(K, { family, name: unit }) {
  const FAMILY = family, P = K.singleParams(), num = (v) => typeof v === 'number' && Number.isFinite(v), STAGES = ['attack', 'decay', 'sustain', 'release'];
  const SYNTH = { sine: 'DC SIN 1 & 2', saw: 'DC SAW 1', triangle: 'DC TRIANGLE', square: 'DC SQR LEAD' }, NEAR = { pulse: 'square', 'triangle-mod': 'triangle' }, SHAPES = ['triangle', 'saw', 'square', 'sample-hold'];
  const own = (c, key, size, r) => { if (c?.extra?.family !== FAMILY || !c.extra[key]) return null; const d = fromBase64(c.extra[key]); if (d.length !== size) return null; r.mapped.push('every setting'); return { data: Uint8Array.from(d), report: r }; };
  const extra = (key, d) => ({ family: FAMILY, [key]: toBase64(d), match: hashBytes(d) });
  const synthOf = (name) => Object.keys(SYNTH).find((k) => SYNTH[k] === name);
  /** The two sounds of a wave: a plain wave gives the same one twice. */
  const pair = (name) => { const f = synthOf(name); if (f) return [f, f]; const l = name.replace(/^(DC|SE|SP|DR) /, '').split(' & '); return [`rom:${l[0]}`, `rom:${l[1] ?? l[0]}`]; };

  function singleToCommon(d) {
    const { get } = paramIO(P), waves = pair(K.waveOf(d)), env = (n) => Object.fromEntries(STAGES.map((s) => [s, get(d, `e${n}.${s}`) / 31])), loud = get(d, 'e2.level') > get(d, 'e1.level') ? 2 : 1;
    return {
      model: COMMON_MODEL, kind: 'patch', name: K.waveOf(d), voice: { mode: get(d, 'solo') ? 'mono' : 'poly' },
      osc: [1, 2].map((n) => ({ wave: waves[n - 1], on: get(d, `e${n}.level`) > 0, coarse: 0, fine: 0, level: get(d, `e${n}.level`) / 31 })),
      pitch: { lfo1: get(d, 'vibDepth') / 31 }, lfo: [{ wave: SHAPES[get(d, 'vibShape')], rate: get(d, 'vibSpeed') / 31, fade: get(d, 'bendTime') / 31 }],
      amp: { level: get(d, 'volume') / 63, env: env(loud) }, effects: !K.xs1 && get(d, 'chorus') ? { chorus: { type: 'Chorus' } } : {}, extra: extra('single', d),
    };
  }
  const exact = (name) => K.WAVES.findIndex((w) => w === name || w.replace(/^(DC|SE|SP|DR) /, '') === name);
  function waveFor(oscs, r) {
    const ids = oscs.map((o) => String(o.wave || 'saw')), names = ids.map((w) => /^(rom|sample):(.*)$/.exec(w)?.[2]).filter(Boolean);
    if (names.length) {
      const same = names.length < 2 || names[0] === names[1], both = same ? names[0] : `${names[0]} & ${names[1]}`, hit = exact(both), near = hit >= 0 ? hit : nearestName(both, K.WAVES), at = near >= 0 ? near : K.WAVES.indexOf(SYNTH.saw);
      if (hit >= 0) r.mapped.push('Wave'); else r.approximated.push(`Wave ${both} -> ${K.WAVES[at]}`); return at;
    }
    const w = ids[0], n = SYNTH[w] ?? SYNTH[NEAR[w] ?? 'saw']; r[SYNTH[w] ? 'mapped' : 'approximated'].push(SYNTH[w] ? 'Wave' : `Wave ${w} -> ${n}`); if (new Set(ids).size > 1) r.approximated.push('Oscillators: one wave for both'); return K.WAVES.indexOf(n);
  }
  function singleFromCommon(c) {
    const r = emptyReport(), whole = own(c, 'single', K.SIZES.single, r); if (whole) return whole;
    const d = K.initSingle(), { set } = paramIO(P, r), put = (k, v, m = 31) => set(d, k, clamp(v * m, 0, m)); let l = (c?.osc || []).filter((o) => o && o.on !== false); if (!l.length) l = [{ wave: 'saw' }];
    if (l.length > 2) r.dropped.push(`${l.length - 2} oscillator(s): a wave has two sounds`); l = l.slice(0, 2);
    set(d, 'wave', waveFor(l, r)); const a = c?.amp || {};
    for (const n of [1, 2]) { const o = l[n - 1]; put(`e${n}.level`, o ? o.level ?? 1 : 0); if (a.env) for (const s of STAGES) if (num(a.env[s])) put(`e${n}.${s}`, a.env[s]); }
    r.mapped.push('Levels'); if (a.env) r.mapped.push('Envelope'); if (num(a.level)) { put('volume', a.level, 63); r.mapped.push('Volume'); }
    if (l.some((o) => o.coarse || o.fine)) r.dropped.push('Tuning of the oscillators');
    const vib = c?.pitch?.lfo1, lfo = c?.lfo?.[0]; if (num(vib) && vib) { put('vibDepth', Math.abs(vib)); if (num(lfo?.rate)) put('vibSpeed', lfo.rate); set(d, 'vibShape', Math.max(0, SHAPES.indexOf(lfo?.wave))); r.approximated.push('Vibrato'); }
    if (c?.filter && (c.filter.cutoff ?? 1) < 1) r.dropped.push(`Filter (the ${unit} has none)`); if (c?.voice?.mode) set(d, 'solo', c.voice.mode === 'poly' ? 0 : 1); if (c?.voice?.portamento?.on) r.dropped.push('Portamento');
    for (const e of Object.values(c?.effects || {})) if (e?.type && (e.level ?? 1) > 0) { if (!K.xs1 && /chorus|flanger|ensemble/i.test(`${effectKind(e.type) ?? ''} ${e.type}`)) { set(d, 'chorus', 1); r.approximated.push(`${e.type} -> Chorus`); } else r.dropped.push(K.xs1 ? `${e.type}: the XS-1 has no effects` : `${e.type}: the KC10 has a chorus only`); }
    return { data: d, report: tidy(r) };
  }

  function multiToCommon(d) {
    const all = [0, 1, 2, 3].map((s) => d.subarray(s * 10, s * 10 + 10)).filter((x) => x[0] & 3), parts = all.map((x) => ({ on: true, bank: x[1] < 64 ? 0 : 1, program: x[1] & 63, name: K.partName(Math.min(95, x[1])), channel: (x[2] & 15) + 1, level: x[4] / 31, transpose: x[5] - 12, fine: (x[3] - 10) * 10, low: x[7], high: x[6] }));
    return { model: COMMON_MODEL, kind: 'performance', name: K.multiName(d), keyMode: parts.length > 1 ? 'layer' : 'single', parts, extra: extra('multi', d) };
  }
  function multiFromCommon(c) {
    const r = emptyReport(), whole = own(c, 'multi', K.SIZES.multi, r); if (whole) return whole;
    const d = K.initMulti(), on = K.xs1 ? 1 : 3, all = (c?.parts || []).filter((p) => p && p.on !== false && !p.drum), used = all.slice(0, 4); let found = 0; d[0] = used.length ? 0 : on;
    if (all.length > 4) r.dropped.push(`${all.length - 4} part(s): a multi has four sections`); if (!used.length) r.dropped.push('The parts: none given');
    used.forEach((p, s) => {
      const at = s * 10, n = p.name ? nearestName(p.name, K.PRESETS) : -1; d[at] = on; if (n >= 0) { d[at + 1] = n; found++; }
      if (num(p.channel) && p.channel !== 10) d[at + 2] = clamp(p.channel - 1, 0, 15); if (num(p.level)) d[at + 4] = clamp(p.level * 31, 0, 31); if (num(p.transpose)) d[at + 5] = clamp(p.transpose, -12, 12) + 12; if (num(p.fine)) d[at + 3] = clamp(p.fine / 10, -10, 10) + 10;
      if (num(p.low)) d[at + 7] = clamp(p.low, 36, 96); if (num(p.high)) d[at + 6] = clamp(p.high, 36, 96);
    });
    if (used.length) { r.mapped.push('Sections: level, keys, transpose'); if (found) r.approximated.push(`Singles: ${found} preset(s) with the nearest name`); if (found < used.length) r.dropped.push(`Singles of ${used.length - found} section(s): no name to go by`); }
    return { data: d, report: tidy(r) };
  }
  return { singleToCommon, singleFromCommon, multiToCommon, multiFromCommon };
}

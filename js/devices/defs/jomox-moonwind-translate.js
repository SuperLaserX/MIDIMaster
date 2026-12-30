// MoonWind presets <-> the shared model (core/mainlib/common.js): two filters, two LFOs and one effect. How the knobs scale in
// hertz and seconds is not known: they are carried by position. The same model gets every byte back, the other one every
// setting that it has.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp, effectKind } from './translate-helpers.js';
import { EFFECTS } from './jomox-moonwind-params.js';
import * as F from './jomox-moonwind-format.js';

const FAMILY = 'jomox-moonwind', num = (v) => typeof v === 'number' && Number.isFinite(v);
const TYPE = ['lpf', 'hpf', 'bpf', 'notch'];
/** The first MoonWind's waves; the Mk II only draws its 64. */
const LFO_WAVE = ['saw-down', 'saw', 'triangle', 'sine', 'square', 'square', 'square', 'square', 'square'];
const LFO_FROM = { 'saw-down': 0, saw: 1, 'saw-up': 1, triangle: 2, sine: 3, square: 4, pulse: 4 };
const FX_KIND = { 0: ['modulation', 'reverb'], 1: ['modulation', 'reverb'], 2: ['modulation', 'reverb'], 3: ['pitch'], 4: ['pitch', 'delay'], 5: [], 6: ['reverb'], 7: ['reverb'], 8: ['delay'], 9: ['delay', 'modulation'], 10: ['special'], 11: ['special'], 12: ['distortion'], 13: ['special'], 14: ['special'], 15: ['special'] };
const clean = (s) => [...String(s ?? '')].map((c) => (c >= ' ' && c <= '~' ? c : ' ')).join('').slice(0, F.NAME);

export function translators(m, params) {
  const mk2 = m.key === 'mk2', top = mk2 ? 127 : 254;
  function toCommon(d) {
    const { get } = paramIO(params), g = (k) => get(d, k), fx = g('fx'), t = EFFECTS[fx], by = (name) => { const i = t.indexOf(name); return i > 0 ? g(`p${i}`) / top : undefined; };
    const effects = {}, put = (kind, o) => { effects[kind] = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)); };
    const [first, second] = t[0].split(/ ?\+ ?/);
    for (const kind of FX_KIND[fx]) {
      if (kind === 'modulation') put(kind, { type: fx === 9 ? second : first, rate: by('Rate'), level: by('CMix') ?? by('FMix') ?? by('TMix') ?? 1 });
      if (kind === 'reverb') put(kind, fx > 5 ? { type: t[0], time: by('Time'), level: 1 } : { type: 'Reverb', level: by('Revb') });
      if (kind === 'delay') put(kind, { type: fx === 9 ? first : t[0], time: by('Time') ?? by('TimL') ?? by('Dely'), feedback: g('fb') / top, level: by('DMix') ?? 1 });
      if (kind === 'pitch' || kind === 'special' || kind === 'distortion') put(kind, { type: t[0], level: 1 });
    }
    const lfo = (k) => ({ wave: mk2 ? 'triangle' : LFO_WAVE[g(`wave.${k}`)], rate: Math.min(1, g(`rate.${k}`) / 127) });
    return {
      model: COMMON_MODEL, kind: 'effect', name: F.readName(d).trim(), effects,
      filter: { type: TYPE[g('shape.l')], slope: 12, cutoff: g('cut.l') / 511, resonance: g('res.l') / 511, envDepth: g('env.l') / 127, lfo1: g('int.l') / 127 }, lfo: [lfo('l'), lfo('r')],
      extra: { family: FAMILY, model: m.id, inUse: t[0], preset: toBase64(d), values: Object.fromEntries(params.map((p) => [p.key, p.get(d)])), match: hashBytes(d.slice(0, 2 * F.WORDS)) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra?.family === FAMILY ? c.extra : null, own = x?.model === m.id && x.preset ? fromBase64(x.preset) : null;
    if (own?.length === F.SINGLE) { if (c.name && clean(c.name) !== F.readName(own).trim()) F.writeName(own, clean(c.name)); r.mapped.push('the whole preset (the same instrument)'); return { data: own, report: r, choices: [] }; }
    const d = x?.values ? F.initSingle(m) : Uint8Array.from(base?.length === F.SINGLE ? base : F.initSingle(m)), { set, param } = paramIO(params, r);
    if (c?.name) F.writeName(d, clean(c.name));
    if (x?.values) { // the other MoonWind
      for (const [k, v] of Object.entries(x.values)) {
        const p = param(k);
        if (!p || !num(v)) { if (v) r.dropped.push(`${{ gain: 'gain', vcam: 'VCA', slide: 'slide', nvol: 'noise volume' }[k] ?? (k.startsWith('cv') ? 'CV inputs' : 'the FIL and VCA envelopes')} (the ${m.name} has none)`); continue; }
        if (k.startsWith('wave')) { if (mk2) { set(d, k, v); r.approximated.push('LFO wave: the same number'); } else { set(d, k, Math.min(8, v)); r.approximated.push('LFO wave: the same number'); } continue; }
        set(d, k, /^(p\d|fb)$/.test(k) ? (mk2 ? v / 2 : Math.min(254, v * 2)) : k === 'input' ? (v > 2 && !mk2 ? 0 : v) : v, 'the settings both have');
      }
      return { data: d, report: tidy(r), choices: [] };
    }
    const f = c?.filter;
    if (f) {
      for (const s of ['l', 'r']) {
        if (num(f.cutoff)) set(d, `cut.${s}`, f.cutoff * 511, 'cutoff'); if (num(f.resonance)) set(d, `res.${s}`, f.resonance * 511, 'resonance');
        if (num(f.envDepth)) set(d, `env.${s}`, clamp(f.envDepth * 127, -127, 127)); if (num(f.lfo1)) set(d, `int.${s}`, Math.abs(f.lfo1) * 127);
        if (f.type) set(d, `shape.${s}`, Math.max(0, TYPE.indexOf(f.type)));
      }
      if (f.type) r[TYPE.includes(f.type) ? 'mapped' : 'approximated'].push(TYPE.includes(f.type) ? 'filter type' : `${f.type} filter → low-pass`);
      if (f.envDepth) r.approximated.push(mk2 ? 'Filter envelope: its depth; set the FIL Envelope' : 'Filter envelope: its depth; here the input moves it');
    }
    (c?.lfo ?? []).slice(0, 2).forEach((l, i) => {
      const s = i ? 'r' : 'l'; if (!l) return;
      if (num(l.rate)) set(d, `rate.${s}`, l.rate * 127, 'LFO rate');
      if (l.wave && !mk2) { set(d, `wave.${s}`, LFO_FROM[l.wave] ?? 2); r[l.wave in LFO_FROM ? 'mapped' : 'approximated'].push(l.wave in LFO_FROM ? 'LFO wave' : `LFO wave: ${l.wave} → triangle`); } else if (l.wave) r.dropped.push('LFO wave: choose one of the 64 on the unit');
    });
    const e = c?.effects ?? {}, on = (q) => q && (q.level ?? 1) > 0, mod = e.modulation ?? e.chorus, kind = on(mod) ? effectKind(mod.type) : null;
    const used = new Set(), fx = (n, set2, ...from) => { set(d, 'fx', n); for (const [k, v] of Object.entries(set2)) if (num(v)) set(d, k, clamp(v * top, 0, top)); from.forEach((k) => used.add(k)); r.approximated.push(`${from.join(' and ')} → ${EFFECTS[n][0]}`); };
    const own2 = EFFECTS.findIndex(([n]) => Object.values(e).some((q) => on(q) && q.type === n));
    if (own2 >= 0) fx(own2, {}, Object.keys(e).find((k) => e[k]?.type === EFFECTS[own2][0]));
    else if (kind && !on(e.delay)) fx(kind === 'flanger' ? 1 : kind === 'tremolo' ? 2 : 0, { p1: on(e.reverb) ? e.reverb.level ?? 0.5 : 0, p2: mod.rate, p3: mod.level ?? 0.5 }, e.modulation ? 'modulation' : 'chorus', ...(on(e.reverb) ? ['reverb'] : []));
    else if (on(e.delay)) fx(9, { p1: e.delay.time, p2: e.delay.level ?? 0.5, p3: kind ? mod.level ?? 0.5 : 0, fb: e.delay.feedback }, 'delay', ...(kind ? [e.modulation ? 'modulation' : 'chorus'] : []));
    else if (on(e.reverb)) fx(6, { p1: e.reverb.time ?? e.reverb.level }, 'reverb');
    else if (on(e.pitch)) fx(3, {}, 'pitch');
    for (const k of Object.keys(e)) if (on(e[k]) && !used.has(k)) r.dropped.push(`effect: ${k}`);
    if (c?.osc?.length) r.dropped.push('the oscillators (this is a filter for other sounds)');
    return { data: d, report: tidy(r), choices: [] };
  }
  const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: mk2 ? 'Sequence' : F.readName(d, F.SOUND_AT).trim(), extra: { family: `${FAMILY}-sequence`, model: m.id, sequence: toBase64(d), match: hashBytes(d) } });
  function seqFromCommon(c, base) {
    const r = emptyReport(), x = c?.extra?.family === `${FAMILY}-sequence` && c.extra.sequence ? c.extra : null, d = x && fromBase64(x.sequence);
    if (d?.length !== F.SEQ) { r.dropped.push('A sequence of another model'); return { data: Uint8Array.from(base?.length === F.SEQ ? base : F.initSeq(m)), report: r }; }
    if (x.model === m.id) { r.mapped.push('all of it'); return { data: d, report: r }; }
    d.set(F.initSingle(m), F.SOUND_AT); if (!mk2) F.setWord(d, F.AT.clock, F.word(d, F.AT.clock) & 255);
    r.mapped.push('steps, tempo and length'); r.dropped.push('its sound'); return { data: d, report: r };
  }
  return { toCommon, fromCommon, seqToCommon, seqFromCommon };
}

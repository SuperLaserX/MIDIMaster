// Programs of the minilogue family <-> the shared model (core/mainlib/common.js). `extra` keeps the unit's own bytes, so
// another unit of the same model takes the program back exactly, sequence and motion included.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam } from '../../core/model/memmap.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { pitchCents, egPercent, nearest, range } from './korg-logue-params.js';

const WAVE = ['square', 'triangle', 'saw'], FOOT = [-12, 0, 12, 24], MODES = ['poly', 'poly', 'unison', 'mono', 'poly', 'poly', 'poly', 'poly'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

export function logueTranslate(T, P) {
  function toCommon(d) {
    const g = (k) => readParam(d, P.BY_KEY.get(k)), u = (k) => g(k) / 1023, eg = (p) => ({ attack: u(`${p}A`), decay: u(`${p}D`), sustain: u(`${p}S`), release: u(`${p}R`) });
    const target = g('lfotarget'), lfo = u('lfoint'), mode = g('mode');
    const osc = (n) => ({ wave: WAVE[g(`v${n}wave`)] ?? 'saw', coarse: FOOT[g(`v${n}oct`)], fine: pitchCents(g(`v${n}pitch`)), control1: u(`v${n}shape`), level: u(`v${n}level`), ...(n === 2 && g('sync') ? { sync: true } : {}) });
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.nameAt(d),
      voice: { mode: MODES[mode], ...(mode === 2 ? { unisonDetune: Math.round((50 * g('depth')) / 1023) } : {}), portamento: { on: g('porta') > 0, time: Math.max(0, g('porta') - 1) / 127 }, bendUp: g('bendup'), bendDown: -g('benddown'), octave: g('octave') - 2 },
      osc: [osc(1), osc(2)], mix: { crossMod: u('xmod'), ring: !!g('ring'), noise: u('noise') },
      pitch: { lfo1: target === 2 ? lfo : 0, envDepth: clamp(g('v2eg') - 512, -511, 511) / 511, target: 'osc2' },
      filter: { type: 'lpf', slope: g('slope') ? 24 : 12, cutoff: u('cutoff'), resonance: u('resonance'), envDepth: egPercent(g('egint')) / 100, keyTrack: g('keytrack') / 2, velocity: g('veltrack') / 2, lfo1: target === 0 ? lfo : 0, env: eg('eg') },
      amp: { level: 1, env: eg('amp') }, lfo: [{ wave: WAVE[g('lfowave')] ?? 'triangle', rate: u('lforate') }],
      ...(g('routing') ? { effects: { delay: { type: 'delay', time: u('time'), feedback: u('feedback'), level: 0.5 } } } : {}),
      extra: { family: T.id, model: T.id, program: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(); void base;
    if (c?.extra?.family === T.id && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === T.size.program) { r.mapped.push('the whole program'); return { data: b, report: r }; } }
    const d = P.initProgram(c?.name || 'Init'), put = (k, v, what) => { if (Number.isFinite(v)) { P.put(d, k, Math.round(v)); if (what) r.mapped.push(what); } }, full = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(x * 1023, 0, 1023), what); };
    const list = (c?.osc || []).filter(Boolean), v = c?.voice || {}, f = c?.filter, noises = list.filter((o) => /noise/.test(o.wave)), tones = list.filter((o) => !noises.includes(o));
    if (list.length) {
      const bal = c.mix?.balance;
      range(2).forEach((i) => {
        const o = tones[i], n = i + 1; if (!o) { put(`v${n}level`, 0); return; }
        const wave = String(o.wave || 'saw'), base1 = { supersaw: 'saw', pulse: 'square', sine: 'triangle', 'triangle-mod': 'triangle' }[wave] ?? wave, w = WAVE.indexOf(base1);
        put(`v${n}wave`, w < 0 ? 2 : w, `VCO${n} Wave`); if (base1 !== wave || w < 0) r.approximated.push(`VCO${n} Wave ${wave.replace(/^rom:/, '')} as ${WAVE[w < 0 ? 2 : w]}`);
        // the octave switch takes the octaves, the PITCH knob up to an octave of the rest
        const total = (typeof o.coarse === 'number' ? o.coarse * 100 : 0) + (Number.isFinite(o.fine) ? o.fine : 0), oct = clamp(total / 1200, -1, 2), rest = total - 1200 * oct;
        put(`v${n}oct`, oct + 1); put(`v${n}pitch`, nearest(pitchCents, rest), `VCO${n} Pitch`); if (Math.abs(rest) > 1200) r.approximated.push(`VCO${n} Pitch (out of range)`);
        if (Number.isFinite(o.pulseWidth) && base1 === 'square') full(`v${n}shape`, Math.min(1, Math.abs(o.pulseWidth - 0.5) * 2)); else full(`v${n}shape`, o.control1, `VCO${n} Shape`);
        full(`v${n}level`, o.level ?? (Number.isFinite(bal) ? Math.min(1, i ? 1 + bal : 1 - bal) : 1), `VCO${n} Level`);
      });
      if (tones.length > 2) r.dropped.push(`oscillators 3-${tones.length}`);
      put('sync', +tones.slice(0, 2).some((o) => o.sync), 'Sync'); put('ring', +!!c.mix?.ring, 'Ring');
      full('xmod', c.mix?.crossMod, 'Cross Mod Depth'); full('noise', c.mix?.noise ?? noises[0]?.level ?? (noises.length ? 1 : undefined), 'Noise Level');
    }
    if (v.mode) { put('mode', v.mode === 'unison' ? 2 : v.mode === 'poly' ? 0 : 3, 'Voice Mode'); put('depth', v.mode === 'unison' ? clamp(((v.unisonDetune ?? 10) * 1023) / 50, 0, 1023) : 0); if (v.mode === 'legato') r.approximated.push('Voice Mode legato as MONO'); }
    if (v.portamento) put('porta', v.portamento.on === false ? 0 : 1 + clamp((v.portamento.time ?? 0) * 127, 0, 127), 'Portamento');
    if (Number.isFinite(v.bendUp)) put('bendup', clamp(Math.abs(v.bendUp), 1, 12), 'Bend Range'); if (Number.isFinite(v.bendDown)) put('benddown', clamp(Math.abs(v.bendDown), 1, 12));
    if (Number.isFinite(v.octave)) put('octave', clamp(v.octave, -2, 2) + 2, 'Octave');
    const env = (p, e, what) => { if (e) { full(`${p}A`, e.attack ?? 0); full(`${p}D`, e.decay ?? 0); full(`${p}S`, e.sustain ?? 1); full(`${p}R`, e.release ?? 0, what); } };
    if (f) {
      if (f.type === 'off') { full('cutoff', 1); full('resonance', 0); } else if (f.type === 'hpf') { full('cutoff', 1); full('resonance', 0); r.dropped.push('the high pass filter (this unit has a low pass only)'); } else {
        full('cutoff', f.cutoff, 'Cutoff'); full('resonance', f.resonance, 'Resonance'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as a low pass`);
      }
      if (f.slope) put('slope', f.slope > 12 ? 1 : 0, 'Filter Type');
      if (Number.isFinite(f.envDepth)) put('egint', nearest(egPercent, f.envDepth * 100), 'Filter EG Int');
      if (Number.isFinite(f.keyTrack)) put('keytrack', clamp(f.keyTrack * 2, 0, 2), 'Keyboard Track'); if (Number.isFinite(f.velocity)) put('veltrack', clamp(f.velocity * 2, 0, 2), 'Velocity Track');
      env('eg', f.env, 'EG');
    }
    if (c?.filter2?.type && c.filter2.type !== 'off') r.dropped.push('filter 2');
    env('amp', c?.amp?.env, 'Amp EG');
    if (Number.isFinite(c?.pitch?.envDepth)) { put('v2eg', clamp(512 + c.pitch.envDepth * 511, 0, 1023), 'VCO2 Pitch EG Int'); if (Math.abs(c.pitch.envDepth) > 0.01 && c.pitch.target !== 'osc2') r.approximated.push('the pitch envelope moves VCO2 only'); }
    const l = c?.lfo?.[0];
    if (l) { let w = WAVE.indexOf(l.wave); if (w < 0) { w = l.wave === 'saw-down' ? 2 : 1; if (l.wave) r.approximated.push(`LFO Wave ${l.wave} as ${WAVE[w]}`); } put('lfowave', w, 'LFO Wave'); full('lforate', l.rate, 'LFO Rate'); }
    const to = [[2, c?.pitch?.lfo1, 'pitch'], [0, f?.lfo1, 'cutoff']].filter(([, x]) => Number.isFinite(x) && Math.abs(x) > 0.004).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    if (to.length) { put('lfotarget', to[0][0], 'LFO Target'); full('lfoint', Math.abs(to[0][1]), 'LFO Int'); if (to[1]) r.dropped.push(`LFO to ${to[1][2]} (one target)`); }
    if (c?.lfo?.[1] && (c.pitch?.lfo2 || f?.lfo2 || c.amp?.lfo2)) r.dropped.push('LFO 2');
    const e = c?.effects || {}, delay = e.delay;
    if (delay) { put('routing', 1); put('hpf', 0); full('time', delay.time ?? 0.5); full('feedback', delay.feedback ?? delay.level ?? 0.3, 'Delay'); }
    for (const k of Object.keys(e)) if (k !== 'delay' && e[k]) r.dropped.push(`effect ${e[k].type || k}`);
    if (c?.layers?.length) r.dropped.push('the other layers (one sound a program)');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

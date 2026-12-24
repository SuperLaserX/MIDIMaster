// The knobs of the TB-03 in the shared sound model (core/mainlib/common.js). docs/devices/roland-tb03.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'roland-tb03', num = Number.isFinite;

export function tb03Translator(t) {
  const { get } = paramIO(t.params);
  const toCommon = (d) => {
    const u = (k) => get(d, k) / 127;
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', osc: [{ wave: 'saw', coarse: 0, fine: 0, level: 1 }], voice: { mode: 'mono' },
      filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), envDepth: u('envMod'), env: { attack: 0, decay: u('decay'), sustain: 0, release: 0 } }, amp: { level: 1 },
      effects: { drive: { type: 'Overdrive', level: get(d, 'overdrive') / 100 }, delay: { type: 'Delay', level: get(d, 'delayFb') ? 0.5 : 0, time: u('delayTime'), feedback: u('delayFb') } },
      extra: { family: FAMILY, model: FAMILY, patch: toBase64(d), match: hashBytes(d) },
    };
  };
  const fromCommon = (c, base) => {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === t.size) { r.mapped.push('every knob'); return { data: mine, report: r }; }
    const d = base?.length === t.size ? Uint8Array.from(base) : t.init(), { set } = paramIO(t.params, r);
    const u = (k, v, what, max = 127) => { if (num(v)) set(d, k, clamp(max * v, 0, max), what); }, f = c?.filter, env = f?.env ?? c?.amp?.env;
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance');
      if (num(f.envDepth)) { u('envMod', Math.abs(f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.approximated.push('a negative filter envelope as a positive one'); }
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    }
    if (env) { u('decay', env.decay, 'envelope decay'); if (env.attack > 0.02) r.dropped.push('envelope attack'); if (env.sustain > 0.02) r.dropped.push('envelope sustain'); }
    const tones = (c?.osc ?? []).filter((o) => o?.wave && o.level !== 0);
    if (tones.length > 1) r.dropped.push('more than one oscillator'); if (tones[0]) r.approximated.push(`waveform ${tones[0].wave}: set the waveform switch of the unit`);
    if (c?.lfo?.length && [c.pitch, f, c.amp].some((x) => x?.lfo1)) r.dropped.push('LFO');
    for (const [k, x] of Object.entries(c?.effects ?? {})) {
      if (!x?.level) continue;
      if (k === 'delay' || /delay|echo/i.test(x.type ?? '')) { u('delayTime', x.time, 'delay'); u('delayFb', x.feedback ?? x.level, 'delay'); }
      else if (/drive|dist|fuzz/i.test(`${k} ${x.type ?? ''}`)) u('overdrive', x.level, 'overdrive', 100); else r.dropped.push(x.type ? `${k}: ${x.type}` : k);
    }
    return { data: d, report: tidy(r) };
  };
  return { toCommon, fromCommon };
}

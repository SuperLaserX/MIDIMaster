// monologue programs <-> the shared model (core/mainlib/common.js). One envelope serves the volume and one target; EG Type
// says what of it the volume gets. `extra` keeps the unit's own bytes, so another monologue takes the program back exactly.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam } from '../../core/model/memmap.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { pitchCents, nearest } from './korg-logue-params.js';

const WAVES = [['square', 'triangle', 'saw'], ['noise', 'triangle', 'saw']], LFO = WAVES[0], FOOT = [-12, 0, 12, 24], GATE = 0, AGD = 1, AD = 2, CUTOFF = 0, PITCH2 = 1, PITCH = 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), signed = (v) => Math.max(-511, v - 512) / 511;

export function monologueTranslate(T, P) {
  function toCommon(d) {
    const g = (k) => readParam(d, P.BY_KEY.get(k)), u = (k) => g(k) / 1023, type = g('egtype'), eg = signed(g('egint')), target = g('egtarget'), lfo = signed(g('lfoint')), to = g('lfotarget'), attack = u('egA'), decay = u('egD');
    const osc = (n) => ({ wave: WAVES[n - 1][g(`v${n}wave`)] ?? 'saw', coarse: FOOT[g(`v${n}oct`)], fine: pitchCents(g(`v${n}pitch`)), control1: u(`v${n}shape`), level: u(`v${n}level`), ...(n === 2 && g('sync') === 2 ? { sync: true } : {}) });
    const sweep = { attack, decay, sustain: 0, release: decay };
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.nameAt(d),
      voice: { mode: 'mono', portamento: { on: g('porta') > 0, time: Math.max(0, g('porta') - 1) / 127 }, bendUp: g('bendup'), bendDown: -g('benddown'), octave: g('octave') - 2 },
      osc: [osc(1), osc(2)], mix: { ring: g('sync') === 0 },
      pitch: { lfo1: to === 2 ? lfo : 0, envDepth: target === CUTOFF ? 0 : eg, ...(target === CUTOFF ? {} : { env: { attack, decay } }), target: target === PITCH2 ? 'osc2' : 'osc1+2' },
      filter: { type: 'lpf', slope: 12, cutoff: u('cutoff'), resonance: u('resonance'), envDepth: target === CUTOFF ? eg : 0, keyTrack: g('keytrack') / 2, velocity: g('veltrack') / 2, lfo1: to === 0 ? lfo : 0, env: type === AGD ? { attack, decay: 0, sustain: 1, release: decay } : sweep },
      amp: { level: 1, env: type === GATE ? { attack: 0, decay: 0, sustain: 1, release: 0 } : type === AGD ? { attack, decay: 0, sustain: 1, release: decay } : sweep },
      lfo: [{ wave: LFO[g('lfowave')] ?? 'triangle', rate: u('lforate') }], ...(g('drive') ? { effects: { drive: { type: 'drive', level: u('drive') } } } : {}),
      extra: { family: T.id, model: T.id, program: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(); void base;
    if (c?.extra?.family === T.id && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === T.size.program) { r.mapped.push('the whole program'); return { data: b, report: r }; } }
    const d = P.initProgram(c?.name || 'Init'), put = (k, v, what) => { if (Number.isFinite(v)) { P.put(d, k, Math.round(v)); if (what) r.mapped.push(what); } }, full = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(x * 1023, 0, 1023), what); }, both = (k, x, what) => put(k, clamp(512 + x * 511, 0, 1023), what);
    const v = c?.voice || {}, f = c?.filter, all = (c?.osc || []).filter(Boolean), noise = all.find((o) => /noise/.test(o.wave)) ?? (c?.mix?.noise > 0.02 ? { wave: 'noise', level: c.mix.noise } : null), tones = all.filter((o) => !/noise/.test(o.wave));
    if (all.length) {
      const bal = c.mix?.balance, second = tones[1] && (tones[1].level ?? 1) > 0.02 ? tones[1] : noise ?? tones[1], use = [tones[0], second];
      use.forEach((o, i) => {
        const n = i + 1, waves = WAVES[i]; if (!o) { put(`v${n}level`, 0); return; }
        const wave = String(o.wave || 'saw'), near = { supersaw: 'saw', pulse: 'square', sine: 'triangle', 'triangle-mod': 'triangle' }[wave] ?? (/noise/.test(wave) ? 'noise' : wave), w = waves.indexOf(near);
        put(`v${n}wave`, w < 0 ? 2 : w, `VCO${n} Wave`); if (near !== wave || w < 0) r.approximated.push(`VCO${n} Wave ${wave.replace(/^rom:/, '')} as ${waves[w < 0 ? 2 : w]}`);
        const total = (typeof o.coarse === 'number' ? o.coarse * 100 : 0) + (Number.isFinite(o.fine) ? o.fine : 0), oct = clamp(total / 1200, -1, 2), rest = total - 1200 * oct;
        put(`v${n}oct`, oct + 1); put(`v${n}pitch`, nearest(pitchCents, rest), `VCO${n} Pitch`); if (Math.abs(rest) > 1200) r.approximated.push(`VCO${n} Pitch (out of range)`);
        if (Number.isFinite(o.pulseWidth) && near === 'square') full(`v${n}shape`, Math.min(1, Math.abs(o.pulseWidth - 0.5) * 2)); else full(`v${n}shape`, o.control1, `VCO${n} Shape`);
        full(`v${n}level`, o.level ?? (Number.isFinite(bal) ? Math.min(1, i ? 1 + bal : 1 - bal) : 1), `VCO${n} Level`);
      });
      if (tones.length > 2) r.dropped.push(`oscillators 3-${tones.length}`); if (noise && noise !== second) r.dropped.push('the noise (VCO2 plays a wave)');
      put('sync', c.mix?.ring ? 0 : tones.slice(0, 2).some((o) => o.sync) ? 2 : 1, 'Sync/Ring'); if (c.mix?.ring && tones.some((o) => o.sync)) r.dropped.push('Sync (the switch is on RING)'); if (c.mix?.crossMod > 0.004) r.dropped.push('Cross Mod');
    }
    if (v.mode && !/mono|legato/.test(v.mode)) r.approximated.push(`Voice Mode ${v.mode} as one voice`);
    if (v.portamento) put('porta', v.portamento.on === false ? 0 : 1 + clamp((v.portamento.time ?? 0) * 127, 0, 127), 'Portamento');
    if (Number.isFinite(v.bendUp)) put('bendup', clamp(Math.abs(v.bendUp), 1, 12), 'Bend Range'); if (Number.isFinite(v.bendDown)) put('benddown', clamp(Math.abs(v.bendDown), 1, 12));
    if (Number.isFinite(v.octave)) put('octave', clamp(v.octave, -2, 2) + 2, 'Octave');
    if (f) {
      if (f.type === 'off' || f.type === 'hpf') { full('cutoff', 1); full('resonance', 0); if (f.type === 'hpf') r.dropped.push('the high pass filter (this unit has a low pass only)'); } else { full('cutoff', f.cutoff, 'Cutoff'); full('resonance', f.resonance, 'Resonance'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as a low pass`); }
      if (f.slope > 12) r.approximated.push(`filter slope ${f.slope} dB as 12 dB`);
      if (Number.isFinite(f.keyTrack)) put('keytrack', clamp(f.keyTrack * 2, 0, 2), 'Cutoff Key Track'); if (Number.isFinite(f.velocity)) put('veltrack', clamp(f.velocity * 2, 0, 2), 'Cutoff Velocity');
    }
    if (c?.filter2?.type && c.filter2.type !== 'off') r.dropped.push('filter 2');
    // one envelope: the volume decides its type; with a plain gate the filter or the pitch sweep has it to itself
    const amp = c?.amp?.env, cut = f?.envDepth ?? 0, bend = c?.pitch?.envDepth ?? 0, byPitch = Math.abs(bend) > 0.004 && Math.abs(cut) <= 0.004, sweep = byPitch ? c.pitch.env ?? f?.env : f?.env;
    const times = (type, e, tail) => { put('egtype', type, 'EG Type'); full('egA', e.attack ?? 0, 'EG Attack'); full('egD', tail ?? 0, 'EG Decay'); };
    if (amp) {
      const held = (amp.sustain ?? 1) >= 0.5, plain = held && (amp.attack ?? 0) < 0.02 && (amp.release ?? 0) < 0.02;
      if (plain) times(GATE, sweep || {}, sweep?.decay ?? 0.5); else { times(held ? AGD : AD, amp, held ? amp.release : amp.decay); if (sweep && (Math.abs(cut) > 0.004 || byPitch) && ['attack', 'decay'].some((k) => Math.abs((sweep[k] ?? 0) - (amp[k] ?? 0)) > 0.05)) r.approximated.push('the filter envelope (one envelope for all)'); }
      if (held ? amp.sustain < 0.95 : amp.sustain > 0.05) r.approximated.push('Amp Sustain (this envelope has none)');
    } else if (sweep) times(GATE, sweep, sweep.decay);
    if (byPitch) { put('egtarget', c.pitch.target === 'osc2' ? PITCH2 : PITCH, 'EG Target'); both('egint', bend, 'EG Int'); } else { put('egtarget', CUTOFF, 'EG Target'); both('egint', cut, 'EG Int'); if (Math.abs(bend) > 0.004) r.dropped.push('the pitch envelope (one target)'); }
    const l = c?.lfo?.[0];
    if (l) { let w = LFO.indexOf(l.wave); if (w < 0) { w = l.wave === 'saw-down' ? 2 : 1; if (l.wave) r.approximated.push(`LFO Wave ${l.wave} as ${LFO[w]}`); } put('lfowave', w, 'LFO Wave'); full('lforate', l.rate, 'LFO Rate'); }
    const to = [[2, c?.pitch?.lfo1, 'pitch'], [0, f?.lfo1, 'cutoff']].filter(([, x]) => Number.isFinite(x) && Math.abs(x) > 0.004).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    if (to.length) { put('lfotarget', to[0][0], 'LFO Target'); both('lfoint', to[0][1], 'LFO Int'); if (to[1]) r.dropped.push(`LFO to ${to[1][2]} (one target)`); }
    if (c?.lfo?.[1] && (c.pitch?.lfo2 || f?.lfo2 || c.amp?.lfo2)) r.dropped.push('LFO 2');
    const e = c?.effects || {}; for (const k of Object.keys(e)) if (e[k]) { if (/drive|dist/.test(`${k} ${e[k].type}`)) full('drive', e[k].level ?? 0.5, 'Drive'); else r.dropped.push(`effect ${e[k].type || k}`); }
    if (c?.layers?.length) r.dropped.push('the other layers (one sound a program)');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

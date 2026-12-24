// Korg Trinity Solo and MOSS programs <-> the shared synth model (core/mainlib/common.js). Read: the oscillators with their
// levels to filter 1, the sub oscillator, noise, filter 1, the amp and its EG, two LFOs, the effects. Everything comes back
// exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { clamp, tidy } from './translate-helpers.js';
import * as F from './korg-trinity-fx.js';
import { VOICES, VOICE } from './korg-trinity-voice.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const PLAIN = { saw: 'saw', 'saw-down': 'saw', ramp: 'saw', supersaw: 'saw', 'double-saw': 'saw', square: 'pulse', pulse: 'pulse', triangle: 'triangle', 'triangle-mod': 'triangle', sine: 'sine' };
const SAME = new Set(['saw', 'square', 'pulse', 'triangle', 'sine', 'noise']);
const LFO_TO = {
  solo: { sine: 0, triangle: 4, saw: 8, 'saw-up': 8, 'saw-down': 10, square: 12, pulse: 12, 'sample-hold': 14, random: 14, 'sample-glide': 17 },
  moss: { triangle: 0, sine: 3, saw: 4, 'saw-up': 4, 'saw-down': 6, square: 8, pulse: 8, 'sample-hold': 9, random: 10, 'sample-glide': 10 },
};
const LFO_OF = {
  solo: [...Array(4).fill('sine'), ...Array(4).fill('triangle'), 'saw', 'saw', 'saw-down', 'saw-down', 'square', 'square', ...Array(6).fill('sample-hold'), 'sine', 'triangle', 'triangle', 'saw', 'triangle', 'saw', 'saw', 'saw-down', 'triangle', 'triangle'],
  moss: ['triangle', 'triangle', 'triangle', 'sine', 'saw', 'saw', 'saw-down', 'saw-down', 'square', 'sample-hold', 'random', 'triangle', 'triangle', 'saw', 'saw', 'triangle', 'saw', 'saw-down'],
};
/** Where each model keeps what the shared model knows: [page, item]. */
const WHERE = {
  solo: {
    pitch: [[0x1c, 1], [0x1c, 5]], sub: { wave: [0x1f, 3], waves: ['sine', 'saw', 'square', 'triangle'], transpose: [0x1f, 1], tune: [0x1f, 2] }, up: [0x1c, 9], down: [0x1c, 10], porta: [[0x1c, 17], [0x1c, 15]], mix: 0x22,
    std: [[0x31, 0], [0x31, 9]], extra: { triangle: 3 }, filter: 0x23, types1: [null, 'lpf', 'hpf', 'bpf', 'notch'], cutoff: 3, key: [6, 7], eg: 8, lfo: 10, reso: 14, amp: 0x25, pan: 18, sends: [22, 23], ampEg: 0x26, eg1: 0x29, ampStart: 1, ampIs: 5, lfo1: 0x2d, rate: 3, rateMax: 199, fade: 11, pitchLfo: [[0x1d, 4], [0x1d, 14]],
  },
  moss: {
    pitch: [[0x3c, 0], [0x3d, 0]], sub: { wave: [0x3f, 0], waves: ['saw', 'square', 'triangle', 'sine'], transpose: [0x3e, 1], tune: [0x3e, 2], octave: [0x3e, 0] }, up: [0x3b, 4], down: [0x3b, 5], porta: [[0x3b, 8], [0x3b, 10]], mix: 0x40,
    std: [[0x4f, 0], [0x4f, 22]], extra: { triangle: 3, sine: 4 }, filter: 0x41, types1: ['lpf', 'hpf', 'bpf', 'notch', 'bpf'], cutoff: 4, key: [7, 8], eg: 9, lfo: 11, reso: 15, amp: 0x45, pan: 16, sends: [20, 21], ampEg: 0x46, eg1: 0x47, ampStart: 0, ampIs: 4, lfo1: 0x4b, rate: 2, rateMax: 199, fade: 7, pitchLfo: [[0x3c, 7], [0x3d, 7]],
  },
};
// what the other oscillator models are heard as
const SOUNDS = { solo: [null, 'noise', 'sine', 'saw', 'rom:Brass', 'rom:Sax', 'rom:Guitar'], moss: [null, 'noise', 'sine', 'noise', 'saw', 'saw', 'saw', 'rom:Organ', 'rom:E.Piano', 'rom:Brass', 'rom:Sax', 'rom:Guitar', 'rom:Strings'] };
const MIX = { osc1: 0, osc2: 6, sub: 12, noise: 18 };

/** M, size: another unit's program with the same engine (the Prophecy's, which has the pages and items of a Solo program). */
export function voiceTranslators(which, T, M = VOICES[which], size = VOICE.size) {
  const W = WHERE[which];
  const solo = which === 'solo';
  const lfoAms = (n) => (solo ? n : 6 + n); // Solo picks an LFO by itself, MOSS among all sources
  const slots = Array.from({ length: VOICE.slots }, (_, n) => VOICE.fx + F.SLOT * n);

  function toCommon(d) {
    const g = (id, sub) => M.value(d, id, sub);
    const plan = M.plan(d);
    const level = (at) => g(W.mix, at) / 99;
    const pitch = ([id, sub]) => ({ coarse: 12 * (g(id, sub) - 2) + g(id, sub + 1), fine: g(id, sub + 2) });
    const wave = (o) => {
      if (plan[o]) return SOUNDS[which][plan[o]];
      const [id, sub] = W.std[o];
      const main = g(id, sub + 2);
      for (const [w, k] of Object.entries(W.extra)) if (g(id, sub + k) > main && !(solo && w === 'triangle')) return w;
      return g(id, sub) ? 'pulse' : 'saw';
    };
    const osc = [0, 1].filter((o) => plan[o] !== null).map((o) => ({ wave: wave(o), ...pitch(W.pitch[o]), level: level([MIX.osc1, MIX.osc2][o]) }));
    const two = osc.length === 2 && osc[0].level + osc[1].level > 0;
    const balance = two ? (osc[1].level - osc[0].level) / Math.max(osc[0].level, osc[1].level) : -1;
    const at = (k) => (W.sub[k] ? g(...W.sub[k]) : null);
    if (level(MIX.sub)) osc.push({ wave: W.sub.waves[at('wave')], coarse: at('transpose') + (W.sub.octave ? 12 * (at('octave') - 2) : 0), fine: at('tune'), level: level(MIX.sub) });
    if (level(MIX.noise)) osc.push({ wave: 'noise', coarse: 0, fine: 0, level: level(MIX.noise) });
    const heard = osc.filter((o) => o.level > 0);
    const eg = (id, s) => ({ attack: g(id, s) / 99, decay: (g(id, s + 2) + g(id, s + 4)) / 198, sustain: Math.max(0, g(id, s + 5)) / 99, release: g(id, s + 6) / 99 });
    const env = (n) => (n === W.ampIs ? eg(W.ampEg, W.ampStart) : solo && n === 4 ? null : eg(W.eg1 + n, 1));
    const depths = (id, sub, max) => { const out = [0, 0]; const n = solo ? g(id, sub) : g(id, sub) - 6; if (n >= 0 && n < 2) out[n] = g(id, sub + 1) / max; return out; };
    const pl = depths(...W.pitchLfo[0], 99);
    const fl = depths(W.filter, W.lfo, 99);
    const lfo = (n) => ({ wave: LFO_OF[which][g(W.lfo1 + n, 0)] ?? 'triangle', rate: g(W.lfo1 + n, W.rate) / W.rateMax, fade: g(W.lfo1 + n, W.fade) / 99 });
    const fenv = env(g(W.filter, W.eg));
    const aenv = env(g(W.amp, 5));
    const assign = solo ? null : g(0x3a, 4);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: solo ? (g(0x1b, 4) === 1 ? 'legato' : 'mono') : g(0x3a, 7) ? 'unison' : ['mono', 'legato', 'poly'][assign], ...(solo ? {} : { unisonDetune: g(0x3a, 9) }),
        portamento: { on: !!g(...W.porta[0]), time: g(...W.porta[1]) / 99 }, bendUp: g(...W.up), bendDown: -g(...W.down),
      },
      osc: heard.length ? heard : osc.slice(0, 1), mix: { balance, ...(!solo && plan.includes(4) ? { ring: 1 } : {}), ...(!solo && plan.includes(5) ? { crossMod: 1 } : {}) },
      pitch: { lfo1: pl[0], lfo2: pl[1], target: 'osc1' },
      filter: { type: W.types1[g(W.filter, solo ? 1 : 2)] ?? 'lpf', slope: 12, cutoff: W.types1[g(W.filter, solo ? 1 : 2)] ? g(W.filter, W.cutoff) / 99 : 1, resonance: g(W.filter, W.reso) / 99, keyTrack: g(W.filter, W.key[1]) / 99, envDepth: g(W.filter, W.eg + 1) / 99, lfo1: fl[0], lfo2: fl[1], ...(fenv ? { env: fenv } : {}) },
      amp: { level: g(W.amp, 0) / 99, pan: 'off', ...(aenv ? { env: aenv } : {}) }, lfo: [lfo(0), lfo(1)],
      effects: T.effectsOf(d, slots, VOICE.master), extra: T.own(which, d),
    };
  }

  function fromCommon(c, base) {
    const same = T.whole(c, which, size, 'program');
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === size ? base : M.init());
    const set = (id, sub, v, what) => { if (!num(v)) return; M.put(d, id, sub, v); if (what) r.mapped.push(what); };
    const all = (c?.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    const noise = all.filter((o) => o.wave === 'noise');
    const tuned = all.filter((o) => o.wave !== 'noise');
    if (tuned.length > 3) r.dropped.push(`${tuned.length - 3} oscillator(s) beyond OSC 1, OSC 2 and the sub oscillator`);
    if (solo) M.put(d, 0x1c, 0, 0); else { M.put(d, 0x3b, 0, 0); M.put(d, 0x3b, 1, 0); }
    const plain = (o, what) => { const w = PLAIN[o.wave] ?? 'saw'; if (!SAME.has(o.wave)) r.approximated.push(`${what} ${o.wave} → ${w}`); return w; };
    const mixer = (at, v) => { set(W.mix, at, v * 99); set(W.mix, at + 3, 0); };
    const split = (o, what) => {
      const semi = num(o.coarse) ? Math.round(o.coarse) : 0;
      const oct = clamp(semi / 12, -2, 1); const tr = clamp(semi - 12 * oct, -12, 12);
      if (12 * oct + tr !== semi) r.approximated.push(`${what} ${semi} semitones → ${12 * oct + tr}`);
      if (Math.abs(o.fine ?? 0) > 50) r.approximated.push(`${what} fine ${o.fine} → ±50`);
      return [oct + 2, tr, o.fine ?? 0];
    };
    [0, 1].forEach((o) => {
      const src = tuned[o];
      mixer([MIX.osc1, MIX.osc2][o], src ? src.level ?? 1 : 0);
      if (!src) return;
      const what = `OSC ${o + 1}`;
      let w = plain(src, what);
      if (solo && (w === 'triangle' || w === 'sine')) { r.approximated.push(`${what} ${w} → saw`); w = 'saw'; }
      const [id, sub] = W.std[o];
      set(id, sub, w === 'pulse' ? 1 : 0); set(id, sub + 2, w === 'saw' || w === 'pulse' ? 99 : 0);
      if (!solo) for (const [k, at] of Object.entries(W.extra)) set(id, sub + at, w === k ? 99 : 0);
      const [pid, psub] = W.pitch[o];
      split(src, what).forEach((v, i) => set(pid, psub + i, v));
      if (src.sync) r.dropped.push(`${what} sync`);
      r.mapped.push(`${what} wave, level, pitch`);
    });
    const sub = tuned[2];
    mixer(MIX.sub, sub ? sub.level ?? 1 : 0);
    if (sub) {
      const w = plain(sub, 'OSC 3'); set(...W.sub.wave, W.sub.waves.indexOf(w === 'pulse' ? 'square' : w), 'OSC 3 as the sub oscillator');
      if (W.sub.octave) { const [o, t, f] = split(sub, 'OSC 3'); set(...W.sub.octave, o); set(...W.sub.transpose, t); set(...W.sub.tune, f); } else { set(...W.sub.transpose, clamp(sub.coarse ?? 0, -24, 24)); set(...W.sub.tune, sub.fine ?? 0); }
    }
    mixer(MIX.noise, noise.length ? noise[0].level ?? 1 : 0);
    if (noise.length) r.mapped.push('Noise');
    const v = c?.voice || {};
    if (v.mode) {
      if (solo) { set(0x1b, 4, v.mode === 'legato' ? 1 : 0); (v.mode === 'poly' || v.mode === 'unison' ? r.approximated : r.mapped).push(v.mode === 'poly' || v.mode === 'unison' ? `Voices ${v.mode} → mono` : `Voices ${v.mode}`); }
      else { set(0x3a, 4, v.mode === 'mono' ? 0 : v.mode === 'legato' ? 1 : 2, 'Voice assign'); set(0x3a, 7, v.mode === 'unison' ? 1 : 0); if (v.mode === 'unison') set(0x3a, 9, v.unisonDetune); }
    }
    if (v.portamento) { set(...W.porta[0], v.portamento.on ? 1 : 0, 'Portamento'); set(...W.porta[1], (v.portamento.time ?? 0) * 99); }
    set(...W.up, v.bendUp, 'Bend range'); set(...W.down, num(v.bendDown) ? -v.bendDown : null);
    const envInto = (id, s, e, what) => {
      if (!e) return;
      const sus = (e.sustain ?? 1) * 99; const dec = (e.decay ?? 0) * 198;
      [(e.attack ?? 0) * 99, 99, Math.min(99, dec), sus, Math.max(0, dec - 99), sus, (e.release ?? 0) * 99].forEach((x, i) => set(id, s + i, x));
      r.mapped.push(what);
    };
    const f = c?.filter || {};
    if (f.type) { const t = W.types1.indexOf(f.type); set(W.filter, solo ? 1 : 2, t < 0 ? W.types1.indexOf('lpf') : t); (t < 0 ? r.approximated : r.mapped).push(t < 0 ? `Filter ${f.type} → low pass` : `Filter ${f.type}`); }
    if (f.slope > 12) r.approximated.push(`Filter ${f.slope} dB → 12 dB`);
    set(W.filter, W.cutoff, num(f.cutoff) ? f.cutoff * 99 : null, 'Cutoff'); set(W.filter, W.reso, num(f.resonance) ? f.resonance * 99 : null, 'Resonance');
    if (num(f.keyTrack)) { set(W.filter, W.key[1], f.keyTrack * 99, 'Cutoff key track'); set(W.filter, W.key[0], -f.keyTrack * 99); }
    set(W.filter, W.eg + 1, num(f.envDepth) ? f.envDepth * 99 : null, 'Cutoff by envelope');
    if (f.env) { set(W.filter, W.eg, 0); set(W.eg1, 0, 0); set(W.eg1, 8, 0); envInto(W.eg1, 1, f.env, 'Filter envelope (EG 1)'); }
    const a = c?.amp || {};
    set(W.amp, 0, num(a.level) ? a.level * 99 : null, 'Level');
    if (a.env) { set(W.amp, 5, W.ampIs); if (solo) set(W.ampEg, 0, 0); envInto(W.ampEg, W.ampStart, a.env, 'Amp envelope'); }
    if (a.pan === 'auto') r.dropped.push('Auto pan');
    (c?.lfo || []).slice(0, 2).forEach((l, k) => {
      if (!l) return;
      if (l.wave) { const to = LFO_TO[which][l.wave]; set(W.lfo1 + k, 0, to ?? 0); (to === undefined ? r.approximated : r.mapped).push(to === undefined ? `LFO ${k + 1} ${l.wave} → plain` : `LFO ${k + 1} ${l.wave}`); }
      set(W.lfo1 + k, W.rate, num(l.rate) ? l.rate * W.rateMax : null, `LFO ${k + 1} rate`); set(W.lfo1 + k, W.fade, num(l.fade) ? l.fade * 99 : null);
    });
    const p = c?.pitch || {};
    const byLfo = (id, sub2, one, two, what) => { if (!num(one) && !num(two)) return; const k = one ? 0 : two ? 1 : 0; if (solo || one || two) set(id, sub2, lfoAms(k)); set(id, sub2 + 1, ((k ? two : one) || 0) * 99, what); if (one && two) r.dropped.push(`${what} by LFO 2`); };
    for (const o of [0, 1]) byLfo(...W.pitchLfo[o], p.lfo1, p.lfo2, o ? '' : 'Pitch by LFO');
    byLfo(W.filter, W.lfo, f.lfo1, f.lfo2, 'Cutoff by LFO');
    if (p.env && p.envDepth) r.dropped.push('Pitch envelope');
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c?.effects) { const { send, used } = T.effectsInto(d, c.effects, VOICE.fx, VOICE.master, r); set(W.amp, W.sends[1], send); if (used) d[VOICE.fx + F.AT.send2] = send; }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

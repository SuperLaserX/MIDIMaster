// GAIA 2 tones <-> the shared synth model (core/mainlib/common.js): oscillator 1 plays wavetables, 2 and 3 the usual
// waves. The exact bytes travel in `extra`. SH-101 and the other analog models: zencore-synth-translate.js.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes, effectKind } from './translate-helpers.js';
import { mfxOut, mfxIn } from './zencore-osc-translate.js';

const FAMILY = 'roland-gaia2-tone';
const WAVES = ['sine', 'triangle', 'saw', 'square', 'supersaw', 'noise']; // stored numbers of oscillators 2 and 3
const LFOS = ['sine', 'saw-down', 'square', 'random', 'sample-hold', 'step'];
const STAGES = ['attack_time', 'decay_time', 'sustain_level', 'release_time'];
const STAGE = ['attack', 'decay', 'sustain', 'release'];
const FEET = 3; // 8'

export function gaia2Translator({ L, id, mfxTypes, tables, targets }) {
  const TARGET = Object.fromEntries([['osc1', 'OSC1-PIT'], ['osc2', 'OSC2-PIT'], ['osc3', 'OSC3-PIT'], ['filter', 'CUT'], ['amp', 'LEV']].map(([k, name]) => [k, targets.indexOf(name)])); // in the LFOs' destination list
  const P = (k) => L.p(k);
  const io = (d, r) => ({
    g: (k) => readParam(d, { ...P(k), dynamic: undefined }),
    set: (k, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, { ...P(k), options: undefined, dynamic: undefined }, Math.round(v)); if (what) r.mapped.push(what); },
  });
  const pitchOf = (g, n) => (g(`osc${n}_range`) - FEET) * 1200 + g(`osc${n}_pitch`);

  function toCommon(d) {
    const { g } = io(d);
    const env = (e) => Object.fromEntries(STAGES.map((s, i) => [STAGE[i], g(`${e}_env_${s}`) / 255]));
    const osc = [1, 2, 3].flatMap((n) => {
      const level = g(`osc${n}_level`) / 127;
      if (!level) return [];
      const cents = pitchOf(g, n);
      const coarse = Math.round(cents / 100);
      const tune = { ...(coarse ? { coarse } : {}), ...(cents - coarse * 100 ? { fine: cents - coarse * 100 } : {}) };
      if (n === 1) return [{ wave: `rom:${tables[g('osc1_wavetable_number') - 1] ?? `Wavetable ${g('osc1_wavetable_number')}`}`, level, control1: g('osc1_wavetable_position') / 127, ...tune }];
      const wave = WAVES[g(`osc${n}_waveform`)] ?? 'saw';
      const shape = g(`osc${n}_shape`) / 127;
      return [{ wave, level, ...(wave === 'square' ? { pulseWidth: shape } : wave === 'supersaw' ? { control1: shape } : {}), ...tune }];
    });
    if (!osc.length) osc.push({ wave: 'saw', level: 0 });
    if (g('ring_sync') === 2) osc.at(-1).sync = true;
    const x2 = g('crossmod_type') === 1;
    const cross = x2 ? g('crossmod2_depth') / 127 : g('crossmod1_depth') / 255;
    const depth = (l, ...to) => [1, 2, 3, 4].filter((i) => to.includes(g(`lfo${l}_assign_${i}`))).map((i) => g(`lfo${l}_assign_${i}_depth`) / 63).sort((a, b) => Math.abs(b) - Math.abs(a))[0];
    const both = (...to) => Object.fromEntries([1, 2].flatMap((l) => { const v = depth(l, ...to); return v ? [[`lfo${l}`, v]] : []; }));
    const chorus = g('cho_type') ? { modulation: { type: 'Chorus', level: g('cho_level') / 127 } } : {};
    const rev = g('rev_switch') && g('rev_type') ? { [g('rev_type') > 4 ? 'delay' : 'reverb']: { type: g('rev_type') > 4 ? 'Delay' : 'Hall', level: 1 } } : {};
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: g('mono_poly') ? (g('legato_switch') ? 'legato' : 'mono') : g('unison_switch') ? 'unison' : 'poly', portamento: { on: g('portamento_time') > 0, time: g('portamento_time') / 255 }, bendUp: g('bend_up_range'), bendDown: g('bend_down_range'), octave: 0 },
      osc, mix: { ...(cross ? { crossMod: cross } : {}), ...(g('ring_sync') === 1 ? { ring: 1 } : {}) },
      pitch: { ...both(TARGET.osc1, TARGET.osc2, TARGET.osc3), envDepth: g('pitch_env_depth') / 100, env: { attack: g('osc_env_attack_time') / 255, decay: g('osc_env_decay_time') / 255, sustain: 0, release: 0 }, target: 'osc1+2' },
      filter: { type: ['lpf', 'bpf', 'hpf'][g('filter_type')], slope: [12, 18, 24][g('filter_slope')], cutoff: g('cutoff_frequency') / 255, resonance: g('resonance') / 255, keyTrack: g('cutoff_keyfollow') / 100, envDepth: g('filter_env_depth') / 63, ...both(TARGET.filter), env: env('filter') },
      amp: { level: g('amp_level') / 127, pan: 'off', ...both(TARGET.amp), env: env('amp') },
      lfo: [1, 2].map((l) => ({ wave: LFOS[g(`lfo${l}_waveform`)] ?? 'triangle', rate: g(`lfo${l}_rate`) / 255, fade: g(`lfo${l}_fade_time`) / 255 })),
      effects: { ...chorus, ...rev, ...mfxOut(g, mfxTypes) }, tempo: g('ctl_tone_tempo') / 100,
      extra: { family: FAMILY, model: id, tone: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.tone) {
      const b = fromBase64(c.extra.tone);
      if (b.length === d.length) { d.set(b); r.mapped.push('the whole tone (same model)'); return { data: d, report: r }; }
    }
    const { set } = io(d, r);
    const [v, f, a, pt] = [c.voice || {}, c.filter || {}, c.amp || {}, c.pitch || {}];
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    const placed = [];
    if (oscs.length) {
      for (const n of [1, 2, 3]) set(`osc${n}_level`, 0);
      const free = [2, 3];
      oscs.forEach((o, i) => {
        const w = o.wave === 'pulse' ? 'square' : String(o.wave || 'saw');
        const table = w.startsWith('rom:') ? tables.indexOf(w.slice(4)) : -1;
        const n = table >= 0 && !placed.includes(1) ? 1 : free.shift() ?? (placed.includes(1) ? null : 1);
        if (!n) { r.dropped.push(`Oscillator ${i + 1} (${w})`); return; }
        placed.push(n);
        if (n === 1) {
          set('osc1_wavetable_number', table < 0 ? 1 : table + 1);
          if (table < 0) r.approximated.push(`Oscillator ${i + 1} (${w}) → a wavetable of oscillator 1`);
          else if (o.control1 !== undefined) set('osc1_wavetable_position', o.control1 * 127);
        } else {
          const k = WAVES.indexOf(w);
          set(`osc${n}_waveform`, k < 0 ? 2 : k);
          if (k < 0) r.approximated.push(`Wave ${w} → SAW`);
          set(`osc${n}_shape`, w === 'square' ? Math.abs(o.pulseWidth ?? 0) * 127 : w === 'supersaw' ? (o.control1 ?? 0.5) * 127 : 0);
          if (w === 'square') set(`osc${n}_pulse_shape_select`, 0);
          if (o.pwmDepth) r.dropped.push('Pulse width modulation');
        }
        set(`osc${n}_level`, (o.level ?? 1) * 127, `Oscillator ${i + 1} → OSC${n}`);
        const cents = ((typeof o.coarse === 'number' ? o.coarse : 0) + 12 * (v.octave ?? 0)) * 100 + (o.fine ?? 0);
        const oct = clamp(cents / 1200, -FEET, 5 - FEET);
        set(`osc${n}_range`, FEET + oct);
        set(`osc${n}_pitch`, clamp(cents - oct * 1200, -1200, 1200));
        if (Math.abs(cents - oct * 1200) > 1200) r.approximated.push(`Oscillator ${i + 1} pitch`);
        if (o.pan) r.dropped.push('Oscillator pan');
      });
    }
    const sync = oscs.some((o) => o.sync); const ring = c.mix?.ring > 0; const cross = c.mix?.crossMod > 0;
    set('ring_sync', sync ? 2 : ring ? 1 : 0, sync ? 'Sync' : ring ? 'Ring modulation' : undefined);
    if (sync && ring) r.dropped.push('Ring modulation');
    set('crossmod_type', 0); set('crossmod2_depth', 0); set('crossmod1_depth', cross ? c.mix.crossMod * 255 : 0, cross ? 'Cross modulation' : undefined);
    if (f.type) { const n = ['lpf', 'bpf', 'hpf'].indexOf(f.type); set('filter_type', Math.max(0, n), 'Filter type'); if (n < 0) r.approximated.push(`Filter ${f.type} → low-pass`); }
    if (f.slope) { const n = [12, 18, 24].reduce((b, x, i, l) => (Math.abs(x - f.slope) < Math.abs(l[b] - f.slope) ? i : b), 0); set('filter_slope', n); if ([12, 18, 24][n] !== f.slope) r.approximated.push(`Filter slope -${f.slope} dB → -${[12, 18, 24][n]} dB`); }
    if (f.cutoff !== undefined) set('cutoff_frequency', f.cutoff * 255, 'Cutoff');
    if (f.resonance !== undefined) set('resonance', f.resonance * 255, 'Resonance');
    if (f.keyTrack !== undefined) set('cutoff_keyfollow', clamp(f.keyTrack * 100, -200, 200), 'Key follow');
    if (f.envDepth !== undefined) set('filter_env_depth', f.envDepth * 63, 'Filter envelope depth');
    for (const [e, src, what] of [['filter', f.env, 'Filter envelope'], ['amp', a.env, 'Amp envelope']]) if (src) { STAGES.forEach((s, i) => { if (src[STAGE[i]] !== undefined) set(`${e}_env_${s}`, src[STAGE[i]] * 255); }); r.mapped.push(what); }
    set('pitch_env_depth', (pt.envDepth ?? 0) * 100);
    if (pt.envDepth && pt.env) { set('osc_env_select', 0); set('osc1_pitch_env_enable', 1); set('osc_env_attack_time', (pt.env.attack ?? 0) * 255); set('osc_env_decay_time', (pt.env.decay ?? 0) * 255, 'Pitch envelope'); }
    [0, 1].forEach((i) => {
      const l = c.lfo?.[i]; const k = `lfo${i + 1}`;
      for (const n of [1, 2, 3, 4]) { set(`${k}_assign_${n}`, 0); set(`${k}_assign_${n}_depth`, 0); }
      if (l?.wave) { let n = LFOS.indexOf(l.wave); if (n < 0) { n = { triangle: 0, saw: 1 }[l.wave] ?? 0; r.approximated.push(`LFO ${l.wave} → ${LFOS[n]}`); } set(`${k}_waveform`, n, `LFO ${i + 1} wave`); }
      if (l?.rate !== undefined) { set(`${k}_rate_sync`, 0); set(`${k}_rate`, l.rate * 255, `LFO ${i + 1} rate`); }
      if (l?.fade !== undefined) set(`${k}_fade_time`, l.fade * 255);
      const to = [...(pt[k] ? (placed.length ? placed : [2, 3]).map((n) => [TARGET[`osc${n}`], pt[k], 'Pitch LFO']) : []), ...(f[k] ? [[TARGET.filter, f[k], 'Filter LFO']] : []), ...(a[k] ? [[TARGET.amp, a[k], 'Amp LFO']] : [])];
      // four destinations: the filter and the level first when there are more
      const order = to.length > 4 ? [...to.filter((x) => x[2] !== 'Pitch LFO'), ...to.filter((x) => x[2] === 'Pitch LFO')] : to;
      order.slice(0, 4).forEach(([n, x, what], j) => { set(`${k}_assign_${j + 1}`, n); set(`${k}_assign_${j + 1}_depth`, x * 63, what); });
      if (order.length > 4) r.approximated.push(`LFO ${i + 1} on the pitch of fewer oscillators`);
    });
    if (a.level !== undefined) set('amp_level', a.level * 127, 'Level');
    if (v.mode) { set('mono_poly', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Voice mode'); set('legato_switch', v.mode === 'legato' ? 1 : 0); set('unison_switch', v.mode === 'unison' ? 1 : 0); }
    if (v.portamento) set('portamento_time', v.portamento.on ? Math.max(1, (v.portamento.time ?? 0.2) * 255) : 0, 'Portamento');
    if (typeof v.bendUp === 'number') { set('bend_up_range', v.bendUp, 'Bend range'); set('bend_down_range', v.bendDown ?? v.bendUp); }
    if (typeof c.tempo === 'number') set('ctl_tone_tempo', c.tempo * 100, 'Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    const fx = c.effects || {};
    const mod = fx.modulation?.level > 0 ? fx.modulation : null;
    const plain = mod && effectKind(mod.type) === 'chorus' ? mod : fx.chorus?.level > 0 ? fx.chorus : null; // the chorus has a block of its own
    if (plain) { set('cho_type', 1); set('cho_level', plain.level * 127, 'Chorus'); }
    const back = fx.reverb?.level > 0 ? 'reverb' : fx.delay?.level > 0 ? 'delay' : null;
    if (back) { P('rev_type').set(d, back === 'reverb' ? 3 : 5); set('rev_switch', 1); r.approximated.push(`${back === 'reverb' ? 'Reverb' : 'Delay'} at its first settings`); }
    const rest = { ...(mod && mod !== plain ? { modulation: mod } : {}), ...(back === 'reverb' && fx.delay?.level > 0 ? { delay: fx.delay } : {}) };
    mfxIn({ effects: rest }, r, mfxTypes, (n) => P('mfx_type').set(d, n), set);
    if (c.velocity?.on || c.controller?.depths) r.dropped.push('Velocity and controller depths');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

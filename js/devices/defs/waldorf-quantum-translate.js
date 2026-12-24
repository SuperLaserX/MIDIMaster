// Quantum and Iridium patches <-> the shared synth model (core/mainlib/common.js), which describes one sound: of a patch with two layers
// the first. A whole patch comes back exactly from `extra`. Times go through seconds, so an envelope keeps its length.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TEXTS } from './waldorf-quantum-texts.js';
import * as F from './waldorf-quantum-file.js';

export const FAMILY = 'waldorf-quantum';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const in01 = (v) => Math.max(0, Math.min(1, v));
const bi = (x) => 2 * x - 1;
const unbi = (v) => in01((v + 1) / 2);
/** The shared model's 0..1 for a time runs as time01 does below: 10 s at 1, finer for short ones. */
const time01 = (s) => in01(Math.cbrt(Math.max(0, s) / 10));
const seconds = (u) => 10 * in01(u) ** 3;
const envX = (s) => (s <= 0.0001 ? 0 : in01(1 + Math.log10((s + 0.001) / 60) / 3));
const rate01 = (hz) => in01(Math.log2(Math.max(0.02, hz) / 0.02) / Math.log2(100 / 0.02));
const hzOf = (u) => 0.02 * (100 / 0.02) ** in01(u);
const lfoX = (hz) => in01(Math.max(0, (hz - 1 / 240) / 99.9958333) ** 0.25);

const WAVES = ['saw', 'sine', 'triangle', 'square', 'noise', 'noise', 'rom:Pings', 'rom:Geiger'];
const SHAPE = { saw: 'Sawtooth', supersaw: 'Sawtooth', sine: 'Sine', triangle: 'Triangle', 'triangle-mod': 'Triangle', square: 'Square', pulse: 'Square', noise: 'White Noise' };
const LFO = { Sine: 'sine', Triangle: 'triangle', Square: 'square', 'Saw (down)': 'saw-down', 'Saw (up)': 'saw', 'S&H': 'sample-hold' };
const LFO_AT = { sine: 'Sine', triangle: 'Triangle', square: 'Square', pulse: 'Square', saw: 'Saw (up)', 'saw-down': 'Saw (down)', 'sample-hold': 'S&H', random: 'S&H' };
const FILTERS = { LP: 'lpf', HP: 'hpf', BP: 'bpf' };
const MOD = { Chorus: 'chorus', Phaser: 'phaser', Flanger: 'flanger', Tremolo: 'tremolo', Drive: 'distortion' };
const LEVEL = { Chorus: 'ChorusDryWet', Phaser: 'PhaserDryWet', Flanger: 'FlangerDryWet', Tremolo: 'TremoloDepth', Drive: 'DriveDryWet' };
const SLOTS = 40;
const f = (d, k) => F.getF(d, 0, k);
const n = (d, k) => F.nameAt(d, 0, k);

export function toCommon(d) {
  const osc = [1, 2, 3].map((o) => {
    const type = n(d, `Osc${o}Type`);
    const shape = F.getL(d, 0, `Osc${o}WaveformShape`);
    const own = type === 'Waveform' ? { wave: shape === 0 && f(d, `Osc${o}WaveformDesity`) > 0.05 && f(d, `Osc${o}WaveformSpread`) > 0 ? 'supersaw' : WAVES[shape], control1: f(d, `Osc${o}WaveformPW`), ...(shape === 3 ? { pulseWidth: f(d, `Osc${o}WaveformPW`) } : {}), ...(f(d, `Osc${o}WaveformSync`) > 0 ? { sync: true } : {}) }
      : type === 'Wavetable' ? { wave: `rom:${n(d, `Osc${o}WavetableTable`).trim()}`, control1: f(d, `Osc${o}WavetablePosition`) } : type === 'Off' ? { wave: 'saw' } : { wave: type === 'Kernels' ? `rom:${F.getText(d, 0, `V4Osc${o}TemplateName`) || 'Kernels'}` : `rom:${type}` };
    const level = f(d, `Osc${o}Vol`);
    return { on: type !== 'Off' && level > 0, ...own, coarse: Number.parseInt(n(d, `Osc${o}CoarsePitch`), 10) || 0, fine: Math.round(bi(f(d, `Osc${o}FinePitch`)) * 100), level };
  });
  const env = (e) => ({ attack: time01(TEXTS.env.amount(f(d, `${e}Attack`))), decay: time01(TEXTS.env.amount(f(d, `${e}Decay`))), sustain: f(d, `${e}Sustain`), release: time01(TEXTS.env.amount(f(d, `${e}Release`))) });
  const routed = (src, dst) => { let sum = 0; for (let i = 1; i <= SLOTS; i++) if (n(d, `MatrixSrc${i}`) === src && n(d, `MatrixDst${i}`) === dst && n(d, `MatrixControl${i}`) === 'Off' && F.getL(d, 0, `MatrixOnOff${i}`)) sum += bi(f(d, `MatrixAmount${i}`)); return Math.max(-1, Math.min(1, sum)); };
  const m = /^(\d+)dB .*(LP|HP|BP)$/.exec(n(d, 'Filter12Type'));
  const effects = {};
  for (let i = 1; i <= 5; i++) {
    const type = n(d, `FX${i}Type`);
    if (type === 'Off' || F.getL(d, 0, `FX${i}Bypass`)) continue;
    if (type === 'Delay') effects.delay ??= { type: 'delay', time: in01(TEXTS.delay.amount(f(d, 'DelayDelayL')) / 2), feedback: f(d, 'DelayFeed'), level: f(d, 'DelayDryWet') };
    else if (type === 'Reverb') effects.reverb ??= { type: 'reverb', time: f(d, 'ReverbTime'), level: f(d, 'ReverbGain') };
    else if (MOD[type]) effects.modulation ??= { type: MOD[type], level: f(d, LEVEL[type]) };
  }
  const [l1, l2] = [osc[0].level, osc[1].level];
  const unison = F.getL(d, 0, 'UnisonoCount');
  const pan = bi(f(d, 'VcaPan'));
  const wheel = routed('Wheel', 'Filter1 Cutoff');
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: unison > 0 ? 'unison' : n(d, 'PolyMonoMode') === 'Mono' ? 'mono' : 'poly', ...(unison > 0 ? { unisonDetune: Math.round(f(d, 'UnisonoDetune') * 50) } : {}), portamento: { on: F.getL(d, 0, 'GlideOnOff') > 0, time: time01(TEXTS.glide.amount(f(d, 'GlideRate'))) }, bendUp: Math.abs(Number(n(d, 'Osc1PitchBendRange')) || 0), bendDown: Math.abs(Number(n(d, 'Osc1PitchBendRange')) || 0) },
    osc,
    mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ...(f(d, 'RingModOsc1ToOsc2') > 0 || f(d, 'RingModOsc1ToOsc3') > 0 ? { ring: Math.max(f(d, 'RingModOsc1ToOsc2'), f(d, 'RingModOsc1ToOsc3')) } : {}) },
    pitch: { lfo1: routed('LFO 1', 'Pitch'), lfo2: routed('LFO 2', 'Pitch'), envDepth: routed('Free Env1', 'Pitch'), env: { attack: env('FreeEnv1').attack, decay: env('FreeEnv1').decay } },
    filter: {
      type: FILTERS[m?.[2]] ?? 'lpf', slope: Number(m?.[1] ?? 24), cutoff: f(d, 'Filter1CutOff'), resonance: f(d, 'Filter1Reso'), keyTrack: Math.max(-1, Math.min(1, 2 * bi(f(d, 'Filter1Keytrack')))), envDepth: bi(f(d, 'Filter1EnvAmount')),
      lfo1: routed('LFO 1', 'Filter1 Cutoff'), lfo2: routed('LFO 2', 'Filter1 Cutoff'), env: env('Filter1Env'),
    },
    amp: { level: f(d, 'LayerVolume'), lfo1: routed('LFO 1', 'VCA'), lfo2: routed('LFO 2', 'VCA'), pan: Math.abs(pan) < 0.01 ? 'off' : 'manual', env: env('AmpEnv') },
    lfo: [1, 2].map((i) => ({ wave: LFO[n(d, `Lfo${i}Shape`)] ?? 'sine', rate: rate01(TEXTS.lfo.amount(f(d, `Lfo${i}Speed`))), fade: time01(TEXTS.sq10.amount(f(d, `Lfo${i}Attack`))) })),
    ...(Object.keys(effects).length ? { effects } : {}),
    velocity: { on: f(d, 'AmpVeloAmount') !== 0.5 || f(d, 'Filter1VeloAmount') !== 0.5, depths: { level: bi(f(d, 'AmpVeloAmount')), cutoff: bi(f(d, 'Filter1VeloAmount')) } },
    ...(wheel ? { controller: { depths: { cutoff: wheel } } } : {}),
    extra: { family: FAMILY, model: FAMILY, patch: toBase64(Uint8Array.from(d)), match: hashBytes(d.subarray(F.ATTRIBUTE(5).at)) },
  };
}

export const fromCommonFor = (model) => (c, base) => {
  const r = emptyReport();
  const { family, patch } = c?.extra ?? {};
  if (family === FAMILY && patch) { r.mapped.push('the whole patch (the same instrument)'); return { data: fromBase64(patch), report: r }; }
  const d = F.isData(base) ? Uint8Array.from(base) : F.initPatch(model);
  const X = (k, v, what) => { if (num(v)) { F.setF(d, 0, k, in01(v)); if (what) r.mapped.push(what); } };
  const L = (k, name) => F.setName(d, 0, k, name);
  const near = (k, v) => { const p = F.byKey.get(k); const list = p.list.map((t) => Number.parseInt(t, 10)); const want = Math.max(Math.min(...list), Math.min(Math.max(...list), Math.round(v))); F.setF(d, 0, k, list.indexOf(want)); return want === Math.round(v); };
  F.setF(d, 0, 'TimbreMode', 0);

  const all = (c?.osc || []).filter((o) => o && o.on !== false);
  if (all.length) {
    const bal = num(c.mix?.balance) ? c.mix.balance : 0;
    const tables = F.byKey.get('Osc1WavetableTable').list;
    for (let i = 0; i < 3; i++) {
      const [o, k, name] = [all[i], `Osc${i + 1}`, `Oscillator ${i + 1}`];
      if (!o) { L(`${k}Type`, 'Off'); F.setF(d, 0, `${k}Vol`, 0); continue; }
      const wave = String(o.wave || 'saw');
      const table = wave.startsWith('rom:') ? tables.findIndex((t) => t.trim().toLowerCase() === wave.slice(4).trim().toLowerCase()) : -1;
      if (table >= 0) { L(`${k}Type`, 'Wavetable'); F.setF(d, 0, `${k}WavetableTable`, table); X(`${k}WavetablePosition`, o.control1 ?? 0); r.mapped.push(`${name} wavetable ${tables[table].trim()}`); } else {
        L(`${k}Type`, 'Waveform');
        L(`${k}WaveformShape`, SHAPE[wave] ?? 'Sawtooth');
        if (!SHAPE[wave]) r.approximated.push(`${name} ${wave.replace(/^(rom|sample):/, '')} → sawtooth`); else if (wave === 'triangle-mod') r.approximated.push(`${name} ${wave} → triangle`); else r.mapped.push(`${name} ${wave}`);
        const fat = wave === 'supersaw';
        X(`${k}WaveformDesity`, fat ? 6 / 7 : 0); X(`${k}WaveformSpread`, fat ? o.control1 ?? 0.4 : 0);
        X(`${k}WaveformPW`, ['square', 'pulse'].includes(wave) ? (wave === 'square' && !num(o.pulseWidth) ? 0.5 : o.pulseWidth ?? 0.5) : 0.5);
        X(`${k}WaveformSync`, o.sync ? 0.25 : 0);
        if (o.sync) r.approximated.push(`${name} sync (within the oscillator)`);
      }
      const cents = (o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : num(o.coarse) ? o.coarse : 0) * 100 + (num(o.fine) ? o.fine : 0);
      const semi = Math.round(cents / 100);
      if (!near(`${k}CoarsePitch`, semi)) r.approximated.push(`${name} pitch → 24 semitones`);
      X(`${k}FinePitch`, unbi((cents - 100 * semi) / 100), `${name} pitch`);
      X(`${k}Vol`, num(o.level) ? o.level : i > 1 ? 1 : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal));
    }
    if (all.length > 3) r.dropped.push(`${all.length - 3} oscillator(s) beyond three`);
    X('RingModOsc1ToOsc2', c.mix?.ring ? (num(c.mix.ring) ? c.mix.ring : 0.5) : 0);
    if (c.mix?.ring) r.mapped.push('Ring modulation');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
  }

  const v = c?.voice || {};
  if (v.mode) {
    F.setF(d, 0, 'UnisonoCount', v.mode === 'unison' ? 3 : 0);
    L('PolyMonoMode', ['mono', 'legato'].includes(v.mode) ? 'Mono' : 'Poly');
    if (v.mode === 'unison') X('UnisonoDetune', (v.unisonDetune ?? 10) / 50);
    if (v.mode === 'legato') r.approximated.push('legato → mono'); else r.mapped.push('Play mode');
  }
  if (v.portamento) { const s = seconds(v.portamento.time ?? 0); F.setF(d, 0, 'GlideOnOff', v.portamento.on !== false && s > 0 ? 1 : 0); X('GlideRate', Math.sqrt(s / 2), 'Glide'); }
  if (num(v.bendUp)) { let ok = true; for (const o of [1, 2, 3]) ok = near(`Osc${o}PitchBendRange`, Math.abs(v.bendUp)) && ok; (ok && Math.abs(v.bendDown ?? v.bendUp) === Math.abs(v.bendUp) ? r.mapped : r.approximated).push('Bend range'); }
  if (v.octave) r.dropped.push('Octave');

  const env = (e, x, what) => { if (!x) return; for (const [k, t] of [['Attack', x.attack], ['Decay', x.decay], ['Release', x.release]]) if (num(t)) X(`${e}${k}`, envX(seconds(t))); X(`${e}Sustain`, x.sustain); r.mapped.push(what); };
  const q = c?.filter;
  if (q) {
    const slope = q.slope && q.slope <= 12 ? 12 : 24;
    const word = { hpf: 'HP', bpf: 'BP' }[q.type] ?? 'LP';
    if (q.type || q.slope) { L('Filter12Type', `${slope}dB ${word}`); (!q.type || FILTERS[word] === q.type ? r.mapped : r.approximated).push(`Filter ${q.type ?? 'lpf'} ${slope} dB`); }
    L('FilterState', 'Active');
    X('Filter1CutOff', q.cutoff, 'Cutoff'); X('Filter1Reso', q.resonance, 'Resonance');
    if (num(q.keyTrack)) X('Filter1Keytrack', unbi(q.keyTrack / 2), 'Cutoff keytrack');
    if (num(q.envDepth)) X('Filter1EnvAmount', unbi(q.envDepth), 'Cutoff by envelope');
    env('Filter1Env', q.env, 'Filter envelope');
  }
  const a = c?.amp || {};
  env('AmpEnv', a.env, 'Amp envelope');
  X('LayerVolume', a.level, 'Volume');
  if (a.pan === 'auto') r.dropped.push('Auto pan');

  let slot = 0;
  const route = (src, dst, amount, what) => {
    if (!num(amount) || !amount) return;
    slot += 1;
    L(`MatrixSrc${slot}`, src); L(`MatrixDst${slot}`, dst); L(`MatrixControl${slot}`, 'Off'); F.setF(d, 0, `MatrixOnOff${slot}`, 1); X(`MatrixAmount${slot}`, unbi(amount), what);
  };
  const p = c?.pitch || {};
  for (const i of [1, 2]) {
    route(`LFO ${i}`, 'Pitch', p[`lfo${i}`], `LFO ${i} to pitch`); route(`LFO ${i}`, 'Filter1 Cutoff', q?.[`lfo${i}`], `LFO ${i} to cutoff`); route(`LFO ${i}`, 'VCA', a[`lfo${i}`], `LFO ${i} to volume`);
    const l = c?.lfo?.[i - 1];
    if (!l) continue;
    if (num(l.rate)) X(`Lfo${i}Speed`, lfoX(hzOf(l.rate)), `LFO ${i} rate`);
    if (num(l.fade)) X(`Lfo${i}Attack`, Math.sqrt(seconds(l.fade) / 10));
    if (l.wave) { L(`Lfo${i}Shape`, LFO_AT[l.wave] ?? 'Triangle'); (LFO_AT[l.wave] ? r.mapped : r.approximated).push(`LFO ${i} ${l.wave}${LFO_AT[l.wave] ? '' : ' → triangle'}`); }
  }
  if (num(p.envDepth) && p.envDepth) {
    route('Free Env1', p.target === 'osc2' ? 'Osc2 Pitch' : 'Pitch', p.envDepth, 'Pitch envelope');
    X('FreeEnv1Attack', envX(seconds(p.env?.attack ?? 0))); X('FreeEnv1Decay', envX(seconds(p.env?.decay ?? 0.5))); X('FreeEnv1Sustain', 0);
  }
  const vel = c?.velocity;
  if (vel?.depths) { const on = vel.on !== false; X('AmpVeloAmount', unbi(on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0), 'Volume by velocity'); X('Filter1VeloAmount', unbi(on ? vel.depths.cutoff ?? 0 : 0), 'Cutoff by velocity'); }
  const wheel = c?.controller?.depths;
  route('Wheel', 'Filter1 Cutoff', wheel?.cutoff, 'Mod wheel to cutoff');
  if (wheel && Object.keys(wheel).some((k) => k !== 'cutoff' && wheel[k])) r.dropped.push('Other controller depths');
  if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

  if (c?.effects) {
    const { modulation: m, delay, reverb, ...others } = c.effects;
    const used = (e) => e && (e.level ?? 0) > 0;
    let at = 0;
    const put = (type) => { at += 1; L(`FX${at}Type`, type); r.approximated.push(`Effect ${type.toLowerCase()} (its settings by ear)`); };
    for (let i = 1; i <= 5; i++) L(`FX${i}Type`, 'Off');
    if (used(m)) { const kind = Object.keys(MOD).find((k) => String(m.type || '').toLowerCase().includes(MOD[k])) ?? (/drive|fuzz/i.test(m.type) ? 'Drive' : 'Chorus'); put(kind); X(LEVEL[kind], m.level); }
    if (used(delay)) { put('Delay'); X('DelayDryWet', delay.level); if (num(delay.feedback)) X('DelayFeed', delay.feedback); if (num(delay.time)) for (const s of ['L', 'R']) X(`DelayDelay${s}`, Math.sqrt(delay.time)); }
    if (used(reverb)) { put('Reverb'); X('ReverbGain', reverb.level); if (num(reverb.time)) X('ReverbTime', reverb.time); }
    if (at) F.setF(d, 0, 'FXTotalDryWet', 1);
    for (const [k, e] of Object.entries(others)) if (used(e)) r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: d, report: tidy(r) };
};

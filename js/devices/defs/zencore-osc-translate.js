// Model tones with separate oscillators (JUPITER-8, JX-8P and JUPITER-X tones of the Jupiter-X) <-> the shared synth
// model. What a JUNO or SH-101 tone needs instead (a fixed pulse, sawtooth and sub oscillator): zencore-synth-translate.js,
// which calls oscTranslator() with one of the SPECS below.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, effectKind, hashBytes } from './translate-helpers.js';

const EFFECTS = { chorus: 'Chorus', flanger: 'Flanger', phaser: 'Phaser 1', tremolo: 'Tremolo', rotary: 'Rotary', distortion: 'Distortion', eq: 'Equalizer', delay: 'Delay' };
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

/** The tone's multi-effect as the shared model's effects. g(key) reads a value. */
export function mfxOut(g, mfxTypes) {
  const t = mfxTypes[g('mfx_type')];
  if (!g('mfx_type') || !g('mfx_switch')) return {};
  return { [effectKind(t?.name) === 'delay' ? 'delay' : 'modulation']: { type: t?.name ?? 'MFX', level: 1 } };
}
/** ... and back: the same type by name, else the nearest kind at its defaults. setType(n) writes a type with its defaults. */
export function mfxIn(c, r, mfxTypes, setType, set) {
  const fx = c.effects?.modulation?.level > 0 ? c.effects.modulation : c.effects?.delay?.level > 0 ? c.effects.delay : null;
  if (fx) {
    const name = EFFECTS[fx === c.effects.modulation ? effectKind(fx.type) : 'delay'];
    let n = mfxTypes.findIndex((t) => t.name.toLowerCase() === String(fx.type || '').toLowerCase());
    if (n < 1) { n = mfxTypes.findIndex((t) => t.name === name); if (n > 0) r.approximated.push(`Effect ${fx.type || ''} → MFX ${mfxTypes[n].name} (its settings at their defaults)`); }
    if (n > 0) { setType(n); set('mfx_switch', 1, `MFX ${mfxTypes[n].name}`); } else r.dropped.push(`Effect ${fx.type || ''}`.trim());
  }
  if (c.effects?.reverb?.level > 0) r.dropped.push('Reverb (it belongs to the scene)');
}

// waves: [stored value, shared name, pulse: its width can be set]. env: which envelope an envelope setting uses.
const ANALOG = {
  lfoWaves: [[0, 'sine'], [3, 'saw-down'], [4, 'square'], [7, 'sample-hold']], cutoff: 'filter_freq', resonance: 'filter_reso', keyTrack: 'filter_key_follow', filterSelect: 'filter_env_select',
  filterEnvs: [['env1', 'filter_env_depth'], ['env2', 'filter_env_depth']], ampEnv: 'env2', keyMode: 'key_mode', portaMode: 'portamento_mode', portaTime: 'portamento_time',
};
export const SPECS = {
  1: { ...ANALOG, name: 'JUPITER-8',
    osc: [
      { wave: 'osc1_wave_form', waves: [[11, 'triangle'], [12, 'saw'], [14, 'square'], [13, 'square', true]], feet: 'osc1_feet', level: 'osc1_level', pw: 'osc1_pulse_width', pwMode: 'osc1_pulse_width_mode' },
      { wave: 'osc2_wave_form', waves: [[10, 'sine'], [12, 'saw'], [13, 'square', true], [15, 'noise']], coarse: 'osc2_coarse_tune', span: [-12, 24], fine: 'osc2_fine_tune', level: 'osc2_level', pw: 'osc1_pulse_width', pwMode: 'osc1_pulse_width_mode' },
    ],
    manual: 1, pwm: 0, lfo: [{ wave: 'lfo_wave_form', rate: 'lfo_rate', delay: 'lfo_delay_time', pitch: ['osc1_mod'], filter: 'filter_mod', amp: 'amp_mod_step', ampMax: 3 }],
    pitchEnv: 'env1', pitchDepth: ['osc1_pitch_env_depth'], pitchDest: ['osc1_dest_select', 1], hpf: 'filter_hpf', slope: ['filter_slope', { 12: 0, 24: 2 }], mod: ['mod_mode', { off: 3, sync: 1, cross: 3 }, 'mod_depth'], bend: 'bender_pitch_depth', bendMax: 12 },
  2: { ...ANALOG, name: 'JX-8P',
    osc: range(2, (n) => ({ wave: `osc${n}_wave_form`, waves: [[16, 'saw'], [18, 'square'], [17, 'square', true], [19, 'noise']], feet: `osc${n}_feet`, coarse: `osc${n}_coarse_tune`, span: [-12, 12], ...(n === 2 ? { fine: 'osc2_fine_tune' } : {}), level: `osc${n}_level` })),
    lfo: [{ wave: 'lfo_wave_form', rate: 'lfo_rate', delay: 'lfo_delay_time', pitch: ['osc1_mod', 'osc2_mod'], filter: 'filter_mod' }],
    pitchEnv: 'env1', pitchSelect: 'osc1_envt_select', pitchDepth: ['osc1_pitch_env_depth', 'osc2_pitch_env_depth'], mod: ['mod_mode', { off: 0, sync: 1, cross: 3, ring: 2 }], bendSteps: ['bender_pitch_depth_step', [2, 3, 4, 7]] },
  MDLJPX: { ...ANALOG, name: 'JUPITER-X',
    osc: range(4, (n) => ({ wave: `osc${n}_waveform`, waves: [[0, 'saw'], [1, 'square', true], [2, 'triangle'], [3, 'sine'], [5, 'supersaw'], [6, 'noise'], [4, 'saw']], coarse: `osc${n}_coarse_tune`, span: [-24, 24], fine: `osc${n}_fine_tune`, level: `osc${n}_level`, pw: `osc${n}_pw_pwm`, pwMode: `osc${n}_pw_mode`, pan: `osc${n}_pan` })),
    manual: 0, pwm: 1, lfoWaves: [[0, 'sine'], [1, 'triangle'], [2, 'saw'], [3, 'saw-down'], [4, 'square'], [5, 'random'], [7, 'sample-hold']],
    lfo: range(2, (n) => ({ wave: `lfo${n}_wave_form`, rate: `lfo${n}_rate`, delay: `lfo${n}_delay_time`, pitch: [`lfo${n}_pitch_depth`], filter: `lfo${n}_filter_depth`, amp: `lfo${n}_amp_depth`, ampMax: 100, dest: `lfo${n}_pitch_destination_select`, sync: `lfo${n}_sync_switch` })),
    pitchEnv: 'pitch_env1', pitchDepth: ['pitch_env1_depth'], pitchDest: ['pitch_env1_destination_select', 1],
    cutoff: 'filter_cutoff_freq', resonance: 'filter_resonance', hpf: 'filter_hpf', slope: ['filter_slope', { 12: 0, 18: 1, 24: 2 }], filterSelect: null, filterEnvs: [['filter_env1', 'filter_env1_depth'], ['filter_env2', 'filter_env2_depth']],
    ampEnv: 'amp_env', mod: ['osc12_mod_mode', { off: 0, sync: 1, ring: 2, cross: 3 }, 'osc12_xmod_depth'], bendPair: ['bender_pitch_depth_up', 'bender_pitch_depth_down'] },
};

/** io(d, report) -> { g(key), set(key, value, what) }; P(key): the parameter. */
export function oscTranslator({ S, io, P, id, family, mfxTypes }) {
  const env = (g, e) => Object.fromEntries(STAGES.map((x) => [x, g(`${e}_${x}`) / 1023]));

  function toCommon(d) {
    const { g } = io(d);
    const osc = S.osc.flatMap((o) => {
      const [, wave, pulse] = o.waves.find(([v]) => v === g(o.wave)) || [0, 'saw'];
      const level = g(o.level) / 255;
      if (!level) return [];
      const width = pulse && o.pw ? (g(o.pwMode) === S.manual ? { pulseWidth: g(o.pw) / 127 } : { pwmDepth: g(o.pw) / 127 }) : pulse ? { pulseWidth: 0.5 } : {};
      const coarse = (o.feet ? (g(o.feet) - 2) * 12 : 0) + (o.coarse ? g(o.coarse) : 0);
      return [{ wave, level, ...(coarse ? { coarse } : {}), ...(o.fine && g(o.fine) ? { fine: g(o.fine) } : {}), ...width, ...(wave === 'supersaw' ? { control1: g(o.pw) / 127 } : {}), ...(o.pan && g(o.pan) !== 64 ? { pan: Math.max(-1, (g(o.pan) - 64) / 63) } : {}) }];
    });
    if (!osc.length) osc.push({ wave: 'saw', level: 0 });
    const [modeKey, modes, depthKey] = S.mod;
    const cross = g(modeKey) === modes.cross && (!depthKey || g(depthKey) > 0);
    if (g(modeKey) === modes.sync) osc[0].sync = true;
    const active = S.filterSelect ? S.filterEnvs[g(S.filterSelect)] : S.filterEnvs.find(([, k]) => g(k)) ?? S.filterEnvs[0];
    const [up, down] = S.bendPair ? S.bendPair.map(g) : S.bendSteps ? Array(2).fill(S.bendSteps[1][g(S.bendSteps[0])]) : Array(2).fill(g(S.bend) / 100);
    const pitch = S.pitchDepth.map(g).sort((a, b) => Math.abs(b) - Math.abs(a))[0];
    const amount = (l, k) => (l[k] ? g(l[k]) / (l[`${k}Max`] ?? 100) : 0);
    const lfoOf = (i, k) => (S.lfo[i] ? { [`lfo${i + 1}`]: k === 'pitch' ? Math.max(...S.lfo[i].pitch.map((x) => Math.abs(g(x)))) / 100 : amount(S.lfo[i], k) } : {});
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: ['poly', 'mono', 'unison', 'mono'][g(S.keyMode)] ?? 'poly', portamento: { on: g(S.portaMode) > 0, time: g(S.portaTime) / 1023 }, bendUp: up, bendDown: down, octave: 0 },
      osc, mix: { ...(cross ? { crossMod: depthKey ? g(depthKey) / 10800 : 0.5 } : {}), ...(modes.ring !== undefined && g(modeKey) === modes.ring ? { ring: 1 } : {}) },
      pitch: { ...lfoOf(0, 'pitch'), ...lfoOf(1, 'pitch'), envDepth: pitch / 100, env: env(g, S.pitchSelect && g(S.pitchSelect) ? 'env2' : S.pitchEnv), target: 'osc1+2' },
      filter: { type: 'lpf', slope: S.slope ? Number(Object.entries(S.slope[1]).find(([, v]) => v === g(S.slope[0]))?.[0] ?? 24) : 24, cutoff: g(S.cutoff) / 1023, resonance: g(S.resonance) / 1023, keyTrack: g(S.keyTrack) / 100, envDepth: g(active[1]) / 1023, ...lfoOf(0, 'filter'), ...lfoOf(1, 'filter'), env: env(g, active[0]) },
      amp: { level: g('amp_level') / 127, pan: 'off', ...lfoOf(0, 'amp'), ...lfoOf(1, 'amp'), env: env(g, S.ampEnv) },
      lfo: S.lfo.map((l) => ({ wave: S.lfoWaves.find(([v]) => v === g(l.wave))?.[1] ?? 'triangle', rate: g(l.rate) / 1023, fade: g(l.delay) / 1023 })),
      effects: mfxOut(g, mfxTypes), extra: { family, model: id, tone: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const { set } = io(d, r);
    const [v, f, a, pt] = [c.voice || {}, c.filter || {}, c.amp || {}, c.pitch || {}];
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (oscs.length) {
      for (const o of S.osc) set(o.level, 0);
      const free = [...S.osc];
      oscs.forEach((o, i) => {
        const n = i + 1;
        const w = o.wave === 'pulse' ? 'square' : String(o.wave || 'saw');
        const has = (x) => x.waves.some(([, name]) => name === w);
        const k = free.find(has) ?? free[0]; // an oscillator that has the wave, else the next one
        if (!k) { r.dropped.push(`Oscillator ${n} (${w})`); return; }
        free.splice(free.indexOf(k), 1);
        const label = `Oscillator ${S.osc.indexOf(k) + 1}`;
        const shaped = o.pwmDepth || (typeof o.pulseWidth === 'number' && Math.abs(o.pulseWidth) > 0.02);
        const fits = k.waves.filter(([, name]) => name === (has(k) ? w : 'saw'));
        const wave = fits.find(([, , pulse]) => !!pulse === !!shaped) ?? fits[0];
        if (!has(k)) r.approximated.push(`Wave ${w} → ${P(k.wave).options.find(([x]) => x === wave[0])?.[1] ?? 'SAW'}`);
        set(k.wave, wave[0]);
        set(k.level, (o.level ?? 1) * 255, `Oscillator ${n} → ${label}`);
        if (wave[2] && k.pw && shaped) { set(k.pwMode, o.pwmDepth ? S.pwm : S.manual); set(k.pw, Math.abs(o.pwmDepth || o.pulseWidth) * 127); }
        if (w === 'supersaw' && has(k)) { set(k.pwMode, S.manual); if (o.control1 !== undefined) set(k.pw, o.control1 * 127); }
        let semi = (typeof o.coarse === 'number' ? o.coarse : 0) + 12 * (v.octave ?? 0);
        const wanted = semi;
        if (k.feet) { const oct = clamp(semi / 12, -1, 2); const near = k.coarse && Math.abs(semi % 12) && semi > 0 ? Math.floor(semi / 12) : oct; const feet = clamp(near, -1, 2); set(k.feet, 2 + feet); semi -= feet * 12; }
        const [lo, hi] = k.coarse ? k.span : [0, 0];
        const put = clamp(semi, lo, hi);
        if (k.coarse) set(k.coarse, put);
        if (put !== Math.round(semi)) r.approximated.push(`Oscillator ${n} pitch ${wanted} → ${wanted - semi + put}`);
        if (k.fine) set(k.fine, clamp(o.fine ?? 0, -50, 50)); else if (o.fine) r.dropped.push(`Oscillator ${n} fine tune`);
        if (k.pan) set(k.pan, 64 + (typeof o.pan === 'number' ? o.pan * 63 : 0));
      });
    }
    const [modeKey, modes, depthKey] = S.mod;
    const cross = c.mix?.crossMod > 0; const ring = c.mix?.ring > 0; const sync = oscs.some((o) => o.sync);
    set(modeKey, sync ? modes.sync : cross ? modes.cross : ring && modes.ring !== undefined ? modes.ring : modes.off, sync ? 'Sync' : cross ? 'Cross modulation' : ring && modes.ring !== undefined ? 'Ring modulation' : undefined);
    if (depthKey) set(depthKey, cross && !sync ? c.mix.crossMod * 10800 : 0);
    if ((sync && (cross || ring)) || (ring && (cross || modes.ring === undefined))) r.dropped.push('Ring or cross modulation');
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low-pass`);
    if (f.cutoff !== undefined) set(S.cutoff, f.cutoff * 1023, 'Cutoff');
    if (f.resonance !== undefined) set(S.resonance, f.resonance * 1023, 'Resonance');
    if (S.hpf) set(S.hpf, 0);
    if (f.slope && S.slope) { const near = Object.keys(S.slope[1]).map(Number).sort((x, y) => Math.abs(x - f.slope) - Math.abs(y - f.slope))[0]; set(S.slope[0], S.slope[1][near]); if (near !== f.slope) r.approximated.push(`Filter slope -${f.slope} dB → -${near} dB`); }
    if (f.keyTrack !== undefined) set(S.keyTrack, clamp(f.keyTrack * 100, 0, 200), 'Key follow');
    const envInto = (k, e, what) => { for (const x of STAGES) if (e[x] !== undefined) set(`${k}_${x}`, e[x] * 1023); r.mapped.push(what); };
    if (S.filterSelect) set(S.filterSelect, 0); else set(S.filterEnvs[1][1], 0);
    if (f.envDepth !== undefined) set(S.filterEnvs[0][1], f.envDepth * 1023, 'Filter envelope depth');
    if (f.env) envInto(S.filterEnvs[0][0], f.env, 'Filter envelope');
    if (a.env) envInto(S.ampEnv, a.env, 'Amp envelope');
    const shared = S.pitchEnv === S.filterEnvs[0][0]; // one envelope for the filter and the pitch
    for (const k of S.pitchDepth) set(k, (pt.envDepth ?? 0) * 100);
    if (S.pitchSelect) set(S.pitchSelect, 0);
    if (S.pitchDest) set(...S.pitchDest);
    if (pt.envDepth && pt.env) { if (!shared || !f.envDepth) envInto(S.pitchEnv, { sustain: 0, release: 0, ...pt.env }, 'Pitch envelope'); else r.approximated.push('Pitch envelope → the filter\'s envelope'); }
    (c.lfo || []).forEach((l, i) => {
      if (!l) return;
      const o = S.lfo[i]; const k = `lfo${i + 1}`;
      if (!o) { if (pt[k] || f[k] || a[k]) r.dropped.push(`LFO ${i + 1}`); return; }
      const wave = S.lfoWaves.find(([, w]) => w === l.wave) ?? (l.wave === 'saw' ? S.lfoWaves.find(([, w]) => w === 'saw-down') : null) ?? S.lfoWaves[0];
      if (l.wave) { set(o.wave, wave[0], `LFO ${i + 1} wave`); if (wave[1] !== l.wave) r.approximated.push(`LFO ${l.wave} → ${P(o.wave).options.find(([x]) => x === wave[0])?.[1]}`); }
      if (o.sync) set(o.sync, 0);
      if (l.rate !== undefined) set(o.rate, l.rate * 1023, `LFO ${i + 1} rate`);
      if (l.fade !== undefined) set(o.delay, l.fade * 1023);
      for (const x of o.pitch) set(x, Math.abs(pt[k] ?? 0) * 100, pt[k] ? 'Pitch LFO' : undefined);
      if (o.dest) set(o.dest, 0);
      set(o.filter, Math.abs(f[k] ?? 0) * 100, f[k] ? 'Filter LFO' : undefined);
      if (o.amp) set(o.amp, Math.abs(a[k] ?? 0) * o.ampMax, a[k] ? 'Amp LFO' : undefined); else if (a[k]) r.dropped.push('Amp LFO');
    });
    if (a.level !== undefined) set('amp_level', a.level * 127, 'Level');
    if (v.mode) set(S.keyMode, { poly: 0, mono: 1, legato: 1, unison: 2 }[v.mode] ?? 0, 'Key mode');
    if (v.portamento) { set(S.portaMode, v.portamento.on ? 1 : 0, 'Portamento'); if (v.portamento.time !== undefined) set(S.portaTime, v.portamento.time * 1023); }
    if (typeof v.bendUp === 'number') {
      if (S.bendPair) { set(S.bendPair[0], clamp(v.bendUp, 0, 24), 'Bend range'); set(S.bendPair[1], clamp(v.bendDown ?? v.bendUp, 0, 24)); }
      else if (S.bendSteps) { const l = S.bendSteps[1]; const n = l.reduce((b, x, i) => (Math.abs(x - v.bendUp) < Math.abs(l[b] - v.bendUp) ? i : b), 0); set(S.bendSteps[0], n, 'Bend range'); if (l[n] !== v.bendUp) r.approximated.push(`Bend range ${v.bendUp} → ${l[n]}`); }
      else { set(S.bend, clamp(v.bendUp, 0, S.bendMax) * 100, 'Bend range'); if (v.bendUp > S.bendMax) r.approximated.push(`Bend range ${v.bendUp} → ${S.bendMax}`); }
    }
    mfxIn(c, r, mfxTypes, (n) => P('mfx_type').set(d, n), set);
    if (c.velocity?.on || c.controller?.depths) r.dropped.push('Velocity and controller depths');
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}

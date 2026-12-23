// The model tones (JUNO-X, JUNO-106, JUNO-60, SH-101; the others: zencore-osc-translate.js) and the scenes of the Juno-X family <-> the shared synth model
// (core/mainlib/common.js). The ZEN-Core tones themselves: zencore-translate.js.
//
//   modelTranslator({ L, struct, id, mfxTypes, models })  -> { toCommon, fromCommon }      L: the tone's layout (zencore-scene.js); models: the analog models the unit has
//   sceneTranslator({ L, id, count, isKit, nameOf })  -> { toCommon, fromCommon }
//
// A Juno voice reads as up to four oscillators: pulse, sawtooth, sub oscillator (a square an octave down) and noise.
// The exact bytes travel in `extra`, so another unit with the same block restores them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes, placeFeatureReported } from './translate-helpers.js';
import { oscTranslator, mfxOut, mfxIn, SPECS } from './zencore-osc-translate.js';

const FIELDS = {
  MDLSYN0: {
    lfoWave: 'lfo_wave_form', lfoRate: 'lfo_rate', lfoDelay: 'lfo_delay_time', pitchLfo: 'osc1_mod', feet: 'osc1_feet', pw: 'osc1_pulse_width', pwMode: 'osc1_pulse_width_mode',
    pulse: 'osc1_level', saw: 'osc2_level', sub: 'osc3_level', noise: 'noise_level', cutoff: 'filter_freq', resonance: 'filter_reso', filterEnv: 'filter_env_depth', keyTrack: 'filter_key_follow',
    filterLfo: 'filter_mod', level: 'amp_level', ampSelect: 'amp_env_select', gate: 2, env: 'env2', keyMode: 'key_mode', portaMode: 'portamento_mode', portaTime: 'portamento_time', bend: 'bender_pitch_depth',
  },
  MDLJUNOX: {
    lfoWave: 'lfo_wave_form', lfoRate: 'lfo_rate', lfoDelay: 'lfo_delay_time', pitchLfo: 'lfo_pitch_depth', filterLfo: 'lfo_filter_depth', ampLfo: 'lfo_amp_depth', superSaw: 'super_saw_switch', pw: 'pw_pwm_ssaw_detune', pwMode: 'pw_mode',
    pulse: 'pw_level_ssaw_level', saw: 'saw_level', sub: 'sub_osc_level', noise: 'noise_level', coarse: 'pitch', detune: 'osc_detune', cutoff: 'filter_cutoff_freq', resonance: 'filter_resonance', filterEnv: 'filter_env_depth',
    keyTrack: 'filter_key_follow', level: 'amp_level', ampSelect: 'amp_control_select', gate: 1, env: 'env', pitchEnv: 'pitch_env', pitchEnvDepth: 'pitch_env_depth', keyMode: 'key_mode', portaMode: 'portamento_mode', portaTime: 'portamento_time', bend: 'bender_pitch_depth',
  },
};
const LFO_IDS = { SIN: 'sine', SINE: 'sine', TRI: 'triangle', 'SAW-UP': 'saw', 'SAW-DW': 'saw-down', SQR: 'square', 'S&H': 'sample-hold' };
const PWM = 0; const MANUAL = 1; const SH101 = 4;

export function modelTranslator({ L, struct, id, mfxTypes, models = null }) {
  const F = FIELDS[struct] ?? {};
  const family = `roland-zencore-${struct.toLowerCase()}`;
  const P = (key) => L.byKey.get(key);
  const LFOS = !F.lfoWave ? [] : P(F.lfoWave).options.map(([value, label]) => ({ value, label, id: LFO_IDS[label] })).filter((x) => x.id);
  const io = (d, r) => ({
    g: (k) => readParam(d, { ...P(F[k] ?? k), dynamic: undefined }),
    set: (k, v, what) => { const p = P(F[k] ?? k); if (!p || v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, { ...p, options: undefined, dynamic: undefined }, v); if (what) r.mapped.push(what); },
  });

  const others = new Map(Object.entries(SPECS).filter(([k]) => (models ? models.includes(Number(k)) : k === struct)).map(([k, S]) => [k, oscTranslator({ S, io, P, id, family, mfxTypes })]));
  /** The translator of the data's own model, when it is one with separate oscillators. */
  const other = (d) => others.get(models ? String(io(d).g('model')) : struct);

  function toCommon(d) {
    if (other(d)) return other(d).toCommon(d);
    const { g } = io(d);
    const env = (e) => ({ attack: g(`${e}_attack`) / 1023, decay: g(`${e}_decay`) / 1023, sustain: g(`${e}_sustain`) / 1023, release: g(`${e}_release`) / 1023 });
    const octave = F.feet ? clamp(g('feet') - 2, -2, 2) : 0;
    const tune = { ...(F.coarse ? { coarse: g('coarse') } : {}) };
    const osc = [];
    const lv = (k) => g(k) / 255;
    if (g('pulse')) osc.push(F.superSaw && g('superSaw') ? { wave: 'supersaw', level: lv('pulse'), control1: g('pw') / 127, ...tune } : { wave: 'square', level: lv('pulse'), ...(g('pwMode') === MANUAL ? { pulseWidth: g('pw') / 127 } : { pwmDepth: g('pw') / 127 }), ...tune });
    if (g('saw')) osc.push({ wave: 'saw', level: lv('saw'), ...tune });
    if (g('sub')) osc.push({ wave: 'square', level: lv('sub'), coarse: (tune.coarse ?? 0) - 12 });
    if (g('noise')) osc.push({ wave: 'noise', level: lv('noise') });
    if (!osc.length) osc.push({ wave: 'saw', level: 0 });
    const mode = ['poly', 'mono', 'unison', 'mono'][g('keyMode')] ?? 'poly';
    const bend = clamp(g('bend') / 100, 0, 48);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode, portamento: { on: g('portaMode') > 0, time: g('portaTime') / 1023 }, bendUp: bend, bendDown: bend, octave },
      osc, pitch: { lfo1: g('pitchLfo') / 100, envDepth: F.pitchEnv ? g('pitchEnvDepth') / 100 : 0, ...(F.pitchEnv ? { env: env(F.pitchEnv) } : {}), target: 'osc1+2' },
      filter: { type: 'lpf', slope: 24, cutoff: g('cutoff') / 1023, resonance: g('resonance') / 1023, keyTrack: g('keyTrack') / 100, envDepth: g('filterEnv') / 1023, lfo1: g('filterLfo') / 100, env: env(F.env) },
      amp: { level: g('level') / 127, pan: 'off', lfo1: F.ampLfo ? g('ampLfo') / 100 : 0, env: g('ampSelect') === F.gate ? { attack: 0, decay: 0, sustain: 1, release: 0 } : env(F.env) },
      lfo: [{ wave: LFOS.find((x) => x.value === g('lfoWave'))?.id ?? 'triangle', rate: g('lfoRate') / 1023, fade: g('lfoDelay') / 1023 }],
      effects: mfxOut(g, mfxTypes), extra: { family, model: id, tone: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.tone) {
      const b = fromBase64(c.extra.tone);
      const m = models && b.length === d.length ? io(b).g('model') : null;
      const twin = models && !models.includes(m) && { 3: 5, 5: 3 }[m]; // a JUNO-60 tone on a unit with the JUNO-106 only, or the other way
      if (b.length === d.length && (!models || models.includes(m) || models.includes(twin))) {
        d.set(b); r.mapped.push(`all ${d.length} tone bytes (same model)`);
        if (twin) {
          const { g, set } = io(d);
          set('model', twin); set('lfoWave', twin === 3 ? 1 : 0);
          if (twin === 3 && g('pwMode') > MANUAL) set('pwMode', MANUAL);
          r.approximated.push(twin === 3 ? 'JUNO-60 → JUNO-106' : 'JUNO-106 → JUNO-60');
        }
        return { data: d, report: r };
      }
    }
    if (other(d)) return other(d).fromCommon(c, base);
    const { set } = io(d, r);
    const choices = [];
    const [v, f, a, pt] = [c.voice || {}, c.filter || {}, c.amp || {}, c.pitch || {}];
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (oscs.length) {
      for (const k of ['pulse', 'saw', 'sub', 'noise']) set(k, 0);
      if (F.superSaw) set('superSaw', 0);
      const low = Math.max(...oscs.map((o) => (typeof o.coarse === 'number' ? o.coarse : 0)));
      const used = new Set();
      oscs.forEach((o, i) => {
        const w = String(o.wave || 'saw');
        const n = i + 1;
        const level = (o.level ?? 1) * 255;
        const below = (typeof o.coarse === 'number' ? o.coarse : 0) <= low - 12;
        let k = w === 'noise' ? 'noise' : /^(square|pulse)$/.test(w) ? (below ? 'sub' : 'pulse') : w === 'supersaw' && F.superSaw ? 'pulse' : 'saw';
        if (used.has(k) && k === 'pulse') k = 'sub';
        if (used.has(k)) { r.dropped.push(`Oscillator ${n} (${w})`); return; }
        used.add(k);
        set(k, level, `Oscillator ${n} → ${{ pulse: w === 'supersaw' ? 'SUPER SAW' : 'PW', saw: 'SAW', sub: 'SUB', noise: 'NOISE' }[k]}`);
        if (k === 'saw' && w !== 'saw') r.approximated.push(`Wave ${w} → SAW`);
        if (k === 'pulse' && w === 'supersaw') { set('superSaw', 1); if (o.control1 !== undefined) set('pw', o.control1 * 127); }
        else if (k === 'pulse') { const manual = !o.pwmDepth; set('pwMode', manual ? MANUAL : PWM); set('pw', (manual ? o.pulseWidth ?? 0 : Math.abs(o.pwmDepth)) * 127); }
        if (o.fine) r.dropped.push(`Oscillator ${n} fine tune`);
      });
      if (F.coarse) { set('coarse', clamp(low, -12, 12), 'Pitch'); if (Math.abs(low) > 12) r.approximated.push(`Pitch ${low} → ${low > 0 ? '+' : '-'}12`); }
      if (F.feet) set('feet', clamp(2 + Math.round(low / 12) + (v.octave ?? 0), 1, io(d).g('model') === SH101 ? 4 : 3), 'Range');
    }
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low-pass`);
    if (f.cutoff !== undefined) set('cutoff', f.cutoff * 1023, 'Cutoff');
    if (f.resonance !== undefined) set('resonance', f.resonance * 1023, 'Resonance');
    if (f.keyTrack !== undefined) set('keyTrack', clamp(f.keyTrack * 100, 0, 200), 'Key follow');
    if (f.envDepth !== undefined) set('filterEnv', f.envDepth * 1023, 'Filter envelope depth');
    const envInto = (k, e, what) => { for (const x of ['attack', 'decay', 'sustain', 'release']) if (e[x] !== undefined) set(`${k}_${x}`, e[x] * 1023); r.mapped.push(what); };
    const main = f.envDepth && f.env ? f.env : a.env ?? f.env;
    if (main) envInto(F.env, main, 'Envelope');
    if (f.envDepth && f.env && a.env && ['attack', 'decay', 'sustain', 'release'].some((x) => Math.abs((f.env[x] ?? 0) - (a.env[x] ?? 0)) > 0.05)) r.approximated.push('Filter and amp envelopes → one envelope');
    if (a.env) set('ampSelect', !a.env.attack && !a.env.release && a.env.sustain === 1 ? F.gate : 0);
    if (F.pitchEnv) { set('pitchEnvDepth', (pt.envDepth ?? 0) * 100); if (pt.envDepth && pt.env) envInto(F.pitchEnv, { sustain: 0, release: 0, ...pt.env }, 'Pitch envelope'); } else if (pt.envDepth) r.dropped.push('Pitch envelope');
    const l = (c.lfo || [])[0];
    if (l?.wave && (struct === 'MDLJUNOX' || io(d).g('model') === SH101)) { const w = placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', l.wave, struct === 'MDLJUNOX' ? LFOS : LFOS.filter((x) => [1, 4, 7].includes(x.value)), struct === 'MDLJUNOX' ? 'sine' : 'triangle', { apply: (x, val, first) => writeParam(x, P(F.lfoWave), val === null ? readParam(first, P(F.lfoWave)) : val) }); if (w !== null) set('lfoWave', w); }
    if (l?.rate !== undefined) set('lfoRate', l.rate * 1023, 'LFO rate');
    if (l?.fade !== undefined) set('lfoDelay', l.fade * 1023);
    if (pt.lfo1 !== undefined) set('pitchLfo', Math.abs(pt.lfo1) * 100, 'Pitch LFO');
    if (f.lfo1 !== undefined) set('filterLfo', Math.abs(f.lfo1) * 100, 'Filter LFO');
    if (F.ampLfo) set('ampLfo', Math.abs(a.lfo1 ?? 0) * 100); else if (a.lfo1) r.dropped.push('Amp LFO');
    if ((c.lfo || []).length > 1 && (pt.lfo2 || f.lfo2 || a.lfo2)) r.dropped.push('LFO 2');
    if (a.level !== undefined) set('level', a.level * 127, 'Level');
    if (v.mode) set('keyMode', { poly: 0, mono: 1, legato: 1, unison: 2 }[v.mode] ?? 0, 'Key mode');
    if (v.portamento) { set('portaMode', v.portamento.on ? 1 : 0, 'Portamento'); if (v.portamento.time !== undefined) set('portaTime', v.portamento.time * 1023); }
    if (typeof v.bendUp === 'number') set('bend', v.bendUp * 100, 'Bend range');
    if (c.mix?.crossMod || c.mix?.ring || oscs.some((o) => o.sync)) r.dropped.push('Sync, ring and cross modulation');
    mfxIn(c, r, mfxTypes, (n) => P('mfx_type').set(d, n), set);
    if (c.velocity?.on || c.controller?.depths) r.dropped.push('Velocity and controller depths');
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}

/** A scene of `count` parts. isKit(d, i): does part i play a drum kit? nameOf(d, i): the tone's name when it is known. */
export function sceneTranslator({ L, id, count, isKit, nameOf }) {
  const family = `${id}-scene`;
  const g = (d, k) => readParam(d, { ...L.p(k), dynamic: undefined });
  const parts = Array.from({ length: count }, (_, i) => `part${i + 1}_`);
  const s64 = (v) => Math.max(-1, Math.min(1, (v - 64) / 63));
  function toCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: g(d, 'scene_tempo') / 100,
      parts: parts.map((s, i) => ({
        on: !!g(d, `${s}part_switch`) && !g(d, `${s}mute_switch`), channel: g(d, `${s}receive_channel`), program: { bank: g(d, `${s}tone_bank`), number: g(d, `${s}tone`) }, name: nameOf(d, i) ?? undefined,
        level: g(d, `${s}part_level`) / 127, pan: s64(g(d, `${s}part_pan`)), transpose: g(d, `${s}part_coarse_tune`) + 12 * g(d, `${s}part_octave_shift`), fine: g(d, `${s}part_fine_tune`),
        low: g(d, `zone${i + 1}_keyboard_range_lower`), high: g(d, `zone${i + 1}_keyboard_range_upper`), velLow: g(d, `zone${i + 1}_velocity_range_lower`), velHigh: g(d, `zone${i + 1}_velocity_range_upper`), rhythm: isKit(d, i),
      })),
      effects: {
        ...(g(d, 'cho_switch') && g(d, 'cho_type') ? { chorus: { type: 'Chorus', level: g(d, 'cho_level') / 127 } } : {}),
        ...(g(d, 'dly_switch') && g(d, 'dly_type') ? { delay: { type: 'Delay', level: g(d, 'dly_level') / 127 } } : {}),
        ...(g(d, 'rev_switch') && g(d, 'rev_type') ? { reverb: { type: 'Hall', level: g(d, 'rev_level') / 127 } } : {}),
      },
      extra: { family, model: id, scene: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }
  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.scene) { const b = fromBase64(c.extra.scene); if (b.length === d.length) { d.set(b); r.mapped.push('the whole scene (same model)'); return { data: d, report: r }; } }
    const set = (k, v, what) => { writeParam(d, { ...L.p(k), dynamic: undefined }, v); if (what) r.mapped.push(what); };
    const list = (c.parts || []).filter(Boolean);
    // drums go to the drum part, the rest to the others in order
    const drums = list.find((p) => p.rhythm);
    const rest = list.filter((p) => p !== drums);
    const placed = parts.map((_, i) => (i === count - 1 ? drums : rest[i]) ?? null);
    if (rest.length > count - 1) r.dropped.push(`${rest.length - count + 1} part(s) beyond the ${count - 1} tone parts`);
    const together = c.keyMode && c.keyMode !== 'multi';
    placed.forEach((p, i) => {
      const s = parts[i];
      const k = i === count - 1 ? 'Part R' : `Part ${i + 1}`;
      set(`${s}part_switch`, p && p.on !== false ? 1 : 0, p ? k : undefined);
      if (!p) return;
      set(`zone${i + 1}_keyboard_switch`, together || i === 0 ? 1 : 0);
      if (typeof p.channel === 'number') set(`${s}receive_channel`, p.channel & 15, `${k} channel`);
      if (p.level !== undefined) set(`${s}part_level`, p.level * 127, `${k} level`);
      if (typeof p.pan === 'number') set(`${s}part_pan`, 64 + p.pan * 63);
      if (typeof p.transpose === 'number') { set(`${s}part_octave_shift`, 0); set(`${s}part_coarse_tune`, p.transpose, `${k} transpose`); }
      if (typeof p.fine === 'number') set(`${s}part_fine_tune`, p.fine);
      for (const [from, to] of [['low', 'keyboard_range_lower'], ['high', 'keyboard_range_upper'], ['velLow', 'velocity_range_lower'], ['velHigh', 'velocity_range_upper']]) if (typeof p[from] === 'number') set(`zone${i + 1}_${to}`, p[from]);
    });
    if (typeof c.tempo === 'number') set('scene_tempo', c.tempo * 100, 'Tempo');
    if (list.length) r.approximated.push('Tones left to choose: another instrument\'s program numbers do not apply here');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    for (const [k, pre] of [['chorus', 'cho_'], ['delay', 'dly_'], ['reverb', 'rev_']]) if (c.effects?.[k]?.level > 0) { set(`${pre}switch`, 1); set(`${pre}level`, c.effects[k].level * 127, `${k[0].toUpperCase()}${k.slice(1)} level`); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

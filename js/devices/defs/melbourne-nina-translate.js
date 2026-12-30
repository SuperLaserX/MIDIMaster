// Presets of the Nina to and from the shared model (js/core/mainlib/common.js). State A is the sound; a sound from another instrument goes into both
// states, so that Morph changes nothing. Times, rates and cutoff go as the place of the knob: what they are on the unit is not known.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import * as X from './melbourne-nina-protocol.js';

const FAMILY = 'melbourne-nina', { COMMON: C, STATE_A: A, STATE_B: B } = X, unit = (v) => Math.max(0, Math.min(1, v)), ENV = [['attack', 'Attack'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']];
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw', 'saw-down', 'sample-hold'], MODES = ['legato', 'mono', 'poly'], EFFECTS = ['chorus', 'delay', 'reverb'];
const place = (v, n) => Math.min(n - 1, Math.max(0, Math.round((v ?? 0) * n))), round = (v) => Number(v.toFixed(6));

/** The bytes of a preset without the empty end. */
const trim = (d) => { let n = d.length; while (n && !d[n - 1]) n--; return d.subarray(0, n); };
export function toCommon(d) {
  const a = (p) => X.valueOf(d, A, p) ?? 0, c = (p) => X.valueOf(d, C, p) ?? 0, macro = c('~OSC_Mode') === 0.5, fine = (p) => Math.round((a(p) - 0.5) * 1400), octave = (p) => 12 * (place(a(p), 5) - 2), osc = [];
  for (const k of [1, 2]) {
    const level = a(`~Mix_VCO_${k}`), blend = a(`~VCO_${k}_Blend`), pulse = blend >= 0.5; if (level < 0.005) continue;
    osc.push({ wave: pulse ? 'square' : a(`~VCO_${k}_Width`) >= 0.5 ? 'saw' : 'triangle', coarse: octave(`~VCO_${k}_Tune_Octave`) + place(a(`~VCO_${k}_Tune_Semitone`), 12), fine: fine(`~VCO_${k}_Tune_Fine`), level: round(level), control1: round(a(`~VCO_${k}_Width`)), control2: round(blend), ...(k === 2 && a('~Hard_Sync') === 1 ? { sync: true } : {}) });
  }
  if (macro) { const level = a('~Mod_Setting:Macro_Level'); if (level >= 0.005) osc.push({ wave: 'rom:Macro OSC', coarse: octave('~Macro_Osc_Coarse_Tune'), fine: fine('~Macro_Osc_Fine_Tune'), level: round(level), control1: round(a('~Mod_Setting:Macro_Timbre')), control2: round(a('~Mod_Setting:Macro_Colour')) }); } else {
    if (a('~Mix_Wave') >= 0.005) osc.push({ wave: `rom:${X.waveOf(d, A) || 'Wavetable'}`, coarse: octave('~Wave_Tune_Coarse'), fine: fine('~Wave_Tune_Fine'), level: round(a('~Mix_Wave')), control1: round(a('~Wave_Shape')) });
    if (a('~Mix_XOR') >= 0.005) osc.push({ wave: 'noise', level: round(a('~Mix_XOR')) });
  }
  const env = (g) => Object.fromEntries(ENV.map(([k, n]) => [k, round(a(`~${g}_${n}`))])), bytes = trim(d), effects = {}, level = (n) => round(c(`%${n}_Level`));
  if (level('Chorus') >= 0.005) effects.modulation = { type: 'chorus', level: level('Chorus') }; if (level('Delay') >= 0.005) effects.delay = { type: 'delay', time: round(c('%Delay_Time')), feedback: round(c('%Delay_Feedback')), level: level('Delay') }; if (level('Reverb') >= 0.005) effects.reverb = { type: 'reverb', time: round(c('%Reverb_Decay')), level: level('Reverb') };
  const bend = place(c('~Pitch_Bend_Range'), 13), glide = a('~Glide');
  return {
    model: COMMON_MODEL, kind: 'patch', name: X.nameOf(d), voice: { mode: place(c('~Unison'), 12) > 0 ? 'unison' : MODES[place(c('~Legato'), 3)], portamento: { on: glide > 0.005, time: round(glide) }, bendUp: bend, bendDown: bend }, osc,
    filter: { type: 'lpf', slope: 24, cutoff: round(a('~VCF_Cutoff')), resonance: round(a('~VCF_Resonance')), keyTrack: round(2 * a('~Mod_Key_Pitch:Filter_Cutoff') - 1), envDepth: round(2 * a('~VCF_Env_Mod') - 1), env: env('VCF') },
    amp: { level: round(a('~Patch_Volume')), env: env('VCA') }, lfo: [['~LFO_Shape', '~LFO_1_Rate'], ['~LFO_2_Shape', '~LFO_2_Rate']].map(([s, r]) => ({ wave: LFO_WAVES[place(a(s), 6)], rate: round(a(r)) })), ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(bytes), match: hashBytes(bytes) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.sound) {
    const b = fromBase64(c.extra.sound), d = new Uint8Array(X.PATCH_BYTES); if (b.length <= d.length) { d.set(b); if (c.name) X.setName(d, String(c.name).slice(0, X.NAME_ROOM)); r.mapped.push('the whole preset (same family)'); return { data: d, report: r }; }
  }
  const d = base?.length === X.PATCH_BYTES ? Uint8Array.from(base) : X.initPatch(), both = (p, v) => { for (const l of [A, B]) X.setValue(d, l, p, Math.fround(unit(v))); }, common = (p, v) => X.setValue(d, C, p, Math.fround(v));
  X.setName(d, String(c.name ?? '').toUpperCase().replace(/ /g, '_').replace(/[^A-Z0-9_-]/g, '').slice(0, 20) || 'INIT'); r.mapped.push('name'); common('~OSC_Mode', 0); common('~Morph_Value', 0);
  const all = (c.osc ?? []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), osc = all.filter((o) => o.wave !== 'noise');
  if (osc.length > 2) r.approximated.push(`${osc.length} oscillators -> the first two`);
  [1, 2].forEach((k) => {
    const o = osc[k - 1]; both(`~Mix_VCO_${k}`, o ? o.level ?? 1 : 0); if (!o) return;
    const shape = { saw: [1, 0], 'saw-down': [1, 0], supersaw: [1, 0], triangle: [0, 0], sine: [0, 0], 'triangle-mod': [0, 0], square: [0.5, 1], pulse: [0.5, 1] }[o.wave] ?? null; if (!shape || ['sine', 'supersaw', 'triangle-mod'].includes(o.wave)) r.approximated.push(`Osc ${k}: ${o.wave ?? 'its wave'} -> ${shape && !shape[0] ? 'triangle' : 'saw'}`);
    both(`~VCO_${k}_Width`, (shape ?? [1])[0]); both(`~VCO_${k}_Blend`, (shape ?? [0, 0])[1]);
    const want = Number.isFinite(o.coarse) ? o.coarse : o.semitone ?? 0, octave = clamp(Math.floor(want / 12), -2, 2), semi = clamp(want - 12 * octave, 0, 11), cents = o.fine ?? o.cents ?? 0; if (12 * octave + semi !== want) r.approximated.push(`Osc ${k}: ${want} semitones -> ${12 * octave + semi}`);
    both(`~VCO_${k}_Tune_Octave`, (octave + 2) / 5); both(`~VCO_${k}_Tune_Semitone`, semi / 12); both(`~VCO_${k}_Tune_Fine`, 0.5 + cents / 1400); if (cents) r.approximated.push(`Osc ${k}: fine tune`); if (k === 2) both('~Hard_Sync', o.sync ? 1 : 0); r.mapped.push(`Osc ${k}`);
  });
  both('~Mix_Wave', 0); both('~Mix_XOR', noise ? noise.level ?? 0.5 : 0); if (noise) { both('~Noise_Mode', 1 / 68); r.mapped.push('noise'); }
  const f = c.filter ?? {}; if (f.type && f.type !== 'lpf') r.approximated.push(`filter ${f.type} -> low-pass`); both('~VCF_Cutoff', f.cutoff ?? 1); both('~VCF_Resonance', f.resonance ?? 0); both('~VCF_Env_Mod', 0.5 + (f.envDepth ?? 0) / 2); if (f.keyTrack != null) both('~Mod_Key_Pitch:Filter_Cutoff', 0.5 + f.keyTrack / 2); r.mapped.push('cutoff', 'resonance', 'filter envelope depth');
  for (const [g, e, what] of [['VCF', f.env, 'filter'], ['VCA', c.amp?.env, 'amp']]) if (e) for (const [k, n] of ENV) if (e[k] != null) { both(`~${g}_${n}`, e[k]); r.mapped.push(`${what} ${k}`); }
  if (c.amp?.level != null) { both('~Patch_Volume', c.amp.level); r.mapped.push('level'); }
  const v = c.voice ?? {}, mode = MODES.indexOf(v.mode); if (v.mode) { common('~Legato', (mode < 0 ? 2 : mode) / 3); common('~Unison', v.mode === 'unison' ? 3 / 12 : 0); r[v.mode === 'unison' ? 'approximated' : 'mapped'].push(v.mode === 'unison' ? 'unison -> 4 voices' : 'poly mode'); }
  if (v.portamento) { both('~Glide', v.portamento.on ? v.portamento.time ?? 0.3 : 0); r.mapped.push('glide'); } if (v.bendUp != null) { common('~Pitch_Bend_Range', clamp(v.bendUp, 0, 12) / 13); r.mapped.push('bend range'); }
  [].concat(c.lfo ?? []).filter(Boolean).slice(0, 2).forEach((x, i) => {
    const s = { 'saw-up': 3, random: 5 }[x.wave] ?? LFO_WAVES.indexOf(x.wave); both(i ? '~LFO_2_Shape' : '~LFO_Shape', Math.max(0, s) / 6); if (x.rate != null) both(`~LFO_${i + 1}_Rate`, x.rate); r.mapped.push(`LFO ${i + 1}`);
    const to = { pitch: ['OSC_1_Pitch', 'OSC_2_Pitch'], cutoff: ['Filter_Cutoff'], filter: ['Filter_Cutoff'], amp: ['VCA_Level'], pw: ['OSC_1_Width', 'OSC_2_Width'], pan: ['Pan'] }[x.target]; if (!x.depth) return;
    if (to) for (const t of to) both(`~Mod_LFO_${i + 1}:${t}`, 0.5 + x.depth / 2); else r.dropped.push(`LFO ${i + 1} to ${x.target ?? 'its target'}`);
  });
  const fx = c.effects ?? {}, put = (n, e, more = {}) => { common(`%${n}_Level`, unit(e?.level ?? (e ? 0.5 : 0))); if (!e) return; common('%FX_Type_Select', EFFECTS.indexOf(n.toLowerCase()) / 3); for (const [p, x] of Object.entries(more)) if (x != null) common(`%${p}`, unit(x)); r.approximated.push(`${n.toLowerCase()}`); };
  const m = fx.modulation; if (m && !/chorus/i.test(m.type ?? 'chorus')) r.dropped.push(`effect: ${m.type}`); put('Chorus', m && /chorus/i.test(m.type ?? 'chorus') ? m : null); put('Reverb', fx.reverb, { Reverb_Decay: fx.reverb?.time }); put('Delay', fx.delay, { Delay_Time: fx.delay?.time, Delay_Feedback: fx.delay?.feedback });
  return { data: d, report: tidy(r) };
}

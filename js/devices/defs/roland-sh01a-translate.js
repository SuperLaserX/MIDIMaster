// The patches of the SH-01A in the shared sound model (core/mainlib/common.js). docs/devices/roland-sh01a.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'roland-sh01a', num = Number.isFinite;
const LFO = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'random'], WAVE = { 'saw-down': 2, 'saw-up': 2, ...Object.fromEntries(LFO.map((w, i) => [w, i])) };
const BEND = 20; // units of BENDER VCO for a semitone: an estimate, 240 for the octave the panel shows

export function sh01aTranslator(t) {
  const { get } = paramIO(t.params);

  function toCommon(d) {
    const g = (k) => get(d, k), u = (k) => g(k) / 255, coarse = 12 * (g('VcoRange') - 3), env = { attack: u('EnvAttack'), decay: u('EnvDecay'), sustain: u('EnvSustain'), release: u('EnvRelease') }, pwm = g('VcoPwmSource');
    const osc = [], add = (key, o) => { if (g(key)) osc.push({ ...o, level: u(key) }); };
    add('MixPwmLevel', { wave: 'square', coarse, fine: 0, pulseWidth: pwm ? 0.5 : 0.5 - 0.45 * u('VcoPulseWidth'), ...(pwm === 1 ? { pwmDepth: u('VcoPulseWidth') } : {}) });
    add('MixSawLevel', { wave: 'saw', coarse, fine: 0 }); add('MixSubLevel', { wave: 'square', coarse: coarse - (g('MixSubType') === 1 ? 12 : 24), fine: 0, pulseWidth: g('MixSubType') === 2 ? 0.25 : 0.5 }); add('MixNoiseLevel', { wave: 'noise' });
    const bend = clamp(g('BendDepthVco') / BEND, 0, 12), mode = g('PortamentoMode');
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', osc, pitch: { lfo1: u('VcoModDepth') },
      voice: { mode: ['mono', 'unison', 'poly', 'poly'][g('AsgnMode')], portamento: { on: mode < 2 && g('PortamentoTime') > 0, time: u('PortamentoTime') }, bendUp: bend, bendDown: bend },
      filter: { type: 'lpf', slope: 24, cutoff: u('VcfCutoff'), resonance: u('VcfResonance'), envDepth: u('VcfEnvDepth'), lfo1: u('VcfModDepth'), keyTrack: u('VcfKeyFollow'), env },
      amp: { level: 1, env: g('VcaEnvMode') ? env : { attack: 0, decay: 0, sustain: 1, release: 0 } }, lfo: [{ wave: LFO[g('LfoWaveform')], rate: u('LfoRate') }],
      extra: { family: FAMILY, model: FAMILY, patch: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === t.size) { r.mapped.push('the whole patch'); return { data: mine, report: r }; }
    const d = base?.length === t.size ? Uint8Array.from(base) : t.init(), { set: write } = paramIO(t.params, r), set = (k, v, what) => write(d, k, v, what || undefined);
    const u = (k, v, what) => { if (num(v)) set(k, clamp(255 * v, 0, 255), what); }, pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + (Number(o.fine) || 0) / 100;
    const all = (c?.osc ?? []).filter((o) => o?.wave && o.level !== 0), noise = (o) => /^noise$|white|pink/i.test(o.wave), tones = all.filter((o) => !noise(o)).sort((a, b) => (b.level ?? 1) - (a.level ?? 1));
    if (all.length) {
      for (const k of ['MixPwmLevel', 'MixSawLevel', 'MixSubLevel', 'MixNoiseLevel']) set(k, 0);
      const pulse = (o) => /squ|puls/i.test(o.wave), root = tones[0] ? pitchOf(tones[0]) : 0, oct = Math.round(root / 12);
      set('VcoRange', clamp(oct + 3, 0, 5), tones[0] && 'pitch'); if (Math.abs(root - 12 * oct) > 0.02 || oct < -3 || oct > 2) r.approximated.push('the pitch to the octave');
      const used = {};
      for (const o of tones) {
        const away = Math.round((pitchOf(o) - root) / 12), key = away < 0 && pulse(o) ? 'MixSubLevel' : pulse(o) ? 'MixPwmLevel' : 'MixSawLevel';
        if (used[key]) { r.dropped.push('an oscillator'); continue; }
        used[key] = 1; u(key, o.level ?? 0.8, 'oscillator levels');
        if (key === 'MixSubLevel') { set('MixSubType', away === -1 ? 1 : num(o.pulseWidth) && Math.min(o.pulseWidth, 1 - o.pulseWidth) < 0.35 ? 2 : 0, 'sub oscillator'); continue; }
        if (away) r.approximated.push('two pitches as one oscillator'); if (Math.abs(pitchOf(o) - root - 12 * away) > 0.02) r.approximated.push('detuning');
        if (key === 'MixPwmLevel') { if (o.pwmDepth) { set('VcoPwmSource', 1); u('VcoPulseWidth', Math.abs(o.pwmDepth), 'pulse width modulation'); } else { set('VcoPwmSource', 0); u('VcoPulseWidth', num(o.pulseWidth) ? Math.min(1, (0.5 - Math.min(o.pulseWidth, 1 - o.pulseWidth)) / 0.45) : 0, 'pulse width'); } }
        else if (!/^saw/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as saw`);
        if (o.sync) r.dropped.push('oscillator sync');
      }
      const n = all.find(noise); if (n || c.mix?.noise) u('MixNoiseLevel', n ? n.level ?? 0.5 : c.mix.noise, 'noise');
      if (c.mix?.ring) r.dropped.push('ring modulation'); if (c.mix?.crossMod) r.dropped.push('cross modulation');
    }
    const f = c?.filter, a = c?.amp, p = c?.pitch, v = c?.voice, l = c?.lfo?.[0], e = a?.env ?? f?.env;
    if (f) {
      u('VcfCutoff', f.cutoff, 'filter cutoff'); u('VcfResonance', f.resonance, 'resonance'); u('VcfModDepth', Math.abs(f.lfo1 ?? 0), f.lfo1 && 'LFO to the filter');
      if (num(f.keyTrack)) u('VcfKeyFollow', Math.max(0, f.keyTrack), 'filter key track');
      if (num(f.envDepth)) { u('VcfEnvDepth', Math.max(0, f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.dropped.push('negative filter envelope'); }
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (f.lowCut) r.dropped.push('the high-pass filter');
    }
    if (e) { u('EnvAttack', e.attack, 'envelope'); u('EnvDecay', e.decay); u('EnvSustain', e.sustain ?? 1); u('EnvRelease', e.release ?? 0); if (f?.env && a?.env && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((f.env[k] ?? 0) - (a.env[k] ?? 0)) > 0.05)) r.approximated.push('one envelope for filter and amplifier'); }
    if (a) { set('VcaEnvMode', 1); if (a.lfo1) r.dropped.push('LFO to the volume'); }
    if (p) { u('VcoModDepth', Math.abs(p.lfo1 ?? 0), p.lfo1 && 'LFO to the pitch'); if (p.envDepth) r.dropped.push('pitch envelope'); }
    if (l) { u('LfoRate', l.rate, 'LFO speed'); if (l.wave) { set('LfoWaveform', WAVE[l.wave] ?? 1, 'LFO waveform'); if (WAVE[l.wave] === undefined) r.approximated.push(`LFO ${l.wave} as triangle`); } if (l.fade) r.dropped.push('LFO fade'); }
    if (v) {
      if (v.mode) set('AsgnMode', { mono: 0, legato: 0, unison: 1, poly: 2 }[v.mode] ?? 2, 'voice mode'); if (v.portamento) { set('PortamentoMode', v.portamento.on ? 0 : 2, v.portamento.on && 'portamento'); if (v.portamento.on) u('PortamentoTime', v.portamento.time ?? 0.3); }
      if (num(v.bendUp)) { set('BendDepthVco', clamp(BEND * v.bendUp, 0, 240)); r.approximated.push('the bend range'); }
    }
    for (const [k, x] of Object.entries(c?.effects ?? {})) if (x?.level) r.dropped.push(x.type ? `${k}: ${x.type}` : k);
    if (Object.values(c?.velocity?.on === false ? {} : c?.velocity?.depths ?? {}).some(Boolean)) r.dropped.push('velocity');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

// 1010music nanobox Lemondrop and Fireball presets <-> the shared synth model (core/mainlib/common.js). The first two oscillators play a WAV
// file of the card (grains, wavetables), the third is an analog style wave: a sound of another instrument gets its first plain wave there, and
// the others only when the open card has a file with a name like theirs. A preset comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVES = ['saw', 'triangle', 'square', 'sine', 'noise'], WAVE_FROM = { saw: 0, 'saw-up': 0, 'saw-down': 0, supersaw: 0, triangle: 1, 'triangle-mod': 1, square: 2, pulse: 2, sine: 3, noise: 4 };
const FILTERS = ['lpf', 'hpf', 'bpf', 'notch'];
const LFOS = ['saw-down', 'saw', 'triangle', 'triangle', 'sine', 'sine', 'square', 'square', 'random'], LFO_FROM = { 'saw-down': 0, saw: 1, 'saw-up': 1, triangle: 2, sine: 4, square: 6, pulse: 6, 'sample-hold': 8, random: 8 };
export const waveName = (path) => path.replace(/^.*[\\/]/, '').replace(/\.wav$/i, '');

export function nanoTranslator({ F, P, family, unit }) {
  const S = (k) => F.slot(k);
  function toCommon(d) {
    const g = (k, n) => F.get(d, S(k), n), u = (k, n) => g(k, n) / 1000, mod = (k, src, dest) => { const l = F.mods(d, S(k)).filter((m) => m.src === src && m.dest === dest); return l.length ? Math.max(-1, Math.min(1, l.reduce((a, m) => a + m.amount, 0) / 1000)) : 0; };
    const env = (k) => ({ attack: u(k, 'envattack'), decay: u(k, 'envdecay'), sustain: u(k, 'envsus'), release: u(k, 'envrel') });
    const osc = ['osc1', 'osc2', 'osc3'].map((k) => {
      const semi = g(k, 'pitch') / 1000, coarse = Math.trunc(semi), file = F.fileOf(d, S(k));
      return { on: g(k, 'level') > 0 && (k === 'osc3' || file !== ''), wave: k === 'osc3' ? WAVES[g(k, 'waveform')] ?? 'saw' : `sample:${waveName(file)}`, coarse, fine: Math.round((semi - coarse) * 100), level: u(k, 'level'), ...(k === 'osc3' ? { pulseWidth: u(k, 'dutycyc') } : F.has(S(k), 'wavepos') ? { control1: g(k, 'wavepos') / 255 } : {}) };
    });
    const fx = (k) => F.typeOf(d, S(k)), on = g('filt1', 'filtenable') !== 0, file = F.writePreset(d), bend = g('main', 'midibend');
    return {
      model: COMMON_MODEL, kind: 'patch', name: F.presetName(d), voice: { mode: 'poly', bendUp: bend, bendDown: bend }, osc,
      pitch: { lfo1: mod('osc3', 'lfo1', 'pitch'), envDepth: mod('osc3', 'env2', 'pitch') },
      ...(on ? { filter: { type: FILTERS[g('filt1', 'filtertype')], cutoff: u('filt1', 'cutoff'), resonance: u('filt1', 'res'), envDepth: mod('filt1', 'env2', 'cutoff'), lfo1: mod('filt1', 'lfo1', 'cutoff'), lfo2: mod('filt1', 'lfo2', 'cutoff'), keyTrack: mod('filt1', 'key', 'cutoff'), env: env('env2') } } : {}),
      amp: { level: 1, env: env('env1') },
      lfo: ['lfo1', 'lfo2'].map((k) => ({ wave: LFOS[g(k, 'lfowave')], rate: u(k, 'lforate'), fade: 0 })).map((l, i) => (g(['lfo1', 'lfo2'][i], 'lfobeatsync') ? { wave: l.wave } : l)),
      velocity: { on: g('env1', 'velamount') !== 0, depths: { level: g('env1', 'velamount') / 1000 } },
      effects: {
        modulation: { type: { flangerdist: 'flanger', chorus: 'chorus', phaser: 'phaser' }[fx('fx1')], level: fx('fx1') === 'flangerdist' ? u('fx1', 'flangeamount') : u('fx1', 'amount') },
        ...(fx('fx2') === 'delay' ? { delay: { type: 'delay', time: u('fx2', 'delay'), feedback: u('fx2', 'feedback'), level: u('fx2', 'amount') } } : { reverb: { type: 'reverb', time: u('fx2', 'decay'), level: u('fx2', 'amount') } }),
      },
      extra: { family, model: family, preset: toBase64(file), match: hashBytes(file) },
    };
  }

  function fromCommon(c, _base) {
    const r = emptyReport(), name = String(c?.name ?? 'New Preset');
    if (c?.extra?.family === family && c.extra.preset) { r.mapped.push('the whole preset (the WAV files stay on their card)'); return { data: F.readPreset(fromBase64(c.extra.preset), name), report: r }; }
    const d = F.newPreset(name), put = (k, n, v, what) => { F.put(d, S(k), n, v); if (what) r.mapped.push(what); };
    const U = (k, n, x, what) => { if (num(x)) put(k, n, clamp(x * 1000, 0, 1000), what); };
    const mod = (k, src, dest, x, what) => { if (!num(x) || !x) return; const m = F.mods(d, S(k)).length, slot = F.mods(d, S(k)).filter((y) => y.dest === dest).length; if (slot > 2) return void r.dropped.push(what); F.writeMod(d, S(k), m, { src, dest, slot, chan: 0, cc: 0, amount: clamp(x * 1000, -1000, 1000) }); r.mapped.push(what); };
    const pitch = (k, o) => { const semi = (typeof o.coarse === 'number' ? o.coarse : 0) + (o.fine || 0) / 100; put(k, 'pitch', clamp(semi * 1000, -24000, 24000)); if (Math.abs(semi) > 24) r.approximated.push('Oscillator pitch: 24 semitones at most'); };
    const env = (k, e, what) => { if (!e) return; U(k, 'envattack', e.attack); U(k, 'envdecay', e.decay); U(k, 'envsus', e.sustain); U(k, 'envrel', e.release); r.mapped.push(what); };
    for (const k of ['osc1', 'osc2']) { F.setFile(d, S(k), ''); put(k, 'level', 0); } put('osc3', 'level', 0);
    const list = (c.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), plain = list.find((o) => WAVE_FROM[o.wave] !== undefined && o.wave !== 'noise') ?? list.find((o) => o.wave === 'noise');
    if (plain) { put('osc3', 'waveform', WAVE_FROM[plain.wave]); (WAVES.includes(plain.wave) ? r.mapped : r.approximated).push(`Oscillator ${plain.wave}`); U('osc3', 'level', plain.level ?? 1); pitch('osc3', plain); if (num(plain.pulseWidth)) U('osc3', 'dutycyc', plain.pulseWidth); }
    const free = ['osc1', 'osc2'], names = P.waveList().map(waveName);
    for (const o of list) {
      if (o === plain) continue; const w = String(o.wave ?? '').replace(/^(rom|sample):/, ''), i = nearestName(w, names), k = i >= 0 ? free.shift() : null;
      if (!k) { r.dropped.push(`Oscillator ${w}${i < 0 ? ': no WAV file like it on the open card' : ''}`); continue; }
      P.choose(d, S(k), P.waveList()[i]); U(k, 'level', o.level ?? 1); pitch(k, o); if (F.has(S(k), 'wavepos') && num(o.control1)) put(k, 'wavepos', clamp(o.control1 * 255, 0, 255));
      (names[i].toLowerCase() === w.toLowerCase() ? r.mapped : r.approximated).push(`Oscillator ${w} as ${names[i]}`);
    }
    if (!plain && free.length === 2 && list.length) { put('osc3', 'level', 1000); put('osc3', 'waveform', 0); r.approximated.push('A saw in place of its oscillators'); }
    if (c.mix?.ring) r.dropped.push('Ring modulation'); if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const v = c.voice ?? {}; if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode}`); if (v.portamento?.on) r.dropped.push('Portamento');
    if (num(v.bendUp)) { put('main', 'midibend', clamp(Math.abs(v.bendUp), 1, 12)); (Math.abs(v.bendUp) > 12 || !v.bendUp ? r.approximated : r.mapped).push('Bend range'); }
    const f = c.filter; if (f) {
      const t = FILTERS.indexOf(f.type ?? 'lpf'); put('filt1', 'filtenable', 1); put('filt1', 'filtertype', Math.max(0, t)); (t < 0 ? r.approximated : r.mapped).push(`Filter ${f.type ?? 'lpf'}`);
      U('filt1', 'cutoff', f.cutoff, 'Cutoff'); U('filt1', 'res', f.resonance, 'Resonance'); env('env2', f.env, 'Filter envelope (ENV2)');
      mod('filt1', 'env2', 'cutoff', f.envDepth, 'Envelope to cutoff'); mod('filt1', 'lfo1', 'cutoff', f.lfo1, 'LFO to cutoff'); mod('filt1', 'lfo2', 'cutoff', f.lfo2, 'LFO 2 to cutoff');
      if (num(f.keyTrack) && f.keyTrack) { if (F.mods(d, S('filt1')).filter((m) => m.dest === 'cutoff').length < 3) mod('filt1', 'key', 'cutoff', f.keyTrack, 'Keys to cutoff'); else r.dropped.push('Keys to cutoff'); }
    }
    env('env1', c.amp?.env ?? f?.env, 'Amplifier envelope (ENV1)'); if (c.amp?.pan && c.amp.pan !== 'off') r.dropped.push('Pan');
    mod('osc3', 'lfo1', 'pitch', c.pitch?.lfo1, 'LFO to pitch'); mod('osc3', 'env2', 'pitch', c.pitch?.envDepth, 'Envelope to pitch');
    (c.lfo ?? []).forEach((l, i) => { if (!l) return; if (i > 1) return void r.dropped.push(`LFO ${i + 1}`); const k = `lfo${i + 1}`; if (l.wave) { put(k, 'lfowave', LFO_FROM[l.wave] ?? 2); (LFO_FROM[l.wave] === undefined ? r.approximated : r.mapped).push(`LFO ${l.wave}`); } U(k, 'lforate', l.rate, 'LFO rate'); if (l.fade) r.dropped.push('LFO fade'); });
    const lev = c.velocity?.depths?.level ?? c.velocity?.depths?.amp; if (num(lev)) put('env1', 'velamount', c.velocity.on === false ? 0 : clamp(lev * 1000, -1000, 1000), 'Level by velocity');
    for (const [key, e] of Object.entries(c.effects ?? {})) {
      if (!e || !((e.level ?? 0) > 0)) continue; const kind = effectKind(e.type || key) ?? (key === 'modulation' ? null : key);
      if (['flanger', 'chorus', 'phaser'].includes(kind)) { F.setType(d, S('fx1'), kind === 'flanger' ? 'flangerdist' : kind); U('fx1', kind === 'flanger' ? 'flangeamount' : 'amount', e.level); r.mapped.push(`Effect ${kind}`); }
      else if (['delay', 'reverb'].includes(kind) && !r.mapped.some((x) => /^Effect (delay|reverb)/.test(x))) { F.setType(d, S('fx2'), kind); U('fx2', 'amount', e.level); if (kind === 'delay') { if (num(e.time)) { F.put(d, S('fx2'), 'dealybeatsync', 0); U('fx2', 'delay', e.time); } U('fx2', 'feedback', e.feedback); } else U('fx2', 'decay', e.time); r.mapped.push(`Effect ${kind}`); }
      else r.dropped.push(`Effect ${e.type || key}`);
    }
    void unit; return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

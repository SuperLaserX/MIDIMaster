// The patches of the SYSTEM-1 and SYSTEM-1m in the shared sound model (core/mainlib/common.js). docs/devices/roland-system1.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'roland-system1', num = Number.isFinite;
const LFO = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'random'];
/** The twelve waves: EXTEND A, then B. The ones only this instrument has go by a name of their own. */
const WAVES = ['saw', 'square', 'triangle', 'supersaw', 'square', 'triangle', 'system1:noise-saw', 'system1:logic', 'system1:fm', 'system1:fm-sync', 'system1:vowel', 'system1:cb'];
/** A wave of the model as one of the twelve: [index, exact]. */
function waveOf(o) {
  const w = String(o.wave || 'saw'), own = WAVES.indexOf(w);
  if (own >= 0) return [own, true];
  if (w === 'pulse') return [1, true];
  if (w === 'sine') return [2, false];
  if (w === 'triangle-mod') return [5, false];
  if (/vow|form/i.test(w)) return [10, false];
  if (/fm|feedback|metal|bell/i.test(w)) return [8, false];
  return [/squ|puls/i.test(w) ? 1 : /tri|sin/i.test(w) ? 2 : 0, false];
}
const bi = (v) => clampTo((v - 128) / 127), clampTo = (v) => Math.max(-1, Math.min(1, v)), biBack = (v) => 128 + 127 * v;

export function system1Translator(params, { id, size, init, nameOf, setName }) {
  const { get: read } = paramIO(params);

  function toCommon(d) {
    const g = (k) => read(d, k), u = (k) => g(k) / 255, env = (k) => ({ attack: u(`${k}a`), decay: u(`${k}d`), sustain: u(`${k}s`), release: u(`${k}r`) });
    const osc = [1, 2].map((n) => {
      const w = g(`wave${n}`) + 6 * g(`extend${n}`), pulse = w === 1 ? (g(`mod${n}`) ? { pulseWidth: 0.5, pwmDepth: u(`color${n}`) } : { pulseWidth: 0.5 - 0.45 * u(`color${n}`) }) : {};
      return { wave: WAVES[w], coarse: 12 * (g(`range${n}`) - 3) + (n === 2 ? g('coarse2') : 0), fine: n === 2 ? 50 * bi(g('fine2')) : 0, control1: u(`color${n}`), level: u(`mix${n}`), ...pulse, ...(n === 2 ? { sync: g('sync') === 1 } : {}) };
    });
    if (g('sub')) osc.push({ wave: 'square', coarse: osc[0].coarse - (g('subType') ? 12 : 24), level: u('sub') });
    if (g('noise')) osc.push({ wave: 'noise', level: u('noise') });
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim(), osc, mix: { crossMod: u('xmod'), ring: g('ring') },
      pitch: { lfo1: bi(g('lfoPitch')), envDepth: bi(g('pitchEnv')), env: { attack: u('pa'), decay: u('pd') }, target: 'osc1+2' },
      voice: { mode: ['poly', g('legato') ? 'legato' : 'mono', 'unison'][g('mono')] ?? 'poly', portamento: { on: g('porta') > 0, time: u('porta') }, bendUp: g('bend') + 1, bendDown: g('bend') + 1 },
      filter: { type: 'lpf', slope: g('slope') ? 12 : 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: bi(g('filterKey')), envDepth: bi(g('filterEnv')), lfo1: bi(g('lfoFilter')), env: env('f'), ...(g('hpf') ? { lowCut: u('hpf') } : {}) },
      amp: { level: g('levelOn') ? Math.min(1, g('level') / 128) : 1, lfo1: bi(g('lfoAmp')), env: env('a') },
      lfo: [{ wave: LFO[g('lfoWave')], rate: u('lfoRate'), fade: u('lfoFade') }],
      effects: { delay: { type: 'Delay', level: u('delay'), time: u('delayTime') }, reverb: { type: 'Reverb', level: u('reverb') }, ...(g('crusher') ? { modulation: { type: 'Bit crusher', level: u('crusher') } } : {}) },
      extra: { family: FAMILY, model: id, patch: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === size) { r.mapped.push('the whole patch'); return { data: mine, report: r }; }
    let d = base?.length === size ? Uint8Array.from(base) : init();
    const { set: put } = paramIO(params, r);
    const set = (k, v, what) => put(d, k, v, what || undefined), u = (k, v, what) => { if (num(v)) set(k, clamp(255 * v, 0, 255), what); }, b = (k, v, what) => { if (num(v)) set(k, clamp(biBack(v), 0, 255), what); };
    const env = (k, e, what) => { if (e) { u(`${k}a`, e.attack, what); u(`${k}d`, e.decay); u(`${k}s`, e.sustain ?? 0); u(`${k}r`, e.release ?? 0); } };
    const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
    const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0);
    if (list.length) oscillators();

    function oscillators() {
      const noises = list.filter((o) => /^noise$|white|pink/i.test(o.wave)), tones = list.filter((o) => !noises.includes(o)).sort((x, y) => (y.level ?? 1) - (x.level ?? 1));
      const lead = tones[0];
      // a plain square an octave or two below the first oscillator is the sub oscillator
      const below = (o) => pitchOf(lead) - pitchOf(o), low = tones.length > 2 ? tones.slice(1).reverse().find((o) => o.wave === 'square' && [12, 24].includes(below(o))) : null;
      const pair = tones.filter((o) => o !== low).slice(0, 2).sort((x, y) => list.indexOf(x) - list.indexOf(y));
      for (const k of ['mix1', 'mix2', 'sub', 'noise', 'xmod', 'ring', 'sync', 'coarse2']) set(k, 0);
      for (const n of [1, 2]) { set(`mod${n}`, 0); set(`color${n}`, 0); }
      set('fine2', 128);
      pair.forEach((o, i) => {
        const n = i + 1, [w, exact] = waveOf(o);
        set(`extend${n}`, w > 5 ? 1 : 0); set(`wave${n}`, w % 6, `oscillator ${n}`); if (!exact) r.approximated.push(`waveform ${o.wave} as ${WAVES[w].replace('system1:', '')}`);
        if (w === 1) { const moves = Math.abs(o.pwmDepth || 0), width = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5; set(`mod${n}`, moves ? 1 : 0); u(`color${n}`, moves || (0.5 - width) / 0.45, (moves || width < 0.5) && 'pulse width'); } else if (exact && num(o.control1)) u(`color${n}`, o.control1); else if (o.pwmDepth) r.dropped.push('pulse width modulation');
        const at = pitchOf(o), oct = clamp(at / 12, -3, 2), rest = at - 12 * oct;
        set(`range${n}`, oct + 3, 'pitch');
        if (n === 2) { set('coarse2', clamp(rest, -11, 11)); if (Math.abs(rest) > 11) r.approximated.push('the pitch of the second oscillator'); const fine = (Number(o.fine) || 0) - (Number(pair[0].fine) || 0); b('fine2', clampTo(fine / 50), fine && 'fine tuning'); } else if (rest) r.approximated.push('the pitch of the first oscillator to the octave');
        u(`mix${n}`, o.level ?? 0.8, 'oscillator levels');
      });
      if (low) { set('subType', below(low) === 12 ? 1 : 0); u('sub', low.level ?? 0.7, 'sub oscillator'); }
      const more = tones.length - pair.length - (low ? 1 : 0); if (more > 0) r.dropped.push(more === 1 ? 'a third oscillator' : `${more} more oscillators`);
      if (noises.length) { u('noise', noises[0].level ?? 0.5, 'noise'); set('noiseType', /pink/i.test(noises[0].wave) ? 0 : 1); }
      if (!noises.length && c.mix?.noise) u('noise', c.mix.noise, 'noise');
      if (!low && c.mix?.sub) u('sub', c.mix.sub, 'sub oscillator');
      if (num(c.mix?.balance) && pair.length > 1) { const l = Math.max(pair[0].level ?? 1, pair[1].level ?? 1); u('mix1', l * Math.min(1, 1 - c.mix.balance)); u('mix2', l * Math.min(1, 1 + c.mix.balance)); }
      const sync = pair.some((o) => o.sync); set('sync', sync ? 1 : 0, sync && 'oscillator sync');
      if (c.mix?.ring) set('ring', 1, 'ring modulation'); if (c.mix?.crossMod) u('xmod', c.mix.crossMod, 'cross modulation');
    }

    const f = c.filter, p = c.pitch, l = c.lfo?.[0], v = c.voice;
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); b('filterKey', f.keyTrack, 'filter key follow'); b('filterEnv', f.envDepth, 'filter envelope depth'); b('lfoFilter', f.lfo1 ?? 0, f.lfo1 && 'LFO to the filter');
      if (f.slope) set('slope', f.slope < 18 ? 1 : 0); env('f', f.env, 'filter envelope'); u('hpf', f.lowCut ?? 0, f.lowCut && 'high-pass filter');
      if (f.type === 'hpf') { u('hpf', f.cutoff, 'high-pass filter'); set('cutoff', 255); } else if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    }
    if (p) { b('lfoPitch', p.lfo1 ?? 0, p.lfo1 && 'LFO to the pitch'); b('pitchEnv', p.envDepth ?? 0, p.envDepth && 'pitch envelope'); u('pa', p.env?.attack); u('pd', p.env?.decay); if (p.target === 'osc2' && (p.lfo1 || p.envDepth)) r.approximated.push('pitch modulation of both oscillators'); }
    if (c.amp) { if (num(c.amp.level)) { set('levelOn', 1); set('level', clamp(128 * c.amp.level, 0, 255), 'level'); } b('lfoAmp', c.amp.lfo1 ?? 0, c.amp.lfo1 && 'LFO to the volume'); env('a', c.amp.env, 'amplifier envelope'); }
    if (l) {
      set('tempoSync', 0); u('lfoRate', l.rate, 'LFO speed'); u('lfoFade', l.fade ?? 0);
      if (l.wave) { const i = LFO.indexOf(l.wave), w = i >= 0 ? i : { 'saw-down': 2, 'sample-glide': 5 }[l.wave] ?? 1; set('lfoWave', w, 'LFO waveform'); if (i < 0) r.approximated.push(`LFO ${l.wave} as ${LFO[w]}`); }
    }
    if (c.lfo?.[1] && [p, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
    if (c.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity');
    if (v) {
      if (v.mode) { set('mono', { mono: 1, legato: 1, unison: 2 }[v.mode] ?? 0, 'voice mode'); set('legato', v.mode === 'legato' ? 1 : 0); }
      if (v.portamento) set('porta', v.portamento.on ? clamp(255 * (v.portamento.time ?? 0.3), 1, 255) : 0, v.portamento.on && 'portamento');
      if (num(v.bendUp)) { set('bend', clamp(v.bendUp, 1, 24) - 1, 'bend range'); if (num(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('bend range the same up and down'); }
    }
    if (c.effects) {
      const got = {};
      for (const [k, x] of Object.entries(c.effects)) {
        if (!x?.level) continue;
        const type = x.type || '', to = k === 'delay' || /delay|echo/i.test(type) ? 'delay' : k === 'reverb' || /reverb|hall|room|plate/i.test(type) ? 'reverb' : /crush|lo-?fi|distort|overdrive/i.test(type) ? 'crusher' : null;
        if (to && !got[to]) got[to] = x; else r.dropped.push(type ? `${k}: ${type}` : k);
      }
      for (const k of ['delay', 'reverb', 'crusher']) u(k, got[k]?.level ?? 0, got[k] && (k === 'crusher' ? 'distortion' : k));
      u('delayTime', got.delay?.time);
    }
    if (c.name != null) { d = setName(d, String(c.name).replace(/[^ -~]/g, '').slice(0, 16)); r.mapped.push('name'); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

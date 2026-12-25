// The patches of the SE-02 in the shared sound model (core/mainlib/common.js). docs/devices/roland-se02.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';
import { LFO_WAVES } from './roland-se02-data.js';

const FAMILY = 'roland-se02', num = Number.isFinite, clampTo = (v) => Math.max(-1, Math.min(1, v));
const bi = (v) => clampTo((v - 128) / 127), FINE = 7 * 100 / 127; // FINE: 7 semitones each way, in cents a step
/** Pulse widths of the square, the wide and the narrow pulse (Owner's Manual); the figures are an estimate. */
const WIDTHS = [0.5, 0.3, 0.12];
const LFO = { 'sample & hold': 'sample-hold', 'reverse saw': 'saw-up' };

export function se02Translator(params, { id, size, init, nameOf, setName }) {
  const { get: read } = paramIO(params);

  function toCommon(d) {
    const g = (k) => read(d, k), u = (k) => g(k) / 255, rel = g('rel'), env = (k, own) => ({ attack: u(`${k}a`), decay: u(`${k}d`), sustain: u(`${k}s`), release: own ? u(`${k}d`) : 0 });
    const wave = (n) => { const w = g(`wave${n}`); return w >= 3 ? { wave: 'square', pulseWidth: WIDTHS[w - 3], ...(n < 3 && g('pwmDepth') ? { pwmDepth: g('pwmDepth') / 127 } : {}) } : { wave: ['triangle', n === 3 ? 'saw' : 'se02:triangle-saw', 'saw'][w] }; };
    const osc = [1, 2, 3].map((n) => ({ ...wave(n), coarse: 12 * (g(`range${n}`) - 3), fine: n > 1 ? (g(`fine${n}`) - 128) * FINE : 0, level: u(`mix${n}`), ...(n === 2 ? { sync: g('sync') === 1 } : {}), ...(n === 3 && !g('kybd') ? { keyTrack: 0 } : {}) }));
    if (g('noise')) osc.push({ wave: 'noise', level: u('noise') });
    const type = g('glideType');
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim(), osc, mix: { crossMod: u('xmPitch') },
      pitch: { lfo1: u('lfoOsc'), envDepth: bi(g('oscEnv')), env: { attack: u('fa'), decay: u('fd') }, target: g('oscEnv') !== 128 && !g('lfoOsc') ? 'osc2' : 'osc1+2' },
      voice: { mode: g('mtrig') ? 'mono' : 'legato', portamento: { on: type > 0 && g('glide') > 0, time: u('glide') }, bendUp: g('bend'), bendDown: g('bend'), octave: clamp(g('octave'), -2, 2) },
      filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: g('key13') / 3 + 2 * g('key23') / 3, envDepth: (g('norm') ? 1 : -1) * u('contour'), lfo1: u('lfoFilter'), env: env('f', rel === 1) },
      amp: { level: g('volume') / 127, env: env('a', rel > 0) },
      lfo: [{ wave: LFO[LFO_WAVES[g('lfoWave')]] ?? LFO_WAVES[g('lfoWave')].replace(/ \d$/, ''), rate: u('lfoRate') }],
      velocity: { on: g('dynamics') > 0, depths: g('dynamics') ? { amp: g('dynamics') / 127 } : {} },
      effects: { delay: { type: 'Delay', level: u('delay'), time: u('delayTime'), feedback: u('delayRegen') } },
      extra: { family: FAMILY, model: id, patch: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === size) { r.mapped.push('the whole patch'); return { data: mine, report: r }; }
    let d = base?.length === size ? Uint8Array.from(base) : init();
    const { set: put } = paramIO(params, r);
    const set = (k, v, what) => put(d, k, v, what || undefined), u = (k, v, what) => { if (num(v)) set(k, clamp(255 * v, 0, 255), what); };
    const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + (Number(o.fine) || 0) / 100;
    const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0);
    if (list.length) oscillators();

    function oscillators() {
      const isNoise = (o) => /^noise$|white|pink/i.test(o.wave), noises = list.filter(isNoise), all = list.filter((o) => !isNoise(o));
      const tones = all.slice().sort((x, y) => (y.level ?? 1) - (x.level ?? 1)).slice(0, 3).sort((x, y) => all.indexOf(x) - all.indexOf(y));
      for (const k of ['mix1', 'mix2', 'mix3', 'noise', 'feedback', 'xmFilter', 'xmPitch', 'xmWidth', 'sync', 'pwmDepth']) set(k, 0);
      set('fine2', 128); set('fine3', 128); set('kybd', 1);
      const first = tones[0] ? pitchOf(tones[0]) : 0, oct1 = Math.round(first / 12), rest1 = first - 12 * oct1; // OSC 1 has no tuning of its own: the others are tuned against it
      tones.forEach((o, i) => {
        const n = i + 1, w = String(o.wave), width = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5;
        const pulse = /squ|puls/i.test(w), at = pulse ? 3 + WIDTHS.reduce((best, x, k) => (Math.abs(x - width) < Math.abs(WIDTHS[best] - width) ? k : best), 0) : w === 'se02:triangle-saw' ? (n < 3 ? 1 : 2) : /tri|sin/i.test(w) ? 0 : 2;
        set(`wave${n}`, at, `oscillator ${n}`);
        if (!/^(saw|square|pulse|triangle|se02:triangle-saw)$/.test(w)) r.approximated.push(`waveform ${w} as ${['triangle', 'triangle + saw', 'saw', 'square', 'square', 'square'][at]}`);
        if (pulse && o.pwmDepth && n < 3) { set('pwmDepth', clamp(127 * Math.abs(o.pwmDepth), 0, 127), 'pulse width modulation'); if (!read(d, 'pwmRate')) set('pwmRate', 50); }
        const rel = pitchOf(o) - rest1, oct = n === 1 ? oct1 : Math.round(rel / 12), left = rel - 12 * oct;
        set(`range${n}`, clamp(oct + 3, 1, 5), 'pitch'); if (oct < -2 || oct > 2) r.approximated.push(`the octave of oscillator ${n}`);
        if (n > 1) set(`fine${n}`, clamp(128 + 100 * left / FINE, 0, 255), Math.abs(left) > 0.02 && 'fine tuning');
        u(`mix${n}`, o.level ?? 0.8, 'oscillator levels');
      });
      if (Math.abs(rest1) > 0.02) r.approximated.push('the pitch of the first oscillator to the octave');
      if (all.length > 3) r.dropped.push(all.length === 4 ? 'a fourth oscillator' : `${all.length - 3} more oscillators`);
      if (noises.length) u('noise', noises[0].level ?? 0.5, 'noise'); else if (c.mix?.noise) u('noise', c.mix.noise, 'noise');
      if (num(c.mix?.balance) && tones.length > 1) { const l = Math.max(tones[0].level ?? 1, tones[1].level ?? 1); u('mix1', l * Math.min(1, 1 - c.mix.balance)); u('mix2', l * Math.min(1, 1 + c.mix.balance)); }
      if (tones.some((o) => o.sync)) set('sync', 1, 'oscillator sync');
      if (c.mix?.ring) r.dropped.push('ring modulation'); if (c.mix?.crossMod) u('xmPitch', c.mix.crossMod, 'cross modulation');
    }

    const f = c.filter, p = c.pitch, l = c.lfo?.[0], v = c.voice, a = c.amp;
    const env = (k, e, what) => { if (e) { u(`${k}a`, e.attack, what); u(`${k}d`, e.decay); u(`${k}s`, e.sustain ?? 0); } };
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); env('f', f.env, 'filter envelope'); u('lfoFilter', Math.abs(f.lfo1 ?? 0), f.lfo1 && 'LFO to the filter');
      if (num(f.keyTrack)) { const t = clamp(3 * f.keyTrack, 0, 3); set('key13', t & 1, 'filter key track'); set('key23', t >> 1); if (f.keyTrack < 0) r.dropped.push('negative filter key track'); }
      if (num(f.envDepth)) { u('contour', Math.abs(f.envDepth), 'filter envelope depth'); set('norm', f.envDepth < 0 ? 0 : 1); }
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); if (f.slope && f.slope !== 24) r.approximated.push(`filter slope ${f.slope} dB as 24 dB`);
      if (f.lowCut) r.dropped.push('the high-pass filter');
    }
    if (a) { if (num(a.level)) set('volume', clamp(127 * a.level, 0, 127), 'level'); env('a', a.env, 'amplifier envelope'); if (a.lfo1) r.dropped.push('LFO to the volume'); }
    const tail = (e) => (e?.release ?? 0) > 0.02;
    if (a?.env || f?.env) { set('rel', tail(a?.env) ? (tail(f?.env) ? 1 : 2) : 0, tail(a?.env) && 'release'); if (tail(a?.env) && Math.abs(a.env.release - (a.env.decay ?? 0)) > 0.05) r.approximated.push('release time as the decay time'); }
    if (p) { u('lfoOsc', Math.abs(p.lfo1 ?? 0), p.lfo1 && 'LFO to the pitch'); set('oscEnv', clamp(128 + 127 * (p.envDepth ?? 0), 0, 255), p.envDepth && 'pitch envelope'); if (p.envDepth && f?.env) r.approximated.push('the pitch envelope is the filter envelope'); }
    if (l) {
      set('tempoSync', 0); set('gate', 0); u('lfoRate', l.rate, 'LFO speed'); if (l.fade) r.dropped.push('LFO fade');
      if (l.wave) { const w = { sine: 1, triangle: 2, saw: 3, 'saw-down': 3, 'saw-up': 4, square: 5, 'sample-hold': 0, random: 8 }[l.wave]; set('lfoWave', w ?? 2, 'LFO waveform'); if (w === undefined) r.approximated.push(`LFO ${l.wave} as triangle`); }
    }
    if (c.lfo?.[1] && [p, f, a].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
    const deep = Object.entries(c.velocity?.on === false ? {} : c.velocity?.depths || {}).filter(([, x]) => x);
    if (deep.length) set('dynamics', clamp(127 * Math.max(...deep.map(([, x]) => Math.abs(x))), 0, 127), 'velocity'); else if (c.velocity) set('dynamics', 0);
    if (v) {
      if (v.mode) { set('mtrig', v.mode === 'legato' ? 0 : 1); if (['poly', 'unison'].includes(v.mode)) r.approximated.push('one voice'); }
      if (v.portamento) { set('glideType', v.portamento.on ? 1 : 0, v.portamento.on && 'portamento'); if (v.portamento.on) u('glide', v.portamento.time ?? 0.3); }
      if (num(v.bendUp)) { set('bend', clamp(v.bendUp, 0, 24), 'bend range'); if (num(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('bend range the same up and down'); }
      if (num(v.octave)) set('octave', clamp(v.octave, -3, 3));
    }
    if (c.effects) {
      let got = null;
      for (const [k, x] of Object.entries(c.effects)) { if (!x?.level) continue; if (!got && (k === 'delay' || /delay|echo/i.test(x.type || ''))) got = x; else r.dropped.push(x.type ? `${k}: ${x.type}` : k); }
      u('delay', got?.level ?? 0, got && 'delay'); u('delayTime', got?.time); u('delayRegen', got?.feedback);
    }
    if (c.name != null) { d = setName(d, String(c.name).replace(/[^ -~]/g, '').slice(0, 16)); r.mapped.push('name'); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

// The patches of the JP-08, JU-06 and JX-03 in the shared sound model (core/mainlib/common.js). Between the three they go through
// that model too: their sound engines differ. Pitches from the operating system's own conversions (roland-boutique-data.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';
import { MODELS, jpSemitones, jpRangeOf, cents, centsOf, jxSemitones, jxTuneOf } from './roland-boutique-data.js';

const LFO = { jp08: ['sine', 'triangle', 'saw-down', 'square', 'sample-hold', 'random'], jx03: ['sine', 'saw', 'saw-down', 'square', 'sample-hold', 'random'] };
const WAVES = {
  jp08: [['sine', 'triangle', 'saw', 'pulse', 'square', 'noise'], ['sine', 'saw', 'square', 'sine', 'saw', 'square']],
  jx03: [['sine', 'triangle', 'saw', 'pulse', 'square', 'noise'], ['sine', 'triangle', 'saw', 'pulse', 'square', 'noise']],
};
/** Any wave of the model as one the oscillators have. */
const PLAIN = { sine: 'sine', triangle: 'triangle', 'triangle-mod': 'triangle', saw: 'saw', supersaw: 'saw', square: 'square', pulse: 'pulse', noise: 'noise' };
const plainWave = (w) => PLAIN[w] ?? (/noise/i.test(w) ? 'noise' : /squ|puls/i.test(w) ? 'square' : /tri/i.test(w) ? 'triangle' : /sin/i.test(w) ? 'sine' : 'saw');
const num = Number.isFinite, half = (d) => (num(d) ? Math.min(d, 1 - d) : 0.5);

export function boutiqueTranslator(which, params, { size, init, nameOf, setName }) {
  const id = MODELS[which].id, { get: read, param } = paramIO(params), jp = which === 'jp08', ju = which === 'ju06', jx = which === 'jx03';
  const first = jp ? 'env1' : 'env', amp = jp ? 'env2' : 'env';

  function toCommon(d) {
    const g = (k) => read(d, k), u = (k) => g(k) / param(k).max, sign = (k) => (g(k) ? 1 : -1);
    const env = (k) => ({ attack: u(`${k}a`), decay: u(`${k}d`), sustain: u(`${k}s`), release: u(`${k}r`) });
    const osc = [];
    let mix = {}, pitch;
    if (ju) {
      const coarse = 12 * (g('range1') - 1);
      const width = g('pwSrc') ? { pulseWidth: 0.5, pwmDepth: u('pw') } : { pulseWidth: 0.5 - 0.45 * u('pw') };
      if (g('saw')) osc.push({ wave: 'saw', coarse, level: 1 });
      if (g('sqr')) osc.push({ wave: g('pw') ? 'pulse' : 'square', coarse, level: 1, ...width });
      if (g('sub')) osc.push({ wave: 'square', coarse: coarse - 12, level: u('sub') });
      if (g('noise')) osc.push({ wave: 'noise', level: u('noise') });
      pitch = { lfo1: u('vcoLfo'), target: 'osc1+2' };
    } else {
      const m = u('mix'), level = [Math.min(1, 2 * (1 - m)), Math.min(1, 2 * m)], w1 = WAVES[which][0][g('wave1')], w2 = WAVES[which][1][g('wave2')];
      const low = jp && g('wave2') > 2; // as slow as an LFO: heard only as a modulation
      osc.push({ wave: w1, coarse: 12 * (g('range1') - 3), level: level[0], ...(w1 === 'pulse' ? (jp ? (g('pwSrc') === 1 ? { pulseWidth: 0.5 - 0.45 * u('pw') } : { pulseWidth: 0.5, pwmDepth: u('pw') }) : { pulseWidth: 0.25 }) : {}) });
      const semi = jp ? jpSemitones(g('range2')) : 12 * (g('range2') - 3) + jxSemitones(g('tune2')), whole = Math.round(semi);
      osc.push({ wave: w2, coarse: whole, fine: cents(g(jp ? 'tune2' : 'fine2')) + 100 * (semi - whole), level: low ? 0 : level[1], sync: jp ? g('sync') === 1 : g('xmod') === 1 || g('xmod') === 2, ...(w2 === 'pulse' ? { pulseWidth: 0.25 } : {}) });
      mix = jp ? { balance: 2 * m - 1, crossMod: u('xmod') } : { balance: 2 * m - 1, crossMod: { 3: 0.5, 4: 1 }[g('xmod')] ?? 0, ring: g('xmod') === 5 ? 1 : 0 };
      const e = env(first), on = (a) => (jp ? 1 : g(a[0]) || g(a[1]) ? 1 : 0);
      pitch = {
        lfo1: u('vcoLfo') * on(['lfo1', 'lfo2']), envDepth: u('vcoEnv') * (jx ? sign('vcoPol') : sign('env1Pol')) * on(['envTo1', 'envTo2']), env: { attack: e.attack, decay: e.decay },
        target: jp ? (g('modDest') === 0 ? 'osc2' : 'osc1+2') : !g('lfo1') && !g('envTo1') && (g('lfo2') || g('envTo2')) ? 'osc2' : 'osc1+2',
      };
    }
    const vcf = env(jp && !g('vcfSrc') ? 'env2' : first);
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim(), osc, mix, pitch,
      voice: { mode: ['poly', 'poly', g('portaMode') ? 'legato' : 'mono', 'unison'][g('assign')] ?? 'poly', portamento: { on: g('porta') === 1, time: u('portaTime') }, bendUp: g('bend'), bendDown: g('bend') },
      filter: { type: 'lpf', slope: jp && g('slope') ? 12 : 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKey'), envDepth: u('vcfEnv') * (jp ? (g('vcfSrc') ? sign('env1Pol') : 1) : sign('vcfPol')), lfo1: u('vcfLfo'), env: vcf, ...(g('hpf') ? { lowCut: u('hpf') } : {}) },
      amp: { level: u('level'), lfo1: jp ? g('vcaLfo') / 3 : 0, env: !jp && !g('vcaMode') ? { attack: 0, decay: 0, sustain: 1, release: 0 } : env(amp) },
      lfo: [{ wave: ju ? 'triangle' : LFO[which][g('lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
      effects: { modulation: { type: 'Chorus', level: g('chorus') ? 1 : 0, rate: g('chorus') / 3 }, delay: { type: 'Delay', level: u('delay'), time: u('delayTime'), feedback: u('delayFb') } },
      extra: { family: id, model: id, patch: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport(), mine = c.extra?.family === id && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === size) { r.mapped.push('the whole patch'); return { data: mine, report: r }; }
    let d = base?.length === size ? Uint8Array.from(base) : init();
    const { set: put, get } = paramIO(params, r);
    const set = (k, v, what) => put(d, k, v, what || undefined), u = (k, v, what) => { if (num(v)) set(k, clamp(param(k).max * v, 0, param(k).max), what); };
    const env = (k, e, what) => { if (e) { u(`${k}a`, e.attack, what); u(`${k}d`, e.decay); u(`${k}s`, e.sustain ?? 0); u(`${k}r`, e.release ?? 0); } };
    const at = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
    const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0);
    if (list.length) (ju ? oneOsc : twoOsc)();

    function oneOsc() {
      const noise = list.find((o) => o.wave === 'noise'), tones = list.filter((o) => o.wave !== 'noise'), lead = tones[0];
      for (const k of ['saw', 'sqr', 'sub', 'noise']) set(k, 0);
      if (lead) { const oct = clamp(at(lead) / 12, -1, 1); set('range1', oct + 1, 'the octave'); if (at(lead) !== 12 * oct) r.approximated.push('oscillator pitch to the octave'); }
      for (const o of tones) {
        const w = plainWave(o.wave), k = w === 'saw' ? 'saw' : 'sqr', below = at(lead) - at(o);
        if (o !== lead && below >= 12) { if (get(d, 'sub')) r.dropped.push('a second low oscillator'); else { u('sub', o.level ?? 0.7, 'sub oscillator'); if (k !== 'sqr' || below !== 12) r.approximated.push('a low oscillator as the sub oscillator'); } continue; }
        if (o !== lead && below) { r.dropped.push('a second oscillator at another pitch'); continue; }
        if (get(d, k)) { r.dropped.push(`a second ${k === 'saw' ? 'sawtooth' : 'square'}`); continue; }
        set(k, 1, k === 'saw' ? 'sawtooth' : 'square');
        if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as ${k === 'saw' ? 'a sawtooth' : 'a square'}`);
        if (o !== lead && o.fine !== lead.fine && o.fine) r.dropped.push('detune between oscillators (try the chorus)');
        if (k === 'sqr') { const moves = Math.abs(o.pwmDepth || 0); set('pwSrc', moves ? 1 : 0); u('pw', moves || (0.5 - half(o.pulseWidth)) / 0.45, (moves || half(o.pulseWidth) < 0.5) && 'pulse width'); }
        if (o.sync) r.dropped.push('oscillator sync');
      }
      if (noise) u('noise', noise.level ?? 0.5, 'noise');
      if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
    }
    function twoOsc() {
      // noise is a wave of the first oscillator (both on the JX-03)
      let [a, b] = list;
      if (jp && b?.wave === 'noise') [a, b] = [b, a];
      if (list.length > 2) r.dropped.push(list.length === 3 ? 'a third oscillator' : `${list.length - 2} more oscillators`);
      const wave = (o, n) => {
        const names = WAVES[which][n - 1], w = plainWave(o.wave), v = w === 'pulse' || (w === 'square' && (o.pwmDepth || half(o.pulseWidth) < 0.4)) ? 'pulse' : w, has = names.includes(v) ? v : v === 'pulse' ? 'square' : v === 'triangle' ? 'sine' : 'saw';
        set(`wave${n}`, names.indexOf(has), `oscillator ${n}`);
        if (has !== o.wave && !(has === 'pulse' && o.wave === 'square')) r.approximated.push(`waveform ${o.wave} as ${has}`);
        if (has === 'pulse' && jp) { const moves = Math.abs(o.pwmDepth || 0); set('pwSrc', moves ? 2 : 1); u('pw', moves || (0.5 - half(o.pulseWidth)) / 0.45, 'pulse width'); } else if (o.pwmDepth) r.dropped.push('pulse width modulation');
      };
      wave(a, 1);
      const oct = clamp(at(a) / 12, -3, 2), rest = at(a) - 12 * oct;
      set('range1', oct + 3, 'pitch'); if (rest) r.approximated.push('the pitch of the first oscillator to the octave');
      if (b) {
        wave(b, 2);
        const semi = clamp(at(b) - rest, -36, 24), fine = (Number(b.fine) || 0) - (Number(a.fine) || 0);
        if (jp) set('range2', jpRangeOf(semi)); else { const o2 = clamp(semi / 12, -3, 2); set('range2', o2 + 3); set('tune2', jxTuneOf(semi - 12 * o2)); }
        set(jp ? 'tune2' : 'fine2', centsOf(clamp(2 * fine, -120, 120) / 2), fine && 'fine tuning');
      }
      const la = a.level ?? 1, lb = b ? b.level ?? 1 : 0;
      set('mix', !b ? 0 : num(c.mix?.balance) ? clamp(127.5 * (c.mix.balance + 1), 0, 255) : la >= lb ? clamp(127.5 * lb / (la || 1), 0, 255) : clamp(255 - 127.5 * la / lb, 0, 255), 'balance of the oscillators');
      const sync = !!(a.sync || b?.sync), x = c.mix?.crossMod || 0, ring = c.mix?.ring || 0;
      if (jp) { set('sync', sync ? 1 : 0, sync && 'oscillator sync'); u('xmod', x, x && 'cross modulation'); if (ring) r.dropped.push('ring modulation'); } else {
        set('xmod', ring ? 5 : sync ? 1 : x ? (x > 0.6 ? 4 : 3) : 0, ring ? 'ring modulation' : sync ? 'oscillator sync' : x && 'cross modulation'); if ([ring, sync, x].filter(Boolean).length > 1) r.dropped.push('more than one of sync, ring and cross modulation');
      }
    }

    const f = c.filter, a = c.amp?.env, p = c.pitch, e = a ?? f?.env;
    if (jp) {
      if (a) env('env2', a, 'amplifier envelope');
      if (f?.env) { env('env1', f.env, 'filter envelope'); set('vcfSrc', 1); } else if (p?.envDepth && p.env) env('env1', p.env, 'pitch envelope');
      const deep = f?.envDepth || p?.envDepth || 0; set('env1Pol', deep < 0 ? 0 : 1);
      if (f?.envDepth && p?.envDepth && f.envDepth * p.envDepth < 0) r.approximated.push('the pitch envelope the same way up as the filter\'s');
    } else if (e) {
      // one envelope: the amplifier's, unless that is a plain gate
      const gate = a && f?.env && !(a.attack > 0.02) && (a.sustain ?? 0) > 0.98 && !(a.release > 0.05);
      env('env', gate ? f.env : e, 'envelope'); set('vcaMode', gate ? 0 : 1);
      if (!gate && a && f?.env && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((a[k] || 0) - (f.env[k] || 0)) > 0.05)) r.approximated.push('two envelopes as one: the amplifier\'s');
    }
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKey', num(f.keyTrack) ? Math.max(0, f.keyTrack) : undefined, 'filter key follow'); u('vcfLfo', num(f.lfo1) ? Math.abs(f.lfo1) : undefined, f.lfo1 && 'LFO to the filter');
      if (num(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); if (!jp) set('vcfPol', f.envDepth < 0 ? 0 : 1); }
      if (jp && f.slope) set('slope', f.slope < 18 ? 1 : 0); else if (f.slope && f.slope < 18) r.approximated.push('the filter slope as its own');
      u('hpf', f.lowCut ?? 0, f.lowCut && 'high-pass filter');
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    }
    if (p) {
      u('vcoLfo', Math.abs(p.lfo1 || 0), p.lfo1 && 'LFO to the pitch');
      if (ju) { if (p.envDepth) r.dropped.push('the pitch envelope'); } else {
        u('vcoEnv', Math.abs(p.envDepth || 0), p.envDepth && 'pitch envelope');
        if (jp) set('modDest', p.target === 'osc2' ? 0 : 1); else { set('vcoPol', p.envDepth < 0 ? 0 : 1); for (const [k, v] of [['lfo', p.lfo1], ['envTo', p.envDepth]]) { set(`${k}1`, v && p.target !== 'osc2' ? 1 : 0); set(`${k}2`, v ? 1 : 0); } }
      }
    }
    u('level', c.amp?.level, 'level');
    if (jp) { if (num(c.amp?.lfo1)) set('vcaLfo', clamp(3 * Math.abs(c.amp.lfo1), 0, 3), c.amp.lfo1 && 'LFO to the loudness'); } else if (c.amp?.lfo1) r.dropped.push('the LFO on the loudness');
    const l = c.lfo?.[0];
    if (l) {
      u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade ?? 0);
      if (l.wave && ju) { if (l.wave !== 'triangle') r.approximated.push(`LFO ${l.wave} as its own wave`); } else if (l.wave) {
        const i = LFO[which].indexOf(l.wave), v = i >= 0 ? i : { triangle: 0, saw: 2, 'sample-glide': 4 }[l.wave] ?? 0;
        set('lfoWave', v, 'LFO waveform'); if (i < 0) r.approximated.push(`LFO ${l.wave} as ${LFO[which][v]}`);
      }
    }
    if (c.lfo?.[1] && [p, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
    if (c.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity');
    const v = c.voice;
    if (v) {
      if (v.mode) { set('assign', { mono: 2, legato: 2, unison: 3 }[v.mode] ?? 0, 'voice mode'); set('portaMode', v.mode === 'legato' ? 1 : 0); }
      if (v.portamento) { set('porta', v.portamento.on ? 1 : 0, v.portamento.on && 'portamento'); u('portaTime', v.portamento.time); }
      if (num(v.bendUp)) { set('bend', clamp(v.bendUp, 0, 24), 'bend range'); if (num(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('bend range the same up and down'); }
    }
    if (c.effects) {
      let chorus = 0, delay = null;
      for (const [k, x] of Object.entries(c.effects)) {
        if (!x?.level) continue;
        const type = x.type || '';
        if (!delay && (k === 'delay' || /delay|echo/i.test(type))) delay = x;
        else if (!chorus && /chorus|ensemble/i.test(type)) chorus = clamp(3 * (x.rate ?? 0.33), 1, 3);
        else r.dropped.push(type ? `${k}: ${type}` : k);
      }
      set('chorus', chorus, chorus && 'chorus'); u('delay', delay?.level ?? 0, delay && 'delay'); if (delay) { u('delayTime', delay.time); u('delayFb', delay.feedback); }
    }
    if (c.name != null) { d = setName(d, String(c.name).replace(/[^ -~]/g, '').slice(0, 16)); r.mapped.push('name'); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

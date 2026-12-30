// The eleVAta's sounds to and from the common sound format; multis and global settings only go back into an eleVAta.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import { SOUND, PROG, tidySound } from './redsound-elevata-memory.js';
import { SOUND_PARAMS, detune, detuneFor } from './redsound-elevata-data.js';

const FAMILY = 'redsound-elevata';
const LFOW = ['saw', 'triangle', 'square', 'sine', 'pulse', 'sample-hold', 'random'], TYPES = ['lpf', 'lpf', 'bpf', 'hpf'], TRACKS = [-0.33, -0.17, 0, 0.17, 0.33, 0.67, 1];
const { get } = paramIO(SOUND_PARAMS);
const ENV1 = 0, ENV2 = 1, L1 = 2, L2 = 3;
/** The depth a source has on one of the modulations: 0 when another source is chosen. */
const by = (d, mod, src, want) => (get(d, src) === want ? get(d, mod) / 64 : 0);

export function toCommon(d) {
  const u = (k) => get(d, k) / 127, eg = (n) => adsr(u(`a${n}`), u(`d${n}`), u(`s${n}`), u(`r${n}`));
  const mix = get(d, 'mix') / 127, off = get(d, 'type') === 0, ratio = get(d, 'oscMode');
  const osc = [1, 2].map((n) => {
    const src = get(d, `src${n}`), w = get(d, `wave${n}`), level = n === 1 ? Math.min(1, 2 - 2 * mix) : Math.min(1, 2 * mix);
    if (src >= 3 && src <= 5) return { wave: 'noise', level };
    if (src >= 6) return { wave: 'external', level };
    const wave = src === 2 ? 'sine' : w < 64 ? 'saw' : 'square';
    return { wave, coarse: get(d, `pitch${n}`), fine: ratio < 2 ? Math.round((detune(get(d, `detune${n}`)) * 200) / 181) : 0, level, ...(wave === 'square' ? { pulseWidth: get(d, `pw${n}`) / 254, pwmDepth: Math.abs(get(d, `pwMod${n}`)) / 64 } : {}), ...(n === 2 && ratio >= 2 ? { sync: true } : {}) };
  });
  const both = (f) => { const a = f(1), b = f(2); return Math.abs(a) >= Math.abs(b) ? a : b; }, pitch = (s) => both((n) => by(d, `pitchMod${n}`, `pitchSrc${n}`, s));
  const pe = Math.abs(pitch(ENV2)) >= Math.abs(pitch(ENV1)) ? 2 : 1, env = eg(pe), depth = pitch(pe - 1);
  const only = depth && [1, 2].filter((n) => by(d, `pitchMod${n}`, `pitchSrc${n}`, pe - 1)).length === 1 ? (by(d, 'pitchMod1', 'pitchSrc1', pe - 1) ? 'osc1' : 'osc2') : null;
  const lfo = (n) => ({ wave: LFOW[get(d, `lfoWave${n}`)] ?? 'triangle', rate: get(d, `lfoSync${n}`) ? 0.5 : u(`lfoSpeed${n}`) * (get(d, `lfoSlow${n}`) ? 0.3 : 1), fade: u(`lfoDelay${n}`) });
  const poly = d[PROG + 1], porta = get(d, 'portaType') || get(d, 'glide');
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: poly === 1 ? 'mono' : 'poly', bendUp: get(d, 'bend'), bendDown: get(d, 'bend'), portamento: { on: !!porta, time: u('porta') } }, osc,
    mix: { balance: 2 * mix - 1, ring: u('ring') },
    pitch: { lfo1: pitch(L1), lfo2: pitch(L2), envDepth: depth, env: { attack: env.attack, decay: env.decay }, ...(only ? { target: only } : {}) },
    filter: {
      type: TYPES[get(d, 'type')], slope: 12, cutoff: off ? 1 : u('freq'), resonance: off ? 0 : u('res'), keyTrack: TRACKS[get(d, 'track')] ?? 0, envDepth: off ? 0 : get(d, 'envMod') / 64,
      lfo1: get(d, 'freqSrc') === 0 ? get(d, 'freqMod') / 64 : 0, lfo2: get(d, 'freqSrc') === 1 ? get(d, 'freqMod') / 64 : 0, env: eg(get(d, 'envSrc') ? 1 : 2),
    },
    amp: { level: u('level'), env: eg(1), lfo1: get(d, 'tremSrc') === 0 ? Math.abs(get(d, 'trem')) / 64 : 0, lfo2: get(d, 'tremSrc') === 1 ? Math.abs(get(d, 'trem')) / 64 : 0 },
    lfo: [lfo(1), lfo(2)],
    velocity: { on: !!(get(d, 'vel1') || get(d, 'vel2')), depths: { 'amp level': get(d, 'vel1') / 15, 'filter envelope': get(d, get(d, 'envSrc') ? 'vel1' : 'vel2') / 15 } },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d.slice(0, PROG)) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === SOUND) { r.mapped.push('the whole sound (same model)'); return { data: Uint8Array.from(mine), report: r }; }
  const { set } = paramIO(SOUND_PARAMS, r), num = (v) => Number.isFinite(v);
  const u = (k, v, what) => { if (num(v)) set(d, k, clamp(127 * v, 0, 127), what); }, b = (k, v, what) => { if (num(v)) set(d, k, clamp(64 * v, -64, 63), what); };
  const eg = (n, e, what) => { if (e) { u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); } };
  // oscillators: the synced one is oscillator 2
  const all = (c.osc || []).filter((o) => o?.wave && o.level !== 0), pair = all.slice(0, 2).sort((x, y) => (x.sync ? 1 : 0) - (y.sync ? 1 : 0)), wide = { 'wide-': -24, 'wide+': 24 };
  if (all.length > 2) r.dropped.push(`${all.length - 2} more oscillator${all.length > 3 ? 's' : ''}`);
  set(d, 'oscMode', pair[1]?.sync ? 2 : 0, pair[1]?.sync && 'oscillator sync');
  pair.forEach((o, i) => {
    const n = i + 1;
    set(d, `waveMod${n}`, 0); set(d, `pwMod${n}`, 0);
    if (o.wave === 'noise') { set(d, `src${n}`, 4, 'noise'); return; }
    if (o.wave === 'external') { set(d, `src${n}`, 5 + n, 'external input'); return; }
    const pulse = /square|pulse/.test(o.wave), sine = /^sine/.test(o.wave), tri = /^tri/.test(o.wave);
    set(d, `src${n}`, sine || tri ? 2 : 0, 'oscillator waveforms'); set(d, `wave${n}`, pulse ? 127 : 0);
    if (!/^(square|pulse|sine|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${tri ? 'sine' : pulse ? 'square' : 'sawtooth'}`);
    if (pulse) { set(d, `pw${n}`, clamp(254 * Math.min(o.pulseWidth ?? 0.5, 1 - (o.pulseWidth ?? 0.5)), 0, 127), 'pulse width'); if (o.pwmDepth) { b(`pwMod${n}`, o.pwmDepth, 'pulse width modulation'); set(d, `pwSrc${n}`, L1); } }
    const at = (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0), cents = Number(o.fine) || 0, semi = Math.trunc(cents / 200) * 2;
    set(d, `pitch${n}`, clamp(at + semi, -64, 63), 'oscillator pitch'); set(d, `detune${n}`, detuneFor(cents - 100 * semi), 'detune');
  });
  if (pair.length) {
    const [la, lb] = [pair[0].level ?? 1, pair[1]?.level ?? 1], bal = num(c.mix?.balance) && !pair.some((o) => o.level != null) ? c.mix.balance : (lb - la) / Math.max(la, lb, 0.01);
    set(d, 'mix', pair[1] ? clamp(63.5 + 63.5 * bal, 0, 127) : 0, 'oscillator balance');
  }
  set(d, 'mixMod', 0); set(d, 'ringMod', 0); u('ring', c.mix?.ring || 0, c.mix?.ring && 'ring modulation');
  if (c.mix?.crossMod) r.dropped.push('cross modulation');
  // envelope 1 is always the volume
  eg(1, c.amp?.env, 'amplifier envelope'); u('level', c.amp?.level, 'level');
  const f = c.filter, pt = c.pitch;
  if (f) {
    const t = { lpf: 1, bpf: 2, hpf: 3 }[f.type || 'lpf'];
    set(d, 'type', t ?? 1, 'filter type'); if (!t) r.approximated.push(`filter type ${f.type} as low-pass`); else if (f.slope === 24) r.approximated.push('filter slope: 24 dB as 12 dB');
    u('freq', f.cutoff, 'filter cutoff'); u('res', f.resonance, 'resonance'); b('envMod', f.envDepth, 'filter envelope depth');
    if (num(f.keyTrack)) set(d, 'track', TRACKS.reduce((best, v, i) => (Math.abs(v - f.keyTrack) < Math.abs(TRACKS[best] - f.keyTrack) ? i : best), 2), 'filter key follow');
    eg(2, f.env, 'filter envelope'); set(d, 'envSrc', 0); set(d, 'resMod', 0);
    const two = Math.abs(f.lfo2 || 0) > Math.abs(f.lfo1 || 0); set(d, 'freqSrc', two ? 1 : 0); b('freqMod', (two ? f.lfo2 : f.lfo1) || 0, 'filter LFO depth'); if (f.lfo1 && f.lfo2) r.dropped.push('one of two LFOs on the filter');
  }
  for (const n of [1, 2]) {
    const e = pt?.envDepth && pt.target !== `osc${3 - n}` ? pt.envDepth : 0, l1 = pt?.lfo1 || 0, l2 = pt?.lfo2 || 0, two = Math.abs(l2) > Math.abs(l1), l = two ? l2 : l1;
    if (Math.abs(e) > Math.abs(l)) { b(`pitchMod${n}`, e, 'pitch envelope depth'); set(d, `pitchSrc${n}`, ENV2); r.approximated.push('pitch envelope: it shares the filter\'s envelope 2'); if (l) r.dropped.push('the LFO on a pitch that follows an envelope'); } else { b(`pitchMod${n}`, l, l && 'pitch LFO depth'); set(d, `pitchSrc${n}`, two ? L2 : L1); if (e) r.dropped.push('the envelope on a pitch that follows an LFO'); }
  }
  { const a1 = c.amp?.lfo1 || 0, a2 = c.amp?.lfo2 || 0, two = Math.abs(a2) > Math.abs(a1); b('trem', two ? a2 : a1, (a1 || a2) && 'tremolo'); set(d, 'tremSrc', two ? 1 : 0); }
  [1, 2].forEach((n) => {
    const l = c.lfo?.[n - 1];
    if (!l) return;
    const w = LFOW.indexOf(l.wave);
    if (w >= 0) set(d, `lfoWave${n}`, w, 'LFO waveform'); else if (l.wave) r.approximated.push(`LFO: ${l.wave} not found`);
    set(d, `lfoSync${n}`, 0); set(d, `lfoSlow${n}`, 0); u(`lfoSpeed${n}`, l.rate, 'LFO speed'); u(`lfoDelay${n}`, l.fade ?? 0);
  });
  const v = c.voice;
  if (num(v?.bendUp)) set(d, 'bend', clamp(v.bendUp, 0, 12), 'bend range');
  if (v?.portamento) { set(d, 'portaType', v.portamento.on ? 1 : 0, 'portamento'); u('porta', v.portamento.time); set(d, 'glide', 0); }
  if (v?.mode && v.mode !== 'poly') r.dropped.push('mono or unison (set Polyphony to 1 on the unit)');
  if (c.velocity) {
    const vel = c.velocity.on === false ? {} : c.velocity.depths || {}, q = (k, x) => set(d, k, clamp(15 * Math.abs(Number(x) || 0), 0, 15), 'velocity');
    q('vel1', vel['amp level']); q('vel2', vel['filter envelope']);
    if (Object.entries(vel).some(([k, x]) => x && !['amp level', 'filter envelope'].includes(k))) r.dropped.push('velocity on other settings');
  }
  for (const [k, e] of Object.entries(c.effects || {})) if (e?.level) r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: tidySound(d), report: tidy(r) };
}

/** Multis and global settings only go back into an eleVAta. */
export const native = (word, size, init) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-${word}`, model: FAMILY, [word]: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${word}` && c.extra[word] ? fromBase64(c.extra[word]) : null;
    if (d?.length === size) { r.mapped.push('all of it (its programs are numbers: they play what the unit has there)'); return { data: d, report: r }; }
    r.dropped.push('multis of another model: move their sounds one by one');
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});

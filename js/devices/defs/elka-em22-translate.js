// The EM-22's presets to and from the common sound format; its programs only go back into an EM-22.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes, clamp } from './translate-helpers.js';
import { PARAMS, PRESET, PROGRAM, tidyPreset, tidyProgram, initProgram, nameOf, setName, SHOWN } from './elka-em22-data.js';

const FAMILY = 'elka-em22', LFOS = ['sine', 'saw', 'square', 'sample-hold'];
/** Its waves: A a pulse (1 square, 32 thinnest), B from sawtooth (1) to triangle (8). Both may sound at once. */
const width = (shown) => 0.5 - 0.46 * ((shown - 1) / 31);
const pulseRaw = (w) => { const want = 1 + 31 * Math.max(0, Math.min(1, (0.5 - Math.min(w, 1 - w)) / 0.46)); let best = 2; for (let v = 2; v < 64; v++) if (Math.abs(SHOWN.pulse(v) - want) < Math.abs(SHOWN.pulse(best) - want)) best = v; return best; };
const semiRaw = (n) => { let v = 1; while (SHOWN.semi(v) < n) v++; return v; };
/** The unit's five stages as four: down to the breakpoint, then on to the sustain level. */
const envOf = (g, n) => { const s = g(`s${n}`) / 127, b = g(`b${n}`) / 127; return { attack: 1 - g(`a${n}`) / 127, decay: 1 - (Math.abs(b - s) < 0.05 || b < s ? g(`d${n}`) : g(`c${n}`)) / 127, sustain: s, release: 1 - g(`r${n}`) / 127 }; };

export function toCommon(d) {
  const { get } = paramIO(PARAMS), g = (k) => get(d, k), u = (k, m = 127) => g(k) / m, bal = SHOWN.balance(g('bal')) / 31;
  const osc = [1, 2].map((n) => {
    const level = Math.min(1, 1 + (n === 1 ? bal : -bal)), a = SHOWN.pulse(g(`pulse${n}`)), b = SHOWN.saw(g(`saw${n}`));
    if (n === 2 && g('source2')) return { wave: 'noise', level };
    if (!a && !b) return { wave: 'saw', level: 0 };
    const wave = !b ? 'square' : b > 5 ? 'triangle' : 'saw';
    return {
      wave, level, coarse: 12 * (g(`range${n}`) - 1) + SHOWN.semi(g(`tune${n}`)), fine: n === 2 ? 2 * SHOWN.half(g('detune')) : 0,
      ...(a ? { pulseWidth: width(a), pwmDepth: u(`pwm${n}`, 31) } : {}), ...(n === 2 && g('sync') ? { sync: true } : {}),
    };
  });
  const depth = [1, 2].map((n) => (g(`ppol${n}`) ? 1 : -1) * u(`pdep${n}`)), most = Math.abs(depth[0]) >= Math.abs(depth[1]) ? 1 : 2, pe = envOf(g, g(`penv${most}`) + 1);
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly' }, osc, mix: { balance: -bal },
    pitch: { lfo1: Math.max(u('vib1'), u('vib2')), envDepth: depth[most - 1], env: { attack: pe.attack, decay: pe.decay }, ...(depth[most - 1] && most === 2 && !depth[0] ? { target: 'osc2' } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('fKey'), envDepth: (g('fPol') ? 1 : -1) * u('fDep'), lfo1: u('fLfo'), env: envOf(g, g('fEnv') + 1) },
    amp: { level: u('volume', 31), lfo1: u('vcaLfo'), env: envOf(g, 1) },
    lfo: [{ wave: LFOS[g('lfoWave')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    ...(g('chorus') ? { effects: { modulation: { type: `Chorus ${g('chorus') === 3 ? 2 : 1}`, level: 1 } } } : {}),
    velocity: { on: !!(g('vcaVel') || g('fVel')), depths: { 'amp level': u('vcaVel', 7), 'filter envelope': u('fVel', 7) } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(0, 60)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.preset ? fromBase64(c.extra.preset) : null;
  if (mine?.length === PRESET) { r.mapped.push('the whole preset (same model)'); return { data: tidyPreset(mine), report: r }; }
  const d = Uint8Array.from(base), { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v);
  const u = (k, v, what, m = 127) => { if (num(v)) set(d, k, clamp(m * v, 0, m), what); };
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), tones = oscs.filter((o) => o.wave !== 'noise');
  // noise only comes from DCO 2, and a synced oscillator is DCO 2
  tones.sort((x, y) => (x.sync ? 1 : 0) - (y.sync ? 1 : 0));
  const [one, two] = tones, wide = { 'wide-': -24, 'wide+': 24 };
  const put = (n, o) => {
    const w = /square|pulse/.test(o.wave) ? 'pulse' : /^(triangle|sine)/.test(o.wave) ? 'triangle' : 'saw';
    set(d, `pulse${n}`, w === 'pulse' ? pulseRaw(o.pulseWidth ?? 0.5) : 0, 'oscillator waveforms'); set(d, `saw${n}`, w === 'saw' ? 2 : w === 'triangle' ? 14 : 0);
    if (!/^(square|pulse|triangle|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${w}`);
    u(`pwm${n}`, w === 'pulse' ? o.pwmDepth ?? 0 : 0, null, 31);
    const all = (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100, semi = Math.round(all), oct = clamp(Math.floor(semi / 12), -1, 2), rest = semi - 12 * oct;
    set(d, `range${n}`, oct + 1, 'oscillator pitch'); set(d, `tune${n}`, semiRaw(clamp(rest, 0, 12)));
    if (rest < 0 || rest > 12) r.approximated.push('oscillator pitch beyond the range');
    return (all - semi) * 100;
  };
  const fine = one ? put(1, one) : 0;
  set(d, 'source2', 0); set(d, 'detune', 0);
  if (two) {
    const off = put(2, two) - fine, n = clamp(Math.abs(off) / 2, 0, 16);
    set(d, 'detune', n ? 2 * n - 1 : 0, 'detune'); if (off < 0 && n) r.approximated.push('detune: DCO 2 only goes up');
  } else if (noise) set(d, 'source2', 1, 'noise');
  if (two && noise) r.dropped.push('noise (it needs DCO 2, which plays the second oscillator)');
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} more oscillator${tones.length > 3 ? 's' : ''}`);
  set(d, 'sync', two?.sync ? 1 : 0, two?.sync && 'oscillator sync');
  const other = two || noise;
  if (one || other) {
    const la = one ? one.level ?? 1 : 0, lb = other ? other.level ?? 1 : 0, b = num(c.mix?.balance) && one && other && !oscs.some((o) => o.level != null) ? c.mix.balance : (lb - la) / Math.max(la, lb, 0.01), v = clamp(-31 * b, -31, 31);
    set(d, 'bal', v < 0 ? v + 31 : v + 32, 'oscillator balance');
  }
  set(d, 'balDep', 0); set(d, 'xmod', 0);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  // envelope 1 is always the volume; the filter gets envelope 2, and the pitch shares it
  const eg = (n, e, what) => {
    if (!e) return;
    u(`a${n}`, 1 - (e.attack ?? 0), what); u(`d${n}`, 1 - (e.decay ?? 0)); u(`r${n}`, 1 - (e.release ?? 0));
    for (const k of ['b', 's']) u(`${k}${n}`, e.sustain ?? 1);
    set(d, `c${n}`, 64);
  };
  eg(1, c.amp?.env, 'amplifier envelope'); u('volume', c.amp?.level, 'level', 31);
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('fKey', f.keyTrack, 'filter key follow');
    if (num(f.envDepth)) { set(d, 'fPol', f.envDepth < 0 ? 0 : 1); u('fDep', Math.abs(f.envDepth), 'filter envelope depth'); }
    eg(2, f.env, 'filter envelope'); set(d, 'fEnv', 1);
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  const pt = c.pitch, l1 = Math.abs(pt?.lfo1 || 0) + Math.abs(f?.lfo1 || 0) + Math.abs(c.amp?.lfo1 || 0), l2 = Math.abs(pt?.lfo2 || 0) + Math.abs(f?.lfo2 || 0) + Math.abs(c.amp?.lfo2 || 0), from = l2 > l1 ? 1 : 0, L = `lfo${from + 1}`;
  for (const n of [1, 2]) {
    const on = num(pt?.envDepth) && (n === 2 || pt.target !== 'osc2') ? pt.envDepth : 0;
    set(d, `penv${n}`, 1); set(d, `ppol${n}`, on < 0 ? 0 : 1); u(`pdep${n}`, Math.abs(on), on ? 'pitch envelope depth' : null);
    u(`vib${n}`, Math.abs(pt?.[L] || 0), 'pitch LFO depth');
  }
  if (pt?.envDepth) r.approximated.push('pitch envelope: it shares the filter\'s envelope 2');
  u('fLfo', Math.abs(f?.[L] || 0), 'filter LFO depth'); u('vcaLfo', Math.abs(c.amp?.[L] || 0), 'tremolo');
  if (Math.min(l1, l2) > 0) r.dropped.push('the second LFO (the unit has one)');
  const l = c.lfo?.[from] || c.lfo?.[0];
  if (l) {
    const w = { sine: 0, triangle: 0, saw: 1, square: 2, 'sample-hold': 3 }[l.wave];
    if (w != null) set(d, 'lfoWave', w, 'LFO waveform'); if (l.wave === 'triangle') r.approximated.push('LFO: a triangle as a sine');
    u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade ?? 0);
  }
  if (c.velocity) {
    const vel = c.velocity.on === false ? {} : c.velocity.depths || {};
    u('vcaVel', Math.abs(Number(vel['amp level']) || 0), 'velocity', 7); u('fVel', Math.abs(Number(vel['filter envelope']) || 0), 'velocity', 7);
    if (Object.entries(vel).some(([k, v]) => v && !['amp level', 'filter envelope'].includes(k))) r.dropped.push('velocity on other settings');
  }
  set(d, 'chorus', 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e?.level) continue;
    if (/chorus/i.test(e.type || '')) { set(d, 'chorus', /2/.test(e.type) ? 3 : 1); r.approximated.push(`${e.type}: the unit's chorus has no settings`); } else r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (sound 2 of a split program plays one voice)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento (set it in the program)');
  if (num(c.voice?.bendUp)) r.dropped.push('bend range (set it in the program)');
  setName(d, String(c.name || '').toUpperCase().replace(/[^ -Z]/g, ' ').slice(0, 10));
  return { data: tidyPreset(d), report: tidy(r) };
}

/** Programs hold two preset numbers and how they play: only another EM-22 can use them. */
export const nativeProgram = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-program`, model: FAMILY, program: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-program` && c.extra.program ? fromBase64(c.extra.program) : null;
    if (d?.length === PROGRAM) { r.mapped.push('all of it (its presets are numbers: they play what the unit has there)'); return { data: tidyProgram(d), report: r }; }
    r.dropped.push('programs of another model: move their sounds one by one');
    return { data: Uint8Array.from(base?.length === PROGRAM ? base : initProgram()), report: r };
  },
};

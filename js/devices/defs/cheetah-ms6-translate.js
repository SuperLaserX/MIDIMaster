// The MS-6's 59 tone settings (by their numbers on the panel) and the translator to and from the common sound format.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import { TONE, tidyTone } from './cheetah-ms6-memory.js';

export const G = { a: 'DCO A', b: 'DCO B', mix: 'Mix', filter: 'Filter', lfo: 'LFO', vca: 'VCA', e1: 'Envelope 1', e2: 'Envelope 2' };
const list = (...names) => names.map((n, i) => [i, `${i} ${n}`]);
const OCT = list('Low', 'Low/mid', 'High/mid', 'High'), ENV = [[1, '1'], [2, '2']], ONOFF = [[0, '0 Off'], [1, '1 On']];
const BEND = list('Pitch bend wheel', 'Pressure'), MOD = list('Mod wheel', 'Pressure'), PWM = list('PWM rate', 'Envelope');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const HI = { shift: 4, bits: 4 }, LO = { shift: 0, bits: 4 };
const p = (number, key, group, label, offset, more) => ({ number, key, group, label, offset, size: 1, ...more, help: `${more.help ? `${more.help} ` : ''}Panel: ${number}.` });
const pm = (m, more = {}) => ({ signed: true, min: -m, max: m, format: plus, ...more });
const to = (m, more = {}) => ({ min: 0, max: m, ...more });
const BEND_HELP = 'What bends the pitch. The unit takes 0 as the wheel; its manual has the two the other way round.';
const dco = (o, n, g, half, x) => {
  const s = o.toUpperCase();
  return [
    p(n + 1, `shape${s}`, g, 'Shape', 0, { ...half, options: o === 'a' ? list('Square', 'Triangle', 'Sawtooth') : list('Square', 'Triangle', 'Sawtooth', 'Noise') }),
    p(n + 2, `width${s}`, g, 'Pulse Width', 1, { ...half, min: 1, max: 15, help: 'For the square. 8 is the middle.' }),
    p(n + 3, `range${s}`, g, 'Range', 2, { ...half, options: OCT, help: 'Octave.' }),
    p(n + 4, `coarse${s}`, g, 'Coarse Tune', x.coarse, pm(12, { help: 'Semitones.' })),
    p(n + 5, `lfo${s}`, g, 'LFO Depth', x.lfo, to(63)),
    p(n + 6, `env${s}`, g, 'Env Depth', x.env, pm(63, { help: 'Pitch.' })),
    p(n + 7, `pwm${s}`, g, 'PWM Depth', x.pwm, to(63)),
    p(n + 8, `bend${s}`, g, 'Bend Depth', 14, { ...half, min: 0, max: 12, help: 'Semitones.' }),
    p(n + 11, `envSel${s}`, g, 'Env Select', 13, { ...half, options: ENV }),
    p(n + 12, `pwmSel${s}`, g, 'PWM Select', 9, { ...half, options: PWM }),
    p(n + 13, `bendSel${s}`, g, 'Bend Select', 43, { ...half, options: BEND, help: BEND_HELP }),
  ];
};
const env = (e, n, g, half, x) => [
  p(n + 1, `a${e}`, g, 'Attack', x, to(63)), p(n + 2, `d${e}`, g, 'Decay', x + 1, to(63)), p(n + 3, `s${e}`, g, 'Sustain', x + 2, to(63)), p(n + 4, `r${e}`, g, 'Release', x + 3, to(63)),
  p(n + 5, `hold${e}`, g, 'Sustain Switch', 35, { ...half, options: ONOFF, control: 'switch', help: 'Off: after the decay it goes on into the release, whether the key is held or not.' }),
  p(n + 6, `key${e}`, g, 'Key Follow', e === 1 ? 24 : 29, { ...HI, min: 0, max: 15, help: 'Shorter on high notes.' }),
  p(n + 7, `velAmp${e}`, g, 'Velocity to Level', e === 1 ? 24 : 29, { ...LO, min: 0, max: 15 }),
  p(n + 8, `velAttack${e}`, g, 'Velocity to Attack', 34, { ...half, min: 0, max: 15, help: 'Soft notes start slower.' }),
];
export const PARAMS = [
  ...dco('a', 10, G.a, HI, { coarse: 8, lfo: 3, env: 5, pwm: 16 }),
  p(24, 'sync', G.a, 'Sync to DCO B', 12, { ...LO, options: ONOFF, control: 'switch' }),
  ...dco('b', 30, G.b, LO, { coarse: 10, lfo: 4, env: 6, pwm: 17 }),
  p(44, 'fine', G.b, 'Fine Tune', 11, pm(31, { help: '3 cents a step.' })),
  p(45, 'mix', G.mix, 'A to B Mix', 7, pm(31, { help: '+31 is DCO A alone, -31 DCO B alone.' })),
  p(46, 'mixEnv', G.mix, 'Mix Env Depth', 44, pm(63, { help: '+ moves to DCO A, - to DCO B.' })),
  p(47, 'mixSel', G.mix, 'Mix Env Select', 12, { ...HI, options: ENV }),
  p(48, 'pwmRate', G.mix, 'PWM Rate', 15, to(63, { help: 'One speed for both DCOs.' })),
  p(51, 'cutoff', G.filter, 'Cutoff', 18, to(99)), p(52, 'reso', G.filter, 'Resonance', 19, to(63)),
  p(53, 'fLfo', G.filter, 'LFO Depth', 20, to(63)), p(54, 'fEnv', G.filter, 'Env Depth', 21, pm(63, { help: '+ opens the filter, - closes it.' })),
  p(55, 'fPress', G.filter, 'Pressure Depth', 41, pm(63, { help: '+ opens the filter, - closes it.' })),
  p(56, 'fSel', G.filter, 'Env Select', 22, { ...LO, options: ENV }), p(57, 'fKey', G.filter, 'Key Follow', 23, to(63)),
  p(61, 'lfoShape', G.lfo, 'Shape', 37, { ...LO, options: list('Triangle', 'Sawtooth', 'Square', 'Random') }),
  p(62, 'lfoDelay', G.lfo, 'Delay', 36, to(63)), p(63, 'lfoRate', G.lfo, 'Frequency', 38, to(63, { help: 'About 0.15 to 17 Hz.' })),
  p(64, 'pitchModSel', G.lfo, 'Pitch Mod Select', 39, { ...HI, options: MOD }), p(65, 'pitchMod', G.lfo, 'Pitch Mod', 42, { ...HI, min: 0, max: 15, help: 'How far the wheel or pressure brings the LFO in.' }),
  p(66, 'filterModSel', G.lfo, 'Filter Mod Select', 39, { ...LO, options: MOD }), p(67, 'filterMod', G.lfo, 'Filter Mod', 42, { ...LO, min: 0, max: 15, help: 'How far the wheel or pressure brings the LFO in.' }),
  p(68, 'volume', G.vca, 'Volume', 40, to(63)),
  ...env(1, 70, G.e1, HI, 25), ...env(2, 80, G.e2, LO, 30),
];

// ------------------------------------------------------------------ translator
const FAMILY = 'cheetah-ms6';
const WAVES = ['square', 'triangle', 'saw', 'noise'], LFOS = ['triangle', 'saw', 'square', 'sample-hold'];
export function toCommon(d) {
  const { get } = paramIO(PARAMS), u = (k, m = 63) => get(d, k) / m, sel = (k) => get(d, k);
  const eg = (n) => adsr(u(`a${n}`), u(`d${n}`), sel(`hold${n}`) ? u(`s${n}`) : 0, u(`r${n}`));
  const osc = ['A', 'B'].map((s) => {
    const wave = WAVES[sel(`shape${s}`)], lvl = s === 'A' ? Math.min(1, 1 + get(d, 'mix') / 31) : Math.min(1, 1 - get(d, 'mix') / 31);
    if (wave === 'noise') return { wave, level: lvl };
    return { wave, coarse: 12 * (sel(`range${s}`) - 1) + get(d, `coarse${s}`), fine: s === 'B' ? 3 * get(d, 'fine') : 0, level: lvl, ...(wave === 'square' ? { pulseWidth: sel(`width${s}`) / 16, pwmDepth: u(`pwm${s}`) } : {}), ...(s === 'A' && sel('sync') ? { sync: true } : {}) };
  });
  const depth = Math.abs(get(d, 'envA')) >= Math.abs(get(d, 'envB')) ? 'A' : 'B', pe = eg(sel(`envSel${depth}`));
  const only = get(d, 'envA') && get(d, 'envB') ? null : 'osc2';
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', bendUp: sel('bendA'), bendDown: sel('bendA') }, osc,
    mix: { balance: -get(d, 'mix') / 31 },
    pitch: { lfo1: Math.max(u('lfoA'), u('lfoB')), envDepth: get(d, `env${depth}`) / 63, env: { attack: pe.attack, decay: pe.decay }, ...(depth === 'B' && only ? { target: only } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff', 99), resonance: u('reso'), keyTrack: u('fKey'), envDepth: get(d, 'fEnv') / 63, lfo1: u('fLfo'), env: eg(sel('fSel')) },
    amp: { level: u('volume'), env: eg(1) },
    lfo: [{ wave: LFOS[sel('lfoShape')], rate: u('lfoRate'), fade: u('lfoDelay') }],
    velocity: { on: !!(sel('velAmp1') || sel('velAmp2')), depths: { 'amp level': u('velAmp1', 15), 'filter envelope': u(`velAmp${sel('fSel')}`, 15) } },
    extra: { family: FAMILY, model: FAMILY, tone: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
  if (mine?.length === TONE) { r.mapped.push('the whole tone (same model)'); return { data: Uint8Array.from(mine), report: r }; }
  const { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v);
  const u = (k, v, what, m = 63) => { if (num(v)) set(d, k, clamp(m * v, 0, m), what); };
  const b = (k, v, what, m = 63) => { if (num(v)) set(d, k, clamp(m * v, -m, m), what); };
  const eg = (n, e, what) => { if (!e) return; u(`a${n}`, e.attack, what); u(`d${n}`, e.decay); u(`s${n}`, e.sustain); u(`r${n}`, e.release); set(d, `hold${n}`, 1); };
  // oscillators: noise only fits DCO B, a synced one is DCO A
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), tones = oscs.filter((o) => o.wave !== 'noise');
  tones.sort((x, y) => (y.sync ? 1 : 0) - (x.sync ? 1 : 0));
  const [one, two] = tones, wide = { 'wide-': -24, 'wide+': 24 };
  const put = (s, o) => {
    const w = /square|pulse/.test(o.wave) ? 0 : /^(triangle|sine)/.test(o.wave) ? 1 : 2;
    set(d, `shape${s}`, w, 'oscillator waveforms');
    if (!/^(square|pulse|triangle|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as ${['a square', 'a triangle', 'a sawtooth'][w]}`);
    if (!w) { set(d, `width${s}`, clamp(16 * (o.pulseWidth ?? 0.5), 1, 15), 'pulse width'); u(`pwm${s}`, o.pwmDepth ?? 0); } else set(d, `pwm${s}`, 0);
    const all = (wide[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100, semi = Math.round(all);
    const oct = clamp(Math.floor(semi / 12) + 1, 0, 3), rest = semi - 12 * (oct - 1);
    set(d, `range${s}`, oct, 'oscillator pitch'); set(d, `coarse${s}`, clamp(rest, -12, 12));
    if (Math.abs(rest) > 12) r.approximated.push('oscillator pitch beyond the range');
    return (all - semi) * 100;
  };
  const fineA = one ? put('A', one) : 0, both = two || (noise && one);
  if (two) set(d, 'fine', clamp((put('B', two) - fineA) / 3, -31, 31), 'detune'); else set(d, 'fine', 0);
  if (!two && noise) { set(d, 'shapeB', 3, 'noise'); if (!one) set(d, 'mix', -31); } else if (two && noise) r.dropped.push('noise (it needs DCO B, which plays the second oscillator)');
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} more oscillator${tones.length > 3 ? 's' : ''}`);
  set(d, 'sync', one?.sync ? 1 : 0, one?.sync && 'oscillator sync');
  if (one) {
    const la = one.level ?? 1, lb = (two || noise)?.level ?? 1, bal = num(c.mix?.balance) && !oscs.some((o) => o.level != null) ? c.mix.balance : (lb - la) / Math.max(la, lb, 0.01);
    set(d, 'mix', both ? clamp(-31 * bal, -31, 31) : 31, 'oscillator balance');
  }
  set(d, 'mixEnv', 0);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  // the amplifier is always envelope 1; the filter gets envelope 2, and pitch one of the two
  eg(1, c.amp?.env, 'amplifier envelope'); u('volume', c.amp?.level, 'level');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff', 99); u('reso', f.resonance, 'resonance'); u('fKey', f.keyTrack, 'filter key follow'); b('fEnv', f.envDepth, 'filter envelope depth');
    eg(2, f.env, 'filter envelope'); set(d, 'fSel', 2);
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  const pt = c.pitch, l1 = Math.abs(pt?.lfo1 || 0), l2 = Math.abs(pt?.lfo2 || 0), f1 = Math.abs(f?.lfo1 || 0), f2 = Math.abs(f?.lfo2 || 0), from = l2 + f2 > l1 + f1 ? 1 : 0;
  for (const s of ['A', 'B']) {
    set(d, `env${s}`, 0); set(d, `envSel${s}`, 2);
    if (num(pt?.envDepth) && (s === 'B' || pt.target !== 'osc2')) b(`env${s}`, pt.envDepth, 'pitch envelope depth');
    u(`lfo${s}`, from ? l2 : l1, 'pitch LFO depth');
    if (num(c.voice?.bendUp)) set(d, `bend${s}`, clamp(c.voice.bendUp, 0, 12), 'bend range');
  }
  if (pt?.envDepth) r.approximated.push('pitch envelope: it shares the filter\'s envelope 2');
  if (f) u('fLfo', from ? f2 : f1, 'filter LFO depth');
  if ((from ? l1 + f1 : l2 + f2) > 0) r.dropped.push('the second LFO (the unit has one)');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (no LFO on the VCA)');
  const l = c.lfo?.[from] || c.lfo?.[0];
  if (l) {
    const w = { triangle: 0, sine: 0, saw: 1, square: 2, 'sample-hold': 3 }[l.wave];
    if (w != null) set(d, 'lfoShape', w, 'LFO waveform'); if (l.wave === 'sine') r.approximated.push('LFO: a sine as a triangle');
    u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade ?? 0);
  }
  const vel = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  if (c.velocity) {
    u('velAmp1', Math.abs(Number(vel['amp level']) || 0), 'velocity', 15); u('velAmp2', Math.abs(Number(vel['filter envelope']) || 0), 'velocity', 15);
    if (Object.entries(vel).some(([k, v]) => v && !['amp level', 'filter envelope'].includes(k))) r.dropped.push('velocity on other settings');
  }
  for (const [k, e] of Object.entries(c.effects || {})) if (e?.level) r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (a performance with one tone several times does it)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.name) r.dropped.push('the name (tones have numbers only)');
  return { data: tidyTone(d), report: tidy(r) };
}
/** Performances only go back into an MS-6. */
export const nativePerf = (size, init) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', extra: { family: `${FAMILY}-performance`, model: FAMILY, performance: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-performance` && c.extra.performance ? fromBase64(c.extra.performance) : null;
    if (d?.length === size) { r.mapped.push('all of it (its tones are numbers: they play what the unit has there)'); return { data: d, report: r }; }
    r.dropped.push('performances of another model: move their tones one by one');
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});

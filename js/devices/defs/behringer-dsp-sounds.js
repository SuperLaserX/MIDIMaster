// The presets of the Behringer DSP1124P, DSP1224P, DSP1424P and DSP2024P: settings, page layout, Head Library translators, presets of our own
// (docs/devices/behringer-dsp2024p.md; bytes and messages in behringer-dsp-format.js, the pages around them in behringer-dsp-kit.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { MODELS, FREQS, hz1124, split1124, textOf, withUnit } from './behringer-dsp-format.js';

const unit01 = (v) => Math.min(1, Math.max(0, v)); // (clamp of translate-helpers.js also rounds)
const db = (v, zero) => `${v > zero ? '+' : ''}${v - zero} dB`;
const pct = (v) => `${v}%`;
const exact = (M, family, c, r) => {
  const x = c?.extra; if (x?.family !== family || x.model !== M.key || !Array.isArray(x.data) || x.data.length !== M.size) return null;
  const d = Uint8Array.from(x.data); if (M.fit(d)) r.approximated.push('Values outside their ranges limited');
  r.mapped.push(`Preset (exact: ${x.inUse || 'all settings'})`); return d;
};
const FAMILY = 'behringer-dsp';
const pack = (M, d, effects, inUse) => ({ model: 1, kind: 'effect', effects, extra: { family: FAMILY, model: M.key, inUse, data: Array.from(d), match: hashBytes(d) } });

// ================================================================ DSP1224P and DSP2024P: one algorithm and its settings
const LETTERS = { 1224: ['Variation', 'Edit A', 'Edit B', 'Edit C', 'Edit D'], 2024: ['Edit A', 'Edit B', 'Edit C', 'Edit D', 'Edit E', 'Edit F'] };
const MODE = { 1224: 1, 2024: 5 }; // the setting that m and s settings follow
const DELAY_MS = 1500, REVERB_MS = 25000;
function effectSounds(key) {
  const M = MODELS[key], modeOf = (d) => d[MODE[key]];
  const params = [
    { key: 'alg', group: 'Effect', label: 'Algorithm', offset: 0, options: M.algs.map((a, i) => [i, `${i + 1} ${a.name}`]), relayout: true, set: (d, v) => { if (v !== d[0]) M.select(d, v); }, help: `CC ${M.cc[0]}. A new algorithm also sets its own start values, as on the unit.` },
    ...LETTERS[key].map((name, k) => ({
      key: `p${k + 1}`, group: 'Settings', label: name, offset: k + 1, min: 0, max: 127, relayout: true, help: `CC ${M.cc[k + 1]}. What it sets depends on the algorithm.`,
      dynamic: (d) => {
        const p = M.paramOf(d, k + 1); if (!p || (p.spec === 's' && modeOf(d) < 2)) return { hidden: true }; // (no slewing with LFO and envelope)
        const help = `${name} on the unit (CC ${M.cc[k + 1]}).${p.follows ? ' 0: the modulation controller, CC 56, sets it.' : ''}`;
        return p.options ? { label: p.label, options: p.options.map((s, v) => [v, s]), min: undefined, max: undefined, help } : { label: p.label, min: 0, max: p.max, format: (v) => textOf(p, v, modeOf(d)), help };
      },
      ...(M.pair !== undefined && (k === 4 || k === 5) ? { set: (d, v) => { d[k + 1] = v; if (d[0] === M.pair) { if (k === 4) d[5] = Math.min(v, Math.max(1, d[6]) - 1); else d[6] = Math.max(v, d[5] + 1); } } } : {}),
    })),
    { key: 'mix', group: 'Effect', label: 'Mix', offset: M.MIX, min: 0, max: 100, help: `CC ${M.cc[M.MIX]}.`, dynamic: (d) => { const p = M.paramOf(d, M.MIX); return !p ? { hidden: true } : p.options ? { label: p.label, options: p.options.map((s, v) => [v, s]), min: undefined, max: undefined } : { label: p.label, min: 0, max: p.max, format: (v) => textOf(p, v) }; } },
    ...[['low', 'Low', M.LOW], ['high', 'High', M.HIGH]].map(([k, label, at]) => ({ key: k, group: 'EQ', label, offset: at, min: 0, max: 32, format: (v) => db(v, 16), help: `CC ${M.cc[at]}. For the effect sound.` })),
  ];
  const name = (d) => M.algs[d[0]]?.name ?? '';
  const ROOM = 3; // the unit starts the diffusion of this algorithm (DSP2024P) at 50, above its own highest value 19
  const change = (d, p) => { const at = p.offset; return [[M.cc[at], d[at]], ...(at === 0 && M.key === '2024' && d[0] === ROOM ? [[M.cc[6], d[6]]] : [])]; };
  const start = (a = 0, set = {}) => { const d = new Uint8Array(M.size); d[M.LOW] = 16; d[M.HIGH] = 16; M.select(d, a); for (const [at, v] of Object.entries(set)) d[at] = v; M.fit(d); return d; };
  const demo = (n) => { const d = start((n * 5) % M.algs.length); for (let i = 1; i <= M.edits; i++) { const m = M.maxOf(d, i); if (m > 7) d[i] = (d[i] + n * 3 * i) % (m + 1); } d[M.LOW] = 12 + (n % 9); M.fit(d); return d; };

  // ------------------------------------------------ Head Library
  const at = (d, re, from = 1) => { for (let i = from; i <= M.edits; i++) { const p = M.paramOf(d, i); if (p && re.test(p.label)) return i; } return 0; };
  const frac = (d, re) => { const i = at(d, re), p = i && M.paramOf(d, i); return !i ? undefined : p.spec === 'l' && p.lo < 0 && p.hi > 0 ? Math.abs(d[i] / p.max - 0.5) * 2 : d[i] / p.max; };
  const phys = (d, re) => { const i = at(d, re), p = i && M.paramOf(d, i); return i && p.unit === 'ms' ? p.phys(d[i]) : undefined; };
  /** The value nearest to a physical one (ms) or to a fraction of the range. */
  const put = (d, re, x, physical) => {
    const i = at(d, re), p = i && M.paramOf(d, i); if (!i || x === undefined) return false;
    if (physical) { if (p.unit !== 'ms') return false; let best = 0; for (let v = 0; v <= p.max; v++) if (Math.abs(p.phys(v) - x) < Math.abs(p.phys(best) - x)) best = v; d[i] = best; } else d[i] = Math.round(p.spec === 'l' && p.lo < 0 && p.hi > 0 ? (0.5 + unit01(x) / 2) * p.max : unit01(x) * p.max);
    return true;
  };
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  function toCommon(data) {
    const d = Uint8Array.from(data); M.fit(d); const a = M.algs[d[0]], k = a.kind, e = {}, mixP = M.paramOf(d, M.MIX), level = mixP?.options ? (d[M.MIX] ? 1 : 0) : unit01(d[M.MIX] / 100);
    const [first, second] = a.name.split(' & '), both = k.length === 2, share = (i) => (both ? (i ? 1 : 1) * unit01(frac(d, /^(Reverb|Delay) mix/) ?? 1) * level : level);
    if (k.includes('M')) e.modulation = clean({ type: first, rate: frac(d, /speed/i), depth: frac(d, /depth/i), feedback: frac(d, /^Feedback$/), level });
    if (k.includes('P')) { const s = at(d, /^(1 )?Semitones/), f = at(d, /^(1 )?Cents/); e.pitch = { type: first, semitones: d[s] - 12, cents: (d[f] - 25) * 2, level }; }
    if (k.includes('D')) { const ms = phys(d, both && k[1] === 'D' ? /^Delay time/ : /^Delay( left)?(, coarse)?$/) ?? 0, fine = at(d, /left, fine/); e.delay = clean({ type: second ?? a.name, time: unit01((ms + (fine ? d[fine] : 0)) / DELAY_MS), feedback: frac(d, /^Feedback/), level: k[1] === 'D' ? share(1) : level }); }
    if (k.includes('R')) e.reverb = clean({ type: second ?? a.name, time: phys(d, /^Decay/) === undefined ? frac(d, /^Size/) * 0.05 : unit01(phys(d, /^Decay/) / REVERB_MS), damping: frac(d, /damping/i), level: k[1] === 'R' ? share(1) : level });
    if (k === 'C') e.compressor = clean({ type: a.name, threshold: frac(d, /^Threshold/), ratio: frac(d, /^Ratio/), attack: frac(d, /^Attack/), release: frac(d, /^Release/), level: 1 });
    if (k === 'X') e.gate = clean({ type: a.name, threshold: frac(d, /threshold/i), level: 1 });
    if (k === 'O') e.distortion = clean({ type: a.name, drive: frac(d, /^(Drive|Distortion|Input gain|Peak gain)/), level });
    if (k === 'F') e.wah = clean({ type: a.name, frequency: frac(d, /frequency/i), resonance: frac(d, /^Resonance/), level });
    if (k === 'E' || k === 'S') e.special = { type: a.name, level };
    const bands = [{ name: 'Low', hz: 100, gain: d[M.LOW] - 16 }, { name: 'High', hz: 10000, gain: d[M.HIGH] - 16 }];
    if (a.name === 'Graphic EQ') bands.splice(1, 0, ...[200, 400, 800, 1600, 3200, 6400].map((hz, i) => ({ hz, gain: d[1 + i] - 16 })));
    if (a.name === 'Parametric EQ') bands.splice(1, 0, ...[1, 4].map((i) => ({ hz: M.paramOf(d, i + 1).phys(d[i + 1]), gain: d[i] - 16, q: M.paramOf(d, i + 2).phys(d[i + 2]) })));
    if (k === 'Q' || bands.some((b) => b.gain)) e.eq = { type: k === 'Q' ? a.name : 'Low / high EQ', bands, level: 1 };
    return pack(M, d, e, a.name);
  }
  const find = (n) => M.algs.findIndex((a) => a.name === n);
  const own = key === '2024' || +key === 2024;
  const pick = (fx) => { // the algorithm for the effects of a sound: a pair where the unit has one
    const mod = fx.modulation ?? fx.chorus, on = (e) => e && (e.level ?? 1) > 0, t = String(mod?.type ?? '');
    const m = !on(mod) ? null : /ROTAR|LESLIE/i.test(t) ? 'rotary' : /PHAS/i.test(t) ? 'phaser' : /FLANG|JET/i.test(t) ? 'flanger' : /VIBR/i.test(t) ? 'vibrato' : /TREM/i.test(t) ? 'tremolo' : /PAN/i.test(t) ? 'pan' : 'chorus';
    const dl = on(fx.delay), rv = on(fx.reverb), pt = on(fx.pitch), rt = String(fx.reverb?.type ?? '');
    if (own) {
      const pair = { chorus: 'Chorus', flanger: 'Flanger', tremolo: 'Tremolo', pan: 'Tremolo', vibrato: 'Chorus', phaser: 'Phaser', rotary: 'Leslie' }[m];
      if (m && rv) return [`${pair} & Reverb`, ['modulation', 'chorus', 'reverb']];
      if (m && dl && pair !== 'Phaser' && pair !== 'Leslie') return [`${pair} & Delay`, ['modulation', 'chorus', 'delay']];
      if (pt && (rv || dl)) return [`Pitch & ${rv ? 'Reverb' : 'Delay'}`, ['pitch', rv ? 'reverb' : 'delay']];
      if (dl && rv) return ['Delay & Reverb', ['delay', 'reverb']];
      if (rv) return [/SPRING/i.test(rt) ? 'Spring Reverb' : /PLATE/i.test(rt) ? 'Gold Plate' : /EARLY/i.test(rt) ? 'Early Reflections' : /AMBI/i.test(rt) ? 'Ambience' : /GATE/i.test(rt) ? 'Gated Reverb' : /REVERSE/i.test(rt) ? 'Reverse Reverb' : /ROOM/i.test(rt) ? 'Room' : /STUDIO/i.test(rt) ? 'Studio' : 'Concert', ['reverb']];
      if (dl) return [/TAPE|ECHO/i.test(fx.delay.type) ? 'Tape Echo' : /PING/i.test(fx.delay.type) ? 'Ping Pong' : 'Stereo Delay', ['delay']];
      if (pt) return ['Pitch Shifter', ['pitch']];
      if (m) return [{ chorus: 'Stereo Chorus', flanger: 'Stereo Flanger', phaser: 'Stereo Phaser', tremolo: 'Tremolo', pan: 'Auto Panning', vibrato: 'Vibrato', rotary: 'Rotary' }[m], ['modulation', 'chorus']];
      if (on(fx.distortion)) return [/FUZZ/i.test(fx.distortion.type) ? 'Tri Fuzz' : /AMP|COMBO/i.test(fx.distortion.type) ? 'Guitar Amp' : 'Tube Distortion', ['distortion']];
      if (on(fx.compressor)) return ['Compressor', ['compressor']];
      if (on(fx.wah)) return ['Auto Filter', ['wah']];
      if (on(fx.gate)) return ['Gate', ['gate']];
      return fx.eq?.bands?.length ? ['Graphic EQ', ['eq']] : null;
    }
    if (m) return [{ chorus: 'Ultra Chorus', vibrato: 'Ultra Chorus', flanger: 'Jetstream Flanger', phaser: 'Ultra Phaser' }[m] ?? 'Ultra Chorus', ['modulation', 'chorus']];
    if (rv) return ['Ultra Ambience', ['reverb']];
    if (on(fx.distortion)) return ['Tube Distortion', ['distortion']];
    if (on(fx.compressor)) return ['Compressor / Limiter', ['compressor']];
    if (on(fx.wah)) return ['Auto low-pass', ['wah']];
    return on(fx.gate) ? ['Noise Gate', ['gate']] : null;
  };
  function fromCommon(c, base) {
    const r = emptyReport(), same = exact(M, FAMILY, c, r); if (same) return { data: same, report: tidy(r) };
    const fx = c?.effects || {}, names = Object.values(fx).filter((e) => e && (e.level ?? 1) > 0 && e.type).map((e) => find(e.type)), whole = names.find((i) => i >= 0);
    const got = whole !== undefined && Object.keys(fx).filter((k) => k !== 'eq').length === 1 ? [M.algs[whole].name, Object.keys(fx).filter((k) => k !== 'eq')] : pick(fx);
    if (!got) { r.dropped.push('No effect in the source sound that this unit has: the preset keeps its settings'); return { data: base ? Uint8Array.from(base) : start(0), report: tidy(r) }; }
    const [algName, used] = got, d = start(find(algName)), a = M.algs[d[0]], both = a.kind.length === 2; if (base) { d[M.LOW] = base[M.LOW]; d[M.HIGH] = base[M.HIGH]; }
    const mod = fx.modulation ?? fx.chorus, level = (e) => { if (e?.level !== undefined && !M.paramOf(d, M.MIX)?.options && M.paramOf(d, M.MIX)) d[M.MIX] = Math.round(unit01(e.level) * M.maxOf(d, M.MIX)); };
    if (used.includes('modulation')) { put(d, /speed/i, mod.rate); put(d, /depth/i, mod.depth); put(d, /^Feedback$/, mod.feedback); level(mod); }
    if (used.includes('pitch')) { d[at(d, /^(1 )?Semitones/)] = Math.min(24, Math.max(0, 12 + Math.round(fx.pitch.semitones ?? 0))); d[at(d, /^(1 )?Cents/)] = Math.min(50, Math.max(0, 25 + Math.round((fx.pitch.cents ?? 0) / 2))); level(fx.pitch); }
    if (used.includes('delay')) {
      const ms = fx.delay.time === undefined ? undefined : fx.delay.time * DELAY_MS;
      if (ms !== undefined) { if (at(d, /, coarse/)) { d[1] = d[3] = Math.min(54, Math.floor(ms / 100)); d[2] = d[4] = Math.min(99, Math.round(ms - d[1] * 100)); } else { put(d, a.kind[1] === 'D' ? /^Delay time/ : /^Delay( left)?$/, ms, true); if (!both) put(d, /^Delay right/, ms, true); } }
      put(d, /^Feedback( left)?$/, fx.delay.feedback); put(d, /^Feedback right$/, fx.delay.feedback); if (a.kind[1] === 'D') put(d, /^Delay mix/, fx.delay.level); else level(fx.delay);
    }
    if (used.includes('reverb')) { if (!put(d, /^Decay/, fx.reverb.time === undefined ? undefined : fx.reverb.time * REVERB_MS, true)) put(d, /^Size/, fx.reverb.time === undefined ? undefined : fx.reverb.time / 0.05); put(d, /damping/i, fx.reverb.damping); if (both) put(d, /^Reverb mix/, fx.reverb.level); else level(fx.reverb); }
    if (used.includes('distortion')) { put(d, /^(Drive|Input gain)/, fx.distortion.drive); level(fx.distortion); }
    for (const [k, list] of [['compressor', ['threshold', 'ratio', 'attack', 'release']], ['gate', ['threshold']], ['wah', ['frequency', 'resonance']]]) if (used.includes(k)) for (const n of list) put(d, new RegExp(n, 'i'), fx[k][n]);
    if (used.includes('eq')) { const src = fx.eq.bands.filter((b) => Number.isFinite(b?.hz) && Number.isFinite(b?.gain)); [200, 400, 800, 1600, 3200, 6400].forEach((hz, i) => { if (src.length) d[1 + i] = 16 + Math.round(Math.max(-16, Math.min(16, src.reduce((x, y) => (Math.abs(Math.log(y.hz / hz)) < Math.abs(Math.log(x.hz / hz)) ? y : x)).gain))); }); }
    M.fit(d); r.approximated.push(`${used.filter((k) => fx[k]).map((k) => k[0].toUpperCase() + k.slice(1)).join(' and ')} → ${algName}`);
    for (const k of Object.keys(fx)) if (fx[k] && !used.includes(k)) r.dropped.push(k === 'eq' ? 'EQ bands' : `Effect ${k} (one algorithm at a time)`);
    return { data: d, report: tidy(r) };
  }
  return { M, params, layout: [{ group: 'Effect' }, { group: 'Settings', wide: true }, { group: 'EQ' }], name, change, start, demo, toCommon, fromCommon, init: () => start(0), alg: 'alg', algLabel: 'Algorithm' };
}

// ================================================================ DSP1424P: mastering, left and right
const SPEC_1424 = [
  ['out', 0, 'Output', 'Maximum output level', (v) => `${v - 48} dB`, 'The limiter at the output.'],
  ['rms', 11, 'Output', 'Level detection', null, 'What the limiter measures.', ['Peak', 'RMS']],
  ['density', 1, 'Ultramizer', 'Density', null, 'How strong the compression is.'], ['speed', 2, 'Ultramizer', 'Speed', (v) => String(v + 1), 'How fast it works.'], ['range', 3, 'Ultramizer', 'Range', (v) => `${v} dB`, 'The most that it raises quiet parts.'],
  ['xover', 10, 'Ultramizer', 'Crossover', null, 'Between the low and the high band.', FREQS.map((hz) => withUnit(hz, 'Hz'))],
  ['dnThr', 4, 'Denoiser', 'Threshold', (v) => (v ? `${v - 91} dB` : 'Off'), 'Below it the denoiser works.'], ['dnSens', 5, 'Denoiser', 'Sensitivity', null, ''],
  ['exP', 6, 'Exciter', 'Process', null, 'How much of the effect.'], ['exTune', 7, 'Exciter', 'Tune', (v) => `${(4 * 3 ** (v / 100)).toFixed(1)} kHz`, 'The lowest frequency that it works on.'],
  ['bassP', 8, 'Super Bass', 'Process', null, 'How much of the effect.'], ['bassTune', 9, 'Super Bass', 'Tune', (v) => `${v + 50} Hz`, 'The highest frequency that it works on.'],
];
function masterSounds() {
  const M = MODELS[1424], coupled = (d) => d[M.COUPLE] === 1, SIDES = ['left', 'right'];
  const params = [
    { key: 'couple', group: 'Channels', label: 'Left and right', offset: M.COUPLE, options: [[0, 'Separate'], [1, 'Coupled']], relayout: true, set: (d, v) => { d[M.COUPLE] = v; if (v) d.copyWithin(12, 0, 12); }, help: 'CC 78. Coupled: both channels take the settings of the left one.' },
    { key: 'width', group: 'Channels', label: 'Stereo width', offset: M.WIDTH, min: 0, max: 100, help: 'CC 72.' },
    ...[0, 1].flatMap((s) => SPEC_1424.map(([key, i, group, label, format, help, options]) => ({
      key: `${key}${s}`, group: `${group}, ${SIDES[s]}`, label, offset: i + 12 * s, ...(options ? { options: options.map((t, v) => [v, t]) } : { min: 0, max: M.maxOf(null, i), ...(format ? { format } : {}) }), help: `CC ${M.cc[i]}${s ? ' after CC 78 = 2' : ''}. ${help}`.trim(),
      set: (d, v) => { d[i + 12 * s] = v; if (coupled(d)) { d[i] = v; d[i + 12] = v; } }, ...(s ? { dynamic: (d) => (coupled(d) ? { hidden: true } : {}) } : {}),
    }))),
  ];
  const groups = ['Ultramizer', 'Output', 'Denoiser', 'Exciter', 'Super Bass'];
  const change = (d, p) => { const at = p.offset; return at === M.WIDTH ? [[72, d[at]]] : at === M.COUPLE ? M.ccs(d) : [...(coupled(d) ? [] : [[78, at < 12 ? 1 : 2]]), [M.cc[at % 12], d[at]]]; };
  const BASE = [48, 0, 50, 6, 0, 50, 0, 50, 0, 50, 15, 1];
  const start = (set = {}) => { const d = new Uint8Array(26); d.set(BASE); d.set(BASE, 12); d[24] = 50; d[25] = 1; const p = Object.fromEntries(params.map((x) => [x.key, x])); for (const [k, v] of Object.entries(set)) if (p[k].set) p[k].set(d, v); else d[p[k].offset] = v; M.fit(d); return d; };
  const demo = (n) => start({ ...(n % 3 ? {} : { couple: 0 }), density0: (n * 7) % 101, range0: n % 25, speed0: (n * 11) % 100, exP0: (n * 13) % 101, bassP0: (n * 5) % 101, xover0: n % 31, ...(n % 3 ? {} : { density1: (n * 3) % 101, out1: 40 + (n % 9) }), width: 30 + n });
  const name = (d) => { const on = [[1, 'Ultramizer'], [6, 'Exciter'], [8, 'Super Bass'], [4, 'Denoiser']].filter(([i]) => d[i] || d[i + 12]).map(([, t]) => t); return on.join(' + ') || 'No process'; };
  function toCommon(data) {
    const d = Uint8Array.from(data); M.fit(d); const e = {};
    if (d[1]) e.compressor = { type: 'Ultramizer', threshold: 1 - d[1] / 100, release: 1 - d[2] / 99, level: 1 };
    if (d[4]) e.gate = { type: 'Denoiser', threshold: d[4] / 91, level: 1 };
    if (d[6] || d[8]) e.enhancer = { type: 'Exciter / Super Bass', high: d[6] / 100, low: d[8] / 100, level: Math.max(d[6], d[8]) / 100 };
    return pack(M, d, e, name(d));
  }
  function fromCommon(c, base) {
    const r = emptyReport(), same = exact(M, FAMILY, c, r); if (same) return { data: same, report: tidy(r) };
    const fx = c?.effects || {}, d = base ? Uint8Array.from(base) : start(), both = (i, v) => { d[i] = v; d[i + 12] = v; }, on = (e) => e && (e.level ?? 1) > 0; let n = 0;
    if (on(fx.compressor)) { both(1, Math.round(unit01(1 - (fx.compressor.threshold ?? 0.5)) * 100)); if (fx.compressor.release !== undefined) both(2, Math.round(unit01(1 - fx.compressor.release) * 99)); r.approximated.push('Compressor → Ultramizer density and speed'); n++; }
    if (on(fx.gate)) { both(4, Math.round(unit01(fx.gate.threshold ?? 0.3) * 91)); r.approximated.push('Gate → Denoiser'); n++; }
    if (on(fx.enhancer)) { both(6, Math.round(unit01(fx.enhancer.high ?? fx.enhancer.level ?? 0.3) * 100)); both(8, Math.round(unit01(fx.enhancer.low ?? 0) * 100)); r.approximated.push('Enhancer → Exciter and Super Bass'); n++; }
    for (const k of Object.keys(fx)) if (!['compressor', 'gate', 'enhancer'].includes(k)) r.dropped.push(`Effect ${k} (the unit works on whole mixes)`);
    if (!n) r.dropped.push('No dynamics in the source sound: the preset keeps its settings'); M.fit(d); return { data: d, report: tidy(r) };
  }
  return { M, params, layout: [{ group: 'Channels' }, ...[0, 1].flatMap((s) => groups.map((g) => ({ group: `${g}, ${SIDES[s]}` })))], name, change, start, demo, toCommon, fromCommon, init: () => start(), alg: 'couple', algLabel: 'Channels' };
}

// ================================================================ DSP1124P: 12 filters for each of two channels
export const MODES_1124 = ['Off', 'Parametric (PA)', 'Automatic (AU)', 'Single shot (SI)'];
const octaves = (v) => (v + 1) / 60;
function feedbackSounds() {
  const M = MODELS[1124], coupled = (d) => d[M.COUPLE] === 1, SIDES = ['Left', 'Right'], params = [
    { key: 'couple', section: 'left', group: 'Channels', label: 'Left and right', offset: M.COUPLE, options: [[0, 'Separate'], [1, 'Coupled']], relayout: true, set: (d, v) => { d[M.COUPLE] = v; if (v) d.copyWithin(60, 0, 60); }, help: 'CC 12. Coupled: the right channel takes the filters of the left one.' },
  ], layout = [{ group: 'Channels' }], groupInfo = {};
  for (const s of [0, 1]) {
    const group = `${SIDES[s]} filters`, rows = [], bands = [], section = SIDES[s].toLowerCase();
    for (let f = 0; f < 12; f++) {
      const at = (s * 12 + f) * 5, k = (n) => `${section[0]}${f + 1}${n}`, auto = (d) => d[at] > 1, two = (i) => ({ set: (d, v) => { d[at + i] = v; if (coupled(d)) d.copyWithin(60, 0, 60); } });
      const add = (n, label, p) => params.push({ key: k(n), section, group, label: `${f + 1} ${label}`, filter: [s, f], ...p, dynamic: (d) => (s && coupled(d) ? { hidden: true } : n !== 'Mode' && auto(d) ? { readOnly: true, help: 'The unit sets this filter by itself.' } : {}) });
      add('Mode', 'Mode', { offset: at, options: MODES_1124.map((t, v) => [v, t]), ...two(0), help: 'CC 11. Automatic: the unit moves the filter to new feedback. Single shot: it finds one feedback and stays there.', relayout: true });
      add('Freq', 'Frequency', { offset: at + 1, min: 0, max: 600, format: (v) => withUnit(hz1124(v), 'Hz'), get: (d) => d[at + 1] * 128 + d[at + 2], set: (d, v) => { d[at + 1] = v >> 7; d[at + 2] = v & 127; if (coupled(d)) d.copyWithin(60, 0, 60); }, help: 'CC 13 and CC 14.' });
      add('Bw', 'Bandwidth', { offset: at + 3, min: 0, max: 119, format: (v) => `${v + 1}/60 octave`, ...two(3), help: 'CC 15.' });
      add('Gain', 'Gain', { offset: at + 4, min: 0, max: 64, format: (v) => db(v, 48), ...two(4), help: 'CC 16.' });
      rows.push({ label: `Filter ${f + 1}`, keys: ['Mode', 'Freq', 'Bw', 'Gain'].map(k) });
      bands.push({ type: 'peak', label: String(f + 1), on: k('Mode'), freq: k('Freq'), gain: k('Gain'), q: k('Bw') });
    }
    layout.push({ group, rows, wide: true });
    groupInfo[group] = { eq: { range: 48, bands, hz: (v) => hz1124(v), db: (v) => v - 48, qv: (v) => { const w = 2 ** octaves(v); return Math.sqrt(w) / (w - 1); } } };
  }
  const change = (d, p) => {
    if (p.offset === M.COUPLE) return coupled(d) ? [[12, 1], [12, 0]] : [[12, 1]];
    const [s, f] = p.filter, at = (s * 12 + f) * 5, to = [...(coupled(d) ? [] : [[12, s + 1]]), [10, f]], i = p.offset - at;
    if (i === 0) return [...to, [11, 127], [11, d[at]]]; // the unit needs 0.1 s to select an automatic filter: CC 11 = 127, which it ignores, makes the pause
    const [k, fine] = split1124(d[at + 1] * 128 + d[at + 2]); return [...to, ...(i === 1 ? [[13, k], [14, fine]] : [[i === 3 ? 15 : 16, d[p.offset]]])];
  };
  const start = (list = [], couple = 1) => { const d = new Uint8Array(121); for (let f = 0; f < 24; f++) d.set([0, 280 >> 7, 280 & 127, 59, 48], f * 5); for (const [f, mode, v, bw, g] of list) d.set([mode, v >> 7, v & 127, bw, g], f * 5); d[120] = couple; M.fit(d); return d; };
  const demo = (n) => start(Array.from({ length: 1 + (n % 5) }, (_, i) => [i, 1, 60 + ((n * 37 + i * 110) % 500), 10 + i * 12, 36 + ((n + i * 5) % 20)]), n % 3 ? 1 : 0);
  const used = (d) => Array.from({ length: 12 }, (_, f) => d[f * 5]), name = (d) => { const u = used(d), n = u.filter((m) => m === 1).length, a = u.filter((m) => m > 1).length; return `${n} parametric, ${a} automatic`; };
  function toCommon(data) {
    const d = Uint8Array.from(data); M.fit(d);
    const sections = [0, 1].map((s) => Array.from({ length: 12 }, (_, f) => (s * 12 + f) * 5).filter((at) => d[at] === 1).map((at) => ({ hz: hz1124(d[at + 1] * 128 + d[at + 2]), gain: d[at + 4] - 48, q: groupInfo['Left filters'].eq.qv(d[at + 3]) })));
    return pack(M, d, sections.some((l) => l.length) ? { eq: { type: 'Parametric EQ', bands: sections[0], sections, level: 1 } } : {}, name(d));
  }
  function fromCommon(c, base) {
    const r = emptyReport(), same = exact(M, FAMILY, c, r); if (same) return { data: same, report: tidy(r) };
    const eq = c?.effects?.eq, src = (Array.isArray(eq?.sections) && eq.sections.length ? eq.sections : Array.isArray(eq?.bands) ? [eq.bands] : []).map((l) => l.filter((b) => Number.isFinite(b?.hz) && Number.isFinite(b?.gain)));
    for (const k of Object.keys(c?.effects || {})) if (k !== 'eq') r.dropped.push(`Effect ${k}`);
    if (!src.some((l) => l.length)) { r.dropped.push('No EQ in the source sound: the preset keeps its filters'); return { data: base ? Uint8Array.from(base) : start(), report: tidy(r) }; }
    const list = [], qs = Array.from({ length: 120 }, (_, v) => groupInfo['Left filters'].eq.qv(v)); let left = 0;
    for (const s of [0, 1]) {
      const bands = [...(src[s] ?? src[0])].filter((b) => Math.round(b.gain)).sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)); left += Math.max(0, bands.length - 12);
      bands.slice(0, 12).sort((a, b) => a.hz - b.hz).forEach((b, f) => { let v = 0; for (let i = 0; i <= 600; i++) if (Math.abs(Math.log(hz1124(i) / b.hz)) < Math.abs(Math.log(hz1124(v) / b.hz))) v = i; const q = b.q > 0 ? b.q : 1.41, bw = qs.reduce((x, y, i) => (Math.abs(Math.log(y / q)) < Math.abs(Math.log(qs[x] / q)) ? i : x), 0); list.push([s * 12 + f, 1, v, bw, Math.max(0, Math.min(64, Math.round(b.gain) + 48))]); });
    }
    r.approximated.push('EQ bands → parametric filters'); if (left) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''} (12 filters for each channel)`);
    const d = start(list, 0); if (d.slice(0, 60).every((v, i) => v === d[60 + i])) d[120] = 1; return { data: d, report: tidy(r) };
  }
  return { M, params, layout, groupInfo, sections: [{ key: 'left', label: 'Left (or both)' }, { key: 'right', label: 'Right' }], name, change, start, demo, toCommon, fromCommon, init: () => start(), alg: 'couple', algLabel: 'Channels' };
}
export const SOUNDS = { 1224: () => effectSounds('1224'), 2024: () => effectSounds('2024'), 1424: masterSounds, 1124: feedbackSounds };

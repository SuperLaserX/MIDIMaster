// Ensoniq's disk samplers <-> the shared model (core/mainlib/common.js). A wavesample is a patch over its own sample: the sample stays in
// the unit, so a patch from elsewhere brings filters, envelopes and the LFO to the wavesample it goes to. One set for each unit.
import { COMMON_MODEL, emptyReport, unit as u } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, paramIO, tidy, effectKind } from './translate-helpers.js';

const FAMILY = 'ensoniq-eps';
/** P: the unit's settings; X: its effect records, or null when no message carries them. */
export function samplerTranslate({ id: MODEL, name: NAME, P, X = null }) {
const EDIT = P.waveParams(), LAYER = P.layerParams(), INST = P.instrumentParams(), TRACKS = P.trackParams();

/** Setting what the unit has: the older ones lack some. */
const present = (list) => { const { set } = paramIO(list), keys = new Set(list.map((p) => p.key)); return (d, k, v) => { if (keys.has(k)) set(d, k, v); }; };
const TOP = EDIT.find((p) => p.key === 'cutoff1').max, PAN = EDIT.find((p) => p.key === 'pan'), PLACED = PAN.options ? 8 : 0; // PLACED: pan as places from left to right, then what the unit has besides

// ------------------------------------------------------------------ first values, our own
function initWave(name = 'INIT WAVE') {
  const d = P.setName(new Uint8Array(P.WAVE_SIZE), name), set = present(EDIT);
  const v = { root: 60, bend: 13, cutoff1: TOP, cutoff2: TOP, ...(PLACED ? { pan: 3 } : {}), filter: 2, volume: 127, lfoRate: 40, lfoMode: 1, fadeB: 0, fadeC: 127, fadeD: 127, pitchMod: 15, mod1: 15, mod2: 15, volMod: 15, panMod: 15, lfoDepthMod: 15, lfoRateMod: 15, waveModSrc: 15, waveModRange: 6, loopEnd: 127, end: 127 };
  for (const e of [1, 2, 3]) { v[`env${e}release2`] = 0; for (const n of [1, 2, 3, 4, 5]) { v[`env${e}hard${n}`] = 127; v[`env${e}soft${n}`] = 127; } v[`env${e}hard1`] = v[`env${e}soft1`] = 0; v[`env${e}time5`] = 10; }
  for (const [k, x] of Object.entries(v)) set(d, k, x);
  return d;
}
function initLayer(name = 'INIT LAYER') { const d = P.setName(new Uint8Array(P.LAYER_SIZE), name); d[0x20] = 127; return P.setMap(d, [[P.KEYS - 1, 1]]); }
function initInstrument(name = 'INIT INST') { const d = P.setName(new Uint8Array(P.INSTRUMENT_SIZE), name), set = present(INST); for (const [k, v] of Object.entries({ low: 21, high: 108, outProgram: 1, pressure: 1, patch0l1: 1, patch1l1: 1, patch2l1: 1, patch3l1: 1, down1: 1 })) set(d, k, v); return d; }

const exact = (what, d) => ({ family: FAMILY, model: MODEL, what, data: toBase64(d), match: hashBytes(d) });
/** The unit's own bytes, when the patch comes from it. */
const own = (c, what) => (c.extra?.family === FAMILY && c.extra.model === MODEL && c.extra.what === what && c.extra.data ? fromBase64(c.extra.data) : null);
const same = (d) => ({ data: d, report: tidy({ ...emptyReport(), mapped: ['All settings (the same unit)'] }), choices: [] });
const PLACES = [[0xe4, 0x106], [0x106, 0x10c]];

// ------------------------------------------------------------------ wavesample
const LFO_IN = ['triangle', 'sine', 'sine', 'triangle', 'sine', 'saw', 'square'], LFO_OUT = { triangle: 0, sine: 2, saw: 5, square: 6 };
const TYPES = [{ type: 'lpf', slope: 12 }, { type: 'lpf', slope: 18 }, { type: 'lpf', slope: 24 }, { type: 'lpf', slope: 24 }];
const WHEEL = 10, VEL = P.MODS.find(([, t]) => t === 'VEL')[0];
function waveToCommon(d) {
  const { get } = paramIO(EDIT), g = (k) => get(d, k), env = (e) => ({ attack: u(g(`env${e}time1`), 99), decay: u(Math.max(g(`env${e}time2`), g(`env${e}time3`), g(`env${e}time4`)), 99), sustain: u(g(`env${e}hard5`)), release: u(g(`env${e}time5`), 99) });
  const mod = (src, amt, by) => (g(src) === by ? g(amt) / 127 : 0), name = P.getName(d), first = g('mod1') === 0 ? g('modAmt1') / 127 : 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: 'poly', ...(g('bend') < 13 ? { bendUp: g('bend'), bendDown: g('bend') } : {}) },
    osc: [{ on: true, wave: `sample:${name || 'wavesample'}`, coarse: 60 - g('root'), fine: Math.round((g('fine') * 100) / 127), level: u(g('volume')) }],
    pitch: { envDepth: Math.max(-1, Math.min(1, g('pitchEnv') / 127)), lfo1: g('pitchLfo') / 127, env: { attack: env(1).attack, decay: env(1).decay }, target: 'osc1+2' },
    filter: { ...TYPES[g('filter')], cutoff: u(g('cutoff1'), TOP), resonance: 0, keyTrack: g('kbd1') / 127, envDepth: g('env1') / 127, lfo1: first, env: env(2) },
    amp: { level: u(g('volume')), pan: (PLACED ? g('pan') < PLACED : g('pan')) ? 'manual' : 'off', lfo1: mod('volMod', 'volModAmt', 0), env: env(3) },
    lfo: [{ wave: LFO_IN[g('lfoWave')], rate: u(g('lfoRate'), 99), fade: u(g('lfoDelay'), 99) }],
    velocity: { on: true, depths: { ...(g('volMod') === VEL ? { level: g('volModAmt') / 127 } : {}), ...(g('mod1') === VEL ? { cutoff: g('modAmt1') / 127 } : {}) } },
    controller: { depths: g('pitchMod') === WHEEL ? { pitch: g('pitchModAmt') / 127 } : {} },
    extra: exact('wave', d),
  };
}
function waveFromCommon(c, base) {
  const x = own(c, 'wave');
  if (x?.length === P.WAVE_SIZE) { for (const [a, b] of PLACES) x.set(base.subarray(a, b), a); return same(x); }
  let d = Uint8Array.from(base); const r = emptyReport(), { set } = paramIO(EDIT, r), s = (v, m = 127) => clamp((v ?? 0) * m, -m, m);
  if (c.name) d = P.setName(d, c.name);
  const o = (c.osc ?? []).find((q) => q && q.on !== false);
  r.dropped.push('The wave itself: the wavesample keeps its own sample');
  if (typeof o?.fine === 'number') r.dropped.push('Tuning: it belongs to the sample');
  const f = c.filter;
  if (f) {
    const slope = f.slope ?? 24, type = f.type ?? 'lpf';
    if (type === 'hpf') { set(d, 'filter', slope > 12 ? 1 : 0, 'Filter: high pass'); set(d, 'cutoff1', TOP); set(d, 'cutoff2', s(f.cutoff ?? 0, TOP)); }
    else { set(d, 'filter', 2, 'Filter'); set(d, 'cutoff1', s(f.cutoff ?? 1, TOP), 'Cutoff'); set(d, 'cutoff2', slope <= 12 ? TOP : s(f.cutoff ?? 1, TOP)); if (type !== 'lpf') r.approximated.push(`Filter ${type} → low pass`); }
    if (f.resonance > 0.05) r.dropped.push('Resonance (the unit has none)');
    for (const k of ['1', '2']) { set(d, `env${k}`, s(f.envDepth), 'Filter envelope'); set(d, `kbd${k}`, s(f.keyTrack), 'Filter key tracking'); }
    const vel = c.velocity?.depths?.cutoff;
    if (f.lfo1) { set(d, 'mod1', 0, 'LFO to the filter'); set(d, 'modAmt1', s(f.lfo1)); if (vel) r.dropped.push('Velocity to the filter (its modulator is the LFO)'); }
    else if (vel) { set(d, 'mod1', VEL, 'Velocity to the filter'); set(d, 'modAmt1', s(vel)); } else set(d, 'modAmt1', 0);
  }
  const env = (e, v, what) => {
    if (!v) return;
    const S = s(v.sustain ?? 1), L = [0, 127, S, S, S];
    L.forEach((y, i) => { set(d, `env${e}hard${i + 1}`, y); set(d, `env${e}soft${i + 1}`, y); });
    [v.attack, v.decay, 0, 0, v.release].forEach((y, i) => set(d, `env${e}time${i + 1}`, s(y, 99)));
    set(d, `env${e}mode`, 0); r.mapped.push(what);
  };
  env(2, f?.env, 'Filter envelope'); env(3, c.amp?.env, 'Volume envelope');
  if (c.pitch) { if (c.pitch.env) env(1, { attack: c.pitch.env.attack, decay: c.pitch.env.decay, sustain: 0, release: 0 }, 'Pitch envelope'); set(d, 'pitchEnv', s(c.pitch.envDepth), 'Pitch envelope depth'); set(d, 'pitchLfo', s(c.pitch.lfo1), 'Vibrato'); }
  const l = c.lfo?.[0];
  if (l) { if (l.wave) { set(d, 'lfoWave', LFO_OUT[l.wave] ?? 0, 'LFO wave'); if (LFO_OUT[l.wave] === undefined) r.approximated.push(`LFO ${l.wave} → TRIANGLE`); } set(d, 'lfoRate', s(l.rate, 99), 'LFO rate'); set(d, 'lfoDelay', s(l.fade, 99), 'LFO delay'); set(d, 'lfoDepth', 127); }
  if (c.lfo?.[1]) r.dropped.push('LFO 2 (the unit has one)');
  if (c.amp) { set(d, 'volume', s(c.amp.level ?? 1), 'Level'); const v = c.velocity?.depths?.level; if (c.amp.lfo1) { set(d, 'volMod', 0, 'Tremolo'); set(d, 'volModAmt', Math.abs(s(c.amp.lfo1))); } else if (v) { set(d, 'volMod', VEL, 'Velocity to the level'); set(d, 'volModAmt', Math.abs(s(v))); } }
  if (typeof c.voice?.bendUp === 'number') set(d, 'bend', clamp(Math.abs(c.voice.bendUp), 0, 12), 'Bend range');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono mode (set the layer\'s glide mode)');
  if (c.effects) r.dropped.push('Effects (one for the whole unit)');
  return { data: d, report: tidy(r), choices: [] };
}

// ------------------------------------------------------------------ layers, instruments, tracks: performances of the unit's own parts
const performance = (what, d, name, parts) => ({ model: COMMON_MODEL, kind: 'performance', name, keyMode: what === 'tracks' ? 'multi' : 'layer', parts, extra: exact(what, d) });
/** Only the same unit's data fits: the parts are numbers of its own wavesamples. */
const only = (what, size, fill) => (c, base) => {
  const x = own(c, what); if (x?.length === size) return same(x);
  const r = emptyReport(), d = fill(c, Uint8Array.from(base), r);
  return { data: d, report: tidy(r), choices: [] };
};
const parts = (c) => (c.parts ?? []).filter((p) => p && p.on !== false);
const layerToCommon = (d) => performance('layer', d, P.getName(d), P.zones(d).filter(([, , w]) => w).map(([a, b, w]) => ({ label: `Wavesample ${w}`, on: true, name: `Wavesample ${w}`, low: P.FIRST_KEY + a, high: P.FIRST_KEY + b, velLow: d[0x1e], velHigh: d[0x20] })));
const layerFromCommon = only('layer', P.LAYER_SIZE, (c, d0, r) => {
  let d = c.name ? P.setName(d0, c.name) : d0; const l = parts(c); if (!l.length) { r.dropped.push('Everything but the name'); return d; }
  d = P.setMap(d, [[P.KEYS - 1, 0]]);
  l.slice(0, P.ZONES).forEach((p, i) => { for (let k = Math.max(0, (p.low ?? 0) - P.FIRST_KEY); k <= Math.min(P.KEYS - 1, (p.high ?? 127) - P.FIRST_KEY); k++) if (!d[P.MAP + 2 * k]) d[P.MAP + 2 * k] = i + 1; });
  r.approximated.push('Key ranges: part 1 → wavesample 1, and on'); r.dropped.push('The sounds of the parts'); return d;
});
const instrumentToCommon = (d) => { const io = paramIO(INST), get = (x, k) => (io.param(k) ? io.get(x, k) : { low: P.FIRST_KEY, high: P.FIRST_KEY + P.KEYS - 1 }[k] ?? 0); return performance('instrument', d, P.getName(d), Array.from({ length: P.LAYERS }, (_, l) => ({ label: `Layer ${l + 1}`, on: !!get(d, `patch0l${l + 1}`), name: `Layer ${l + 1}`, low: get(d, 'low'), high: get(d, 'high'), transpose: 12 * get(d, 'octave') + get(d, 'semi') }))); };
const instrumentFromCommon = only('instrument', P.INSTRUMENT_SIZE, (c, d0, r) => {
  const d = c.name ? P.setName(d0, c.name) : d0, { set } = paramIO(INST, r), l = parts(c); if (!l.length) { r.dropped.push('Everything but the name'); return d; }
  for (let i = 0; i < P.LAYERS; i++) set(d, `patch0l${i + 1}`, i < l.length ? 1 : 0, 'Layers of the 00 patch');
  r.dropped.push('The sounds of the parts'); return d;
});

// ------------------------------------------------------------------ effect: its record holds the program, so only the unit's own fits
const effectToCommon = (d) => { const ok = X.isEffect(d), name = ok ? X.effectName(d) : ''; return { model: COMMON_MODEL, kind: 'effect', name, effects: name ? { [{ delay: 'delay', reverb: 'reverb' }[effectKind(name)] ?? 'modulation']: { type: name, level: 1 } } : {}, extra: exact('effect', ok ? d.slice(0, X.sizeOf(d) + (X.sizeOf(d) & 1)) : new Uint8Array(0)) }; };
function effectFromCommon(c, base) {
  const x = own(c, 'effect'), d = x && X.held8(x); if (d && X.isEffect(d)) return same(d);
  return { data: Uint8Array.from(base), report: { ...emptyReport(), dropped: [`The effect: the ${NAME} takes only effects of its own`] }, choices: [] };
}
const there = (d, t) => !!d[t * P.TRACK + 5];
const TPAN = TRACKS[1], CHANNELS = TRACKS.some((p) => p.key === 't1channel'), TPLACED = !!TPAN.options; // TPLACED: 0 the wavesample's own, 1-8 from left to right
const tracksToCommon = (d) => { const { get } = paramIO(TRACKS); return performance('tracks', d, 'Track mix', Array.from({ length: P.INSTRUMENTS }, (_, t) => { const g = (k) => get(d, `t${t + 1}${k}`); return { label: `Track ${t + 1}`, on: there(d, t), name: `Instrument ${t + 1}`, channel: CHANNELS ? g('channel') : t, level: u(g('mix')), pan: TPLACED ? (g('pan') >= 1 && g('pan') <= 8 ? (g('pan') - 4.5) / 3.5 : 0) : g('pan') === -128 ? 0 : g('pan') / 127 }; })); };
const tracksFromCommon = only('tracks', P.INSTRUMENTS * P.TRACK, (c, d, r) => {
  const { set } = paramIO(TRACKS, r); parts(c).slice(0, P.INSTRUMENTS).forEach((p, t) => { d[t * P.TRACK + 5] = p.on === false ? 0 : 1; set(d, `t${t + 1}mix`, clamp((p.level ?? 1) * 127, 0, 127), 'Levels'); set(d, `t${t + 1}pan`, TPLACED ? (p.pan ? clamp(Math.round(4.5 + p.pan * 3.5), 1, 8) : 0) : clamp((p.pan ?? 0) * 127, -127, 127), 'Pan'); if (CHANNELS && typeof p.channel === 'number') set(d, `t${t + 1}channel`, clamp(p.channel, 0, 15), 'MIDI channels'); });
  r.dropped.push('Instruments: load them on the unit'); return d;
});

/** A pitch table of our own: every key at its usual pitch. */
const initTable = (name = 'PITCHTABLE') => { const d = P.setName(new Uint8Array(P.TABLE_SIZE), name); for (let k = 0; k < P.KEYS; k++) P.setPitch(d, k, (P.FIRST_KEY + k) << 9); return d; };

const TR = { waveToCommon, waveFromCommon, layerToCommon, layerFromCommon, instrumentToCommon, instrumentFromCommon, tracksToCommon, tracksFromCommon, ...(X ? { effectToCommon, effectFromCommon } : {}) };
return { TR, initWave, initLayer, initInstrument, initTable };
}

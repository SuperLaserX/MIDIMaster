// BOSS SY-1000 patches and variations <-> the shared synth model (core/mainlib/common.js). An INST that is a synthesizer
// gives its oscillators; the first one also its filter, amplifier and LFOs. The other INST types (guitars, basses, GR-300)
// are named as sounds. From the shared model every pair of oscillators becomes an INST of type OSC SYNTH, which has whole
// envelopes. The patch travels in `extra`, so another SY-1000 gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import * as P from './boss-sy1000-params.js';
import { FX_TYPES } from './boss-gt-fx.js';

const FAMILY = (m) => (m ? 'boss-sy1000-bass' : 'boss-sy1000');
const VARIATION = (m) => `${FAMILY(m)}-variation`;
const DYNA = 0, OSC = 1; // INST types
const DYNA_WAVES = ['sine', 'saw', 'triangle', 'square', 'square', 'saw', 'noise', 'feedback', 'supersaw', 'audio-in'];
const OSC_WAVES = ['sine', 'saw', 'triangle', 'square', 'square', 'noise'];
const FILTERS = ['lpf', 'hpf', 'bpf', 'lpf', 'lpf', 'hpf'];
const LFOS = ['sine', 'saw', 'saw', 'triangle', 'square', 'random', 'sample-hold'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

const text = (d, at, n) => String.fromCharCode(...d.slice(at, at + n)).trimEnd();
export function writeText(d, at, n, name) { const s = String(name ?? ''); for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[at + i] = c >= 32 && c <= 126 ? c : 32; } return d; }
export const nameOf = (d) => text(d, 0, 16);
export const setName = (d, name) => writeText(d, 0, 16, name);
export const variationName = (d) => text(d, P.VARI.name, 16);
export const setVariationName = (d, name) => writeText(d, P.VARI.name, 16, name);

/** Where the blocks of a mode's patch are. */
const PLACES = P.PATCH.map((L) => ({ inst: [1, 2, 3].map((n) => ({ common: L.at(`inst(${n})%inst`), dyna: L.at(`inst(${n})%instDynaSynth`), osc: L.at(`inst(${n})%instOscSynth`) })), efct: L.at('efct'), fx: [1, 2, 3].map((n) => L.at(`fx(${n})%fx`)),
  own: [['compressor', 'comp', null], ['distortion', 'dist', 'DISTORTION'], ['delay', 'delay(1)', 'DELAY'], ['delay', 'mstDelay', 'DELAY'], ['chorus', 'chorus', 'CHORUS'], ['reverb', 'reverb', 'REVERB']].map(([kind, name, type]) => ({ kind, at: L.at(name), type })) }));
const INST_NAMES = P.KINDS.map((list) => list.filter((k) => k.inst !== null).map((k) => k.label.slice(6)));
const env4 = (g, at) => ({ attack: g(at) / 100, decay: g(at + 1) / 100, sustain: g(at + 2) / 100, release: g(at + 3) / 100 });
const lfoOf = (g, at, pitch, filter, amp) => ({ on: !!g(at), wave: LFOS[g(at + 1)], rate: Math.min(1, g(at + 2) / 100), depths: { pitch: g(pitch) / 100, filter: g(filter) / 100, amp: g(amp) / 100 } });

/** One synthesizer INST. */
function voiceOf(g, type) {
  if (type === DYNA) {
    const w = g(4), l = [39, 49].map((at) => lfoOf(g, at, at + 4, at + 5, at + 6)), half = (at) => clamp(g(at) - 64, -50, 50) / 50;
    return { osc: [{ wave: DYNA_WAVES[w], ...(w === 9 ? {} : { coarse: g(5) - 32, fine: g(6) - 64 }), ...(w === 4 ? { pulseWidth: 0.5 + g(7) / 200, pwmDepth: half(9) } : {}) }],
      filter: g(28) ? { type: FILTERS[g(29)], slope: g(30) ? 24 : 12, cutoff: g(31) / 100, resonance: g(32) / 100, envDepth: half(34) } : { type: 'off' }, pitch: { envDepth: half(16) }, amp: {}, lfo: l };
  }
  const osc = [[1, 2, 3, 4, 9], [10, 11, 12, 13, 18]].slice(0, g(0) ? 2 : 1).map(([w, c, f, pw, level], i) => ({ wave: OSC_WAVES[g(w)], coarse: g(c) - 32, fine: g(f) - 64, level: g(level) / 100, ...(g(w) === 4 ? { pulseWidth: 0.5 + g(pw) / 200 } : {}), ...(i && g(0) === 2 ? { sync: true } : {}) }));
  return { osc, ring: g(0) === 3, mode: g(19) ? 'poly' : 'mono', portamento: { on: !!g(21), time: g(22) / 100 },
    filter: g(26) ? { type: FILTERS[g(27)], slope: g(28) ? 24 : 12, cutoff: g(29) / 100, keyTrack: g(30) / 100, resonance: g(31) / 100, env: env4(g, 33), envDepth: clamp(g(37) - 64, -50, 50) / 50 } : { type: 'off' },
    pitch: { envDepth: (g(8) - 16) / 12, env: { attack: g(6) / 100, decay: g(7) / 100 } }, amp: { env: env4(g, 39) }, lfo: [45, 55].map((at) => lfoOf(g, at, at + 3, at + 5, at + 6)) };
}
function common(voice, osc, name, effects, extra) {
  const depth = (what) => Object.fromEntries((voice?.lfo ?? []).map((l, i) => [`lfo${i + 1}`, l.on ? l.depths[what] : 0]));
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: voice?.mode ?? 'poly', ...(voice?.portamento ? { portamento: voice.portamento } : {}) }, osc, mix: { ring: !!voice?.ring },
    ...(voice ? { pitch: { ...voice.pitch, ...depth('pitch') }, filter: { ...voice.filter, ...depth('filter') }, amp: { ...voice.amp, ...depth('amp') }, lfo: voice.lfo.map(({ depths: _d, ...l }) => l) } : {}),
    effects, extra,
  };
}

export const toCommon = (m) => (d) => {
  const at = PLACES[m], osc = [], effects = {};
  let first = null;
  for (const i of at.inst) {
    const type = d[i.common + 1], level = d[i.common + 2] / 100;
    if (!d[i.common]) continue;
    if (type > OSC) { osc.push({ wave: `rom:${INST_NAMES[m][type]}`, level }); continue; }
    const base = type === DYNA ? i.dyna : i.osc, v = voiceOf((o) => d[base + o], type);
    first ??= v;
    osc.push(...v.osc.map((o) => ({ ...o, level: (o.level ?? 1) * level })));
  }
  const add = (kind, type) => { if (kind && !effects[kind]) effects[kind] = { type }; };
  for (const x of at.own) if (d[x.at] && x.type) add(x.kind, x.type);
  for (const x of at.fx) if (d[x]) add(effectKind(FX_TYPES[d[x + 1]][0]), FX_TYPES[d[x + 1]][0]);
  return common(first, osc, nameOf(d), effects, { family: FAMILY(m), model: FAMILY(m), program: toBase64(d), match: hashBytes(d.slice(16)) });
};

/** Writes up to two oscillators and the shared filter, amplifier and LFOs into an OSC SYNTH block at `base`. */
function writeOsc(d, base, c, pair, r) {
  const put = (o, v, lo = 0, hi = 100) => { if (num(v)) d[base + o] = clamp(v, lo, hi); }, of = (o, v, what) => { if (num(v)) { put(o, v * 100); r.mapped.push(what); } };
  const env = (o, e, what) => { if (e) ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => of(o + i, e[k], what)); };
  d[base] = pair.length < 2 ? 0 : c.mix?.ring ? 3 : pair[1].sync ? 2 : 1;
  pair.forEach((o, i) => {
    const [w, coarse, fine, pw, level] = i ? [10, 11, 12, 13, 18] : [1, 2, 3, 4, 9], id = String(o.wave ?? 'saw');
    let v = id === 'square' && num(o.pulseWidth) && o.pulseWidth !== 0.5 ? 4 : OSC_WAVES.indexOf(id);
    if (v < 0) { v = /tri/i.test(id) ? 2 : /sin/i.test(id) ? 0 : /sq|pulse/i.test(id) ? 3 : /noise/i.test(id) ? 5 : 1; r.approximated.push(`Wave ${id.replace(/^rom:/, '')} -> ${['SIN', 'SAW', 'TRI', 'SQR', 'PWM', 'NOISE'][v]}`); } else r.mapped.push('waves');
    d[base + w] = v;
    if (v === 4) put(pw, Math.abs(o.pulseWidth - 0.5) * 200);
    if (num(o.coarse)) { put(coarse, o.coarse + 32, 8, 56); (Math.abs(o.coarse) > 24 ? r.approximated : r.mapped).push('pitch'); }
    if (num(o.fine)) { put(fine, o.fine + 64, 14, 114); (Math.abs(o.fine) > 50 ? r.approximated : r.mapped).push('fine tuning'); }
    of(level, o.level, 'oscillator levels');
    put(i ? 17 : 8, num(c.pitch?.envDepth) ? 16 + c.pitch.envDepth * 12 : undefined, 4, 28);
    of(i ? 15 : 6, c.pitch?.env?.attack, 'pitch envelope'); of(i ? 16 : 7, c.pitch?.env?.decay, 'pitch envelope');
  });
  if (c.voice?.mode) d[base + 19] = c.voice.mode === 'poly' ? 1 : 0;
  if (c.voice?.portamento) { d[base + 21] = c.voice.portamento.on ? 1 : 0; of(22, c.voice.portamento.time, 'portamento'); }
  const f = c.filter;
  if (f) {
    const t = FILTERS.indexOf(f.type);
    d[base + 26] = f.type === 'off' ? 0 : 1; d[base + 27] = Math.max(0, t);
    if (t < 0 && f.type && f.type !== 'off') r.approximated.push(`Filter ${f.type} -> LPF`);
    if (num(f.slope)) d[base + 28] = f.slope > 12 ? 1 : 0;
    of(29, f.cutoff, 'cutoff'); of(30, f.keyTrack, 'key follow'); of(31, f.resonance, 'resonance'); env(33, f.env, 'filter envelope');
    if (num(f.envDepth)) put(37, 64 + f.envDepth * 50, 14, 114);
  }
  env(39, c.amp?.env, 'amp envelope');
  [45, 55].forEach((o, i) => {
    const l = c.lfo?.[i], k = `lfo${i + 1}`, depths = [c.pitch?.[k], c.filter?.[k], c.amp?.[k]];
    if (!l) return;
    d[base + o] = l.on ?? depths.some((x) => x) ? 1 : 0;
    if (l.wave) d[base + o + 1] = Math.max(0, LFOS.indexOf(l.wave));
    of(o + 2, l.rate, 'LFO rate');
    if (num(depths[0])) { put(o + 3, Math.abs(depths[0]) * 100); put(o + 4, Math.abs(depths[0]) * 100); }
    of(o + 5, num(depths[1]) ? Math.abs(depths[1]) : undefined, 'LFO depths'); of(o + 6, num(depths[2]) ? Math.abs(depths[2]) : undefined, 'LFO depths');
  });
}
const same = (c, family, size) => { if (c?.extra?.family !== family || !c.extra.program) return null; const d = fromBase64(c.extra.program); return d.length === size ? d : null; };

export const fromCommon = (m) => (c, base) => {
  const r = emptyReport(), L = P.PATCH[m], at = PLACES[m], whole = same(c, FAMILY(m), L.size);
  if (whole) { if (c.name) setName(whole, c.name); r.mapped.push('the whole patch'); return { data: whole, report: r }; }
  const d = Uint8Array.from(base?.length === L.size ? base : P.defaults(L, P.PATCH_PARAMS[m]));
  if (c?.name) setName(d, c.name);
  const oscs = (c?.osc ?? []).filter((o) => o.level !== 0);
  if (oscs.length > 6) r.dropped.push(`${oscs.length - 6} oscillator(s)`);
  if (oscs.length) at.inst.forEach((i, n) => {
    const pair = oscs.slice(2 * n, 2 * n + 2);
    d[i.common] = pair.length ? 1 : 0;
    if (!pair.length) return;
    d[i.common + 1] = OSC; d[i.common + 2] = 100;
    writeOsc(d, i.osc, c, pair, r);
  });
  const free = at.fx.slice(), used = new Set(), wanted = Object.values(c?.effects ?? {}).filter((x) => x?.type);
  if (wanted.length) { for (const x of at.own) d[x.at] = 0; for (const x of at.fx) d[x] = 0; }
  for (const x of wanted) {
    const kind = effectKind(x.type), own = at.own.find((o) => o.kind === kind && o.type && !used.has(o.at)), exact = FX_TYPES.findIndex(([n]) => n.toLowerCase() === String(x.type).toLowerCase());
    if (own) { d[own.at] = 1; used.add(own.at); r.approximated.push(`Effect ${x.type} -> ${own.type} with its first settings`); continue; }
    const t = exact >= 0 ? exact : FX_TYPES.findIndex(([n]) => kind && kind !== 'other' && effectKind(n) === kind), slot = t >= 0 ? free.shift() : undefined;
    if (slot === undefined) { r.dropped.push(`effect ${x.type}`); continue; }
    d[slot] = 1; d[slot + 1] = t; r.approximated.push(`Effect ${x.type} -> ${FX_TYPES[t][0]} with its first settings`);
  }
  return { data: d, report: tidy(r) };
};

// ------------------------------------------------------------------ variations
export const variationToCommon = (m) => (d) => {
  const kind = P.KINDS[m][d[P.VARI.kind]], g = (o) => d[P.VARI.data + o], v = kind.inst === DYNA || kind.inst === OSC ? voiceOf(g, kind.inst) : null;
  const effect = kind.label.startsWith('Effect: ') ? kind.label.slice(8) : null, group = effect && effectKind(effect);
  return common(v, v?.osc ?? (effect ? [] : [{ wave: `rom:${kind.label.slice(6)}` }]), variationName(d), group ? { [group]: { type: effect } } : {}, { family: VARIATION(m), model: VARIATION(m), program: toBase64(d), match: hashBytes(Uint8Array.from([d[0], ...d.slice(P.VARI.data)])) });
};
export const variationFromCommon = (m) => (c, base) => {
  const r = emptyReport(), { size } = P.VARI, whole = same(c, VARIATION(m), size);
  if (whole) { if (c.name) setVariationName(whole, c.name); r.mapped.push('the whole variation'); return { data: whole, report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : setVariationName(P.fillKind(m, new Uint8Array(size)), 'INIT'));
  if (c?.name) setVariationName(d, c.name);
  const oscs = (c?.osc ?? []).filter((o) => o.level !== 0);
  if (!oscs.length) return { data: d, report: r };
  if (d[0] !== OSC) { d[0] = OSC; P.fillKind(m, d); }
  if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s)`);
  if (Object.values(c.effects ?? {}).some((x) => x?.type)) r.dropped.push('effects: a variation holds one INST');
  writeOsc(d, P.VARI.data, c, oscs.slice(0, 2), r);
  return { data: d, report: tidy(r) };
};

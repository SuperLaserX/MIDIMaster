// NTS-1 mkII programs <-> the shared model (core/mainlib/common.js): one oscillator, a filter with an LFO, an attack / release EG with tremolo, three effects.
// extra keeps the whole program for another NTS-1 mkII; a user unit goes by who made it and its number.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { TYPES, get, put, nameAt, setName, typeName, initProgram, isProgram } from './korg-nts1mk2-data.js';

const FAMILY = 'korg-nts-1-mkii', WAVES = [null, 'saw', 'triangle', 'square', 'rom:VPM', 'noise'], FILTERS = [['lpf', 12], ['lpf', 24], ['bpf', 12], ['bpf', 24], ['hpf', 12], ['hpf', 24]], OFF = 6, DRIVES = [5, 6, 7];
const ok = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), unit = (v) => Math.round(v / 1023 * 1000) / 1000, away = (v) => clamp((v - 512) / 511, -1, 1);
export function toCommon(d) {
  const g = (k) => get(d, k), u = (k) => unit(g(k)), word = (k) => (TYPES[k][g(k)] ?? (typeName(d, k) || 'user')).toLowerCase(), effects = {}, eg = g('eg'), osc = g('osc'), [type, slope] = FILTERS[g('filter')] ?? ['lpf', 12], open = g('filter') === OFF;
  if (g('mod')) effects[DRIVES.includes(g('mod')) ? 'drive' : 'modulation'] = { type: word('mod'), rate: u('modTime'), level: u('modDepth') };
  if (g('delay')) effects.delay = { type: word('delay'), time: u('delayTime'), feedback: u('delayDepth'), level: u('delayMix') }; if (g('reverb')) effects.reverb = { type: word('reverb'), time: u('reverbTime'), level: u('reverbMix') };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameAt(d), voice: { mode: 'mono' }, osc: osc ? [{ wave: WAVES[osc] ?? `rom:${typeName(d, 'osc') || 'User'}`, coarse: 0, fine: 0, control1: u('shape'), control2: u('alt') }] : [],
    pitch: { lfo1: Math.max(0, -away(g('lfoDepth'))) }, filter: { type, slope, cutoff: open ? 1 : u('cutoff'), resonance: open ? 0 : u('peak'), lfo2: -away(g('sweepDepth')) || 0 },
    amp: { level: 1, lfo1: 0, env: { attack: eg === 4 ? 0 : u('attack'), decay: 1, sustain: eg === 0 || eg === 4 ? 1 : 0, release: eg === 4 ? 1 : u('release') } }, lfo: [{ wave: 'triangle', rate: u('lfoRate') }, { wave: 'triangle', rate: u('sweepRate') }],
    ...(Object.keys(effects).length ? { effects } : {}), extra: { family: FAMILY, model: FAMILY, program: toBase64(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null; if (isProgram(mine)) { r.mapped.push('the whole program'); return { data: mine, report: r, choices: [] }; }
  const d = Uint8Array.from(isProgram(base) ? base : initProgram()), set = (k, v, what) => { if (ok(v)) { put(d, k, clamp(Math.round(v * 1023), 0, 1023)); if (what) r.mapped.push(what); } }, both = (k, v, what) => { if (ok(v)) { put(d, k, clamp(Math.round(512 + v * 511), 0, 1023)); r.mapped.push(what); } };
  if (c?.name) setName(d, c.name); const l = (c?.osc ?? []).filter((o) => o && o.on !== false), o = l[0], f = c?.filter, a = c?.amp?.env, fx = c?.effects ?? {};
  if (o) {
    const w = String(o.wave ?? 'saw'), at = WAVES.indexOf(w), near = at > 0 ? at : { supersaw: 1, pulse: 3, sine: 4, 'triangle-mod': 2 }[w] ?? 1; put(d, 'osc', near); if (at > 0) r.mapped.push('oscillator'); else r.approximated.push(`${w.replace(/^(rom|sample):/, '')} as ${TYPES.osc[near]}`);
    set('shape', o.control1, 'shape'); set('alt', o.control2); if (o.coarse || o.fine) r.dropped.push('the pitch of the oscillator'); if (l.length > 1) r.dropped.push(`${l.length - 1} more oscillator${l.length > 2 ? 's' : ''}`);
  }
  if (f) { const at = FILTERS.findIndex(([t, s]) => t === f.type && s === ((f.slope ?? 12) > 12 ? 24 : 12)); put(d, 'filter', Math.max(0, at)); if (at < 0 && f.type) r.approximated.push(`${f.type} filter as LP`); set('cutoff', f.cutoff, 'cutoff'); set('peak', f.resonance, 'resonance'); if (f.envDepth) r.dropped.push('the filter envelope'); }
  if (a) { const held = !ok(a.sustain) || a.sustain > 0.02; put(d, 'eg', held ? 0 : 2); set('attack', a.attack, 'attack'); set('release', held ? a.release : a.decay ?? a.release, 'release'); if (held && ok(a.sustain) && a.sustain < 0.98) r.approximated.push('the sustain level'); }
  if (ok(c?.pitch?.lfo1)) both('lfoDepth', -Math.abs(c.pitch.lfo1), 'LFO depth'); set('lfoRate', c?.lfo?.[0]?.rate, 'LFO rate'); if (ok(f?.lfo2)) both('sweepDepth', -f.lfo2, 'sweep depth'); set('sweepRate', c?.lfo?.[1]?.rate, 'sweep rate');
  const effect = (key, x, keys, first) => { if (!x) { put(d, key, 0); return; } const at = TYPES[key].findIndex((n) => n.toLowerCase() === String(x.type).toLowerCase()); put(d, key, at > 0 ? at : first); (at > 0 ? r.mapped : r.approximated).push(at > 0 ? key : `${x.type ?? key} as ${TYPES[key][first]}`); for (const [k, v] of keys) set(k, v); };
  const m = fx.modulation ?? fx.drive; effect('mod', m, [['modTime', m?.rate], ['modDepth', m?.level]], fx.modulation ? 1 : 5); effect('delay', fx.delay, [['delayTime', fx.delay?.time], ['delayDepth', fx.delay?.feedback], ['delayMix', fx.delay?.level]], 1); effect('reverb', fx.reverb, [['reverbTime', fx.reverb?.time], ['reverbMix', fx.reverb?.level]], 1);
  if (fx.modulation && fx.drive) r.dropped.push('the drive'); if (c?.layers?.length) r.dropped.push(`${c.layers.length} more layer${c.layers.length > 1 ? 's' : ''}`); return { data: d, report: tidy(r), choices: [] };
}

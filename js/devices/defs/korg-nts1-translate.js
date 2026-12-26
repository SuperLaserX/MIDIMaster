// The NTS-1 and the Head Library: one oscillator, a filter with an LFO, an attack / release EG with tremolo and three effects.
// extra keeps the exact settings for another NTS-1; a user unit goes by its slot.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, NAME, OSCS, MODS, DELAYS, REVERBS, initSound, isSound } from './korg-nts1-data.js';

const FAMILY = 'korg-nts-1', WAVES = ['saw', 'triangle', 'square', 'rom:VPM'], OFF = 6, FILTERS = [['lpf', 12], ['lpf', 24], ['bpf', 12], ['bpf', 24], ['hpf', 12], ['hpf', 24]];
const ok = (v) => typeof v === 'number' && Number.isFinite(v), to = (v) => Math.max(0, Math.min(127, Math.round(v * 127))), u = (v) => Math.round(v / 127 * 1000) / 1000, away = (v) => Math.abs(v - 64) / 63;
export function toCommon(d) {
  const g = (k) => d[AT[k]], kind = (k, names) => names[g(k)]?.toLowerCase() ?? `user ${g(k) - names.length + 1}`, effects = {}, lfo = g('lfoDepth'), wet = (v) => u(v);
  if (g('mod')) effects.modulation = { type: kind('mod', MODS), rate: u(g('modTime')), level: u(g('modDepth')) };
  if (g('delay')) effects.delay = { type: kind('delay', DELAYS), time: u(g('delayTime')), feedback: u(g('delayDepth')), level: wet(g('delayMix')) };
  if (g('reverb')) effects.reverb = { type: kind('reverb', REVERBS), time: u(g('reverbTime')), level: wet(g('reverbMix')) };
  const [type, slope] = FILTERS[g('filter')] ?? ['lpf', 12], eg = g('eg');
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: 'mono' },
    osc: [{ wave: WAVES[g('osc')] ?? `rom:User ${g('osc') - OSCS.length + 1}`, coarse: 0, fine: 0, control1: u(g('shape')), control2: u(g('alt')) }],
    pitch: { lfo1: lfo < 64 ? Math.min(1, away(lfo)) : 0 }, filter: { type, slope, cutoff: g('filter') === OFF ? 1 : u(g('cutoff')), resonance: g('filter') === OFF ? 0 : u(g('peak')), lfo2: g('sweepDepth') === 64 ? 0 : Math.max(-1, Math.min(1, (64 - g('sweepDepth')) / 63)) },
    amp: { level: 1, lfo1: 0, env: { attack: eg === 4 ? 0 : u(g('attack')), decay: 1, sustain: eg === 0 || eg === 4 ? 1 : 0, release: eg === 4 ? 1 : u(g('release')) } }, lfo: [{ wave: 'triangle', rate: u(g('lfoRate')) }, { wave: 'triangle', rate: u(g('sweepRate')) }],
    ...(Object.keys(effects).length ? { effects } : {}), extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null; if (isSound(mine)) { r.mapped.push('the whole sound'); return { data: mine, report: r, choices: [] }; }
  const d = Uint8Array.from(isSound(base) ? base : initSound()), put = (k, v, what) => { if (ok(v)) { d[AT[k]] = to(Math.max(0, Math.min(1, v))); if (what) r.mapped.push(what); } }, both = (k, v, what) => { if (ok(v)) { d[AT[k]] = Math.max(0, Math.min(127, Math.round(64 + v * 63))); r.mapped.push(what); } };
  const l = (c?.osc ?? []).filter((o) => o && o.on !== false), o = l[0], f = c?.filter, a = c?.amp?.env, fx = c?.effects ?? {};
  if (o) {
    const w = String(o.wave ?? 'saw'), near = { supersaw: 0, pulse: 2, sine: 3, 'triangle-mod': 1 }[w] ?? WAVES.indexOf(w); d[AT.osc] = near < 0 ? 0 : near;
    if (WAVES.includes(w)) r.mapped.push('oscillator'); else r.approximated.push(`${w.replace(/^(rom|sample):/, '')} as ${OSCS[d[AT.osc]]}`);
    put('shape', o.control1, 'shape'); put('alt', o.control2); if (o.coarse || o.fine) r.dropped.push('the pitch of the oscillator'); if (l.length > 1) r.dropped.push(`${l.length - 1} more oscillator${l.length > 2 ? 's' : ''}`);
  }
  if (f) { const at = FILTERS.findIndex(([t, s]) => t === f.type && s === ((f.slope ?? 12) > 12 ? 24 : 12)); d[AT.filter] = at < 0 ? 0 : at; if (at < 0 && f.type) r.approximated.push(`${f.type} filter as LP`); put('cutoff', f.cutoff, 'cutoff'); put('peak', f.resonance, 'resonance'); if (f.envDepth) r.dropped.push('the filter envelope'); }
  if (a) { const held = !ok(a.sustain) || a.sustain > 0.02; d[AT.eg] = held ? 0 : 2; put('attack', a.attack, 'attack'); put('release', held ? a.release : a.decay ?? a.release, 'release'); if (held && ok(a.sustain) && a.sustain < 0.98) r.approximated.push('the sustain level'); }
  if (ok(c?.pitch?.lfo1)) both('lfoDepth', -Math.abs(c.pitch.lfo1), 'LFO depth'); put('lfoRate', c?.lfo?.[0]?.rate, 'LFO rate'); if (ok(f?.lfo2)) both('sweepDepth', -f.lfo2, 'sweep depth'); put('sweepRate', c?.lfo?.[1]?.rate, 'sweep rate');
  const effect = (key, x, names, keys, first) => { if (!x) { d[AT[key]] = 0; return; } const at = names.findIndex((n) => n.toLowerCase() === String(x.type).toLowerCase()); d[AT[key]] = at > 0 ? at : first; (at > 0 ? r.mapped : r.approximated).push(at > 0 ? key : `${x.type ?? key} as ${names[first]}`); for (const [k, v] of keys) put(k, v); };
  effect('mod', fx.modulation, MODS, [['modTime', fx.modulation?.rate], ['modDepth', fx.modulation?.level]], 1); effect('delay', fx.delay, DELAYS, [['delayTime', fx.delay?.time], ['delayDepth', fx.delay?.feedback], ['delayMix', fx.delay?.level]], 1); effect('reverb', fx.reverb, REVERBS, [['reverbTime', fx.reverb?.time], ['reverbMix', fx.reverb?.level]], 1);
  if (fx.drive) r.dropped.push('the drive'); if (c?.layers?.length) r.dropped.push(`${c.layers.length} more layer${c.layers.length > 1 ? 's' : ''}`);
  return { data: d, report: tidy(r), choices: [] };
}
export { NAME };

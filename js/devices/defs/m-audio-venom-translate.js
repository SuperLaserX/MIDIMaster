// Single Programs of the Venom <-> the shared synth model (core/mainlib/common.js). Envelope 1 is the level; the filter's envelope,
// LFOs, velocity and key tracking are looked up in the modulation matrix. The names of its 94 sampled waves are not in the guide,
// so a wave from another unit cannot be chosen here: the report says so. Curves of times and rates are not in the guide either.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { hashBytes, tidy, clamp, effectKind } from './translate-helpers.js';
import { SINGLE, FILTERS, AUX1, AUX2, INSERTS, initSingle, nameAt, putName, upTo } from './m-audio-venom-data.js';

const FAMILY = 'm-audio-venom', LFO = ['sine', 'sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-hold', 'sample-hold', 'square', 'square', 'saw', 'saw'], LFO_TO = { sine: 0, triangle: 2, saw: 3, 'saw-up': 3, 'saw-down': 3, square: 4, 'sample-hold': 5, random: 5 };
const TYPE = [null, ['lpf', 12], ['bpf', 12], ['hpf', 12], ['lpf', 24], ['bpf', 24], ['hpf', 24]], CUT = 1, PITCH = 2, AMP = 6, NEUTRAL = 64;
const LFO1 = [7, 10, 13, 16], LFO2 = [8, 11, 14, 17], ENVS = [[1, 4], [2, 5], [3, 6]], VELO = [19], KEYS = [21], has = Number.isFinite;
const isOn = (v) => v > 63 || v === 1;
/** The strongest line of the matrix from one of `sources` to `to`: -1 .. 1, or null. */
const route = (d, sources, to) => upTo(16).reduce((best, i) => { const v = d[84 + i] - NEUTRAL; return d[68 + i] === to && v && sources.includes(d[52 + i]) && Math.abs(v) > Math.abs(best ?? 0) * 64 ? v / 64 : best; }, null);
const env = (d, n) => { const o = 5 * n - 1; return { attack: unit(d[o]), hold: unit(d[o + 1]), decay: unit(d[o + 2]), sustain: unit(d[o + 3]), release: unit(d[o + 4]) }; };

export function toCommon(d) {
  const type = TYPE[d[105]] ?? null, level = (i) => unit(d[100 + i]), uni = isOn(d[112]), depths = {}, fenv = ENVS.map((s, i) => [i + 1, route(d, s, CUT)]).filter(([, v]) => v !== null).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  const add = (k, v) => { if (v !== null) depths[k] = v; }; add('cutoff', route(d, VELO, CUT)); add('level', route(d, VELO, AMP));
  const fx = {}, a1 = isOn(d[148]), a2 = isOn(d[160]), one = AUX1[d[149]], two = AUX2[d[161]];
  if (a1 && d[118]) { if (d[149] < 3) fx.reverb = { type: one, level: unit(d[118]), time: unit(d[154]) }; else fx.delay = { type: one, level: unit(d[118]), time: unit(Math.min(110, d[156]), 110), feedback: unit(d[155]) }; }
  if (a2 && d[119]) { if (d[161] === 3) fx.delay ??= { type: two, level: unit(d[119]), time: unit(d[166]), feedback: unit(d[167]) }; else fx.modulation = { type: String(two).toLowerCase(), level: unit(d[119]), rate: unit(Math.min(110, d[169]), 110) }; }
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameAt(d, 188), category: categoryFromName(nameAt(d, 188))?.id,
    voice: { mode: uni ? 'unison' : d[111] === 1 ? 'mono' : 'poly', portamento: { on: d[0] > 0, time: unit(d[1]) }, bendUp: Math.abs(d[21] - 64), bendDown: Math.abs(d[21] - 64), unisonDetune: Math.round(d[114] * 100 / 127), transpose: d[109] - 64 },
    osc: [[26, 0], [29, 1], [33, 2]].map(([o, i]) => ({ wave: `rom:Venom wave ${d[o]}`, coarse: d[o + 1] - 64, fine: Math.round((d[o + 2] - 64) * 50 / 64), level: level(i) })), mix: { ring: unit(d[22]), crossMod: unit(d[23]) },
    pitch: { lfo1: route(d, LFO1, PITCH) ?? 0, lfo2: route(d, LFO2, PITCH) ?? 0 },
    filter: { type: type?.[0] ?? 'off', ...(type ? { slope: type[1] } : {}), cutoff: type ? unit(d[106]) : 1, resonance: unit(d[108]), keyTrack: route(d, KEYS, CUT) ?? 0, envDepth: fenv?.[1] ?? 0, lfo1: route(d, LFO1, CUT) ?? 0, lfo2: route(d, LFO2, CUT) ?? 0, env: env(d, fenv?.[0] ?? 2) },
    amp: { level: unit(d[115]), lfo1: route(d, LFO1, AMP) ?? 0, lfo2: route(d, LFO2, AMP) ?? 0, env: env(d, 1) },
    lfo: [37, 42].map((o) => ({ wave: LFO[d[o]] ?? 'sine', rate: unit(Math.min(110, d[o + 1]), 110), fade: unit(d[o + 2]) })), velocity: { on: Object.keys(depths).length > 0, depths }, effects: fx,
    extra: { family: FAMILY, single: toBase64(d), match: hashBytes([...d.slice(0, 2), ...d.slice(4)]) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.single ? fromBase64(c.extra.single) : null;
  if (own?.length === SINGLE) { r.mapped.push('the whole program'); return { data: Uint8Array.from(own), report: r, choices: [] }; }
  const d = initSingle(), set = (o, v, what) => { if (has(v)) { d[o] = fromUnit(v); r.mapped.push(what); } }; putName(d, 188, c?.name ?? '');
  const v = c?.voice ?? {}; if (v.mode === 'mono' || v.mode === 'legato') d[111] = 1; if (v.mode === 'unison') { d[112] = 127; if (has(v.unisonDetune)) d[114] = clamp(v.unisonDetune * 1.27, 0, 127); } if (v.mode) r.mapped.push(`Voices: ${v.mode}`);
  if (has(v.bendUp)) { d[21] = 64 + clamp(v.bendUp, 0, 63); r.mapped.push('Bend range'); if (has(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('Bend down: the same range as up'); } const move = has(v.transpose) ? v.transpose : has(v.octave) ? 12 * v.octave : 0; d[109] = 64 + clamp(move, -64, 63);
  if (v.portamento?.on) { d[1] = fromUnit(v.portamento.time); r.approximated.push('Portamento: its time, switch Glide on by hand'); }
  const osc = (c?.osc ?? []).filter((o) => o && o.on !== false); osc.slice(0, 3).forEach((o, i) => {
    const at = [26, 29, 33][i]; let semi = has(o.coarse) ? Math.round(o.coarse) : 0, ct = has(o.fine) ? o.fine : 0; const over = Math.round(ct / 100); semi += over; ct -= 100 * over; d[at + 1] = 64 + clamp(semi, -64, 63); d[at + 2] = clamp(64 + ct * 64 / 50, 0, 127); d[100 + i] = fromUnit(o.level ?? 0.8);
    r.mapped.push(`Oscillator ${i + 1}: tune, level`); r.dropped.push(`Oscillator ${i + 1}: wave ${String(o.wave ?? '').replace(/^rom:/, '') || '-'}. The guide does not name the waves of this unit: choose one by ear`);
  });
  for (let i = osc.length; i < 3; i++) d[100 + i] = 0; if (osc.length > 3) r.dropped.push(`${osc.length - 3} oscillators beyond three`);
  if (has(c?.mix?.balance) && osc.length === 2) { d[100] = fromUnit(Math.min(1, 1 - c.mix.balance) * 0.8); d[101] = fromUnit(Math.min(1, 1 + c.mix.balance) * 0.8); } set(22, c?.mix?.ring, 'Ring modulation'); if (c?.mix?.crossMod) { d[23] = fromUnit(c.mix.crossMod); r.approximated.push('Cross modulation: from oscillator 3 to 1'); }
  const f = c?.filter ?? {}, a = c?.amp ?? {}, p = c?.pitch ?? {};
  if (f.type === 'off') d[105] = 0; else if (f.type) { const steep = (f.slope ?? 24) > 12, i = TYPE.findIndex((x) => x && x[0] === f.type && (x[1] === 24) === steep); d[105] = i > 0 ? i : steep ? 4 : 1; if (i > 0 && (f.slope ?? 24) === TYPE[i][1]) r.mapped.push(`Filter: ${FILTERS[i]}`); else r.approximated.push(`Filter ${f.type} as ${FILTERS[d[105]]}`); } set(106, f.cutoff, 'Cutoff'); set(108, f.resonance, 'Resonance');
  for (const [e, n, what] of [[a.env, 1, 'Amplifier'], [f.env, 2, 'Filter']]) if (e) { const o = 5 * n - 1; for (const [k, i] of [['attack', 0], ['hold', 1], ['decay', 2], ['sustain', 3], ['release', 4]]) if (has(e[k])) d[o + i] = fromUnit(e[k], k === 'release' ? 126 : 127); r.approximated.push(`${what} envelope: the times go by position, the guide gives no curve`); }
  set(115, a.level, 'Level'); let line = 0; const lead = (source, to, depth, what) => { if (!depth) return; if (line > 15) { r.dropped.push(what); return; } d[52 + line] = source; d[68 + line] = to; d[84 + line] = NEUTRAL + clamp(depth * 64, -64, 63); line++; r.mapped.push(what); };
  lead(2, CUT, f.envDepth, 'Filter by its envelope'); lead(21, CUT, f.keyTrack, 'Filter key tracking'); lead(13, CUT, f.lfo1, 'Filter by LFO 1'); lead(14, CUT, f.lfo2, 'Filter by LFO 2'); lead(7, PITCH, p.lfo1, 'Pitch by LFO 1'); lead(8, PITCH, p.lfo2, 'Pitch by LFO 2'); lead(13, AMP, a.lfo1, 'Level by LFO 1'); lead(14, AMP, a.lfo2, 'Level by LFO 2');
  if (p.envDepth) { lead(3, PITCH, p.envDepth, 'Pitch by envelope 3'); if (p.env) { d[14] = fromUnit(p.env.attack); d[16] = fromUnit(p.env.decay); d[17] = 0; } } const vel = c?.velocity?.on === false ? {} : c?.velocity?.depths ?? {}; lead(19, CUT, vel.cutoff, 'Filter by velocity'); lead(19, AMP, vel.level, 'Level by velocity');
  (c?.lfo ?? []).slice(0, 2).forEach((l, i) => { const o = [37, 42][i]; if (l?.wave) { d[o] = LFO_TO[l.wave] ?? 0; if (LFO_TO[l.wave] === undefined) r.approximated.push(`LFO ${i + 1}: ${l.wave} as sine`); } if (has(l?.rate)) { d[o + 1] = fromUnit(l.rate, 110); r.approximated.push(`LFO ${i + 1} rate`); } if (has(l?.fade)) d[o + 2] = fromUnit(l.fade); });
  const fx = c?.effects ?? {}, live = (e) => e && (e.level ?? 1) > 0, rev = live(fx.reverb) ? fx.reverb : null, dly = live(fx.delay) ? fx.delay : null, mod = live(fx.chorus) ? fx.chorus : live(fx.modulation) ? fx.modulation : null;
  if (rev) { d[148] = 127; d[149] = /hall/i.test(rev.type) ? 2 : /room/i.test(rev.type) ? 1 : 0; d[118] = fromUnit(rev.level ?? 0.4); if (has(rev.time)) d[154] = fromUnit(rev.time); r.approximated.push(`Reverb as ${AUX1[d[149]]}`); }
  if (mod) { const k = effectKind(String(mod.type ?? 'chorus')), i = { chorus: 0, flanger: 1, phaser: 2 }[k] ?? 0; d[160] = 127; d[161] = i; d[119] = fromUnit(mod.level ?? 0.4); r.approximated.push(`${mod.type ?? 'Modulation'} as ${AUX2[i]}`); }
  if (dly) { const put = (o, type, send, time, fb) => { d[o] = 127; d[o + 1] = type; d[send] = fromUnit(dly.level ?? 0.4); if (has(dly.time)) d[time] = fromUnit(dly.time, time === 156 ? 110 : 127); if (has(dly.feedback)) d[fb] = fromUnit(dly.feedback); r.approximated.push('Delay'); }; if (!mod) put(160, 3, 119, 166, 167); else if (!rev) put(148, 4, 118, 156, 155); else r.dropped.push('Delay: both effects are in use'); }
  return { data: d, report: tidy(r), choices: [] };
}
export const _test = { route, INSERTS };

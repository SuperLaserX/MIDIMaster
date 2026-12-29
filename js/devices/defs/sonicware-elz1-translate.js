// Memories of the ELZ_1 <-> the shared synth model (core/mainlib/common.js). It has one synth engine at a time with one modulator, so a
// sound of two or three oscillators keeps its first one here. The modulator of the engine can move the pitch, that of the filter its frequency.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { hashBytes, tidy, clamp, effectKind } from './translate-helpers.js';
import { TYPES } from './sonicware-elz1-data.js';
import { MEMORY, FM_MODS, initMemory, nameOf, putName, typeOf, value, setValue, setType, wave } from './sonicware-elz1-file.js';

const FAMILY = 'sonicware-elz1', WAVES = ['sine', 'square', 'triangle', 'saw', 'saw-down', 'random', 'saw-down', 'saw'], has = Number.isFinite, LONGEST = 5000;
const toWave = (w) => ({ sine: 0, square: 1, pulse: 1, triangle: 2, saw: 3, supersaw: 3, 'saw-up': 3, 'saw-down': 4, 'sample-hold': 5, random: 5 })[w];
// a time as a place on a control: the middle is about a quarter of the longest time
const place = (ms) => Math.sqrt(Math.max(0, Math.min(1, ms / LONGEST))), msOf = (u) => Math.round(Math.max(0, Math.min(1, u)) ** 2 * LONGEST);
const ADSR = { 0: [0, 1, 2, 3], 1: [0, 2, 4, 5], 2: [0, 1, 2, 5], 3: [0, 2, 4, 8] };
const stages = (d, part, at) => { const v = (i) => value(d, part, at[i]); return { attack: place(v(0)), decay: place(v(1)), sustain: unit(v(2), 100), release: place(v(3)) }; };
const FILTER = { 1: ['lpf', 6], 2: ['lpf', 12], 3: ['hpf', 6], 4: ['hpf', 12], 5: ['bpf', 12], 9: ['notch', 12] };
const MODFX = { chorus: 1, vibrato: 2, phaser: 3, tremolo: 4, flanger: 5, pan: 6, ring: 7, wah: 8 }, MIX = { 1: 2, 3: 3, 5: 2, 7: 3 };
/** The plain wave nearest to a drawn one, by how well the two move together. */
export function nearest(w) {
  const n = w.length, shapes = { sine: (x) => Math.sin(2 * Math.PI * x), square: (x) => (x < 0.5 ? 1 : -1), triangle: (x) => 1 - 4 * Math.abs(((x + 0.25) % 1) - 0.5), saw: (x) => 2 * ((x + 0.5) % 1) - 1, 'saw-down': (x) => 1 - 2 * ((x + 0.5) % 1) };
  const mean = w.reduce((a, b) => a + b, 0) / n, size = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0)); if (!size) return 'sine'; let best = ['sine', -1];
  for (const [k, f] of Object.entries(shapes)) for (let s = 0; s < n; s++) { let sum = 0, own = 0; for (let i = 0; i < n; i++) { const y = f((((i + s) % n) + 0.5) / n); sum += (w[i] - mean) * y; own += y * y; } const fit = sum / size / Math.sqrt(own); if (fit > best[1] + 1e-6) best = [k, fit]; }
  return best[0];
}

export function toCommon(d) {
  const e = typeOf(d, 'osc'), v = (part, i) => value(d, part, i), type = TYPES.osc[e], osc = (w, more = {}) => ({ wave: w, coarse: 0, fine: v('set', 3), level: 1, ...more });
  const list = e === 0 ? [osc(WAVES[v('osc', 1)], { pulseWidth: unit(v('osc', 2), 20) })] : e === 1 ? [osc(WAVES[v('osc', 0)], { pulseWidth: unit(v('osc', 1), 20) })] : e === 2 ? [osc(WAVES[v('osc', 0)]), osc(WAVES[v('osc', 1)])] : e === 9 || e === 10 ? [osc('noise')] : type.waves ? [osc(nearest([...wave(d, 0)]))] : [osc(`rom:${type.name}`)];
  const mods = typeOf(d, 'mod') >= 0 ? ['mod'] : FM_MODS, pitchAt = type.targets.indexOf('Pitch'), pick = (t) => mods.find((k) => typeOf(d, k) === t && v(k, 0) === pitchAt && v(k, t === 1 ? 4 : 3)), lfoPart = pick(1), envPart = pick(2), f = typeOf(d, 'filter'), fm = typeOf(d, 'fmod'), freq = fm && v('fmod', 0) === 0;
  const lfo = (part) => ({ wave: v(part, 2) === 5 ? 'sample-hold' : WAVES[v(part, 2)] ?? 'sine', rate: unit(v(part, 3), 100), fade: unit(v(part, 1), 2000) }), sign = (part) => (v(part, 2) ? -1 : 1) * unit(v(part, 3), 100);
  const voice = typeOf(d, 'voice'), fx = {}, r = typeOf(d, 'reverb'), l = typeOf(d, 'delay'), m = typeOf(d, 'modfx');
  if (r && r !== 6 && r !== 7 && r !== 8) fx.reverb = { type: TYPES.reverb[r].name, level: unit(v('reverb', r === 4 ? 3 : 0), 100), ...(r === 4 ? { time: unit(v('reverb', 1), 100) } : {}) };
  if (l && l < 5) fx.delay = { type: TYPES.delay[l].name, time: unit(v('delay', 0), 2000), feedback: unit(v('delay', 2), 100), level: unit(v('delay', 3), 100) }; else if (l === 5) fx.reverb ??= { type: 'Reverb', level: unit(v('delay', 0)), time: unit(v('delay', 1)) };
  if (m) fx.modulation = { type: TYPES.modfx[m].name.toLowerCase(), level: MIX[m] === undefined ? 1 : unit(v('modfx', MIX[m]), 100), ...([1, 2, 3, 5].includes(m) ? { rate: unit(v('modfx', 0), 100) } : {}) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), category: categoryFromName(nameOf(d))?.id,
    voice: { mode: ['poly', 'mono', 'legato', 'unison'][voice], octave: v('set', 0), ...(voice === 1 || voice === 2 ? { portamento: { on: v('voice', 1) > 0, time: unit(v('voice', 1), 100) } } : {}) },
    osc: list, pitch: { lfo1: lfoPart ? unit(v(lfoPart, 4), 100) : 0, lfo2: 0, envDepth: envPart ? sign(envPart) : 0, ...(envPart ? { env: { attack: place(v(envPart, 4)), decay: place(v(envPart, 5)) } } : {}) },
    filter: { type: FILTER[f]?.[0] ?? 'off', ...(FILTER[f] ? { slope: FILTER[f][1], cutoff: unit(v('filter', 0) - 1, 49), resonance: f === 2 || f === 4 ? unit(v('filter', 1), 100) : 0 } : { cutoff: 1, resonance: 0 }), envDepth: freq && fm === 2 ? sign('fmod') : 0, lfo1: 0, lfo2: freq && fm === 1 ? unit(v('fmod', 4), 100) : 0, ...(freq && fm === 2 ? { env: stages(d, 'fmod', [4, 5, 6, 7]) } : {}) },
    amp: { level: unit(v('set', 1)), env: stages(d, 'env', ADSR[typeOf(d, 'env')]) },
    lfo: [lfoPart ? lfo(lfoPart) : { wave: 'sine', rate: 0.3, fade: 0 }, freq && fm === 1 ? lfo('fmod') : { wave: 'sine', rate: 0.3, fade: 0 }], effects: fx,
    extra: { family: FAMILY, memory: toBase64(d), match: hashBytes(d.subarray(28)) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.memory ? fromBase64(c.extra.memory) : null;
  if (own?.length === MEMORY) { r.mapped.push('the whole memory'); return { data: Uint8Array.from(own), report: r, choices: [] }; }
  const d = initMemory(c?.name ?? ''), v = c?.voice ?? {}, oscs = (c?.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), o = oscs[0], put = (part, i, x) => setValue(d, part, i, Math.round(x));
  const amount = (part, i, u, max = 100, min = 0) => put(part, i, min + Math.max(0, Math.min(1, u ?? 0)) * (max - min)); let coarse = 0;
  if (o) {
    const w = String(o.wave ?? ''), plain = toWave(w), word = plain === undefined ? Object.keys({ sine: 0, square: 1, triangle: 2, saw: 3 }).find((k) => w.toLowerCase().includes(k)) : null;
    if (/noise/i.test(w)) { setType(d, 'osc', 9); put('osc', 0, /pink/i.test(w) ? 1 : 0); r.approximated.push('Oscillator 1: noise as Masked noise'); }
    else { put('osc', 0, plain ?? toWave(word) ?? 3); if (plain === undefined || w === 'supersaw') r.approximated.push(`Oscillator 1: ${w.replace(/^rom:/, '') || 'its wave'} as ${TYPES.osc[1].values[0].options[value(d, 'osc', 0)][1]}`); else r.mapped.push(`Oscillator 1: ${w}`); if (value(d, 'osc', 0) === 1 && has(o.pulseWidth)) put('osc', 1, clamp(o.pulseWidth * 20, 3, 10)); }
    coarse = has(o.coarse) ? o.coarse : 0; if (has(o.fine) && o.fine) { put('set', 3, clamp(o.fine, -75, 75)); put('set', 2, 1); r.approximated.push('Fine tune: as the tune of the memory'); }
  }
  for (const [i, x] of oscs.entries()) if (i) r.dropped.push(`Oscillator ${i + 1}: ${String(x.wave ?? '').replace(/^rom:/, '')}. The ELZ_1 has one engine at a time`);
  const semis = coarse + 12 * (v.octave ?? 0) + (v.transpose ?? 0), oct = clamp(semis / 12, -2, 2); put('set', 0, oct); if (semis - 12 * oct) r.dropped.push(`${semis - 12 * oct} semitones of tuning: only whole octaves, two up or down`);
  const mode = { mono: 1, legato: 2, unison: 3 }[v.mode]; if (mode) { setType(d, 'voice', mode); (mode === 3 ? r.approximated : r.mapped).push(mode === 3 ? 'Unison: a second note an octave down' : `Voices: ${v.mode}`); }
  if (v.portamento?.on) { if (mode === 1 || mode === 2) { amount('voice', 1, v.portamento.time); r.approximated.push('Glide time'); } else r.dropped.push('Portamento: only with Mono and Legato'); }
  const f = c?.filter ?? {}, a = c?.amp ?? {}, p = c?.pitch ?? {}, kind = { lpf: 1, hpf: 3, bpf: 5, notch: 9 }[f.type], env = (part, at, e) => { for (const [i, k] of ['attack', 'decay', 'sustain', 'release'].entries()) if (has(e?.[k])) put(part, at[i], k === 'sustain' ? 100 * Math.max(0, Math.min(1, e[k])) : msOf(e[k])); };
  if (kind) {
    const steep = kind < 5 && ((f.slope ?? 12) > 6 || f.resonance > 0) ? 1 : 0, t = kind + steep, name = TYPES.filter[t].name; setType(d, 'filter', t); amount('filter', 0, f.cutoff ?? 1, 50, 1); if (steep) amount('filter', 1, f.resonance, 100, 1); else if (f.resonance) r.approximated.push('Resonance: this filter has a band width instead');
    if (kind < 5 && (f.slope ?? 12) === (steep ? 12 : 6)) r.mapped.push(`Filter: ${name}`); else r.approximated.push(`Filter ${f.type} ${f.slope ?? ''} as ${name}`.replace('  ', ' '));
    const byLfo = f.lfo1 ? 0 : f.lfo2 ? 1 : -1; // one modulator: the envelope goes first
    if (f.envDepth) { setType(d, 'fmod', 2); put('fmod', 0, 0); put('fmod', 2, f.envDepth < 0 ? 1 : 0); amount('fmod', 3, Math.abs(f.envDepth)); env('fmod', [4, 5, 6, 7], f.env); r.approximated.push('Filter envelope: times by position'); if (byLfo >= 0) r.dropped.push('Filter by LFO: the filter has one modulator, its envelope has it'); }
    else if (byLfo >= 0) lfo('fmod', 0, c?.lfo?.[byLfo], byLfo ? f.lfo2 : f.lfo1, 'Filter by LFO'); if (f.keyTrack) r.dropped.push('Filter key tracking');
  } else if (f.type && f.type !== 'off') r.dropped.push(`Filter ${f.type}`);
  function lfo(part, target, l, depth, what) { setType(d, part, 1); put(part, 0, target); if (l?.fade) amount(part, 1, l.fade, 2000); put(part, 2, toWave(l?.wave) ?? 0); amount(part, 3, l?.rate ?? 0.3, 100, 1); amount(part, 4, Math.abs(depth)); r.approximated.push(`${what}: rate and depth by position`); }
  const at = TYPES.osc[typeOf(d, 'osc')].targets.indexOf('Pitch'), n = p.lfo1 ? 0 : p.lfo2 ? 1 : -1;
  if (n >= 0) { lfo('mod', at, c?.lfo?.[n], n ? p.lfo2 : p.lfo1, 'Pitch by LFO'); if (p.envDepth) r.dropped.push('Pitch by envelope: the engine has one modulator, the LFO has it'); }
  else if (p.envDepth) { setType(d, 'mod', 2); put('mod', 0, at); put('mod', 2, p.envDepth < 0 ? 1 : 0); amount('mod', 3, Math.abs(p.envDepth)); env('mod', [4, 5, 6, 7], { sustain: 0, release: 0, ...p.env }); r.approximated.push('Pitch by envelope: times by position'); }
  if (a.env) { env('env', ADSR[0], a.env); r.approximated.push('Amplifier envelope: times by position'); } if (has(a.level)) { amount('set', 1, a.level, 127); r.mapped.push('Level'); } if (a.lfo1 || a.lfo2) r.dropped.push('Level by LFO');
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), rev = live(fx.reverb), dly = live(fx.delay), mod = live(fx.chorus) ?? live(fx.modulation);
  if (rev) { const t = /hall/i.test(rev.type) ? 2 : /plate/i.test(rev.type) ? 3 : has(rev.time) ? 4 : 1; setType(d, 'reverb', t); amount('reverb', t === 4 ? 3 : 0, rev.level ?? 0.3); if (t === 4) amount('reverb', 1, rev.time); r.approximated.push(`Reverb as ${TYPES.reverb[t].name}`); }
  if (dly) { setType(d, 'delay', /ping/i.test(dly.type) ? 4 : /tape/i.test(dly.type) ? 2 : /reverse/i.test(dly.type) ? 3 : 1); if (has(dly.time)) amount('delay', 0, dly.time, typeOf(d, 'delay') === 3 ? 1000 : 2000, 1); if (has(dly.feedback)) amount('delay', 2, dly.feedback); amount('delay', 3, dly.level ?? 0.3); r.approximated.push('Delay: time by position'); }
  if (mod) { const k = effectKind(String(mod.type ?? 'chorus')), t = MODFX[k] ?? 1; setType(d, 'modfx', t); if ([1, 2, 3, 5].includes(t) && has(mod.rate)) amount('modfx', 0, mod.rate); if (MIX[t] !== undefined) amount('modfx', MIX[t], mod.level ?? 0.5); r.approximated.push(`${mod.type ?? 'Modulation'} as ${TYPES.modfx[t].name}`); }
  if (c?.velocity?.on !== false && Object.values(c?.velocity?.depths ?? {}).some(Boolean)) r.dropped.push('Velocity depths: the ELZ_1 has no setting for them');
  putName(d, c?.name ?? ''); return { data: d, report: tidy(r), choices: [] };
}

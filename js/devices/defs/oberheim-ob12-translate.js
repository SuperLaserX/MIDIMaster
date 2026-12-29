// OB-12 timbres and programs to and from the common sound format. A timbre has two oscillators whose saw, triangle and pulse sound
// together, a ring modulator, noise, an envelope for both pitches, two filters with one envelope, an amplifier envelope and two LFOs.
// Assumed, the OS does not show it: "Osc 2" of the balance goes from osc 1 alone (0) to osc 2 alone (100); filters of 12 dB each.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import * as D from './oberheim-ob12-data.js';

const FAMILY = 'oberheim-ob12', num = Number.isFinite;
const u = (v) => v / 127, bi = (v) => Math.max(-1, Math.min(1, (v - 64) / 63)), to = (x) => clamp(127 * x, 0, 127), toBi = (x) => clamp(64 + 63 * x, 0, 127);
const LFO = ['saw', 'triangle', 'square', 'sample-hold'], LFO_OF = { saw: 0, 'saw-up': 0, 'saw-down': 0, triangle: 1, sine: 1, square: 2, 'sample-hold': 3, random: 3, noise: 3 };
const TYPES = ['lpf', 'bpf', 'hpf', 'off'];
/** The three waves of an oscillator: on, level and, for the pulse, the width; then the depths of its modulation. */
const OSC = [
  { waves: [['saw', 0x24, 0x25], ['triangle', 0x27, 0x28], ['square', 0x2a, 0x2b]], width: 0x2c, pwm: [0x2f, 0x30, 0x31], lfo1: 0x2d, lfo2: 0x15, env: 0x21, octave: 0x70 },
  { waves: [['saw', 0x33, 0x34], ['triangle', 0x36, 0x37], ['square', 0x39, 0x3a]], width: 0x3b, pwm: [0x3e, 0x3f, 0x40], lfo1: 0x3c, lfo2: 0x16, env: 0x22, octave: 0x71 },
];
const largest = (l) => l.reduce((a, x) => (Math.abs(x) > Math.abs(a) ? x : a), 0);

export function timbreToCommon(d) {
  const osc = [], more = [], mode = d[0x69], b = u(d[0x1a]), levels = [Math.min(1, 2 * (1 - b)), Math.min(1, 2 * b)];
  OSC.forEach((o, i) => {
    const on = o.waves.filter(([, sw, lv]) => d[sw] && d[lv]).sort((x, y) => d[y[2]] - d[x[2]]);
    const pitch = { coarse: 12 * (d[o.octave] - 64) + (i && d[0x42] ? d[0x45] - 64 : 0), fine: i && d[0x42] ? d[0x46] - 64 : 0, sync: !!(i && d[0x41]) };
    on.forEach(([wave, , lv], k) => (k ? more : osc).push({ on: true, wave, level: u(d[lv]) * levels[i], pulseWidth: u(d[o.width]) / 2, pwmDepth: Math.abs(bi(largest(o.pwm.map((a) => d[a] - 64)) + 64)), ...pitch }));
    if (!on.length) osc.push({ on: false, wave: 'saw', level: 0, ...pitch });
  });
  if (d[0x1c]) more.push({ on: true, wave: 'noise', level: u(d[0x1c]) });
  const p1 = bi(d[0x2d]), p2 = bi(d[0x3c]), e1 = bi(d[0x21]), e2 = bi(d[0x22]), kind = d[0x54] === 3 && d[0x55] !== 3 ? d[0x55] : d[0x54];
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d),
    voice: { mode: d[0x6b] ? 'unison' : ['poly', 'mono', 'legato'][mode] ?? 'poly', legato: mode === 2, portamento: { on: !!d[0x67], time: u(d[0x68]) }, bendUp: d[0x9b] ? d[0x9c] : 0, bendDown: d[0x9b] ? d[0x9c] : 0, ...(d[0x6b] ? { unisonDetune: d[0x6d] } : {}) },
    osc: [...osc, ...more],
    mix: { balance: 2 * b - 1, ring: u(d[0x1b]), crossMod: u(d[0x32]) },
    pitch: { lfo1: largest([p1, p2]), lfo2: largest([bi(d[0x15]), bi(d[0x16])]), envDepth: largest([e1, e2]), env: { attack: u(d[0x1d]), decay: u(d[0x1e]) }, target: (e2 || p2) && !e1 && !p1 ? 'osc2' : 'osc1+2' },
    filter: { type: TYPES[kind] ?? 'lpf', slope: d[0x54] === 0 && d[0x55] === 0 && d[0x56] === 0 ? 24 : 12, cutoff: kind === 3 ? 1 : u(d[0x51]), resonance: u(d[0x52]), keyTrack: bi(d[0x57]), envDepth: bi(d[0x4f]), lfo1: bi(d[0x50]), lfo2: bi(d[0x17]), env: adsr(u(d[0x48]), u(d[0x49]), u(d[0x4c]), u(d[0x4e])) },
    amp: { level: u(d[0x63]), lfo1: bi(d[0x64]), lfo2: bi(d[0x18]), pan: d[0x65] ? 'auto' : 'off', env: adsr(u(d[0x5c]), u(d[0x5d]), u(d[0x60]), u(d[0x62])) },
    lfo: [{ wave: LFO[d[0x0e]] ?? 'triangle', rate: u(d[0x0d]), fade: u(d[0x11]) }, { wave: LFO[d[0x13]] ?? 'triangle', rate: u(d[0x12]) }],
    velocity: { on: !!d[0x73], depths: Object.fromEntries([['amp level', 0x77], ['filter cutoff', 0x7a], ['filter envelope', 0x7d]].map(([t, o]) => [t, ((d[o] << 24) >> 24) / 100])) },
    extra: { family: FAMILY, model: FAMILY, timbre: toBase64(d), match: hashBytes(d.subarray(13)) },
  };
}

export function timbreFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.timbre ? fromBase64(c.extra.timbre) : null;
  if (mine?.length === D.TIMBRE) { r.mapped.push('the whole timbre'); return { data: mine, report: r }; }
  const d = base?.length === D.TIMBRE ? Uint8Array.from(base) : D.initTimbre();
  const put = (at, v, what) => { if (!num(v)) return; d[at] = v; if (what) r.mapped.push(what); }, level = (at, x, what) => { if (num(x)) put(at, to(x), what); }, depth = (at, x, what) => { if (num(x)) put(at, toBi(x), what); };
  if (c.name) D.putName(d, c.name);
  // the voices
  const v = c.voice || {};
  if (v.mode) { put(0x69, { mono: 1, legato: 2 }[v.mode] ?? 0, 'voice mode'); put(0x6b, v.mode === 'unison' ? 1 : 0); }
  if (v.legato && v.mode === 'mono') put(0x69, 2);
  if (v.portamento) { put(0x67, v.portamento.on ? 1 : 0, 'portamento'); level(0x68, v.portamento.time); }
  if (num(v.bendUp)) { put(0x9b, v.bendUp ? 1 : 0); d[0x9d] = d[0x9b] ? 64 : 0; put(0x9c, clamp(Math.abs(v.bendUp), 0, 24), 'bend range'); if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('one bend range for up and down'); }
  if (num(v.unisonDetune)) put(0x6d, clamp(v.unisonDetune, 0, 100), 'unison detune');
  // the oscillators: a third one joins the first two with its own wave
  const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0), noise = all.find((o) => o.wave === 'noise'), tones = all.filter((o) => o.wave !== 'noise');
  const semis = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (v.octave || 0);
  if (c.osc) {
    for (const o of OSC) for (const [, sw, lv] of o.waves) { d[sw] = 0; d[lv] = 0; }
    const used = [null, null];
    for (const o of tones) {
      const w = String(o.wave ?? 'saw'), k = /square|pulse/.test(w) ? 2 : /triangle|sine/.test(w) ? 1 : 0;
      let i = used.findIndex((x) => x === null); if (i < 0) i = OSC.findIndex((x, n) => !d[x.waves[k][1]] && semis(used[n]) === semis(o));
      if (i < 0) { r.dropped.push('an oscillator more than two'); continue; }
      used[i] ??= o; const q = OSC[i]; d[q.waves[k][1]] = 1; d[q.waves[k][2]] = 127;
      if (k === 2) { put(q.width, to(Math.min(1, 2 * Math.min(o.pulseWidth ?? 0.5, 1 - (o.pulseWidth ?? 0.5)))), 'pulse width'); depth(q.pwm[0], o.pwmDepth ?? 0); }
      if (!/^(saw|square|triangle)$/.test(w)) r.approximated.push(`waveform ${w.replace(/^rom:/, '')} as ${['saw', 'triangle', 'pulse'][k]}`);
      r.mapped.push('oscillator waves');
    }
    const [one, two] = used, a = one?.level ?? 1, b = two?.level ?? 1;
    const oct = one ? clamp(semis(one) / 12, -2, 2) : 0; put(0x70, 64 + oct, one && 'oscillator pitch');
    if (one && (semis(one) !== 12 * oct || one.fine)) r.approximated.push('osc 1 tuned in octaves only');
    if (two) { const s = semis(two), o2 = clamp(Math.trunc(s / 24) * 2, -2, 2); put(0x71, 64 + o2); put(0x45, 64 + clamp(s - 12 * o2, -24, 24)); put(0x46, 64 + clamp((two.fine ?? 0) - (one?.fine ?? 0), -50, 50), two.fine && 'detune'); d[0x42] = 1; } else { d[0x71] = 64; d[0x45] = 64; d[0x46] = 64; }
    put(0x41, tones.some((o) => o.sync) ? 1 : 0, tones.some((o) => o.sync) && 'sync');
    put(0x1a, two ? to(num(c.mix?.balance) ? (c.mix.balance + 1) / 2 : a > b ? b / a / 2 : a < b ? 1 - a / b / 2 : 0.5) : 0, 'oscillator mix');
    level(0x1c, noise ? noise.level ?? 1 : 0, noise && 'noise');
  }
  level(0x1b, c.mix?.ring, c.mix?.ring && 'ring modulation'); level(0x32, c.mix && num(c.mix.crossMod) ? Math.abs(c.mix.crossMod) : undefined, c.mix?.crossMod && 'FM of osc 1 by osc 2');
  // pitch, filter, amplifier
  const p = c.pitch || {}, second = p.target === 'osc2';
  if (num(p.lfo1)) { depth(0x2d, second ? 0 : p.lfo1, 'pitch by LFO 1'); depth(0x3c, p.lfo1); }
  if (num(p.lfo2)) { depth(0x15, second ? 0 : p.lfo2, 'pitch by LFO 2'); depth(0x16, p.lfo2); }
  if (num(p.envDepth)) { depth(0x21, second ? 0 : p.envDepth, 'pitch envelope'); depth(0x22, p.envDepth); level(0x1d, p.env?.attack); level(0x1e, p.env?.decay); }
  const f = c.filter || {}, m = c.amp || {};
  const env = (e, at, what) => { if (!e) return; level(at[0], e.attack, what); level(at[1], e.decay); level(at[2], e.sustain); level(at[3], e.release); };
  if (f.type) { const k = TYPES.indexOf(f.type); put(0x54, k < 0 ? 0 : k, 'filter type'); if (k < 0) r.approximated.push(`filter type ${f.type} as low-pass`); d[0x56] = 0; put(0x55, k === 0 && f.slope >= 18 ? 0 : 3); d[0x53] = 103; }
  level(0x51, f.cutoff, 'filter cutoff'); level(0x52, f.resonance, 'resonance'); depth(0x57, f.keyTrack, 'filter keyboard tracking'); depth(0x4f, f.envDepth, 'filter envelope depth'); depth(0x50, f.lfo1, 'filter by LFO 1'); depth(0x17, f.lfo2);
  env(f.env, [0x48, 0x49, 0x4c, 0x4e], 'filter envelope'); env(m.env, [0x5c, 0x5d, 0x60, 0x62], 'amplifier envelope');
  level(0x63, m.level, 'level'); depth(0x64, m.lfo1, 'level by LFO 1'); depth(0x18, m.lfo2); if (m.pan) put(0x65, m.pan === 'auto' ? 1 : 0, 'autopan');
  [[0x0e, 0x0d, 0x11], [0x13, 0x12]].forEach(([w, rate, fade], i) => { const l = c.lfo?.[i]; if (!l) return; if (l.wave) { put(w, LFO_OF[l.wave] ?? 1, `LFO ${i + 1}`); if (LFO_OF[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`LFO ${i + 1} wave ${l.wave} as triangle`); } level(rate, l.rate); if (fade) level(fade, l.fade); });
  const vel = c.velocity;
  if (vel) { put(0x73, vel.on === false ? 0 : 1, 'velocity'); if (vel.on !== false) { d[0x74] = 1; [['amp level', 0x77], ['filter cutoff', 0x7a], ['filter envelope', 0x7d]].forEach(([t, o]) => { if (num(vel.depths?.[t])) d[o] = clamp(100 * vel.depths[t], -100, 100) & 255; }); } }
  if (Object.values(c.effects || {}).some((e) => (e?.level ?? 0) > 0)) r.dropped.push('effects (they belong to the program)');
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- programs
const KEYBOARD = { 1: 'single', 2: 'layer', 4: 'split' };
export function programToCommon(d) {
  const parts = Array.from({ length: D.PART_COUNT }, (_, p) => { const a = D.partAt(p); return { on: !!d[a + 2], program: d[a], level: u(d[a + 7]), transpose: d[a + 5] - 64 + d[0x0d] - 64, low: d[a + 3], high: d[a + 4] }; });
  const mode = KEYBOARD[d[0x0e] & 7] ?? 'single';
  return { model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d), keyMode: mode, parts: mode === 'single' ? parts.map((x, i) => ({ ...x, on: i === 0 && x.on })) : parts, extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d.subarray(13)) } };
}
export function programFromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === D.PROGRAM) { r.mapped.push('the whole program'); return { data: mine, report: r }; }
  const d = base?.length === D.PROGRAM ? Uint8Array.from(base) : D.initProgram(), parts = (c.parts || []).filter((x) => x && x.on !== false);
  if (c.name) D.putName(d, c.name);
  if (parts.length > D.PART_COUNT) r.dropped.push(`${parts.length - D.PART_COUNT} more part(s)`);
  const split = c.keyMode === 'split' || (parts.length > 1 && parts.some((x) => (x.low ?? 0) > 21 || (x.high ?? 127) < 108));
  d[0x0e] = parts.length < 2 ? 1 : split ? 4 : 2; r.mapped.push('parts');
  for (let p = 0; p < D.PART_COUNT; p++) {
    const a = D.partAt(p), x = parts[p]; d[a + 2] = x ? 1 : 0; if (!x) continue;
    const half = split && num(c.splitPoint) && parts.length === 2 && !num(x.low) && !num(x.high);
    d[a + 3] = clamp(x.low ?? (half && p ? c.splitPoint : 21), 21, 108); d[a + 4] = Math.max(d[a + 3], clamp(x.high ?? (half && !p ? c.splitPoint - 1 : 108), 21, 108));
    if (num(x.level)) d[a + 7] = to(x.level);
    if (num(x.transpose)) { d[a + 5] = 64 + clamp(x.transpose, -12, 12); if (Math.abs(x.transpose) > 12) r.approximated.push('transpose limited to 12 semitones'); }
  }
  if (parts.length) r.approximated.push('the timbres: choose them, the numbers of another instrument do not name these sounds');
  if (c.effects) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}

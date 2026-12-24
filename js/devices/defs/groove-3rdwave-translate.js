// 3rd Wave programs <-> the shared synth model (core/mainlib/common.js). A program has up to four parts; the shared model describes one
// sound, so it takes the first part that plays. A whole program comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import * as X from './groove-3rdwave-codec.js';
import { FX1, FX2, SOURCES } from './groove-3rdwave-params.js';

export const FAMILY = 'groove-3rdwave';
const { get, put } = X;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const [SAW, SQUARE, SUPERSAW, SINE, PINK, BLUE, TRIANGLE] = [0, 1, 2, 3, 4, 5, 6];
const WAVES = ['saw', 'pulse', 'supersaw', 'sine', 'noise', 'noise', 'triangle'];
const WAVE_AT = { saw: SAW, square: SQUARE, pulse: SQUARE, supersaw: SUPERSAW, sine: SINE, noise: PINK, triangle: TRIANGLE, 'triangle-mod': TRIANGLE };
const LFO_WAVES = ['triangle', 'saw', 'saw-down', 'square', 'pulse', 'pulse', 'pulse', 'sample-hold', 'sine'];
const LFO_AT = { triangle: 0, saw: 1, 'saw-down': 2, square: 3, pulse: 4, 'sample-hold': 7, random: 7, sine: 8 };
const [PITCH, CUTOFF, SVF_CUTOFF, AMP] = [4, 26, 29, 43];
const EFFECTS = { bbd: 'delay', stereo: 'delay', tape: 'delay', chorus: 'chorus', phaser: 'phaser', flanger: 'flanger', distortion: 'distortion', leslie: 'rotary', ring: 'ring', room: 'reverb', hall: 'reverb', plate: 'reverb', shimmer: 'reverb' };
const MODULATION = { chorus: 'chorus', flanger: 'flanger', phaser: 'phaser', rotary: 'leslie', leslie: 'leslie', ring: 'ring', distortion: 'distortion' };
const bi = (v) => Math.max(-1, Math.min(1, (v - 127) / 127));
const fromBi = (v) => clamp(127 + v * 127, 0, 254);

/** The first part that plays, 0-3. */
export const mainPart = (d) => { const bits = get(d, 61); const i = [0, 1, 2, 3].find((p) => bits & (1 << p)); return i ?? 0; };

export function programToCommon(d, names) {
  const p = mainPart(d);
  const g = (n) => get(d, n, p);
  const osc = [0, 1, 2].map((i) => {
    const v = g(102 + i), type = v >> 7, at = v & 127;
    const analog = type === X.A;
    const label = X.waveLabel(type, at);
    const name = names?.get?.(`${type}:${at}`);
    const wave = analog ? WAVES[at] ?? 'saw' : type === X.S ? `sample:${name || label}` : `rom:${name || label}`;
    return { on: g(255 + i) > 0, wave, coarse: g(249 + i) - 64, fine: g(252 + i) - 50, level: unit(g(255 + i)), ...(analog ? (wave === 'pulse' ? { pulseWidth: unit(g(258 + i)) } : { control1: unit(g(258 + i)) }) : { control1: unit(g(105 + i), 63) }), ...(g(237 + i) ? { sync: true } : {}) };
  });
  const env = (i) => ({ attack: unit(g(117 + i)), decay: unit(g(121 + i)), sustain: unit(g(331 + i)), release: unit(g(125 + i)) });
  const to = (i, dest) => (g(213 + i) === dest ? bi(g(312 + i)) : 0);
  const matrix = (src, dest) => { for (let k = 0; k < 16; k++) if (g(181 + k) === src && g(197 + k) === dest) return bi(g(296 + k)); return 0; };
  // the state-variable filter stands for the filter when the low-pass is open
  const svf = g(283) === 127 && !g(284) && g(286) < 127;
  const mode = g(289);
  const [cutoff, res, key, amt, vel, dest] = svf ? [286, 287, 288, 133, 336, SVF_CUTOFF] : [283, 284, 285, 129, 335, CUTOFF];
  const pitchEnv = [2, 3].find((i) => g(213 + i + 2) === PITCH && g(129 + i) !== 127);
  const effects = {};
  [[226, 227, 323, FX1, 324], [230, 231, 327, FX2, 328]].forEach(([on, type, mix, kinds, at]) => {
    const kind = kinds[g(type)];
    if (!g(on) || !EFFECTS[kind] || !g(mix)) return;
    const e = EFFECTS[kind];
    if (e === 'delay') effects.delay ??= { type: kind, time: unit(g(at), 255), feedback: unit(g(at + 1), 255), level: unit(g(mix)) };
    else if (e === 'reverb') effects.reverb ??= { type: kind, time: unit(g(at), 255), level: unit(g(mix)) };
    else effects.modulation ??= { type: e, level: unit(g(mix)) };
  });
  const [l1, l2] = [g(255) / 127, g(256) / 127];
  const unison = get(d, 397 + p);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: unison ? 'unison' : 'poly', ...(unison ? { unisonDetune: Math.round((get(d, 409 + p) * 50) / 127) } : {}), portamento: { on: g(242) > 0, time: unit(g(341)) }, bendUp: get(d, 36), bendDown: get(d, 37) },
    osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ...([261, 262, 263].some((n) => g(n)) ? { crossMod: unit(Math.max(g(261), g(262), g(263))) } : {}) },
    pitch: { lfo1: to(0, PITCH), lfo2: to(1, PITCH), envDepth: pitchEnv === undefined ? 0 : bi(g(129 + pitchEnv)), ...(pitchEnv === undefined ? {} : { env: { attack: unit(g(117 + pitchEnv)), decay: unit(g(121 + pitchEnv)) } }) },
    filter: { type: svf ? (g(111) ? 'bpf' : mode > 64 ? 'hpf' : 'lpf') : 'lpf', slope: svf ? 12 : 24, cutoff: unit(g(cutoff)), resonance: unit(g(res)), keyTrack: unit(g(key)), envDepth: bi(g(amt)), lfo1: to(0, dest), lfo2: to(1, dest), env: env(0) },
    amp: { level: Math.min(1, get(d, 342, p) / 127), lfo1: to(0, AMP), lfo2: to(1, AMP), env: env(1), pan: g(352) === 64 ? 'off' : 'manual' },
    lfo: [0, 1].map((i) => ({ wave: LFO_WAVES[g(169 + i)] ?? 'triangle', rate: unit(g(161 + i), 255), fade: unit(g(292 + i)) })),
    ...(Object.keys(effects).length ? { effects } : {}),
    velocity: { on: g(343) > 0 || g(vel) > 0, depths: { level: unit(g(343)), cutoff: unit(g(vel)) } },
    ...(matrix(SOURCES.indexOf('Mod wheel'), CUTOFF) ? { controller: { depths: { cutoff: matrix(SOURCES.indexOf('Mod wheel'), CUTOFF) } } } : {}),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(Uint8Array.from(d)), match: hashBytes(d) },
  };
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.program) { r.mapped.push('the whole program (the same instrument)'); return { data: X.complete(fromBase64(c.extra.program)), report: r }; }
  const d = Uint8Array.from(base?.length ? base : X.initProgram());
  const s = (n, v, what) => { put(d, n, v, 0); if (what) r.mapped.push(what); };
  const U = (n, v, what, max = 127) => { if (num(v)) s(n, fromUnit(v, max), what); };
  const B = (n, v, what) => { if (num(v)) s(n, fromBi(v), what); };
  put(d, 61, 1); put(d, 55, 0); put(d, 69, 0);

  const all = (c?.osc || []).filter((o) => o && o.on !== false);
  if (all.length) {
    const bal = num(c.mix?.balance) ? c.mix.balance : 0;
    for (let i = 0; i < 3; i++) {
      const o = all[i], name = `Oscillator ${i + 1}`;
      if (!o) { s(255 + i, 0); continue; }
      const wave = String(o.wave || 'saw');
      const at = WAVE_AT[wave];
      s(102 + i, (X.A << 7) | (at ?? SAW));
      if (at === undefined) r.approximated.push(`${name} ${wave.replace(/^(rom|sample):/, '')} → sawtooth`); else if (wave === 'triangle-mod') r.approximated.push(`${name} ${wave} → triangle`); else r.mapped.push(`${name} ${wave}`);
      s(258 + i, at === SQUARE ? fromUnit(wave === 'square' && !num(o.pulseWidth) ? 0.5 : o.pulseWidth ?? 0.5) : at === SUPERSAW ? fromUnit(o.control1 ?? 0.4) : 64);
      const cents = Math.round((o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : num(o.coarse) ? o.coarse : 0) * 100 + (num(o.fine) ? o.fine : 0));
      const semi = Math.round(cents / 100);
      s(249 + i, clamp(64 + semi, 0, 127)); s(252 + i, clamp(50 + cents - 100 * semi, 0, 100), `${name} pitch`);
      s(255 + i, fromUnit(num(o.level) ? o.level : i > 1 ? 1 : i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)));
      if (o.sync) { if (i < 2 && all[i + 1]) { s(237 + i, 1); r.mapped.push(`${name} sync`); } else if (i === 1) { s(238, 0); s(237, 1); r.approximated.push('Oscillator 2 sync → oscillator 1 synced to 2'); } else r.dropped.push(`${name} sync`); }
    }
    if (all.length > 3) r.dropped.push(`${all.length - 3} oscillator(s) beyond three`);
    if (c.mix?.crossMod) { U(261, num(c.mix.crossMod) ? c.mix.crossMod : 0.4); r.approximated.push('Cross modulation → linear FM from oscillator 2'); }
    if (c.mix?.ring) r.dropped.push('Ring modulation between oscillators');
  }

  const v = c?.voice || {};
  if (v.mode) {
    const one = v.mode !== 'poly';
    put(d, 397, one ? 1 : 0);
    if (one) { put(d, 401, v.mode === 'unison' ? 4 : 1); if (v.mode === 'unison' && num(v.unisonDetune)) put(d, 409, clamp((v.unisonDetune * 127) / 50, 0, 127)); if (v.mode === 'legato') put(d, 416, 1); }
    if (one && v.mode !== 'unison') r.approximated.push(`${v.mode} → unison of one voice`); else r.mapped.push('Play mode');
  }
  if (v.portamento) { const on = v.portamento.on !== false && (v.portamento.time ?? 0) > 0; s(242, on ? 1 : 0); U(341, v.portamento.time ?? 0, 'Glide'); }
  if (num(v.bendUp)) { put(d, 36, clamp(Math.abs(v.bendUp), 0, 24)); put(d, 37, clamp(Math.abs(v.bendDown ?? v.bendUp), 0, 24)); (Math.max(Math.abs(v.bendUp), Math.abs(v.bendDown ?? 0)) > 24 ? r.approximated : r.mapped).push('Bend range'); }
  if (v.octave) r.dropped.push('Octave');

  const f = c?.filter || {};
  const type = f.type ?? 'lpf';
  const svf = type !== 'lpf' || (f.slope && f.slope <= 12);
  if (num(f.cutoff) || f.type) {
    const [cut, res, key, amt] = svf ? [286, 287, 288, 133] : [283, 284, 285, 129];
    if (svf) { s(283, 127); s(284, 0); s(129, 127); s(289, type === 'hpf' ? 127 : 0); s(111, type === 'bpf' ? 1 : 0); r.mapped.push(`Filter ${type} 12 dB (state-variable)`); if (f.slope > 12) r.approximated.push(`${f.slope} dB slope → 12 dB`); } else { s(286, 127); s(287, 0); s(289, 0); s(111, 0); s(133, 127); if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`); }
    U(cut, f.cutoff, 'Cutoff'); U(res, f.resonance, 'Resonance'); B(amt, f.envDepth, 'Cutoff by envelope');
    if (num(f.keyTrack)) { U(key, Math.max(0, f.keyTrack), 'Cutoff keytrack'); if (f.keyTrack < 0) r.dropped.push('Negative keytrack'); }
  }
  const env = (i, e, what) => { if (!e) return; s(113 + i, 0); [[117, e.attack], [121, e.decay], [331, e.sustain], [125, e.release]].forEach(([n, x]) => U(n + i, x)); r.mapped.push(what); };
  env(0, f.env, 'Filter envelope');
  const a = c?.amp || {};
  env(1, a.env, 'Volume envelope');
  U(342, a.level, 'Volume');
  if (a.pan === 'auto') r.dropped.push('Auto pan');

  // an LFO has one destination of its own; more go through the modulation matrix
  const p = c?.pitch || {};
  let slot = 0;
  const lfo2 = c?.lfo?.[1]?.target;
  for (const i of [0, 1]) {
    const k = `lfo${i + 1}`;
    const uses = [[PITCH, p[k], 'pitch'], [svf ? SVF_CUTOFF : CUTOFF, f[k], 'cutoff'], [AMP, a[k], 'volume']].filter((u) => num(u[1]) && u[1]);
    uses.forEach(([dest, amt, what], n) => {
      if (!n) { s(213 + i, dest); B(312 + i, amt); } else if (slot < 16) { s(181 + slot, 6 + i); s(197 + slot, dest); B(296 + slot, amt); slot++; }
      r.mapped.push(`LFO ${i + 1} to ${what}`);
    });
    const l = c?.lfo?.[i];
    if (!l) continue;
    U(161 + i, l.rate, `LFO ${i + 1} rate`, 255); U(292 + i, l.fade);
    if (l.wave) { s(169 + i, LFO_AT[l.wave] ?? 0); (l.wave in LFO_AT ? r.mapped : r.approximated).push(l.wave in LFO_AT ? `LFO ${i + 1} ${l.wave}` : `LFO ${i + 1} ${l.wave} → triangle`); }
  }
  if (lfo2 && !p.lfo2 && !f.lfo2 && !a.lfo2) r.dropped.push(`LFO 2 target ${lfo2}`);
  if (num(p.envDepth) && p.envDepth) { s(217, p.target === 'osc2' ? 2 : PITCH); B(131, p.envDepth, 'Envelope 3 to pitch'); U(119, p.env?.attack ?? 0); U(123, p.env?.decay ?? 0.5); s(333, 0); }

  const vel = c?.velocity;
  if (vel?.depths) { const on = vel.on !== false; U(343, on ? Math.max(0, vel.depths.level ?? vel.depths.amp ?? 0) : 0, 'Volume by velocity'); U(svf ? 336 : 335, on ? Math.max(0, vel.depths.cutoff ?? 0) : 0, 'Cutoff by velocity'); }
  const wheel = c?.controller?.depths;
  if (wheel && num(wheel.cutoff)) { s(222, svf ? SVF_CUTOFF : CUTOFF); B(319, wheel.cutoff, 'Mod wheel to cutoff'); }
  if (wheel && Object.keys(wheel).some((k) => k !== 'cutoff' && wheel[k])) r.dropped.push('Other controller depths');
  if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

  const { modulation: m, delay, reverb, ...others } = c?.effects || {};
  const used = (e) => e && (e.level ?? 0) > 0;
  const kindOf = (e) => Object.entries(MODULATION).find(([k]) => String(e.type || 'chorus').toLowerCase().includes(k))?.[1] ?? 'chorus';
  const one = used(m) ? { kind: kindOf(m), level: m.level } : null;
  const echo = used(delay) ? { kind: 'stereo', level: delay.level, time: delay.time, feedback: delay.feedback } : null;
  const room = used(reverb) ? { kind: 'hall', level: reverb.level, time: reverb.time } : null;
  // reverbs fit the second effect only
  const second = room ?? echo, first = one ?? (room ? echo : null);
  if (c?.effects) { s(226, 0); s(230, 0); }
  for (const [e, on, type2, mix, at, kinds] of [[first, 226, 227, 323, 324, FX1], [second, 230, 231, 327, 328, FX2]]) {
    if (!e) continue;
    s(on, 1); s(type2, kinds.indexOf(e.kind)); U(mix, e.level); if (num(e.time)) U(at, e.time, '', 255); if (num(e.feedback)) U(at + 1, e.feedback, '', 255);
    r.approximated.push(`Effect ${on === 226 ? 1 : 2}: ${EFFECTS[e.kind]} (its settings by ear)`);
  }
  if (room && one && echo) r.dropped.push('Delay (two effects at most)');
  for (const [k, e] of Object.entries(others)) if (used(e)) r.dropped.push(`Effect ${e.type || k}`);
  return { data: d, report: tidy(r) };
}

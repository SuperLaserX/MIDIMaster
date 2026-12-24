// EOS presets <-> the shared model (core/mainlib/common.js).
//
// A preset is a list of voices, each playing a sample (or a multisample) through its own filter, envelopes, LFOs and cords. The first
// four voices become oscillators; filter, envelopes and LFOs are those of the first. What moves pitch, cutoff and level is read from
// the cords. A sample stays in the unit: a sound from elsewhere takes the sample whose name is nearest, or the user's choice.
//
// Assumptions: rates are fractions of 0-127, a cord of 100 % is full depth. A new preset's own cord of the pitch wheel (6 %) is taken as
// two semitones. The bytes of the whole preset travel in `extra`, so another EOS unit gets it unchanged.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, nearestName, effectKind } from './translate-helpers.js';
import * as P from './emu-e4-params.js';

const FAMILY = 'emu-e4', code = (l, n) => l.find(([, x]) => x === n)[0], S = (n) => code(P.SOURCES, n), T = (n) => code(P.TARGETS, n);
const PITCH = T('Pitch'), CUT = T('FilFreq'), VOL = T('AmpVol'), VEL = [S('Vel+'), S('Vel~'), S('Vel<')], KEY = [S('Key+'), S('Key~')], FENV = [S('FEnv+'), S('FEnv~')], AENV = [S('AEnv+'), S('AEnv~')], LFOS = [[S('Lfo1~'), S('Lfo1+')], [S('Lfo2~'), S('Lfo2+')]], BEND = S('PitWl');
const SHAPES = ['triangle', 'sine', 'saw', 'square', 'pulse', 'pulse', 'pulse', 'pulse'], KINDS = [['lpf', 12], ['lpf', 24], ['lpf', 36], ['hpf', 12], ['hpf', 24], ['bpf', 12], ['bpf', 24]];
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), lim = (v, a, b) => Math.max(a, Math.min(b, v)), isDelay = (n) => /^(Delay|Panning Delay|Multitap|3 Tap)/.test(n);
const cordsOf = (d, v) => Array.from({ length: 18 }, (_, n) => [P.read(d, 'v', 129 + 3 * n, v), P.read(d, 'v', 130 + 3 * n, v), P.read(d, 'v', 131 + 3 * n, v)]);

export function presetToCommon(d, sampleName) {
  const g = (id, v = 0) => P.read(d, 'v', id, v), cords = cordsOf(d, 0), amount = (from, to) => lim(cords.reduce((a, [s, t, x]) => a + (from.includes(s) && t === to ? x / 100 : 0), 0), -1, 1);
  const env = (b) => ({ attack: u(g(b) + g(b + 2), 254), decay: u(g(b + 4) + g(b + 6), 254), sustain: u(Math.abs(g(b + 7)), 100), release: u(g(b + 8) + g(b + 10), 254) });
  const kind = KINDS[g(82)], solo = g(65), bend = Math.round((amount([BEND], PITCH) * 100) / 3);
  const osc = P.voices(d).slice(0, 4).map((x, v) => {
    const multi = x.zones > 1, n = multi ? P.read(d, 'z', 38, v, 0) : g(38, v), name = sampleName(n);
    return { on: true, wave: `sample:${name ?? `S${String(n).padStart(3, '0')}`}`, coarse: lim(g(41, v) + g(43, v) + P.word(d, 0), -96, 48), fine: Math.round((g(42, v) / 64) * 100), level: u(g(39, v) + 48, 58) };
  });
  const p = (id) => P.word(d, id), send = (a) => Math.max(...[0, 1, 2, 3].map((i) => p(a + i))) / 100, fxA = p(6), fxB = p(14);
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d), osc,
    voice: { mode: !solo ? 'poly' : solo === 8 || (solo >= 2 && solo <= 4) ? 'legato' : 'mono', portamento: { on: g(63) > 0, time: u(g(63)) }, ...(bend > 0 ? { bendUp: bend, bendDown: bend } : {}) },
    pitch: { lfo1: amount(LFOS[0], PITCH), lfo2: amount(LFOS[1], PITCH), envDepth: amount(AENV, PITCH), env: { attack: env(117).attack, decay: env(117).decay }, target: 'osc1+2' },
    ...(kind ? { filter: { type: kind[0], slope: kind[1], cutoff: u(g(83), 255), resonance: u(g(84)), keyTrack: amount(KEY, CUT), envDepth: amount(FENV, CUT), lfo1: amount(LFOS[0], CUT), lfo2: amount(LFOS[1], CUT), env: env(93) } } : {}),
    amp: { level: 1, lfo1: amount(LFOS[0], VOL), lfo2: amount(LFOS[1], VOL), pan: osc.every((_, v) => !g(40, v)) ? 'off' : 'manual', env: env(70) },
    lfo: [105, 110].map((b) => ({ wave: SHAPES[g(b + 1)] ?? 'triangle', rate: u(g(b)), fade: u(g(b + 2)) })),
    effects: {
      ...(fxA && send(10) ? { [isDelay(P.FXA[fxA]) ? 'delay' : 'reverb']: { type: P.FXA[fxA], time: u(p(7), 90), level: send(10) } } : {}),
      ...(fxB && send(18) ? { modulation: { type: P.FXB[fxB], level: send(18) } } : {}),
    },
    velocity: { on: true, depths: Object.fromEntries([['level', amount(VEL, VOL)], ...(kind ? [['cutoff', amount(VEL, CUT)]] : [])].filter(([, x]) => x)) },
    extra: { family: FAMILY, model: FAMILY, names: Object.fromEntries([...usedSamples(d)].map((n) => [n, sampleName(n)]).filter(([, x]) => x)), preset: toBase64(d), match: hashBytes(d) },
  };
}
function* usedSamples(d) { for (const [v, x] of P.voices(d).entries()) { if (x.zones > 1) for (let z = 0; z < x.zones; z++) yield P.read(d, 'z', 38, v, z); else yield P.read(d, 'v', 38, v); } }

export function presetFromCommon(c, _base, sampleName) {
  const r = emptyReport(), choices = [], known = sampleName();
  if (c.extra?.family === FAMILY && c.extra.preset) {
    const d = fromBase64(c.extra.preset); r.mapped.push('all values (same family)');
    const names = c.extra.names ?? {}, moved = [...new Set(usedSamples(d))].filter((n) => names[n] && known.length && sampleName(n) !== names[n]);
    if (moved.length) r.dropped.push(`${moved.length} of its samples (${moved.slice(0, 3).map((n) => names[n]).join(', ')}${moved.length > 3 ? ', ...' : ''}): this unit holds others under their numbers`);
    return { data: d, report: tidy(r), choices };
  }
  let d = P.initPreset(c.name || 'New preset');
  if (c.kind === 'rhythm') { r.dropped.push('The drums: a kit is made of samples in the unit'); return { data: d, report: tidy(r), choices }; }
  const on = (c.osc || []).filter((o) => o && o.on !== false), list = on.slice(0, 4), a = c.amp || {}, ph = c.pitch || {}, fl = c.filter, vo = c.voice || {}, bal = c.mix?.balance ?? 0;
  if (on.length > 4) r.dropped.push('Oscillators beyond four'); if (!list.length) list.push({ wave: 'saw' });
  for (let v = 1; v < list.length; v++) d = P.addVoice(d);
  const options = known.map(([n, name]) => [n, `S${String(n).padStart(3, '0')} ${name}`]);
  list.forEach((o, v) => {
    const put = (id, x, what) => { P.write(d, 'v', id, x, v); if (what) r.mapped.push(what); }, id = String(o.wave || 'saw'), text = id.replace(/^(rom|sample):/, ''), what = `Voice ${v + 1} sample`;
    if (!known.length) r.dropped.push(`${what} ${text} (the unit's samples are not known yet: Read sample names)`);
    else {
      const near = nearestName(text, known.map(([, name]) => name)), n = known[Math.max(0, near)][0], exact = near >= 0 && known[near][1].toLowerCase() === text.toLowerCase(); put(38, n);
      if (exact) r.mapped.push(what); else { r.approximated.push(`${what} ${text} → ${known[Math.max(0, near)][1]}`); choices.push({ what, wanted: text, kind: 'osc-wave', id, options, suggested: n, apply: (data, x) => { if (x !== null) P.write(data, 'v', 38, x, v); } }); }
    }
    let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0; if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${v + 1} range ${o.coarse} → two octaves`); }
    coarse += clamp((vo.octave ?? 0) * 12, -24, 24); if (coarse > 24) r.approximated.push(`Oscillator ${v + 1} pitch above two octaves: clipped`);
    put(41, clamp(coarse, -72, 24), 'Pitch'); put(42, clamp(((o.fine ?? 0) / 100) * 64, -64, 64));
    const lev = (o.level ?? (v === 1 ? Math.min(1, 1 + bal) : v ? 1 : Math.min(1, 1 - bal))) * (a.level ?? 1); put(39, lev <= 0 ? -96 : clamp(lev * 58 - 48, -48, 10), 'Levels');
    voice(put, v);
  });
  function voice(put, v) {
    const stages = (b, e, held) => { [[0, e.attack], [4, e.decay], [8, e.release ?? 0]].forEach(([i, x]) => { const t = clamp((x ?? 0) * 254, 0, 254); put(b + i, Math.min(127, t)); put(b + i + 2, Math.max(0, t - 127)); }); const sus = held ? clamp((e.sustain ?? 1) * 100, 0, 100) : 0; [[1, 100], [3, 100], [5, (e.decay ?? 0) * 254 <= 127 ? sus : clamp((100 + sus) / 2, 0, 100)], [7, sus], [9, 0], [11, 0]].forEach(([i, x]) => put(b + i, x)); };
    if (a.env) { stages(70, a.env, true); r.mapped.push('Amplifier envelope'); }
    if (vo.mode && vo.mode !== 'poly') { put(65, vo.mode === 'legato' ? 2 : 1, 'Voice mode'); if (vo.mode === 'unison') r.approximated.push('unison → solo mode'); }
    if (vo.portamento?.on) put(63, clamp((vo.portamento.time ?? 0.3) * 127, 1, 127), 'Portamento');
    const cord = (from, to, x, what, scale = 100) => {
      const l = cordsOf(d, v), i = l.findIndex(([s, t]) => s === from && t === to), at = i >= 0 ? i : x ? l.findIndex(([s, , y], n) => n >= 8 && !s && !y) : -1;
      if (at < 0) { if (x) r.dropped.push(`${what} (no free cord)`); return; }
      put(129 + 3 * at, from); put(130 + 3 * at, to); put(131 + 3 * at, clamp((x ?? 0) * scale, -100, 100)); if (x) r.mapped.push(what);
    };
    if (typeof vo.bendUp === 'number') { cord(BEND, PITCH, Math.abs(vo.bendUp), 'Bend range', 3); if (typeof vo.bendDown === 'number' && Math.abs(vo.bendDown) !== Math.abs(vo.bendUp)) r.dropped.push('Another bend range down'); }
    [105, 110].forEach((b, n) => {
      const l = c.lfo?.[n]; if (!l) return; const shape = SHAPES.indexOf(l.wave);
      if (l.wave) { put(b + 1, Math.max(0, shape)); if (shape >= 0) r.mapped.push(`LFO ${n + 1} shape`); else r.approximated.push(`LFO ${n + 1} ${l.wave} → triangle`); }
      if (l.rate !== undefined) put(b, clamp(l.rate * 127, 0, 127), `LFO ${n + 1} rate`); put(b + 2, clamp((l.fade ?? 0) * 127, 0, 127));
      cord(LFOS[n][0], PITCH, ph[`lfo${n + 1}`], `LFO ${n + 1} to pitch`); cord(LFOS[n][0], VOL, a[`lfo${n + 1}`], `LFO ${n + 1} to volume`); cord(LFOS[n][0], CUT, fl?.[`lfo${n + 1}`], `LFO ${n + 1} to the filter`);
    });
    if (ph.envDepth) { cord(AENV[1], PITCH, ph.envDepth, 'Pitch envelope'); stages(117, ph.env ?? {}, false); }
    const vel = c.velocity?.on === false ? {} : c.velocity?.depths ?? { level: 0.24 }; cord(VEL[2], VOL, vel.level, 'Velocity to the level'); cord(VEL[2], CUT, vel.cutoff, 'Velocity to the filter');
    if (!fl) { put(83, 255); return; }
    const want = fl.type ?? 'lpf', slope = fl.slope ?? 24, order = KINDS.map((k, i) => [k, i]).sort(([x], [y]) => (x[0] !== want) - (y[0] !== want) || Math.abs(x[1] - slope) - Math.abs(y[1] - slope)), [best, at] = order[0];
    put(82, at); if (best[0] === want && best[1] === slope) r.mapped.push('Filter'); else r.approximated.push(`Filter ${want} ${slope} dB → ${P.FILTERS[at].name}`);
    put(83, clamp((fl.cutoff ?? 1) * 255, 0, 255), 'Cutoff'); put(84, clamp((fl.resonance ?? 0) * 127, 0, 127), 'Resonance'); cord(KEY[0], CUT, fl.keyTrack, 'Filter key track'); cord(FENV[0], CUT, fl.envDepth, 'Filter envelope'); if (fl.env) stages(93, fl.env, true);
  }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || e.on === false || (e.level ?? 1) <= 0) continue;
    const kind = k === 'reverb' || k === 'delay' ? k : effectKind(e.type), A = kind === 'reverb' || kind === 'delay', names = A ? P.FXA : P.FXB, own = names.indexOf(e.type), alg = own > 0 ? own : A ? (kind === 'delay' ? 7 : 4) : { chorus: 1, flanger: 8, phaser: 8, distortion: 28, vibrato: 27 }[kind], first = A ? 6 : 14, sends = A ? 10 : 18;
    if (!alg || P.word(d, sends)) { r.dropped.push(`Effect ${e.type ?? k}`); continue; }
    P.setWord(d, first, alg); if (A) P.setWord(d, 7, clamp((e.time ?? 0.5) * 90, 0, 90)); else P.setWord(d, 16, 3); P.setWord(d, sends, clamp((e.level ?? 0.3) * 100, 1, 100));
    if (own > 0) r.mapped.push(`Effect ${e.type}`); else r.approximated.push(`Effect ${e.type ?? k} → ${names[alg]}`);
  }
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ the multimode channels
export function multiToCommon(d) {
  const parts = Array.from({ length: P.channelsOf(d) }, (_, i) => { const g = (k) => P.multiGet(d, i, k); return { on: g(0) >= 0, name: `Channel ${i + 1}`, channel: i, ...(g(0) >= 0 ? { program: { number: g(0) } } : {}), level: g(1) / 127, pan: g(2) / 64 }; });
  return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, map: toBase64(d), match: hashBytes(d) } };
}
export function multiFromCommon(c, base) {
  const r = emptyReport(); if (c?.extra?.family === FAMILY && c.extra.map) { r.mapped.push('all settings (same family)'); return { data: fromBase64(c.extra.map), report: r }; }
  const d = Uint8Array.from(base?.length >= 128 ? base : P.initMulti(16));
  (c?.parts || []).forEach((p, k) => { if (!p || p.on === false) return; const i = Number.isInteger(p.channel) ? p.channel : k; if (i < 0 || i >= P.channelsOf(d)) return; if (Number.isFinite(p.level)) P.multiSet(d, i, 1, Math.round(lim(p.level, 0, 1) * 127)); if (Number.isFinite(p.pan)) P.multiSet(d, i, 2, Math.round(lim(p.pan, -1, 63 / 64) * 64)); r.mapped.push(`channel ${i + 1}: volume, pan`); });
  r.dropped.push('the sounds: the presets are those in the unit\'s memory');
  return { data: d, report: tidy(r) };
}

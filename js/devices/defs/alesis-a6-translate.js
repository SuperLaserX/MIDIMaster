// Alesis Andromeda programs and mixes <-> the shared synth model (core/mainlib/common.js).
//
// A program has two oscillators with four waves each (several can sound together: the loudest of square, saw, triangle, sine
// is read), a sub oscillator and a sine or ring modulator beside them, filter 1 (12 dB low pass, high pass and band pass at
// once, mixed after it) and filter 2 (24 dB low pass). The shared model has one filter: the output with the highest level.
// Envelope 1 moves the pitch, 2 the filters, 3 the level; LFOs are found by their modulation routes. The whole program goes
// along in `extra` (family "alesis-a6").
//
// Times and rates are taken on a logarithmic scale: 0 is the shortest, 1 is 30 seconds (envelopes) or 25 Hz (LFOs).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { paramIO, tidy, clamp, optionFeatures, placeFeatureReported, effectKind, hashBytes } from './translate-helpers.js';
import * as P from './alesis-a6-params.js';

const FAMILY = 'alesis-a6', ID = 'alesis-andromeda-a6', NAME = 'Andromeda';
const OSC_WAVES = [[0, 'Square'], [1, 'Saw'], [2, 'Triangle'], [3, 'Sine']], LFO_WAVES = [[0, 'Square'], [1, 'Saw'], [2, 'Triangle'], [3, 'Sine'], [4, 'Random'], [5, 'Noise']];
const LFO = (n) => 12 + n, OFFSET = 1; // modulation sources
const unit = (x) => Math.max(0, Math.min(1, x)), both = (x) => Math.max(-1, Math.min(1, x));
const LONG = 15000, timeTo = (v) => unit(Math.log(1 + v) / Math.log(1 + LONG)), timeFrom = (u) => Math.round(Math.exp(unit(u ?? 0) * Math.log(1 + LONG)) - 1);
const rateTo = (v) => unit(Math.log(65535 / Math.max(20, v)) / Math.log(65535 / 20)), rateFrom = (u) => clamp(65535 / Math.exp(unit(u ?? 0) * Math.log(65535 / 20)), 20, 65535);

export function a6Translator({ PROGRAM_PARAMS, MIX_PARAMS, initProgram, initMix, getName, setName, programText, PRESETS }) {
  const { get } = paramIO(PROGRAM_PARAMS), mix = paramIO(MIX_PARAMS);
  const lfoOf = (src) => (src >= LFO(0) && src <= LFO(2) ? src - LFO(0) : -1);
  /** How far an LFO moves a destination by the routes of `keys`: [LFO, depth] of the strongest. */
  const route = (d, keys, to) => keys.map((k) => ({ n: get(d, `${k}.on`) ? lfoOf(get(d, `${k}.src`)) : -1, dst: to === null ? null : get(d, `${k}.dst`), depth: get(d, `${k}.lvl`) / 32767 })).filter((x) => x.n >= 0 && x.dst === to && x.depth).sort((a, b) => Math.abs(b.depth) - Math.abs(a.depth))[0];
  const mods = (id) => [1, 2, 3].map((i) => `${id}.m${i}`);

  function toCommon(d) {
    const env = (k) => ({ attack: timeTo(get(d, `e${k}.a`)), decay: timeTo(get(d, `e${k}.d2`) + get(d, `e${k}.d1`)), sustain: k === 3 ? unit(get(d, 'e3.sus') / 32767) : unit((get(d, `e${k}.sus`) - 32768) / 32767), release: timeTo(get(d, `e${k}.r1`) + get(d, `e${k}.r2`)) });
    const wave = (id) => { if (get(d, `${id}.sqr`) > 0) return 0; if (get(d, `${id}.saw`)) return 1; if (get(d, `${id}.tri`)) return 2; return get(d, `${id}.sin`) ? 3 : null; };
    const osc = ['o1', 'o2'].map((id) => {
      const w = wave(id), pwm = route(d, mods(id), 2), pw = get(d, `${id}.pw.on`) ? lfoOf(get(d, `${id}.pw.src`)) : -1;
      return { on: w !== null && get(d, `x.${id}`) > 0, wave: ['square', 'saw', 'triangle', 'sine'][w ?? 1], coarse: get(d, `${id}.semi`), fine: get(d, `${id}.cents`), pulseWidth: get(d, `${id}.width`) / 65535, pwmDepth: unit(Math.abs(pwm?.depth ?? (pw >= 0 ? get(d, `${id}.pw.lvl`) / 16384 : 0))), ...(id === 'o2' ? { sync: get(d, 'o2.sync') > 0 } : {}) };
    });
    const [v1, v2] = [get(d, 'x.o1'), get(d, 'x.o2')];
    const outs = [['p.f1lp', 'lpf', 12, 'f1'], ['p.f1hp', 'hpf', 12, 'f1'], ['p.f1bp', 'bpf', 12, 'f1'], ['p.f2lp', 'lpf', 24, 'f2']].map(([k, type, slope, id]) => ({ level: get(d, k), type, slope, id }));
    const f = outs.reduce((a, b) => (b.level > a.level ? b : a), outs[3]), other = f.id === 'f1' ? 1 : 0;
    const pitch = ['o1', 'o2'].map((id) => route(d, mods(id), 0)), cut = route(d, mods(f.id), 0);
    const order = [...new Set([...pitch, cut].filter(Boolean).map((x) => x.n)), 0, 1, 2].filter((x, i, l) => l.indexOf(x) === i).slice(0, 2);
    const by = (x, i) => (x && x.n === order[i] ? both(x.depth) : 0), p = pitch[0] ?? pitch[1];
    const e1 = [get(d, 'o1.e1.on') ? get(d, 'o1.e1.lvl') : 0, get(d, 'o2.e1.on') ? get(d, 'o2.e1.lvl') : 0], strong = Math.abs(e1[1]) > Math.abs(e1[0]) ? 1 : 0;
    const only = (a, b) => (a && !b ? 'osc1' : b && !a ? 'osc2' : 'osc1+2');
    const fx = P.effectOf(d[P.DFX.program]), kind = effectKind(fx[0].toLowerCase()), slot = kind === 'delay' ? 'delay' : /reverb|hall|room|plate|chamber|ambience/i.test(fx[0]) ? 'reverb' : 'modulation';
    return {
      model: COMMON_MODEL, kind: 'patch', name: getName(d),
      voice: {
        mode: get(d, 'k.poly') ? (get(d, 'g.mode') ? 'legato' : 'mono') : get(d, 'k.unison') ? 'unison' : 'poly', portamento: { on: !!get(d, 'g.on'), time: timeTo(get(d, 'g.time')) },
        bendUp: get(d, 'w.up'), bendDown: get(d, 'w.down'), unisonDetune: get(d, 'k.detune'),
      },
      osc,
      mix: { balance: v1 + v2 ? (v2 - v1) / Math.max(v1, v2) : 0, ring: unit(get(d, 'x.ring') / 32767), crossMod: unit(Math.max(get(d, 'o1.o2lin'), get(d, 'o1.o2exp')) / 65535) },
      pitch: { lfo1: by(p, 0), lfo2: by(p, 1), envDepth: both(e1[strong] / 32767), env: { attack: env(1).attack, decay: env(1).decay }, target: e1[0] || e1[1] ? only(e1[0], e1[1]) : only(pitch[0], pitch[1]) },
      filter: { type: f.type, slope: f.slope, cutoff: get(d, `${f.id}.freq`) / 65535, resonance: unit(get(d, `${f.id}.res`) / 32768), keyTrack: both(get(d, `${f.id}.key`) / 32767), envDepth: unit(get(d, `${f.id}.e2.lvl`) / 32767), lfo1: by(cut, 0), lfo2: by(cut, 1), env: env(2) },
      amp: { level: unit(get(d, 'p.level') / 32767), lfo1: 0, lfo2: 0, env: env(3), pan: Math.abs(get(d, 'p.pan') - 32768) > 300 ? 'manual' : 'off' },
      lfo: order.map((n) => ({ wave: optionFeatures('lfo-wave', LFO_WAVES, ID)[get(d, `l${n + 1}.shape`)]?.id ?? 'triangle', rate: rateTo(get(d, `l${n + 1}.rate`)), fade: 0 })),
      effects: get(d, 'x2.on') && get(d, 'x2.send') ? { [slot]: { type: fx[0].toLowerCase().replace(/(^|[ :+>])\w/g, (c) => c.toUpperCase()), level: unit(get(d, 'x2.send') / 65535) } } : {},
      extra: { family: FAMILY, model: ID, patch: toBase64(d), match: hashBytes(d.subarray(18)), secondFilter: outs[other ? 3 : 0].level > 0 },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    const mine = c?.extra?.family === FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
    if (mine?.length === P.PROGRAM_SIZE) { r.mapped.push('the whole program'); return { data: Uint8Array.from(mine), report: r }; }
    const d = initProgram(), { set } = paramIO(PROGRAM_PARAMS, r), choices = [];
    if (base?.length === P.PROGRAM_SIZE) d.set(base.subarray(P.NAME_AT, P.NAME_AT + P.NAME_LENGTH), P.NAME_AT);
    if (typeof c?.name === 'string' && c.name) setName(d, c.name);
    // nothing of the plain program plays along
    for (const id of ['o1', 'o2']) for (const m of [...mods(id), `${id}.pw`, `${id}.e1`]) set(d, `${m}.lvl`, 0);
    for (const id of ['f1', 'f2']) for (const m of [...mods(id), `${id}.e2`]) set(d, `${m}.lvl`, 0);
    const v = c.voice || {};
    set(d, 'k.poly', 0); set(d, 'k.unison', 0); set(d, 'g.mode', 0);
    if (v.mode === 'mono' || v.mode === 'legato') set(d, 'k.poly', 1, 'Mono');
    if (v.mode === 'legato') set(d, 'g.mode', 1);
    if (v.mode === 'unison') { set(d, 'k.unison', 3, 'Unison'); r.approximated.push('Unison with 4 voices a key'); }
    if (v.unisonDetune !== undefined && v.mode === 'unison') set(d, 'k.detune', clamp(v.unisonDetune, 0, 100), 'Detune');
    if (v.portamento) { set(d, 'g.on', v.portamento.on ? 1 : 0, 'Portamento'); set(d, 'g.time', Math.min(15000, timeFrom(v.portamento.time))); }
    if (v.bendUp !== undefined) set(d, 'w.up', clamp(Math.abs(v.bendUp), 0, 48), 'Bend up'); if (v.bendDown !== undefined) set(d, 'w.down', clamp(Math.abs(v.bendDown), 0, 48), 'Bend down');
    // oscillators
    const list = c.osc || [], octave = 12 * (v.octave || 0), feats = optionFeatures('osc-wave', OSC_WAVES, ID);
    const putWave = (id) => (x, w) => { for (const p of PROGRAM_PARAMS) { if (p.key === `${id}.sqr`) p.set(x, w === 0 ? 32767 : 0); else if (p.key === `${id}.saw`) p.set(x, w === 1 ? 1 : 0); else if (p.key === `${id}.tri`) p.set(x, w === 2 ? 1 : 0); else if (p.key === `${id}.sin`) p.set(x, w === 3 ? 1 : 0); } };
    for (const [i, id] of [[0, 'o1'], [1, 'o2']]) {
      const o = list[i];
      if (!o || o.on === false) { if (o || i || list.length) set(d, `x.${id}`, 0, o ? `Osc ${i + 1} off` : undefined); continue; }
      const name = String(o.wave || 'saw'), w = placeFeatureReported(r, choices, `Osc ${i + 1} wave`, 'osc-wave', name === 'pulse' ? 'square' : name, feats, name === 'triangle-mod' ? 'triangle' : 'saw', { apply: (x, val) => { if (val !== null) putWave(id)(x, val); } });
      putWave(id)(d, w ?? 1);
      if (/noise/.test(name)) { set(d, 'x.nzsrc', 1); set(d, 'x.nz', 32767, `Osc ${i + 1}: the noise source`); set(d, `x.${id}`, 0); } else set(d, `x.${id}`, 32767);
      const semi = (typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0) + octave;
      set(d, `${id}.semi`, clamp(semi, -60, 60), `Osc ${i + 1} pitch`); set(d, `${id}.cents`, clamp(o.fine || 0, -100, 100));
      if (o.pulseWidth !== undefined) set(d, `${id}.width`, unit(o.pulseWidth) * 65535, `Osc ${i + 1} pulse width`);
      if (o.pwmDepth) { set(d, `${id}.pw.src`, LFO(1)); set(d, `${id}.pw.lvl`, unit(o.pwmDepth) * 16384, `Osc ${i + 1} pulse width by LFO 2`); set(d, `${id}.pw.on`, 1); }
      if (i === 1) set(d, 'o2.sync', o.sync ? 1 : 0, o.sync ? 'Sync' : undefined);
      if (/^(rom|sample):/.test(name)) r.approximated.push(`Osc ${i + 1}: a sampled wave as an analog one`);
    }
    if (list.length > 2) r.dropped.push(`${list.length - 2} oscillator(s) beyond 1 and 2`);
    const m = c.mix || {};
    if (m.balance && list[0]?.on !== false && list[1] && list[1].on !== false) set(d, m.balance > 0 ? 'x.o1' : 'x.o2', (1 - Math.abs(m.balance)) * 32767, 'Mix');
    if (m.ring) set(d, 'x.ring', unit(m.ring) * 32767, 'Ring modulator');
    if (m.crossMod) set(d, 'o1.o2exp', unit(m.crossMod) * 65535, 'Cross modulation (osc 2 to osc 1, exponential FM)');
    // filter: a 24 dB low pass is filter 2, the others filter 1
    const f = c.filter || {}, id = (f.type && f.type !== 'lpf') || (f.slope && f.slope < 18) ? 'f1' : 'f2', out = id === 'f2' ? 'p.f2lp' : { lpf: 'p.f1lp', hpf: 'p.f1hp', bpf: 'p.f1bp' }[f.type || 'lpf'] ?? 'p.f1lp';
    for (const k of ['p.f1lp', 'p.f1hp', 'p.f1bp', 'p.f2lp', 'p.pre']) set(d, k, k === out ? 32768 : 0);
    if (f.type || f.slope) { r.mapped.push(id === 'f2' ? 'Filter 2 (24 dB low pass)' : 'Filter 1 (12 dB)'); if (f.slope && f.slope !== (id === 'f2' ? 24 : 12)) r.approximated.push(`${f.slope} dB slope → ${id === 'f2' ? 24 : 12} dB`); if (f.type && !['lpf', 'hpf', 'bpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`); }
    if (id === 'f2') set(d, 'f2.in', 0);
    if (f.cutoff !== undefined) set(d, `${id}.freq`, unit(f.cutoff) * 65535, 'Filter frequency');
    if (f.resonance !== undefined) set(d, `${id}.res`, unit(f.resonance) * 32768, 'Resonance');
    if (f.keyTrack !== undefined) set(d, `${id}.key`, both(f.keyTrack) * 32767, 'Filter key tracking');
    const envelope = (k, e, what) => {
      if (!e) return;
      set(d, `e${k}.a`, Math.max(1, timeFrom(e.attack)), what); set(d, `e${k}.d1`, 0); set(d, `e${k}.d2l`, k === 3 ? 32767 : 65535); set(d, `e${k}.d2`, timeFrom(e.decay));
      const s = unit(e.sustain ?? 0);
      set(d, `e${k}.sus`, k === 3 ? s * 32767 : 32768 + s * 32767); set(d, `e${k}.r1`, 0); set(d, `e${k}.r2l`, k === 3 ? s * 32767 : 32768 + s * 32767); set(d, `e${k}.r2`, Math.max(1, timeFrom(e.release ?? e.decay)));
    };
    envelope(2, f.env, 'Filter envelope (envelope 2)');
    if (f.envDepth !== undefined) { set(d, `${id}.e2.lvl`, unit(Math.abs(f.envDepth)) * 32767, 'Filter envelope depth'); if (f.envDepth < 0) { set(d, 'e2.pol', -1); r.approximated.push('Negative filter envelope: envelope 2 turned over'); } }
    envelope(3, c.amp?.env, 'Amp envelope (envelope 3)');
    if (c.amp?.level !== undefined) set(d, 'p.level', unit(c.amp.level) * 32767, 'Level');
    // modulation
    const ph = c.pitch || {}, oscs = ph.target === 'osc1' ? ['o1'] : ph.target === 'osc2' ? ['o2'] : ['o1', 'o2'];
    if (ph.envDepth) { envelope(1, { ...ph.env, sustain: 0, release: ph.env?.decay }, 'Pitch envelope (envelope 1)'); for (const o of oscs) { set(d, `${o}.e1.lvl`, both(ph.envDepth) * 32767, 'Pitch envelope depth'); set(d, `${o}.e1.on`, 1); } }
    const lfoFeats = optionFeatures('lfo-wave', LFO_WAVES, ID);
    (c.lfo || []).slice(0, 2).forEach((l, i) => {
      if (l?.wave) set(d, `l${i + 1}.shape`, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', l.wave, lfoFeats, 'triangle', { param: `l${i + 1}.shape` }));
      if (l?.rate !== undefined) set(d, `l${i + 1}.rate`, rateFrom(l.rate), `LFO ${i + 1} rate`);
      if (l?.fade) r.dropped.push(`LFO ${i + 1} fade`);
    });
    const lead = (key, n, depth, dst, what) => { set(d, `${key}.src`, LFO(n)); set(d, `${key}.dst`, dst); set(d, `${key}.lvl`, both(depth) * 32767, what); set(d, `${key}.on`, 1); };
    for (const n of [0, 1]) {
      if (ph[`lfo${n + 1}`]) for (const o of oscs) lead(`${o}.m${n + 1}`, n, ph[`lfo${n + 1}`], 0, `Pitch by LFO ${n + 1}`);
      if (f[`lfo${n + 1}`]) lead(`${id}.m${n + 1}`, n, f[`lfo${n + 1}`], 0, `Filter by LFO ${n + 1}`);
      if (c.amp?.[`lfo${n + 1}`]) r.dropped.push(`Level by LFO ${n + 1}`);
    }
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone');
    const WANT = [[/reverb|hall/, 1], [/room/, 3], [/plate/, 7], [/delay|echo/, 12], [/chorus|flang|phas|ensemble/, 16]];
    const fx = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 0) > 0);
    set(d, 'x2.on', fx.length ? 1 : 0);
    fx.forEach(([k, e], i) => {
      const kind = `${k} ${e.type || ''} ${effectKind(e.type || k)}`.toLowerCase(), hit = WANT.find(([re]) => re.test(kind));
      if (i || !hit) { r.dropped.push(`Effect ${e.type || k}`); if (!i) set(d, 'x2.on', 0); return; }
      set(d, 'fx.type', hit[1], `Effect ${e.type || k}`); set(d, 'x2.send', unit(e.level) * 65535); r.approximated.push('Effect settings: the start values of the type');
    });
    if (Object.keys(c.velocity?.depths || {}).length) r.dropped.push('Velocity depths');
    if (Object.keys(c.controller?.depths || {}).length) r.dropped.push('Controller depths');
    for (const k of [...mods('o1'), ...mods('o2'), ...mods('f1'), ...mods('f2')]) if (get(d, `${k}.lvl`) === 0) set(d, `${k}.src`, OFFSET);
    P.deriveProgram(d);
    return { data: d, report: tidy(r), choices };
  }

  // ---------------------------------------------------------------- mixes
  function mixToCommon(d) {
    const parts = Array.from({ length: P.CHANNELS }, (_, c) => {
      const g = (k) => mix.get(d, `ch${c + 1}.${k}`), bank = g('bank'), n = g('program');
      return { on: g('on') === 1, channel: g('midi'), program: bank * 128 + n, name: programText(bank, n), level: g('level') / 32767, pan: both((g('pan') - 32768) / 32767), transpose: g('semi'), fine: g('cents'), low: g('lo'), high: g('hi') };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: getName(d), parts, extra: { family: FAMILY, model: ID, mix: toBase64(d), match: hashBytes(d.subarray(18)) } };
  }
  function mixFromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.mix ? fromBase64(c.extra.mix) : null;
    if (mine?.length === P.MIX_SIZE) { r.mapped.push('the whole mix'); return { data: Uint8Array.from(mine), report: r }; }
    const d = Uint8Array.from(base?.length === P.MIX_SIZE ? base : initMix());
    if (typeof c?.name === 'string' && c.name) setName(d, c.name);
    const parts = (c?.parts || []).filter(Boolean);
    for (let k = 1; k <= P.CHANNELS; k++) mix.set(d, `ch${k}.on`, 0);
    parts.forEach((p, i) => {
      if (i >= P.CHANNELS) { r.dropped.push(`part ${i + 1}: a mix has 16 channels`); return; }
      const s = (k, v) => mix.set(d, `ch${i + 1}.${k}`, v);
      s('on', p.on === false ? 0 : 1);
      if (Number.isInteger(p.channel)) s('midi', p.channel & 15);
      if (typeof p.level === 'number') s('level', unit(p.level) * 32767);
      if (typeof p.pan === 'number') s('pan', clamp(32768 + both(p.pan) * 32767, 0, 65535));
      if (Math.abs(p.transpose || 0) > 60) r.approximated.push('Transpose limited to 60 semitones');
      s('semi', clamp(p.transpose || 0, -60, 60)); s('cents', clamp(p.fine || 0, -100, 100)); s('lo', p.low ?? 0); s('hi', p.high ?? 127);
      const want = String(p.name || p.patch || '').trim().toLowerCase();
      for (let b = 1; want && b < PRESETS.length; b++) { const n = PRESETS[b].findIndex((q) => q.toLowerCase() === want); if (n >= 0) { s('bank', b); s('program', n); break; } }
    });
    if (parts.length) { r.mapped.push('on, MIDI channel, level, pan, transpose and key range of each part'); r.approximated.push(`programs left to choose (another model's numbers do not apply to the ${NAME})`); }
    P.deriveMix(d);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, mixToCommon, mixFromCommon, category: (d) => { const c = categoryFromName(getName(d)); return c && c !== 'none' ? c : 'other-synth'; } };
}

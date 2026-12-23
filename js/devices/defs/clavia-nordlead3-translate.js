// Nord Lead 3 / Rack 3 sounds <-> the shared synth model (core/mainlib/common.js). Two oscillators with six waves and a
// hidden sync oscillator each, one modulation between them, a single or double filter, three envelopes, two LFOs with one
// destination each, four morph sources. Within the family a sound comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';
import { SIZE, PERF_SIZE, PERF_SOUND, MORPH, NAME, CATEGORY, clean, cleanPerf, initProgram, nameAt } from './clavia-nordlead3-data.js';
import { programParams, SLOTS } from './clavia-nordlead3-params.js';

const FAMILY = 'clavia-nordlead3';
const PARAMS = programParams();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const s8 = (v) => (v << 24) >> 24;
const WAVES = ['saw', 'pulse', 'triangle', 'sine', 'noise', 'sine'];
const LFO_WAVES = ['triangle', 'saw', 'square', 'sample-hold', 'random', 'triangle'];
const SLOPES = [6, 12, 24];
/** Shared knob names -> the place in a morph source's 26. */
const AMOUNTS = { cutoff: 22, resonance: 24, 'filter envelope': 21, level: 25, mix: 10, pulseWidth: 11 };
const CATS = ['none', 'none', 'synth-bass', 'none', 'percussion', 'none', 'synth-fx', 'hard-lead', 'organ', 'soft-pad', 'ac-piano', 'other-synth', 'none', 'none', 'none'];
const CAT_FROM = {
  'ac-piano': 10, 'el-piano': 10, keyboards: 10, organ: 8, bass: 2, 'synth-bass': 2, 'hard-lead': 7, 'soft-lead': 7, 'bright-pad': 9, 'soft-pad': 9, vox: 9, percussion: 4, drums: 4, 'beat-groove': 1, pulsating: 1, 'synth-fx': 6,
  'sound-fx': 6, 'techno-synth': 11, 'other-synth': 11, 'synth-brass': 11, 'ac-guitar': 0, strings: 0, orchestra: 0, wind: 0, flute: 0, 'ac-brass': 0, sax: 0, mallet: 0, plucked: 0, ethnic: 0, fretted: 0, none: 14,
};
/** The Head Library category of a program, and back. */
export const programCategory = (d) => CATS[d[CATEGORY]] ?? 'none';
export const setProgramCategory = (d, id) => { if (CAT_FROM[id] !== undefined) d[CATEGORY] = CAT_FROM[id]; };

const own = (d, more) => ({ family: FAMILY, model: FAMILY, match: hashBytes(d), ...more });

export function programToCommon(d) {
  const { get } = paramIO(PARAMS);
  const g = (k) => get(d, k);
  const amt = [unit(d[7]) * (d[63] ? -1 : 1), unit(d[9]) * (d[68] ? -1 : 1)];
  const dest = [d[60], d[65]];
  const to = (n, list) => (list.includes(dest[n]) ? amt[n] : 0);
  const env = (b) => ({ attack: unit(d[b]), decay: unit(d[b + 1]), sustain: unit(d[b + 2]), release: unit(d[b + 3]) });
  const [type, slope] = d[81] ? [['lpf', 12], ['lpf', 12], ['bpf', 12], ['bpf', 12], ['bpf', 12], ['notch', 12]][d[83]] : [['lpf', SLOPES[d[74]]], ['hpf', SLOPES[d[74]]], ['bpf', SLOPES[d[74]]], ['notch', 12], ['lpf', 24], ['lpf', 12]][d[73]];
  const depths = (src) => Object.fromEntries(Object.entries(AMOUNTS).map(([k, i]) => [k, Math.max(-1, s8(d[MORPH + src * 26 + i]) / 127)]).filter(([, v]) => v));
  const vel = depths(2), wheel = depths(0);
  const osc = (n, wave, shape, sync, tune) => ({
    wave: WAVES[wave], coarse: n ? (d[57] ? 0 : Math.max(-60, Math.min(60, d[1] - 64))) : 0, fine: n ? Math.round((d[2] - 64) * 50 / 64) : 0, level: Math.min(1, 2 * (n ? unit(d[4]) : 1 - unit(d[4]))), sync: !!sync,
    pulseWidth: unit(wave === 1 && sync ? 0 : d[shape]), pwmDepth: wave === 1 ? to(0, [6 + n, 8]) || to(1, [6 + n, 8]) : 0, ...(sync ? { control1: unit(d[tune]) } : {}),
  });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameAt(d, NAME),
    voice: { mode: d[91] ? (d[102] ? 'legato' : 'mono') : 'poly', portamento: { on: d[89] > 0, time: unit(d[40]) }, octave: d[95] - 2, ...(d[94] ? { unisonDetune: Math.round(d[26] / 4) } : {}) },
    osc: [{ on: d[4] < 127, ...osc(0, d[52], 0, d[53], 28) }, { on: d[4] > 0, ...osc(1, d[54], 3, d[55], 29) }],
    mix: { balance: 2 * unit(d[4]) - 1, crossMod: d[58] === 3 || d[58] === 4 ? unit(d[5]) : 0, ring: d[58] === 5 ? unit(d[5]) : 0 },
    pitch: { lfo1: to(0, [0, 1, 2]), lfo2: to(1, [0, 1, 2]), envDepth: d[70] <= 2 ? unit(d[21]) * (d[69] ? -1 : 1) : 0, env: { attack: unit(d[19]), decay: unit(d[20]) }, target: d[70] === 1 ? 'osc2' : 'osc1+2' },
    filter: { type, slope, cutoff: unit(d[23]), resonance: unit(d[24]), keyTrack: d[76], envDepth: unit(d[22]) * (d[77] ? -1 : 1), lfo1: to(0, [3, 5]), lfo2: to(1, [3, 5]), env: env(15) },
    amp: { level: unit(d[14]), lfo1: to(0, [11]), lfo2: 0, pan: dest[1] === 11 && amt[1] ? 'auto' : 'off', env: env(10) },
    lfo: [{ wave: LFO_WAVES[d[59]], rate: unit(d[6]) }, { wave: LFO_WAVES[d[64]], rate: unit(d[8]) }],
    velocity: { on: Object.keys(vel).length > 0, depths: vel },
    ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}),
    ...(g('arpOn') ? { arp: { on: true, mode: ['up', 'down', 'updown', 'random'][d[97]] } } : {}),
    extra: own(d, { program: toBase64(d) }),
  };
}

function exact(c, key, size, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  if (d.length !== size) return null;
  r.mapped.push(`the whole ${key} (the same instrument)`);
  return d;
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'program', SIZE, r);
  if (whole) return { data: clean(whole), report: tidy(r) };
  const d = Uint8Array.from(base?.length === SIZE ? base : initProgram());
  const io = paramIO(PARAMS, r), choices = [];
  const set = (k, v, what) => io.set(d, k, v, what);
  const U = (k, v, what) => { if (num(v)) set(k, fromUnit(v), what); };
  const feats = (k, ids) => io.param(k).options.map(([value, label]) => ({ value, label, id: ids[value] }));
  const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);
  const all = (c.osc || []).filter((o) => o && o.on !== false);
  if (all.length) {
    const noise = all.find((o) => o.wave === 'noise'), tuned = all.filter((o) => o.wave !== 'noise');
    const o1 = tuned[0] || noise, o2 = tuned[1] || (o1 === noise ? null : noise);
    [[o1, 1, 'Oscillator 1'], [o2, 2, 'Oscillator 2']].forEach(([o, n, what]) => {
      if (!o) return;
      const id = o.wave === 'square' ? 'pulse' : o.wave || 'saw';
      set(`wave${n}`, placeFeatureReported(r, choices, `${what} waveform`, 'osc-wave', id, feats(`wave${n}`, ['saw', 'pulse', 'triangle', 'sine', 'noise', null]), id === 'triangle-mod' ? 'triangle' : 'saw', { param: `wave${n}` }));
      const at = n === 1 ? 0 : 3;
      if (id === 'pulse') { d[at] = o.wave === 'square' ? 0 : fromUnit(o.pulseWidth ?? 0); r.mapped.push('Pulse width'); } else if (id !== 'noise') d[at] = 0; else d[at] = 127;
      set(`sync${n}`, o.sync ? 1 : 0, o.sync ? 'Sync' : null);
      if (o.sync) U(`syncTune${n}`, o.control1 ?? 0.3);
    });
    if (o2) {
      const cents = (semi(o2.coarse) - semi(o1?.coarse)) * 100 + (o2.fine || 0) - (o1?.fine || 0), st = Math.max(-64, Math.min(63, Math.round(cents / 100)));
      set('partial', 0); set('osc2Track', 0);
      set('osc2Coarse', 64 + st, 'Oscillator 2 pitch'); set('osc2Fine', 64 + Math.round(Math.max(-50, Math.min(49, cents - st * 100)) * 64 / 50));
    }
    set('mixNoise', 0);
    if (num(c.mix?.balance) && tuned[1]) set('mix', Math.round((c.mix.balance + 1) * 63.5), 'Osc mix');
    else { const a = o1 ? o1.level ?? 1 : 0, b = o2 ? o2.level ?? 1 : 0; set('mix', a + b ? Math.round(127 * b / (a + b)) : 0, 'Osc mix'); }
    if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s) beyond two`);
    const base1 = semi(o1?.coarse);
    if (base1) { set('octave', 2 + Math.max(-2, Math.min(2, Math.round(base1 / 12)))); if (base1 % 12) r.approximated.push('Oscillator 1 pitch → octave shift'); } else set('octave', 2 + Math.max(-2, Math.min(2, c.voice?.octave ?? 0)));
    const ring = Number(c.mix?.ring || 0), fm = c.mix?.crossMod || 0;
    if (ring && ring >= fm) { set('modType', 5); U('oscMod', ring, 'Ring modulation'); if (fm) r.dropped.push('Cross modulation (one modulation at a time)'); } else if (fm) { set('modType', 3); U('oscMod', fm, 'Cross modulation (FM)'); if (ring) r.dropped.push('Ring modulation (one modulation at a time)'); } else { set('modType', 1); set('oscMod', 0); }
  }
  const v = c.voice || {};
  if (v.mode) { set('mono', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Play mode'); set('legato', v.mode === 'legato' ? 1 : 0); set('unison', v.mode === 'unison' || v.unisonDetune ? 1 : 0, 'Unison'); if (v.unisonDetune) set('unisonAmount', Math.min(127, v.unisonDetune * 4)); }
  if (v.portamento) { set('glideMode', v.portamento.on === false || !v.portamento.time ? 0 : 1, 'Glide'); U('glide', v.portamento.time ?? 0); }
  if (v.bendUp && v.bendUp !== 2) r.dropped.push('Pitch bend range (a performance setting)');

  const f = c.filter || {};
  if (f.type) {
    set('filterMode', 0);
    const val = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats('filterType', ['lpf', 'hpf', 'bpf', 'notch', null, null]), 'lpf', { param: 'filterType' });
    set('filterType', val);
    const want = f.slope ?? 24, k = want >= 18 ? 2 : want >= 9 ? 1 : 0;
    set('slope', k); if (f.slope && SLOPES[k] !== f.slope) r.approximated.push(`${f.slope} dB slope → ${SLOPES[k]} dB`);
    set('bypass', 0);
  }
  U('freq1', f.cutoff, 'Filter frequency'); U('resonance', f.resonance, 'Resonance');
  if (num(f.envDepth)) { set('fAmount', fromUnit(Math.abs(f.envDepth)), 'Filter envelope amount'); set('envInvert', f.envDepth < 0 ? 1 : 0); }
  if (num(f.keyTrack)) { set('filterTrack', f.keyTrack >= 0.5 ? 1 : 0, 'Filter keyboard track'); if (f.keyTrack > 0 && f.keyTrack < 1) r.approximated.push('Filter keyboard track → on or off'); }
  const env = (e, pre, what) => { if (e) { U(`${pre}Attack`, e.attack); U(`${pre}Decay`, e.decay); U(`${pre}Sustain`, e.sustain); U(`${pre}Release`, e.release); r.mapped.push(what); } };
  env(f.env, 'f', 'Filter envelope'); env(c.amp?.env, 'a', 'Amplifier envelope'); U('level', c.amp?.level, 'Output level');
  if (c.pitch) {
    const depth = c.pitch.envDepth || 0;
    set('mDest', c.pitch.target === 'osc2' ? 1 : 2); set('mAmount', fromUnit(Math.abs(depth)), depth ? 'Pitch envelope' : null); set('mInvert', depth < 0 ? 1 : 0);
    U('mAttack', c.pitch.env?.attack); U('mDecay', c.pitch.env?.decay); set('mRepeat', 0);
  }
  const best = (list) => list.filter(([x]) => num(x) && x).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  const pwm = Math.max(0, ...all.map((o) => Math.abs(o.pwmDepth || 0)));
  [[1, best([[c.pitch?.lfo1, 2, 'pitch'], [f.lfo1, 3, 'filter'], [pwm, 8, 'pulse width'], [c.amp?.lfo1, 11, 'level']])], [2, best([[c.pitch?.lfo2, 2, 'pitch'], [f.lfo2, 3, 'filter'], [c.amp?.pan === 'auto' ? 0.5 : 0, 11, 'pan']])]].forEach(([n, list]) => {
    const x = c.lfo?.[n - 1];
    if (!x && !list.length) return;
    set(`lfo${n}Amount`, list.length ? fromUnit(Math.abs(list[0][0])) : 0, list.length ? `LFO ${n} to ${list[0][2]}` : null);
    set(`lfo${n}Invert`, list.length && list[0][0] < 0 ? 1 : 0); if (list.length) set(`lfo${n}Dest`, list[0][1]);
    for (const [, , what] of list.slice(1)) r.dropped.push(`LFO ${n} to ${what} (one destination each)`);
    set(`lfo${n}Clock`, 0); set(`lfo${n}Mode`, 0);
    U(`lfo${n}Rate`, x?.rate, `LFO ${n} rate`);
    if (x?.wave) set(`lfo${n}Wave`, placeFeatureReported(r, choices, `LFO ${n} waveform`, 'lfo-wave', x.wave, feats(`lfo${n}Wave`, ['triangle', 'saw', 'square', 'sample-hold', 'random', null]), 'triangle', { param: `lfo${n}Wave` }));
    if (x?.fade) r.dropped.push(`LFO ${n} fade`);
  });
  if (c.amp?.lfo2) r.dropped.push('LFO 2 to level');
  d.fill(0, MORPH, MORPH + 104);
  [[c.velocity?.on === false ? null : c.velocity?.depths, 2, 'Velocity'], [c.controller?.depths, 0, 'Mod wheel']].forEach(([list, src, what]) => {
    for (const [k, x] of Object.entries(list || {})) { if (AMOUNTS[k] != null && num(x)) { d[MORPH + src * 26 + AMOUNTS[k]] = Math.max(-127, Math.min(127, Math.round(x * 127))) & 255; r.mapped.push(`${what} to ${k}`); } else if (x) r.dropped.push(`${what} to ${k}`); }
  });
  if (c.arp) { set('arpOn', c.arp.on ? 1 : 0, c.arp.on ? 'Arpeggiator' : null); const m = { up: 0, down: 1, updown: 2, random: 3 }[c.arp.mode]; if (m != null) set('arpDir', m); } else set('arpOn', 0);
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the Nord Lead 3)`);
  return { data: clean(d), report: tidy(r), choices };
}

export function perfToCommon(d) {
  const at = (s) => PERF_SOUND + s * SIZE, on = [0, 1, 2, 3].filter((s) => (d[0] >> s) & 1), s0 = on[0] ?? 0;
  const c = programToCommon(d.subarray(at(s0), at(s0) + SIZE));
  return {
    ...c, kind: 'performance', name: nameAt(d, 40),
    parts: [0, 1, 2, 3].map((s) => ({ part: s + 1, name: nameAt(d, at(s) + NAME) || `Slot ${SLOTS[s]}`, on: !!((d[0] >> s) & 1), channel: d[2 + s] < 16 ? d[2 + s] : null })),
    extra: own(d, { performance: toBase64(d) }),
  };
}
export function perfFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'performance', PERF_SIZE, r);
  if (whole) return { data: cleanPerf(whole), report: tidy(r) };
  const d = Uint8Array.from(base), res = programFromCommon(c, initProgram());
  d.set(res.data, PERF_SOUND); d[0] = 1; d[1] = 0;
  res.report.approximated.push('One sound: slot A plays it, the other slots are off');
  return { data: d, report: res.report, choices: [] };
}

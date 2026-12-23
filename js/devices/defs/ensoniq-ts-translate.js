// Ensoniq TS-10 and TS-12 sounds, presets and track sets <-> the shared model (core/mainlib/common.js).
//
// A program is up to six voices, each with its own wave, two filters, output, three envelopes and LFO: the voices that play
// with no patch select button held become the oscillators, the first of them gives the filter, the envelopes and the LFO. A
// drum map program is a rhythm set. Presets (three tracks) and the twelve tracks are performances. The two models hold the
// same bytes, so between them everything stays as it is (family "ensoniq-ts").
//
// Assumptions: times are taken as fractions of 0-99; a depth of 127 is full depth; 0 dB is full level.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, effectKind, nearestName, hashBytes, clamp } from './translate-helpers.js';
import { CLASSES, MAP_WAVES, EFFECTS } from './ensoniq-ts-fw.js';
import * as P from './ensoniq-ts-params.js';

const FAMILY = 'ensoniq-ts', FULL = 127;
const PLAIN = { 'SAW-WAVE1': 'saw', 'SQUARE-WV': 'square', 'SINE-WAVE': 'sine', 'TRI-WAVE': 'triangle', NOISE: 'noise' };
const LFO_WAVE = ['triangle', 'sine', 'sine', 'sine', 'triangle', 'saw', 'square'];
// what the parts of an effect's name are: [part, slot of the shared model]
const PARTS = [[/REVERB|REVRB|\bREV\b|PLATE|AMBIENCE/, 'reverb'], [/DDL|DELAY/, 'delay'], [/CHORUS|PHLANGR|FLANGER|FLNG|PHASER|ROTO|ROTARY|TREMOLO|VIBRATO|PITCH|DISTORT|DIST|AMP|SPEAKER|VCF|WAH|COMPRESSOR|FILTER|PARAM/, 'modulation']];
// the effect taken for what another instrument has, alone or with a reverb beside it
const FX_FOR = { reverb: [27, 27], chorus: [44, 45], delay: [41, 1], flanger: [52, 51], phaser: [54, 53], rotary: [60, 60], tremolo: [55, 55], vibrato: [56, 56], distortion: [68, 69], overdrive: [68, 69], pitch: [57, 57], pitchshift: [57, 57], wah: [67, 67], eq: [70, 23], compressor: [71, 71] };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = FULL) => Math.max(0, Math.min(1, v / max));
const fromDb = (db) => Math.min(1, 10 ** (db / 20));
const toDb = (x) => (x <= 0 ? -50 : clamp(20 * Math.log10(x), -50, 14));

export function tsTranslator(M, params, presetParams, tracksParams) {
  const src = (n) => P.SOURCES.indexOf(n);
  // all waves in one list: value class * 100 + number
  const all = CLASSES.flatMap(([, w], c) => w.map((n, i) => [c * 100 + i, n]));
  const feats = optionFeatures('osc-wave', all, M.id).map((f) => ({ ...f, id: PLAIN[f.label] ?? f.id }));
  const waveId = (name) => PLAIN[name] || `rom:${name}`;
  /** The wave a voice plays; of a wave list, that of its first step. */
  function soundOf(d, v) {
    const [c, w] = P.voiceWave(d, v);
    if (c !== P.WAVE_LIST) return P.waveName(c, w);
    const at = P.TABLE_AT + P.STEP * Math.min(15, w);
    return P.waveName(d[at + 1], d[at]);
  }
  const exact = (key, d) => ({ family: FAMILY, model: M.id, [key]: toBase64(d), match: hashBytes(d) });
  const putWave = (d, v, value) => { P.setVoiceClass(d, v, Math.floor(value / 100)); d[v * P.VOICE + 79] = value % 100; };

  /** The nearest wave to a name or a shared wave id: its own name, else similar words, else a saw. */
  function wave(id, what, r, choices, v) {
    const own = String(id).startsWith('rom:') ? feats.find((f) => norm(f.label) === norm(id.slice(4))) : null;
    if (own) { r.mapped.push(what); return own.value; }
    const near = String(id).startsWith('rom:') ? nearestName(id.slice(4), feats.map((f) => f.label)) : -1;
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', { apply: (d, value) => putWave(d, v, Number(value ?? 1102)) });
  }

  // ---------------------------------------------------------------- effects, both ways
  const fieldOf = (e, re) => EFFECTS[e][4].find((f) => re.test(f[0]));
  const levelOf = (d, base, e, re) => { const f = fieldOf(e, re); return f ? u(d[base + f[1]] & 127) : 0.5; };
  function effectsOf(d, base) {
    const e = P.effectOf(d, base), name = P.effectName(e);
    if (!e) return {};
    const kinds = PARTS.filter(([re]) => re.test(name)).map(([, k]) => k), out = {};
    for (const k of kinds.length ? kinds : ['modulation']) {
      const level = kinds.length > 1 && k === 'reverb' ? levelOf(d, base, e, /FX2--REVRB|REVERB/) : kinds.length > 1 && k === 'delay' ? levelOf(d, base, e, /(DDL|DELAY).*(MIX|LEVEL)/) : levelOf(d, base, e, /MIX/);
      out[k] = { type: k === 'reverb' && kinds.length > 1 ? 'REVERB' : name, level };
    }
    return out;
  }
  function putEffects(c, d, r) {
    const list = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 1) > 0 && e.on !== false);
    if (!list.length) return false;
    const kinds = list.map(([k, e]) => [k === 'reverb' ? 'reverb' : effectKind(e.type) || (k === 'delay' ? 'delay' : k), e]);
    const lead = kinds.find(([k]) => k !== 'reverb' && FX_FOR[k]) || kinds.find(([k]) => k === 'reverb'), reverb = kinds.find(([k]) => k === 'reverb');
    for (const x of kinds) if (x !== lead && x !== reverb) r.dropped.push(`Effect ${x[1].type || x[0]}`);
    if (!lead) return false;
    const e = FX_FOR[lead[0]][reverb && lead !== reverb ? 1 : 0];
    P.setEffect(d, P.EFFECT, e);
    const mix = fieldOf(e, /^EFFECT MIX|MIX$/);
    if (mix) d[P.EFFECT + mix[1]] = clamp((lead[1].level ?? 0.4) * FULL, 0, FULL);
    r.approximated.push(`Effect ${lead[1].type || lead[0]} → ${P.effectName(e)}`);
    return true;
  }

  // ---------------------------------------------------------------- programs
  function toCommon(d) {
    if (P.optionOf(d) === P.MAP) return drumToCommon(d);
    const { get } = paramIO(params), g = (v, k) => get(d, `v${v + 1}${k}`);
    const every = Array.from({ length: P.voiceCount(d) }, (_, v) => v), sel = [0, 1, 2, 3].find((s) => d[P.MASKS + s] & 63) ?? 0;
    const on = every.filter((v) => g(v, `on${sel}`)), f = on[0] ?? 0;
    const env = (v, e) => {
      const l = (n) => g(v, `e${e}l${n}`), t = (n) => g(v, `e${e}t${n}`), peak = Math.max(1, l(1), l(4));
      return { attack: u(t(0), 99), decay: u(l(2) === l(4) ? t(1) : Math.min(99, t(1) + t(2) + t(3)), 99), sustain: u(l(4), peak), release: u(t(4), 99) };
    };
    const depth = (s, a, name) => (g(f, s) === src(name) ? g(f, a) / FULL : 0);
    const bend = g(f, 'bend');
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: [2, 3, 5].includes(g(f, 'glide')) ? 'mono' : 'poly', portamento: { on: g(f, 'glide') > 0 && g(f, 'glidetime') > 0, time: u(g(f, 'glidetime'), 99) }, ...(bend < 26 ? { bendUp: bend % 13, bendDown: bend % 13 } : {}) },
      osc: every.map((v) => ({ on: !!g(v, `on${sel}`) && g(v, 'vol') > -50, wave: waveId(soundOf(d, v)), coarse: g(v, 'oct') * 12 + g(v, 'semi'), fine: Math.round((g(v, 'fine') / FULL) * 100), level: fromDb(g(v, 'vol')) })),
      pitch: { lfo1: g(f, 'pitchlfo') / FULL, envDepth: g(f, 'pitchenv') / FULL, env: { attack: env(f, 1).attack, decay: env(f, 1).decay }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: [12, 18, 24, 24][g(f, 'filter')], cutoff: u(g(f, 'fc1')), keyTrack: g(f, 'fc1key') / FULL, envDepth: g(f, 'fc1env') / FULL, lfo1: depth('fc1src', 'fc1amt', 'LFO'), env: env(f, 2) },
      amp: { level: Math.max(0, ...on.map((v) => fromDb(g(v, 'vol')))), lfo1: depth('volsrc', 'volamt', 'LFO'), pan: on.every((v) => Math.abs(g(v, 'pan')) < 2) ? 'off' : 'manual', env: env(f, 3) },
      lfo: [{ wave: LFO_WAVE[g(f, 'lfowave')] ?? 'triangle', rate: u(g(f, 'lforate'), 99), fade: u(g(f, 'lfodelay'), 99) }],
      effects: effectsOf(d, P.EFFECT),
      velocity: { on: true, depths: Object.fromEntries([['cutoff', depth('fc1src', 'fc1amt', 'VELOC')], ['level', depth('volsrc', 'volamt', 'VELOC') || u(g(f, 'e3lev'))]].filter(([, x]) => x)) },
      extra: exact('program', d),
    };
  }
  const keep = (c, key, d, r) => { if (c.extra?.family !== FAMILY || !c.extra[key]) return false; d.set(fromBase64(c.extra[key]).subarray(0, d.length)); r.mapped.push(`all ${d.length} bytes (${c.extra.model === M.id ? 'the same model' : 'the same sound engine'})`); return true; };

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (keep(c, 'program', d, r)) return { data: d, report: tidy(r), choices };
    if (c.kind === 'rhythm') return drumFromCommon(c, d, r, choices);
    const { set } = paramIO(params, r);
    P.setOption(d, 0);
    const sounding = (c.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, P.VOICES);
    if (sounding.length > P.VOICES) r.dropped.push('Oscillators beyond six');
    if (!list.length) list.push({ wave: 'saw' });
    const s = (x, max = FULL) => clamp((x ?? 0) * max, -max, max);
    const bal = c.mix?.balance ?? 0, ph = c.pitch || {}, f = c.filter || {}, a = c.amp || {}, lfo = c.lfo?.[0], v = c.voice || {};
    for (let n = 0; n < P.VOICES; n++) for (let i = 0; i < 4; i++) set(d, `v${n + 1}on${i}`, n < list.length ? 1 : 0);
    list.forEach((o, n) => {
      const p = (k, x, what) => set(d, `v${n + 1}${k}`, x, what);
      const env = (e, x, sustainless) => {
        if (!x) return;
        const sus = sustainless ? 0 : clamp((x.sustain ?? 0) * FULL, 0, FULL);
        [FULL, sus, sus, sus].forEach((l, i) => p(`e${e}l${i + 1}`, l));
        [s(x.attack, 99), s(x.decay, 99), 0, 0, s(x.release ?? x.decay, 99)].forEach((t, i) => p(`e${e}t${i}`, Math.max(0, t)));
        p(`e${e}mode`, 0);
      };
      putWave(d, n, wave(o.wave || 'saw', `Voice ${n + 1} wave`, r, choices, n));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → two octaves`); }
      const pitch = clamp(coarse, -59, 59);
      if (pitch !== coarse) r.approximated.push(`Oscillator ${n + 1} pitch beyond the range: clipped`);
      p('oct', Math.trunc(pitch / 12), 'Pitch'); p('semi', pitch % 12); p('fine', clamp(((o.fine ?? 0) / 100) * FULL, -FULL, FULL));
      p('vol', toDb((o.level ?? (n === 0 ? Math.min(1, 1 - bal) : n === 1 ? Math.min(1, 1 + bal) : 1)) * (a.level ?? 1)), 'Levels');
      for (const [sk, ak] of [['pitchsrc', 'pitchamt'], ['fc1src', 'fc1amt'], ['fc2src', 'fc2amt'], ['volsrc', 'volamt'], ['lforsrc', 'lforamt']]) { p(sk, P.OFF); p(ak, 0); }
      p('pitchlfo', s(ph.lfo1), ph.lfo1 ? 'Pitch LFO' : undefined);
      p('pitchenv', s(ph.envDepth), ph.envDepth ? 'Pitch envelope (ENV1)' : undefined);
      if (ph.envDepth) env(1, { ...ph.env, sustain: 0 }, true);
      if (f.cutoff !== undefined) p('fc1', s(f.cutoff), 'Filter cutoff');
      if (c.filter) {
        const steep = (f.slope ?? 24) >= 24;
        p('filter', steep ? 2 : f.slope >= 18 ? 1 : 0);
        p('fc2', steep ? s(f.cutoff ?? 1) : 0); p('fc2env', steep ? s(f.envDepth) : 0); p('fc2key', steep ? s(f.keyTrack) : 0);
        p('fc1env', s(f.envDepth), 'Filter envelope (ENV2)'); p('fc1key', s(f.keyTrack), 'Filter keyboard tracking');
        const by = f.lfo1 ? ['LFO', f.lfo1, 'Filter LFO'] : c.velocity?.depths?.cutoff ? ['VELOC', c.velocity.depths.cutoff, 'Velocity to the filter'] : null;
        if (by) for (const n2 of steep ? [1, 2] : [1]) { p(`fc${n2}src`, src(by[0])); p(`fc${n2}amt`, s(by[1]), by[2]); }
      }
      env(2, f.env); env(3, a.env);
      if (c.velocity?.depths?.level) p('e3lev', s(Math.abs(c.velocity.depths.level)), 'Velocity to the level');
      if (a.lfo1) { p('volsrc', src('LFO')); p('volamt', s(a.lfo1), 'Amp LFO'); }
      if (lfo) {
        if (lfo.wave) p('lfowave', n ? { triangle: 0, sine: 1, saw: 5, square: 6 }[lfo.wave] ?? 0 : placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', lfo.wave, params.find((x) => x.key === 'v1lfowave').options.map(([value, label]) => ({ value, label, id: [0, 1, 5, 6].includes(value) ? LFO_WAVE[value] : null })), 'triangle', { param: 'v1lfowave' }));
        if (lfo.rate !== undefined) p('lforate', s(lfo.rate, 99), 'LFO rate');
        p('lfodelay', s(lfo.fade, 99)); p('lfolevel', FULL); p('lfolsrc', P.OFF); p('lfolamt', 0);
      }
      if (v.mode) p('glide', v.mode === 'poly' ? (v.portamento?.on ? 4 : 0) : v.mode === 'legato' ? 3 : 2);
      if (v.portamento) p('glidetime', v.portamento.on === false ? 0 : s(v.portamento.time, 99), 'Glide time');
      if (typeof v.bendUp === 'number') p('bend', clamp(Math.abs(v.bendUp), 0, 12), 'Bend range');
    });
    if (typeof v.bendUp === 'number' && typeof v.bendDown === 'number' && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.dropped.push('Another bend range down');
    if (v.mode) { r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → MONO'); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.resonance) r.dropped.push('Resonance (the filters have none)');
    if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.name) P.setProgramName(d, c.name);
    const wet = putEffects(c, d, r);
    list.forEach((_, n) => set(d, `v${n + 1}bus`, wet ? 0 : 2));
    return { data: d, report: tidy(r), choices };
  }

  // ---------------------------------------------------------------- drums
  function drumToCommon(d) {
    const { get } = paramIO(params), notes = [];
    for (let k = 0; k < P.MAP_KEYS[1]; k++) {
      const n = P.MAP_KEYS[0] + k, w = get(d, `dw${n}`);
      if (!w) continue; // muted
      const pan = get(d, `da${n}`), name = MAP_WAVES[w] ?? '';
      notes.push({ note: n, wave: `rom:${name}`, name, coarse: get(d, `dp${n}`), level: u(get(d, `dl${n}`), 15), pan: pan ? (pan - 4) / 3 : 0 });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: P.programName(d), notes, effects: effectsOf(d, P.EFFECT), extra: exact('program', d) };
  }
  function drumFromCommon(c, d, r, choices) {
    const { set } = paramIO(params, r), lo = P.MAP_KEYS[0], hi = lo + P.MAP_KEYS[1] - 1;
    P.setOption(d, 0); P.setOption(d, P.MAP);
    for (let n = lo; n <= hi; n++) set(d, `dw${n}`, 0);
    const given = (c.notes || []).filter((n) => n && typeof n.note === 'number'), notes = given.filter((x) => x.note >= lo && x.note <= hi);
    if (given.length > notes.length) r.dropped.push(`${given.length - notes.length} drums outside keys ${P.keyName(lo)} to ${P.keyName(hi)}`);
    for (const x of notes) {
      const name = String(x.wave || x.name || x.sound || x.label || '').replace(/^rom:/, ''), p = (k, v) => set(d, `d${k}${x.note}`, v);
      let w = MAP_WAVES.findIndex((m) => norm(m) === norm(name));
      if (w >= 0) r.mapped.push(`Drum ${name}`);
      else {
        const near = nearestName(name, MAP_WAVES.slice(1));
        w = near >= 0 ? near + 1 : Math.max(1, MAP_WAVES.indexOf(guess(x.note)));
        r.approximated.push(`Drum ${name || x.note} → ${MAP_WAVES[w]}`);
        choices.push({ what: `Drum ${P.keyName(x.note)}`, wanted: name || `note ${x.note}`, kind: 'osc-wave', id: `rom:${name}`, options: MAP_WAVES.map((m, i) => [i, m]), suggested: w, param: `dw${x.note}` });
      }
      p('w', w); p('v', 12); // NORMAL-DRY
      p('p', clamp(x.coarse ?? 0, -16, 15)); p('l', clamp((x.level ?? 1) * 15, 0, 15));
      p('a', typeof x.pan === 'number' ? clamp(x.pan * 3, -3, 3) + 4 : 4);
    }
    if (c.name) P.setProgramName(d, c.name);
    if (putEffects(c, d, r)) for (const x of notes) set(d, `dv${x.note}`, 10); // NORMAL-FX1
    return { data: d, report: tidy(r), choices };
  }
  const guess = (note) => ({ 35: 'JAZZ-KICK', 36: 'REAL-KICK', 37: 'SIDESTK-1', 38: 'REALSNARE', 39: 'SYN-CLAPS', 40: 'ROCKSNARE', 42: 'CLO-HAT-1', 44: 'PEDAL-HAT', 46: 'OPN-HAT-1', 49: 'CRASH-CYM', 51: 'RIDE-CYM', 52: 'CHINA-CYM', 53: 'RIDE-BELL', 54: 'TAMBORINE', 56: 'COWBELL' }[note] ?? (note < 38 ? 'REAL-KICK' : note < 51 ? 'DRY-TOM' : 'HI-BLOCK'));

  // ---------------------------------------------------------------- presets and tracks
  function performance(list, count, key) {
    const label = P.programOptions.label;
    const to = (d) => {
      const { get } = paramIO(list);
      const parts = Array.from({ length: count }, (_, t) => {
        const g = (k) => get(d, `t${t + 1}${k}`), n = g('program'), there = n < P.NONE;
        return { label: `Track ${t + 1}`, on: there, channel: g('channel'), name: there && n >= P.USER_BANKS * P.PLACES ? label(n) : '', program: there ? { bank: Math.floor(n / P.PLACES), number: n % P.PLACES } : null,
          level: u(g('volume')), pan: g('pan') / 64, transpose: g('transpose'), fine: Math.round((g('detune') / FULL) * 100), low: g('low'), high: g('high'), rhythm: false };
      });
      return { model: COMMON_MODEL, kind: 'performance', ...(key === 'preset' ? { name: P.presetName(d) } : {}), keyMode: 'multi', parts, extra: exact(key, d) };
    };
    const from = (c, base) => {
      const d = Uint8Array.from(base), r = emptyReport(), { set } = paramIO(list, r);
      if (keep(c, key, d, r)) return { data: d, report: tidy(r), choices: [] };
      const parts = (c.parts || []).filter((p) => p && p.on !== false);
      if (parts.length > count) r.dropped.push(`${parts.length - count} parts beyond ${count}`);
      for (let t = 0; t < count; t++) {
        const p = parts[t], s = (k, v, what) => { if (v !== undefined && v !== null) set(d, `t${t + 1}${k}`, v, what); };
        if (!p) { s('program', P.NONE); continue; }
        const n = clamp(p.program?.number ?? 0, 0, P.PLACES - 1);
        s('program', n); r.approximated.push(`Track ${t + 1} sound ${p.name || ''} → ${label(n)}: choose one`);
        if (key === 'preset') s('layer', t ? 1 : 2);
        if (typeof p.channel === 'number') s('channel', p.channel & 15, 'MIDI channels');
        if (typeof p.level === 'number') s('volume', clamp(p.level * FULL, 0, FULL), 'Volumes');
        if (typeof p.pan === 'number') s('pan', clamp(p.pan * 64, -64, 63), 'Pans');
        if (typeof p.fine === 'number') s('detune', clamp((p.fine / 100) * FULL, -FULL, FULL));
        s('transpose', clamp(p.transpose ?? 0, -127, 127));
        if (typeof p.low === 'number') s('low', clamp(p.low, 21, 108)); if (typeof p.high === 'number') s('high', clamp(p.high, 21, 108), 'Key ranges');
      }
      if (c.name && key === 'preset') P.setPresetName(d, c.name);
      return { data: d, report: tidy(r), choices: [] };
    };
    return { to, from };
  }
  const preset = performance(presetParams, 3, 'preset'), tracks = performance(tracksParams, P.TRACKS, 'tracks');
  return { toCommon, fromCommon, presetToCommon: preset.to, presetFromCommon: preset.from, tracksToCommon: tracks.to, tracksFromCommon: tracks.from };
}

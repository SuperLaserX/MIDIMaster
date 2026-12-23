// Ensoniq VFX, VFX-SD and SD-1 sounds, presets and track sets <-> the shared model (core/mainlib/common.js).
//
// A program is up to six voices, each with its own wave, two filters, output, three envelopes and LFO: the voices that play
// with no patch select button held become the oscillators, the first of them gives the filter, the envelopes and the LFO. A
// drum map program (SD-1) is a rhythm set. Presets (three tracks) and the twelve tracks are performances.
// The three models share the layout, so `extra` carries the bytes (family "ensoniq-vfx"); what only the SD-1 has (the later
// waves and effects, MINIMOD, the drum map) and the AUX bus (not on the VFX) are replaced and reported.
//
// Assumptions: times are taken as fractions of 0-99; a depth of 127 is full depth; the units have no resonance.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, effectKind, nearestName, hashBytes, clamp } from './translate-helpers.js';
import { MAP_WAVES } from './ensoniq-vfx-fw.js';
import * as P from './ensoniq-vfx-params.js';

const FAMILY = 'ensoniq-vfx', FULL = 127;
const PLAIN = { SAWTOOTH: 'saw', SQUARE: 'square', 'SINE-WAVE': 'sine', TRIANGLE: 'triangle', 'NOISE-LP': 'noise' };
const LFO_WAVE = ['triangle', 'sine', 'sine', 'sine', 'triangle', 'saw', 'square'];
const FX_KIND = { reverb: 0, chorus: 3, flanger: 5, delay: 10, rotary: 14, distortion: 22, overdrive: 22, phaser: 23 };
const KIND_OF = ['reverb', 'reverb', 'reverb', 'chorus', 'chorus', 'flanger', 'reverb', 'reverb', 'chorus', 'flanger', 'delay', 'delay', 'flanger', 'flanger', 'rotary', 'reverb', 'reverb', 'reverb', 'rotary', 'reverb', 'chorus', 'flanger', 'distortion', 'phaser', 'distortion', 'reverb', 'reverb'];
const DRY_REVERB = [3, 14, 18, 20]; // these have no reverb beside
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = FULL) => Math.max(0, Math.min(1, v / max));

export function vfxTranslator(M, params, presetParams, tracksParams) {
  const src = (n) => P.SOURCES.indexOf(n);
  const waves = params.find((p) => p.key === 'v1wave').options;
  const feats = optionFeatures('osc-wave', waves, M.id).map((f) => ({ ...f, id: PLAIN[f.label] ?? f.id }));
  const waveId = (w) => PLAIN[P.waveName(w)] || `rom:${P.waveName(w)}`;
  const exact = (key, d) => ({ family: FAMILY, model: M.id, [key]: toBase64(d), match: hashBytes(d) });

  /** The nearest wave to a name or a shared wave id: its own name, else similar words, else a saw. */
  function wave(id, what, r, choices, key) {
    const own = String(id).startsWith('rom:') ? feats.find((f) => norm(f.label) === norm(id.slice(4))) : null;
    if (own) { r.mapped.push(what); return own.value; }
    const near = String(id).startsWith('rom:') ? nearestName(id.slice(4), feats.map((f) => f.label)) : -1;
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', key ? { param: key } : { apply: () => {} });
  }

  // ---------------------------------------------------------------- the same family
  /** What this model does not have, in the 13 effect bytes of a program or track set. */
  function fitEffect(d, base, r) {
    const e = d[base + 12] & 127;
    if (P.hangs(M, d, base)) { P.safeEffect(M, d, base); r.approximated.push(`${P.effectName(M, e)}: MIX → 49`); }
    if (e < M.effects) return;
    const to = FX_KIND[KIND_OF[e]] < M.effects ? FX_KIND[KIND_OF[e]] : 0;
    d.set([...P.effectDefaults(to).slice(2, 10), d[base + 10], d[base + 11], to], base + 2);
    r.approximated.push(`Effect ${P.effectName({}, e)} → ${P.effectName(M, to)}`);
  }
  function keep(c, d, r, choices) {
    d.set(fromBase64(c.extra.program).subarray(0, d.length));
    r.mapped.push(`all ${d.length} program bytes (same family: ${c.extra.model})`);
    if (d[P.TABLE] > 1 && !M.map) { P.setTable(d, 0); r.dropped.push('The drum map (the SD-1 only)'); }
    const { set, get } = paramIO(params);
    for (let v = 0; v < P.voiceCount(d); v++) {
      const o = v * P.VOICE;
      if (d[o + 74] >= M.waves) { const name = P.waveName(d[o + 74]); P.setVoiceWave(d, v, wave(`rom:${name}`, `Voice ${v + 1} wave`, r, choices, `v${v + 1}wave`)); }
      if (!M.minimod && (d[o + 47] >> 4 & 7) === 5) { set(d, `v${v + 1}glide`, 2); r.approximated.push(`Voice ${v + 1}: MINIMOD → MONO`); }
      if (!M.aux && d[o + 78] & 0x80) { d[o + 78] &= 0x7f; r.approximated.push(`Voice ${v + 1}: AUX bus → ${['DRY', 'FX1', 'FX2'][get(d, `v${v + 1}bus`)] ?? 'DRY'}`); }
    }
    fitEffect(d, P.EFFECT, r);
  }

  // ---------------------------------------------------------------- effects, both ways
  function effectsOf(d, base) {
    const a = d[base + 12] & 127, kind = KIND_OF[a] ?? 'reverb', name = P.effectName(M, a);
    const wet = Math.max(d[base + 10], d[base + 11]) / FULL;
    return kind === 'reverb' ? { reverb: { type: name, level: wet } } : { [kind === 'delay' ? 'delay' : 'modulation']: { type: name, level: wet }, ...(DRY_REVERB.includes(a) ? {} : { reverb: { type: 'REVERB', level: wet } }) };
  }
  function putEffects(c, d, set, r) {
    const list = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 1) > 0 && e.on !== false);
    if (!list.length) return false;
    const kinds = list.map(([k, e]) => [k === 'reverb' ? 'reverb' : effectKind(e.type) || k, e]);
    const lead = kinds.find(([k]) => k !== 'reverb' && FX_KIND[k] < M.effects) || kinds.find(([k]) => k === 'reverb');
    for (const [k, e] of kinds) if (k !== lead?.[0] && !(k === 'reverb' && lead)) r.dropped.push(`Effect ${e.type || k}`);
    if (!lead) return false;
    const a = lead[0] === 'chorus' && kinds.some(([k]) => k === 'reverb') ? 4 : FX_KIND[lead[0]];
    set(d, 'fx', a);
    d[P.EFFECT + 10] = clamp((lead[1].level ?? 0.4) * FULL, 0, FULL);
    r.approximated.push(`Effect ${lead[1].type || lead[0]} → ${P.effectName(M, a)}`);
    return true;
  }

  // ---------------------------------------------------------------- programs
  function toCommon(d) {
    if (d[P.TABLE] === 2) return drumToCommon(d);
    const { get } = paramIO(params), g = (v, k) => get(d, `v${v + 1}${k}`);
    const all = Array.from({ length: P.voiceCount(d) }, (_, v) => v), sel = [0, 1, 2, 3].find((s) => d[P.MASKS + s] & 63) ?? 0;
    const on = all.filter((v) => g(v, `on${sel}`)), f = on[0] ?? 0;
    const env = (v, e) => {
      const l = (n) => g(v, `e${e}l${n}`), t = (n) => g(v, `e${e}t${n}`), peak = Math.max(1, l(1)), rel = t(4);
      return { attack: l(0) >= l(1) ? 0 : u(t(0), 99), decay: u(l(2) === l(4) ? t(1) : Math.min(99, t(1) + t(2) + t(3)), 99), sustain: u(l(4), Math.max(peak, l(4))), release: u(rel < 0 ? rel + 100 : rel, 99) };
    };
    const depth = (s, a, name) => (g(f, s) === src(name) ? g(f, a) / FULL : 0);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: [2, 3, 5].includes(g(f, 'glide')) ? 'mono' : 'poly', portamento: { on: g(f, 'glide') > 0 && get(d, 'glidetime') > 0, time: u(get(d, 'glidetime'), 99) }, ...(get(d, 'bend') < 13 ? { bendUp: get(d, 'bend'), bendDown: get(d, 'bend') } : {}) },
      osc: all.map((v) => ({ on: !!g(v, `on${sel}`) && g(v, 'vol') > 0, wave: waveId(g(v, 'wave')), coarse: g(v, 'oct') * 12 + g(v, 'semi'), fine: Math.round((g(v, 'fine') / FULL) * 100), level: u(g(v, 'vol')) })),
      pitch: { lfo1: g(f, 'pitchlfo') / FULL, envDepth: g(f, 'pitchenv') / FULL, env: { attack: env(f, 1).attack, decay: env(f, 1).decay }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: [12, 18, 24, 24][g(f, 'filter')], cutoff: u(g(f, 'fc1')), keyTrack: g(f, 'fc1key') / FULL, envDepth: g(f, 'fc1env') / FULL, lfo1: depth('fc1src', 'fc1amt', 'LFO'), env: env(f, 2) },
      amp: { level: Math.max(0, ...on.map((v) => u(g(v, 'vol')))), lfo1: depth('volsrc', 'volamt', 'LFO'), pan: on.every((v) => Math.abs(g(v, 'pan') - 64) < 2) ? 'off' : 'manual', env: env(f, 3) },
      lfo: [{ wave: LFO_WAVE[g(f, 'lfowave')] ?? 'triangle', rate: u(g(f, 'lforate'), 99), fade: u(g(f, 'lfodelay'), 99) }],
      effects: effectsOf(d, P.EFFECT),
      velocity: { on: true, depths: Object.fromEntries([['cutoff', depth('fc1src', 'fc1amt', 'VELOC')], ['level', depth('volsrc', 'volamt', 'VELOC') || u(g(f, 'e3lev'))]].filter(([, x]) => x)) },
      extra: exact('program', d),
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (c.extra?.family === FAMILY && c.extra.program) { keep(c, d, r, choices); return { data: d, report: tidy(r), choices }; }
    if (c.kind === 'rhythm') return M.map ? drumFromCommon(c, d, r, choices) : zonesFromCommon(c, d, r, choices);
    const { set } = paramIO(params, r);
    P.setTable(d, 0);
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
        const sus = sustainless ? 0 : s(x.sustain ?? 0);
        [0, FULL, sus, sus, sus].forEach((l, i) => p(`e${e}l${i}`, l));
        [s(x.attack, 99), s(x.decay, 99), 0, 0, s(x.release ?? x.decay, 99)].forEach((t, i) => p(`e${e}t${i}`, t));
        p(`e${e}mode`, 0);
      };
      p('wave', wave(o.wave || 'saw', `Voice ${n + 1} wave`, r, choices, `v${n + 1}wave`));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → two octaves`); }
      const pitch = clamp(coarse, -59, 59);
      if (pitch !== coarse) r.approximated.push(`Oscillator ${n + 1} pitch beyond the range: clipped`);
      p('oct', Math.trunc(pitch / 12), 'Pitch'); p('semi', pitch % 12); p('fine', clamp(((o.fine ?? 0) / 100) * FULL, -FULL, FULL));
      p('vol', s((o.level ?? (n === 0 ? Math.min(1, 1 - bal) : n === 1 ? Math.min(1, 1 + bal) : 1)) * (a.level ?? 1)), 'Levels');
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
        p('lfodelay', s(lfo.fade, 99)); p('lfolevel', FULL); p('lfolsrc', P.OFF);
      }
      if (v.mode) p('glide', v.mode === 'poly' ? (v.portamento?.on ? 4 : 0) : v.mode === 'legato' ? 3 : 2);
    });
    if (v.mode) { r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → MONO'); }
    if (v.portamento) set(d, 'glidetime', v.portamento.on === false ? 0 : s(v.portamento.time, 99), 'Glide time');
    if (typeof v.bendUp === 'number') { set(d, 'bend', clamp(Math.abs(v.bendUp), 0, 12), 'Bend range'); if (typeof v.bendDown === 'number' && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.dropped.push('Another bend range down'); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.resonance) r.dropped.push('Resonance (the filters have none)');
    if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    const wet = putEffects(c, d, set, r);
    list.forEach((_, n) => set(d, `v${n + 1}bus`, wet ? 1 : 0));
    return { data: d, report: tidy(r), choices };
  }

  // ---------------------------------------------------------------- drums
  function drumToCommon(d) {
    const { get } = paramIO(params), notes = [];
    for (let k = 0; k < P.MAP_KEYS[1]; k++) {
      const n = P.MAP_KEYS[0] + k, w = get(d, `dw${n}`), v = get(d, `dv${n}`);
      if (v >= 4 && !w) continue; // muted
      const pan = get(d, `da${n}`), name = v >= 4 ? MAP_WAVES[w].trim() : P.waveName(P.voiceWave(d, v));
      notes.push({ note: n, wave: `rom:${name}`, name, coarse: get(d, `dp${n}`), level: u(get(d, `dl${n}`), 15), pan: pan ? (pan - 4) / 3 : 0 });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: P.programName(d), notes, effects: effectsOf(d, P.EFFECT), extra: exact('program', d) };
  }
  const drumNotes = (c, lo, hi) => (c.notes || []).filter((n) => n && typeof n.note === 'number' && n.note >= lo && n.note <= hi).sort((p, q) => p.note - q.note);
  const drumName = (x) => String(x.wave || x.name || x.sound || x.label || '').replace(/^rom:/, '');
  /** SD-1: a drum map, one key each. */
  function drumFromCommon(c, d, r, choices) {
    const { set } = paramIO(params, r), names = MAP_WAVES.map((x) => x.trim()), lo = P.MAP_KEYS[0], hi = lo + P.MAP_KEYS[1] - 1;
    P.setTable(d, 0); P.setTable(d, 2);
    for (let n = lo; n <= hi; n++) set(d, `dw${n}`, 0);
    const all = drumNotes(c, 0, 127), notes = all.filter((x) => x.note >= lo && x.note <= hi);
    if (all.length > notes.length) r.dropped.push(`${all.length - notes.length} drums outside keys ${P.keyName(lo)} to ${P.keyName(hi)}`);
    for (const x of notes) {
      const name = drumName(x), p = (k, v) => set(d, `d${k}${x.note}`, v);
      let w = names.findIndex((m) => norm(m) === norm(name));
      if (w >= 0) r.mapped.push(`Drum ${name}`);
      else {
        const near = nearestName(name, names.slice(1));
        w = near >= 0 ? near + 1 : Math.max(1, names.indexOf(guess(x.note)));
        r.approximated.push(`Drum ${name || x.note} → ${names[w]}`);
        choices.push({ what: `Drum ${P.keyName(x.note)}`, wanted: name || `note ${x.note}`, kind: 'osc-wave', id: `rom:${name}`, options: names.map((m, i) => [i, m]), suggested: w, param: `dw${x.note}` });
      }
      p('w', w); p('v', 4);
      p('p', clamp(x.coarse ?? 0, -16, 15)); p('l', clamp((x.level ?? 1) * 15, 0, 15));
      p('a', typeof x.pan === 'number' ? clamp(x.pan * 3, -3, 3) + 4 : 0);
    }
    if (c.name) P.setProgramName(d, c.name);
    if (putEffects(c, d, set, r)) for (let v = 1; v <= 4; v++) set(d, `v${v}bus`, 1);
    return { data: d, report: tidy(r), choices };
  }
  /** VFX, VFX-SD: a voice for each of the first six drums, on its own keys. */
  function zonesFromCommon(c, d, r, choices) {
    const { set } = paramIO(params, r), zones = [];
    for (const x of drumNotes(c, 21, 108)) {
      const name = drumName(x), last = zones.at(-1);
      if (last && last.name === name && last.high === x.note - 1 && last.x.coarse === x.coarse) last.high = x.note; else zones.push({ name, low: x.note, high: x.note, x });
    }
    if (zones.length > P.VOICES) r.dropped.push(`${zones.length - P.VOICES} drums beyond six (a voice each)`);
    P.setTable(d, 0);
    for (let v = 0; v < P.VOICES; v++) {
      const q = zones[v], p = (k, x) => set(d, `v${v + 1}${k}`, x);
      for (let i = 0; i < 4; i++) p(`on${i}`, q ? 1 : 0);
      if (!q) continue;
      p('wave', q.name ? wave(`rom:${q.name}`, `Drum ${q.name}`, r, choices, `v${v + 1}wave`) : feats.find((f) => f.label === guess(q.low))?.value ?? 61);
      p('scale', -128); p('low', q.low); p('high', q.high); p('table', 1);
      const coarse = clamp(q.x.coarse ?? 0, -59, 59);
      p('oct', Math.trunc(coarse / 12)); p('semi', coarse % 12);
      p('vol', clamp((q.x.level ?? 1) * FULL, 0, FULL));
      if (typeof q.x.pan === 'number') p('pan', clamp(64 + q.x.pan * 63, 0, 127));
      p('fc1', clamp((q.x.filter?.cutoff ?? 1) * FULL, 0, FULL));
      p('e3mode', 1);
    }
    if (c.name) P.setProgramName(d, c.name);
    if (putEffects(c, d, set, r)) for (let v = 1; v <= P.VOICES; v++) set(d, `v${v}bus`, 1);
    return { data: d, report: tidy(r), choices };
  }
  const guess = (note) => ({ 35: 'KICK-DRUM', 36: 'KICK-DRUM', 37: 'RIM-SNARE', 38: 'SNAREDRUM', 39: 'HIP.CLAPS', 40: 'SNAREDRUM', 42: 'CLOSE-HAT', 44: 'CLOSE-HAT', 46: 'OPEN-HAT', 49: 'CRASH-CYM', 51: 'RIDE-CYMB', 54: 'TAMBORINE', 56: 'HIP.COWBL' }[note] ?? (note < 38 ? 'KICK-DRUM' : 'WOODBLOCK'));

  // ---------------------------------------------------------------- presets and tracks
  function performance(list, count, key, effectAt) {
    const label = P.programOptions(M).label;
    const to = (d) => {
      const { get } = paramIO(list);
      const parts = Array.from({ length: count }, (_, t) => {
        const g = (k) => get(d, `t${t + 1}${k}`), n = g('program');
        return { label: `Track ${t + 1}`, on: n !== P.NONE, channel: g('channel'), name: n === P.NONE || n < 60 ? '' : label(n), program: n === P.NONE ? null : { bank: Math.floor(n / 60), number: n % 60 },
          level: u(g('volume')), pan: g('pan') === 128 ? 0 : (g('pan') - 64) / 64, transpose: g('oct') * 12 + g('semi'), fine: 0, low: g('low'), high: g('high'), rhythm: false };
      });
      return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: exact(key, d) };
    };
    const from = (c, base) => {
      const d = Uint8Array.from(base), r = emptyReport(), { set, get } = paramIO(list, r);
      if (c.extra?.family === FAMILY && c.extra[key]) {
        d.set(fromBase64(c.extra[key]).subarray(0, d.length)); r.mapped.push(`all ${d.length} bytes (same family: ${c.extra.model})`);
        for (let t = 1; t <= count; t++) if (get(d, `t${t}program`) >= M.programs && get(d, `t${t}program`) !== P.NONE) { set(d, `t${t}program`, get(d, `t${t}program`) % 60); r.approximated.push(`Track ${t}: a ROM 2 program → the internal one`); }
        effectAt(d, r);
        return { data: d, report: tidy(r), choices: [] };
      }
      const parts = (c.parts || []).filter((p) => p && p.on !== false);
      if (parts.length > count) r.dropped.push(`${parts.length - count} parts beyond ${count}`);
      for (let t = 0; t < count; t++) {
        const p = parts[t], s = (k, v, what) => { if (v !== undefined && v !== null) set(d, `t${t + 1}${k}`, v, what); };
        if (!p) { s('program', P.NONE); continue; }
        const n = clamp(p.program?.number ?? 0, 0, P.INTERNAL - 1);
        s('program', n); r.approximated.push(`Track ${t + 1} sound ${p.name || ''} → internal ${P.place(n)}: choose one`);
        if (typeof p.channel === 'number') s('channel', p.channel & 15, 'MIDI channels');
        if (typeof p.level === 'number') s('volume', clamp(p.level * FULL, 0, FULL), 'Volumes');
        if (typeof p.pan === 'number') s('pan', clamp(64 + p.pan * 64, 0, 127), 'Pans');
        const move = clamp(p.transpose ?? 0, -59, 59);
        s('oct', Math.trunc(move / 12)); s('semi', move % 12);
        if (typeof p.low === 'number') s('low', clamp(p.low, 21, 108)); if (typeof p.high === 'number') s('high', clamp(p.high, 21, 108), 'Key ranges');
      }
      return { data: d, report: tidy(r), choices: [] };
    };
    return { to, from };
  }
  const preset = performance(presetParams, 3, 'preset', (d, r) => { const e = P.presetEffect(d), was = e.join(); fitEffect(e, 0, r); if (e.join() !== was) P.setPresetEffect(d, e); });
  const tracks = performance(tracksParams, P.TRACKS, 'tracks', (d, r) => fitEffect(d, P.TRACKS_EFFECT, r));
  return { toCommon, fromCommon, presetToCommon: preset.to, presetFromCommon: preset.from, tracksToCommon: tracks.to, tracksFromCommon: tracks.from };
}

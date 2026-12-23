// Ensoniq SQ-1 family sounds and presets <-> the shared model (core/mainlib/common.js).
//
// A standard sound is up to three voices, each with its own wave, two filters, output, three envelopes and LFO: the voices
// become the oscillators, the first voice that is on gives the filter, the envelopes and the LFO. A drum sound is a rhythm
// set (one note per key of each drum). A preset is a performance of up to eight parts.
// The four models share the layout, so `extra` carries the bytes (family "ensoniq-sq"); between the SQ-1 / SQ-R and the
// SQ-2 / KS-32 only the numbers of some modulation sources differ.
//
// Assumptions: times are taken as fractions of 0-99; a depth of 127 is full depth; the units have no resonance.
// The KT-76 has sounds of its own: what differs for the translator is in its parameters module (TRANSLATE).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, effectKind, nearestName, hashBytes, clamp } from './translate-helpers.js';
import * as SQ_PARAMS from './ensoniq-sq-params.js';

const PLAIN = { SAWTOOTH: 'saw', SQUARE: 'square', SINE: 'sine', TRIANGLE: 'triangle', 'NOISE LOOP': 'noise' };
const LFO_WAVE = ['triangle', 'sine', 'sine', 'sine', 'triangle', 'saw', 'square'];
const FULL = 127;
// the first algorithm that does it
const FX_KIND = { reverb: 1, chorus: 4, flanger: 6, phaser: 8, rotary: 10, distortion: 11, overdrive: 11 };
const KIND_OF = ['reverb', 'reverb', 'reverb', 'reverb', 'chorus', 'chorus', 'flanger', 'flanger', 'phaser', 'phaser', 'rotary', 'distortion', 'distortion'];
const SOURCE_AT = [34, 39, 48, 50, 55], AMOUNT_AT = [35, 40, 49, null, 56]; // the voice bytes whose low nibble is a source
const GM = { 35: 'THUMP KICK', 36: 'DYNAMIC KICK', 37: 'SIDE STICK SNARE', 38: 'THUMP SNARE', 39: 'CLAPS', 40: 'ROOM SNARE', 42: 'CLOSED HI-HAT 1', 44: 'PEDAL HI-HAT', 46: 'OPEN HI-HAT', 49: 'CRASH CYMBAL', 51: 'RIDE CYMBAL', 54: 'TAMBOURINE', 56: 'COWBELL', low: 'DRY TOM LOW', high: 'DRY TOM HIGH' };
/** What a unit with other parameters replaces (the KT-76: ensoniq-kt76-params.js). */
const SQ = {
  family: 'ensoniq-sq', plain: PLAIN, fxKind: FX_KIND, kindOf: KIND_OF, withReverb: [5, 6, 7, 9, 10, 11, 12], chorusReverb: 5, phaserReverb: 9,
  everywhere: 121, // the waves from 121 up need the 16 bit piano or the expansion board
  drums: (w) => w < 111, // transwaves and the multi-wave are no drums on the units
  gm: GM, levelOf: (v) => v / FULL, volumeOf: (x) => clamp(x * FULL, 0, FULL), panFull: FULL, keys: [21, 108],
  emptyZone(d, z) { d[z * SQ_PARAMS.ZONE + 5] = d[z * SQ_PARAMS.ZONE + 6] = 21; d[z * SQ_PARAMS.ZONE + 8] = 100; SQ_PARAMS.setZoneWave(d, z, 61); },
};
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function sqTranslator(M, params, presetParams) {
  const P = M.P ?? SQ_PARAMS, T = P.TRANSLATE ?? SQ, FAMILY = T.family;
  const names = P.SOURCES[M.sources], other = M.sources === 'sq1' ? P.SOURCES.sq2 : P.SOURCES.sq1;
  const kindOfSources = M.sources === 'sq1' ? 'sq1' : 'sq2';
  const src = (n) => names.indexOf(n);
  const u = (v, max = FULL) => Math.max(0, Math.min(1, v / max));
  const waves = params.find((p) => p.key === 'v1wave').options;
  const feats = optionFeatures('osc-wave', waves, M.id).map((f) => ({ ...f, id: T.plain[f.label] ?? f.id }));
  const waveId = (w) => T.plain[P.waveName(w)] || `rom:${P.waveName(w)}`;
  const exact = (key, d) => ({ family: FAMILY, model: M.id, sources: kindOfSources, [key]: toBase64(d), match: hashBytes(d) });

  /** The nearest wave to a name or a shared wave id: its own name, else similar words, else a saw. */
  function wave(id, what, r, choices, key) {
    const own = String(id).startsWith('rom:') ? feats.find((f) => norm(f.label) === norm(id.slice(4))) : null;
    if (own) { r.mapped.push(what); return own.value; }
    // only waves every unit has
    const near = String(id).startsWith('rom:') ? nearestName(id.slice(4), feats.filter((f) => f.value < T.everywhere).map((f) => f.label)) : -1;
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', key ? { param: key } : { apply: () => {} });
  }

  // ---------------------------------------------------------------- the same family
  /** The sources renumbered between the two lists; <OFF> (SQ-1, SQ-R only) becomes a source with no amount. */
  function convert(d, r) {
    if (P.isDrum(d)) return;
    for (let v = 0; v < 3; v++) SOURCE_AT.forEach((at, i) => {
      const o = v * P.VOICE + at, name = other[d[o] & 15];
      let to = names.indexOf(name);
      if (to < 0 && name === '<OFF>') { to = src('LFO'); if (AMOUNT_AT[i] !== null) d[v * P.VOICE + AMOUNT_AT[i]] = 0; else to = src('MAX ON'); }
      if (to < 0 && name === 'WHL+PR') { to = src('WHEEL'); r.approximated.push(`Voice ${v + 1}: WHL+PR → WHEEL`); }
      if (to >= 0) d[o] = (d[o] & 0xf0) | to;
    });
  }
  function keep(c, d, r) {
    d.set(fromBase64(c.extra.program).subarray(0, d.length));
    r.mapped.push(`all ${d.length} program bytes (same family: ${c.extra.model})`);
    if ((c.extra.sources ?? 'sq1') !== kindOfSources) convert(d, r);
  }

  // ---------------------------------------------------------------- effects, both ways
  function effectsOf(d, key) {
    const { get } = paramIO(params), a = d[203] & 31, kind = T.kindOf[a] ?? 'reverb', name = P.EFFECTS[M.effects][a] ?? key;
    const wet = Math.max(get(d, 'fx0'), get(d, 'fx1')) / FULL;
    return kind === 'reverb' ? { reverb: { type: name, level: wet } } : { modulation: { type: name, level: wet }, ...(T.withReverb.includes(a) ? { reverb: { type: 'REVERB', level: wet } } : {}) };
  }
  function putEffects(c, d, set, r) {
    const list = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 1) > 0 && e.on !== false);
    if (!list.length) return false;
    const kinds = list.map(([k, e]) => [k === 'reverb' ? 'reverb' : effectKind(e.type) || k, e]);
    const lead = kinds.find(([k]) => k !== 'reverb' && T.fxKind[k]) || kinds.find(([k]) => k === 'reverb');
    for (const [k, e] of kinds) if (k !== lead?.[0] && !(k === 'reverb' && lead)) r.dropped.push(`Effect ${e.type || k}`);
    if (!lead) return false;
    const both = lead[0] !== 'reverb' && kinds.some(([k]) => k === 'reverb');
    const a = both && lead[0] === 'chorus' ? T.chorusReverb : both && lead[0] === 'phaser' ? T.phaserReverb : T.fxKind[lead[0]];
    set(d, 'fx', a); set(d, 'fx0', clamp((lead[1].level ?? 0.4) * FULL, 0, FULL));
    r.approximated.push(`Effect ${lead[1].type || lead[0]} → ${P.EFFECTS[M.effects][a]}`);
    return true;
  }

  // ---------------------------------------------------------------- standard sounds
  function toCommon(d) {
    if (P.isDrum(d)) return drumToCommon(d);
    const { get } = paramIO(params), g = (v, k) => get(d, `v${v + 1}${k}`);
    const on = [0, 1, 2].filter((v) => g(v, 'on')), f = on[0] ?? 0;
    const env = (v, e) => {
      const l = (n) => (n === 1 && P.ENVELOPES ? 0 : g(v, `e${e}l${n}`)), t = (n) => g(v, `e${e}t${n}`), peak = Math.max(1, l(2));
      return { attack: l(1) >= l(2) ? 0 : u(t(1), 99), decay: u(l(3) === l(4) ? t(2) : Math.min(99, t(2) + t(3)), 99), sustain: u(l(4), Math.max(peak, l(4))), release: u(t(4), 99) };
    };
    const depth = (srcKey, amtKey, name) => (g(f, srcKey) === src(name) ? g(f, amtKey) / FULL : 0);
    const veloc = (srcKey, amtKey) => depth(srcKey, amtKey, 'VELOC');
    const lp = [12, 18, 24, 24][g(f, 'filter')];
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: g(f, 'glide') >= 2 ? 'mono' : 'poly', portamento: { on: g(f, 'glide') > 0 && get(d, 'glidetime') > 0, time: u(get(d, 'glidetime'), 99) } },
      osc: [0, 1, 2].map((v) => ({ on: !!g(v, 'on') && T.levelOf(g(v, 'vol')) > 0, wave: waveId(g(v, 'wave')), coarse: g(v, 'oct') * 12 + g(v, 'semi'), fine: Math.round((g(v, 'fine') / FULL) * 100), level: T.levelOf(g(v, 'vol')) })),
      pitch: { lfo1: g(f, 'pitchlfo') / FULL, envDepth: g(f, 'pitchenv') / FULL, env: { attack: env(f, 1).attack, decay: env(f, 1).decay }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: lp, cutoff: u(g(f, 'fc1')), keyTrack: g(f, 'fc1key') / FULL, envDepth: g(f, 'fc1env') / FULL, lfo1: depth('fc1src', 'fc1amt', 'LFO'), env: env(f, 2) },
      amp: { level: Math.max(...[0, 1, 2].map((v) => (g(v, 'on') ? T.levelOf(g(v, 'vol')) : 0))), lfo1: depth('volsrc', 'volamt', 'LFO'), pan: on.every((v) => g(v, 'pan') === 0) ? 'off' : 'manual', env: env(f, 3) },
      lfo: [{ wave: LFO_WAVE[g(f, 'lfowave')] ?? 'triangle', rate: u(g(f, 'lfospeed'), 99), fade: u(g(f, 'lfodelay'), 15) }],
      effects: effectsOf(d, 'effect'),
      velocity: { on: true, depths: Object.fromEntries([['cutoff', veloc('fc1src', 'fc1amt')], ['level', veloc('volsrc', 'volamt') || g(f, 'e3lev') / 15]].filter(([, x]) => x)) },
      extra: exact('program', d),
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (c.extra?.family === FAMILY && c.extra.program) { keep(c, d, r); return { data: d, report: tidy(r), choices }; }
    if (c.kind === 'rhythm') return drumFromCommon(c, d, r, choices);
    const { set } = paramIO(params, r);
    if (P.isDrum(d)) d[203] |= 0x20; // a standard sound
    const list = (c.osc || []).filter((o) => o && o.on !== false).slice(0, 3);
    if ((c.osc || []).filter((o) => o && o.on !== false).length > 3) r.dropped.push('Oscillators beyond three');
    if (!list.length) list.push({ wave: 'saw' });
    const s = (x, max = FULL) => clamp((x ?? 0) * max, -max, max);
    const bal = c.mix?.balance ?? 0, ph = c.pitch || {}, f = c.filter || {}, a = c.amp || {}, lfo = c.lfo?.[0], v = c.voice || {};
    for (let n = 2; n >= 0; n--) set(d, `v${n + 1}on`, n < list.length ? 1 : 0);
    list.forEach((o, n) => {
      const p = (k, x, what) => set(d, `v${n + 1}${k}`, x, what);
      const env = (e, x, sustainless) => {
        if (!x) return;
        if (!P.ENVELOPES) p(`e${e}l1`, 0);
        p(`e${e}l2`, FULL); const sus = sustainless ? 0 : s(x.sustain ?? 0);
        p(`e${e}l3`, sus); p(`e${e}l4`, sus);
        p(`e${e}t1`, s(x.attack, 99)); p(`e${e}t2`, s(x.decay, 99)); p(`e${e}t3`, 0); p(`e${e}t4`, s(x.release ?? x.decay, 99));
      };
      p('wave', wave(o.wave || 'saw', `Voice ${n + 1} wave`, r, choices, `v${n + 1}wave`));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → two octaves`); }
      const pitch = clamp(coarse, -59, 59);
      if (pitch !== coarse) r.approximated.push(`Oscillator ${n + 1} pitch beyond the range: clipped`);
      p('oct', Math.trunc(pitch / 12), 'Pitch'); p('semi', pitch % 12); p('fine', clamp(((o.fine ?? 0) / 100) * FULL, -FULL, FULL));
      p('vol', T.volumeOf((o.level ?? (n === 0 ? Math.min(1, 1 - bal) : n === 1 ? Math.min(1, 1 + bal) : 1)) * (a.level ?? 1)), 'Levels');
      for (const [sk, ak] of [['pitchsrc', 'pitchamt'], ['fc1src', 'fc1amt'], ['volsrc', 'volamt']]) { p(sk, src('LFO')); p(ak, 0); }
      p('pitchlfo', s(ph.lfo1), ph.lfo1 ? 'Pitch LFO' : undefined);
      p('pitchenv', s(ph.envDepth), ph.envDepth ? 'Pitch envelope (ENV1)' : undefined);
      if (ph.envDepth) env(1, { ...ph.env, sustain: 0 }, true);
      if (f.cutoff !== undefined) p('fc1', s(f.cutoff), 'Filter cutoff');
      if (c.filter) {
        p('filter', (f.slope ?? 24) >= 24 ? 2 : f.slope >= 18 ? 1 : 0);
        p('fc2', (f.slope ?? 24) >= 24 ? p2(f.cutoff) : 0); p('fc2mod', (f.slope ?? 24) >= 24 ? 1 : 0);
        p('fc1env', s(f.envDepth), 'Filter envelope (ENV2)'); p('fc1key', s(f.keyTrack), 'Filter keyboard tracking');
        p('fc2env', (f.slope ?? 24) >= 24 ? s(f.envDepth) : 0); p('fc2key', (f.slope ?? 24) >= 24 ? s(f.keyTrack) : 0);
        if (f.lfo1) p('fc1amt', s(f.lfo1), 'Filter LFO'); else if (c.velocity?.depths?.cutoff) { p('fc1src', src('VELOC')); p('fc1amt', s(c.velocity.depths.cutoff), 'Velocity to the filter'); }
      }
      env(2, f.env); env(3, a.env);
      if (a.lfo1) p('volamt', s(a.lfo1), 'Amp LFO');
      if (lfo) {
        if (lfo.wave) p('lfowave', n ? lfoWave(lfo.wave) : placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', lfo.wave, params.find((x) => x.key === 'v1lfowave').options.map(([value, label]) => ({ value, label, id: [0, 1, 5, 6].includes(value) ? LFO_WAVE[value] : null })), 'triangle', { param: 'v1lfowave' }));
        if (lfo.rate !== undefined) p('lfospeed', s(lfo.rate, 99), 'LFO speed');
        p('lfodelay', s(lfo.fade, 15)); p('lfolevel', FULL);
      }
      if (v.mode) p('glide', v.mode === 'poly' ? (v.portamento?.on ? 1 : 0) : v.mode === 'legato' ? 3 : 2);
    });
    if (v.mode) { r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → MINI-MODE'); }
    if (v.portamento) set(d, 'glidetime', v.portamento.on === false ? 0 : s(v.portamento.time, 99), 'Glide time');
    if (v.bendUp !== undefined || v.bendDown !== undefined) r.dropped.push('Bend range (a system setting)');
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
  const p2 = (x) => clamp((x ?? 1) * FULL, 0, FULL);
  const lfoWave = (w) => ({ triangle: 0, sine: 1, saw: 5, square: 6 }[w] ?? 0);

  // ---------------------------------------------------------------- drum sounds
  function drumToCommon(d) {
    const { get } = paramIO(params), notes = [];
    const taken = new Set();
    for (let z = 0; z < P.ZONES; z++) {
      if (!P.zoneUsed(d, z)) continue;
      const g = (k) => get(d, `z${z + 1}${k}`), name = (P.zoneWaveName ?? P.waveName)(g('wave'));
      for (let n = Math.max(T.keys[0], g('low')); n <= g('high'); n++) {
        if (taken.has(n)) continue; // zones that overlap: one drum a note here
        taken.add(n);
        notes.push({ note: n, wave: `rom:${name}`, name, coarse: g('oct') * 12 + g('semi'), ...(g('track') ? { keyTrack: 1 } : {}), level: T.levelOf(g('vol')), pan: g('pan') / 7, decay: u(g('release'), 99), filter: { cutoff: u(g('fc'), 15) } });
      }
    }
    notes.sort((a, b) => a.note - b.note);
    return { model: COMMON_MODEL, kind: 'rhythm', name: P.programName(d), notes, effects: effectsOf(d, 'effect'), extra: exact('program', d) };
  }
  function drumFromCommon(c, d, r, choices) {
    const { set } = paramIO(params, r);
    if (!P.isDrum(d)) { d.fill(0, 0, 176); d[203] &= 31; }
    for (let z = 0; z < P.ZONES; z++) { d.fill(0, z * P.ZONE, (z + 1) * P.ZONE); T.emptyZone(d, z); }
    const drumFeats = zoneWaves(), drums = drumFeats.filter((f) => T.drums(f.value));
    // one zone for neighbouring keys with the same drum
    const zones = [];
    for (const x of (c.notes || []).filter((n) => n && typeof n.note === 'number' && n.note >= T.keys[0] && n.note <= T.keys[1]).sort((p, q) => p.note - q.note)) {
      const name = String(x.wave || x.name || x.sound || x.label || '').replace(/^rom:/, ''), last = zones.at(-1);
      if (last && last.name === name && last.high === x.note - 1 && last.x.coarse === x.coarse) last.high = x.note;
      else zones.push({ name, low: x.note, high: x.note, x });
    }
    if (zones.length > P.ZONES) r.dropped.push(`${zones.length - P.ZONES} drums beyond ${P.ZONES}`);
    zones.slice(0, P.ZONES).forEach((q, z) => {
      const p = (k, v) => set(d, `z${z + 1}${k}`, v);
      const pick = drumFeats.find((f) => norm(f.label) === norm(q.name)) || drums[nearestName(q.name, drums.map((f) => f.label))] || guess(drumFeats, q.low);
      p('wave', pick.value);
      if (norm(pick.label) === norm(q.name)) r.mapped.push(`Drum ${q.name}`);
      else { r.approximated.push(`Drum ${q.name || q.low} → ${pick.label}`); choices.push({ what: `Drum ${z + 1}`, wanted: q.name || `note ${q.low}`, kind: 'osc-wave', id: `rom:${q.name}`, options: drumFeats.map((f) => [f.value, f.label]), suggested: pick.value, param: `z${z + 1}wave` }); }
      p('low', q.low); p('high', q.high);
      const coarse = clamp(q.x.coarse ?? 0, -59, 59);
      p('oct', Math.trunc(coarse / 12)); p('semi', coarse % 12);
      if (q.x.level !== undefined) p('vol', T.volumeOf(q.x.level));
      if (typeof q.x.pan === 'number') p('pan', clamp(q.x.pan * 7, -7, 7));
      p('fc', clamp((q.x.filter?.cutoff ?? 1) * 15, 0, 15));
      p('gate', 50); p('release', q.x.decay !== undefined ? clamp(q.x.decay * 99, 0, 99) : 40);
      p('mode', 1); p('track', q.x.keyTrack ? 1 : 0);
    });
    if (c.name) P.setProgramName(d, c.name);
    if (putEffects(c, d, set, r)) for (let z = 0; z < P.ZONES; z++) set(d, `z${z + 1}bus`, 1);
    return { data: d, report: tidy(r), choices };
  }
  /** A drum with no name known here: by its General MIDI key. */
  const guess = (list, note) => list.find((f) => f.label === T.gm[note]) || list.find((f) => f.label === (note < 48 ? T.gm.low : T.gm.high));
  /** A drum's waves: the voices' own, or a list apart (the KT-76). */
  const zoneWaves = () => (P.zoneWaveName ? params.find((p) => p.key === 'z1wave').options.map(([value, label]) => ({ value, label })) : feats);

  // ---------------------------------------------------------------- presets
  function presetToCommon(d) {
    const { get } = paramIO(presetParams), rom = P.romNames(M);
    const parts = Array.from({ length: P.TRACKS }, (_, t) => {
      const g = (k) => get(d, `t${t + 1}${k}`), s = P.trackSound(d, t);
      return { label: `Track ${t + 1}`, on: !!s && !!g('on'), channel: g('channel'), name: s?.bank === 1 ? rom[s.number] ?? '' : '', program: s ? { bank: s.bank, number: s.number } : null,
        level: u(g('volume')), pan: g('pan') === -128 ? 0 : g('pan') / T.panFull, transpose: g('oct') * 12 + g('semi'), fine: 0, low: g('low'), high: g('high'), rhythm: false };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: exact('preset', d) };
  }
  function presetFromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.preset) { d.set(fromBase64(c.extra.preset).subarray(0, d.length)); r.mapped.push(`all ${d.length} preset bytes (same family: ${c.extra.model})`); return { data: d, report: tidy(r), choices: [] }; }
    const { set } = paramIO(presetParams, r), rom = P.romNames(M).map(norm);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > P.TRACKS) r.dropped.push(`${parts.length - P.TRACKS} parts beyond ${P.TRACKS}`);
    for (let t = 0; t < P.TRACKS; t++) {
      const p = parts[t], s = (k, v, what) => { if (v !== undefined && v !== null) set(d, `t${t + 1}${k}`, v, what); };
      if (!p) { s('bank', 4); s('on', 0); continue; }
      const own = p.name ? rom.indexOf(norm(p.name)) : -1;
      s('bank', own >= 0 ? 1 : 0); s('sound', own >= 0 ? own : clamp(p.program?.number ?? 0, 0, P.INTERNAL - 1)); s('on', 1);
      if (own < 0) r.approximated.push(`Track ${t + 1} sound ${p.name || ''} → internal ${String(clamp(p.program?.number ?? 0, 0, 79)).padStart(2, '0')}: choose one`);
      if (typeof p.channel === 'number') s('channel', p.channel & 15, 'MIDI channels');
      if (typeof p.level === 'number') s('volume', clamp(p.level * FULL, 0, FULL), 'Volumes');
      if (typeof p.pan === 'number') s('pan', clamp(p.pan * T.panFull, -T.panFull, T.panFull), 'Pans');
      const move = clamp(p.transpose ?? 0, -59, 59);
      s('oct', Math.trunc(move / 12)); s('semi', move % 12);
      if (typeof p.low === 'number') s('low', clamp(p.low, ...T.keys)); if (typeof p.high === 'number') s('high', clamp(p.high, ...T.keys), 'Key ranges');
    }
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon, presetToCommon, presetFromCommon };
}

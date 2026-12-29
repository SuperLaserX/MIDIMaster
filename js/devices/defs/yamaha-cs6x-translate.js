// Yamaha CS6x, CS6R and S80 <-> the shared sound model (core/mainlib/common.js): voices (four elements over sampled waves), drum voices and
// performances. The whole object goes along for another unit of the three.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, nearestName, optionFeatures, placeFeatureReported, effectKind } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';
import { startEffect } from './yamaha-motif-params.js';

const FAMILY = 'yamaha-cs6x', ELEMENTS = 4, KEYS = 73, PARTS = 16;
/** The filter types in the model's terms: [kind, slope]. */
const FILTERS = [['lpf', 12], ['lpf', 24], ['lpf', 24], ['lpf', 18], ['lpf', 18], ['lpf', 6], ['hpf', 24], ['hpf', 12], ['bpf', 6], ['bpf', 12], ['bpf', 12], ['notch', 6], ['off', 0]];
const LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Square']];
/** The unit's categories in the Head Library's, in the unit's order. */
const CATEGORY = [null, 'ac-piano', 'mallet', 'organ', 'ac-guitar', 'bass', 'strings', 'strings', 'ac-brass', 'sax', 'flute', 'hard-lead', 'soft-pad', 'synth-fx', 'ethnic', 'percussion', 'sound-fx', 'drums', 'other-synth', 'vox', 'combination', 'other-synth', 'other-synth'];
const MAIN = [[/bass/, 5], [/lead/, 11], [/pad/, 12], [/vox/, 19], [/string|orchestra/, 6], [/brass/, 8], [/sax|wind/, 9], [/flute/, 10], [/ethnic/, 14], [/organ|accordion/, 3], [/guitar|plucked|fretted/, 4], [/piano|key/, 1], [/bell|mallet/, 2], [/drum|groove|beat/, 17], [/percussion/, 15], [/sound-fx/, 16], [/hit|synth-fx|pulsating/, 13], [/combination/, 20], [/synth/, 18]];
const both = (x) => Math.max(-1, Math.min(1, x || 0));

export function cs6xTranslators({ F, id, waves, effects }) {
  const names = waves.map(([, t]) => t.replace(/^\d+ \w+: /, '')), find = (n) => Math.max(1, names.indexOf(n));
  const PLAIN = [[find('Saw2'), 'Saw'], [find('P50-1'), 'Square'], [find('P25-1'), 'Pulse'], [find('Tri'), 'Triangle'], [find('Sin'), 'Sine'], [find('Noise'), 'Noise']], features = optionFeatures('osc-wave', PLAIN, id), plainId = new Map(features.map((f) => [f.value, f.id]));
  const at = (key, base, off, i = 0) => F.blockAt(key, base, i).at + off, waveOut = (v) => plainId.get(v) ?? (v && names[v] ? `rom:${names[v]}` : 'rom:off');
  const category = (d) => CATEGORY[d[0xc]] ?? categoryFromName(F.nameOf('voice')(d))?.id ?? null;
  const extra = (key, d) => ({ family: FAMILY, model: id, blocks: Object.fromEntries(F.KIND[key].blocks.map((b) => [`${b.base}.${b.i}`, toBase64(d.subarray(b.at, b.at + b.len))])), match: hashBytes(d.subarray(12)) });
  /** The whole object of one of the three units. */
  function same(key, c, r, what) {
    const x = c?.extra?.family === FAMILY ? c.extra : null;
    if (!x?.blocks) return null;
    const d = F.init(key); let n = 0, lost = 0;
    for (const b of F.KIND[key].blocks) { const y = x.blocks[`${b.base}.${b.i}`] && fromBase64(x.blocks[`${b.base}.${b.i}`]); if (y?.length === b.len) { d.set(y, b.at); n++; } }
    if (n < Math.min(5, F.KIND[key].blocks.length)) return null;
    const [base, off] = { voice: ['410000', 0], drum: ['470000', 6] }[key] ?? [];
    if (base) for (const b of F.KIND[key].blocks.filter((q) => q.base === base)) if (readValue(d, b.at + off, 1) >= waves.length) { writeValue(d, b.at + off, 1, 1); lost++; } // the S80 has more waves
    if (lost) r.approximated.push(`${lost} wave(s) this unit does not have: a piano wave instead`);
    if (c.name && F.nameOf(key)(d) !== c.name) F.setName(key)(d, c.name);
    r.mapped.push(`the whole ${what}`);
    return { data: d, report: tidy(r) };
  }
  const start = (key, c, base) => { const d = F.init(key), n = c?.name ?? (base?.length === d.length ? F.nameOf(key)(base) : ''); if (n) F.setName(key)(d, n); return d; };
  /** The wave with the nearest name; a plain synth wave is the unit's own one. */
  function waveIn(r, choices, what, name, apply) {
    const w = String(name ?? '');
    if (!apply || /^(rom|sample):/.test(w)) { const n = nearestName(w.replace(/^\w+:/, ''), names.slice(1)) + 1; if (n > 0 && apply) r.approximated.push(`${what}: ${w.replace(/^\w+:/, '')} → ${names[n]}`); return n || null; }
    return placeFeatureReported(r, choices, what, 'osc-wave', w || 'saw', features, 'saw', { apply });
  }

  // ---------------------------------------------------------------- voices
  const voice = {
    toCommon(d) {
      const V = (base, off, e = 0) => d[at('voice', base, off, e)], W = (base, off, e = 0) => readValue(d, at('voice', base, off, e), 1), on = Array.from({ length: ELEMENTS }, (_, e) => e).filter((e) => V('400000', 1) >> e & 1), e = on[0] ?? 0;
      const [type, slope] = FILTERS[V('430000', 0, e)] ?? FILTERS[1], fx = {}, r = at('voice', '400100', 0), c = at('voice', '400200', 0), typeName = (slot, o) => effects[slot].types.get(readValue(d, o, 6))?.name;
      if (V('400000', 11) && readValue(d, r, 6)) fx.reverb = { type: typeName('rev', r) ?? 'Hall 1', level: unit(V('400000', 11)) };
      if (V('400000', 12) && readValue(d, c, 6)) fx.modulation = { type: typeName('cho', c) ?? 'Chorus 1', level: unit(V('400000', 12)) };
      return {
        model: COMMON_MODEL, kind: 'patch', name: F.nameOf('voice')(d),
        voice: { mode: V('400000', 3) ? 'poly' : 'mono', portamento: { on: !!V('400000', 8), time: unit(V('400000', 9)) }, bendUp: V('400000', 5) - 64, bendDown: 64 - V('400000', 6) },
        osc: on.map((n) => ({ wave: waveOut(W('410000', 0, n)), coarse: V('420000', 0, n) - 64, fine: V('420000', 1, n) - 64, level: unit(V('410020', 0, n)), pan: (V('410000', 2, n) - 64) / 63, low: V('410000', 6, n), high: V('410000', 7, n), velLow: V('410000', 8, n), velHigh: V('410000', 9, n) })),
        filter: { ...(type === 'off' ? { type: 'lpf', slope: 24, cutoff: 1 } : { type, slope, cutoff: unit(W('430000', 1, e), 255) }), resonance: unit(V('430000', 4, e), 31), keyTrack: both((V('430000', 32, e) - 64) / 32), envDepth: both((V('430000', 28, e) - 64) / 63), lfo1: unit(V('440040', 5, e)), env: { attack: unit(V('430000', 14, e)), decay: unit(V('430000', 15, e)), sustain: unit(Math.max(0, W('430000', 24, e) - 128)), release: unit(V('430000', 17, e)) } },
        pitch: { lfo1: unit(V('440040', 4, e)) },
        amp: { level: unit(V('400000', 0)), lfo1: unit(V('440040', 3, e)), env: { attack: unit(V('410020', 3, e)), decay: unit(V('410020', 4, e)), sustain: unit(V('410020', 10, e)), release: unit(V('410020', 6, e)) } },
        lfo: [{ wave: ['saw', 'triangle', 'square'][V('440040', 0, e)] ?? 'triangle', rate: unit(V('440040', 2, e), 63) }], effects: fx, extra: extra('voice', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('voice', c, r, 'voice');
      if (mine) return mine;
      const d = start('voice', c, base), choices = [], v = c?.voice || {}, octave = 12 * (v.octave || 0), f = c?.filter || {}, a = c?.amp || {}, lfo = c?.lfo?.[0], bal = both(c?.mix?.balance);
      const set = (b, off, x, what, e = 0) => { if (x === undefined || !Number.isFinite(x)) return; d[at('voice', b, off, e)] = clamp(x, 0, 127); if (what) r.mapped.push(what); };
      d[0xc] = MAIN.find(([re]) => re.test(categoryFromName(F.nameOf('voice')(d))?.id ?? ''))?.[1] ?? 0;
      if (v.mode) set('400000', 3, v.mode === 'poly' || v.mode === 'unison' ? 1 : 0, 'Mono / poly');
      if (v.mode === 'unison') r.dropped.push('Unison');
      if (v.portamento) { set('400000', 8, v.portamento.on ? 1 : 0, 'Portamento'); set('400000', 9, fromUnit(v.portamento.time)); }
      if (v.bendUp !== undefined) set('400000', 5, clamp(64 + Math.abs(v.bendUp), 16, 88), 'Pitch bend');
      if (v.bendDown !== undefined) set('400000', 6, clamp(64 - Math.abs(v.bendDown), 16, 88));
      const list = (c?.osc || []).filter((x) => x && x.on !== false), count = Math.max(1, Math.min(ELEMENTS, list.length)), kind = FILTERS.findIndex(([t, s], i) => t === (f.type || 'lpf') && s === (f.slope ?? 24) && i !== 5), pick = kind >= 0 ? kind : FILTERS.findIndex(([t]) => t === (f.type || 'lpf'));
      if (list.length > ELEMENTS) r.dropped.push(`${list.length - ELEMENTS} oscillator(s) beyond ${ELEMENTS}`);
      if (f.type && kind < 0) r.approximated.push(`Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}: the nearest type`);
      set('400000', 1, 2 ** count - 1);
      for (let e = 0; e < count; e++) {
        const x = list[e] ?? {}, s = (b, off, value, what) => set(b, off, value, what, e), pair = (b, off, value) => writeValue(d, at('voice', b, off, e), 1, clamp(value, 0, 255));
        const apply = (y, val) => { if (val !== null) writeValue(y, at('voice', '410000', 0, e), 1, val); }, w = x.wave === undefined ? PLAIN[0][0] : waveIn(r, choices, `Element ${e + 1} wave`, x.wave, apply);
        if (w === null) { apply(d, PLAIN[0][0]); r.dropped.push(`Element ${e + 1}: no wave like ${String(x.wave).replace(/^\w+:/, '')}`); } else apply(d, w);
        s('420000', 0, clamp(64 + (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave, 16, 112), 'Pitch'); s('420000', 1, 64 + clamp(x.fine || 0, -64, 63));
        s('410020', 0, x.level !== undefined ? fromUnit(x.level) : 127 * (list.length === 2 ? (e ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 1), 'Level');
        if (typeof x.pan === 'number') s('410000', 2, clamp(64 + 63 * x.pan, 1, 127), 'Pan');
        if (typeof x.low === 'number') s('410000', 6, x.low, 'Note limits'); if (typeof x.high === 'number') s('410000', 7, x.high);
        if (typeof x.velLow === 'number') s('410000', 8, Math.max(1, x.velLow), 'Velocity limits'); if (typeof x.velHigh === 'number') s('410000', 9, Math.max(1, x.velHigh));
        s('430000', 0, pick < 0 ? 1 : pick, 'Filter type');
        if (f.cutoff !== undefined) { pair('430000', 1, 255 * f.cutoff); r.mapped.push('Cutoff'); }
        if (f.resonance !== undefined) s('430000', 4, fromUnit(f.resonance, 31), 'Resonance');
        if (f.keyTrack !== undefined) s('430000', 32, 64 + 32 * both(f.keyTrack), 'Filter key follow');
        s('430000', 28, 64 + 63 * both(f.envDepth), f.envDepth === undefined ? null : 'Filter EG depth');
        if (f.env) { s('430000', 14, fromUnit(f.env.attack), 'Filter EG'); s('430000', 15, fromUnit(f.env.decay)); s('430000', 17, fromUnit(f.env.release)); pair('430000', 18, 128); pair('430000', 20, 255); [22, 24].forEach((o) => pair('430000', o, 128 + 127 * (f.env.sustain ?? 1))); }
        if (a.env) { s('410020', 3, fromUnit(a.env.attack), 'Amplitude EG'); s('410020', 4, fromUnit(a.env.decay)); s('410020', 6, fromUnit(a.env.release)); s('410020', 9, fromUnit(a.env.sustain ?? 1)); s('410020', 10, fromUnit(a.env.sustain ?? 1)); }
        if (lfo?.wave) s('440040', 0, placeFeatureReported(r, e ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', LFOS, id), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < ELEMENTS; k++) y[at('voice', '440040', 0, k)] = val; } }));
        if (lfo?.rate !== undefined) s('440040', 2, 63 * unit(lfo.rate, 1), 'LFO speed');
        if (c?.pitch?.lfo1) s('440040', 4, 127 * Math.abs(both(c.pitch.lfo1)), 'Pitch by the LFO'); if (f.lfo1) s('440040', 5, 127 * Math.abs(both(f.lfo1)), 'Filter by the LFO'); if (a.lfo1) s('440040', 3, 127 * Math.abs(both(a.lfo1)), 'Level by the LFO');
      }
      if (a.level !== undefined) set('400000', 0, fromUnit(a.level), 'Volume');
      if (c?.mix?.ring || c?.mix?.crossMod || list.some((x) => x.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
      if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope');
      if (c?.lfo?.length > 1) r.dropped.push('LFO 2');
      set('400000', 11, 0); set('400000', 12, 0);
      for (const [k, x] of Object.entries(c?.effects || {})) {
        if (!x || !((x.level ?? 0) > 0)) continue;
        const want = effectKind(x.type || k), slot = want === 'reverb' ? 'rev' : 'cho', o = at('voice', slot === 'rev' ? '400100' : '400200', 0), send = slot === 'rev' ? 11 : 12, options = effects[slot].options.filter(([value]) => value);
        const hit = options.find(([value]) => effects[slot].types.get(value).name === x.type) ?? options.find(([value]) => effectKind(effects[slot].types.get(value).name) === want);
        if (!hit || d[at('voice', '400000', send)]) { r.dropped.push(`Effect ${x.type || k}`); continue; }
        writeValue(d, o, 6, hit[0]); startEffect(effects, slot, d, o); set('400000', send, fromUnit(x.level)); r.approximated.push(`Effect ${x.type || k}: start values of the type`);
      }
      return { data: d, report: tidy(r), choices };
    },
  };

  // ---------------------------------------------------------------- drum voices: a key for each note from C0
  const drum = {
    toCommon(d) {
      const notes = [], v = (base, off, k) => d[at('drum', base, off, k)];
      for (let k = 0; k < KEYS; k++) if (v('470000', 0, k)) notes.push({ note: 24 + k, wave: v('470000', 1, k) === 1 ? 'rom:voice' : waveOut(readValue(d, at('drum', '470000', 6, k), 1)), coarse: v('480000', 0, k) - 64, fine: v('480000', 1, k) - 64, level: unit(v('470020', 0, k)), pan: (v('470000', 11, k) - 64) / 63, muteGroup: v('470000', 5, k), filter: { type: 'lpf', cutoff: unit(readValue(d, at('drum', '490000', 1, k), 1), 255) } });
      return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('drum')(d), notes, amp: { level: unit(d[at('drum', '460000', 0)]) }, extra: extra('drum', d) };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('drum', c, r, 'drum voice');
      if (mine) return mine;
      const d = start('drum', c, base), notes = (c?.notes || []).filter((x) => typeof x?.note === 'number'), use = notes.filter((x) => x.note >= 24 && x.note < 24 + KEYS);
      let named = 0;
      d[0xc] = 17;
      if (c?.amp?.level !== undefined) { d[at('drum', '460000', 0)] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (use.length < notes.length) r.dropped.push(`${notes.length - use.length} note(s) outside C0-C6`);
      for (const x of use) {
        const k = x.note - 24, put = (b, off, v) => { d[at('drum', b, off, k)] = clamp(v, 0, 127); }, w = x.wave ? waveIn(null, null, '', x.wave) : null;
        put('470000', 0, 1); put('470000', 1, 0);
        if (w) { writeValue(d, at('drum', '470000', 6, k), 1, w); named++; }
        if (typeof x.coarse === 'number') put('480000', 0, clamp(64 + x.coarse, 16, 112)); if (typeof x.fine === 'number') put('480000', 1, 64 + clamp(x.fine, -64, 63));
        if (x.level !== undefined) put('470020', 0, fromUnit(x.level)); if (typeof x.pan === 'number') put('470000', 11, clamp(64 + 63 * x.pan, 1, 127));
        if (typeof x.muteGroup === 'number') put('470000', 5, x.muteGroup);
        if (x.filter?.cutoff !== undefined) writeValue(d, at('drum', '490000', 1, k), 1, clamp(255 * x.filter.cutoff, 0, 255));
      }
      if (use.length) { r.mapped.push(`${use.length} key(s): pitch, level, pan, alternate group, cutoff`); if (named) r.approximated.push(`${named} key(s): the wave with the nearest name`); if (named < use.length) r.dropped.push(`${use.length - named} key(s) without a wave`); }
      return { data: d, report: tidy(r) };
    },
  };

  // ---------------------------------------------------------------- performances: 16 parts with their voices
  const performance = {
    toCommon(d) {
      const g = (p, off) => d[at('performance', '310000', off, p)];
      return {
        model: COMMON_MODEL, kind: 'performance', name: F.nameOf('performance')(d), keyMode: 'multi',
        parts: Array.from({ length: PARTS }, (_, p) => ({ on: g(p, 3) !== 127, channel: Math.min(15, g(p, 3)), program: { msb: g(p, 0), lsb: g(p, 1), number: g(p, 2) }, level: unit(g(p, 13)), pan: (g(p, 14) - 64) / 63, transpose: g(p, 21) - 64, low: g(p, 7), high: g(p, 8), velLow: g(p, 5), velHigh: g(p, 6), reverb: unit(g(p, 18)), chorus: unit(g(p, 19)) })),
        amp: { level: unit(d[0x38]) }, extra: extra('performance', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('performance', c, r, 'performance');
      if (mine) return mine;
      const d = start('performance', c, base), parts = (c?.parts || []).filter(Boolean), layered = c?.keyMode && c.keyMode !== 'multi';
      if (c?.amp?.level !== undefined) { d[0x38] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (parts.length > PARTS) r.dropped.push(`Parts beyond ${PARTS}`);
      parts.slice(0, PARTS).forEach((pt, p) => {
        const s = (off, v) => { d[at('performance', '310000', off, p)] = clamp(v, 0, 127); }, o = at('performance', '310000', 29, p);
        if (layered) d[o] = (d[o] & ~1) | (pt.on === false ? 0 : 1); // the parts the keyboard plays together
        if (pt.on === false) s(3, 127); else if (typeof pt.channel === 'number' && !layered) s(3, pt.channel & 15);
        if (pt.level !== undefined) s(13, fromUnit(pt.level)); if (typeof pt.pan === 'number') s(14, clamp(64 + 63 * pt.pan, 1, 127)); if (typeof pt.transpose === 'number') s(21, clamp(64 + pt.transpose, 40, 88));
        if (typeof pt.low === 'number') s(7, pt.low); if (typeof pt.high === 'number') s(8, pt.high); if (typeof pt.velLow === 'number') s(5, Math.max(1, pt.velLow)); if (typeof pt.velHigh === 'number') s(6, Math.max(1, pt.velHigh));
        if (pt.reverb !== undefined) s(18, fromUnit(pt.reverb)); if (pt.chorus !== undefined) s(19, fromUnit(pt.chorus));
      });
      if (parts.length) { r.mapped.push(`${Math.min(parts.length, PARTS)} part(s): channel or layer, volume, pan, transpose, limits`); r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply)'); }
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
  return { category, voice, drum, performance };
}

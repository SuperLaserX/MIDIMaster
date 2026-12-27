// Yamaha Motif ES line <-> the shared sound model (core/mainlib/common.js): voices (four elements over sampled waves), drum voices,
// performances and the mixings of songs and patterns. The whole object goes along for another unit of the same model.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, nearestName, optionFeatures, placeFeatureReported, effectKind } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';
import { startEffect } from './yamaha-motif-params.js';
import { fromSibling } from './yamaha-motif-family.js';

const ELEMENTS = 4, KEYS = 73;
/** The unit's filter types in the model's terms: [kind, slope]. */
const FILTERS = [['lpf', 24], ['lpf', 24], ['lpf', 18], ['lpf', 18], ['lpf', 12], ['lpf', 6], ['hpf', 24], ['hpf', 12], ['bpf', 12], ['bpf', 12], ['bpf', 12], ['bpf', 6], ['notch', 12], ['notch', 6]];
const LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Square']];
/** The main categories of the unit in the Head Library's. */
const CATEGORY = [null, 'ac-piano', 'el-piano', 'organ', 'ac-guitar', 'bass', 'strings', 'ac-brass', 'wind', 'hard-lead', 'soft-pad', 'other-synth', 'mallet', 'drums', 'sound-fx', 'synth-fx', 'combination'];
const MAIN = [[/bass/, 5], [/lead/, 9], [/pad|vox/, 10], [/string|orchestra/, 6], [/brass/, 7], [/sax|wind|flute|harmonica|ethnic/, 8], [/organ|accordion/, 3], [/guitar|plucked|fretted/, 4], [/ac-piano/, 1], [/piano|key/, 2], [/bell|mallet/, 12], [/drum|percussion/, 13], [/sound-fx/, 14], [/hit|synth-fx|pulsating/, 15], [/combination|beat|groove/, 16], [/synth/, 11]];
const both = (x) => Math.max(-1, Math.min(1, x || 0));

export function motifTranslators({ F, spec, waves, effects, map = {} }) {
  const FADE = F.BLOCK['440040'].len > 7, VOLUME = map.partsVolume === undefined ? 0x52 : map.partsVolume, RESO = F.BLOCK['430000'].rows.find((r) => r[0] === 5)[3]; // the S90 has no fade of the element LFO, and another place for the volume of all parts (null: none)
  const FAMILY = 'yamaha-motif-es', isMulti = !!spec.multis, names = waves.map(([, t]) => t.replace(/^\d+ \w+: /, ''));
  const find = (n) => Math.max(1, names.indexOf(n));
  const PLAIN = [[find('Saw2'), 'Saw'], [find('P50-1'), 'Square'], [find('P25-1'), 'Pulse'], [find('TriWv'), 'Triangle'], [find('Sine'), 'Sine'], [find('Noise'), 'Noise']];
  const plainId = new Map(optionFeatures('osc-wave', PLAIN, spec.id).map((f) => [f.value, f.id]));
  const at = (key, base, off, i = 0) => F.blockAt(key, base, i).at + off, two = (d, o) => d[o] << 7 | d[o + 1];
  const waveOut = (v) => plainId.get(v) ?? (names[v] && v ? `rom:${names[v]}` : 'rom:off');

  const category = (offset) => (d) => CATEGORY[d[offset]] ?? categoryFromName(F.nameOf('voice')(d))?.id ?? null;
  const same = (key, c, field, r, what) => {
    const x = c?.extra?.family === FAMILY && c.extra[field] ? fromBase64(c.extra[field]) : null;
    if (!x) return null;
    if (c.extra.model === spec.id) { if (x.length !== F.KIND[key].size) return null; r.mapped.push(`the whole ${what}`); return { data: Uint8Array.from(x), report: r }; }
    const moved = fromSibling(F, c.extra.model, key, x, names.length), d = moved?.data; // from another unit of the line
    if (!d) return null;
    if (moved.lost) r.approximated.push(`${moved.lost} wave(s) this unit does not have: a piano wave instead`);
    if (c.name && F.nameOf(key)(d) !== c.name && (key !== 'mixing' || isMulti)) F.setName(key)(d, c.name);
    r.mapped.push(`the whole ${what}`);
    return { data: d, report: tidy(r) };
  };
  const extra = (key, field, d) => ({ family: FAMILY, model: spec.id, [field]: toBase64(d), match: hashBytes(d.subarray(F.KIND[key].blocks[0].at + 12)) });
  const start = (key, c, base) => { const d = F.init(key), n = c?.name ?? (base?.length === d.length ? F.nameOf(key)(base) : ''); if (n) F.setName(key)(d, n); return d; };

  /** An element (or a drum key) plays the wave with the nearest name; a plain synth wave the unit's own one. */
  function waveIn(r, choices, what, name, apply, note) {
    const w = String(name ?? '');
    if (/^(rom|sample):/.test(w) || note) {
      const n = nearestName(w.replace(/^\w+:/, ''), names.slice(1)) + 1;
      if (n > 0) { r.approximated.push(`${what}: ${w.replace(/^\w+:/, '')} → ${names[n]}`); return n; }
      return null;
    }
    return placeFeatureReported(r, choices, what, 'osc-wave', w || 'saw', optionFeatures('osc-wave', PLAIN, spec.id), 'saw', { apply });
  }

  // ---------------------------------------------------------------- voices
  const voice = {
    toCommon(d) {
      const osc = [], v = (base, off, e) => d[at('voice', base, off, e)];
      let first = -1;
      for (let e = 0; e < ELEMENTS; e++) {
        if (!v('410000', 0, e)) continue;
        if (first < 0) first = e;
        osc.push({ wave: v('410000', 1, e) ? `sample:user ${two(d, at('voice', '410000', 3, e))}` : waveOut(two(d, at('voice', '410000', 3, e))), coarse: v('420000', 0, e) - 64, fine: v('420000', 1, e) - 64, level: unit(v('410020', 0, e)), pan: (v('410000', 8, e) - 64) / 63, low: v('410000', 0xc, e), high: v('410000', 0xd, e), velLow: v('410000', 0xe, e), velHigh: v('410000', 0xf, e) });
      }
      const e = Math.max(0, first), g = (base, off) => d[at('voice', base, off, e)], w = (base, off) => two(d, at('voice', base, off, e)), [type, slope] = FILTERS[g('430000', 0)] ?? ['lpf', 24];
      const fx = {}, r = at('voice', '400100', 0), c = at('voice', '400200', 0), rs = d[at('voice', '400000', 0xb)], cs = d[at('voice', '400000', 0xc)];
      const typeName = (slot, o) => effects[slot].types.get(readValue(d, o, 6))?.name;
      if (rs && readValue(d, r, 6)) fx.reverb = { type: typeName('rev', r) ?? 'Hall 1', level: unit(rs) };
      if (cs && readValue(d, c, 6)) fx.modulation = { type: typeName('cho', c) ?? 'Chorus 1', level: unit(cs) };
      return {
        model: COMMON_MODEL, kind: 'patch', name: F.nameOf('voice')(d),
        voice: { mode: d[at('voice', '400000', 3)] ? 'poly' : 'mono', portamento: { on: !!d[at('voice', '400000', 8)], time: unit(d[at('voice', '400000', 9)]) }, bendUp: d[at('voice', '400000', 5)] - 64, bendDown: 64 - d[at('voice', '400000', 6)] },
        osc,
        filter: { type, slope, cutoff: unit(w('430000', 1), 255), resonance: unit(g('430000', 5), RESO), keyTrack: both((g('430000', 0x22) - 64) / 32), envDepth: both((g('430000', 0x1d) - 64) / 63), lfo1: unit(g('440040', 6)), env: { attack: unit(g('430000', 0xf)), decay: unit(g('430000', 0x10)), sustain: unit(Math.max(0, w('430000', 0x19) - 128)), release: unit(g('430000', 0x12)) } },
        pitch: { lfo1: unit(g('440040', 5)) },
        amp: { level: unit(d[at('voice', '400000', 1)]), lfo1: unit(g('440040', 4)), env: { attack: unit(g('410020', 4)), decay: unit(g('410020', 5)), sustain: unit(g('410020', 0xb)), release: unit(g('410020', 7)) } },
        lfo: [{ wave: ['saw', 'triangle', 'square'][g('440040', 0)] ?? 'triangle', rate: unit(g('440040', 3), 63), ...(FADE ? { fade: unit(g('440040', 7)) } : {}) }],
        effects: fx, extra: extra('voice', 'voice', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('voice', c, 'voice', r, 'voice');
      if (mine) return mine;
      const d = start('voice', c, base), choices = [], v = c?.voice || {}, octave = 12 * (v.octave || 0), set = (b, off, x, what, e = 0) => { if (x === undefined || !Number.isFinite(x)) return; d[at('voice', b, off, e)] = clamp(x, 0, 127); if (what) r.mapped.push(what); };
      d[0xc] = MAIN.find(([re]) => re.test(categoryFromName(F.nameOf('voice')(d))?.id ?? ''))?.[1] ?? 0;
      if (v.mode) set('400000', 3, v.mode === 'poly' || v.mode === 'unison' ? 1 : 0, 'Mono / poly');
      if (v.mode === 'unison') r.dropped.push('Unison');
      if (v.portamento) { set('400000', 8, v.portamento.on ? 1 : 0, 'Portamento'); set('400000', 9, fromUnit(v.portamento.time)); }
      if (v.bendUp !== undefined) set('400000', 5, clamp(64 + Math.abs(v.bendUp), 16, 88), 'Pitch bend');
      if (v.bendDown !== undefined) set('400000', 6, clamp(64 - Math.abs(v.bendDown), 16, 88));
      const list = (c?.osc || []).filter((x) => x && x.on !== false), f = c?.filter || {}, a = c?.amp || {}, bal = both(c?.mix?.balance), lfo = c?.lfo?.[0];
      if (list.length > ELEMENTS) r.dropped.push(`${list.length - ELEMENTS} oscillator(s) beyond ${ELEMENTS}`);
      const kind = FILTERS.findIndex(([t, s]) => t === (f.type || 'lpf') && s === (f.slope ?? 24)), pick = kind >= 0 ? kind : FILTERS.findIndex(([t]) => t === (f.type || 'lpf'));
      if (f.type && kind < 0) r.approximated.push(`Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}: the nearest type`);
      for (let e = 0; e < Math.max(1, Math.min(ELEMENTS, list.length)); e++) {
        const x = list[e] ?? {}, s = (b, off, value, what) => set(b, off, value, what, e), pair = (b, off, value) => writeValue(d, at('voice', b, off, e), 1, clamp(value, 0, 255));
        s('410000', 0, 1);
        const put = (y, val) => { if (val !== null) writeValue(y, at('voice', '410000', 3, e), 1, val); }, w = x.wave === undefined ? PLAIN[0][0] : waveIn(r, choices, `Element ${e + 1} wave`, x.wave, put);
        if (w === null) { if (x.wave) r.dropped.push(`Element ${e + 1}: no wave like ${String(x.wave).replace(/^\w+:/, '')}`); } else put(d, w);
        s('420000', 0, clamp(64 + (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave, 16, 112), 'Pitch'); s('420000', 1, 64 + clamp(x.fine || 0, -64, 63));
        s('410020', 0, x.level !== undefined ? fromUnit(x.level) : 127 * (list.length === 2 ? (e ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 1), 'Level');
        if (typeof x.pan === 'number') s('410000', 8, clamp(64 + 63 * x.pan, 1, 127), 'Pan');
        if (typeof x.low === 'number') s('410000', 0xc, x.low, 'Note limits'); if (typeof x.high === 'number') s('410000', 0xd, x.high);
        if (typeof x.velLow === 'number') s('410000', 0xe, Math.max(1, x.velLow), 'Velocity limits'); if (typeof x.velHigh === 'number') s('410000', 0xf, Math.max(1, x.velHigh));
        s('430000', 0, pick < 0 ? 0 : pick, 'Filter type');
        if (f.cutoff !== undefined) { pair('430000', 1, 255 * f.cutoff); r.mapped.push('Cutoff'); }
        if (f.resonance !== undefined) s('430000', 5, fromUnit(f.resonance, RESO), 'Resonance');
        if (f.keyTrack !== undefined) s('430000', 0x22, 64 + 32 * both(f.keyTrack), 'Filter key follow');
        s('430000', 0x1d, 64 + 63 * both(f.envDepth), f.envDepth === undefined ? null : 'Filter EG depth');
        if (f.env) { s('430000', 0xf, fromUnit(f.env.attack), 'Filter EG'); s('430000', 0x10, fromUnit(f.env.decay)); s('430000', 0x12, fromUnit(f.env.release)); pair('430000', 0x13, 128); pair('430000', 0x15, 255); [0x17, 0x19].forEach((o) => pair('430000', o, 128 + 127 * (f.env.sustain ?? 1))); }
        if (a.env) { s('410020', 4, fromUnit(a.env.attack), 'Amplitude EG'); s('410020', 5, fromUnit(a.env.decay)); s('410020', 7, fromUnit(a.env.release)); s('410020', 0xa, fromUnit(a.env.sustain ?? 1)); s('410020', 0xb, fromUnit(a.env.sustain ?? 1)); }
        if (lfo) {
          if (lfo.wave) s('440040', 0, placeFeatureReported(r, e ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', LFOS, spec.id), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < ELEMENTS; k++) y[at('voice', '440040', 0, k)] = val; } }));
          if (lfo.rate !== undefined) s('440040', 3, 63 * unit(lfo.rate, 1), 'LFO speed'); if (lfo.fade && FADE) s('440040', 7, fromUnit(lfo.fade));
        }
        if (c?.pitch?.lfo1) s('440040', 5, 127 * Math.abs(both(c.pitch.lfo1)), 'Pitch by the LFO'); if (f.lfo1) s('440040', 6, 127 * Math.abs(both(f.lfo1)), 'Filter by the LFO'); if (a.lfo1) s('440040', 4, 127 * Math.abs(both(a.lfo1)), 'Level by the LFO');
      }
      if (a.level !== undefined) set('400000', 1, fromUnit(a.level), 'Volume');
      if (c?.mix?.ring || c?.mix?.crossMod || list.some((x) => x.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
      if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope');
      if (c?.lfo?.length > 1) r.dropped.push('LFO 2');
      set('400000', 0xb, 0); set('400000', 0xc, 0);
      for (const [k, x] of Object.entries(c?.effects || {})) {
        if (!x || !((x.level ?? 0) > 0)) continue;
        const want = effectKind(x.type || k), slot = want === 'reverb' ? 'rev' : 'cho', o = at('voice', slot === 'rev' ? '400100' : '400200', 0), send = slot === 'rev' ? 0xb : 0xc;
        const options = effects[slot].options.filter(([value]) => value), hit = options.find(([value]) => effects[slot].types.get(value).name === x.type) ?? options.find(([value]) => effectKind(effects[slot].types.get(value).name) === want);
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
      for (let k = 0; k < KEYS; k++) {
        if (!v('470000', 0, k)) continue;
        const kind = v('470000', 1, k), number = two(d, at('drum', '470000', 6, k));
        notes.push({ note: 24 + k, wave: kind === 1 ? 'rom:voice' : kind === 2 ? `sample:user ${number}` : waveOut(number), coarse: v('480000', 0, k) - 64, fine: v('480000', 1, k) - 64, level: unit(v('470020', 0, k)), pan: (v('470000', 0xb, k) - 64) / 63, muteGroup: v('470000', 5, k), filter: { type: 'lpf', cutoff: unit(two(d, at('drum', '490000', 1, k)), 255) } });
      }
      return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('drum')(d), notes, amp: { level: unit(d[at('drum', '460000', 0)]) }, extra: extra('drum', 'drum', d) };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('drum', c, 'drum', r, 'drum voice');
      if (mine) return mine;
      const d = start('drum', c, base), notes = (c?.notes || []).filter((x) => typeof x?.note === 'number'), use = notes.filter((x) => x.note >= 24 && x.note < 24 + KEYS);
      d[0xc] = 13;
      if (c?.amp?.level !== undefined) { d[at('drum', '460000', 0)] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (use.length < notes.length) r.dropped.push(`${notes.length - use.length} note(s) outside C0-C6`);
      if (use.length) for (let k = 0; k < KEYS; k++) d[at('drum', '470000', 0, k)] = 0;
      let named = 0;
      for (const x of use) {
        const k = x.note - 24, put = (b, off, v) => { d[at('drum', b, off, k)] = clamp(v, 0, 127); }, w = x.wave ? waveIn(emptyReport(), [], '', x.wave, null, true) : null;
        put('470000', 0, 1); put('470000', 1, 0);
        if (w) { writeValue(d, at('drum', '470000', 6, k), 1, w); named++; }
        if (typeof x.coarse === 'number') put('480000', 0, clamp(64 + x.coarse, 16, 112)); if (typeof x.fine === 'number') put('480000', 1, 64 + clamp(x.fine, -64, 63));
        if (x.level !== undefined) put('470020', 0, fromUnit(x.level)); if (typeof x.pan === 'number') put('470000', 0xb, clamp(64 + 63 * x.pan, 1, 127));
        if (typeof x.muteGroup === 'number') put('470000', 5, x.muteGroup);
        if (x.filter?.cutoff !== undefined) writeValue(d, at('drum', '490000', 1, k), 1, clamp(255 * x.filter.cutoff, 0, 255));
      }
      if (use.length) { r.mapped.push(`${use.length} key(s): pitch, level, pan, alternate group, cutoff`); if (named) r.approximated.push(`${named} key(s): the wave with the nearest name`); if (named < use.length) r.dropped.push(`${use.length - named} key(s) keep the wave of the start kit`); }
      return { data: d, report: tidy(r) };
    },
  };

  // ---------------------------------------------------------------- performances and mixings: parts with their voices
  const partsOf = (key, base, count, field, what) => ({
    toCommon(d) {
      const g = (p, off) => d[at(key, base, off, p)], c = at(key, base === '310000' ? '300000' : '360000', 0);
      return {
        model: COMMON_MODEL, kind: 'performance', name: key === 'mixing' && !isMulti ? '' : F.nameOf(key)(d), keyMode: key === 'mixing' ? 'multi' : 'layer',
        parts: Array.from({ length: count }, (_, p) => ({ on: !!(g(p, 0x1f) & 1), channel: key === 'mixing' ? Math.min(15, g(p, 3)) : 0, program: { msb: g(p, 0), lsb: g(p, 1), number: g(p, 2) }, level: unit(g(p, 0xd)), pan: (g(p, 0xe) - 64) / 63, transpose: g(p, 0x16) - 64, low: g(p, 7), high: g(p, 8), velLow: g(p, 5), velHigh: g(p, 6), reverb: unit(g(p, 0x12)), chorus: unit(g(p, 0x13)) })),
        ...(VOLUME === null ? {} : { amp: { level: unit(d[c + VOLUME]) } }), extra: extra(key, field, d),
      };
    },
    fromCommon(c, baseData) {
      const r = emptyReport(), mine = same(key, c, field, r, what);
      if (mine) return mine;
      const d = key === 'mixing' && !isMulti ? F.init(key) : start(key, c, baseData), parts = (c?.parts || []).filter(Boolean), common = at(key, base === '310000' ? '300000' : '360000', 0);
      if (c?.amp?.level !== undefined && VOLUME !== null) { d[common + VOLUME] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (parts.length > count) r.dropped.push(`Parts beyond ${count}`);
      parts.slice(0, count).forEach((pt, p) => {
        const s = (off, v) => { d[at(key, base, off, p)] = clamp(v, 0, 127); };
        d[at(key, base, 0x1f, p)] = (d[at(key, base, 0x1f, p)] & ~1) | (pt.on === false ? 0 : 1);
        if (key === 'mixing' && typeof pt.channel === 'number') s(3, pt.channel & 15);
        if (pt.level !== undefined) s(0xd, fromUnit(pt.level)); if (typeof pt.pan === 'number') s(0xe, clamp(64 + 63 * pt.pan, 1, 127));
        if (typeof pt.transpose === 'number') s(0x16, clamp(64 + pt.transpose, 40, 88));
        if (typeof pt.low === 'number') s(7, pt.low); if (typeof pt.high === 'number') s(8, pt.high); if (typeof pt.velLow === 'number') s(5, Math.max(1, pt.velLow)); if (typeof pt.velHigh === 'number') s(6, Math.max(1, pt.velHigh));
        if (pt.reverb !== undefined) s(0x12, fromUnit(pt.reverb)); if (pt.chorus !== undefined) s(0x13, fromUnit(pt.chorus));
      });
      if (parts.length) { r.mapped.push(`${Math.min(parts.length, count)} part(s): switch, volume, pan, transpose, limits${key === 'mixing' ? ', channel' : ''}`); r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply)'); }
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  });
  return { category, voice, drum, performance: partsOf('performance', '310000', 4, 'performance', 'performance'), mixing: partsOf('mixing', '370000', 16, 'mixing', 'mixing') };
}

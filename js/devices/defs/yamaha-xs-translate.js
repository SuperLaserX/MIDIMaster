// Yamaha MOX and the units after it <-> the shared sound model (core/mainlib/common.js): voices (eight elements over sampled waves), drum voices,
// performances and the mixings of songs and patterns. The whole object goes along for another unit of the same model.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, nearestName, optionFeatures, placeFeatureReported, effectKind } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';
import { startEffect } from './yamaha-xs-params.js';

const ELEMENTS = 8, KEYS = 73;
/** The unit's filter types in the model's terms: [kind, slope]. */
const FILTERS = [['lpf', 24], ['lpf', 24], ['lpf', 18], ['lpf', 18], ['lpf', 12], ['lpf', 6], ['hpf', 24], ['hpf', 12], ['bpf', 12], [], ['bpf', 12], ['bpf', 6], ['notch', 12], ['notch', 6]];
const LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Square']];
/** The main categories of the unit in the Head Library's. */
const CATEGORY = ['ac-piano', 'el-piano', 'organ', 'ac-guitar', 'bass', 'strings', 'ac-brass', 'wind', 'hard-lead', 'soft-pad', 'other-synth', 'mallet', 'drums', 'sound-fx', 'synth-fx', 'ethnic', 'synth-fx', null];
const PERFORMANCE = [null, null, null, null, null, 'combination', 'synth-fx', null], NONE = 17;
const MAIN = [[/bass/, 4], [/lead/, 8], [/pad|vox/, 9], [/string|orchestra/, 5], [/brass/, 6], [/sax|wind|flute|harmonica/, 7], [/ethnic/, 15], [/organ|accordion/, 2], [/guitar|plucked|fretted/, 3], [/ac-piano/, 0], [/piano|key/, 1], [/bell|mallet/, 11], [/drum|percussion/, 12], [/sound-fx/, 13], [/hit|synth-fx|pulsating/, 14], [/synth/, 10]];
/** A unit with fewer filter types (spec.filters: { number: name }) and waves of the element LFO: the others are left out. */
const both = (x) => Math.max(-1, Math.min(1, x || 0));

export function xsTranslators({ F, spec, waves, effects }) {
  const VOLUME = { performance: 0x38 }; // a mixing has no volume of its own
  const KINDS = FILTERS.map((x, i) => (!spec.filters || spec.filters[i] ? x : [])), WAVES_L = LFOS.filter(([v]) => v <= F.BLOCK['420000'].rows.find(([o]) => o === 0x3e)[3]), [resLow, resHigh] = F.BLOCK['420000'].rows.find(([o]) => o === 5).slice(2, 4), fxIn = !!F.BLOCK['400100'];
  const FAMILY = spec.id, names = waves.map(([, t]) => t.replace(/^\d+ [^:]*: /, ''));
  const find = (n) => Math.max(1, names.indexOf(n));
  const PLAIN = [[find('Saw'), 'Saw'], [find('P50-1'), 'Square'], [find('P25-1'), 'Pulse'], [find('Tri Wave'), 'Triangle'], [find('Sine'), 'Sine'], [find('Noise'), 'Noise']];
  const plainId = new Map(optionFeatures('osc-wave', PLAIN, spec.id).map((f) => [f.value, f.id]));
  const at = (key, base, off, i = 0) => F.blockAt(key, base, i).at + off, two = (d, o) => readValue(d, o, 1);
  const waveOut = (v) => plainId.get(v) ?? (names[v] && v ? `rom:${names[v]}` : 'rom:off');

  const category = (d) => CATEGORY[d[0x18]] ?? categoryFromName(F.nameOf('voice')(d))?.id ?? null, performanceCategory = (d) => PERFORMANCE[d[0x18]] ?? categoryFromName(F.nameOf('performance')(d))?.id ?? null;
  const same = (key, c, field, r, what) => {
    const x = c?.extra?.family === FAMILY && c.extra[field] ? fromBase64(c.extra[field]) : null;
    if (!x) return null;
    if (x.length !== F.KIND[key].size) return null;
    r.mapped.push(`the whole ${what}`);
    return { data: Uint8Array.from(x), report: r };
  };
  const extra = (key, field, d) => ({ family: FAMILY, model: spec.id, [field]: toBase64(d), match: hashBytes(d.subarray(20)) });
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
        osc.push({ wave: waveOut(two(d, at('voice', '410000', 2, e))), coarse: v('410000', 0x3a, e) - 64, fine: v('410000', 0x3b, e) - 64, level: unit(v('410000', 0x1a, e)), pan: (v('410000', 5, e) - 64) / 63, low: v('410000', 0xa, e), high: v('410000', 0xb, e), velLow: v('410000', 0xc, e), velHigh: v('410000', 0xd, e) });
      }
      const e = Math.max(0, first), g = (base, off) => d[at('voice', base, off, e)], w = (base, off) => two(d, at('voice', base, off, e)), [type, slope] = KINDS[g('420000', 0)]?.length ? KINDS[g('420000', 0)] : ['lpf', 24];
      const fx = {}, r = fxIn ? at('voice', '400100', 0) : 0, c = fxIn ? at('voice', '400200', 0) : 0, rs = fxIn && d[at('voice', '400000', 0x4b)], cs = fxIn && d[at('voice', '400000', 0x4c)];
      const typeName = (slot, o) => effects[slot].types.get(readValue(d, o, 6))?.name;
      if (rs && readValue(d, r, 6)) fx.reverb = { type: typeName('rev', r) ?? 'Reverb', level: unit(rs) };
      if (cs && readValue(d, c, 6)) fx.modulation = { type: typeName('cho', c) ?? 'Chorus', level: unit(cs) };
      return {
        model: COMMON_MODEL, kind: 'patch', name: F.nameOf('voice')(d),
        voice: { mode: d[at('voice', '400000', 0x41)] ? 'poly' : 'mono', portamento: { on: !!d[at('voice', '400000', 0x47)], time: unit(d[at('voice', '400000', 0x48)]) }, bendUp: d[at('voice', '400000', 0x44)] - 64, bendDown: 64 - d[at('voice', '400000', 0x45)] },
        osc,
        filter: { type, slope, cutoff: unit(w('420000', 2), 255), resonance: unit(g('420000', 5) - resLow, resHigh - resLow), keyTrack: both((g('420000', 0x32) - 64) / 32), envDepth: both((g('420000', 0x1e) - 64) / 63), lfo1: unit(g('420000', 0x44)), env: { attack: unit(g('420000', 0xf)), decay: unit(g('420000', 0x10)), sustain: unit(Math.max(0, w('420000', 0x1a) - 128)), release: unit(g('420000', 0x12)) } },
        pitch: { lfo1: unit(g('420000', 0x43)) },
        amp: { level: unit(d[at('voice', '400000', 0x3f)]), lfo1: unit(g('420000', 0x42)), env: { attack: unit(g('410000', 0x1e)), decay: unit(g('410000', 0x1f)), sustain: unit(g('410000', 0x26)), release: unit(g('410000', 0x22)) } },
        lfo: [{ wave: ['saw', 'triangle', 'square'][g('420000', 0x3e)] ?? 'triangle', rate: unit(g('420000', 0x41), 63), fade: unit(g('420000', 0x45)) }],
        effects: fx, extra: extra('voice', 'voice', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('voice', c, 'voice', r, 'voice');
      if (mine) return mine;
      const d = start('voice', c, base), choices = [], v = c?.voice || {}, octave = 12 * (v.octave || 0), set = (b, off, x, what, e = 0) => { if (x === undefined || !Number.isFinite(x)) return; d[at('voice', b, off, e)] = clamp(x, 0, 127); if (what) r.mapped.push(what); };
      d[0x18] = MAIN.find(([re]) => re.test(categoryFromName(F.nameOf('voice')(d))?.id ?? ''))?.[1] ?? NONE; d[0x19] = 0;
      if (v.mode) set('400000', 0x41, v.mode === 'poly' || v.mode === 'unison' ? 1 : 0, 'Mono / poly');
      if (v.mode === 'unison') r.dropped.push('Unison');
      if (v.portamento) { set('400000', 0x47, v.portamento.on ? 1 : 0, 'Portamento'); set('400000', 0x48, fromUnit(v.portamento.time)); }
      if (v.bendUp !== undefined) set('400000', 0x44, clamp(64 + Math.abs(v.bendUp), 16, 88), 'Pitch bend');
      if (v.bendDown !== undefined) set('400000', 0x45, clamp(64 - Math.abs(v.bendDown), 16, 88));
      const list = (c?.osc || []).filter((x) => x && x.on !== false), f = c?.filter || {}, a = c?.amp || {}, bal = both(c?.mix?.balance), lfo = c?.lfo?.[0];
      if (list.length > ELEMENTS) r.dropped.push(`${list.length - ELEMENTS} oscillator(s) beyond ${ELEMENTS}`);
      const kind = KINDS.findIndex(([t, s]) => t && t === (f.type || 'lpf') && s === (f.slope ?? 24)), pick = kind >= 0 ? kind : KINDS.findIndex(([t]) => t === (f.type || 'lpf'));
      if (pick < 0) r.dropped.push(`Filter ${f.type}: this unit has low-pass filters only`); else if (f.type && kind < 0) r.approximated.push(`Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}: the nearest type`);
      for (let e = 1; e < ELEMENTS; e++) set('410000', 0, 0, null, e);
      for (let e = 0; e < Math.max(1, Math.min(ELEMENTS, list.length)); e++) {
        const x = list[e] ?? {}, s = (b, off, value, what) => set(b, off, value, what, e), pair = (b, off, value) => writeValue(d, at('voice', b, off, e), 1, clamp(value, 0, 255));
        s('410000', 0, 1);
        const put = (y, val) => { if (val !== null) writeValue(y, at('voice', '410000', 2, e), 1, val); }, w = x.wave === undefined ? PLAIN[0][0] : waveIn(r, choices, `Element ${e + 1} wave`, x.wave, put);
        if (w === null) { if (x.wave) r.dropped.push(`Element ${e + 1}: no wave like ${String(x.wave).replace(/^\w+:/, '')}`); } else put(d, w);
        s('410000', 0x3a, clamp(64 + (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave, 16, 112), 'Pitch'); s('410000', 0x3b, 64 + clamp(x.fine || 0, -64, 63));
        s('410000', 0x1a, x.level !== undefined ? fromUnit(x.level) : 127 * (list.length === 2 ? (e ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 1), 'Level');
        if (typeof x.pan === 'number') s('410000', 5, clamp(64 + 63 * x.pan, 1, 127), 'Pan');
        if (typeof x.low === 'number') s('410000', 0xa, x.low, 'Note limits'); if (typeof x.high === 'number') s('410000', 0xb, x.high);
        if (typeof x.velLow === 'number') s('410000', 0xc, Math.max(1, x.velLow), 'Velocity limits'); if (typeof x.velHigh === 'number') s('410000', 0xd, Math.max(1, x.velHigh));
        s('420000', 0, pick < 0 ? 21 : pick, 'Filter type');
        if (f.cutoff !== undefined) { pair('420000', 2, 255 * f.cutoff); r.mapped.push('Cutoff'); }
        if (f.resonance !== undefined) s('420000', 5, resLow + Math.round((resHigh - resLow) * unit(f.resonance, 1)), 'Resonance');
        if (f.keyTrack !== undefined) s('420000', 0x32, 64 + 32 * both(f.keyTrack), 'Filter key follow');
        s('420000', 0x1e, 64 + 63 * both(f.envDepth), f.envDepth === undefined ? null : 'Filter EG depth');
        if (f.env) { s('420000', 0xf, fromUnit(f.env.attack), 'Filter EG'); s('420000', 0x10, fromUnit(f.env.decay)); s('420000', 0x12, fromUnit(f.env.release)); pair('420000', 0x14, 128); pair('420000', 0x16, 255); [0x18, 0x1a].forEach((o) => pair('420000', o, 128 + 127 * (f.env.sustain ?? 1))); }
        if (a.env) { s('410000', 0x1e, fromUnit(a.env.attack), 'Amplitude EG'); s('410000', 0x1f, fromUnit(a.env.decay)); s('410000', 0x22, fromUnit(a.env.release)); s('410000', 0x25, fromUnit(a.env.sustain ?? 1)); s('410000', 0x26, fromUnit(a.env.sustain ?? 1)); }
        if (lfo) {
          if (lfo.wave) s('420000', 0x3e, placeFeatureReported(r, e ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', WAVES_L, spec.id), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < ELEMENTS; k++) y[at('voice', '420000', 0x3e, k)] = val; } }));
          if (lfo.rate !== undefined) s('420000', 0x41, 63 * unit(lfo.rate, 1), 'LFO speed'); if (lfo.fade) s('420000', 0x45, fromUnit(lfo.fade));
        }
        if (c?.pitch?.lfo1) s('420000', 0x43, 127 * Math.abs(both(c.pitch.lfo1)), 'Pitch by the LFO'); if (f.lfo1) s('420000', 0x44, 127 * Math.abs(both(f.lfo1)), 'Filter by the LFO'); if (a.lfo1) s('420000', 0x42, 127 * Math.abs(both(a.lfo1)), 'Level by the LFO');
      }
      if (a.level !== undefined) set('400000', 0x3f, fromUnit(a.level), 'Volume');
      if (c?.mix?.ring || c?.mix?.crossMod || list.some((x) => x.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
      if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope');
      if (c?.lfo?.length > 1) r.dropped.push('LFO 2');
      if (fxIn) { set('400000', 0x4b, 0); set('400000', 0x4c, 0); }
      for (const [k, x] of Object.entries(c?.effects || {})) {
        if (!x || !((x.level ?? 0) > 0)) continue;
        if (!fxIn) { r.dropped.push(`Effect ${x.type || k}: the reverb and the chorus belong to the performance`); continue; }
        const want = effectKind(x.type || k), slot = want === 'reverb' ? 'rev' : 'cho', o = at('voice', slot === 'rev' ? '400100' : '400200', 0), send = slot === 'rev' ? 0x4b : 0x4c;
        const options = effects[slot].options.filter(([value]) => value), hit = options.find(([value]) => effects[slot].types.get(value).name === x.type) ?? options.find(([value]) => effectKind(effects[slot].types.get(value).name) === want);
        if (!hit || d[at('voice', '400000', send)]) { r.dropped.push(`Effect ${x.type || k}`); continue; }
        writeValue(d, o, 6, hit[0]); startEffect(effects, slot, d, o); set('400000', send, fromUnit(x.level)); r.approximated.push(`Effect ${x.type || k}: start values of the type`);
      }
      if (spec.filters && d[0x18] === 12) d[0x18] = 11; // there drums only
      if (spec.filters) F.inRange('voice', d); // narrower ranges than the MOX's
      return { data: d, report: tidy(r), choices };
    },
  };

  // ---------------------------------------------------------------- drum voices: a key for each note from C0
  const drum = {
    toCommon(d) {
      const notes = [], v = (base, off, k) => d[at('drum', base, off, k)];
      for (let k = 0; k < KEYS; k++) {
        if (!v('470000', 0, k)) continue;
        const number = two(d, at('drum', '470000', 2, k));
        notes.push({ note: 24 + k, wave: waveOut(number), coarse: v('470000', 0x1a, k) - 64, fine: v('470000', 0x1b, k) - 64, level: unit(v('470000', 0xe, k)), pan: (v('470000', 7, k) - 64) / 63, muteGroup: v('470000', 6, k), filter: { type: 'lpf', cutoff: unit(two(d, at('drum', '470000', 0x1e, k)), 255) } });
      }
      return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('drum')(d), notes, amp: { level: unit(d[at('drum', '460000', 0x3f)]) }, extra: extra('drum', 'drum', d) };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('drum', c, 'drum', r, 'drum voice');
      if (mine) return mine;
      const d = start('drum', c, base), notes = (c?.notes || []).filter((x) => typeof x?.note === 'number'), use = notes.filter((x) => x.note >= 24 && x.note < 24 + KEYS);
      d[0x18] = 12;
      if (c?.amp?.level !== undefined) { d[at('drum', '460000', 0x3f)] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (use.length < notes.length) r.dropped.push(`${notes.length - use.length} note(s) outside C0-C6`);
      if (use.length) for (let k = 0; k < KEYS; k++) d[at('drum', '470000', 0, k)] = 0;
      let named = 0;
      for (const x of use) {
        const k = x.note - 24, put = (b, off, v) => { d[at('drum', b, off, k)] = clamp(v, 0, 127); }, w = x.wave ? waveIn(emptyReport(), [], '', x.wave, null, true) : null;
        put('470000', 0, 1);
        if (w) { writeValue(d, at('drum', '470000', 2, k), 1, w); named++; }
        if (typeof x.coarse === 'number') put('470000', 0x1a, clamp(64 + x.coarse, 16, 112)); if (typeof x.fine === 'number') put('470000', 0x1b, 64 + clamp(x.fine, -64, 63));
        if (x.level !== undefined) put('470000', 0xe, fromUnit(x.level)); if (typeof x.pan === 'number') put('470000', 7, clamp(64 + 63 * x.pan, 1, 127));
        if (typeof x.muteGroup === 'number') put('470000', 6, x.muteGroup);
        if (x.filter?.cutoff !== undefined) writeValue(d, at('drum', '470000', 0x1e, k), 1, clamp(255 * x.filter.cutoff, 0, 255));
      }
      if (use.length) { r.mapped.push(`${use.length} key(s): pitch, level, pan, alternate group, cutoff`); if (named) r.approximated.push(`${named} key(s): the wave with the nearest name`); if (named < use.length) r.dropped.push(`${use.length - named} key(s) keep the wave of the start kit`); }
      return { data: d, report: tidy(r) };
    },
  };

  // ---------------------------------------------------------------- performances and mixings: parts with their voices
  const partsOf = (key, base, count, field, what, sixteen = key === 'mixing') => ({
    toCommon(d) {
      const g = (p, off) => d[at(key, base, off, p)], c = at(key, base === '310000' ? '300000' : '360000', 0);
      return {
        model: COMMON_MODEL, kind: 'performance', name: key === 'mixing' ? '' : F.nameOf(key)(d), keyMode: sixteen ? 'multi' : 'layer',
        parts: Array.from({ length: count }, (_, p) => ({ on: sixteen ? g(p, 4) < 16 : !!g(p, 0), channel: sixteen ? Math.min(15, g(p, 4)) : 0, program: { msb: g(p, 1), lsb: g(p, 2), number: g(p, 3) }, level: unit(g(p, 0xe)), pan: (g(p, 0xf) - 64) / 63, transpose: g(p, 0x16) - 64, low: g(p, 8), high: g(p, 9), velLow: g(p, 6), velHigh: g(p, 7), reverb: unit(g(p, 0x12)), chorus: unit(g(p, 0x13)) })),
        ...(VOLUME[key] ? { amp: { level: unit(d[c + VOLUME[key]]) } } : {}), extra: extra(key, field, d),
      };
    },
    fromCommon(c, baseData) {
      const r = emptyReport(), mine = same(key, c, field, r, what);
      if (mine) return mine;
      const d = key === 'mixing' ? F.init(key) : start(key, c, baseData), parts = (c?.parts || []).filter(Boolean), common = at(key, base === '310000' ? '300000' : '360000', 0);
      if (VOLUME[key] && c?.amp?.level !== undefined) { d[common + VOLUME[key]] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (parts.length > count) r.dropped.push(`Parts beyond ${count}`);
      parts.slice(0, count).forEach((pt, p) => {
        const s = (off, v) => { d[at(key, base, off, p)] = clamp(v, 0, 127); };
        if (sixteen) s(4, pt.on === false ? 127 : (pt.channel ?? p) & 15); else s(0, pt.on === false ? 0 : 1);
        if (pt.level !== undefined) s(0xe, fromUnit(pt.level)); if (typeof pt.pan === 'number') s(0xf, clamp(64 + 63 * pt.pan, 1, 127));
        if (typeof pt.transpose === 'number') s(0x16, clamp(64 + pt.transpose, 40, 88));
        if (typeof pt.low === 'number') s(8, pt.low); if (typeof pt.high === 'number') s(9, pt.high); if (typeof pt.velLow === 'number') s(6, Math.max(1, pt.velLow)); if (typeof pt.velHigh === 'number') s(7, Math.max(1, pt.velHigh));
        if (pt.reverb !== undefined) s(0x12, fromUnit(pt.reverb)); if (pt.chorus !== undefined) s(0x13, fromUnit(pt.chorus));
      });
      if (parts.length) { r.mapped.push(`${Math.min(parts.length, count)} part(s): switch, volume, pan, transpose, limits${sixteen ? ', channel' : ''}`); r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply)'); }
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  });
  return { category, performanceCategory, voice, drum, performance: spec.parts === 16 ? partsOf('performance', '370000', 16, 'performance', 'performance', true) : partsOf('performance', '310000', 4, 'performance', 'performance'), mixing: partsOf('mixing', '370000', 16, 'mixing', 'mixing') };
}

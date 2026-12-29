// Yamaha S03 <-> the shared sound model (core/mainlib/common.js): normal voices (four elements over sampled waves), drum voices (a kit of the unit with
// settings for each key) and Multis.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, nearestName, optionFeatures, placeFeatureReported, effectKind } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';
import { BANK_LIST, SPECIAL, startEffect, typeOptions } from './yamaha-s03-params.js';
import { WAVES } from './yamaha-s03-data.js';
import * as X from './yamaha-s03-xg.js';

const FAMILY = 'yamaha-s03', ELEMENTS = 4, PARTS = 16, LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Sample & hold']], TWO_BAND = 77 << 7;
/** The unit's categories in the Head Library's, in the unit's order. */
const CATEGORY = [null, null, 'ac-piano', 'organ', 'ac-guitar', 'bass', 'strings', 'ac-brass', 'flute', 'hard-lead', 'soft-pad', 'other-synth', 'mallet', 'drums', 'sound-fx', 'synth-fx', 'combination'];
const MAIN = [[/bass/, 5], [/lead/, 9], [/pad|vox/, 10], [/string|orchestra/, 6], [/brass/, 7], [/sax|wind|flute/, 8], [/organ|accordion/, 3], [/guitar|plucked|fretted|ethnic/, 4], [/piano|key/, 2], [/bell|mallet/, 12], [/drum|groove|beat|percussion/, 13], [/sound-fx/, 14], [/hit|synth-fx|pulsating/, 15], [/combination/, 16], [/synth/, 11]];
const both = (x) => Math.max(-1, Math.min(1, x || 0)), names = WAVES.map((t) => t.replace(/^\w\w:/, '')), usable = names.map((n, i) => (i < SPECIAL ? '' : n)), find = (re) => usable.findIndex((n) => re.test(n));

export function s03Translators({ F, init }) {
  const PLAIN = [['Saw', /^Saw/i], ['Square', /^(Sq|P50|Pls50|Puls50)/i], ['Pulse', /^(P25|P10|Pls|Puls)/i], ['Triangle', /^Tri/i], ['Sine', /^Sin/i], ['Noise', /^(White|Wht|Noise|Nois)/i]].map(([t, re]) => [find(re), t]).filter(([i]) => i >= 0), features = optionFeatures('osc-wave', PLAIN, FAMILY), plainId = new Map(features.map((f) => [f.value, f.id])), first = PLAIN[0]?.[0] ?? SPECIAL;
  const at = (key, base, off, i = 0) => F.blockAt(key, base, i).at + off, waveOut = (v) => plainId.get(v) ?? `rom:${(names[v] ?? names[SPECIAL]).replace(/@.*$/, '')}`;
  const category = (d) => CATEGORY[d.length === F.KIND.voice.size ? d[11] : d[8]] ?? null;
  const extra = (key, d) => ({ family: FAMILY, model: FAMILY, object: key, data: toBase64(d), match: hashBytes(d) });
  function same(key, c, r, what) {
    const x = c?.extra?.family === FAMILY && c.extra.object === key ? fromBase64(c.extra.data) : null;
    if (x?.length !== F.KIND[key].size) return null;
    const d = Uint8Array.from(x);
    if (c.name && F.nameOf(key)(d) !== c.name) F.setName(key)(d, c.name);
    r.mapped.push(`the whole ${what}`);
    return { data: d, report: tidy(r) };
  }
  const start = (key, c, base) => { const d = init(key), n = c?.name ?? (base?.length === d.length ? F.nameOf(key)(base) : ''); if (n) F.setName(key)(d, n); return d; };
  /** The wave with the nearest name; a plain synth wave is the unit's own one. */
  function waveIn(r, choices, what, name, apply) {
    const w = String(name ?? '');
    if (/^(rom|sample):/.test(w)) { const n = nearestName(w.replace(/^\w+:/, ''), usable); if (n < 0) return null; r.approximated.push(`${what}: ${w.replace(/^\w+:/, '')} \u2192 ${names[n]}`); return n; }
    return placeFeatureReported(r, choices, what, 'osc-wave', w || 'saw', features, 'saw', { apply });
  }

  // ---------------------------------------------------------------- normal voices
  const voice = {
    toCommon(d) {
      const C = (off) => d[at('voice', '400010', off)], E = (off, e) => d[at('voice', '410000', off, e)], W = (off, e) => readValue(d, at('voice', '410000', off, e), 1), on = Array.from({ length: ELEMENTS }, (_, e) => e).filter((e) => d[2] >> e & 1), e = on[0] ?? 0, fx = {}, type = readValue(d, at('voice', '400010', 0), 1);
      if (C(0x16)) fx.reverb = { type: 'Reverb', level: unit(C(0x16)) };
      if (C(0x15)) fx.modulation = { type: 'Chorus', level: unit(C(0x15)) };
      if (type && type !== TWO_BAND) { const t = typeOptions('variation').find(([v]) => v === type)?.[1]; if (t) fx.insert = { type: t, level: 1 }; }
      return {
        model: COMMON_MODEL, kind: 'patch', name: F.nameOf('voice')(d),
        voice: { mode: C(0x11) ? 'poly' : 'mono', portamento: { on: !!C(0x1f), time: unit(C(0x20)) }, bendUp: C(0x1b) - 64, bendDown: C(0x1b) - 64 },
        osc: on.map((n) => ({ wave: waveOut(W(2, n)), coarse: E(0x16, n) - 64, fine: E(0x17, n) - 64, level: unit(W(0, n), 255), pan: E(4, n) ? (E(4, n) - 64) / 63 : 0, low: E(0x12, n), high: E(0x13, n), velLow: E(0x14, n), velHigh: E(0x15, n) })),
        filter: { type: 'lpf', cutoff: unit(W(0x34, e), 2047), resonance: unit(E(0x36, e), 63), envDepth: both((W(0x4d, e) - 8192) / 2047), lfo1: unit(E(0x20, e)), env: { attack: 1 - unit(E(0x47, e)), decay: 1 - unit(E(0x48, e)), sustain: unit(Math.max(0, W(0x51, e) - 8192), 2047), release: 1 - unit(E(0x4a, e)) } },
        pitch: { lfo1: unit(E(0x1f, e)) }, amp: { level: unit(C(0x12)), lfo1: unit(E(0x21, e)), env: { attack: 1 - unit(E(0x5b, e)), decay: 1 - unit(E(0x5c, e)), sustain: 1 - unit(W(0x64, e), 255), release: 1 - unit(E(0x5f, e)) } },
        lfo: [{ wave: ['saw', 'triangle', 'sample-hold'][E(0x1a, e)] ?? 'triangle', rate: unit(E(0x1c, e), 63) }], effects: fx, extra: extra('voice', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('voice', c, r, 'voice');
      if (mine) return mine;
      const d = start('voice', c, base), choices = [], v = c?.voice || {}, octave = 12 * (v.octave || 0), f = c?.filter || {}, a = c?.amp || {}, lfo = c?.lfo?.[0], bal = both(c?.mix?.balance);
      const C = (off, x, what) => { if (!Number.isFinite(x)) return; d[at('voice', '400010', off)] = clamp(x, 0, 127); if (what) r.mapped.push(what); };
      d[11] = MAIN.find(([re]) => re.test(categoryFromName(F.nameOf('voice')(d))?.id ?? ''))?.[1] ?? 0;
      if (v.mode) C(0x11, v.mode === 'poly' || v.mode === 'unison' ? 1 : 0, 'Mono / poly');
      if (v.mode === 'unison') r.dropped.push('Unison');
      if (v.portamento) { C(0x1f, v.portamento.on ? 1 : 0, 'Portamento'); C(0x20, fromUnit(v.portamento.time)); }
      if (v.bendUp !== undefined) C(0x1b, clamp(64 + Math.abs(v.bendUp), 64, 88), 'Pitch bend');
      const list = (c?.osc || []).filter((x) => x && x.on !== false), count = Math.max(1, Math.min(ELEMENTS, list.length));
      if (list.length > ELEMENTS) r.dropped.push(`${list.length - ELEMENTS} oscillator(s) beyond ${ELEMENTS}`);
      if (f.type && f.type !== 'lpf' && f.type !== 'off') r.approximated.push(`Filter ${f.type}: this unit has a low pass filter only`);
      d[2] = 2 ** count - 1;
      for (let e = 0; e < count; e++) {
        const x = list[e] ?? {}, s = (off, value, what) => { if (!Number.isFinite(value)) return; d[at('voice', '410000', off, e)] = clamp(value, 0, 127); if (what) r.mapped.push(what); }, pair = (off, value, top) => writeValue(d, at('voice', '410000', off, e), 1, clamp(value, 0, top));
        const apply = (y, val) => { if (val !== null) writeValue(y, at('voice', '410000', 2, e), 1, val); }, w = x.wave === undefined ? first : waveIn(r, choices, `Element ${e + 1} wave`, x.wave, apply);
        if (w === null) { apply(d, first); r.dropped.push(`Element ${e + 1}: no wave like ${String(x.wave).replace(/^\w+:/, '')}`); } else apply(d, w);
        s(0x16, clamp(64 + (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave, 1, 127), 'Pitch'); s(0x17, 64 + clamp(x.fine || 0, -63, 63));
        pair(0, x.level !== undefined ? 255 * x.level : 255 * (list.length === 2 ? (e ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal)) : 1), 255); r.mapped.push('Level');
        if (typeof x.pan === 'number') s(4, clamp(64 + 63 * x.pan, 1, 127), 'Pan');
        if (typeof x.low === 'number') s(0x12, x.low, 'Note limits'); if (typeof x.high === 'number') s(0x13, x.high);
        if (typeof x.velLow === 'number') s(0x14, Math.max(1, x.velLow), 'Velocity limits'); if (typeof x.velHigh === 'number') s(0x15, Math.max(1, x.velHigh));
        if (f.type === 'off') pair(0x34, 2047, 2047); else if (f.cutoff !== undefined) { pair(0x34, 2047 * f.cutoff, 2047); r.mapped.push('Cutoff'); }
        if (f.resonance !== undefined) s(0x36, fromUnit(f.resonance, 63), 'Resonance');
        if (f.env && f.envDepth) {
          const depth = 2047 * both(f.envDepth);
          s(0x47, 127 - fromUnit(f.env.attack), 'Filter EG'); s(0x48, 127 - fromUnit(f.env.decay)); s(0x4a, 127 - fromUnit(f.env.release));
          for (const [off, k] of [[0x4b, 0], [0x4d, 1], [0x4f, f.env.sustain ?? 1], [0x51, f.env.sustain ?? 1], [0x53, 0]]) pair(off, 8192 + depth * k, 16383);
        }
        if (a.env) { s(0x5b, 127 - fromUnit(a.env.attack), 'Amplitude EG'); s(0x5c, 127 - fromUnit(a.env.decay)); s(0x5f, 127 - fromUnit(a.env.release)); pair(0x62, 255 * (1 - (a.env.sustain ?? 1)), 255); pair(0x64, 255 * (1 - (a.env.sustain ?? 1)), 255); }
        if (lfo?.wave) s(0x1a, placeFeatureReported(r, e ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', LFOS, FAMILY), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < ELEMENTS; k++) y[at('voice', '410000', 0x1a, k)] = val; } }));
        if (lfo?.rate !== undefined) s(0x1c, 63 * unit(lfo.rate, 1), 'LFO speed');
        if (c?.pitch?.lfo1) s(0x1f, 127 * Math.abs(both(c.pitch.lfo1)), 'Pitch by the LFO'); if (f.lfo1) s(0x20, 127 * Math.abs(both(f.lfo1)), 'Filter by the LFO'); if (a.lfo1) s(0x21, 127 * Math.abs(both(a.lfo1)), 'Level by the LFO');
      }
      if (f.keyTrack) r.dropped.push('Filter key follow');
      if (a.level !== undefined) C(0x12, fromUnit(a.level), 'Volume');
      if (c?.mix?.ring || c?.mix?.crossMod || list.some((x) => x.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
      if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope');
      if (c?.lfo?.length > 1) r.dropped.push('LFO 2');
      C(0x15, 0); C(0x16, 0);
      let used = false;
      for (const [k, x] of Object.entries(c?.effects || {})) {
        if (!x || !((x.level ?? 0) > 0)) continue;
        const want = effectKind(x.type || k), send = { reverb: 0x16, chorus: 0x15 }[want], block = F.blockAt('voice', '400010');
        if (send && !d[at('voice', '400010', send)]) { C(send, fromUnit(x.level)); r.approximated.push(`Effect ${x.type || k}: the ${want} send; a voice has no ${want} type of its own`); continue; }
        const l = typeOptions('variation').filter(([n]) => n), hit = used ? null : l.find(([, t]) => t === x.type) ?? l.find(([, t]) => effectKind(t) === want);
        if (!hit) { r.dropped.push(`Effect ${x.type || k}`); continue; }
        used = true; writeValue(d, block.at, 1, hit[0]); startEffect('variation', d, block); r.approximated.push(`Effect ${x.type || k}: start values of the type`);
      }
      return { data: d, report: tidy(r), choices };
    },
  };

  // ---------------------------------------------------------------- drum voices: the sounds of a kit; keys from note 13
  const kitOf = (d) => X.KITS[d[at('drum', '460000', 9)]] ?? X.KITS[0], LOW = X.NOTE_LOW;
  const drum = {
    toCommon(d) {
      const kit = kitOf(d), v = (off, k) => d[at('drum', '470d00', off, k)];
      return {
        model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('drum')(d),
        notes: X.kitNotes(kit.msb, kit.pgm).filter(([n]) => v(10, n - LOW)).map(([note, name]) => { const k = note - LOW; return { note, wave: `rom:${name}`, coarse: v(0, k) - 64, fine: v(1, k) - 64, level: unit(v(2, k)), pan: v(4, k) ? (v(4, k) - 64) / 63 : 0, muteGroup: v(3, k), filter: { type: 'lpf', cutoff: unit(v(11, k)) } }; }), extra: extra('drum', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('drum', c, r, 'drum voice');
      if (mine) return mine;
      const d = start('drum', c, base), notes = (c?.notes || []).filter((x) => typeof x?.note === 'number'), use = notes.filter((x) => x.note >= LOW && x.note < LOW + X.KEYS);
      d[8] = 13;
      if (use.length < notes.length) r.dropped.push(`${notes.length - use.length} note(s) outside C#-1 to G5`);
      for (const x of use) {
        const put = (off, v) => { d[at('drum', '470d00', off, x.note - LOW)] = clamp(v, 0, 127); };
        if (typeof x.coarse === 'number') put(0, 64 + clamp(x.coarse, -64, 63)); if (typeof x.fine === 'number') put(1, 64 + clamp(x.fine, -64, 63));
        if (x.level !== undefined) put(2, fromUnit(x.level)); if (typeof x.pan === 'number') put(4, clamp(64 + 63 * x.pan, 1, 127));
        if (typeof x.muteGroup === 'number') put(3, x.muteGroup); if (x.filter?.cutoff !== undefined) put(11, fromUnit(x.filter.cutoff));
      }
      if (use.length) { r.mapped.push(`${use.length} key(s): pitch, level, pan, alternate group, cutoff`); r.dropped.push('The sounds of the keys: a drum voice plays those of one of the unit\'s kits'); }
      return { data: d, report: tidy(r) };
    },
  };

  // ---------------------------------------------------------------- Multis: 16 parts with their voices
  const performance = {
    toCommon(d) {
      const g = (p, off) => d[at('performance', '310000', off, p)];
      return {
        model: COMMON_MODEL, kind: 'performance', name: F.nameOf('performance')(d), keyMode: 'multi',
        parts: Array.from({ length: PARTS }, (_, p) => ({ on: g(p, 3) !== 127, channel: Math.min(15, g(p, 3)), name: BANK_LIST.find((b) => b[0] === g(p, 0) && b[1] === g(p, 1))?.[3]?.get(g(p, 2)) ?? '', program: { msb: g(p, 0), lsb: g(p, 1), number: g(p, 2) }, rhythm: g(p, 5) > 0, level: unit(g(p, 9)), pan: g(p, 12) ? (g(p, 12) - 64) / 63 : 0, transpose: g(p, 6) - 64, low: g(p, 13), high: g(p, 14), velLow: g(p, 41), velHigh: g(p, 42), chorus: unit(g(p, 15)), reverb: unit(g(p, 16)) })),
        amp: { level: unit(d[9]) }, extra: extra('performance', d),
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = same('performance', c, r, 'Multi');
      if (mine) return mine;
      const d = start('performance', c, base), parts = (c?.parts || []).filter(Boolean), layered = c?.keyMode && c.keyMode !== 'multi';
      if (c?.amp?.level !== undefined) { d[9] = fromUnit(c.amp.level); r.mapped.push('Volume'); }
      if (parts.length > PARTS) r.dropped.push(`Parts beyond ${PARTS}`);
      parts.slice(0, PARTS).forEach((pt, p) => {
        const s = (off, v) => { d[at('performance', '310000', off, p)] = clamp(v, 0, 127); };
        if (pt.on === false) s(3, 127); else if (layered) s(3, 0); else if (typeof pt.channel === 'number') s(3, pt.channel & 15); // the parts a keyboard plays together: one channel
        if (pt.level !== undefined) s(9, fromUnit(pt.level)); if (typeof pt.pan === 'number') s(12, clamp(64 + 63 * pt.pan, 1, 127)); if (typeof pt.transpose === 'number') s(6, clamp(64 + pt.transpose, 40, 88));
        if (typeof pt.low === 'number') s(13, pt.low); if (typeof pt.high === 'number') s(14, pt.high); if (typeof pt.velLow === 'number') s(41, Math.max(1, pt.velLow)); if (typeof pt.velHigh === 'number') s(42, Math.max(1, pt.velHigh));
        if (pt.reverb !== undefined) s(16, fromUnit(pt.reverb)); if (pt.chorus !== undefined) s(15, fromUnit(pt.chorus));
      });
      if (parts.length) { r.mapped.push(`${Math.min(parts.length, PARTS)} part(s): channel, volume, pan, transpose, limits`); r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply)'); }
      if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
      return { data: d, report: tidy(r) };
    },
  };
  return { category, voice, drum, performance };
}

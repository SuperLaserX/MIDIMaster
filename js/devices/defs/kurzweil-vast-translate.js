// PC3 programs and setups <-> the shared synth model (core/mainlib/common.js). A layer is an oscillator (its keymap) through the
// functions of its algorithm and its volume, so the layers that share layer 1's keys become oscillators, the waves its functions add
// further ones, layer 1's first filter function the filter, AMPENV and ENV2 the envelopes. Amounts are read from the unit's own texts;
// the maker's names for waves, filters and shapes are the K2000's, so its other units meet this one here. The whole program goes along
// in `extra`.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { canonicalOf } from '../../core/mainlib/aliases.js';
import { tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported, ownFeature, ownSynthWaves, romSynthWave, featureChoice, clamp } from './translate-helpers.js';

/** D: the unit's data; M, X: its model and its parameters; family: whose objects these are; zoneProgram: where a zone has its program; isFm(d, l): whether
 *  the layer at l is an FM voice in place of a keymap; setupFamily: another name for its setups, when the programs have the numbers of others;
 *  byName: the units of that family have their factory programs in different orders. */
export function vastTranslators({ D, M, X, family = 'kurzweil-pc3', setupFamily = `${family}-setup`, zoneProgram = 0x4b8, isFm = () => false, setupWord = 'setup', byName = false }) {
const { HEAD, P, S, T, readObject, objectForm, layerAt, layersOf, zoneAt, zonesOf, isKb3, nameOf, setName, s16, s8, u16, put16, slotOf } = M;
const { FACTORY, textOf, algorithmOf, putFunction, blockAfter } = X;
const FAMILY = family, NAMING = 'kurzweil-k2000';
const u01 = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x)), num = (x, d) => (Number.isFinite(x) ? x : d);
const MAX_MS = 60000, msToUnit = (ms) => (ms > 0 ? Math.min(1, Math.log1p(ms / 10) / Math.log1p(MAX_MS / 10)) : 0), unitToMs = (u) => 10 * Math.expm1(u01(num(u, 0)) * Math.log1p(MAX_MS / 10));
const MAX_HZ = 25, hzToUnit = (hz) => (hz > 0 ? Math.min(1, Math.log1p(hz * 4) / Math.log1p(MAX_HZ * 4)) : 0), unitToHz = (u) => Math.expm1(u01(num(u, 0)) * Math.log1p(MAX_HZ * 4)) / 4;
const FREQ_CENTS = 10800, SLOT = [0xa2, 0xb8, 0xce, 0xe4, 0xfa];
const SOURCES = D.TEXTS[11][1].split('|'), SRC = { LFO1: SOURCES.indexOf('LFO1'), ENV2: SOURCES.indexOf('ENV2') };
/** Filter functions: the K2000's name of each, its slope, and an algorithm it fits into with nothing else in it. */
const FILTERS = { 2: ['2POLE LOWPASS', 12, 1, 2], 15: ['LOPASS', 6, 2, 1], 65: ['4POLE LOPASS W/SEP', 24, 5, 4], 109: ['4POLE LOPASS W/SEP', 24, 5, 4], 16: ['HIPASS', 6, 2, 1], 67: ['HIPAS2', 12, 1, 2], 69: ['4POLE HIPASS W/SEP', 24, 5, 4], 3: ['BANDPASS FILT', 12, 1, 2], 4: ['NOTCH FILTER', 12, 1, 2] };
const RESONANT = { 2: 24, 65: 24, 67: 24, 69: 24, 109: 12 }; // full resonance in dB: beyond the filters' useful range they only whistle
const OFFERED = [[2, '2POLE LOWPASS'], [109, '4POLE LOPASS W/SEP'], [15, 'LOPASS'], [67, 'HIPAS2'], [69, '4POLE HIPASS W/SEP'], [16, 'HIPASS'], [3, 'BANDPASS FILT'], [4, 'NOTCH FILTER']];
const WAVES = { 64: 'sine', 66: 'sine', 70: 'sine', 115: 'sine', 72: 'saw', 73: 'saw', 74: 'saw', 116: 'saw', 83: 'square', 97: 'square', 84: 'pulse', 100: 'pulse', 110: 'supersaw', 113: 'supersaw' };
const KM = Array.from({ length: Math.max(...FACTORY[T.KEYMAP].keys()) + 1 }, (_, i) => FACTORY[T.KEYMAP].get(i) ?? '');
const alike = (name) => (name === 'Sawtooth Wave' ? 'Sawtooth' : name), KA = KM.map(alike);

const amount = (disp, v) => { const m = /-?\d*\.?\d+(?=[a-z%/]*$)/i.exec(textOf(disp, v).replace(/\s/g, '')); return m ? Number(m[0]) : 0; };
const tables = new Map();
/** The value of a display whose text is nearest to an amount. */
function nearest(disp, lo, hi, target) {
  const key = `${disp}:${lo}:${hi}`;
  if (!tables.has(key)) tables.set(key, Array.from({ length: hi - lo + 1 }, (_, i) => amount(disp, lo + i)));
  const all = tables.get(key); let best = 0;
  all.forEach((x, i) => { if (Math.abs(x - target) < Math.abs(all[best] - target)) best = i; });
  return lo + best;
}
const envOf = (d, a) => { const t = (i) => amount(20, d[a + 2 + 2 * i]) * 1000; return { attack: msToUnit(t(0) + t(1) + t(2)), decay: msToUnit(t(3)), sustain: u01(s8(d[a + 7]) / 100), release: msToUnit(t(4) + t(5) + t(6)) }; };
function putEnv(d, a, e, amp) {
  [unitToMs(e.attack), 0, 0, unitToMs(e.decay), unitToMs(e.release), 0, 0].forEach((ms, i) => { d[a + 2 + 2 * i] = nearest(20, 0, 255, ms / 1000); });
  [100, 100, 100, Math.round(u01(num(e.sustain, 1)) * 100), 0, 0].forEach((v, i) => { d[a + 1 + 2 * i] = v; });
  if (!amp) d[a + 13] = 0;
  d[a] = 0;
}
/** The blocks of a layer in use: [{block, fn}]. */
const functionsOf = (d, l) => (D.ALGS[algorithmOf(d, l)] ?? []).map(([block]) => ({ block, fn: d[l + SLOT[block] + 1] })).filter(({ fn }) => fn && fn !== 60);

function pc3Translator({ init, initSetup, newLayer, newZone }) {
  const whole = (d) => objectForm(T.PROGRAM, d);
  function toCommon(d) {
    const keys = (n) => [d[layerAt(n) + 2], d[layerAt(n) + 3]], [lo, hi] = keys(0), l = layerAt(0), kb3 = isKb3(d);
    const layers = Array.from({ length: layersOf(d) }, (_, n) => n).filter((n) => { const [a, b] = keys(n); return n === 0 || Math.min(b, hi) - Math.max(a, lo) >= (hi - lo) / 2; });
    const osc = [];
    for (const n of layers) {
      const a = layerAt(n), id = u16(d, a + 0x8e), name = KM[id], coarse = kb3 ? 0 : s8(d[a + 0x84]) + s8(d[a + 0x94]), fine = s8(d[a + 0x85]) + s8(d[a + 0x95]);
      if (isFm(d, a)) osc.push({ wave: 'sine', coarse, fine });
      else if (id > 0) osc.push({ wave: name ? ownFeature('osc-wave', alike(name), NAMING) || `rom:${name}` : `pc3-keymap:${id}`, coarse, fine });
      if (!kb3) for (const { block, fn } of functionsOf(d, a)) if (WAVES[fn]) osc.push({ wave: WAVES[fn], coarse: coarse + s8(d[a + SLOT[block] + 2]), fine });
    }
    if (!osc.length) osc.push({ wave: 'pc3-keymap:0', coarse: 0, fine: 0 });
    const filter = {}, found = kb3 ? null : functionsOf(d, l).find(({ fn }) => FILTERS[fn]);
    if (found) {
      const { block, fn } = found, a = l + SLOT[block], [name, slope] = FILTERS[fn], src = d[a + 6], depth = u01(amount(55, s8(d[a + 7])) / FREQ_CENTS, -1, 1);
      filter.type = canonicalOf('filter-type', name, NAMING); filter.slope = slope; filter.cutoff = u01((s8(d[a + 2]) + 48) / 127); filter.keyTrack = u01(amount(54, s8(d[a + 4])) / 100, -1, 1);
      if (src === SRC.ENV2) filter.envDepth = depth;
      if (src === SRC.LFO1) filter.lfo1 = depth;
      if (RESONANT[fn]) filter.resonance = u01(s8(d[l + SLOT[blockAfter(block, 1)] + 2]) / 2 / RESONANT[fn]);
      filter.env = envOf(d, l + 0x63);
    }
    const pitch = {}, depth = u01(amount(53, s8(d[l + 0x99])) / 1200, -1, 1);
    if (d[l + 0x98] === SRC.LFO1) pitch.lfo1 = depth;
    if (d[l + 0x98] === SRC.ENV2) pitch.envDepth = depth;
    const lfo = [0x2a, d[HEAD + P.FLAGS] & 4 ? HEAD + 0x4c - l : 0x30].map((o) => { const v = d[l + o + 4], i = SHAPE.indexOf(v), name = i < 0 ? 'Sine' : textOf(26, i); return { wave: canonicalOf('lfo-wave', name, NAMING) || (name === 'None' ? 'sine' : `pc3-lfo:${name}`), rate: hzToUnit(d[l + o + 1] > 184 ? 2 : amount(7, d[l + o + 1])) }; });
    const natural = !!(d[l + 0x3e] & 1), flags = d[HEAD + P.FLAGS], rate = amount(40, d[HEAD + 0x2b]), bend = (o, disp) => Math.min(24, Math.abs(Math.round(amount(disp, s8(d[HEAD + o])) / 100)));
    return {
      model: COMMON_MODEL, kind: 'program', voice: { mode: flags & 1 ? 'mono' : 'poly', portamento: { on: !!(flags & 2), time: rate ? u01(1 - Math.log(rate) / Math.log(3000)) : 0.5 }, bendUp: bend(0x2a, 53), bendDown: bend(0x3a, 139) },
      osc, pitch, filter, amp: { env: natural ? { attack: 0, decay: 0, sustain: 1, release: 0.1 } : envOf(d, l + 0x53), pan: 'off' }, lfo,
      extra: { family: FAMILY, program: toBase64(whole(d)), match: hashBytes(whole(d)), ...(natural ? { naturalEnvelope: true } : {}) },
    };
  }

  function fromCommon(c, base = null) {
    const r = emptyReport(), named = (d) => { d.set((base ?? init()).subarray(0, HEAD), 0); return d; };
    if (c?.extra?.family === FAMILY && c.extra.program) {
      const d = readObject(T.PROGRAM, fromBase64(c.extra.program));
      if (d) {
        const gone = Array.from({ length: isKb3(d) ? 0 : layersOf(d) }, (_, n) => (isFm(d, layerAt(n)) ? 0 : u16(d, layerAt(n) + 0x8e))).filter((id) => id > 0 && id < P.USER_IDS && !KM[id]);
        const chains = [0x59, 0x65, 0x71].map((o) => u16(d, HEAD + o)).filter((id) => id > 0 && id < P.USER_IDS && !FACTORY[T.CHAIN].has(id));
        const missing = (what, ids) => { const all = [...new Set(ids)]; return all.length ? [`${what} ${all.join(', ')}: this unit does not have ${all.length > 1 ? 'them' : 'it'}`] : []; };
        const algs = Array.from({ length: isKb3(d) ? 0 : layersOf(d) }, (_, n) => algorithmOf(d, layerAt(n))).filter((a) => a > 138 && !D.ALGS[a]); // (the newer units have more)
        const dropped = [...missing('Keymap', gone), ...missing('Algorithm', algs), ...missing('Effects Chain', chains)];
        return { data: named(d), report: { ...r, mapped: ['the whole program'], ...(dropped.length ? { dropped } : {}) }, choices: [] };
      }
    }
    const choices = [], d = named(init()), used = (c?.osc || []).filter((o) => o && o.on !== false && o.level !== 0);
    if (!used.length) used.push({ wave: 'saw' });
    if (used.length > P.LAYERS) r.dropped.push(`${used.splice(P.LAYERS).length} oscillator(s) beyond ${P.LAYERS} layers`);
    const each = (dd, f) => used.forEach((_, n) => f(layerAt(n), n));
    d[HEAD + P.COUNT] = used.length; each(d, (l) => newLayer(d, l));
    if (used.length > 1) r.mapped.push(`${used.length} oscillators as ${used.length} layers`);
    const v = c?.voice || {}, F = HEAD + P.FLAGS;
    if (v.mode) { d[F] = (d[F] & ~1) | (v.mode === 'poly' ? 0 : 1); r.mapped.push('Monophonic'); if (v.mode === 'unison') r.approximated.push('Unison → Monophonic'); }
    if (v.portamento) { d[F] = (d[F] & ~2) | (v.portamento.on ? 2 : 0); d[HEAD + 0x2b] = nearest(40, 0, 127, Math.exp((1 - u01(num(v.portamento.time, 0.5))) * Math.log(3000))); r.mapped.push('Portamento'); }
    if (v.bendUp !== undefined) { d[HEAD + 0x2a] = nearest(53, 0, 123, Math.abs(v.bendUp) * 100); r.mapped.push('Bend up'); }
    if (v.bendDown !== undefined) { const up = nearest(53, 0, 123, Math.abs(v.bendDown) * 100); d[HEAD + 0x3a] = up; r.mapped.push('Bend down'); }
    const waves = ownSynthWaves(NAMING, KA), options = waves.map(([i, n]) => [i, `${i} ${n}`]);
    const keymapFor = (o, n) => {
      const w = String(o.wave || 'saw'), what = used.length > 1 ? `Layer ${n + 1} keymap` : 'Keymap', rom = /^rom:(.*)$/.exec(w);
      if (rom) { const i = nearestName(rom[1], KM); if (i > 0) { if (KM[i] !== rom[1]) r.approximated.push(`${what} ${rom[1]} → ${i} ${KM[i]}`); else r.mapped.push(what); return i; } }
      const own = /^pc3-keymap:(\d+)$/.exec(w); if (own) { r.mapped.push(what); return Number(own[1]); }
      const plain = !/^[\w-]+:/.test(w), sw = romSynthWave(plain ? w : 'saw', NAMING, KA, waves[0]?.[1] ?? KM[1]);
      if (sw.exact && plain) { r.mapped.push(what); return sw.index; }
      const list = options.some(([i]) => i === sw.index) ? options : [...options, [sw.index, `${sw.index} ${sw.name}`]];
      const ch = featureChoice(what, 'osc-wave', w, list, sw.index, { apply: (dd, value, first) => put16(dd, layerAt(n) + 0x8e, value ?? u16(first, layerAt(0) + 0x8e)) });
      r.approximated.push(`${what} ${ch.wanted} → ${sw.index} ${sw.name}`); choices.push(ch);
      return sw.index;
    };
    const f = c?.filter || {};
    const setFilter = (dd, fn) => each(dd, (l) => {
      const alg = FILTERS[fn]?.[2] ?? 1;
      dd[l + 0x9e] = 0; dd[l + 0xa0] = alg;
      for (const [block, wide] of D.ALGS[alg]) putFunction(dd, l, block, 60, wide);
      if (FILTERS[fn]) putFunction(dd, l, 0, fn, FILTERS[fn][3]);
    });
    let fn = null;
    if (f.type) {
      const want = f.slope ?? 12, feats = [...optionFeatures('filter-type', OFFERED, NAMING)].sort((a, b) => Math.abs(FILTERS[a.value][1] - want) - Math.abs(FILTERS[b.value][1] - want));
      fn = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats, 'lpf', { apply: (dd, value, first) => { if (value !== null) setFilter(dd, value); else setFilter(dd, d[layerAt(0) + SLOT[0] + 1]); } });
      setFilter(d, fn);
      if (f.slope && f.slope !== FILTERS[fn][1]) r.approximated.push(`Filter slope ${f.slope} dB → ${FILTERS[fn][1]} dB`);
    }
    const shapes = SHAPE.map((x, i) => [x, textOf(26, i)]).filter(([, n]) => !/\+|\/|None/.test(n));
    const shape = [0x2a, 0x30].map((o, k) => { const w = c?.lfo?.[k]?.wave; return w ? placeFeatureReported(r, choices, `LFO ${k + 1} shape`, 'lfo-wave', w, optionFeatures('lfo-wave', shapes, NAMING), 'triangle', { apply: (dd, value, first) => each(dd, (l) => { dd[l + o + 4] = value ?? first[layerAt(0) + o + 4]; }) }) : null; });
    each(d, (l, n) => {
      const o = used[n];
      put16(d, l + 0x8e, keymapFor(o, n));
      if (typeof o.coarse === 'number') d[l + 0x94] = clamp(o.coarse, -60, 60) & 255; else if (o.coarse) r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → 0ST`);
      if (o.fine) d[l + 0x95] = clamp(o.fine, -100, 100) & 255;
      if (o.coarse || o.fine) r.mapped.push(`Oscillator ${n + 1} pitch`);
      if (o.sync) r.dropped.push(`Oscillator ${n + 1} sync`);
      if (c?.amp?.env) { putEnv(d, l + 0x53, c.amp.env, true); d[l + 0x3e] &= ~1; r.mapped.push('Amp envelope (AMPENV)'); } else d[l + 0x3e] |= 1;
      if (f.env) { putEnv(d, l + 0x63, f.env, false); r.mapped.push('Filter envelope (ENV2)'); }
      if (fn !== null) {
        const a = l + SLOT[0];
        if (f.cutoff !== undefined) { d[a + 2] = Math.round(-48 + u01(f.cutoff) * 127) & 255; r.mapped.push('Cutoff'); }
        if (f.keyTrack !== undefined) { d[a + 4] = nearest(54, -125, 125, u01(f.keyTrack, -1, 1) * 100) & 255; r.mapped.push('Filter key tracking'); }
        const by = f.env && f.envDepth ? [SRC.ENV2, f.envDepth, 'Filter envelope depth'] : f.lfo1 ? [SRC.LFO1, f.lfo1, 'Filter LFO depth'] : null;
        if (by) { d[a + 6] = by[0]; d[a + 7] = nearest(55, -127, 127, u01(by[1], -1, 1) * FREQ_CENTS) & 255; r.mapped.push(by[2]); }
        if (f.resonance !== undefined && RESONANT[fn]) { d[l + SLOT[1] + 2] = Math.round(u01(f.resonance) * 2 * RESONANT[fn]); r.mapped.push('Resonance'); } else if (f.resonance) r.dropped.push('Resonance (this filter has none)');
      }
      [0x2a, 0x30].forEach((at, k) => { const x = c?.lfo?.[k]; if (!x) return; if (shape[k] !== null) d[l + at + 4] = shape[k]; if (x.rate !== undefined) { d[l + at] = 0; d[l + at + 1] = d[l + at + 2] = nearest(7, 0, 181, unitToHz(x.rate)); r.mapped.push(`LFO ${k + 1} rate`); } });
      const by = c?.pitch?.lfo1 ? [SRC.LFO1, c.pitch.lfo1, 'Pitch LFO depth'] : c?.pitch?.envDepth && f.env ? [SRC.ENV2, c.pitch.envDepth, 'Pitch envelope depth'] : null;
      if (by) { d[l + 0x98] = by[0]; d[l + 0x99] = nearest(53, -123, 123, u01(by[1], -1, 1) * 1200) & 255; r.mapped.push(by[2]); }
    });
    if (!f.type) r.dropped.push('Filter (the source has none)');
    if ((f.lfo1 && f.env && f.envDepth) || f.lfo2) r.dropped.push('Filter LFO depth');
    if (c?.mix && (c.mix.ring || c.mix.crossMod)) r.dropped.push('Ring / cross modulation');
    if (c?.effects && Object.values(c.effects).some((e) => e && e.level > 0)) r.dropped.push('Effects: choose them here');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------------ setups: up to 16 zones
  const zoneOn = (d, a) => d[a + 2] === 2 || d[a + 2] === 6;
  const setupToCommon = (d) => {
    const parts = Array.from({ length: zonesOf(d) }, (_, z) => { const a = zoneAt(z), id = u16(d, a + zoneProgram); return { on: zoneOn(d, a), channel: d[a + 3] - 1, program: id, name: FACTORY[T.PROGRAM].get(id) ?? `Program ${id}`, transpose: s16(d, a + 0x15), low: d[a + 0x12], high: d[a + 0x13] }; });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: parts.filter((p) => p.on).length > 1 ? 'layer' : 'single', parts, extra: { family: setupFamily, setup: toBase64(objectForm(T.SETUP, d)) } };
  };
  /** Units with the same sounds in another order: a zone's factory program goes by its name. */
  function renumber(s, parts, r) {
    const now = FACTORY[T.PROGRAM], moved = [];
    (parts ?? []).slice(0, zonesOf(s)).forEach((p, z) => {
      if (!p?.name || now.get(p.program) === p.name) return;
      const to = [...now].find(([, n]) => n === p.name)?.[0], a = zoneAt(z);
      if (to === undefined) { if (!/^Program \d+$/.test(p.name)) r.dropped.push(`Zone ${z + 1}'s program ${p.name}: choose one here`); return; }
      put16(s, a + zoneProgram, to); const [b0, i0] = slotOf(p.program), [b1, i1] = slotOf(to); if (u16(s, a + 0x0b) === b0 && s[a + 0x0d] === i0) { put16(s, a + 0x0b, b1); s[a + 0x0d] = i1; }
      moved.push(z + 1);
    });
    if (moved.length) r.mapped.push(`Programs of zone ${moved.join(', ')}, by name`);
  }
  function setupFromCommon(c, base = null) {
    const r = emptyReport(), d = initSetup(), x = c?.extra;
    d.set((base ?? d).subarray(0, HEAD), 0);
    if (x?.family === setupFamily && x.setup) { const s = readObject(T.SETUP, fromBase64(x.setup)); if (s) { s.set(d.subarray(0, HEAD), 0); if (byName) renumber(s, c.parts, r); r.mapped.push(`the whole ${setupWord}`); return { data: s, report: r, choices: [] }; } }
    const parts = (c?.parts || []).slice(0, S.ZONES);
    if (c?.name) setName(d, c.name);
    d[HEAD + S.COUNT] = Math.max(1, parts.length);
    parts.forEach((p, z) => {
      const a = zoneAt(z); newZone(d, z);
      d[a + 2] = p.on === false ? 1 : 2; d[a + 3] = clamp(Number.isFinite(p.channel) && p.channel >= 0 ? p.channel : z, 0, 15) + 1;
      if (Number.isFinite(p.transpose)) put16(d, a + 0x15, clamp(p.transpose, -128, 127));
      if (Number.isFinite(p.low)) d[a + 0x12] = clamp(p.low, 0, 127);
      if (Number.isFinite(p.high)) d[a + 0x13] = clamp(p.high, 0, 127);
    });
    r.mapped.push(`${parts.length || 1} parts as zones: channels, keys and transpose`);
    if (parts.length) r.approximated.push('The zones\' programs: choose them here');
    if ((c?.parts || []).length > S.ZONES) r.dropped.push(`Parts beyond the ${S.ZONES}th`);
    return { data: d, report: r, choices: [] };
  }
  return { toCommon, fromCommon, setupToCommon, setupFromCommon };
}
/** The stored number of each LFO shape, in the order of their texts: there are gaps. */
const SHAPE = [...Array.from({ length: 29 }, (_, i) => i), ...Array.from({ length: 12 }, (_, i) => 40 + i), 54, 55, 58, 59];
return pc3Translator;
}

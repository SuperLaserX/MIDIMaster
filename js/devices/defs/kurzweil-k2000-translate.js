// K2000 program <-> the shared synth model (core/mainlib/common.js), for the Head Library.
//
// A K2000 program is 1-3 layers (K2000 v3), each a keymap (ROM or RAM samples) through a DSP algorithm of
// up to four blocks (filters, oscillators, shapers... and the AMP block) with its own envelopes (AMPENV,
// ENV2, ENV3), LFOs, ASRs and FUNs. Every value is read and written through the K2000 OS's own parameter
// table (fwmodel.js: the Program Editor's pages), and amounts are taken from the texts the K2000 displays
// ("2.00s", "C 4 262Hz", "13.0dB", "40ct/key"), so nothing here keeps its own scale of a K2000 value.
//
// toCommon reads the layers that sound with layer 1 (their key ranges overlap it) as oscillators: the
// keymap (`rom:<name>` from the base ROM list, the alias table's synth waves such as "Sawtooth" -> saw,
// `sample:<Head Library sample id>` for a RAM keymap whose audio the patch carries, else
// `k2000-keymap:<id>`), or the layer's DSP oscillator (SAW, SQUARE, SINE replace the keymap; SAW+, SINE+,
// NOISE+ add an oscillator). Layer 1's first filter function is the filter (type from its name, cutoff
// from its FRQ block, resonance from its RES block, ENV2 or LFO1 depth when its Src1 is one), AMPENV and
// ENV2 the amp and filter envelopes (attack = Att1-3, decay = Dec1, sustain = Dec1 level, release =
// Rel1-3), LFO1 / LFO2 the LFOs. The whole program is kept in `extra` (family "kurzweil-k2000").
//
// fromCommon makes a program from the OS's default program: one layer per oscillator (up to 3) with a base
// ROM keymap (a synth wave keymap for a synth wave, the nearest name for a ROM wave), the filter as a
// 4-pole or 2-pole function (algorithm 1 "3-A" or 2 "2-PA"), AMPENV in User mode, ENV2 on the filter
// frequency, LFO1 (and its depth on pitch). Non-exact keymaps, filter types and LFO shapes are open
// choices (devices/patches.js header). Effects are not translated (the K2000's presets differ by model).

import { Program, TAG } from './kurzweil-k2000-program.js';
import {
  ProgramMap, pageEntries, paramValues, paramRange, formatParam, romName, DSP_FUNCTIONS, algorithmSelectors, algorithmParam,
} from './kurzweil-k2000-fwmodel.js';
import { DEFAULT_PROGRAM } from './kurzweil-k2000-fwparams.js';
import { Keymap } from './kurzweil-k2000-keymap.js';
import { ROM_KEYMAPS, romKeymapName } from './kurzweil-k2000-romkeymaps.js';
import { PG } from './kurzweil-k2000-programpages.js';
import { T } from './kurzweil-k2000-types.js';
import { completeProgram } from './kurzweil-k2000-krz.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { canonicalOf } from '../../core/mainlib/aliases.js';
import {
  tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported, ownFeature, ownSynthWaves, romSynthWave, featureChoice,
} from './translate-helpers.js';

export const FAMILY = 'kurzweil-k2000';
const DEV = 'kurzweil-k2000';
const MAX_LAYERS = 3;
const SRC = { LFO1: 114, LFO2: 116, ENV2: 121, OFF: 0 };

// ------------------------------------------------------------------ data helpers
const hexBytes = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
let template = null;
/** The OS's default program with the complete segment set (one layer). */
export function templateProgram() {
  template ??= completeProgram(hexBytes(DEFAULT_PROGRAM)).data;
  return Uint8Array.from(template);
}

/** A parsed program, completed with the segments the K2000 adds (file programs leave some out). */
function parse(data) {
  try { return new Program(completeProgram(data).data); } catch { return new Program(data); }
}

/** The entry of firmware page `page` at location `loc`, offset `off` (and bit shift `sh`). */
const entryCache = new Map();
function entry(page, loc, off, sh = null, group = null) {
  const k = `${page}:${group}:${loc}:${off}:${sh}`;
  if (!entryCache.has(k)) entryCache.set(k, pageEntries(page, group).find((e) => e.p.loc === loc && e.p.off === off && (sh === null || e.p.sh === sh)) || null);
  return entryCache.get(k);
}

/** The number the K2000 displays for raw value v, in `unit` ("2.00s" -> 2 with unit 's'), or null. */
function shownNumber(p, v, unit) {
  const m = new RegExp(`(-?\\d+(?:\\.\\d+)?)\\s*${unit.replace(/[/]/g, '\\/')}(?![a-z])`, 'i').exec(formatParam(p, v));
  return m ? Number(m[1]) : null;
}

/** The raw value whose displayed number (in `unit`) is nearest `target`. */
function rawForShown(p, target, unit) {
  let best = null;
  let dist = Infinity;
  for (const v of paramValues(p) || []) {
    const x = shownNumber(p, v, unit);
    if (x === null) continue;
    const d = Math.abs(x - target);
    if (d < dist) { dist = d; best = v; }
  }
  return best;
}

// Units of the shared model: times and LFO rates on a log curve (0..1), cutoff on the K2000's own
// frequency range (C 0 16Hz .. G 10 25088Hz, one semitone a step), depths as a share of the range.
const MAX_MS = 60000;
const msToUnit = (ms) => (ms > 0 ? Math.min(1, Math.log1p(ms / 10) / Math.log1p(MAX_MS / 10)) : 0);
const unitToMs = (u) => 10 * Math.expm1(Math.max(0, Math.min(1, u ?? 0)) * Math.log1p(MAX_MS / 10));
const MAX_HZ = 25;
const hzToUnit = (hz) => (hz > 0 ? Math.min(1, Math.log1p(hz * 4) / Math.log1p(MAX_HZ * 4)) : 0);
const unitToHz = (u) => Math.expm1(Math.max(0, Math.min(1, u ?? 0)) * Math.log1p(MAX_HZ * 4)) / 4;
const COARSE_LO = -48; // C 0
const COARSE_SPAN = 127;
const FREQ_CENTS = 10800; // the largest frequency depth the K2000 shows
const clampU = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

// ------------------------------------------------------------------ names
/** Base ROM keymap names by ID (an array, for the alias helpers' lists). */
const KEYMAP_NAMES = Array.from({ length: 200 }, (_, i) => ROM_KEYMAPS[i] || '');
/** LFO shapes (ROM objects 114) by value. */
const LFO_SHAPES = () => Object.entries(romNames(114)).map(([v, n]) => [Number(v), n]);
function romNames(type) {
  const out = {};
  for (let v = 1; v < 256; v++) { const n = romName(type, v); if (n) out[v] = n; }
  return out;
}

// DSP oscillator functions: replace the keymap, or add to it
const OSC_REPLACE = new Set(['SAW', 'SQUARE', 'SINE']);
const OSC_ADD = new Set(['SAW+', 'SINE+', 'NOISE+', 'SW+SHP', 'SW+DST']);
const OSC_WAVE = { SAW: 'saw', 'SAW+': 'saw', 'SW+SHP': 'saw', 'SW+DST': 'saw', SQUARE: 'square', SINE: 'sine', 'SINE+': 'sine', 'NOISE+': 'noise' };
const fname = (code) => String(DSP_FUNCTIONS[code]?.name || '').replace(/\s+/g, ' ').trim();
const slopeOf = (name) => (/4POLE/.test(name) ? 24 : /2POLE|LOPAS2|LP2RES|HIPAS2|BAND2|NOTCH2|BANDPASS|NOTCH FILTER/.test(name) ? 12 : 6);

// ------------------------------------------------------------------ program -> shared model
/**
 * The shared model of a K2000 program. ctx: {names(type, id) -> name (RAM objects), ram: Set of RAM
 * keymap IDs the patch carries, sampleOf(keymapId) -> a Head Library sample id or null}.
 */
export function programToCommon(data, ctx = {}) {
  const prog = parse(data);
  const map = new ProgramMap(prog);
  const val = (page, loc, off, L, sh = null) => { const e = entry(page, loc, off, sh); return e ? map.read(e.p, L) : null; };
  const num = (page, loc, off, L, unit, sh = null) => {
    const e = entry(page, loc, off, sh);
    const v = e ? map.read(e.p, L) : null;
    return v === null ? null : shownNumber(e.p, v, unit);
  };

  // which layers sound with layer 1 (overlapping key ranges) count as oscillators
  const range = (L) => [val(PG.LAYER, 0x108, 4, L) ?? 0, val(PG.LAYER, 0x108, 5, L) ?? 127];
  const [lo1, hi1] = range(0);
  const layers = prog.layers.map((_, L) => L).filter((L) => { const [lo, hi] = range(L); return L === 0 || (Math.min(hi, hi1) - Math.max(lo, lo1)) >= (hi1 - lo1) / 2; });

  const keymapWave = (L) => {
    const id = val(PG.KEYMAP, 0x11f, 12, L);
    if (!id) return null;
    if (ctx.ram?.has(id)) {
      const s = ctx.sampleOf?.(id);
      return s ? `sample:${s}` : `k2000-keymap:${id}`;
    }
    const name = ctx.names?.(T.KEYMAP, id) ?? romKeymapName(id);
    if (!name) return `k2000-keymap:${id}`;
    if (name === 'Silence') return null;
    return ownFeature('osc-wave', name, DEV) || `rom:${name}`;
  };
  const blockPitch = (L, b) => {
    const pe = pageEntries(b.page, b.group);
    const at = (off, unit) => { const e = pe.find((x) => x.p.off === off); const v = e ? map.read(e.p, L, b.block) : null; return v === null ? 0 : shownNumber(e.p, v, unit) ?? 0; };
    return { coarse: at(2, 'ST'), fine: at(3, 'ct') };
  };
  const osc = [];
  for (const L of layers) {
    const coarse = (num(PG.PITCH, 0x11f, 18, L, 'ST') ?? 0) + (num(PG.KEYMAP, 0x11f, 2, L, 'ST') ?? 0);
    const fine = num(PG.PITCH, 0x11f, 19, L, 'ct') ?? 0;
    const blocks = map.dspBlocks(L).filter((b) => b.block === b.start);
    const dsp = blocks.map((b) => ({ ...b, fn: fname(b.code) })).filter((b) => OSC_WAVE[b.fn]);
    const replace = dsp.find((b) => OSC_REPLACE.has(b.fn));
    if (replace) {
      const bp = blockPitch(L, replace);
      osc.push({ wave: OSC_WAVE[replace.fn], coarse: coarse + bp.coarse, fine: fine + bp.fine });
    } else {
      const w = keymapWave(L);
      if (w) osc.push({ wave: w, coarse, fine });
    }
    for (const b of dsp.filter((x) => OSC_ADD.has(x.fn))) {
      const bp = blockPitch(L, b);
      osc.push({ wave: OSC_WAVE[b.fn], coarse: b.fn === 'NOISE+' ? 0 : coarse + bp.coarse, fine: b.fn === 'NOISE+' ? 0 : fine + bp.fine });
    }
  }
  if (!osc.length) osc.push({ wave: 'k2000-keymap:0', coarse: 0, fine: 0 });

  // envelopes: attack = Att1-3, decay = Dec1, sustain = Dec1 level, release = Rel1-3
  const envOf = (page, loc, L) => {
    const t = (off) => (num(page, loc, off, L, 's') ?? 0) * 1000;
    return {
      attack: msToUnit(t(3) + t(5) + t(7)), decay: msToUnit(t(9)),
      sustain: clampU((num(page, loc, 8, L, '%') ?? 100) / 100), release: msToUnit(t(11) + t(13) + t(15)),
    };
  };
  const natural = val(PG.AMPENV, 0x112, 2, 0) === 1;

  // filter: layer 1's first function with a filter type
  const filter = {};
  const blocks1 = map.dspBlocks(0);
  const fb = blocks1.find((b) => b.block === b.start && canonicalOf('filter-type', fname(b.code), DEV));
  if (fb) {
    const fn = fname(fb.code);
    filter.type = canonicalOf('filter-type', fn, DEV);
    filter.slope = slopeOf(fn);
    const frq = pageEntries(fb.page, fb.group);
    const at = (es, off, block) => { const e = es.find((x) => x.p.off === off); return e ? { e, v: map.read(e.p, 0, block) } : null; };
    const co = at(frq, 2, fb.block);
    if (co && co.v !== null) filter.cutoff = clampU((co.v - COARSE_LO) / COARSE_SPAN);
    const kt = at(frq, 4, fb.block);
    if (kt && kt.v !== null) filter.keyTrack = clampU((shownNumber(kt.e.p, kt.v, 'ct/key') ?? 0) / 100, -1, 1);
    const src = at(frq, 6, fb.block);
    const dep = at(frq, 7, fb.block);
    const depth = dep && dep.v !== null ? clampU((shownNumber(dep.e.p, dep.v, 'ct') ?? 0) / FREQ_CENTS, -1, 1) : 0;
    if (src?.v === SRC.ENV2) filter.envDepth = depth;
    if (src?.v === SRC.LFO1) filter.lfo1 = depth;
    const res = blocks1.find((b) => b.start === fb.block && b.block !== fb.block && /RES/.test(b.label));
    if (res) {
      const r = at(pageEntries(res.page, res.group), 2, res.block);
      const db = r && r.v !== null ? shownNumber(r.e.p, r.v, 'dB') : null;
      const top = r ? shownNumber(r.e.p, paramRange(r.e.p).max, 'dB') : null;
      if (db !== null && top) filter.resonance = clampU(db / top);
    }
    filter.env = envOf(PG.ENV2, 0x110, 0);
  }

  // pitch: PITCH Src1 = LFO1 or ENV2 with its depth
  const pitch = {};
  const psrc = val(PG.PITCH, 0x11f, 22, 0);
  const pdep = (num(PG.PITCH, 0x11f, 23, 0, 'ct') ?? 0) / 1200;
  if (psrc === SRC.LFO1) pitch.lfo1 = clampU(pdep, -1, 1);
  if (psrc === SRC.ENV2) pitch.envDepth = clampU(pdep, -1, 1);

  const lfo = [0x109, 0x10a].map((loc) => {
    const shape = val(PG.LFO, loc, 6, 0);
    const name = shape ? romName(114, shape) : null;
    return { wave: (name && canonicalOf('lfo-wave', name, DEV)) || (name ? `k2000-lfo:${name}` : 'sine'), rate: hzToUnit(num(PG.LFO, loc, 3, 0, 'Hz') ?? 0) };
  });

  const bend = num(PG.COMMON, 0x107, 4, null, 'ct') ?? 200;
  const rate = num(PG.COMMON, 0x107, 5, null, 'key/s');
  const completed = (() => { try { return completeProgram(data).data; } catch { return Uint8Array.from(data); } })();
  return {
    model: COMMON_MODEL, kind: 'program',
    voice: {
      mode: val(PG.COMMON, 0x107, 3, null, 0) ? 'mono' : 'poly',
      portamento: { on: !!val(PG.COMMON, 0x107, 3, null, 1), time: rate ? clampU(1 - Math.log(rate) / Math.log(3000)) : 0.5 },
      bendUp: Math.round(bend / 100), bendDown: Math.round(bend / 100),
    },
    osc,
    pitch,
    filter,
    amp: { env: natural ? { attack: 0, decay: 0, sustain: 1, release: 0.1 } : envOf(PG.AMPENV, 0x10f, 0), pan: 'off' },
    lfo,
    extra: { family: FAMILY, model: DEV, program: toBase64(Uint8Array.from(data)), match: hashBytes(completed), ...(natural ? { naturalEnvelope: true } : {}) },
  };
}

// ------------------------------------------------------------------ shared model -> program
/** A program with `n` copies of layer 1 (the header's layer count set). */
function withLayers(data, n) {
  const p = new Program(data);
  const L = p.layers[0];
  const start = L.segments[0].offset;
  const last = L.segments[L.segments.length - 1];
  const layer = data.slice(start, last.offset + last.length);
  const out = new Uint8Array(data.length + layer.length * (n - 1));
  const end = last.offset + last.length;
  out.set(data.subarray(0, end));
  for (let i = 1; i < n; i++) out.set(layer, end + layer.length * (i - 1));
  out.set(data.subarray(end), end + layer.length * (n - 1));
  const pg = p.common.find((s) => s.tag === TAG.PROGRAM);
  if (pg) out[pg.offset + 2] = n;
  return out;
}

/** Run `fn(map, prog)` on a parsed copy of data and write the result back into data (same length). */
function edit(data, fn) {
  const prog = new Program(data);
  const map = new ProgramMap(prog);
  fn(map, prog);
  data.set(prog.data);
}

// filter functions offered for a shared-model filter, with the algorithm they need
const FILTERS = [[50, '4POLE LOPASS W/SEP'], [2, '2POLE LOWPASS'], [54, '4POLE HIPASS W/SEP'], [3, 'BANDPASS FILT'], [55, 'TWIN PEAKS BANDPASS'], [4, 'NOTCH FILTER'], [56, 'DOUBLE NOTCH W/SEP']];
const algFor = (code) => ((DSP_FUNCTIONS[code]?.width || 1) >= 3 ? 1 : 2);
// starting values of a filter's second and third blocks: resonance 0 dB, width 1 oct, separation 0 ct
const SECOND = { RES: [0, 'dB'], WID: [1, 'oct'], SEP: [0, 'ct'] };

/** Set the filter function `code` in layer L (algorithm 1 or 2, the other blocks kept where allowed). */
function setFilterFunction(map, L, code) {
  const alg = algFor(code);
  const ap = algorithmParam(alg);
  if (ap) map.write(ap, L, null, alg);
  for (const { block, p } of algorithmSelectors(alg)) {
    const allowed = paramValues(p) || [];
    const cur = map.read(p, L, block);
    const v = block === 1 ? code : allowed.includes(cur) ? cur : allowed[0];
    if (v !== undefined) map.write(p, L, block, v);
  }
  for (const b of map.dspBlocks(L)) {
    if (b.block === b.start || !b.page) continue;
    const s = SECOND[String(b.label).trim()];
    const e = pageEntries(b.page, b.group).find((x) => x.p.off === 2);
    if (!s || !e) continue;
    const raw = rawForShown(e.p, s[0], s[1]);
    if (raw !== null) map.write(e.p, L, b.block, raw);
  }
}

/** shared model -> {data, report, choices}; base: ignored (the OS default program is the template). */
export function programFromCommon(c, base = null) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.program) {
    const data = fromBase64(c.extra.program);
    r.mapped.push('the whole program (K2000)');
    return { data, report: r, choices: [] };
  }
  void base;
  const choices = [];
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0);
  if (!oscs.length) oscs.push({ wave: 'saw' });
  if (oscs.length > MAX_LAYERS) r.dropped.push(`${oscs.length - MAX_LAYERS} oscillator(s) beyond ${MAX_LAYERS} layers`);
  const used = oscs.slice(0, MAX_LAYERS);
  const data = withLayers(templateProgram(), used.length);
  if (used.length > 1) r.mapped.push(`${used.length} oscillators as ${used.length} layers`);

  const write = (map, page, loc, off, L, v, sh = null) => { const e = entry(page, loc, off, sh); if (e && v !== null && v !== undefined) map.write(e.p, L, null, v); };
  const writeShown = (map, page, loc, off, L, target, unit, sh = null) => {
    const e = entry(page, loc, off, sh);
    if (!e || target === null || target === undefined || Number.isNaN(target)) return;
    const raw = rawForShown(e.p, target, unit);
    if (raw !== null) map.write(e.p, L, null, raw);
  };
  const keymapE = entry(PG.KEYMAP, 0x11f, 12);

  // ------------------------------------------------------------ keymaps
  const keymapFor = (o, n) => {
    const w = String(o.wave || 'saw');
    const what = used.length > 1 ? `Layer ${n} keymap` : 'Keymap';
    const rom = /^rom:(.*)$/.exec(w);
    if (rom) {
      const i = nearestName(rom[1], KEYMAP_NAMES);
      if (i > 0) {
        if (KEYMAP_NAMES[i] !== rom[1]) r.approximated.push(`${what} ${rom[1]} → ${i} ${KEYMAP_NAMES[i]}`);
        else r.mapped.push(what);
        return i;
      }
    }
    const k2 = /^k2000-keymap:(\d+)$/.exec(w);
    if (k2 && Number(k2[1]) > 0 && Number(k2[1]) < 200) { r.mapped.push(what); return Number(k2[1]); }
    const sw = romSynthWave(/^(rom|sample|k2000-keymap):/.test(w) ? 'saw' : w, DEV, KEYMAP_NAMES, 'Sawtooth');
    if (sw.exact && !/^(rom|sample|k2000-keymap):/.test(w)) { r.mapped.push(what); return sw.index; }
    const options = ownSynthWaves(DEV, KEYMAP_NAMES).map(([i, nm]) => [i, `${i} ${nm}`]);
    if (!options.some(([i]) => i === sw.index)) options.push([sw.index, `${sw.index} ${sw.name}`]);
    const L = n - 1;
    const ch = featureChoice(what, 'osc-wave', w, options, sw.index, {
      apply: (d, value, init) => edit(d, (m) => m.write(keymapE.p, L, null, value ?? new ProgramMap(new Program(init)).read(keymapE.p, 0))),
    });
    r.approximated.push(`${what} ${ch.wanted} → ${sw.index} ${sw.name}`);
    choices.push(ch);
    return sw.index;
  };

  // ------------------------------------------------------------ filter
  const f = c.filter || {};
  let filterCode = null;
  if (f.type) {
    let feats = optionFeatures('filter-type', FILTERS, DEV);
    // the slope asked for first (2-pole for 12 dB, 4-pole otherwise)
    if (f.slope && f.slope <= 12) feats = [...feats.filter((x) => (DSP_FUNCTIONS[x.value]?.width || 1) < 3), ...feats.filter((x) => (DSP_FUNCTIONS[x.value]?.width || 1) >= 3)];
    filterCode = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats, 'lpf', {
      apply: (d, value, init) => edit(d, (m, p) => {
        const code = value ?? new ProgramMap(new Program(init)).blockCode(0, 1);
        for (let L = 0; L < p.layers.length; L++) setFilterFunction(m, L, code);
      }),
    });
  }

  // ------------------------------------------------------------ LFO shapes (the bipolar ones and the steps)
  const shapes = LFO_SHAPES().filter(([, n]) => !n.startsWith('+'));
  const lfoShape = [0x109, 0x10a].map((loc, i) => {
    const wave = c.lfo?.[i]?.wave;
    if (!wave) return null;
    return placeFeatureReported(r, choices, `LFO ${i + 1} shape`, 'lfo-wave', wave, optionFeatures('lfo-wave', shapes, DEV), 'triangle', {
      apply: (d, value, init) => edit(d, (m, p) => {
        const e = entry(PG.LFO, loc, 6);
        for (let L = 0; L < p.layers.length; L++) m.write(e.p, L, null, value ?? new ProgramMap(new Program(init)).read(e.p, 0));
      }),
    });
  });

  edit(data, (map) => {
    // program header: mono, portamento, bend range
    const v = c.voice || {};
    if (v.mode) { write(map, PG.COMMON, 0x107, 3, null, v.mode === 'poly' ? 0 : 1, 0); r.mapped.push('Monophonic'); if (v.mode === 'unison') r.approximated.push('Unison → Monophonic'); }
    if (v.portamento) {
      write(map, PG.COMMON, 0x107, 3, null, v.portamento.on ? 1 : 0, 1);
      writeShown(map, PG.COMMON, 0x107, 5, null, Math.exp((1 - clampU(v.portamento.time ?? 0.5)) * Math.log(3000)), 'key/s');
      r.mapped.push('Portamento');
    }
    if (v.bendUp !== undefined || v.bendDown !== undefined) {
      writeShown(map, PG.COMMON, 0x107, 4, null, Math.max(v.bendUp ?? 0, v.bendDown ?? 0) * 100, 'ct');
      r.mapped.push('Pitch bend range');
      if ((v.bendUp ?? 0) !== (v.bendDown ?? 0)) r.approximated.push('Bend up and down → one range');
    }

    used.forEach((o, L) => {
      const n = L + 1;
      map.write(keymapE.p, L, null, keymapFor(o, n));
      if (typeof o.coarse === 'number') writeShown(map, PG.PITCH, 0x11f, 18, L, o.coarse, 'ST');
      else if (o.coarse) r.approximated.push(`Oscillator ${n} range ${o.coarse} → 0ST`);
      if (o.fine) writeShown(map, PG.PITCH, 0x11f, 19, L, o.fine, 'ct');
      if (o.coarse || o.fine) r.mapped.push(`Oscillator ${n} pitch`);
      if (o.sync) r.dropped.push(`Oscillator ${n} sync`);

      // envelopes: User mode, ADSR into Att1 / Dec1 / Rel1 (the other segments hold the level, zero time)
      write(map, PG.AMPENV, 0x112, 2, L, 0);
      const env = (page, loc, e, what) => {
        if (!e) return;
        writeShown(map, page, loc, 3, L, unitToMs(e.attack) / 1000, 's');
        for (const off of [2, 4, 6]) writeShown(map, page, loc, off, L, 100, '%');
        for (const off of [5, 7, 13, 15]) writeShown(map, page, loc, off, L, 0, 's');
        writeShown(map, page, loc, 9, L, unitToMs(e.decay) / 1000, 's');
        writeShown(map, page, loc, 8, L, clampU(e.sustain ?? 1) * 100, '%');
        writeShown(map, page, loc, 11, L, unitToMs(e.release) / 1000, 's');
        for (const off of [10, 12, 14]) writeShown(map, page, loc, off, L, 0, '%');
        r.mapped.push(what);
      };
      env(PG.AMPENV, 0x10f, c.amp?.env, 'Amp envelope (AMPENV)');
      env(PG.ENV2, 0x110, f.env, 'Filter envelope (ENV2)');

      // filter: function, cutoff, key tracking, resonance, ENV2 depth
      if (filterCode !== null) {
        setFilterFunction(map, L, filterCode);
        const blocks = map.dspBlocks(L);
        const frq = blocks.find((b) => b.block === 1);
        const at = (b, off) => pageEntries(b.page, b.group).find((x) => x.p.off === off);
        if (frq?.page) {
          const co = at(frq, 2);
          if (co && f.cutoff !== undefined) { const { min, max } = paramRange(co.p); map.write(co.p, L, 1, Math.max(min, Math.min(max, Math.round(COARSE_LO + clampU(f.cutoff) * COARSE_SPAN)))); r.mapped.push('Cutoff'); }
          const kt = at(frq, 4);
          if (kt && f.keyTrack !== undefined) { const raw = rawForShown(kt.p, clampU(f.keyTrack, -1, 1) * 100, 'ct/key'); if (raw !== null) map.write(kt.p, L, 1, raw); r.mapped.push('Filter key tracking'); }
          const depth = f.envDepth ?? 0;
          if (f.env && depth) {
            const s1 = at(frq, 6);
            const d1 = at(frq, 7);
            if (s1 && d1) { map.write(s1.p, L, 1, SRC.ENV2); const raw = rawForShown(d1.p, clampU(depth, -1, 1) * FREQ_CENTS, 'ct'); if (raw !== null) map.write(d1.p, L, 1, raw); r.mapped.push('Filter envelope depth'); }
          }
        }
        const res = blocks.find((b) => b.start === 1 && b.block === 2 && /RES/.test(b.label));
        if (res && f.resonance !== undefined) {
          const e = at(res, 2);
          const top = e ? shownNumber(e.p, paramRange(e.p).max, 'dB') : null;
          if (e && top) { const raw = rawForShown(e.p, clampU(f.resonance) * top, 'dB'); if (raw !== null) map.write(e.p, L, 2, raw); r.mapped.push('Resonance'); }
        } else if (f.resonance) r.dropped.push(`Resonance (${FILTERS.find(([x]) => x === filterCode)?.[1]} has none)`);
      }

      // LFO 1 (and LFO 2's rate), pitch modulation by LFO 1
      [0x109, 0x10a].forEach((loc, i) => {
        const l = c.lfo?.[i];
        if (!l) return;
        if (lfoShape[i] !== null) write(map, PG.LFO, loc, 6, L, lfoShape[i]);
        if (l.rate !== undefined) { writeShown(map, PG.LFO, loc, 3, L, unitToHz(l.rate), 'Hz'); r.mapped.push(`LFO ${i + 1} rate`); }
      });
      if (c.pitch?.lfo1) {
        write(map, PG.PITCH, 0x11f, 22, L, SRC.LFO1);
        writeShown(map, PG.PITCH, 0x11f, 23, L, clampU(c.pitch.lfo1, -1, 1) * 1200, 'ct');
        r.mapped.push('Pitch LFO depth');
      }
    });
  });

  if (!f.type) r.dropped.push('Filter (the source has none)');
  if (c.filter?.lfo1 || c.filter?.lfo2) r.dropped.push('Filter LFO depth');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  if (c.amp?.level !== undefined) r.approximated.push('Level at the AMP block\'s 0 dB');
  if (c.mix && (c.mix.ring || c.mix.crossMod)) r.dropped.push('Ring / cross modulation');
  if (c.effects && Object.values(c.effects).some((e) => e && e.level > 0)) r.dropped.push('Effects (the K2000\'s effect presets are not translated)');
  return { data, report: tidy(r), choices };
}

// ------------------------------------------------------------------ the object for patches.js
/**
 * A K2000 program as an "object" for devices/patches.js (objectFromPatch / loadMode): it takes Head
 * Library patches, programs and voices of other instruments through the shared model.
 */
export const K2000_PROGRAM = {
  key: 'program', label: 'Program', patchKinds: ['program'], params: [],
  init: () => templateProgram(),
  toCommon: (data) => programToCommon(data),
  fromCommon: (common, base) => programFromCommon(common, base),
};

/** The sample-holding context of a K2000 Head Library patch's objects (programToCommon's ctx). */
export function patchContext(objs, samples = []) {
  const names = new Map(objs.map((o) => [`${o.type}:${o.id}`, o.name]));
  const ram = new Set(objs.filter((o) => o.type === T.KEYMAP).map((o) => o.id));
  const sampleOf = (kid) => {
    const km = objs.find((o) => o.type === T.KEYMAP && o.id === kid);
    if (!km) return null;
    let refs = [];
    try { refs = [...new Keymap(km.data).referencedSamples()].filter((x) => x > 0); } catch { /* unreadable keymap */ }
    for (const sid of refs) { const s = samples.find((x) => x.soundblock === sid); if (s) return s.id; }
    return null;
  };
  return { names: (type, id) => names.get(`${type}:${id}`) ?? null, ram, sampleOf };
}

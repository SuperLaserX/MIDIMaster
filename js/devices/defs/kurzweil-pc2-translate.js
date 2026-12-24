// PC2 and PC1X programs and setups <-> the shared synth model (core/mainlib/common.js). A layer is an oscillator (its keymap) through
// up to two functions and its volume, so the first layers that share layer 1's keys become oscillators, layer 1's first filter function
// the filter, AMPENV and ENV2 the envelopes. Amounts are read from the units' own texts. The whole program goes along in `extra`: the
// two units take each other's programs as they are, since their formats and keymap numbers agree.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { canonicalOf } from '../../core/mainlib/aliases.js';
import { tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported, ownFeature, ownSynthWaves, romSynthWave, featureChoice, clamp } from './translate-helpers.js';
import { HEAD, P, S, T, readObject, readProgram, programForm, objectForm, layerAt, layersOf, zoneAt, isKb3, nameOf, setName, spec, s16, put16 } from './kurzweil-pc2-model.js';

const FAMILY = 'kurzweil-pc2', NAMING = 'kurzweil-k2000'; // the maker's names for waves and shapes are the K2000's
const u01 = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x)), num = (x, d) => (Number.isFinite(x) ? x : d);
const MAX_MS = 60000, msToUnit = (ms) => (ms > 0 ? Math.min(1, Math.log1p(ms / 10) / Math.log1p(MAX_MS / 10)) : 0), unitToMs = (u) => 10 * Math.expm1(u01(num(u, 0)) * Math.log1p(MAX_MS / 10));
const MAX_HZ = 25, hzToUnit = (hz) => (hz > 0 ? Math.min(1, Math.log1p(hz * 4) / Math.log1p(MAX_HZ * 4)) : 0), unitToHz = (u) => Math.expm1(u01(num(u, 0)) * Math.log1p(MAX_HZ * 4)) / 4;
const FREQ_CENTS = 10800, SRC = { LFO1: 114, ENV2: 121 };
// filter functions: the names the alias table knows, slope, and whether they fill both blocks
const FILTERS = { 2: ['2POLE LOWPASS', 12, true], 5: ['2POLE LOWPASS', 12, true], 3: ['BANDPASS FILT', 12, true], 7: ['BANDPASS FILT', 12, true], 4: ['NOTCH FILTER', 12, true], 9: ['NOTCH FILTER', 12, true], 15: ['LOPASS', 6], 22: ['LOPASS', 6], 16: ['HIPASS', 6], 23: ['HIPASS', 6] };
const AT_START = new Set([5, 7, 9, 22, 23]); // these follow no control while a note sounds
const OFFERED = [[2, '2POLE LOWPASS'], [15, 'LOPASS'], [16, 'HIPASS'], [3, 'BANDPASS FILT'], [4, 'NOTCH FILTER']];

export function pc2Translator({ D, names, unit, init, initSetup }) {
  const { PAGES, LISTS } = D, KM = Array.from({ length: Math.max(...Object.keys(names.KEYMAPS).map(Number)) + 1 }, (_, i) => names.KEYMAPS[i] ?? '');
  const alike = (name) => (name === 'Sawtooth Wave' ? 'Sawtooth' : name), KA = KM.map(alike); // under the name the K2000 has it by
  const row = (page, n) => PAGES[page][n][1], at = (d, page, n, l, base = 0) => { const s = spec(row(page, n), LISTS); return s.get(d, l + base + row(page, n)[1]); };
  const text = (page, n, v) => spec(row(page, n), LISTS).text(v);
  const amount = (page, n, v) => { const m = /-?\d*\.?\d+(?=[a-z%/]*$)/i.exec(text(page, n, v).replace(/\s/g, '')); return m ? Number(m[0]) : 0; };
  const read = (d, page, n, l, base) => amount(page, n, at(d, page, n, l, base));
  const write = (d, page, n, l, target, base = 0) => { const s = spec(row(page, n), LISTS); let best = s.values[0], dist = Infinity; for (const v of s.values) { const x = Math.abs(amount(page, n, v) - target); if (x < dist) { dist = x; best = v; } } s.set(d, l + base + row(page, n)[1], best); };
  const raw = (d, page, n, l, v, base = 0) => spec(row(page, n), LISTS).set(d, l + base + row(page, n)[1], v);
  const F1 = 0xb8, F2 = 0xc8; // the two blocks of a layer: a DSP page's offsets are inside one
  const envOf = (d, page, from, l) => { const t = (i) => read(d, page, from + i, l) * 1000; return { attack: msToUnit(t(0) + t(2) + t(4)), decay: msToUnit(t(6)), sustain: u01(read(d, page, from + 7, l) / 100), release: msToUnit(t(8) + t(10) + t(12)) }; };

  function toCommon(data) {
    const d = data, keys = (n) => [d[layerAt(n) + 4], d[layerAt(n) + 5]], [lo, hi] = keys(0), l = layerAt(0), kb3 = isKb3(d);
    const layers = Array.from({ length: layersOf(d) }, (_, n) => n).filter((n) => { const [a, b] = keys(n); return n === 0 || Math.min(b, hi) - Math.max(a, lo) >= (hi - lo) / 2; });
    const osc = [];
    for (const n of layers) {
      const a = layerAt(n), id = s16(d, a + 0xa4), name = KM[id], coarse = (d[a + 0xaa] << 24 >> 24) + (d[a + 0x9a] << 24 >> 24), fine = (d[a + 0xab] << 24 >> 24) + (d[a + 0x9b] << 24 >> 24);
      if (id > 0) osc.push({ wave: name ? ownFeature('osc-wave', alike(name), NAMING) || `rom:${name}` : `pc2-keymap:${id}`, coarse: kb3 ? 0 : coarse, fine });
      const wide = d[a + 0xb6] === 1; // a sine or a saw a layer adds
      if (!kb3 && wide && d[a + 0xb9] === 64) osc.push({ wave: 'sine', coarse: coarse + (d[a + 0xba] << 24 >> 24), fine });
      else if (!kb3 && !wide) for (const o of [0xb8, 0xc8]) if (d[a + o + 1] === 26 || d[a + o + 1] === 27) osc.push({ wave: 'saw', coarse: coarse + (d[a + o + 2] << 24 >> 24), fine });
    }
    if (!osc.length) osc.push({ wave: 'pc2-keymap:0', coarse: 0, fine: 0 });
    const filter = {}, wide = d[l + 0xb6] === 1, found = kb3 ? null : [[d[l + 0xb9], F1], ...(wide ? [] : [[d[l + 0xc9], F2]])].find(([c]) => FILTERS[c] && !!FILTERS[c][2] === wide);
    if (found) {
      const [code, b] = found, [name, slope] = FILTERS[code];
      filter.type = canonicalOf('filter-type', name, NAMING); filter.slope = slope; filter.cutoff = u01((at(d, 144, 0, l, b) + 48) / 127); filter.keyTrack = u01(read(d, 144, 2, l, b) / 100, -1, 1);
      const src = at(d, 144, 8, l, b), depth = u01(read(d, 144, 9, l, b) / FREQ_CENTS, -1, 1);
      if (src === SRC.ENV2 && !AT_START.has(code)) filter.envDepth = depth;
      if (src === SRC.LFO1 && !AT_START.has(code)) filter.lfo1 = depth;
      if (code === 2 || code === 5) filter.resonance = u01(read(d, 161, 0, l, F2) / 24);
      filter.env = envOf(d, 87, 0, l);
    }
    const pitch = {}, ps = at(d, 85, 8, l), pd = u01(read(d, 85, 9, l) / 1200, -1, 1);
    if (ps === SRC.LFO1) pitch.lfo1 = pd;
    if (ps === SRC.ENV2) pitch.envDepth = pd;
    const lfo = [0, 5].map((i) => { const name = text(90, i + 3, at(d, 90, i + 3, l)); return { wave: canonicalOf('lfo-wave', name, NAMING) || (name === 'None' ? 'sine' : `pc2-lfo:${name}`), rate: hzToUnit(read(d, 90, i, l)) }; });
    const natural = !!(d[l + 0x4a] & 1), bend = Math.round(read(d, 81, 0, HEAD) / 100), rate = read(d, 81, 3, HEAD);
    return {
      model: COMMON_MODEL, kind: 'program', voice: { mode: d[HEAD + 3] & 1 ? 'mono' : 'poly', portamento: { on: !!(d[HEAD + 3] & 2), time: rate ? u01(1 - Math.log(rate) / Math.log(3000)) : 0.5 }, bendUp: bend, bendDown: bend },
      osc, pitch, filter, amp: { env: natural ? { attack: 0, decay: 0, sustain: 1, release: 0.1 } : envOf(d, 86, 2, l), pan: 'off' }, lfo,
      extra: { family: FAMILY, program: toBase64(programForm(d)), match: hashBytes(programForm(d)), ...(natural ? { naturalEnvelope: true } : {}) },
    };
  }

  function fromCommon(c, base = null) {
    const r = emptyReport(), named = (d) => { d.set((base ?? init()).subarray(0, HEAD), 0); return d; };
    if (c?.extra?.family === FAMILY && c.extra.program) {
      const d = readProgram(fromBase64(c.extra.program)), away = [];
      for (let n = 0; n < layersOf(d); n++) for (const o of [0xa4, 0xa0]) { const id = s16(d, layerAt(n) + o); if (id > 0 && !KM[id]) away.push(id); }
      return { data: named(d), report: { ...r, mapped: ['the whole program'], dropped: [...new Set(away)].map((id) => `Keymap ${id}: this unit has none of that number`) }, choices: [] };
    }
    const choices = [], oscs = (c?.osc || []).filter((o) => o && o.on !== false && o.level !== 0), d = named(init());
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > P.LAYERS) r.dropped.push(`${oscs.length - P.LAYERS} oscillator(s) beyond ${P.LAYERS} layers`);
    const used = oscs.slice(0, P.LAYERS), each = (dd, f) => { for (let n = 0; n < used.length; n++) f(layerAt(n), n, dd); };
    d[HEAD + 2] = used.length;
    for (let n = 1; n < used.length; n++) d.copyWithin(layerAt(n), layerAt(0), layerAt(1));
    if (used.length > 1) r.mapped.push(`${used.length} oscillators as ${used.length} layers`);
    const v = c?.voice || {};
    if (v.mode) { d[HEAD + 3] = (d[HEAD + 3] & ~1) | (v.mode === 'poly' ? 0 : 1); r.mapped.push('Monophonic'); if (v.mode === 'unison') r.approximated.push('Unison → Monophonic'); }
    if (v.portamento) { d[HEAD + 3] = (d[HEAD + 3] & ~2) | (v.portamento.on ? 2 : 0); write(d, 81, 3, HEAD, Math.exp((1 - u01(num(v.portamento.time, 0.5))) * Math.log(3000))); r.mapped.push('Portamento'); }
    if (v.bendUp !== undefined || v.bendDown !== undefined) { write(d, 81, 0, HEAD, Math.max(v.bendUp ?? 0, v.bendDown ?? 0) * 100); r.mapped.push('Pitch bend range'); if ((v.bendUp ?? 0) !== (v.bendDown ?? 0)) r.approximated.push('Bend up and down → one range'); }
    const waves = ownSynthWaves(NAMING, KA), options = waves.map(([i, n]) => [i, `${i} ${n}`]);
    const keymapFor = (o, n) => {
      const w = String(o.wave || 'saw'), what = used.length > 1 ? `Layer ${n + 1} keymap` : 'Keymap', rom = /^rom:(.*)$/.exec(w);
      if (rom) { const i = nearestName(rom[1], KM); if (i > 0) { if (KM[i] !== rom[1]) r.approximated.push(`${what} ${rom[1]} → ${i} ${KM[i]}`); else r.mapped.push(what); return i; } }
      const own = /^pc2-keymap:(\d+)$/.exec(w); if (own && KM[own[1]]) { r.mapped.push(what); return Number(own[1]); }
      const plain = !/^[\w-]+:/.test(w), sw = romSynthWave(plain ? w : 'saw', NAMING, KA, waves[0]?.[1] ?? KM[1]);
      if (sw.exact && plain) { r.mapped.push(what); return sw.index; }
      const list = options.some(([i]) => i === sw.index) ? options : [...options, [sw.index, `${sw.index} ${sw.name}`]];
      const ch = featureChoice(what, 'osc-wave', w, list, sw.index, { apply: (dd, value, first) => put16(dd, layerAt(n) + 0xa4, value ?? s16(first, layerAt(0) + 0xa4)) });
      r.approximated.push(`${what} ${ch.wanted} → ${sw.index} ${sw.name}`); choices.push(ch);
      return sw.index;
    };
    const f = c?.filter || {};
    const setFilter = (dd, code) => each(dd, (l) => { const wide = !!FILTERS[code]?.[2]; dd[l + 0xb6] = wide ? 1 : 2; dd[l + 0xb9] = code; if (!wide) dd[l + 0xc9] = 60; });
    let code = null;
    if (f.type) {
      let feats = optionFeatures('filter-type', OFFERED, NAMING);
      if (f.slope && f.slope <= 6) feats = [...feats.filter((x) => !FILTERS[x.value][2]), ...feats.filter((x) => FILTERS[x.value][2])];
      code = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats, 'lpf', { apply: (dd, value, first) => setFilter(dd, value ?? first[layerAt(0) + 0xb9]) });
      setFilter(d, code);
      if (f.slope > 12) r.approximated.push(`Filter slope ${f.slope} dB → ${FILTERS[code][1]} dB`);
    }
    const shapes = spec(row(90, 3), LISTS).values.map((x) => [x, text(90, 3, x)]).filter(([, n]) => !/\+|\/|None/.test(n));
    const shape = [0, 5].map((i, k) => { const w = c?.lfo?.[k]?.wave; return w ? placeFeatureReported(r, choices, `LFO ${k + 1} shape`, 'lfo-wave', w, optionFeatures('lfo-wave', shapes, NAMING), 'triangle', { apply: (dd, value, first) => each(dd, (l) => raw(dd, 90, i + 3, l, value ?? at(first, 90, i + 3, layerAt(0)))) }) : null; });
    each(d, (l, n) => {
      const o = used[n];
      put16(d, l + 0xa4, keymapFor(o, n));
      if (typeof o.coarse === 'number') write(d, 85, 0, l, o.coarse); else if (o.coarse) r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → 0ST`);
      if (o.fine) write(d, 85, 1, l, o.fine);
      if (o.coarse || o.fine) r.mapped.push(`Oscillator ${n + 1} pitch`);
      if (o.sync) r.dropped.push(`Oscillator ${n + 1} sync`);
      const env = (page, from, e, what) => {
        if (!e) return;
        [[0, unitToMs(e.attack)], [2, 0], [4, 0], [6, unitToMs(e.decay)], [8, unitToMs(e.release)], [10, 0], [12, 0]].forEach(([i, ms]) => write(d, page, from + i, l, ms / 1000));
        [[1, 100], [3, 100], [5, 100], [7, u01(num(e.sustain, 1)) * 100], [9, 0], [11, 0]].forEach(([i, p]) => write(d, page, from + i, l, p));
        r.mapped.push(what);
      };
      d[l + 0x4a] &= ~1; env(86, 2, c?.amp?.env, 'Amp envelope (AMPENV)'); if (!c?.amp?.env) d[l + 0x4a] |= 1;
      env(87, 0, f.env, 'Filter envelope (ENV2)');
      if (code !== null) {
        if (f.cutoff !== undefined) { raw(d, 144, 0, l, Math.round(-48 + u01(f.cutoff) * 127), F1); r.mapped.push('Cutoff'); }
        if (f.keyTrack !== undefined) { write(d, 144, 2, l, u01(f.keyTrack, -1, 1) * 100, F1); r.mapped.push('Filter key tracking'); }
        const by = f.env && f.envDepth ? [SRC.ENV2, f.envDepth, 'Filter envelope depth'] : f.lfo1 ? [SRC.LFO1, f.lfo1, 'Filter LFO depth'] : null;
        if (by) { raw(d, 144, 8, l, by[0], F1); write(d, 144, 9, l, u01(by[1], -1, 1) * FREQ_CENTS, F1); r.mapped.push(by[2]); }
        if (code === 2) { if (f.resonance !== undefined) { write(d, 161, 0, l, u01(f.resonance) * 24, F2); r.mapped.push('Resonance'); } }
        else { if (FILTERS[code][2]) write(d, 162, 0, l, 1, F2); if (f.resonance) r.dropped.push('Resonance (this filter has none)'); }
      }
      [0, 5].forEach((i, k) => { const x = c?.lfo?.[k]; if (!x) return; if (shape[k] !== null) raw(d, 90, i + 3, l, shape[k]); if (x.rate !== undefined) { write(d, 90, i, l, unitToHz(x.rate)); write(d, 90, i + 1, l, unitToHz(x.rate)); r.mapped.push(`LFO ${k + 1} rate`); } });
      const by = c?.pitch?.lfo1 ? [SRC.LFO1, c.pitch.lfo1, 'Pitch LFO depth'] : c?.pitch?.envDepth && f.env ? [SRC.ENV2, c.pitch.envDepth, 'Pitch envelope depth'] : null;
      if (by) { raw(d, 85, 8, l, by[0]); write(d, 85, 9, l, u01(by[1], -1, 1) * 1200); r.mapped.push(by[2]); }
    });
    if (!f.type) r.dropped.push('Filter (the source has none)');
    if ((f.lfo1 && f.env && f.envDepth) || f.lfo2) r.dropped.push('Filter LFO depth');
    if (c?.mix && (c.mix.ring || c.mix.crossMod)) r.dropped.push('Ring / cross modulation');
    if (c?.effects && Object.values(c.effects).some((e) => e && e.level > 0)) r.dropped.push('Effects: choose them here');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------------ setups: four zones
  const zoneOn = (d, a) => d[a] === 1 || d[a] === 5;
  const setupToCommon = (d) => ({
    model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: [0, 1, 2, 3].filter((z) => zoneOn(d, zoneAt(z))).length > 1 ? 'layer' : 'single',
    parts: Array.from({ length: S.ZONES }, (_, z) => { const a = zoneAt(z), id = d[a + 9] * 128 + d[a + 10] + 1; return { on: zoneOn(d, a), channel: d[a + 1] - 1, program: id, name: names.PROGRAMS[id] ?? `Program ${id}`, transpose: s16(d, a + 0x12), low: d[a + 0xf], high: d[a + 0x10] }; }),
    extra: { family: `${FAMILY}-setup`, unit, setup: toBase64(objectForm(T.SETUP, d)) },
  });
  function setupFromCommon(c, base = null) {
    const r = emptyReport(), d = initSetup(), x = c?.extra;
    if (x?.family === `${FAMILY}-setup` && x.setup) { const s = readObject(T.SETUP, fromBase64(x.setup), base ?? d); r.mapped.push('the whole setup'); if (x.unit !== unit) r.approximated.push('Program numbers are the other unit\'s'); return { data: s, report: r, choices: [] }; }
    const parts = (c?.parts || []).slice(0, S.ZONES);
    d.set((base ?? d).subarray(0, 20), 0);
    if (c?.name) setName(d, c.name);
    parts.forEach((p, z) => {
      const a = zoneAt(z);
      d[a] = p.on === false ? 2 : 1; d[a + 1] = clamp(Number.isFinite(p.channel) && p.channel >= 0 ? p.channel : z, 0, 15) + 1;
      if (Number.isFinite(p.transpose)) put16(d, a + 0x12, clamp(p.transpose, -127, 127));
      if (Number.isFinite(p.low)) d[a + 0xf] = clamp(p.low, 0, 127);
      if (Number.isFinite(p.high)) d[a + 0x10] = clamp(p.high, 0, 127);
    });
    r.mapped.push(`${parts.length || 1} parts as zones: channels, keys and transpose`);
    if (parts.length) r.approximated.push('The zones\' programs: choose them here');
    if ((c?.parts || []).length > S.ZONES) r.dropped.push('Parts beyond the fourth');
    return { data: d, report: r, choices: [] };
  }
  return { toCommon, fromCommon, setupToCommon, setupFromCommon };
}

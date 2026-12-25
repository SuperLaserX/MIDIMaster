// A patch of the Roland MV-8000 and MV-8800: 15,854 bytes in a patch file (.MV0). Neither unit sends or takes one over MIDI.
//
//   0-43      the values of the patch               15788-  the names of the six pad banks, 11 bytes each
//   44-139    the partial of each key, 21 to 116
//   140-      96 partials of 163 bytes: name, output, four samples (SMT 1-4), filter, amplifier, LFO
// The values are bit fields, the first bit on top (roland-mv8000-data.js). The page shows one partial at a time.
import { COMMON_MODEL, emptyReport, unit as toUnit, bipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { COMMON, PARTIAL, LAYER, COMMON_TEXT, PARTIAL_TEXT, LAYER_TEXT, noteText } from './roland-mv8000-data.js';

export const PATCH = 15854, NAME = 12, PARTIALS = 96, FIRST_KEY = 21, KEYS = 96, LAYERS = 4, FAMILY = 'roland-mv-8000';
const MAP = 44, PARTS = 140, PART = 163, BANKS = 15788, BANK = 11, LAYER_BITS = 210, OFF = 127, NONE = -1;
export const NAME_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 !#$%&'()-@^_`{}~+,.=[]";

export function readBits(d, bit, bits) { let v = 0; for (let i = 0; i < bits; i++, bit++) v = v * 2 + ((d[bit >> 3] >> (7 - (bit & 7))) & 1); return v; }
export function writeBits(d, bit, bits, v) { for (let i = bits - 1; i >= 0; i--) { const b = bit + i, m = 128 >> (b & 7); if (v % 2) d[b >> 3] |= m; else d[b >> 3] &= ~m; v = Math.floor(v / 2); } }
const field = (at, [bit, bits, bias, min, max]) => ({ get: (d) => readBits(d, 8 * at + bit, bits) - bias, set: (d, v) => writeBits(d, 8 * at + bit, bits, clamp(v, min, max) + bias) });
const text = (d, at) => Array.from({ length: NAME }, (_, i) => String.fromCharCode(readBits(d, 8 * at + 7 * i, 7) || 32)).join('').trimEnd();
const putText = (d, at, s) => { if (s === text(d, at)) return; for (let i = 0; i < NAME; i++) writeBits(d, 8 * at + 7 * i, 7, NAME_CHARS.includes(s[i] ?? ' ') ? (s[i] ?? ' ').charCodeAt(0) : 32); };

const partAt = (n) => PARTS + n * PART;
export const nameOf = (d) => text(d, 0), setName = (d, s) => putText(d, 0, s);
export const partialName = (d, n) => text(d, partAt(n)), setPartialName = (d, n, s) => putText(d, partAt(n), s);
export const bankName = (d, n) => text(d, BANKS + n * BANK), setBankName = (d, n, s) => putText(d, BANKS + n * BANK, s);
/** Values of the patch, of a partial (0-95) and of one of its samples (layer 0-3). */
export const common = (d, key) => field(0, COMMON[key]).get(d), setCommon = (d, key, v) => field(0, COMMON[key]).set(d, v);
export const partial = (d, n, key) => field(partAt(n), PARTIAL[key]).get(d), setPartial = (d, n, key, v) => field(partAt(n), PARTIAL[key]).set(d, v);
const shifted = (key, l) => { const [bit, ...more] = LAYER[key]; return [bit + l * LAYER_BITS, ...more]; };
export const layer = (d, n, l, key) => field(partAt(n), shifted(key, l)).get(d), setLayer = (d, n, l, key, v) => field(partAt(n), shifted(key, l)).set(d, v);
/** The partial of a key: 0 to 95, or -1. */
export const keyPartial = (d, key) => { const v = d[MAP + key - FIRST_KEY]; return v >= 128 && v < 128 + PARTIALS ? v - 128 : NONE; };
export const setKeyPartial = (d, key, n) => { d[MAP + key - FIRST_KEY] = n < 0 ? OFF : 128 + n; };
export const place = (n) => `${Math.floor(n / 16) + 1}-${String((n % 16) + 1).padStart(2, '0')}`; // pad bank and pad

/** The patch as the unit makes a new one. */
export function init() {
  const d = new Uint8Array(PATCH), first = (at, T) => { for (const f of Object.values(T)) field(at, f).set(d, f[5]); };
  setName(d, 'Init Patch'); first(0, COMMON); writeBits(d, 106, 3, 4); // (4 is 0: a value that no screen shows)
  d.fill(OFF, MAP, PARTS);
  for (let n = 0; n < PARTIALS; n++) { setPartialName(d, n, 'Init Partial'); first(partAt(n), PARTIAL); for (let l = 0; l < LAYERS; l++) first(partAt(n), Object.fromEntries(Object.keys(LAYER).map((k) => [k, shifted(k, l)]))); }
  for (let b = 0; b < 6; b++) setBankName(d, b, `Bank  ${b + 1}`);
  return d;
}
/** Every sample number that the patch plays: number -> [{ partial, layer }]. */
export function samplesOf(d) { const m = new Map(); for (let n = 0; n < PARTIALS; n++) for (let l = 0; l < LAYERS; l++) { const s = layer(d, n, l, 'smp'); if (s) m.set(s, [...(m.get(s) ?? []), { partial: n, layer: l }]); } return m; }
export const keysOf = (d, n) => Array.from({ length: KEYS }, (_, i) => i + FIRST_KEY).filter((k) => keyPartial(d, k) === n);
/** A whole sample on one of the four places of a partial, as the unit does it: its points and its channels. */
export function useSample(d, n, l, number, s) {
  setLayer(d, n, l, 'smp', number); setLayer(d, n, l, 'on', number ? 1 : 0); setLayer(d, n, l, 'stereo', s?.stereo ? 1 : 0);
  for (const k of ['start', 'loop', 'end']) { setLayer(d, n, l, k, s?.[k] ?? 0); setLayer(d, n, l, `${k}Fine`, 0); }
}
export const copyPartial = (d, from, to) => d.copyWithin(partAt(to), partAt(from), partAt(from) + PART);

// ------------------------------------------------------------------ the parameters of the page
/** shown: { partial } the partial on the page; samples(): the samples of the open file, [{ number, name }]. */
export function patchParams(shown, samples) {
  const params = [], K = Object.fromEntries(Object.entries(COMMON).map(([k, f]) => [k, field(0, f)]));
  const add = (key, label, group, section, help, f, range, more) => params.push({ key, label, group, section, help, size: 1, offset: 0, min: range[3], max: range[4], default: range[5], ...f, ...more });
  for (const [key, label, group, help, more] of COMMON_TEXT) add(key, label, group, 'patch', help, K[key], COMMON[key], more);
  const partials = (d) => Array.from({ length: PARTIALS }, (_, n) => [n, `${place(n)} ${partialName(d, n)}`]), base = partials(init());
  // the partial on the page: a choice of the page, not a value of the patch
  for (const section of ['partial', 'samples', 'filter', 'amp', 'lfo']) params.push({ key: `shown-${section}`, label: 'Partial', group: 'Partial shown', section, help: 'The partial that this page shows. It changes nothing in the patch.', offset: 0, size: 1, min: 0, max: PARTIALS - 1, default: 0, options: base, control: 'select', relayout: true, generator: false, dynamic: (d) => ({ options: partials(d) }), get: () => shown.partial, set: (_, v) => { shown.partial = v; } });
  const now = (key, T, l) => ({ get: (d) => (l === undefined ? partial(d, shown.partial, key) : layer(d, shown.partial, l, key)), set: (d, v) => (l === undefined ? setPartial(d, shown.partial, key, v) : setLayer(d, shown.partial, l, key, v)) });
  for (const [key, label, group, help, more, section] of PARTIAL_TEXT) add(`p-${key}`, label, group, section, help, now(key), PARTIAL[key], more);
  for (let l = 0; l < LAYERS; l++) {
    for (const [key, label, help, more] of LAYER_TEXT) {
      const extra = { ...more };
      if (key === 'smp') extra.dynamic = (d) => { const v = layer(d, shown.partial, l, 'smp'), list = [[0, 'None'], ...samples().map((s) => [s.number, `${s.number} ${s.name}`])]; if (!list.some(([n]) => n === v)) list.push([v, `${v} (not in the file)`]); return { options: list }; };
      if (key === 'smp') { extra.relayout = true; extra.options = [[0, 'None']]; extra.set = (d, v) => { if (v !== layer(d, shown.partial, l, 'smp')) useSample(d, shown.partial, l, v, samples().find((s) => s.number === v)); }; }
      add(`s${l + 1}-${key}`, label, `SMT ${l + 1}`, 'samples', help, now(key, LAYER, l), LAYER[key], { ...extra });
    }
  }
  const map = new Map();
  for (let key = FIRST_KEY; key < FIRST_KEY + KEYS; key++) {
    const p = { key: `key${key}`, label: noteText(key), group: 'Keys', section: 'keys', help: 'The partial that this key plays.', offset: MAP + key - FIRST_KEY, size: 1, min: NONE, max: PARTIALS - 1, default: NONE, options: [[NONE, 'Off'], ...base], control: 'select', dynamic: (d) => ({ options: [[NONE, 'Off'], ...partials(d)] }), get: (d) => keyPartial(d, key), set: (d, v) => setKeyPartial(d, key, v) };
    params.push(p); map.set(key, p);
  }
  return { params, keyParam: (note) => map.get(note) };
}

// ------------------------------------------------------------------ Head Library
const SHAPE = ['sine', 'triangle', 'saw', 'saw', 'square', 'sample-hold', 'triangle', 'triangle'], FILTER = [null, 'lpf', 'bpf', 'hpf'];
export function toCommon(d) {
  const used = [...new Set(Array.from({ length: KEYS }, (_, i) => keyPartial(d, i + FIRST_KEY)))].filter((n) => n >= 0), extra = { family: FAMILY, model: 'mv-8000', memory: toBase64(d), match: hashBytes(d) };
  const waves = (n) => Array.from({ length: LAYERS }, (_, l) => l).filter((l) => layer(d, n, l, 'on') && layer(d, n, l, 'smp')), name = nameOf(d);
  if (used.length > 8) {
    const notes = Array.from({ length: KEYS }, (_, i) => i + FIRST_KEY).filter((k) => keyPartial(d, k) >= 0).map((note) => { const n = keyPartial(d, note), l = waves(n)[0] ?? 0; return { note, wave: `sample:${partialName(d, n)}`, coarse: partial(d, n, 'coarse') + layer(d, n, l, 'coarse'), fine: partial(d, n, 'fine'), level: toUnit(partial(d, n, 'level')), pan: bipolar(partial(d, n, 'pan'), 0, 63), muteGroup: partial(d, n, 'group') }; });
    return { model: COMMON_MODEL, kind: 'rhythm', name, notes, extra };
  }
  const n = used[0] ?? 0, g = (k) => partial(d, n, k), u = (k) => toUnit(g(k)), b = (k) => bipolar(g(k), 0, 63);
  return {
    model: COMMON_MODEL, kind: 'patch', name,
    voice: { mode: common(d, 'mono') ? (common(d, 'legato') ? 'legato' : 'mono') : 'poly', portamento: { on: !!common(d, 'porta'), time: toUnit(common(d, 'portaTime')) }, bendUp: common(d, 'bendUp'), bendDown: -common(d, 'bendDown') },
    osc: waves(n).map((l) => ({ wave: `sample:${partialName(d, n)}`, coarse: common(d, 'coarse') + g('coarse') + layer(d, n, l, 'coarse'), fine: clamp(common(d, 'fine') + g('fine') + layer(d, n, l, 'fine'), -100, 100) })),
    pitch: { lfo1: b('lPitch'), envDepth: b('pDepth') },
    filter: { ...(FILTER[g('fType')] ? { type: FILTER[g('fType')] } : {}), cutoff: g('fType') ? u('cutoff') : 1, resonance: g('fType') ? u('reso') : 0, keyTrack: b('fCutKF'), envDepth: b('fDepth'), lfo1: b('lFilter'), env: { attack: u('fT1'), decay: u('fT3'), sustain: u('fL3'), release: u('fT4') } },
    amp: { level: u('level'), lfo1: b('lAmp'), env: { attack: u('aT1'), decay: u('aT3'), sustain: u('aL3'), release: u('aT4') } },
    lfo: [{ wave: SHAPE[g('lWave')], rate: toUnit(Math.min(127, g('lRate'))), fade: u('lDelay') }], extra,
  };
}
export function fromCommon(c, current) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.memory) { const d = fromBase64(x.memory); if (d.length === PATCH) { r.mapped.push('every setting'); if (samplesOf(d).size) r.dropped.push('the samples: they are in the patch file'); return { data: d, report: r }; } }
  const d = current?.length === PATCH ? Uint8Array.from(current) : init(); setName(d, String(c?.name ?? 'Patch').slice(0, NAME)); r.mapped.push('name');
  if (c?.kind === 'rhythm' || c?.notes) {
    for (let k = FIRST_KEY; k < FIRST_KEY + KEYS; k++) setKeyPartial(d, k, NONE);
    let n = 0;
    for (const s of c.notes ?? []) {
      if (!(s.note >= FIRST_KEY && s.note < FIRST_KEY + KEYS) || n >= PARTIALS) continue;
      setPartialName(d, n, String(s.wave ?? '').replace(/^\w+:/, '').slice(0, NAME) || noteText(s.note)); setKeyPartial(d, s.note, n);
      setPartial(d, n, 'level', 127 * (s.level ?? 1)); setPartial(d, n, 'pan', 63 * (s.pan ?? 0)); setPartial(d, n, 'coarse', Number(s.coarse) || 0); setPartial(d, n, 'fine', Number(s.fine) || 0); setPartial(d, n, 'group', Number(s.muteGroup) || 0); n++;
    }
    r.mapped.push('keys', 'levels', 'pan', 'mute groups'); r.dropped.push('the samples: load them on the Patch file page');
    return { data: d, report: tidy(r) };
  }
  const v = c?.voice, f = c?.filter, a = c?.amp, o = c?.osc?.find((y) => y) ?? null, l = c?.lfo?.[0], set = (k, y, what) => { if (Number.isFinite(y)) { setPartial(d, 0, k, y); r.mapped.push(what); } }, u = (y) => (Number.isFinite(y) ? 127 * y : NaN), b = (y) => (Number.isFinite(y) ? 63 * y : NaN);
  if (!Array.from({ length: KEYS }, (_, i) => keyPartial(d, i + FIRST_KEY)).some((n) => n >= 0)) for (let k = FIRST_KEY; k < FIRST_KEY + KEYS; k++) setKeyPartial(d, k, 0);
  if (v) { setCommon(d, 'mono', v.mode && v.mode !== 'poly' ? 1 : 0); setCommon(d, 'legato', v.mode === 'legato' ? 1 : 0); if (v.portamento) { setCommon(d, 'porta', v.portamento.on ? 1 : 0); setCommon(d, 'portaTime', 127 * (v.portamento.time ?? 0.16)); } if (Number.isFinite(v.bendUp)) setCommon(d, 'bendUp', Math.abs(v.bendUp)); if (Number.isFinite(v.bendDown)) setCommon(d, 'bendDown', -Math.abs(v.bendDown)); r.mapped.push('voice'); }
  if (Number.isFinite(o?.coarse)) set('coarse', o.coarse, 'tuning'); if (Number.isFinite(o?.fine)) set('fine', o.fine, 'tuning');
  if (f) { setPartial(d, 0, 'fType', Math.max(1, FILTER.indexOf(f.type ?? 'lpf'))); set('cutoff', u(f.cutoff), 'filter'); set('reso', u(f.resonance), 'filter'); set('fCutKF', b(f.keyTrack), 'filter'); set('fDepth', b(f.envDepth), 'filter'); set('lFilter', b(f.lfo1), 'LFO'); }
  const env = (e, k, what) => { if (!e) return; set(`${k}T1`, u(e.attack), what); set(`${k}L1`, 127, what); set(`${k}T2`, 0, what); set(`${k}L2`, 127, what); set(`${k}T3`, u(e.decay), what); set(`${k}L3`, u(e.sustain), what); set(`${k}T4`, u(e.release), what); };
  env(f?.env, 'f', 'filter envelope'); env(a?.env, 'a', 'amp envelope'); set('level', u(a?.level), 'level'); set('lAmp', b(a?.lfo1), 'LFO'); set('lPitch', b(c?.pitch?.lfo1), 'LFO'); set('pDepth', b(c?.pitch?.envDepth), 'pitch envelope');
  if (l) { set('lWave', Math.max(0, SHAPE.indexOf(l.wave)), 'LFO'); set('lRate', u(l.rate), 'LFO'); set('lDelay', u(l.fade), 'LFO'); }
  if (c?.osc?.length) r.dropped.push('the waves: load samples on the Patch file page'); if (c?.effects) r.dropped.push('the effects: they belong to the project of the unit');
  return { data: d, report: tidy(r) };
}

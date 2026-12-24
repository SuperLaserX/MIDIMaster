// Generalmusic sounds as parameters: up to three layers of two oscillators, the same in every unit whose sounds gem-equinox-sound.js reads
// (Equinox, WK6 / WK8 LE, PS2600). Offsets, ranges and texts are from the units' own OS; the -emu tests have each OS check them.

import { noteName } from '../../core/music.js';
import * as S from './gem-equinox-sound.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
export const KEYS = upTo(88).map((k) => [k + 21, noteName(k + 21)]);
export const nameAt = (d, at, n = 10) => String.fromCharCode(...d.subarray(at, at + n)).replace(/\0.*$/s, '').trimEnd();
export function putName(d, at, text, n = 10) { const t = String(text ?? '').padEnd(n).slice(0, n); for (let i = 0; i < n; i++) d[at + i] = t.charCodeAt(i) & 0x7f; return d; }

const u16 = (b, o) => (b[o] << 8) | b[o + 1], u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const KEY_LIST = [[0, 'Off'], ...upTo(88).map((k) => [k + 1, noteName(k + 21)])];
const curveKey = (v) => noteName(21 + 2 * (v - 1));
const OSC_GROUPS = { wave: 'Wave', amp: 'Amplitude', bal: 'Balance', pitch: 'Pitch', filter: 'Filter', pan: 'Pan', lfo: 'LFO' };
const ENV_NAMES = { ampOn: 'Amplitude, key on', ampOff: 'Amplitude, key off', pitchOn: 'Pitch, key on', pitchOff: 'Pitch, key off', filterOn: 'Filter, key on', filterOff: 'Filter, key off', panOn: 'Pan, key on', panOff: 'Pan, key off' };
const CURVE_NAMES = { volume: 'Volume', ampEnv: 'Amplitude envelope times', pitchEnv: 'Pitch envelope times', cutoff: 'Cut off', filterEnv: 'Filter envelope times', pan: 'Pan' };
const SECTION = (l, e, part) => `l${l + 1}o${e + 1}${part}`;
const TITLE = (l, e) => (l ? `Layer ${l + 1} osc ${e + 1}` : `Osc ${e + 1}`);
export const OSC_SECTIONS = [{ key: 'layers', label: 'Layers' },
  ...upTo(3).flatMap((l) => upTo(2).flatMap((e) => [{ key: SECTION(l, e, ''), label: TITLE(l, e) }, { key: SECTION(l, e, 'env'), label: `${TITLE(l, e)} envelopes` }, { key: SECTION(l, e, 'key'), label: `${TITLE(l, e)} key tracking` }]))];

/** One oscillator with everything but a wave: zones and playback data come from a sound of the unit (copyWave). */
export function plainSound(cls = S.CLASS_SOUND) {
  const el = { settings: Array(S.SETTINGS).fill(0), zones: [], envelopes: {}, data: [] };
  for (const e of S.ENVELOPES) el.envelopes[e.id] = { steps: [], loop: 0 };
  el.envelopes.ampOn = { steps: [{ time: 0, level: 100 }], loop: 0 }; el.envelopes.ampOff = { steps: [{ time: 20, level: 0 }], loop: 0 };
  for (const id of Object.keys(S.CURVES)) S.setCurve(el, id, [[1, 0], [44, 0]]);
  S.setField(el, 'amp.volume', 100); S.setField(el, 'amp.sustain', 127); S.setField(el, 'filter.cutoff', 191); S.setField(el, 'wave.dynMode', 0); S.setField(el, 'amp.end', 88); S.setField(el, 'lfo.rate', 100);
  const head = Array(S.HEAD).fill(0); head[3] = 2; head[0x11] = 127; head[0x13] = 127;
  return { cls, bank: 0, program: 0, name: 'Init', sign: S.SIGN.user, byte11: 0, layers: [{ head, elements: [el] }], end: [] };
}

/** The functions and parameters of a sound that starts at byte PROGRAM of an array of SOUND bytes. `without`: settings this unit does not have. */
export function soundPart(PROGRAM, SOUND, { without = [] } = {}) {
  /** Where layer `l` starts in the editor's bytes, or 0. */
  function layerAt(d, l) {
    const o = PROGRAM, many = u16(d, o + 0x14) === 0xffff, base = o + (many ? 0x16 : 0x12);
    if (!l) return base;
    const v = many ? u32(d, base + (l === 1 ? 8 : 12)) : 0;
    return v && base + v < d.length ? base + v : 0;
  }
  const codeOf = (d, l) => d[layerAt(d, l) + 3];
  /** Where oscillator `e` (0, 1) of layer `l` starts, or 0. */
  function oscAt(d, l, e) {
    const at = layerAt(d, l); if (!at) return 0;
    return e === 0 ? at + S.HEAD : d[at + 3] === 2 ? 0 : at + u16(d, at + 4);
  }
  const isBalance = (d, l, e) => e === 1 && [3, 4].includes(codeOf(d, l));
  const soundBytes = (d) => Array.from(d.subarray(PROGRAM, PROGRAM + ((d[PROGRAM] << 16) | (d[PROGRAM + 1] << 8) | d[PROGRAM + 2])));
  function joinSound(program, sound) {
    if (PROGRAM + sound.length > SOUND) throw new Error('Sound too large');
    const d = new Uint8Array(SOUND); d.set(program.slice(0, PROGRAM)); d.set(sound, PROGRAM); return d;
  }
  /** Changes the sound through its parsed form (what changes its size). */
  function editSound(d, change) {
    const s = S.parseSound(soundBytes(d)); change(s);
    const bytes = S.buildSound(s); if (PROGRAM + bytes.length > d.length) return d;
    d.fill(0, PROGRAM); d.set(bytes, PROGRAM); return d;
  }
  /** True when every oscillator has a wave to play. */
  const hasWaves = (d) => upTo(3).every((l) => upTo(2).every((e) => !oscAt(d, l, e) || u16(d, oscAt(d, l, e) + 0x26) > 0));


  function oscParams(l, e) {
    const out = [], at = (d) => oscAt(d, l, e), K = `l${l + 1}o${e + 1}.`;
    const wrap = (P, more = null) => ({ offset: 0, ...P, get: (d) => (at(d) ? P.get(d) : P.min ?? 0), dynamic: (d) => (at(d) ? more?.(d) ?? {} : { hidden: true }) });
    const waveName = (d) => nameAt(d, at(d) + 2, 12) || (u16(d, at(d) + 0x26) ? 'Unnamed' : 'None yet');
    out.push({ ...wrap({ key: `${K}wave.name`, section: SECTION(l, e, ''), group: 'Wave', label: 'Wave', options: [[0, '']], readOnly: true, generator: false, help: 'Take wave, at the top, puts another one here', get: () => 0, set: () => {} }, (d) => ({ options: [[0, waveName(d)]] })) });
    for (const [id, f] of Object.entries(S.FIELDS)) {
      if (without.includes(id)) continue;
      const page = id.split('.')[0], options = f.key ? KEY_LIST : f.list ? list(f.list) : f.max - f.min <= 2 ? upTo(f.max - f.min + 1).map((v) => [v + f.min, String(v + f.min)]) : undefined;
      const swapped = id === 'lfo.amp' || id === 'lfo.ampAT';
      out.push(wrap({
        key: K + id, section: SECTION(l, e, ''), group: OSC_GROUPS[page], label: f.label, min: f.min, max: f.max, options,
        ...(f.min < 0 && !options ? { format: signed } : {}), ...(id === 'wave.start' ? { control: 'number' } : {}),
        get: (d) => f.get(d, at(d)),
        set: (d, v) => { if (at(d)) for (const o of S.SHARED.includes(id) ? upTo(2).map((x) => oscAt(d, l, x)).filter(Boolean) : [at(d)]) f.set(d, o, v); },
        relayout: id === 'filter.type' || id === 'wave.dynMode',
      }, (d) => {
        const bal = isBalance(d, l, e);
        if (page === 'bal' ? !bal : bal && (page === 'amp' || swapped)) return { hidden: true };
        if (page === 'filter' && id !== 'filter.type' && !S.FIELDS['filter.type'].get(d, at(d))) return { hidden: true };
        if (id === 'wave.dynSens') { const m = S.FIELDS['wave.dynMode'].get(d, at(d)); return m === 0 ? { hidden: true } : m === 2 ? { min: -7, max: 7, format: signed } : { min: 0, max: 127, format: String }; }
        if (id === 'wave.dyn2' && !S.FIELDS['wave.dynMode'].get(d, at(d))) return { hidden: true };
        return {};
      }));
    }
    for (const def of S.ENVELOPES) {
      const env = (d) => S.envelopeOf(d, layerAt(d, l), at(d), def.id, isBalance(d, l, e));
      const change = (d, fn) => { if (at(d)) editSound(d, (s) => { const el = s.layers[l].elements[e]; fn(el.envelopes[def.id]); }); };
      const E = (id, label, extra, more) => out.push(wrap({ key: `${K}${def.id}.${id}`, section: SECTION(l, e, 'env'), group: ENV_NAMES[def.id], label, ...extra }, more));
      const low = (d) => (def.min === 0 && isBalance(d, l, e) ? -50 : def.min), high = (d) => (def.min === 0 && !isBalance(d, l, e) ? 100 : 50);
      E('steps', 'Stages', { options: upTo(S.ENV_STEPS + 1).map((n) => [n, String(n)]), relayout: true, generator: false, get: (d) => env(d).steps.length,
        set: (d, v) => change(d, (x) => { while (x.steps.length > v) x.steps.pop(); while (x.steps.length < v) x.steps.push({ time: 20, level: x.steps.at(-1)?.level ?? 0 }); if (x.loop >= v) x.loop = 0; }) });
      if (!def.release) E('loop', 'Loop from', { options: upTo(S.ENV_STEPS).map((n) => [n, n ? `Stage ${n}` : 'No loop']), generator: false, get: (d) => env(d).loop, set: (d, v) => change(d, (x) => { x.loop = v < x.steps.length ? v : 0; }) },
        (d) => ({ options: upTo(Math.max(1, env(d).steps.length)).map((n) => [n, n ? `Stage ${n}` : 'No loop']) }));
      for (const i of upTo(S.ENV_STEPS)) {
        const shown = (d, more = {}) => (i < env(d).steps.length ? more : { hidden: true });
        E(`t${i + 1}`, `Time ${i + 1}`, { min: 0, max: 127, get: (d) => env(d).steps[i]?.time ?? 0, set: (d, v) => change(d, (x) => { if (x.steps[i]) x.steps[i].time = v; }) }, (d) => shown(d));
        E(`l${i + 1}`, `Level ${i + 1}`, { min: -50, max: 100, get: (d) => env(d).steps[i]?.level ?? 0, set: (d, v) => change(d, (x) => { if (x.steps[i]) x.steps[i].level = Math.max(low(d), Math.min(high(d), v)); }) }, (d) => shown(d, { min: low(d), max: high(d) }));
      }
    }
    for (const [id, c] of Object.entries(S.CURVES)) {
      const straight = (d) => id === 'volume' && isBalance(d, l, e), pts = (d) => S.curveAt(d, at(d) + c.off);
      const put = (d, p) => { if (at(d)) S.putCurve(d, at(d), id, p, straight(d)); };
      const C = (k, label, extra, more) => out.push(wrap({ key: `${K}${id}.${k}`, section: SECTION(l, e, 'key'), group: CURVE_NAMES[id], label, ...extra }, more));
      C('n', 'Points', { options: [2, 4, 7].map((n) => [n, String(n)]), relayout: true, generator: false, get: (d) => pts(d).length,
        set: (d, v) => { const p = pts(d); put(d, upTo(v).map((i) => { const x = Math.round(1 + (43 * i) / (v - 1)); let k = 0; while (k + 2 < p.length && p[k + 1][0] <= x) k++; const [[x0, y0], [x1, y1]] = [p[k], p[k + 1]]; return [x, Math.round(y0 + ((x - x0) * (y1 - y0)) / (x1 - x0))]; })); } });
      for (const i of upTo(7)) {
        const shown = (d, more) => (i < pts(d).length ? more : { hidden: true });
        if (i > 0 && i < 6) C(`x${i}`, `Key ${i + 1}`, { min: 1, max: 44, format: curveKey, get: (d) => pts(d)[i]?.[0] ?? 1, set: (d, v) => { const p = pts(d); if (i > 0 && i < p.length - 1) { p[i][0] = Math.max(p[i - 1][0] + 1, Math.min(p[i + 1][0] - 1, v)); put(d, p); } } }, (d) => (i < pts(d).length - 1 ? {} : { hidden: true }));
        C(`y${i}`, `Value ${i + 1}`, { min: -127, max: 63, format: signed, get: (d) => pts(d)[i]?.[1] ?? 0, set: (d, v) => { const p = pts(d); if (p[i]) { p[i][1] = v; put(d, p); } } }, (d) => shown(d, id === 'volume' && !straight(d) ? { min: -127, max: 0 } : { min: -63, max: 63 }));
      }
    }
    return out;
  }

  function layerParams() {
    return upTo(3).flatMap((l) => {
      const group = `Layer ${l + 1}`, has = (d) => !!layerAt(d, l), head = (d) => ({ head: d.subarray(layerAt(d, l), layerAt(d, l) + S.HEAD) });
      const P = (key, label, extra, more) => ({ key: `l${l + 1}.${key}`, section: 'layers', group, label, offset: 0, ...extra, get: (d) => (has(d) ? extra.get(d) : extra.min ?? 0), dynamic: (d) => (has(d) ? more?.(d) ?? {} : { hidden: true }) });
      const range = (key, label, options) => P(key, label, { ...(options ? { options } : { min: 0, max: 127 }), get: (d) => S.getRange(head(d))[key], set: (d, v) => { if (has(d)) S.setRange(head(d), { [key]: v }); } });
      return [
        P('algorithm', 'Algorithm', { options: S.ALGORITHMS.map((a, i) => [i, a.name]), relayout: true, generator: false, help: 'How the two oscillators play together. Single has one only',
          get: (d) => S.algorithmOf({ head: d.subarray(layerAt(d, l)), elements: [0, 1].map((e) => (oscAt(d, l, e) ? { settings: d.subarray(oscAt(d, l, e)) } : null)) }),
          set: (d, v) => { if (!has(d) || codeOf(d, l) === 2 || !S.ALGORITHMS[v] || v === 0) return; const two = oscAt(d, l, 1); d[layerAt(d, l) + 3] = S.ALGORITHMS[v].code; d[two + 0x24] = (d[two + 0x24] & ~4) | (S.ALGORITHMS[v].stereo ? 4 : 0); } },
        (d) => ({ options: S.ALGORITHMS.map((a, i) => [i, a.name]).filter(([i]) => (codeOf(d, l) === 2 ? i === 0 : i > 0)) })),
        range('keyLow', 'Lowest key', KEYS), range('keyHigh', 'Highest key', KEYS), range('velLow', 'Lowest velocity'), range('velHigh', 'Highest velocity'),
      ];
    });
  }

  return { layerAt, oscAt, isBalance, soundBytes, joinSound, editSound, hasWaves, params: () => [...layerParams(), ...upTo(3).flatMap((l) => upTo(2).flatMap((e) => oscParams(l, e)))] };
}

/** The envelope graph of a card on an "envelopes" page. */
export function envelopeSpec(ps, d) {
  const id = ps[0].key.split('.').slice(0, 2).join('.'), p = ps.find((x) => x.key === `${id}.steps`), n = p ? p.get(d) : 0;
  if (!n) return false;
  return { type: 'times-levels', times: upTo(n).map((i) => `${id}.t${i + 1}`), levels: upTo(n).map((i) => `${id}.l${i + 1}`), start: id.endsWith('ampOff') ? 1 : 0, bipolar: !/amp/.test(id), sustain: id.endsWith('Off') ? -1 : n - 1 };
}
export const ENV_GROUPS = Object.values(ENV_NAMES), CURVE_GROUPS = Object.values(CURVE_NAMES);
export const OSC_CARDS = Object.values(OSC_GROUPS);
export const LAYER_CARDS = upTo(3).map((l) => `Layer ${l + 1}`);

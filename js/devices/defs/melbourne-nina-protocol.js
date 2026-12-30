// Presets of the Melbourne Instruments Nina (3.3.0): the JSON file of a preset and the editor's block of bytes for it, and there and back without a loss:
// every value as it is stored, the order of the file, and whatever this editor does not know. docs/devices/melbourne-instruments-nina.md.
import { COMMON_PATHS, STATE_PATHS, WAVE_NAME, SEQ_STEPS, full } from './melbourne-nina-data.js';

const VERSION = '0.4.0', NOT_A_NUMBER = NaN;
export const NAME_ROOM = 63;
/** Three lists in a preset: what both states share, and the states A and B. */
export const COMMON = 0, STATE_A = 1, STATE_B = 2, LISTS = ['common', 'state_a', 'state_b'];
const VALUES = [COMMON_PATHS, STATE_PATHS, STATE_PATHS], TEXTS = [SEQ_STEPS, [WAVE_NAME], [WAVE_NAME]], TEXT = 64, KNOWN = VALUES.map((v, l) => new Map([...v.map(([p], i) => [p, i]), ...TEXTS[l].map((p, i) => [p, v.length + i])]));
const AT = { name: 0, version: 64, revision: 80, source: 84, state: 85, values: 96 }, VALUES_AT = [], TEXTS_AT = [], ORDER_AT = [], ORDER = VALUES.map((v, l) => v.length + TEXTS[l].length + 16);
let at = AT.values; for (const v of VALUES) { VALUES_AT.push(at); at += 8 * v.length; } for (const t of TEXTS) { TEXTS_AT.push(at); at += TEXT * t.length; } for (const n of ORDER) { ORDER_AT.push(at); at += 2 * n; }
const REST_AT = at, REST = 8192;
/** The size of a preset in the editor. */
export const PATCH_BYTES = REST_AT + 4 + REST;
const OTHER = 0xffff, view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength), utf8 = new TextEncoder(), text8 = new TextDecoder();

const getText = (d, p) => text8.decode(d.subarray(p + 1, p + 1 + d[p]));
const putText = (d, p, room, t) => { const b = utf8.encode(t); if (b.length >= room) return false; d.fill(0, p, p + room); d[p] = b.length; d.set(b, p + 1); return true; };
const slotOf = (l, path) => KNOWN[l].get(full(path)), valueAt = (l, i) => VALUES_AT[l] + 8 * i, textAt = (l, i) => TEXTS_AT[l] + TEXT * (i - VALUES[l].length);

/** A value as it is stored, or null when the file does not have it. */
export function valueOf(d, list, path) { const i = slotOf(list, path); if (i === undefined) throw new Error(`no such value: ${path}`); const v = view(d).getFloat64(valueAt(list, i), true); return Number.isNaN(v) ? null : v; }
export function setValue(d, list, path, v) {
  const i = slotOf(list, path); if (i === undefined) throw new Error(`no such value: ${path}`); view(d).setFloat64(valueAt(list, i), v, true);
  const twin = KNOWN[list].get(`${full(path)}#2`); if (twin !== undefined && valueOf(d, list, `${path}#2`) !== null) view(d).setFloat64(valueAt(list, twin), v, true); // a path that the file has twice
  return d;
}
export const nameOf = (d) => getText(d, AT.name);
export const setName = (d, t) => { putText(d, AT.name, NAME_ROOM + 1, t); return d; };
/** The name of the wavetable of a state. */
export const waveOf = (d, list) => getText(d, TEXTS_AT[list]);
export const setWave = (d, list, name) => { if (!putText(d, TEXTS_AT[list], TEXT, name)) throw new Error('The name of this wavetable is too long.'); return d; };
/** The text of a step of the 16-step sequencer. */
export const seqStep = (d, i) => getText(d, TEXTS_AT[0] + TEXT * i);
export const setSeqStep = (d, i, t) => { putText(d, TEXTS_AT[0] + TEXT * i, TEXT, t); return d; };
export const versionOf = (d) => getText(d, AT.version);
/** What the Modulation tab shows: not in the file. */
export const shownSource = (d) => d[AT.source], shownState = (d) => (d[AT.state] === STATE_B ? STATE_B : STATE_A);
export const showSource = (d, v) => { d[AT.source] = v; }, showState = (d, v) => { d[AT.state] = v; };
export const VIEW = AT.source;

function empty(name) {
  const d = new Uint8Array(PATCH_BYTES), v = view(d); d[AT.state] = STATE_A; d[AT.source] = 2;
  VALUES.forEach((list, l) => list.forEach((_, i) => v.setFloat64(valueAt(l, i), NOT_A_NUMBER, true))); setName(d, name); return d;
}
/** A preset of our own: one oscillator, the filter open. */
export function initPatch(name = 'INIT') {
  const d = empty(name), v = view(d); putText(d, AT.version, 16, VERSION); v.setUint32(AT.revision, 1, true);
  VALUES.forEach((list, l) => list.forEach(([, x], i) => { if (x !== null) v.setFloat64(valueAt(l, i), x, true); })); for (const l of [STATE_A, STATE_B]) setWave(d, l, 'WT_SINE');
  SEQ_STEPS.forEach((_, i) => putText(d, TEXTS_AT[0] + TEXT * i, TEXT, `00${'FF'.repeat(12)}`)); // an empty step
  return d;
}

/** The JSON of a preset -> the editor's bytes; null when it is none. */
export function readPatch(bytes, name = '') {
  let j; try { j = JSON.parse(typeof bytes === 'string' ? bytes : text8.decode(bytes)); } catch { return null; }
  if (!j || !LISTS.every((k) => Array.isArray(j[k])) || !j.state_a.some((e) => String(e?.path).startsWith(full('~')))) return null;
  const d = empty(name), v = view(d), { version, revision, common, state_a: _a, state_b: _b, ...top } = j, other = [];
  if (version === undefined ? false : typeof version !== 'string' || !putText(d, AT.version, 16, version)) return null;
  if (Number.isInteger(revision) && revision >= 0 && revision < 2 ** 32) v.setUint32(AT.revision, revision, true); else if (revision !== undefined) top.revision = revision;
  for (const [l, key] of LISTS.entries()) {
    if (j[key].length >= ORDER[l]) return null;
    const seen = new Set();
    j[key].forEach((e, n) => {
      const keys = e && typeof e === 'object' ? Object.keys(e) : [], twice = seen.has(e?.path); let i = keys.length === 2 && typeof e.path === 'string' ? KNOWN[l].get(twice ? `${e.path}#2` : e.path) : undefined; seen.add(e?.path);
      if (i !== undefined && i < VALUES[l].length) { if (typeof e.value === 'number') v.setFloat64(valueAt(l, i), e.value, true); else i = undefined; } else if (i !== undefined && !(typeof e.str_value === 'string' && putText(d, textAt(l, i), TEXT, e.str_value))) i = undefined;
      if (i === undefined) other.push(e); v.setUint16(ORDER_AT[l] + 2 * n, i === undefined ? OTHER : i + 1, true);
    });
  }
  if (other.length || Object.keys(top).length) { const b = utf8.encode(JSON.stringify({ other, top })); if (b.length > REST) return null; v.setUint32(REST_AT, b.length, true); d.set(b, REST_AT + 4); }
  return d;
}
const number = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
/** The file of a preset, laid out as the unit writes it. */
export function writePatch(d) {
  const v = view(d), n = v.getUint32(REST_AT, true), { other, top } = n ? JSON.parse(text8.decode(d.subarray(REST_AT + 4, REST_AT + 4 + n))) : { other: [], top: {} }; let next = 0;
  const lists = LISTS.map((key, l) => {
    const out = [], done = new Set(), put = (i) => {
      done.add(i); const path = i < VALUES[l].length ? VALUES[l][i][0].replace(/#2$/, '') : TEXTS[l][i - VALUES[l].length];
      if (i < VALUES[l].length) { const x = v.getFloat64(valueAt(l, i), true); if (!Number.isNaN(x)) out.push([path, 'value', number(x)]); } else if (d[textAt(l, i)]) out.push([path, 'str_value', JSON.stringify(getText(d, textAt(l, i)))]);
    };
    for (let k = 0; k < ORDER[l]; k++) { const id = v.getUint16(ORDER_AT[l] + 2 * k, true); if (!id) break; if (id === OTHER) out.push(other[next++]); else put(id - 1); }
    for (let i = 0; i < VALUES[l].length + TEXTS[l].length; i++) if (!done.has(i)) put(i);
    return `    "${key}": [${out.length ? `\n${out.map((e) => (Array.isArray(e) ? `        {\n            "path": ${JSON.stringify(e[0])},\n            "${e[1]}": ${e[2]}\n        }` : JSON.stringify(e, null, 4).replace(/^/gm, '        '))).join(',\n')}\n    ` : ''}]`;
  });
  const version = versionOf(d), more = Object.entries(top).map(([k, x]) => `    ${JSON.stringify(k)}: ${JSON.stringify(x, null, 4).replace(/\n/g, '\n    ')}`), revision = 'revision' in top ? [] : [`    "revision": ${v.getUint32(AT.revision, true)}`];
  return utf8.encode(`{\n${[...(version ? [`    "version": ${JSON.stringify(version)}`] : []), ...lists, ...revision, ...more].join(',\n')}\n}`);
}

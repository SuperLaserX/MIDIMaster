// Moog's Sub Phatty family (the units whose systems share one C++ library, "CodeBox"): the SysEx words, the messages and the
// controller values. Read from the units' own firmware run in an emulator (tools/moog/c28x/codebox.mjs).
//
// F0 04 <model> <type> ..., no device ID and no channel. The header is 16 bytes long: a shorter request is not answered.
// A 16-bit word travels as three bytes: 4x (bits 15-12), bits 11-6, bits 5-0. A preset ends with a word that makes the sum 0.
// Never sent by any editor: type 00 (firmware), 09 (writes over the factory presets kept inside), 02 (stored over the preset
// selected now) and the commands 10-16, 19-1B, 21, 22, 24 (calibration, erase, restart).

export const TYPE = { bank: 1, current: 2, both: 3, panel: 4, preset: 5, request: 6, global: 7, map: 0x18, width: 0x1c, set: 0x23 };
const range = (n) => Array.from({ length: n }, (_, i) => i);
export const u16 = (d, i) => (d[2 * i] << 8) | d[2 * i + 1];
export const put16 = (d, i, v) => { d[2 * i] = (v >> 8) & 0xff; d[2 * i + 1] = v & 0xff; };

function pack(d) {
  const o = [];
  for (let i = 0; i < d.length; i += 2) { const w = (d[i] << 8) | d[i + 1]; o.push(0x40 | (w >> 12), (w >> 6) & 63, w & 63); }
  return o;
}
function unpack(raw, at, words) {
  const o = new Uint8Array(words * 2);
  for (let i = 0; i < words; i++, at += 3) put16(o, i, ((raw[at] & 15) << 12) | ((raw[at + 1] & 63) << 6) | (raw[at + 2] & 63));
  return o;
}

/**
 * One model's messages. `words`: the length of a preset; `globals`: of the settings; `version`: the preset format its
 * system writes; `migrate(d, version)`: what the system does with an older preset.
 */
export function codebox({ model, words, globals, version, versionAt, presets, migrate = (d) => d }) {
  const HEAD = [0xf0, 0x04, model];
  const pad = (m) => [...HEAD, ...m, ...new Array(Math.max(0, 13 - m.length)).fill(0), 0xf7];
  const lead = (type, sub, n) => [...HEAD, type, sub, n, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1];
  /** The preset as the unit keeps it: its number in front, this system's format, the sum at the end. */
  const closed = (d, n) => {
    const o = Uint8Array.from(d);
    put16(o, 0, n); put16(o, versionAt, version); put16(o, words - 1, 0);
    let s = 0;
    for (let i = 0; i < words; i++) s += u16(o, i);
    put16(o, words - 1, -s & 0xffff);
    return o;
  };
  const M = {
    request: (sub, n = 0) => pad([TYPE.request, sub, n]),
    panel: (d) => [...lead(TYPE.panel, version, 0), ...pack(closed(d, 0)), 0xf7],
    preset: (n, d) => [...lead(TYPE.preset, version, n), ...pack(closed(d, n)), 0xf7],
    global: (g) => [...lead(TYPE.global, 1, 0), ...pack(g), 0xf7],
    set: (id, v) => pad([TYPE.set, id, 0, v]),
    command: (type, v) => pad([type, v]),
    mapRequest: () => pad([TYPE.map, 1]),
    /** pairs [controller, parameter] */
    map: (pairs) => [...HEAD, TYPE.map, 0, pairs.length, ...new Array(10).fill(0), ...pairs.flat(), 0xf7],
  };
  const P = words * 3;
  /** The type of one of this model's messages (TYPE), or null: a request and a setting count, the dangerous ones do not. */
  function kindOf(raw) {
    if (!raw || raw.length < 17 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const t = raw[3], n = raw.length;
    if (t === TYPE.request || t === TYPE.set) return n === 17 ? t : null;
    if (t === TYPE.width) return n === 17 ? TYPE.set : null;
    if (t === TYPE.map) return raw[4] === 1 ? TYPE.request : raw[4] === 0 && n === 17 + 2 * raw[5] ? t : null;
    if (t === TYPE.global) return n === 24 + globals * 3 ? t : null;
    if (t === TYPE.panel || t === TYPE.preset || t === TYPE.current) return n === 24 + P ? t : null;
    if (t === TYPE.bank || t === TYPE.both) return packets(raw).some(([, n]) => n === words) ? t : null;
    return null;
  }
  const decode = (raw, at) => { const d = unpack(raw, at, words); return migrate(d, u16(d, versionAt)); };
  /** Several presets in one message: each word group starts with 4x; between the presets stand zeros and a 01. */
  function packets(raw) {
    const o = [];
    let at = 15;
    for (;;) {
      while (at < raw.length && raw[at] === 0) at++;
      if (raw[at] !== 1) return raw[at] === 0xf7 ? o : [];
      let end = ++at;
      while (end < raw.length && raw[end] >= 0x40 && raw[end] < 0x50) end += 3;
      o.push([at, (end - at) / 3]);
      at = end;
    }
  }
  return {
    M, kindOf, presets, words, globals, bytes: words * 2, gbytes: globals * 2, closed,
    decodePreset: (raw) => decode(raw, 23),
    decodeGlobal: (raw) => unpack(raw, 23, globals),
    decodeMap: (raw) => range(raw[5]).map((i) => [raw[16 + 2 * i], raw[17 + 2 * i]]),
    /** {presets: [[number, data]], global} of a message with several presets. A slot never written (all ones) is left out. */
    decodeMany(raw) {
      const list = packets(raw);
      const g = list.find(([, n]) => n === globals);
      return {
        presets: list.filter(([, n]) => n === words).map(([at]) => decode(raw, at)).filter((d) => u16(d, 0) < presets).map((d) => [u16(d, 0), d]),
        global: g ? unpack(raw, g[0], globals) : null,
      };
    },
  };
}

// ------------------------------------------------------------------ controllers
// How a parameter answers to a controller (p.via): 'knob' 14 bits (cc, then cc + 32) when the controller is below 32, else its
// 128 steps; 'raw' the value itself; a number n: value = floor(cc / n); a list: the lowest controller value of each choice.
const lowest = (via, v) => (Array.isArray(via) ? via[v] : v * via);
export function toControl(p, v, cc, channel) {
  const s = 0xb0 | channel;
  if (p.via === 'knob') {
    if (cc < 32) return [[s, cc, v >> 7], [s, cc + 32, v & 127]];
    return v % 128 ? null : [[s, cc, v >> 7]]; // between two steps: the caller sends the whole panel
  }
  return [[s, cc, p.via === 'raw' ? v : lowest(p.via, v)]];
}
/** The value parameter `p`, now at `was`, takes from a controller; null when `at` is not the one it listens to. */
export function fromControl(p, was, cc, at, v) {
  if (p.via === 'knob' && cc < 32 && at === cc + 32) return (was & ~127) | v;
  if (at !== cc) return null;
  if (p.via === 'knob') return cc < 32 ? (v << 7) | (was & 127) : v << 7;
  if (p.via === 'raw') return Math.min(v, p.max);
  if (Array.isArray(p.via)) return p.via.reduce((a, x, i) => (v >= x ? i : a), 0);
  return Math.min(p.max, Math.floor(v / p.via));
}

// ------------------------------------------------------------------ values
export const FULL = 16383;
export const percent = { format: (v) => `${((v * 100) / FULL).toFixed(1)} %`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round((x * FULL) / 100) : null; } };
/** A value on a curve lo x (ratio)^(v / 16383), shown with `show` and typed back in the same unit. */
export const curve = (lo, ratio, show, read) => ({
  format: (v) => show(lo * ratio ** (v / FULL)),
  parse: (t) => { const x = read(t); return x > 0 ? Math.max(0, Math.min(FULL, Math.round((Math.log(x / lo) / Math.log(ratio)) * FULL))) : null; },
});
export const ms = (x) => (x < 10 ? `${x.toFixed(2)} ms` : x < 1000 ? `${x.toFixed(x < 100 ? 1 : 0)} ms` : `${(x / 1000).toFixed(2)} s`);
export const readMs = (t) => parseFloat(t) * (/\ds|\ss/i.test(String(t).replace(/ms/i, '')) ? 1000 : 1);
export const hz = (x) => (x < 10 ? `${x.toFixed(3)} Hz` : x < 1000 ? `${x.toFixed(1)} Hz` : `${(x / 1000).toFixed(2)} kHz`);
export const readHz = (t) => parseFloat(t) * (/k/i.test(t) ? 1000 : 1);
/** A 16-bit word of the data as a parameter. */
export const word = (i, max = FULL) => ({ offset: 2 * i, size: 2, min: 0, max, get: (d) => u16(d, i), set: (d, v) => put16(d, i, v) });

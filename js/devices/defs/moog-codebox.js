// Moog's Sub Phatty family (the units whose systems share one C++ library, "CodeBox"): the SysEx words, the messages and the
// controller values. Read from the units' own firmware run in an emulator (tools/moog/c28x/codebox.mjs).
//
// F0 04 <model> <type> ..., no device ID and no channel. The header is 16 bytes long: a shorter request is not answered.
// A 16-bit word travels as three bytes: 4x (bits 15-12), bits 11-6, bits 5-0. A preset ends with a word that makes the sum 0.
// Never sent by any editor: type 00 (firmware), 09 (writes over the factory presets kept inside), 02 (stored over the preset
// selected now) and the commands 10-16, 19-1B, 21, 22 (but for the Minitaur's request 22 01), 24 (calibration, erase, restart).

export const TYPE = { bank: 1, current: 2, both: 3, panel: 4, preset: 5, request: 6, global: 7, map: 0x18, width: 0x1c, inputs: 0x22, set: 0x23 };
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
 * system writes; `migrate(d, version)`: what the system does with an older preset. `sub` and `gap`: the byte after the type and
 * the zeros before the data as the unit writes them. `inputs`: how many CV inputs have a parameter of their own.
 */
export function codebox({ model, words, globals, version, versionAt, presets, sub: own = version, gap = 7, inputs = 0, migrate = (d) => d }) {
  const HEAD = [0xf0, 0x04, model];
  const pad = (m) => [...HEAD, ...m, ...new Array(Math.max(0, 13 - m.length)).fill(0), 0xf7];
  const lead = (type, sub, n) => [...HEAD, type, sub, n, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, ...new Array(gap).fill(0), 1];
  const pairsOf = (pairs, flag) => [...HEAD, TYPE.map, 0, pairs.length, ...new Array(8).fill(0), flag, 0, ...pairs.flat(), 0xf7];
  /** Where the data starts: after the 01 that follows the zeros. */
  const start = (raw) => { let at = 15; while (raw[at] === 0) at++; return raw[at] === 1 ? at + 1 : -1; };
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
    panel: (d) => [...lead(TYPE.panel, own, 0), ...pack(closed(d, 0)), 0xf7],
    preset: (n, d) => [...lead(TYPE.preset, own, n), ...pack(closed(d, n)), 0xf7],
    global: (g) => [...lead(TYPE.global, 1, 0), ...pack(g), 0xf7],
    set: (id, v) => pad([TYPE.set, id, 0, v]),
    command: (type, v) => pad([type, v]),
    mapRequest: () => pad([TYPE.map, 1]),
    /** pairs [controller, parameter] */
    map: (pairs) => pairsOf(pairs, 0),
    /** The parameters of the CV inputs: asked for, and sent as pairs [120 + input, parameter]. */
    inputsRequest: () => pad([TYPE.inputs, 1]),
    inputs: (pairs) => pairsOf(pairs, 1),
  };
  const P = words * 3;
  /** The type of one of this model's messages (TYPE), or null: a request and a setting count, the dangerous ones do not. */
  function kindOf(raw) {
    if (!raw || raw.length < 17 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const t = raw[3], n = raw.length;
    if (t === TYPE.request || t === TYPE.set) return n === 17 ? t : null;
    if (t === TYPE.width) return n === 17 ? TYPE.set : null;
    if (t === TYPE.inputs) return !inputs ? null : raw[4] === 1 && n === 17 ? TYPE.request : raw[4] === 0 && n === 17 + 2 * inputs ? t : null;
    if (t === TYPE.map && inputs && raw[4] === 0 && raw[14] === 1) return n === 17 + 2 * raw[5] ? TYPE.inputs : null;
    if (t === TYPE.map) return raw[4] === 1 ? TYPE.request : raw[4] === 0 && n === 17 + 2 * raw[5] ? t : null;
    if (t === TYPE.global) return n === start(raw) + globals * 3 + 1 ? t : null;
    if (t === TYPE.panel || t === TYPE.preset || t === TYPE.current) return n === start(raw) + P + 1 ? t : null;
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
    decodePreset: (raw) => decode(raw, start(raw)),
    decodeGlobal: (raw) => unpack(raw, start(raw), globals),
    decodeMap: (raw) => range((raw.length - 17) >> 1).map((i) => [raw[16 + 2 * i], raw[17 + 2 * i]]),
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

// ------------------------------------------------------------------ rows of a parameter table: [key, group, label, spec]
export const list = (options) => ({ options: Array.isArray(options[0]) ? options : options.map((name, i) => [i, name]), control: 'list' });
export const ONOFF = [[0, 'Off'], [1, 'On']];
export const hex2 = (id) => id.toString(16).padStart(2, '0');
/** Parameter `id` is word `first` + id. `cc`: its controller as the unit comes. */
export function rowsFrom(first) {
  const row = (id, cc, group, label, spec) => [`p${hex2(id)}`, group, label, { ...word(first + id), id, ...(cc === null ? {} : { cc }), ...spec }];
  const pick = (id, cc, group, label, options, via, more = {}) => row(id, cc, group, label, { via, max: options.length - 1, ...list(options), ...more });
  return {
    row, pick,
    knob: (id, cc, group, label, more = percent) => row(id, cc, group, label, { via: 'knob', wide14: cc < 32, control: 'knob', ...more }),
    flag: (id, cc, group, label, help) => pick(id, cc, group, label, ONOFF, 64, help ? { help } : {}),
    hidden: (key, group, label, i) => [key, group, label, { ...word(i, 0xffff), readOnly: true, hidden: true }],
    setting: (key, i, id, group, label, options, more = {}) => [key, group, label, { ...word(i, options.length - 1), id, ...list(options), ...more }],
  };
}
export const table = (rows, sections) => rows.map(([key, group, label, spec]) => ({ key, group, label, ...(sections ? { section: sections[group] } : {}), ...spec }));
/** 0 to 200 %. */
export const share = { format: (v) => `${((v * 200) / FULL).toFixed(1)} %`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round((x * FULL) / 200) : null; } };
/** -span to +span around the middle. */
export const around = (span, unit, digits) => ({
  format: (v) => { const x = (v * 2 * span) / 16384 - span; return `${x > 0 ? '+' : ''}${x.toFixed(digits)}${unit ? ` ${unit}` : ''}`; },
  parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.max(0, Math.min(FULL, Math.round(((x + span) * 16384) / (2 * span)))) : null; },
});
/** Names of 16 characters, a word each, from word 1. */
export const NAME_LEN = 16;
export const presetName = (d) => range(NAME_LEN).map((i) => { const c = u16(d, 1 + i); return c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : c ? ' ' : ''; }).join('').trimEnd();
export function putName(d, text) {
  const o = Uint8Array.from(d), t = String(text ?? '');
  for (let i = 0; i < NAME_LEN; i++) { const c = t.charCodeAt(i); put16(o, 1 + i, c >= 0x20 && c < 0x7f ? c : i < t.length ? 0x20 : 0); }
  return o;
}
/** The LFO's clock divisions with MIDI sync, slowest first: MIDI clocks 384 to 1. */
export const DIVISIONS = ['4 whole', '3 whole', '2 whole', 'Whole + 1/2', 'Whole', '1/2 dotted', 'Whole triplet', '1/2', '1/4 dotted', '1/2 triplet', '1/4', '1/8 dotted', '1/4 triplet', '1/8', '1/16 dotted', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet', '1/64 triplet'];

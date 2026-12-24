// Moog's semi-modular synths of the "CodeBox" family (Grandmother; Matriarch, with longer tables): settings, what the unit does
// live, and its controllers. They keep no presets. The pages: moog-mother-editor.js.
// Read from firmware run in an emulator; every value and where it comes from: docs/devices/moog-grandmother.md, moog-matriarch.md.
//
// SysEx F0 04 <model> <type> ..., 17 bytes and longer. The unit's own ID stands before the F7 (7F: any unit); the byte before
// that is 1 in an answer, and a message with a 1 there is ignored. The answer ends right after that 1 (firmware 1.1.3; Moog's
// text has the ID there too, so both lengths are read).
//   23 id hi lo      set a setting, stored about a second later          3E id      ask for one: the answer is a 23
//   37 unit id v     set a live value (number 400 + n, Matriarch 100 + n)   no request returns one; as NRPN 400 + n on both
//   18 01 / 18 00 n  ask for / write controller numbers. The Grandmother's answer has type 00, which is also the firmware's: never sent back
// Never sent: 00 (firmware), 11 (erase), 38 (marks the firmware invalid), 10, 12-17, 19, 1A, 1D, 22, 29, 2A, 31, 34, 35, 39, 3A.

import { u16, put16, percent, list, FULL } from './moog-codebox.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
export const TYPE = { map: 0x18, set: 0x23, live: 0x37, ask: 0x3e };
const NRPN = 400, ANY = 0x7f, MSIZE = 128, HEAD_MAP = 16;

/** Clock divisions in quarter notes, 24 to 1/48 (the unit's own table), with MIDI clock counted in the emulator. */
export const DIVISIONS = ['6 whole', '4 whole', '3 whole', '4 whole triplet', '2 whole', 'Whole + 1/2', '2 whole triplet', 'Whole', '1/2 dotted', 'Whole triplet', '1/2', '1/4 dotted', '1/2 triplet', '1/4', '1/8 dotted', '1/4 triplet', '1/8', '1/16 dotted',
  '1/8 triplet', '1/16', '1/32 dotted', '1/16 triplet', '1/32', '1/64 dotted', '1/32 triplet', '1/64', '1/128 dotted', '1/64 triplet', '1/128', '1/256 dotted', '1/128 triplet'];
export const numbered = (from, n, sign = false) => range(n).map((i) => `${sign && from + i > 0 ? '+' : ''}${from + i}`);
/** Around the middle, as a share of the way. */
export const swing = { ...percent, format: (v) => `${((v * 100) / 16384).toFixed(1)} %`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round((x * 16384) / 100) : null; } };

// ------------------------------------------------------------------ rows
/** A setting: its number, its choices. */
export const setting = (id, group, label, options, more = {}) => ({ key: `s${id}`, id, group, label, max: options.length - 1, ...list(options), ...more });
export const amountOf = (id, group, label, min, max, more = {}) => ({ key: `s${id}`, id, group, label, min, max, control: 'number', ...more });
/** A live value: its number, how many values it has. `setting`: the setting that is the same thing in the unit. */
export const live = (id, group, label, options, more = {}) => ({ key: `p${id}`, id, group, label, ...(options ? { max: options.length - 1, ...list(options) } : { max: FULL, control: 'knob', ...percent }), ...more });
/** One whose switch on the unit wins at once: shown and followed, not sent. */
export const followed = (id, group, label, options, more = {}) => ({ ...live(id, group, label, options), readOnly: true, help: 'Shows the switch on the unit once it is moved: a value sent over MIDI goes back at once', ...more });
/** One the unit takes and does nothing with. */
export const inert = (id, max, label) => live(id, 'Not used', label, null, { max, format: undefined, parse: undefined, control: undefined, readOnly: true, hidden: true });
/** A live value that is a setting as well: it is on the Settings page. */
export const mirrored = (id, max, label, of) => ({ ...inert(id, max, label), readOnly: false, setting: of });

const placed = (rows, i) => rows.map((r) => ({ ...r, offset: 2 * i(r), size: 2, get: (d) => u16(d, i(r)), set: (d, v) => put16(d, i(r), v) }));

/**
 * One model. settings: rows in page order, the ids from 0 without a gap; panel: the same from 1; delivered: the controller
 * numbers it comes with, {controller: number}; start: values of an empty unit, {settings: [...], panel: {...}}; first: the number
 * live value 0 would have in SysEx.
 */
export function mother({ model, settings, panel, delivered, start, first = 400 }) {
  const HEAD = [0xf0, 0x04, model];
  const padded = (m) => [...HEAD, ...m, ...new Array(12 - m.length).fill(0), ANY, 0xf7];
  const M = {
    set: (id, v) => padded([TYPE.set, id, v >> 7, v & 127]),
    ask: (id) => padded([TYPE.ask, id]),
    live: (id, v) => { const n = first + id, m = [...HEAD, TYPE.live, ANY, n >> 7, n & 127, v >> 7, v & 127]; return [...m, ...new Array(16 - m.length).fill(0), 0xf7]; },
    mapRequest: () => [...HEAD, TYPE.map, 1, ...new Array(11).fill(0), 0xf7],
    /** pairs [controller, number]; number 0 takes the controller off */
    map: (pairs) => [...HEAD, TYPE.map, 0, pairs.length, ...new Array(10).fill(0), ...pairs.flatMap(([cc, id]) => [cc, id >> 7, id & 127]), 0xf7],
  };
  /** The kind of one of the unit's messages: 'setting', 'map', 'ask', 'live', or null. The dangerous ones have none. */
  function kindOf(raw) {
    if (!raw || raw.length < 16 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
    const t = raw[3], n = raw.length;
    if (t === TYPE.set) return (n === 17 || (n === 16 && raw[14] === 1)) && raw[4] < settings.length ? 'setting' : null;
    if (t === TYPE.live) return n === 17 ? 'live' : null;
    if (t === TYPE.ask || (t === TYPE.map && raw[4] === 1)) return n === 17 ? 'ask' : null;
    return (t === TYPE.map || t === 0) && raw[4] === 0 && raw[5] > 0 && n === 17 + 3 * raw[5] && raw.slice(6, HEAD_MAP).every((b) => b === 0) ? 'map' : null;
  }

  // ---------------------------------------------------------------- settings
  const settingRows = placed(settings.map((r) => ({ min: 0, ...r })), (r) => r.id);
  const SSIZE = settings.length * 2, bySetting = new Map(settingRows.map((p) => [p.id, p]));
  const initSettings = () => { const d = new Uint8Array(SSIZE); start.settings.forEach((v, i) => put16(d, i, v)); return d; };
  const valueOf = (raw) => (raw[5] << 7) | raw[6];
  const fits = (p, v) => (p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max);
  /** The settings after a message with one of them. */
  const withSetting = (d, raw) => { const o = Uint8Array.from(d); put16(o, raw[4], valueOf(raw)); return o; };
  const allSettings = (d) => settingRows.filter((p) => fits(p, p.get(d))).sort((a, b) => a.id - b.id).map((p) => M.set(p.id, p.get(d)));

  // ---------------------------------------------------------------- live values
  const panelRows = placed(panel.map((r) => ({ min: 0, ...r })), (r) => r.id - 1);
  const PSIZE = panel.length * 2, byLive = new Map(panelRows.map((p) => [p.id, p]));
  const initPanel = () => { const d = new Uint8Array(PSIZE); for (const p of panelRows) p.set(d, start.panel[p.id] ?? 0); return d; };
  /** What controller `cc` brings: {id, value} or null; `was`: the value now, by number. `st` keeps an NRPN's parts. */
  function control(st, map, cc, v, was) {
    if (cc === 99) { st.hi = v; return null; }
    if (cc === 98) { st.lo = v; return null; }
    if (cc === 6 || cc === 38) {
      if (cc === 6) st.msb = v; else st.lsb = v;
      const id = ((st.hi ?? 0) << 7 | (st.lo ?? 0)) - NRPN, p = byLive.get(id);
      return p && st.msb !== undefined ? { id, value: Math.min(p.max, (st.msb << 7) | (st.lsb ?? 0)) } : null;
    }
    const fine = cc >= 32 && cc < 64, id = map[fine ? cc - 32 : cc], p = byLive.get(id);
    if (!p) return null;
    if (p.max === FULL) return { id, value: fine ? (was(id) & ~127) | v : v << 7 };
    return fine ? null : { id, value: Math.min(p.max, Math.floor(((v + 0.5) * (p.max + 1)) / 128)) };
  }

  // ---------------------------------------------------------------- controller numbers, as on the Sub 37
  // 2, 6, 32-64, 68, 96 and up to 101 and 120-127 have work of their own in the unit
  const LOW = range(31).map((i) => i + 1).filter((n) => n !== 2 && n !== 6), HIGH = [...range(31).map((i) => 65 + i).filter((n) => n !== 68), ...range(18).map((i) => 102 + i)];
  const mine = [...LOW, ...HIGH];
  const nameFor = (p) => (p.setting === undefined ? `${p.group}: ${p.label}` : `Settings: ${p.label}`);
  const unused = (p) => p.readOnly && p.hidden;
  const CHOICES = [[0, 'None'], ...panelRows.filter((p) => !unused(p)).map((p) => [p.id, nameFor(p)]).sort((a, b) => a[1].localeCompare(b[1])), ...panelRows.filter(unused).map((p) => [p.id, `Not used: ${p.label}`])];
  const G = { low: 'Controllers 1-31 (fine)', high: 'Controllers 65-95', top: 'Controllers 102-119', rest: 'Reserved' };
  const own = (cc) => ({ get: (d) => d[cc], set: (d, v) => { if (v) for (let i = 0; i < MSIZE; i++) if (d[i] === v) d[i] = 0; d[cc] = v; } });
  const mapRows = [
    ...LOW.map((cc) => ({ key: `c${cc}`, group: G.low, label: String(cc), offset: cc, options: CHOICES, control: 'list', ...own(cc) })),
    ...HIGH.map((cc) => ({ key: `c${cc}`, group: cc < 96 ? G.high : G.top, label: String(cc), offset: cc, options: CHOICES, control: 'list', ...own(cc) })),
    ...range(MSIZE).filter((cc) => !mine.includes(cc)).map((cc) => ({ key: `c${cc}`, group: G.rest, label: `Controller ${cc}`, offset: cc, readOnly: true, hidden: true })),
  ];
  const initMap = () => { const d = new Uint8Array(MSIZE); for (const [cc, id] of Object.entries(delivered)) d[cc] = id; return d; };
  const decodeMap = (raw) => { const d = new Uint8Array(MSIZE); for (let i = HEAD_MAP; i + 2 < raw.length - 1; i += 3) d[raw[i] & 127] = (raw[i + 1] << 7) | raw[i + 2]; return d; };

  return {
    model, first, M, kindOf, valueOf,
    settings: settingRows, initSettings, withSetting, allSettings, settingCount: settings.length, SSIZE, bySetting,
    panel: panelRows, initPanel, PSIZE, byLive, control,
    map: mapRows, initMap, decodeMap, MSIZE,
    mapOne: (d, cc) => M.map([[cc, d[cc]]]),
    /** Every controller: the ones without a value first, so that none is taken off again. */
    mapAll: (d) => M.map([...mine.filter((cc) => !d[cc]), ...mine.filter((cc) => d[cc])].map((cc) => [cc, d[cc]])),
    mapPairs: (d) => range(120).filter((cc) => d[cc]).map((cc) => [cc, d[cc]]),
  };
}

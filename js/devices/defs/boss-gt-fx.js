// The effects of BOSS's GT generation (SY-1000 and its GT relatives) as parameters: compressor, distortion, amplifier, EQ,
// noise suppressor, delays, chorus, reverb and an FX slot of 37 types. Addresses belong to the unit's own definition:
// it says where a block sits in its data and how a change is sent. Values are the stored bytes, texts as the unit shows them.
//
//   effectParams('PatchChorus', { at, key, section, group, send })       one effect block
//   fxSlotParams({ at: (block) => offset, key, section, send, masterKey })   an FX slot: on/off, type, the chosen type only
//     at       where the block starts in the object's data
//     send     (offset, bytes) => a parameter's send()
//     masterKey(data) -> 0-11: the key of the patch, for the harmonist's own scales
// boss-gt-fx-data.js holds the tables (tools/boss/sy1000_gen.py: from Roland's MIDI implementation and the maker's editor).

import * as G from './boss-gt-fx-data.js';

// ------------------------------------------------------------------ value texts
const RUN = /^([^{]*)\{(\d+)~(\d+)\}(.*)$/;
const expand = (s) => s.split('|').flatMap((t) => {
  const m = RUN.exec(t);
  return m ? Array.from({ length: m[3] - m[2] + 1 }, (_, i) => `${m[1]}${Number(m[2]) + i}${m[4]}`) : [t];
});
const NUMERIC = /^[-+]?[\d.]+|^[LR]\d+$|^D\d+:E\d+$/;
const plain = (t) => String(t).trim().toLowerCase().replace(/^bpm\s*/, '');

/** Reads the rows of a table module ({LISTS, FMTS}): row -> range and texts of a parameter. */
export function rowReader({ LISTS, FMTS }) {
  const lists = LISTS.map((s) => expand(s));
  const numbers = lists.map((l) => l.length > 32 && l.filter((t) => NUMERIC.test(t)).length > l.length / 2);
  const shared = new Map(); // the same options array for every parameter with the same list
  return ([, bytes, min, max, def, , spec]) => {
    const p = { min, max, default: def, ...(bytes > 1 ? { nibbles: bytes } : {}) };
    if (typeof spec === 'number') {
      const names = lists[spec];
      if (numbers[spec]) {
        p.format = (v) => names[v - min] ?? String(v);
        const low = names.map(plain);
        p.parse = (t) => { const w = plain(t); let k = low.indexOf(w); if (k < 0) k = low.findIndex((x) => x.replace(/[a-z ]+$/, '') === w); return k < 0 ? undefined : min + k; };
      } else {
        const id = `${spec}:${min}`;
        if (!shared.has(id)) shared.set(id, names.map((n, i) => [min + i, n]));
        p.options = shared.get(id);
      }
    } else if (spec) {
      const [add, times, unit] = FMTS[spec.slice(1)];
      const whole = times < 0.1 || Number.isInteger(times);
      p.format = (v) => `${whole ? Math.floor(v * times + add) : (v * times + add).toFixed(1)}${unit}`;
      p.parse = (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round((n - add) / times))) : undefined; };
    }
    return p;
  };
}
export const gtValues = rowReader(G);
export const isSwitch = (options) => options?.length === 2 && options[0][1] === 'OFF' && options[1][1] === 'ON';

/** One parameter from a row. */
export function rowParam(read, row, { at, key, section, group, send }, extra = {}) {
  const v = read(row), offset = at + row[0];
  return {
    key: `${key}_${row[0]}`, label: row[5], section, group, offset, ...v, ...(isSwitch(v.options) ? { control: 'switch' } : {}),
    ...(row[7] === 'fixed' ? { hidden: true, generator: false } : {}), send: send(offset, row[1]), ...extra,
  };
}

// ------------------------------------------------------------------ what applies (get(offset) = the byte there)
const among = (...l) => (v) => l.includes(v);
const SINGLE_DELAY = among(0, 1, 2, 6, 7, 8, 9), DUAL_DELAY = among(3, 4, 5); // DUAL-S, DUAL-P, DUAL L/R
const TWIST = 11, WARP = 10, MOD = 9, PAN = 2;
const delay = (at, get) => {
  const t = get(1);
  if (at === 2) return SINGLE_DELAY(t) || t === WARP;
  if (at === 6 || at === 7) return SINGLE_DELAY(t);
  if (at === 8) return !DUAL_DELAY(t);
  if (at === 9) return t < WARP;
  if (at >= 10 && at <= 23) return DUAL_DELAY(t);
  if (at === 24 || at === 25) return t === MOD;
  if (at === 26) return t >= WARP;
  if (at === 27 || at === 28) return t === TWIST;
  if (at === 29 || at === 30) return t === TWIST && get(27) === at - 29;
  return at !== 31 || t === PAN;
};
const chorus = (at, get) => (at >= 2 && at <= 8 ? get(1) !== 3 : at >= 9 && at <= 22 || at === 24 ? get(1) === 3 : true);
const reverb = (at, get) => at !== 13 || get(1) === 5; // SPRING
export const BRIGHT_AMPS = [1, 2, 6, 9, 10, 12, 20, 22, 24, 26]; // amplifier types with a BRIGHT switch
const USER_SCALE = 29;
export const SHOWN = {
  PatchMstDelay: delay, PatchFxDelay: delay, PatchChorus: chorus, PatchFxChorus: chorus, PatchReverb: reverb, PatchFxReverb: reverb,
  PatchAmp: (at, get) => (at === 10 ? BRIGHT_AMPS.includes(get(1)) : at < 16 || get(14) !== 0),
  PatchFxHarmonist: (at, get) => (at === 2 || (at >= 10 && at <= 14) ? get(0) > 0 : at >= 27 ? get(0) > 0 && get(2) === USER_SCALE : at < 15 || get(1) === USER_SCALE),
  PatchFxHumanizer: (at, get) => (at === 3 ? get(0) === 0 : at !== 6 || get(0) === 1),
  PatchFxPan: (at, get) => (at === 5 ? get(0) === 1 : at < 1 || at > 3 || get(0) === 0),
  PatchFxPitchShift: (at, get) => (at === 2 || at >= 12 ? get(0) > 0 : true),
};
/** The bytes that decide what else is shown. */
const DECIDES = {
  PatchMstDelay: [1, 27], PatchFxDelay: [1, 27], PatchChorus: [1], PatchFxChorus: [1], PatchReverb: [1], PatchFxReverb: [1], PatchAmp: [1, 14],
  PatchFxHarmonist: [0, 1, 2], PatchFxHumanizer: [0], PatchFxPan: [0], PatchFxPitchShift: [0],
};
const NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** The parameters of one effect block. used(data): the block applies at all (an FX slot's chosen type). */
export function effectParams(block, { used = null, masterKey = null, ...where }) {
  const shown = SHOWN[block], decides = DECIDES[block] ?? [];
  return G.BLOCKS[block].map((row) => {
    const at = row[0], scale = block === 'PatchFxHarmonist' && at >= 15;
    if (row[7] === 'fixed') return rowParam(gtValues, row, where);
    const card = row[7].includes(':') || / (DUAL|MOD|TWIST)$/.test(row[7]) ? `${where.group}: ${row[7].split(/[: ]/).at(-1)}` : where.group;
    return rowParam(gtValues, row, { ...where, group: scale ? `${where.group}: ${at < 27 ? 'HR1' : 'HR2'} USER scale` : card }, {
      ...(decides.includes(at) ? { relayout: true } : {}),
      ...(shown || used ? {
        dynamic: (d) => {
          if ((used && !used(d)) || (shown && !shown(at, (o) => d[where.at + o]))) return { hidden: true };
          return scale && masterKey ? { label: `${at < 27 ? 'HR1' : 'HR2'}:${NOTES[((at - 15) % 12 + masterKey(d)) % 12]}` } : {};
        },
      } : {}),
    });
  });
}

// ------------------------------------------------------------------ an FX slot
const typeRow = G.BLOCKS.PatchFx.find((r) => r[5] === 'TYPE');
/** The effect types as the unit names them, and their blocks: [name, block]. */
export const FX_TYPES = gtValues(typeRow).options.map(([, name]) => {
  const block = Object.keys(G.BLOCKS).find((b) => b.startsWith('PatchFx') && b !== 'PatchFx' && G.BLOCKS[b].some((r) => r[7] === name));
  return [name, block];
});
export function fxSlotParams({ at, key, section, group = 'Effect', send, masterKey }) {
  const base = at('PatchFx');
  return [
    ...G.BLOCKS.PatchFx.map((row) => rowParam(gtValues, row, { at: base, key, section, group, send }, row === typeRow ? { relayout: true } : {})),
    ...FX_TYPES.flatMap(([name, block], t) => effectParams(block, { at: at(block), key: `${key}t${t}`, section, group: name, send, masterKey, used: (d) => d[base + typeRow[0]] === t })),
  ];
}

/** Curve settings (obj.groupInfo eq) of a four-band EQ block whose first band parameter is LOW GAIN. */
export function gtEq(key, first = 1) {
  const k = (i) => `${key}_${first + i}`;
  return { range: 20, bands: [
    { type: 'lowshelf', freq: 100, gain: k(0), label: 'Low' }, { type: 'peak', freq: k(2), q: k(3), gain: k(4), label: 'Low-mid' },
    { type: 'peak', freq: k(5), q: k(6), gain: k(7), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: k(1), label: 'High' },
  ] };
}

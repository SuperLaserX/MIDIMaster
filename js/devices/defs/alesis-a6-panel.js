// The Andromeda A6's panel as it goes out: every knob and most buttons send four controllers on the unit's MIDI channel (in a
// mix, on the channel's): CC 99 the page and CC 98 the knob, as in the editor's own edit message, then CC 6 and CC 38 the
// position of the knob, 0-4095 (a button: its value). What a position means is the OS's own reckoning, a routine for each kind of
// knob; tools/alesis/emu/check_a6.mjs (panel) compares every position of every knob with it.
import { KNOBS } from './alesis-a6-data.js';
import { curveTable } from './alesis-a6-params.js';

const TOP = 4095;
const level = (c, i) => (i === 255 ? 65536 : curveTable(c)(i, false)); // the last level is 65536, more than a word holds
/** A curve with 256 levels at 0-65535. */
function curve(c, x) { const i = x >> 8, a = level(c, i); return i < 255 ? a + (((level(c, i + 1) - a) * (x & 255)) >> 8) : a; }
const word = (x) => (x === 65536 ? 65535 : x);
function rise(x) { const i = x >> 4, at = (k) => 65536 - level(6, 255 - k), a = at(i); return i < 255 ? a + (((at(i + 1) - a) * (x & 15)) >> 4) : a; }
const time = (x) => Math.min(65535, rise(x));
/** Around the middle: nothing within `dead`, then a step every 2^shift positions, up to `max`. */
const middle = (x, dead, shift, max) => { const v = x - 2048; return Math.abs(v) < dead ? 0 : Math.max(-max, Math.min(max, (v < 0 ? v + dead : v - dead) >> shift)); };
const shifted = (x, by, top) => (x === TOP ? top : x << by);
const centred = (x, by, end) => (x === TOP ? end : x === 0 ? -end : (x - 2048) * by);
const TICKS = [2, 3, 3, 3, 3, 4, 6, 6, 6, 6, 8, 9, 12, 12, 12, 12, 16, 18, 24, 24, 24, 32, 36, 48, 48, 72, 96, 192, 288, 384, 480, 576, 672, 768, 864, 960, 1056, 1152, 1248, 1344, 1440, 1536, 1632, 1728, 1824, 1920, 2016, 2112, 2208, 2304, 3072, 3840, 4608, 5376, 6144, 6528, 6912, 7680, 8448, 9216, 9984, 10752, 11520, 11904];
const SCALE = {
  list: (x, lo, hi) => { const n = hi - lo + 1; return lo + Math.min(n - 1, Math.floor((n * x) / TOP)); },
  half: (x) => (x > 2047 ? 1 : 0), sign: (x) => (x < 2048 ? -1 : 1), third: (x) => (x < 1023 ? -1 : x < 3072 ? 0 : 1), loop: (x) => (x < 1366 ? 1 : x < 2671 ? -1 : 0),
  two: (x) => centred(x, 32, 65534), one: (x) => centred(x, 16, 32768), quarter: (x) => centred(x, 8, 16384),
  word: (x) => shifted(x, 4, 65535), word1: (x) => shifted(x, 4, 65536), level: (x) => shifted(x, 3, 32768), level1: (x) => shifted(x, 3, 32767), inverse: (x) => shifted(TOP - x, 3, 32768),
  curved: (x) => (x === TOP ? 32768 : time(x) >> 1), time, time1: (x) => Math.max(1, time(x)), porta: (x) => time(x) >> 2, gate: (x) => Math.max(1, Math.min(49995, time(x))),
  period: (x) => (x < 1 ? 65535 : Math.max(2, Math.min(65535, Math.floor(0xffffff / (x << 4)) - 256))), hold: (x) => Math.max(5, Math.min(32768, rise(TOP - x) >> 1)),
  semi: (x) => middle(x, 24, 5, 60), cents: (x) => middle(x, 24, 4, 100), fine: (x) => middle(x, 48, 4, 100), tune: (x) => middle(x, 408, 0, 4096),
  count: (x) => { const v = x >> 4; return v > 248 ? 255 : v > 240 ? 248 : v; }, ticks: (x) => TICKS[x >> 6],
  filter: (x) => word(curve(1, word(curve(5, x << 4)))), tempo: (x) => Math.max(60, Math.min(65535, curve(1, word(curve(2, word(curve(3, (TOP - x) << 4))))))), same: (x) => x,
};
const knobs = new Map(Object.entries(KNOBS).flatMap(([kind, list]) => list.split(' ').map((t) => { const [page, knob, lo, hi] = t.split('.').map(Number); return [`${page},${knob}`, (x) => SCALE[kind](x, lo, hi)]; })));
/** The value in the edit message that a knob at `position` stands for; null for a button. */
export const knobValue = (page, knob, position) => knobs.get(`${page},${knob}`)?.(Math.max(0, Math.min(TOP, position))) ?? null;

/** Knobs of the panel that do the same as one on the display's pages. */
const SAME = { '17,0': [17, 8], '17,1': [17, 10], '17,2': [17, 9], '17,3': [17, 11], '17,4': [17, 12], '17,5': [17, 7], '18,2': [18, 4], '18,3': [18, 6], '19,2': [19, 5], '19,3': [19, 7], '20,0': [20, 6], '20,1': [20, 7], '20,2': [20, 8], '20,3': [20, 10], '20,4': [20, 11],
  '28,10': [28, 9], '28,12': [28, 11], '28,14': [28, 13], '28,16': [28, 15], '28,18': [28, 17] };
export const sameKnob = (page, knob) => SAME[`${page},${knob}`] ?? [page, knob];

/** Puts the controllers together: takes each short message, gives { channel, page, knob, position } when one is complete. */
export function panelReader() {
  const at = Array.from({ length: 16 }, () => ({}));
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const channel = raw[0] & 15, s = at[channel], v = raw[2];
    if (raw[1] === 99) { s.page = v; s.knob = s.high = undefined; } else if (raw[1] === 98) { s.knob = v; s.high = undefined; } else if (raw[1] === 6) s.high = v;
    else if (raw[1] === 38 && s.page !== undefined && s.knob !== undefined && s.high !== undefined) { const r = { channel, page: s.page, knob: s.knob, position: (s.high << 7) | v }; s.high = undefined; return r; }
    return null;
  };
}

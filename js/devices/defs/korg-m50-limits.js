// Korg M50 family: settings the unit limits by the ones next to them. It does so for every change message (setters 083D1AC4, 084BB248,
// 084BF58C, 084C547C, 084C475C of the M50's program), so the pages do the same. docs/devices/korg-m50.md.
import { readParam, writeParam } from '../../core/model/memmap.js';

/** The keys and the velocities a slope takes, for each of its 16 settings (09605B48, 09605B38). */
const KEYS = [0, 1, 2, 3, 4, 6, 8, 10, 12, 18, 24, 30, 36, 48, 60, 72], VELOCITIES = Array.from({ length: 16 }, (_, i) => 8 * i);
const widest = (table, room) => { let n = 0; while (n < 15 && table[n + 1] <= room) n++; return n; };
const PRESETS = 5; // UP to RANDOM
const TRACK = ['Key Low', 'Center', 'Key High'];

/** p with a range that follows the data: of(d) -> [lowest, highest]. */
export function ranged(p, of) {
  const plain = { ...p, dynamic: null };
  const limits = (d) => { const [lo, hi] = of(d); return { min: Math.max(p.min, lo ?? p.min), max: Math.min(p.max, hi ?? p.max) }; };
  return {
    ...p, set: (d, v) => { const { min, max } = limits(d); writeParam(d, plain, v < min ? min : v > max ? max : v); },
    dynamic: (d, ctx) => {
      const more = p.dynamic?.(d, ctx) ?? {}, now = readParam(d, plain), { min, max } = limits(d), list = more.options ?? p.options;
      // what is there now stays in the range, but not a value the unit never takes (its empty program has velocity 0 from 1 to 127)
      return { ...more, min: Math.min(min, Math.max(now, p.min)), max: Math.max(max, Math.min(now, p.max)), ...(list ? { options: list.filter(([v]) => v === now || (v >= min && v <= max)) } : {}) };
    },
  };
}

/** The parameters of a program, combination or song with the unit's limits. */
export function withLimits(params) {
  const at = new Map(params.map((p) => [`${p.g}:${p.group}:${p.label}`, p])), out = new Map();
  const near = (p, label) => at.get(`${p.g}:${p.group}:${label}`), read = (p) => (d) => readParam(d, p);
  for (const p of params) {
    if (p.g === undefined || p.fx) continue;
    const zone = /^(Bottom|Top) (Key|Velocity)( Slope)?$/.exec(p.label);
    if (zone && near(p, `Top ${zone[2]} Slope`)) { // a timbre or track: the two slopes are between the two ends
      const [, end, what, slope] = zone, table = what === 'Key' ? KEYS : VELOCITIES, other = end === 'Top' ? 'Bottom' : 'Top';
      const bottom = read(near(p, `Bottom ${what}`)), top = read(near(p, `Top ${what}`)), wide = [read(near(p, `Bottom ${what} Slope`)), read(near(p, `Top ${what} Slope`))], beside = read(near(p, `${other} ${what} Slope`));
      const both = (d) => table[wide[0](d)] + table[wide[1](d)];
      out.set(p, ranged(p, slope ? (d) => [0, widest(table, top(d) - bottom(d) - table[beside(d)])] : end === 'Top' ? (d) => [bottom(d) + both(d), null] : (d) => [null, top(d) - both(d)]));
      continue;
    }
    if (/^Arpeggiator( [AB])?$/.test(p.group) && /^(Gate|Velocity)$/.test(p.label)) { // the last choice, Step, needs a pattern with steps: not a preset
      const pattern = read(near(p, 'Pattern'));
      out.set(p, ranged(p, (d) => [null, pattern(d) < PRESETS ? p.max - 1 : null]));
      continue;
    }
    const pair = /^(.*?)(Bottom|Top)( Key| Velocity)?$/.exec(p.label), mate = pair && near(p, `${pair[1]}${pair[2] === 'Top' ? 'Bottom' : 'Top'}${pair[3] ?? ''}`);
    if (mate) { const v = read(mate); out.set(p, ranged(p, pair[2] === 'Top' ? (d) => [v(d), null] : (d) => [null, v(d)])); continue; }
    const k = TRACK.indexOf(p.label);
    if (k >= 0 && near(p, TRACK[1])) {
      const [low, high] = [near(p, TRACK[k - 1]), near(p, TRACK[k + 1])].map((q) => (q ? read(q) : null));
      out.set(p, ranged(p, (d) => [low?.(d), high?.(d)]));
    }
  }
  return params.map((p) => out.get(p) ?? p);
}

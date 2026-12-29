// Units whose settings are single controllers that MIDI can set but, as a rule, not read: a table of settings gives the
// parameters, the messages, the reader of what the unit's own controls send, and a demo unit.
//
// A row: { key, section, group, label, ...where, def, min, max, options, format, help, ch }
//   where   cc: 74            one controller, 0-127
//           cc2: [16, 48]     a pair, 14 bits (0-16383), the high half first
//           cc8: [16, 48]     a pair, 8 bits (0-255): the high 7 bits, then the last bit as 0 or 64
//           nrpn: [1, 18]     CC 99, CC 98, then the value in CC 6; nrpn2: 14 bits, in CC 6 and CC 38
//   ch      (ctx) -> 0-15     the row's own channel, else the one of the object
// Each value takes two bytes of the object's data, high first, in the order of the rows.

const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const num = (n, from = 0) => range(n, from).map((i) => [i, String(i)]);
export const names = (...t) => t.map((x, i) => [i, x]);
export const ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
/** Counted from 64. */
export const CENTER = { def: 64, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 64 : null; } };
/** Counted from 128, of a value of 8 bits. */
export const CENTER8 = { def: 128, format: (v) => (v > 128 ? `+${v - 128}` : String(v - 128)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 128 : null; } };
/** Named ranges of a controller: steps([0, 'Sine'], [16, 'Triangle']): the lowest value of each is sent, any value of the range shows its name. */
export const steps = (...list) => ({ options: list, stepped: true });
export const SWITCH = { ...steps([0, 'Off'], [64, 'On']), control: 'switch' };
export const chan = (ctx) => (ctx?.channel ?? 0) & 15;

const topOf = (r) => (r.cc2 || r.nrpn2 ? 16383 : r.cc8 ? 255 : 127);
export const lowest = (r) => (r.options ? r.options[0][0] : r.min ?? 0);
export const highest = (r) => (r.options ? r.options.at(-1)[0] : r.max ?? topOf(r));

/** The messages that set row r to v on channel ch. */
export function messages(r, v, ch) {
  const st = 0xb0 | ch;
  if (r.cc !== undefined) return [[st, r.cc, v]];
  if (r.cc2) return [[st, r.cc2[0], v >> 7], [st, r.cc2[1], v & 127]];
  if (r.cc8) return [[st, r.cc8[0], v >> 1], [st, r.cc8[1], (v & 1) << 6]];
  const [hi, lo] = r.nrpn || r.nrpn2, at = [[st, 99, hi], [st, 98, lo]];
  return r.nrpn ? [...at, [st, 6, v]] : [...at, [st, 6, v >> 7], [st, 38, v & 127]];
}

/** What controllers mean: take(raw) -> [{ row, v }] for every row a message completes (v as the unit counts it), or []. */
export function listener(rows, channelOf) {
  const cc = new Map(), low = new Map(), nr = new Map(), add = (m, k, r) => m.set(k, [...(m.get(k) || []), r]);
  for (const r of rows) {
    if (r.cc !== undefined) add(cc, r.cc, r);
    const pair = r.cc2 || r.cc8; if (pair) { add(cc, pair[0], r); add(low, pair[1], r); }
    const n = r.nrpn || r.nrpn2; if (n) add(nr, n[0] * 128 + n[1], r);
  }
  const held = new Map(), at = range(16).map(() => ({ hi: null, lo: null }));
  return (raw, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0) return [];
    const ch = raw[0] & 15, [, c, v] = raw, s = at[ch], mine = (l) => (l || []).filter((r) => channelOf(r, ctx) === ch), out = [];
    if (nr.size) { // without such rows 98 to 101 are controllers like any other
      if (c === 99) { s.hi = v; return []; }
      if (c === 98) { s.lo = v; return []; }
      if (c === 100 || c === 101) { s.hi = s.lo = null; return []; }
    }
    if ((c === 6 || c === 38) && s.hi !== null && s.lo !== null) {
      for (const r of mine(nr.get(s.hi * 128 + s.lo))) {
        if (r.nrpn) { if (c === 6) out.push({ row: r, v }); } else if (c === 6) { held.set(r.key, v); out.push({ row: r, v: v << 7 }); } else if (held.has(r.key)) out.push({ row: r, v: (held.get(r.key) << 7) | v });
      }
      return out;
    }
    for (const r of mine(cc.get(c))) {
      if (r.cc !== undefined) out.push({ row: r, v });
      else { held.set(r.key, v); out.push({ row: r, v: r.cc8 ? v << 1 : v << 7 }); }
    }
    for (const r of mine(low.get(c))) if (held.has(r.key)) out.push({ row: r, v: r.cc8 ? (held.get(r.key) << 1) | (v >> 6) : (held.get(r.key) << 7) | v });
    return out;
  };
}

/** A page of such settings. channel: (ctx) -> the channel of rows without their own. */
export function liveTable(rows, { channel = chan } = {}) {
  const channelOf = (r, ctx) => (r.ch ? r.ch(ctx) : channel(ctx)) & 15;
  const place = new Map(rows.map((r, i) => [r.key, 2 * i])), byKey = new Map(rows.map((r) => [r.key, r]));
  if (place.size !== rows.length) throw new Error('a key is used twice');
  const get = (d, key) => (d[place.get(key)] << 8) | d[place.get(key) + 1];
  const set = (d, key, v) => { const r = byKey.get(key), at = place.get(key); let x = Math.max(lowest(r), Math.min(highest(r), Math.round(v)));
    if (r.stepped) x = r.options.reduce((b, [n]) => (n <= v ? n : b), r.options[0][0]); d[at] = x >> 8; d[at + 1] = x & 255; return d; };
  const params = rows.map((r) => {
    const { cc, cc2, cc8, nrpn, nrpn2, def, ch, min, max, stepped, ...rest } = r;
    return { ...rest, offset: place.get(r.key), size: 2, ...(r.options ? {} : { min: lowest(r), max: highest(r) }), send: (v, ctx) => messages(r, v, channelOf(r, ctx)) };
  });
  const init = () => { const d = new Uint8Array(2 * rows.length); for (const r of rows) set(d, r.key, r.def ?? lowest(r)); return d; };
  const all = (d, ctx, which = rows) => which.flatMap((r) => messages(r, get(d, r.key), channelOf(r, ctx)));
  /** receive() of an object: a copy with the new values, or null. */
  const receiver = () => { const take = listener(rows, channelOf); return (raw, d, ctx) => { const got = take(raw, ctx); if (!got.length) return null; const o = Uint8Array.from(d); for (const x of got) set(o, x.row.key, x.v); return o; }; };
  const groups = [...new Set(rows.map((r) => r.group))];
  /** One page: the object of a definition; what the unit does not tell is said in the note. */
  const object = (o) => ({ size: 2 * rows.length, init, params, cols: 3, name: () => '', autoLoad: false, fetchOnOpen: false, layout: groups.map((group) => ({ group })), receive: receiver(), ...o });
  /** A demo unit that takes the settings and answers nothing. channel: the one it listens on. */
  const simulate = (ctx = { channel: 0 }) => { const st = { data: init() }, rx = receiver(); return { state: st, handle(m) { st.data = rx(m, st.data, ctx) ?? st.data; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } }; };
  return { object, simulate, rows, params, size: 2 * rows.length, init, get, set, all, receiver, groups, byKey };
}

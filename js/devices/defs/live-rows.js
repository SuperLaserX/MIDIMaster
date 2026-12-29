// Settings that MIDI can set and follow but not ask for: the page keeps what it knows (changed here, or told by the unit) apart from what it does not
// know, which it shows as "?" and never sends. Made for units known from their manuals only (yamaha-electone.js, hammond-live.js).
export const UNKNOWN = 0xffffff; // a list shows it as "?"
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
/** A switch. on: the value of "on"; any other value but 0 that comes in counts as on. */
export const ON = { options: [[0, 'Off'], [1, 'On']], control: 'switch', on: 1 };
export const list = (...l) => ({ options: l.map((x, i) => (Array.isArray(x) ? x : [i, x])) });
export const signed = (mid, unit = '') => ({ format: (v) => `${v > mid ? '+' : ''}${v - mid}${unit}`, parse: (t) => { const x = Number.parseInt(t, 10); return Number.isFinite(x) ? x + mid : null; } });
export const NOTE = 'MIDI cannot ask for these settings: a "?" becomes a value when you change it here or on the unit.';

/** A page of such settings. rows: parameters with def (the place of an unknown knob) and on; messages(row, v, ctx) -> [[bytes]];
 *  read(raw, ctx) -> null, 'new' (everything changed: nothing is known any more) or [row, value]; max(row): the highest value without max or options.
 *  A row with resets chooses a stored sound: resets(other row) says which others it changes, so that they are not known any more. */
export function liveObject({ key, rows, messages, read, max: maxOf = () => 127, unit, note, ...o }) {
  const at = new Map(rows.map((r, i) => [r.key, 4 * i])), low = (r) => (r.options ? Math.min(...r.options.map(([v]) => v)) : r.min ?? 0), high = (r) => (r.options ? Math.max(...r.options.map(([v]) => v)) : r.max ?? maxOf(r));
  const get = (d, r) => { const i = at.get(r.key); return (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]; }, known = (d, r) => d[at.get(r.key)] === 1;
  const put = (d, r, v) => { const i = at.get(r.key); d[i] = v === UNKNOWN ? 0 : 1; d[i + 1] = v >> 16; d[i + 2] = (v >> 8) & 255; d[i + 3] = v & 255; };
  const forget = (d, r) => { put(d, r, r.options ? UNKNOWN : r.def ?? low(r)); d[at.get(r.key)] = 0; };
  const init = () => { const d = new Uint8Array(4 * rows.length); for (const r of rows) forget(d, r); return d; };
  const resets = (d, r) => { for (const x of rows) if (x !== r && r.resets(x) && known(d, x)) forget(d, x); };
  const receive = (raw, d, ctx) => {
    const e = read(raw, ctx); if (!e) return null;
    const n = Uint8Array.from(d);
    if (e === 'new') { for (const r of rows) if (known(n, r)) forget(n, r); return n.some((x, i) => x !== d[i]) ? n : null; }
    const [r, v0] = e, v = r.on !== undefined && v0 ? r.on : v0; if (!at.has(r.key) || v === null || v < low(r) || v > high(r)) return null;
    if (r.resets) resets(n, r); put(n, r, v); return n;
  };
  const params = rows.map((r, i) => {
    const { key: k, label, group, section, options, control, help, format, parse, bar } = r;
    const p = { key: k, label, group, offset: 4 * i, size: 4, get: (d) => get(d, r), set: (d, v) => put(d, r, v), send: (v, ctx) => (v === UNKNOWN ? [] : messages(r, v, ctx)) };
    for (const [n, x] of Object.entries({ section, options, control, help, format, parse, bar })) if (x !== undefined) p[n] = x;
    if (r.resets) Object.assign(p, { relayout: true, after: (d) => resets(d, r) });
    if (!options) Object.assign(p, { min: low(r), max: high(r), dynamic: (d) => (known(d, r) ? {} : { format: () => '?' }) });
    else p.dynamic = (d) => (known(d, r) ? {} : { control: 'list', options: [[UNKNOWN, '?'], ...options] }); // (a switch too: a lamp would say Off)
    return p;
  });
  return {
    key, size: 4 * rows.length, init, params, receive, autoLoad: false, fetchOnOpen: false, mainlib: false, generator: false, name: () => '', cols: 3, ...o, note: note ? `${NOTE} ${note}` : NOTE,
    sendAll: { label: `Send to ${unit}`, title: 'Sends what this page knows: the settings changed here or told by the unit. Nothing is stored', memory: false, build: (d, ctx) => rows.filter((r) => known(d, r)).flatMap((r) => messages(r, get(d, r), ctx)) },
    _rows: rows,
  };
}

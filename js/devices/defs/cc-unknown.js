// Units that take and send controllers but cannot be read at all: nobody knows what a setting is until it is set here or moved on the unit.
// A table of cc-live.js where such a setting shows "?", is never sent, and becomes known with the first change from either side.
//
// Rows as in cc-live.js, and:
//   onoff: true    a switch: 0 and 127 are sent, 0-63 reads Off and 64-127 On
//   def: null      the plain sound leaves it at "?" (a scale that no document gives, a tuning)
// In the data an unknown setting is FF FF.

import { liveTable, lowest, highest, chan } from './cc-live.js';

const unread = (follows) => `This unit cannot be read: a setting shows "?" until you set it here${follows ? ' or move it on the unit' : ''}.`;
const OFFON = [[0, 'Off'], [127, 'On']];
export const fx = (key, section, group, label, cc, more) => ({ key, section, group, label, cc, ...more });
export const sw = (key, section, group, label, cc, more) => ({ key, section, group, label, cc, onoff: true, options: OFFON, control: 'switch', ...more });

/** An action that selects a stored sound by Program Change. count, first: the number of the first one; pad: digits; channel: true when it goes on a channel of its own. */
export const chooser = ({ count, first = 1, pad = 0, prefix = '', word = 'program', channel = false, text = '' }, blank) => ({ label: `Select a ${word}...`, title: `Selects a stored ${word}. All settings are "?" then`, run: async (api) => {
  const list = (n, f) => Array.from({ length: n }, (_, i) => ({ value: String(i), label: f(i) })), ch = chan(api.ctx);
  const f = await api.form(`Select a ${word}`, [...(channel ? [{ key: 'ch', label: 'Master channel', type: 'select', value: String(ch), options: list(16, (i) => String(i + 1)) }] : []), { key: 'n', label: `${word[0].toUpperCase()}${word.slice(1)}`, type: 'select', value: '0', options: list(count, (i) => prefix + String(i + first).padStart(pad, '0')) }], 'Select', `${text ? `${text} ` : ''}Changes that you have not stored on the unit are lost.`);
  if (!f) return;
  api.send([0xc0 | ((channel ? Number(f.ch) : ch) & 15), Math.max(0, Math.min(count - 1, Number(f.n) || 0))]); api.setData(blank());
} });

/** programs: true when the unit sends a Program Change as it takes another sound (all settings are unknown then). */
export function openTable(rows, { channel = chan, programs = true } = {}) {
  const t = liveTable(rows.map((r) => ({ ...r, def: r.def ?? undefined })), { channel });
  const at = new Map(rows.map((r, i) => [r.key, 2 * i])), row = new Map(rows.map((r) => [r.key, r])), size = t.size;
  const known = (d, key) => d[at.get(key)] !== 0xff;
  const forget = (d, key) => { const i = at.get(key); d[i] = d[i + 1] = 0xff; return d; };
  const blank = () => new Uint8Array(size).fill(0xff);
  const plain = () => { const d = t.init(); for (const r of rows) if (r.def === null) forget(d, r.key); return d; };
  const value = (d, key) => (known(d, key) ? t.get(d, key) : null);
  const set = (d, key, v) => { const r = row.get(key); return t.set(d, key, r.onoff ? (v >= 64 ? 127 : 0) : v); };
  const params = t.params.map((p) => {
    const r = row.get(p.key), q = lowest(r) - 1, shown = p.format || ((v) => `${v}${p.unit || ''}`), name = (v) => r.options.find(([x]) => x === v)?.[1] ?? String(v);
    const x = { ...p,
      get: (d) => (known(d, p.key) ? t.get(d, p.key) : q),
      set: (d, v) => (v > q ? set(d, p.key, v) : known(d, p.key) ? set(d, p.key, lowest(r)) : d),
      send: (_v, ctx, d) => (known(d, p.key) ? p.send(t.get(d, p.key), ctx) : null),
      // while it is unknown there is one more choice, below the lowest value
      dynamic: (d) => (known(d, p.key) ? {} : r.options ? { control: 'list', options: [[q, '?'], ...r.options], format: (v) => (v > q ? name(v) : '?') } : { min: q, format: (v) => (v > q ? shown(v) : known(d, p.key) ? shown(lowest(r)) : '?') }) };
    delete x.onoff; return x;
  });
  const receiver = () => { const take = t.receiver(), only = new Map(rows.map((r) => [r.key, r.onoff]));
    return (raw, d, ctx) => {
      if (programs && raw[0] === (0xc0 | (channel(ctx) & 15))) return blank();
      const o = take(raw, d, ctx); if (!o) return null;
      for (const [k, on] of only) if (on && known(o, k)) set(o, k, t.get(o, k));
      return o;
    }; };
  const all = (d, ctx) => rows.filter((r) => known(d, r.key)).flatMap((r) => t.params[at.get(r.key) / 2].send(t.get(d, r.key), ctx));
  /** The page of a sound. unit: its short name; follows: false when the unit does not send its knobs; choose: see chooser(); send: more for sendAll. */
  const page = ({ unit, note = '', generator = true, follows = true, plainAction = true, choose, send, actions = [], ...o }) => t.object({
    init: blank, params, receive: receiver(), generator: generator && { range: (p) => { const r = row.get(p.key); return r.options ? { values: r.options.map(([v]) => v) } : { min: lowest(r), max: highest(r) }; }, ...(generator === true ? {} : generator) },
    note: `${unread(follows)}${note ? ` ${note}` : ''}`,
    sendAll: { label: `Send to the ${unit}`, title: 'Sends every setting that is not "?". Heard at once, not stored on the unit', memory: false, build: all, ...send },
    actions: [...(plainAction ? [{ label: 'Plain sound', title: 'Start from a plain sound (not sent until you change something or press Send)', run: (api) => api.setData(plain()) }] : []),
      { label: 'Set all to ?', title: 'Use this after you choose another sound on the unit', run: (api) => api.setData(blank()) }, ...(choose ? [chooser(choose, blank)] : []), ...actions],
    ...o,
  });
  const simulate = (ctx = { channel: 0 }) => { const rx = receiver(), state = { data: blank() }; return { state, handle(m) { state.data = rx(m, state.data, ctx) ?? state.data; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } }; };
  return { rows, params, size, channel, init: blank, plain, known, forget, value, set, all, receiver, page, simulate, live: t };
}

/** A demo unit of several tables. */
export function simulateAll(tables) { const sims = Object.entries(tables).map(([k, t]) => [k, t.simulate()]), state = Object.fromEntries(sims.map(([k, s]) => [k, s.state])); return { state, handle: (m) => { let r = []; for (const [, s] of sims) r = s.handle(m); return r; } }; }

// Kurzweil PC88, ME-1 and MicroPiano: units that take programs and controllers over MIDI and answer nothing. From their manuals only: fromDocs.
// See docs/devices/kurzweil-pc88.md.
import { liveObject, range } from './live-rows.js';

const channel = (ctx) => (ctx?.channel ?? 0) & 15, chosen = (r, ctx) => r.ch ?? channel(ctx), low7 = (v) => v & 127;
/** The messages of a row: voice (bank * 128 + program), pc (a program alone), cc, or rpn (raw(v): the 14 bits of a value). */
export function messages(r, v, ctx) {
  const ch = chosen(r, ctx), cc = (n, x) => [0xb0 | ch, n, x];
  if (r.voice) return [cc(0, 0), cc(32, v >> 7), [0xc0 | ch, low7(v)]];
  if (r.pc) return [[0xc0 | ch, v]];
  if (r.cc !== undefined) return [cc(r.cc, v)];
  const x = r.raw(v); return [cc(101, 0), cc(100, r.rpn), cc(6, x >> 7), ...(r.fine ? [cc(38, low7(x))] : [])];
}
/** What a message says: [row, value] or null. Bank and parameter numbers are kept for each channel. */
export function reader(rows) {
  const st = range(16).map(() => ({ bank: null, rpn: null }));
  return (raw, ctx) => {
    const kind = raw[0] & 0xf0, ch = raw[0] & 15, s = st[ch], mine = rows.filter((r) => chosen(r, ctx) === ch);
    if (kind === 0xc0) { const r = mine.find((x) => x.voice || x.pc); if (!r) return null; const v = r.voice ? (s.bank ?? 0) * 128 + raw[1] : raw[1]; return r.options.some(([x]) => x === v) ? [r, v] : null; }
    if (kind !== 0xb0) return null; const [, n, v] = raw;
    if (n === 0) return null; if (n === 32) { s.bank = v; return null; }
    if (n === 100) { s.rpn = v; return null; } if (n === 101 || n === 98 || n === 99) { if (n !== 101 || v) s.rpn = null; return null; }
    if (n === 6 && s.rpn !== null) { const r = mine.find((x) => x.rpn === s.rpn && !x.fine); return r ? [r, r.near(v << 7)] : ((s.high = v), null); }
    if (n === 38 && s.rpn !== null) { const r = mine.find((x) => x.rpn === s.rpn && x.fine); return r && s.high !== undefined ? [r, r.near((s.high << 7) | v)] : null; }
    const r = mine.find((x) => x.cc === n); return r ? [r, r.near ? r.near(v) : v] : null;
  };
}
export const page = (o) => liveObject({ ...o, messages, read: reader(o.rows) });
export const PAN = { def: 64, format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : 'center'), parse: (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? 64 + (m[1].toUpperCase() === 'L' ? -1 : 1) * Number(m[2]) : /^\s*c/i.test(t) ? 64 : null; } };
/** A page with the 16 channels: a voice and controllers for each. more: [key, label, cc, extra]. */
export const channels = ({ unit, voices, more = [], note, help }) => {
  const rows = range(16).flatMap((c) => [['voice', 'Program', null, { voice: true, options: voices, help }], ['volume', 'Volume', 7, { def: 100 }], ['pan', 'Pan', 10, PAN], ['expression', 'Expression', 11, { def: 127 }], ...more].map(([k, label, cc, x]) => ({ key: `c${c + 1}.${k}`, label, group: 'Channels', ch: c, ...(cc === null ? {} : { cc }), ...x })));
  const keys = [...new Set(rows.map((r) => r.key.split('.')[1]))];
  return page({ key: 'channels', page: 'Channels', icon: '▤', label: 'Channels', unit, note, rows, layout: [{ group: 'Channels', wide: true, rows: range(16).map((c) => ({ label: String(c + 1), keys: keys.map((k) => `c${c + 1}.${k}`) })) }] });
};
/** What the three definitions share. inOnly: the unit has no MIDI OUT. */
export function unitDef({ name, objects, inOnly, setup = [], ...o }) {
  return {
    fromDocs: true, deviceId: false, identity: false, minGap: 5, recognise: () => false, isOwn: () => false, requests: [], objects, unitSetup: setup,
    simulate: () => { const st = objects.map((x) => x.init()); return { state: st, handle: (raw) => { objects.forEach((x, i) => { st[i] = x.receive(raw, st[i], { channel: 0 }) ?? st[i]; }); return []; } }; },
    ...(inOnly ? { linkNeeds: { reply: `a MIDI OUT, which the ${name} does not have` }, link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['cc', 'pc', 'notes', 'bend'], note: `The ${name} has a MIDI IN only: the editor sends, nothing comes back.` }) } : {}), ...o,
  };
}

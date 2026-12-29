// Roland digital pianos HP-1000S (1989) and HP-3500S, HP-4000S, HP-5000S (1988), from their owner's manuals only (docs/devices/roland-hp1000s.md).
// They take channel messages and a few one-way data sets (device 00H, model 1AH) and answer no request.
import { ROLAND, checksum } from '../../core/midi/roland.js';
import { liveObject } from './live-rows.js';

const HEAD = [0xf0, ROLAND, 0, 0x1a, 0x12], SWITCH = { options: [[0, 'Off'], [127, 'On']], control: 'switch', on: 127 };
export const data = (at, v) => [...HEAD, 0, at, v, checksum([0, at, v]), 0xf7];
export const isOwn = (raw) => HEAD.every((v, i) => raw?.[i] === v);
export const parse = (raw) => (isOwn(raw) && raw.length === 10 && raw[5] === 0 && checksum(Array.from(raw.slice(5, 8))) === raw[8] ? { at: raw[6], v: raw[7] } : null);
const channel = (ctx) => (ctx?.channel ?? 0) & 15, chosen = (r, ctx) => r.ch ?? channel(ctx);

/** A row is a program change (pc), a controller (cc) or a data set (at); near: what a received value means. */
const messages = (r, v, ctx) => (r.at !== undefined ? [data(r.at, v)] : r.pc ? [[0xc0 | chosen(r, ctx), v]] : [[0xb0 | chosen(r, ctx), r.cc, v]]);
function reader(rows) {
  return (raw, ctx) => {
    const m = parse(raw), kind = raw[0] & 0xf0, ch = raw[0] & 15;
    const r = rows.find((x) => (m ? x.at === m.at : raw[0] >= 0xf0 ? false : chosen(x, ctx) === ch && (x.pc ? kind === 0xc0 : x.cc !== undefined && kind === 0xb0 && x.cc === raw[1]))); if (!r) return null;
    const v = m ? m.v : raw.at(-1); return [r, r.near ? r.near(v) : r.on !== undefined ? (v >= 64 ? r.on : 0) : v];
  };
}
export const page = (o) => liveObject({ ...o, messages, read: reader(o.rows) });
export { SWITCH };

export function make({ name, objects, describeAt, simulate, ...o }) {
  const text = (raw) => { const m = parse(raw); return m ? describeAt(m.at) ?? 'Data set' : 'Not a whole message'; };
  return {
    fromDocs: true, sysex: { manufacturer: [ROLAND], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 20,
    isOwn, isRequest: () => false, recognise: (raw) => { const m = parse(raw); return !!m && describeAt(m.at) !== null; }, describe: (raw) => (isOwn(raw) ? text(raw) : null), skipOnSend: (raw) => (isOwn(raw) && !parse(raw) ? 'a damaged message' : null),
    simulate: simulate ?? (() => { const mem = { sent: [] }; return { mem, handle(raw) { if (raw[0] < 0x80) return []; if (raw[0] === 0xf0 && !parse(raw)) return null; mem.sent.push(Array.from(raw)); return []; } }; }),
    objects, ...o,
  };
}

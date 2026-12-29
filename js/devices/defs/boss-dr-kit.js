// What the Boss DR-660 and DR-5 share: Roland's one-way messages over blocks of addresses, drum kits as rows of pads, their translator.
//   F0 41 <dev> <model> 11 <address> <size> cs F7   request     F0 41 <dev> <model> 12 <address> <data> cs F7   data, both ways
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp, nearestName } from './translate-helpers.js';

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const chan = (ctx) => (ctx?.channel ?? 0) & 15;
/** An address as bytes of 7 bits <-> as one number. */
export const toBytes = (n, width) => range(width).map((i) => Math.floor(n / 128 ** (width - 1 - i)) & 127), toNumber = (a) => a.reduce((n, x) => 128 * n + x, 0);

/** model: the model byte. width: bytes of an address. dev(ctx): the device byte. */
export function rolandLink({ model, width, dev, top }) {
  const wrap = (ctx, cmd, body) => [0xf0, 0x41, dev(ctx), model, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
  const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[2] <= top && m[3] === model && (m[4] === 0x11 || m[4] === 0x12) && m.length > 7 + width && m[m.length - 1] === 0xf7;
  return {
    ours, ask: (ctx, at, size) => wrap(ctx, 0x11, [...toBytes(at, width), ...toBytes(size, width)]), set: (ctx, at, data) => wrap(ctx, 0x12, [...toBytes(at, width), ...Array.from(data, (x) => x & 127)]),
    /** {cmd, at, data, size (of a request)} or null. */
    parse(m) {
      if (!ours(m)) return null; const body = Array.from(m.slice(5, -1)); if (body.some((x) => x > 127) || body.reduce((s, x) => s + x, 0) & 127) return null;
      const at = toNumber(body.slice(0, width)), data = body.slice(width, -1); return m[4] === 0x11 ? (data.length === width ? { cmd: 0x11, at, size: toNumber(data), data: [] } : null) : { cmd: 0x12, at, data };
    },
  };
}

/** Data in blocks: [{at: address, size}], one after the other in the editor's data. shift: added to every address (a kit). */
export function blockMap(link, list) {
  let n = 0; const blocks = list.map((b) => { const x = { ...b, from: n }; n += b.size; return x; }), size = n;
  const find = (at) => blocks.find((b) => at >= b.at && at < b.at + b.size), addressOf = (offset) => { const b = blocks.find((x) => offset >= x.from && offset < x.from + x.size); return b.at + offset - b.from; };
  /** Puts a message into the bytes; the bytes that it wrote. */
  const take = (raw, into, shift = 0) => { const p = link.parse(raw); if (p?.cmd !== 0x12) return 0; let k = 0; p.data.forEach((v, i) => { const b = find(p.at + i - shift); if (b) { into[b.from + p.at + i - shift - b.at] = v; k++; } }); return k; };
  const whole = (x, b = null) => range(b ? b.size : size, b?.from ?? 0).every((i) => x[i] !== undefined);
  return {
    size, blocks, find, addressOf, take, whole, messages: (d, ctx, shift = 0) => blocks.map((b) => link.set(ctx, b.at + shift, d.slice(b.from, b.from + b.size))),
    part: (d, ctx, offset, n2, shift = 0) => link.set(ctx, addressOf(offset) + shift, d.slice(offset, offset + n2)), ask: (ctx, b, shift = 0) => link.ask(ctx, b.at + shift, b.size),
    /** Reads every block; an answer may come in pieces. */
    async read(api, shift = 0) {
      const x = [];
      for (const b of blocks) await api.request(link.ask(api.ctx, b.at + shift, b.size), (raw) => { const p = link.parse(raw); if (p?.cmd !== 0x12 || find(p.at - shift) !== b) return false; take(raw, x, shift); return whole(x, b); }, () => true);
      return Uint8Array.from(x);
    },
    gather: (msgs, shift = 0) => { const x = []; for (const m of msgs) take(m, x, shift); return whole(x) ? Uint8Array.from(x) : null; },
  };
}

// ------------------------------------------------------------------ settings
export const PANS = { format: (v) => (v < 7 ? `L${7 - v}` : v > 7 ? `R${v - 7}` : 'C'), parse: (t) => { const n = Number.parseInt(String(t).replace(/^\D+/, ''), 10) || 0; return /^\s*l/i.test(t) ? 7 - n : /^\s*r/i.test(t) ? 7 + n : 7; } };
export const plus = (mid, step = 1, unit = '') => ({ format: (v) => `${v > mid ? '+' : ''}${(v - mid) * step}${unit}`, parse: (t) => mid + Math.round(Number.parseFloat(t) / step) });
/** A value shown with its sign, in a number box: from .. to in steps, mid is the stored value of 0. */
export const signed = (read, write, mid, step = 1) => ({ get: (d) => (read(d) - mid) * step, set: (d, v) => write(d, mid + Math.round(v / step)), format: (v) => (v > 0 ? `+${v}` : String(v)), parse: (t) => Number.parseInt(t, 10) });
export const options = (list, from = 0) => ({ options: list.map((x, i) => [i + from, x]), control: 'list' });
export const onOff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
export const textOf = (d, from, n) => String.fromCharCode(...d.slice(from, from + n)).replace(/[^ -~]/g, ' ').trimEnd();
export const putText = (d, from, n, t) => { const s = String(t ?? '').replace(/[^ -~]/g, ' ').padEnd(n).slice(0, n); for (let i = 0; i < n; i++) d[from + i] = s.charCodeAt(i); return d; };

// ------------------------------------------------------------------ translator
/** cfg: {id, size, name(d), setName(d, t), init, insts: names, kinds: [first, last] instrument for a pad, pads: [{label}], get(d, p), put(d, p, x), rest: what a kit loses} */
export function kitTranslator({ id, size, name, setName, init, insts, first = 0, last = 255, pads, get, put }) {
  const slim = insts.slice(first, last + 1);
  return {
    toCommon: (d) => ({ model: 1, kind: 'rhythm', name: name(d), notes: pads.map((label, p) => { const x = get(d, p); return { note: x.note, label, name: insts[x.inst] ?? '', level: x.level, pan: x.pan, coarse: Math.trunc(x.cents / 100), fine: x.cents % 100, ...(x.sends ? { sends: x.sends } : {}), ...(x.group ? { muteGroup: x.group } : {}) }; }).filter((n) => n.note !== null), extra: { family: id, model: id, data: Array.from(d), match: hashBytes(d) } }),
    fromCommon(c) {
      const r = emptyReport(), x = c?.extra; if (x?.family === id && Array.isArray(x.data) && x.data.length === size) { r.mapped.push('Kit (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
      const d = init(), notes = (c?.notes ?? []).filter((n) => Number.isFinite(n?.note)), at = new Map(pads.map((_l, p) => [get(d, p).note, p])); let near = 0, out = 0; if (c?.name) setName(d, c.name);
      for (const n of notes) {
        const p = at.get(n.note); if (p === undefined) { out++; continue; } const was = get(d, p), text = String(n.name || n.sound || n.wave || n.label || '').replace(/^rom:/, '');
        let k = slim.findIndex((s) => s.toLowerCase() === text.toLowerCase()); if (k < 0) { k = nearestName(text, slim); near++; }
        put(d, p, { inst: k < 0 ? was.inst : k + first, level: n.level, pan: n.pan, cents: 100 * (n.coarse ?? 0) + (n.fine ?? 0), sends: n.sends, group: n.muteGroup });
      }
      if (notes.length) { r.mapped.push('Level, pan and pitch'); if (near) r.approximated.push(`${near} instruments by the nearest name or by their note: listen and choose`); } else r.dropped.push('No drum notes in this sound');
      if (out) r.dropped.push(`${out} notes without a pad here`); return { data: d, report: tidy(r) };
    },
  };
}
export { clamp };

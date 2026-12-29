// Quasimidi: the messages and the motif format that the Sirius and the Rave-O-Lution 309 share. From the Sirius manual
// (System Exclusive format) and its OS 2.05a, run in an emulator (tools/quasimidi/board.mjs).
//
//   F0 3F dv model 52 ah am al nh nm nl F7    request nh nm nl bytes from an address (it may run on into the next blocks) (al: the byte in the block)
//   F0 3F dv model 44 ah am al data F7        the data; what arrives works at once, or is kept when the address is a memory place
// dv: the system channel less 1. A block of nibbles carries each byte in two, high half first.

export const MAKER = 0x3f;
export const REQUEST = 0x52, DUMP = 0x44;

export const toNibbles = (d) => Uint8Array.from(Array.from(d).flatMap((v) => [v >> 4, v & 15]));
export const fromNibbles = (d) => Uint8Array.from({ length: d.length >> 1 }, (_, i) => (d[2 * i] & 15) << 4 | (d[2 * i + 1] & 15));
export const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** What the unit's system channel is (0-15): read from the unit, before that the editor's MIDI channel. */
const channels = new WeakMap(); // the open unit (ctx.loaded) -> channel
export const systemChannel = (ctx) => (channels.get(ctx?.loaded ?? ctx?.loadedKeys) ?? ctx?.channel ?? 0) & 15;
export const useChannel = (ctx, v) => { const k = ctx?.loaded ?? ctx?.loadedKeys; if (k) channels.set(k, v & 15); };

/** The messages of one model. dv(ctx): the device number. halves(h, m): the blocks whose bytes are sent as two halves (a
 *  request counts whole bytes). */
export function protocol(model, halves = () => false) {
  const dv = systemChannel;
  const ask = (ctx, [h, m, l = 0], n) => [0xf0, MAKER, dv(ctx), model, REQUEST, h, m, l, (n ?? 2) >> 14 & 3, (n ?? 2) >> 7 & 127, (n ?? 2) & 127, 0xf7];
  const put = (ctx, [h, m, l = 0], data) => [0xf0, MAKER, dv(ctx), model, DUMP, h, m, l, ...Array.from(data, (v) => v & 127), 0xf7];
  /** { dv, op, h, m, l, data } of one of the unit's messages, or null. */
  function parse(raw) {
    if (!raw || raw[0] !== 0xf0 || raw[1] !== MAKER || raw[3] !== model || raw.length < 9 || raw.at?.(-1) !== 0xf7) return null;
    const [, , d, , op, h, m, l] = raw;
    if (op !== REQUEST && op !== DUMP) return null;
    return { dv: d, op, h, m, l, data: Uint8Array.from(raw.slice(8, -1)) };
  }
  const isDump = (raw, [h, m, l = 0], n) => { const p = parse(raw); return !!p && p.op === DUMP && p.h === h && p.m === m && p.l === l && (n === undefined || p.data.length === (halves(h, m) ? 2 * n : n)); };
  /** Read a block. */
  async function read(api, at, n, timeout = 1200 + (n ?? 1000) * 2) {
    const r = await api.g.client.request(ask(api.g.ctx, at, n), { match: (_m, raw) => isDump(raw, at, n), timeout });
    return parse(r.raw ?? r).data;
  }
  return { model, dv, ask, put, parse, isDump, read };
}

// ------------------------------------------------------------------ motifs
// A motif: a head, the place of each part's events (2 bytes each), then the events. The head of the Sirius: 2 bytes, a
// byte per part, 5 bytes per part (bank/sound use, level, pan, effect sends); of the 309: a byte per part, then the sound
// of each part. An event is two bytes and up to two more for a long pause after it (played and measured in both OS):
//   ttnnnnnn 0cvvvvvv                          t: ticks to the next event (0-3), n: note, v: velocity (0: note off)
//   ttnnnnnn 1cvvvvvv 0ttttttt | 1ttttttt 0ttttttt    t to 511; to 65535
// c = 1: a controller: number n without its top bit, value v with n's top bit as bit 6. n 3Fh: the end, 3Dh: nothing.
export const TICKS = 24; // a quarter note
export const BAR = 4 * TICKS;
export const END = 0x3f, FILL = 0x3d;
/** The motif format of the Sirius, by its number of parts. sounds: where the head keeps each part's sound number, if it does. */
export const motifFormat = (parts) => ({ parts, size: 2 + 6 * parts, head: () => [0x8c, 0, ...Array(parts).fill(BAR), ...Array.from({ length: parts }, () => [0, 100, 64, 0, 0]).flat()] });
/** The motif format of the Rave-O-Lution 309. */
export const FORMAT_309 = { parts: 5, size: 10, sounds: 5, head: () => [...Array(5).fill(BAR), ...Array(5).fill(0)] };
const formatOf = (f) => (typeof f === 'number' ? motifFormat(f) : f);

/** The events of a part: { list: [{ t, note, vel } | { t, ctl, value }], end }. */
export function readTrack(d, at) {
  const list = [];
  let t = 0, p = at;
  while (p + 1 < d.length) {
    const a = d[p], b = d[p + 1];
    let dt = a >> 6;
    p += 2;
    if (b & 0x80) {
      const c = d[p++];
      if (!(c & 0x80)) dt = (a >> 7) << 8 | (a << 1 & 0x80) | c;
      else dt = (a >> 6) << 14 | (c & 0x7e) << 7 | (c & 1) << 7 | (d[p++] & 0x7f);
    }
    const n = a & 0x3f, v = b & 0x3f;
    if (b & 0x40) list.push({ t, ctl: n & 0x1f, value: v | (n & 0x20) << 1 });
    else if (n === END) break;
    else if (n !== FILL) list.push({ t, note: n, vel: v });
    t += dt;
  }
  return { list, end: t };
}
export function writeTrack({ list, end }) {
  const out = [], all = list.map((e) => (e.ctl !== undefined ? [e.t, (e.ctl & 0x1f) | (e.value >> 1 & 0x20), 0x40 | (e.value & 0x3f)] : [e.t, e.note, e.vel]));
  if (!all.length || all[0][0] > 0) all.unshift([0, FILL, 0]);
  all.forEach(([t, n, v], i) => {
    const dt = (all[i + 1]?.[0] ?? end) - t;
    if (dt < 4) out.push(dt << 6 | n, v);
    else if (dt < 512) out.push((dt >> 7 & 3) << 6 | n, v | 0x80, dt & 0x7f);
    else out.push((dt >> 14 & 3) << 6 | n, v | 0x80, 0x80 | (dt >> 8 & 0x3f) << 1 | (dt >> 7 & 1), dt & 0x7f);
  });
  out.push(END, 0);
  return out;
}
/** { head, tracks } of a motif's bytes, or null. format: a motif format, or the number of parts of a Sirius motif. */
export function readMotif(d, format) {
  const { parts, size: h } = formatOf(format);
  if (d.length < h + 2 * parts) return null;
  const tracks = Array.from({ length: parts }, (_, i) => { const at = d[h + 2 * i] << 8 | d[h + 2 * i + 1]; return at ? readTrack(d, at) : { list: [], end: BAR, none: true }; });
  return { head: Array.from(d.slice(0, h)), tracks };
}
export function writeMotif({ head, tracks }) {
  const at = [], body = [];
  let o = head.length + 2 * tracks.length;
  for (const x of tracks) { if (x.none) { at.push(0, 0); continue; } const b = writeTrack(x); at.push(o >> 8, o & 255); body.push(...b); o += b.length; }
  return Uint8Array.from([...head, ...at, ...body]);
}

// ------------------------------------------------------------------ user memory: read before a write, and put back
/** A guard for writes into user memory. size(h, m) -> the bytes to read (undefined: none is kept); label(h, m). */
export function memoryGuard(P, { size, label }) {
  const undo = [];
  const blocks = (msgs) => [...new Map([].concat(msgs ?? []).filter((x) => x && typeof x !== 'number').map((raw) => P.parse(raw)).filter((p) => p?.op === DUMP && size(p.h, p.m)).map((p) => [`${p.h}.${p.m}`, [p.h, p.m]])).values()];
  return {
    undo,
    beforeWrite: async (api, msgs) => {
      const old = [];
      for (const at of blocks(msgs)) old.push({ at, data: await P.read(api, at, size(...at)) });
      if (old.length) { undo.push(old); undo.splice(0, undo.length - 20); }
      return true;
    },
    putBack: {
      label: 'Put back', title: 'Undo the last store: write what it replaced', sends: false, available: () => undo.length > 0,
      run: async (api) => {
        const old = undo.at(-1);
        if (!old) return false;
        const names = [...new Set(old.map((x) => label(...x.at)))];
        if (!(await api.confirm('Put back', `Write back what the last store replaced (${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''})?`, 'Put back'))) return false;
        for (const x of old) await api.g.client.send(P.put(api.g.ctx, x.at, x.data));
        for (const x of old) if (!equal(await P.read(api, x.at, size(...x.at)), x.data)) throw new Error('The unit did not take everything. Try again.');
        undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.();
        return false;
      },
    },
  };
}

// Casio keyboards whose documents list parameters but no memory layout: a page's data is an image of our own with one place for each
// parameter, read and written one message at a time. Users: casio-ctk*.js (model 16 02), casio-wk*.js (model 11 02), casio-mz*.js (model 7E 02).
// X, a unit's messages (casio-codec.js, casio-wk-codec.js, casio-mz-codec.js): askParam(place, count, bits), setParam(place, values, bits), readParam(raw) ->
// {cmd, cat, mem, number, blocks, param, index, values(bits)}.

import { byteName } from '../generic/namefield.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { CMD } from './casio-codec.js';

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
const plus = (v) => `${v > 0 ? '+' : ''}${v}`;
export const placeOf = (cat, param, block = 0) => `${cat}:${param}:${block}`;
const valueAt = (r, i) => ({ offset: r.offset + i * r.size, size: r.size, littleEndian: true });
/** Value i of a run of places. */
export const stored = (d, r, i = 0) => readParam(d, valueAt(r, i));
export const put = (d, r, i, v) => writeParam(d, { ...valueAt(r, i), min: 0, max: 2 ** (8 * r.size) - 1 }, v);

/** most(bits): how many values of that size one message may carry. */
export function imageKit(X, most = () => 1) {
  const addressOf = (r, index, mem = 0, number = 0) => ({ cat: r.cat, mem, number, blocks: [r.block], param: r.param, index });
  const pieces = (r) => range(Math.ceil(r.count / most(r.bits)), (i) => ({ r, index: i * most(r.bits), count: Math.min(most(r.bits), r.count - i * most(r.bits)) }));
  class Image {
    constructor() { this.size = 0; this.runs = []; this.params = []; this.info = {}; this.byPlace = new Map(); }

    /** The places of one parameter: `count` values of `bits` bits in block `block`. */
    run(cat, param, bits, block = 0, count = 1) {
      const size = Math.ceil(bits / 8), r = { cat, param, block, bits, count, size, offset: this.size };
      this.size += size * count; this.runs.push(r); this.byPlace.set(placeOf(cat, param, block), r); return r;
    }

    /** A setting. centre: the stored value shown as 0; start: the value (as shown) of an empty page; at: a run made before. */
    add(cat, param, bits, label, group, { block, centre, start = 0, at, index = 0, ...rest } = {}) {
      const r = at ?? this.run(cat, param, bits, block), p = { key: `${cat.toString(16)}_${param.toString(16)}_${r.block}${index ? `_i${index}` : ''}`, label, group, offset: r.offset + index * r.size, size: r.size, littleEndian: true, min: 0, max: 2 ** r.bits - 1, run: r, index, start, ...rest };
      if (centre !== undefined) { p.bias = centre; p.min = rest.min ?? -centre; p.max = rest.max ?? 2 ** r.bits - 1 - centre; p.format ??= plus; }
      if (p.options) { delete p.min; delete p.max; }
      this.params.push(p); return p;
    }

    /** A name with one value for each character. */
    name(cat, param, { block = 0, length = 16 } = {}) {
      const r = this.run(cat, param, 7, block, length); this.blank(r.offset, length);
      return { ...byteName({ at: r.offset, length }), help: `${length} characters: letters, digits and signs`, send: (d) => X.setParam(addressOf(r, 0), Array.from(d.slice(r.offset, r.offset + length)), 7) };
    }

    blank(at, length) { this.nameAt = [at, length]; }

    init() {
      const d = new Uint8Array(this.size); if (this.nameAt) d.fill(32, this.nameAt[0], this.nameAt[0] + this.nameAt[1]);
      for (const p of this.params) (p.set && !p.plain ? p.set(d, p.start) : writeParam(d, p, p.start));
      return d;
    }
  }
  /** The messages that write an image to what plays now, those that ask for it (or for a stored set), and one place of it. */
  const writeRuns = (runs, d) => runs.flatMap(pieces).map(({ r, index, count }) => X.setParam(addressOf(r, index), range(count, (i) => stored(d, r, index + i)), r.bits));
  const askAll = (im, mem = 0, number = 0) => im.runs.flatMap(pieces).map(({ r, index, count }) => ({ r, index, count, bytes: X.askParam(addressOf(r, index, mem, number), count, r.bits) }));
  const writeOne = (p, d) => X.setParam(addressOf(p.run, p.index), stored(d, p.run, p.index), p.run.bits);
  /** Put one message with a single parameter into an image: true when it belongs there. */
  function take(im, d, raw, mem = 0, number = 0) {
    const m = X.readParam(raw); if (!m || m.cmd !== CMD.set || m.mem !== mem || m.number !== number || m.blocks[1] || m.blocks[2] || m.blocks[3]) return false;
    const r = im.byPlace.get(placeOf(m.cat, m.param, m.blocks[0])), v = r && m.values(r.bits); if (!v?.length || m.index + v.length > r.count) return false;
    v.forEach((x, i) => put(d, r, m.index + i, x)); return true;
  }

  /** Reads images through the app's client. unit: its name in texts; refusal(raw): the unit's own no; empty: the text when a stored place gives nothing. */
  function reader({ unit, refusal, empty }) {
    let reading = 0;
    /** Every place of an image, one request at a time. A place the unit does not answer keeps its starting value. */
    async function readImage(api, im, label, { mem = 0, number = 0 } = {}) {
      const { client } = api.g, d = im.init(), asks = askAll(im, mem, number), silent = new Set(); let got = 0, missed = 0, shown = -1;
      reading++;
      try {
        for (const [i, a] of asks.entries()) {
          const what = `${a.r.cat}:${a.r.param}`; if (silent.has(what)) { missed++; continue; }
          const pct = Math.floor((20 * i) / asks.length) * 5; if (pct !== shown) { shown = pct; api.g.setBusy?.(1, `Reading ${label}: ${pct}%`); }
          const mine = (raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.cat === a.r.cat && m.mem === mem && m.param === a.r.param && m.number === number && m.index === a.index && m.blocks[0] === a.r.block; };
          let ok = false;
          for (let turn = 0; turn < 2 && !ok; turn++) {
            try {
              const r = await client.request(a.bytes, { match: (_m, raw) => mine(raw) || !!refusal(raw), timeout: got ? 600 : 1500 }), raw = r.raw ?? r;
              if (!mine(raw)) break; // refused: no second try
              ok = take(im, d, raw, mem, number);
            } catch (err) { if (err?.cancelled || (!got && turn)) throw err; }
          }
          if (ok) got++; else { missed++; silent.add(what); }
        }
      } finally { reading--; api.g.setBusy?.(0); }
      if (!got) throw new Error(mem && empty ? empty : `The ${unit} refused every setting.`);
      if (missed) api.toast?.(`The ${unit} did not send ${missed} of the ${asks.length} values. They show a starting value.`, 'warn', 8000);
      return d;
    }
    return { readImage, busy: () => reading > 0 };
  }
  return { Image, writeRuns, askAll, writeOne, take, reader };
}

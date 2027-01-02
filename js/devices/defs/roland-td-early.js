// The editor of the early Roland drum modules (TD-10, TD-6, TD-5): reading, changes in place, storing, demo, library. Pages and settings are in the files of
// each unit, messages in roland-td-early-model.js. The TD-8 (roland-td8.js), checked with its own OS in an emulator, works the same way.
//
// The units have no edit buffer: every message changes the memory. `live` remembers what the unit has of the object read or stored last, and a change goes out
// only while the page shows that object.
//   const U = tdEditor({ M, dev: (ctx) => device byte, WHERE: { key: (n) => text }, gap: ms after a message, nameOf(data) })
// panel (roland-td7-panel.js): what the unit sent from its panel, in place of an answer that does not come.
import { writeParam } from '../../core/model/memmap.js';
import { byteName } from '../generic/namefield.js';
import { upTo } from './roland-td-early-model.js';

const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const redraw = (g, ...keys) => keys.forEach((k) => { g.emit?.('names', k); g.emit?.('badge', k); });
const cap = (t) => t[0].toUpperCase() + t.slice(1), many = (w) => (/ch$/.test(w) ? `${w}es` : `${w}s`);

export function tdEditor({ M, dev, WHERE, named = {}, panel = null }) {
  const { name: UNIT, objects: O } = M, states = new WeakMap(), bytes = (r) => Uint8Array.from(r.raw ?? r);
  /** live: { key: { n, d } } as the unit has them; names: { key: Map }; setup: the setup as read or sent. */
  function stateOf(x) {
    const at = x?.loadedKeys ?? x?.loaded ?? x;
    if (!states.has(at)) states.set(at, { live: {}, names: Object.fromEntries(Object.keys(named).map((k) => [k, new Map()])), setup: null });
    return states.get(at);
  }

  // -------------------------------------------------------------- reading
  /** The request for the whole object where the manual has one, then the blocks that did not come, one by one. */
  async function readObject(g, key, n) {
    if (!panel) return askObject(g, key, n);
    const known = panel.before(g, key, n); if (known) return known;
    try { const d = await askObject(g, key, n); panel.answered(g); return d; } catch (err) { return panel.instead(g, key, n, err); }
  }
  async function askObject(g, key, n) {
    const got = [], id = `${key} ${n}`, now = () => M.gather(got).get(id), all = M.bulkRequest(dev(g.ctx), key, n);
    const take = (raw) => { const m = bytes(raw), p = M.parse(m); if (p?.key !== key || p.n !== n) return false; got.push(m); return true; };
    if (all) {
      try { await g.client.request(all, { collect: (_m, raw) => take(raw), complete: () => !!now()?.whole, quiet: 700, resolveOnQuiet: true, timeout: 2000 }); } catch (e) { if (e?.cancelled) throw e; }
    }
    for (const at of M.missing(key, n, now())) {
      const [m] = M.requests(dev(g.ctx), key, n, new Set([at]));
      const r = await g.client.request(m, { match: (_m, raw) => { const p = M.parse(bytes(raw)); return p?.key === key && p.n === n && p.at === at; }, timeout: 2000 });
      take(r);
    }
    if (!now()?.whole) throw new Error(`A part of it was lost: ${now()?.has.size ?? 0} of ${O[key].size} bytes came. Read again.`);
    return now().data;
  }
  const note = (st, key, n, d) => { if (named[key]) st.names[key].set(n, named[key](d)); };
  /** Reads object n into its page: from now on its changes go into it. */
  async function open(g, key, n) {
    const d = await readObject(g, key, n), st = stateOf(g);
    st.live[key] = { n, d: d.slice() }; note(st, key, n, d); redraw(g, key);
    return d;
  }
  /** The name of a kit or chain: the first bytes of its first block. */
  async function readName(g, key, n, length) {
    if (!panel) return askName(g, key, n, length);
    const from = (d) => { note(stateOf(g), key, n, d); return named[key](d) || '(no name)'; }, known = panel.before(g, key, n); if (known) return from(known);
    try { const name = await askName(g, key, n, length); panel.answered(g); return name; } catch (err) { return from(panel.instead(g, key, n, err)); }
  }
  /** An object that came without a request: its name into the list, itself into its page if the page shows what the unit had. */
  function seen(g, key, n, d) {
    const st = stateOf(g), L = st.live[key]; note(st, key, n, d);
    if (named[key]) g.setSlotName?.(key, 0, n, named[key](d) || '(no name)');
    if (O[key].count === 1) { if (key === 'setup') st.setup = d.slice(); g.setObjectData?.(key, d, { fromUnit: true }); return; }
    if (L?.n !== n) return;
    const shown = same(g.objectData?.[key], L.d); L.d = d.slice(); if (shown) g.setObjectData?.(key, d, { fromUnit: true });
    redraw(g, key);
  }
  async function askName(g, key, n, length) {
    const [[a]] = O[key].blocks(n), r = await g.client.request(M.ask(dev(g.ctx), [...a, 0], length), { match: (_m, raw) => { const p = M.parse(bytes(raw)); return p?.key === key && p.n === n && p.at === 0; }, timeout: 2000 });
    const p = M.parse(bytes(r)), d = new Uint8Array(O[key].size); d.set(p.data); note(stateOf(g), key, n, d);
    return named[key](d) || '(no name)';
  }

  // -------------------------------------------------------------- live changes
  /** Nothing goes out while the page holds something else than the unit's own object. from: the data sent before (undo, compare). */
  const sendParam = (key) => (p, v, d, ctx, from) => {
    const L = stateOf(ctx).live[key]; if (!L) return [];
    const next = Uint8Array.from(L.d); writeParam(next, p, v);
    if (!same(next, d) && !(from && same(from, L.d))) return [];
    const to = Uint8Array.from(d), out = M.changes(key, L.n, L.d, to, dev(ctx)); L.d = to;
    out.sendKey = `${key}:${p.key.replace(/\.group$/, '.0')}`;
    return out;
  };
  const badge = (key) => (g) => {
    const d = g.objectData?.[key], L = stateOf(g).live[key]; if (!d) return null;
    return L && same(L.d, d) ? { text: `Live: ${WHERE[key](L.n)}`, kind: 'live', title: `Changes go into ${WHERE[key](L.n)} of the ${UNIT} as you make them, and stay there` } : { text: 'Only here', kind: 'warn', title: `Edit one of the list, or store this one, to change it on the ${UNIT}` };
  };
  /** An object of which the unit keeps several. */
  function memoryObject(key, slots, more) {
    const word = O[key].word;
    return {
      key, size: O[key].size, fetchOnOpen: false, generator: false, sendParam: sendParam(key), badge: badge(key),
      warning: (ctx) => (ctx && stateOf(ctx).live[key] ? null : `What is here is not in the ${UNIT} yet. Edit a ${word} of the list, or store this one: then changes go to the ${UNIT} as you make them.`),
      fetch: (api) => open(api.g, key, stateOf(api.g).live[key]?.n ?? 0),
      slots: {
        banks: [[0, 'User']], count: O[key].count, needs: 'reply', storeNeeds: 'sysex', name: (d) => named[key]?.(d) ?? '', ...(named[key] ? {} : { scannable: () => false }),
        fetch: (api, _b, i) => open(api.g, key, i),
        store: (_b, i, ctx, d) => { const st = stateOf(ctx); st.live[key] = { n: i, d: Uint8Array.from(d) }; note(st, key, i, d); return M.messages(key, i, d, dev(ctx)); },
        storeQuestion: (_b, i, ctx) => { const was = stateOf(ctx).names[key]?.get(i); return `Store as ${WHERE[key](i)} of the ${UNIT}? This replaces ${was ? `"${was}"` : 'what is there'}. From then on, changes here are changes there.`; },
        ...slots,
      },
      toSyx: (d, ctx) => M.messages(key, stateOf(ctx).live[key]?.n ?? 0, d, dev(ctx)),
      fromSyx: (msgs) => [...M.gather(msgs).values()].find((o) => o.key === key && o.whole)?.data ?? null,
      ...more,
    };
  }
  /** The reading of names for a list, and the name box of a page. */
  const nameSlots = (key, length) => ({
    namesOnOpen: true, fetchName: (api, _b, i) => readName(api.g, key, i, length),
    scanBank: async (api, _b, onName, stop) => { for (let i = 0; i < O[key].count && !stop?.(); i++) onName(i, await readName(api.g, key, i, length)); },
  });
  const nameField = (key, length) => ({
    ...byteName({ at: 0, length }), help: 'Letters, digits and signs',
    send: (d, ctx, before) => {
      const st = stateOf(ctx), L = st.live[key]; if (!L || !before || !same(L.d, before)) return null;
      const to = Uint8Array.from(d), out = M.changes(key, L.n, L.d, to, dev(ctx)); L.d = to; note(st, key, L.n, to); return out;
    },
  });
  /** Settings of which the unit has one set: always sent. */
  const setupObject = (more, key = 'setup') => ({
    key, size: O[key].size, cols: 3, name: () => '', mainlib: false, generator: false,
    fetch: async (api) => { const st = stateOf(api.g), d = await readObject(api.g, key, 0); if (key === 'setup') st.setup = d.slice(); return d; },
    sendParam: (p, _v, d, ctx) => { const to = Uint8Array.from(d), was = Uint8Array.from(d); was[p.offset] ^= 1; if (key === 'setup') stateOf(ctx).setup = to; return M.changes(key, 0, was, to, dev(ctx)); },
    sendAll: { label: `Send ${O[key].word}`, title: `Replace the ${O[key].word} of the ${UNIT}`, needs: 'sysex', build: (d, ctx) => { if (key === 'setup') stateOf(ctx).setup = Uint8Array.from(d); return M.messages(key, 0, d, dev(ctx)); }, question: () => `This replaces the ${O[key].word} of the ${UNIT}. Go on?` },
    toSyx: (d, ctx) => M.messages(key, 0, d, dev(ctx)), fromSyx: (msgs) => { const o = M.gather(msgs).get(`${key} 0`); return o?.whole ? o.data : null; },
    ...more,
  });

  // -------------------------------------------------------------- monitor text, library
  const place = (key, n) => (O[key].count === 1 ? O[key].word : `${O[key].word} ${n + 1}`);
  /** opaque: { test(message) -> bool, end(message) -> bool, label }: data the unit sends in a form its manual does not describe; kept and sent back as it is. */
  function library(opaque = null) {
    const isOpaque = (m) => !!opaque && !!M.bodyOf(m) && opaque.test(M.bodyOf(m));
    const describe = (raw) => {
      const b = Uint8Array.from(raw); if (!M.isOwn(b)) return null;
      if (M.isRequest(b)) { const body = b.subarray(M.HEAD + 1), p = M.parse(M.message(b[2], 0x12, [...body.subarray(0, 4), 0])); return `${UNIT} request${p ? `: ${place(p.key, p.n)}` : ''}`; }
      const p = M.parse(b); return p ? `${UNIT} ${place(p.key, p.n)}` : isOpaque(b) ? `${UNIT} ${opaque.label}` : `${UNIT} data (not in its manual, or damaged)`;
    };
    const libraryItems = (msgs) => {
      const items = [], raws = msgs.map(bytes), of = new Map();
      for (const m of raws) { const p = M.parse(m), id = p && `${p.key} ${p.n}`; if (p) { if (!of.has(id)) of.set(id, []); of.get(id).push(m); } }
      for (const o of M.gather(raws).values()) if (o.whole) items.push({ key: `${o.key}${o.n}`, label: cap(place(o.key, o.n)), name: named[o.key] ? named[o.key](o.data) || '(no name)' : '', object: o.key, data: o.data, msgs: of.get(`${o.key} ${o.n}`) });
      const rest = raws.filter(isOpaque); if (rest.length && opaque.end(M.bodyOf(rest.at(-1)))) items.push({ key: 'opaque', label: cap(opaque.label), name: '', object: null, data: rest[0], msgs: rest });
      return items;
    };
    /** What a send from outside the pages replaces. */
    const sendQuestion = (msgs) => {
      const kinds = new Map();
      for (const o of M.gather(msgs).values()) kinds.set(o.key, [...(kinds.get(o.key) ?? []), o.n + 1]);
      const lines = [...kinds].map(([key, list]) => { const { word, count } = O[key]; return count === 1 ? `the ${word}` : list.length === count ? `all ${count} ${many(word)}` : `${list.length > 1 ? many(word) : word} ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' ...' : ''}`; });
      if (msgs.some((m) => isOpaque(bytes(m)))) lines.push(`the ${opaque.label}`);
      return lines.length ? `This replaces on the ${UNIT}: ${lines.join('; ')}. Go on?` : null;
    };
    return { describe, libraryItems, sendQuestion, isOwn: M.isOwn, isRequest: M.isRequest, recognise: (raw) => { const b = Uint8Array.from(raw); return !!M.parse(b) || isOpaque(b); } };
  }
  /** A step of a dump: one object, by its own request or block by block. */
  const step = (key, n, more = {}) => ({
    label: cap(place(key, n)), bytes: (ctx) => { const b = M.bulkRequest(dev(ctx), key, n); return b ? [b] : M.requests(dev(ctx), key, n); }, accept: (raw) => { const p = M.parse(bytes(raw)); return p?.key === key && p.n === n; },
    expect: (l) => !!M.gather(l).get(`${key} ${n}`)?.whole, timeout: 4000, quiet: 1200, gap: 60, ...more,
  });

  // -------------------------------------------------------------- demo mode: a unit with contents of our own
  /** own: { key: [data...] }; answer(address, own) -> messages for other requests; short(b, st): program changes; identity: the bytes of its reply or null. */
  function simulator({ own, device, identity = null, answer = () => [], short = () => {} }) {
    const st = { memory: own, device, errors: 0, kit: 0 };
    const reply = (b) => {
      const [a, p, q, x, , , hi, lo] = b.subarray(M.HEAD + 1), count = (hi << 7) | lo;
      for (const key of Object.keys(own)) for (let i = 0; i < own[key].length; i++) {
        if (M.bulkRequest(device, key, i)?.join() === b.join()) return M.messages(key, i, own[key][i], device).map((m) => { const body = m.slice(M.HEAD + 1, -2); if (a >= 0x40) body[0] += 0x40; return M.message(device, 0x12, body); });
        for (const [at, from, len] of O[key].blocks(i)) if (at[0] === a && at[1] === p && at[2] === q && x < len) return [M.message(device, 0x12, [a, p, q, x, ...own[key][i].subarray(from + x, from + Math.min(len, x + count))])];
      }
      return answer([a, p, q, x], st);
    };
    return {
      state: st,
      handle(raw) {
        const b = Uint8Array.from(raw);
        if (identity && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, device, 6, 2, ...identity, 0xf7]];
        if (b[0] < 0xf0) { short(b, st); return []; }
        if (!M.isOwn(b) || b[2] !== device) return null;
        if (M.isRequest(b)) return reply(b);
        const p = M.parse(b); if (p) own[p.key][p.n].set(p.data, p.at); else st.errors++;
        return [];
      },
    };
  }
  return { stateOf, readObject, seen, open, memoryObject, setupObject, nameSlots, nameField, library, step, simulator, place };
}

/** The table of a kit's sounds or notes. sounds: [{ label, at }]; columns: [[key, label]...]. */
export const column = (key, label, param, more) => ({ key, label, help: param?.help, ...more });
export const soundTable = (sounds, instrument, columns, param) => ({
  label: 'Instruments', keepOrder: true, places: true, section: 'pads',
  maps: (d) => [{ key: 'kit', label: `${sounds.length} sounds`, kit: { label: '', notes: sounds.map((s, note) => ({ note, label: s.label, title: instrument(d, s) })) } }],
  columns: columns.map(([key, label]) => column(key, label, param(0, key))), param: (_k, col, s) => param(s, col), channel: () => null,
});
export { upTo };

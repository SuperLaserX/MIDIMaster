// What the editors of Yamaha's XG units share (QY700, MU family) besides the tables (yamaha-xg-core.js): reading the objects
// block by block, following what the unit sends on its own, the drum kit table, .syx files, Branch Library entries and the
// steps of the complete dump.

import { isEcho } from '../generic/objects.js';

const eq = (a, b) => a.every((x, i) => x === b[i]);
const hex = (a) => a.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/**
 * X: the unit's tables with the core's constants; name: the unit's name in texts; labels: { object key: its label };
 * rest: ms to wait after each answer before the next request (0: none), or a function of the open device that tells them; step: more fields of every dump step;
 * kitOf(msb, pgm, ctx): optional, { name, notes } of a kit in another sound module mode (null: the XG kits); kitTexts: more texts of the drum table
 */
export function xgEditor({ X, name, labels, rest = 0, step: more = {}, kitOf = null, kitTexts = {} }) {
  /** Read an object's blocks one request at a time. */
  async function readObject(api, key) {
    const msgs = [];
    const blocks = X.BLOCKS[key].filter((b) => !b.unread);
    let i = 0;
    for (const b of blocks) {
      if (b.when && !b.when(X.applyMessages(key, msgs, X.INIT[key](), { answers: true }).data)) { i++; continue; }
      api.g.setBusy?.(1, `Reading ${key === 'drums' ? `drum setup ${b.addr[0] - 0x2f}` : key} (${++i}/${blocks.length})`);
      msgs.push(await api.request(X.xgRequest(api.ctx, b.addr), (raw) => { const m = X.parseXg(raw); return !!m?.bulk && eq(m.addr, b.addr); }, (raw) => Array.from(raw)));
      if (rest && !api.g.demo) await pause(typeof rest === 'function' ? rest(api.g) : rest);
    }
    return X.applyMessages(key, msgs, X.INIT[key](), { answers: true }).data;
  }

  /** What the unit sends on its own: the answer to the request that goes with a voice or mode change, and panel edits where
   *  the unit sends them. Every page shows it. */
  function follow(api) {
    const g = api.g;
    if (g.xgFollow) return;
    const onMsg = (_m, raw) => { if (raw && !isEcho(g, raw)) show(g, raw); };
    g.client.on('unsolicited', onMsg);
    g.xgFollow = onMsg;
    if (rest) OPEN.set(g.objectData, g);
  }
  /** Put what the unit sent into the pages. */
  function show(g, raw) {
      const at = X.placeOf(X.parseXg(raw)?.addr ?? []);
      if (!at) return;
      const old = g.objectData[at.key];
      if (!old) return;
      const { data } = X.applyMessages(at.key, [raw], old, { answers: true });
      if (at.key === 'parts') {
        X.shareKit?.(data, Math.floor(at.at / X.PART_SIZE));
        // another kit on a drum setup: the unit loaded the kit's own settings into it
        const o = Math.floor(at.at / X.PART_SIZE) * X.PART_SIZE;
        if (data[o + 7] > 1 && [1, 3, 7].some((a) => data[o + a] !== old[o + a])) g.loadedKeys?.delete('drums');
      }
      if (data.some((v, i) => v !== old[i])) { g.objectData[at.key] = data; g.emit('object', at.key); }
  }

  const OPEN = new WeakMap(); // objectData (ctx.data) -> its open device
  const waiting = new Set(); // requests not sent yet
  /**
   * Live edits of a unit that has to be waited for (rest): the messages of one change without the request for the part that
   * follows some of them; the request goes out after them on its own, so that the next message waits for its answer.
   */
  function apart(out, ctx) {
    const g = OPEN.get(ctx?.data);
    if (!g || !Array.isArray(out?.[0])) return out;
    const asks = (m) => (m[2] & 0xf0) === 0x20;
    for (const req of out.filter(asks)) {
      const id = hex(req);
      if (waiting.has(id)) continue;
      waiting.add(id);
      const addr = req.slice(4, 7);
      setTimeout(() => {
        g.client.request(Uint8Array.from(req), { match: (_m, raw) => { waiting.delete(id); const m = X.parseXg(raw); return !!m?.bulk && eq(m.addr, addr); }, timeout: 1500 })
          .then((r) => show(g, r.raw ?? r)).catch(() => {}).finally(() => waiting.delete(id));
      }, 0);
    }
    return out.filter((m) => !asks(m));
  }

  // ---------------------------------------------------------------- the drum kit table
  const drumByPlace = new Map(X.PARAMS.drums.map((p) => [p.offset, p]));
  /** The first part that plays drum setup s (part mode DRUMS1 / DRUMS2), or -1. */
  const partOfSetup = (parts, s) => (parts ? Array.from({ length: X.PARTS }, (_, p) => p).findIndex((p) => parts[p * X.PART_SIZE + 7] === s + 2) : -1);
  function kitMaps(_d, ctx, g) {
    const parts = g?.objectData?.parts;
    return Array.from({ length: X.SETUPS ?? 2 }, (_, s) => s).map((s) => {
      const p = partOfSetup(parts, s), o = p * X.PART_SIZE;
      const [msb, pgm] = p < 0 ? [127, 0] : [parts[o + 1], parts[o + 3]];
      const other = kitOf?.(p < 0 ? null : [msb, pgm], ctx);
      const kit = other?.name ?? X.KITS.find((k) => k.msb === msb && k.pgm === pgm)?.name ?? 'StandKit';
      return {
        key: s, label: `Drum setup ${s + 1}`,
        kit: { label: kit, title: p < 0 ? 'No part plays this setup' : `${X.partLabel(p)} plays ${kit}`, notes: (other?.notes ?? X.kitNotes(msb, pgm)).map(([note, label]) => ({ note, label })) },
        ...(p < 0 ? { warning: `No part is set to DRUMS${s + 1}: the instrument names are the StandKit's.` } : {}),
      };
    });
  }
  const KIT = {
    label: 'Drum setup', octave: -2,
    maps: kitMaps,
    columns: (X.DRUM_COLUMNS ?? X.DRUM_LIST.map(([label, extra], k) => [k, label, extra])).map(([k, label, extra]) => ({ key: k, label, help: extra.help, dims: k === 10 })),
    param: (s, k, note) => (note >= X.NOTE_LOW && note <= X.NOTE_HIGH ? drumByPlace.get(X.drumAt(s, note, k)) : null),
    // the first 16 channels are those of the socket the editor is on
    channel: (s, g) => { const p = partOfSetup(g.objectData?.parts, s); const c = p < 0 ? 127 : g.objectData.parts[p * X.PART_SIZE + 4]; return c < 16 ? c : null; },
    ...kitTexts,
    note: 'Selecting a kit for the part loads that kit\'s own settings here again.',
  };

  // ---------------------------------------------------------------- libraries and the complete dump
  const sendAll = (key) => ({ label: `Send to ${name}`, build: (d, ctx) => X.objectMessages(key, d, ctx) });
  const fromSyx = (key) => (msgs) => { const r = X.applyMessages(key, msgs, X.INIT[key]()); return r.count ? r.data : null; };
  const files = (key) => ({ sendAll: sendAll(key), toSyx: (d, ctx) => X.objectMessages(key, d, ctx).flat(), fromSyx: fromSyx(key) });

  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const place = X.placeOf(X.parseXg(m)?.addr ?? []);
      const key = place?.key ?? 'other';
      if (!items.has(key)) items.set(key, { key, label: labels[key] ?? (X.isXg(m) ? 'XG name and other XG messages' : 'Other messages'), name: '', object: place?.key ?? null, msgs: [] });
      items.get(key).msgs.push(m);
    }
    return [...items.values()];
  }

  const step = (key, b, label) => ({
    label, group: labels[key], entry: labels[key], seconds: 0.08, expect: 1, retry: 1, timeout: 1500, ...more, ...(b.when ? { silentOk: true, retry: 0, timeout: 500 } : {}),
    bytes: (ctx) => X.xgRequest(ctx, b.addr),
    accept: (raw) => { const m = X.parseXg(raw); return !!m?.bulk && eq(m.addr, b.addr); },
  });
  const fullDump = Object.keys(X.BLOCKS).flatMap((key) => X.BLOCKS[key].filter((b) => !b.unread).map((b) => step(key, b, `${labels[key]} ${hex(b.addr)}`)));
  const request = (label, addr) => ({ label, bytes: (ctx) => X.xgRequest(ctx, addr) });

  return { readObject, follow, apart, partOfSetup, kitMaps, KIT, files, libraryItems, fullDump, request };
}

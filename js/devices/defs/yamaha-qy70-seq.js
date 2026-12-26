// Yamaha QY70: reading and writing songs, styles and Utility settings on the unit (model 5F, yamaha-qy70-format.js).
//
// The unit answers only in its bulk mode, which it enters from the main pages of Song and Pattern while nothing plays. Leaving it,
// the unit loads its current song or style again. On the Song page live edits go into the song at once, so what a song can hold
// comes back; the rest (and edits over a style on the Pattern page) is gone.
// The first block of a song or style empties its place, the last one stores it: a transfer that is cut off leaves the place empty.
// So a write reads what is there first, reads back what was written, and hands both to the page.

import * as Q from './yamaha-qy70-format.js';

const LIVE = ['system', 'effects', 'parts', 'drums'];
export const NOT_READY = 'The QY70 does not answer. Stop playback, show the main page of Song or Pattern on it, and check the MIDI cables in both directions.';
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const raw = (r) => Array.from(r.raw ?? r);

const edited = new WeakSet(); // the live data (g.objectData, ctx.data) of a device with live edits since the last transfer
export const noteEdit = (ctx) => { if (ctx?.data) edited.add(ctx.data); };
export const liveEdited = (g) => edited.has(g.objectData);
/** The live objects read so far no longer hold: the unit loaded its song or style again. */
export function liveIsOld(g) {
  edited.delete(g.objectData);
  for (const k of LIVE) if (g.loadedKeys?.delete(k)) g.emit?.('stale', k);
}

/** Run fn({ ask, send }) in bulk mode; the unit leaves it afterwards in any case. */
export async function inBulkMode(g, fn) {
  const { client } = g;
  await client.send(Uint8Array.from(Q.enterBulk()));
  let on = false;
  try {
    const r = await client.request(Uint8Array.from(Q.askStatus()), { match: (_m, d) => Q.statusOf(d) !== null, timeout: 1500 });
    on = Q.statusOf(raw(r)) === true;
  } catch (err) { on = false; if (err?.cancelled) { client.send(Uint8Array.from(Q.leaveBulk())).catch(() => {}); throw err; } }
  try {
    if (!on) throw new Error(NOT_READY);
    return await fn({
      /** Send a request and collect the dump messages `done(list)` waits for; null when nothing comes (an empty place). */
      async ask(bytes, done, timeout = 1500) {
        const got = [];
        try {
          await client.request(Uint8Array.from(bytes), { timeout, quiet: 2000, collect: (_m, d) => { if (!Q.isSeq(d) || d[2] & 0xf0) return false; got.push(Array.from(d)); return true; }, complete: () => done(got) });
        } catch (err) { if (err?.cancelled) throw err; if (got.length) throw new Error('The QY70 stopped in the middle of its answer.', { cause: err }); return null; }
        return got;
      },
      async send(msgs, progress = () => {}) { for (let i = 0; i < msgs.length; i++) { await client.send(Uint8Array.from(msgs[i])); progress((i + 1) / msgs.length); } },
    });
  } finally {
    await client.send(Uint8Array.from(Q.leaveBulk())).catch(() => {});
    await client.drain();
    if (on) liveIsOld(g);
  }
}

/** The unit's lists: { songs: [20 x { no, name, blocks } | null], styles: [64 x ...] }. */
export async function readLists(io) {
  const msgs = [];
  for (const q of [Q.askSongList(), Q.askStyleList(0), Q.askStyleList(1)]) { const r = await io.ask(q, () => true, 3000); if (!r) throw new Error(NOT_READY); msgs.push(...r); }
  const { lists } = Q.readMessages(msgs);
  if (!lists.songs || !lists.styles) throw new Error('The QY70\'s list of songs and styles arrived damaged. Try again.');
  return lists;
}
/** The memory in use, in blocks. */
export const usedBlocks = (lists) => [...lists.songs, ...lists.styles].reduce((n, x) => n + (x?.blocks ?? 0), 0);

/** Read a song or style ('songs' | 'styles'); null: that place is empty. */
export async function readItem(io, kind, no) {
  const r = await io.ask(kind === 'songs' ? Q.askSong(no) : Q.askStyle(no), (got) => Q.complete(kind, got), 3000);
  if (!r) return null;
  const m = Q.readMessages(r), x = m[kind][0];
  if (!x || m.damaged) throw new Error('The dump arrived damaged. Try again.');
  return no === Q.CURRENT ? x : { ...x, no };
}

/** True when `a` is what was sent as `b`: the unit writes its own block numbers into a setup. */
export function sameItem(a, b) {
  if (!a) return false;
  const [at, n] = a.tracks ? Q.SONG_HANDLE : Q.HANDLES, clean = (s) => { const o = Uint8Array.from(s); o.fill(0, at, at + n); return o; };
  const parts = (x) => x.tracks ?? x.phrases;
  return same(clean(a.setup), clean(b.setup)) && parts(a).every((t, i) => same(t, parts(b)[i]));
}

/**
 * Store a song or style at its number. First the lists and what is there now (nothing is written when that fails or the
 * memory is too small), then the new one, then it is read back. Returns { before (the old one or null), ok, lists }.
 */
export async function writeItem(g, kind, item, { progress = () => {}, onBefore = () => {} } = {}) {
  return inBulkMode(g, async (io) => {
    const lists = await readLists(io), there = lists[kind][item.no];
    const free = Q.MEMORY_BLOCKS - usedBlocks(lists) + (there?.blocks ?? 0), need = Q.blocksUsed(item);
    if (need > free) throw new Error(`The QY70 has no room: it needs ${need} blocks of 128 bytes and ${free} are free. Nothing was written.`);
    const before = there ? await readItem(io, kind, item.no) : null;
    if (there && !before) throw new Error('What is stored there now could not be read. Nothing was written.');
    onBefore(before); // from here on the old one lives only in the editor
    await io.send(Q.messagesOf(kind, item), progress);
    const back = await readItem(io, kind, item.no).catch(() => null);
    return { before, ok: sameItem(back, item), lists: await readLists(io) };
  });
}

export async function readSettings(g) {
  return inBulkMode(g, async (io) => {
    const r = await io.ask(Q.askSettings(), () => true, 3000), s = r && Q.readMessages(r).settings;
    if (!s) throw new Error('The settings could not be read.');
    return s;
  });
}
/** The unit keeps the master tune twice and writes the second copy (bytes 5-6) itself when it leaves bulk mode. */
export const sameSettings = (a, b) => !!a && a.length === b.length && a.every((v, i) => i === 5 || i === 6 || v === b[i]);
/** Write the Utility settings: read first, then written and read back. Returns { before, ok }. */
export async function writeSettings(g, bytes) {
  const get = async (io) => { const r = await io.ask(Q.askSettings(), () => true, 3000); return r && Q.readMessages(r).settings; };
  return inBulkMode(g, async (io) => {
    const before = await get(io);
    if (!before) throw new Error('The settings could not be read. Nothing was written.');
    await io.send([Q.settingsMessage(bytes)]);
    const back = await get(io);
    return { before, ok: sameSettings(back, bytes) };
  });
}

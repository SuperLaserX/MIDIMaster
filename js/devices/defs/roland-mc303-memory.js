// Roland MC-303: the editor's copy of the sequencer memory (queue row 56a). The MC-303 takes its sequencer data only in
// its bulk receive (it stores each record it is sent and keeps the rest, row 56j), and it sends nothing when its panel
// is used, so the editor keeps the memory it read:
//   base      the memory as the editor last read it from the unit (whole: every table, song and user pattern), kept
//             as a Branch Library entry "Sequencer memory YYYY-MM-DD HH:MM" and opened from the newest one when the
//             editor opens (def.restore), so the Pattern, Song and Pads pages and the table pages show it at once
//   edits     the five tables live in the table objects (g.objectData: Variations, RPS sets, Pattern sets, Song setup,
//             Pattern setup), songs and user patterns in overrides (st.songs[n], st.patterns[n])
//   pending   every item (a user pattern with its setup, a song with its setup, an RPS set, a pattern set, a
//             variation) where the edits differ from the base: a short list, each undone alone
// One guided Send sends the records of the pending items that differ from the base (sendMessages; roland-mc303.js
// sendSequencer), or on request the whole memory; before it a quick check reads the unit's user patterns and songs
// again (the panel may have changed them) against the base.
// docs/devices/roland-mc303.md, "Row 56a".

import * as SQ from './roland-mc303-seq.js';
import { splitSysex } from '../../core/midi/describe.js';

const pad2 = (n) => String(n).padStart(2, '0');

/** The five tables: object key, address byte, defaults. */
export const TABLES = [
  ['variations', SQ.VAR.aa, SQ.variationsInit], ['rpsSets', SQ.RPS.aa, SQ.rpsInit], ['patternSets', SQ.PSET.aa, SQ.patternSetsInit],
  ['songSetups', SQ.SSET.aa, SQ.songSetupsInit], ['patternSetups', SQ.PSU.aa, SQ.patternSetupsInit],
];
const KEY = Object.fromEntries(TABLES.map(([k, aa]) => [aa, k]));

/** The editor's state for the sequencer (g.grooveState.mc303). */
export const seqState = (g) => ((g.grooveState ??= {}).mc303 ??= { base: null, whole: false, at: null, entryId: null, songs: {}, patterns: {} });

/** An empty (initialised) memory: { tables: { [aa]: data }, songs: [steps x 10], patterns: [bytes x 50] }. */
export function emptyMemory() {
  return {
    tables: Object.fromEntries(TABLES.map(([, aa, init]) => [aa, init()])),
    songs: Array.from({ length: SQ.SONG.count }, () => []),
    patterns: Array.from({ length: SQ.USER.count }, () => new Uint8Array(0)),
  };
}
const copySteps = (steps) => (steps ?? []).map((s) => ({ kind: s.kind, n: s.n, rest: [...(s.rest ?? [0, 0, 0])] }));
export function copyMemory(m) {
  return {
    tables: Object.fromEntries(Object.entries(m.tables).map(([aa, t]) => [aa, Uint8Array.from(t)])),
    songs: Array.from({ length: SQ.SONG.count }, (_, n) => copySteps(m.songs[n])),
    patterns: Array.from({ length: SQ.USER.count }, (_, n) => Uint8Array.from(m.patterns[n] ?? [])),
  };
}

/** The memory as the editor holds it now: the base with the edits (a table object's data once it is loaded). */
export function currentMemory(g) {
  const st = seqState(g);
  const base = st.base ?? emptyMemory();
  const tables = {};
  for (const [key, aa] of TABLES) tables[aa] = g.loadedKeys?.has(key) && g.objectData?.[key] ? g.objectData[key] : base.tables[aa];
  return {
    tables,
    songs: base.songs.map((s, n) => st.songs[n] ?? s),
    patterns: base.patterns.map((b, n) => st.patterns[n] ?? b),
  };
}
/** True when the editor holds a copy (read or opened from the library), whole or in part. */
export const hasCopy = (g) => !!seqState(g).base;

// ------------------------------------------------------------------ items: what can change on its own
const VAR_LABEL = (v) => `${'LMNOPQ'[Math.floor(v / 50)]}-${pad2((v % 50) + 1)}`;
const rec = (aa, n) => {
  if (aa === SQ.PSU.aa) return [n * SQ.PSU.size, SQ.PSU.size];
  if (aa === SQ.SSET.aa) return [n * SQ.SSET.size, SQ.SSET.size];
  if (aa === SQ.VAR.aa) return [n * SQ.VAR.size, SQ.VAR.size];
  if (aa === SQ.RPS.aa) return [n * SQ.RPS.pads * SQ.RPS.size, SQ.RPS.pads * SQ.RPS.size];
  return [n * SQ.PSET.pads * SQ.PSET.size, SQ.PSET.pads * SQ.PSET.size];
};
/** Every item, in the order a change list shows them. */
export const ITEMS = [
  ...Array.from({ length: SQ.USER.count }, (_, n) => ({ key: `pat:${n}`, kind: 'pattern', n, label: `U-${pad2(n + 1)}`, aa: SQ.PSU.aa })),
  ...Array.from({ length: SQ.SONG.count }, (_, n) => ({ key: `song:${n}`, kind: 'song', n, label: `Song ${n + 1}`, aa: SQ.SSET.aa })),
  ...Array.from({ length: SQ.RPS.sets }, (_, n) => ({ key: `rps:${n}`, kind: 'table', n, label: `RPS set ${n + 1}`, aa: SQ.RPS.aa })),
  ...Array.from({ length: SQ.PSET.sets }, (_, n) => ({ key: `pset:${n}`, kind: 'table', n, label: `Pattern set ${n + 1}`, aa: SQ.PSET.aa })),
  ...Array.from({ length: SQ.VAR.count }, (_, n) => ({ key: `var:${n}`, kind: 'table', n, label: `Variation ${VAR_LABEL(n)}`, aa: SQ.VAR.aa })),
];
const BY_KEY = new Map(ITEMS.map((it) => [it.key, it]));
export const itemOf = (key) => BY_KEY.get(key) ?? null;

const same = (a, b) => { if ((a?.length ?? 0) !== (b?.length ?? 0)) return false; for (let i = 0; i < (a?.length ?? 0); i++) if (a[i] !== b[i]) return false; return true; };
const sameRec = (ta, tb, aa, n) => { const [o, len] = rec(aa, n); return same(ta.subarray(o, o + len), tb.subarray(o, o + len)); };
const sameSteps = (a, b) => (a ?? []).length === (b ?? []).length && (a ?? []).every((s, i) => s.kind === b[i].kind && s.n === b[i].n && same(s.rest ?? [0, 0, 0], b[i].rest ?? [0, 0, 0]));

/** What of an item differs between two memories: [] when equal, else the parts ('notes', 'setup', 'steps'...). */
export function itemDiff(a, b, it) {
  const out = [];
  if (it.kind === 'pattern') {
    if (!same(a.patterns[it.n], b.patterns[it.n])) out.push('notes');
    if (!sameRec(a.tables[it.aa], b.tables[it.aa], it.aa, it.n)) out.push('setup');
  } else if (it.kind === 'song') {
    if (!sameSteps(a.songs[it.n], b.songs[it.n])) out.push('steps');
    if (!sameRec(a.tables[it.aa], b.tables[it.aa], it.aa, it.n)) out.push('tempo and effects');
  } else if (!sameRec(a.tables[it.aa], b.tables[it.aa], it.aa, it.n)) out.push('pads');
  return out;
}
/** The items that differ between memories a and b: [{ ...item, what }]. */
export const diffItems = (a, b, items = ITEMS) => items.map((it) => ({ ...it, what: itemDiff(a, b, it) })).filter((x) => x.what.length);

/** Put an item of memory `src` into the editor (the table objects and the overrides). */
export function applyItem(g, it, src) {
  const st = seqState(g);
  const base = st.base ?? emptyMemory();
  const putRec = (aa, n) => {
    const key = KEY[aa];
    const cur = Uint8Array.from(g.loadedKeys?.has(key) && g.objectData?.[key] ? g.objectData[key] : base.tables[aa]);
    const [o, len] = rec(aa, n);
    cur.set(src.tables[aa].subarray(o, o + len), o);
    setTable(g, key, cur);
  };
  if (it.kind === 'pattern') {
    if (same(src.patterns[it.n], base.patterns[it.n])) delete st.patterns[it.n]; else st.patterns[it.n] = Uint8Array.from(src.patterns[it.n] ?? []);
    putRec(it.aa, it.n);
  } else if (it.kind === 'song') {
    if (sameSteps(src.songs[it.n], base.songs[it.n])) delete st.songs[it.n]; else st.songs[it.n] = copySteps(src.songs[it.n]);
    putRec(it.aa, it.n);
  } else putRec(it.aa, it.n);
}
const setTable = (g, key, data) => { if (g.setObjectData) g.setObjectData(key, data); else { (g.objectData ??= {})[key] = data; g.loadedKeys?.add?.(key); } };

/** The changes not sent: [{ key, label, detail, undo() }] (an item's undo puts the base's value back). */
export function pendingItems(g) {
  const st = seqState(g);
  if (!st.base) return [];
  return diffItems(st.base, currentMemory(g)).map((it) => ({ key: it.key, label: it.label, detail: it.what.join(', '), what: it.what, undo: () => applyItem(g, it, st.base) }));
}

/**
 * A new base (a whole read, a read back after Send, the library's copy): the table objects and the overrides follow
 * it; keep: the changes not sent stay on top (an item whose edit equals the new base is no longer a change).
 */
export function setBase(g, mem, { at = Date.now(), whole = true, keep = true, entryId = null } = {}) {
  const st = seqState(g);
  const before = keep && st.base ? { cur: copyMemory(currentMemory(g)), pending: diffItems(st.base, currentMemory(g)) } : null;
  st.base = copyMemory(mem);
  st.whole = whole;
  st.at = at;
  if (entryId != null) st.entryId = entryId;
  st.songs = {}; st.patterns = {};
  for (const [key, aa] of TABLES) setTable(g, key, Uint8Array.from(st.base.tables[aa]));
  if (before) for (const it of before.pending) applyItem(g, it, before.cur);
}

// ------------------------------------------------------------------ what a Send sends
const hexOf = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join('');
/**
 * The messages that bring item `it` from memory `base` (what the unit holds) to memory `cur`: the records that differ
 * (a variation, the pads of a set that differ, a song setup, the pattern setup's header and parts that differ) and a
 * song's or user pattern's data whole when it differs (the unit rebuilds it from its first step / event). Returns
 * { msgs, cannot }: cannot names what no message can do (a song or a user pattern emptied: the unit keeps what it
 * holds; erase it at the MC-303).
 */
export function itemMessages(base, cur, it, dev = 0x10) {
  const recs = (aa) => {
    const was = new Set(SQ.recordMsgs(aa, base.tables[aa], it.n, dev).map(hexOf));
    return SQ.recordMsgs(aa, cur.tables[aa], it.n, dev).filter((m) => !was.has(hexOf(m)));
  };
  const out = { msgs: [], cannot: null };
  if (it.kind === 'pattern') {
    out.msgs.push(...recs(it.aa));
    if (!same(cur.patterns[it.n], base.patterns[it.n])) {
      if (cur.patterns[it.n]?.length) out.msgs.push(...SQ.userPatternMsgs(cur.patterns[it.n], it.n, dev));
      else out.cannot = 'emptied';
    }
  } else if (it.kind === 'song') {
    out.msgs.push(...recs(it.aa));
    if (!sameSteps(cur.songs[it.n], base.songs[it.n])) {
      if (cur.songs[it.n]?.length) out.msgs.push(...SQ.songToMsgs(cur.songs[it.n], it.n, dev));
      else out.cannot = 'emptied';
    }
  } else out.msgs.push(...recs(it.aa));
  return out;
}
/** Every message of item `it` as memory `mem` holds it (its records, a song's or pattern's data). */
export function itemAll(mem, it, dev = 0x10) {
  const out = SQ.recordMsgs(it.aa, mem.tables[it.aa], it.n, dev);
  if (it.kind === 'pattern' && mem.patterns[it.n]?.length) out.push(...SQ.userPatternMsgs(mem.patterns[it.n], it.n, dev));
  if (it.kind === 'song' && mem.songs[it.n]?.length) out.push(...SQ.songToMsgs(mem.songs[it.n], it.n, dev));
  return out;
}
/**
 * What a Send of these items sends: { msgs (in the unit's own order: variations, RPS sets, pattern sets, song setups,
 * pattern setups, songs, user patterns), cannot: [item] }; whole: every message of `cur` instead (the whole memory).
 */
export function sendMessages(base, cur, items, { dev = 0x10, whole = false } = {}) {
  if (whole) return { msgs: SQ.memoryMsgs(cur, dev), cannot: [] };
  const all = [];
  const cannot = [];
  for (const it of items) {
    const r = itemMessages(base, cur, it, dev);
    all.push(...r.msgs);
    if (r.cannot) cannot.push({ ...it, why: r.cannot });
  }
  const rank = (m) => { const aa = m[6]; const k = SQ.SEND_ORDER.indexOf(aa >= 0x40 && aa <= 0x71 ? SQ.USER.aa : aa); return k < 0 ? 99 : k; };
  // a stable sort: each item's own messages keep their order (a song's packets, a pattern's packets)
  const msgs = all.map((m, i) => [rank(m), i, m]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  return { msgs, cannot };
}
/**
 * After a Send, item `it` read back from the unit (`unit` holds it): the base takes it, the editor keeps what it sent
 * (`sent`), so an item that did not land stays a change not sent.
 */
export function takeBack(g, it, unit, sent) {
  const st = seqState(g);
  if (!st.base) { st.base = emptyMemory(); st.whole = false; }
  if (it.kind === 'pattern') st.base.patterns[it.n] = Uint8Array.from(unit.patterns[it.n] ?? []);
  if (it.kind === 'song') st.base.songs[it.n] = copySteps(unit.songs[it.n]);
  const [o, len] = rec(it.aa, it.n);
  st.base.tables[it.aa].set(unit.tables[it.aa].subarray(o, o + len), o);
  applyItem(g, it, sent);
}

/** One item read from the unit (a page's Get): the base takes it, the editor's edit of it is dropped. */
export function takeItem(g, it, unit) {
  const st = seqState(g);
  if (!st.base) { st.base = emptyMemory(); st.whole = false; }
  if (it.kind === 'pattern') st.base.patterns[it.n] = Uint8Array.from(unit.patterns[it.n] ?? []);
  if (it.kind === 'song') st.base.songs[it.n] = copySteps(unit.songs[it.n]);
  if (unit.tables[it.aa]) { const [o, len] = rec(it.aa, it.n); st.base.tables[it.aa].set(unit.tables[it.aa].subarray(o, o + len), o); }
  applyItem(g, it, st.base);
}
/** A whole table read from the unit (a table page's Get): the base takes it. */
export function takeTable(g, aa, data) {
  const st = seqState(g);
  if (!st.base) { st.base = emptyMemory(); st.whole = false; }
  st.base.tables[aa] = Uint8Array.from(data);
}

// ------------------------------------------------------------------ the copy in the Branch Library
export const CACHE_NAME = 'Sequencer memory';
const CACHE_MARK = 'sequencer memory as the editor read it';
const CACHE_NOTE = `The MC-303's ${CACHE_MARK} (user patterns, songs, RPS and pattern sets, variations, song and pattern setups). The editor opens the newest such entry so its Pattern, Song and Pads pages show the memory at once; a Send to the MC-303 sends your changes to it.`;
/** "YYYY-MM-DD HH:MM" in local time. */
export const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const isCacheEntry = (e) => e?.kind === 'sysex' && String(e.name ?? '').startsWith(CACHE_NAME) && String(e.notes ?? '').includes(CACHE_MARK);
const joinMsgs = (msgs) => { const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of msgs) { out.set(m, o); o += m.length; } return out; };

async function cacheEntries(g) {
  const lib = g.host?.library;
  if (!lib) return [];
  return (await lib.list(g.entry.id)).filter(isCacheEntry).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
}
/** The newest copy in the Branch Library: { mem, at, id, name } or null. */
export async function loadCache(g) {
  const [e] = await cacheEntries(g);
  if (!e) return null;
  const msgs = splitSysex(e.bytes);
  const mem = SQ.memoryFromMsgs(msgs);
  return { mem, at: e.created ?? Date.now(), id: e.id, name: e.name };
}
/**
 * Keep the base as the Branch Library's copy: a new dated entry (the same memory as the newest entry: that entry is
 * dated anew instead); inPlace: the newest entry's memory replaced (one item read again). Never in the demo.
 */
export async function saveCache(g, { inPlace = false } = {}) {
  const st = seqState(g);
  const lib = g.host?.library;
  if (g.demo || !lib || !st.base || !st.whole) return null;
  const bytes = joinMsgs(SQ.memoryMsgs(st.base, g.ctx?.deviceId ?? 0x10).map((m) => Uint8Array.from(m)));
  const name = `${CACHE_NAME} ${stamp(st.at)}`;
  if (inPlace && st.entryId != null) {
    await lib.update(st.entryId, { bytes });
  } else {
    const [latest] = await cacheEntries(g);
    if (latest && same(latest.bytes, bytes)) { await lib.update(latest.id, { created: st.at, name }); st.entryId = latest.id; }
    else st.entryId = await lib.put({ device: g.entry.id, name, bytes, kind: 'sysex', created: st.at, notes: CACHE_NOTE });
  }
  g.emit?.('library');
  return st.entryId;
}
/** Keep a memory as a backup entry of its own (not opened as the copy): e.g. what the unit held before a Send. */
export async function saveBackup(g, mem, name) {
  const lib = g.host?.library;
  if (g.demo || !lib) return null;
  const bytes = joinMsgs(SQ.memoryMsgs(mem, g.ctx?.deviceId ?? 0x10).map((m) => Uint8Array.from(m)));
  const id = await lib.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `What the MC-303 held (its sequencer memory) before a Send from the editor, ${stamp(Date.now())}. To put it back: send this .syx to the MC-303 in its bulk receive (it stores what it is sent and keeps the rest).` });
  g.emit?.('library');
  return id;
}

/** "18:40 today", "2 days ago"...: how old the copy is, in words. */
export function ageText(at, now = Date.now()) {
  const min = Math.round((now - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

// ------------------------------------------------------------------ the quick check before a Send
/**
 * About how long the check takes (seconds): the unit sends its sequencer data at about 0.3 s a message (2026-12-14:
 * 7 song packets in 2.5 s, 12 user pattern packets in 4.2 s, 300 variations in 101 s), then the quiet times.
 */
export function checkSeconds(mem) {
  const n = mem.songs.reduce((a, s, i) => a + (s?.length ? SQ.songToMsgs(s, i).length : 0), 0)
    + mem.patterns.reduce((a, b, i) => a + (b?.length ? SQ.userPatternMsgs(b, i).length : 0), 0);
  return Math.max(3, Math.ceil(n * 0.3 + 2.5));
}
/**
 * Read the unit's songs and user patterns (two requests: about 20 messages for a few patterns) and compare them with
 * the base: { differ: [item], unit: memory (songs and patterns only), seconds }.
 */
export async function quickCheck(api) {
  const g = api.g, dev = api.ctx.deviceId;
  const t0 = Date.now();
  (api.setBusy ? api.setBusy.bind(api) : (n, t) => api.g?.setBusy?.(n, t))(1, 'Checking the MC-303\'s user patterns and songs');
  // empty songs and patterns send nothing, so first make sure the unit answers at all (song setup 1 always does): a
  // silent unit would look as if its songs and patterns were gone (row 56f)
  const alive = await SQ.readAll(g.client, dev, SQ.SSET.aa, { addr: [SQ.SSET.aa, 0, 0, 0], size: [0, 0, 0, SQ.SSET.size], expect: 1 });
  if (!alive.length) throw new Error('No reply from the MC-303: its user patterns and songs could not be checked. Nothing was sent.');
  const songs = await SQ.readAll(g.client, dev, SQ.SONG.aa, { quiet: 700, timeout: 2500 });
  const pats = await SQ.readAll(g.client, dev, SQ.USER.aa, { quiet: 1500, timeout: 3000 });
  const unit = { ...emptyMemory(), ...SQ.memoryFromMsgs([...songs, ...pats]) };
  const base = seqState(g).base ?? emptyMemory();
  unit.tables = base.tables; // the check reads no tables
  const items = ITEMS.filter((it) => it.kind === 'pattern' || it.kind === 'song');
  const differ = diffItems(base, unit, items);
  return { differ, unit, seconds: (Date.now() - t0) / 1000, messages: songs.length + pats.length };
}

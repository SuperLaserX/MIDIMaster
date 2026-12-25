// Edits kept when a device is left (UX stage 3, U15). The sound of an editor object that was changed, and is not the
// one read from the unit or stored in a slot, stays on this computer when its device closes. It is in the editor
// again when the device opens: nothing is read over it and nothing is sent, the state line says "Kept, not sent",
// and "Discard" removes it (views/editor.js). No question is asked on leaving.
//
//   restoreKept(g) -> count    as the device opens: each kept object into the editor (setObjectData, {kept: {at}})
//   keepEdits(g)               what is kept follows the edit states of g (edits.js): written, or removed
//   keptEdit(g, obj) -> {at, data} | null    the kept version of obj;    dropKept(g, key)    remove it
//   keptCount(demo) -> {sounds, devices}     for the Settings page;      clearKept(demo)     remove all of them
//
// What: an object that keeps undo steps (edits.js keepsHistory) and whose page was shown, when its sound differs from
// the one read or loaded (with Compare on: the edited version, not the one shown) or is itself a kept version that
// went nowhere yet. A sound that was stored in a slot just now is not kept: the unit has it.
//
// Where: the localStorage of this computer and nothing else, one entry for each device and object
// ("midimaster.kept.<device>.<object>": the time, the size of the object's layout and the bytes as base64) and one
// index of them ("midimaster.kept"), so a device with nothing kept costs one look. In demo mode nothing is persisted:
// the entries live in memory until the page is closed. One object of at most MAX_OBJECT bytes; all entries together
// at most BUDGET characters, the oldest go first. An entry whose object has another size now (the definition
// changed) is dropped. core/ux.js keepEdits: false switches all of it off.

import { UX } from '../../core/ux.js';
import { keepsHistory, sameBytes } from './edits.js';

const INDEX = 'midimaster.kept';
export const MAX_OBJECT = 256 << 10; // bytes of one object
export const BUDGET = 1500000; // characters of all entries

const MEM = new Map(); // demo mode: for this session of the page
const disk = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* no storage */ } },
};
const mem = { get: (k) => MEM.get(k) ?? null, set: (k, v) => { MEM.set(k, v); return true; }, del: (k) => { MEM.delete(k); } };
const none = { get: () => null, set: () => false, del: () => {} };
const hasDisk = () => { try { return typeof localStorage !== 'undefined' && !!localStorage; } catch { return false; } };
const area = (g) => (UX.keepEdits === false || !g?.entry?.id ? none : g.demo ? mem : hasDisk() ? disk : none);

const entryKey = (id, key) => `${INDEX}.${id}.${key}`;
function index(a) {
  try { const v = JSON.parse(a.get(INDEX) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function saveIndex(a, ix) { if (Object.keys(ix).length) a.set(INDEX, JSON.stringify(ix)); else a.del(INDEX); }
function unlist(ix, id, key) {
  if (!ix[id]) return;
  delete ix[id][key];
  if (!Object.keys(ix[id]).length) delete ix[id];
}

function toText(d) {
  const u = d instanceof Uint8Array ? d : Uint8Array.from(d);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function toBytes(text) {
  const s = atob(text);
  const d = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) d[i] = s.charCodeAt(i);
  return d;
}
// the size of the object's layout: another one means that the definition changed since the entry was written
function layout(g, obj) {
  const all = (g.keptLayout ??= {});
  if (all[obj.key] === undefined) { try { all[obj.key] = obj.init().length; } catch { all[obj.key] = -1; } }
  return all[obj.key];
}

const areaOf = (demo) => (UX.keepEdits === false ? none : demo ? mem : hasDisk() ? disk : none);
/** How many sounds are kept on this computer, and of how many devices (demo: those of demo mode). */
export function keptCount(demo = false) {
  const ix = index(areaOf(demo));
  let sounds = 0;
  for (const objs of Object.values(ix)) sounds += Object.keys(objs || {}).length;
  return { sounds, devices: Object.keys(ix).length };
}
/** Remove every kept sound. A device that is open keeps what its editor holds when it is left, as always. */
export function clearKept(demo = false) {
  const a = areaOf(demo);
  for (const [dev, objs] of Object.entries(index(a))) for (const key of Object.keys(objs || {})) a.del(entryKey(dev, key));
  a.del(INDEX);
}

/** Remove the kept version of object `key` of this device. */
export function dropKept(g, key) {
  const a = area(g), id = g.entry?.id;
  if (g.keptNow) delete g.keptNow[key];
  if (a === none) return;
  a.del(entryKey(id, key));
  const ix = index(a);
  if (ix[id]?.[key]) { unlist(ix, id, key); saveIndex(a, ix); }
}

/** The kept version of `obj`: {at (ms), data}, or null. One that does not fit the object any more is removed. */
export function keptEdit(g, obj) {
  const a = area(g), id = g.entry?.id;
  if (a === none || !index(a)[id]?.[obj.key]) return null;
  let rec = null, data = null;
  try { rec = JSON.parse(a.get(entryKey(id, obj.key)) || 'null'); data = typeof rec?.d === 'string' ? toBytes(rec.d) : null; } catch { data = null; }
  if (!data?.length || rec.len !== layout(g, obj)) { dropKept(g, obj.key); return null; }
  return { at: Number(rec.at) || 0, data };
}

// Write the kept version of obj; the oldest entries of any device go first when there is no room.
function putKept(g, obj, d, now) {
  const a = area(g), id = g.entry.id;
  const len = layout(g, obj);
  if (len < 0) return false;
  const text = JSON.stringify({ at: now, len, d: toText(d) });
  const ix = index(a);
  const others = [];
  let total = text.length;
  for (const [dev, objs] of Object.entries(ix)) {
    for (const [k, e] of Object.entries(objs || {})) {
      if (dev === id && k === obj.key) continue;
      others.push({ dev, k, at: Number(e?.at) || 0, n: Number(e?.n) || 0 });
      total += Number(e?.n) || 0;
    }
  }
  others.sort((x, y) => x.at - y.at);
  while (total > BUDGET && others.length) {
    const o = others.shift();
    a.del(entryKey(o.dev, o.k));
    unlist(ix, o.dev, o.k);
    if (o.dev === id && g.keptNow) delete g.keptNow[o.k];
    total -= o.n;
  }
  if (total > BUDGET || !a.set(entryKey(id, obj.key), text)) { // too large, or the storage is full: not kept
    a.del(entryKey(id, obj.key));
    unlist(ix, id, obj.key);
    saveIndex(a, ix);
    if (g.keptNow) delete g.keptNow[obj.key];
    return false;
  }
  (ix[id] ??= {})[obj.key] = { at: now, n: text.length };
  saveIndex(a, ix);
  (g.keptNow ??= {})[obj.key] = Uint8Array.from(d);
  return true;
}

/**
 * As the device opens: each kept object goes into the editor as a load that is marked kept (edits.js noteLoad), so
 * its page reads nothing at open and sends nothing. Returns how many came back.
 */
export function restoreKept(g) {
  const a = area(g);
  const mine = a === none ? null : index(a)[g.entry.id];
  if (!mine) return 0;
  const objs = (g.def?.objects || []).filter((o) => keepsHistory(o) && typeof o.init === 'function');
  let n = 0;
  for (const key of Object.keys(mine)) {
    const obj = objs.find((o) => o.key === key);
    const k = obj ? keptEdit(g, obj) : null;
    if (!k) { dropKept(g, key); continue; } // (an object that the definition no longer has, or another layout)
    (g.keptNow ??= {})[key] = k.data;
    g.setObjectData(key, k.data, { kept: { at: k.at } });
    n++;
  }
  return n;
}

/** True when the sound of edit state E is one to keep: changed, or a kept version, and not stored just now. */
export function toKeep(E, data) {
  const d = E?.compare ? E.compare.edited : data;
  if (!E || !d || d.length > MAX_OBJECT) return false;
  if (E.stored && sameBytes(E.stored.data, d)) return false;
  return !!E.kept || !sameBytes(d, E.base);
}

/** What is kept of this device follows its edit states now. now: the time written with a new entry (ms). */
export function keepEdits(g, now = Date.now()) {
  if (area(g) === none) return;
  for (const obj of g.def?.objects || []) {
    const key = obj.key, E = g.edits?.[key];
    const held = g.keptNow?.[key] || null; // what the store holds of this object
    if (!E) { if (held && !g.kept?.[key]) dropKept(g, key); continue; } // (its page was not shown: as it came, unless a load replaced it)
    const d = E.compare ? E.compare.edited : g.objectData?.[key];
    if (!toKeep(E, d)) { if (held) dropKept(g, key); continue; }
    if (!held || !sameBytes(held, d)) putKept(g, obj, d, now);
  }
}

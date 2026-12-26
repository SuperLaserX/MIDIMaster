// Undo and Redo of the song, style or settings a Yamaha sequencer page shows (QY70, QY700, RM1x, RS7000, Motif, SU700): one undo for all
// tabs of its pages (generic/groove/undo.js watchUndo). Each step knows where its change was made, so an undo shows that tab, section or
// phrase. samplesUndo: the same for the samples page of an RS7000 or a Motif.
import { toast } from '../../core/ui/dom.js';
import { watchUndo, sameBytes } from '../generic/groove/undo.js';

/** For the note editors of these pages: they have no undo of their own, a note is a step like any other change. */
export const PAGE_UNDO = { el: null, mark() {}, open() {}, done() {}, paint() {}, destroy() {}, turn: () => '', canUndo: false, canRedo: false };
const LISTS = ['tracks', 'sections', 'phrases'];
// what some units keep beside these: copied to the last byte, for the pages change them in place
const MORE = ['name', 'tempo', 'scenes', 'table', 'chain', 'own', 'samples', 'song'];
const SHARED = new Set(['events', 'channels']); // long lists that an edit replaces and never changes in place
const copyOf = (v, key = '') => {
  if (!v || typeof v !== 'object' || SHARED.has(key)) return v;
  if (ArrayBuffer.isView(v)) return v.slice();
  return Array.isArray(v) ? v.map((x) => copyOf(x)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copyOf(x, k)]));
};
const equal = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (ArrayBuffer.isView(a)) return ArrayBuffer.isView(b) && sameBytes(a, b);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => equal(a[k], b[k]));
};
const SOUND = 2000; // bytes of sound that count as one event: the steps share it, only a sound that was replaced is held once more
const weight = (v, key = '') => {
  if (!v || typeof v !== 'object') return 0;
  if (ArrayBuffer.isView(v)) return v.length / 8;
  if (key === 'channels') return v.reduce((n, c) => n + c.byteLength, 0) / SOUND;
  if (key === 'events') return v.length;
  return Object.entries(v).reduce((n, [k, x]) => n + weight(x, k), 0);
};
const sameList = (a, b) => a === b || (a?.length === b?.length && a.every((x, i) => sameBytes(x, b[i])));
const sameItem = (a, b) => a === b || (!!a && !!b && LISTS.every((k) => sameList(a[k], b[k])) && (a.setup === b.setup || sameBytes(a.setup, b.setup)) && equal(a.more, b.more) && (!a.notes || !b.notes || a.notes.length === b.notes.length));

/**
 * What the pages change of a song or style: the lists hold bytes that are replaced and never changed in place, the setup and the rest
 * are changed in place. x can be the settings alone (bytes). notes: the pattern of the open note editors, or null.
 */
export function snapshot(x, notes = null) {
  if (ArrayBuffer.isView(x)) return { setup: Uint8Array.from(x), notes: null };
  return { ...Object.fromEntries(LISTS.map((k) => [k, x[k] && [...x[k]]])), setup: x.setup && Uint8Array.from(x.setup), more: Object.fromEntries(MORE.filter((k) => k in x).map((k) => [k, copyOf(x[k], k)])), notes };
}
export function putBack(x, s) {
  if (ArrayBuffer.isView(x)) { x.set(s.setup); return; }
  for (const k of LISTS) if (s[k]) x[k] = [...s[k]];
  if (s.setup) x.setup = Uint8Array.from(s.setup);
  for (const [k, v] of Object.entries(s.more)) x[k] = copyOf(v, k);
}

let made = 0;
/**
 * page: the key of its tabs in w.tabs. titles: { page: its name }. item(): what is shown; nameOf(x), phraseOf(x, i): what the page says
 * around the note editor. W: { snapshot(x, notes), putBack(x, s) } of the unit. mark(x): not stored now; refresh(): draws the page.
 */
export function itemUndo({ w, page, titles, item, W, nameOf, phraseOf, mark, refresh }) {
  const where = () => ({ page, tab: w.tabs[page], section: w.section, phrase: w.phrase, scene: w.scene, more: { ...w.at } });
  const head = (x) => { if (ArrayBuffer.isView(x)) return ''; const { events, length, ...p } = (x.phrases && phraseOf(x, w.phrase)) || {}; return JSON.stringify([nameOf(x), p]); };
  return watchUndo({
    keep: (w.undo ??= {}), id: item, same: sameItem, busy: () => !!w.busy || !!w.pane?.recording,
    read: () => { const x = item(); return x && { ...W.snapshot(x, !!w.pane), at: where(), n: ++made }; },
    carry(old, now) { now.at = old.at; now.n = old.n; },
    size: (s) => LISTS.flatMap((k) => s?.[k] ?? []).reduce((n, b) => n + b.length, 0) / 8 + weight(s?.more),
    write(s, was) {
      const x = item(), top = head(x), at = (s.n < was.n ? was : s).at, before = JSON.stringify(where());
      W.putBack(x, s);
      if (at.page !== page) toast(`The change is on the ${titles[at.page]} page.`, 'info', 3000);
      else { w.tabs[page] = at.tab; w.section = at.section; w.phrase = at.phrase; w.scene = at.scene; Object.assign(w.at, at.more); }
      mark(x);
      if (w.pane && before === JSON.stringify(where()) && head(x) === top) w.pane.reopen(); else refresh();
    },
  });
}
/** For a page's redraws: a call says what is shown now: another one has its own steps, else a change of it is a step. */
export function itemWatch(U, item) {
  let shown = null;
  return () => { const x = item(); if (x === shown && x) U.changed(); else { shown = x; U.open(); } };
}

const sameSample = (a, b) => !!a && !!b && a.name === b.name && (a.elements === b.elements || (!!a.elements && !!b.elements && a.elements.length === b.elements.length && a.elements.every((e, i) => e.data === b.elements[i].data && sameBytes(e.head, b.elements[i].head))));
/**
 * One undo for a samples page: the samples, and the tables of the open songs and styles that say which of them a voice plays.
 * w: { ws: { samples, songs, styles, common? }, tabs, at }; table(x): the table of a song or style (bytes, changed in place);
 * players(no): what plays sample no; forget(x), mark(x), refresh() as for itemUndo.
 * What filesPage takes in place of a kind: { undo, item }.
 */
export function samplesUndo({ w, table, players, forget, mark, refresh }) {
  const items = () => [...w.ws.songs, ...w.ws.styles];
  let seen = [], key = null;
  /** The same object as long as the same songs and styles are open. */
  const item = () => { const now = [w.ws, ...items()]; if (now.length !== seen.length || now.some((x, i) => x !== seen[i])) { seen = now; key = {}; } return key; };
  const heads = (list) => list && list.map((e) => ({ ...e, head: Uint8Array.from(e.head) }));
  const undo = watchUndo({
    keep: (w.samplesUndo ??= {}), id: () => w.ws, busy: () => false,
    read: () => ({ list: w.ws.samples.map((ref) => ({ ref, no: ref.no, name: ref.name, elements: heads(ref.elements) })), common: w.ws.common ? Uint8Array.from(w.ws.common) : null, tables: items().map((x) => [x, Uint8Array.from(table(x))]),
      at: { tab: w.tabs.samples, voicesOf: w.at.voicesOf, waveform: w.at.waveform }, n: ++made }),
    same: (a, b) => a === b || (!!a && !!b && a.list.length === b.list.length && a.list.every((s, i) => s.ref === b.list[i].ref && sameSample(s, b.list[i])) && (a.common === b.common || sameBytes(a.common, b.common)) && a.tables.length === b.tables.length && a.tables.every(([x, t], i) => x === b.tables[i][0] && sameBytes(t, b.tables[i][1]))),
    carry(old, now) { now.at = old.at; now.n = old.n; },
    size: (s) => s.tables.length * 32 + s.list.reduce((n, x) => n + (x.elements ?? []).reduce((m, e) => m + 8 + e.data.length / SOUND, 0), 0),
    write(s, was) {
      const { ws } = w, at = (s.n < was.n ? was : s).at, old = new Map(was.list.map((x) => [x.no, x])), other = new Set();
      for (const x of s.list) { if (!sameSample(x, old.get(x.no)) || old.get(x.no).ref !== x.ref) other.add(x.no); old.delete(x.no); }
      for (const no of old.keys()) other.add(no);
      const now = items(), marks = new Set(other.size || (s.common && !sameBytes(s.common, ws.common)) ? ['samples'] : []);
      ws.samples = s.list.map((x) => { x.ref.name = x.name; x.ref.elements = heads(x.elements); return x.ref; });
      if (s.common) ws.common.set(s.common);
      for (const [x, t] of s.tables) if (now.includes(x) && !sameBytes(t, table(x))) { table(x).set(t); forget(x); marks.add(x); }
      for (const no of other) for (const x of players(no)) marks.add(x);
      ws.changed = true;
      w.tabs.samples = at.tab; w.at.voicesOf = at.voicesOf; w.at.waveform = at.waveform;
      for (const x of marks) mark(x);
      refresh();
    },
  });
  return { undo, item };
}

// opsix: live editing over the USB link (row 68e, OPSIX_PLAN stage 3). While a link bridge is there, every change of
// the Program page (its controls, the galleries, mapped controllers, the name box, a program opened into it) goes to
// the opsix's edit buffer at once, and the page follows the opsix's own knobs. Send / Write still store programs.
// Without a bridge nothing here runs and the page is as it was.
//
// How (docs/devices/korg-opsix-link.md, section 17):
//   - The bridge's live session (server/link/korg-live.mjs) reads the edit buffer as it opens and keeps it.
//   - A change schedules one round: the page's program as leaves (korg-opsix-live-leaves.js) against the leaves the
//     opsix holds (as last read). Each changed leaf the map names (korg-opsix-live-map.js: leaf -> object, from the
//     mapper's records on the unit) is one SetValue in the stored form; anything else (a leaf the map does not name,
//     a value that moves other values with it, a type selector the bridge refuses, more than MOST_SETS values) sends
//     the whole program (ReadFromBuffer). The edit buffer is read back after each round: what the opsix holds (a
//     clamp, a value it moved with another) comes into the page when the page did not change meanwhile.
//   - Notifications of the opsix's own changes (not the echo of a set) read the edit buffer again (FOLLOW_MS after the
//     last) and bring it into the page; a program chosen on the opsix brings its name and category too.
//   - The page starts live as it is shown or changed. When it holds another program than the opsix (one opened from a
//     file before), nothing is sent until its next change, which sends it whole; until then the page does not follow.
//   - Undo, redo and compare (obj.liveLink, step()): single SetValues only, never the whole program and never a store.
//     A step they do not carry (a filter type, another program) is not sent: the page then differs from the opsix, the
//     badge says so, and the next change sends it. A link that drops first: the step counts as not sent.
//   - The Panel page's 22 values go as MIDI CC (MIDI-CI) only; the Program page's values go over the link only: one
//     path per value, never both.

import { MAP, LEAF_PREFIXES, OBJECT_PREFIXES } from './korg-opsix-live-map.js';
import { leaves, diffLeaves } from './korg-opsix-live-leaves.js';
import { pack, unpack, isProgramData } from './korg-opsix-program.js';
import { liveEdits, LinkError } from '../../core/link/korg-link.js';
import { Emitter } from '../../core/emitter.js';
import { noteLost, noteSent, isUnsent } from '../generic/edits.js';
import { toast } from '../../core/ui/dom.js';
import * as PB from './korg-opsix-pb.js';

export const ROOT = '|Current Performance|Object';
const SELECT = '|Current Performance|Select';
export const MOST_SETS = 128;      // more changed values than this in one round: the whole program instead
const FOLLOW_MS = 150;             // the opsix's own changes are read this long after the last notification
const REPORT_MS = 3000;            // a clamp is told at most this often

// ------------------------------------------------------------------ the map
let parsed = null;
const longForm = (s, table) => { for (const [long, short] of table) if (s.startsWith(short)) return long + s.slice(short.length); return s; };
/** The map as {exact: Map(leaf shape -> {object, kind, derived}), multi: Set(objects with more than one leaf)}. */
export function liveMap() {
  if (parsed) return parsed;
  const exact = new Map(), multi = new Set();
  for (const line of MAP.split('\n')) {
    if (!line.trim()) continue;
    const [leaf, object, k] = line.split('\t');
    const shape = leaf.endsWith('!') ? longForm(leaf.slice(0, -1), LEAF_PREFIXES) : `${longForm(leaf, LEAF_PREFIXES)}.value`;
    const e = { object: longForm(object, OBJECT_PREFIXES), kind: k[0], derived: k[1] === 'd' };
    exact.set(shape, e);
    if (e.derived) multi.add(e.object);
  }
  parsed = { exact, multi };
  return parsed;
}
/** A leaf key's shape (numbers as '#') and its numbers (an effect's index first). */
function shapeOf(key) {
  const nums = [];
  const x = /^x(\d+):/.exec(key);
  let head, rest;
  if (x) { nums.push(Number(x[1])); head = 'x#:'; rest = key.slice(x[0].length); } else { const i = key.indexOf(':'); head = key.slice(0, i + 1); rest = key.slice(i + 1); }
  return { shape: head + rest.split('.').map((p) => (/^\d+$/.test(p) ? (nums.push(Number(p)), '#') : p)).join('.'), nums };
}
/** The opsix object of a leaf: {path, kind, derived, multi}, or null when the map does not name it. */
export function objectOf(key) {
  const { exact, multi } = liveMap();
  const { shape, nums } = shapeOf(key);
  let e = exact.get(shape);
  if (!e) { const f = /^v:filter\.[a-z0-9_]+\.common\./.exec(shape); if (f) e = exact.get(`v:filter.*.common.${shape.slice(f[0].length)}`); }
  if (!e) return null;
  let bad = false;
  const path = ROOT + e.object.replace(/\{(\d+)(\+?)\}/g, (_, i, plus) => { const n = nums[Number(i)]; if (n === undefined) bad = true; return String((n ?? 0) + (plus ? 1 : 0)); });
  return bad ? null : { path, kind: e.kind, derived: e.derived, multi: multi.has(e.object) };
}
/** A leaf's value in the stored form of its kind (a value at its default is missing from the leaves). */
export function storedOf(kind, v) {
  if (kind === 'f') return typeof v === 'number' || v === undefined ? { float_value: v ?? 0 } : null;
  if (kind === 'b') return { int_value: v ? 1 : 0 };
  if (kind === 'i') return v === undefined ? { int_value: 0 } : v === true ? { int_value: 1 } : Number.isInteger(v) ? { int_value: v } : null;
  if (kind === 's') return typeof v === 'string' || v === undefined ? { string_value: v ?? '' } : null;
  return null;
}
/**
 * What takes the opsix from one program's leaves to another's: {sets: [{path, stored}], whole, why: [leaf keys that
 * need the whole program]}. A message that appears with a value of its own needs nothing of its own.
 */
export function planSync(diff) {
  const sets = new Map(), why = [];
  const keys = diff.map((d) => d.key);
  const below = (k) => keys.some((x) => x !== k && x.startsWith(k + '.'));
  for (const d of diff) {
    if (d.to === '{}' || d.from === '{}') { if (!below(d.key)) why.push(d.key); continue; }
    const o = objectOf(d.key);
    const stored = o && !o.derived && !o.multi ? storedOf(o.kind, d.to) : null;
    if (!stored) { why.push(d.key); continue; }
    sets.set(o.path.toLowerCase(), { path: o.path, stored });
  }
  const list = [...sets.values()];
  return { sets: list, whole: why.length > 0 || list.length > MOST_SETS, why };
}

// ------------------------------------------------------------------ one editor's live editing
const u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const stampOf = (d) => (isProgramData(d) ? `${d.length}:${u32(d, 4)}:${u32(d, 8)}:${u32(d, 12)}` : '');
const perfName = (perf) => { try { return String(PB.decode(perf, 'Performance').name || '').trim(); } catch { return ''; } };
const sameMap = (a, b) => a.size === b.size && diffLeaves(a, b).length === 0;
const leafName = (path) => path.split('|').slice(-2).filter((x) => x !== 'Object').join(' ');

const LIVES = new Set();           // the live editings of the editors open now
/** True while an editor's changes go to an opsix over the link (the Program object's notLive). */
export const anyLive = () => [...LIVES].some((L) => L.live);

const RETRY_MS = 5000;             // after a failed start, a change tries again this long after at the earliest

/** state: 'idle' (not started) | 'none' (no bridge) | 'off' | 'connecting' | 'on' | 'differs' | 'unavailable' | 'ended'. */
export class OpsixLive extends Emitter {
  /** g: the editor; obj: the program object; link: its OpsixLink (korg-opsix-link.js). */
  constructor(g, obj, link) {
    super();
    Object.assign(this, { g, obj, link, state: 'idle', why: '', session: null, edits: null, watch: null,
      synced: null, follow: false, unitDirty: false, recalled: false, busy: false, again: false, timer: null, starting: null,
      reported: 0, last: null, stopped: false, adopting: false, tried: 0, single: false, held: false });
    LIVES.add(this);
    this.offs = [
      g.on?.('object', (key) => { if (key === 'program') this.changed(); }),
      g.on?.('destroyed', () => this.close()),
    ];
  }
  set(patch) {
    const before = this.state;
    Object.assign(this, patch);
    this.emit('change', this);
    if (before !== this.state) this.g.emit?.('badge', 'program');
  }
  get live() { return this.state === 'on' || this.state === 'differs'; }

  /** The page shows the program or a value changed: live from now on, unless the user switched it off. */
  async start() {
    if (this.stopped || this.live || this.starting) return this.starting;
    this.tried = Date.now();
    this.starting = (async () => {
      if (!(await this.link.probe())) { this.set({ state: 'none', why: '' }); return; }
      this.set({ state: 'connecting', why: 'Opening live editing on the opsix...' });
      try {
        await this.link.ensure();
        const u = this.link.unit;
        const session = await this.link.korg.open(u.address, { adapter: u.adapterAddress || undefined, live: true });
        if (this.stopped || this.g.destroyed) { session.close(); return; }
        this.session = session;
        this.edits = liveEdits(session);
        this.watch = session.events((ev) => this.onEvent(ev), { onState: (s, why) => this.onState(session, s, why) });
        const unit = (await this.edits.backup()).buffer;
        const U = leaves(unit);
        const d = this.g.objectData?.program;
        if (!this.g.loadedKeys?.has('program') || !isProgramData(d)) {
          // nothing of the page's own: the opsix's program comes in, with its name and category
          const e = await this.link.editBuffer();
          this.synced = leaves(unpack(e.data).perf);
          this.set({ state: 'on', why: '', follow: true });
          this.put(e.data, { fromUnit: true });
          return;
        }
        this.synced = U;
        const same = sameMap(U, leaves(unpack(d).perf));
        this.set({ state: same ? 'on' : 'differs', why: '', follow: same });
      } catch (e) { this.fail(e); }
    })().finally(() => { this.starting = null; });
    return this.starting;
  }
  fail(e) {
    this.missed();
    this.dropSession();
    if (e?.code === 'no-bridge') return this.set({ state: 'none', why: '' });
    if (e?.code === 'refused' && e.reason === 'not-live') return this.set({ state: 'ended', why: 'Another page edits the opsix live now.' });
    return this.set({ state: 'unavailable', why: e?.message || String(e) });
  }
  /** Something the page shows did not reach the opsix: its state line says "not sent". */
  missed(always = false) {
    const E = this.g.edits?.program;
    if (this.pushing) this.pageChanged = true;
    if (E && (always || this.pageChanged)) noteLost(E);
  }
  dropSession() {
    clearTimeout(this.timer); this.timer = null;
    this.watch?.stop(); this.watch = null;
    const s = this.session;
    this.session = null; this.edits = null;
    s?.close().catch(() => {});
  }
  /** Live editing off (the badge), or on again. */
  toggle() {
    if (this.live || this.state === 'connecting') { this.stopped = true; this.missed(); this.dropSession(); this.set({ state: 'off', why: '' }); return; }
    this.stopped = false;
    this.start();
  }
  close() { this.stopped = true; LIVES.delete(this); this.dropSession(); for (const off of this.offs) off?.(); this.offs = []; }

  // ---- changes
  /** The page's program changed (a value, the name, a program opened into it). */
  changed() {
    if (this.stopped || this.adopting) return;
    this.pageChanged = true;
    this.single = this.held = false;
    if (!this.live) {
      if (!['idle', 'unavailable'].includes(this.state) || (this.state === 'unavailable' && Date.now() - this.tried < RETRY_MS)) return;
      this.start().then(() => { if (this.live) this.sync(); });
      return;
    }
    this.sync();
  }
  /**
   * A step of undo, redo or compare, from one program to another (the page holds `to` already): 'params' when single
   * values carry it (they go in this round or the next), else false: nothing is sent and the page differs.
   */
  step(from, to) {
    if (this.state !== 'on' || this.stopped) return false;
    const base = this.busy ? leaves(unpack(from).perf) : this.synced;
    const diff = diffLeaves(base, leaves(unpack(to).perf));
    this.single = true;
    if (planSync(diff).whole) { this.hold(); return false; }
    if (!diff.length && !this.busy) return 'params';
    this.pageChanged = true;
    this.held = false;
    this.sync();
    return 'params';
  }
  /** A step stays in the page: the opsix keeps its program until the next change. */
  hold() { this.held = true; this.pageChanged = this.pushing = false; this.missed(true); this.set({ state: 'differs', follow: false }); }
  /** One round now (or after the one running). */
  sync() {
    if (this.busy) { this.again = true; return this.running; }
    this.running = this.round().catch((e) => { if (this.pushing) this.pageChanged = true; this.busy = false; return this.lost(e); }).finally(() => { this.busy = false; });
    return this.running;
  }
  async round() {
    this.busy = true;
    for (let n = 0; n < 50 && this.edits; n++) {
      this.again = false;
      const d = this.g.objectData?.program;
      if (!isProgramData(d)) return;
      const stamp = stampOf(d);
      const perf = Uint8Array.from(unpack(d).perf);
      const P = leaves(perf);
      const diff = diffLeaves(this.synced, P);
      // a page that holds another program than the opsix sends it on its own next change only
      const single = this.single;   // a step: single values only
      const push = diff.length > 0 && !this.held && (this.state !== 'differs' || this.pageChanged);
      this.pageChanged = false;
      this.pushing = push;
      let unit = null, results = [], info = null, wholeAnswer = null;
      if (push) {
        const plan = planSync(diff);
        if (single && plan.whole) return this.hold();
        if (!plan.whole) {
          results = await this.edits.set(plan.sets.map((s) => ({ path: s.path, stored: s.stored })));
          if (results.some((r) => r.refused || r.problem || (r.result && r.result !== 'RESULT_OK'))) plan.whole = true;   // the map was wrong here: the whole program
        }
        if (single && plan.whole) {   // refused: not the whole program instead
          this.synced = leaves((await this.edits.read()).buffer);
          this.pushing = false;
          if (this.pageChanged) continue;   // changed meanwhile: its own round
          return this.hold();
        }
        if (plan.whole) { wholeAnswer = await this.whole(perf, P); unit = wholeAnswer.buffer; } else unit = (await this.edits.read()).buffer;
        this.pushing = false;
        if (this.state === 'differs' && !this.held) this.set({ state: 'on', follow: true });
        this.last = { at: Date.now(), sets: plan.whole ? 0 : plan.sets.length, whole: plan.whole, why: plan.why.slice(0, 5), ...(wholeAnswer ? { equal: wholeAnswer.equal, fixed: wholeAnswer.fixed } : {}) };
      } else if (this.unitDirty) {
        this.unitDirty = false;
        if (this.recalled && this.follow) { this.recalled = false; const e = await this.link.editBuffer(); info = e; unit = unpack(e.data).perf; } else { this.recalled = false; unit = (await this.edits.read()).buffer; }
      } else {
        if (this.state === 'differs' && sameMap(this.synced, P)) { this.held = false; this.set({ state: 'on', follow: true }); }
        return;
      }
      const U = leaves(unit);
      this.synced = U;
      this.report(results, wholeAnswer);
      const meanwhile = stampOf(this.g.objectData?.program) !== stamp;   // the page changed while this round ran
      if (this.follow && !meanwhile && (info || !sameMap(U, P))) this.adopt(unit, info);
      if (this.follow && !meanwhile) this.held = false;
      const E = this.follow && !meanwhile ? this.g.edits?.program : null;
      if (E) {   // the opsix holds what the page shows
        const said = isUnsent(E, this.g.objectData.program);
        noteSent(E, this.g.objectData.program);
        if (said) this.g.emit?.('badge', 'program');   // the page's state line said "not sent"
      }
      if (!this.again && !this.unitDirty && !meanwhile) return;
    }
  }
  /**
   * A whole program into the edit buffer: {bytes, tries, equal, buffer (what the opsix holds), fixed}. A value at 0
   * is left out of a program's buffer, and the opsix's ReadFromBuffer keeps the object's own default for it (Unison
   * Random: On, docs/devices/korg-opsix-link.md section 17): the values the map names are then set one by one.
   */
  async whole(perf, P = leaves(perf)) {
    const answer = await this.edits.edit(perf);
    let unit = answer.buffer, fixed = 0;
    if (!answer.equal) {
      const fix = planSync(diffLeaves(leaves(unit), P));
      if (fix.sets.length) {
        fixed = fix.sets.length;
        await this.edits.set(fix.sets);
        unit = (await this.edits.read()).buffer;
      }
    }
    return { ...answer, buffer: unit, equal: answer.equal || sameMap(leaves(unit), P), fixed };
  }
  /** What the opsix holds into the page (its program data; a program chosen on the opsix with its own name). */
  adopt(unit, e = null) {
    if (e) { this.put(e.data, { fromUnit: true }); return; }
    const d = this.g.objectData.program;
    const u = unpack(d);
    let next = pack(unit, u.info, d.length);
    const name = perfName(unit);
    if (name && name !== perfName(u.perf) && this.obj?.nameField?.set) next = this.obj.nameField.set(next, name) || next;
    this.put(next, { edit: true, key: 'unit', sent: true });   // a step of the page, not a load
  }
  /** Program data into the page without sending it back. */
  put(data, how = null) {
    this.adopting = true;
    try { this.g.setObjectData('program', data, how); } finally { this.adopting = false; }
  }
  /** Values the opsix did not take as sent: told now and then (the page shows what it holds). */
  report(results, whole) {
    const kept = results.filter((r) => r.taken === false && !r.superseded && r.result === 'RESULT_OK');
    if (whole && !whole.equal) toast('The opsix did not take the whole program exactly: the page shows what it holds.', 'warn', 6000);
    if (!kept.length || Date.now() - this.reported < REPORT_MS) return;
    this.reported = Date.now();
    const r = kept[0];
    toast(`The opsix keeps ${r.text || 'its value'} for ${leafName(r.path)}${kept.length > 1 ? ` (and ${kept.length - 1} more)` : ''}.`, 'info', 4000);
  }

  // ---- the opsix's side
  onEvent(ev) {
    if (ev.bridge === 'live-ended') { this.missed(); this.dropSession(); this.set({ state: 'ended', why: ev.why || 'Another page edits the opsix live now.' }); return; }
    if (ev.echo || ev.own || !this.live) return;
    const path = ev.path || '';
    if (path === SELECT || ev.object_recall_completed) this.recalled = true;
    else if (!(path === ROOT || path.startsWith(ROOT + '|'))) return;
    this.unitDirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; if (this.edits) this.sync(); }, FOLLOW_MS);
  }
  onState(session, s, why) {
    if (session !== this.session) return;
    if (s === 'lost') { this.missed(); this.set({ state: 'unavailable', why: `The USB link is lost${why ? ` (${why})` : ''}.` }); } else if (s === 'open' && this.state === 'unavailable') this.restart();
    else if (s === 'closed' && this.live) { this.missed(); this.dropSession(); this.set({ state: 'unavailable', why: 'The live session ended.' }); }
  }
  /** A live session that stopped (the link was lost meanwhile): a new one, which reads the edit buffer again. */
  restart() {
    this.dropSession();
    this.set({ state: 'connecting', why: 'Opening live editing on the opsix again...' });
    return this.start().then(() => { if (this.live) this.sync(); });
  }
  lost(e) {
    if (e instanceof LinkError && e.code === 'refused' && e.reason === 'stopped') return this.restart();
    if (e instanceof LinkError && e.code === 'link-lost' && !this.retried) { this.retried = true; return this.restart().finally(() => { this.retried = false; }); }
    return this.fail(e);
  }

  /**
   * The Generator's Play: a program into the edit buffer through the live session (no full backup needed); the page
   * keeps its own program and stops following until its next change. Returns the answer, or null when not live.
   */
  async play(perf) {
    if (!this.live || !this.edits) return null;
    const r = await this.whole(perf);
    this.synced = leaves(r.buffer);
    this.set({ state: 'differs', follow: false });
    return r;
  }

  /** The badge by the Program page's title: {text, kind, title}, or null (no bridge). */
  badge() {
    const click = ' Click to switch live editing off.';
    switch (this.state) {
      case 'on': return { text: 'Live', kind: 'live', title: `Each change goes to the opsix's edit buffer at once, and the page follows the opsix's knobs (USB link). Write stores it.${click}` };
      case 'differs': return { text: 'Live: not sent yet', kind: 'warn', title: `This program is not the one in the opsix's edit buffer: the next change sends it whole. Get edit buffer loads the opsix's instead.${click}` };
      case 'connecting': return { text: 'Live...', kind: '', title: this.why };
      case 'off': return { text: 'Live off', kind: '', title: 'Changes stay in the page. Click to edit the opsix live over the USB link.' };
      case 'unavailable': return { text: 'Not live', kind: 'warn', title: `${this.why} Click to try again.` };
      case 'ended': return { text: 'Not live', kind: 'warn', title: `${this.why} Click to take live editing back.` };
      default: return null;
    }
  }
}

// ------------------------------------------------------------------ the editor's live editing
const BY_DATA = new WeakMap();    // the editor's objectData -> the editor (a parameter's send gets its ctx only)
/** The live editing of an editor (made once; link: its OpsixLink). */
export function liveOf(g, obj, link) {
  if (!g.opsixLive) { g.opsixLive = new OpsixLive(g, obj, link); if (g.objectData) BY_DATA.set(g.objectData, g); }
  return g.opsixLive;
}
/** The editor of a parameter's ctx (ctx.data is the editor's objectData), or null. */
export const editorOf = (ctx) => (ctx?.data ? BY_DATA.get(ctx.data) ?? null : null);

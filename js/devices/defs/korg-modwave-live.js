// modwave: live editing over the USB link (row 71, as the opsix's row 68e: js/devices/defs/korg-opsix-live.js). While a
// link bridge is there, every change of the Performance page and of the Program page (their controls, the name box,
// mapped controllers, routings added or removed, a sound opened into them) goes to the modwave's edit buffer at once,
// and the pages follow the modwave's own changes. Store / Write over still store sounds. Without a bridge nothing here
// runs and the pages are as they were.
//
// How:
//   - One live session for the editor (the bridge keeps one per unit: server/link/korg-live.mjs, the profile's `live`
//     in server/link/korg-modwave.mjs). It reads the edit buffer as it opens and keeps it as its backup.
//   - The Performance page is the edit buffer; the Program page is its layer A (track 0's Program, under
//     |Tracks|0|Object|Program): the program's values go there, a whole program replaces layer A of the buffer as the
//     unit holds it (layer B and the performance's settings stay).
//   - A change schedules one round. The page's sound against the unit's (as last read), as leaves (every value by its
//     path, defaults left out): when equal, nothing goes. Otherwise the values the page changed (each parameter's
//     sendParam names it) are applied to a copy of the unit's sound; when that copy equals the page, each changed
//     value is one SetValue at the parameter's object (obj.unitTarget: a value, a wavetable's uuid, a routing's value
//     at its route path) and the name one string. Anything else (a routing added or removed, a sound opened, a value
//     without an object of its own, more than MOST_SETS values, a set the unit refuses) sends the whole sound
//     (ReadFromBuffer). The category is not in the edit buffer: it goes with Store / Write over only.
//   - The buffer is read back after each round: what the modwave holds (a clamp, a value it moved with another, a type
//     it rebuilt) comes into the page when the page did not change meanwhile. A type selector's set (the bridge
//     answers `rebuilt`) reads the buffer once more a little later.
//   - Notifications of the modwave's own changes (not the echoes of a set) read the buffer again (FOLLOW_MS after the
//     last) and bring it into the pages; a performance chosen on the unit brings its name and category too.
//   - A page starts live as it is shown or changed. A page with nothing of its own takes the unit's sound. A page
//     holding another sound (opened from a file before) sends nothing until its next change, which sends it whole (or
//     as the few values that differ); until then it does not follow.

//   - Undo, redo and compare (obj.liveLink, step()): single SetValues only, never a whole sound and never a store. A
//     step they do not carry is not sent: the page then differs from the unit, the badge says so, and the next change
//     sends it. A link that drops first: the step counts as not sent.

import { liveEdits, LinkError, bytesToB64 } from '../../core/link/korg-link.js';
import { Emitter } from '../../core/emitter.js';
import { toast } from '../../core/ui/dom.js';
import * as PB from './korg-modwave-pb.js';
import * as M from './korg-modwave-model.js';
import * as S from './korg-modwave-session.js';
import { stepFixes } from './korg-modwave-link.js';
import { noteLost, noteSent, isUnsent } from '../generic/edits.js';

export const ROOT = '|Current Performance|Object';
const SELECT = '|Current Performance|Select';
export const KINDS = Object.freeze(['perf', 'prog']);
export const MOST_SETS = 128;      // more changed values than this in one round: the whole sound instead
const FOLLOW_MS = 150;             // the modwave's own changes are read this long after the last notification
const REBUILD_MS = 400;            // a type the unit rebuilt is read again this long after
const REPORT_MS = 3000;            // a clamp is told at most this often
const RETRY_MS = 5000;             // after a failed start, a change tries again this long after at the earliest

// ------------------------------------------------------------------ sounds as leaves
const isDefault = (v) => v === 0 || v === 0n || v === false || v === '' || (v instanceof Uint8Array && v.length === 0);
const valueText = (v) => (v instanceof Uint8Array ? `x${M.hex(v)}` : typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
function walk(m, pre, out) {
  if (!m?.$t) return;
  let t;
  try { t = PB.table(m.$t); } catch { return; }
  const members = M.oneofs(m.$t);
  for (const f of t.fields) {
    const v = m[f.name];
    if (v === undefined || v === null) continue;
    const key = pre + f.name;
    if (f.rep) {
      if (!Array.isArray(v) || !v.length) continue;
      out.set(`${key}#`, String(v.length));
      v.forEach((x, i) => item(f, x, `${key}.${i}`, m, false, out));
    } else item(f, v, key, m, members.some((o) => o.name === f.name), out);
  }
  if (m.$u) for (const no of Object.keys(m.$u)) out.set(`${pre}?${no}`, m.$u[no].map((b) => M.hex(b)).join(','));
}
function item(f, v, key, holder, member, out) {
  if (f.type === 'msg') {
    if (member) out.set(key, '{}');       // a oneof's member: which one is set is a value of its own
    walk(v, `${key}.`, out);
    return;
  }
  if (f.type === 'bytes' && f.name === 'data' && v?.length) {
    const ty = M.heldType(holder);          // a patch's DwxModel, an effect's parameters
    if (ty) { try { walk(PB.decode(v, ty), `${key.slice(0, -4)}data<${ty}>.`, out); return; } catch { /* kept as bytes */ } }
  }
  if (isDefault(v) && !f.explicit) return;
  out.set(key, valueText(v));
}
/** A message's values as Map(path -> text): the paths as the parameters' (data<Type> for held messages), defaults left out. */
export function leaves(msg, type) {
  const out = new Map();
  walk(PB.decode(msg, type), '', out);
  return out;
}
const LEAVES = new Map();
/** The leaves of editor data (kept by its stamp: a page is compared again and again). */
export function leavesOf(d) {
  const u = M.unpack(d);
  if (!u) return new Map();
  const key = `${u.kind}:${d.length}:${M.hex(d.subarray(4, 16))}`;
  let l = LEAVES.get(key);
  if (!l) {
    l = leaves(u.msg, M.KINDS[u.kind].type);
    LEAVES.set(key, l);
    while (LEAVES.size > 8) LEAVES.delete(LEAVES.keys().next().value);
  }
  return l;
}
export const sameLeaves = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
/** The paths whose values differ (at most `most`). */
export function diffLeaves(a, b, most = 8) {
  const out = [];
  for (const [k, v] of a) if (b.get(k) !== v) { out.push(k); if (out.length >= most) return out; }
  for (const k of b.keys()) if (!a.has(k)) { out.push(k); if (out.length >= most) return out; }
  return out;
}

// ------------------------------------------------------------------ layer A
/** Layer A's Program of a Performance message (bytes), or null. */
export function layerA(perf) {
  const p = PB.decode(Uint8Array.from(perf), 'Performance', { keep: true }).track?.[0]?.instrument_track?.Program;
  return p ? PB.encode(p) : null;
}
/** A Performance message with a Program as its layer A (the rest as it was), or null. */
export function withLayerA(perf, prog) {
  const root = PB.decode(Uint8Array.from(perf), 'Performance', { keep: true });
  const t = root.track?.[0]?.instrument_track;
  if (!t) return null;
  t.Program = PB.decode(Uint8Array.from(prog), 'Program');
  PB.edited(root, root.track[0], t);
  return PB.encode(root);
}
const nameIn = (msg, type) => { try { return String(PB.decode(msg, type).name ?? '').replace(/\s+$/, ''); } catch { return ''; } };
/** A program's ObjectInfo as a .mwprog of layer A holds it (as the Performance page's translator makes it). */
const progInfo = (prog) => PB.encode(PB.create('ObjectInfo', { name: nameIn(prog, 'Program') || 'Program', instrument_main_category: ['User', 'None'], product: 'x19110' }));
/** The unit's buffer as a page's editor data (its info the page's when it holds one), or null. */
export function viewOf(kind, unit, d = null) {
  const msg = kind === 'perf' ? Uint8Array.from(unit) : layerA(unit);
  if (!msg) return null;
  const u = d && M.kindOf(d) === kind ? M.unpack(d) : null;
  const info = u ? Uint8Array.from(u.info) : kind === 'prog' ? progInfo(msg) : PB.encode(PB.create('ObjectInfo', { name: nameIn(msg, 'Performance') || 'Performance' }));
  return M.pack(kind, msg, info, d?.length || 0);
}

// ------------------------------------------------------------------ a round's plan
const rootName = (d) => String(M.model(d).root.name ?? '');
/** A target's value as the live set takes it (the unit's form). */
export function valueOf(t) {
  if (t.kind === 'uuid') return { uuid_value: bytesToB64(t.value) };
  if (t.kind === 'string') return { string_value: String(t.value) };
  const v = Number(t.value);
  if (Number.isInteger(v) && v >= -2147483648 && v <= 2147483647) return { int_value: v };
  return { int_64_value: Number.isSafeInteger(v) ? v : String(t.value) };
}
const sameTarget = (a, b) => !!a && !!b && a.path === b.path && a.kind === b.kind
  && (a.kind === 'uuid' ? M.hex(a.value) === M.hex(b.value) : String(a.value) === String(b.value));
/**
 * What takes the unit from its sound (synced, editor data) to the page's (d): {sets: [{path, value}], whole, why}.
 * touched: the parameters the page changed since the two were last alike (Map key -> p, in the order of change).
 */
export function planPage(obj, d, synced, touched, P = leavesOf(d)) {
  if (!synced) return { sets: [], whole: true, why: ['nothing read'] };
  if (touched.size > MOST_SETS) return { sets: [], whole: true, why: ['many values'] };
  // the changes the page names, made on a copy of the unit's sound: they must give the page
  const copy = Uint8Array.from(synced);
  const named = rootName(d) !== rootName(synced);
  try {
    M.batch(copy, () => {
      for (const p of touched.values()) p.set(copy, p.get(d));
      if (named) obj.nameField.set(copy, rootName(d));
    });
  } catch { return { sets: [], whole: true, why: ['not applied'] }; }
  if (!sameLeaves(leavesOf(copy), P)) return { sets: [], whole: true, why: diffLeaves(leavesOf(copy), P, 5) };
  const sets = new Map();
  const why = [];
  for (const p of touched.values()) {
    if (p.meta?.category) continue;                       // not in the edit buffer: stored with the sound only
    const t = obj.unitTarget(p, d);
    if (!t) { why.push(p.key); continue; }
    if (sameTarget(t, obj.unitTarget(p, synced))) continue; // the unit holds it already
    const path = ROOT + t.path;
    sets.set(path.toLowerCase(), { path, value: valueOf(t) });
  }
  if (named) { const path = ROOT + obj.nameField.unitPath; sets.set(path.toLowerCase(), { path, value: { string_value: rootName(d) } }); }
  const list = [...sets.values()];
  if (why.length || !list.length || list.length > MOST_SETS) return { sets: [], whole: true, why: why.length ? why : [list.length ? 'many values' : 'no value'] };
  return { sets: list, whole: false, why: [] };
}

// ------------------------------------------------------------------ one editor's live editing
const u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const stampOf = (d) => (M.kindOf(d) ? `${d.length}:${u32(d, 4)}:${u32(d, 8)}:${u32(d, 12)}` : '');
const leafName = (path) => path.split('|').slice(-2).filter((x) => x !== 'Object').join(' ');
const WORDS = {
  perf: { sound: 'performance', where: 'the modwave\'s edit buffer' },
  prog: { sound: 'program', where: 'layer A of the modwave\'s performance in use' },
};

/** A page's side: mode 'idle' (not live yet) | 'on' | 'differs' (holds another sound: sent on its next change). */
class Page {
  constructor(kind, obj) {
    Object.assign(this, { kind, obj, mode: 'idle', wanted: false, follow: false, synced: null, touched: new Map(), changed: false, pushing: false, last: null, single: false, held: false });
  }
}

const LIVES = new Set();           // the live editings of the editors open now
/** True while an editor's page of this kind goes to a modwave over the link (the objects' notLive). */
export const anyLive = (kind) => [...LIVES].some((L) => L.live(kind));

/** state: 'idle' (not started) | 'none' (no bridge) | 'connecting' | 'open' | 'off' | 'unavailable' | 'ended'. */
export class ModwaveLive extends Emitter {
  /** g: the editor; objs: {perf, prog} (the editor's objects); link: its ModwaveLink (korg-modwave-session.js). */
  constructor(g, objs, link) {
    super();
    Object.assign(this, { g, link, state: 'idle', why: '', session: null, edits: null, watch: null, unit: null, unitStale: false, unitFresh: false,
      unitDirty: false, recalled: false, busy: false, again: false, running: null, timer: null, rereadTimer: null, opening: null,
      reported: 0, stopped: false, adopting: false, tried: 0, retried: false });
    this.pages = {};
    LIVES.add(this);
    for (const k of KINDS) if (objs?.[k]) this.pages[k] = new Page(k, objs[k]);
    this.offs = [
      g.on?.('object', (key) => { if (this.pages[key]) this.changed(key); }),
      g.on?.('destroyed', () => this.close()),
    ];
  }
  set(patch) {
    const before = this.state;
    Object.assign(this, patch);
    this.emit('change', this);
    if (before !== this.state) for (const k of Object.keys(this.pages)) this.g.emit?.('badge', k);
  }
  setPage(P, patch) {
    const before = P.mode;
    Object.assign(P, patch);
    this.emit('change', this);
    if (before !== P.mode) this.g.emit?.('badge', P.kind);
  }
  get open() { return this.state === 'open' && !!this.edits; }
  /** Whether a page's changes go to the unit now. */
  live(kind) { const P = this.pages[kind]; return !!P && this.open && (P.mode === 'on' || P.mode === 'differs'); }
  data(kind) { return this.g.objectData?.[kind]; }

  // ---- the session
  /** A page is shown or changed: live from now on, unless the user switched it off. */
  start(kind) {
    const P = this.pages[kind];
    if (!P || this.stopped) return Promise.resolve();
    P.wanted = true;
    return this.openSession().then(() => { if (this.open && P.mode === 'idle') return this.sync(); return undefined; });
  }
  openSession() {
    if (this.stopped || this.open) return Promise.resolve();
    if (this.opening) return this.opening;
    this.tried = Date.now();
    this.opening = (async () => {
      if (!(await this.link.probe())) { this.set({ state: 'none', why: '' }); return; }
      this.set({ state: 'connecting', why: 'Opening live editing on the modwave...' });
      try {
        await this.link.ensure();
        const u = this.link.unit;
        const session = await this.link.korg.open(u.address, { adapter: u.adapterAddress || undefined, live: true });
        if (this.stopped || this.g.destroyed) { session.close().catch?.(() => {}); return; }
        this.session = session;
        this.edits = liveEdits(session);
        this.watch = session.events((ev) => this.onEvent(ev), { onState: (s, why) => this.onState(session, s, why) });
        const unit = (await this.edits.backup()).buffer;
        for (const P of Object.values(this.pages)) this.setPage(P, { mode: 'idle', synced: null });
        Object.assign(this, { unit, unitStale: false, unitFresh: true });
        this.set({ state: 'open', why: '' });
      } catch (e) { this.fail(e); }
    })().finally(() => { this.opening = null; });
    return this.opening;
  }
  fail(e) {
    this.missed();
    this.dropSession();
    if (e?.code === 'no-bridge') return this.set({ state: 'none', why: '' });
    if (e?.code === 'refused' && e.reason === 'not-live') return this.set({ state: 'ended', why: 'Another page edits the modwave live now.' });
    return this.set({ state: 'unavailable', why: e?.message || String(e) });
  }
  /** What the pages show and the modwave did not get: their state lines say "not sent". */
  missed(P = null, always = false) {
    for (const x of P ? [P] : Object.values(this.pages)) {
      if (x.pushing) x.changed = true;
      const E = this.g.edits?.[x.kind];
      if (E && (always || x.changed)) noteLost(E);
    }
  }
  dropSession() {
    clearTimeout(this.timer); this.timer = null;
    clearTimeout(this.rereadTimer); this.rereadTimer = null;
    this.watch?.stop(); this.watch = null;
    const s = this.session;
    this.session = null; this.edits = null;
    for (const P of Object.values(this.pages)) { if (P.mode !== 'idle') this.setPage(P, { mode: 'idle' }); P.synced = null; }
    s?.close()?.catch?.(() => {});
  }
  /** Live editing off (the badge), or on again (for the pages shown before). */
  toggle() {
    if (this.open || this.state === 'connecting') { this.stopped = true; this.missed(); this.dropSession(); this.set({ state: 'off', why: '' }); return; }
    this.stopped = false;
    for (const P of Object.values(this.pages)) if (P.wanted) this.start(P.kind);
  }
  close() { this.stopped = true; LIVES.delete(this); this.dropSession(); for (const off of this.offs) off?.(); this.offs = []; }

  // ---- the pages' changes
  /** A parameter changed on a page (its sendParam), or several at once (a MIDI channels page value standing for
   *  two): named for the next round. */
  param(kind, p, d) {
    const P = this.pages[kind];
    const ps = [p].flat();
    if (!P || !ps.length || this.stopped || this.adopting || d !== this.data(kind)) return;
    for (const q of ps) { P.touched.delete(q.key); P.touched.set(q.key, q); }
    this.changed(kind);
  }
  /**
   * A page's sound changed (a value, the name, a routing, a sound opened into it). A change made while live editing
   * cannot start (taken over, switched off) stays in the page: once live again, the page's next change sends it.
   */
  changed(kind) {
    const P = this.pages[kind];
    if (!P || this.stopped || this.adopting) return;
    P.single = P.held = false;
    if (this.live(kind)) { P.changed = true; this.sync(); return; }
    const starts = this.open || this.state === 'connecting' || this.state === 'idle' || (this.state === 'unavailable' && Date.now() - this.tried >= RETRY_MS);
    if (!starts) return;
    P.changed = true;
    this.start(kind);
  }
  /**
   * A step of undo, redo or compare on a page, from one sound to another (the page holds `to` already): 'params' when
   * single values carry it (they go in this round or the next), else false: nothing is sent and the page differs.
   */
  step(kind, from, to) {
    const P = this.pages[kind];
    if (!this.live(kind) || P.mode !== 'on' || this.stopped) return false;
    const base = this.busy || !P.synced ? from : P.synced;
    const differ = (p) => { try { return !p.meta?.alias && !p.readOnly && p.get(from) !== p.get(to) && !(p.dynamic && p.dynamic(to).hidden); } catch { return false; } };
    for (const p of [...P.obj.params, ...(P.obj.stepParams?.(to) || [])]) if (differ(p)) { P.touched.delete(p.key); P.touched.set(p.key, p); }
    P.single = true;
    if (sameLeaves(leavesOf(to), leavesOf(base))) { if (!this.busy) return 'params'; } else if (planPage(P.obj, to, base, P.touched).whole) { this.hold(P); return false; }
    P.changed = true;
    P.held = false;
    this.sync();
    return 'params';
  }
  /** A step stays in the page: the modwave keeps its sound until the page's next change. */
  hold(P) { P.held = true; P.changed = P.pushing = false; this.missed(P, true); this.setPage(P, { mode: 'differs', follow: false }); }
  /** One round now (or after the one running). */
  sync() {
    if (this.busy) { this.again = true; return this.running; }
    this.busy = true;
    this.running = this.round().then(() => { this.busy = false; }, (e) => {
      this.busy = false;
      for (const P of Object.values(this.pages)) if (P.pushing) { P.changed = true; P.pushing = false; }
      return this.lost(e);
    });
    return this.running;
  }
  /** Until no round runs. */
  async idle() { while (this.busy) await this.running; }

  async round() {
    for (let n = 0; n < 50 && this.edits; n++) {
      this.again = false;
      const pages = Object.values(this.pages);
      const stamps = new Map(pages.map((P) => [P, stampOf(this.data(P.kind))]));
      // pages that start live now
      for (const P of pages) if (P.wanted && P.mode === 'idle') await this.enter(P);
      // the pages' changes
      let pushed = false;
      const results = [];
      for (const P of pages) {
        if (!this.live(P.kind)) continue;
        const r = await this.push(P);
        if (r) { pushed = true; results.push(...r.results); }
      }
      this.report(results);
      // the unit's side
      const dirty = this.unitDirty, recalled = this.recalled;
      this.unitDirty = false; this.recalled = false;
      if (!pushed && !dirty && !this.unitStale) {
        if (!this.again) return;
        continue;
      }
      if (dirty || this.unitStale) await this.readUnit();
      let recall = null;
      if (recalled && this.pages.perf?.follow && this.live('perf')) recall = await S.editBuffer(this.g).catch(() => null);
      for (const P of pages) {
        if (!this.live(P.kind) || !P.follow || !P.synced) continue;
        const d = this.data(P.kind);
        if (stampOf(d) !== stamps.get(P)) continue;          // the page changed meanwhile: its next round
        if (P.kind === 'perf' && recall) this.adopt(P, recall.data);
        else if (!sameLeaves(leavesOf(d), leavesOf(P.synced))) this.adopt(P);
        else P.touched.clear();
        const E = this.g.edits?.[P.kind];
        if (E) {                                             // the modwave holds what the page shows
          const said = isUnsent(E, this.data(P.kind));
          noteSent(E, this.data(P.kind));
          if (said) this.g.emit?.('badge', P.kind);          // the page's state line said "not sent"
        }
      }
      const meanwhile = pages.some((P) => stampOf(this.data(P.kind)) !== stamps.get(P));
      if (!this.again && !this.unitDirty && !meanwhile && !pages.some((P) => P.wanted && P.mode === 'idle')) return;
    }
  }
  /** A page starts live: the unit's sound when it holds none of its own; else alike (on) or not (differs). */
  async enter(P) {
    const unit = this.unitFresh ? this.unit : await this.readUnit();
    const d = this.data(P.kind);
    if (!this.g.loadedKeys?.has(P.kind) || M.kindOf(d) !== P.kind) {
      let data = null;
      if (P.kind === 'perf') data = (await S.editBuffer(this.g).catch(() => null))?.data ?? null;
      data ||= viewOf(P.kind, unit);
      if (!data) { this.setPage(P, { mode: 'differs', follow: false, synced: null }); return; }
      this.setPage(P, { mode: 'on', follow: true, synced: viewOf(P.kind, unit, data), changed: false });
      P.touched.clear();
      this.put(P.kind, data, { fromUnit: true });
      return;
    }
    const synced = viewOf(P.kind, unit, d);
    const same = !!synced && sameLeaves(leavesOf(d), leavesOf(synced));
    if (same) P.touched.clear();
    this.setPage(P, { mode: same ? 'on' : 'differs', follow: same, synced });
  }
  /** The unit's buffer now; every live page's view of it. */
  async readUnit() {
    const unit = (await this.edits.read()).buffer;
    this.took(unit);
    return unit;
  }
  took(unit) {
    Object.assign(this, { unit, unitStale: false, unitFresh: false });
    for (const P of Object.values(this.pages)) if (P.mode !== 'idle') P.synced = viewOf(P.kind, unit, this.data(P.kind));
  }
  /** One page's changes to the unit: null (nothing to send), else {results, answer}. */
  async push(P) {
    if (P.held) return null;                                 // a step single values do not carry: its next change
    const changed = P.changed, single = P.single;
    P.changed = false;
    const d = this.data(P.kind);
    if (M.kindOf(d) !== P.kind) return null;
    // nothing changed on this page: what differs is the unit's (the other page's sets: both show layer A), which the
    // round takes into this page afterwards; pushing it back would undo them (found on the unit 2026-12-21)
    if (!changed && !P.touched.size && P.mode === 'on') return null;
    if (this.unitStale || !P.synced) await this.readUnit();
    const Pl = leavesOf(d);
    if (P.synced && sameLeaves(Pl, leavesOf(P.synced))) {
      P.touched.clear();
      if (P.mode === 'differs') this.setPage(P, { mode: 'on', follow: true });
      return null;
    }
    if (P.mode === 'differs' && !changed) return null;       // another sound: sent on its next change
    P.pushing = true;
    const plan = planPage(P.obj, d, P.synced, P.touched, Pl);
    if (single && plan.whole) { this.hold(P); return null; }
    let results = [], answer = null;
    if (!plan.whole) {
      results = await this.edits.set(plan.sets);
      this.unitStale = true;
      this.unitFresh = false;
      const bad = results.filter((r) => r.refused || r.problem || (r.result && r.result !== 'RESULT_OK'));
      if (bad.length) { plan.whole = true; plan.why = bad.slice(0, 5).map((r) => `${r.path}: ${r.reason || r.problem || r.result}`); }
      if (results.some((r) => r.rebuilt)) this.rereadSoon();
    }
    if (single && plan.whole) {                              // refused: not the whole sound instead
      await this.readUnit();
      if (P.changed) P.pushing = false; else this.hold(P);
      return { results: [], answer: null };
    }
    if (plan.whole) {
      answer = await this.whole(P.kind, d);
      this.took(answer.buffer);
      P.touched.clear();
    }
    if (P.mode === 'differs' && !P.held) this.setPage(P, { mode: 'on', follow: true });
    const kept = results.filter((r) => r.taken === false && !r.superseded).map((r) => ({ path: r.path, text: r.text, ...(r.problem ? { problem: r.problem } : {}) }));
    P.last = { at: Date.now(), sets: plan.whole ? 0 : plan.sets.length, whole: plan.whole, why: plan.why.slice(0, 5), kept,
      rebuilt: results.filter((r) => r.rebuilt).map((r) => r.rebuilt), ...(answer ? { equal: answer.equal, tries: answer.tries } : {}) };
    P.pushing = false;
    return { results, answer };
  }
  /** A page's whole sound into the edit buffer (a program as layer A of the buffer as the unit holds it): the answer. */
  async whole(kind, d) {
    const msg = Uint8Array.from(M.unpack(d).msg);
    let buffer = msg;
    if (kind === 'prog') {
      buffer = withLayerA(await this.readUnit(), msg);
      if (!buffer) throw new Error('The modwave\'s performance has no layer A.');
    }
    return this.wholeEdit(buffer);
  }
  /**
   * A whole Performance into the edit buffer; the Vector EG master's steps set again when the load did not bring them
   * (korg-modwave-link.js stepFixes: the unit keeps End Step at the Start Step it held). The answer, with the buffer
   * as it is after.
   */
  async wholeEdit(buffer) {
    const r = await this.edits.edit(buffer);
    const fix = stepFixes(buffer, r.buffer);
    if (!fix.length) return r;
    await this.edits.set(fix);
    const after = (await this.edits.read()).buffer;
    return { ...r, buffer: after, equal: after.length === buffer.length && after.every((v, i) => v === buffer[i]), fixed: fix.length };
  }
  /** A type the unit rebuilt (its values its own): the buffer is read again a little later. */
  rereadSoon() {
    clearTimeout(this.rereadTimer);
    this.rereadTimer = setTimeout(() => { this.rereadTimer = null; if (this.edits) { this.unitDirty = true; this.sync(); } }, REBUILD_MS);
  }
  /** What the modwave holds into a page (data: a sound read with its name and category; else the page's own info). */
  adopt(P, data = null) {
    const how = data ? { fromUnit: true } : { edit: true, key: 'unit', sent: true };   // (a step of the page, not a load)
    if (!data) {
      const d = this.data(P.kind);
      const u = M.unpack(P.synced);
      data = M.pack(P.kind, Uint8Array.from(u.msg), Uint8Array.from(M.unpack(d).info), d.length);
      const name = rootName(data);
      if (P.obj.nameField?.set && name.replace(/\s+$/, '') && name !== String(M.model(d).root.name ?? '')) data = P.obj.nameField.set(data, name) || data;
    }
    P.touched.clear();
    this.put(P.kind, data, how);
    P.synced = viewOf(P.kind, this.unit, this.data(P.kind));
  }
  /** A sound into a page without sending it back. */
  put(kind, data, how = null) {
    this.adopting = true;
    try { this.g.setObjectData(kind, data, how); } finally { this.adopting = false; }
  }
  /** Values the modwave did not take as sent: told now and then (the page shows what it holds). */
  report(results) {
    const kept = results.filter((r) => r.taken === false && !r.superseded && r.result === 'RESULT_OK');
    if (!kept.length || Date.now() - this.reported < REPORT_MS) return;
    this.reported = Date.now();
    const r = kept[0];
    toast(`The modwave keeps ${r.text || 'its value'} for ${leafName(r.path)}${kept.length > 1 ? ` (and ${kept.length - 1} more)` : ''}.`, 'info', 4000);
  }

  // ---- the modwave's side
  onEvent(ev) {
    if (ev.bridge === 'live-ended') { this.missed(); this.dropSession(); this.set({ state: 'ended', why: ev.why || 'Another page edits the modwave live now.' }); return; }
    if (ev.echo || ev.own || !this.open) return;
    const path = ev.path || '';
    if (path === SELECT || ev.object_recall_completed) this.recalled = true;
    else if (!(path === ROOT || path.startsWith(`${ROOT}|`))) return;
    this.unitDirty = true;
    this.unitFresh = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; if (this.edits) this.sync(); }, FOLLOW_MS);
  }
  onState(session, s, why) {
    if (session !== this.session) return;
    if (s === 'lost') { this.missed(); this.set({ state: 'unavailable', why: `The USB link is lost${why ? ` (${why})` : ''}.` }); }
    else if (s === 'open' && this.state === 'unavailable') this.restart();
    else if (s === 'closed' && this.open) { this.missed(); this.dropSession(); this.set({ state: 'unavailable', why: 'The live session ended.' }); }
  }
  /** A live session that stopped (the link was lost meanwhile): a new one, which reads the edit buffer again. */
  restart() {
    this.dropSession();
    this.set({ state: 'connecting', why: 'Opening live editing on the modwave again...' });
    return this.openSession().then(() => (this.open ? this.sync() : undefined));
  }
  lost(e) {
    if (e instanceof LinkError && e.code === 'refused' && e.reason === 'stopped') return this.restart();
    if (e instanceof LinkError && e.code === 'link-lost' && !this.retried) { this.retried = true; return this.restart().finally(() => { this.retried = false; }); }
    return this.fail(e);
  }

  // ---- whole sounds on request
  /**
   * The Generator's Play: a performance into the edit buffer, or a program as its layer A, through the live session;
   * the pages keep their sounds and stop following until their next change. Returns the answer, or null when not live.
   */
  async play(data) {
    const u = M.unpack(data);
    if (!u || !this.open) return null;
    for (const P of Object.values(this.pages)) if (this.live(P.kind)) this.setPage(P, { mode: 'differs', follow: false });
    let buffer = Uint8Array.from(u.msg);
    if (u.kind === 'prog') {
      buffer = withLayerA((await this.edits.read()).buffer, buffer);
      if (!buffer) throw new Error('The modwave\'s performance has no layer A.');
    }
    const r = await this.wholeEdit(buffer);
    this.took(r.buffer);
    return r;
  }
  /** Send to edit buffer while live: the page's whole sound (a program as layer A), then the pages follow. */
  async sendWhole(kind) {
    const P = this.pages[kind];
    if (!P || !this.live(kind)) return null;
    await this.idle();
    const d = this.data(kind);
    if (M.kindOf(d) !== kind) return null;
    const r = await this.whole(kind, d);
    this.took(r.buffer);
    P.touched.clear();
    this.setPage(P, { mode: 'on', follow: true });
    this.unitDirty = true;
    this.sync();
    return r;
  }

  /** The badge by a page's title: {text, kind, title}, or null (no bridge yet). Showing it starts the page live. */
  badge(kind) {
    const P = this.pages[kind];
    if (!P) return null;
    if (!this.stopped && !P.wanted && ['idle', 'open'].includes(this.state)) this.start(kind);
    const w = WORDS[kind];
    const click = ' Click to switch live editing off.';
    if (this.state === 'open') {
      if (P.mode === 'on') return { text: 'Live', kind: 'live', title: `Each change goes to ${w.where} at once, and the page follows the modwave's own changes (USB link). Store or Write over keeps it.${click}` };
      if (P.mode === 'differs') return { text: 'Live: not sent yet', kind: 'warn', title: `This ${w.sound} is not the one in ${w.where}: the next change sends it.${kind === 'perf' ? ' Get edit buffer loads the modwave\'s instead.' : ''}${click}` };
      return { text: 'Live...', kind: '', title: 'Reading the modwave\'s edit buffer...' };
    }
    switch (this.state) {
      case 'connecting': return { text: 'Live...', kind: '', title: this.why };
      case 'off': return { text: 'Live off', kind: '', title: 'Changes stay in the page. Click to edit the modwave live over the USB link.' };
      case 'unavailable': return { text: 'Not live', kind: 'warn', title: `${this.why} Click to try again.` };
      case 'ended': return { text: 'Not live', kind: 'warn', title: `${this.why} Click to take live editing back.` };
      default: return null;
    }
  }
}

// ------------------------------------------------------------------ the editor's live editing
const BY_DATA = new WeakMap();    // the editor's objectData -> the editor (a parameter's send gets its ctx only)
/** The live editing of an editor (made once; objs: {perf, prog}; link: its ModwaveLink). */
export function liveOf(g, objs, link) {
  if (!g.modwaveLive) { g.modwaveLive = new ModwaveLive(g, objs, link); if (g.objectData) BY_DATA.set(g.objectData, g); }
  return g.modwaveLive;
}
/** The editor of a parameter's ctx (ctx.data is the editor's objectData), or null. */
export const editorOf = (ctx) => (ctx?.data ? BY_DATA.get(ctx.data) ?? null : null);

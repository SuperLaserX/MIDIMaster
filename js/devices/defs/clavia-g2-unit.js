// Nord Modular G2: the open unit. One object for all pages: its slots, which one is shown, undo, the performance, and the talk
// with the unit. Over the USB link every change goes out at once; over MIDI the unit gives and takes whole patches only.
import * as F from './clavia-g2-format.js';
import * as X from './clavia-g2-protocol.js';
import * as S from './clavia-g2-sysex.js';
import * as D from './clavia-g2-data.js';
import { plan, messages } from './clavia-g2-live.js';
import { sweep } from './clavia-g2-kit.js';
import { linkOf } from './clavia-g2-link.js';
import { History } from '../../core/ui/patchbay/graph.js';
import { Emitter } from '../../core/emitter.js';

export const TYPE = { patch: 0, perf: 1 }, BANKS = { patch: 32, perf: 8 }, PLACES = 128;
export const placeName = (b, i) => `${b + 1}:${String(i + 1).padStart(3, '0')}`;
export const clone = (p) => structuredClone(p);
const LATER = 400; // ms: how long the news of a change rests before it is read
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const FAILED = { 1: 'This place is empty.', 3: 'The G2 has no such place.', 4: 'Memory Protect is on. Switch it off on the Settings page.' };

/** One slot: want (the patch on the page), unit (what the unit holds, null when that is not known), version (of the unit's patch). */
export class Slot {
  constructor(n, u) { Object.assign(this, { n, u, want: F.emptyPatch(), unit: null, version: null, known: false, history: new History(), running: null }); }
  get name() { return this.want.name; }
  async read() {
    const { u, n } = this, L = u.L; if (!L.open) return this.readMidi();
    const version = (await L.ask(X.ask.version(n))).slice(3), got = await L.ask(X.ask.patch(n)), name = X.nameAt(await L.ask(X.ask.patchName(n), (m) => m[3] === 0x27), 4)[0], text = await L.ask(X.ask.text(n), (m) => m[3] === 0x6f);
    const p = F.patchOf(F.split(got, 3), name); p.text = String.fromCharCode(...text.slice(6)); this.version = version[2]; return this.took(p, true);
  }
  async readMidi() { const [x] = await this.u.midi(S.request.slot(this.n)); if (!x?.patch) throw new Error('The G2 sent no patch.'); return this.took(x.patch, true); }
  took(p, onUnit) { if (!this.known || !onUnit) this.history.clear(); else if (!same(F.sectionsOf(p), F.sectionsOf(this.want))) this.history.mark(this.want); this.want = p; this.unit = onUnit ? clone(p) : null; this.known = true; this.u.show(this.n, 'read'); return p; }
  /** The unit gets what the page holds; changes made meanwhile follow. */
  sync() { return (this.running ??= this.run()); }
  /** (running ends in the same moment as the last look at the page's patch: a change right after it starts a new run) */
  async run() { await null; const end = () => { this.running = null; }; try { return await this.even(end); } catch (e) { end(); throw e; } finally { this.u.emit('state'); } }
  async even(end) {
    const L = this.u.L; for (let failed = 0; L.open;) {
      const goal = clone(this.want); if (this.unit && same(F.sectionsOf(goal), F.sectionsOf(this.unit)) && goal.name === this.unit.name) { end(); return true; }
      try {
        const steps = this.unit && this.version != null && plan(this.unit, goal);
        if (steps) for (const m of messages(steps, this.n, this.version)) { if ((m[1] & 0x30) === 0x30) await L.tell(m); else await L.ask(m, X.isDone); } else await this.upload(goal);
        this.unit = goal;
      } catch (err) { if (err.code === 'lost' || failed++) { this.unit = null; throw err; } this.unit = null; } // refused: once more, as a whole
    }
    end(); return false;
  }
  async upload(p) { const a = await this.u.L.ask(X.edit.upload(this.n, p.name, F.bytesOf(p)), (m) => m[3] === 0x36, 6000); this.version = a[5]; }
}

const units = new WeakMap(); // g.objectData -> Unit: the definition's callbacks get the data, the pages get g
export const unitFor = (ctx) => units.get(ctx?.data) || null;

export class Unit extends Emitter {
  /** The unit of an open device; made on first use. */
  static of(g) { let u = units.get(g.objectData); if (!u) { u = new Unit(g); units.set(g.objectData, u); } return u; }
  constructor(g) {
    super(); Object.assign(this, { g, at: 0, voices: [], perf: F.emptyPerf('New performance'), perfUnit: null, perfKnown: false, L: linkOf(g) }); this.slots = F.SLOTS.map((_, i) => new Slot(i, this));
    this.offs = [this.L.on('news', (m) => this.hear(m)), this.L.on('change', () => { if (this.L.open) this.first().catch((e) => this.report(e, 'Reading the G2')).finally(() => this.lists()); else if (this.L.state !== 'opening') { this.lists(); for (const s of this.slots) { s.unit = null; s.version = null; } this.perfUnit = null; } this.emit('state'); }),
      g.on?.('object', (key) => { if (this.own) return; if (key === 'patch') this.fromEditor(); else if (key === 'perf') this.perfFromEditor(); }), g.on?.('destroyed', () => { for (const t of ['stamp', 'later', 'perfLater']) clearTimeout(this[t]); })];
    g.offs?.push(...this.offs); if (this.L.open) this.first().catch((e) => this.report(e, 'Reading the G2')); else queueMicrotask(() => { this.L.auto(); }); // whatever page is opened first
  }
  /** The lists of the memory show what the link allows now, and read their names once it is there. */
  lists() { this.g.emit?.('names-job', this.g.namesJob || null); }
  report(err, what) { if (err?.cancelled) return; this.g.error(err, what); }
  get slot() { return this.slots[this.at]; }
  get patch() { return this.slot.want; }
  get live() { return this.L.open; }
  /** 'usb', 'midi' or '' */
  get way() { return this.L.open ? 'usb' : this.g.connected ? 'midi' : ''; }
  /** What the pages show first; a patch changed before the link came stays on the page. */
  async first() {
    this.set('settings', await this.settings()); await this.readPerf(); this.voicesNow(await this.L.ask(X.ask.voices()));
    const s = this.slot; if (s.known && s.history.past.length) { s.unit = null; this.emit('state'); return; } if (s.known) { s.known = false; } await s.read();
  }
  voicesNow(m) { const at = m.indexOf(0x05, 3); if (at > 0) { this.voices = m.slice(at + 1, at + 5); this.emit('state'); } }
  set(key, data, how) { this.own = true; try { this.g.setObjectData(key, data, how); } finally { this.own = false; } }

  // ---------------------------------------------------------------- MIDI: whole patches
  /** A request and the patches or performances in the answer. */
  async midi(bytes, ms = 4000) {
    const seen = [], raw = (m) => Array.from(m.raw ?? m); await this.g.client.request(Uint8Array.from(bytes), { match: () => false, collect: (m, b) => { const x = Array.from(b ?? raw(m)); if (!S.isDump(x)) return false; seen.push(x); return true; }, complete: () => S.isLast(seen.at(-1)), quiet: 1500, timeout: ms });
    return S.undump(seen);
  }
  sendMidi(list) { return Promise.all(list.map((m) => this.g.client.send(m))); }

  // ---------------------------------------------------------------- what the unit says
  hear(raw) {
    for (const n of X.news(raw)) {
      const s = this.slots[n.slot]; if (n.what === 'voices') { this.voices = n.list; this.emit('state'); continue; }
      if (n.what === 'value' && s?.known && s.unit && n.version === s.version) { this.heardValue(s, n); continue; }
      if (n.what === 'variation' && s?.known && s.unit) { if (s.want.head.variation !== n.variation) { F.focus(s.unit, n.variation); F.focus(s.want, n.variation); this.show(s.n, 'heard'); } continue; }
      if (n.what === 'patch' || n.what === 'changed') { if (s) { (this.stale ??= new Map()).set(n.slot, n.what === 'changed' ? null : n.version); this.rest(); } continue; }
      if (n.what === 'clock') { if (n.key && this.perfUnit) { this.perf[n.key] = this.perfUnit[n.key] = n.value; this.showPerf(); } continue; }
      if (n.what === 'focus') { this.perf.focus = n.slot; if (this.perfUnit) this.perfUnit.focus = n.slot; this.showPerf(); continue; }
      if (n.what === 'perf') this.restPerf();
    }
    if (raw[3] === 0x03 && raw.length > 30) this.set('settings', D.settingsIn(raw));
  }
  heardValue(s, { area, module, param, value, variation }) {
    for (const p of [s.unit, s.want]) {
      if (area === F.SET) { const g = p.settings[module - 1]?.[variation]; if (g && param < g.length) g[param] = value; continue; }
      const m = p.areas[area]?.modules.find((x) => x.index === module), v = m?.vars[variation]; if (!v || param >= v.length) continue; v[param] = value; if (variation === p.head.variation) m.values[param] = value;
    }
    if (s.n === this.at) this.keepSoon(); this.emit('values', s.n, { area, module, param, value });
  }
  rest() { clearTimeout(this.later); this.later = setTimeout(async () => { const list = this.stale; this.stale = null; for (const [i, v] of list || []) { const s = this.slots[i]; if (!this.L.open || (v != null && v === s.version && s.unit)) continue; s.unit = null; if (i === this.at || s.known) await s.read().catch((e) => this.report(e, 'Reading the patch')); } }, LATER); this.later?.unref?.(); }
  restPerf() { clearTimeout(this.perfLater); this.perfLater = setTimeout(() => { if (this.L.open) this.readPerf().catch((e) => this.report(e, 'Reading the performance')); }, LATER); this.perfLater?.unref?.(); }

  // ---------------------------------------------------------------- the patch of the shown slot
  /** Tells the pages, and keeps the plain copy the library and the settings page use. */
  show(i, why) { if (i === this.at) this.set('patch', D.packPatch(this.patch), why === 'read' ? { fromUnit: true } : undefined); this.stalePerf(); this.emit('patch', i, why); }
  keepSoon() { clearTimeout(this.stamp); this.stamp = setTimeout(() => { this.set('patch', D.packPatch(this.patch)); this.stalePerf(); }, 250); this.stamp?.unref?.(); }
  /** The settings page, the library or a file changed the plain copy. */
  fromEditor(d = this.g.objectData.patch) {
    if (!d?.length || D.packPatch(this.patch).join() === Array.from(d).join()) return; const p = D.unpackPatch(d); if (same(F.sectionsOf(p), F.sectionsOf(this.patch)) && p.name === this.patch.name) return;
    this.slot.history.mark(this.patch, 'settings'); this.slot.want = p; this.slot.known = true; this.emit('patch', this.at, 'replaced'); this.push();
  }
  push() { if (this.L.open && !this.g.job) this.slot.sync().catch((e) => this.report(e, 'The patch in the slot')); }
  change(key, fn) { const s = this.slot; s.history.mark(s.want, key); try { fn(s.want); } catch (e) { s.want = s.history.undo(s.want) || s.want; this.show(this.at, 'undo'); throw e; } sweep(s.want); s.known = true; this.show(this.at, 'changed'); this.push(); }
  /** A knob is being turned: no redrawing of everything. */
  value(key, area, index, param, value) {
    this.slot.history.mark(this.patch, key); const p = this.patch, v = p.head.variation;
    if (area === F.SET) p.settings[index - 1][v][param] = value; else { const m = p.areas[area].modules.find((x) => x.index === index); if (!m) return; m.values[param] = value; }
    this.slot.known = true; this.keepSoon(); this.emit('values', this.at, { area, module: index, param, value }); this.push();
  }
  step(back) { const h = this.slot.history, p = back ? h.undo(this.patch) : h.redo(this.patch); if (!p) return; this.slot.want = p; this.show(this.at, 'undo'); this.push(); }
  variation(v) { this.slot.history.mark(this.patch, 'variation'); F.focus(this.patch, v); this.show(this.at, 'changed'); this.push(); }
  copyVariation(list, from = this.patch.head.variation) {
    this.change(null, (p) => { F.settle(p); for (const to of list) { for (const a of p.areas) for (const m of a.modules) m.vars[to] = [...m.vars[from]]; for (const g of p.settings) g[to] = [...g[from]]; p.morphs[to] = clone(p.morphs[from] || []); } });
  }
  async choose(i) { if (i === this.at || !this.slots[i]) return; clearTimeout(this.stamp); this.at = i; if (this.L.open) { this.perf.focus = i; if (this.perfUnit) this.perfUnit.focus = i; await this.L.ask(X.edit.focus(i), X.isDone); } this.show(i, 'slot'); if (this.L.open && !this.slots[i].unit && !this.slots[i].known) await this.slots[i].read(); }
  async read(i = this.at) { return this.slots[i].read(); }
  /** A whole patch into a slot, as a new start; waits until the unit has it. Without the USB link it goes as SysEx. */
  async load(p, i = this.at) {
    const s = this.slots[i]; sweep(p); if (s.known) s.history.mark(s.want); s.want = p; s.known = true; this.show(i, 'loaded'); if (this.L.open) { s.unit = null; await s.sync(); if (!s.unit) throw new Error('The G2 did not take the patch.'); }
  }
  /** Sends the patch of the shown slot as a whole, over whichever connection there is. */
  async send(i = this.at) { const s = this.slots[i]; if (this.L.open) { s.unit = null; await s.sync(); return true; } if (!this.g.connected) throw new Error('Connect the G2 first: USB link page, or MIDI ports on the Connect page.'); await this.sendMidi(S.patchDump(s.want, i)); return true; }

  // ---------------------------------------------------------------- the memory (USB link)
  need() { if (!this.L.open) throw new Error('This needs the USB link: see the USB link page.'); return this.L; }
  async bankJob(m, good, ms = 8000) { const r = X.resultIn(await this.need().ask(m, () => true, ms)); if (r?.code !== good) throw Object.assign(new Error(FAILED[r?.code] || 'The G2 refused this.'), { code: r?.code }); return r; }
  async store(bank, place) { await this.slot.sync(); await this.bankJob(X.edit.store(this.at, bank, place), 2); this.g.setSlotName?.('patch', bank, place, this.patch.name); }
  /** A stored patch into the shown slot. */
  async recall(bank, place, i = this.at) { await this.bankJob(X.edit.load(i, bank, place), 0); this.slots[i].unit = null; return this.slots[i].read(); }
  /** What a place holds: { patch } or { perf, patches }, null when it is empty. Over MIDI an empty place gives no answer. */
  async stored(type, bank, place) {
    if (this.L.open) { const it = X.itemIn(await this.L.ask(X.ask.item(TYPE[type], bank, place), () => true, 8000)); return it ? S.fromBody(it.body, it.name) : null; }
    return (await this.midi(type === 'perf' ? S.request.storedPerf(bank, place) : S.request.stored(bank, place)))[0] ?? null;
  }
  /** Straight into the memory; the slots stay as they are. */
  async keep(type, x, bank, place) {
    const body = type === 'perf' ? S.perfBody(x.perf, x.patches) : S.patchBody(x.patch), name = (x.perf || x.patch).name;
    await this.putItem(TYPE[type], bank, place, name, body); this.g.setSlotName?.(type, bank, place, name);
  }
  async putItem(type, bank, place, name, body) { if (!X.itemKept(await this.need().ask(X.edit.item(type, bank, place, name, body), () => true, 8000))) throw new Error((await this.settings())[D.AT.protect] & 128 ? FAILED[4] : `The G2 did not store ${placeName(bank, place)}.`); }
  async clear(type, bank, place) { await this.bankJob(X.edit.clear(TYPE[type], bank, place), 5); this.g.setSlotName?.(type, bank, place, '(empty)'); }
  /** The names of a bank: Map(place -> [name, category]). */
  async names(type, bank, onName, stop = () => false) {
    const got = new Map(); let place = 0;
    while (place < PLACES && !stop()) { const { list, more } = X.namesIn(await this.need().ask(X.ask.names(TYPE[type], bank, place))); const mine = list.filter(([b]) => b === bank); for (const [, i, n, c] of mine) got.set(i, [n || '(no name)', c]); if (!more || mine.length < list.length || !mine.length) break; place = mine.at(-1)[1] + 1; }
    if (onName) for (let i = 0; i < PLACES; i++) onName(i, got.get(i)?.[0] ?? '(empty)'); return got;
  }

  // ---------------------------------------------------------------- the performance
  async readPerf() {
    if (!this.L.open) { const [x] = await this.midi(S.request.perf(), 6000); if (!x?.perf) throw new Error('The G2 sent no performance.'); this.takePerf(x); return this.perf; }
    const a = X.perfIn(await this.L.ask(X.ask.perf())), q = F.perfFrom(F.split(a.rest).find(([t]) => t === 0x11)[1]); q.name = a.name;
    const g = F.split(await this.L.ask(X.ask.globals()), 3).find(([t]) => t === 0x5f); if (g) q.knobs = F.globalFrom(g[1]);
    this.perf = q; this.perfUnit = clone(q); this.perfKnown = true; this.showPerf(true); return q;
  }
  takePerf(x) { this.perf = x.perf; this.perfKnown = true; x.patches.forEach((p, i) => { const s = this.slots[i]; if (s.known) s.history.mark(s.want); s.want = p; s.unit = null; s.known = true; this.emit('patch', i, 'read'); }); this.set('patch', D.packPatch(this.patch)); this.showPerf(true); }
  packed() { return D.packPerf(this.perf, this.slots.map((s) => s.want)); }
  showPerf(read) { this.set('perf', this.packed(), read ? { fromUnit: true } : undefined); this.emit('perf'); }
  stalePerf() { clearTimeout(this.perfStamp); this.perfStamp = setTimeout(() => { if (this.perfKnown) this.set('perf', this.packed()); }, 300); this.perfStamp?.unref?.(); }
  /** All four patches, for a page or a file that needs the whole performance. */
  async wholePerf() { if (this.way) { if (!this.L.open) { await this.readPerf(); return this.packed(); } await this.readPerf(); for (const s of this.slots) if (!s.known) await s.read(); } this.showPerf(true); return this.packed(); }
  changePerf(fn) { fn(this.perf); this.perfKnown = true; this.showPerf(); this.pushPerf(); }
  /** The generic page or the library changed the plain copy: the head goes out at once; other patches go as a whole. */
  perfFromEditor(d = this.g.objectData.perf) {
    if (!d?.length || this.packed().join() === Array.from(d).join()) return; const x = D.unpackPerf(d), old = this.slots.map((s) => D.packPatch(s.want).join()), changed = x.patches.map((p, i) => D.packPatch(p).join() !== old[i]);
    this.perf = x.perf; this.perfKnown = true; changed.forEach((c, i) => { if (!c) return; const s = this.slots[i]; if (s.known) s.history.mark(s.want); s.want = x.patches[i]; s.known = true; s.unit = null; if (i === this.at) this.set('patch', D.packPatch(s.want)); this.emit('patch', i, 'loaded'); }); this.emit('perf');
    if (changed.some(Boolean)) { if (this.L.open) this.sendPerf().catch((e) => this.report(e, 'Sending the performance')); } else this.pushPerf();
  }
  pushPerf() { if (this.L.open && !this.g.job) this.perfRun ??= this.syncPerf().catch((e) => { this.perfUnit = null; this.report(e, 'The performance'); this.perfRun = null; }); }
  async syncPerf() {
    await null;
    for (;;) {
      const a = this.perfUnit, b = clone(this.perf); if (!a || !this.L.open) { this.perfRun = null; return; } b.slots.forEach((s, i) => { s.name = this.slots[i].known ? this.slots[i].want.name : a.slots[i].name; }); const head = (q) => F.perfSection(q);
      const out = []; if (a.name !== b.name) out.push(X.edit.perfName(b.name)); if (head(a).join() !== head(b).join()) out.push(X.edit.perf(head(b))); b.knobs.forEach((t, k) => { if (!same(t, a.knobs[k])) out.push(X.edit.global(k, t)); });
      if (!out.length) { this.perfRun = null; return; } for (const m of out) await this.L.ask(m, X.isDone); this.perfUnit = b;
    }
  }
  /** The performance with its four patches into the slots. */
  async sendPerf() {
    const q = this.perf, list = this.slots.map((s) => s.want); if (!this.L.open) { if (!this.g.connected) throw new Error('Connect the G2 first: USB link page, or MIDI ports on the Connect page.'); await this.sendMidi(S.perfDump(q, list)); return; }
    await Promise.all(this.slots.map((s) => s.running)).catch(() => {}); await this.L.ask(X.edit.performance(q.name, F.perfBytes(q, list)), () => true, 10000); this.perfUnit = null; for (const s of this.slots) { s.unit = null; await s.read(); } await this.readPerf();
  }
  async recallPerf(bank, place) { await this.bankJob(X.edit.load(X.PERF, bank, place), 0); for (const s of this.slots) { s.unit = null; if (s.known || s.n === this.at) await s.read(); } await this.readPerf(); }
  async storePerf(bank, place) { await Promise.all(this.slots.map((s) => (s.known ? s.sync() : null))); await this.syncPerf(); await this.bankJob(X.edit.store(X.PERF, bank, place), 2); this.g.setSlotName?.('perf', bank, place, this.perf.name); }

  // ---------------------------------------------------------------- the settings
  async settings() { return D.settingsIn(await this.need().ask(X.ask.settings(), (m) => m[3] === 0x03)); }
  /** The settings go as a whole; many changes in a row make one message. */
  saveSettings(d) { clearTimeout(this.save); const now = Uint8Array.from(d); this.save = setTimeout(() => { if (this.L.open) this.L.ask(X.edit.settings(D.settingsOut(now)), X.isDone).then(() => { if (now[D.AT.clock] & 128) { now[D.AT.clock] &= 127; this.set('settings', now); } }).catch((e) => this.report(e, 'Settings')); }, 150); }
  mode(performance) { return this.need().ask(X.edit.mode(performance), () => true); }
}

// Nord Modular: the open unit. One object for all pages: its slots, which one is shown, undo, and the talk with the unit.
import * as D from './clavia-nordmodular-data.js';
import { Slot, clone } from './clavia-nordmodular-live.js';
import { History } from '../../core/ui/patchbay/graph.js';
import { Emitter } from '../../core/emitter.js';

const units = new WeakMap(); // g.objectData -> Unit: the definition's callbacks get the data, the pages get g
export const unitFor = (ctx) => units.get(ctx?.data) || null;

export class Unit extends Emitter {
  /** The unit of an open device; made on first use. */
  static of(g, model) { let u = units.get(g.objectData); if (!u) { u = new Unit(g, model); units.set(g.objectData, u); } return u; }
  constructor(g, model) {
    super(); Object.assign(this, { g, model, at: 0, voices: [], busy: '', wake: null });
    const io = {
      ask: (bytes, match, ms) => (bytes ? g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout: ms, gapAfter: 0 }).then((r) => r.raw ?? r) : this.next(match, ms)),
      send: (bytes) => g.client.send(Uint8Array.from(bytes)),
    };
    this.slots = Array.from({ length: model.slots }, (_, i) => Object.assign(new Slot(i, io, {
      change: (why) => { if (why === 'read') this.slots[i].history.clear(); this.show(i, why); },
      busy: (t) => { this.busy = t; g.setBusy?.(t ? 1 : 0, t || undefined); this.emit('state'); },
      error: (err) => { this.emit('state'); g.error(err, 'The patch in the slot'); }, even: () => { if (i === this.at) this.emit('lights', i); },
    }), { history: new History() }));
    this.off = g.client.on('unsolicited', (_m, raw) => this.hear(raw)); g.offs?.push(this.off);
    g.on?.('object', (key) => { if (key === 'patch' && !this.own) this.fromEditor(); });
  }
  get slot() { return this.slots[this.at]; }
  get patch() { return this.slot.want; }
  get connected() { return this.g.connected; }
  /** A packet that follows by itself (a long part of a patch). */
  next(match, ms) { return new Promise((ok, no) => { const t = setTimeout(() => { this.wake = null; no(new Error('The unit stopped in the middle of a patch.')); }, ms); const early = this.early?.find(match); if (early) { clearTimeout(t); this.early = []; ok(early); return; } this.wake = { match, ok: (r) => { clearTimeout(t); this.wake = null; ok(r); } }; }); }
  hear(raw) {
    if (!D.isOurs(raw)) return; if (this.wake?.match(raw)) { this.wake.ok(raw); return; } if (D.isPacket(raw)) { (this.early ||= []).push(raw); if (this.early.length > 8) this.early.shift(); return; }
    const n = D.news(raw); if (!n) return;
    if (n.voices) { this.voices = n.voices; this.emit('state'); }
    if (n.param) { const s = this.slots[n.slot]; if (s?.heard(n)) this.emit('values', n.slot, n.param); }
    if (n.lights) this.shine(n);
    if (n.loaded != null && this.slots[D.slotOf(raw)]?.known && performance.now() > (this.quiet || 0)) this.slots[D.slotOf(raw)].read().catch((e) => this.g.error(e, 'Reading the patch')); // another patch was chosen on the unit
  }
  /** Module lights: the unit names them by their place among the lights of its patch, and says only what changed, everything after a new patch or module. */
  shine({ slot, id, lights: { list, from, values } }) {
    const s = this.slots[slot]; if (!s) return; if (s.glow?.id !== id) s.glow = { id, lamps: [], meters: [] };
    values.forEach((v, i) => { s.glow[list][from + i] = v; }); if (slot === this.at) this.emit('lights', slot);
  }
  /** What the modules of the shown slot light now: (area, index) -> a number, or null when the unit has said nothing. */
  lights() {
    const s = this.slot, on = new Map(); if (this.connected && s.unit && s.glow?.id === s.id) for (const l of ['lamps', 'meters']) D.lightOrder(s.unit, l).forEach((t, i) => { if (s.glow[l][i] != null) on.set(t.join(':'), s.glow[l][i]); });
    return (area, index) => on.get(`${area}:${index}`) ?? null;
  }
  /** Tells the pages, and keeps the plain copy the library and the settings page use. */
  show(i, why) { if (i === this.at) { this.own = true; try { this.g.setObjectData('patch', D.pack(this.patch)); } finally { this.own = false; } } this.emit('patch', i, why); }
  /** The settings page, the library or a file changed the plain copy. */
  fromEditor(d = this.g.objectData.patch) { if (!d?.length) return; const p = D.unpack(d); if (JSON.stringify(D.sections(p)) === JSON.stringify(D.sections(this.patch)) && p.text === this.patch.text) return; this.slot.history.mark(this.patch, 'settings'); this.replace(p); }
  /** A changed patch: the unit gets the difference. */
  replace(p) { D.sweep(p); this.slot.want = p; this.emit('patch', this.at, 'replaced'); return this.push(); }
  push() { return this.connected && !this.g.job && this.slot.live ? this.slot.sync() : Promise.resolve(); }
  change(key, fn) {
    this.slot.history.mark(this.patch, key); fn(this.patch); this.show(this.at, 'changed'); this.push();
  }
  /** A knob is being turned: no redrawing of everything. */
  value(key, area, index, param, value) { this.slot.history.mark(this.patch, key); const m = this.patch.areas[area].modules.find((x) => x.index === index); if (!m) return; m.values[param] = value; this.stale(); this.emit('values', this.at, { area, module: index, param, value }); this.push(); }
  stale() { clearTimeout(this.timer); this.timer = setTimeout(() => { this.own = true; try { this.g.setObjectData('patch', D.pack(this.patch)); } finally { this.own = false; } }, 250); }
  step(back) { const h = this.slot.history, p = back ? h.undo(this.patch) : h.redo(this.patch); if (!p) return; this.slot.want = p; this.show(this.at, 'undo'); this.push(); }
  async read(i = this.at) { const p = await this.slots[i].read(); return p; }
  async choose(i) { if (i === this.at || !this.slots[i]) return; this.at = i; this.show(i, 'slot'); if (this.connected && !this.slots[i].known) await this.read(i); }
  /** A whole patch into the shown slot, as a new start; waits until the unit has it. */
  async load(p) { D.sweep(p); this.slot.history.mark(this.patch); const s = this.slot; s.want = p; this.show(this.at, 'loaded'); if (this.connected) { s.live = true; s.fresh = true; await s.sync(); if (!s.live) throw new Error('The unit did not take the patch.'); } }
  ask(bytes, ms = 3000) { return this.slot.job(() => this.slot.answer(bytes, D.isAck, ms)); }
  /** What the slot holds goes into the unit's memory. */
  async store(bank, place) { await this.slot.sync(); if (!this.slot.live) throw new Error('The slot does not hold this patch.'); return this.ask(D.ask.store(this.at, bank, place), 6000); }
  /** Is there a patch? An empty memory is never loaded: below the one found last, the OS's own search gets stuck and finds no patch any more until one is stored. */
  async holds(bank, place) { return D.firstName(await this.ask(D.ask.names(bank, place)), bank, place); }
  /** A stored patch into the shown slot. */
  async recall(bank, place) {
    if (!await this.holds(bank, place)) return null; this.hush(); const r = await this.ask(D.ask.load(this.at, bank, place), 6000); if (r[5] === 0x0d) return null; this.slot.live = true; return this.read();
  }
  /** For a while, "another patch was loaded" is our own doing. */
  hush(ms = 8000) { this.quiet = performance.now() + ms; }
  /** A stored patch, read through the last slot, which gets its own patch back a moment after the last one read. */
  async stored(bank, place) {
    if (!await this.holds(bank, place)) return null; const s = this.slots.at(-1); if (!s.known) await s.read(); this.hush(); clearTimeout(this.back);
    try { return await s.job(async () => { s.unit = null; const r = await s.answer(D.ask.load(s.slot, bank, place), D.isAck, 6000); return r[5] === 0x0d ? null : (await s.readNow()).p; }); } finally { this.back = setTimeout(() => this.putBack(), 1200); }
  }
  /** Any patch into the memory, through the last slot. */
  async keep(p, bank, place) {
    const s = this.slots.at(-1); if (s === this.slot && JSON.stringify(D.sections(p)) === JSON.stringify(D.sections(this.patch))) { await this.store(bank, place); this.g.setSlotName('patch', bank, place, p.name); return; }
    if (!s.known) await s.read(); this.hush(); clearTimeout(this.back); D.sweep(p);
    try { await s.job(async () => { s.unit = null; for (const m of D.upload(s.slot, p)) await s.answer(m, D.isAck, 6000); await s.answer(D.ask.store(s.slot, bank, place), D.isAck, 8000); }); this.g.setSlotName('patch', bank, place, p.name); } finally { this.back = setTimeout(() => this.putBack(), 1200); }
  }
  putBack() { const s = this.slots.at(-1); this.hush(); if (!s.known) return Promise.resolve(); s.fresh = true; s.live = true; return s.sync(); }
  /** Messages went to a slot past this object (a dump sent back): read it again once they are over. */
  touched(i) { const s = this.slots[i]; if (!s) return; this.hush(4000); s.unit = null; s.live = false; clearTimeout(s.later); s.later = setTimeout(() => { s.live = true; s.read().catch((e) => this.g.error(e, 'Reading the slot')); }, 1500); }
  async settings() { return D.readSettings(await this.slots[0].job(() => this.slots[0].answer(D.ask.settings(), D.isSettings, 4000))); }
  /** The settings go as a whole; many changes in a row make one message. */
  saveSettings(d) { clearTimeout(this.save); const now = Uint8Array.from(d); this.save = setTimeout(() => { if (this.connected) this.slots[0].job(() => this.slots[0].answer(D.writeSettings(now, this.model.slots), D.isAck, 4000)).catch((e) => this.g.error(e, 'Settings')); }, 150); }
  async names(bank, onName, stop = () => false) {
    const got = new Map(); let place = 0;
    while (place < 99 && !stop()) { const { list, end } = D.namesIn(await this.ask(D.ask.names(bank, place))); const mine = list.filter(([b]) => b === bank); for (const [, i, n] of mine) got.set(i, n || '(no name)'); if (end || mine.length < list.length || !mine.length) break; place = mine.at(-1)[1] + 1; }
    for (let i = 0; i < 99; i++) onName?.(i, got.get(i) ?? '(empty)'); return got;
  }
}
export { clone };

// Chordcat: one session per editor over the unit's USB HID interface (core/link/webhid.js; reports: alphatheta-chordcat-protocol.js).
//
//   linkOf(g)                 the session of an editor; emits 'change'
//     .connect()              opens; only from a click
//     .work(fn)               fn(link) alone on the line; one at a time
//       lists(), chordsets()  what is on the unit
//       project(slot), chordset(slot)                    read a saved one, as blocks
//       addProject(blocks), addChordset(block)           a new one in a free place that the unit chooses; read back; gives the place
//       renameProject(slot, name), renameChordset(...)   read back
//       pattern(), sendPattern(d)                        the pattern that is selected on the unit, in its working memory
//
// Nothing here writes over a saved project or chordset, and nothing deletes. A transfer that stops half way leaves nothing: the unit
// gives a half import up after a second without a report. Checked with firmware 1.41 in an emulator (tests/alphatheta-chordcat-emu.test.js).
import { Emitter } from '../../core/emitter.js';
import { HidPort, HidError, hidAvailable } from '../../core/link/webhid.js';
import * as X from './alphatheta-chordcat-protocol.js';
import * as F from './alphatheta-chordcat-format.js';
import { fakeHid, demoUnit } from './alphatheta-chordcat-sim.js';

const C = X.CMD, bad = (text) => new HidError('refused', text), nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const STATE_TEXT = {
  unsupported: 'Not available here: use Chrome, Edge or the desktop app.', closed: 'Not connected.', opening: 'Connecting...', open: 'Connected.',
  lost: 'The connection was lost. Press Connect when the Chordcat is there again.', failed: 'Not connected.',
};
export const linkAvailable = () => hidAvailable();

export class ChordcatLink extends Emitter {
  constructor(g, { hid = g?.demo ? fakeHid({ allowed: true, unit: demoUnit() }) : globalThis.navigator?.hid, clicked = g?.demo ? () => true : undefined, timeout = 5000, pause = 100 } = {}) {
    super();
    Object.assign(this, { g, timeout, pause, why: '', state: hidAvailable(hid) ? 'closed' : 'unsupported', line: Promise.resolve(), heard: [], waiter: null });
    if (this.state === 'unsupported') return;
    this.port = new HidPort({ vendorId: X.VENDOR, productId: X.PRODUCT, usagePage: X.USAGE_PAGE, usage: X.USAGE, size: X.REPORT, allow: X.ALLOW, hid, ...(clicked ? { clicked } : {}), timeout });
    this.port.on('data', (r) => { this.heard.push(r); this.waiter?.look(); });
    this.port.on('state', (s) => { if (s === 'lost') { this.waiter?.no(new HidError('lost', 'The connection to the Chordcat was lost.')); this.say('lost'); } });
    this.off = g?.on?.('destroyed', () => this.dispose());
  }
  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }
  connect() {
    if (this.open) return Promise.resolve(this);
    if (this.state === 'unsupported') return Promise.reject(new HidError('unsupported', STATE_TEXT.unsupported));
    return (this.connecting ??= (async () => {
      this.say('opening');
      try { await this.port.open(); } catch (err) { this.say(err.code === 'none' ? 'closed' : 'failed', err.code === 'none' ? '' : err.message); throw err; }
      this.say('open'); return this;
    })().finally(() => { this.connecting = null; }));
  }
  async disconnect() { await this.line; await this.port?.close(); this.say('closed'); }
  dispose() { this.off?.(); this.waiter?.no(new HidError('lost', 'Closed.')); return this.port?.dispose(); }

  /** The next report that `want` accepts; others (an answer to something given up) are passed over. */
  next(want) {
    return new Promise((yes, no) => {
      const stop = (f, x) => { clearTimeout(timer); this.waiter = null; f(x); }, timer = setTimeout(() => stop(no, new HidError('timeout', 'The Chordcat does not answer.')), this.timeout);
      this.waiter = { no: (err) => stop(no, err), look: () => { while (this.heard.length) { const r = this.heard.shift(); if (want(r)) return stop(yes, r); } return null; } };
      this.waiter.look();
    });
  }
  /** One request and its whole answer. */
  async ask(cmd, data) {
    const is = (...heads) => (r) => r[1] === cmd && heads.includes(r[0]), give = (r) => this.port.send(r); this.heard = [];
    await give(X.startReport(cmd, data)); await this.next(is(0xa8));
    try {
      const parts = X.dataReports(cmd, data);
      for (let i = 0; i < parts.length; i++) { await give(parts[i]); if ((await this.next(is(0xa9, 0xae, 0xaf)))[0] !== (i < parts.length - 1 ? 0xa9 : 0xae)) throw bad('The Chordcat stopped the transfer.'); }
      const { length, crc } = X.announced(await this.next(is(0xa0))); if (!length || length > 2 * X.BLOCK) throw bad('The Chordcat sent something unknown.');
      const out = new Uint8Array(length);
      for (let at = 0; at < length; at += X.PIECE) { await give(X.word(at ? 0xa9 : 0xa8, cmd)); const r = await this.next(is(0xa1, 0xaf)); if (r[0] === 0xaf) throw bad('The Chordcat stopped the transfer.'); out.set(r.subarray(4, 4 + Math.min(X.PIECE, length - at)), at); }
      await give(X.word(0xae, cmd)); if (X.crc16(out) !== crc) throw new HidError('other', 'The data came damaged. Try again.');
      return out;
    } catch (err) { if (this.open) await give(X.word(0xaf, cmd)).catch(() => {}); throw err; }
  }
  work(fn) {
    const run = this.line.then(() => { if (!this.open) throw new HidError('lost', 'The Chordcat is not connected.'); return fn(this); });
    this.line = run.catch(() => {}); return run;
  }

  async patient(cmd, read) { for (let i = 0; i < 40; i++) { const l = read(await this.ask(cmd, X.four())); if (l) return l; await nap(this.pause); } throw bad('The Chordcat is busy. Try again.'); }
  lists() { return this.patient(C.projects, X.projectList); }
  chordsets() { return this.patient(C.chordsets, X.chordsetList); }

  /** The blocks of a saved project; null: nothing is saved in this place. */
  async project(slot, step = () => {}) {
    const head = await this.ask(C.readProject, X.four(slot, 0));
    if (!F.isProjectBlock(head)) { await this.ask(C.readProject, X.four(slot, 2)); return null; }
    const out = [head], n = F.patternsOf(head);
    try { for (let k = 0; k <= n; k++) { step(k, n); const b = await this.ask(C.readProject, X.four(slot, 1)); if (b.length === 1) break; if (!F.isPatternBlock(b)) throw new HidError('other', 'The project came damaged. Try again.'); out.push(b); } } finally { if (this.open) await this.ask(C.readProject, X.four(slot, 2)).catch(() => {}); }
    if (out.length !== n + 1) throw new HidError('other', 'The project came incomplete. Try again.');
    return out;
  }
  async addProject(blocks, step = () => {}) {
    if (!F.isProjectBlock(blocks[0]) || F.patternsOf(blocks[0]) !== blocks.length - 1 || !blocks.slice(1).every(F.isPatternBlock)) throw new Error('This project is damaged.');
    const n = blocks.length - 1, before = await this.lists(); if (!before.free) throw bad('The Chordcat has no free place for a project. Delete one on the Chordcat first.');
    if ((await this.ask(C.roomForProject, Uint8Array.of(n >> 8, n & 255, 0, 0)))[0] !== 1) throw bad(`The Chordcat has no room for ${n} more patterns.`);
    await this.give(C.writeProject, blocks, step);
    const slot = await this.added(before.list, () => this.lists()), back = await this.project(slot);
    if (!back || !F.same(F.blocksProject(back), F.blocksProject(blocks))) throw bad(`Project ${slot + 1} on the Chordcat differs from what was sent. Delete it there and try again.`);
    return slot;
  }
  /** The blocks of an import, then its end; anything but yes on the way takes it back whole. */
  async give(cmd, blocks, step) {
    try {
      for (let i = 0; i < blocks.length; i++) { step(i, blocks.length); if ((await this.ask(cmd, blocks[i]))[0] !== 1) throw bad('The Chordcat refused this.'); }
    } catch (err) { if (this.open) await this.ask(cmd, X.four(1)).catch(() => {}); throw err; }
    if ((await this.ask(cmd, X.four(0)))[0] !== 1) throw bad('The Chordcat did not keep this.');
  }
  async added(before, list) { for (let i = 0; i < 40; i++) { const x = (await list()).list.find((p) => !before.some((q) => q.slot === p.slot)); if (x) return x.slot; await nap(this.pause); } throw bad('The Chordcat did not keep this.'); }
  async renamed(cmd, slot, name, size, list) {
    if ((await this.ask(cmd, Uint8Array.of(0, slot, ...X.ascii(name, size))))[0] !== 1) throw bad('The Chordcat refused this name.');
    for (let i = 0; ; i++) { const [a] = await this.ask(cmd, X.four(1)); if (a === 3) break; if (a !== 1 || i > 100) throw bad('The Chordcat did not keep the name.'); await nap(this.pause); }
    if ((await list()).list.find((p) => p.slot === slot)?.name !== X.textOf(X.ascii(name, size))) throw bad('The Chordcat did not keep the name.');
  }
  /** Not for the project that is loaded: the unit would put its old name back at the next save. */
  async renameProject(slot, name) {
    const l = await this.lists(); if (l.current === slot) throw bad('This project is open on the Chordcat: rename it there, or open another one first.');
    if (slot < X.FIRST_OWN || !l.list.some((p) => p.slot === slot)) throw bad('This project cannot be renamed.');
    return this.renamed(C.renameProject, slot, name, 13, () => this.lists());
  }
  async renameChordset(slot, name) { if (!(await this.chordsets()).list.some((p) => p.slot === slot)) throw bad('This chordset cannot be renamed.'); return this.renamed(C.renameChordset, slot, name, 16, () => this.chordsets()); }
  async chordset(slot) { const b = await this.ask(C.readChordset, X.four(slot, 0)); if (this.open) await this.ask(C.readChordset, X.four(slot, 1)); return F.isChordsetBlock(b) ? b : null; }
  async addChordset(block) {
    if (!F.isChordsetBlock(block)) throw new Error('This chordset is damaged.');
    const before = await this.chordsets(); if ((await this.ask(C.roomForChordset, X.four()))[0] !== 1) throw bad('The Chordcat has no free place for a chordset. Delete one on the Chordcat first.');
    await this.give(C.writeChordset, [block], () => {});
    const slot = await this.added(before.list, () => this.chordsets()), back = await this.chordset(slot);
    if (!back || !F.same(F.blockChordset(back), F.blockChordset(block))) throw bad(`Chordset ${slot + 1} on the Chordcat differs from what was sent. Delete it there and try again.`);
    return slot;
  }
  /** { track, pattern, data }: what is selected on the unit now, counted from 0. */
  async pattern() {
    const [t, p] = await this.ask(C.selected, X.four()), data = F.cleanPattern(await this.ask(C.readPattern, X.four())), [t2, p2] = await this.ask(C.selected, X.four());
    if (t !== t2 || p !== p2) throw bad('Another pattern was selected on the Chordcat meanwhile. Try again.');
    if (!F.isPattern(data)) throw new HidError('other', 'The pattern came damaged. Try again.');
    return { track: t - 1, pattern: p - 1, data };
  }
  /** Into the unit's working memory, in place of the pattern that `now` (from pattern()) names; the unit takes it at its next step. */
  async sendPattern(d, now) {
    if (!F.isPattern(d)) throw new Error('This is not a pattern.');
    const [t, p] = await this.ask(C.selected, X.four()); if (t - 1 !== now.track || p - 1 !== now.pattern) throw bad('Another pattern was selected on the Chordcat meanwhile. Try again.');
    const clean = F.cleanPattern(d); if ((await this.ask(C.writePattern, clean))[0] !== 1) throw bad('The Chordcat is busy. Try again.');
    for (let i = 0; i < 20; i++) { const back = await this.pattern(); if (F.same(back.data, clean)) return; await nap(this.pause); }
    throw bad('The Chordcat did not take the pattern.');
  }
}

const links = new WeakMap();
export function linkOf(g) { let l = links.get(g); if (!l) { l = new ChordcatLink(g, g.hidForTest ?? {}); links.set(g, l); } return l; }
/** The open session; to be called from a click. */
export async function ready(g) { const l = linkOf(g); if (!l.open) await l.connect(); return l; }

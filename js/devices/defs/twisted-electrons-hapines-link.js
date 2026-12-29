// hapiNES L: one session per editor over the unit's own USB serial port (core/link/webserial.js; messages:
// twisted-electrons-hapines-data.js). MIDI goes on beside it.
//
//   linkOf(g)                  the session of an editor; emits 'change' (state, why, unit, now)
//     .connect()               opens, only from a click; throws with the reason. Asks the unit what it is before anything else
//     .dump()                  the whole memory, read again; what changed on the unit goes into the pages
//     .step(n, part, i, {..})  one step of a pattern, newest value first; .setting(i, v) one setting
//     .pattern(d) / .settings(d)  a whole one, read back; true when the unit holds it. .save() writes the flash memory
//     .select(n)               the pattern to play: the chain of the unit becomes this pattern alone
//
// Before the first change of a session the whole memory is read and kept in the Branch Library; without that copy nothing is
// written. Every message passes `refused` (data.js): only the eight messages of the unit's program R10 can go.
import * as H from './twisted-electrons-hapines-data.js';
import { Session, SerialError, sessions, stateText, linkAvailable } from './twisted-electrons-session.js';
import { hapinesSerial } from './twisted-electrons-hapines-sim.js';

const { CMD, SET } = H;
export const KIND = 'hapines', STATE_TEXT = stateText(H.NAME);
export { linkAvailable };
const ABOUT = { name: H.NAME, id: { vendorId: H.VENDOR, productId: H.PRODUCT }, demo: () => hapinesSerial(), kind: KIND, notes: 'The 16 patterns and the settings, read before this editor changed anything' };

export class HapinesLink extends Session {
  constructor(g, opt) { super(g, ABOUT, opt); Object.assign(this, { unit: null, now: null, memory: null, seq: 0, frames: new H.Frames((m) => this.wanted?.hear(m), (text) => this.wanted?.bad(text)) }); }
  feed(b) { this.frames.feed(b); }

  // ---------------------------------------------------------------- connecting: the status question first, and nothing else until it is answered
  async begin() {
    this.frames.clear(); this.seq = 0;
    const u = H.readStatus(await this.ask(CMD.status).catch((err) => { throw err.code === 'timeout' ? new SerialError('other', 'The unit does not answer. This page needs a hapiNES L with firmware R10 or later.') : err; }));
    if (u.protocol !== 1 || u.size !== H.MEMORY || u.parts !== H.PARTS || u.patterns !== H.PATTERNS || u.steps !== H.STEPS) throw new SerialError('other', 'This firmware of the hapiNES L is not known here. Nothing was changed.');
    this.unit = u; this.now = { pattern: u.pattern, playing: u.playing, unsaved: u.unsaved }; this.memory = await this.ask(CMD.dump);
  }
  /** The pages show the unit, unless they hold something already. */
  first() { const { g } = this; if (!g.loadedKeys?.has('settings')) g.setObjectData('settings', H.settingsOf(this.memory), { fromUnit: true }); if (!g.loadedKeys?.has('pattern')) g.setObjectData('pattern', this.patternAt(this.now.pattern), { fromUnit: true }); }
  patternAt(n) { const d = H.patternOf(this.memory, n); return Uint8Array.from([...H.clean(d.subarray(0, H.PATTERN_SIZE)), n]); }

  // ---------------------------------------------------------------- a lost or damaged answer: asked once more
  ask(cmd, data = []) {
    const why = H.refused(H.frame(cmd, 0, data)); if (why) return Promise.reject(new Error(`Not sent: ${why}.`));
    return this.turn(async () => { for (let left = 1; ; left--) { try { return await this.once(cmd, data); } catch (err) { if (!left || (err.code !== 'timeout' && err.code !== 'broken')) throw err; } } });
  }
  once(cmd, data) {
    const seq = (this.seq = this.seq % 255 + 1); this.frames.clear();
    return this.talk(H.frame(cmd, seq, data), (a, yes, no) => { if (a.seq !== seq) return; if (a.cmd === 0x7f) no(new SerialError(a.data[1] === 2 ? 'broken' : 'refused', `The hapiNES L refused this: ${H.FAILED[a.data[1]] ?? a.data[1]}.`)); else if (a.cmd === (cmd | 0x80)) yes(a.data); });
  }

  // ---------------------------------------------------------------- reading
  async dump() { const m = await this.ask(CMD.dump); this.take(m); return m; }
  readAll() { return this.dump(); }
  copy() { return H.pack(H.ofMemory(this.memory)); }
  /** The unit's memory as it is now: what changed there since we last knew goes into the pages; a page's own changes stay. */
  take(m) {
    const was = this.memory, o = this.g?.objectData; this.memory = m; if (!was || !o) return;
    const n = o.pattern?.[H.PLACE], one = (x) => H.clean(H.patternOf(x, n).subarray(0, H.PATTERN_SIZE)); if (n < H.PATTERNS) this.merge('pattern', one(was), one(m)); this.merge('settings', H.settingsOf(was), H.settingsOf(m));
  }
  /** Looks now and then: the pattern that plays, and changes made on the panel. */
  async look() {
    if (!this.open || this.looking || this.wanted || this.todo.size || this.g?.job) return; this.looking = true;
    try {
      const was = this.now, now = (this.now = H.readNow(await this.ask(CMD.now))); if ((now.unsaved || was?.unsaved) && !this.todo.size && !this.pumping) await this.dump(); this.silent = 0;
      if (this.open && (now.pattern !== was?.pattern || now.playing !== was?.playing || now.unsaved !== was?.unsaved)) this.emit('change', this);
    } catch (err) { if (this.open && err.code === 'timeout') await this.silence(); } finally { this.looking = false; }
  }

  // ---------------------------------------------------------------- writing
  step(n, part, i, fields) { const key = `${n}:${part}:${i}`; this.put(key, { n, part, i, fields: { ...this.todo.get(key)?.fields, ...fields } }); }
  setting(i, v) { this.put(`s${i}`, { i, v }); }
  length(n, d) { const m = H.patternOf(this.memory, n); for (let i = 2; i < H.STEPS; i++) if ((d[i] ^ m[i]) & 1 || this.todo.has(`${n}:0:${i}`)) this.step(n, 0, i, { end: d[i] & 1 }); }
  async write(key, x) {
    if (key[0] === 's') { await this.ask(CMD.setting, [x.i, x.v]); H.putSetting(this.memory.subarray(H.SETTINGS_AT), x.i, x.v); return; }
    const at = H.blockAt(x.n, x.part), s = { ...H.readStep(H.patternOf(this.memory, x.n), x.part, x.i), ...x.fields }; await this.ask(CMD.step, H.stepData(x.n, x.part, x.i, s));
    const b = new Uint8Array(H.PATTERN_SIZE); H.writeStep(b, x.part, x.i, s); for (const k of [0, H.STEPS]) this.memory[at + x.i + k] = b[x.part * H.BLOCK + x.i + k];
  }
  /** An undo, redo or compare step of a page: up to 16 steps of a pattern, or settings. False: nothing goes, as the page held
   *  something that the unit does not, another place, or a whole pattern (Send is for that). */
  change(key, from, to) {
    if (key === 'settings') { const has = H.settingsOf(this.memory), list = H.USED.filter((i) => H.setting(from, i) !== H.setting(to, i)); if (H.USED.some((i) => H.setting(from, i) !== H.setting(has, i) && !this.todo.has(`s${i}`))) return false; for (const i of list) this.setting(i, H.setting(to, i)); return 'params'; }
    const n = to[H.PLACE], has = H.patternOf(this.memory, n), list = []; if (from[H.PLACE] !== n) return false; const other = (a, b) => Object.fromEntries(Object.entries(b).filter(([k, v]) => a[k] !== v)), any = (x) => Object.keys(x).length > 0;
    for (const p of H.upTo(H.PARTS)) for (const i of H.upTo(H.STEPS)) { const a = H.readStep(from, p, i), f = other(a, H.readStep(to, p, i)); if (any(other(H.readStep(has, p, i), a)) && !this.todo.has(`${n}:${p}:${i}`)) return false; if (any(f)) list.push([p, i, f]); }
    if (list.length > 16) return false; for (const [p, i, f] of list) this.step(n, p, i, f); return 'params';
  }
  async pattern(d) {
    const n = d[H.PLACE], x = H.clean(d.subarray(0, H.PATTERN_SIZE)); await this.guard(); for (const p of H.upTo(H.PARTS)) await this.ask(CMD.block, [n, p, ...x.subarray(p * H.BLOCK, p * H.BLOCK + H.BLOCK)]);
    const m = await this.ask(CMD.dump); this.memory = m; return x.every((v, i) => v === m[H.blockAt(n, i >> 5) + (i & 31)]);
  }
  async settings(d) {
    await this.guard(); const has = H.settingsOf(await this.ask(CMD.dump)); for (const i of H.USED) if (H.setting(has, i) !== H.setting(d, i)) await this.ask(CMD.setting, [i, H.setting(d, i)]);
    const m = await this.ask(CMD.dump), got = H.settingsOf(m); this.memory = m; return H.USED.every((i) => H.setting(got, i) === H.setting(d, i));
  }
  async save() { await this.ask(CMD.save); }
  async select(n) { await this.guard(); await this.ask(CMD.pattern, [n]); await this.dump(); }
  /** More than one pattern in the chain that a choice of a pattern replaces? */
  get chained() { return H.setting(H.settingsOf(this.memory), SET.chainLast) > 0; }
}
export const { linkOf, ready } = sessions(HapinesLink);

// Deton8: its session over the USB serial port (twisted-electrons-session.js; packets: twisted-electrons-deton8-data.js). The unit
// tells changes on its panel by itself (a pattern 40 ms after an edit) and each step it plays.
//
//   linkOf(g)                  the session of an editor; emits 'change' (state, why, now: { pattern, step, playing })
//     .connect()               asks for the settings first; nothing else goes out until a Deton8 has answered
//     .hits(n, [[voice, step, on]])  steps of a pattern; .fields([[i, v]]) of the song and settings (data.js SETUP). Newest value wins
//     .pattern(d) / .setup(d)  a whole one; the unit answers with what it holds, and only the same counts
//     .select(n)               the pattern to play: the song of the unit becomes this pattern alone
//     .sendKit(kit, step)      the kit; the unit asks for each block. The kit cannot be read, so there is no copy of the old one
//
// Before the first change of a session the patterns, the song and the settings are read and kept in the Branch Library.
import * as D from './twisted-electrons-deton8-data.js';
import { Session, SerialError, sessions, stateText, linkAvailable } from './twisted-electrons-session.js';
import { deton8Serial } from './twisted-electrons-deton8-sim.js';

const { ASK, SAY } = D, same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const KIND = 'deton8', STATE_TEXT = stateText(D.NAME), HALF_KIT = 'The kit is not whole now. Switch the Deton8 off and on, then send the kit again.';
export { linkAvailable };
const ABOUT = { name: D.NAME, id: { vendorId: D.VENDOR, productId: D.PRODUCT }, demo: () => deton8Serial(), kind: KIND, notes: 'The 16 patterns, the song and the settings, read before this editor changed anything. A kit cannot be read' };

export class Deton8Link extends Session {
  constructor(g, opt) { super(g, ABOUT, opt); Object.assign(this, { now: null, patterns: null, setupNow: null, heard: 0, frames: new D.Frames((m) => { this.note(m); this.wanted?.hear?.(m); }, (v) => this.wanted?.one?.(v), (t) => this.wanted?.bad?.(t)) }); }
  feed(b) { this.frames.feed(b); }

  // ---------------------------------------------------------------- connecting
  async begin() {
    this.frames.clear(); this.patterns = this.setupNow = null; this.now = { pattern: 0, step: 0, playing: false };
    await this.sync().catch((err) => { throw err.code === 'timeout' ? new SerialError('other', 'The unit does not answer. Switch it off and on, then try again. This page needs a Deton8 with firmware R8 or later.') : err; }); await this.readAll();
  }
  /** The settings question. When a program left half a message in the unit, the first ones are taken for the rest of it: the unit
   *  finds no sense in them and drops it. */
  async sync() {
    const ask = (n) => this.talk(new Uint8Array(n).fill(0x72), (m, yes) => { if (m.tag === 'SE') yes(m.data); });
    try { return await ask(1); } catch (err) { if (err.code !== 'timeout' && err.code !== 'broken') throw err; const d = await ask(26); await pause(60); this.frames.clear(); return d; }
  }
  /** Asks and waits for the packet that ok() takes; without it: in step again, and asked once more. */
  ask(bytes, ok) {
    const why = D.refused(bytes); if (why) return Promise.reject(new Error(`Not sent: ${why}.`));
    return this.turn(async () => { for (let left = 1; ; left--) { try { return await this.talk(bytes, (m, yes) => { if (ok(m)) yes(m.data); }); } catch (err) { if (!left || (err.code !== 'timeout' && err.code !== 'broken')) throw err; await this.sync(); } } });
  }
  first() { const { g } = this; if (!g.loadedKeys?.has('setup')) g.setObjectData('setup', this.setupNow, { fromUnit: true }); if (!g.loadedKeys?.has('pattern')) g.setObjectData('pattern', this.patterns[this.now.pattern], { fromUnit: true }); }

  // ---------------------------------------------------------------- reading
  async readAll() {
    this.patterns ??= D.upTo(D.PATTERNS).map(D.initPattern); this.setupNow ??= D.initSetup();
    const d = await this.ask(ASK.pattern(255), (m) => m.tag === 'PT'); this.now.pattern = d[0]; for (const n of D.upTo(D.PATTERNS)) await this.ask(ASK.pattern(n), (m) => m.tag === 'PT' && m.data[0] === n);
    await this.ask(ASK.song(), (m) => m.tag === 'CH'); await this.ask(ASK.settings(), (m) => m.tag === 'SE');
  }
  copy() { return D.pack({ patterns: this.patterns, setup: this.setupNow }); }
  /** What the unit says, asked or not. A page keeps its own changes: of a step, voice by voice. */
  note({ tag, data }) {
    this.silent = 0; if (!this.patterns) return;
    if (tag === 'PT') {
      const n = data[0], was = this.patterns[n], is = Uint8Array.from([...data.subarray(3), n]), d = this.g?.objectData?.pattern; this.patterns[n] = is; if (d?.[D.PLACE] !== n) return;
      let moved = 0; for (const i of D.upTo(D.STEPS)) { const x = (was[i] ^ is[i]) & ~(d[i] ^ was[i]); d[i] ^= x; moved |= x; } if (moved) this.redraw('pattern');
    } else if (tag === 'ST') { const w = this.now; this.heard = Date.now(); this.now = { pattern: data[0], step: data[1], playing: true }; if (!w.playing || w.pattern !== data[0]) this.emit('change', this); } else { const was = this.setupNow, is = Uint8Array.from(was); is.set(data, tag === 'CH' ? 0 : D.SONG); this.setupNow = is; this.merge('setup', was, is); }
  }
  /** Looks now and then: the song and the pattern, which the panel changes without a word, and whether it still plays. */
  async look() {
    if (!this.open || this.looking || this.wanted || this.todo.size || this.pumping || this.g?.job) return; this.looking = true;
    try { const { pattern, playing } = this.now; await this.ask(ASK.song(), (m) => m.tag === 'CH'); const d = await this.ask(ASK.pattern(255), (m) => m.tag === 'PT'); this.now.pattern = d[0]; if (Date.now() - this.heard > 2500) this.now.playing = false; if (this.open && (this.now.pattern !== pattern || this.now.playing !== playing)) this.emit('change', this); } catch (err) { if (this.open && err.code === 'timeout') await this.silence(); } finally { this.looking = false; }
  }

  // ---------------------------------------------------------------- writing
  hits(n, list) { const key = `p${n}`, bits = new Map(this.todo.get(key)?.bits); for (const [v, i, on] of list) bits.set(v << 4 | i, on); this.put(key, { n, bits }); }
  fields(list) { this.put('setup', { fields: new Map([...(this.todo.get('setup')?.fields ?? []), ...list]) }); }
  async write(key, x) {
    if (key === 'setup') { const d = Uint8Array.from(this.setupNow); for (const [i, v] of x.fields) d[i] = v; await this.sayWhole(d); return; }
    const d = Uint8Array.from(this.patterns[x.n]); for (const [k, on] of x.bits) D.setHit(d, k >> 4, k & 15, on); await this.sayPattern(d);
  }
  sayPattern(d) { const n = d[D.PLACE]; return this.ask(SAY.pattern(n, d), (m) => m.tag === 'PT' && m.data[0] === n && same(m.data.subarray(3), d.subarray(0, D.STEPS))); }
  async sayWhole(d) {
    const song = d.subarray(0, D.SONG), rest = d.subarray(D.SONG), was = this.setupNow; if (!same(song, was.subarray(0, D.SONG))) { await this.ask(SAY.song(song), (m) => m.tag === 'CH' && same(m.data, song)); if (!this.now.playing) this.now.pattern = song[1]; }
    if (!same(rest, was.subarray(D.SONG))) await this.ask(SAY.settings(rest), (m) => m.tag === 'SE' && same(m.data, rest));
  }
  /** An undo, redo or compare step of a page. False: the page held something that the unit does not, another place, or a whole pattern. */
  change(key, from, to) {
    if (key === 'setup') { const list = D.upTo(D.SETUP).filter((i) => from[i] !== to[i]).map((i) => [i, to[i]]); if (!this.todo.has('setup') && !same(from, this.setupNow)) return false; this.fields(list); return 'params'; }
    const n = to[D.PLACE], list = []; if (from[D.PLACE] !== n || (!this.todo.has(`p${n}`) && !same(from, this.patterns[n]))) return false; for (const i of D.upTo(D.STEPS)) for (const v of D.upTo(8)) if ((from[i] ^ to[i]) >> v & 1) list.push([v, i, D.hit(to, v, i)]);
    if (list.length > 16) return false; this.hits(n, list); return 'params';
  }
  async pattern(d) { await this.guard(); await this.sayPattern(d); return true; }
  async setup(d) { await this.guard(); await this.ask(ASK.song(), (m) => m.tag === 'CH'); await this.ask(ASK.settings(), (m) => m.tag === 'SE'); await this.sayWhole(d); return true; }
  async select(n) { await this.guard(); await this.ask(SAY.select(n), (m) => m.tag === 'PT' && m.data[0] === n); if (!this.now.playing) this.now.pattern = n; await this.ask(ASK.song(), (m) => m.tag === 'CH'); this.emit('change', this); }
  /** Stores the changes (no answer), then waits until the unit answers again. */
  async store() { await this.turn(() => this.port.send(SAY.store())); await this.ask(ASK.settings(), (m) => m.tag === 'SE'); }
  get chained() { return this.setupNow[0] > 1; }

  // ---------------------------------------------------------------- the kit: the unit sends a 1 when it wants a block, stores it, and asks for the next
  async sendKit({ image, info }, step = () => {}) {
    if (image.length !== D.KIT_BYTES || info.length !== D.INFO) throw new Error('Not sent: this is no kit.'); await this.guard();
    return this.turn(async () => {
      let ones = 0, wake = null, fail = null, begun = false; this.wanted = { no: (e) => { fail = e; wake?.(); }, one: (v) => { if (v === 1) { ones++; wake?.(); } } };
      const one = async () => { const until = Date.now() + Math.max(this.timeout, 3000); while (!ones && !fail) { const left = until - Date.now(); if (left <= 0) throw new SerialError('timeout', 'The Deton8 does not take the kit.'); await new Promise((r) => { const t = setTimeout(r, left); wake = () => { clearTimeout(t); r(); }; }); } if (fail) throw fail; ones--; };
      try { await this.port.send(Uint8Array.of(0x52)); begun = true; for (const b of D.upTo(D.BLOCKS)) { await one(); step(b); await this.port.send(image.subarray(b * D.BLOCK, (b + 1) * D.BLOCK)); } await this.port.send(info); await pause(150); } catch (err) { throw begun && !err.message.includes(HALF_KIT) ? new SerialError(err.code ?? 'other', `${err.message} ${HALF_KIT}`) : err; } finally { this.wanted = null; }
      await this.sync().catch((err) => { throw err.code === 'timeout' ? new SerialError('timeout', `The Deton8 does not answer after the kit. ${HALF_KIT}`) : err; });
    });
  }
}
export const { linkOf, ready } = sessions(Deton8Link);

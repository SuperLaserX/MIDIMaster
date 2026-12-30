// ASM Leviasynth: one session per editor over the unit's own USB serial port (core/link/webserial.js; messages:
// asm-leviasynth-codec.js). It reads and writes stored sounds and Multis; ASM's specification names no command for the sound
// being edited. Tried against asm-leviasynth-sim.js only, no real unit yet.
//
//   linkOf(g).connect()                opens the port; only from a click
//     .read(bank, slot)                a stored sound with its sequence
//     .readMulti(bank, slot)           a stored Multi (its two sounds are the banks M1U-M5U and M1L-M5L)
//     .store([{bank, slot, data} | {multi, slot, data}], io)
//                                      every place is read and kept in the Branch Library first, then written, saved to flash
//                                      once and read back; returns the places that do not hold what was sent
import { Emitter } from '../../core/emitter.js';
import { SerialLink, SerialError, serialAvailable } from '../../core/link/webserial.js';
import * as X from './asm-leviasynth-codec.js';
import { same } from './asm-leviasynth-sound.js';
import { pack } from './asm-leviasynth-files.js';
import { leviaSerial } from './asm-leviasynth-sim.js';

const { CMD } = X;
export const VENDOR = 0x0a67;
export const PRODUCTS = { 5: 0x5023, 6: 0x5123 }; // machine type -> USB product: Keyboard, Desktop
export const TYPE_NAME = { 5: 'Keyboard', 6: 'Desktop' };
/** The rates of ASM's Manager: the port is USB, but the unit may look at the number. */
export const baudFor = (platform = globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? '') => (/mac/i.test(platform) ? 38400 : 256000);
const SILENCE = 5000; const BURN = 30000; const TRIES = 3;
export const STATE_TEXT = { unsupported: 'Not available here: use Chrome, Edge or the desktop app.', idle: 'Not connected.', opening: 'Connecting…', open: 'Connected.', lost: 'The connection was lost. Connect again.', back: 'The Leviasynth is there again: connect.', failed: 'Not connected.' };
export const linkAvailable = () => serialAvailable();
export const placeName = (p) => (p.multi !== undefined ? X.multiName(p.multi, p.slot) : X.slotName(p.bank, p.slot));

export class LeviasynthLink extends Emitter {
  constructor(g, { type = 5, serial = g?.demo ? leviaSerial({ type }) : globalThis.navigator?.serial, timeout = SILENCE, clicked } = {}) {
    super();
    Object.assign(this, { g, type, timeout, state: serialAvailable(serial) ? 'idle' : 'unsupported', why: '', unit: null, line: Promise.resolve(), wanted: null, pieces: null });
    if (this.state === 'unsupported') return;
    this.port = new SerialLink({ units: [{ vendorId: VENDOR, productId: PRODUCTS[type] }], baudRate: baudFor(), serial, ...(clicked || g?.demo ? { clicked: clicked ?? (() => true) } : {}) });
    this.reader = new X.Reader((m) => this.heard(m));
    this.port.on('data', (b) => { this.wanted?.alive(); this.reader.push(b); });
    this.port.on('state', (s) => { if (s === 'lost') { this.drop(); if (this.state !== 'opening') this.say('lost'); } });
    this.port.on('back', () => { if (this.state === 'lost') this.say('back'); });
    this.off = g?.on?.('destroyed', () => this.dispose());
  }
  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }

  // ---------------------------------------------------------------- open and close
  connect() {
    if (this.open) return Promise.resolve(this);
    if (this.state === 'unsupported') return Promise.reject(new SerialError('unsupported', STATE_TEXT.unsupported));
    return (this.connecting ??= (async () => {
      this.say('opening');
      try {
        await this.port.open(); this.line = Promise.resolve(); this.pieces = null;
        const a = await this.ask(CMD.info, [], { tries: 1 });
        this.unit = { app: X.rd16(a, 0), type: a[2], system: a.length >= 6 ? X.rd16(a, 4) : null }; // (an older form has three bytes)
        if (this.unit.type !== this.type) throw new SerialError('other', `This is a Leviasynth ${TYPE_NAME[this.unit.type] ?? `of an unknown kind (${this.unit.type})`}. Open its own editor.`);
        const banks = await this.ask(CMD.banks, [], { tries: 1 });
        if (String.fromCharCode(...banks).replace(/\0+$/, '') !== X.BANK_LIST) throw new SerialError('other', 'The unit has other banks than this editor knows. Nothing was read or written.');
        this.say('open');
      } catch (err) { this.drop(); await this.port.close(); this.say('failed', err.code === 'none' ? '' : err.message); throw err; }
      return this;
    })().finally(() => { this.connecting = null; }));
  }
  drop() { this.wanted?.no(new SerialError('lost', 'The connection to the Leviasynth was lost.')); this.wanted = null; this.pieces = null; }
  async disconnect() { this.drop(); await this.port?.close(); if (this.state !== 'unsupported') this.say('idle'); }
  dispose() { this.off?.(); this.drop(); this.state = 'unsupported'; return this.port?.dispose(); }

  // ---------------------------------------------------------------- messages
  /** Every message goes out through here: a command of the list, whole or in pieces. */
  raw(bytes) {
    const m = X.parse(bytes); if (!m || !X.ALLOWED.has(m.cmd)) return Promise.reject(new Error('Not sent: this message is not on the list.'));
    return this.port.send(bytes);
  }
  heard(bytes) {
    const m = X.parse(bytes); if (!m) return;
    if (m.cmd === CMD.ack) { this.wanted?.ack(m.data[0], m.data[1]); return; }
    if (m.cmd !== CMD.piece) { this.wanted?.take(m); return; }
    const [index, count] = m.data; const part = m.data.slice(2);
    this.raw(X.ack(index, count)).catch(() => {});
    if (index === 0) this.pieces = { count, next: 0, list: [] };
    const p = this.pieces;
    if (!p || p.count !== count || p.next !== index || (index < count - 1 ? part.length !== X.PIECE : !part.length)) { this.pieces = null; return; }
    p.list.push(part); p.next += 1; if (p.next < count) return;
    this.pieces = null; const body = new Uint8Array(X.PIECE * (count - 1) + part.length); p.list.forEach((x, i) => body.set(x, X.PIECE * i));
    this.wanted?.take({ cmd: X.rd16(body, 0), data: body.slice(2) });
  }
  turn(f) { const run = this.line.then(f); this.line = run.catch(() => {}); return run; }
  /** Sends a command and gives the data of its answer; `place`: the answer names bank and slot. After silence it is asked again. */
  async ask(cmd, data = [], { place = null, wait = this.timeout, tries = TRIES } = {}) {
    const out = X.messages(X.command(cmd, data));
    for (let n = 0; ; n++) {
      try { return await this.once(cmd + 1, out, place, wait); } catch (err) { if (err.code !== 'timeout' || n + 1 >= tries || this.port.state !== 'open') throw err; this.pieces = null; }
    }
  }
  async once(answer, out, place, wait) {
    if (this.port.state !== 'open') throw new SerialError('lost', 'The Leviasynth is not connected.');
    let timer; let acked = null; const got = new Set();
    const done = new Promise((yes, no) => {
      const late = () => no(new SerialError('timeout', 'The Leviasynth does not answer.')); const alive = () => { clearTimeout(timer); timer = setTimeout(late, wait); }; alive();
      this.wanted = { no: (e) => { no(e); acked?.(); }, alive, ack: (i, c) => { if (c === out.length) { got.add(i); acked?.(); } }, take: (m) => { if (m.cmd === answer && (!place || (m.data[0] === place[0] && m.data[1] === place[1]))) yes(m.data); } };
    });
    done.catch(() => {});
    try {
      for (let i = 0; i < out.length; i++) {
        await this.raw(out[i]);
        // the answer may come before the last piece is acknowledged (specification, 1.6)
        if (out.length > 1 && i < out.length - 1) while (!got.has(i)) await Promise.race([new Promise((r) => { acked = r; }), done.then(() => { got.add(i); })]);
      }
      return await done;
    } finally { clearTimeout(timer); this.wanted = null; }
  }
  /** f between Transfer Start and Transfer End, alone. */
  transfer(f) {
    return this.turn(async () => {
      await this.ask(CMD.start);
      try { return await f(); } finally { if (this.port.state === 'open') await this.ask(CMD.end, [], { tries: 1 }).catch(() => {}); }
    });
  }

  // ---------------------------------------------------------------- places
  async get(p) {
    const multi = p.multi !== undefined; const at = [multi ? p.multi : p.bank, p.slot];
    const a = (await this.ask(multi ? CMD.readMulti : CMD.read, at, { place: at })).slice(2);
    if (multi ? !X.multiOk(a) : !X.soundOk(a)) throw new Error(`${placeName(p)} could not be read whole.`);
    return a;
  }
  read(bank, slot) { return this.transfer(() => this.get({ bank, slot })); }
  readMulti(multi, slot) { return this.transfer(() => this.get({ multi, slot })); }
  /** What the unit can hold there: the Lower sounds of a Multi have no sequence of their own. */
  fit(p) { return p.multi === undefined && p.bank >= X.LOWER && p.data.length > X.PATCH ? { ...p, data: p.data.slice(0, X.PATCH) } : p; }
  async store(places, { stopped = () => {}, step = () => {}, keep = true } = {}) {
    const list = places.map((p) => this.fit(p));
    for (const p of list) X.command(p.multi !== undefined ? CMD.writeMulti : CMD.write, [p.multi ?? p.bank, p.slot, ...p.data]); // refused as a whole before anything is written
    return this.transfer(async () => {
      const old = []; const todo = [];
      for (const [i, p] of list.entries()) { stopped(); step(i, 3 * list.length, `Reading ${placeName(p)}`); const now = await this.get(p); if (same(now, p.data)) continue; todo.push(p); old.push({ ...p, data: now }); }
      if (!todo.length) return [];
      if (keep && !this.g?.demo) await this.keepCopy(old);
      let wrote = 0; let halted = null;
      try {
        for (const [i, p] of todo.entries()) {
          stopped(); step(list.length + i, 3 * list.length, `Writing ${placeName(p)}`); const at = [p.multi ?? p.bank, p.slot];
          await this.ask(p.multi !== undefined ? CMD.writeMulti : CMD.write, [...at, ...p.data], { place: at }); wrote += 1;
        }
      } catch (err) { halted = err; }
      if (wrote && this.port.state === 'open') { step(2 * list.length, 3 * list.length, 'Saving in the unit'); await this.ask(CMD.burn, [], { wait: BURN, tries: 1 }); }
      if (halted) throw halted;
      const bad = [];
      for (const [i, p] of todo.entries()) { step(2 * list.length + i, 3 * list.length, `Checking ${placeName(p)}`); if (!same(await this.get(p), p.data)) bad.push(placeName(p)); }
      return bad;
    });
  }
  async keepCopy(list) {
    const lib = this.g?.host?.library; if (!lib) throw new Error('Nothing was stored: what is there now cannot be kept here.');
    try { await lib.put({ device: this.g.entry.id, name: `Before storing ${list.length === 1 ? `${placeName(list[0])} ` : ''}${new Date().toLocaleString()}`, bytes: pack(list), kind: 'mmlevia', notes: 'What was replaced. "Send to unit" puts it back.' }); } catch (err) { throw new Error(`Nothing was stored: what is there now was not kept (${err.message}).`); }
  }
}

const links = new WeakMap();
export function linkOf(g) { let l = links.get(g); if (!l) { l = new LeviasynthLink(g, { type: g.def?.leviaType ?? 5, ...(g.serialForTest ?? {}) }); links.set(g, l); } return l; }
/** The open session; from a click it may open the browser's chooser. */
export async function ready(g) { const l = linkOf(g); if (!l.open) await l.connect(); return l; }

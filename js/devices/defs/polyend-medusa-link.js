// Medusa: one session per editor over the unit's USB HID interface (core/link/webhid.js; reports: polyend-medusa-protocol.js).
//
//   linkOf(g)                  the session of an editor; emits 'change' (state, why)
//     .connect()               opens; only from a click. Asks first what the unit loses (below)
//     .work(fn)                fn({ read, store }) with the unit in its PC mode; one at a time; always leaves that mode
//       read(area, place)      the bytes of a place
//       store(area, place, d)  true once the place was read back and holds d as the unit keeps it
//
// The Medusa has one working memory: whatever is read or stored takes the place of the sound, the sequence or the wavetable that
// plays. So a read is no harmless thing: the first connection says so, and every store has its own question (library.js).
// The unit was tried with its own OS in an emulator only (tests/polyend-medusa-emu.test.js).

import { Emitter } from '../../core/emitter.js';
import { confirmDialog } from '../../core/ui/dom.js';
import { HidPort, HidError, hidAvailable } from '../../core/link/webhid.js';
import * as X from './polyend-medusa-protocol.js';
import { checkSound, checkSequence } from './polyend-medusa-sound.js';
import { fakeHid } from './polyend-medusa-sim.js';

export const STATE_TEXT = {
  unsupported: 'Not available here: use Chrome, Edge or the desktop app.', closed: 'Not connected.', opening: 'Connecting...', open: 'Connected.',
  lost: 'The connection was lost. Press Connect when the Medusa is there again.', failed: 'Not connected.',
};
export const linkAvailable = () => hidAvailable();
export const LOSES = 'Reading and storing over USB replaces the sound, the sequence or the wavetable that the Medusa plays. Changes that you did not save on the Medusa are lost. Save them there first.';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** What the unit gives back for what was stored. */
export const kept = (area, d) => (area < 2 ? checkSound(Uint8Array.from(d)) : area < 4 ? checkSequence(Uint8Array.from(d)) : Uint8Array.from(d));

export class MedusaLink extends Emitter {
  constructor(g, { hid = g?.demo ? fakeHid({ allowed: true }) : globalThis.navigator?.hid, clicked = g?.demo ? () => true : undefined, ask = g?.demo ? async () => true : undefined, timeout = 2000 } = {}) {
    super();
    Object.assign(this, { g, timeout, why: '', state: hidAvailable(hid) ? 'closed' : 'unsupported', line: Promise.resolve(), wanted: null, warned: false });
    this.ask = ask ?? (() => confirmDialog('Connect the Medusa', LOSES, 'Connect', true));
    if (this.state === 'unsupported') return;
    this.port = new HidPort({ vendorId: X.VENDOR, productId: X.PRODUCT, usagePage: X.USAGE_PAGE, usage: X.USAGE, size: X.REPORT, allow: X.ALLOW, hid, ...(clicked ? { clicked } : {}), timeout });
    this.port.on('data', (r) => this.wanted?.hear(r));
    this.port.on('state', (s) => { if (s === 'lost') { this.wanted?.no(new HidError('lost', 'The connection to the Medusa was lost.')); this.say('lost'); } });
    this.off = g?.on?.('destroyed', () => this.dispose());
  }

  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }

  connect() {
    if (this.open) return Promise.resolve(this);
    if (this.state === 'unsupported') return Promise.reject(new HidError('unsupported', STATE_TEXT.unsupported));
    return (this.connecting ??= (async () => {
      if (!this.warned && !(await this.ask())) throw new HidError('none', 'Not connected.');
      this.warned = true;
      this.say('opening');
      try { await this.port.open(); } catch (err) { this.say(err.code === 'none' ? 'closed' : 'failed', err.code === 'none' ? '' : err.message); throw err; }
      this.say('open');
      return this;
    })().finally(() => { this.connecting = null; }));
  }
  async disconnect() { await this.line; await this.port?.close(); this.say('closed'); }
  dispose() { this.off?.(); this.wanted?.no(new HidError('lost', 'Closed.')); return this.port?.dispose(); }

  /** Sends reports; take(report) is asked for each answer until it gives something other than null. The wait starts anew with each answer. */
  async talk(reports, take) {
    let timer, arm;
    const done = new Promise((yes, no) => {
      arm = () => { clearTimeout(timer); timer = setTimeout(() => no(new HidError('timeout', 'The Medusa does not answer.')), this.timeout); };
      this.wanted = { no, hear: (r) => { arm(); try { const x = take(r); if (x !== null) yes(x); } catch (err) { no(err); } } };
    });
    done.catch(() => {});
    try { for (const r of reports) await this.port.send(r); arm(); return await done; } finally { clearTimeout(timer); this.wanted = null; }
  }
  async mode(on) { if (!(await this.talk([X.pcMode(on)], X.answerOf))) throw new HidError('refused', 'The Medusa refused this.'); }
  async read(area, place) {
    const gather = new X.Gather();
    const got = await this.talk([X.readRequest(area, place)], (r) => gather.add(r));
    if (got.area !== area || got.place !== place) throw new HidError('other', 'The Medusa sent another place than the one asked for.');
    return got.data;
  }
  async store(area, place, d) {
    if (!(await this.talk(X.storeReports(area, place, d), X.answerOf))) return false;
    return same(await this.read(area, place), kept(area, d));
  }
  work(fn) {
    const run = this.line.then(async () => {
      if (!this.open) throw new HidError('lost', 'The Medusa is not connected.');
      await this.mode(true);
      try { return await fn({ read: (a, p) => this.read(a, p), store: (a, p, d) => this.store(a, p, d) }); } finally { if (this.open) await this.mode(false).catch(() => {}); }
    });
    this.line = run.catch(() => {});
    return run;
  }
}

const links = new WeakMap();
export function linkOf(g) { let l = links.get(g); if (!l) { l = new MedusaLink(g, g.hidForTest ?? {}); links.set(g, l); } return l; }
/** The open session; to be called from a click. */
export async function ready(g) { const l = linkOf(g); if (!l.open) await l.connect(); return l; }

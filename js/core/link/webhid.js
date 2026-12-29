// A unit's own HID interface (raw reports, no driver needed), from the page itself through WebHID. In the form of webusb.js:
// this file opens, reads, writes and notices a lost unit; what the reports mean is the definition's.
//
//   const port = new HidPort({ vendorId, productId, usagePage, usage, size: 64, allow: [
//     { name: 'Connect', head: [0x21, 0, [0, 1]] },          each entry a byte or [lowest, highest]; the rest must be 0
//     { name: 'Data', head: [0x01, 0], rest: true },         rest: the bytes after the head are data, of any value
//   ] })
//   port.on('data', (bytes) => ...)      one report as it came
//   port.on('state', (state) => ...)     closed | opening | open | lost (pulled out or switched off)
//   port.on('back', () => ...)           the same kind of unit is there again after 'lost'; the page then shows its button
//   await port.open()                    only straight from a click: a unit allowed before opens, else Chrome's own chooser
//   await port.send(bytes)               in turn; a report that no entry of `allow` describes is never sent
//   await port.close()
//
// The list is fixed when the port is made. The desktop app allows only the ids that it knows (electron/main.mjs).
// Linux needs a udev rule for the unit's id.

import { Emitter } from '../emitter.js';

export class HidError extends Error { constructor(code, message) { super(message); this.name = 'HidError'; this.code = code; } }

/** True where a page may talk to HID units (Chrome, Edge, the desktop app; on https or localhost). */
export const hidAvailable = (hid = globalThis.navigator?.hid) => !!hid?.getDevices;

const within = (promise, ms, what) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new HidError('timeout', what)), ms); })]).finally(() => clearTimeout(t));
};
const byte = (n) => Number.isInteger(n) && n >= 0 && n <= 255;

/** The list of a definition as ranges, frozen; throws on an entry that says too little. */
function rules(allow, size) {
  if (!Array.isArray(allow) || !allow.length) throw new HidError('other', 'A HID link needs the list of reports it may send.');
  return Object.freeze(allow.map(({ name, head, rest = false }) => {
    const ranges = (head ?? []).map((h) => Object.freeze(Array.isArray(h) ? [h[0], h[1]] : [h, h]));
    if (!name || !ranges.length || ranges.length > size || !ranges.every(([lo, hi]) => byte(lo) && byte(hi) && lo <= hi) || ranges[0][0] !== ranges[0][1]) throw new HidError('other', `The report "${name ?? ''}" is not described.`);
    return Object.freeze({ name, ranges: Object.freeze(ranges), rest: rest === true });
  }));
}

export class HidPort extends Emitter {
  #rules; #size;
  constructor({ vendorId, productId, usagePage, usage, size = 64, allow, hid = globalThis.navigator?.hid, clicked = () => !!globalThis.navigator?.userActivation?.isActive, timeout = 2000 }) {
    super();
    if (![vendorId, productId, usagePage, usage].every(Number.isInteger)) throw new HidError('other', 'A HID link needs the ids of its unit.');
    this.#size = size; this.#rules = rules(allow, size);
    Object.assign(this, { vendorId, productId, usagePage, usage, hid, clicked, timeout, state: 'closed', device: null, line: Promise.resolve() });
    this.onGone = (e) => { if (this.device && e.device === this.device) this.lose(); };
    this.onBack = (e) => { if (this.state === 'lost' && this.mine(e.device)) this.emit('back'); };
    this.onReport = (e) => { if (this.state === 'open' && e.data?.byteLength) this.emit('data', new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice()); };
    hid?.addEventListener?.('disconnect', this.onGone);
    hid?.addEventListener?.('connect', this.onBack);
  }

  mine(d) { return d?.vendorId === this.vendorId && d?.productId === this.productId && !!d.collections?.some((c) => c.usagePage === this.usagePage && c.usage === this.usage); }
  set(state) { if (state !== this.state) { this.state = state; this.emit('state', state); } }

  /** The unit when the user has allowed it before, else null. */
  async known() { return hidAvailable(this.hid) ? (await this.hid.getDevices()).find((d) => this.mine(d)) ?? null : null; }

  open() { return (this.opening ??= this.start().finally(() => { this.opening = null; })); }

  async start() {
    if (this.state === 'open') return this;
    if (!hidAvailable(this.hid)) throw new HidError('unsupported', 'This browser cannot reach this unit over USB. Use Chrome, Edge or the desktop app.');
    if (!this.clicked()) throw new HidError('not-allowed', 'Click the button to connect the unit.');
    let d = await this.known();
    if (!d) {
      try {
        d = (await this.hid.requestDevice({ filters: [{ vendorId: this.vendorId, productId: this.productId, usagePage: this.usagePage, usage: this.usage }] })).find((x) => this.mine(x));
      } catch (err) { throw err?.name === 'SecurityError' ? new HidError('not-allowed', 'Click the button to select the unit.') : err; }
      if (!d) throw new HidError('none', 'No unit was chosen.');
    }
    this.set('opening');
    try { if (!d.opened) await within(d.open(), 5000, 'The unit does not open.'); } catch (err) {
      this.set('closed');
      throw new HidError(err.code === 'timeout' ? 'timeout' : 'busy', 'The unit is in use by another program or tab, or this computer does not let the page open it.');
    }
    this.device = d;
    d.addEventListener('inputreport', this.onReport);
    this.line = Promise.resolve();
    this.set('open');
    return this;
  }

  /** The name of the list entry that describes this report, else null. */
  allowed(bytes) {
    if (!bytes || bytes.length > this.#size || !Array.from(bytes).every(byte)) return null;
    return this.#rules.find(({ ranges, rest }) => ranges.every(([lo, hi], i) => (bytes[i] ?? 0) >= lo && (bytes[i] ?? 0) <= hi)
      && (rest || Array.from(bytes).slice(ranges.length).every((v) => v === 0)))?.name ?? null;
  }

  /** One report to the unit, after what was sent before; short ones are filled with 0. */
  send(bytes) {
    if (!this.allowed(bytes)) return Promise.reject(new HidError('blocked', 'This message is not on the list for this unit. It was not sent.'));
    const report = new Uint8Array(this.#size);
    report.set(bytes);
    const d = this.device;
    const done = this.line.then(async () => {
      if (this.state !== 'open' || this.device !== d) throw new HidError('lost', 'The unit is not connected.');
      try { await within(d.sendReport(0, report), this.timeout, 'The unit takes nothing.'); } catch (err) { if (this.device === d) this.lose(); throw new HidError('lost', err.message); }
    });
    this.line = done.catch(() => {});
    return done;
  }

  release() {
    const d = this.device;
    this.device = null;
    d?.removeEventListener?.('inputreport', this.onReport);
    return d;
  }
  lose() { const d = this.release(); this.set('lost'); d?.close?.().catch(() => {}); }

  async close() {
    const d = this.release();
    this.set('closed');
    try { await d?.close(); } catch { /* gone */ }
  }

  dispose() {
    this.hid?.removeEventListener?.('disconnect', this.onGone);
    this.hid?.removeEventListener?.('connect', this.onBack);
    return this.close();
  }
}

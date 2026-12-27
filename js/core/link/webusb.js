// A unit's own USB interface (vendor class, no driver needed), from the page itself through WebUSB: one bulk pipe each way.
// For units that carry over USB what they do not over MIDI (the MiniFreak: devices/defs/arturia-minifreak-link.js). What the
// packets mean is the definition's: this file opens, reads, writes, notices a lost unit and finds it again.
//
//   const port = new UsbPort({ vendorId, productId, interfaceNumber })
//   port.on('data', (bytes) => ...)      one packet as it came
//   port.on('interrupt', (bytes) => ...) the same from the unit's interrupt pipe; only with { interrupt: true } above (the G2)
//   port.on('state', (state) => ...)     closed | opening | open | lost (pulled out or switched off)
//   port.on('back', () => ...)           the same kind of unit is there again after 'lost'
//   await port.open({ ask: true })       ask: Chrome's own chooser when the user has not allowed the unit yet (needs a click)
//   await port.send(bytes)               in turn; a unit that takes nothing for `timeout` ms counts as lost
//   await port.close()
//
// Only the interface named is ever claimed. The user allows each unit once; the desktop app allows only the ids that it
// knows (electron/main.mjs USB_UNITS). Windows needs the unit to ask for WinUSB itself; Linux a udev rule for its id.

import { Emitter } from '../emitter.js';

export class UsbError extends Error { constructor(code, message) { super(message); this.name = 'UsbError'; this.code = code; } }

/** True where a page may talk to USB units (Chrome, Edge, the desktop app; on https or localhost). */
export const usbAvailable = (usb = globalThis.navigator?.usb) => !!usb?.getDevices;

const within = (promise, ms, what) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new UsbError('timeout', what)), ms); })]).finally(() => clearTimeout(t));
};
const denied = (err) => /SecurityError|NetworkError|access/i.test(`${err?.name} ${err?.message}`);

export class UsbPort extends Emitter {
  constructor({ vendorId, productId, interfaceNumber = 0, usb = globalThis.navigator?.usb, timeout = 2000, interrupt = false }) {
    super();
    Object.assign(this, { vendorId, productId, interfaceNumber, usb, timeout, interrupt, state: 'closed', device: null, line: Promise.resolve() });
    this.onGone = (e) => { if (e.device === this.device) this.lose(); };
    this.onBack = (e) => { if (this.state === 'lost' && this.mine(e.device)) this.emit('back'); };
    usb?.addEventListener?.('disconnect', this.onGone);
    usb?.addEventListener?.('connect', this.onBack);
  }

  mine(d) { return d?.vendorId === this.vendorId && d?.productId === this.productId; }
  set(state) { if (state !== this.state) { this.state = state; this.emit('state', state); } }

  /** The unit when the user has allowed it before, else null. */
  async known() { return usbAvailable(this.usb) ? (await this.usb.getDevices()).find((d) => this.mine(d)) ?? null : null; }

  open(opt = {}) { return (this.opening ??= this.start(opt).finally(() => { this.opening = null; })); }

  async start({ ask = false }) {
    if (this.state === 'open') return this;
    if (!usbAvailable(this.usb)) throw new UsbError('unsupported', 'This browser cannot reach USB units. Use Chrome, Edge or the desktop app.');
    let d = await this.known();
    if (!d) {
      if (!ask) throw new UsbError('not-allowed', 'The unit is not connected, or not allowed yet.');
      try { d = await this.usb.requestDevice({ filters: [{ vendorId: this.vendorId, productId: this.productId }] }); } catch (err) {
        throw err?.name === 'NotFoundError' ? new UsbError('none', 'No unit was chosen.') : err?.name === 'SecurityError' ? new UsbError('not-allowed', 'Click the button to select the unit.') : err;
      }
    }
    if (!this.mine(d)) throw new UsbError('none', 'That is another unit.');
    this.set('opening');
    this.device = d;
    try {
      if (!d.opened) await within(d.open(), 5000, 'The unit does not open.');
      if (!d.configuration) await d.selectConfiguration(d.configurations?.[0]?.configurationValue ?? 1);
      const face = d.configuration.interfaces.find((i) => i.interfaceNumber === this.interfaceNumber);
      const alt = face?.alternates.find((a) => a.interfaceClass === 0xff);
      const pipe = (dir, type = 'bulk') => alt?.endpoints.find((e) => e.direction === dir && e.type === type);
      if (!pipe('in') || !pipe('out') || (this.interrupt && !pipe('in', 'interrupt'))) throw new UsbError('other', 'The unit has no interface for this link.');
      this.in = pipe('in'); this.out = pipe('out');
      await within(d.claimInterface(this.interfaceNumber), 5000, 'The unit does not answer.');
    } catch (err) {
      try { await d.close(); } catch { /* it never opened */ }
      this.device = null;
      this.set('closed');
      if (err instanceof UsbError) throw err;
      throw new UsbError(denied(err) ? 'busy' : 'failed', denied(err) ? 'The unit is in use by another program or tab, or this computer does not let the page open it.' : `The unit could not be opened: ${err.message}`);
    }
    this.line = Promise.resolve();
    this.set('open');
    this.listen(d);
    if (this.interrupt) this.listen(d, d.configuration.interfaces.find((i) => i.interfaceNumber === this.interfaceNumber).alternates.find((a) => a.interfaceClass === 0xff).endpoints.find((e) => e.direction === 'in' && e.type === 'interrupt'), 'interrupt');
    return this;
  }

  async listen(d, pipe = this.in, event = 'data') {
    let stalls = 0;
    while (this.device === d && this.state === 'open') {
      try {
        const r = await d.transferIn(pipe.endpointNumber, pipe.packetSize);
        if (this.device !== d) return;
        if (r.status === 'stall') { if (++stalls > 3) return void this.lose(); await d.clearHalt('in', pipe.endpointNumber); continue; }
        stalls = 0;
        if (r.data?.byteLength) this.emit(event, new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength).slice());
      } catch { if (this.device === d) this.lose(); return; }
    }
  }

  /** Bytes to the unit, after what was sent before. The stack cuts them into packets. */
  send(bytes) {
    const d = this.device;
    const done = this.line.then(async () => {
      if (this.state !== 'open' || this.device !== d) throw new UsbError('lost', 'The unit is not connected.');
      let r;
      try { r = await within(d.transferOut(this.out.endpointNumber, bytes), this.timeout, 'The unit takes nothing.'); } catch (err) { if (this.device === d) this.lose(); throw new UsbError('lost', err.message); }
      if (r.status !== 'ok') { if (r.status === 'stall') await d.clearHalt('out', this.out.endpointNumber).catch(() => {}); throw new UsbError('refused', 'The unit refused the data.'); }
    });
    this.line = done.catch(() => {});
    return done;
  }

  lose() {
    const d = this.device;
    this.device = null;
    this.set('lost');
    d?.close?.().catch(() => {});
  }

  async close() {
    const d = this.device;
    this.device = null; // the read loop ends with it
    this.set('closed');
    if (!d) return;
    try { await d.releaseInterface(this.interfaceNumber); } catch { /* gone */ }
    try { await d.close(); } catch { /* gone */ }
  }

  dispose() {
    this.usb?.removeEventListener?.('disconnect', this.onGone);
    this.usb?.removeEventListener?.('connect', this.onBack);
    return this.close();
  }
}

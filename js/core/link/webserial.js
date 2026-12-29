// A unit's own USB serial port, from the page itself through Web Serial: bytes both ways. The sibling of webusb.js, for
// units that show up as a serial port (the hapiNES L: devices/defs/twisted-electrons-hapines-link.js). What the bytes mean is
// the definition's: this file chooses, opens, reads, writes, closes and notices a lost unit.
//
//   const port = new SerialLink({ units: [{ vendorId, productId }], baudRate })
//   port.on('data', (bytes) => ...)      bytes as they came, cut anywhere
//   port.on('state', (state) => ...)     closed | opening | open | lost (pulled out or switched off)
//   port.on('back', () => ...)           such a unit is there again after 'lost'; the port stays closed until the next click
//   await port.open()                    only from a click of the user; the browser's own chooser when no unit was allowed yet
//   await port.send(bytes)               in turn; a unit that takes nothing for `timeout` ms counts as lost
//   await port.close()
//
// Rules: the port opens only while the browser counts a click of the user, also when the unit was allowed before; only the ids
// named are offered and opened; a port has one owner in a page (a second one gets 'busy', as another tab or program does);
// close() and dispose() give the port back. The desktop app allows only the ids that it knows (electron/serial.mjs). It never
// touches the control lines (DTR, RTS) or 1200 baud, which some units take as a call for their boot loader.
import { Emitter } from '../emitter.js';

export class SerialError extends Error { constructor(code, message) { super(message); this.name = 'SerialError'; this.code = code; } }

/** True where a page may talk to serial ports (Chrome, Edge, the desktop app; on https or localhost). */
export const serialAvailable = (serial = globalThis.navigator?.serial) => !!serial?.getPorts;

const owners = new WeakMap(); // port of the browser -> the SerialLink that holds it
const within = (promise, ms, what) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new SerialError('timeout', what)), ms); })]).finally(() => clearTimeout(t));
};

export class SerialLink extends Emitter {
  constructor({ units, baudRate = 115200, serial = globalThis.navigator?.serial, timeout = 2000, clicked = () => globalThis.navigator?.userActivation?.isActive !== false }) {
    super();
    if (!units?.length) throw new Error('SerialLink needs the ids of its unit.');
    if (baudRate === 1200) throw new Error('Not at 1200 baud: it can start a boot loader.');
    Object.assign(this, { units, baudRate, serial, timeout, clicked, state: 'closed', port: null, reader: null, line: Promise.resolve() });
    this.onGone = (e) => { if (this.port && (e.target === this.port || e.port === this.port)) this.lose(); };
    this.onBack = (e) => { if (this.state === 'lost' && this.mine(e.port ?? e.target)) this.emit('back'); };
    serial?.addEventListener?.('disconnect', this.onGone);
    serial?.addEventListener?.('connect', this.onBack);
  }

  mine(p) { const i = p?.getInfo?.(); return !!i && this.units.some((u) => u.vendorId === i.usbVendorId && u.productId === i.usbProductId); }
  set(state) { if (state !== this.state) { this.state = state; this.emit('state', state); } }

  /** The ports of such units that the user has allowed before. */
  async known() { return serialAvailable(this.serial) ? (await this.serial.getPorts()).filter((p) => this.mine(p)) : []; }

  open() { return (this.opening ??= this.start().finally(() => { this.opening = null; })); }

  async start() {
    if (this.state === 'open') return this;
    if (this.disposed) throw new SerialError('other', 'This page is closed.');
    if (!serialAvailable(this.serial)) throw new SerialError('unsupported', 'This browser cannot reach serial ports. Use Chrome, Edge or the desktop app.');
    if (!this.clicked()) throw new SerialError('not-allowed', 'Click the button to connect.');
    const known = await this.known();
    let p = known.length === 1 ? known[0] : null; // of several the user chooses one
    if (!p) {
      try { p = await this.serial.requestPort({ filters: this.units.map((u) => ({ usbVendorId: u.vendorId, usbProductId: u.productId })) }); } catch (err) {
        throw err?.name === 'NotFoundError' ? new SerialError('none', 'No unit was chosen.') : err?.name === 'SecurityError' ? new SerialError('not-allowed', 'Click the button to connect.') : err;
      }
    }
    if (!this.mine(p)) throw new SerialError('none', 'That is another unit.');
    if (this.disposed) throw new SerialError('other', 'This page is closed.');
    if (owners.has(p)) throw new SerialError('busy', 'Another page of this app uses the unit.');
    owners.set(p, this);
    this.set('opening');
    try { await within(p.open({ baudRate: this.baudRate }), 5000, 'The unit does not open.'); } catch (err) {
      owners.delete(p); p.close?.().catch?.(() => {});
      this.set('closed');
      if (err instanceof SerialError) throw err;
      const busy = /InvalidStateError|NetworkError|access/i.test(`${err?.name} ${err?.message}`);
      throw new SerialError(busy ? 'busy' : 'failed', busy ? 'The unit is in use by another program or tab, or this computer does not let the page open it.' : `The unit could not be opened: ${err.message}`);
    }
    this.port = p; this.line = Promise.resolve();
    if (this.disposed) { await this.close(); throw new SerialError('other', 'This page is closed.'); }
    this.set('open');
    this.listen(p);
    return this;
  }

  async listen(p) {
    while (this.port === p && p.readable) { // (a broken byte ends a reader, not the port: the port then gives a new one)
      const reader = (this.reader = p.readable.getReader());
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (this.port !== p) return;
          if (done) break;
          if (value?.length) this.emit('data', Uint8Array.from(value));
        }
        break;
      } catch { if (this.port !== p) return; } finally { try { reader.releaseLock(); } catch { /* gone */ } if (this.reader === reader) this.reader = null; }
    }
    if (this.port === p) this.lose();
  }

  /** Bytes to the unit, after what was sent before. */
  send(bytes) {
    const p = this.port;
    const done = this.line.then(async () => {
      if (this.state !== 'open' || !p || this.port !== p) throw new SerialError('lost', 'The unit is not connected.');
      let w = null;
      try { w = p.writable.getWriter(); await within(w.write(Uint8Array.from(bytes)), this.timeout, 'The unit takes nothing.'); } catch (err) {
        w?.abort?.().catch?.(() => {}); if (this.port === p) this.lose();
        throw new SerialError('lost', err.message);
      } finally { try { w?.releaseLock(); } catch { /* gone */ } }
    });
    this.line = done.catch(() => {});
    return done;
  }

  /** Lets the port go: the reader first, else it does not close. */
  async free(p, reader) {
    try { await within(Promise.resolve(reader?.cancel()), 1000, ''); } catch { /* gone */ }
    try { await within(p.close(), 2000, ''); } catch { /* gone */ }
    if (owners.get(p) === this) owners.delete(p);
  }

  lose() {
    const p = this.port, r = this.reader;
    this.port = null; this.set('lost');
    if (p) this.freed = this.free(p, r);
  }

  async close() {
    const p = this.port, r = this.reader;
    this.port = null; this.set('closed'); // the read loop ends with it
    if (p) await this.free(p, r); else await this.freed;
  }

  dispose() {
    this.disposed = true;
    this.serial?.removeEventListener?.('disconnect', this.onGone);
    this.serial?.removeEventListener?.('connect', this.onBack);
    return this.close();
  }
}

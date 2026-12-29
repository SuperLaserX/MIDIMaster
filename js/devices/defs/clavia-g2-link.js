// Nord Modular G2: one session an editor over the unit's own USB interface (WebUSB: core/link/webusb.js; messages:
// clavia-g2-protocol.js). The unit has no MIDI on its USB socket.
//
//   linkOf(g)              the session of an editor; emits 'change' (state, why) and 'news' (what the unit says by itself)
//     .auto()              opens by itself when the unit was allowed before; never asks, never throws
//     .connect({ ask })    opens (ask: Chrome's chooser, needs a click); throws with the reason
//     .ask(m, ok, ms)      sends a message, gives the answer; one at a time
//     .tell(m)             sends a message that gets no answer, in its turn
//
// Every message passes `refused` (protocol.js) on its way out: nothing that erases banks, formats or updates can go.
import { Emitter } from '../../core/emitter.js';
import { UsbPort, UsbError, usbAvailable } from '../../core/link/webusb.js';
import * as X from './clavia-g2-protocol.js';
import { fakeUsb } from './clavia-g2-sim.js';

export const STATE_TEXT = {
  unsupported: 'Not available here: use Chrome, Edge or the desktop app.', idle: 'Not connected.', opening: 'Connecting…', open: 'Connected.',
  lost: 'The connection was lost. It comes back by itself when the G2 is there again.', failed: 'Not connected.',
};
export const linkAvailable = () => usbAvailable();

export class G2Link extends Emitter {
  constructor(g, { usb = g?.demo ? fakeUsb({ allowed: true }) : globalThis.navigator?.usb, timeout = 3000 } = {}) {
    super(); Object.assign(this, { g, usb, timeout, state: usbAvailable(usb) ? 'idle' : 'unsupported', why: '', line: Promise.resolve(), wanted: null }); if (this.state === 'unsupported') return;
    this.packets = new X.Packets((m) => this.heard(m)); this.port = new UsbPort({ vendorId: X.VENDOR, productId: X.PRODUCT, interfaceNumber: X.INTERFACE, usb, interrupt: true });
    this.port.on('data', (b) => this.packets.bulk(b)); this.port.on('interrupt', (b) => this.packets.interrupt(b));
    this.port.on('state', (s) => { if (s === 'lost') this.drop(); }); this.port.on('back', () => { this.auto(); });
    this.off = g?.on?.('destroyed', () => this.dispose());
  }
  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }
  auto() { if (this.state === 'unsupported' || this.open || this.closed || this.left) return Promise.resolve(false); return this.connect({ ask: false }).then(() => true, () => false); }
  connect({ ask = false } = {}) {
    if (this.open) return Promise.resolve(this); if (this.state === 'unsupported') return Promise.reject(new UsbError('unsupported', STATE_TEXT.unsupported)); if (this.connecting) return ask ? this.connecting.catch(() => this.connect({ ask })) : this.connecting; // a try without asking may be on its way
    const was = this.state; this.left = false;
    this.connecting = (async () => {
      this.say('opening');
      try {
        await this.port.open({ ask }); this.packets.clear(); this.line = Promise.resolve();
        await this.ask(X.ask.start(), X.isDone).catch((e) => { if (e.code !== 'timeout') throw e; return this.ask(X.ask.start(), X.isDone); }); // the first answer can be lost in what an earlier session left behind
        this.say('open');
      } catch (err) {
        await this.port.close(); const quiet = !ask && err.code === 'not-allowed'; this.say(quiet ? (was === 'lost' ? 'lost' : 'idle') : 'failed', quiet ? '' : err.message); throw err;
      }
      return this;
    })().finally(() => { this.connecting = null; });
    return this.connecting;
  }
  async disconnect() { this.left = true; if (this.open) await this.ask(X.ask.stop(), X.isDone, 800).catch(() => {}); this.drop('closed'); await this.port?.close(); this.say('idle'); }
  drop(state = 'lost') { this.wanted?.no(new UsbError('lost', 'The connection to the G2 was lost.')); this.wanted = null; if (state === 'lost' && this.state !== 'opening') this.say('lost'); }
  dispose() { this.closed = true; this.off?.(); this.drop('closed'); return this.port?.dispose(); }

  raw(m) { const why = X.refused(m); return why ? Promise.reject(new Error(`Not sent: ${why}.`)) : this.port.send(X.frame(m)); }
  turn(fn) { const run = this.line.then(() => { if (this.port.state !== 'open') throw new UsbError('lost', 'The G2 is not connected.'); return fn(); }); this.line = run.catch(() => {}); return run; }
  tell(m) { return this.turn(() => this.raw(m)); }
  ask(m, ok = () => true, ms = this.timeout) {
    return this.turn(async () => {
      let timer; const done = new Promise((yes, no) => {
        timer = setTimeout(() => no(new UsbError('timeout', 'The G2 does not answer.')), ms);
        this.wanted = { no, whole: m[3] === 0x37 || m[3] === 0x1a, hear: (a) => { if (X.slotOf(a) !== X.slotOf(m)) return; if (X.isError(a)) no(new UsbError('refused', 'The G2 refused this.')); else if (ok(a)) yes(a); else no(new UsbError('other', 'The G2 answered something else.')); } };
      });
      done.catch(() => {}); try { await this.raw(m); return await done; } finally { clearTimeout(timer); this.wanted = null; }
    });
  }
  heard(m) {
    if (!m) return; if (X.isAnswer(m)) { this.wanted?.hear(m); return; }
    if (X.isError(m) && this.wanted?.whole) this.wanted.no(new UsbError('refused', 'The G2 refused this.')); // a whole patch or performance is refused as news, not as an answer
    else this.emit('news', m);
  }
}
const links = new WeakMap();
export function linkOf(g) { let l = links.get(g); if (!l) { l = new G2Link(g, g.usbForTest ? { usb: g.usbForTest } : {}); links.set(g, l); } return l; }
/** The open session; a click may open Chrome's chooser. */
export async function ready(g) { const l = linkOf(g); if (!l.open) await l.connect({ ask: true }); return l; }

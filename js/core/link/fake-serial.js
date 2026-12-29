// A pretend `navigator.serial` for the demo and the tests of webserial.js: ports with ids, the chooser, streams, pulling out.
//   const port = new FakePort({ vendorId, productId, hear: (bytes) => [bytes, ...] })   hear: what the unit answers
//   const serial = fakeSerial({ ports: [port], allowed: true })
//   port.say(bytes)  serial.pull(port)  serial.plug(port)   port.deaf = true: takes nothing;  port.taken = true: another program has it
const fail = (name, message = name) => Object.assign(new Error(message), { name });

export class FakePort {
  constructor({ vendorId, productId, hear = () => [], cut = 64 }) {
    Object.assign(this, { ids: { usbVendorId: vendorId, usbProductId: productId }, hear, cut, here: true, isOpen: false, deaf: false, taken: false, readable: null, writable: null, waits: null, queue: [], log: [], opens: [] });
  }
  getInfo() { return { ...this.ids }; }
  async open(opt) {
    if (this.isOpen) throw fail('InvalidStateError', 'The port is already open.');
    if (this.taken || !this.here) throw fail('NetworkError', 'Failed to open serial port.');
    this.isOpen = true; this.queue = []; this.opens.push(opt);
    const lock = (o) => { const s = { locked: false, take: () => { if (s.locked) throw fail('TypeError', 'The stream is locked.'); s.locked = true; return { ...o, releaseLock: () => { s.locked = false; } }; } }; return s; };
    const r = lock({ read: () => new Promise((yes, no) => { this.waits = { yes, no }; this.flush(); }), cancel: async () => { this.queue = []; this.waits?.yes({ done: true }); this.waits = null; } });
    const w = lock({ write: (b) => this.take(b), abort: async () => {} });
    this.readable = { get locked() { return r.locked; }, getReader: r.take }; this.writable = { get locked() { return w.locked; }, getWriter: w.take };
  }
  async take(b) {
    if (!this.here) throw fail('NetworkError', 'The device has been lost.');
    if (this.deaf) return new Promise(() => {});
    this.log.push(Uint8Array.from(b)); for (const a of this.hear(Uint8Array.from(b)) || []) this.say(a); return undefined;
  }
  say(b) { for (let i = 0; i < b.length; i += this.cut) this.queue.push(Uint8Array.from(b.slice(i, i + this.cut))); this.flush(); }
  flush() { if (this.waits && this.queue.length) { const w = this.waits; this.waits = null; w.yes({ value: this.queue.shift(), done: false }); } }
  /** A break or framing error: the reader ends, the port stays. */
  breaks() { const w = this.waits; this.waits = null; w?.no(fail('BreakError')); }
  async close() { if (this.readable?.locked || this.writable?.locked) throw fail('TypeError', 'Cannot close a locked port.'); this.isOpen = false; this.readable = this.writable = null; }
}

export function fakeSerial({ ports = [], allowed = false } = {}) {
  const heard = { connect: new Set(), disconnect: new Set() }, ok = new Set(allowed ? ports : []), all = [...ports], asked = [];
  const tell = (what, port) => { for (const f of [...heard[what]]) f({ type: what, target: port }); };
  return {
    asked, ok,
    addEventListener: (what, f) => heard[what]?.add(f), removeEventListener: (what, f) => heard[what]?.delete(f), listeners: () => heard.connect.size + heard.disconnect.size,
    getPorts: async () => [...ok].filter((p) => p.here),
    async requestPort({ filters = [] } = {}) {
      asked.push(filters);
      const p = all.find((x) => x.here && !x.hidden && filters.some((f) => f.usbVendorId === x.ids.usbVendorId && f.usbProductId === x.ids.usbProductId));
      if (!p) throw fail('NotFoundError', 'No port selected by the user.'); ok.add(p); return p;
    },
    pull(p) { p.here = false; const w = p.waits; p.waits = null; w?.no(fail('NetworkError', 'The device has been lost.')); tell('disconnect', p); },
    plug(p) { p.here = true; p.isOpen = false; p.readable = p.writable = null; tell('connect', p); },
  };
}

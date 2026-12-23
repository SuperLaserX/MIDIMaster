// Native MIDI: the computer's MIDI ports opened by MIDIMaster itself, not by the browser. The desktop app's main process
// (electron/midi.mjs) or the local server (server/midi/socket.mjs) holds the ports; this is the page's side, in the form
// of a Web MIDI MIDIAccess, so everything that takes one (the transport, the controller inputs, the port scan) works
// with either. Different from Web MIDI:
//   - the port list is the system's own, read again by rescan() and when a device comes or goes;
//   - a port is open only while something uses it: an input while it has a listener, an output while the transport
//     holds it (hold/release) or for a few seconds after a send;
//   - a port another program holds is said to be busy: open() rejects ({code: 'busy' | 'missing' | 'failed'});
//   - a port in use that is lost (its device was switched off, another program took it) is tried again every few seconds
//     and at the next send, the inputs first; waiting(port) and the access's 'link' event tell the page.

import { decodeMidi, encodeMidi, splitMessages } from './native-wire.js';

const LINGER_MS = 1500; // a port that is let go stays open this long: pages change listeners and holds in passing
const IDLE_MS = 4000; // an output nobody holds closes this long after its last message
const CLOCK_MS = 20000;
const RETRY_MS = 3000; // a port in use that is lost is tried again this often
const now = () => performance.now();
const fail = (r) => Object.assign(new Error(r.error), { code: r.code || 'failed' });

// ------------------------------------------------------------------ the two ways to the ports
/** The desktop app: window.midimasterMidi (electron/preload.cjs). */
export class BridgeLink {
  constructor(bridge) {
    this.bridge = bridge;
    this.onevent = null;
    this.onstate = null; // never lost
    bridge.onMessage((m) => this.onevent?.(m));
  }

  async _call(p) { const r = await p; if (r?.error) throw fail(r); return r?.value; }
  status() { return this._call(this.bridge.status()); }
  async connect() { /* always there */ }
  clock() { return this._call(this.bridge.clock()); }
  list() { return this._call(this.bridge.list()); }
  open(id) { return this._call(this.bridge.open(id)); }
  close(id) { return this._call(this.bridge.close(id)); }
  rescan() { return this._call(this.bridge.rescan()); }
  send(id, data, at) { this.bridge.send(id, data, at); }
}

/** The browser version: the local server's WebSocket. It connects again by itself when the server comes back. */
export class SocketLink {
  constructor({ base = globalThis.location?.href, Socket = globalThis.WebSocket, fetch = globalThis.fetch?.bind(globalThis), retryMs = 2000 } = {}) {
    Object.assign(this, { Socket, fetch, retryMs });
    this.statusUrl = new URL('/midi/status', base).href;
    this.url = new URL('/midi', base).href.replace(/^http/, 'ws');
    this.onevent = null;
    this.onstate = null; // (up) => ...
    this.pending = new Map();
    this.n = 0;
    this.ws = null;
  }

  async status() {
    const r = await this.fetch(this.statusUrl, { headers: { 'X-MIDIMaster': '1' }, cache: 'no-store', signal: AbortSignal.timeout?.(5000) });
    if (!r.ok) return { native: false, why: `status ${r.status}` };
    return r.json();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new this.Socket(this.url);
      ws.binaryType = 'arraybuffer';
      let up = false;
      ws.onopen = () => { up = true; this.ws = ws; resolve(); };
      ws.onmessage = (e) => this._message(e.data);
      ws.onclose = () => {
        if (!up) { reject(new Error('the local server does not answer')); return; }
        this.ws = null;
        for (const p of this.pending.values()) p.reject(Object.assign(new Error('the local server is gone'), { code: 'failed' }));
        this.pending.clear();
        this.onstate?.(false);
        this._again();
      };
    });
  }

  _again() { setTimeout(() => this.connect().then(() => this.onstate?.(true), () => this._again()), this.retryMs); }

  _message(data) {
    if (typeof data !== 'string') {
      const m = decodeMidi(new Uint8Array(data));
      if (m) this.onevent?.({ ev: 'message', ...m });
      return;
    }
    const m = JSON.parse(data);
    if (!m.re) { this.onevent?.(m); return; }
    const p = this.pending.get(m.re);
    this.pending.delete(m.re);
    if (m.error) p?.reject(fail(m)); else p?.resolve(m);
  }

  _ask(op, id) {
    if (!this.ws) return Promise.reject(Object.assign(new Error('the local server is gone'), { code: 'failed' }));
    const n = ++this.n;
    return new Promise((resolve, reject) => { this.pending.set(n, { resolve, reject }); this.ws.send(JSON.stringify({ op, n, id })); });
  }

  clock() { return this._ask('clock').then((r) => r.time); }
  list() { return this._ask('list').then((r) => r.ports); }
  open(id) { return this._ask('open', id).then(() => undefined); }
  close(id) { return this._ask('close', id).then(() => undefined); }
  rescan() { return this._ask('rescan').then((r) => r.ports); }
  send(id, data, at) { this.ws?.send(encodeMidi(id, at, data)); }
}

/**
 * The way to native MIDI this page has, or null: the desktop app's bridge, else the local server when it says it has
 * MIDI. Only a page from this computer asks the server (a web host has none).
 */
export async function findNativeLink({ bridge = globalThis.midimasterMidi, location = globalThis.location, makeSocket = () => new SocketLink() } = {}) {
  try {
    if (bridge) { const l = new BridgeLink(bridge); return (await l.status())?.native ? l : null; }
    if (!location || !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || !/^http:/.test(location.protocol)) return null;
    const l = makeSocket();
    return (await l.status())?.native ? l : null;
  } catch { return null; }
}

// ------------------------------------------------------------------ the MIDIAccess
class Listeners {
  constructor() { this._l = new Map(); }
  addEventListener(type, fn) { if (!this._l.has(type)) this._l.set(type, new Set()); this._l.get(type).add(fn); }
  removeEventListener(type, fn) { this._l.get(type)?.delete(fn); }
  _count(type) { return this._l.get(type)?.size || 0; }
  _fire(type, ev) {
    const on = this[`on${type}`];
    for (const fn of [...(typeof on === 'function' ? [on] : []), ...(this._l.get(type) || [])]) {
      try { fn.call(this, ev); } catch (err) { console.error(err); }
    }
  }
}

class NativePort extends Listeners {
  constructor(access, { id, name }, type) {
    super();
    this.access = access;
    this.id = id;
    this.name = name;
    this.type = type;
    this.manufacturer = '';
    this.version = '';
    this.state = 'connected';
    this.isOpen = false;
    this.opening = null;
    this.held = false;
    this.closeTimer = null;
    this.failed = null; // {at, error}: the last open that did not work
  }

  get connection() { return this.isOpen ? 'open' : this.opening ? 'pending' : 'closed'; }

  /** Open the port. Resolves with it once it is open, rejects when it cannot be. */
  open() {
    clearTimeout(this.closeTimer);
    this.closeTimer = null;
    if (this.isOpen) return Promise.resolve(this);
    this.opening ||= this.access._opening((async () => {
      try {
        if (this.state !== 'connected') throw Object.assign(new Error(`"${this.name}" is not connected`), { code: 'missing' });
        await this.access.link.open(this.id);
        this.isOpen = true;
        this.failed = null;
        this.access._link();
      } catch (error) { this._lost(error); throw error; } finally { this.opening = null; }
      this._idle();
      return this;
    })());
    return this.opening;
  }

  async close() {
    clearTimeout(this.closeTimer);
    this.closeTimer = null;
    await this.opening?.catch(() => {});
    if (!this.isOpen) return this;
    this.isOpen = false;
    await this.access.link.close(this.id).catch(() => {});
    return this;
  }

  _lost(error) {
    this.isOpen = false;
    this.failed = { at: now(), error };
    this.access._retry();
    this.access._link();
  }

  /** The transport uses this port, or no longer does. */
  hold() { this.held = true; }
  release() { this.held = false; this._idle(); }

  /** Close later unless something uses the port then. */
  _idle(ms = LINGER_MS) {
    clearTimeout(this.closeTimer);
    this.closeTimer = null;
    if (this._used()) return;
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      const left = this._left();
      if (left > 0) this._idle(left); else if (!this._used()) this.close();
    }, ms);
    this.closeTimer.unref?.();
  }

  /** ms until what was given to the port has gone out. */
  _left() { return 0; }
}

class NativeInput extends NativePort {
  _used() { return this._count('midimessage') > 0 || typeof this.onmidimessage === 'function'; }

  addEventListener(type, fn) {
    super.addEventListener(type, fn);
    if (type === 'midimessage') this.open().catch(() => {}); // as Web MIDI: listening opens the port
  }

  removeEventListener(type, fn) {
    super.removeEventListener(type, fn);
    if (type === 'midimessage') this._idle();
  }
}

class NativeOutput extends NativePort {
  constructor(...a) { super(...a); this.outbox = []; this.lastAt = 0; }

  _used() { return this.held; }
  _left() { return this.lastAt - now(); }

  async open() { await super.open(); await this.access.settled(); return this; }

  /** Send now, or when performance.now() is `at`. */
  send(data, at) {
    const list = splitMessages(data instanceof Uint8Array ? data : Uint8Array.from(data));
    // always a time, so messages keep their order when one that was due a moment ago is still on its way
    const due = at > now() ? at : now();
    this.lastAt = Math.max(this.lastAt, due);
    for (const m of list) this.outbox.push([m, due]);
    if (this.isOpen && !this.access.waiting) this._flush();
    else if (!this.flushing) {
      // a port still opening (this one, or an input that is to hear the answer): the messages wait for it, in order
      this.flushing = this._ready().then(() => this._flush(), (error) => { this.outbox = []; this.access.onsenderror?.(this, error); }).finally(() => { this.flushing = null; });
    }
    if (!this.held) this._idle(Math.max(0, this.lastAt - now()) + IDLE_MS);
  }

  async _ready() {
    // one try a second at a port that did not open
    if (!this.isOpen && !this.opening && this.failed && now() - this.failed.at < 1000) throw this.failed.error;
    // an input that was lost too must hear the answer (open() waits for it)
    if (!this.isOpen) this.access._lostPorts().filter((p) => p.type === 'input').forEach((p) => p.open().catch(() => {}));
    await this.open();
  }

  _flush() {
    const list = this.outbox;
    this.outbox = [];
    for (const [m, due] of list) this.access.link.send(this.id, m, due + this.access.offset);
  }

  /** Forget what has not gone out yet: only what still waits here (what is with the port goes out). */
  clear() { this.outbox = []; }
}

export class NativeAccess extends Listeners {
  /** A MIDIAccess on `link` (above), with the port list read. */
  static async open(link) {
    const a = new NativeAccess(link);
    link.onevent = (m) => a._event(m);
    await link.connect();
    await a._sync();
    link.onstate = (up) => { if (up) a._sync().catch(() => {}); else a._ports([]); };
    a.timer = setInterval(() => { a._clock(1).catch(() => {}); }, CLOCK_MS);
    a.timer.unref?.();
    return a;
  }

  constructor(link) {
    super();
    this.link = link;
    this.sysexEnabled = true;
    this.native = true;
    this.known = new Map(); // id -> port, those that are gone included: a device that comes back is the same port
    this.inputs = new Map();
    this.outputs = new Map();
    this.offset = 0; // the host's clock less performance.now()
    this.waiting = 0;
    this.onsenderror = null; // (port, error)
    this.onlost = null; // (port, error): a port in use could not be opened again
    this.retrying = null;
  }

  async _sync() { await this._clock(5); this._ports(await this.link.list()); }

  /** The host's clock against the page's: the quickest of `n` answers is the closest. */
  async _clock(n) {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const t0 = now();
      const host = await this.link.clock();
      const t1 = now();
      if (t1 - t0 < best) { best = t1 - t0; if (n > 1 || best < 5) this.offset = host - (t0 + t1) / 2; }
    }
  }

  _opening(p) {
    this.waiting++;
    const done = () => { this.waiting--; if (!this.waiting) { this._settled?.(); this._settled = null; this._settling = null; } };
    p.then(done, done);
    return p;
  }

  /** Resolves when no port is being opened. */
  settled() {
    if (!this.waiting) return Promise.resolve();
    this._settling ||= new Promise((r) => { this._settled = r; });
    return this._settling;
  }

  _event(m) {
    const port = this.known.get(m.id);
    if (m.ev === 'message') port?._fire('midimessage', { type: 'midimessage', data: m.data, timeStamp: m.time - this.offset, target: port });
    else if (m.ev === 'ports') this._ports(m.ports);
    else if (m.ev === 'senderror') { if (port?.isOpen) this.onsenderror?.(port, new Error(m.why)); } else if (m.ev === 'lost' && port) {
      port._lost(Object.assign(new Error(m.why), { code: m.code }));
      if (port._used()) this.onlost?.(port, port.failed.error);
    }
  }

  /** Ports in use that should be open and are not, though they are listed. */
  _lostPorts() { return [...this.inputs.values(), ...this.outputs.values()].filter((p) => p._used() && !p.isOpen && !p.opening && p.failed); }

  /** Try the lost ports again until none is left, the inputs first, without a word: 'link' says when they are back. */
  _retry() {
    if (this.retrying) return;
    this.retrying = setTimeout(async () => {
      const lost = this._lostPorts();
      for (const kind of ['input', 'output']) await Promise.all(lost.filter((p) => p.type === kind).map((p) => p.open().catch(() => {})));
      this.retrying = null;
      if (this._lostPorts().length) this._retry();
    }, RETRY_MS);
    this.retrying.unref?.();
  }

  _link() { this._fire('link', { type: 'link' }); }

  _ports(list) {
    const next = { in: new Map(), out: new Map() };
    const changed = [];
    for (const p of list) {
      let port = this.known.get(p.id);
      if (!port) { port = p.kind === 'in' ? new NativeInput(this, p, 'input') : new NativeOutput(this, p, 'output'); this.known.set(p.id, port); changed.push(port); } else if (port.state !== 'connected') { port.state = 'connected'; changed.push(port); }
      next[p.kind].set(p.id, port);
    }
    const back = changed.filter((p) => p._used());
    for (const port of [...this.inputs.values(), ...this.outputs.values()]) {
      if (next.in.has(port.id) || next.out.has(port.id)) continue;
      port.state = 'disconnected';
      port.isOpen = false;
      changed.push(port);
    }
    this.inputs = next.in;
    this.outputs = next.out;
    for (const p of back) p.open().catch((e) => this.onlost?.(p, e));
    for (const p of changed) { p._fire('statechange', { type: 'statechange', port: p }); this._fire('statechange', { type: 'statechange', port: p }); }
  }

  /** Read the system's port list again, and try again the ports in use that were busy. */
  async rescan() {
    this._ports(await this.link.rescan());
    const closed = [...this.inputs.values(), ...this.outputs.values()].filter((p) => p._used() && !p.isOpen && !p.opening);
    await Promise.all(closed.map((p) => p.open().catch((e) => this.onlost?.(p, e))));
  }
}

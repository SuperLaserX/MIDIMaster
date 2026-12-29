// One session per editor over a Twisted Electrons unit's own USB serial port (core/link/webserial.js): opening and closing, one
// question at a time, the copy of the unit kept before the first change, and the queue of changes. What the bytes mean and what
// is asked is the unit's own: twisted-electrons-hapines-link.js, twisted-electrons-deton8-link.js.
//
// about: { name, id: { vendorId, productId }, demo: () => serial, kind, notes }      the kind and notes of the copy
// A unit's class has: begin() asks what it is and reads it (throws when it is another one); first() fills the pages;
//   readAll() reads it again; copy() -> the bytes to keep; write(key, x) sends one change; look() watches it; feed(bytes)
import { Emitter } from '../../core/emitter.js';
import { toast } from '../../core/ui/dom.js';
import { SerialLink, SerialError, serialAvailable } from '../../core/link/webserial.js';

export { SerialError };
export const linkAvailable = () => serialAvailable();
export const stateText = (name) => ({ unsupported: 'Not available here: use Chrome, Edge or the desktop app.', idle: 'Not connected.', opening: 'Connecting…', open: 'Connected.', lost: 'The connection was lost. Connect again.', back: `The ${name} is there again. Click Connect.`, failed: 'Not connected.' });

export class Session extends Emitter {
  constructor(g, about, { serial = g?.demo ? about.demo() : globalThis.navigator?.serial, timeout = 1500, poll = 700, clicked } = {}) {
    super(); Object.assign(this, { g, about, timeout, poll, state: serialAvailable(serial) ? 'idle' : 'unsupported', why: '', kept: false, line: Promise.resolve(), wanted: null, todo: new Map() }); if (this.state === 'unsupported') return;
    this.port = new SerialLink({ units: [about.id], serial, ...(clicked || g?.demo ? { clicked: clicked ?? (() => true) } : {}) });
    this.port.on('data', (b) => this.feed(b)); this.port.on('state', (s) => { if (s === 'lost') { this.drop(); if (this.state !== 'opening') this.say('lost'); } }); this.port.on('back', () => { if (this.state === 'lost') this.say('back'); });
    this.off = g?.on?.('destroyed', () => this.dispose());
  }
  say(state, why = '') { this.state = state; this.why = why; this.emit('change', this); }
  get open() { return this.state === 'open'; }

  // ---------------------------------------------------------------- open and close
  connect() {
    if (this.open) return Promise.resolve(this); if (this.state === 'unsupported') return Promise.reject(new SerialError('unsupported', stateText('')[this.state]));
    return (this.connecting ??= (async () => {
      this.say('opening');
      try { await this.port.open(); this.line = Promise.resolve(); this.kept = false; await this.begin(); this.say('open'); } catch (err) { this.drop(); await this.port.close(); this.say('failed', err.code === 'none' ? '' : err.message); throw err; }
      if (this.g?.setObjectData) this.first(); if (this.poll) { this.timer = setInterval(() => { this.look(); }, this.poll); this.timer.unref?.(); }
      return this;
    })().finally(() => { this.connecting = null; }));
  }
  drop() { clearInterval(this.timer); this.todo.clear(); this.wanted?.no(new SerialError('lost', `The connection to the ${this.about.name} was lost.`)); this.wanted = null; }
  async disconnect() { await this.pumping; this.drop(); await this.port?.close(); if (this.state !== 'unsupported') this.say('idle'); }
  dispose() { this.off?.(); clearTimeout(this.drawn); this.drop(); this.state = 'unsupported'; return this.port?.dispose(); }
  /** After three questions in turn without an answer the port is given back. */
  async silence() { if ((this.silent = (this.silent ?? 0) + 1) < 3) return; this.drop(); await this.port.close(); this.say('failed', `The ${this.about.name} does not answer any more. Connect again.`); }

  // ---------------------------------------------------------------- one question at a time
  turn(f) { const run = this.line.then(f); this.line = run.catch(() => {}); return run; }
  /** Sends `bytes` and waits for hear(message) of the unit's class to call yes() or no(). */
  async talk(bytes, hear) {
    const { name } = this.about; if (this.port.state !== 'open') throw new SerialError('lost', `The ${name} is not connected.`); let timer;
    const done = new Promise((yes, no) => { timer = setTimeout(() => no(new SerialError('timeout', `The ${name} does not answer.`)), this.timeout); this.wanted = { no, bad: (t) => no(new SerialError('broken', `The ${name} sent ${t}.`)), hear: (m) => hear(m, yes, no) }; });
    done.catch(() => {}); try { await this.port.send(bytes); return await done; } finally { clearTimeout(timer); this.wanted = null; }
  }

  // ---------------------------------------------------------------- the pages
  /** What changed on the unit from `was` to `now` goes into a page; the page's own changes stay. */
  merge(key, was, now) { const d = this.g?.objectData?.[key]; let moved = false; if (d) for (let i = 0; i < was.length; i++) if (was[i] !== now[i] && d[i] === was[i]) { d[i] = now[i]; moved = true; } if (moved) this.redraw(key); }
  redraw(key) { (this.drawing ??= new Set()).add(key); this.drawn ??= setTimeout(() => { this.drawn = null; const keys = [...this.drawing]; this.drawing.clear(); for (const k of keys) this.g.emit?.('object', k); }, 80); }

  // ---------------------------------------------------------------- writing
  /** The copy made before the first change of a session. */
  guard() {
    if (this.kept || this.g?.demo) return Promise.resolve();
    return (this.keeping ??= (async () => {
      const lib = this.g?.host?.library; if (!lib) throw new Error('Nothing was sent: the copy of the unit cannot be kept here.');
      await this.readAll(); await lib.put({ device: this.g.entry.id, name: `Before the first change ${new Date().toLocaleString()}`, bytes: this.copy(), kind: this.about.kind, notes: this.about.notes }); this.kept = true;
    })().catch((err) => { throw err.code || /^Nothing/.test(err.message) ? err : new Error(`Nothing was sent: the copy of the unit was not kept (${err.message}).`); }).finally(() => { this.keeping = null; }));
  }
  put(key, x) { if (!this.open) return; this.todo.delete(key); this.todo.set(key, x); this.pumping ??= Promise.resolve().then(() => this.pump()).finally(() => { this.pumping = null; if (this.todo.size && this.open) this.put(...[...this.todo][0]); }); }
  async pump() {
    try { await this.guard(); while (this.todo.size && this.open) { const [key, x] = [...this.todo][0]; this.todo.delete(key); await this.write(key, x); } } catch (err) { this.todo.clear(); if (err.code !== 'lost') toast(`The ${this.about.name} did not take a change: ${err.message}`, 'warn', 6000); }
  }
}
/** linkOf(g): the session of an editor, made once; ready(g): the open one (a click may open the browser's chooser). */
export function sessions(Unit) {
  const links = new WeakMap(), linkOf = (g) => { let l = links.get(g); if (!l) { l = new Unit(g, g.serialForTest ?? {}); links.set(g, l); } return l; };
  return { linkOf, ready: async (g) => { const l = linkOf(g); if (!l.open) await l.connect(); return l; } };
}

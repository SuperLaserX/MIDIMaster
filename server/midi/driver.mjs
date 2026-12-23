// Native MIDI, the threads (worker.mjs): one lists the ports, each open port has its own. Used by
// hub.mjs, which tests run with a driver of their own.
import { Worker } from 'node:worker_threads';

const WORKER = new URL('./worker.mjs', import.meta.url);
const START_MS = 8000;
const REPLY_MS = 10000;

class Thread {
  constructor(onEvent) {
    this.pending = new Map();
    this.seq = 0;
    this.worker = new Worker(WORKER);
    this.worker.unref();
    this.dead = null;
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the MIDI module did not start')), START_MS);
      this.worker.on('message', (m) => {
        if (m.ev === 'ready') { clearTimeout(timer); resolve(); } else if (m.ev === 'failed') { clearTimeout(timer); reject(new Error(m.why)); } else if (m.re) {
          const p = this.pending.get(m.re);
          this.pending.delete(m.re);
          clearTimeout(p?.timer);
          if (m.error) p?.reject(Object.assign(new Error(m.error), { code: m.code })); else p?.resolve(m.value);
        } else onEvent(m);
      });
      const end = (e) => {
        clearTimeout(timer);
        this.dead = e;
        reject(e);
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(e); }
        this.pending.clear();
        this.onend?.(e);
      };
      this.worker.on('error', end);
      this.worker.on('exit', () => end(new Error('the MIDI thread ended')));
    });
    this.ready.catch(() => {});
  }

  post(m, transfer) { if (!this.dead) this.worker.postMessage(m, transfer); }

  async ask(m) {
    await this.ready;
    if (this.dead) throw this.dead;
    const re = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(re); reject(new Error('the MIDI system does not answer')); }, REPLY_MS);
      timer.unref?.();
      this.pending.set(re, { resolve, reject, timer });
      this.worker.postMessage({ ...m, re });
    });
  }

  end() { this.post({ op: 'end' }); }
}

export function createDriver() {
  const driver = { onlist: null, onmessage: null, onsenderror: null, ondead: null, onlost: null };
  const threads = new Map(); // key -> Thread
  let spare = null; // a thread kept for the next port
  const event = (m) => {
    if (m.ev === 'ports') driver.onlist?.(m.list);
    else if (m.ev === 'message') driver.onmessage?.(m.key, m.data, m.time);
    else if (m.ev === 'dead') driver.ondead?.(m.key, m);
    else if (m.ev === 'senderror') driver.onsenderror?.(m.key, m.why);
  };
  const main = new Thread(event);

  driver.list = () => main.ask({ op: 'list' });
  driver.watch = (on) => main.post({ op: 'watch', on });
  driver.open = async (kind, key, name, n) => {
    const t = spare && !spare.dead ? spare : new Thread(event);
    if (t === spare) spare = null;
    try { await t.ask({ op: 'open', kind, key, name, n }); } catch (e) { keep(t); throw e; }
    threads.set(key, t);
    t.onend = (e) => { if (threads.get(key) === t) { threads.delete(key); driver.onlost?.(key, e); } };
  };
  driver.probe = (kind, key, name, n) => main.ask({ op: 'probe', kind, key, name, n });
  driver.close = async (kind, key) => {
    const t = threads.get(key);
    threads.delete(key);
    if (!t) return;
    t.onend = null;
    await t.ask({ op: 'close', key });
    keep(t);
  };
  driver.send = (key, data, at, tag) => threads.get(key)?.post({ op: 'send', key, data, at, tag });
  driver.clear = (key, tag) => threads.get(key)?.post({ op: 'clear', key, tag });
  driver.stop = () => { for (const t of [main, spare, ...threads.values()]) t?.end(); threads.clear(); spare = null; };
  function keep(t) { if (spare && !spare.dead) t.end(); else spare = t; }
  return driver;
}

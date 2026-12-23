// Native MIDI, shared by the pages of this program: every MIDIMaster tab (local server) or window (desktop app) is a
// client. A port is open while a client uses it, once, whatever the number of clients: a port that Windows gives to one
// program at a time (opsix1, modwave1) works in several tabs. Only another program can make it "busy".
//
//   const hub = createMidiHub();
//   await hub.status()              -> {native: true} or {native: false, why}
//   const c = hub.connect(emit)     emit({ev: 'message', id, data, time} | {ev: 'ports', ports} | {ev: 'lost', id, code, why}
//                                        | {ev: 'senderror', id, why})
//
// A device switched off and on: most drivers take its ports off the list and put them back. Some leave them there
// (Korg's, for the microX): what was open is dead then, an output says so when something is sent, an input never does.
// So a failed output is opened afresh together with the inputs of its users, and what was to go out waits meanwhile.
// When it cannot be opened, its users hear 'lost' and open it again themselves.
////   c.list(), c.open(id), c.close(id), c.send(id, bytes, at), c.rescan(), c.end()
//
// Everything a client gives is checked here, for both hosts. Times are the host's clock (hostNow, ms).
import { MAX_MESSAGE, splitMessages } from '../../js/core/midi/native-wire.js';

export const hostNow = () => Number(process.hrtime.bigint()) / 1e6;
const MAX_AHEAD = 10 * 60 * 1000; // ms a message may be due from now
const IDLE_MS = 3000;
const CHECK_MS = 2000; // how often inputs in use are checked (checkInputs)
const ANSWER_MS = 20000; // a long dump is heard only when it is complete
const AGAIN_MS = 2000; // a port that fails again this soon after it was opened afresh is left to its users
const MAX_HELD = 10000;

const err = (code, text) => Object.assign(new Error(text), { code });
const isRealtime = (d) => d[0] >= 0xf8;

/** [{id, kind, name, n}] from the names in the system's order; n: its place among the ports of the same name. */
export function portsOf({ inputs = [], outputs = [] }) {
  const out = [];
  for (const [kind, list] of [['in', inputs], ['out', outputs]]) {
    const seen = new Map();
    for (const name of list) {
      const n = seen.get(name) || 0;
      seen.set(name, n + 1);
      out.push({ id: `${kind}:${n}:${name}`, kind, name, n });
    }
  }
  return out;
}

export function createMidiHub({ createDriver = () => import('./driver.mjs').then((m) => m.createDriver()), checkMs = process.platform === 'win32' ? CHECK_MS : 0 } = {}) {
  let driver = null;
  let starting = null;
  let ports = new Map(); // id -> {id, kind, name, n}
  // id -> {port, users: Set(client), open, error, work, again, reopen, lastAt (last send's time), heard,
  //        back, held: what a failed output did not send, what came since; failing, giveUp, cut, freshAt}
  const used = new Map();
  const dead = new Map(); // id of an output that failed -> ids of its users' inputs: opened afresh with it
  const clients = new Set();
  let seq = 0;
  let checking = null;

  const view = () => [...ports.values()].map(({ id, kind, name }) => ({ id, kind, name }));

  function start() {
    starting ||= (async () => {
      const d = await createDriver();
      setList(await d.list());
      d.onlist = (list) => { if (setList(list)) tellPorts(); };
      d.onmessage = (key, data, time) => {
        const rec = used.get(key);
        if (!rec) return;
        if (!isRealtime(data)) rec.heard = hostNow();
        for (const c of rec.users) c.emit({ ev: 'message', id: key, data, time });
      };
      d.onsenderror = (key, why) => { for (const c of used.get(key)?.users || []) c.emit({ ev: 'senderror', id: key, why }); };
      d.ondead = failed;
      d.onlost = (key) => { const rec = used.get(key); if (rec) { rec.open = false; settle(rec, true); } };
      driver = d;
      watch(clients.size > 0);
    })();
    return starting;
  }

  function watch(on) {
    driver?.watch(on);
    clearInterval(checking);
    checking = null;
    if (on && driver && checkMs) { checking = setInterval(checkInputs, checkMs); checking.unref?.(); }
  }

  /** An output's device is gone. items: what did not go out, in order; cut: a long message went in part. */
  function failed(key, { why = '', items = [], cut = false }) {
    const rec = used.get(key);
    if (!rec) return;
    rec.back.push(...items);
    if (cut) rec.cut = why || 'the message did not go out';
    if (rec.failing) return;
    rec.failing = true;
    rec.reopen = true;
    rec.giveUp = hostNow() - rec.freshAt < AGAIN_MS;
    rec.error = err('busy', why);
    const ins = dead.get(key) || new Set();
    for (const r of used.values()) if (r.port.kind === 'in' && [...r.users].some((c) => rec.users.has(c))) ins.add(r.port.id);
    dead.set(key, ins);
    settle(rec, true);
  }

  /**
   * An input whose device was switched off says nothing. Where the driver lets a port be opened twice (Korg's does),
   * opening it once more tells: that fails while the device is off. Other drivers refuse that always: no check then,
   * and what they do about a device that goes is to take its ports off the list.
   */
  let busyChecking = false;
  async function checkInputs() {
    if (busyChecking) return;
    busyChecking = true;
    try {
      for (const rec of [...used.values()]) {
        const { id, kind, name, n } = rec.port;
        const idle = () => rec.open && !rec.work && rec.users.size && hostNow() - rec.heard > IDLE_MS && !answerDue(rec);
        if (kind !== 'in' || rec.twice === false || !idle()) continue;
        const ok = await driver.probe(kind, id, name, n).then(() => true, () => false);
        if (used.get(id) !== rec || !idle()) continue;
        if (rec.twice === undefined) { rec.twice = ok; continue; }
        if (ok) continue;
        rec.error = err('busy', 'the port does not open');
        rec.reopen = true;
        rec.giveUp = true;
        settle(rec, true);
      }
    } finally { busyChecking = false; }
  }
  /** Something was sent by the input's users and nothing heard since: a dump may be coming in. */
  function answerDue(rec) {
    let sent = -Infinity;
    for (const r of used.values()) if (r.port.kind === 'out' && [...r.users].some((c) => rec.users.has(c))) sent = Math.max(sent, r.lastAt);
    return sent > rec.heard && hostNow() - sent < ANSWER_MS;
  }

  /** Take a new list; true when it differs. Ports in use that are gone are closed. */
  function setList(list) {
    const next = new Map(portsOf(list).map((p) => [p.id, p]));
    const same = next.size === ports.size && [...next.keys()].every((id, i) => id === [...ports.keys()][i]);
    ports = next;
    for (const id of dead.keys()) if (!ports.has(id)) dead.delete(id); // it comes back as a new port
    if (!same && driver) for (const rec of used.values()) if (!ports.has(rec.port.id)) settle(rec);
    return !same;
  }
  const tellPorts = () => { const list = view(); for (const c of clients) c.emit({ ev: 'ports', ports: list }); };

  /** Bring a port to what its users need: open or closed, one step at a time. tell: its users hear of a failure. */
  function settle(rec, tell = false) {
    rec.again = true;
    rec.tell ||= tell;
    rec.work ||= (async () => {
      await null; // rec.work is set before the first step
      const { id, kind, name, n } = rec.port;
      while (rec.again) {
        rec.again = false;
        const want = rec.users.size > 0 && ports.has(id);
        if (rec.open && (!want || rec.reopen)) { rec.open = false; await driver.close(kind, id).catch(() => {}); }
        rec.reopen = false;
        if (rec.giveUp) { rec.giveUp = false; continue; }
        if (want && !rec.open) {
          try {
            const ins = [...(dead.get(id) || [])].map((x) => used.get(x)).filter((r) => r?.users.size);
            if (ins.length) {
              await driver.probe(kind, id, name, n); // still off: the inputs are left alone
              await Promise.all(ins.map((r) => { r.reopen = true; return settle(r, true); }));
            }
            await driver.open(kind, id, name, n);
            if (dead.delete(id)) rec.freshAt = hostNow();
            Object.assign(rec, { open: true, error: null, twice: undefined });
          } catch (e) { rec.error = e; }
        }
      }
      rec.work = null;
      if (!ports.has(id)) rec.users.clear(); // gone: the pages see it in the list, and open it again when it is back
      const lost = rec.users.size > 0 && !rec.open;
      const wait = [...rec.back, ...rec.held];
      rec.back = [];
      rec.held = [];
      if (rec.open) {
        for (const m of wait) driver.send(id, m.data, m.at, m.tag);
        if (rec.cut) for (const c of rec.users) c.emit({ ev: 'senderror', id, why: rec.cut });
      }
      rec.cut = '';
      rec.failing = false;
      if (lost && rec.tell) for (const c of rec.users) c.emit({ ev: 'lost', id, code: rec.error?.code || 'failed', why: String(rec.error?.message || '') });
      if (lost) rec.users.clear();
      rec.tell = false;
      if (!rec.users.size && !rec.open && used.get(id) === rec && !rec.work) used.delete(id);
    })();
    return rec.work;
  }

  function connect(emit) {
    const client = { emit, tag: ++seq };
    clients.add(client);
    if (clients.size === 1) watch(true);
    const known = (id) => {
      if (typeof id !== 'string' || id.length > 1000) throw err('refused', 'not a port');
      return ports.get(id);
    };
    const leave = (rec) => {
      if (!rec.users.delete(client)) return;
      if (rec.port.kind === 'out') {
        driver?.clear(rec.port.id, client.tag);
        for (const k of ['back', 'held']) rec[k] = rec[k].filter((m) => m.tag !== client.tag);
      }
      settle(rec);
    };
    return {
      async list() { await start(); return view(); },
      async open(id) {
        await start();
        const port = known(id);
        if (!port) throw err('missing', 'the port is not connected');
        if (!clients.has(client)) throw err('refused', 'closed');
        const rec = used.get(id) || { port, users: new Set(), open: false, lastAt: 0, heard: -Infinity, back: [], held: [], failing: false, freshAt: -Infinity };
        used.set(id, rec);
        rec.users.add(client);
        if (!rec.open || rec.work) await settle(rec);
        if (!rec.users.has(client) || !rec.open) throw err(rec.error?.code || 'missing', String(rec.error?.message || 'the port is not connected'));
      },
      close(id) { known(id); const rec = used.get(id); if (rec) leave(rec); },
      send(id, data, at = 0) {
        known(id);
        const rec = used.get(id);
        if (!(data instanceof Uint8Array) || !data.length || data.length > MAX_MESSAGE) throw err('refused', 'not a MIDI message');
        const due = Number(at) || 0;
        if (!Number.isFinite(due) || due > hostNow() + MAX_AHEAD) throw err('refused', 'not a time');
        if (rec?.port.kind !== 'out' || !rec.users.has(client) || (!rec.open && !rec.work)) throw err('missing', 'the port is not open');
        const list = splitMessages(data);
        if (rec.failing || !rec.open) { // being opened afresh: it waits, in order
          if (rec.held.length + list.length > MAX_HELD) throw err('refused', 'too many messages are waiting');
          for (const m of list) rec.held.push({ data: m, at: due, tag: client.tag });
        } else for (const m of list) driver.send(id, m, due, client.tag);
        if (!isRealtime(data)) rec.lastAt = Math.max(rec.lastAt, due, hostNow());
      },
      /** Read the system's list again. Ports in use are opened afresh (a device switched off and on can leave a port that
       *  looks open and is dead), but for an input that has just been heard and an output with messages still to go. */
      async rescan() {
        await start();
        const changed = setList(await driver.list());
        const t = hostNow();
        const stale = [...used.values()].filter((r) => r.open && (r.port.kind === 'in' ? t - r.heard > IDLE_MS : r.lastAt <= t));
        await Promise.all(stale.map((r) => { r.reopen = true; return settle(r, true); }));
        if (changed) tellPorts();
        return view();
      },
      end() {
        if (!clients.delete(client)) return;
        for (const rec of [...used.values()]) leave(rec);
        if (!clients.size) watch(false);
      },
    };
  }

  return {
    connect,
    status: () => start().then(() => ({ native: true }), (e) => ({ native: false, why: String(e?.message || e) })),
    stop: () => { clients.clear(); used.clear(); clearInterval(checking); driver?.stop(); },
  };
}

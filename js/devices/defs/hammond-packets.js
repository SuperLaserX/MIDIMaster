// Hammond organs of the XK-1c / SK family: their SysEx messages and the dump transfer, for one model number each.
// F0 55 device 10 model operation ... F7; data travels in packets of 64 bytes as 128 hexadecimal digits, each one acknowledged.
// From the program of the XK-1c, run in an emulator (docs/devices/hammond-xk1c.md).

export const BLOCK = 64, PACKET_LENGTH = 139;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const OP = { NRPN: 2, DATA: 0x11, ASK: 0x12, SET: 0x13, ACK: 0x14 };
const TAKEN = 0, REFUSED = 6; // never anything but "taken" to the unit: on 5 it sends bytes from behind the dump, on 6 it starts anew
const digit = (v) => (v < 10 ? 48 + v : 55 + v), valOf = (c) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : -1);
export const packetsIn = (size) => Math.ceil(size / BLOCK);
export const same = (a, b) => a?.length === b?.length && a.every((x, i) => x === b[i]);

/** kinds: {number: {size, name, packets?}}. */
export function hammondMessages({ name, model, kinds }) {
  const msg = (dev, ...x) => Uint8Array.from([0xf0, 0x55, dev & 127, 0x10, model, ...x, 0xf7]);
  const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x55 && b[3] === 0x10 && b[4] === model;
  const isPacket = (b) => isOwn(b) && b[5] === OP.DATA && b.length === PACKET_LENGTH;
  const isAck = (b) => isOwn(b) && b[5] === OP.ACK && b.length === 11;
  const packet = (dev, kind, n, data) => {
    const out = [];
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) for (const v of [(data[i] ?? 0) >> 4, (data[i] ?? 0) & 15]) { const c = digit(v); out.push(c); sum ^= c; }
    return msg(dev, OP.DATA, kind, n >> 7, n & 127, ...out, sum);
  };
  /** {kind, n, data}; data is null when the packet is damaged. */
  const parse = (b) => {
    const data = new Uint8Array(BLOCK);
    let sum = 0, ok = true;
    for (let i = 0; i < 128; i++) { const c = b[9 + i], v = valOf(c); sum ^= c; if (v < 0) ok = false; data[i >> 1] |= (i & 1 ? v : v << 4) & 255; }
    return { kind: b[6], n: (b[7] << 7) | b[8], data: ok && sum === b[137] ? data : null };
  };
  const count = (kind) => kinds[kind]?.packets ?? packetsIn(kinds[kind]?.size ?? 0);
  const dump = (dev, kind, d) => upTo(count(kind)).map((n) => packet(dev, kind, n, d.subarray(n * BLOCK, (n + 1) * BLOCK)));
  /** The dumps found whole in a list of messages: {kind: bytes}. */
  const dumpsOf = (msgs) => {
    const got = {}, out = {};
    for (const m of msgs) { if (!isPacket(m)) continue; const p = parse(m); if (p.data && kinds[p.kind]) (got[p.kind] ??= new Map()).set(p.n, p.data); }
    for (const [k, map] of Object.entries(got)) {
      const n = count(k);
      if (upTo(n).some((i) => !map.has(i))) continue;
      const d = new Uint8Array(n * BLOCK);
      map.forEach((x, i) => { if (i < n) d.set(x, i * BLOCK); });
      out[k] = d.slice(0, kinds[k].size);
    }
    return out;
  };
  const describe = (b) => {
    if (!isOwn(b)) return null;
    const kind = kinds[b[6]]?.name ?? 'data';
    if (isPacket(b)) { const p = parse(b); return `${name} ${kind}, packet ${p.n + 1} of ${count(p.kind)}${p.data ? '' : ' (damaged)'}`; }
    if (isAck(b)) return `${name} ${{ 0: 'packet taken', 5: 'check digit wrong', 6: 'stopped or refused' }[b[7]] ?? 'answer'}`;
    if (b[5] === OP.ASK) return `${name} request: ${kind}`;
    if (b[5] === OP.SET) return `${name} value change`;
    if (b[5] === OP.NRPN) return `${name} NRPN ${b[6] ? 'on' : 'off'}`;
    return `${name} SysEx`;
  };
  return {
    name, model, kinds, isOwn, isPacket, isAck, packet, parse, dump, dumpsOf, count, describe,
    ask: (dev, kind) => msg(dev, OP.ASK, kind),
    isAsk: (b) => isOwn(b) && b[5] === OP.ASK, isSet: (b) => isOwn(b) && b[5] === OP.SET,
    ack: (dev, kind, n, status = TAKEN) => msg(dev, OP.ACK, kind, status, n >> 7, n & 127),
    parseAck: (b) => ({ kind: b[6], status: b[7], n: (b[8] << 7) | b[9] }),
    /** One value of what plays now, by address. */
    set: (dev, a, b, c, ...data) => msg(dev, OP.SET, a, b, c, ...data.map((v) => v & 127)),
  };
}

const states = new WeakMap();
/** What is known of a unit: kept by its loadedKeys (g and ctx both have it). */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  let s = states.get(key);
  if (!s) states.set(key, s = { got: {}, reader: null, acks: null, chain: Promise.resolve(), api: null, stale: false, parts: {}, nrpn: {} });
  return s;
}
/** Waiting and the time of day: an emulated unit brings its own (g.sleep, g.clock), so its speed does not count. */
export const rest = (g, ms) => (g?.sleep ? g.sleep(ms) : new Promise((r) => setTimeout(r, ms)));
const clock = (g) => g?.clock?.() ?? Date.now();
const FIRST = 4000, NEXT = 1500, SETTLE = 200;
const patience = (g) => g.patience ?? 1; // an emulated unit may run slower than a real one

/** Reading and storing, one transfer at a time. unsafeFrom(kind): packets from this number on are never sent. */
export function hammondLink(M, { unsafeFrom = () => Infinity, receiveOff }) {
  /** The word for a packet that arrived: from the read that is on, else "taken" (a dump started on the unit). */
  const answer = (raw, ctx) => {
    if (!M.isPacket(raw)) return null;
    const st = stateOf(ctx), p = M.parse(raw);
    if (st.reader) return st.reader(p);
    if (st.acks || raw[2] !== (ctx.deviceId & 127)) return null; // our own packet coming back
    return M.ack(ctx.deviceId, p.kind, p.n);
  };
  const inTurn = (st, f) => { const p = st.chain.then(f, f); st.chain = p.catch(() => {}); return p; };
  /** A dump the unit sends on its own behind another one: heard to its end before anything else is asked. */
  function after(st, api, kind) {
    const all = M.count(kind), mem = new Uint8Array(all * BLOCK), { g } = api;
    let at = 0;
    const p = new Promise((resolve) => {
      const over = (d) => { clearTimeout(timer); st.reader = null; if (d) known(api, kind, d); resolve(); };
      let timer = setTimeout(over, NEXT * patience(g));
      st.reader = (x) => {
        if (x.kind === kind && x.data && x.n < all) { mem.set(x.data, x.n * BLOCK); at++; clearTimeout(timer); timer = setTimeout(over, NEXT * patience(g)); if (x.n === all - 1) over(at >= all ? mem.slice(0, M.kinds[kind].size) : null); }
        return M.ack(g.ctx.deviceId, x.kind, x.n);
      };
    });
    st.tail = p;
  }
  /** One dump, from its first packet to its last: these units go on with a dump whatever they are told, so a bad one is heard to its end too. */
  function transfer(api, kind, label) {
    const { g } = api, st = stateOf(g), dev = g.ctx.deviceId, all = M.count(kind), long = all > 60;
    if (g.job) return Promise.reject(new Error(`Wait until ${g.job.title || 'the dump'} is over.`));
    if (!g.transport?.on) return Promise.reject(new Error('No MIDI input is open.'));
    return new Promise((resolve, reject) => {
      let at = 0, timer = null, bad = false;
      const mem = new Uint8Array(all * BLOCK);
      const end = (err) => { clearTimeout(timer); st.reader = null; if (long) g.setBusy?.(0); if (err) reject(err); else resolve(mem.slice(0, M.kinds[kind].size)); };
      const damaged = () => new Error('The data arrived damaged. Try again.');
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(bad ? damaged() : new Error(at ? `The ${M.name} stopped sending. Try again.` : `No answer from the ${M.name}. Check its device ID and the ports.`)), ms * patience(g)); };
      st.reader = (p) => {
        if (p.kind === kind && !(at && p.n === at - 1)) { // else: another dump, or a packet sent twice
          if (!p.data || p.n !== at) bad = true; else if (!bad) mem.set(p.data, at * BLOCK);
          at = p.n + 1;
          if (at >= all) {
            end(bad ? damaged() : null);
            if (M.follow?.[kind] && !bad) after(st, api, M.follow[kind]);
            return M.ack(dev, kind, p.n);
          }
          if (long && at % 16 === 0) g.setBusy?.(1, `${label} ${Math.round(100 * at / all)}%`);
        }
        wait(NEXT);
        return M.ack(dev, p.kind, p.n);
      };
      wait(FIRST);
      if (long) g.setBusy?.(1, label);
      g.client.send(M.ask(dev, kind)).catch(end);
    });
  }
  const settle = async (api, st) => { const left = (st.changed || 0) + SETTLE - clock(api.g); if (left > 0 && !api.g.demo) await rest(api.g, left); };
  /** A dump, shared by all who ask within `age` ms, unless fresh. */
  function read(api, kind, { fresh = false, age = 3000, label = `Reading the ${M.name}` } = {}) {
    const st = stateOf(api.g), had = st.got[kind];
    st.api = api;
    if (had && !fresh && (!had.at || clock(api.g) - had.at < age)) return had.p;
    const now = { at: 0 };
    now.p = inTurn(st, async () => { await st.tail; await settle(api, st); return transfer(api, kind, label); });
    now.p.then(() => { now.at = clock(api.g); }, () => { if (st.got[kind] === now) delete st.got[kind]; });
    st.got[kind] = now;
    return now.p;
  }
  /** What a dump holds is known without reading it (just written by us). */
  const known = (api, kind, d) => { stateOf(api.g).got[kind] = { at: clock(api.g), p: Promise.resolve(d) }; };
  async function put(api, kind, n, data) {
    const { g } = api, st = stateOf(g), dev = g.ctx.deviceId;
    if (n >= unsafeFrom(kind)) throw new Error('This part of the memory cannot be written safely. Nothing was sent.');
    for (let tries = 0; tries < 3; tries++) {
      const status = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { st.acks = () => {}; resolve(null); }, 2500 * patience(g));
        st.acks = (a) => { if (a.kind === kind && (a.n === n || a.status)) { clearTimeout(timer); resolve(a.status); } };
        g.client.send(M.packet(dev, kind, n, data)).catch(reject);
      });
      if (status === TAKEN) return;
      if (status === REFUSED) throw new Error(receiveOff);
    }
    throw new Error(`The ${M.name} did not take the data. Try again.`);
  }
  /** Packets [n, 64 bytes], each until the unit has taken it. */
  async function send(api, kind, packets, label = 'Storing') {
    const { g } = api, st = stateOf(g);
    await st.tail;
    const off = g.transport.on('sysex', (raw) => { if (M.isAck(raw)) st.acks?.(M.parseAck(raw)); });
    st.acks = () => {};
    try {
      for (const [i, [n, d]] of packets.entries()) { if (packets.length > 8 && i % 8 === 0) g.setBusy?.(1, `${label} ${Math.round(100 * i / packets.length)}%`); await put(api, kind, n, d); }
      if (!g.demo) await rest(g, 200);
    } finally { off?.(); st.acks = null; if (packets.length > 8) g.setBusy?.(0); delete st.got[kind]; }
  }
  /** Writes pieces ([{at, bytes}]) of a dump of this kind over what `now` holds, only the packets that change; returns the new bytes. */
  async function writePieces(api, kind, now, pieces) {
    const next = Uint8Array.from(now);
    for (const p of pieces) next.set(p.bytes, p.at);
    const list = upTo(packetsIn(next.length)).map((n) => [n, next.subarray(n * BLOCK, (n + 1) * BLOCK)]).filter(([n, d]) => !same(d, now.subarray(n * BLOCK, (n + 1) * BLOCK)));
    if (list.some(([n]) => n >= unsafeFrom(kind))) throw new Error('This part of the memory cannot be written safely. Nothing was sent.');
    await send(api, kind, list);
    known(api, kind, next);
    return next;
  }
  /** A change was sent to the unit: what was read of its present state no longer holds. */
  const touched = (ctx) => { const st = stateOf(ctx); for (const k of Object.keys(st.got)) if (k !== '2') delete st.got[k]; st.changed = clock(st.api?.g); };
  return { answer, read, known, send, writePieces, touched, inTurn };
}

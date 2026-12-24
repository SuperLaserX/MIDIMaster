// Hammond XK-3c: reading and storing over MIDI, one transfer at a time (docs/devices/hammond-xk3c.md).
//
// The unit knows one request, its whole setup: 717 blocks, 50 seconds. Each block waits for our word (def.answer gives it),
// and that word can also send the unit to the last 46 blocks: what plays now, in 4 seconds. The request makes the unit keep
// what plays now in its setup, so nothing is lost when a store loads it again.
// A store is block 0, the changed blocks and the last one, which makes the unit write its flash memory.
import * as M from './hammond-xk3c-memory.js';

const states = new WeakMap();
/** What is known of a unit: kept by its loadedKeys (g and ctx both have it). */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  let s = states.get(key);
  if (!s) states.set(key, s = { copy: new Uint8Array(M.SIZE), known: new Uint8Array(M.BLOCKS), reader: null, acks: null, chain: Promise.resolve(), now: null, api: null, stale: false, parts: {}, nrpn: {} });
  return s;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SETTLE = 400, LATE = 4; // asked while it still works on a change (1/8 s), the unit runs up to 3 blocks ahead of our words
const FIRST = 8000, NEXT = 2000; // the unit writes its flash memory before the first block, and after the last one it takes
const firstOf = (at) => at >> 6, lastOf = (at, n) => (at + n - 1) >> 6;
export const knows = (st, at, n) => { for (let b = firstOf(at); b <= lastOf(at, n); b++) if (!st.known[b]) return false; return true; };
/** Reading from the start up to here takes about so long. */
export const secondsTo = (at) => Math.max(5, Math.ceil((firstOf(at) * 0.07 + 4) / 5) * 5);

/** The word for a block that arrived: from the read that is on, else "taken" (a dump the user started on the unit). */
export function answer(raw, ctx) {
  if (!M.isBlock(raw)) return null;
  const st = stateOf(ctx), b = M.parseBlock(raw);
  if (st.reader) return st.reader(b);
  if (st.acks || raw[2] !== (ctx.deviceId & 127)) return null; // our own block coming back
  return M.ack(ctx.deviceId, b.kind, b.n);
}

/** The blocks `want` (in order: from 0 up, then the unit may jump), or an error; what arrived is in the copy. */
function transfer(api, want, label) {
  const { g } = api, st = stateOf(g), dev = g.ctx.deviceId;
  if (g.job) return Promise.reject(new Error(`Wait until ${g.job.title || 'the dump'} is over.`));
  if (!g.transport?.on) return Promise.reject(new Error('No MIDI input is open.'));
  return new Promise((resolve, reject) => {
    let at = 0, timer = null, late = 0;
    const mem = Uint8Array.from(st.copy);
    const end = (err) => { clearTimeout(timer); st.reader = null; if (want.length > 60) g.setBusy?.(0); if (err) reject(err); else resolve(mem); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(new Error(at ? 'The XK-3c stopped sending. Try again.' : 'No answer from the XK-3c. Check its device ID and the ports.')), ms); };
    st.reader = (b) => {
      if (b.kind !== M.KIND.SETUP) return M.ack(dev, b.kind, b.n);
      if (at && b.n === want[at - 1]) return null; // sent twice: our word was late
      // after a jump: blocks it sent before it came to that word. They need no word of their own
      if (at && want[at] !== want[at - 1] + 1 && b.data && b.n === want[at - 1] + late + 1 && late < LATE) { late++; wait(NEXT); return null; }
      if (!b.data || b.n !== want[at]) {
        end(Object.assign(new Error('The data arrived damaged. Try again.'), { moved: !!b.data }));
        return M.cancel(dev, b.n);
      }
      mem.set(b.data.subarray(0, Math.min(M.BLOCK, M.SIZE - b.n * M.BLOCK)), b.n * M.BLOCK);
      at++; late = 0;
      if (at === want.length) {
        st.copy = mem; for (const n of want) st.known[n] = 1;
        end();
        return b.n === M.LAST ? M.ack(dev, b.kind, b.n) : M.cancel(dev, b.n);
      }
      if (want.length > 60 && at % 16 === 0) g.setBusy?.(1, `${label} ${Math.round(100 * at / want.length)}%`);
      wait(NEXT);
      return want[at] === b.n + 1 ? M.ack(dev, b.kind, b.n) : M.jump(dev, want[at]);
    };
    wait(FIRST);
    if (want.length > 60) g.setBusy?.(1, label);
    g.client.send(M.askSetup(dev)).catch(end);
  });
}
/** One after the other. */
const inTurn = (st, f) => { const p = st.chain.then(f, f); st.chain = p.catch(() => {}); return p; };
const tailFrom = (n) => M.upTo(M.BLOCKS - n).map((i) => n + i);
async function readBlocks(api, upto, tail, label) {
  const st = stateOf(api.g), rest = (st.changed || 0) + SETTLE - Date.now();
  st.api = api;
  if (rest > 0 && !api.g.demo) await sleep(rest);
  const whole = upto >= M.JUMP_BASE - 1 || st.noJump;
  const want = whole ? M.upTo(M.BLOCKS) : [...M.upTo(upto + 1), ...tailFrom(tail)];
  try { return await transfer(api, want, label); } catch (err) {
    if (!err.moved || whole) throw err;
    st.noJump = true; // another OS that does send the block asked for, not the one we mean: read everything
    await sleep(700);
    return transfer(api, M.upTo(M.BLOCKS), label);
  }
}

/** What plays now, with the settings: shared by all who ask within three seconds. */
export function readNow(api, fresh = false) {
  const st = stateOf(api.g);
  if (st.now && !fresh && (!st.now.at || Date.now() - st.now.at < 3000)) return st.now.p;
  const now = { at: 0 };
  now.p = inTurn(st, () => readBlocks(api, 0, M.CURRENT, 'Reading the XK-3c')).then((m) => { now.at = Date.now(); st.stale = false; api.g.emit?.('badge', 'preset'); return m; });
  now.p.catch(() => { if (st.now === now) st.now = null; });
  st.now = now;
  return now.p;
}
/** The whole setup. */
export const readAll = (api) => { const st = stateOf(api.g); return inTurn(st, () => readBlocks(api, M.LAST, 0, 'Reading the whole setup')).then((m) => { namesKnown(api.g); return m; }); };
/** A stored piece: from the copy, or read (with everything before it). */
export function readPiece(api, at, n, fresh = false) {
  const st = stateOf(api.g);
  return inTurn(st, async () => {
    if (!fresh && knows(st, at, n)) return st.copy;
    const m = await readBlocks(api, lastOf(at, n), M.LAST, 'Reading the stored presets');
    namesKnown(api.g);
    return m;
  });
}
export const namesKnown = (g) => { for (const key of ['preset', 'bank', 'cabinet', 'wheels']) g.emit?.('names', key); };

/** One block, until the unit has taken it. */
async function put(api, n, data) {
  const { g } = api, st = stateOf(g), dev = g.ctx.deviceId;
  for (let tries = 0; tries < 3; tries++) {
    const status = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { st.acks = () => {}; resolve(null); }, n === M.LAST ? 12000 : 2500);
      st.acks = (a) => { if (a.kind === M.KIND.SETUP && (a.n === n || a.status)) { clearTimeout(timer); resolve(a.status); } };
      g.client.send(M.block(dev, M.KIND.SETUP, n, data)).catch(reject);
    });
    if (status === 0) return;
    if (status === 6) throw new Error('The XK-3c takes no dumps now. Set RECV.DUMP to ON (menu MIDI, page MAST ID), then store again.');
  }
  throw new Error('The XK-3c did not take the data. Nothing new is stored; switch it off and on, then store again.');
}
async function send(api, mem, blocks) {
  const { g } = api, st = stateOf(g);
  const off = g.transport.on('sysex', (raw) => { if (M.isAck(raw)) st.acks?.(M.parseAck(raw)); });
  st.acks = () => {};
  try {
    for (const [i, n] of blocks.entries()) {
      if (i % 8 === 0) g.setBusy?.(1, `Storing ${Math.round(100 * i / blocks.length)}%`);
      await put(api, n, mem.subarray(n * M.BLOCK, (n + 1) * M.BLOCK));
    }
    st.copy = Uint8Array.from(mem); st.now = null;
    await sleep(g.demo ? 0 : 600); // it loads its state again
  } finally { off?.(); st.acks = null; g.setBusy?.(0); }
}
/** Store pieces ([{at, bytes}]) and leave everything else: read first, and write nothing when that fails. */
export function storePieces(api, pieces) {
  const st = stateOf(api.g);
  return inTurn(st, async () => {
    const upto = Math.max(...pieces.map((p) => lastOf(p.at, p.bytes.length)));
    // stores one after the other: what was read or written seconds ago, with no change sent since, still holds
    const recent = st.written && Date.now() - st.written < 10000 && st.known.subarray(0, upto + 1).every(Boolean);
    const now = recent ? st.copy : await readBlocks(api, upto, M.LAST, 'Reading before the store');
    if (!M.isMemory(now)) throw new Error('The setup read is not an XK-3c setup. Nothing was stored.');
    const next = Uint8Array.from(now);
    for (const p of pieces) next.set(p.bytes, p.at);
    const changed = M.upTo(upto + 1).filter((n) => n && !M.same(next.subarray(n * M.BLOCK, (n + 1) * M.BLOCK), now.subarray(n * M.BLOCK, (n + 1) * M.BLOCK)));
    if (!recent) await sleep(api.g.demo ? 0 : 300);
    await send(api, next, [0, ...changed, M.LAST]);
    st.written = Date.now();
    namesKnown(api.g);
    return true;
  });
}
/** Replace the whole setup; what it was is kept for Put back. */
export function storeAll(api, mem) {
  const st = stateOf(api.g);
  return inTurn(st, async () => {
    if (!M.isMemory(mem)) throw new Error('This is not an XK-3c setup.');
    const now = await readBlocks(api, M.LAST, 0, 'Reading before the store');
    st.before = Uint8Array.from(now);
    await sleep(api.g.demo ? 0 : 300);
    await send(api, mem, M.upTo(M.BLOCKS));
    st.known.fill(1);
    namesKnown(api.g);
    return true;
  });
}
/** A change was sent to the unit: what was read of its present state no longer holds. */
export const touched = (ctx) => { const st = stateOf(ctx); st.now = null; st.written = 0; st.changed = Date.now(); };

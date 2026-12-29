// User units of the logue SDK 2 over SysEx (NTS-1 mkII, NTS-3): read, saved, loaded, cleared. The units themselves: korg-logue-units2.js; the page: korg-logue-page.js.
// Messages from Korg's MIDI implementation; how a unit is cut into packets, which it leaves out, from tools that were used with the unit:
//   19 module slot -> 49 module slot, then 0 and the head of the unit, packed; nothing after the slot: empty
//   1A module slot -> 4A module slot packet last, then packed: size (4), check sum (4), the unit; the check sum 0: none was made
//   4A in the same form with at most 2048 bytes a packet, each one answered: 23 done, 24 busy, 26 + n refused
//   1B module slot clears one slot. 1D (clear all of a kind) and 1E (swap) are never sent.
// These units run what is loaded: so everything is checked first, the old unit is kept, and what was written is read back.
import { pack, unpack } from './korg-ms2000.js';
import { KINDS, unitsOf } from './korg-prologue-units.js';
import { crc32, keptText, keptWhere, kindOf, slotLabel } from './korg-logue-units.js';
import { MODULES, PLATFORMS, headOf2, makeUnit2, readUnit2, refused2 } from './korg-logue-units2.js';

export const SLOT = 0x19, UNIT = 0x1a, CLEAR = 0x1b, LOAD = 0x4a, PACKET = 2048;
const DONE = 0x23, BUSY = 0x24, upTo = (n) => Array.from({ length: n }, (_, i) => i), pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0, le32 = (v) => [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24], equal = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const WHY = { 0x24: 'it is busy', 0x26: 'the message was not understood', 0x27: 'its size is wrong', 0x28: 'it arrived damaged', 0x29: 'it is for another unit', 0x2a: 'it needs another system', 0x2b: 'it is too big in memory', 0x2c: 'it is for another kind of slot', 0x2d: 'there is no such slot', 0x2e: 'the file is not right', 0x2f: 'it could not write it' };
/** The packets of a unit, as they are sent: [module, slot, packet, last, ...packed]. */
export const packetsOf = (module, slot, u) => { const d = Uint8Array.from([...le32(u.length), ...le32(crc32(u)), ...u]), last = Math.floor((d.length - 1) / PACKET); return upTo(last + 1).map((i) => [module, slot, i, last, ...pack(d.slice(i * PACKET, (i + 1) * PACKET))]); };

/** T: { name, product, P (of PLATFORMS), message(channel, fn, ...x), slotOf(head): what is kept of a slot, inTurn, kinds: as KINDS, slotLabel(module, slot) }. The same functions as logueUnits (korg-logue-units.js), and clearUnit. */
export function logueUnits2(T) {
  const { name: NAME, product, P, message, slotOf, inTurn = (run) => run(), kinds = KINDS, slotLabel: labelOf = slotLabel } = T, FILE = P.file, slotsOf = (module) => Object.values(kinds).find((k) => k.module === module)?.slots ?? 0;
  const mine = (raw, fn) => raw?.[0] === 0xf0 && raw[1] === 0x42 && raw[3] === 0 && raw[4] === 1 && raw[5] === product && raw[raw.length - 1] === 0xf7 && (fn === undefined || raw[6] === fn);
  const status = (raw) => (mine(raw) && raw.length === 8 && raw[6] >= DONE && raw[6] <= 0x2f ? raw[6] : null);
  const nameOf = (u) => readUnit2(u, P)?.head.name ?? '(no name)', headOf = (u) => readUnit2(u, P)?.head ?? { name: '(no name)' };
  /** One question; a busy unit is asked again. take(raw) -> true when the answer is whole. */
  async function ask(g, bytes, take, timeout) {
    for (let k = 0; ; k++) {
      let no = null; await g.client.request(bytes, { timeout, match: (_m, raw) => { no = status(raw); return no !== null || take(Uint8Array.from(raw)); } });
      if (no === null) return; if (no !== BUSY || k > 3) throw new Error(`The ${NAME} did not answer: ${WHY[no] ?? no.toString(16)}.`); await pause(200);
    }
  }
  /** What is in every slot, kept in the settings of the device. */
  const readNames = (g, channel) => inTurn(async () => {
    const found = {};
    try {
      for (const [kind, k] of Object.entries(kinds)) {
        found[kind] = {};
        for (const slot of upTo(k.slots)) {
          if (g.destroyed) return null; g.setBusy?.(1, `Reading the user ${k.label}: ${slot + 1}`);
          let body = null; await ask(g, message(channel, SLOT, k.module, slot), (r) => { if (!mine(r, 0x49) || r[7] !== k.module || r[8] !== slot) return false; body = r.subarray(10, -1); return true; }, 2500);
          const h = body?.length ? Uint8Array.from(unpack(body)) : null; if (h?.length >= 32) found[kind][slot] = slotOf(h);
        }
      }
    } finally { g.setBusy?.(0); }
    g.host.device.update({ logueUnits: found }); return found;
  });
  const partly = (module, slot) => new Error(`${labelOf(module, slot)} did not arrive whole. Read it again.`);
  /** One whole unit; null: the slot is empty. Damaged on the way: an error. */
  const readUnit = (g, channel, module, slot) => inTurn(async () => {
    const got = new Map(); let last = null, empty = false;
    await ask(g, message(channel, UNIT, module, slot), (r) => {
      if (!mine(r, LOAD) || r[7] !== module || r[8] !== slot) return false; if (r.length < 13) { empty = true; return true; }
      last = r[10]; got.set(r[9], unpack(r.subarray(11, -1))); return got.size === last + 1;
    }, 32000);
    if (empty) return null; const d = Uint8Array.from(upTo(last + 1).flatMap((i) => [...(got.get(i) ?? [])])); if (d.length < 8) throw partly(module, slot);
    const size = u32(d, 0), sum = u32(d, 4); if (!size) return null; const u = d.slice(8, 8 + size); if (u.length !== size || (sum && crc32(u) !== sum)) throw partly(module, slot); return u;
  });
  const clean = (t) => t.replace(/["*/:<>?\\|]/g, '_').trim() || 'unit', fileOf = (u) => ({ name: clean(nameOf(u)) + FILE, bytes: u });
  /** The unit in a file: the file as it is. */
  const unitOf = async (bytes) => { const u = Uint8Array.from(bytes), h = readUnit2(u, P)?.head, no = refused2(u, P, P.modules.includes(h?.module) ? h.module : P.modules[0]); if (no) throw new Error(no); return u; };
  const refused = (u, module) => refused2(u, P, module);
  const checkSlot = (module, slot) => { if (!(slot >= 0 && slot < slotsOf(module))) throw new Error('No such slot.'); };
  const write = (g, channel, module, slot, u) => inTurn(async () => {
    for (const x of packetsOf(module, slot, u)) {
      let a = null; await g.client.request(message(channel, LOAD, ...x), { timeout: 12000, match: (_m, raw) => { a = status(raw); return a !== null; } });
      if (a !== DONE) throw new Error(`The ${NAME} did not take it: ${WHY[a] ?? `answer ${a?.toString(16)}`}.`); await pause(15);
    }
  });
  /** What the slot holds must be `u` (null: empty); the store can need a moment. */
  async function check(g, channel, module, slot, u) { for (let k = 0; k < 4; k++) { const now = await readUnit(g, channel, module, slot).catch(() => undefined); if (u ? now && equal(now, u) : now === null) return; await pause(300); } throw new Error('What it read back is not what was sent.'); }
  /** Loads a unit: checks the file, reads what is in the slot and hands it to keep(old), asks, writes, reads back; on a fault the old unit goes back. */
  async function loadUnit(g, channel, module, slot, u, { ask: question, keep }) {
    const no = refused(u, module); if (no) throw new Error(no); checkSlot(module, slot);
    const old = await readUnit(g, channel, module, slot), place = labelOf(module, slot), kept = old ? await keep(old) : null;
    if (!await question(old ? `This replaces ${nameOf(old)} in ${place} with ${nameOf(u)}. ${keptText(kept, nameOf(old))}` : `This loads ${nameOf(u)} into ${place}, which is empty.`)) return { loaded: false, old };
    const dont = `Do not select ${place} on the ${NAME}`, put = async (x) => { await write(g, channel, module, slot, x); await check(g, channel, module, slot, x); };
    try { await put(u); } catch (err) {
      const now = await readUnit(g, channel, module, slot).catch(() => undefined);
      if (now !== undefined && (now && old ? equal(now, old) : !now && !old)) throw new Error(`${err.message} The slot is as it was.`);
      if (!old) throw new Error(`${err.message} ${dont}: it can hold a damaged unit. Load a unit into it again.`);
      try { await put(old); } catch { throw new Error(`${err.message} The old unit could not be put back. ${dont}: load ${nameOf(old)} ${keptWhere(kept)} first.`); }
      throw new Error(`${err.message} The old unit is back in ${place}.`);
    }
    return { loaded: true, old };
  }
  /** Empties one slot, after the unit in it was kept and a question. */
  async function clearUnit(g, channel, module, slot, { ask: question, keep }) {
    checkSlot(module, slot); const old = await readUnit(g, channel, module, slot); if (!old) return { cleared: false, old }; const kept = await keep(old);
    if (!await question(`This removes ${nameOf(old)} from ${labelOf(module, slot)}. ${keptText(kept, nameOf(old))}`)) return { cleared: false, old };
    await inTurn(async () => { let a = null; await g.client.request(message(channel, CLEAR, module, slot), { timeout: 12000, match: (_m, raw) => { a = status(raw); return a !== null; } }); if (a !== DONE) throw new Error(`The ${NAME} did not clear it: ${WHY[a] ?? a}.`); });
    await check(g, channel, module, slot, null); return { cleared: true, old };
  }
  return { ...T, platform: Object.keys(PLATFORMS).find((k) => PLATFORMS[k] === P), file: FILE, accept: FILE, mime: 'application/octet-stream', KINDS: kinds, slotLabel: labelOf, unitsOf, headOf, readNames, readUnit, fileOf, unitOf, refused, loadUnit, clearUnit };
}

/** The slots of a simulated unit, as the messages above say: { units, handle(bytes) -> answers or null }. */
export function simulatedUnits2({ P, message, kinds = KINDS, demo }, channel) {
  const param = (n, ...x) => [n, 0, 100, 1, 50, ...x], units = new Map(demo?.(param) ?? [['4.0', makeUnit2(P, 4, 'Demo Waves', ['Shape', 'Table', 'Fold', 'Spread'].map((n) => param(n)))], ['4.2', makeUnit2(P, 4, 'Demo Strings', ['Damping', 'Tone'].map((n) => param(n)))], ['1.0', makeUnit2(P, 1, 'Demo Chopper', ['Rate', 'Depth', 'Shape'].map((n) => param(n)))], ['2.1', makeUnit2(P, 2, 'Demo Echo', ['Time', 'Feedback', 'Mix', 'Tone'].map((n) => param(n)))], ['3.0', makeUnit2(P, 3, 'Demo Room', ['Time', 'Size', 'Mix'].map((n) => param(n)))]]);
  [...units.values()].forEach((u, i) => { u[readUnit2(u, P).section.at + P.at[2]] = i + 1; }); // each its own number
  const say = (...x) => message(channel(), ...x); let parts = [];
  return {
    units,
    handle(b) {
      const [fn, m, s] = [b[6], b[7], b[8]], k = Object.values(kinds).find((x) => x.module === m); if (![SLOT, UNIT, CLEAR, LOAD].includes(fn)) return null; if (!k) return [say(0x2c)]; if (s >= k.slots) return [say(0x2d)]; const at = `${m}.${s}`, u = units.get(at);
      if (fn === SLOT) return [u ? say(0x49, m, s, 0, ...pack(u.slice(readUnit2(u, P).section.at, readUnit2(u, P).section.at + P.head))) : say(0x49, m, s)];
      if (fn === UNIT) return u ? packetsOf(m, s, u).map((x) => say(LOAD, ...x)) : [say(LOAD, m, s)]; if (fn === CLEAR) { units.delete(at); return [say(DONE)]; }
      const d = unpack(b.slice(11, -1)); if (d.length > PACKET) return [say(0x27)]; if (b[9] === 0) parts = []; if (b[9] !== parts.length) return [say(0x26)]; parts.push(d); if (b[9] < b[10]) return [say(DONE)];
      const all = Uint8Array.from(parts.flatMap((x) => [...x])), x = all.slice(8, 8 + u32(all, 0)); parts = []; if (x.length !== u32(all, 0)) return [say(0x27)]; if (crc32(x) !== u32(all, 4)) return [say(0x28)]; if (refused2(x, P, m)) return [say(0x2e)]; units.set(at, x); return [say(DONE)];
    },
  };
}
export { KINDS, MODULES, headOf2, kindOf, slotLabel, unitsOf };

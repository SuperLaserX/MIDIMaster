// A simulated CS1x or CS2x (the demo and the tests), as the Data Lists describe them: its own messages in both modes but for the current performance, which
// Multi mode ignores, and XG messages: effects and parts 1-4 only in Multi mode. docs/devices/yamaha-cs1x.md.
import { xgSimulator } from './yamaha-xg-sim.js';

const make = new WeakMap();
export function csSimulator({ U, F, X, MODE, BLOCKS, LAYER, FX, init, messages, users, addresses, locate, startEffect, blockAt, voices }) {
  if (!make.has(U)) make.set(U, xgSimulator({ X, name: U.name, nameSize: 14, identity: [...U.identity, 0, 0, 0, 1] }));
  const tone = make.get(U)(), mem = { edit: demo(3), system: F.init('system'), users: new Map() }, PRESET = U.banks.filter((b) => b.names);
  /** Plain sounds of our own. */
  function demo(n) {
    const d = init(); F.setName('performance')(d, `Demo ${String(n + 1).padStart(3, '0')}`); d[8] = 1 + n % 22;
    for (let l = 0; l < 4; l++) { const o = blockAt(LAYER, l).at, [msb, lsb, , names] = voices.at(-20 + (n + l) % 12) ?? voices[0], list = [...names.keys()]; d[o] = msb; d[o + 1] = lsb; d[o + 2] = list[(n * 7 + l) % list.length]; d[o + 22] = l <= n % 4 ? 1 : 0; d[o + 10] = 64 + (l % 2 ? 18 : -18) * (l ? 1 : 0); d[o + 17] = 50 + (n * 11) % 40; d[o + 19] = 60 + (n * 5) % 40; }
    return d;
  }
  const slot = (bank, i) => { const k = `${bank.id}/${i}`; return mem.users.get(k) ?? mem.users.set(k, demo(i + (bank.high ? 64 : 0))).get(k); };
  const device = (raw) => { const own = mem.system[4]; return own === 17 ? false : own === 16 || own === (raw[2] & 15); }, multi = () => mem.system[6] === 1;
  let bank = [0, 0];
  return {
    mem, tone: tone.mem,
    handle(message) {
      const raw = Array.from(message);
      if (raw[0] === (0xb0 | mem.system[0])) { if (raw[1] === 0) bank[0] = raw[2]; if (raw[1] === 32) bank[1] = raw[2]; return []; }
      if (raw[0] === (0xc0 | mem.system[0])) { if (bank[0] === 63 && !multi()) { const u = users.find((b) => b.id === bank[1]), p = PRESET.find((b) => b.id === bank[1]); if (u) mem.edit = Uint8Array.from(slot(u, raw[1])); else if (p) { mem.edit = demo(raw[1] + 1); F.setName('performance')(mem.edit, p.names[raw[1]].slice(3)); } } return []; }
      if (raw[0] !== 0xf0) return null;
      if (raw[1] === 0x43 && raw[3] === X.XG) {
        if (!device(raw)) return [];
        const h = raw[(raw[2] & 0xf0) === 0 ? 6 : 4], m = raw[(raw[2] & 0xf0) === 0 ? 7 : 5];
        return !multi() && (h === 2 || (h === 8 && m < 4)) ? [] : tone.handle(raw);
      }
      if (raw[1] !== 0x43 || raw[3] !== U.model) return tone.handle(raw);
      if (!device(raw)) return [];
      const ctx = { deviceId: raw[2] & 15 }, x = F.parseBulk(raw), c = x ? null : F.parseChange(raw);
      if (x) {
        if (x.addr[0] === 0x50 && x.data.length === mem.system.length) { mem.system.set(x.data); return []; }
        const at = locate(x);
        if (at && (at.bank || !multi())) (at.bank ? slot(at.bank, at.slot) : mem.edit).set(x.data.subarray(0, at.b.len), at.b.at);
        return [];
      }
      if (c) {
        const [h, m, l] = c.addr;
        if (h === 0x50) { const was = mem.system[6]; mem.system.set(c.bytes, l); if (MODE[2] === l && was !== mem.system[6]) { if (multi()) for (const [k, f] of Object.entries(X.INIT)) tone.mem[k].set(f()); else mem.edit = demo(0); } return []; }
        if (h !== 0x60 || multi()) return [];
        const b = BLOCKS.find((q) => q.addr[1] === m && l >= q.addr[2] && l < q.addr[2] + q.len);
        if (!b) return [];
        mem.edit.set(c.bytes.slice(0, b.len - (l - b.addr[2])), b.at + l - b.addr[2]);
        if (b.base === FX && l - b.addr[2] === 4) startEffect(mem.edit);
        return [];
      }
      if ((raw[2] & 0xf0) !== 0x20 || raw.length !== 8) return [];
      const a = raw.slice(4, 7).join();
      if (a === '80,0,0') return [F.bulk(ctx, [0x50, 0, 0], mem.system)];
      if (raw[4] === 0x60) { const i = addresses(null, 0).findIndex((q) => q.join() === a); return i < 0 || multi() ? [] : [messages(mem.edit, ctx)[i]]; }
      for (const u of users) { const i = addresses(u, raw[5]).findIndex((q) => q.join() === a); if (i >= 0) return [messages(slot(u, raw[5]), ctx, u, raw[5])[i]]; }
      return [];
    },
  };
}

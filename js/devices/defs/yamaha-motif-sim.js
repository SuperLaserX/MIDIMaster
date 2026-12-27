// A simulated unit of the Yamaha Motif ES line (the demo and the tests): what its operating system does with the messages of the editor, as
// seen in the emulator (docs/devices/yamaha-motif-es.md). Its sounds are plain ones of our own.
import { HEAD, FOOT } from './yamaha-motif-format.js';

/** demo(key, number, name) -> the bytes of a sound: only for a unit whose blocks are others than the line's. */
const WAVES = { voice: [1, 36, 80, 130, 300, 420, 500, 560], drum: [1050, 1100, 1160, 1200, 1250] };
export function motifSimulator({ F, spec, more = [], effects, startEffect, slotOf, follow, demo: own }) {
  const demo = own ?? ((key, n, label) => {
    const d = F.setName(key)(F.init(key), label), at = (base, off, i = 0) => F.blockAt(key, base, i).at + off;
    const two = (o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };
    if (key === 'voice') {
      d[0xc] = 1 + n % 16;
      for (let e = 0; e < 1 + n % 4; e++) { d[at('410000', 0, e)] = 1; two(at('410000', 3, e), WAVES.voice[(n + e) % 8]); d[at('410000', 8, e)] = 64 + (e % 2 ? 1 : -1) * 12 * e; d[at('410020', 0, e)] = 110; }
      d[at('430000', 0)] = n % 6; two(at('430000', 1), 150 + 7 * (n % 12)); d[at('410020', 4)] = 6 * (n % 9); d[at('410020', 7)] = 40 + n % 40;
      const c = at('400200', 0); d[c] = 5; d[c + 1] = n % 3; startEffect(effects, 'cho', d, c); const r = at('400100', 0); d[r] = 1; d[r + 1] = n % 2; startEffect(effects, 'rev', d, r);
    } else if (key === 'drum') {
      d[0xc] = 13;
      for (let k = 0; k < 73; k++) { two(at('470000', 6, k), WAVES.drum[(k + n) % 5] + k); d[at('470020', 0, k)] = 90 + (k * 7) % 38; d[at('470000', 0xb, k)] = 64 + ((k * 13) % 41) - 20; }
    } else if (key === 'performance' || key === 'mixing') {
      for (let p = 0; p < (key === 'mixing' ? 16 : 4); p++) { const b = at(key === 'mixing' ? '370000' : '310000', 0, p); d[b] = 63; d[b + 1] = p === 9 ? 32 : 8; d[b + 2] = p; if (key === 'mixing') d[b + 3] = p; d[b + 0x1f] |= 1; }
    }
    return d;
  });
  const mem = { edit: {}, store: new Map() }, NAMED = { voice: spec.voices, drum: spec.drums, ...(spec.performances ? { performance: spec.performances } : {}), ...(spec.multis ? { mixing: spec.multis } : {}), ...(spec.masters ? { master: spec.masters } : {}), ...(spec.remotes ? { remote: spec.remotes } : {}) };
  const WORD = { voice: 'Voice', drum: 'Drums', performance: 'Perf', mixing: 'Multi', master: 'Master', remote: 'Plug-in' };
  for (const key of Object.keys(F.KIND)) mem.edit[key] = F.KIND[key].header ? demo(key, 0, `Demo ${WORD[key] ?? ''}`) : F.init(key);
  const memory = (row) => row[2] ?? 0x100 + row[0]; // (one it sends only while it plays)
  const kindOf = (hi, lo) => {
    for (const [key, k] of Object.entries(F.KIND)) if (k.header?.[0] === hi) return { key, edit: true };
    for (const [key, banks] of Object.entries(NAMED)) { const b = banks.find((x) => memory(x) === hi && lo >= (x[5] ?? 0) && lo < (x[5] ?? 0) + x[3]); if (b) return { key, bank: b, i: lo - (b[5] ?? 0) }; }
    return null;
  };
  const stored = (hi, lo) => {
    const id = `${hi}:${lo}`, k = kindOf(hi, lo);
    if (!mem.store.has(id)) mem.store.set(id, demo(k.key, k.i + (k.bank[0] % 7), `${WORD[k.key]} ${String(k.i + 1).padStart(3, '0')}`));
    return mem.store.get(id);
  };
  const repair = F.inRange;
  let open = null, bank = [63, 0];
  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xb0) { if (b[1] === 0) bank[0] = b[2]; if (b[1] === 32) bank[1] = b[2]; return []; }
      if ((b[0] & 0xf0) === 0xc0) {
        const x = spec.banks.find((q) => q.msb === bank[0] && q.lsb === bank[1]), row = x && NAMED[x.object]?.find((q) => q[0] === x.bank);
        if (row && b[1] < row[3]) mem.edit[x.object] = Uint8Array.from(stored(memory(row), (row[5] ?? 0) + b[1]));
        return [];
      }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [spec.identity];
      if (b[1] !== 0x43 || F.model.some((v, i) => b[3 + i] !== v) || F.sub.some((v) => b[F.H - 1 + (b[2] & 0xf0 ? 0 : 2)] !== v)) return null;
      const ctx = { deviceId: b[2] & 15 }, a = b.slice(F.H, F.H + 3);
      if ((b[2] & 0xf0) === 0x20) {
        if (a[0] === HEAD) { const k = kindOf(a[1], a[2]); if (!k || k.bank?.[6]) return []; const d = Uint8Array.from(k.edit ? mem.edit[k.key] : stored(a[1], a[2])); if (k.key === 'performance' && !k.edit) for (const q of F.KIND.performance.blocks) if (q.base === '344000') d.fill(0, q.at, q.at + q.len); /* as the unit does */ return F.toMessages(k.key, ctx, d, [a[1], a[2]]); }
        const s = F.KIND.system.by.get(a.join());
        if (!s && more.some(([, l]) => l.some((y) => y.join() === a.join()))) return [F.bulk(ctx, a, new Uint8Array(19))];
        return s ? [F.bulk(ctx, a, mem.edit.system.subarray(s.at, s.at + s.len))] : [];
      }
      const x = F.parseBulk(b);
      if (x) {
        if (x.addr[0] === HEAD) { const k = kindOf(x.addr[1], x.addr[2]); open = k && { ...k, at: x.addr.slice(1), data: null }; return []; }
        if (x.addr[0] === FOOT) { if (open?.data && (open.edit || open.bank[4])) { repair(open.key, open.data); if (open.edit) mem.edit[open.key] = open.data; else mem.store.set(open.at.join(':'), open.data); } open = null; return []; }
        const s = F.KIND.system.by.get(x.addr.join());
        if (s && s.len === x.data.length) { mem.edit.system.set(x.data, s.at); repair('system', mem.edit.system); return []; }
        const q = open && F.KIND[open.key].by.get(x.addr.join());
        if (q && q.len === x.data.length) { open.data ??= Uint8Array.from(open.edit ? mem.edit[open.key] : F.init(open.key)); open.data.set(x.data, q.at); }
        return [];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      for (const key of Object.keys(F.KIND)) {
        const n = F.receive(key, b, mem.edit[key]);
        if (!n) continue;
        const was = mem.edit[key], q = F.KIND[key].blocks.find((y) => y.addr.join() === m.addr.join());
        const slot = q && slotOf(effects, q.base);
        mem.edit[key] = n;
        if (slot && q.base.slice(4) === '00' && q.rows[0][1] === 6 && (n[q.at] !== was[q.at] || n[q.at + 1] !== was[q.at + 1])) startEffect(effects, slot, n, q.at);
        const w = F.KIND[key].blocks.find((y) => y.addr[0] === m.addr[0] && y.addr[1] === m.addr[1] && m.addr[2] >= y.addr[2] && m.addr[2] < y.addr[2] + y.len), off = w && m.addr[2] - w.addr[2];
        if (w) follow?.(key, n, w, off, was[w.at + off]); // (what the unit changes along with it)
        repair(key, n);
        break;
      }
      return [];
    },
  };
}

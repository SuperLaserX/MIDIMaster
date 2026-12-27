// The demo Analog Heat: made-up presets, the answers of OS 1.22 (dumps, controllers, program changes, the requests over USB).
import * as M from './elektron-heat-data.js';

const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], chars = (s) => [...Array.from(s, (c) => c.charCodeAt(0)), 0];
const read32 = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
/** A made-up preset, different for every number. */
export function demoSound(n) {
  const d = M.initSound(`DEMO ${String(n).padStart(3, '0')}`);
  M.VALUES.forEach((x, i) => { if (x.key === 'volume' || /^gate/.test(x.key) || (n + i) % 3 === 0) return; M.put(d, x, M.legal(x, ((n * (37 + 2 * i) + i * 71) % ((x.max >> 8) + 1)) << 8)); });
  return M.safeSound(d);
}
export function simulate({ usb = true, params = true } = {}) {
  const st = { edit: demoSound(1), settings: M.initSettings(), slots: new Map(Array.from({ length: 24 }, (_, i) => [i + 1, demoSound(i + 1)])), usb, files: new Map(), next: 1 };
  for (const [k, v] of [['slot', 0], ['paramIn', params ? 1 : 0], ['pcIn', 1], ['encoder', 1]]) M.putSetting(st.settings, M.SETTINGS.find((x) => x.key === k), v);
  const on = (k) => M.setting(st.settings, M.SETTINGS.find((x) => x.key === k));
  function rpc(m) {
    const say = (b) => [Uint8Array.from([...M.HEAD, M.RPC, 0, ...M.pack([0, 0, m.seq >> 8, m.seq & 255, m.op | 128, ...b]), 0xf7])], no = (t) => say([0, ...chars(t)]), b = m.body, O = M.OP;
    const strings = (n) => { const out = []; let i = 0; while (out.length < n && i < b.length) { let s = ''; while (b[i]) s += String.fromCharCode(b[i++]); i++; out.push(s); } return [out, i]; };
    const slotOf = (t) => Number(/^\/presets\/(\d+)$/.exec(t)?.[1] ?? 0);
    if (m.op === O.ping) return say([22, 18, ...Array(16).fill(1), ...chars(M.unitName(st.settings))]);
    if (m.op === O.version) return say([...chars('0046'), ...chars('1.22')]);
    if (m.op === O.list) {
      const [, i] = strings(1), from = read32(b, i), to = read32(b, i + 4), got = [...st.slots].filter(([n]) => n >= from && n < to).sort((p, q) => p[0] - q[0]);
      return say([1, ...u32(from), ...u32(to), ...u32(got.length), ...got.flatMap(([n, d]) => [...chars(M.nameOf(d)), 0, 2, ...u32(n), ...u32(142), 0, 0x7e, 1, 0])]);
    }
    if (m.op === O.open) { const [[p]] = strings(1), n = slotOf(p); if (n < 1 || n > M.SLOTS) return no('preset id out of range'); st.files.set(st.next, n); return say([1, ...u32(st.next++), ...u32(0x800), 0]); }
    if (m.op === O.read) { const n = st.files.get(read32(b, 0)), d = st.slots.get(n); return n ? say([1, ...u32(read32(b, 0)), ...u32(1), 0, 0, ...(d ? M.unpack(M.editDump(d).slice(10, -5)) : Array(142).fill(255))]) : no('No active transfer job'); }
    if (m.op === O.close) return st.files.delete(read32(b, 0)) ? say([1, ...u32(read32(b, 0)), ...u32(185)]) : no('No active transfer job');
    if (m.op === O.clear) { const [[p]] = strings(1); st.slots.delete(slotOf(p)); return say([1]); }
    if ([O.move, O.copy, O.swap].includes(m.op)) {
      const [[p, q]] = strings(2), a = slotOf(p), c = slotOf(q), x = st.slots.get(a), y = st.slots.get(c), set = (n, d) => (d ? st.slots.set(n, d) : st.slots.delete(n));
      if (!a || !c || a > M.SLOTS || c > M.SLOTS) return no('preset id out of range');
      set(c, x); if (m.op === O.move) set(a, null); if (m.op === O.swap) set(a, y);
      return say([1]);
    }
    return [];
  }
  return {
    state: st,
    handle(raw) {
      if (raw[0] !== 0xf0) {
        if ((raw[0] & 15) !== on('channel')) return null;
        if ((raw[0] & 0xf0) === 0xc0) { const d = on('pcIn') && st.slots.get(raw[1] + 1); if (d) { st.edit = Uint8Array.from(d); M.putSetting(st.settings, M.SETTINGS.find((x) => x.key === 'slot'), raw[1]); } }
        if ((raw[0] & 0xf0) === 0xb0 && on('paramIn')) {
          const [, n, v] = raw, x = M.VALUES.find((y) => y.cc && y.cc === st.nrpn);
          if (n === 98) st.nrpn = v; else if (n === 6) st.high = v; else if (n === 38) { if (x) M.put(st.edit, x, M.legal(x, ((st.high ?? 0) << 7) | v)); } else if (n !== 99) M.takeController(st.edit, n, v); // (38 alone is no value of its own)
        }
        return null;
      }
      const m = M.parse(raw);
      if (!m) return null;
      if (m.kind === 'request') return st.usb ? rpc(m) : null;
      if (m.kind === 'edit') st.edit = Uint8Array.from(m.data);
      if (m.kind === 'settings') st.settings = Uint8Array.from(m.data);
      if (m.kind === 'slot') { let n = m.slot; if (!n) for (n = 1; st.slots.has(n); n++); if (n <= M.SLOTS) st.slots.set(n, Uint8Array.from(m.data)); }
      return null;
    },
  };
}

// A simulated MU50 (the demo and the tests): the shared XG simulator with the MU50's own SysEx model 49 (settings,
// performances) and its sound module modes, as the V1.06 operating system showed them (docs/devices/yamaha-mu50.md).

import * as X from './yamaha-mu50-xg.js';
import * as P from './yamaha-mu50-perf.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const { MODE } = X;
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function mu50Simulator() {
  const own = {
    mode: MODE.XG, menu: false, edit: P.demoPreset(0), memory: Array.from({ length: 128 }, (_, i) => P.demoPreset(i)), int: false, bank: null,
  };
  const place = ([h, m, l]) => {
    if (h !== 9) return null;
    if (m === 0 && l < 0x10) return l;
    if (m === 0 && l >= 0x20 && l < 0x48) return l - 0x10;
    return m >= 1 && m <= 4 && l < 38 ? P.partAt(m - 1, l) : null;
  };
  const RANGE = new Map(P.PERF.filter((p) => !p.get && !p.dynamic && !p.nibbles && p.addr).map((p) => [p.offset, [p.options ? Math.min(...p.options.map(([v]) => v)) : p.min, p.options ? Math.max(...p.options.map(([v]) => v)) : p.max]]));

  /** The parts, effects and drum setups as each mode starts. */
  function start(mem, mode) {
    own.mode = mode;
    for (const k of ['effects', 'parts', 'drums']) mem[k] = X.INIT[k]();
    if (mode === MODE.XG || mode === MODE.PERFORM) return;
    for (let p = 0; p < X.PARTS; p++) {
      const o = p * X.PART_SIZE, kit = p === 9 && mode !== MODE.DOC;
      mem.parts.set(mode === MODE.CM ? [kit ? 0 : 127, 0, kit ? 127 : 0] : [0, 0, mode === MODE.DOC ? 12 : 0], o + 1);
      mem.parts[o + 7] = kit ? 2 : 0;
    }
    if (mode === MODE.CM) mem.parts[4] = 127;
  }

  function settings(at, bytes, mem) { bytes.forEach((v, i) => { if (at + i < 10) mem.system[X.SETTINGS_AT + at + i] = v; }); }

  function own49(d, mem) {
    const ctx = { deviceId: d[2] & 15 }, kind = d[2] & 0xf0, addr = d.slice(4, 7);
    if (kind === 0x20) {
      if (eq(addr, [0, 0, 0])) return [X.ownBulk(ctx, addr, Array.from(mem.system.subarray(X.SETTINGS_AT, X.SETTINGS_AT + 10)))];
      const i = P.STORED_BLOCKS.findIndex(([h, l]) => h === addr[0] && l === addr[2]);
      return i < 0 ? [] : [P.storedMessages(own.memory[addr[1]], addr[1], ctx)[i]];
    }
    if (kind === 0x30) {
      const at = place(addr), step = P.EDIT_ORDER.find(([a]) => eq(a, addr));
      return own.mode === MODE.PERFORM && step ? [X.ownSet(ctx, addr, Array.from(own.edit.subarray(at, at + step[2])))] : [];
    }
    const m = X.parseOwn(d);
    if (!m) return [];
    if (m.addr[0] === 0 && m.addr[1] === 0) { settings(m.addr[2], m.data, mem); return []; }
    if (m.bulk) { const r = P.applyStored([d], own.memory[m.addr[1]]); if (r.count) own.memory[r.slot] = r.data; return []; }
    if (m.addr[0] === 0x0a && m.data[0]) {
      const key = m.addr[2];
      if (key === 2) own.menu = true; else if (key === 0) own.menu = false; else if (key === 14 && own.menu && own.mode < MODE.PERFORM) start(mem, own.mode + 1);
      return [];
    }
    const at = place(m.addr);
    if (at === null || own.mode !== MODE.PERFORM) return [];
    const step = P.EDIT_ORDER.find(([a]) => eq(a, m.addr));
    if (!step || m.data.length < step[2]) return [];
    m.data.forEach((v, i) => { const r = RANGE.get(at + i); own.edit[at + i] = r ? Math.max(r[0], Math.min(r[1], v)) : v; });
    for (const [k, a] of [['reverb', 0x20], ['chorus', 0x29], ['variation', 0x33]]) if (m.addr[1] === 0 && m.addr[2] === a) { const t = X.EFFECT_TYPES[k].find((x) => x[0] === m.data[0] && x[1] === m.data[1]); if (t) P.loadPerfType(k, t, own.edit); }
    return [];
  }

  function more(d, mem) {
    if (X.isModuleChange(d)) { start(mem, d[1] === 0x41 ? MODE.TG300B : d[3] === 0x01 ? MODE.DOC : MODE.XG); own.menu = false; return []; }
    if (X.isOwn(d) || (d[1] === X.YAMAHA && d[3] === X.OWN)) return own49(d, mem);
    if (!X.isXg(d) || d[4] < 2) return null;
    if (own.mode === MODE.PERFORM) return [];
    const m = (d[2] & 0xf0) !== 0x20 ? X.parseXg(d) : null;
    if (own.mode === MODE.DOC && m) return [];
    // the voices of the other modes: no XG kit rules
    if (m && !m.bulk && own.mode !== MODE.XG && m.addr[0] === 8 && m.addr[2] >= 1 && m.addr[2] <= 3 && m.addr[1] < X.PARTS) {
      const o = m.addr[1] * X.PART_SIZE;
      if (own.mode === MODE.TG300B || m.addr[2] === 3) mem.parts[o + m.addr[2]] = m.data[0];
      return [];
    }
    return null;
  }
  const sim = xgSimulator({ X, name: 'MU50', identity: [0x46, 0x01, 0x00, 0x00, 0x00, 0x01], more, refuse: true, firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true })();
  const { handle } = sim;
  sim.own = own;
  // a performance is chosen with bank MSB 1 (preset) or 2 (internal) and a program change
  sim.handle = (raw) => {
    const perfCh = sim.mem.system[X.SETTINGS_AT + 6], ch = raw[0] & 15;
    if (own.mode === MODE.PERFORM && raw[0] < 0xf0 && (perfCh === 16 || perfCh === ch)) {
      if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 0) own.bank = raw[2];
      if ((raw[0] & 0xf0) === 0xc0) {
        if (own.bank === 1) own.int = false; else if (own.bank === 2) own.int = true;
        own.edit = own.int ? Uint8Array.from(own.memory[raw[1]]) : P.demoPreset(raw[1]);
      }
    }
    return handle(raw);
  };
  return sim;
}

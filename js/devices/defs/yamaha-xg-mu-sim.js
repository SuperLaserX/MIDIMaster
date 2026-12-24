// A simulated MU80, MU90, MU100R or MU128 (the demo and the tests): the shared XG simulator with the units' own SysEx model 49 (settings,
// performances, panel keys), their sound module modes, EQ, insertion effects and A/D parts, as their operating systems showed them
// (docs/devices/yamaha-mu80.md).

import { xgSimulator } from './yamaha-xg-sim.js';

const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** X, P: the unit's tables; identity: its reply from the model bytes on (null: it does not answer an identity request). */
export function muSimulator({ X, P, identity }) {
  const { MODE, PART_SIZE } = X;
  const own = { mode: MODE.XG, menu: false, edit: P.demoPreset(0), memory: Array.from({ length: P.memories }, (_, i) => P.demoPreset(i)), int: false, bank: null };
  const bounds = (list, at) => new Map(list.filter((p) => !p.get && !p.nibbles && p.addr && (at ? at(p) : !p.dynamic)).map((p) => [p.offset, [p.options ? Math.min(...p.options.map(([v]) => v)) : p.min, p.options ? Math.max(...p.options.map(([v]) => v)) : p.max]]));
  const RANGE = bounds(P.PERF), AD_RANGE = bounds(X.PARAMS.parts, (p) => p.ad !== undefined);
  const DIST = new Map(X.PARAMS.effects.filter((p) => /^insert\d[PW]\d+$/.test(p.key)).map((p) => [p.offset, { i: Number(p.key[6]) - 1, k: Number(p.key.match(/\d+$/)[0]) - 1, bytes: p.size }]));

  /** The parts, effects and drum setups as each mode starts. */
  function start(mem, mode) {
    own.mode = mode;
    const lock = X.locks(mem.system), { effects, parts } = mem, ad = X.PARTS * PART_SIZE;
    for (const k of ['effects', 'parts', 'drums']) mem[k] = X.startOf(k, mode);
    if (X.adStereo) mem.system[X.STEREO_AT] = 0;
    if (lock.eq) mem.effects.set(effects.subarray(X.EQ_AT, X.EQ_AT + 21), X.EQ_AT);
    if (lock.ad) mem.parts.set(parts.subarray(ad), ad);
    if (mode === MODE.CM) for (let p = 0; p < X.PARTS; p++) {
      const kit = p % 16 === 9;
      mem.parts.set(kit ? [0, 0, 127] : [127, 0, 0], p * PART_SIZE + 1);
    }
  }
  /** Settings the unit neither sends nor takes in the mode PFM. */
  const silent = (key) => own.mode === MODE.PERFORM && X.PFM_SILENT.has(key);
  const editing = (perf) => perf && own.mode === MODE.PERFORM;
  function own49(d, mem) {
    const ctx = { deviceId: d[2] & 15 }, kind = d[2] & 0xf0, addr = d.slice(4, 7), perf = d[3] === P.MODEL, settings = d[3] === X.OWN;
    if (kind === 0x20) {
      if (settings && eq(addr, [0, 0, 0])) return [X.ownBulk(ctx, addr, Array.from(mem.system.subarray(X.SETTINGS_AT, X.SETTINGS_AT + 10)))];
      const i = P.STORED_BLOCKS.findIndex(([h, l]) => h === addr[0] && l === addr[2]);
      return !perf || i < 0 || !own.memory[addr[1]] ? [] : [P.storedMessages(own.memory[addr[1]], addr[1], ctx)[i]];
    }
    if (kind === 0x30) {
      if (settings && silent(`set${addr[2] - 6}`)) return [];
      if (settings && !addr[0] && !addr[1] && X.MORE_ADDR.includes(addr[2])) return [X.ownSet(ctx, addr, [mem.system[X.MORE_AT + X.MORE_ADDR.indexOf(addr[2])]])];
      const step = editing(perf) && P.EDIT_ORDER.find(([a]) => eq(a, addr));
      return step ? [X.ownSet(ctx, addr, Array.from(own.edit.subarray(step[1], step[1] + step[2])), P.MODEL)] : [];
    }
    const m = X.parseOwn(d);
    if (!m) return [];
    if (settings && !m.bulk && silent(`set${m.addr[2] - 6}`)) return [];
    if (settings && m.addr[0] === 0 && m.addr[1] === 0) { mem.system = X.applySystem([d], mem.system).data; return []; }
    if (m.bulk) { if (!perf || !own.memory[m.addr[1]]) return []; const r = P.applyStored([d], own.memory[m.addr[1]]); if (r.count) own.memory[r.slot] = r.data; return []; }
    if (settings && m.addr[0] === 0x0a && m.data[0]) {
      const key = m.addr[2];
      if (key === 2) own.menu = true; else if (key === 0) own.menu = false; else if (key === 10 && own.menu && own.mode !== MODE.XG) start(mem, X.MODES[X.MODES.findIndex(([m]) => m === own.mode) - 1][0]); else if (key === 14 && own.menu && own.mode < MODE.PERFORM) start(mem, X.MODES[X.MODES.findIndex(([m]) => m === own.mode) + 1][0]);
      return [];
    }
    const step = editing(perf) && P.EDIT_ORDER.find(([a]) => eq(a, m.addr));
    if (!step || m.data.length < step[2]) return [];
    m.data.forEach((v, i) => { const r = RANGE.get(step[1] + i); own.edit[step[1] + i] = r ? Math.max(r[0], Math.min(r[1], v)) : v; });
    const at = step[1];
    for (const f of Object.values(P.FX)) if (at === f.type.at) { const t = X.EFFECT_TYPES[f.kind].find((x) => x[0] === m.data[0] && x[1] === m.data[1]); if (t) P.loadPerfType(f, t, own.edit); }
    if (at === P.EQ_AT) P.loadEq(own.edit[P.EQ_AT], own.edit);
    if (P.later && at === P.AD_PART) P.adPartChanged(own.edit);
    return [];
  }

  const GM_ON = [0xf0, 0x7e, 0x7f, 9, 1, 0xf7];
  function more(d, mem) {
    if ((X.isModuleChange(d) || eq(d, GM_ON)) && !X.takesModes(mem.system)) return [];
    if (X.isModuleChange(d) && own.mode === MODE.PERFORM && X.unit.keysFromPfm) return [];
    if (X.isModuleChange(d)) { start(mem, d[1] === 0x41 ? MODE.TG300 : MODE.XG); own.menu = false; return []; }
    if (X.isOwn(d) || (d[1] === X.YAMAHA && (d[3] === X.OWN || d[3] === P.MODEL))) return own49(d, mem);
    if (d[1] === 0x7e && !identity) return [];
    if (X.adStereo && d[3] === X.XG && d[4] === 0x11) {
      if (silent('adStereo')) return [];
      if ((d[2] & 0xf0) === 0x30) return [X.xgSet({ deviceId: d[2] & 15 }, d.slice(4, 7), [mem.system[X.STEREO_AT]])];
      mem.system = X.applySystem([d], mem.system).data;
      return [];
    }
    if (X.isXg(d) && !d[4] && silent('volume')) return [];
    if (!X.isXg(d) || d[4] < 2) return null;
    if (own.mode === MODE.PERFORM) return [];
    if (X.unit.eqTypeLast && d[4] === 2 && d[5] === 0x40 && !d[6] && !X.locks(mem.system).eq) {
      const b = X.parseXg(d);
      if ((d[2] & 0xf0) !== 0x20 && b?.bulk) { mem.effects.set(b.data.slice(0, 21), X.EQ_AT); X.loadEq(mem.effects[X.EQ_AT], mem.effects); return []; }
    }
    if (X.unit.insTailApart && d[4] === 3 && !d[6] && (d[2] & 0xf0) !== 0x20) {
      const b = X.parseXg(d), o = X.insAt(d[5]);
      if (b?.bulk && b.data.length > 2 && X.unit.wide.includes(b.data[0])) {
        mem.effects.set(b.data.slice(0, 2), o);
        X.loadInsertion(d[5], X.insType(d[5], mem.effects) ?? X.EFFECT_TYPES.insertion[0], mem.effects);
        mem.effects.set([127, 64, 64, 64, 64, 64], o + 12);
        return [];
      }
    }
    if (X.unit.wideAsked && d[4] === 3) {
      const o = X.insAt(d[5]), isWide = X.unit.wide.includes(mem.effects[o]), b = X.parseXg(d);
      if ((d[2] & 0xf0) === 0x20 && d[6] === 0x30 && !isWide) return [];
      if (b?.bulk && d[6] === 0x30) {
        if (isWide) b.data.forEach((v, i) => { mem.effects[o + X.WIDE_AT + i] = v; if (i & 1) mem.effects[o + 2 + (i >> 1)] = v; });
        return [];
      }
      if (b?.bulk && !d[6]) {
        mem.effects.set(b.data.slice(0, 2), o);
        X.loadInsertion(d[5], X.insType(d[5], mem.effects) ?? X.EFFECT_TYPES.insertion[0], mem.effects);
        const wide = X.unit.wide.includes(b.data[0]);
        b.data.forEach((v, i) => { if (i < 2 || (wide && i < 12)) return; mem.effects[o + i] = v; if (i < 12) mem.effects.set([0, v], o + X.WIDE_AT + (i - 2) * 2); });
        return [];
      }
    }
    const m = (d[2] & 0xf0) !== 0x20 ? X.parseXg(d) : null;
    const lock = X.locks(mem.system);
    if (m && ((lock.eq && m.addr[0] === 2 && m.addr[1] === 0x40) || (lock.ad && m.addr[0] === 0x10))) return [];
    // the voices of the other modes: no XG kit rules
    if (m && !m.bulk && own.mode !== MODE.XG && m.addr[0] === 8 && m.addr[2] >= 1 && m.addr[2] <= 3 && m.addr[1] < X.PARTS) {
      const o = m.addr[1] * PART_SIZE;
      if (own.mode === MODE.TG300 || m.addr[2] === 3) mem.parts[o + m.addr[2]] = m.data[0];
      return [];
    }
    return null;
  }
  /** EQ, insertion effects, A/D parts: single changes the unit takes in its own way. */
  function couple(key, at, data, mem) {
    if (key === 'parts' && at >= X.PARTS * PART_SIZE) {
      const n = Math.floor(at / PART_SIZE) - X.PARTS, a = at % PART_SIZE, o = X.adAt(n), r = AD_RANGE.get(at);
      if (a === 1 || a === 2) return true; // a bank waits for a program, and there is only bank 0
      if (a === 4) mem.parts[at] = data[0] >= X.PARTS ? 127 : data[0];
      else if (a === 9 || a === 10) mem.parts[at] = Math.min(15, data[0]);
      else if (a === 0x0f || a === 0x10) { mem.parts[at] = data[0]; if (X.unit.pushLimits !== false && mem.parts[o + 0x0f] > mem.parts[o + 0x10]) mem.parts[o + (a === 0x0f ? 0x10 : 0x0f)] = data[0]; } else if (a === 3) { // a program it does not have: the first after Off
        const p = data[0] < X.adPrograms(n).length ? data[0] : 1, fx = X.AD_LOAD[p];
        mem.parts[at] = p;
        X.adProgram(o, mem.parts);
        if (fx[4]) { mem.effects.set(fx[4].match(/../g).map((x) => parseInt(x, 16)), 0x40); mem.effects.set(fx[5].match(/../g).map((x) => parseInt(x, 16)), 0x70); }
      } else mem.parts[at] = r ? Math.max(r[0], Math.min(r[1], data[0])) : data[0];
      return true;
    }
    if (key !== 'effects' || at < X.EQ_AT) return false;
    if (at === X.EQ_AT) { mem.effects[at] = Math.min(4, data[0]); X.loadEq(mem.effects[at], mem.effects); return true; }
    for (let i = 0; i < X.INSERTIONS; i++) if (at === X.insAt(i)) {
      if (data.length < 2) return true;
      mem.effects.set(data.slice(0, 2), at);
      const t = X.insType(i, mem.effects);
      X.loadInsertion(i, t ?? X.EFFECT_TYPES.insertion[0], mem.effects); // one it does not know: all zeros
      return true;
    }
    const f = DIST.get(at);
    if (!f) return false;
    if (data.length < f.bytes) return true;
    const wide = X.unit.wide?.includes(mem.effects[X.insAt(f.i)]) ?? false;
    if (f.k < 10 && wide !== (f.bytes === 2)) return true; // not this type's place
    const t = X.insType(f.i, mem.effects), s = t && X.fxParam('insertion', t, f.k);
    let v = f.bytes === 2 ? data[0] * 128 + data[1] : data[0];
    if (s && !s.free) v = Math.max(s.min ?? s.options[0][0], Math.min(s.max ?? s.options.at(-1)[0], v));
    mem.effects.set(f.bytes === 2 ? [v >> 7, v & 127] : [v], at);
    if (f.bytes === 2) mem.effects[X.insAt(f.i) + 2 + f.k] = v & 127;
    else if (X.unit.wide && f.k < 10) mem.effects.set([0, v], X.insAt(f.i) + X.WIDE_AT + f.k * 2);
    return true;
  }
  const sim = xgSimulator({ X, name: X.unit.name, identity, more, couple, refuse: true, firstKit: [127, 0, 0], firstDrumMode: 3, sharedKits: true, kitFor: (mem, msb, pgm) => (msb === 127 && !pgm && X.isBasic({ data: mem }) ? [127, 127] : [msb, pgm]), reserve: 64, reservePool: X.unit.reservePool, pushLimits: X.unit.pushLimits !== false, drumModes: [[9, 2], [25, 4], ...Array.from({ length: X.PARTS - 16 }, (_, i) => [16 + i, i < 16 ? 5 : 1]).filter(([p]) => p !== 25)] })();
  const { handle } = sim;
  sim.own = own;
  // a performance is chosen with bank MSB 1 (preset) or 2 (internal) and a program change
  sim.handle = (raw) => {
    const perfCh = sim.mem.system[X.SETTINGS_AT + 6], ch = raw[0] & 15;
    if (own.mode === MODE.PERFORM && raw[0] < 0xf0 && (perfCh === 16 || perfCh === ch)) {
      if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 0) own.bank = raw[2];
      if ((raw[0] & 0xf0) === 0xc0 && raw[1] < P.memories) {
        if (own.bank === 1) own.int = false; else if (own.bank === 2) own.int = true;
        own.edit = own.int ? Uint8Array.from(own.memory[raw[1]]) : P.demoPreset(raw[1]);
      }
    }
    return handle(raw);
  };
  return sim;
}

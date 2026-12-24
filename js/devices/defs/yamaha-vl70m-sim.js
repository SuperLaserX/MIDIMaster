// A simulated VL70-m (the demo and the tests): what its operating system does with the messages of the editor
// (docs/devices/yamaha-vl70m.md). Its voices are named as the unit's; their data is a plain one.

import * as F from './yamaha-vl70m-format.js';
import { PRESETS, XG_BANKS } from './yamaha-vl70m-data.js';
import { paramRange } from '../../core/model/memmap.js';

const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export function vl70Simulator() {
  const { PART, PART9, NAME, ELEMENT, VL_SIZE, MEMORY } = F;
  const named = (name) => F.setName(F.voiceInit(), name);
  const keep = (bank, slot, d) => F.storeMessages(bank, slot, d, {}).map((m) => Array.from(m));
  const mem = {
    system: F.systemInit(), voice: null,
    int: Array.from({ length: MEMORY[F.INT].count }, (_, i) => keep(F.INT, i, named(PRESETS[1][i]))),
    cus: Array.from({ length: MEMORY[F.CUS].count }, (_, i) => keep(F.CUS, i, F.setVlName(named(PRESETS[0][i]), PRESETS[0][i], ELEMENT))),
  };
  const ctx = () => ({ data: { system: mem.system } });
  const xg = () => mem.system[F.MODE_AT] === F.VLXG, part = () => mem.system[F.PART_AT];
  const byOffset = new Map(F.VOICE_PARAMS.filter((p) => !p.get && !p.nibbles).map((p) => [p.offset, p]));
  const range = (d, o) => { const p = byOffset.get(o); if (!p || p.size === 2) return null; const v = { ...p, ...(p.dynamic?.(d, ctx()) ?? {}) }; return v.hidden || p.signed ? null : paramRange(v); };

  const elementOf = (bank, n) => (bank === 2 ? Uint8Array.from(F.parse(mem.cus[Math.min(5, n)][1]).data) : F.setVlName(F.voiceInit().slice(ELEMENT, ELEMENT + VL_SIZE), PRESETS[bank]?.[n] ?? ''));
  /** Bank and program put a whole voice into the current one; the part's receive settings and channel stay. */
  function recall(lsb, msb, pgm) {
    const old = mem.voice, own = xg() ? (msb === 33 && lsb < 4 ? lsb : null) : Math.min(3, lsb);
    let d;
    if (own === 3) { d = F.applyVoice(mem.int[Math.min(63, pgm)], F.voiceInit()).data; d.set(elementOf(d[PART9 + 0x1b], d[PART9 + 0x1c]), ELEMENT); d = F.applyVoice(mem.int[Math.min(63, pgm)], d).data; d[F.PARTIAL] = 0; } else if (own === 2) d = F.applyVoice(mem.cus[Math.min(5, pgm)], F.voiceInit()).data;
    else {
      d = named(own === null ? (msb === 81 && XG_BANKS.get(lsb)?.[pgm]) || 'Silence' : PRESETS[own][pgm]);
      F.setVlName(d, F.voiceName(d), ELEMENT);
      if (own !== null) d.set([own, pgm], PART9 + 0x1b);
    }
    if (old) for (const o of [4, 7, ...Array.from({ length: 28 }, (_, i) => 0x30 + i)]) d[PART + o] = old[PART + o];
    if (old) d.set(old.subarray(PART9 + 2, PART9 + 0x17), PART9 + 2);
    d.set([msb, lsb, pgm], PART + 1);
    mem.voice = d;
  }
  function start(mode) {
    mem.system[F.MODE_AT] = mode;
    mem.voice = null;
    if (mode === F.VLXG) recall(0, 0, 0); else recall(0, 33, 0);
  }
  start(F.VOICE);

  function change(m) {
    const [h, , l] = m.addr, d = mem.voice;
    if (!h) { mem.system = F.applySystem([F.setMsg({}, m.addr, m.data.map((v, i) => { const p = F.SYSTEM.find((x) => x.offset === l + i && x.addr && !x.nibbles); const r = p && paramRange(p); return r ? Math.max(r.min, Math.min(r.max, v)) : v; }))], mem.system).data; return; }
    const at = F.placeOf(m.addr);
    if (at < 0 || F.UNUSED.has(at)) return;
    if (xg() && (h === 0x10 || (h === 9 && l > 0x16))) return;
    if (h === 8 && l === 3) { recall(d[PART + 2], d[PART + 1], m.data[0]); return; }
    if ([0, 0x20, 0x40, F.DIST].includes(at)) {
      const n = F.applyVoice([F.setMsg({}, m.addr, m.data)], d).data;
      const t = at === F.DIST ? F.insType(0, n) : F.typeOf(['reverb', 'chorus', 'variation'][at >> 5], n);
      if (t) mem.voice = n;
      return;
    }
    m.data.forEach((v, i) => { const r = m.data.length === 1 && range(d, at + i); d[at + i] = r ? Math.max(r.min, Math.min(r.max, v)) : v; });
    if (h === 8 && l === 0x23) d[PART + 0x70] = 128 - d[at];
    if (h === 9 && (l === 0x1b || l === 0x1c)) d.set(elementOf(d[PART9 + 0x1b], d[PART9 + 0x1c]), ELEMENT);
  }

  /** A bulk dump taken: into a memory, the system or the current voice. */
  function put(b, m) {
    const [h, , l] = m.addr;
    if (h === 0x40 && mem.int[l]) mem.int[l] = [b];
    else if (h === 0x30 && mem.cus[l]) mem.cus[l][0] = b;
    else if (h === 0x31 && mem.cus[l]) mem.cus[l][1] = b;
    else if (!h) mem.system = F.applySystem([b], mem.system).data;
    else {
      if (h === 8 && !l) recall(m.data[2], m.data[1], m.data[3]);
      if (h === 9 && l === 0x17 && !xg()) mem.voice.set(elementOf(m.data[4], m.data[5]), ELEMENT);
      const at = F.placeOf(m.addr);
      if (at >= 0 && !(xg() && (h === 0x10 || (h === 9 && l > 0x16)))) m.data.forEach((v, i) => { if (!F.UNUSED.has(at + i)) mem.voice[at + i] = v; });
    }
  }

  return {
    mem,
    handle(raw) {
      const b = Array.from(raw), kind = b[2] & 0xf0;
      if ((b[0] & 0xf0) === 0xc0) { recall(mem.bank?.[1] ?? 0, mem.bank?.[0] ?? 33, b[1]); return []; }
      if ((b[0] & 0xf0) === 0xb0 && (b[1] === 0 || b[1] === 32)) { mem.bank ??= [33, 0]; mem.bank[b[1] ? 1 : 0] = b[2]; return []; }
      if (b[0] !== 0xf0) return null;
      if (eq(b.slice(1, 2), [0x7e]) && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x43, 0, 0x41, 0x0c, 2, 0, 0, 0, 2, 0xf7]];
      if (!F.isVl(raw)) return null;
      if (F.isModeChange(b)) { if (b[3] === F.XG_MODEL ? !b[7] : b[7] < 2) start(b[3] === F.XG_MODEL || !b[7] ? F.VLXG : F.VOICE); return []; }
      const c = { deviceId: b[2] & 15 }, addr = b.slice(4, 7), [h, pp, l] = addr; // of a request
      const model = xg() && h !== 0x10 && h !== 0x20 ? F.XG_MODEL : F.MODEL;
      if (kind === 0x20) {
        const memory = { 0x40: [mem.int, 0], 0x30: [mem.cus, 0], 0x31: [mem.cus, 1] }[h];
        if (memory) { const x = memory[0][l]?.[memory[1]]; return x ? [F.bulkMsg(c, addr, F.parse(x).data)] : []; }
        if (eq(addr, [0, 0, 0])) return [F.bulkMsg(c, addr, Array.from(mem.system.subarray(0, xg() ? 7 : F.SYSTEM_BYTES)), model)];
        const k = F.BLOCKS.find((x) => x.addr[0] === h && x.addr[2] === l && (x.mode === undefined || !xg()) && (h === 8 || h === 9 ? pp === part() : x.addr[1] === pp));
        return k ? [F.bulkMsg(c, addr, Array.from(mem.voice.subarray(k.at, k.at + k.size)), model)] : [];
      }
      if (kind === 0x30) {
        const answer = (data) => { const m = F.setMsg(c, addr, data); m[3] = model; return [m]; };
        if (!h && !pp) return l < F.SYSTEM_BYTES ? answer(Array.from(mem.system.subarray(l, l + (l ? 1 : 4)))) : [];
        const at = F.placeOf(addr), r = F.VOICE_READ.find((x) => x[1] === at);
        if (!r || (r[3] !== undefined && xg())) return [];
        if ((h === 8 || h === 9) && pp !== part()) return answer([127]);
        return answer(Array.from(mem.voice.subarray(at, at + r[2])));
      }
      const m = F.parse(b);
      if (!m) return [];
      if (!m.bulk) { change(m); return []; }
      put(b, m);
      return [];
    },
  };
}

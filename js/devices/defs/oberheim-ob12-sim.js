// Demo mode: an OB-12 that answers as its OS does (tests/oberheim-ob12.test.js compares it with the OS itself). The sounds are our own.
import * as D from './oberheim-ob12-data.js';
import * as S from './oberheim-ob12-system.js';

const byNrpn = (params) => new Map(params.filter((p) => p.nrpn !== undefined).map((p) => [p.nrpn, p]));
const T = byNrpn(D.TIMBRE_PARAMS), P = byNrpn(D.PROGRAM_PARAMS);
export function simulate() {
  const some = (n) => { const d = D.putName(D.initTimbre(), `Demo ${D.slotName(n)}`); d[0x51] = 40 + ((n * 37) % 88); d[0x52] = (n * 13) % 90; d[0x0e] = n % 4; return d; };
  const st = {
    timbres: Array.from({ length: 2 * D.HALF }, (_, n) => some(n)),
    programs: Array.from({ length: 2 * D.HALF }, (_, n) => { const d = D.putName(D.initProgram(), `Demo ${D.slotName(n)}`); for (let p = 0; p < 4; p++) d[D.partAt(p)] = (n + p) & 255; return d; }),
    parts: [], at: { program: 0, timbre: 0 }, timbreMode: false, writing: false, head: null,
  };
  // the SYSTEM menu: menu 0 the list, else [menu, tab] with a cursor that each page keeps
  const sys = { edit: S.init(), kept: S.init(), menu: null, tab: 1, section: 0, pick: {}, cursor: {} };
  st.system = sys;
  const loadParts = () => { for (let p = 0; p < 4; p++) st.parts[p] = Uint8Array.from(st.timbres[st.program[D.partAt(p)]]); };
  const loadProgram = (n) => { st.at.program = n; st.program = Uint8Array.from(st.programs[n]); loadParts(); };
  const loadTimbre = (n) => { st.at.timbre = n; const p = st.program[0x0f]; st.program[D.partAt(p)] = n; st.parts[p] = Uint8Array.from(st.timbres[n]); };
  loadProgram(0);
  const clampSlot = (n) => Math.max(0, Math.min(255, n));
  const bank = (l) => { const out = new Uint8Array(l.length * l[0].length); l.forEach((d, i) => out.set(d, i * d.length)); return out; };
  function answer(what) {
    if (what < 4) return D.write(what, st.parts[what]);
    if (what === 4) return D.write(4, st.program);
    if (what > 8) return [];
    const list = what < 7 ? st.timbres : st.programs, b = what < 7 ? what - 5 : what - 7;
    return D.write(what, bank(list.slice(b * D.HALF, (b + 1) * D.HALF)));
  }
  /** The fields of the page that is open, as the unit shows them. */
  const fields = () => S.PARAMS.filter((p) => p.at[0] === sys.menu && p.at[1] === sys.tab && (!p.gate || (p.gate[1] === null ? sys.edit[p.gate[0]] : sys.edit[p.gate[0]] === p.gate[1])) && (p.pick === undefined || p.pick === (sys.pick[sys.menu] ?? 0)));
  function systemKey(k, v) {
    if (k === D.KEYS.program) { sys.kept.set(sys.edit); sys.menu = null; st.timbreMode = false; return []; }
    if (k === 127 || k === D.KEYS.escape) { if (sys.menu === null || k !== 127) { sys.menu = 0; sys.tab = 1; } return []; }
    if (sys.menu === 0) { if (k > 137 && k < 146) sys.menu = k - 137; return []; }
    const id = `${sys.menu}.${sys.tab}`, at = sys.cursor[id] ??= [0, 0];
    if (sys.menu === 4) {
      if (k === 62) at[0] = Math.max(0, at[0] - 1); else if (k === 64) at[0]++; else if (at[0] === 1 && (k === 65 || k === 66)) sys.section = Math.max(0, Math.min(7, sys.section + (k === 65 ? v : -v)));
      else if (k === 68 && sys.section === 7) { sys.menu = 0; return [...D.dump(0x7a, D.SYSTEM_AT, sys.kept), D.msg(0x7d, 0)]; }
      return [];
    }
    if (k > 56 && k < 61) { sys.tab = k - 56; return []; }
    const l = fields(), picked = l.some((p) => p.pick !== undefined), last = Math.max(0, ...l.map((p) => p.at[2]));
    if (k === 61) at[1] = 0; else if (k === 63) at[1] = 1; else if (k === 62) at[0] = Math.max(0, at[0] - 1); else if (k === 64) at[0] = Math.min(last, at[0] + 1);
    else if (k === D.KEYS.up || k === D.KEYS.down) {
      const n = k === D.KEYS.up ? v : -v;
      if (picked && at[0] === 1) { sys.pick[sys.menu] = Math.max(0, Math.min(sys.menu === 1 ? 127 : 49, (sys.pick[sys.menu] ?? 0) + n)); return []; }
      const row = l.filter((p) => p.at[2] === at[0]), p = row.find((x) => x.at[3] === at[1]) ?? row[0];
      if (p) S.turn(p, sys.edit, n);
    }
    return [];
  }
  function key(k, v) {
    if (k === D.REQUEST) return answer(v);
    if (!v) return [];
    if (k === 127 || sys.menu !== null) return systemKey(k, v);
    if (k === D.KEYS.program) { st.timbreMode = false; st.writing = false; } else if (k === D.KEYS.timbre) { st.timbreMode = true; st.writing = false; st.at.timbre = st.program[D.partAt(st.program[0x0f])]; } else if (k === D.KEYS.escape) st.writing = false;
    else if ((k === D.KEYS.up || k === D.KEYS.down) && !st.writing) { const n = k === D.KEYS.up ? v : -v; if (st.timbreMode) loadTimbre(clampSlot(st.at.timbre + n)); else loadProgram(clampSlot(st.at.program + n)); } else if (k === D.KEYS.write) {
      if (!st.writing) st.writing = true;
      else { st.writing = false; if (st.timbreMode) st.timbres[st.at.timbre] = Uint8Array.from(st.parts[st.program[0x0f]]); else st.programs[st.at.program] = Uint8Array.from(st.program); }
    }
    return [];
  }
  const nr = { hi: 127, lo: 127 }, rpn = { hi: 127, lo: 127 }, sel = { type: 0, bank: 0 };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) {
        const m = D.parse(b);
        if (!m) return [];
        if (m.command === 4) return key(m.key, m.value);
        if (m.command >= 0x40 && m.command <= 0x44) { st.head = { what: m.command - 0x40, size: m.size, got: 0, data: new Uint8Array(m.size) }; return []; }
        if (m.command === 0x7f && st.head) {
          const h = st.head; h.data.set(m.data.slice(0, Math.max(0, h.size - (m.at & 0xffff))), Math.min(h.size, m.at & 0xffff)); h.got += m.data.length;
          if (h.got === h.size) { if (h.what === 4) { st.program = D.settle(h.data); loadParts(); } else st.parts[h.what] = h.data; st.head = null; }
        }
        return [];
      }
      const s = b[0] & 0xf0, d = st.parts[st.program[0x0f]] ?? st.parts[0];
      if (s === 0xc0) { const n = b[1] + (sel.bank > 63 ? 128 : 0); if (sel.type > 63) { st.timbreMode = false; loadProgram(n); } else loadTimbre(n); return []; }
      if (s !== 0xb0) return [];
      const [, c, v] = b;
      if (c === 0) sel.type = v; else if (c === 32) sel.bank = v; else if (c === 99) nr.hi = v; else if (c === 98) nr.lo = v; else if (c === 101) rpn.hi = v; else if (c === 100) rpn.lo = v; else if (c === 6 && !rpn.hi && !rpn.lo) d[0x9c] = Math.min(24, v);
      else if (c === 38) { const n = (nr.hi << 7) | nr.lo, p = T.get(n), q = P.get(n); if (p) d[p.offset] = D.taken(p, v); else if (q) D.takeProgram(q, v, st.program); }
      else if (c === 7) d[0x63] = v; else if (c === 10) d[0x66] = v; else if (c === 5) d[0x68] = v; else if (c === 65) d[0x67] = v > 63 ? 1 : 0;
      else if (c === 126) d[0x69] = 1; else if (c === 127) d[0x69] = 0; else if (c === 68) d[0x69] = v > 63 ? 2 : d[0x69];
      return [];
    },
  };
}

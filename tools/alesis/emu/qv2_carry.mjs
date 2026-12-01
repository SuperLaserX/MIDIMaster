// The Quadraverb 2's own CONFIG carry-over, measured in its emulated firmware: for every pair of types within a function,
// a program with the first type in block 1 (every page at a distinctive value) is changed to the second type on the
// emulated front panel (CONFIG, FUNCTION, ENTER, TYPE, ENTER), and each page of the new type is matched against the old
// pages' values. Three value sets settle the cases where values coincide; what stays ambiguous between an old page and
// the default is taken as the default (the third set puts the binary pages apart: their values never carried). Prints
// the CARRY table for js/devices/defs/alesis-quadraverb2.js (per "from>to" type bytes: for each new page the old page
// it takes, -1 the type's default, -2 a trigger byte); tools/alesis/emu/check_quadraverb2.mjs checks the editor's
// setBlockTypes against the panel.
//
//   node tools/alesis/emu/qv2_carry.mjs [function 1-4 ...] > carry.json   (about 15 minutes for all four)
import { unit } from './emu.mjs';
import { harness } from './check_editor.mjs';
import { press, enter, turnTo } from './qv2_units.mjs';

const DEF = '../../../js/devices/defs/alesis-quadraverb2.js';
const Q = await import(DEF);
const def = Q.default;
const ctx = { channel: 0 };
const rd = (d, o, pg) => { let v = pg.w ? (d[o + pg.off] << 8) | d[o + pg.off + 1] : d[o + pg.off]; if (pg.min < 0) v = pg.w ? (v & 0x8000 ? v - 0x10000 : v) : (v & 0x80 ? v - 0x100 : v); return v; };
const wr = (d, o, pg, v) => { if (pg.w) { d[o + pg.off] = (v >> 8) & 0xff; d[o + pg.off + 1] = v & 0xff; } else d[o + pg.off] = v & 0xff; };
// the value sets: page i of the old type, the pair number n
const SETS = [
  (pg, i, n) => { const span = pg.max - pg.min; let v = pg.min + ((i * 7 + 3 + n) % (span + 1)); if (v === pg.def) v = pg.min + ((v - pg.min + 1) % (span + 1)); return v; },
  (pg, i, n) => { const span = pg.max - pg.min; let v = pg.max - ((i * 5 + 1 + n * 3) % (span + 1)); if (v === pg.def) v = pg.min + ((v - pg.min + 1) % (span + 1)); return v; },
  (pg, i, n) => { const span = pg.max - pg.min; return span === 1 ? pg.min + (i & 1) : pg.min + ((i * 11 + 5 + n) % (span + 1)); },
];

/** Candidates per new page for each pair of function f with value set s: [old page indices, -1 when the default]. */
function survey(f, s) {
  const b = unit('quadraverb2');
  const { send, request } = harness(b, def, ctx);
  const eff = def.objects[0];
  const fetchEdit = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  const types = Q.TYPES.filter((t) => t.f === f);
  const out = new Map();
  let n = 0;
  for (const a of types) for (const t of types) {
    if (a === t) continue;
    n++;
    const d = Q.setBlockTypes(Q.initProgram(), [a.cfg, 0, 0, 0, 0, 0, 0, 0]);
    Q.writeRoutes(d, []);
    Q.unitLoad(d);
    const bo = Q.layout(d).blocks[0].off;
    a.pages.forEach((pg, i) => { if (!pg.stub) wr(d, bo, pg, SETS[s](pg, i, n)); });
    send(Q.programMessage(Q.EDIT_BUFFER, d));
    const before = fetchEdit();
    send(Q.editMessage(1, 1, 1, 1, before[Q.P.levels + 1])); // the panel's block: 1
    press(b, 'config');
    turnTo(b, t.cfg >> 5); enter(b);
    turnTo(b, t.cfg & 31); enter(b);
    b.run(500000);
    press(b, 'program');
    const after = fetchEdit();
    if (after[Q.P.cfg] !== t.cfg) { out.set(`${a.cfg.toString(16)}>${t.cfg.toString(16)}`, null); continue; }
    const no = Q.layout(after).blocks[0].off;
    out.set(`${a.cfg.toString(16)}>${t.cfg.toString(16)}`, t.pages.map((pg) => {
      if (pg.stub) return [-2];
      const u = rd(after, no, pg);
      const c = a.pages.map((op, j) => (!op.stub && rd(before, bo, op) === u ? j : null)).filter((j) => j !== null);
      if (u === pg.def) c.push(-1);
      return c;
    }));
  }
  return out;
}

const fns = process.argv.slice(2).map(Number).filter(Boolean);
const carry = {};
const notTaken = [];
for (const f of fns.length ? fns : [1, 2, 3, 4]) {
  const runs = SETS.map((_, s) => survey(f, s));
  for (const [k, m0] of runs[0]) {
    if (!m0 || runs.some((r) => !r.get(k))) { notTaken.push(k); continue; }
    const map = m0.map((c0, i) => {
      let c = c0;
      for (const r of runs.slice(1)) c = c.filter((x) => r.get(k)[i].includes(x));
      if (c.length === 1) return c[0];
      if (c.includes(-1)) return -1;
      if (c.includes(i)) return i;
      return c.length ? c[0] : 'x';
    });
    if (map.some((x) => x >= 0 || x === 'x')) carry[k] = map;
  }
}
console.log(JSON.stringify({ carry, notTaken }));

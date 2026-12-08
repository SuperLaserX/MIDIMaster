// Test vectors for tools/sequential/vs_check.py, made by the Prophet VS editor itself
// (js/devices/defs/sequential-prophet-vs.js): programs (the factory bank's and random ones within the panel's ranges)
// as the editor sends them, the fields the editor reads in them, and live changes (NRPN for parameters and routing
// switches, the name box) with the field values they should leave in the unit's edit buffer.
// usage: node tools/sequential/vs_vectors.mjs BANK.syx OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
import def, { PARAMS, ROUTES, bankPrograms, programFrame, getField, WIDTHS, liveMessages, setName, nameOf, getRoute } from '../../js/devices/defs/sequential-prophet-vs.js';

const [bankPath, out] = process.argv.slice(2);
const factory = bankPrograms([...readFileSync(bankPath)]);
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
const fields = (d) => WIDTHS.map((_, f) => getField(d, f));
// random programs: every parameter within what its slider sets (or its list), the routing words at random
function randomProgram() {
  const d = factory[rnd(100)].slice();
  for (const p of PARAMS) {
    const n = p.nrpn?.n ?? (p.options ? p.options.filter(([, l]) => !/shown as/.test(l)).length : 100);
    const off = p.nrpn?.off ?? 0;
    p.set(d, rnd(Math.min(n, p.key === 'keyMode' ? 3 : n)) - off);
  }
  for (const r of ROUTES) r.set(d, rnd(2));
  return d;
}
const programs = [...[0, 5, 24, 25, 61, 99].map((i) => factory[i]), ...Array.from({ length: 8 }, randomProgram)];
const res = { programs: programs.map((d, k) => ({ slot: [3, 17, 50, 98, 0, 99, 11, 22, 33, 44, 55, 66, 77, 88][k], frame: programFrame(d, [3, 17, 50, 98, 0, 99, 11, 22, 33, 44, 55, 66, 77, 88][k]), fields: fields(d) })) };

// live changes on a base program (a double-mode program, so the link / double parameters are live)
const base = factory[5].slice();
res.live = { slot: 5, base: fields(base), changes: [] };
const d = base.slice();
const obj = def.objects[0];
for (const p of PARAMS) {
  if (!p.nrpn) continue;
  const lo = -(p.nrpn.off ?? 0), hi = p.nrpn.n - 1 - (p.nrpn.off ?? 0);
  for (const v of [lo, hi, lo + rnd(hi - lo + 1)]) {
    if (p.key === 'keyMode' && v > 2) continue; // 3 is read as Single (not a mode)
    if (p.key === 'keyMode') continue; // keep the double mode: the link parameters need it (checked on their own below)
    p.set(d, v);
    const msgs = liveMessages(p, v, d, 0);
    res.live.changes.push({ key: p.key, field: p.number, value: v, msgs });
  }
}
for (const r of ROUTES) {
  for (const v of [1, 0, rnd(2)]) {
    r.set(d, v);
    res.live.changes.push({ key: r.key, route: r.route, value: v, word: getRoute(d, r.route[0]), msgs: liveMessages(r, v, d, 0) });
  }
}
// the name box
setName(d, 'VECTOR 5');
res.live.name = { text: nameOf(d), msgs: obj.nameField.send(d, { channel: 0 }), fields: Array.from({ length: 8 }, (_, i) => getField(d, 78 + i)) };
// keyboard mode last (single mode, then no link-parameter message is made)
for (const v of [1, 2, 0]) { PARAMS.find((p) => p.key === 'keyMode').set(d, v); res.live.changes.push({ key: 'keyMode', field: 59, value: v, msgs: liveMessages(PARAMS.find((p) => p.key === 'keyMode'), v, d, 0) }); }
res.live.linkInSingle = liveMessages(PARAMS.find((p) => p.key === 'linkProgram'), 3, d, 0);
writeFileSync(out, JSON.stringify(res));
console.log('programs', res.programs.length, 'live changes', res.live.changes.length);

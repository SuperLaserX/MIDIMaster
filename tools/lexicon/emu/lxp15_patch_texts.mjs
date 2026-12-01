// The LXP-15 patch Scale and Offset texts in the units of the patch destination, from the v2.00 firmware run in the Z80
// emulator (board.mjs): for each algorithm and each Dest the panel offers, the unit's own display routines (bank B 2155 Scale,
// 2352 Offset; they call the destination's routine with the scaled value) are run for every Scale (0-511) and Offset
// (-8192..8191) value, as the panel's Scale / Offset page shows them. Distinct tables are kept once, coded as the generator
// tools/lexicon/lxp15_fw.py codes its tables (numeric templates and run lengths: decodeTable in lexicon-lxp15.js reads them).
//
//   node tools/lexicon/emu/lxp15_patch_texts.mjs js/devices/defs/lexicon-lxp15-patch.js     (about 2 minutes)
import { writeFileSync } from 'node:fs';
import { unit15, exchange, LXP15 } from './board.mjs';
import * as L from '../../../js/devices/defs/lexicon-lxp15.js';

const SCALE_ROUTINE = 0x2155, OFFSET_ROUTINE = 0x2352, TEXT = 0xadc3;
const b = unit15();
const c = b.cpu;

/** Run display routine `routine` (bank B) for parameter `param` as the page does (E = param, L = 3Dh): the 7-character value. */
function display(routine, param) {
  const keep = c.save(), bank = b.bank;
  b.bank = 1; c.i = 0x40; c.e = param & 0xff; c.d = 0; c.l = 0x3d; c.h = 0; c.iff1 = c.iff2 = 0;
  c.sp = 0xbb00; c.push(0xfff0); c.pc = routine;
  let n = 0;
  while (c.pc !== 0xfff0) { c.step(); if (++n > 3e6) throw new Error(`display ${routine.toString(16)} did not return`); }
  const s = String.fromCharCode(...b.mem(TEXT + 20, 7)).trim();
  c.load(keep); b.bank = bank;
  return s;
}
const put = (p, v) => b.poke(LXP15.setup + p, [v & 0x7f, (v >> 7) & 0x7f]);
// ------------------------------------------------------------------ table coding (a port of lxp15_fw.py template / compress / encode_table)
const NUM = /( *)([+-]?)(\d+)(?:\.(\d+))?/g;
function template(t) {
  const parts = [], fields = [];
  let pos = 0;
  for (const m of t.matchAll(NUM)) {
    const [, pad, sign, ip, fp] = m;
    const dec = fp ? fp.length : 0;
    let v = Number(ip + (fp || ''));
    // "-0.0" (a negative value that rounds to zero): the minus stays text
    const literal = sign === '-' && v === 0 ? `${pad}-` : '';
    parts.push(t.slice(pos, m.index).replace(/{/g, '{{').replace(/}/g, '}}') + literal);
    if (sign === '-' && !literal) v = -v;
    const zp = ip.length > 1 && ip[0] === '0' ? ip.length : 0;
    fields.push([v, 0, literal ? m[0].length - literal.length : m[0].length, dec, sign === '+' ? (v === 0 ? 2 : 1) : 0, zp]);
    parts.push(`{${fields.length - 1}}`);
    pos = m.index + m[0].length;
  }
  parts.push(t.slice(pos).replace(/{/g, '{{').replace(/}/g, '}}'));
  return [parts.join(''), fields];
}
const renderOne = (tm, fl, i) => L.decodeTable({ t: [[i + 1, tm, fl]] })[i];
function compress(texts) {
  const segs = [];
  let i = 0;
  while (i < texts.length) {
    const [tm, fl] = template(texts[i]);
    let n = 1;
    if (fl.length && i + 1 < texts.length) {
      const [tm2, fl2] = template(texts[i + 1]);
      if (tm2 === tm && fl2.length === fl.length) {
        fl.forEach((f, k) => { f[1] = fl2[k][0] - f[0]; });
        while (i + n < texts.length && renderOne(tm, fl, n) === texts[i + n]) n++;
        if (n === 1) for (const f of fl) f[1] = 0;
      }
    }
    if (renderOne(tm, fl, 0) !== texts[i]) throw new Error(`template ${texts[i]}`);
    segs.push([n, tm, fl]);
    i += n;
  }
  return segs;
}
const RUN_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function encodeTable(texts) {
  const runs = [];
  for (const t of texts) { const r = runs[runs.length - 1]; if (r && r[0] === t && r[1] < 61) r[1]++; else runs.push([t, 1]); }
  const enc = runs.length === texts.length ? { t: compress(texts) } : { d: compress(runs.map((r) => r[0])), r: runs.map((r) => RUN_CHARS[r[1]]).join('') };
  if (JSON.stringify(L.decodeTable(enc)) !== JSON.stringify(texts)) throw new Error('table coding does not read back');
  return enc;
}

const tables = [], index = new Map();
const tableId = (texts) => { const k = JSON.stringify(texts); if (!index.has(k)) { index.set(k, tables.length); tables.push(encodeTable(texts)); } return index.get(k); };
const map = {}; // alg -> {dest: [scaleTable, offsetTable]}
const t0 = Date.now();
for (const a of L.ALGS.map((x) => x.v)) {
  exchange(b, L.paramMessage(L.P.alg, a), { quiet: 2e6 });
  const dests = L.valuesOf(L.findItem(a, 'Patch Dest 1'));
  map[a] = {};
  for (const dest of dests) {
    b.poke(LXP15.setup + 29, [dest]);
    const scale = [], offset = [];
    for (let v = 0; v < 512; v++) { put(30, v); scale.push(display(SCALE_ROUTINE, 30)); }
    put(30, 256);
    for (let v = -8192; v < 8192; v++) { put(32, v & 0x3fff); offset.push(display(OFFSET_ROUTINE, 32)); }
    // patch 4 shows the same for the same Dest (spot check)
    b.poke(LXP15.setup + 50, [dest]);
    for (const v of [0, 100, 300, 511]) { put(51, v); if (display(SCALE_ROUTINE, 51) !== scale[v]) throw new Error(`patch 4 Scale ${v} differs (alg ${a} dest ${dest})`); }
    map[a][dest] = [tableId(scale), tableId(offset)];
    process.stdout.write(`alg ${a} dest ${dest}: ${scale[0]} .. ${scale[511]}, ${offset[0]} .. ${offset[16383]}  (${tables.length} tables, ${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
  }
}
const out = process.argv[2];
const body = `// Generated by tools/lexicon/emu/lxp15_patch_texts.mjs from the LXP-15 v2.00 firmware run in the Z80 emulator: the patch Scale
// (0-511) and Offset (-8192..8191) texts in the units of the patch destination, as the unit's display routines (bank B 2155,
// 2352) show them for each algorithm and Dest. TABLES: coded as lexicon-lxp15-fw.js TABLES (decodeTable); DEST[alg][dest] =
// [Scale table, Offset table] (Scale 0-511, Offset from -8192).
export const TABLES = ${JSON.stringify(tables)};
export const DEST = ${JSON.stringify(map)};
`;
if (out) writeFileSync(out, body);
console.log(`${tables.length} tables, ${body.length} bytes`);

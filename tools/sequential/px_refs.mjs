// Reads re/sequential/prophetx/edit_args.txt (the Ghidra post-script re/sequential/prophetx/ghscripts/EditArgs.java run on
// the Prophet X Main OS 2.2.2; made from tools/sequential/rev2_refs.mjs) and says, for the parameters the editor keeps as
// read (seq-prophetx-data.js KEPT, or --params), which places in the OS can reach them:
//   - a load / store in the edit buffer (E, 0x8000046C: word = layer x 1719 + parameter), its copies (C 0x80001F48, K
//     0x80003A24, S 0x80005500, M 0x80033318), the store's / load's flash page (F 0x80010DAC: bytes, layer B at + 2048) or
//     the descriptor table (D, 0x9D047498: 12-byte records) whose index resolves to that parameter;
//   - a call of the getter / setter / limit / change / audio send / MIDI send / knob / display routine with that parameter;
//   - and the places whose index stays open (a loop over the whole buffer, an index the data flow cannot follow), listed
//     by function so each can be read in the decompile (re/sequential/prophetx/px_decomp.c).
//
//   node tools/sequential/px_refs.mjs [--open] [--all] [--by-function] [--params 1,2,3]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lines = fs.readFileSync(path.join(ROOT, 're/sequential/prophetx/edit_args.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const BASE = { E: 0x8000046c, C: 0x80001f48, K: 0x80003a24, S: 0x80005500, M: 0x80033318, F: 0x80010dac, D: 0x9d047498 };
const COUNT = 1719;
const UNIT = (r) => (r === 'D' ? 12 : r === 'F' ? 1 : 2);
const LAYER_BYTES = (r) => (r === 'D' ? 0 : r === 'F' ? 2048 : 2 * COUNT);
const paramOf = (r, i) => (r === 'D' ? Math.floor(i) : r === 'F' ? ((i % 2048) + 2048) % 2048 : ((i % COUNT) + COUNT) % COUNT);
const pi = process.argv.indexOf('--params');
const KEPT = new Set(pi > 0 ? process.argv[pi + 1].split(',').map(Number) : (await import('../../js/devices/defs/seq-prophetx-data.js')).KEPT.map((k) => k[0]));
const hits = new Map(); // param -> Set of "kind func addr"
const open = new Map(); // func -> [lines]
const add = (p, what) => { if (!hits.has(p)) hits.set(p, new Set()); hits.get(p).add(what); };
const num = (s) => /^\d+$/.test(s);
// a value that is a parameter of the function: its call sites are their own CALL records (the worklist), so not open here
const viaArg = (s) => /^\?FUN_9d[0-9a-f]+ arg\d+(\+-?\d+)?(&ffff|&ff)?$/.test(s);
const note = (fn, x) => (open.get(fn) || open.set(fn, []).get(fn)).push(x);

for (const l of lines) {
  const f = l.split('\t');
  if (f[0] === 'ACC') {
    const [, fn, at, kind, reg, cs, ...rest] = f;
    const loop = rest[0] === 'loop';
    const terms = (loop ? rest.slice(1) : rest).map((t) => { const i = t.indexOf(':'); return { s: Number(t.slice(0, i)), vals: t.slice(i + 1).split(',') }; });
    const c = parseInt(cs.slice(2), 16);
    if (reg === 'P') { note(fn, `${at} ${kind} pointer ${rest.join(' ')}`); continue; }
    const unit = UNIT(reg), lay = LAYER_BYTES(reg);
    let idx = [(c - BASE[reg]) / unit];
    const openTerm = loop ? ['loop'] : [];
    for (const t of terms) {
      if (lay && t.s % lay === 0) continue; // the layer
      if (t.vals.every((v) => num(v) || viaArg(v)) && t.s % unit === 0) {
        const n = [];
        for (const a of idx) for (const v of t.vals.filter(num)) n.push(a + (t.s / unit) * Number(v));
        idx = [...new Set(n)].slice(0, 5000);
      } else openTerm.push(`${t.s}:${t.vals.join(',')}`);
    }
    if (openTerm.length) { note(fn, `${at} ${kind} ${reg} c=${cs.slice(2)} base+${(c - BASE[reg]) / unit} ${openTerm.join(' ')}`); continue; }
    for (const i of idx) add(paramOf(reg, i), `${reg}${kind.startsWith('LOAD') ? 'r' : 'w'}${reg === 'D' ? `.${Math.round((i - Math.floor(i)) * 12)}` : ''} ${fn} ${at}`);
  } else if (f[0] === 'CALL') {
    // the tag says how the argument becomes an index: P/1/offset a parameter number, E / C / D ... region / units / offsets
    const [, tag, target, fn, at, vals] = f;
    const [reg, units, offs] = tag.split('/');
    const vs = (vals || '').split(' ');
    const nums = vs.filter(num).map(Number);
    const opens = vs.filter((v) => !num(v) && !viaArg(v));
    for (const v of nums) for (const o of offs.split(',').map(Number)) {
      const i = o + Number(units) * (v | 0);
      add(reg === 'P' ? ((i % 2048) + 2048) % 2048 : paramOf(reg, i), `${reg === 'P' ? 'call' : `${reg}-call`} ${target} ${fn} ${at}`);
    }
    if (opens.length) note(fn, `${at} call ${tag} ${target} ${opens.join(' ')}${nums.length ? ` (+ ${nums.length} numbers)` : ''}`);
  }
}

const arg = new Set(process.argv.slice(2));
const ranges = (s) => { const a = [...s].sort((x, y) => x - y), r = []; for (const v of a) { const l = r[r.length - 1]; if (l && v === l[1] + 1) l[1] = v; else r.push([v, v]); } return r.map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)).join(' '); };
// the bulk places: those that reach more than 600 parameters of a layer (the Basic Program, the clamps, load / store, copies)
const reach = new Map();
for (const [p, h] of hits) for (const x of h) { const k = x.replace(/ 9d[0-9a-f]{6}$/, ''); (reach.get(k) || reach.set(k, new Set()).get(k)).add(p); }
const bulk = new Set([...reach].filter(([, s]) => s.size > 600).map(([k]) => k));
console.log(`bulk places (over 600 parameters): ${bulk.size}`);
if (arg.has('--all')) for (const k of bulk) console.log(`  ${k}`);
console.log('kept bytes reached by a resolved index or argument outside the bulk places:');
for (const p of [...KEPT].sort((a, b) => a - b)) {
  const h = [...(hits.get(p) || [])].filter((x) => !bulk.has(x.replace(/ 9d[0-9a-f]{6}$/, '')));
  if (h.length) console.log(`  ${p}: ${h.join('; ')}`);
}
if (arg.has('--by-function')) {
  console.log('by place (kept bytes):');
  for (const [k, s] of [...reach].sort()) { const kept = [...s].filter((p) => KEPT.has(p)); if (kept.length) console.log(`  ${bulk.has(k) ? '[bulk] ' : ''}${k}: ${ranges(kept)}`); }
}
if (arg.has('--open')) {
  console.log('open (read in the decompile):');
  for (const [fn, ls] of open) { console.log(`  ${fn}:`); for (const x of [...new Set(ls)]) console.log(`    ${x.slice(0, 300)}`); }
} else console.log(`open places: ${[...open.values()].reduce((n, l) => n + new Set(l).size, 0)} in ${open.size} functions (--open lists them)`);

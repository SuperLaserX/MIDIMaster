// Reads re/sequential/rev2/edit_args.txt (the Ghidra post-script re/sequential/rev2/ghscripts/EditArgs.java run on the
// Prophet Rev2 Main OS 1.2.5; made from tools/sequential/p12_refs.mjs) and says, for the parameters the editor keeps as
// read (dsi-rev2-data.js KEPT), which places in the OS can reach them:
//   - a load / store in the edit buffer (E, 0x8000236C: word = layer x 1024 + parameter), its copies (C 0x800117C8, K
//     0x8000336C, M 0x800127C8, N 0x8000494C, S 0x8000594C) or the descriptor table (D, 0x9D0D69A4: 4-byte records)
//     whose index resolves to that parameter;
//   - a call of the getter / setter / step setter / limit / change / MIDI send / event / display routine with that
//     parameter number;
//   - and the places whose index stays open (a loop over the whole buffer, an index the data flow cannot follow), listed
//     by function so each can be read in the decompile (re/sequential/rev2/rev2_decomp.c).
//
//   node tools/sequential/rev2_refs.mjs [--open] [--all] [--by-function] [--bases] [--params 1,2,3]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lines = fs.readFileSync(path.join(ROOT, 're/sequential/rev2/edit_args.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
const BASE = { E: 0x8000236c, C: 0x800117c8, K: 0x8000336c, M: 0x800127c8, N: 0x8000494c, S: 0x8000594c, D: 0x9d0d69a4 };
const pi = process.argv.indexOf('--params');
const KEPT = new Set(pi > 0 ? process.argv[pi + 1].split(',').map(Number) : (await import('../../js/devices/defs/dsi-rev2-data.js')).KEPT.map((k) => k[0]));
const hits = new Map(); // param -> Set of "kind func addr"
const open = new Map(); // func -> [lines]
const add = (p, what) => { if (!hits.has(p)) hits.set(p, new Set()); hits.get(p).add(what); };
const num = (s) => /^\d+$/.test(s);
// a value that is a parameter of the function: its call sites are their own CALL records (the worklist), so not open here
const viaArg = (s) => /^\?FUN_9d[0-9a-f]+ arg\d+(\+-?\d+)?(&ffff|&ff)?$/.test(s);

for (const l of lines) {
  const f = l.split('\t');
  if (f[0] === 'ACC') {
    const [, fn, at, kind, reg, cs, ...rest] = f;
    const loop = rest[0] === 'loop';
    const terms = (loop ? rest.slice(1) : rest).map((t) => { const i = t.indexOf(':'); return { s: Number(t.slice(0, i)), vals: t.slice(i + 1).split(',') }; });
    const c = parseInt(cs.slice(2), 16);
    const unit = reg === 'D' ? 4 : 2;
    if (reg === 'P') { (open.get(fn) || open.set(fn, []).get(fn)).push(`${at} ${kind} pointer ${rest.join(' ')}`); continue; }
    let idx = [(c - BASE[reg]) / unit];
    let openTerm = loop ? ['loop'] : [];
    for (const t of terms) {
      if (reg !== 'D' && t.s % 2048 === 0) continue; // the layer
      if (t.vals.every((v) => num(v) || viaArg(v)) && t.s % unit === 0) {
        const n = [];
        for (const a of idx) for (const v of t.vals.filter(num)) n.push(a + (t.s / unit) * Number(v));
        idx = [...new Set(n)].slice(0, 5000);
      } else openTerm.push(`${t.s}:${t.vals.join(',')}`);
    }
    if (openTerm.length) { (open.get(fn) || open.set(fn, []).get(fn)).push(`${at} ${kind} ${reg} c=${cs.slice(2)} base+${(c - BASE[reg]) / unit} ${openTerm.join(' ')}`); continue; }
    for (const i of idx) {
      const p = reg === 'D' ? Math.floor(i) : ((i % 1024) + 1024) % 1024;
      add(p, `${reg}${kind.startsWith('LOAD') ? 'r' : 'w'}${reg === 'D' ? `.${Math.round((i - Math.floor(i)) * 4)}` : ''} ${fn} ${at}`);
    }
  } else if (f[0] === 'CALL') {
    // the tag says how the argument becomes an index: P/1/offset a parameter number, E / C / D region / units / offsets
    const [, tag, target, fn, at, vals] = f;
    const [reg, units, offs] = tag.split('/');
    const vs = (vals || '').split(' ');
    const nums = vs.filter(num).map(Number);
    const opens = vs.filter((v) => !num(v) && !viaArg(v));
    for (const v of nums) for (const o of offs.split(',').map(Number)) {
      const i = o + Number(units) * (v | 0);
      const p = reg === 'D' ? i : ((i % 1024) + 1024) % 1024;
      add(p, `${reg === 'P' ? 'call' : `${reg}-call`} ${target} ${fn} ${at}`);
    }
    if (opens.length) (open.get(fn) || open.set(fn, []).get(fn)).push(`${at} call ${tag} ${target} ${opens.join(' ')}${nums.length ? ` (+ ${nums.length} numbers)` : ''}`);
  }
}

const arg = new Set(process.argv.slice(2));
console.log('kept bytes reached by a resolved index or argument:');
for (const p of [...KEPT].sort((a, b) => a - b)) {
  const h = hits.get(p);
  if (h) console.log(`  ${p}: ${[...h].join('; ')}`);
}
if (arg.has('--all')) for (const [p, h] of [...hits].sort((a, b) => a[0] - b[0])) console.log(`  all ${p}: ${h.size}`);
if (arg.has('--open')) {
  console.log('open (read in the decompile):');
  for (const [fn, ls] of open) { console.log(`  ${fn}:`); for (const x of [...new Set(ls)]) console.log(`    ${x.slice(0, 300)}`); }
} else console.log(`open places: ${[...open.values()].reduce((n, l) => n + new Set(l).size, 0)} in ${open.size} functions (--open lists them)`);

// per function: the kept bytes it reaches (as ranges)
if (arg.has('--by-function')) {
  const per = new Map();
  for (const [p, h] of hits) if (KEPT.has(p)) for (const x of h) { const fn = x.split(' ').find((t) => t.startsWith('FUN_') && !x.startsWith(`call ${t}`)) || x; const key = x.replace(/ 9d[0-9a-f]{6}$/, ''); (per.get(key) || per.set(key, new Set()).get(key)).add(p); }
  const ranges = (s) => { const a = [...s].sort((x, y) => x - y), r = []; for (const v of a) { const l = r[r.length - 1]; if (l && v === l[1] + 1) l[1] = v; else r.push([v, v]); } return r.map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`)).join(' '); };
  console.log('by place:');
  for (const [k, s] of [...per].sort()) console.log(`  ${k}: ${ranges(s)}`);
}

// the open places by the index they start from (a group's first parameter plus a selection the data flow cannot bound)
if (arg.has('--bases')) {
  const bases = new Map();
  const note = (b, where) => (bases.get(b) || bases.set(b, new Set()).get(b)).add(where);
  for (const l of lines) {
    const f = l.split('\t');
    if (f[0] === 'ACC') {
      const [, fn, at, kind, reg, cs, ...rest] = f;
      if (reg === 'P') { note('pointer', `${fn}`); continue; }
      const loop = rest[0] === 'loop';
      const terms = (loop ? rest.slice(1) : rest).map((t) => { const i = t.indexOf(':'); return { s: Number(t.slice(0, i)), vals: t.slice(i + 1).split(',') }; });
      const unit = reg === 'D' ? 4 : 2;
      const open = loop || terms.some((t) => !(reg !== 'D' && t.s % 1024 === 0) && !t.vals.every((v) => num(v) || viaArg(v)));
      if (!open) continue;
      const c = parseInt(cs.slice(2), 16);
      const b = (c - BASE[reg]) / unit;
      note(`${reg}${loop ? ' loop' : ''} ${reg === 'D' ? Math.floor(b) : ((Math.floor(b) % 1024) + 1024) % 1024}`, fn);
    } else if (f[0] === 'CALL') {
      const [, tag, target, fn, at, vals] = f;
      const vs = (vals || '').split(' ');
      if (!vs.some((v) => !num(v) && !viaArg(v))) continue;
      const [reg, , offs] = tag.split('/');
      note(`${reg === 'P' ? 'call' : reg} ${offs}`, `${fn}>${target.replace(/ arg\d+/, '')}`);
    }
  }
  console.log('open places by base:');
  for (const [b, s] of [...bases].sort((x, y) => (parseInt(x[0].split(' ').pop(), 10) || 0) - (parseInt(y[0].split(' ').pop(), 10) || 0))) console.log(`  ${b}: ${[...s].join(', ')}`);
}

// per parameter: the places outside the bulk loops (places that reach more than 600 parameters of a layer)
if (arg.has('--narrow')) {
  const reach = new Map();
  for (const [p, h] of hits) for (const x of h) { const k = x.replace(/ 9d[0-9a-f]{6}$/, ''); (reach.get(k) || reach.set(k, new Set()).get(k)).add(p); }
  const bulk = new Set([...reach].filter(([, s]) => s.size > 600).map(([k]) => k));
  console.log(`bulk places (over 600 parameters): ${[...bulk].join('; ')}`);
  for (const p of [...KEPT].sort((a, b) => a - b)) {
    const h = [...(hits.get(p) || [])].filter((x) => !bulk.has(x.replace(/ 9d[0-9a-f]{6}$/, '')));
    console.log(`  ${p}: ${h.length ? h.join('; ') : '(only the bulk loops)'}`);
  }
}

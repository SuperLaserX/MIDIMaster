// What each model's own receiver does with every value of every parameter the editor sends: for each value 0-127, a
// fresh unit takes the editor's live-edit message of every parameter of an object at that value, then the object is read
// back with the unit's own dump; the stored value of each parameter is recorded. Reports the parameters whose values the
// editor offers but the unit does not keep as sent (and what it keeps instead), and the values it keeps beyond them.
//
//   node tools/virus/abc/probe.mjs [a28|b49|classic|c66|rxl|rackc ...] [--json out.json]
//
// Objects: single (70 / 71 to the single-mode edit buffer, read with 30 00 40), multi (72 to the multi edit buffer in
// multi mode, parts 1 and 4 and the common settings, read with 31 00 00), global (72, read with 35).
import { writeFileSync } from 'node:fs';
import { unit, exchange, present, MODELS } from './emu.mjs';
import { DEFS } from './check_editor.mjs';

const H = (cmd, ...b) => [0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, cmd, ...b, 0xf7];
const dataOf = (m) => (m && m.length >= 267 ? m.slice(9, 265) : null);

export async function probe(key) {
  const def = (await import(DEFS[key][1])).default;
  const obj = (k) => def.objects.find((o) => o.key === k);
  const out = {};
  const plans = [
    { name: 'single', o: obj('single'), setup: () => [], read: H(0x30, 0x00, 0x40), filter: (p) => true,
      // p.live: a byte the Virus edits through another page / index (the Rack's filter select: page B 122)
      msg: (p, v) => {
        if (!p.live) return H(0x70 + (p.offset >> 7), 0x40, p.offset & 127, v);
        const d = new Uint8Array(256); d[p.offset] = (v << (p.shift || 0)) & 0x7f;
        const [pg, ix, x] = p.live(d);
        return H(0x70 + pg, 0x40, ix, x);
      }, at: (p) => p.offset },
    { name: 'multi', o: obj('multi'), setup: () => [H(0x72, 0x00, 122, 0x02)], read: H(0x31, 0x00, 0x00), filter: (p) => p.part === undefined || p.part === 0 || p.part === 3,
      msg: (p, v) => (p.part === undefined ? H(0x72, 0x00, p.offset, v) : H(0x72, p.part, p.page, v)), at: (p) => p.offset },
    { name: 'global', o: obj('global'), setup: () => [], read: H(0x35), filter: (p) => !/device\s*id|dump\s*rx/i.test(p.label),
      msg: (p, v) => H(0x72, 0x00, p.offset, v), at: (p) => p.offset },
  ];
  for (const plan of plans) {
    const params = plan.o.params.filter((p) => !p.readOnly && !p.get && plan.filter(p));
    const stored = new Map(params.map((p) => [p.key, []]));
    const sideEffects = new Map();
    for (let v = 0; v < 128; v++) {
      const b = unit(key);
      for (const m of plan.setup()) exchange(b, m, { quiet: 500000 });
      const before = dataOf(exchange(b, plan.read, { quiet: 1e6 })[0]);
      const bulk = [];
      for (const p of params) {
        const r = exchange(b, plan.msg(p, v), { quiet: 20000 });
        if (r.length) sideEffects.set(p.key, `${p.label}: the unit sent ${r.length} message(s) back`);
        bulk.push(...r);
      }
      b.run(3e6);
      const after = dataOf(exchange(b, plan.read, { quiet: 1e6 }).find((m) => m[0] === 0xf0 && m.length >= 267));
      if (!after) { for (const p of params) stored.get(p.key).push(null); continue; }
      for (const p of params) stored.get(p.key).push(p.bits ? (after[plan.at(p)] >> (p.shift || 0)) & ((1 << p.bits) - 1) : after[plan.at(p)]);
    }
    const res = [];
    for (const p of params) {
      const s = stored.get(p.key);
      const offered = p.options ? p.options.map(([x]) => x) : Array.from({ length: (p.max ?? 127) - (p.min ?? 0) + 1 }, (_, i) => (p.min ?? 0) + i);
      const lost = offered.filter((v) => s[v] !== v);
      const kept = s.map((x, v) => (x === v ? v : null)).filter((x) => x !== null);
      const beyond = kept.filter((v) => !offered.includes(v));
      res.push({ key: p.key, label: p.label, offset: p.offset, page: p.page, part: p.part, offered: [Math.min(...offered), Math.max(...offered)], keptRange: kept.length ? [Math.min(...kept), Math.max(...kept)] : null,
        lost: lost.map((v) => [v, s[v]]), beyond, side: sideEffects.get(p.key) });
    }
    out[plan.name] = res;
  }
  // the global settings as a whole dump (12 01 66, the header the Virus itself sends): every byte at v, read back
  {
    const go = obj('global');
    const keep = new Array(256).fill(null).map(() => []);
    for (let v = 0; v < 128; v++) {
      const b = unit(key);
      const d = new Array(256).fill(v);
      const m = [0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x12, 0x01, 0x66, ...d];
      let s = 0; for (let i = 5; i < m.length; i++) s += m[i];
      m.push(s & 0x7f, 0xf7);
      exchange(b, m, { quiet: 1.5e6 });
      const after = dataOf(exchange(b, H(0x35), { quiet: 1e6 })[0]);
      for (let i = 0; i < 128; i++) keep[i].push(after ? after[i] : null);
    }
    out.globalDump = go.params.map((p) => {
      const s = keep[p.offset];
      const kept = s.map((x, v) => (x === v ? v : null)).filter((x) => x !== null);
      return { key: p.key, label: p.label, offset: p.offset, keptRange: kept.length ? [Math.min(...kept), Math.max(...kept)] : null, kept: kept.length };
    });
  }
  return out;
}

/** Which message edits each multi byte: every page (70-72), index 0-127 and part byte 00 / 03, at the values 1 and 34, each
 * sent alone to a fresh unit in multi mode (72 00 7A 02); the multi edit buffer read before and after (31 00 00). */
export function findMulti(key) {
  const res = {};
  for (const vv of [1, 0x22]) for (const page of [0x70, 0x71, 0x72]) for (const pp of [0x00, 0x03]) for (let ii = 0; ii < 128; ii++) {
    if (page === 0x72 && [93, 99, 105, 122].includes(ii)) continue; // device ID, dump receive, multi program change, play mode
    const b = unit(key);
    const q = (m, quiet = 600000) => exchange(b, m, { quiet });
    q(H(0x72, 0x00, 122, 0x02));
    const before = dataOf(q(H(0x31, 0x00, 0x00))[0]);
    q(H(page, pp, ii, vv), 100000);
    const after = dataOf(q(H(0x31, 0x00, 0x00))[0]);
    for (let o = 0; o < 256; o++) if (before[o] !== after[o] && o !== 1) (res[o] ??= []).push(`${page.toString(16)} ${pp.toString(16).padStart(2, '0')} ${ii}=${vv}${after[o] !== vv ? `(->${after[o]})` : ''}`);
  }
  return res;
}

if (process.argv[1] && import.meta.url.endsWith('probe.mjs')) {
  const args = process.argv.slice(2);
  const fi = args.indexOf('--find');
  if (fi >= 0) {
    const dir = args.splice(fi, 2)[1];
    for (const k of args.length ? args : Object.keys(DEFS)) if (present(k)) writeFileSync(`${dir}/find_${k}.json`, JSON.stringify(findMulti(k)));
    process.exit(0);
  }
  const ji = args.indexOf('--json');
  const json = ji >= 0 ? args.splice(ji, 2)[1] : null;
  const all = {};
  for (const k of args.length ? args : Object.keys(DEFS)) {
    if (!present(k)) continue;
    const t0 = Date.now();
    const r = await probe(k);
    all[k] = r;
    console.log(`== ${MODELS[k].name} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    for (const [obj, list] of Object.entries(r)) {
      if (obj === 'globalDump') {
        const g = Object.fromEntries((r.global || []).map((x) => [x.key, x]));
        for (const x of list) console.log(`  global dump ${x.key} ${x.label}: kept ${x.keptRange ? x.keptRange.join('-') : 'none'}${g[x.key] ? `; parameter change kept ${g[x.key].keptRange ? g[x.key].keptRange.join('-') : 'none'}` : ''}`);
        continue;
      }
      for (const x of list) {
        if (!x.lost.length && !x.side) continue;
        const lostTxt = x.lost.length > 6 ? `${x.lost.length} values not kept (${x.lost.slice(0, 4).map(([a, b]) => `${a}->${b}`).join(' ')} ...)` : x.lost.map(([a, b]) => `${a}->${b}`).join(' ');
        console.log(`  ${obj} ${x.key} ${x.label}: offered ${x.offered.join('-')}, kept ${x.keptRange ? x.keptRange.join('-') : 'none'}; ${lostTxt}${x.side ? `; ${x.side}` : ''}`);
      }
    }
  }
  if (json) writeFileSync(json, JSON.stringify(all, null, 1));
}

// Generated programs through the model's own OS in the H8/300H emulator (queue row 60): the program's Generator page
// (js/devices/generic/generator.js) makes random children, a mix, a mutation, a program made of alternate parts, four
// morph steps and a pad move; each goes as the page sends it (send 'all': the whole program to the edit buffer, as
// every change of the Program page does) and the edit buffer read back must equal the editor's program (the bits the
// OS sets itself aside, as tools/novation/h8/check_editor.mjs masks them).
//
//   node tools/novation/h8/gen_check.mjs [sn2rack|sn2kbd|nova2|sn1|nova ...]
// Needs the OS images and factory files as check_editor.mjs does.
import { factory, exchange, globalChannel } from './novation.mjs';
import { masks } from './check_editor.mjs';
import * as G from '../../../js/devices/generic/generator.js';

const DEFS = { sn2rack: 'novation-supernova2.js', sn2kbd: 'novation-supernova2.js', nova2: 'novation-nova2.js', sn1: 'novation-supernova.js', nova: 'novation-nova.js' };
const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x))));
const diffs = (a, b, mask) => {
  const d = [];
  for (let i = 0; i < a.length; i++) { const ign = mask.get(i) ?? 0; if (ign !== 0xff && ((a[i] ?? -1) & ~ign) !== ((b?.[i] ?? -1) & ~ign)) d.push(`${i}:${b?.[i]}!=${a[i]}`); }
  return d;
};

let failed = 0;
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['sn2rack', 'nova2', 'sn1', 'nova']) {
  const t0 = Date.now();
  const def = (await import(`../../../js/devices/defs/${DEFS[name]}`)).default;
  const m = factory(name);
  const ctx = { deviceId: 0x7f, channel: globalChannel(m), names: {}, data: {}, loaded: new Set(), settings: {} };
  const api = { ctx, g: { client: { s: { timeout: 2500, bytesPerSecond: 3000 }, async request(bytes, opts = {}) {
    const replies = exchange(m, Array.from(bytes), {});
    return { messages: replies.filter((raw) => (opts.collect ? opts.collect(null, raw) : true)).map((raw) => ({ raw })) };
  } } } };
  const prog = def.objects.find((o) => o.generator);
  const mask = masks(name, def).program;
  const cur = await prog.fetch(api);
  const r1 = G.child(prog, cur, cur, 'random', { random: G.rng(101), ctx });
  const r2 = G.child(prog, cur, cur, 'random', { random: G.rng(202), ctx });
  const { parts } = G.genesOf(prog);
  const progs = [
    ['random 1', r1], ['random 2', r2],
    ['mix', G.child(prog, r1, r2, 'mix', { random: G.rng(3), ctx })],
    ['mix with the edit buffer', G.child(prog, cur, r2, 'mix', { random: G.rng(5), ctx })],
    ['mutate', G.child(prog, r1, r2, 'mutate', { random: G.rng(4), spread: 0.1, ctx })],
    ['patch maker', G.patchMaker(prog, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
    ...[0.1, 0.45, 0.55, 0.9].map((t) => [`morph ${t}`, G.child(prog, cur, r2, 'morph', { t, keep: ['name'], ctx })]),
  ];
  const pad = G.padParams(prog).find((p) => /cutoff/i.test(p.label)) || G.padParams(prog)[0];
  progs.push(['pad', G.withPad(prog, progs.at(-1)[1], [[pad.key, 0.8]], { ctx })]);
  const bad = [];
  for (const [label, d] of progs) {
    exchange(m, flat(G.sendMode(prog) === 'all' ? prog.sendAll.build(d, ctx) : prog.sendAll.build(d, ctx)), {});
    const df = diffs(d, await prog.fetch(api), mask);
    if (df.length) bad.push(`${label}: ${df.slice(0, 6).join(' ')}`);
  }
  exchange(m, flat(prog.sendAll.build(cur, ctx)), {});
  const back = diffs(cur, await prog.fetch(api), mask);
  console.log(`${name}: ${progs.length} generated programs sent as the page sends them (send '${G.sendMode(prog)}': the whole program): ${bad.length ? `${bad.length} differ` : 'the edit buffer equal after each'}; the edit buffer restored${back.length ? ': differs' : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  bad.forEach((b) => console.log('  ', b));
  failed += bad.length + back.length;
}
process.exitCode = failed ? 1 : 0;

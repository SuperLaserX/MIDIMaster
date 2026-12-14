// The program Generator on a SuperNova II over MIDI (queue row 60a): the editor's own fetch and send (the whole program
// to the current part's edit buffer, as the Generator page sends every result: send 'all') against the unit, through
// python-rtmidi (tools/virus/live_client.mjs, the definition's 40 ms between SysEx messages). Nothing is stored.
//
// 1. Backup: the current program (03), the current performance (08: the 8 parts' programs, 05, 1B, 20) and the global
//    data (10) as the unit sends them, saved to OUT (backup_*.syx: send them back with tools/novation/sn2live.py raw).
// 2. Generated programs as tools/novation/h8/gen_check.mjs makes them (two random children, mixes, a mutation, a patch
//    maker result, four morph steps, a pad move), each sent whole and read back: it must equal the editor's program
//    apart from the bits the OS sets on every dump (masks() of tools/novation/h8/check_editor.mjs: format markers, the
//    derived 209, two reserved bytes the transmitter clears).
// 3. Restore: the backed-up program messages sent back as the unit sent them (00 pp, 1E pp), then the program,
//    performance and global read again and compared with the backup byte for byte.
//
//   node tools/novation/gen_live.mjs [--port "2- SuperNova"] [--seed N] [--out re/sn2/live/gen60a]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { openLive } from '../virus/live_client.mjs';
import { masks } from './h8/check_editor.mjs';
import * as G from '../../js/devices/generic/generator.js';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const PORT = opt('--port', '2- SuperNova');
const SEED = Number(opt('--seed', '0'));
const OUT = opt('--out', 're/sn2/live/gen60a');
const mod = await import('../../js/devices/defs/novation-supernova2.js');
const def = mod.default;
const { msg } = mod;
const hex = (b) => Buffer.from(b).toString('hex');
const diffs = (a, b, mask) => {
  const d = [];
  for (let i = 0; i < a.length; i++) { const ign = mask.get(i) ?? 0; if (ign !== 0xff && ((a[i] ?? -1) & ~ign) !== ((b?.[i] ?? -1) & ~ign)) d.push(`${i}:${b?.[i]}!=${a[i]}`); }
  return d;
};

const L = await openLive(PORT, { minGap: def.minGap });
const ctx = { deviceId: 0x7f, channel: 0, names: {}, data: {}, loaded: new Set(), settings: {} };
const api = { ctx, g: { client: L.client }, send: L.send };
const prog = def.objects.find((o) => o.generator);
const mask = masks('sn2rack', def).program;
const typeOf = mod._test.typeOf;
/** The raw messages of a request (as the unit sends them), the types given, count of them. */
async function raw(request, types, count) {
  const r = await L.client.request(Uint8Array.from(request), {
    collect: (_m, x) => types.includes(typeOf(x)), complete: (list) => list.length >= count, timeout: 6000, quiet: 2500, resolveOnQuiet: true,
  });
  return r.messages.map((m) => Uint8Array.from(m.raw));
}
const state = async () => ({
  program: await raw(msg.currentProgramRequest(ctx), [0x00, 0x1e], 2),
  performance: await raw(msg.currentPerformanceRequest(ctx), [0x00, 0x1e, 0x05, 0x1b, 0x20], 19),
  global: await raw(msg.globalRequest(ctx), [0x0f, 0x15], 2),
});
const same = (a, b) => a.length === b.length && a.every((m, i) => hex(m) === hex(b[i]));

let failed = 0;
let before = null;
try {
  before = await state();
  if (before.program.length < 2 || before.performance.length < 19 || before.global.length < 2) { const n = [before.program, before.performance, before.global].map((x) => x.length).join(' / '); before = null; throw new Error(`the backup is incomplete (${n} messages): nothing sent`); }
  mkdirSync(OUT, { recursive: true });
  for (const [k, list] of Object.entries(before)) writeFileSync(path.join(OUT, `backup_${k}.syx`), Buffer.concat(list.map((m) => Buffer.from(m))));
  const part = before.program[0][8];
  const cur = await prog.fetch(api);
  console.log(`backup saved to ${OUT}: program "${prog.name(cur)}" (${part === 8 ? 'program mode' : part === 9 ? 'the current part' : `part ${part + 1}`}), the performance (${before.performance.length} messages), the global data`);

  const r1 = G.child(prog, cur, cur, 'random', { random: G.rng(101 + SEED), ctx });
  const r2 = G.child(prog, cur, cur, 'random', { random: G.rng(202 + SEED), ctx });
  const { parts } = G.genesOf(prog);
  const progs = [
    ['random 1', r1], ['random 2', r2],
    ['mix', G.child(prog, r1, r2, 'mix', { random: G.rng(3 + SEED), ctx })],
    ['mix with the edit buffer', G.child(prog, cur, r2, 'mix', { random: G.rng(5 + SEED), ctx })],
    ['mutate', G.child(prog, r1, r2, 'mutate', { random: G.rng(4 + SEED), spread: 0.1, ctx })],
    ['patch maker', G.patchMaker(prog, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
    ...[0.1, 0.45, 0.55, 0.9].map((t) => [`morph ${t}`, G.child(prog, cur, r2, 'morph', { t, keep: ['name'], ctx })]),
  ];
  const pad = G.padParams(prog).find((p) => /cutoff/i.test(p.label)) || G.padParams(prog)[0];
  progs.push(['pad', G.withPad(prog, progs.at(-1)[1], [[pad.key, 0.8]], { ctx })]);
  const bad = [];
  const t0 = Date.now();
  for (const [label, d] of progs) {
    await L.send(prog.sendAll.build(d, ctx));
    const df = diffs(d, await prog.fetch(api), mask);
    if (df.length) bad.push(`${label}: ${df.slice(0, 8).join(' ')}`);
  }
  console.log(`${progs.length} generated programs sent as the page sends them (send '${G.sendMode(prog)}': the whole program): ${bad.length ? `${bad.length} differ` : 'the edit buffer equal after each'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  bad.forEach((b) => console.log('  ', b));
  failed += bad.length;
} catch (e) {
  console.log(`stopped: ${e.message}`);
  failed++;
} finally {
  // the program back as the unit sent it (00 pp, 1E pp), then program, performance and global compared with the backup
  if (before) {
    await L.send(before.program.map((m) => Array.from(m)));
    await L.sleep(300);
    const after = await state();
    for (const k of ['program', 'performance', 'global']) {
      const ok = same(before[k], after[k]);
      if (!ok) { failed++; writeFileSync(path.join(OUT, `after_${k}.syx`), Buffer.concat(after[k].map((m) => Buffer.from(m)))); }
      console.log(`restored: ${k} ${ok ? 'equal to the backup byte for byte' : `DIFFERS from the backup (after_${k}.syx)`}`);
    }
  }
  await L.close();
}
process.exitCode = failed ? 1 : 0;

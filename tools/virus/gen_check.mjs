// Generated singles through each Virus model's own host OS in its emulator (queue row 60): the A / B / C family in the
// 8051 host emulator (tools/virus/abc), the Snow in the uPSD3212 emulator (tools/virus/snow; the TI2's host OS is the
// same code, access-virus-ti-models.md). The single's Generator page (js/devices/generic/generator.js) makes random
// children, a mix, a mutation, a single made of alternate parts, four morph steps and a pad move; each is sent whole into
// the single-mode edit buffer (Play, the morpher's first move), then each as the page sends it after the one before (the
// changes as their parameter messages, or the whole single when a change has none or the whole is quicker: counted);
// the edit buffer read back (30 00 40) must equal the editor's single after every step (bytes 1-3 aside: the OS writes
// them, as tools/virus/abc/check_editor.mjs and snow/check_editor.mjs skip them).
//
// ti2 runs the same on a Virus TI / TI2 over USB (queue row 60a; python-rtmidi through tools/virus/live_client.mjs, the
// port "Virus TI Synth", the TI definition's 20 ms between SysEx messages): the single-mode edit buffer only, nothing
// stored. Before anything is sent the edit buffer is read and saved (--out DIR/ti2_before.syx, a dump to send back with
// tools/virus/vtilive.py send); at the end it is sent back and read back (equal but bytes 1-3: status, original bank
// and patch, which the OS writes for a single that arrives by SysEx: 00 40 then).
//
//   node tools/virus/gen_check.mjs [a28|b49|classic|c66|rxl|rackc|snow|ti2 ...] [--seed N] [--port NAME] [--out DIR]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as G from '../../js/devices/generic/generator.js';

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); if (i < 0) return dflt; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const SEED = Number(opt('--seed', '0'));
const PORT = opt('--port', 'Virus TI Synth');
const OUT = opt('--out', 're/virus/live');
const ABC = { a28: 'access-virus-a.js', b49: 'access-virus-b.js', classic: 'access-virus-classic.js', c66: 'access-virus-c.js', rxl: 'access-virus-rack-xl.js', rackc: 'access-virus-rack.js' };
const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x))));
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const EB = new Set([1, 2, 3]);
const diffs = (want, got) => { const d = []; for (let i = 0; i < want.length; i++) if (!EB.has(i) && want[i] !== got?.[i]) d.push(`${i}:${got?.[i]}!=${want[i]}`); return d; };

async function machine(key) {
  if (key === 'ti2') {
    const { openLive } = await import('./live_client.mjs');
    const mod = await import('../../js/devices/defs/access-virus-ti2.js');
    const L = await openLive(PORT, { minGap: mod.default.minGap });
    await L.sleep(500); // the report the Virus sends when its input is opened (73 40 40 00) passes
    return { def: mod.default, T: mod._test, client: L.client, send: (m) => L.send(m), close: L.close, live: true };
  }
  if (key === 'snow') {
    const E = await import('./snow/emu.mjs');
    const { emulatedClient } = await import('./snow/check_editor.mjs');
    if (!E.present()) return null;
    const mod = await import('../../js/devices/defs/access-virus-snow.js');
    const b = E.unit();
    return { def: mod.default, T: mod._test, client: emulatedClient(b, E.exchange), send: (m) => E.exchange(b, flat(m), { quiet: 400000 * 2 }) };
  }
  const E = await import('./abc/emu.mjs');
  if (!E.present(key)) return null;
  const mod = await import(`../../js/devices/defs/${ABC[key]}`);
  const b = E.unit(key);
  const client = {
    s: { timeout: 2500 },
    async request(bytes, opts = {}) {
      const got = [];
      const start = b.cpu.cycles;
      E.exchange(b, Array.from(bytes), { quiet: Math.min(opts.quiet ?? 2000, 4000) * 1000, max: (opts.timeout ?? 10000) * 4000,
        each: (raw) => { if (!opts.collect || opts.collect(null, raw)) got.push(raw); }, done: () => (opts.complete ? opts.complete(got) : false) });
      if (opts.gapAfter && b.cpu.cycles < start + opts.gapAfter * 1000) b.run(start + opts.gapAfter * 1000 - b.cpu.cycles);
      if (!got.length && !opts.resolveOnQuiet) throw new Error('no reply');
      return { messages: got.map((raw) => ({ raw })) };
    },
  };
  return { def: mod.default, T: mod.default._test, client, send: (m) => E.exchange(b, flat(m), { quiet: 400000 }) };
}

let failed = 0;
for (const key of argv.length ? argv : [...Object.keys(ABC), 'snow']) {
  const t0 = Date.now();
  const U = await machine(key);
  if (!U) { console.log(`${key}: skipped (the OS image is not present)`); continue; }
  const ctx = { deviceId: 0x10, channel: 0, data: {}, names: {}, loaded: new Set(), settings: {} };
  const api = { ctx, g: { client: U.client }, send: U.send };
  const so = U.def.objects.find((o) => o.generator);
  if (U.T?.unit) U.T.unit.part = 0x40; // the single-mode edit buffer
  const cur = await so.fetch(api);
  if (U.live) {
    const file = path.join(OUT, `${key}_before.syx`);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(file, Uint8Array.from(asList(so.toSyx(cur, ctx)).flat()));
    console.log(`${key}: the edit buffer "${so.name(cur)}" saved to ${file} (bytes 1-3: ${[1, 2, 3].map((i) => cur[i].toString(16).padStart(2, '0')).join(' ')})`);
  }
  // a live unit gets its edit buffer back also when a step fails
  const run = async () => {
    const r1 = G.child(so, cur, cur, 'random', { random: G.rng(101 + SEED), ctx });
    const r2 = G.child(so, cur, cur, 'random', { random: G.rng(202 + SEED), ctx });
    const { parts } = G.genesOf(so);
    const progs = [
      ['random 1', r1], ['random 2', r2],
      ['mix', G.child(so, r1, r2, 'mix', { random: G.rng(3 + SEED), ctx })],
      ['mix with the edit buffer', G.child(so, cur, r2, 'mix', { random: G.rng(5 + SEED), ctx })],
      ['mutate', G.child(so, r1, r2, 'mutate', { random: G.rng(4 + SEED), spread: 0.1, ctx })],
      ['patch maker', G.patchMaker(so, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
      ...[0.1, 0.45, 0.55, 0.9].map((t) => [`morph ${t}`, G.child(so, cur, r2, 'morph', { t, keep: ['name'], ctx })]),
    ];
    const pad = G.padParams(so).find((p) => /cutoff/i.test(p.label)) || G.padParams(so)[0];
    progs.push(['pad', G.withPad(so, progs.at(-1)[1], [[pad.key, 0.8]], { ctx })]);
    const bad = [];
    for (const [label, d] of progs) {
      await U.send(so.sendAll.build(d, ctx));
      const df = diffs(d, await so.fetch(api));
      if (df.length) bad.push(`${label}: ${df.slice(0, 6).join(' ')}`);
    }
    console.log(`${key}: ${progs.length} generated singles sent whole into the edit buffer: ${bad.length ? `${bad.length} differ` : 'read back equal'}`);
    bad.forEach((x) => console.log('  ', x));
    const cost = (msgs) => msgs.reduce((n, m) => n + (m.length * 1000) / 3125 + (m[0] === 0xf0 ? U.def.minGap : 0), 0);
    const steps = [];
    let whole = 0, quicker = 0, n = 0;
    await U.send(so.sendAll.build(progs[0][1], ctx));
    for (let i = 1; i < progs.length; i++) {
      const [label, d] = progs[i];
      const list = G.changeMessages(so, progs[i - 1][1], d, ctx);
      if (!list) { whole++; await U.send(so.sendAll.build(d, ctx)); } else {
        const msgs = list.flatMap((c) => asList(c.out));
        n += msgs.length;
        if (cost(msgs) > cost(asList(so.sendAll.build(d, ctx)))) quicker++;
        for (const c of list) await U.send(c.out);
      }
      const df = diffs(d, await so.fetch(api));
      if (df.length) steps.push(`${label}: ${df.slice(0, 6).join(' ')}`);
    }
    await U.send(so.sendAll.build(cur, ctx));
    const end = await so.fetch(api);
    const back = diffs(cur, end);
    console.log(`${key}: the same one after another as the page sends them (${progs.length - 1 - whole} as parameter changes, ${n} messages; ${whole} whole; ${quicker} slower than the whole single, which the page sends instead): ${steps.length ? `${steps.length} differ` : 'read back equal after each'}; the edit buffer restored${back.length ? `: differs ${back.slice(0, 6).join(' ')}` : ''}${U.live ? ` (bytes 1-3 now ${[1, 2, 3].map((i) => end[i].toString(16).padStart(2, '0')).join(' ')})` : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    steps.forEach((x) => console.log('  ', x));
    return bad.length + steps.length + back.length;
  };
  try {
    failed += await run();
  } catch (e) {
    if (U.live) { await U.send(so.sendAll.build(cur, ctx)); console.log(`${key}: stopped (${e.message}); the edit buffer sent back`); }
    throw e;
  } finally {
    await U.close?.();
  }
}
process.exitCode = failed ? 1 : 0;

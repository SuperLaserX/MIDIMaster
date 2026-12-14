// Generated patches through the JP-8000's own OS v1.05 in the H8/300H emulator (emu.mjs; queue row 60): the patch's
// Generator page (js/devices/generic/generator.js) makes random children, a mix, a mutation, a patch made of alternate
// parts, four morph steps and a pad move; each is sent whole to the temporary patch (Play, the morpher's first move),
// then each as the page sends it after the one before (the changes as their DT1s, or the whole patch: counted), for the
// upper and the lower part; the temporary patch read back (RQ1) must equal the editor's patch after every step (the
// assign indicators ECh-EEh aside: the OS sets them from the depths, as tools/roland/jp8000/check_editor.mjs skips them).
//
//   node tools/roland/jp8000/gen_check.mjs [--fresh]
// Needs the OS image (not in git): re/jp8080/fw/jp8000_v1.05.bin.
import { boot, exchange, stream } from './emu.mjs';
import * as G from '../../../js/devices/generic/generator.js';

const DEF = '../../../js/devices/defs/roland-jp8000.js';
const def = (await import(new URL(DEF, import.meta.url))).default;
const m = boot({ fresh: process.argv.includes('--fresh') });
const client = {
  s: { timeout: 2500, bytesPerSecond: 3000 },
  async request(bytes, opts = {}) {
    const replies = exchange(m, Array.from(bytes), { max: 4e9 });
    const messages = replies.filter((raw) => (opts.collect ? opts.collect(null, raw) : true)).map((raw) => ({ raw }));
    if (!messages.length) throw new Error('no reply');
    return { messages };
  },
  send(bytes) { stream(m, [bytes]); },
};
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const api = { ctx, g: { client }, send: (out) => stream(m, asList(out)), toast: () => {} };
const asList = (out) => (out == null ? [] : Array.isArray(out) && typeof out[0] === 'number' ? [out] : Array.from(out, (x) => Array.from(x)));
const SKIP = new Set([0xec, 0xed, 0xee]);
const diffs = (want, got) => { const d = []; for (let i = 0; i < want.length; i++) if (!SKIP.has(i) && want[i] !== got[i]) d.push(`${i.toString(16)}h:${got[i]}!=${want[i]}`); return d; };
const patch = def.objects.find((o) => o.key === 'patch');
const send = (out) => stream(m, asList(out));

const a = patch.init();
const r1 = G.child(patch, a, a, 'random', { random: G.rng(101), ctx });
const r2 = G.child(patch, a, a, 'random', { random: G.rng(202), ctx });
const { parts } = G.genesOf(patch);
const progs = [
  ['random 1', r1], ['random 2', r2],
  ['mix', G.child(patch, r1, r2, 'mix', { random: G.rng(3), ctx })],
  ['mutate', G.child(patch, r1, r2, 'mutate', { random: G.rng(4), spread: 0.1, ctx })],
  ['patch maker', G.patchMaker(patch, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
  ...[0.1, 0.45, 0.55, 0.9].map((t) => [`morph ${t}`, G.child(patch, r1, r2, 'morph', { t, keep: ['name'], ctx })]),
];
const pad = G.padParams(patch).find((p) => /CUTOFF/.test(p.label)) || G.padParams(patch)[0];
progs.push(['pad', G.withPad(patch, progs.at(-1)[1], [[pad.key, 0.85]], { ctx })]);

const cost = (msgs) => msgs.reduce((n, x) => n + (x.length * 1000) / 3125 + (x[0] === 0xf0 ? def.minGap : 0), 0);
let failed = 0;
const t0 = Date.now();
for (const part of ['upper', 'lower']) {
  patch.target.set(part);
  const bad = [];
  for (const [label, d] of progs) {
    send(patch.sendAll.build(d, ctx));
    const df = diffs(d, await patch.fetch(api));
    if (df.length) bad.push(`${label}: ${df.slice(0, 6).join(' ')}`);
  }
  console.log(`${part}: ${progs.length} generated patches sent whole to the temporary patch: ${bad.length ? `${bad.length} differ` : 'read back equal'}`);
  bad.forEach((b) => console.log('  ', b));
  const steps = [];
  let whole = 0, quicker = 0, n = 0;
  send(patch.sendAll.build(progs[0][1], ctx));
  for (let i = 1; i < progs.length; i++) {
    const [label, d] = progs[i];
    const list = G.changeMessages(patch, progs[i - 1][1], d, ctx);
    if (!list) { whole++; send(patch.sendAll.build(d, ctx)); } else {
      const msgs = list.flatMap((c) => asList(c.out));
      n += msgs.length;
      if (cost(msgs) > cost(asList(patch.sendAll.build(d, ctx)))) quicker++;
      for (const c of list) send(c.out);
    }
    const df = diffs(d, await patch.fetch(api));
    if (df.length) steps.push(`${label}: ${df.slice(0, 6).join(' ')}`);
  }
  console.log(`${part}: the same one after another as their changes (${progs.length - 1 - whole} as DT1 changes, ${n} messages; ${whole} whole; ${quicker} slower than the whole patch, which the page sends instead): ${steps.length ? `${steps.length} differ` : 'read back equal after each'}`);
  steps.forEach((b) => console.log('  ', b));
  failed += bad.length + steps.length;
}
patch.target.set('upper');
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exitCode = failed ? 1 : 0;

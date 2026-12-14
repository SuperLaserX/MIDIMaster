// Generated programs through the unit's own OS in its emulator (queue row 60): the Generator page
// (js/devices/generic/generator.js) makes random children, a mix, a mutation, a patch made of alternate parts, four
// morph steps (between two random programs of different voice modes, so a morph crosses Synth / Vocoder where the
// model has it) and a pad move; each is sent whole (Play, the morpher's first move), then each as the page sends it
// after the one before (the changes, or the whole program when a change has no message or the whole is quicker:
// counted), and the OS's edit buffer (its 10 -> 40 answer) must equal the editor's program after every step.
//
//   node tools/korg/gen_check.mjs ms2000|microkorg|xl [--seed=N]
//
// ms2000: the OS 1.05 (tools/korg/ms2000_texts.mjs, Ms2000Os); microkorg: the OS 1.03 (microkorg_machine.mjs);
// xl: the microKORG XL OS 1.04 (mkxl_machine.mjs, XlOs).
import * as G from '../../js/devices/generic/generator.js';
import { readParam } from '../../js/core/model/memmap.js';

const which = process.argv[2] || 'ms2000';
const seed = Number(process.argv.find((a) => a.startsWith('--seed='))?.slice(7) ?? 1);
const UNITS = {
  ms2000: async () => {
    const { Ms2000Os } = await import('./ms2000_texts.mjs');
    const def = (await import('../../js/devices/defs/korg-ms2000.js')).default;
    const os = new Ms2000Os();
    return { def, send: (m) => os.send(m, { settle: false }).replies, read: () => os.program(), ctx: { deviceId: os.m.mem[0x40320f] & 15, channel: 0 } };
  },
  microkorg: async () => {
    const { MicrokorgOs } = await import('./microkorg_machine.mjs');
    const def = (await import('../../js/devices/defs/korg-microkorg.js')).default;
    const os = new MicrokorgOs();
    return { def, send: (m) => os.send(m).replies, read: () => os.program(), ctx: { deviceId: os.channel, channel: os.channel } };
  },
  xl: async () => {
    const { XlOs } = await import('./mkxl_machine.mjs');
    const def = (await import('../../js/devices/defs/korg-microkorg-xl.js')).default;
    const os = new XlOs();
    return { def, send: (m) => os.send(m, { drain: true }).replies, read: () => os.program(), ctx: { deviceId: os.channel, channel: os.channel } };
  },
};
const U = await UNITS[which]();
const prog = U.def.objects.find((o) => o.generator);
const ctx = { data: {}, names: {}, loaded: new Set(), settings: {}, ...U.ctx };
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const exchange = (out) => { for (const m of asList(out)) U.send(m); };
const diffs = (want, got) => { const out = []; if (!got) return ['no answer']; for (let i = 0; i < want.length; i++) if (want[i] !== got[i]) out.push(`${i}:${got[i]}!=${want[i]}`); return out; };
const VMODE = (d) => (prog.params.find((p) => /Voice Mode|Synth\/Vocoder/.test(p.label)) ? readParam(d, prog.params.find((p) => /Voice Mode|Synth\/Vocoder/.test(p.label))) : null);

// the programs: random ones until two differ in voice mode (a morph across Vocoder where the model has one)
const a = prog.init();
const randoms = [];
for (let s = seed * 100; randoms.length < 12 && s < seed * 100 + 200; s++) randoms.push(G.child(prog, a, a, 'random', { random: G.rng(s), ctx }));
const r1 = randoms[0], r2 = randoms[1];
const top = Math.max(...randoms.map(VMODE)); // the vocoder mode where the model has one (MS2000 3, microKorg 1)
const r3 = randoms.find((d) => VMODE(d) === top && VMODE(r1) !== top) || randoms.find((d) => VMODE(d) !== VMODE(r1)) || randoms[2];
const { parts } = G.genesOf(prog);
const progs = [
  ['random 1', r1], ['random 2', r2],
  ['mix', G.child(prog, r1, r2, 'mix', { random: G.rng(seed + 3), ctx })],
  ['mutate', G.child(prog, r1, r2, 'mutate', { random: G.rng(seed + 4), spread: 0.1, ctx })],
  ['patch maker', G.patchMaker(prog, r1, { a: r1, b: r3 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
  ...[0.1, 0.45, 0.55, 0.9].map((t) => [`morph ${t}`, G.child(prog, r1, r3, 'morph', { t, keep: ['name'], ctx })]),
  ...[0.2, 0.6].map((t) => [`same-mode morph ${t}`, G.child(prog, r1, G.child(prog, r1, r2, 'mutate', { random: G.rng(seed + 9), spread: 0.05, keep: parts.filter((p) => /^(voice|common)$/.test(p.key)).map((p) => p.key), ctx }), 'morph', { t, keep: ['name'], ctx })]),
];
const shown = (p, d) => { try { const v = p.dynamic ? p.dynamic(d, ctx) : {}; return !v.hidden && !v.readOnly; } catch { return true; } };
const pad = G.padParams(prog).find((p) => /Cutoff/.test(p.label) && shown(p, progs.at(-1)[1])) || G.padParams(prog)[0];
progs.push(['pad', G.withPad(prog, progs.at(-1)[1], [[pad.key, 0.8]], { ctx })]);

const t0 = Date.now();
const bad = [];
for (const [label, d] of progs) {
  exchange(prog.sendAll.build(d, ctx));
  const df = diffs(d, U.read());
  if (df.length) bad.push(`${label}: ${df.slice(0, 6).join(' ')}`);
}
console.log(`${which}: ${progs.length} generated programs (voice modes ${progs.map(([, d]) => VMODE(d)).join('')}) sent whole: ${bad.length ? `${bad.length} differ` : 'the edit buffer equal'}`);
bad.forEach((b) => console.log('  ', b));

// the page's way from the one before: the changes (or the whole program)
const mode = G.sendMode(prog);
const cfg = G.generatorOf(prog);
const bps = 3125, gap = U.def.minGap ?? 0;
const cost = (msgs) => msgs.reduce((n, m) => n + (m.length * 1000) / bps + (m[0] === 0xf0 ? gap : 0) + (Number(U.def.gapAfter?.(m)) || 0), 0);
const steps = [];
let whole = 0, changes = 0, quicker = 0, sent = 0;
exchange(prog.sendAll.build(progs[0][1], ctx));
for (let i = 1; i < progs.length; i++) {
  const [label, d] = progs[i];
  const from = progs[i - 1][1];
  const list = mode === 'all' ? null : G.changeMessages(prog, from, d, ctx);
  if (!list) { whole++; exchange(prog.sendAll.build(d, ctx)); } else {
    changes++;
    const msgs = list.flatMap((c) => asList(c.out));
    if (cfg.shorter && cost(msgs) > cost(asList(prog.sendAll.build(d, ctx)))) quicker++;
    sent += msgs.length;
    for (const c of list) exchange(c.out);
  }
  const df = diffs(d, U.read());
  if (df.length) steps.push(`${label}: ${df.slice(0, 6).join(' ')}`);
}
console.log(`${which}: the same as the page sends them one after another (${changes} as parameter changes, ${sent} messages; ${whole} whole: send '${mode}', a change with no message of its own; ${quicker} of the changes slower than the whole program, which the page sends instead): ${steps.length ? `${steps.length} differ` : 'the edit buffer equal after each'}`);
steps.forEach((b) => console.log('  ', b));
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exitCode = bad.length || steps.length ? 1 : 0;

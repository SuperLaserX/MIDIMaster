// The microKorg editor (js/devices/defs/korg-microkorg.js) against the microKorg OS 1.03 in the emulator
// (tools/korg/microkorg_machine.mjs): every request, dump, store, Play, global and live edit of the editor goes
// through its own code to the OS receiver; what the OS keeps (edit buffer, flash user memory, its answers) is
// compared with what the editor expects.
//
//   node tools/korg/microkorg_check.mjs [OUT.json] [--quick] [--only=name,name] [--part=i/n]
//   node tools/korg/microkorg_check.mjs merge OUT.json IN.json...
//
// The quick plan (tests/korg-microkorg.test.js) runs each check with fewer values; the full plan sends every value
// of every program parameter (--part=i/n: every n-th parameter from i, for parallel runs; merge joins them).
// Results: re/microkorg/work/.
import { writeFileSync, mkdirSync } from 'node:fs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import { sysexMessages } from '../../js/core/midi/smf.js';
import def, * as MK from '../../js/devices/defs/korg-microkorg.js';
import ms2000 from '../../js/devices/defs/korg-ms2000.js';
import { MicrokorgOs, RAM } from './microkorg_machine.mjs';

const hex = (b) => Buffer.from(b).toString('hex');
const fnOf = (m) => (m[0] === 0xf0 && m[1] === 0x42 && (m[2] & 0xf0) === 0x30 && m[3] === 0x58 ? m[4] : -1);
const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
const diffs = (a, b) => { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.push(`${i}:${a[i]}>${b[i]}`); return out; };
const P = MK.PROGRAM_SIZE;
const PROG = def.objects.find((o) => o.key === 'program');
const GLOB = def.objects.find((o) => o.key === 'global');
const ctxOf = (os) => ({ deviceId: os.channel, channel: os.channel });
const answers = (os, msgs) => msgs.flatMap((m) => os.send(m).replies.map(fnOf));

/** The values a check sends for a parameter: every value (full) or the ends and the middle (quick). */
function valuesOf(p, quick) {
  if (p.options) { const v = p.options.map((o) => o[0]); return quick ? [...new Set([v[0], v[v.length - 1], v[v.length >> 1]])] : v; }
  const { min, max } = paramRange(p);
  if (quick || max - min > 300) return [...new Set([min, max, Math.round((min + max) / 2), min + 1])].filter((v) => v <= max);
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}
/** The first flash program of a voice mode (0 Single, 2 Layer, 3 Vocoder). */
const baseOf = (os, mode) => { const all = os.flashPrograms(); for (let i = 0; i < 128; i++) { const d = all.slice(i * P, (i + 1) * P); if (((d[16] >> 4) & 3) === mode) return { n: i, d }; } return null; };

export const CHECKS = {
  identity(os) {
    const r = os.send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], { want: 0x02 }).replies[0];
    return { ok: !!r && def.describeIdentity(r) === 'Korg microKorg (OS 1.03)' && def.identity(r) && !ms2000.identity(r) && !ms2000.describeIdentity(r), reply: r && hex(r), text: r && def.describeIdentity(r) };
  },
  requests(os) {
    const out = def.requests.map((q) => { const m = q.bytes(ctxOf(os)); const r = os.send(m, { want: { 0x10: 0x40, 0x1c: 0x4c, 0x0e: 0x51, 0x0f: 0x50 }[m[4]] }).replies; return { label: q.label, isRequest: def.isRequest(m), answer: r.map(fnOf), bytes: r.map((x) => x.length) }; });
    // the MS2000 messages it has no receiver for: mode request / change, parameter change
    const ignored = [[0x12], [0x4e, 1, 0], [0x41, 0x15, 0, 10, 0]].map((b) => ({ f: b[0], answer: os.send(os.sx(...b), { quiet: 5e6 }).replies.map(fnOf) }));
    const sizes = { 'Current program': 297, 'All programs': 37163, Global: 235, 'All data (programs and global)': 37392 };
    return { ok: out.every((x) => x.isRequest && x.answer.length === 1 && x.bytes[0] === sizes[x.label]) && ignored.every((x) => !x.answer.length), out, ignored };
  },
  read(os) {
    // the editor reads: current program (fetch), names (one 4C), a slot (program change + 10), the global
    const cur = MK._test.nameOf(os.program());
    const all = os.programs();
    const flash = os.flashPrograms();
    const names = []; for (let i = 0; i < 128; i++) names.push(MK._test.nameOf(all.slice(i * P, (i + 1) * P)));
    return { ok: same(all, flash) && same(os.global(), os.flashGlobal()) && same(os.program(), os.edit()), current: cur, namesFromBank: names.filter((n) => n.trim()).length };
  },
  /** Every program parameter as a live edit: the editor's message (the whole program, 40) into the edit buffer. */
  liveEdits(os, { quick, part }) {
    const ctx = ctxOf(os);
    const bases = { 0: baseOf(os, 0), 2: baseOf(os, 2), 3: baseOf(os, 3) };
    const bad = [];
    let n = 0, reads = 0;
    for (const [i, p] of PROG.params.entries()) {
      if (part && i % part[1] !== part[0]) continue;
      const mode = p.vocoder ? 3 : p.timbre === 1 ? 2 : 0;
      for (const v of valuesOf(p, quick)) {
        const d = Uint8Array.from(bases[mode].d);
        writeParam(d, p, v);
        const m = PROG.sendParam(p, v, d, ctx); // the editor's data as the unit will hold it (unitLoad)
        const r = os.send(m).replies.map(fnOf);
        n++;
        const got = n % 40 === 0 ? (reads++, os.program()) : os.edit();
        if (r.join() !== '35' || !same(got, d) || (!p.readOnly && readParam(got, p) !== v)) bad.push({ key: p.key, label: p.label, v, answer: r, diff: diffs(d, got).slice(0, 6) });
      }
    }
    return { ok: bad.length === 0, edits: n, readBack10: reads, bad: bad.slice(0, 20), badCount: bad.length };
  },
  /** Voice Mode changes as the editor makes them (the other kind swapped in) and every byte the editor keeps. */
  voiceModes(os) {
    const ctx = ctxOf(os);
    const by = (k) => PROG.params.find((x) => x.key === k);
    const d = Uint8Array.from(baseOf(os, 0).d);
    const steps = [];
    // VOICE page knob 1 (Syt / Vcd) and knob 2 (SGL / LAy): Layer, Vocoder, back to Layer, Single, Vocoder, Single
    for (const [k, v, mode] of [['cLayer', 1, 2], ['c10', 1, 3], ['c10', 0, 2], ['cLayer', 0, 0], ['c10', 1, 3], ['c10', 0, 0]]) {
      const p = by(k);
      writeParam(d, p, v);
      const r = os.send(PROG.sendParam(p, v, d, ctx)).replies.map(fnOf);
      steps.push({ k, v, mode: (d[16] >> 4) & 3, want: mode, answer: r, equal: same(os.edit(), d) });
    }
    // Voice Mode 1 (the MS2000 Split, not on the microKorg) and the bytes with no page: kept as sent
    const odd = Uint8Array.from(baseOf(os, 0).d);
    odd[16] = (odd[16] & 0xcf) | 0x10; odd[12] = 0x55; odd[13] = 0x2a; odd[18] = 0x11; odd[38 + 11] = 0x22; odd[38 + 60] = 0x33;
    const r1 = os.send(PROG.sendAll.build(odd, ctx)).replies.map(fnOf);
    const want = MK._test.unitLoad(Uint8Array.from(odd));
    return { ok: steps.every((s) => s.answer.join() === '35' && s.equal && s.mode === s.want) && r1.join() === '35' && same(os.edit(), want), steps, oddAsModelled: same(os.edit(), want), oddDiff: diffs(want, os.edit()).slice(0, 12) };
  },
  /** Store (40 + 11 00 pp) into the first and last program of each side, read back by the editor; the last one a
   *  program whose unused motion step bytes the write clamps (unitWrite). */
  store(os) {
    const ctx = ctxOf(os);
    const before = os.flashPrograms();
    const out = [];
    for (const [g, i] of [[0, 0], [7, 7], [0, 8], [7, 15], [3, 4]]) {
      const n = MK.progOf(g, i);
      const d = MK.initProgram();
      d.set(Buffer.from(`Store ${MK.progLabel(n)}`.padEnd(12)), 0);
      if (g === 3) { d.fill(0, 38 + 56, 38 + 108); d[38 + 72] = 1; }
      const r = answers(os, PROG.slots.store(g, i, ctx, d));
      const flash = os.flashPrograms();
      const others = diffs(flash.slice(0, n * P), before.slice(0, n * P)).length + diffs(flash.slice((n + 1) * P), before.slice((n + 1) * P)).length;
      const want = MK._test.unitWrite(Uint8Array.from(d));
      out.push({ slot: MK.progLabel(n), n, answer: r, flashEqual: same(flash.slice(n * P, (n + 1) * P), want), clamped: diffs(d, want).length, othersChanged: others });
      before.set(want, n * P);
    }
    return { ok: out.every((x) => x.answer.join() === '35,33' && x.flashEqual && !x.othersChanged), out };
  },
  /** Play: the slot recall (a program change) loads that program into the edit buffer; fetchSlot reads it. */
  play(os) {
    const ctx = ctxOf(os);
    const flash = os.flashPrograms();
    const out = [];
    for (const [g, i] of [[0, 0], [3, 5], [7, 7], [0, 8], [4, 12], [7, 15]]) {
      const n = MK.progOf(g, i);
      os.send(PROG.slots.recall(g, i, ctx)[0]);
      out.push({ slot: MK.progLabel(n), led: os.m.led(), editEqual: same(os.program(), flash.slice(n * P, (n + 1) * P)), shown: os.m.shows(MK.progLabel(n)) });
    }
    return { ok: out.every((x) => x.editEqual && x.shown), out };
  },
  /** The global object: each parameter at its ends sent whole (51, as the editor builds it: unitGlobal), read back. */
  global(os, { quick }) {
    const bad = [];
    let n = 0;
    const g0 = os.global();
    const params = quick ? GLOB.params.filter((p, i) => i % 12 === 0 || /MIDI Ch|Velocity|Memory|System|Note|MIDI1/.test(p.label)) : GLOB.params;
    for (const p of params) {
      for (const v of valuesOf(p, true)) {
        const g = Uint8Array.from(g0);
        writeParam(g, p, v);
        const m = GLOB.sendAll.build(g, ctxOf(os)); // g as the unit will keep it
        const r = os.send(m).replies.map(fnOf);
        n++;
        const back = os.global();
        if (r.join() !== '35' || !same(back, g) || !same(os.flashGlobal(), g)) bad.push({ label: p.label, v, answer: r, back: back && diffs(g, back).slice(0, 4) });
        if (!same(back, g0)) os.send(GLOB.sendAll.build(Uint8Array.from(g0), ctxOf(os)));
      }
    }
    // WRITE PROTECT on (the unit's own setting): a write and a global are refused, the edit buffer is still taken
    os.m.mem[RAM.global + 5] |= 1;
    const refused = answers(os, [def.objects[0].slots.store(0, 0, ctxOf(os), os.program())[1], GLOB.sendAll.build(Uint8Array.from(g0), ctxOf(os)), PROG.sendAll.build(os.program(), ctxOf(os))]);
    os.m.mem[RAM.global + 5] &= 0xfe;
    if (refused.join() !== '34,36,35') bad.push({ label: 'Memory Protect refusals', answer: refused });
    return { ok: bad.length === 0, sent: n, protectAnswers: refused, bad: bad.slice(0, 20), badCount: bad.length };
  },
  /** The complete dump (fullDump: 10, 0F) and its Branch Library items. */
  completeDump(os) {
    const ctx = ctxOf(os);
    const r1 = os.send(os.sx(0x10), { want: 0x40 }).replies.filter((m) => def.fullDump[0].accept(m));
    const r2 = os.send(os.sx(0x0f), { want: 0x50 }).replies.filter((m) => def.fullDump[1].accept(m));
    const items = def.libraryItems([...r1, ...r2], ctx);
    const kinds = items.reduce((a, x) => { a[x.object || 'other'] = (a[x.object || 'other'] || 0) + 1; return a; }, {});
    return { ok: r1.length === 1 && r2.length === 1 && items.length === 130 && kinds.program === 129 && kinds.global === 1 && items[items.length - 1].label === 'Program (edit buffer)' && def.prefer([...r1, ...r2]) >= 1, items: items.length, kinds };
  },
};

/** The Branch Library page sending a rotated complete dump back to the OS (the 50 whole, the edit buffer before and after). */
export async function sendBack({ quick = false } = {}) {
  const { DeviceClient } = await import('../../js/core/midi/device-client.js');
  const { installFakeDom } = await import('../../tests/helpers/fakedom.js');
  const { libraryPage, EmuTransport, rotated } = await import('./ms2000_sendback.mjs');
  installFakeDom();
  const os = new MicrokorgOs();
  const ctx = { deviceId: 0, channel: 0 };
  const t = new EmuTransport(os);
  const client = new DeviceClient(t, { minGap: 1, timeout: 2500, bytesPerSecond: 2900 }, { deviceName: 'microKorg' });
  const page = await libraryPage(client, ctx, { def, device: 'korg-microkorg' });
  const before = os.all();
  const edit = before.slice(9 * P, 10 * P);
  const r = rotated(before, quick ? [2, 3] : [2, 3, 4, 5, 120, 121, 122, 123], edit, ctx);
  t.log.length = 0;
  const toast = await page.send('Rotated complete dump', r.bytes);
  const sent = t.log.reduce((a, x) => { const k = `${x.dir} ${x.f.toString(16)}`; a[k] = (a[k] || 0) + 1; return a; }, {});
  const after = os.all();
  client.dispose();
  const flashEqual = same(os.flashPrograms(), r.data.slice(0, 128 * P));
  return { ok: same(after, r.data) && flashEqual && same(os.program(), edit) && sent['out 50'] === 1 && sent['in 23'] === 3, toast, sent, allEqual: same(after, r.data), flashEqual, editEqual: same(os.program(), edit) };
}

export function runChecks({ quick = false, only = null, part = null, log = () => {} } = {}) {
  const out = {};
  for (const [name, f] of Object.entries(CHECKS)) {
    if (only && !only.includes(name)) continue;
    const t0 = Date.now();
    const os = new MicrokorgOs();
    os.m.mem[RAM.global + 5] &= 0xfe; // Memory Protect off (as the user keeps it)
    let r;
    try { r = f(os, { quick, part }); } catch (e) { r = { ok: false, error: String(e.stack || e) }; }
    r.seconds = (Date.now() - t0) / 1000;
    out[name] = r;
    log(name, r);
  }
  return out;
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/korg/microkorg_check.mjs');
if (isMain && process.argv[2] === 'merge') {
  // the parts of a parallel run: the live edits added up, the other checks from the part that ran them
  const { readFileSync } = await import('node:fs');
  const [out, ...ins] = process.argv.slice(3);
  const parts = ins.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const results = {};
  for (const x of parts) {
    for (const [k, r] of Object.entries(x.results)) {
      if (k !== 'liveEdits') { results[k] = r; continue; }
      const a = results[k];
      if (!a) { results[k] = { ...r, parts: 1 }; continue; }
      Object.assign(a, { ok: a.ok && r.ok, edits: a.edits + r.edits, readBack10: a.readBack10 + r.readBack10, badCount: a.badCount + r.badCount, bad: [...a.bad, ...r.bad].slice(0, 20), seconds: a.seconds + r.seconds, parts: a.parts + 1 });
    }
  }
  writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), quick: parts.some((x) => x.quick), results }, null, 1));
  console.log('all', Object.values(results).every((r) => r.ok) ? 'OK' : 'FAIL', Object.entries(results).map(([k, r]) => `${k} ${r.ok ? 'OK' : 'FAIL'}`).join(', '), '->', out);
} else if (isMain) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',') || null;
  const part = args.find((a) => a.startsWith('--part='))?.slice(7).split('/').map(Number) || null;
  const OUT = args.find((a) => !a.startsWith('--')) || new URL('../../re/microkorg/work/check.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  const res = runChecks({ quick, only, part, log: (n, r) => console.log(n, r.ok ? 'OK' : 'FAIL', JSON.stringify(r).slice(0, 300)) });
  if (!only || only.includes('sendBack')) {
    res.sendBack = await sendBack({ quick });
    console.log('sendBack', res.sendBack.ok ? 'OK' : 'FAIL', JSON.stringify(res.sendBack).slice(0, 300));
  }
  mkdirSync(new URL('../../re/microkorg/work/', import.meta.url), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), quick, results: res }, null, 1));
  console.log('all', Object.values(res).every((r) => r.ok) ? 'OK' : 'FAIL', '->', OUT);
}

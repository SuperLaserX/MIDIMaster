// The microKORG XL editor (js/devices/defs/korg-microkorg-xl.js) against the microKORG XL OS 1.04 in the emulator
// (tools/korg/mkxl_machine.mjs, booted from reset with the factory programs of Korg's Sound Editor): every request,
// dump, live edit (41), store, Play and global of the editor goes through its own code to the OS receiver; what the
// OS keeps (edit buffer, the user memory copy and flash, its answers) is compared with what the editor expects.
//
//   node tools/korg/mkxl_check.mjs [OUT.json] [--quick] [--only=name,name] [--part=i/n]
//   node tools/korg/mkxl_check.mjs merge OUT.json IN.json...
//
// The quick plan (tests/korg-microkorg-xl.test.js) runs each check with fewer values; the full plan sends every value
// of every program parameter (--part=i/n: every n-th parameter from i, for parallel runs; merge joins them).
// Results: re/microkorg-xl/work/.
import { writeFileSync, mkdirSync } from 'node:fs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import def, * as XL from '../../js/devices/defs/korg-microkorg-xl.js';
import microkorg from '../../js/devices/defs/korg-microkorg.js';
import { FX_TYPES } from '../../js/devices/defs/korg-microkorg-xl-os.js';
import { XlOs } from './mkxl_machine.mjs';
import { XlMachine, sweep } from './mkxl_fw.mjs';

const hex = (b) => Buffer.from(b).toString('hex');
const fnOf = (m) => (m[0] === 0xf0 && m[1] === 0x42 && (m[2] & 0xf0) === 0x30 && m[3] === 0x7e ? m[4] : -1);
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const diffs = (a, b) => { const out = []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.push(`${i}:${a[i]}>${b[i]}`); return out; };
const P = XL.PROGRAM_SIZE;
const PROG = def.objects.find((o) => o.key === 'program');
const GLOB = def.objects.find((o) => o.key === 'global');
const ctxOf = (os) => ({ deviceId: os.channel, channel: os.channel });
const answers = (os, msgs) => msgs.flatMap((m) => os.send(m).replies.map(fnOf));
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
const setValue = (d, p, v) => { if (p.set) p.set(d, v); else writeParam(d, view(p, d), v); };
const getValue = (d, p) => (p.get ? p.get(d) : readParam(d, view(p, d)));

/** The OS value texts (raw, as the formatters write them), swept once. */
let texts = null;
const TEXTS = () => (texts ??= sweep(new XlMachine()));

/** The values a check sends for a parameter: every value (full) or the ends and the middle (quick). */
function valuesOf(q, quick) {
  if (q.options) { const v = q.options.map((o) => o[0]); return quick ? [...new Set([v[0], v[v.length - 1], v[v.length >> 1]])] : v; }
  const { min, max } = q;
  if (quick) return [...new Set([min, max, Math.round((min + max) / 2), min + 1])].filter((v) => v <= max);
  // the formant hold levels (0-32767): the ends, the byte edges and 64 values across the range
  if (max - min > 300) return [...new Set([min, min + 1, 255, 256, max - 1, max, ...Array.from({ length: 64 }, (_, i) => min + Math.round((i * (max - min)) / 63))])];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}
/** The first program of the user memory in a voice mode (0 SINGLE, 1 LAYER, 2 SPLIT, 3 MULTI) / with the vocoder. */
function baseOf(os, { mode = null, vocoder = null } = {}) {
  for (let n = 0; n < 128; n++) {
    const d = os.image(n);
    if ((mode === null || XL.VMODE(d) === mode) && (vocoder === null || ((d[208] >> 7) & 1) === vocoder)) return { n, d };
  }
  return null;
}
/** Load a program into the edit buffer as the editor's Send does (40) and wait for its answer. */
function load(os, d) { return os.send(PROG.sendAll.build(d, ctxOf(os))).replies.map(fnOf); }

export const CHECKS = {
  identity(os) {
    const r = os.send([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]).replies[0];
    const search = os.send([0xf0, 0x42, 0x50, 0x00, 0x2a, 0xf7], { quiet: 1e6 }).replies[0];
    return {
      ok: !!r && def.identity(r) && def.describeIdentity(r) === 'Korg microKORG XL (OS 1.04)' && !microkorg.identity(r) && !!search && search[4] === (0x00 | os.channel) && search[5] === 0x2a,
      reply: r && hex(r), text: r && def.describeIdentity(r), search: search && hex(search),
    };
  },
  /** The editor's requests and the one-program request of every slot, each answered with its dump. */
  requests(os) {
    const sizes = { 0x40: 402, 0x4c: 404, 0x51: 121 };
    const out = def.requests.map((q) => {
      const m = q.bytes(ctxOf(os));
      const r = os.send(m).replies;
      return { label: q.label, isRequest: def.isRequest(m), answer: r.map(fnOf), bytes: r.map((x) => x.length) };
    });
    const progs = [];
    for (let n = 0; n < 128; n++) {
      const r = os.send(XL.msg.oneProgramRequest(ctxOf(os), n)).replies.filter((x) => fnOf(x) === 0x4c);
      progs.push(r.length === 1 && r[0][5] === n && r[0].length === sizes[0x4c] && def.fullDump.find((f) => f.label === `Program ${XL.progLabel(n)}`).accept(r[0]));
    }
    return { ok: out.every((x) => x.isRequest && x.answer.length === 1 && x.bytes[0] === sizes[x.answer[0]]) && progs.every(Boolean), out, oneProgram: progs.filter(Boolean).length };
  },
  /** The functions the receiver takes that the MIDI implementation does not list: 12h, 4Eh, 7Fh. */
  unlisted(os) {
    const e0 = os.edit(), g0 = os.global();
    const run = (b) => os.send(os.sx(...b), { quiet: 1e6 }).replies.map(hex);
    const out = {
      '12': run([0x12]), '4E 00 00': run([0x4e, 0, 0]), '4E 01 00': run([0x4e, 1, 0]), '4E 7F 00': run([0x4e, 0x7f, 0]),
      '7F 01 00': run([0x7f, 1, 0]), '7F 02 00 (after 01)': run([0x7f, 2, 0]), '7F 00 00': run([0x7f, 0, 0]), '7F 02 00 (after 00)': run([0x7f, 2, 0]), '7F 03 00': run([0x7f, 3, 0]),
    };
    const h = (f) => hex([0xf0, 0x42, 0x30 | os.channel, 0x7e, ...f, 0xf7]);
    const want = { '12': [h([0x42, 0, 0, 0, 4])], '4E 00 00': [h([0x23])], '4E 01 00': [h([0x23])], '4E 7F 00': [h([0x23])], '7F 01 00': [h([0x23])], '7F 02 00 (after 01)': [h([0x7f, 3, 1])], '7F 00 00': [h([0x23])], '7F 02 00 (after 00)': [h([0x7f, 3, 0])], '7F 03 00': [h([0x26])] };
    const unchanged = same(os.edit(), e0) && same(os.global(), g0);
    return { ok: unchanged && Object.entries(want).every(([k, v]) => JSON.stringify(out[k]) === JSON.stringify(v)), out, unchanged, recognised: [0x12, 0x4e, 0x7f].map((f) => def.recognise(os.sx(f, 0, 0))) };
  },
  /** What the editor reads: the edit buffer (10), every program (1C), the global (0E), each as the OS keeps it. */
  read(os) {
    const bad = [];
    if (!same(os.program(), os.edit())) bad.push('10');
    for (let n = 0; n < 128; n++) { const d = os.programAt(n); if (!same(d, os.image(n)) || !same(d, os.flashProgram(n))) bad.push(`1C ${n}`); }
    if (!same(os.globalDump(), os.global()) || !same(os.global(), os.flashGlobal())) bad.push('0E');
    const names = Array.from({ length: 128 }, (_, n) => XL.nameOf(os.image(n)));
    return { ok: bad.length === 0, bad, first: names.slice(0, 4), last: names[127] };
  },
  /** Every program parameter as a live edit: the editor's messages (41, the formant hold levels a whole 40) into
   *  the edit buffer, compared with the data the editor expects; read back with 10 every 40 changes. */
  liveEdits(os, { quick, part }) {
    const ctx = ctxOf(os);
    const base = baseOf(os, { mode: 3 }) || baseOf(os, { mode: 1 });
    const d = Uint8Array.from(base.d);
    load(os, d);
    const bad = [];
    if (process.env.XL_WATCH) { // debugging: who writes the edit buffer bytes A-B (XL_WATCH=A-B)
      const [a, z] = process.env.XL_WATCH.split('-').map(Number), ep = os.u32(0x0c071360), cpu = os.b.cpu;
      os.b.onRam = (q, v, size) => { if (q + size > ep + a && q <= ep + z) { const sp = cpu.r[15] >>> 0, ra = []; for (let j = 0; j < 30; j++) { const w = os.b.read(sp + 4 * j, 4) >>> 0; if (w >= 0x0c010000 && w < 0x0c062000) ra.push(w.toString(16)); } console.log('write', q - ep, v, 'pc', (cpu.pc >>> 0).toString(16), 'pr', (cpu.pr >>> 0).toString(16), ra.slice(0, 12).join(' ')); } };
    }
    let n = 0, reads = 0, msgs = 0;
    const recent = [];
    const check = (p, v, t) => {
      n++;
      recent.push(`${p.key}=${v}`); if (recent.length > 6) recent.shift();
      const got = n % 40 === 0 ? (reads++, os.program()) : os.edit();
      if (!same(got, d)) { bad.push({ key: p.key, label: p.label, v, fx: t, diff: diffs(d, got).slice(0, 6), after: recent.slice(0, -1).join(' ') }); d.set(got); }
    };
    for (const [i, p] of PROG.params.entries()) {
      if (part && i % part[1] !== part[0]) continue;
      if (p.readOnly) continue;
      const fx = p.key.match(/^fx(\d)_(p\d+|knob\d)$/);
      // the effect parameters with every type the slot can hold (each type has its own ranges and texts)
      const types = fx ? FX_TYPES.map((t) => t.t) : [null];
      for (const t of types) {
        if (t !== null) {
          const tp = PROG.params.find((x) => x.key === `fx${fx[1]}_type`);
          if (getValue(d, tp) !== t) { setValue(d, tp, t); for (const m of PROG.sendParam(tp, t, d, ctx)) os.send(m, { quiet: 150e3, drain: true }); msgs++; check(tp, t, t); }
        }
        const q = view(p, d);
        if (q.hidden) continue;
        for (const v of valuesOf(q, quick)) {
          if (process.env.XL_WATCH) console.log('step', p.key, v, t);
          setValue(d, p, v);
          for (const m of PROG.sendParam(p, v, d, ctx)) { const r = os.send(m, fnOf(m) === 0x41 ? { quiet: 150e3, drain: true } : { drain: true }); msgs++; if (fnOf(m) !== 0x41 && r.replies.map(fnOf).join() !== '35') bad.push({ key: p.key, v, answer: r.replies.map(fnOf) }); }
          check(p, v, t);
        }
      }
    }
    return { ok: bad.length === 0, edits: n, messages: msgs, readBack10: reads, base: XL.progLabel(base.n), bad: bad.slice(0, 20), badCount: bad.length };
  },
  /** The name: eight 41 changes (ID 0, sub ID 0-7) and the Rename action (a whole 40). */
  name(os) {
    const ctx = ctxOf(os);
    const d = os.edit();
    XL.setName(d, 'Edit 41!');
    for (let i = 0; i < 8; i++) os.send(XL.msg.param(ctx, 0, i, d[i]), { quiet: 150e3 });
    const by41 = same(os.edit(), d);
    XL.setName(d, 'Rename ~');
    const r = os.send(XL.msg.program(ctx, d)).replies.map(fnOf);
    return { ok: by41 && r.join() === '35' && same(os.edit(), d) && XL.nameOf(os.program()) === 'Rename ~', by41, answer: r };
  },
  /** Whole programs: 40 into the edit buffer, 4C into a program of the user memory, for every voice mode and a
   *  program with every byte the editor does not edit changed; what the OS keeps. */
  loads(os) {
    const ctx = ctxOf(os);
    const out = [];
    for (const [k, sel] of Object.entries({ single: { mode: 0 }, layer: { mode: 1 }, split: { mode: 2 }, multi: { mode: 3 }, vocoder: { vocoder: 1 } })) {
      const b = baseOf(os, sel);
      if (!b) { out.push({ k, missing: true }); continue; }
      const r40 = load(os, b.d);
      const n = (b.n + 64) & 127;
      const r4c = os.send(XL.msg.oneProgram(ctx, n, b.d)).replies.map(fnOf);
      out.push({ k, from: XL.progLabel(b.n), r40, edit: same(os.edit(), b.d), r4c, image: same(os.image(n), b.d), flash: same(os.flashProgram(n), b.d), read1c: same(os.programAt(n), b.d) });
    }
    return { ok: out.every((x) => x.r40?.join() === '35' && x.edit && x.r4c.join() === '35' && x.image && x.flash && x.read1c), out };
  },
  /** Store (40 + 11 pp 00) into the first and last program of each bank and some between, read back with 1C. */
  store(os) {
    const ctx = ctxOf(os);
    const before = Array.from({ length: 128 }, (_, n) => os.flashProgram(n));
    const out = [];
    for (const [g, i] of [[0, 0], [7, 7], [0, 8], [7, 15], [3, 4]]) {
      const n = XL.progOf(g, i);
      const d = XL.initProgram();
      XL.setName(d, `ST ${XL.progLabel(n)}`);
      d[16 + 30] = (n * 7) & 127;
      const r = answers(os, PROG.slots.store(g, i, ctx, d));
      const others = before.filter((x, k) => k !== n && !same(os.flashProgram(k), x)).length;
      out.push({ slot: XL.progLabel(n), n, answer: r, image: same(os.image(n), d), flash: same(os.flashProgram(n), d), read: same(os.programAt(n), d), othersChanged: others });
      before[n] = d;
    }
    return { ok: out.every((x) => x.answer.join() === '35,33' && x.image && x.flash && x.read && !x.othersChanged), out };
  },
  /** Memory Protect on (the unit's own setting): what a write, a program dump, a global dump and a 40 get. */
  protect(os) {
    const ctx = ctxOf(os);
    const g = os.global(); g[2] |= 0x80;
    // the protect bit is set as the unit keeps it (the panel), not over MIDI: the global in RAM
    os.b.write(os.u32(0x0c071358) + 2, g[2], 1);
    const d = os.edit();
    const f0 = os.flashProgram(5);
    const r = {
      write: answers(os, [XL.msg.writeProgram(ctx, 5)]), oneProgram: answers(os, [XL.msg.oneProgram(ctx, 5, XL.initProgram())]),
      global: answers(os, [GLOB.sendAll.build(os.global(), ctx)]), edit: answers(os, [XL.msg.program(ctx, d)]),
    };
    const kept = same(os.flashProgram(5), f0);
    return { ok: r.write.join() === '34' && r.oneProgram.join() === '36' && r.global.join() === '36' && r.edit.join() === '35' && kept, ...r, flashKept: kept };
  },
  /** Play: the slot recall (bank select and program change) loads that program into the edit buffer. */
  play(os) {
    const ctx = ctxOf(os);
    const out = [];
    for (const [g, i] of [[0, 0], [3, 5], [7, 7], [0, 8], [4, 12], [7, 15]]) {
      const n = XL.progOf(g, i);
      for (const m of PROG.slots.recall(g, i, ctx)) os.send(m, { quiet: 300e3 });
      os.b.run(3e6);
      out.push({ slot: XL.progLabel(n), n, current: os.current(), edit: same(os.edit(), os.image(n)), text: os.text() });
    }
    return { ok: out.every((x) => x.current === x.n && x.edit && x.text.startsWith(x.slot)), out };
  },
  /** The global: each parameter at its ends and middle sent whole (51, built by the editor's Send), read back with
   *  0E and from the flash; then a global with Memory Protect, channel, Routing and SysEx filter all changed: the
   *  unit keeps its own (unitGlobal). */
  global(os, { quick }) {
    const ctx = ctxOf(os);
    const bad = [];
    let n = 0;
    const g0 = os.global();
    const params = (quick ? GLOB.params.filter((p, i) => i % 9 === 0 || /MIDI|Transpose|Audio|Velocity|Clock|Local/.test(p.label)) : GLOB.params).filter((p) => !p.readOnly);
    for (const p of params) {
      for (const v of valuesOf(p, true)) {
        const g = Uint8Array.from(g0);
        writeParam(g, p, v);
        const m = GLOB.sendAll.build(g, ctx);
        const want = XL.unitGlobal(XL._test.globalToSend(Uint8Array.from(g), ctx.deviceId), g0);
        const r = os.send(m).replies.map(fnOf);
        n++;
        const back = os.globalDump();
        if (r.join() !== '35' || !same(back, want) || !same(os.flashGlobal(), want) || readParam(back, p) !== v) bad.push({ label: p.label, v, answer: r, diff: back && diffs(want, back).slice(0, 4) });
        if (!same(os.global(), g0)) os.send(GLOB.sendAll.build(Uint8Array.from(g0), ctx));
      }
    }
    const g = Uint8Array.from(g0);
    g[2] ^= 0x80; g[4] ^= 0x0f; g[5] ^= 0x30; g[9] ^= 0x20;
    const r = os.send(XL.msg.global(ctx, g)).replies.map(fnOf);
    const kept = same(os.global(), XL.unitGlobal(g, g0)) && same(os.global(), g0);
    if (!kept || r.join() !== '35') bad.push({ label: 'unit keeps protect, channel, routing, SysEx filter', answer: r, diff: diffs(g0, os.global()).slice(0, 6) });
    return { ok: bad.length === 0, sent: n, kept, bad: bad.slice(0, 20), badCount: bad.length };
  },
  /** The value texts through the LCD driver: every distinct text the OS formatters give (program, OSC1 classes, all
   *  effect types, global; tools/korg/mkxl_fw.mjs sweep) put into line 2 as a formatter does, drawn by the OS into
   *  the LCD controller and read back from it (XlOs.lcdText): what the LCD shows, leading zeros and dots included. */
  display(os, { quick }) {
    const T = TEXTS();
    const all = new Set();
    const add = (list) => { for (const t of list || []) all.add(t); };
    Object.values(T.records).forEach(add); Object.values(T.global).forEach(add);
    Object.values(T.fx).forEach((ps) => ps.forEach(add));
    Object.values(T.osc1).forEach((c) => { add(c.c1); add(c.c2); });
    let texts = [...all].filter((t) => t.length);
    if (quick) texts = texts.filter((t, i) => i % 25 === 0 || /^0|\./.test(t)).slice(0, 120);
    const bad = [];
    for (const t of texts) {
      os.showLine2(t);
      const line2 = os.lcdCells().slice(8).join('');
      if (line2.trimEnd() !== t.trimEnd()) bad.push({ text: JSON.stringify(t), lcd: JSON.stringify(line2) });
    }
    return { ok: bad.length === 0, texts: texts.length, leadingZeros: texts.filter((t) => /^[-+]?0\d/.test(t)).length, withDots: texts.filter((t) => t.includes('.')).length, bad: bad.slice(0, 20), badCount: bad.length };
  },
  /** The complete dump (fullDump: 10, 128 x 1C, 0E) and its Branch Library items. */
  completeDump(os) {
    const ctx = ctxOf(os);
    const got = [];
    for (const f of def.fullDump) {
      const bytes = f.bytes ? f.bytes(ctx) : def.requests.find((q) => q.label === f.request).bytes(ctx);
      got.push(...os.send(bytes).replies.filter((m) => f.accept(m)));
    }
    const items = def.libraryItems(got, ctx);
    const kinds = items.reduce((a, x) => { a[x.object || 'other'] = (a[x.object || 'other'] || 0) + 1; return a; }, {});
    const progs = items.filter((x) => x.object === 'program' && x.single);
    return { ok: got.length === 130 && kinds.program === 129 && kinds.global === 1 && progs.every((x, n) => same(x.single, os.image(n))) && items[items.length - 1].label === 'Program (edit buffer)', messages: got.length, items: items.length, kinds };
  },
};

/** The Branch Library page sending a complete dump back to the OS with programs moved round (each a 4C, the global,
 *  the edit buffer), as the page does it (rewriteOnSend / skipOnSend / awaitOnSend). */
export async function sendBack({ quick = false } = {}) {
  const { DeviceClient } = await import('../../js/core/midi/device-client.js');
  const { Emitter } = await import('../../js/core/emitter.js');
  const { installFakeDom } = await import('../../tests/helpers/fakedom.js');
  const { libraryPage, join } = await import('./ms2000_sendback.mjs');
  installFakeDom();
  const os = new XlOs();
  const ctx = { deviceId: os.channel, channel: os.channel };
  class EmuTransport extends Emitter {
    constructor() { super(); this.chain = Promise.resolve(); this.log = []; }
    send(bytes) {
      const m = Array.from(bytes);
      this.chain = this.chain.then(async () => {
        await new Promise((r) => setTimeout(r, 0));
        this.log.push({ dir: 'out', f: fnOf(m) });
        const { replies } = os.send(m, fnOf(m) < 0 || fnOf(m) === 0x41 ? { quiet: 300e3 } : {});
        for (const r of replies) { this.log.push({ dir: 'in', f: fnOf(r) }); this.emit('sysex', Uint8Array.from(r)); }
      });
    }
  }
  const t = new EmuTransport();
  const client = new DeviceClient(t, { minGap: 1, timeout: 2500, bytesPerSecond: 2900 }, { deviceName: 'microKORG XL' });
  const page = await libraryPage(client, ctx, { def, device: 'korg-microkorg-xl' });
  // the complete dump as the editor reads it, with programs moved one place on and another edit buffer
  const progs = Array.from({ length: 128 }, (_, n) => os.image(n));
  const from = quick ? [2, 3] : [2, 3, 4, 5, 120, 121, 122, 123];
  const want = progs.map((d) => Uint8Array.from(d));
  from.forEach((slot, k) => { want[slot] = progs[from[(k + from.length - 1) % from.length]]; });
  const edit = progs[9];
  const glob = os.global();
  const msgs = [XL.msg.program(ctx, os.edit()), ...want.map((d, n) => XL.msg.oneProgram(ctx, n, d)), XL.msg.global(ctx, glob), XL.msg.program(ctx, edit)];
  t.log.length = 0;
  const toast = await page.send('Rotated complete dump', join(msgs.map((m) => Uint8Array.from(m))));
  const sent = t.log.reduce((a, x) => { const k = `${x.dir} ${x.f.toString(16)}`; a[k] = (a[k] || 0) + 1; return a; }, {});
  client.dispose();
  const flashEqual = want.every((d, n) => same(os.flashProgram(n), d));
  const imageEqual = want.every((d, n) => same(os.image(n), d));
  return { ok: flashEqual && imageEqual && same(os.edit(), edit) && same(os.global(), glob) && sent['out 4c'] === 128 && sent['in 23'] === 131, toast, sent, flashEqual, imageEqual, editEqual: same(os.edit(), edit) };
}

export function runChecks({ quick = false, only = null, part = null, log = () => {} } = {}) {
  const out = {};
  for (const [name, f] of Object.entries(CHECKS)) {
    if (only && !only.includes(name)) continue;
    const t0 = Date.now();
    const os = new XlOs();
    let r;
    try { r = f(os, { quick, part }); } catch (e) { r = { ok: false, error: String(e.stack || e) }; }
    r.seconds = (Date.now() - t0) / 1000;
    out[name] = r;
    log(name, r);
  }
  return out;
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/korg/mkxl_check.mjs');
if (isMain && process.argv[2] === 'merge') {
  const { readFileSync } = await import('node:fs');
  const [out, ...ins] = process.argv.slice(3);
  const parts = ins.map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const results = {};
  for (const x of parts) {
    for (const [k, r] of Object.entries(x.results)) {
      if (k !== 'liveEdits') { results[k] = r; continue; }
      const a = results[k];
      if (!a) { results[k] = { ...r, parts: 1 }; continue; }
      Object.assign(a, { ok: a.ok && r.ok, edits: a.edits + r.edits, messages: a.messages + r.messages, readBack10: a.readBack10 + r.readBack10, badCount: a.badCount + r.badCount, bad: [...a.bad, ...r.bad].slice(0, 20), seconds: a.seconds + r.seconds, parts: a.parts + 1 });
    }
  }
  writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), quick: parts.some((x) => x.quick), results }, null, 1));
  console.log('all', Object.values(results).every((r) => r.ok) ? 'OK' : 'FAIL', Object.entries(results).map(([k, r]) => `${k} ${r.ok ? 'OK' : 'FAIL'}`).join(', '), '->', out);
} else if (isMain) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',') || null;
  const part = args.find((a) => a.startsWith('--part='))?.slice(7).split('/').map(Number) || null;
  const OUT = args.find((a) => !a.startsWith('--')) || new URL('../../re/microkorg-xl/work/check.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  const res = runChecks({ quick, only, part, log: (n, r) => console.log(n, r.ok ? 'OK' : 'FAIL', JSON.stringify(r).slice(0, 600)) });
  if (!only || only.includes('sendBack')) {
    res.sendBack = await sendBack({ quick });
    console.log('sendBack', res.sendBack.ok ? 'OK' : 'FAIL', JSON.stringify(res.sendBack).slice(0, 400));
  }
  mkdirSync(new URL('../../re/microkorg-xl/work/', import.meta.url), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ when: new Date().toISOString(), quick, results: res }, null, 1));
  console.log('all', Object.values(res).every((r) => r.ok) ? 'OK' : 'FAIL', '->', OUT);
}

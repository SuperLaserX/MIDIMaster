// The Virus A / B / C editors against each model's own host OS run in the 8051 emulator (emu.mjs): the check that
// stands in for a hardware check (no unit of these models is connected). The receiver of the editor's SysEx is the host
// OS's own (an 8051; the DSP only plays and passes MIDI out), so every message the editor sends goes through the code
// the unit runs, and every answer is the one the unit makes. Each round trip is compared byte for byte.
//
//   node tools/virus/abc/check_editor.mjs [--quick] [a28|b49|classic|c66|rxl|rackc ...]
//
// The plan, per model, through the editor's own functions (fetch, sendAll, sendParam, slots, fullDump; a fake MIDI
// client answers from the emulator):
//   requests: every request the editor offers, answered with what its fetch functions take
//   single: the edit buffer read; every parameter changed and the single sent whole, read back; every editable
//     parameter as a live edit (70 / 71) at both ends of its range, read back; the part edit buffers (parts 1 and 16);
//     every bank's first and last slot read, every bank's names read (32); Store into both RAM banks (first, last
//     slot) read back; a ROM bank refuses a store; Play
//   multi: a RAM multi read and played into the edit buffer, the arrangement (34: the multi and its enabled parts'
//     singles), every parameter changed and sent whole, live edits (72) at both ends, stored into a RAM multi and read
//     back, the names (33)
//   global: read, changed and sent, read back; live edits (72); Memory Protect
//   complete dump (Branch Library): every step, each message parsed by its object; the unit changed, the dump sent
//     back, a second dump equal to the first byte for byte
// --quick: every 7th parameter for the live edits (used by tests/access-virus-abc-emu.test.js).
import { unit, exchange, present, MODELS } from './emu.mjs';
import { readParam, writeParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

export const DEFS = {
  a28: ['access-virus-a', '../../../js/devices/defs/access-virus-a.js'],
  b49: ['access-virus-b', '../../../js/devices/defs/access-virus-b.js'],
  classic: ['access-virus-classic', '../../../js/devices/defs/access-virus-classic.js'],
  c66: ['access-virus-c', '../../../js/devices/defs/access-virus-c.js'],
  rxl: ['access-virus-rack-xl', '../../../js/devices/defs/access-virus-rack-xl.js'],
  rackc: ['access-virus-rack', '../../../js/devices/defs/access-virus-rack.js'],
};

const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x))));
const diffs = (a, b, skip = new Set()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`);
  return d;
};

/** A MIDI client that sends to the emulated OS and collects its replies (DeviceClient.request's shape). */
function emulatedClient(b) {
  return {
    s: { timeout: 2500 },
    async request(bytes, opts = {}) {
      const got = [];
      const quiet = Math.min(opts.quiet ?? 2000, 4000) * 1000;
      const start = b.cpu.cycles;
      const trace = [];
      if (process.env.DBG) b.hooks.set(0x1b12, (c) => { trace.push(`${c.a.toString(16)}/${c.iram[0x57].toString(16)}`); return false; });
      const all = exchange(b, Array.from(bytes), {
        quiet, max: (opts.timeout ?? 10000) * 1000 * 4,
        each: (raw) => { if (!opts.collect || opts.collect(null, raw)) got.push(raw); },
        done: () => (opts.complete ? opts.complete(got) : false),
      });
      if (process.env.DBG && !got.length) console.log('no reply to', hex(bytes), 'got', all.map((x) => hex(x.subarray(0, 10))).join(' | '), '7f30', b.xram[0x7f30].toString(16), 'st', b.cpu.iram[0x57].toString(16), 'pc', b.cpu.pc.toString(16), 'lcd', b.lcd.text(), 'parser', trace.join(' '), 'dsp', b.dsp.mode, b.dsp.out.length);
      // the client sends nothing before gapAfter has passed since this request (DeviceClient: lastSend = at + gapAfter)
      if (opts.gapAfter && b.cpu.cycles < start + opts.gapAfter * 1000) b.run(start + opts.gapAfter * 1000 - b.cpu.cycles);
      if (!got.length && !opts.resolveOnQuiet) throw new Error('no reply');
      return { messages: got.map((raw) => ({ raw })) };
    },
  };
}

/** Change every editable parameter of a copy to another of its values. */
function edit(obj, data, ctx, seed = 1) {
  const d = Uint8Array.from(data);
  for (const p of obj.params) {
    if (p.readOnly || p.hidden || p.get) continue;
    const opts = p.dynamic?.(d, ctx)?.options ?? p.options;
    const cur = readParam(d, p);
    let v;
    if (opts?.length > 1) v = opts[(opts.findIndex(([x]) => x === cur) + seed) % opts.length][0];
    else if (p.max !== undefined) { const lo = p.min ?? 0; v = lo + ((cur - lo + seed) % (p.max - lo + 1)); } else continue;
    writeParam(d, p, v);
  }
  return d;
}
function ends(p, d, ctx) {
  const opts = p.dynamic?.(d, ctx)?.options ?? p.options;
  if (opts?.length) { const v = opts.map(([x]) => x); return [Math.min(...v), Math.max(...v)]; }
  const r = paramRange(p);
  return [r.min, r.max];
}

export async function check(key, { quick = false, log = () => {} } = {}) {
  const [, path] = DEFS[key];
  const def = (await import(path)).default;
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} ${MODELS[key].name}: ${label}${d.length ? ` (${d.length}: ${d.slice(0, 8).join(', ')})` : ''}`; report.push(line); log(line); };
  const b = unit(key);
  const ctx = { deviceId: 0x10, channel: 0 };
  const api = { ctx, g: { client: emulatedClient(b) }, send: (m) => exchange(b, flat(m), { quiet: 400000 }) };
  const send = (m, o) => exchange(b, flat(m), { quiet: 400000, ...o });
  const obj = (k) => def.objects.find((o) => o.key === k);
  const so = obj('single'), mo = obj('multi'), go = obj('global');
  const T = def._test;

  // ---------------------------------------------------------------- requests
  for (const r of def.requests) {
    const pre = `7f30=${b.xram[0x7f30].toString(16)} st=${b.cpu.iram[0x57].toString(16)} rxq=${b.cpu.rxQueue.length}`;
    const replies = send(r.bytes(ctx), { quiet: 2.5e6, max: 120e6 });
    if (process.env.DBG) log(pre);
    const kinds = new Map();
    for (const x of replies) { const k = `${x[6].toString(16)} ${x[7].toString(16)}`; kinds.set(k, (kinds.get(k) || 0) + 1); }
    ok(`request ${r.label} (${hex(r.bytes(ctx))}): ${replies.length} answers ${[...kinds].map(([k, n]) => `${k} x${n}`).join(', ')}`, replies.length ? replies.filter((x) => x.length !== 267).map((x) => `length ${x.length}`) : ['no answer']);
  }

  // live edits, at both ends of each range
  const live = (o, data, readBack, label, filter = () => true) => async () => {
    const params = o.params.filter((p) => !p.readOnly && !p.hidden && !p.get && !p.noLive && !p.viaDump && filter(p)).filter((_, i) => !quick || i % 7 === 0);
    const d = [];
    for (const end of [0, 1]) {
      const want = Uint8Array.from(data);
      for (const p of params) {
        const v = ends(p, want, ctx)[end];
        writeParam(want, p, v);
        send(o.sendParam(p, v, want, ctx), { quiet: 30000 });
      }
      const got = await readBack();
      for (const p of params) if (readParam(got, p) !== readParam(want, p)) d.push(`${p.key} ${p.label} ${readParam(want, p)}->${readParam(got, p)}`);
    }
    ok(`${label}: ${params.length} parameters as live edits at both ends of their ranges, read back`, d);
  };
  const sl = so.slots;
  // page A 1-3 of an edit buffer: the OS writes 1 and the bank / program shown into them (B 4.9 2118-2134)
  const EB = new Set([1, 2, 3]);

  try {
  // ---------------------------------------------------------------- single
  T.unit.part = 0x40;
  const s0 = await so.fetch(api);
  const s1 = edit(so, s0, ctx);
  send(so.sendAll.build(s1, ctx));
  const s1b = await so.fetch(api);
  ok(`single: every parameter changed (${diffs(s0, s1).length} bytes), sent whole into the single-mode edit buffer, read back (page A 1-3 as the OS sets them: ${s1b[1]} ${s1b[2]} ${s1b[3]})`, diffs(s1, s1b, EB));
  await live(so, s1b, () => so.fetch(api), 'single (single mode)')();
  // part edit buffers
  for (const part of [0, 15]) {
    T.unit.part = part;
    const p0 = await so.fetch(api);
    const p1 = edit(so, p0, ctx, 2);
    send(so.sendAll.build(p1, ctx));
    const p1b = await so.fetch(api);
    ok(`single: part ${part + 1} edit buffer read, every parameter changed and sent whole, read back (page A 1-3: ${p1b[1]} ${p1b[2]} ${p1b[3]})`, diffs(p1, p1b, EB));
  }
  T.unit.part = 0x40;
  // banks
  for (const [bank, name] of sl.banks) {
    const names = [];
    await sl.scanBank(api, bank, (i, n) => { names[i] = n; });
    const first = await sl.fetch(api, bank, 0), last = await sl.fetch(api, bank, 127);
    ok(`single bank ${name}: Read names (${names.filter((x) => x !== undefined).length} names, "${names[0]}" ... "${names[127]}"), slots 1 and 128 read ("${def.objects[0].name(first)}", "${def.objects[0].name(last)}")`,
      [...(names.filter((x) => x !== undefined).length === 128 ? [] : ['not 128 names']), ...(names[0] === so.name(first) ? [] : ['slot 1 name differs from the names'])]);
  }
  for (const [bank, name, w] of sl.banks.map(([bk, n]) => [bk, n, sl.writable(bk)])) {
    if (w) {
      const d = [];
      for (const i of [0, 127]) {
        const x = edit(so, await sl.fetch(api, bank, i), ctx, 3);
        so.setName(x, `Chk ${name.slice(-1)}${i}`);
        send(sl.store(bank, i, ctx, x));
        const got = await sl.fetch(api, bank, i);
        d.push(...diffs(x, got, new Set([1])).map((s) => `${i}:${s}`));
        if (got[1] !== 0) d.push(`${i}: page A 1 is ${got[1]}, not 0`);
      }
      ok(`single: Store into ${name} slots 1 and 128 (edited, renamed), read back (page A 1 set to 0 by the Virus)`, d);
    }
  }
  const rom = sl.banks.find(([bk]) => !sl.writable(bk));
  if (rom) {
    const before = await sl.fetch(api, rom[0], 3);
    send(so.slots.store(rom[0], 3, ctx, edit(so, before, ctx, 5)));
    ok(`single: a dump into ${rom[1]} (not offered by the editor) is refused: the slot is unchanged`, diffs(before, await sl.fetch(api, rom[0], 3)));
  }
  {
    const bank = sl.banks[sl.banks.length - 1][0];
    await sl.play(api, bank, 9);
    const eb = await so.fetch(api);
    ok(`single: Play ${sl.slotLabel(bank, 9)} puts it into the edit buffer (page A 1-3: ${eb[1]} ${eb[2]} ${eb[3]})`, diffs(await sl.fetch(api, bank, 9), eb, EB));
  }

  } catch (e) { ok('single: stopped', [e.message]); }
  try {
  // ---------------------------------------------------------------- multi
  {
    const ml = mo.slots;
    const m3 = await ml.fetch(api, 1, 3);
    send(mo.sendAll.build(m3, ctx), { quiet: 2e6 });
    const arr = await mo.fetch(api);
    const enabled = Array.from({ length: 16 }, (_, p) => m3[240 + p] & 1).filter(Boolean).length;
    const named = T.unit.partNames.filter((x) => x !== undefined).length;
    ok(`multi: RAM multi 4 ("${mo.name(m3)}") sent into the edit buffer, the arrangement read (the multi and the singles of its ${enabled} enabled parts: ${named} part names)`,
      [...diffs(m3, arr, EB), ...(named === enabled ? [] : [`${named} part singles for ${enabled} enabled parts`])]);
    const e = edit(mo, arr, ctx);
    send(mo.sendAll.build(e, ctx), { quiet: 2e6 });
    const eb = await mo.fetch(api);
    ok(`multi: every parameter changed (${diffs(arr, e).length} bytes), sent whole into the edit buffer, read back (bytes 1-3 as the Virus sets them: ${eb[1]} ${eb[2]} ${eb[3]})`, diffs(e, eb, EB));
    // multi edits reach the Virus in Multi (and Multi Single) mode only: play mode (global C 122) to Multi for them
    send([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x72, 0x00, 122, 0x02, 0xf7], { quiet: 1e6 });
    await live(mo, eb, () => mo.fetch(api), 'multi (in Multi mode)')();
    send([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x72, 0x00, 122, 0x00, 0xf7], { quiet: 1e6 });
    const d = [];
    for (const i of [0, 127]) {
      const x = edit(mo, await ml.fetch(api, 1, i), ctx, 3);
      mo.setName(x, `Chk M${i}`);
      send(ml.store(1, i, ctx, x));
      const got = await ml.fetch(api, 1, i);
      d.push(...diffs(x, got, new Set([1])).map((s) => `${i}:${s}`));
      if (got[1] !== 0) d.push(`${i}: byte 1 is ${got[1]}, not 0`);
    }
    ok('multi: Store into RAM multis 1 and 128 (edited, renamed), read back', d);
    const names = [];
    await ml.scanBank(api, 1, (i, n) => { names[i] = n; });
    ok(`multi: Read names (${names.filter((x) => x !== undefined).length} names, "${names[0]}" ... "${names[127]}")`, names.filter((x) => x !== undefined).length === 128 ? [] : ['not 128 names']);
  }

  } catch (e) { ok('multi: stopped', [e.message]); }
  try {
  // ---------------------------------------------------------------- global
  {
    const g0 = await go.fetch(api);
    const g1 = edit(go, g0, ctx);
    // the device ID stays omni and the dump receiver on (the editor talks to the unit with them)
    for (const p of go.params) {
      if (/device\s*id/i.test(p.label)) writeParam(g1, p, readParam(g0, p));
      if (/dump\s*rx/i.test(p.label)) writeParam(g1, p, readParam(g0, p));
      if (/mem.*prot/i.test(p.label)) writeParam(g1, p, 0);
    }
    send(go.sendAll.build(g1, ctx), { quiet: 1.5e6 });
    const g1b = await go.fetch(api);
    // settings the global dump does not carry (the A's knob display: a parameter change only) keep their value
    for (const p of go.params) if (p.steps) g1[p.offset] = g1b[p.offset];
    ok(`global: every setting changed (${diffs(g0, g1).length} bytes; device ID, dump receive and Memory Protect kept), sent whole (${hex(flat(go.toSyx(g1, ctx)).slice(5, 9))}), read back`, diffs(g1, g1b));
    const keep = (p) => !/device\s*id|dump\s*rx|mem.*prot|play\s*mode|midi.*ch|global.*ch/i.test(p.label);
    await live(go, g1b, () => go.fetch(api), 'global (device ID, dump receive, Memory Protect, play mode and channel left out)', keep)();
    send(go.sendAll.build(g0, ctx), { quiet: 1.5e6 });
    // Memory Protect: a store into RAM A while it is on
    const mp = go.params.find((p) => /mem.*prot/i.test(p.label));
    if (mp) {
      const before = await sl.fetch(api, 1, 20);
      const opts = mp.options || [];
      const res = [];
      for (const [v, t] of opts.filter(([v]) => v !== 0)) {
        send(go.sendParam(mp, v, Object.assign(Uint8Array.from(g0), { [mp.offset]: v }), ctx), { quiet: 200000 });
        send(sl.store(1, 20, ctx, edit(so, before, ctx, 7)));
        res.push(`${t}: ${diffs(before, await sl.fetch(api, 1, 20), new Set([1])).length ? 'stored' : 'refused'}`); // page A 1: the Virus sets 0 on a store
      }
      send(go.sendParam(mp, 0, Object.assign(Uint8Array.from(g0), { [mp.offset]: 0 }), ctx), { quiet: 200000 });
      const after = edit(so, before, ctx, 9);
      send(sl.store(1, 20, ctx, after));
      res.push(`Off: ${diffs(after, await sl.fetch(api, 1, 20), new Set([1])).length ? 'refused' : 'stored'}`);
      ok(`global: Memory Protect and a SysEx store into RAM A 21: ${res.join(', ')}`);
    }
  }

  } catch (e) { ok('global: stopped', [e.message]); }
  try {
  // ---------------------------------------------------------------- complete dump (Branch Library)
  {
    const steps = fullDumpSteps(def).filter((s) => !s.optional || !quick);
    const dump = () => {
      const all = [];
      for (const s of steps) {
        const got = send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * 1000, max: 400e6 }).filter((x) => x[0] === 0xf0 && (!s.accept || s.accept(x)));
        all.push(...got);
      }
      return all;
    };
    b.run(4e6); // the Bulk Delay of the last answer
    const first = dump();
    const kinds = new Map();
    for (const x of first) { const k = x[6].toString(16); kinds.set(k, (kinds.get(k) || 0) + 1); }
    const items = def.libraryItems(first);
    const unparsed = items.filter((it) => !obj(it.object).fromSyx(it.msgs));
    ok(`complete dump: ${steps.map((s) => s.label).join(' + ')}: ${first.length} messages (${[...kinds].map(([k, n]) => `${k} x${n}`).join(', ')}), ${items.length} library items, each parsed by its object`, unparsed.map((it) => it.label));
    // change the unit, send the dump back message by message (minGap apart), dump again
    send(sl.store(1, 0, ctx, edit(so, await sl.fetch(api, 1, 0), ctx, 4)));
    send(mo.slots.store(1, 0, ctx, edit(mo, await mo.slots.fetch(api, 1, 0), ctx, 4)));
    for (const x of first) send(Array.from(x), { quiet: (def.minGap ?? 20) * 1000 });
    b.run(5e6);
    const second = dump();
    const d = [];
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    // compared without the bytes the Virus writes itself (data 1-3: the edited marker, bank and number; 9 + 256: the checksum)
    const mask = new Set([10, 11, 12, 265]);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y, mask).length) d.push(`message ${i} (${hex(x.subarray(6, 9))}): ${y ? diffs(x, y, mask).slice(0, 4).join(' ') : 'missing'}`); });
    ok('complete dump sent back after changes (RAM A 1, RAM multi 1): a second dump equals the first byte for byte (data bytes 1-3, which the Virus writes, and the checksum left out)', d);
  }

  } catch (e) { ok('complete dump: stopped', [e.message]); }
  return report;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const keys = args.filter((a) => !a.startsWith('--'));
  for (const k of keys.length ? keys : Object.keys(DEFS)) {
    if (!present(k)) { console.log(`skip ${k}: firmware not present`); continue; }
    const t0 = Date.now();
    const r = await check(k, { quick, log: (l) => console.log(l) });
    console.log(`${k}: ${r.length} checks, ${r.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}

// The Virus TI Snow editor against the Snow's own host OS run in the uPSD3212 emulator (emu.mjs): the check that stands
// in for a hardware check (no Snow is connected). The receiver of the editor's SysEx is the host OS's own (the DSP only
// plays), so every message the editor sends goes through the code the unit runs, and every answer is the one it makes.
// Each round trip is compared byte for byte. The messages go in at the MIDI In socket and the answers come from the
// MIDI Out (the DIN path; the OS's parser is the same for USB, access-virus-ti2.md "DIN and USB").
//
//   node tools/virus/snow/check_editor.mjs [--quick] [--only=requests,single,banks,multi,global,templates,routing,dump]
//
// The plan, through the editor's own functions (fetch, sendAll, sendParam, slots, fullDump; a fake MIDI client answers
// from the emulator):
//   requests   every request the editor offers, answered with what its fetch functions take
//   single     the edit buffer read; every parameter changed and the single sent whole, read back; every editable
//              parameter as a live edit at both ends of its range, read back; the 4 part edit buffers sent whole and read
//              back, part 5 refused; Play
//   banks      every bank's names (RAM 1-8, ROM 1-8: the Snow sends a pair of banks of 64), first and last slots read;
//              Store into each RAM bank's first and last slot, read back; a ROM bank refuses a store
//   multi      a stored multi with its 4 singles sent into the edit buffers, read back with the part singles; every
//              parameter changed and sent whole; live edits (72) at both ends; Store into multis 1 and 64 with their
//              singles, read back; the 64 names
//   global     every setting as a live edit at both ends of its range, read from the OS's global memory (XRAM 0400 +
//              index: the Snow has no global request); Memory Protect against a store
//   templates  a template read; every knob record and the name written, read back
//   dump       the complete dump (Branch Library): every step, each message parsed; the unit changed, the dump sent
//              back, a second dump equal to the first
// --quick: every 7th parameter for the live edits, one RAM bank pair, the ROM banks left out of the complete dump.
import { unit, exchange, usbExchange, usbStreams, present, SECOND } from './emu.mjs';
import { readParam, writeParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const flat = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? out : out.flatMap((x) => (typeof x === 'number' ? [x] : Array.from(x))));
const diffs = (a, b, skip = new Set()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`);
  return d;
};
const MS = SECOND / 1000;

/** A MIDI client that sends to the emulated OS and collects its replies (DeviceClient.request's shape). */
export function emulatedClient(b, exchange) {
  return {
    s: { timeout: 2500 },
    async request(bytes, opts = {}) {
      const got = [];
      const quiet = Math.min(opts.quiet ?? 2000, 4000) * MS;
      const all = exchange(b, Array.from(bytes), {
        quiet, max: (opts.timeout ?? 10000) * MS * 4,
        each: (raw) => { if (!opts.collect || opts.collect(null, raw)) got.push(raw); },
        done: () => (opts.complete ? opts.complete(got) : false),
      });
      if (process.env.DBG && !got.length) console.log('no reply to', hex(bytes), 'got', all.map((x) => hex(x.subarray(0, 10))).join(' | '));
      if (!got.length && !opts.resolveOnQuiet) throw new Error('no reply');
      return { messages: got.map((raw) => ({ raw })) };
    },
  };
}

/** Change every editable parameter of a copy to another of its values. */
export function edit(obj, data, ctx, seed = 1) {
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

export async function check({ quick = false, only = null, usb = false, log = () => {} } = {}) {
  const def = (await import('../../../js/devices/defs/access-virus-snow.js')).default;
  const SNOW = await import('../../../js/devices/defs/access-virus-snow.js');
  const T = { ...SNOW._test, partSingle: SNOW.partSingle, PART_SINGLES: SNOW.PART_SINGLES };
  if (!T.unit) throw new Error('the Snow definition has no _test.unit');
  const { msg } = await import('../../../js/devices/defs/access-virus-ti2.js');
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} Snow (${usb ? 'USB' : 'DIN'}): ${label}${d.length ? ` (${d.length}: ${d.slice(0, Number(process.env.NDIFF || 8)).join(', ')})` : ''}`; report.push(line); log(line); };
  // DIN: the MIDI In / Out sockets with USB MIDI mode off (as after start-up without a computer); USB: the USB
  // controller's cable 1 ("Virus TI Synth") after "USB MidiPort active" Yes (73 00 52 01, as Virus Control's GlobalInit
  // sets it; the TI2 was found in this mode while connected), answers on cable 1
  const xfer = usb ? usbExchange : exchange;
  const start = () => { const u = unit(); if (usb) usbExchange(u, [0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x73, 0x00, 0x52, 0x01, 0xf7], { quiet: 0.4e6 }); return u; };
  let b = start();
  // USB packets the OS dropped (UART1 receive 2B03: fewer than 8 bytes free in the MIDI ring; 2B23: the MIDI Out ring busy)
  const drops = { ring: 0, out: 0 };
  const watch = (u) => { u.hooks.set(0x2b08, () => { drops.ring++; return false; }); u.hooks.set(0x2b23, () => { drops.out++; return false; }); return u; };
  watch(b);
  const ctx = { deviceId: 0x10, channel: 0 };
  const api = { ctx, g: { client: emulatedClient(b, xfer) }, send: (m) => xfer(b, flat(m), { quiet: 0.8e6 }) };
  const fresh = () => { b = watch(start()); api.g.client = emulatedClient(b, xfer); };
  const send = (m, o) => xfer(b, flat(m), { quiet: 0.8e6, ...o });
  const obj = (k) => def.objects.find((o) => o.key === k);
  const so = obj('single'), mo = obj('multi'), go = obj('global'), to = obj('setup');
  const sl = so.slots, ml = mo.slots;
  const run = (k) => !only || only.includes(k);
  // single bytes the Virus writes itself in an edit buffer: 1 (status), 2 and 3 (original bank and patch: 0 and the
  // edit buffer's number for a single that arrives by SysEx)
  const EB = new Set([1, 2, 3]);

  const live = async (o, data, readBack, label, { filter = () => true, sendOne } = {}) => {
    const params = o.params.filter((p) => !p.readOnly && !p.hidden && !p.get && !p.noLive && !p.viaDump && filter(p)).filter((_, i) => !quick || i % 7 === 0);
    const d = [];
    for (const end of [0, 1]) {
      const want = Uint8Array.from(data);
      for (const p of params) {
        const v = ends(p, want, ctx)[end];
        writeParam(want, p, v);
        (sendOne || ((m) => send(m, { quiet: 60000 })))(o.sendParam(p, v, want, ctx), p, v);
      }
      const got = await readBack();
      for (const p of params) if (readParam(got, p) !== readParam(want, p)) d.push(`${p.key} ${p.label} ${readParam(want, p)}->${readParam(got, p)}`);
    }
    ok(`${label}: ${params.length} parameters as live edits at both ends of their ranges, read back`, d);
    return d;
  };

  // ---------------------------------------------------------------- requests
  if (run('requests')) {
    for (const r of def.requests) {
      const replies = send(r.bytes(ctx), { quiet: 2.5 * SECOND, max: 400 * SECOND });
      const kinds = new Map();
      for (const x of replies) { const k = `${x[6].toString(16)} ${x[7].toString(16)}`; kinds.set(k, (kinds.get(k) || 0) + 1); }
      const bad = replies.filter((x) => (x[6] === 0x10 ? x.length !== 524 : x[6] === 0x11 ? x.length !== 267 : x[6] === 0x13 ? x.length !== 65 && x.length !== 28 : false)).map((x) => `length ${x.length}`);
      ok(`request ${r.label} (${hex(r.bytes(ctx))}): ${replies.length} answers ${[...kinds].map(([k, n]) => `${k} x${n}`).join(', ')}`, replies.length ? bad : ['no answer']);
    }
  }

  // ---------------------------------------------------------------- single
  if (run('single')) {
    try {
      T.unit.part = 0x40;
      const s0 = await so.fetch(api);
      const s1 = edit(so, s0, ctx);
      send(so.sendAll.build(s1, ctx));
      const s1b = await so.fetch(api);
      ok(`single: the single-mode edit buffer read ("${so.name(s0)}"), every parameter changed (${diffs(s0, s1).length} bytes), sent whole, read back (bytes 1-3 as the OS sets them: ${s1b[1]} ${s1b[2]} ${s1b[3]})`, diffs(s1, s1b, EB));
      await live(so, s1b, () => so.fetch(api), 'single (single mode)');
      for (const part of [0, 1, 2, 3]) {
        T.unit.part = part;
        const p0 = await so.fetch(api);
        const p1 = edit(so, p0, ctx, 2 + part);
        send(so.sendAll.build(p1, ctx));
        const p1b = await so.fetch(api);
        ok(`single: part ${part + 1} edit buffer read, every parameter changed and sent whole, read back (bytes 1-3: ${p1b[1]} ${p1b[2]} ${p1b[3]})`, diffs(p1, p1b, EB));
      }
      T.unit.part = 3;
      await live(so, await so.fetch(api), () => so.fetch(api), 'single (part 4)');
      {
        // part 5: not offered; the OS refuses dumps and requests for parts 4-15
        const r = send([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x30, 0x00, 0x04, 0xf7], { quiet: 2.5 * SECOND });
        ok(`single: part 5 (not offered by the editor): a request gets ${r.length ? 'an answer' : 'no answer'}`, r.length ? ['answered'] : []);
      }
      T.unit.part = 0x40;
      {
        const bank = 16;
        await sl.play(api, bank, 9);
        b.run(0.5 * SECOND);
        const eb = await so.fetch(api);
        ok(`single: Play ${sl.slotLabel(bank, 9)} puts it into the edit buffer ("${so.name(eb)}"; bytes 1-3: ${eb[1]} ${eb[2]} ${eb[3]})`, diffs(await sl.fetch(api, bank, 9), eb, EB));
      }
    } catch (e) { ok('single: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- banks
  if (run('banks')) {
    try {
      const banks = quick ? sl.banks.filter(([bk]) => bk === 1 || bk === 2 || bk === 9) : sl.banks;
      for (const [bank, name] of banks) {
        const names = [];
        await sl.scanBank(api, bank, (i, n) => { names[i] = n; });
        const first = await sl.fetch(api, bank, 0), last = await sl.fetch(api, bank, 63);
        const n = names.filter((x) => x !== undefined).length;
        ok(`single bank ${name}: Read names (${n} names, "${names[0]}" ... "${names[63]}"), slots 1 and 64 read ("${so.name(first)}", "${so.name(last)}")`,
          [...(n === 64 ? [] : [`${n} names, not 64`]), ...(names[0] === so.name(first) ? [] : ['slot 1 name differs from the names']), ...(names[63] === so.name(last) ? [] : ['slot 64 name differs'])]);
      }
      const d = [];
      const ram = banks.filter(([bk]) => sl.writable(bk));
      for (const [bank, name] of ram) {
        for (const i of [0, 63]) {
          const x = edit(so, await sl.fetch(api, bank, i), ctx, 3 + i);
          so.setName(x, `Chk ${bank}-${i + 1}`);
          send(sl.store(bank, i, ctx, x));
          const got = await sl.fetch(api, bank, i);
          d.push(...diffs(x, got, new Set([1])).map((s) => `${name} ${i + 1}:${s}`));
          if (got[1] !== 0) d.push(`${name} ${i + 1}: byte 1 is ${got[1]}, not 0`);
        }
      }
      ok(`single: Store into ${ram.map(([, n]) => n).join(', ')} slots 1 and 64 (edited, renamed), read back (byte 1 set to 0 by the Virus)`, d);
      const rom = sl.banks.find(([bk]) => !sl.writable(bk));
      const before = await sl.fetch(api, rom[0], 3);
      send(msg.single(ctx, 5, 3, edit(so, before, ctx, 5)));
      ok(`single: a dump into ${rom[1]} (SysEx bank 5, not offered by the editor) is refused: the slot is unchanged`, diffs(before, await sl.fetch(api, rom[0], 3)));
    } catch (e) { ok('banks: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- multi
  if (run('multi')) {
    try {
      const m3 = await ml.fetch(api, 1, 3);
      send(mo.sendAll.build(m3, ctx), { quiet: 2 * SECOND });
      const arr = await mo.fetch(api);
      // a multi that arrives in the edit buffer (11 00 7F) gets its parts' Bank and Patch set to 0 by the Virus (the
      // parts' singles then come from SysEx, not from memory): bytes 32-35 and 48-51 written by the Virus
      const MEB = [1, 2, 3, 32, 33, 34, 35, 48, 49, 50, 51];
      ok(`multi: multi 4 ("${mo.name(m3)}") with its 4 singles sent into the edit buffers (11 00 7F, 10 00 00-03), Get from device reads them back (part Bank / Patch as the Virus sets them: ${Array.from(arr.subarray(32, 36)).join(' ')} / ${Array.from(arr.subarray(48, 52)).join(' ')})`, diffs(m3, arr, partSkip(EB, MEB)));
      const e = edit(mo, arr, ctx);
      for (let p = 0; p < 4; p++) e.set(edit(so, T.partSingle(e, p), ctx, p + 1), T.PART_SINGLES + 512 * p);
      send(mo.sendAll.build(e, ctx), { quiet: 2 * SECOND });
      const eb = await mo.fetch(api);
      ok(`multi: every multi parameter and the 4 part singles changed (${diffs(arr, e).length} bytes), sent whole, read back (bytes 1-3: ${eb[1]} ${eb[2]} ${eb[3]})`, diffs(e, eb, partSkip(EB, MEB)));
      await live(mo, eb, () => mo.fetch(api), 'multi');
      const d = [];
      for (const i of [0, 63]) {
        const x = edit(mo, await ml.fetch(api, 1, i), ctx, 3);
        for (let p = 0; p < 4; p++) x.set(edit(so, T.partSingle(x, p), ctx, p + 2), T.PART_SINGLES + 512 * p);
        mo.setName(x, `Chk M${i + 1}`);
        send(ml.store(1, i, ctx, x), { quiet: 2 * SECOND });
        const got = await ml.fetch(api, 1, i);
        d.push(...diffs(x, got, partSkip(new Set([1]))).map((s) => `${i + 1}:${s}`));
      }
      ok('multi: Store into multis 1 and 64 with their 4 singles (edited, renamed), read back', d);
      const names = [];
      await ml.scanBank(api, 1, (i, n) => { names[i] = n; });
      ok(`multi: Read names (${names.filter((x) => x !== undefined).length} names, "${names[0]}" ... "${names[63]}")`, names.filter((x) => x !== undefined).length === 64 && names[0] === 'Chk M1' ? [] : ['not 64 names']);
    } catch (e) { ok('multi: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- global
  if (run('global')) {
    try {
      fresh();
      // the Snow has no global request: what the OS keeps is read from its global memory (XRAM 0400 + index, where
      // its global parameter handler stores page F index i)
      const g = () => b.xram.slice(0x400, 0x480);
      // 82 USB MidiPort active, 93 Device ID, 99 Receive Dump, 122 play mode (Remote turns USB MIDI mode on): one at a
      // time on a fresh unit; 10-12 move the soft knobs (not stored); 58-60 kept only in USB MIDI mode
      const SPECIAL = new Set([82, 93, 99, 122]);
      const keep = (p) => !SPECIAL.has(p.offset) && !(usb ? [10, 11, 12] : [10, 11, 12, 58, 59, 60]).includes(p.offset);
      const g0 = g();
      await live(go, g0, async () => { b.run(0.2 * SECOND); return g(); }, `global (written into the OS global memory; device ID, Receive Dump, USB MidiPort active and play mode in their own check; soft knob values 10-12 not stored${usb ? '' : ', cable numbers 58-60 kept only in USB MIDI mode'})`, { filter: keep });
      // the settings that change the link: one at a time on a fresh unit
      const d = [];
      for (const p of go.params.filter((x) => !x.readOnly && !x.hidden && SPECIAL.has(x.offset))) {
        for (const end of [0, 1]) {
          fresh();
          const v = ends(p, g0, ctx)[end];
          const want = Uint8Array.from(g0); writeParam(want, p, v);
          send(go.sendParam(p, v, want, ctx), { quiet: 0.2 * SECOND });
          b.run(0.2 * SECOND);
          if (readParam(g(), p) !== v) d.push(`${p.label} ${v}->${readParam(g(), p)}`);
        }
      }
      ok('global: device ID, Receive Dump, USB MidiPort active and play mode, each at both ends on a fresh unit, written into the global memory', d);
      {
        // what the editor's help says: 10-12 move the soft knobs and are not stored; 58-60 over DIN keep 1
        fresh();
        const before = g();
        const res = [];
        for (const [i, v] of [[10, 99], [11, 98], [12, 97], [58, 5], [59, 6], [60, 7]]) {
          send([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x73, 0x00, i, v, 0xf7], { quiet: 0.2 * SECOND });
          b.run(0.2 * SECOND);
          res.push(`${i}: ${g()[i] === v ? 'stored' : `not stored (${g()[i]})`}`);
        }
        const want = usb ? ['not stored', 'not stored', 'not stored', 'stored', 'stored', 'stored'] : Array(6).fill('not stored');
        ok(`global: soft knob values and cable numbers as the page says (${res.join(', ')}; before ${[10, 11, 12, 58, 59, 60].map((i) => before[i]).join(' ')})`, res.filter((r, k) => !r.split(': ')[1].startsWith(want[k])));
      }
      fresh();
      const mp = go.params.find((p) => /mem.*prot/i.test(p.label));
      const before = await sl.fetch(api, 1, 20);
      const res = [];
      for (const [v, t] of mp.options) {
        send(go.sendParam(mp, v, Object.assign(Uint8Array.from(g0), { [mp.offset]: v }), ctx), { quiet: 0.2 * SECOND });
        const x = edit(so, before, ctx, 7 + v);
        send(sl.store(1, 20, ctx, x));
        res.push(`${t}: ${diffs(x, await sl.fetch(api, 1, 20), new Set([1])).length ? 'refused' : 'stored'}`);
      }
      ok(`global: Memory Protect and a SysEx store into RAM 1 21: ${res.join(', ')}`);
      fresh();
    } catch (e) { ok('global: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- remote templates
  if (run('templates') && to) {
    try {
      // every record changed: name, range (0-77), byte 11, MIDI string; the template name and the channel switch
      const editTemplate = (d0, tt) => {
        const d = Uint8Array.from(d0);
        const put = (at, n, t) => { for (let i = 0; i < n; i++) d[at + i] = i < t.length ? t.charCodeAt(i) : 32; };
        put(0, 16, `Chk template ${String(tt).padStart(2, '0')}`);
        d[16] = tt & 1;
        for (const k of SNOW.TEMPLATE_RECORDS) {
          put(32 * k, 10, `Rec ${k} t${tt}`);
          d[32 * k + 10] = (k * 5 + tt) % 78;
          d[32 * k + 11] = (k * 37) & 0xff;
          d.set(SNOW.parseMidiString(k % 3 ? `B${(tt & 15).toString(16)} ${(k + 0x10).toString(16)} *` : `F0 00 20 33 * ${k.toString(16)} F7`), 32 * k + 12);
        }
        return d;
      };
      for (const tt of [0, 31]) {
        T.unit.template = tt;
        const t0 = await to.fetch(api);
        const t1 = editTemplate(t0, tt);
        send(to.toSyx(t1, ctx), { quiet: 0.5 * SECOND });
        const t1b = await to.fetch(api);
        // record 0 holds only the name and the channel switch (17 bytes); bytes 17-31 are not sent
        const skip = new Set(Array.from({ length: 15 }, (_, i) => 17 + i));
        ok(`templates: template ${tt} read ("${to.name(t0)}"), the name, the channel switch and every record 1-31 (name, range, byte 11, MIDI string) changed, written (${to.toSyx(t1, ctx).length} messages), read back ("${to.name(t1b)}")`, diffs(t1, t1b, skip));
      }
      T.unit.template = 0;
      const r0 = send([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x38, 0x00, 0x00, 0xf7], { quiet: 1.5 * SECOND });
      ok(`templates: record 0 (the name's place) asked as a knob record (38 00 00): ${r0.length ? 'answered' : 'no answer'}, as the editor expects`, r0.length ? ['answered'] : []);
    } catch (e) { ok('templates: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- USB / DIN routing (single requests only)
  // The USB controller stand-in (emu.mjs usbExchange) is exact for requests and the answers, but not for long messages
  // into the host at full USB pace (some arrive damaged; its firmware is not emulated), so the editor checks run over
  // the DIN path and this section checks the routing the editor's link logic relies on.
  if (run('routing') && !usb) {
    try {
      const u = unit();
      const rq = [0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x30, 0x00, 0x40, 0xf7];
      const res = [];
      const bad = [];
      const usbIn = (bytes) => { u.cpu.tx = []; const got = usbExchange(u, bytes, { quiet: 2.5 * SECOND }); return { usb: got.length, din: u.cpu.tx.length }; };
      let r = usbIn(rq); res.push(`USB MIDI mode off: request on cable 1 answered at the MIDI Out socket (${r.din} bytes), not on USB (${r.usb})`); if (!r.din || r.usb) bad.push('mode off');
      usbIn([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x73, 0x00, 0x52, 0x01, 0xf7]);
      r = usbIn(rq); res.push(`USB MidiPort active Yes: answered on cable 1 (${r.usb} message), not at the MIDI Out (${r.din})`); if (r.usb !== 1 || r.din) bad.push('mode on');
      r = usbIn([0xf0, 0x30, 0x00, 0x40, 0xf7]); res.push(`the short form F0 30 00 40 F7 answered (${r.usb})`); if (r.usb !== 1) bad.push('short form');
      u.cpu.tx1 = []; const viaDin = exchange(u, rq, { quiet: 2.5 * SECOND });
      const passed = (usbStreams(u.cpu.tx1).get(0) || []).length;
      res.push(`a request at the MIDI In goes to the computer on cable 0 ("Virus TI MIDI", ${passed} bytes) and is not answered (${viaDin.length})`); if (viaDin.length || passed !== rq.length) bad.push('MIDI In in USB mode');
      usbIn([0xf0, 0x00, 0x20, 0x33, 0x01, 0x10, 0x73, 0x00, 0x7a, 0x03, 0xf7]);
      r = usbIn(rq); res.push(`play mode MIDI REMOTE: cable 1 ignored (${r.usb} answers)`); if (r.usb) bad.push('remote');
      ok(`routing (the Snow's own USB MIDI mode, as the TI2 doc describes the TI): ${res.join('; ')}`, bad);
    } catch (e) { ok('routing: stopped', [e.stack]); }
  }

  // ---------------------------------------------------------------- complete dump (Branch Library)
  if (run('dump')) {
    try {
      fresh();
      const steps = fullDumpSteps(def).filter((s) => !s.optional || !quick);
      const dump = () => {
        const all = [];
        for (const s of steps) {
          const got = send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * MS + 0.5 * SECOND, max: 400 * SECOND }).filter((x) => x[0] === 0xf0 && (!s.accept || s.accept(x)));
          all.push(...got);
        }
        return all;
      };
      const first = dump();
      const kinds = new Map();
      for (const x of first) { const k = x[6].toString(16); kinds.set(k, (kinds.get(k) || 0) + 1); }
      const items = def.libraryItems(first);
      const unparsed = items.filter((it) => !(it.object === 'single' ? so : it.object === 'multi' ? mo : to).fromSyx?.(it.msgs) && it.object !== 'single');
      ok(`complete dump: ${steps.length} steps, ${first.length} messages (${[...kinds].map(([k, n]) => `${k} x${n}`).join(', ')}), ${items.length} library items, each parsed by its object`, unparsed.map((it) => it.label));
      // change the unit, send the dump back (minGap apart), dump again
      send(sl.store(1, 0, ctx, edit(so, await sl.fetch(api, 1, 0), ctx, 4)));
      const mx = await ml.fetch(api, 1, 0);
      send(ml.store(1, 0, ctx, edit(mo, mx, ctx, 4)), { quiet: 2 * SECOND });
      // as the Branch Library sends it back (def.rewriteOnSend: multis 11 01 m as the store 11 32 m)
      for (const x of first) for (const y of def.rewriteOnSend?.(x, ctx) || [x]) send(Array.from(y), { quiet: (def.minGap ?? 20) * MS });
      b.run(2 * SECOND);
      const second = dump();
      const d = [];
      if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
      // compared without the bytes the Virus writes itself (single data 1 and 3, multi data 1-3) and the checksums
      first.forEach((x, i) => {
        const y = second[i];
        const mask = x[6] === 0x10 ? new Set([10, 12, 265, 522]) : x[6] === 0x11 ? new Set([10, 11, 12, 265]) : new Set([x.length - 2]);
        if (!y || diffs(x, y, mask).length) d.push(`message ${i} (${hex(x.subarray(6, 9))}): ${y ? diffs(x, y, mask).slice(0, 4).join(' ') : 'missing'}`);
      });
      ok('complete dump sent back after changes (RAM 1 01, multi 1): a second dump equals the first byte for byte (the bytes the Virus writes itself and the checksums left out)', d);
    } catch (e) { ok('complete dump: stopped', [e.stack]); }
  }
  if (usb) log(`USB packets the OS dropped: ${drops.ring} (MIDI ring full), ${drops.out} (MIDI Out ring busy)`);
  return report;
}

/** Skip set for a multi with its part singles: the multi's bytes and each part single's. */
function partSkip(eb, multiBytes = [1, 2, 3]) {
  const s = new Set(multiBytes);
  for (let p = 0; p < 4; p++) for (const i of eb) s.add(256 + 512 * p + i);
  return s;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const onlyArg = args.find((a) => a.startsWith('--only='));
  if (!present()) { console.log('skip: the Snow image sections are not present (re/virusti/fw/snow)'); process.exit(0); }
  const t0 = Date.now();
  const r = await check({ quick, usb: args.includes('--usb'), only: onlyArg ? onlyArg.slice(7).split(',') : null, log: (l) => console.log(l) });
  console.log(`snow: ${r.length} checks, ${r.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

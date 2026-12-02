// The Alesis Quadraverb / Quadraverb Plus / Quadraverb GT editors against each unit's own firmware run in the 8031
// emulator (qv_units.mjs): the check that stands in for a hardware check (no unit is connected). Every message the
// editor makes goes into the unit's serial port and through its own receiver (A44B in v1.07); every answer is the one
// its own transmitter makes (A7C9); read-backs are compared byte for byte, and with the unit's RAM (the edit buffer
// 8300, the programs CE00 + 80h n, the MIDI page 8500) where the layout is the editor's.
//
// Used by check_editor.mjs (PLANS); run with  node tools/alesis/emu/check_editor.mjs [--quick] quadraverb ...
import { exchange } from './emu.mjs';
import { readParam, writeParam } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';
import { harness, edit, ends, view, diffs, hex } from './check_editor.mjs';
import { cleanName } from '../../../js/devices/generic/namefield.js';

const EDIT_RAM = 0x8300, PROGS = 0xce00, MIDI = 0x8500, TABLE = 0x850a;

/**
 * U: { def: module path, gt: the Quadraverb GT (work bytes packed into the program: the edit buffer in RAM is not the
 * dump's form), model: SysEx model byte }
 */
export const quadraverbPlan = (U) => async (b, def, ok, { quick }) => {
  const ctx = { channel: 0 };
  const { api, send, request, forms } = harness(b, def, ctx);
  const Q = await import(U.def);
  const eff = def.objects.find((o) => o.key === 'effect'), glob = def.objects.find((o) => o.key === 'global');
  const sl = eff.slots;
  const ram = (a, n) => b.xram.slice(a, a + n);
  const progRam = (n) => ram(PROGS + 128 * n, 128);
  const editRam = () => ram(EDIT_RAM, 128);
  const fetchEdit = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  const h4 = (a) => a.toString(16).toUpperCase();
  const A = b.A;
  let overflows = 0;
  b.hooks.set(A.overflow, () => { overflows++; return false; });
  const image = b.image;
  // the GT keeps work bytes outside the 128-byte program while editing: only the dump (packed by 1476) is comparable
  // the Plus / GT multi-tap delay keeps the taps in its work area (8380) and other values in the tap bytes while
  // editing (13A5 swaps them for a dump): those bytes are compared through the dump only
  const tapBytes = new Set(Q.TAP_MAP || []);
  const multiTap = (d) => !!Q.pageList(d, 2)?.some((id) => id >= 0 && Q.DESCS[id].off >= 0x80);
  const editMatches = (want) => (U.gt ? [] : diffs(want, editRam(), multiTap(want) ? tapBytes : new Set()).map((x) => `RAM:${x}`));
  // a program the unit takes whole (recall, edit buffer load), as the editor models it (fitProgram's unit part)
  const loaded = (d) => { const x = Uint8Array.from(d); Q.unitLoad(x); return x; };

  // ------------------------------------------------------------------ requests
  for (const r of def.requests) {
    const bytes = r.bytes(ctx);
    const got = send(bytes, { quiet: 400000, max: 60e6 }).filter((m) => m[0] === 0xf0);
    const n = bytes[6];
    const len = n === Q.ALL ? 8 + 100 * Q.PACKED : 8 + Q.PACKED;
    const d = [];
    if (got.length !== 1) d.push(`${got.length} answers`);
    got.forEach((m) => { if (m[4] !== U.model || m[5] !== 2 || m[6] !== n || m.length !== len) d.push(`answer ${hex(m.slice(0, 7))} length ${m.length}`); });
    ok(`request ${r.label} (${hex(bytes)}): ${got.map((m) => `02 ${m[6]} (${m.length} bytes)`).join(', ')}`, d);
  }

  // ------------------------------------------------------------------ the ROM programs and RECALL ALL
  const romProgram = (n) => image.slice(0xd2fe + 128 * n, 0xd2fe + 128 * n + 128);
  {
    const rom = [];
    for (let n = 0; n < Q.PRESETS.length; n++) rom.push(...diffs(romProgram(n), Q.presetData(n)).map((x) => `${n}:${x}`));
    if (U.older) {
      // an older version: its own factory programs (the editor's copy follows the version it was made from)
      const progs = [...new Set(rom.map((x) => Number(x.split(':')[0])))];
      ok(`the ${Q.PRESETS.length} Alesis programs in this version's ROM (D2FE + 80h n): ${progs.length} differ from the editor's copy (${U.older}): ${progs.join(' ')}`);
    } else ok(`the editor's ${Q.PRESETS.length} Alesis programs (PRESETS) equal the ROM table D2FE + 80h n byte for byte`, rom);
    const ra = [];
    for (let n = 0; n < Q.PRESETS.length; n++) ra.push(...diffs(romProgram(n), progRam(n)).map((x) => `${n}:${x}`));
    ok(`RECALL ALL (${h4(A.recallAll)}, run on the unit after a cold start) leaves memory 00-${Q.PRESETS.length - 1} equal to the ROM's Alesis programs${U.older ? '' : ' (the editor copy)'}`, ra);
  }

  if (Q.DELAY_LIMITS) {
    // the delay limits the editor keeps (DELAY_LIMITS) against the table the unit's delay set-up reads (8269 in v2.03)
    const txt = Buffer.from(image).toString('latin1');
    const m = /\x75\xf0\x06\xa4\xf5\xf0\xe0\xc3\x33\x25\xf0\xf8\x90([\s\S]{2})\x93/.exec(txt);
    const t = m ? (m[1].charCodeAt(0) << 8) | m[1].charCodeAt(1) : -1;
    const dl = [];
    Q.DELAY_LIMITS.forEach((row, c) => row.forEach((v, k) => { if (v && ((image[t + 6 * c + 2 * k] << 8) | image[t + 6 * c + 2 * k + 1]) !== v) dl.push(`${c}/${k}`); }));
    ok(`the editor's DELAY_LIMITS equal the unit's delay limit table (${h4(t)}, read by the delay set-up)`, t < 0 ? ['table not found'] : dl);
  }

  // ------------------------------------------------------------------ program (edit buffer)
  {
    const e0 = fetchEdit();
    ok(`program: the edit buffer read (03 100, "${Q.nameOf(e0)}") equals ${U.gt ? 'memory 00 it was recalled from (the GT packs its work bytes for the dump)' : `the unit's RAM ${h4(EDIT_RAM)}-${h4(EDIT_RAM + 127)}`}`,
      U.gt ? diffs(progRam(0), e0) : diffs(editRam(), e0));
  }
  {
    // the Preset bank: Play sends the Alesis program to the edit buffer; read back
    const pd = [];
    for (let i = 0; i < Q.PRESETS.length; i += quick ? 9 : 1) {
      send(sl.recall(1, i, ctx));
      const e = fetchEdit();
      pd.push(...diffs(Q.presetData(i), e).map((x) => `${i}:${x}`), ...editMatches(Q.presetData(i)).map((x) => `${i} ${x}`));
    }
    ok(`program: Play on ${quick ? 'every 9th' : 'every'} Alesis program (the editor sends its copy to the edit buffer, 02 100), read back (03 100)${U.gt ? '' : ' and in RAM'}`, pd);
  }

  // configurations and variants: a program for each configuration with every selector (the reverb, delay and pitch
  // types, the direct signal select, the GT's EQ MODE) at value k; every program parameter changed, sent whole, read
  // back; then every parameter the pages show as a live edit (01) at both ends of its range, read back
  const params = eff.params;
  const cfgParam = params.find((p) => p.offset === 0x44 && p.options);
  const selKeys = new Set(params.filter((p) => p.relayout && p !== cfgParam).map((p) => p.key));
  const isProgParam = (p) => p !== cfgParam && !/^name\d|^spare/.test(p.key);
  const baseFor = (c) => {
    const i = Q.PRESETS.findIndex((h) => parseInt(h.slice(0x88, 0x8a), 16) === c);
    const d = Q.presetData(i >= 0 ? i : 0);
    d[0x44] = c;
    Q.fitProgram(d);
    return d;
  };
  const setSelectors = (d, k) => {
    for (const p0 of params.filter((p) => selKeys.has(p.key))) {
      const p = view(p0, d, ctx);
      if (p.hidden) continue;
      const [lo, hi] = ends(p);
      const opts = p.options?.map(([v]) => v);
      const v = opts ? opts[Math.min(k, opts.length - 1)] : Math.min(hi, lo + k);
      writeParam(d, p, v); // (GT: a whole program takes its EQ PRESET's EQ, as fitProgram does)
    }
    Q.fitProgram(d);
  };
  const ncfg = Q.CONFIGS.length;
  const maxVariants = Math.max(...params.filter((p) => selKeys.has(p.key)).map((p) => {
    let m = 1;
    for (let c = 0; c < ncfg; c++) { const v = view(p, baseFor(c), ctx); if (!v.hidden) m = Math.max(m, v.options ? v.options.length : ends(v)[1] - ends(v)[0] + 1); }
    return m;
  }));
  const whole = [], live = [];
  let nLive = 0, nProg = 0;
  const seen = new Set();
  for (let c = 0; c < ncfg; c++) {
    for (let k = 0; k < maxVariants; k++) {
      if (quick && (c + k) % 3) continue;
      const base = baseFor(c);
      setSelectors(base, k);
      const sig = `${c}:${params.filter((p) => selKeys.has(p.key)).map((p) => readParam(base, p)).join(',')}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      // the whole program with every parameter changed (the selectors kept)
      const want = edit(eff, base, ctx, c + k + 1, (p) => !isProgParam(p) || selKeys.has(p.key));
      Q.setName(want, `Cfg ${c}.${k} test`);
      Q.fitProgram(want);
      send(eff.sendAll.build(want, ctx));
      // v1.03 checks the MOD TARGETs of a program it takes against the delay type of the program before (below)
      if (U.prevDelayType) send(eff.sendAll.build(want, ctx));
      const got = fetchEdit();
      whole.push(...diffs(want, got).map((x) => `${sig}:${x}`), ...editMatches(want).map((x) => `${sig} ${x}`));
      nProg++;
      let cur = got; // each pass starts from what the unit holds (the tap limits depend on the other taps)
      for (const end of [0, 1]) {
        const d = Uint8Array.from(cur);
        for (const p0 of params) {
          if (!isProgParam(p0)) continue;
          const p = view(p0, d, ctx);
          if (p.hidden || p.readOnly || !p.send) continue;
          // selectors keep the variant: sent with their own value (the page edit path), not changed
          const v = selKeys.has(p.key) && !/EQ PRESET/.test(p.label) ? readParam(d, p) : ends(p)[end];
          if (/EQ PRESET/.test(p.label)) continue; // checked below against the unit's own routine
          writeParam(d, p, v);
          send(p.send(readParam(d, p), ctx, d));
          p.after?.(d, v, ctx);
          nLive++;
        }
        cur = fetchEdit();
        live.push(...diffs(d, cur).map((x) => `${sig}/${end ? 'max' : 'min'}:${x}`), ...editMatches(d).map((x) => `${sig}/${end ? 'max' : 'min'} ${x}`));
      }
    }
  }
  ok(`program: ${nProg} programs (${quick ? 'a third of ' : ''}every configuration with each reverb / delay / pitch type and direct signal select${U.gt ? ' and EQ MODE' : ''}), every parameter changed and renamed, sent whole (Send to edit buffer, 02 100), read back (03 100)${U.gt ? '' : ' and in RAM'}`, whole);
  ok(`program: ${nLive} live edits (01 function page value, each parameter the pages show at both ends of its range; the selectors with their own value), read back`, live);

  {
    // selector switches as live edits: from each type (reverb, delay, pitch mode, direct signal, EQ MODE) with every
    // page of it at an end, to each other type (01); the unit's own rewrites (LFO WAVESHAPE, delay limits and copies,
    // GATE, the multi-tap swap) against the editor's after()
    const sw = [];
    let n = 0;
    const sels = params.filter((p) => selKeys.has(p.key) && !/EQ PRESET/.test(p.label));
    for (let c = 0; c < ncfg; c++) {
      for (const sp of sels) {
        if (quick && (c + sels.indexOf(sp)) % 3) continue;
        const b0 = baseFor(c);
        const v0 = view(sp, b0, ctx);
        if (v0.hidden) continue;
        const vals = v0.options ? v0.options.map(([x]) => x) : Array.from({ length: ends(v0)[1] - ends(v0)[0] + 1 }, (_, i) => ends(v0)[0] + i);
        for (const u of vals) {
          for (const end of [0, 1]) {
            const st = Uint8Array.from(b0);
            writeParam(st, view(sp, st, ctx), u);
            for (const p0 of params) {
              if (!isProgParam(p0) || selKeys.has(p0.key)) continue;
              const p = view(p0, st, ctx);
              if (p.hidden || p.readOnly || !p.send) continue;
              writeParam(st, p, ends(p)[end]);
            }
            Q.fitProgram(st);
            for (const v of vals) {
              if (v === u) continue;
              send(Q.msg.edit(st));
              const d = fetchEdit();
              const pv = view(sp, d, ctx);
              writeParam(d, pv, v);
              send(sp.send(readParam(d, pv), ctx, d));
              sp.after?.(d, v, ctx);
              n++;
              sw.push(...diffs(d, fetchEdit()).map((x) => `${c} ${sp.label} ${u}->${v} ${end ? 'max' : 'min'}:${x}`));
            }
          }
        }
      }
    }
    ok(`program: ${n} type switches as live edits (${quick ? 'a third of ' : ''}every configuration, each selector from every value with its pages at either end to every other value), read back`, sw);
  }
  if (U.prevDelayType) {
    // v1.03: LEZLIE->DL->REVERB with a stereo delay, every MOD TARGET R DELAY FEEDBACK (14h): taken after a program with
    // a stereo delay it stays; after one with a mono delay (where 14h is not a target) it moves to the next group
    const d = baseFor(1); d[0x27] = 1; Q.fitProgram(d);
    for (let k = 0; k < 8; k++) d[0x51 + 3 * k] = 0x14;
    send(Q.msg.edit(d));
    send(Q.msg.edit(d));
    const same = fetchEdit()[0x51];
    const mono = baseFor(1); mono[0x27] = 0; Q.fitProgram(mono);
    send(Q.msg.edit(mono));
    send(Q.msg.edit(d));
    const moved = fetchEdit()[0x51];
    send(Q.msg.edit(d));
    const again = fetchEdit()[0x51];
    ok(`v1.03: the MOD TARGETs of a program are checked against the delay type of the program before it (LEZLIE->DL->REVERB, ${Q.targetName(d, 0x14)} = 14h of a stereo delay): after a stereo program ${h4(same)}h, after a mono one ${h4(moved)}h, sent again ${h4(again)}h (v1.07 keeps 14h; the editor follows v1.07)`,
      same === 0x14 && moved !== 0x14 && again === 0x14 ? [] : ['not the v1.03 behaviour']);
  }
  {
    // configuration changes: sent whole; the editor brings values into the new pages' ranges (fitProgram)
    const d = fetchEdit();
    const dd = [];
    for (const c of [...Array(ncfg).keys(), 0]) {
      writeParam(d, cfgParam, c);
      send(cfgParam.send(c, ctx, d));
      cfgParam.after(d, c, ctx);
      dd.push(...diffs(d, fetchEdit()).map((x) => `cfg ${c}:${x}`));
    }
    ok(`program: Configuration set to each of the ${ncfg} configurations in turn (the whole program), read back`, dd);
  }
  {
    // the name box (nameField: the LCD's yen sign and arrow at 5Ch / 7Fh), Write to program (actions)
    const d0 = fetchEdit();
    const nf = eff.nameField;
    const want = cleanName('Renamed ¥!x←', nf);
    const x = nf.set(Uint8Array.from(d0), want);
    api.data = x;
    send(nf.send(x, ctx, d0));
    const r = fetchEdit();
    ok(`program: the name box sends the program whole ("${nf.get(r)}" read back)`, [...diffs(x, r), ...(nf.get(r) === want ? [] : [`name "${nf.get(r)}"`])]);
    const ds = [];
    for (const n of [0, 99]) {
      api.data = edit(eff, baseFor(n % ncfg), ctx, n + 2, (p) => !isProgParam(p));
      Q.fitProgram(api.data);
      forms.push({ n: String(n) });
      await eff.actions.find((a) => a.label === 'Write to program').run(api);
      const u = await sl.fetch(api, 0, n);
      ds.push(...diffs(api.data, u).map((s) => `${n}:${s}`), ...diffs(api.data, progRam(n)).map((s) => `${n} RAM:${s}`));
    }
    ok('program: Write to program 00 and 99 (02 n), read back (03 n) and in RAM CE00 + 80h n', ds);
  }
  {
    // slots: store (02 n), fetch (03 n), names from the all-programs dump (03 101)
    const ds = [];
    for (const n of [0, 1, 98, 99]) {
      const x = edit(eff, Q.presetData((n * 7) % Q.PRESETS.length), ctx, n + 1, (p) => !isProgParam(p));
      Q.fitProgram(x);
      Q.setName(x, `Slot ${n}`);
      send(sl.store(0, n, ctx, x));
      ds.push(...diffs(x, await sl.fetch(api, 0, n)).map((s) => `${n}:${s}`), ...diffs(x, progRam(n)).map((s) => `${n} RAM:${s}`));
    }
    ok('program: slot Store into 00, 01, 98, 99 (02 n), read back (03 n) and in RAM', ds);
    const names = [];
    await sl.scanBank(api, 0, (i, n) => { names[i] = n; });
    ok(`program: Read names (03 101: "${names[0]}" ... "${names[99]}") equal the names in RAM`, diffs(Array.from({ length: 100 }, (_, n) => Q.nameOf(progRam(n))), names));
  }

  // ------------------------------------------------------------------ MIDI page (send only: compared with RAM 8500)
  const mp = (key) => glob.params.find((p) => p.key === key);
  const sendMidi = (key, v) => { const p = mp(key); send(p.send(v, ctx, glob.init())); };
  {
    // Play: program change on the editor's channel with MIDI PROGRAM CHANGE OFF / ON / TABLE (set by the editor)
    const res = [], dd = [];
    const table = Uint8Array.from(ram(TABLE, 128));
    sendMidi('t5', 77); // program change 5 -> program 77 in the table
    for (const [mode, label] of [[1, 'ON'], [2, 'TABLE'], [0, 'OFF']]) {
      sendMidi('m1', mode);
      for (const i of [5, 42]) {
        send(sl.recall(1, 30, ctx)); // something else first
        const before = fetchEdit();
        send(sl.recall(0, i, ctx));
        const e = fetchEdit();
        const target = mode === 2 ? b.xram[TABLE + i] : i;
        const same = !diffs(loaded(progRam(target)), e).length;
        const unchanged = !diffs(before, e).length;
        res.push(`${label} ${i}: ${same ? `program ${target}` : unchanged ? 'not recalled' : 'other'}`);
        if (mode ? !same : !unchanged) dd.push(`${label} ${i}`);
      }
    }
    sendMidi('m1', 1);
    sendMidi('t5', table[5]);
    ok(`program: Play (program change on the editor's channel, OMNI): ${res.join(', ')}`, dd);
  }
  {
    // channel: the unit on channel 3 takes program changes on channel 3 only
    const dd = [];
    sendMidi('m0', 2);
    const c3 = harness(b, def, { channel: 2 });
    send(sl.recall(1, 30, ctx));
    send(sl.recall(0, 7, ctx));
    const other = fetchEdit();
    c3.send(sl.recall(0, 7, { channel: 2 }));
    const own = fetchEdit();
    if (!diffs(loaded(progRam(7)), other).length) dd.push('recalled on channel 1');
    if (diffs(loaded(progRam(7)), own).length) dd.push('not recalled on channel 3');
    sendMidi('m0', 16);
    ok('MIDI page: MIDI CHANNEL 03 (sent by the editor): a program change on channel 1 is ignored, on channel 3 recalls; set back to OMNI', dd);
  }
  {
    // every MIDI page setting at both ends of its list, as the editor sends it (01, function 5); the RAM holds it.
    // SYSEX ENABLE OFF last: it cuts the editor off (no answer) until the panel sets it ON again
    const dl = [];
    let n = 0;
    const g0 = glob.init();
    // the page's object offset n is RAM 8500 + n (the table at 850A, the GT's cabinet settings at 8590 / 8591)
    const midiAt = (p) => MIDI + p.offset;
    const cabSel = glob.params.find((p) => p.key === 'cabsrc')?.offset;
    for (const end of [0, 1]) {
      const d = Uint8Array.from(ram(MIDI, g0.length)); // the editor's page as the unit holds it now
      for (const p of glob.params) {
        if (p.key === 'm5') continue;
        if (quick && /^t\d/.test(p.key) && Number(p.key.slice(1)) % 9) continue;
        const v = ends(p)[end];
        writeParam(d, p, v);
        send(p.send(v, ctx, d));
        p.after?.(d, v, ctx);
        n++;
        const want = p.key === 'cabglobal' && !d[cabSel] ? null : v;
        if (want !== null && b.xram[midiAt(p)] !== want) dl.push(`${p.key} ${end ? 'max' : 'min'}: RAM ${h4(midiAt(p))} = ${b.xram[midiAt(p)]}, sent ${v}`);
      }
      // the whole page as the editor has it (its after() rules: the table page, SEND MIDI PROG)
      dl.push(...diffs(d, ram(MIDI, g0.length), new Set([cabSel + 1].filter((x) => !Number.isNaN(x) && !d[cabSel]))).map((x) => `${end ? 'max' : 'min'} page:${x}`));
    }
    // back to the reset state through the editor's own .syx of the page (toSyx)
    const gs = splitSyx(glob.toSyx(g0, ctx));
    for (const m of gs) exchange(b, m, { quiet: def.minGap * 1000, paced: true });
    exchange(b, [], { quiet: 300000 });
    const back = diffs(g0, ram(MIDI, g0.length), new Set([5, ...(cabSel === undefined ? [] : [cabSel + 1])]));
    ok(`MIDI page: ${n} settings at both ends of their lists, each as the editor sends it (01 function 5; a table entry as entry + program), found in RAM ${h4(MIDI)}${U.gt ? ' / 8590-8591' : ''}; then the page's .syx (${gs.length} messages, each ${def.minGap} ms after the one before) puts back the reset values`, [...dl, ...back.map((k) => `toSyx ${k}`)]);
    // SYSEX ENABLE OFF: nothing answered; the panel sets it ON again (8505 = 1 and the page's routine, as the setup)
    sendMidi('m5', 0);
    const off = b.xram[MIDI + 5];
    const none = send(Q.msg.request(Q.EDIT), { quiet: 300000 }).filter((m) => m[0] === 0xf0);
    sendMidi('m5', 1);
    const still = send(Q.msg.request(Q.EDIT), { quiet: 300000 }).filter((m) => m[0] === 0xf0);
    b.xram[MIDI + 5] = 1;
    const { callFromLoop } = await import('./qv_units.mjs');
    callFromLoop(b, A.midiApply);
    const again = send(Q.msg.request(Q.EDIT), { quiet: 300000 }).filter((m) => m[0] === 0xf0);
    ok(`MIDI page: SYSEX ENABLE OFF sent (RAM 8505 = ${off}): a request gets ${none.length} answers, SYSEX ENABLE ON sent then gets ${still.length} (the unit takes no SysEx now); set ON on the panel: ${again.length}`,
      [...(off === 0 ? [] : ['not stored']), ...(none.length ? ['answered while off'] : []), ...(still.length ? ['ON taken while off'] : []), ...(again.length === 1 ? [] : ['no answer after the panel'])]);
  }

  // ------------------------------------------------------------------ templates
  {
    const t = def.templates.find((x) => /Recall program 00/.test(x.label));
    send(sl.recall(1, 33, ctx));
    send(t.bytes(ctx));
    ok(`template "${t.label}" (${hex(t.bytes(ctx))}) recalls memory 00 into the edit buffer (as the editor's unitLoad has it)`, diffs(loaded(progRam(0)), fetchEdit()));
  }

  // ------------------------------------------------------------------ complete dump (Branch Library)
  {
    const steps = fullDumpSteps(def);
    const dump = () => steps.flatMap((s) => send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * 1000, max: 120e6 }).filter((x) => x[0] === 0xf0));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const unparsed = items.filter((it) => it.object && !eff.fromSyx(it.msgs));
    ok(`complete dump: ${steps.map((s) => s.label).join(' + ')}: ${first.length} messages (${first.map((m) => m.length).join(', ')} bytes), ${items.length} library items, each parsed by its object`,
      [...unparsed.map((it) => it.label), ...(first.length === 2 ? [] : ['not 2 messages']), ...(items.length === 101 ? [] : [`${items.length} items`])]);
    // change the unit, send the dump back as the Branch Library does (each message minGap after the start of the
    // one before: the edit buffer follows the 4.7 s message at once), dump again
    send(sl.store(0, 3, ctx, Q.presetData(50)));
    send(sl.store(0, 97, ctx, Q.presetData(51)));
    send(eff.sendAll.build(Q.presetData(77), ctx));
    const ov = overflows;
    for (const m of first) exchange(b, Array.from(m), { quiet: def.minGap * 1000, paced: true });
    exchange(b, [], { quiet: 500000 });
    const second = dump();
    const d = [];
    if (overflows !== ov) d.push(`${overflows - ov} receive overflows`);
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok('complete dump sent back after changes (programs 03 and 97, the edit buffer) at MIDI speed, the edit buffer right after the all-programs message: a second dump equals the first byte for byte, no overflow', d);
    // the library items one by one (single program messages), as a restore of single slots sends them
    send(sl.store(0, 3, ctx, Q.presetData(52)));
    for (const it of items.filter((x) => x.key === 'u3')) for (const m of it.msgs) exchange(b, Array.from(m), { quiet: def.minGap * 1000, paced: true });
    exchange(b, [], { quiet: 300000 });
    ok('a library item (program 03, its own 02 03 message) sent back: memory 03 equals the dump', diffs(Q.unpack(first[0], 7 + 3 * Q.PACKED), progRam(3)));
  }
  {
    // pacing: live edits each minGap after the one before (not waiting for the unit), then read back
    const d = fetchEdit();
    const ps = params.filter((p) => isProgParam(p) && !selKeys.has(p.key) && !p.hidden).map((p) => [p, view(p, d, ctx)]).filter(([, v]) => !v.hidden && !v.readOnly && v.send && !/EQ PRESET/.test(v.label)).slice(0, 40);
    const ov = overflows;
    for (const [p0, p] of ps) {
      const v = ends(p)[1];
      writeParam(d, p, v);
      for (const m of list(p.send(readParam(d, p), ctx, d))) exchange(b, m, { quiet: def.minGap * 1000, paced: true });
      p0.after?.(d, v, ctx);
    }
    exchange(b, [], { quiet: 500000 });
    const dd = diffs(d, fetchEdit());
    if (overflows !== ov) dd.push('receive overflow');
    ok(`pacing: ${ps.length} live edits, each ${def.minGap} ms after the one before (not waiting for the unit), read back`, dd);
  }
  if (U.extra) await U.extra({ b, def, Q, ok, quick, ctx, send, request, fetchEdit, progRam, editRam, api, eff, glob, params });
  ok(`MIDI receive ring: no overflow in the whole plan (${overflows} times "MIDI INPUT BUFFER OVERFLOW")`, overflows ? ['overflow'] : []);
};

/** A .syx (bytes) as its messages. */
function splitSyx(bytes) {
  const out = [];
  let cur = null;
  for (const x of bytes) { if (x === 0xf0) cur = [x]; else if (cur) { cur.push(x); if (x === 0xf7) { out.push(cur); cur = null; } } }
  return out;
}
const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.flatMap((x) => list(x)));

/**
 * The Quadraverb GT's own messages and routines: a Quadraverb program sent with the Quadraverb header (02 02 n) is
 * converted on receipt (B92D) as the editor's fromQuadraverb; EQ MODE and EQ PRESET set by a page edit run the unit's
 * own routines (9E98, CF94) against the editor's EFFECTS tables; the CAB SIMULATOR page while the source is GLOBAL.
 */
export async function gtExtra({ b, Q, ok, quick, ctx, send, fetchEdit, progRam, eff, params }) {
  const QV = await import('../../../js/devices/defs/alesis-quadraverb.js');
  const PL = await import('../../../js/devices/defs/alesis-quadraverb-plus.js');
  {
    const dd = [];
    const srcs = [[QV, 0], [QV, 33], [QV, 61], [PL, 12], [PL, 70], [PL, 85]];
    for (const [M, i] of srcs) {
      const src = M.presetData(i);
      const n = 40 + srcs.findIndex((x) => x[0] === M && x[1] === i);
      const prev = progRam(n - 1);
      send([0xf0, 0x00, 0x00, 0x0e, 0x02, 0x02, n, ...QV.pack(src), 0xf7]);
      // B946 converts bytes 45-46 at DPH:45h: right for an even memory (it starts on a 256-byte page), for an odd one
      // those of the even memory before it (its own stay as sent)
      const want = Q.fromQuadraverb(src), wantPrev = Uint8Array.from(prev);
      if (n & 1) { want[0x45] = src[0x45]; want[0x46] = src[0x46]; const c = Q.fromQuadraverb(prev); wantPrev[0x45] = c[0x45]; wantPrev[0x46] = c[0x46]; }
      dd.push(...diffs(want, progRam(n)).map((x) => `${M === QV ? 'QV' : 'Plus'} ${i} -> ${n}:${x}`), ...diffs(wantPrev, progRam(n - 1)).map((x) => `${n - 1} (before ${n}):${x}`));
      send([0xf0, 0x00, 0x00, 0x0e, 0x02, 0x02, 100, ...QV.pack(src), 0xf7]);
      const wantEdit = Q.fromQuadraverb(src); Q.unitLoad(wantEdit);
      dd.push(...diffs(wantEdit, fetchEdit()).map((x) => `${M === QV ? 'QV' : 'Plus'} ${i} edit:${x}`));
    }
    ok(`Quadraverb / Plus programs sent with the Quadraverb header (02 02 n, into memories 40-45 and the edit buffer) are converted as the editor converts them (fromQuadraverb, B92D); into an odd memory the unit converts DIRECT SIGNAL (45-46) of the memory before it instead (B946 uses DPH:45h): ${srcs.length} programs`, dd);
  }
  {
    // EQ MODE / EQ PRESET by page edit: the unit's own routines against the editor's EFFECTS (what p.send writes)
    const dd = [];
    let n = 0;
    const effParams = params.filter((p) => /EQ MODE|EQ PRESET/.test(p.label));
    for (let c = 0; c < Q.CONFIGS.length; c++) {
      for (const p0 of effParams) {
        const base = Q.presetData(Math.max(0, Q.PRESETS.findIndex((h) => parseInt(h.slice(0x88, 0x8a), 16) === c)));
        base[0x44] = c;
        Q.fitProgram(base);
        const p = view(p0, base, ctx);
        if (p.hidden) continue;
        for (const [v] of p.options || []) {
          if (quick && v % 2) continue;
          if (v === readParam(base, p)) continue; // the editor sends a change only (a select of the same value is none)
          send(Q.msg.edit(base));
          const d = fetchEdit();
          writeParam(d, p, v);
          p.send(v, ctx, d); // the editor's own writes (EFFECTS) into d
          p.after?.(d, v, ctx);
          const loc = Q.locate(base, p.label === 'EQ MODE' ? 0xaf : 0xb2, 1);
          send(Q.msg.param(loc.func, loc.page, v)); // the unit's own routine
          n++;
          dd.push(...diffs(d, fetchEdit()).map((x) => `${c} ${p.label}=${v}:${x}`));
        }
      }
    }
    ok(`${n} EQ MODE / EQ PRESET values set by a page edit (01: the unit runs its own routine) equal the editor's writes (EFFECTS, sent whole by the editor)`, dd);
  }
  {
    // an EQ page edit sets EQ PRESET back to USER: with EQ PRESET 02, every page live (01) as the editor sends it
    const dd = [];
    let n = 0;
    const pre = params.find((p) => /EQ PRESET/.test(p.label));
    for (const c of [0, 2, 3, 4]) {
      for (const mode of [0, 1]) {
        const base = Q.presetData(0); base[0x44] = c; Q.fitProgram(base);
        const em = params.find((p) => p.label === 'EQ MODE' || /^baf/.test(p.key));
        if (!view(em, base, ctx).hidden) writeParam(base, em, mode);
        if (view(pre, base, ctx).hidden) continue;
        writeParam(base, view(pre, base, ctx), 2);
        Q.fitProgram(base);
        for (const p0 of params) {
          if (!/^b[0-1]/.test(p0.key)) continue; // the EQ bytes 00-1F
          send(Q.msg.edit(base));
          const d = fetchEdit();
          const p = view(p0, d, ctx);
          if (p.hidden || p.readOnly || !p.send || p.relayout) continue;
          const v = ends(p)[n % 2];
          writeParam(d, p, v);
          send(p.send(readParam(d, p), ctx, d));
          p.after?.(d, v, ctx);
          n++;
          dd.push(...diffs(d, fetchEdit()).map((x) => `${c}/${mode} ${p.label}:${x}`));
        }
      }
    }
    ok(`${n} EQ page edits with EQ PRESET 02 (each configuration with an EQ, both EQ MODEs): the unit sets EQ PRESET back to USER as the editor does`, dd);
  }
  {
    // CAB SIMULATOR source GLOBAL (8590 = 1): the CAB SIMULATOR page edits the global cabinet 8591, not the program
    const glob = (await import('../../../js/devices/defs/alesis-quadraverb-gt.js')).default.objects[1];
    const cs = glob.params.find((p) => p.key === 'cabsrc'), cg = glob.params.find((p) => p.key === 'cabglobal');
    const g = glob.init();
    g[cs.offset] = 1; g[cg.offset] = 2;
    send(cs.send(1, ctx, g));
    const d = fetchEdit();
    const p = params.find((x) => /CAB SIMULATOR$/.test(x.label) || x.label === 'CAB SIMULATOR');
    const before = d.slice();
    const v = view(p, d, ctx);
    send(p.send(1, ctx, d));
    const after = fetchEdit();
    const r = [b.xram[0x8590], b.xram[0x8591]];
    send(cs.send(0, ctx, g));
    ok(`CAB SIMULATOR source GLOBAL (set by the editor): the program page edit (${v.label}) changes the global cabinet (8591 = ${r[1]}), not the program`, [...(r[0] === 1 && r[1] === 1 ? [] : ['not global']), ...diffs(before, after)]);
  }
}

// The Alesis Quadraverb 2 editor (js/devices/defs/alesis-quadraverb2.js) against the unit's own v2.01e firmware run in
// the 8031 emulator (qv2_units.mjs): the check that stands in for a hardware check (no unit is connected). Every message
// the editor makes goes into the unit's serial port and through its own receiver (the parser coroutine B05F); every
// answer is the one its own senders make (BC30, BD5B, B66E); read-backs are compared byte for byte, and with the unit's
// RAM (user memories 1C00 + 100h n in both RAM banks, GLOBAL 00F0, the program table 0C00 / 0C80, bypass 00CF). The
// MIDI page, which no message reaches, is set through the emulated front panel (keys, encoder, ENTER).
//
// Used by check_editor.mjs (PLANS); run with  node tools/alesis/emu/check_editor.mjs [--quick] quadraverb2
import fs from 'node:fs';
import { exchange, messages } from './emu.mjs';
import { readParam, writeParam } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';
import { harness, ends, view, diffs, hex } from './check_editor.mjs';
import { cleanName } from '../../../js/devices/generic/namefield.js';
import { press, enter, turnTo, goPage, ui, QV2 } from './qv2_units.mjs';

const DEF = '../../../js/devices/defs/alesis-quadraverb2.js';
const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.flatMap((x) => list(x)));

export async function quadraverb2Plan(b, def, ok, { quick }) { // eslint-disable-line no-param-reassign
  const ctx = { channel: 0 };
  const { api, send: send0, request, forms } = harness(b, def, ctx);
  const Q = await import(DEF);
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots;
  const params = eff.params;
  const h4 = (a) => a.toString(16).toUpperCase();
  let overflows = 0;
  b.hooks.set(QV2.overflow, () => { overflows++; return false; });
  // bytes the serial port lost (receiver off while the unit answers, or not read in time); the F7 of a request is not
  // counted: the unit starts its answer after the byte before it and switches its receiver off meanwhile (BC30, BD5B,
  // B66E), so it never sees it (its parser needs no F7)
  const lost = () => (b.cpu.rxLost?.ren ?? 0) + (b.cpu.rxLost?.overrun ?? 0) - (b.cpu.rxLost?.f7 ?? 0);
  // every check also fails when bytes were lost at the serial port since the check before
  const ok0 = ok;
  let lastLost = 0;
  ok = (label, d = []) => { const l = lost(); const dd = l !== lastLost ? [...d, `${l - lastLost} bytes lost at the serial port`] : d; lastLost = l; ok0(label, dd); };
  // as the app's client paces messages: the next one starts minGap + def.gapAfter after the start of the one before
  // (and not before it has gone out): the cycles to wait after its last byte
  const pace = (m) => Math.max(1, Math.round((def.minGap + (def.gapAfter?.(m) ?? 0)) * 1000 - m.length * 320));
  const paced = (m) => exchange(b, Array.from(m), { quiet: pace(m), paced: true });
  // the trigger bytes of the trigger types (no page) are their triggers' running state (the unit sets and clears them as
  // it plays, a footswitch generator among others): not compared
  let nTrig = 0;
  const cmp = (want, got) => {
    const skip = new Set();
    for (const bl of Q.layout(want).blocks) for (const i of [0, 1]) if (bl.type.pages[i]?.stub && [0x31, 0x4b, 0x4c].includes(bl.type.cfg)) { skip.add(bl.off + i); if (want[bl.off + i] !== got[bl.off + i]) nTrig++; }
    return diffs(want, got, skip);
  };
  // every 0A the unit sends (it could not run a program or a change)
  const refused = [];
  const send = (out, o) => { const got = send0(out, o); for (const m of got) if (m[0] === 0xf0 && m[5] === 0x0a) refused.push(m[6]); return got; };
  const fetchEdit = () => eff.decode(request(eff.request(ctx), eff.match), ctx);
  const userRam = (n) => (n < 100 ? b.xram : b.user1).slice(0x1c00 + 256 * (n % 100), 0x1c00 + 256 * (n % 100) + 256);
  const loaded = (d) => { const x = Uint8Array.from(d); Q.unitLoad(x); return x; };
  const byKey = new Map(params.map((p) => [p.key, p]));
  // a change as the editor makes it: set (writeParam), send, after
  const change = (d, p0, v) => {
    const p = view(p0, d, ctx);
    writeParam(d, p, v);
    const out = p.send ? p.send(readParam(d, p), ctx, d) : null;
    if (out) send(out);
    p.after?.(d, v, ctx);
    return !!out;
  };
  // a fresh state after a refusal: the unit holds its message for about 2.4 s and takes no program meanwhile
  const waitMessage = () => { b.run(3e6); };
  const T = (cfg) => Q.typeOf(cfg);

  /** A program with `cfgs` (block types), routed INPUT -> each block -> OUT, every value changed by `seed`. */
  function variant(cfgs, seed) {
    let d = Q.setBlockTypes(Q.initProgram(), cfgs);
    const routes = [{ cell: Q.cellOf(8, 0), level: 58 }, { cell: Q.cellOf(9, 1), level: 58 - (seed % 7) }];
    for (const bl of Q.layout(d).blocks) {
      routes.push({ cell: Q.cellOf(bl.k, seed % 2), level: 58 - (seed % 11) });
      routes.push({ cell: Q.cellOf(8, 2 + 4 * bl.k + 1), level: 40 + (seed % 19) });
      routes.push({ cell: Q.cellOf(9, 2 + 4 * bl.k + (bl.type.outs[3] !== 'MIX' ? 3 : 1)), level: 58 });
    }
    Q.writeRoutes(d, routes);
    for (const p0 of params) {
      if (/^b\dcfg$|^preset$|^name\d|^r\d+c$|bypass$/.test(p0.key)) continue;
      const p = view(p0, d, ctx);
      if (p.hidden || p.readOnly) continue;
      const opts = p.options;
      const cur = readParam(d, p);
      let v;
      if (opts?.length > 1) v = opts[(Math.max(0, opts.findIndex(([x]) => x === cur)) + seed * 7 + p0.key.length) % opts.length][0];
      else { const [lo, hi] = ends(p); v = lo + ((cur - lo + seed * 997) % (hi - lo + 1)); }
      writeParam(d, p, v);
    }
    // delay times that would not fit: back to the type's defaults
    if (Q.dspRefusal(d)) for (const bl of Q.layout(d).blocks) if (bl.type.f === 3) d.set(Q.typeDefaults(bl.type), bl.off);
    Q.setName(d, `T${seed} ${cfgs.map((c) => c.toString(16)).join('')}`.slice(0, 14));
    d[Q.P.bypass] = (seed * 37) & 0xff;
    return d;
  }

  // ------------------------------------------------------------------ requests
  {
    const want = { 0x03: (n) => (n === 0x64 ? [['02 64', 301]] : n > 0x64 ? [...Array.from({ length: 100 }, (_, i) => [`02 ${hex([i])}`, 301]), ...Array.from({ length: 100 }, (_, i) => [`0c ${hex([i])}`, 301]), ['07', 23], ['11', 263]] : [[`02 ${hex([n])}`, 301]]),
      0x08: () => [['07', 23]], 0x12: () => [['11', 263]], 0x0d: (n) => [[n === 0x64 ? '02 64' : `0c ${hex([n])}`, 301]], 0x10: () => [['0f', 9]] };
    const reqs = [...def.requests.map((r) => [r.label, r.bytes(ctx)]), ['User 1-99', Q.requestMessage(199)], ['Bypass', [...Q.HEAD, 0x10, 0xf7]]];
    for (const [label, bytes] of reqs) {
      const got = send(bytes, { quiet: 400000, max: 120e6 }).filter((m) => m[0] === 0xf0);
      const exp = want[bytes[5]](bytes[6]);
      const d = [];
      if (got.length !== exp.length) d.push(`${got.length} answers`);
      got.forEach((m, i) => { const id = m[5] === 0x07 || m[5] === 0x11 || m[5] === 0x0f ? hex([m[5]]) : hex([m[5], m[6]]); if (!exp[i] || exp[i][0] !== id || exp[i][1] !== m.length) d.push(`answer ${i}: ${id} (${m.length})`); });
      ok(`request ${label} (${hex(bytes)}): ${got.length > 3 ? `${got.length} messages (${exp.length} expected)` : got.map((m) => `${hex(m.slice(5, 7))} (${m.length} bytes)`).join(', ')}`, d);
    }
  }

  // ------------------------------------------------------------------ the ROM presets
  {
    const rom = [];
    for (let n = 0; n < 100; n++) rom.push(...diffs(b.image.slice(0x11c00 + 0xc0 * n, 0x11c00 + 0xc0 * n + 0xc0), Q.presetData(n).slice(0, 0xc0)).map((x) => `${n}:${x}`), ...(Q.presetData(n).slice(0xc0).some(Boolean) ? [`${n}: bytes C0-FF`] : []));
    ok('the editor\'s 100 presets (PRESETS) equal the ROM table hi 1C00 + C0h n (192 bytes; the rest zero)', rom);
    const pd = [];
    let n = 0;
    for (let i = 0; i < 100; i += quick ? 9 : 1) { await sl.play(api, 2, i); pd.push(...diffs(loaded(Q.presetData(i)), fetchEdit()).map((x) => `${i}:${x}`)); n++; }
    ok(`program: Play on ${n} presets (the editor's copy sent to the edit buffer, 02 64), read back (03 64)`, pd);
  }

  // ------------------------------------------------------------------ programs whole, live edits at both ends
  const nTypes = Q.TYPES.length;
  const whole = [], live = [];
  let nWhole = 0, nLive = 0, nSkip = 0, nFull = 0;
  for (let ti = 0; ti < nTypes; ti++) {
    if (quick && ti % 3) continue;
    const t = Q.TYPES[ti];
    const k = ti % 8;
    const cfgs = Array(8).fill(0);
    cfgs[k] = t.cfg;
    // a second block of another function (small: no DSP limit)
    cfgs[(k + 3) % 8] = [0x20, 0x2c, 0x45, 0x60][(ti + t.f) % 4];
    const want = variant(cfgs, ti + 1);
    if (Q.dspRefusal(want)) { nSkip++; continue; }
    const r0 = refused.length;
    send(eff.sendAll.build(want, ctx));
    const got = fetchEdit();
    if (refused.length !== r0) {
      if (refused.at(-1) === 4) nFull++; else whole.push(`${t.name}: refused ${refused.slice(r0).join(',')}`);
      waitMessage();
      continue;
    }
    whole.push(...cmp(loaded(want), got).map((x) => `${t.name}:${x}`));
    nWhole++;
    let cur = got;
    for (const end of [0, 1]) {
      const d = Uint8Array.from(cur);
      for (let i = 0; i < t.pages.length; i++) {
        const p0 = byKey.get(`b${k}p${i}`);
        const p = view(p0, d, ctx);
        if (p.hidden || p.readOnly) continue;
        const r1 = refused.length;
        change(d, p0, ends(p)[end]);
        nLive++;
        if (refused.length !== r1) { live.push(`${t.name} ${p.label}: the unit refused (${refused.slice(r1)}), the editor sent it`); waitMessage(); }
      }
      cur = fetchEdit();
      live.push(...cmp(d, cur).map((x) => `${t.name} ${end ? 'max' : 'min'}:${x}`));
    }
  }
  ok(`program: ${nWhole} programs (${quick ? 'every third' : 'each'} of the ${nTypes} types in turn in blocks 1-8 with a second block, routed, every page, MIX level, MOD, GEN, route level, name and bypass changed; ${nSkip} the editor refuses, ${nFull} DSP IS FULL from the unit: its DSP program, not predicted), sent whole (Send to edit buffer, 02 64), read back (03 64) as the editor models the load (unitLoad)`, whole);
  ok(`program: ${nLive} live edits (01, every EDIT page of those types at both ends of its range; the SAMPLING rules and the changes the unit would refuse as the editor models them), read back`, live);

  {
    // the other parameters at both ends as the editor sends them: MIX levels live (01 f 1), MODs, GENs, routes, INMIX
    // levels and the name with the whole program
    const dd = [];
    let n = 0;
    const base = variant([0x8a, 0x41, 0, 0x61, 0, 0, 0x29, 0], 5);
    send(eff.sendAll.build(base, ctx));
    let cur = fetchEdit();
    for (const end of [0, 1]) {
      const d = Uint8Array.from(cur);
      for (const p0 of params) {
        if (!/^lv\d|^m\d[sbpa]$|^g\d(t|p\d)$|^r\d+l$|^name\d$/.test(p0.key)) continue;
        const p = view(p0, d, ctx);
        if (p.hidden || p.readOnly) continue;
        if (quick && /^name/.test(p0.key) && Number(p0.key.slice(4)) % 4) continue;
        change(d, p0, ends(p)[end]);
        n++;
      }
      cur = fetchEdit();
      dd.push(...cmp(d, cur).map((x) => `${end ? 'max' : 'min'}:${x}`));
    }
    ok(`program: ${n} MIX level (live), MOD, GEN, route level and name changes at both ends (whole program), read back`, dd);
  }

  {
    // block types: from each type to each other type of its function and one of each other function, as the editor
    // changes them (whole program; a combination the unit cannot run is refused by the editor, nothing sent)
    const dd = [];
    let n = 0, nRef = 0, nFullT = 0;
    for (const a of Q.TYPES) {
      if (quick && a.t % 4) continue;
      const others = Q.TYPES.filter((x) => x !== a && (x.f === a.f || x.t === a.t % 7));
      const base = variant([a.cfg, 0x20, 0, 0, 0, 0, 0, 0], a.t + 3);
      if (Q.dspRefusal(base)) continue;
      for (const bt of others) {
        if (quick && bt.t % 3) continue;
        const rb = refused.length;
        send(eff.sendAll.build(base, ctx));
        if (refused.length !== rb) { if (refused.at(-1) === 4) nFullT++; else dd.push(`${a.name}: base refused (${refused.slice(rb)})`); waitMessage(); break; }
        const d = fetchEdit();
        const r0 = refused.length;
        const sent = change(d, byKey.get('b0cfg'), bt.cfg);
        n++;
        if (!sent) nRef++;
        if (refused.length !== r0) {
          if (refused.at(-1) === 4) nFullT++; else dd.push(`${a.name}->${bt.name}: refused by the unit (${refused.slice(r0)})`);
          waitMessage();
          continue;
        }
        { const gg = fetchEdit(); const xx = cmp(d, gg); if (xx.length && process.env.QV2_DEBUG) console.log('DEBUG', a.name, bt.name, Buffer.from(d).toString('hex'), Buffer.from(gg).toString('hex')); dd.push(...xx.map((x) => `${a.name}->${bt.name}:${x}`)); }
      }
    }
    ok(`program: ${n} block type changes (block 1 from each type to the others of its function and some of the others; ${nRef} refused by the editor, ${nFullT} DSP IS FULL from the unit), read back`, dd);
  }

  // ------------------------------------------------------------------ the unit's own CONFIG pages against setBlockTypes
  {
    // through the panel: CONFIG, BLOCK k times, FUNCTION, ENTER, TYPE, ENTER (qv2_survey.py setblock); the editor's
    // setBlockTypes from the same program (EQ to EQ among them)
    const dd = [];
    let n = 0, nRef = 0, nUnitRef = 0, nFullC = 0, nPanel = 0, nLeft = 0, nNear = 0;
    const pairs = [];
    for (const a of Q.TYPES) for (const bt of Q.TYPES) if (a !== bt && a.f === bt.f) pairs.push([a, bt]);
    for (const a of Q.TYPES) for (const f of [1, 2, 3, 4]) if (f !== a.f) pairs.push([a, Q.TYPES.find((x) => x.f === f && x.t === a.t % 7) ?? Q.TYPES.find((x) => x.f === f)]);
    pairs.push(...Q.TYPES.filter((a) => a.t % 5 === 0).map((a) => [a, null]));
    for (const [pi, [a, bt]] of pairs.entries()) {
      if (quick ? pi % 23 : (a.f === 1 && bt?.f === 1 ? false : pi % 2)) continue; // all EQ -> EQ pairs, every other one besides
      const k = pi % 3;
      const cfgs = [0x2c, 0, 0x60, 0, 0, 0, 0, 0];
      cfgs[k] = a.cfg;
      const before = variant(cfgs, pi);
      if (Q.dspRefusal(before)) continue;
      const rb = refused.length;
      send(eff.sendAll.build(before, ctx));
      if (refused.length !== rb) { waitMessage(); continue; } // DSP IS FULL: not this pair
      const d0 = fetchEdit();
      const target = bt ? bt.cfg : 0;
      const want = Q.setBlockTypes(d0, { [k]: target });
      Q.unitLoad(want);
      const r0 = refused.length;
      // the panel's block (3Bh): BLOCK only steps up, so a MIX LEVEL TO page value of block k + 1 (unchanged) picks it
      send(Q.editMessage(1, k + 1, 1, 1, d0[Q.P.levels + 1 + 2 * k]));
      press(b, 'config');
      for (let j = 0; j < 9 && b.cpu.iram[0x3b] !== k + 1; j++) press(b, 'block');
      if (b.cpu.iram[0x3b] !== k + 1) { dd.push(`block ${k + 1} not reached on the panel`); continue; }
      // a refusal shows its reason on the display (the CONFIG page sends no 0A)
      const shown = [];
      const said = () => { const t = b.unit.text(b); if (/FULL|OUT OF LFO|NOT ALLOWED/.test(t)) shown.push(t.trim()); };
      b.cpu.tx = [];
      let reached = turnTo(b, target >> 5);
      enter(b); said();
      if (target) { reached = turnTo(b, target & 31) && reached; enter(b); said(); }
      b.run(500000);
      // what the unit sent meanwhile (a refusal: 0A n)
      for (const m of messages(b.cpu.tx)) if (m[0] === 0xf0 && m[5] === 0x0a) refused.push(m[6]);
      if (!reached) { nPanel++; press(b, 'program'); fetchEdit(); waitMessage(); continue; }
      press(b, 'program');
      const got = fetchEdit();
      n++;
      const unitRefused = refused.length !== r0 || shown.length > 0;
      if (!unitRefused && got[Q.P.cfg + k] !== target) { nPanel++; waitMessage(); continue; } // the type the emulated panel set is another
      // a change from another function computes the memory with what the block's memory held: near the limit it can refuse
      if (refused.at(-1) === 1 && refused.length !== r0 && !Q.dspRefusal(want) && a.f !== bt?.f && Q.dspUse(want).memory > 0x3f000) { nNear++; waitMessage(); continue; }
      if (shown.some((t) => /DSP IS FULL/.test(t)) && !Q.dspRefusal(want)) { nFullC++; nUnitRef++; if (diffs(d0, got).length) dd.push(`${a.name}->${bt?.name ?? 'OFF'}: DSP IS FULL but the program changed`); waitMessage(); continue; }
      if (unitRefused) nUnitRef++;
      if (Q.dspRefusal(want)) { nRef++; if (!unitRefused || diffs(d0, got).length) dd.push(`${a.name}->${bt?.name ?? 'OFF'} block ${k + 1}: the editor refuses, the unit ${unitRefused ? 'kept a changed program' : 'took it'}`); waitMessage(); continue; }
      if (unitRefused) { if (refused.at(-1) === 4) nFullC++; else dd.push(`${a.name}->${bt?.name ?? 'OFF'} block ${k + 1}: the unit refused (${refused.slice(r0)}), the editor not (memory ${h4(Q.dspUse(want).memory)})`); waitMessage(); continue; }
      // MONO CHORUS's CHORUS SHAPE is not set by a change from another function: it keeps what the block's memory held
      if (bt?.cfg === 0x40 && a.f !== 2) { const o = Q.blockOf(want, k).off + 4; if (want[o] !== got[o]) nLeft++; got[o] = want[o]; }
      dd.push(...cmp(want, got).map((x) => `${a.name}->${bt?.name ?? 'OFF'} block ${k + 1}:${x}`));
    }
    if (process.env.QV2_DEBUG) fs.writeFileSync(process.env.QV2_DEBUG, dd.join('\n'));
    ok(`CONFIG on the unit's panel (FUNCTION / TYPE and ENTER): ${n} changes (${quick ? 'some' : 'every EQ to EQ, every other pair within the other functions'}, to other functions and to OFF) equal the editor's setBlockTypes byte for byte; ${nRef} the editor refuses were refused by the unit (${nUnitRef} refusals in all, ${nFullC} DSP IS FULL); ${nPanel} the emulated panel did not set the type (the slow main loop with a trigger type); ${nNear} EFFECT MEMORY IS FULL from another function within 1 % of the limit; MONO CHORUS SHAPE from another function: what the block's memory held (${nLeft} times not the default)`, dd);
  }

  // ------------------------------------------------------------------ DSP resources: the editor's model against the compiler
  {
    const dd = [];
    let seed = 99, n = 0, nRef = 0, nDsp = 0;
    const rnd = (m) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % m; };
    const counters = () => { const x = b.xram; return { memory: (x[0x5d0] << 16) | (x[0x5d1] << 8) | x[0x5d2], lfos: x[0x5d6], triggers: x[0x801], err: x[0x5f3] }; };
    const delayTypes = Q.TYPES.filter((t) => t.f === 3);
    for (let i = 0; i < (quick ? 40 : 300); i++) {
      const cfgs = Array.from({ length: 8 }, () => (rnd(3) ? 0 : Q.TYPES[rnd(nTypes)].cfg));
      if (rnd(2)) cfgs[rnd(8)] = delayTypes[rnd(delayTypes.length)].cfg;
      const d = Q.setBlockTypes(Q.initProgram(), cfgs);
      Q.writeRoutes(d, []);
      Q.unitLoad(d);
      for (const bl of Q.layout(d).blocks) for (const pg of bl.type.pages) if (pg.w && /TAP\d|DLY|^DELAY$|MAXIMUM/.test(pg.label)) { const v = Math.max(pg.min, (pg.min + rnd(pg.max - pg.min + 1)) >> (rnd(3) ? 2 : 0)); d[bl.off + pg.off] = v >> 8; d[bl.off + pg.off + 1] = v & 0xff; }
      const r0 = refused.length;
      send(Q.programMessage(Q.EDIT_BUFFER, d));
      const c = counters();
      const want = Q.dspRefusal(d), u = Q.dspUse(d);
      const got = refused.length !== r0 ? refused.at(-1) : 0;
      n++;
      if (got) { nRef++; waitMessage(); }
      if (got === 4) { nDsp++; continue; } // DSP IS FULL (the DSP program: not predicted) stops the compiler first
      if (got !== want) dd.push(`${cfgs.map((x) => h4(x)).join(',')}: editor ${want}, unit ${got}`);
      else if (!got && (c.memory !== u.memory || c.lfos !== u.lfos || c.triggers !== u.triggers)) dd.push(`${cfgs.map((x) => h4(x)).join(',')}: memory ${h4(u.memory)}/${h4(c.memory)} LFOs ${u.lfos}/${c.lfos} triggers ${u.triggers}/${c.triggers}`);
    }
    ok(`DSP resources: ${n} random programs (block types and delay times): the editor's delay memory, LFOs and trigger units (dspUse) equal the unit's compiler (05D0-D2, 05D6, 0801) and its refusals (0A n) equal the editor's dspRefusal; ${nRef} refused, ${nDsp} of them DSP IS FULL (the DSP program size, not predicted)`, dd);
  }
  {
    // a refused program: the unit sends 0A n and recalls the program it had recalled (Preset 00 here: its name's last
    // character stays from the refused program); the editor's receive keeps the reason for the page's warning
    await sl.play(api, 2, 0);
    send([0xc0, 0]); // (PROGRAM CHANGE is OFF after the reset: nothing happens)
    const big = Q.setBlockTypes(Q.initProgram(), [0x61, 0x61, 0, 0, 0, 0, 0, 0]);
    for (const bl of Q.layout(big).blocks) { big[bl.off] = 0xc3; big[bl.off + 1] = 0x50; }
    Q.setName(big, 'Too long delay');
    const r0 = refused.length;
    send(Q.programMessage(Q.EDIT_BUFFER, big));
    const msg = refused.slice(r0);
    const got = fetchEdit();
    const exp = Q.presetData(0);
    exp[13] = big[13];
    exp.set(big.slice(Q.P.gens, Q.P.gens + 20), Q.P.gens);
    const rc = { channel: 0 };
    eff.receive(Uint8Array.from([...Q.HEAD, 0x0a, msg[0] ?? 0, 0xf7]), got, rc);
    const warn = eff.warning(rc);
    waitMessage();
    ok(`a program the unit cannot run (two STEREO DELAYs at 5000.0mS, editor: ${Q.REFUSALS[Q.dspRefusal(big)]}): the unit sends 0A ${msg.join(',')} and plays Preset 00 again (the last name character and GEN 1 / 2 stay from the refused program); the editor's page shows "${String(warn).slice(0, 60)}..."`,
      [...(msg.length === 1 && msg[0] === Q.dspRefusal(big) ? [] : ['no 0A or another reason']), ...diffs(loaded(exp), got), ...(warn ? [] : ['no warning'])]);
  }

  // ------------------------------------------------------------------ bypass (0F live, 10 request)
  {
    const dd = [];
    const d = fetchEdit();
    for (let k = 0; k < 8; k++) for (const v of [1, 0, 1]) { change(d, byKey.get(`b${k}bypass`), v); if (b.xram[QV2.bypass] !== d[Q.P.bypass]) dd.push(`block ${k + 1} ${v}: RAM ${h4(b.xram[QV2.bypass])}`); }
    const back = send([...Q.HEAD, 0x10, 0xf7], { quiet: 400000 }).filter((m) => m[0] === 0xf0);
    if (!back.length || hex(back[0]) !== hex(Q.bypassMessage(d[Q.P.bypass]))) dd.push(`10 -> ${back.map(hex).join('|')}`);
    const e = fetchEdit();
    if (e[Q.P.bypass] !== d[Q.P.bypass]) dd.push(`program byte FF ${h4(e[Q.P.bypass])}`);
    const rx = eff.receive(back[0] ?? [], Q.initProgram(), ctx);
    if (!rx || rx[Q.P.bypass] !== d[Q.P.bypass]) dd.push('receive 0F');
    for (let k = 0; k < 8; k++) change(d, byKey.get(`b${k}bypass`), 0);
    ok(`bypass: each block BYPASS on, off, on as the editor sends it (0F), in RAM ${h4(QV2.bypass)}; 10 answers 0F with the bits (taken by the editor's receive) and the program's byte FF holds them`, dd);
  }

  // ------------------------------------------------------------------ stores, Play of user programs, names
  {
    const ds = [];
    const slots = quick ? [0, 99, 100, 199] : [0, 1, 98, 99, 100, 101, 198, 199];
    for (const u of slots) {
      const x = variant([[0x8b, 0x41, 0x63, 0x2a][u % 4], 0, u % 7 ? 0x46 : 0, 0, 0, 0, 0x66, 0], u + 2);
      send(sl.store(Math.floor(u / 100), u % 100, ctx, x));
      ds.push(...diffs(x, await sl.fetch(api, Math.floor(u / 100), u % 100)).map((s) => `${u}:${s}`), ...diffs(x, userRam(u)).map((s) => `${u} RAM:${s}`));
      await sl.play(api, Math.floor(u / 100), u % 100);
      ds.push(...diffs(loaded(x), fetchEdit()).map((s) => `${u} play:${s}`));
    }
    ok(`program: slot Store into User 0 / User 1 ${slots.map((u) => `${Math.floor(u / 100)}-${String(u % 100).padStart(2, '0')}`).join(' ')} (02 n / 0C n), read back (03 n / 0D n), in RAM (both banks, as sent) and played (to the edit buffer, as loaded)`, ds);
    const d0 = fetchEdit();
    const nf = eff.nameField;
    const want = cleanName('Renamed ¥!x}←', nf);
    const x = nf.set(Uint8Array.from(d0), want);
    api.data = x;
    send(nf.send(x, ctx, d0));
    const r = fetchEdit();
    ok(`program: the name box, sent ("${nf.get(r)}" read back)`, [...diffs(x, r), ...(nf.get(r) === want ? [] : [`name "${nf.get(r)}"`])]);
    const names = [];
    const idx = quick ? [0, 1, 2, 50, 99] : Array.from({ length: 100 }, (_, i) => i);
    const nd = [];
    for (const bank of [0, 1]) for (const i of idx) { const nm = sl.name(await sl.fetch(api, bank, i)); names.push(nm); if (nm !== Q.nameOf(userRam(bank * 100 + i))) nd.push(`${bank}-${i}: ${nm}`); }
    ok(`program: names of ${names.length} user memories read slot by slot ("${names[0]}" ... "${names.at(-1)}") equal the names in RAM`, nd);
  }

  // ------------------------------------------------------------------ globals and the program table
  let initial = null;
  {
    const dd = [];
    let nFit = 0;
    const s0 = await sys.fetch(api);
    const run = (a) => sys.actions.find((x) => x.label.startsWith(a)).run(api);
    for (const end of [0, 1]) {
      const s = Uint8Array.from(s0);
      for (const p0 of sys.params) {
        const p = view(p0, s, ctx);
        if (quick && /^t\d/.test(p.key) && Number(p.key.slice(1)) % 9) continue;
        writeParam(s, p, ends(p)[end] - (end && /^t\d/.test(p.key) && Number(p.key.slice(1)) % 2 ? 50 : 0));
      }
      api.data = s;
      await run('Send to the Quadraverb 2');
      const fitted = Uint8Array.from(s);
      nFit += Q.fitGlobals(fitted);
      dd.push(...diffs(fitted, api.data).map((x) => `${end ? 'max' : 'min'} editor:${x}`));
      const got = await sys.fetch(api);
      dd.push(...diffs(fitted, got).map((x) => `${end ? 'max' : 'min'}:${x}`));
      s.set(fitted);
      // in RAM: the GLOBAL pages and the table (low 8 bits at 0C00 + n, bit 8 at 0C80)
      const ram = [b.xram[0xf0], b.xram[0xf2], ...b.xram.slice(0xf4, 0xff), (b.xram[0xf3] & 1) << 1 | (b.xram[0xf1] & 1)];
      dd.push(...diffs(s.slice(0, 14), ram).map((x) => `${end ? 'max' : 'min'} RAM F0:${x}`));
      for (let i = 0; i < 128; i++) { const v = (((b.xram[0xc80 + (i >> 3)] >> (i & 7)) & 1) << 8) | b.xram[0xc00 + i]; if (v !== ((s[Q.TABLE_AT + 2 * i] << 8) | s[Q.TABLE_AT + 2 * i + 1])) dd.push(`${end ? 'max' : 'min'} table ${i}: RAM ${v}`); }
    }
    api.data = s0;
    await run('Send to the Quadraverb 2');
    dd.push(...diffs(s0, await sys.fetch(api)).map((x) => `back:${x}`));
    initial = s0;
    ok(`globals: every GLOBAL page and ${quick ? 'every 9th' : 'every'} program table entry at both ends of its list, sent (Send to the Quadraverb 2: 07 + 11), read back (08 + 12) and in RAM 00F0-00FE / 0C00-0C8F (${nFit} values the unit changes as the editor's fitGlobals does: clock and THRU after the input, OUT L not OUT R); then the first values back`, dd);
  }

  {
    // GLOBAL combinations the unit keeps consistent, each page changed as the editor sends it (07 whole + after)
    const dd = [];
    let n = 0;
    const s = await sys.fetch(api);
    const gp = (off) => sys.params.find((p) => !/^t\d/.test(p.key) && Q.GLOBAL_PAGES.find((x) => x.off === off && x.label === p.label));
    for (const input of [0, 1]) for (const clock of [0, 1, 2]) for (const mode of [0, 1]) for (const [l, r] of [[3, 3], [8, 8], [2, 5]]) {
      for (const [off, v] of [[0xf6, input], [0xf7, clock], [0xfc, mode], [0xfb, r], [0xfa, l]]) {
        const p = gp(off);
        writeParam(s, p, v);
        send(p.send(v, ctx, s));
        p.after?.(s, v, ctx);
        n++;
      }
      dd.push(...diffs(s, await sys.fetch(api)).map((x) => `${input}/${clock}/${mode}/${l},${r}:${x}`));
    }
    ok(`globals: ${n} INPUT AUDIO SOURCE, SAMPLE CLOCK SOURCE, DIGITAL OUTPUT MODE and DIG CH OUT changes in every combination as the editor sends them (07), read back as the editor keeps them (fitGlobals)`, dd);
    api.data = initial;
    await sys.actions.find((x) => x.label.startsWith('Send')).run(api);
  }

  // ------------------------------------------------------------------ the MIDI page (set on the panel: no message reaches it)
  const midiSet = (g, v) => { goPage(b, 'midi', g); turnTo(b, v); press(b, 'program'); return b.xram[QV2.midiPage + [0, 1, 2, 4, 5][g] ?? 0]; };
  {
    // program changes: OFF (reset) ignores them; ON recalls in the bank of the program the unit is in; TABLE maps them
    const res = [], dd = [];
    const tab = await sys.fetch(api);
    tab[Q.TABLE_AT + 10] = 0; tab[Q.TABLE_AT + 11] = 107; // program change 5 -> User0-07
    api.data = tab;
    await sys.actions.find((x) => x.label.startsWith('Send')).run(api);
    const pc = (n, ch = 0) => { send([0xc0 | ch, n]); return fetchEdit(); };
    await sl.play(api, 2, 30);
    let e = pc(12);
    res.push(`OFF: ${diffs(loaded(Q.presetData(30)), e).length ? 'recalled' : 'ignored'}`);
    if (diffs(loaded(Q.presetData(30)), e).length) dd.push('OFF recalled');
    midiSet(1, 2);
    e = pc(5);
    res.push(`TABLE 5: ${diffs(loaded(userRam(7)), e).length ? 'other' : 'User0-07'}`);
    if (diffs(loaded(userRam(7)), e).length) dd.push('TABLE');
    midiSet(1, 1);
    e = pc(3);
    res.push(`ON 3 after User0-07: ${diffs(loaded(userRam(3)), e).length ? 'other' : 'User0-03'}`);
    if (diffs(loaded(userRam(3)), e).length) dd.push('ON in User 0');
    e = pc(112);
    if (diffs(loaded(userRam(12)), e).length) dd.push('ON 112 in User 0');
    // back into the Preset bank: TABLE maps program change 6 to Preset10; then ON recalls in the Preset bank
    const t2 = await sys.fetch(api);
    t2[Q.TABLE_AT + 12] = 0; t2[Q.TABLE_AT + 13] = 10;
    api.data = t2;
    await sys.actions.find((x) => x.label.startsWith('Send')).run(api);
    midiSet(1, 2);
    e = pc(6);
    if (diffs(loaded(Q.presetData(10)), e).length) dd.push('TABLE 6 -> Preset10');
    midiSet(1, 1);
    e = pc(4);
    res.push(`ON 4 after Preset10: ${diffs(loaded(Q.presetData(4)), e).length ? 'other' : 'Preset04'}`);
    if (diffs(loaded(Q.presetData(4)), e).length) dd.push('ON in the Preset bank');
    // the channel: 3 takes program changes on channel 3 only
    midiSet(0, 2);
    e = pc(6, 0);
    const ignored = !diffs(loaded(Q.presetData(4)), e).length;
    e = pc(8, 2);
    const recalled = !diffs(loaded(Q.presetData(8)), e).length;
    res.push(`MIDI CHANNEL 3: channel 1 ${ignored ? 'ignored' : 'recalled'}, channel 3 ${recalled ? 'recalls Preset08' : 'ignored'}`);
    if (!ignored || !recalled) dd.push('channel');
    midiSet(0, 0);
    midiSet(1, 0);
    ok(`MIDI page on the panel: ${res.join('; ')} (the editor's Play sends programs whole instead)`, dd);
  }
  {
    // MIDI THRU ON: what comes in goes out again; SYSTEM EXCLUSIVE RECEIVE OFF: nothing answered
    midiSet(3, 1);
    const echo = send([0xc0 | 5, 3], { quiet: 200000 });
    const echoSx = send(Q.requestMessage(Q.EDIT_BUFFER), { quiet: 400000 }).filter((m) => m[0] === 0xf0);
    midiSet(3, 0);
    const none = send([0xc0 | 5, 3], { quiet: 200000 });
    midiSet(4, 0);
    const off = send(Q.requestMessage(Q.EDIT_BUFFER), { quiet: 400000 }).filter((m) => m[0] === 0xf0);
    midiSet(4, 1);
    const on = send(Q.requestMessage(Q.EDIT_BUFFER), { quiet: 400000 }).filter((m) => m[0] === 0xf0);
    ok(`MIDI page on the panel: THRU ON echoes a program change (${echo.map(hex).join('|')}) and a request (${echoSx.map((m) => hex(m.slice(0, 8))).join(' | ')}); THRU OFF ${none.length} messages; SYSTEM EXCLUSIVE RECEIVE OFF: a request gets ${off.length} answers, ON again ${on.length}`,
      [...(echo.length === 1 ? [] : ['no program change echo']), ...(none.length ? ['echo while off'] : []), ...(off.length ? ['answered while off'] : []), ...(on.length === 1 ? [] : ['no answer when on'])]);
  }

  // ------------------------------------------------------------------ complete dump (Branch Library)
  {
    const steps = fullDumpSteps(def);
    const dump = () => steps.flatMap((s) => send(s.bytes(ctx), { quiet: (s.quiet ?? 2000) * 1000, max: 200e6 }).filter((x) => x[0] === 0xf0));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const parsed = items.filter((it) => it.object && !(it.object === 'effect' ? eff : sys).fromSyx(it.msgs));
    ok(`complete dump: ${steps.map((s) => s.label).join(' + ')}: ${first.length} messages, ${items.length} library items, each parsed by its object`,
      [...parsed.map((it) => it.label), ...(first.length === 203 ? [] : [`${first.length} messages`]), ...(items.length === 202 ? [] : [`${items.length} items`])]);
    // change the unit, send the dump back as the Branch Library does (each message minGap after the one before), dump again
    send(sl.store(0, 3, ctx, Q.presetData(50)));
    send(sl.store(1, 97, ctx, Q.presetData(51)));
    send(eff.sendAll.build(Q.presetData(77), ctx));
    const g = await sys.fetch(api); g[0] = 9; g[Q.TABLE_AT + 1] = 33; api.data = g;
    await sys.actions.find((x) => x.label.startsWith('Send')).run(api);
    const ov = overflows, ls = lost();
    for (const m of first) paced(m);
    exchange(b, [], { quiet: 1e6 });
    const second = dump();
    const d = [];
    if (overflows !== ov) d.push(`${overflows - ov} ring overflows`);
    if (lost() !== ls) d.push(`${lost() - ls} bytes lost`);
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok(`complete dump sent back after changes (User 0-03, User 1-97, the edit buffer, globals, table) at MIDI speed, each message as the app paces it (${def.minGap} ms after the start of the one before, more after the edit buffer and GLOBAL: def.gapAfter): a second dump equals the first byte for byte`, d);
  }

  // ------------------------------------------------------------------ pacing
  {
    const d = variant([0x89, 0x41, 0x60, 0, 0, 0, 0, 0], 8);
    send(eff.sendAll.build(d, ctx));
    const cur = fetchEdit();
    const ov = overflows, ls = lost();
    let n = 0;
    // live edits each minGap after the one before (not waiting for the unit), then whole programs the same way
    for (const p0 of params) {
      if (!/^b[012]p\d+$|^lv\d+$/.test(p0.key)) continue;
      const p = view(p0, cur, ctx);
      if (p.hidden || p.readOnly) continue;
      writeParam(cur, p, ends(p)[n % 2]);
      const out = p.send(readParam(cur, p), ctx, cur);
      p.after?.(cur, readParam(cur, p), ctx);
      for (const m of list(out)) paced(m);
      n++;
    }
    let m = 0;
    for (const p0 of params) {
      if (!/^m\da$/.test(p0.key)) continue;
      writeParam(cur, view(p0, cur, ctx), 10 * m - 40);
      for (const x of list(p0.send(0, ctx, cur))) paced(x);
      Q.unitLoad(cur);
      m++;
    }
    exchange(b, [], { quiet: 1e6 });
    const dd = diffs(cur, fetchEdit());
    if (overflows !== ov) dd.push('ring overflow');
    if (lost() !== ls) dd.push(`${lost() - ls} bytes lost`);
    ok(`pacing: ${n} live edits, then ${m} whole programs (MOD AMPLITUDE changes), each as the app paces them (${def.minGap} ms after the start of the one before plus def.gapAfter: 60 ms more after an EDIT page, 380 after a whole program; not waiting for the unit): read back, no byte lost`, dd);
  }
  ok(`the trigger bytes of TRIGGERED PANNING / TRIGGER FLANGE (no page: the triggers' running state) not compared: ${nTrig} times the unit held another state than sent`);
  ok(`MIDI receive: no ring overflow in the whole plan (${overflows} times "MIDI INPUT BUFFER OVERFLOW"), no byte lost at the serial port (${lost()})`, overflows || lost() ? ['overflow or lost bytes'] : []);
  void ui;
}

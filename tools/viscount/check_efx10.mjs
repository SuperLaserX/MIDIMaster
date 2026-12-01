// The Viscount EFX-10 editor (js/devices/defs/viscount-efx10.js) against the unit's own v1.02 firmware run in the 8031
// emulator (tools/alesis/emu, board efx10_emu.mjs): the check that stands in for a hardware check (no unit is
// connected). The unit answers no dump request: MIDI BULK DUMP is started on its emulated front panel (MIDI key, the
// data wheel, the value key, WRITE) the way a user starts it, and its own sender (14B3) makes the messages the editor's
// listeners receive. Every message the editor makes goes into the unit's serial port (receiver 1C3E, block store 07FC,
// MIDI EDIT EXC. parser 1FEE) with MIDI EDIT EXC. ON (set on the panel; BULK LOAD takes one message only); read-backs are
// compared byte for byte with the unit's RAM (presets 2000 + 40h n, edit buffer 3D80, map 3F00, settings 3FC0) and with
// a second dump.
//
// Used by tools/alesis/emu/check_editor.mjs (PLANS); run with  node tools/alesis/emu/check_editor.mjs [--quick] efx10
import { exchange, messages } from '../alesis/emu/board.mjs';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { edit, ends, view, diffs } from '../alesis/emu/check_editor.mjs';
import { idle, key, wheel, lcd } from './efx10_emu.mjs';

const DEF = '../../js/devices/defs/viscount-efx10.js';
const CYC = 1000 / 0.6; // machine cycles a millisecond (20 MHz)

export async function efx10Plan(b, def, ok, { quick }) {
  const V = await import(DEF);
  const c = b.cpu, i = c.iram, ram = b.xram;
  const ctx = { channel: 0 };
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots;

  // ---- the editor's MIDI side
  const listeners = new Set();
  const transport = { on: (type, cb) => { if (type !== 'sysex') return () => {}; listeners.add(cb); return () => listeners.delete(cb); } };
  const emit = (ms) => { for (const m of ms) if (m[0] === 0xf0) for (const cb of [...listeners]) cb(Uint8Array.from(m)); };
  const list = (out) => (!out ? [] : Array.isArray(out) && typeof out[0] === 'number' ? [out] : out).map((m) => Array.from(m));
  /** Messages into the unit def.minGap apart (as the client paces them), not waiting for the unit; its answers. */
  // (def.gapAfter: the pause the unit needs after a message, as the client adds it)
  const send = (out, gap = def.minGap) => { const got = []; for (const m of list(out)) got.push(...exchange(b, m, { quiet: (gap + (def.gapAfter?.(m) || 0)) * CYC, paced: true })); return got; };
  const api = {
    ctx, g: { transport }, data: null,
    send: (out) => send(out),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => null, confirm: async () => true, toast: () => {}, refresh: () => {},
  };

  // ---- the unit's RAM
  const preset = (idx) => ram.slice(0x2000 + 0x40 * (idx - V.USER_FIRST), 0x2000 + 0x40 * (idx - V.USER_FIRST) + 64);
  const editBuf = () => ram.slice(0x3d80, 0x3dc0);
  const system = () => { const s = new Uint8Array(V.SYS_SIZE); s.set(ram.subarray(0x3f00, 0x3f80), V.MAP_AT); s.set(ram.subarray(0x3fc0, 0x4000), V.SET_AT); return s; };

  // ---- the front panel: MIDI (key 5) opens the menu, the wheel picks the page, key 3 switches the wheel to the value
  // (and on BULK DUMP between To and FROM), WRITE (key 4) starts the dump, key 1 leaves
  const play = () => { for (let n = 0; n < 4 && i[0x42] !== 0; n++) key(b, 1); };
  const midi = (page) => {
    play();
    key(b, 5);
    for (let n = 0; n < 20 && i[0x40] !== page; n++) wheel(b, i[0x40] < page ? 1 : -1);
    if (i[0x40] !== page) throw new Error(`EFX-10: MIDI page ${page} not reached (${lcd(b)})`);
  };
  const setValue = (read, want, max = 140) => {
    for (let n = 0; n < max && read() !== want; n++) wheel(b, read() < want ? 1 : -1);
    if (read() !== want) throw new Error(`EFX-10: value ${want} not reached (${lcd(b)})`);
  };
  const editExc = (on) => {
    midi(11);
    key(b, 3);
    for (let n = 0; n < 3 && ((i[0x27] >> 1) & 1) !== on; n++) wheel(b, 1);
    play();
  };
  const bulkLoad = () => { midi(5); if (!/WAITING/.test(lcd(b))) throw new Error(`EFX-10: BULK LOAD not waiting (${lcd(b)})`); };
  /** MIDI BULK DUMP FROM..To through the panel (To first: the unit keeps To at or above FROM, 126B). */
  const bulkDump = (from, to) => {
    midi(4);
    key(b, 3); // To
    setValue(() => i[0x5d], to);
    key(b, 3); // FROM
    setValue(() => i[0x5c], from);
    c.tx = [];
    const endsAt = [];
    let seen = 0;
    b.keys = 1 << 4; // WRITE (key 4)
    b.run(3 * 50000);
    b.keys = 0;
    b.run(300e6, () => {
      if (c.tx.length !== seen) { seen = c.tx.length; if (c.tx[seen - 1] === 0xf7) { endsAt.push(c.cycles); if (c.tx[seen - 2] === 0x45) return true; } }
      return false;
    });
    b.run(2e6);
    play();
    const ms = messages(c.tx).filter((m) => m[0] === 0xf0);
    return { ms, gaps: endsAt.slice(1).map((t, k) => (t - endsAt[k]) / CYC) };
  };
  const recall = (idx) => { send([[0xc0 | ctx.channel, idx]], 300); idle(b); };

  // ======================================================================== first power-up
  {
    const s = system();
    const d = [...diffs(s, V.initialSystem()).map((x) => `system ${x}`)];
    // byte 63 is not used: the copy (0359) leaves it as the RAM had it (here blank), the editor keeps the ROM's 55h
    for (let n = 0; n < V.USER_COUNT; n++) d.push(...diffs(preset(V.USER_FIRST + n).subarray(0, 63), V.factoryUser(n).subarray(0, 63)).map((x) => `${V.USER_FIRST + n + 1}: ${x}`));
    ok('first power-up (the unit\'s own 030A / 032B from a blank RAM): program map, settings and the 101 user presets equal the editor\'s initialSystem() / factoryUser()', d.slice(0, 20));
    const romBad = [];
    for (let a = 0; a < V.ROM_COUNT; a++) {
      recall(a);
      const got = await sl.fetch(api, 1, a);
      romBad.push(...diffs(editBuf().subarray(0, 62), got.subarray(0, 62)).map((x) => `${a + 1}: ${x}`));
      if (lcd(b).slice(0, 16) !== V.ROM_PRESETS[a].line1) romBad.push(`${a + 1}: "${lcd(b)}"`);
    }
    ok('ROM presets 001-027 recalled by program change: the edit buffer and the display equal the editor\'s romPreset() / ROM bank', romBad.slice(0, 20));
  }

  // ======================================================================== MIDI EDIT EXC. ON from the panel, identity
  {
    const off = send([V.IDENTITY_REQUEST], 300);
    editExc(1);
    const got = send([V.IDENTITY_REQUEST], 300);
    const other = send([[0xf0, 0x7e, 0x00, 0x06, 0x01, 0xf7]], 300);
    const d = [];
    if (!(ram[0x3fc2] & 2)) d.push('EDIT EXC. off');
    if (off.length) d.push('answered with MIDI EDIT EXC. OFF');
    if (!got.some((m) => !diffs(m, V.IDENTITY).length)) d.push(`reply ${got.length}`);
    if (other.length) d.push('device 00 answered');
    ok('MIDI EDIT EXC. set ON through the MIDI menu (page 11, value key, wheel); the identity request F0 7E 0F 06 01 F7 is answered with the editor\'s IDENTITY only then (OFF: no answer; device 00: no answer)', d);
  }

  // ======================================================================== BULK DUMP: one preset, everything
  {
    const res = [];
    for (const idx of quick ? [27, 127] : [27, 28, 60, 127]) {
      const p = sl.fetch(api, 0, idx - V.USER_FIRST);
      const r = bulkDump(idx, idx);
      emit(r.ms);
      const got = await p;
      if (r.ms.length !== 2) res.push(`${idx + 1}: ${r.ms.length} messages`);
      res.push(...diffs(got, preset(idx)).map((x) => `${idx + 1}: ${x}`));
      if (!eff.receive(r.ms[0]) || diffs(eff.receive(r.ms[0]), got).length) res.push(`${idx + 1}: receive() differs`);
    }
    ok(`MIDI BULK DUMP of single presets from the panel (FROM = To), heard by the editor's Edit (slot fetch) and receive(): equal to the unit's RAM`, res);
  }
  let dump0;
  {
    const res = [];
    const names = [];
    const pScan = sl.scanBank(api, 0, (n, s) => { names[n] = s; });
    const pSys = sys.fetch(api);
    const r = bulkDump(0, 127);
    emit(r.ms);
    await pScan;
    const s = await pSys;
    dump0 = r.ms;
    if (r.ms.length !== def.panelDump.expect) res.push(`${r.ms.length} messages, expect ${def.panelDump.expect}`);
    const maxGap = Math.max(...r.gaps);
    if (maxGap >= def.panelDump.quiet) res.push(`gap ${maxGap | 0} ms`);
    res.push(...diffs(s, system()).slice(0, 5).map((x) => `system ${x}`));
    names.forEach((n, k) => { if (n !== V.nameOf(preset(V.USER_FIRST + k))) res.push(`name ${k + 28}`); });
    const items = def.libraryItems(r.ms, ctx);
    const presets = items.filter((it) => it.object === 'effect');
    const sysItem = items.find((it) => it.object === 'system');
    if (presets.length !== V.USER_COUNT || !sysItem) res.push(`${presets.length} presets, system ${!!sysItem}`);
    presets.forEach((it) => { const d = eff.fromSyx(it.msgs); const b0 = V.parseBlock(it.msgs[0]); if (!d || diffs(d, preset(b0.block)).length) res.push(`item ${it.label}`); });
    if (sysItem && diffs(sys.fromSyx(sysItem.msgs).subarray(0, V.SET_AT + 32), system().subarray(0, V.SET_AT + 32)).length) res.push('system item');
    ok(`MIDI BULK DUMP SYSTEM To No.128 (the complete dump): ${r.ms.length} messages ${Math.min(...r.gaps) | 0}-${maxGap | 0} ms apart; Read names, the Settings page and the ${items.length} library items equal the unit's RAM`, res);
  }

  // ======================================================================== presets stored (Store), every algorithm
  {
    const res = [];
    for (let a = 0; a < V.ALGOS.length; a++) {
      const base = V.romPreset(a);
      for (const [k, seed] of (quick ? ['max'] : [1, 'min', 'max']).entries()) {
        let d;
        if (typeof seed === 'number') d = edit(eff, base, ctx, seed, (p) => p.key === 'alg');
        else {
          d = Uint8Array.from(base);
          for (const p0 of eff.params) { const p = view(p0, d, ctx); if (p.hidden || p.readOnly || p.key === 'alg') continue; writeParam(d, p, ends(p)[seed === 'max' ? 1 : 0]); }
        }
        V.setName(d, `ALG ${a + 1} ${seed}`);
        // a different preset each time: Play of the program already shown recalls nothing (07D1)
        const idx = V.USER_FIRST + ((a * 3 + k) % 70);
        send(sl.store(0, idx - V.USER_FIRST, ctx, d));
        idle(b);
        const want = V.withChecksum(d);
        res.push(...diffs(preset(idx).subarray(0, 63), want.subarray(0, 63)).map((x) => `alg ${a + 1} ${seed}: ${x}`));
        // recalled by Play: the unit accepts the checksum and shows the title
        for (const m of sl.recall(0, idx - V.USER_FIRST, ctx)) send([m], 300);
        idle(b);
        const shown = V.unitDerived(Uint8Array.from(want));
        if (/DATA ERROR/.test(lcd(b)) || diffs(editBuf().subarray(16, 62), shown.subarray(16, 62)).length) res.push(`alg ${a + 1} ${seed}: recall "${lcd(b)}" ${diffs(editBuf().subarray(16, 62), shown.subarray(16, 62)).slice(0, 3).join(' ')}`);
      }
    }
    ok(`Store (block + end message, MIDI EDIT EXC. ON): every algorithm with every page at ${quick ? 'its highest' : 'seed 1, lowest and highest'}: stored as sent with the editor's checksum, recalled by Play without DATA ERROR, the edit buffer equal`, res.slice(0, 20));
  }

  // ======================================================================== live edits (MIDI EDIT EXC. 03)
  {
    const res = [], nearest = [], side = [];
    let sent = 0, skipped = 0, late = 0, worst = 0;
    const act = eff.actions.find((x) => x.label === 'Write and recall');
    /** Run until the parser has taken every message in its ring (3C00, write 3Eh / read 3Fh) and the main loop is
     *  back (at most 3 s); the time it took after the client's gap. */
    const settle = () => { const t0 = c.cycles; b.run(3000 * CYC, (cc) => cc.pc === 0x09b4 && i[0x3f] === i[0x3e]); return (c.cycles - t0) / CYC; };
    /** The editor's data after a change, as change() in the generic editor makes it (writeParam, then after()). */
    const change = (cur, p0, v) => { const p = view(p0, cur, ctx); writeParam(cur, p, v); p0.after?.(cur, v, ctx); return eff.sendParam(p, v, cur, ctx); };
    for (let a = 0; a < V.ALGOS.length; a++) {
      const idx = 100 + (a % 20);
      const d = V.romPreset(a);
      V.setName(d, `LIVE ${a + 1}`);
      V.unit.program = idx;
      api.data = Uint8Array.from(d);
      await act.run(api);
      idle(b);
      if (diffs(editBuf().subarray(16, 62), d.subarray(16, 62)).length) { res.push(`alg ${a + 1}: Write and recall did not load it (${diffs(editBuf().subarray(16, 62), d.subarray(16, 62)).slice(0, 3).join(' ')})`); continue; }
      const cur = Uint8Array.from(d);
      for (const pg of V.ALGOS[a].pages) {
        const p0 = V.paramOf(a, pg.n);
        const info = V.pageInfo(a, pg);
        const vals = quick ? [...new Set([info.raws[0], info.raws.at(-1), info.raws[info.raws.length >> 1]])] : info.raws;
        for (const v of [...vals, readParam(cur, view(p0, cur, ctx))]) {
          const msg = change(cur, p0, v);
          if (!msg) { skipped++; continue; }
          send([msg]);
          sent++;
          const pending = i[0x3f] !== i[0x3e]; // still in the parser ring when the client sends the next
          const wait = settle();
          if (pending) { late++; worst = Math.max(worst, wait); }
          const got = editBuf();
          const own = new Set(Array.from({ length: pg.size || 1 }, (_, k) => pg.off + k));
          const dd = [];
          for (let k = 16; k < 62; k++) if (got[k] !== cur[k]) dd.push(k);
          const mine = dd.filter((k) => own.has(k)), other = dd.filter((k) => !own.has(k));
          if (mine.length) {
            if (pg.msg?.[3] === 4 && !pg.msg[4].includes(v)) nearest.push(`${a + 1} ${pg.label}=${v}`);
            else res.push(`alg ${a + 1} ${pg.block} ${pg.label}=${v}: ${mine.map((k) => `${k}:${got[k]}->${cur[k]}`).join(' ')}`);
          }
          if (other.length) side.push(`alg ${a + 1} ${pg.block} ${pg.label}=${v}: ${other.map((k) => `${k}:${cur[k]}->${got[k]}`).join(' ')}`);
          cur.set(got.subarray(16, 62), 16);
        }
      }
    }
    ok(`live edits: ${sent} MIDI EDIT EXC. messages from the editor's sendParam (${quick ? 'lowest, middle and highest value' : 'every value'} of every page of all 27 algorithms, each after Write and recall of the algorithm's ROM preset) taken by the unit's parser into the edit buffer exactly as the editor's data, after() included (${skipped} pages not sent live, as the editor says; ${late} still waiting in the unit's ring when the next would go, taken at most ${worst | 0} ms later)`, res.slice(0, 20));
    ok(`no byte outside the page changed by a live edit that the editor does not model (unitDerived: EARLY REF. bytes 28-29)`, side.slice(0, 20));
    ok(`values MIDI EDIT EXC. cannot reach (the parser's 0-127 tables): ${nearest.length} sent as the nearest the editor names`, []);
    // pacing: every page of three algorithms changed one message after another, ${def.minGap} ms apart, not waiting
    const burst = [];
    for (const a of [10, 18, 20]) {
      const idx = 100;
      const d = V.romPreset(a);
      V.unit.program = idx;
      api.data = Uint8Array.from(d);
      await act.run(api);
      idle(b);
      const cur = Uint8Array.from(d);
      let n = 0;
      for (const pg of V.ALGOS[a].pages) {
        const p0 = V.paramOf(a, pg.n);
        const info = V.pageInfo(a, pg);
        for (const v of [info.raws.at(-1), info.raws[info.raws.length >> 2]]) {
          if (pg.msg?.[3] === 4 && !pg.msg[4].includes(v)) continue;
          if (!pg.msg && !pg.kind) continue; // (the two pages the editor does not send live)
          const msg = change(cur, p0, v);
          if (msg) { send([msg]); n++; }
        }
      }
      settle();
      burst.push(...diffs(editBuf().subarray(16, 62), cur.subarray(16, 62)).map((x) => `alg ${a + 1} (${n} messages): ${x}`));
    }
    ok(`pacing: every page of MULTI TAP DELAY, KEYBOARD MULTI 1 and GUITAR MULTI changed twice, ${def.minGap} ms apart without waiting for the unit: the edit buffer ends equal to the editor's data`, burst.slice(0, 10));
  }

  // ======================================================================== the program shown, wrong program, EDIT
  {
    const res = [];
    const idx = 110;
    const d = V.romPreset(0);
    V.unit.program = idx;
    api.data = Uint8Array.from(d);
    await eff.actions.find((x) => x.label === 'Write and recall').run(api);
    idle(b);
    const before = editBuf();
    const p = V.paramOf(0, V.ALGOS[0].pages[0].n);
    const x = Uint8Array.from(d);
    writeParam(x, p, ends(view(p, x, ctx))[1]);
    V.unit.program = idx + 1;
    send([eff.sendParam(view(p, x, ctx), ends(view(p, x, ctx))[1], x, ctx)]);
    if (diffs(editBuf(), before).length) res.push('a message for another program was taken');
    V.unit.program = idx;
    ok('MIDI EDIT EXC. for a program the unit does not show (the target) is ignored', res);
  }

  // ======================================================================== settings and map
  {
    const res = [];
    for (const end of quick ? [1] : [0, 1]) {
      const s = system();
      for (const q of sys.params) { const v = view(q, s, ctx); if (v.hidden) continue; writeParam(s, v, ends(v)[end]); }
      s[V.SET_AT + V.S.flags] |= 2; // keep MIDI EDIT EXC. ON (the editor's own value would cut the link)
      s[V.SET_AT + V.S.channel] = (s[V.SET_AT + V.S.channel] & 0x80) | ctx.channel | (end ? 0x80 : 0);
      if (s[V.SET_AT + V.S.ctrl1Min] >= s[V.SET_AT + V.S.ctrl1Max]) s[V.SET_AT + V.S.ctrl1Min] = s[V.SET_AT + V.S.ctrl1Max] - 1;
      if (s[V.SET_AT + V.S.ctrl2Min] >= s[V.SET_AT + V.S.ctrl2Max]) s[V.SET_AT + V.S.ctrl2Min] = s[V.SET_AT + V.S.ctrl2Max] - 1;
      if (s[V.SET_AT + V.S.dumpTo] < s[V.SET_AT + V.S.dumpFrom] && s[V.SET_AT + V.S.dumpTo]) s[V.SET_AT + V.S.dumpTo] = s[V.SET_AT + V.S.dumpFrom];
      api.data = s;
      await sys.actions.find((x) => x.label === 'Send to the EFX-10').run(api);
      idle(b);
      res.push(...diffs(system().subarray(0, V.SET_AT + 32), s.subarray(0, V.SET_AT + 32)).map((x) => `${end ? 'max' : 'min'}: ${x}`));
      // the unit's working copies follow (0845): channel / omni, flags
      if (i[0x27] !== s[V.SET_AT + V.S.flags]) res.push(`flags copy ${i[0x27].toString(16)}`);
      if (i[0x41] !== (s[V.SET_AT + V.S.channel] & 15)) res.push(`channel copy ${i[0x41]}`);
    }
    ok(`settings and program map (Send to the EFX-10: blocks F0 F1 F2 + end, MIDI EDIT EXC. ON): every setting and all 128 map entries at ${quick ? 'the top' : 'both ends'} of their lists: the unit's RAM 3F00-3FDF and its working copies equal the editor's data`, res.slice(0, 20));
  }

  // ======================================================================== program change, channel, map
  {
    const res = [];
    const s = system();
    s.set(Uint8Array.from({ length: 128 }, (_, n) => n), V.MAP_AT);
    s[V.MAP_AT + 5] = 99; s[V.MAP_AT + 6] = 3;
    s[V.SET_AT + V.S.channel] = 2; // channel 3, OMNI OFF
    s[V.SET_AT + V.S.flags] = 2;
    api.data = s;
    await sys.actions.find((x) => x.label === 'Send to the EFX-10').run(api);
    idle(b);
    const pc = (ch, p) => { send([[0xc0 | ch, p]], 300); idle(b); return i[0x30]; };
    if (pc(2, 5) !== 99) res.push(`map: PC 6 -> ${i[0x30] + 1}`);
    if (pc(2, 6) !== 3) res.push(`map: PC 7 -> ${i[0x30] + 1}`);
    if (pc(0, 40) !== 3) res.push('PC on channel 1 taken (channel 3)');
    // SysEx goes on the unit's channel too (1n): the editor's channel set to 3 to reach it, then OMNI ON again
    const off = system();
    send(V.systemBlocks(Object.assign(Uint8Array.from(off), { [V.SET_AT + V.S.channel]: 0x80 })), 300);
    if (diffs(system(), off).length) res.push('settings on channel 1 taken while the unit is on channel 3');
    ctx.channel = 2;
    s[V.MAP_AT + 5] = 5; s[V.MAP_AT + 6] = 6;
    s[V.SET_AT + V.S.channel] = 0x80;
    await sys.actions.find((x) => x.label === 'Send to the EFX-10').run(api);
    idle(b);
    ctx.channel = 0;
    if (!(ram[0x3fc1] & 0x80)) res.push('OMNI not set on channel 3');
    // Play of both banks with the 1:1 map
    for (const [bank, n] of [[1, 0], [1, 26], [0, 0], [0, 100]]) {
      for (const m of sl.recall(bank, n, ctx)) send([m], 300);
      idle(b);
      if (i[0x30] !== (bank ? n : V.USER_FIRST + n)) res.push(`Play ${bank ? n + 1 : n + 28}: program ${i[0x30] + 1}`);
    }
    ok('program changes: through the program map (6 -> 100, 7 -> 004), only on MIDI CHANNEL 3 with OMNI OFF, and SysEx only on channel 3 then; Play of ROM 001 / 027 and user 028 / 128 with OMNI ON', res);
  }

  // ======================================================================== MIDI EDIT EXC. OFF, BULK LOAD, the complete dump sent back
  {
    const res = [];
    editExc(0);
    const before = preset(40);
    send(sl.store(0, 40 - V.USER_FIRST, ctx, V.romPreset(3)));
    idle(b);
    if (diffs(preset(40), before).length) res.push('a preset was taken with MIDI EDIT EXC. OFF outside BULK LOAD');
    // BULK LOAD (WAITING) with MIDI EDIT EXC. OFF: the first message goes in, then DATA RECEIVING refuses the rest (1CB1)
    const a1 = V.romPreset(7), a2 = V.romPreset(8);
    V.setName(a1, 'FIRST'); V.setName(a2, 'SECOND');
    const p41 = preset(41);
    bulkLoad();
    send([...sl.store(0, 40 - V.USER_FIRST, ctx, a1), ...sl.store(0, 41 - V.USER_FIRST, ctx, a2)]);
    b.run(2000 * CYC);
    if (diffs(preset(40).subarray(0, 63), V.withChecksum(a1).subarray(0, 63)).length) res.push('the first block on BULK LOAD was not stored');
    if (diffs(preset(41), p41).length) res.push('a second message on BULK LOAD was taken');
    if (!/RECEVING/.test(lcd(b))) res.push(`display "${lcd(b)}" (DATA RECEVING expected)`);
    ok('MIDI EDIT EXC. OFF: a preset outside BULK LOAD is refused; on MIDI BULK LOAD (WAITING) only the first message goes in, the display stays on DATA RECEVING and the end message and second preset are refused (a v1.02 limit the editor now names: MIDI EDIT EXC. ON is needed)', res);
  }
  {
    // the complete dump sent back from the Branch Library items (presets, then the settings item) with MIDI EDIT EXC.
    // ON at the client's pace: a second dump equals the first
    const res = [];
    play();
    editExc(1);
    send(sl.store(0, 0, ctx, V.romPreset(5)));
    const items = def.libraryItems(dump0, ctx);
    let n = 0;
    for (const it of items) { send(it.msgs); n += it.msgs.length; }
    b.run(2000 * CYC);
    const r = bulkDump(0, 127);
    if (r.ms.length !== dump0.length) res.push(`${dump0.length} -> ${r.ms.length} messages`);
    // the settings block carries the program shown (3FC0), which is the unit's own at dump time
    dump0.forEach((m, k) => { const dd = diffs(m, r.ms[k] || []).filter((x) => !(k === 2 && /^(7|8):/.test(x))); if (!r.ms[k] || dd.length) res.push(`message ${k}: ${r.ms[k] ? dd.slice(0, 3).join(' ') : 'missing'}`); });
    ok(`the complete dump sent back as its ${items.length} Branch Library items (${n} messages, ${def.minGap} ms apart, MIDI EDIT EXC. ON): a second MIDI BULK DUMP equals the first byte for byte (the program shown in the settings block aside)`, res.slice(0, 20));
  }
  ok(`no MIDI byte lost in the receiver (${c.rxLost ? c.rxLost.overrun : 0} overruns)`, c.rxLost?.overrun ? ['overrun'] : []);
}

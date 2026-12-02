// The Lexicon LXP-15 / LXP-1 / LXP-5 editors against each unit's own firmware run in the Z80 emulator (board.mjs,
// units.mjs): the check that stands in for a hardware check (no unit is connected). Every message the editor sends goes into
// the unit's 8251 at MIDI speed and through its own interrupt-driven receiver and main loop; every answer is the one its own
// transmitter makes; read-backs are compared byte for byte with the editor's data and with the unit's RAM.
//
//   node tools/lexicon/emu/check_editor.mjs [--quick] [lxp15 | lxp1 | lxp5 ...]   (the LXP-5 plan is check_lxp5.mjs)
//
// Through the editor's own functions (param writeParam + send / sendParam with after(), actions, slots fetch / store / recall /
// scanBank, object request / match / decode / receive, def.requests and fullDump with libraryItems / fromSyx, rewriteOnSend,
// minGap); a fake MIDI client answers from the emulator. --quick: fewer values (tests/lexicon-emu.test.js).
import { unit15, exchange, present, UNITS, LXP15 } from './board.mjs';
import { unit as lxpUnit } from './units.mjs';
import { readParam, writeParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
export const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.map((x) => Array.from(x)));
export const diffs = (a, b, skip = new Set(), off = 0) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i + off) && a[i] !== b[i]) d.push(`${i + off}:${a[i]}->${b[i]}`);
  return d;
};
export const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
export function ends(p) {
  if (p.options?.length) { const v = p.options.map(([x]) => x); return [Math.min(...v), Math.max(...v)]; }
  const r = paramRange(p);
  return [r.min, r.max];
}

/**
 * The editor's side: api / client objects whose MIDI goes to the emulated unit. Messages go as the app's client sends them:
 * each one minGap after the one before (and def.gapAfter more); `paced` sends the next message without waiting for the unit.
 */
export function harness(b, def, ctx) {
  const gap = def.minGap ?? 20;
  const cyc = (ms) => Math.round(b.clock * ms / 1000);
  // paced: the next message starts as the app's client sends it: minGap + def.gapAfter after this one started (the editor), or
  // max(wire time, gapAfter) + minGap (lib: the Branch Library passes the wire time), never before this one is on the wire
  const send = (out, { paced = false, lib = false, quiet } = {}) => {
    const got = [];
    for (const m of list(out)) {
      const after = Number(def.gapAfter?.(Uint8Array.from(m), ctx)) || 0;
      const wire = (m.length * 10000) / 31250;
      const next = lib ? Math.max(wire, after) + gap : gap + after;
      got.push(...exchange(b, m, { quiet: quiet ?? (paced ? cyc(Math.max(0, next - wire)) : cyc(Math.max(gap + after, 20) + 100)), paced }));
    }
    return got;
  };
  const request = (bytes, match, { quiet = cyc(1500) } = {}) => {
    let hit = null;
    const all = exchange(b, Array.from(bytes), { quiet, each: (raw) => { if (!hit && match(raw)) hit = raw; }, done: () => !!hit });
    if (!hit) throw new Error(`no reply to ${hex(bytes).slice(0, 40)} (got ${all.length} messages)`);
    return hit;
  };
  const forms = [];
  const api = {
    ctx, data: null, toasts: [],
    send: (out) => send(out),
    request: async (bytes, match, decode) => decode(request(bytes, match), ctx),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => forms.shift() ?? null,
    confirm: async () => true,
    toast: (t) => api.toasts.push(t),
    refresh: () => {},
  };
  /** An object read as the generic module reads it: request, match, decode (or obj.fetch). */
  const fetch = async (obj) => (obj.fetch ? obj.fetch(api) : obj.decode(request(obj.request(ctx), obj.match), ctx));
  /** The Branch Library's send-back: rewriteOnSend / skipOnSend, then each message at the librarian's pace (wire time + minGap). */
  const sendBack = (msgs) => {
    const all = [];
    for (const m of msgs) { const instead = def.rewriteOnSend?.(m, ctx); if (instead?.length) all.push(...instead); else all.push(m); }
    const kept = all.filter((m) => !def.skipOnSend?.(m, ctx));
    for (const m of kept) send([m], { paced: true, lib: true });
    return kept;
  };
  return { api, send, request, fetch, forms, sendBack, cyc };
}

/** Set parameter p as the editor page does (writeParam, the parameter's own message, after()); returns the messages sent. */
export function setParam(obj, d, p, v, ctx) {
  if (!writeParam(d, p, v)) return null;
  const x = readParam(d, p);
  const out = p.send ? p.send(x, ctx, d) : obj.sendParam?.(p, x, d, ctx);
  p.after?.(d, x, ctx);
  return out;
}

// ======================================================================== LXP-15
/** Run an LXP-15 display routine (bank B) for parameter `param` as the page does (E = param, L = 3Dh): the value text. */
export function display15(b, routine, param) {
  const c = b.cpu, keep = c.save(), bank = b.bank;
  b.bank = 1; c.i = 0x40; c.e = param & 0xff; c.d = 0; c.l = 0x3d; c.h = 0; c.iff1 = c.iff2 = 0;
  c.sp = 0xbb00; c.push(0xfff0); c.pc = routine;
  let n = 0;
  while (c.pc !== 0xfff0) { c.step(); if (++n > 3e6) throw new Error(`display ${routine.toString(16)} did not return`); }
  const t = String.fromCharCode(...b.mem(0xadc3 + 20, 7)).trim();
  c.load(keep); b.bank = bank;
  return t;
}

async function lxp15Plan(b, def, ok, { quick }) {
  const L = await import('../../../js/devices/defs/lexicon-lxp15.js');
  const ctx = { channel: 0 };
  const { api, send, request, fetch, forms, sendBack, cyc } = harness(b, def, ctx);
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system'), map = def.objects.find((o) => o.key === 'global');
  const sl = eff.slots;
  const reg = (n) => b.mem(LXP15.registers + L.SIZE * n, L.SIZE);
  const setup = (n = L.SETUP_SIZE) => b.mem(LXP15.setup, n);
  const mapRam = () => b.mem(LXP15.map, L.MAP_SIZE);
  const errors = () => [...(b.uart.overruns ? [`${b.uart.overruns} overruns`] : []), ...(b.ram[LXP15.errors - 0x8000] ? [`${b.ram[LXP15.errors - 0x8000]} receive errors`] : [])];
  const missed0 = b.missedTicks;
  // the Offset bytes of patches whose source keeps moving (LFO Out, 45h, with a Dest): the unit writes the patch output there
  const moving = (s) => new Set([0, 1, 2, 3].flatMap((k) => { const b0 = L.PATCH.first + L.PATCH.size * k; return s[b0] === 0x45 && s[b0 + 2] !== 0x7f ? [b0 + L.PATCH.offset, b0 + L.PATCH.offset + 1] : []; }));
  let skipped = 0;

  // ------------------------------------------------------------------ power-up
  {
    const d = [];
    const want = ['Display Test', 'bank check', 'ROM checksums', 'RAM test', 'Interrupt Test'];
    if (want.some((t, i) => b.powerUp[i] !== t)) d.push(`power-up ${b.powerUp.join(', ')}`);
    for (let i = 0; i < 128; i++) d.push(...diffs(L.romPreset(i), reg(i)).slice(0, 2).map((x) => `register ${i + 1} ${x}`));
    d.push(...diffs(L.SETUP0, b.mem(LXP15.setup, 129)).slice(0, 4).map((x) => `setup ${x}`));
    d.push(...diffs(map.init(), mapRam()).slice(0, 2));
    ok(`power-up from reset with empty RAM: the firmware's own tests pass (${want.join(', ')} at ${(b.clock / b.tickT).toFixed(0)} Hz; the slave tests answered), "${b.bootScreen[1].trim()}", then the first power-up: registers 1-128 equal the editor's ROM presets, the active setup equals its First power-up setup (all 129 bytes), the map is empty`, d);
  }

  // ------------------------------------------------------------------ texts that depend on other values
  {
    const d = [];
    const snap = b.save();
    let n = 0;
    for (const a of L.ALGS.map((x) => x.v)) {
      exchange(b, L.paramMessage(L.P.alg, a), { quiet: cyc(1500) });
      const s = Uint8Array.from(setup(L.SIZE));
      // the global patch Dest list (PAGE 13) follows the algorithm: the destination routine 2133 for 0-25
      L.globalDests(a).slice(0, 26).forEach(([v, t]) => { b.poke(LXP15.setup + 84, [v]); const u = display15(b, 0x2133, 84); n++; if (u !== t) d.push(`alg ${a} global Dest ${v}: ${u} / ${t}`); });
      // the patch Scale and Offset in the units of the Dest: every Dest, sampled values, through the editor's own format
      const pScale = eff.params.find((q) => q.lxp?.a === a && q.lxp.p === 30), pOff = eff.params.find((q) => q.lxp?.a === a && q.lxp.p === 32);
      for (const dest of L.valuesOf(L.findItem(a, 'Patch Dest 1'))) {
        s[29] = dest; b.poke(LXP15.setup + 29, [dest]);
        const vs = quick ? [0, 255, 256, 511] : [0, 1, 37, 128, 255, 256, 257, 300, 400, 511];
        for (const v of vs) { b.poke(LXP15.setup + 30, [v & 0x7f, v >> 7]); const u = display15(b, 0x2155, 30), t = view(pScale, s, ctx).format(v); n++; if (u !== t) d.push(`alg ${a} dest ${dest} Scale ${v}: ${u} / ${t}`); }
        b.poke(LXP15.setup + 30, [0, 2]);
        const os = quick ? [-8192, -1, 0, 8191] : [-8192, -5000, -700, -64, -1, 0, 1, 63, 999, 4096, 8191];
        for (const v of os) { b.poke(LXP15.setup + 32, [v & 0x7f, (v >> 7) & 0x7f]); const u = display15(b, 0x2352, 32), t = view(pOff, s, ctx).format(v); n++; if (u !== t) d.push(`alg ${a} dest ${dest} Offset ${v}: ${u} / ${t}`); }
      }
    }
    b.load(snap);
    ok(`texts that follow other values (${n} values through the unit's own display routines): the global patch Dest list of each algorithm (0-25, the destination routine 2133; Setup + / - from the panel), the patch Scale (2155) and Offset (2352) in the units of every Dest of every algorithm, as the editor formats them`, d);
  }

  // ------------------------------------------------------------------ requests
  {
    const d = [];
    const reqs = def.requests || [];
    if (reqs.length !== 3) d.push(`${reqs.length} def.requests`);
    for (const r of reqs) {
      const got = send(r.bytes(ctx), { quiet: cyc(6000) }).map((x) => L.parse(x)).filter(Boolean);
      if (got.length !== 1 || !got[0].ok) { d.push(`${r.label}: ${got.length} answers`); continue; }
      const m = got[0];
      const ram = m.kind === 'all' ? b.mem(LXP15.registers, L.ALL_SIZE) : m.kind === 'map' ? mapRam() : setup();
      d.push(...diffs(ram, m.data).slice(0, 3).map((x) => `${r.label} ${x}`));
    }
    for (const n of [0, 1, 64, 127]) {
      const m = L.parse(request(L.requestMessage(L.REQ.register, n), (x) => L.parse(x)?.kind === 'register'));
      if (m.n !== n || !m.ok) d.push(`register ${n}`); else d.push(...diffs(reg(n), m.data).slice(0, 2));
    }
    for (const [kind, p, form] of [[L.REQ.param, 12, 1], [L.REQ.param, 0, 1], [L.REQ.param, 124, 1], [L.REQ.param14, 4, 2], [L.REQ.param14, 32, 2]]) {
      const m = L.parse(request(L.requestMessage(kind, p), (x) => L.parse(x)?.kind === 'param'));
      const want = form === 2 ? b.ram[LXP15.setup - 0x8000 + p] | (b.ram[LXP15.setup - 0x8000 + p + 1] << 7) : b.ram[LXP15.setup - 0x8000 + p];
      if (m.p !== p || m.form !== form || m.v !== want) d.push(`param ${p}: ${JSON.stringify(m)}`);
    }
    ok(`requests: ${reqs.map((r) => r.label).join(', ')} (def.requests, the complete dump) each answered once with what the RAM holds; registers 1, 2, 65, 128 (3n 61); parameters 0, 12, 124 (3n 62) and 4, 32 (3n 65, 14 bits)`, d);
  }
  // Get on every page
  {
    const d = [];
    d.push(...diffs(setup(L.SIZE), await fetch(eff)).slice(0, 3).map((x) => `Setup ${x}`));
    d.push(...diffs(setup(), await fetch(sys)).slice(0, 3).map((x) => `Settings ${x}`));
    d.push(...diffs(mapRam(), await fetch(map)).slice(0, 3).map((x) => `Map ${x}`));
    ok('Get on the Setup, Settings and Program map pages (request, match, decode): equal to the RAM', d);
  }

  // ------------------------------------------------------------------ ROM presets and registers played
  {
    const d = [];
    exchange(b, sl.recall(0, 5, ctx)[0], { quiet: cyc(300) }); // a register first: Setup # then loads registers
    const n = quick ? [0, 1, 63, 126, 127] : Array.from({ length: 128 }, (_, i) => i);
    for (const i of n) {
      send(sl.recall(1, i, ctx));
      const skip = moving(L.romPreset(i));
      skipped += skip.size ? 1 : 0;
      d.push(...diffs(L.romPreset(i), setup(L.SIZE), skip).slice(0, 2).map((x) => `preset ${i + 1} ${x}`));
      if (b.ram[LXP15.setup - 0x8000 + 77] !== i || b.ram[LXP15.setup - 0x8000 + 78] !== 1) d.push(`preset ${i + 1}: Setup # ${b.ram[LXP15.setup - 0x8000 + 77]} / ${b.ram[LXP15.setup - 0x8000 + 78]}`);
    }
    for (const i of [0, 77, 127]) {
      send(sl.recall(0, i, ctx));
      const skip = moving(reg(i));
      skipped += skip.size ? 1 : 0;
      d.push(...diffs(reg(i), setup(L.SIZE), skip).slice(0, 2).map((x) => `register ${i + 1} ${x}`));
    }
    ok(`Play: ${n.length} ROM presets after a register was loaded (Preset, 2n 4C, another number first: the unit loads only on a change, 297 ms later; the setup equals the editor's preset, Setup # = n, 78 = 1; ${skipped} with an LFO-driven patch Offset not compared), registers 1, 78, 128 (6n 71)`, d);
  }

  // ------------------------------------------------------------------ live edits
  {
    const d = [];
    let n = 0, reads = 0;
    const data = Uint8Array.from(setup(L.SIZE));
    const ap = eff.params.find((p) => p.key === 'alg');
    for (const a of L.ALGS.map((x) => x.v)) {
      send(setParam(eff, data, ap, a, ctx));
      d.push(...diffs(data, setup(L.SIZE)).slice(0, 2).map((x) => `algorithm ${a}: ${x}`));
      for (const p of eff.params) {
        const v = view(p, data, ctx);
        if (v.hidden || !p.lxp || p.key === 'alg') continue;
        const [lo, hi] = ends(v);
        const vals = quick ? [lo, hi] : [lo, hi, v.options ? v.options[Math.floor(v.options.length / 2)][0] : Math.round((lo + hi) / 2)];
        for (const x of vals) {
          const out = setParam(eff, data, p, x, ctx);
          if (!out) continue;
          n++;
          for (const r of send(out)) { const got = eff.receive(r, data, ctx); if (got) { data.set(got); reads++; } } // the Offset read-backs
          const dd = diffs(data, setup(L.SIZE));
          if (dd.length) { d.push(`alg ${a} ${p.label} = ${x}: ${dd.slice(0, 2).join(' ')}`); data.set(setup(L.SIZE)); }
        }
      }
    }
    // the name box (nameField: the changed characters, as Name Edit sends them; the LCD's yen sign at 5Ch)
    api.data = eff.nameField.set(Uint8Array.from(data), 'Emu Check ¥!');
    api.send(eff.nameField.send(api.data, ctx, data));
    d.push(...diffs(api.data, setup(L.SIZE)).slice(0, 3).map((x) => `name ${x}`));
    if (eff.nameField.get(setup(L.SIZE)) !== 'Emu Check ¥!') d.push(`name ${L.nameOf(setup(L.SIZE))}`);
    d.push(...errors());
    ok(`live edits: ${n} parameter messages (every parameter of all five algorithms at both ends${quick ? '' : ' and the middle'}, each algorithm change first) with ${reads} patch Offsets read back (3n 65, the unit writes the patch output there) and Rename: the active setup equals the editor data after each (the unit mutes the Mix while it sets up the DSP for a new algorithm or Room Size and puts it back: nothing kept)`, d);
  }

  // ------------------------------------------------------------------ Send, Store into register, slots
  {
    const d = [];
    const send1 = eff.actions.find((x) => x.label === 'Send to the active setup');
    const store1 = eff.actions.find((x) => x.label === 'Store into register');
    const picks = L.ALGS.map((a) => L.PRESETS.findIndex((p) => parseInt(p[1].slice(0, 2), 16) === a.v));
    for (const [k, i] of picks.entries()) {
      const x = L.romPreset(i);
      x[3] = 0x55; L.setName(x, `SEND ${k}`);
      api.data = x;
      await send1.run(api);
      d.push(...diffs(x, setup(L.SIZE)).slice(0, 2).map((y) => `Send ${k} ${y}`));
      forms.push({ n: k === 0 ? 1 : 128 - k });
      await store1.run(api);
      d.push(...diffs(x, reg(k === 0 ? 0 : 127 - k)).slice(0, 2).map((y) => `Store ${k} ${y}`));
    }
    // slots: store (register dump), fetch (3n 61), recall (6n 71), scan
    const slots = [0, 1, 126, 127];
    for (const i of slots) {
      const x = L.romPreset((i * 7) % 128); L.setName(x, `SLOT ${i + 1}`);
      send(sl.store(0, i, ctx, x));
      d.push(...diffs(x, reg(i)).slice(0, 2).map((y) => `store ${i + 1} ${y}`));
      d.push(...diffs(x, await sl.fetch(api, 0, i)).slice(0, 2).map((y) => `fetch ${i + 1} ${y}`));
      for (const m of sl.recall(0, i, ctx)) exchange(b, m, { quiet: cyc(300) });
      d.push(...diffs(x, setup(L.SIZE)).slice(0, 2).map((y) => `recall ${i + 1} ${y}`));
    }
    const names = [];
    if (!quick) { await sl.scanBank(api, 0, (i, s) => { names[i] = s; }); for (let i = 0; i < 128; i++) if (names[i] !== L.nameOf(reg(i))) d.push(`scan ${i + 1}: ${names[i]}`); }
    ok(`Send to the active setup and Store into register (registers 1, 127, 126, 125, 124) for a preset of each algorithm; slots: store (register dump) into registers 1, 2, 127, 128, Edit reads each back (3n 61), Play loads it (6n 71)${quick ? '' : ', the names of all 128 registers read'}: all equal`, d);
  }

  // ------------------------------------------------------------------ the register number bug
  {
    const d = [];
    const x = L.romPreset(70); L.setName(x, 'AFTER 5n');
    const before = b.mem(LXP15.registers, L.ALL_SIZE);
    send(L.paramMessage(4, 50 * 128 + 3, 2)); // a 14-bit value with a high byte of 50 (Delay 2 in Dly/Rvb)
    send(L.registerMessage(9, x)); // as a plain dump: lands at 8000h + 67 x (9 + 256 x 50)
    const hit = []; const now = b.mem(LXP15.registers, L.ALL_SIZE);
    for (let i = 0; i < 128; i++) if (diffs(before.slice(i * L.SIZE, (i + 1) * L.SIZE), now.slice(i * L.SIZE, (i + 1) * L.SIZE)).length) hit.push(i + 1);
    if (!diffs(x, reg(9)).length || hit.join() !== '94,95') d.push(`plain dump: register 10 ${diffs(x, reg(9)).length ? 'not' : ''} written, changed ${hit.join(' ')}`);
    b.poke(LXP15.registers, before); // put the registers back
    send(L.paramMessage(4, 50 * 128 + 3, 2));
    send(sl.store(0, 9, ctx, x)); // the editor: Store (6n 70) first
    d.push(...diffs(x, reg(9)).slice(0, 2).map((y) => `editor store ${y}`));
    d.push(...diffs(before, b.mem(LXP15.registers, L.ALL_SIZE), new Set(Array.from({ length: L.SIZE }, (_, k) => 9 * L.SIZE + k))).slice(0, 2).map((y) => `others ${y}`));
    const m = L.parse(request(L.requestMessage(L.REQ.register, 9), (r) => L.parse(r)?.kind === 'register'));
    d.push(...diffs(x, m.data).slice(0, 2).map((y) => `read back ${y}`));
    ok('the v2.00 register number bug: after a 14-bit parameter message with a high byte of 50, a plain register dump for register 10 lands across registers 94 and 95 (the receiver keeps the high byte); the editor sends Store into the same register first (6n 70 clears it), so its dump lands in register 10, the others unchanged, and reads back equal', d);
  }

  // ------------------------------------------------------------------ Memory Protect
  {
    const d = [];
    const s = Uint8Array.from(await fetch(sys));
    const mp = sys.params.find((p) => p.key === 's82');
    send(setParam(sys, s, mp, 1, ctx));
    const before = b.mem(LXP15.registers, L.ALL_SIZE);
    const x = L.romPreset(9); L.setName(x, 'PROTECTED');
    send(sl.store(0, 3, ctx, x));
    send(L.storeMessage(4));
    d.push(...diffs(before, b.mem(LXP15.registers, L.ALL_SIZE)).slice(0, 2).map((y) => `stored while protected ${y}`));
    const all = Uint8Array.from(before); all.set(x, 5 * L.SIZE);
    send(L.allRegistersMessage(all), { quiet: cyc(3000) });
    d.push(...diffs(all, b.mem(LXP15.registers, L.ALL_SIZE)).slice(0, 2).map((y) => `all registers ${y}`));
    send(setParam(sys, s, mp, 0, ctx));
    ok('Memory Protect On: a register dump and Store (6n 70) are refused, the all-registers dump is taken (as the editor notes say); Off again', d);
  }

  // ------------------------------------------------------------------ settings
  {
    const d = [];
    let n = 0;
    const s = Uint8Array.from(await fetch(sys));
    const skip = new Set(['s79', 's82']); // the MIDI channel and Memory Protect: below and above
    for (const p of sys.params) {
      if (!p.lxp || p.readOnly || skip.has(p.key)) continue;
      for (const x of ends(view(p, s, ctx))) {
        const out = setParam(sys, s, p, x, ctx);
        if (!out) continue;
        n++;
        for (const r of send(out)) { const got = sys.receive(r); if (got) s.set(got); } // the read-backs the editor asks for
        const dd = diffs(s, setup());
        if (dd.length) { d.push(`${p.label} = ${x}: ${dd.slice(0, 3).join(' ')}`); s.set(setup()); }
      }
    }
    // the global patch Dest list follows the algorithm: the unit's own display routine for Dest (2133) for every algorithm
    ok(`settings: ${n} changes (every settings parameter at both ends, the global patch source of each destination too) with the editor's after() and read-backs: the setup and settings (0-124) equal the editor data after each (the loads, scans, SysEx Transmit selection, MapVal, Dest / Source side effects modelled)`, d);
  }

  // ------------------------------------------------------------------ MIDI channel
  {
    const d = [];
    const s = Uint8Array.from(await fetch(sys));
    const ch = sys.params.find((p) => p.key === 's79');
    send(setParam(sys, s, ch, 4, ctx));
    if (b.ram[LXP15.setup - 0x8000 + L.P.midiChannel] !== 4) d.push('channel not set');
    const other = send(L.requestMessage(L.REQ.setup, null, 0));
    if (other.length) d.push('answered on channel 1');
    ctx.channel = 4;
    if ((await fetch(sys))[L.P.midiChannel] !== 4) d.push('no answer on channel 5');
    send(setParam(sys, s, ch, 16, ctx));
    const omni = send(L.requestMessage(L.REQ.setup, null, 9)).map((x) => L.parse(x));
    if (omni.length !== 1 || omni[0].ch !== 0) d.push(`Omni: ${JSON.stringify(omni.map((x) => x?.ch))}`);
    ctx.channel = 0;
    send(setParam(sys, s, ch, 0, ctx));
    if (b.ram[LXP15.setup - 0x8000 + L.P.midiChannel] !== 0) d.push('channel 1 not set back');
    ok('MIDI channel: set to 5, a request on channel 1 is not answered, on channel 5 it is; Omni answers any channel (on channel 1, as 0n carries the channel bits of 16 & 15); back to 1', d);
  }

  // ------------------------------------------------------------------ program map and program changes
  {
    const d = [];
    const m = new Uint8Array(L.MAP_SIZE);
    for (let i = 0; i < 128; i++) writeParam(m, map.params[i], (i * 37 + 11) % 257);
    writeParam(m, map.params[0], 0); writeParam(m, map.params[1], 256); writeParam(m, map.params[2], 255); writeParam(m, map.params[3], 128);
    api.data = m;
    await map.actions[0].run(api);
    d.push(...diffs(m, mapRam()).slice(0, 3).map((x) => `map ${x}`));
    d.push(...diffs(m, await fetch(map)).slice(0, 3).map((x) => `map read ${x}`));
    const s = Uint8Array.from(await fetch(sys));
    const pc = sys.params.find((p) => p.key === 's96');
    const play = (n) => exchange(b, [0xc0, n], { quiet: cyc(300) });
    const cases = [[0, 7, null], [1, 7, ['preset', 7]], [2, 9, ['register', 9]], [3, 0, ['register', 0]], [3, 2, ['preset', 127]], [3, 3, ['preset', 0]], [3, 1, null]];
    for (const [mode, prog, want] of cases) {
      for (const r of send(setParam(sys, s, pc, mode, ctx))) { const got = sys.receive(r); if (got) s.set(got); }
      exchange(b, L.loadMessage(20), { quiet: cyc(300) });
      const before = setup(L.SIZE);
      play(prog);
      const got = setup(L.SIZE);
      const expect = !want ? before : want[0] === 'preset' ? L.romPreset(want[1]) : reg(want[1]);
      const dd = diffs(expect, got);
      if (dd.length) d.push(`PgmChg ${mode} program ${prog + 1}: ${dd.slice(0, 2).join(' ')}`);
    }
    for (const r of send(setParam(sys, s, pc, 0, ctx))) { const got = sys.receive(r); if (got) s.set(got); }
    ok('program map: every entry written (Reg, Pre, OFF at both ends) by Send to the LXP-15, in the RAM and read back equal; program changes with PgmChg OFF (nothing), PRE (preset n), REG (register n) and the map (register 1, preset 128, preset 1, OFF)', d);
  }

  // ------------------------------------------------------------------ the setup dump cannot be sent back
  {
    const d = [];
    const before = setup();
    const x = Uint8Array.from(before); L.setName(x, 'SETUP DUMP');
    send(L.setupDumpMessage(x));
    d.push(...diffs(before, setup()).slice(0, 3));
    ok('a setup dump (0n 7D, as the unit sends it) is not taken by the v2.00 receiver (it wants a count of 81h, a status byte): the editor sends parameter messages instead', d);
  }

  // ------------------------------------------------------------------ complete dump, send back
  {
    const steps = fullDumpSteps(def);
    const d = [];
    if (steps?.length !== 3) d.push(`${steps?.length} steps`);
    const dump = () => (steps || []).flatMap((st) => send(st.bytes(ctx), { quiet: cyc(st.quiet ?? 2000) }).filter((x) => L.isLxp(x)));
    // a unit with something in every part: registers, map, settings
    send(sl.store(0, 30, ctx, L.romPreset(40)));
    const s = Uint8Array.from(await fetch(sys));
    for (const [k, v] of [['s69', 5], ['s80', 2], ['s84', 3], ['s85', 9], ['s74', 33], ['s87', 60], ['g5', 12], ['s96', 4], ['s94', 140]]) for (const r of send(setParam(sys, s, sys.params.find((p) => p.key === k), v, ctx))) { const got = sys.receive(r); if (got) s.set(got); }
    for (const m of sl.recall(0, 30, ctx)) exchange(b, m, { quiet: cyc(300) });
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const objOf = (k) => def.objects.find((o) => o.key === k);
    const unparsed = items.filter((it) => it.object && !objOf(it.object).fromSyx(it.msgs));
    d.push(...unparsed.map((it) => `unparsed ${it.label}`));
    // change the unit, then send the dump back
    send(sl.store(0, 30, ctx, L.romPreset(41)));
    send(L.mapMessage(new Uint8Array(L.MAP_SIZE)));
    for (const m of sl.recall(1, 3, ctx)) exchange(b, m, { quiet: cyc(300) });
    for (const [k, v] of [['s69', 9], ['s84', 1], ['s74', 2], ['s86', 5], ['s96', 0]]) send(setParam(sys, s, sys.params.find((p) => p.key === k), v, ctx));
    const sent = sendBack(first);
    exchange(b, [], { quiet: cyc(1500) });
    const second = dump();
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    // compared as data; the Offset of a patch the LFO drives moves all the time (not compared, nor the checksum then)
    let skippedOffsets = 0;
    first.forEach((x, i) => {
      const y = second[i], mx = L.parse(x), my = y && L.parse(y);
      const skip = mx?.kind === 'setup' ? moving(mx.data) : new Set();
      skippedOffsets += skip.size / 2;
      const dd = my ? [...diffs(mx.data, my.data, skip), ...(skip.size || my.ok ? [] : ['checksum'])] : ['missing'];
      if (dd.length) d.push(`${mx.kind}: ${dd.slice(0, 4).join(' ')}`);
    });
    d.push(...errors());
    // the global patch back to Off (it would set parameters from the controllers below)
    { const s2 = Uint8Array.from(await fetch(sys)); send(setParam(sys, s2, sys.params.find((q) => q.key === 's80'), 0, ctx)); }
    ok(`complete dump: ${first.length} messages (all registers, map, setup), ${items.length} library items each parsed by its object; after changes to a register, the map, the setup and settings it is sent back (${sent.length} messages: the setup as parameter messages, rewriteOnSend) at the librarian's pace, and a second dump equals the first byte for byte (${skippedOffsets} LFO-driven patch Offset not compared)`, d);
  }

  // ------------------------------------------------------------------ the global patch (PAGE 13) sets parameters itself
  {
    const d = [];
    const s = Uint8Array.from(await fetch(sys));
    const set = (k, v) => { for (const r of send(setParam(sys, s, sys.params.find((q) => q.key === k), v, ctx))) { const got = sys.receive(r, s, ctx); if (got) s.set(got); } };
    const sim = def.simulate();
    sim.state.setup.set(setup(129)); sim.state.registers = Array.from({ length: 128 }, (_, i) => reg(i));
    const both = (m) => { send(m); sim.handle(Uint8Array.from(m)); };
    const cmp = (what) => d.push(...diffs(sim.state.setup.slice(0, L.SIZE), setup(L.SIZE), moving(setup(L.SIZE))).slice(0, 2).map((x) => `${what} ${x}`));
    for (const [mode, label] of [[1, 'Delayed'], [2, 'Immed']]) {
      set('s80', mode); set('s84', 3); set('s85', 9); set('s84', 12); set('s85', 1);
      sim.state.setup.set(setup(129));
      both([0xb0, 9, 50 + mode]); cmp(`${label} CC 9`);
      both([0xb0, 1, 100 + mode]); cmp(`${label} CC 1`);
      if (b.ram[LXP15.setup - 0x8000 + 3] !== 50 + mode || b.ram[LXP15.setup - 0x8000 + 12] !== 100 + mode) d.push(`${label}: not set`);
      both(L.loadMessage(2)); cmp(`${label} load`);
    }
    set('s80', 0); set('s85', 127); set('s84', 3); set('s85', 127);
    ok('global patch (PAGE 13): Mode Delayed and Immed, Gldfbk on controller 9 and Decay on controller 1: a controller sets its parameter in the active setup, and Immed sets them again when a register loads; the editor simulator does the same (the Setup page shows it after Get); Mode Off again', d);
  }

  // ------------------------------------------------------------------ pacing
  {
    const d = [];
    const xs = Array.from({ length: quick ? 16 : 128 }, (_, i) => { const x = L.romPreset((i * 5 + 3) % 128); L.setName(x, `PACE ${i}`); return x; });
    for (const [i, x] of xs.entries()) sendBack(sl.store(0, i, ctx, x));
    exchange(b, [], { quiet: cyc(500) });
    xs.forEach((x, i) => d.push(...diffs(x, reg(i)).slice(0, 1).map((y) => `register ${i + 1} ${y}`)));
    const data = Uint8Array.from(setup(L.SIZE));
    // (the patch edits that read their Offset back are left out: a reply that comes after the next Offset edit would put the old
    // value back in the editor; one knob at a time, as on the page, they are checked above)
    const ps = eff.params.filter((p) => p.lxp && !p.send && !view(p, data, ctx).hidden && p.key !== 'alg');
    const trail = [];
    for (let k = 0; k < (quick ? 60 : 300); k++) {
      const p = ps[k % ps.length];
      const pv = view(p, data, ctx);
      const [lo, hi] = ends(pv);
      const v = pv.options ? pv.options[(k * 7919) % pv.options.length][0] : lo + ((k * 7919) % (hi - lo + 1)); // values the page offers
      trail.push(`${p.label}=${v}`);
      for (const r of send(setParam(eff, data, p, v, ctx) || [], { paced: true })) { const got = eff.receive(r, data, ctx); if (got) data.set(got); }
    }
    for (const r of exchange(b, [], { quiet: cyc(500) })) { const got = eff.receive(r, data, ctx); if (got) data.set(got); }
    const bd = diffs(data, setup(L.SIZE), moving(data));
    if (process.env.LXP_DEBUG && bd.length) console.log('burst', bd, 'alg', data[0], trail.join(', '));
    d.push(...bd.slice(0, 3).map((y) => `burst ${y}`));
    // Play, then at once an edit, a store and another Play (the editor's pace: minGap + gapAfter)
    for (const i of [5, 6]) {
      send(sl.recall(1, i, ctx), { paced: true });
      const x = Uint8Array.from(L.romPreset(i));
      const p = eff.params.find((q) => q.lxp?.a === x[0] && q.lxp.p === 12) || eff.params.find((q) => q.lxp?.a === x[0] && q.lxp.form === 1 && q.lxp.p > 0 && q.lxp.p < 27);
      send(setParam(eff, x, p, ends(view(p, x, ctx))[1], ctx), { paced: true });
      send(sl.store(0, 100 + i, ctx, L.romPreset(i + 50)), { paced: true });
      send(L.storeMessage(110 + i), { paced: true });
      exchange(b, [], { quiet: cyc(500) });
      d.push(...diffs(x, setup(L.SIZE), moving(x)).slice(0, 2).map((y) => `play ${i + 1} then edit ${y}`));
      d.push(...diffs(L.romPreset(i + 50), reg(100 + i)).slice(0, 2).map((y) => `play ${i + 1} then store ${y}`));
      d.push(...diffs(x, reg(110 + i), moving(x)).slice(0, 2).map((y) => `play ${i + 1} then Store ${y}`));
    }
    d.push(...errors());
    if (b.missedTicks !== missed0) d.push(`${b.missedTicks - missed0} timer interrupts missed`);
    ok(`pacing (def.gapAfter: 1 s after Preset / Registr / Setup #, 0.65 s after a register load, 0.6 s after an algorithm, 0.45 s after Room Size, a dump's wire time + 20 ms): ${xs.length} register dumps back to back at the librarian's pace, ${quick ? 60 : 300} live edits ${def.minGap} ms apart, Play followed at once by an edit, a register dump and Store: all taken, no 8251 overrun or receive error, no timer interrupt lost`, d);
  }
  ok('no bus access outside the board model', [...b.unknown.keys()].slice(0, 6));
}

// ======================================================================== LXP-1
/** The MRC's LXP-1 module as the MRC itself walks it: algorithms (0060h), pages and parameter records. */
function mrcLxp1(m) {
  const algs = [];
  for (let i = 0; i < 8; i++) {
    const r = m.w(0x60 + 2 * i);
    const pages = [];
    for (let p = 0; p < m.read(r + 3); p++) {
      const pg = m.w(m.w(r + 4) + 2 * p);
      const label = m.cstr(m.w(pg));
      const recs = [];
      for (let k = 0; k < 10; k++) {
        const rec = m.w(pg + 2 + 2 * k);
        if (!rec) continue;
        const b = Array.from({ length: 8 }, (_, j) => m.read(rec + j));
        recs.push({ name: label.slice(6 * k, 6 * k + 6).trim(), slot: b[0], steps: b[1], send: { 0x10a0: 'a', 0x1112: 'b' }[b[2] | (b[3] << 8)], w: b[4], disp: b[5] | (b[6] << 8), arg: b[7] });
      }
      pages.push({ label, recs });
    }
    algs.push({ mrc: i, name: m.cstr(m.w(r)).trim(), v: m.read(r + 2), pages });
  }
  return algs;
}
/** The MRC's LXP-1 patch page (067Bh) for patch k with Src s, Dest t, Scale c in algorithm (MRC index) i: [src, dest, scale]. */
function mrcPatch1(m, i, k, s, t, c) {
  const rec = new Uint8Array(29);
  rec.set([0x42, 0x69, 0x67, 0x20, 0x48, 0x61, 0x6c, 0x6c], 0); rec.fill(0x7f, 17, 25);
  rec[8] = i; rec[17 + k] = s; rec[21 + k] = t; rec[25 + k] = c;
  rec.forEach((v, j) => m.write(0xe000 + j, v));
  m.write(0xf7e2, 0x00); m.write(0xf7e3, 0xe0); m.write(0xf7e4, k + 1);
  const l2 = m.screen(0x067b)[1];
  return [l2.slice(0, 12).trim(), l2.slice(12, 18).trim(), l2.slice(18, 24).trim()];
}

async function lxp1Plan(b, def, ok, { quick }) {
  const L = await import('../../../js/devices/defs/lexicon-lxp1.js');
  const { Mrc, mrcPresent } = await import('./mrc.mjs');
  const U = b.u;
  const ctx = { channel: 0 };
  const { api, send, request, fetch, forms, sendBack, cyc } = harness(b, def, ctx);
  api.g = { get channel() { return ctx.channel; }, set channel(c) { ctx.channel = c; } };
  const eff = def.objects.find((o) => o.key === 'effect');
  const sl = eff.slots;
  const SZ = L.SIZE;
  // the active setup in RAM (59 bytes: algorithm, eleven words, name, patches, work bytes) in register form (49 bytes)
  const setup = () => { const s = b.mem(U.setup, 59); return Uint8Array.from([...s.slice(0, 21), ...s.slice(23, 51)]); };
  const reg = (n) => b.mem(U.registers + SZ * n, SZ);
  const errors = () => [...(b.uart.overruns ? [`${b.uart.overruns} overruns`] : []), ...(b.uart.rxLost ? [`${b.uart.rxLost} bytes lost`] : [])];
  const presetOf = (a) => Math.max(0, L.PRESETS.findIndex((p) => parseInt(p[1].slice(0, 2), 16) === a));
  const applyReplies = (msgs, data) => { for (const r of msgs) { const got = eff.receive(r, data, ctx); if (got) data.set(got); } };
  const missed0 = b.missedTicks;
  const sim = def.simulate();
  const simSync = () => { sim.state.setup.set(setup()); sim.state.registers = Array.from({ length: 128 }, (_, i) => reg(i)); sim.state.channel = ctx.channel; };

  // ------------------------------------------------------------------ power-up
  {
    const d = [];
    const want = ['ROM checksum', 'RAM test', 'Interrupt Test'];
    if (want.some((t, i) => b.powerUp[i] !== t) || b.powerUp.length !== 3) d.push(`power-up ${b.powerUp.join(', ')}`);
    if (b.mem(U.registers, L.ALL_SIZE).some((x) => x)) d.push('registers not empty');
    if (b.ram[U.channel - 0x8000] !== 0) d.push('channel');
    ok(`power-up from reset with empty RAM: the firmware's own tests pass (${want.join(', ')} at ${(b.clock / b.tickT).toFixed(1)} Hz and ${b.mhz} MHz: 945 T-states between interrupts, the test window is 885-1190), the main loop runs; the registers stay empty (zeros: the unit has no factory fill), MIDI channel 1`, d);
  }

  // ------------------------------------------------------------------ the MRC module against the editor's tables
  const mrc = mrcPresent() ? new Mrc() : null;
  const MA = mrc ? mrcLxp1(mrc) : [];
  {
    const d = [];
    if (!mrc) d.push('MRC EPROMs missing');
    else {
      if (mrc.cstr(0x3b) !== 'LXP-1') d.push('not the LXP-1 module');
      for (const ma of MA) {
        const a = L.ALGS.find((x) => x.v === ma.v);
        if (!a || a.name !== ma.name || a.mrc !== ma.mrc) { d.push(`algorithm ${ma.name}`); continue; }
        ma.pages.forEach((pg, pi) => pg.recs.forEach((r) => {
          const it = a.pages[pi]?.items.find((x) => x.slot === r.slot);
          if (!it || it.name !== r.name || it.w !== r.w || it.steps !== r.steps || it.send !== r.send) d.push(`${ma.name} page ${pi + 1} ${r.name}`);
        }));
      }
    }
    ok(`the MRC v4.00 LXP-1 module (U102 bank A, walked as the MRC walks it: algorithm page 0060h, page records, parameter records) has the editor's algorithms, page names, MRC slots, words, steps and send forms (${MA.reduce((n, a) => n + a.pages.reduce((k, p) => k + p.recs.length, 0), 0)} faders)`, d);
  }

  // ------------------------------------------------------------------ requests
  {
    const d = [];
    const reqs = def.requests || [];
    if (reqs.length !== 2) d.push(`${reqs.length} def.requests`);
    exchange(b, L.setupMessage(L.romPreset(1)), { quiet: cyc(900) });
    for (const r of reqs) {
      const got = send(r.bytes(ctx), { quiet: cyc(4000) }).map((x) => L.parse(x)).filter(Boolean);
      if (got.length !== 1 || !got[0].ok) { d.push(`${r.label}: ${got.length} answers`); continue; }
      const ram = got[0].kind === 'all' ? b.mem(U.registers, L.ALL_SIZE) : setup();
      d.push(...diffs(ram, got[0].data).slice(0, 3).map((x) => `${r.label} ${x}`));
    }
    for (const n of [0, 1, 64, 127]) {
      const m = L.parse(request(L.requestMessage(L.REQ.register, n), (x) => L.parse(x)?.kind === 'register'));
      if (m.n !== n || !m.ok) d.push(`register ${n}`); else d.push(...diffs(reg(n), m.data).slice(0, 2));
    }
    const s = setup();
    for (const [p, want] of [[0, L.wordOf(s, 0)], [5, L.wordOf(s, 5)], [9, L.wordOf(s, 9)], [0x20, s[L.NAME_AT]], [0x2f, s[L.NAME_AT + 15]], [0x30, s[L.SRC_AT]], [0x3b, s[L.SCALE_AT + 3]]]) {
      for (const [req, form] of [[L.REQ.param, 2], [L.REQ.param16, 5]]) {
        const m = L.parse(request(L.requestMessage(req, p), (x) => L.parse(x)?.kind === 'param'));
        if (m.p !== p || m.form !== form || m.v !== want) d.push(`param ${p.toString(16)} (${form}n): ${JSON.stringify(m)}`);
      }
    }
    d.push(...diffs(setup(), await fetch(eff)).slice(0, 3).map((x) => `Get ${x}`));
    ok(`requests: ${reqs.map((r) => r.label).join(', ')} (def.requests, the complete dump) each answered once with what the RAM holds; registers 1, 2, 65, 128 (3n 61); words 0, 5, 9, name characters 1 and 16, patch Src 1 and Scale 4 in both forms (3n 62 as 2n, 3n 65 as 5n); Get equals the RAM`, d);
  }

  // ------------------------------------------------------------------ ROM presets played, register loads and the load rule
  {
    const d = [];
    for (let i = 0; i < L.PRESETS.length; i++) {
      for (const before of [L.romPreset(i)[0] === 1 ? 2 : 1, L.romPreset(i)[0]]) { // from another algorithm and from the same one
        exchange(b, L.paramMessage(L.PP.alg, before), { quiet: cyc(500) });
        send(sl.recall(1, i, ctx));
        const want = L.unitLoad(L.presetData(i));
        d.push(...diffs(want, setup()).slice(0, 2).map((x) => `preset ${i + 1} after algorithm ${before}: ${x}`));
      }
    }
    // the load rule (what the editor's simulator models): a register load over the same algorithm makes the linked words follow
    const n = quick ? [12, 13, 14, 15] : Array.from({ length: 16 }, (_, i) => i);
    for (const i of n) {
      send(sl.store(0, 20 + i, ctx, L.romPreset(i)));
      for (const first of [L.romPreset(i)[0] === 1 ? 2 : 1, L.romPreset(i)[0]]) {
        send(L.loadMessages(L.romPreset(presetOf(first)))); simSync();
        for (const m of [L.loadMessage(20 + i), [0xc0, 20 + i]]) {
          send(m); sim.handle(Uint8Array.from(m));
          d.push(...diffs(sim.state.setup, setup()).slice(0, 2).map((x) => `register ${21 + i} (${m[0] === 0xc0 ? 'program change' : '6n 71'}) after algorithm ${first}: ${x}`));
        }
      }
    }
    ok(`Play: the ${L.PRESETS.length} ROM presets (sent over another algorithm: 41h, then the setup dump) from a setup of another algorithm and of the same one: the active setup equals the preset as the unit's own preset selector loads it (patches cleared: Dest FFh; CHORUS 2: TUNE from word 1, as every CHORUS 2 load makes it); register loads (6n 71) and program changes over another algorithm and over the same one equal the editor's simulator (routine A only: the words stay as stored, CHORUS 2 TUNE from word 1)`, d);
  }

  // ------------------------------------------------------------------ live edits
  {
    const d = [];
    let n = 0, reads = 0;
    const data = setup();
    const ap = eff.params.find((p) => p.key === 'alg');
    for (const a of L.ALGS.map((x) => x.v)) {
      for (const r of send(setParam(eff, data, ap, a, ctx))) { const got = eff.receive(r, data, ctx); if (got) data.set(got); }
      d.push(...diffs(data, setup()).slice(0, 2).map((x) => `algorithm ${a}: ${x}`));
      data.set(setup());
      for (const p of eff.params) {
        const v = view(p, data, ctx);
        if (v.hidden || !p.lxp || p.key === 'alg') continue;
        const [lo, hi] = ends(v);
        const vals = quick ? [lo, hi] : [lo, hi, v.options ? v.options[Math.floor(v.options.length / 2)][0] : 0x8000];
        for (const x of vals) {
          const out = setParam(eff, data, p, x, ctx);
          if (!out) continue;
          n++;
          for (const r of send(out)) { const got = eff.receive(r, data, ctx); if (got) { data.set(got); reads++; } }
          const dd = diffs(data, setup());
          if (dd.length) { d.push(`alg ${a} ${p.label} = ${x}: ${dd.slice(0, 2).join(' ')}`); data.set(setup()); }
        }
      }
    }
    // the name box: the changed characters as parameter messages
    { const before = Uint8Array.from(setup()); api.data = eff.nameField.set(Uint8Array.from(before), 'Emu Check ~!'); api.send(eff.nameField.send(api.data, ctx, before)); }
    d.push(...diffs(api.data, setup()).slice(0, 3).map((x) => `name ${x}`));
    if (L.nameOf(setup()) !== 'Emu Check ~!') d.push(`name ${L.nameOf(setup())}`);
    d.push(...errors());
    ok(`live edits: ${n} parameter messages (every page fader of all eight algorithms, the ten words, the patches at both ends${quick ? '' : ' and the middle'}, each algorithm change first) with ${reads} linked words read back (3n 65): the active setup equals the editor data after each; Rename sends the characters (5n 20h-2Fh) and the unit keeps them`, d);
  }

  // ------------------------------------------------------------------ the linked words: every value
  {
    const d = [];
    let n = 0;
    const step = quick ? 0x400 : 0x40;
    for (const [a, links] of Object.entries(L.LINKS)) {
      send(L.loadMessages(L.romPreset(presetOf(Number(a)))));
      for (const src of Object.keys(links).map(Number)) {
        const p = eff.params.find((q) => q.key === `w${src}`);
        const data = setup();
        for (let v = 0; v <= 0x10000; v += step) {
          const x = Math.min(v, 0xffff);
          const out = setParam(eff, data, p, x, ctx);
          if (!out) continue;
          n++;
          applyReplies(send(out), data);
          const model = L.applyLinks(setup(), src); // the editor's model of what the unit wrote
          const dd = [...diffs(data, setup()), ...diffs(model, setup()).map((y) => `model ${y}`)];
          if (dd.length) { d.push(`alg ${a} word ${src} = ${x.toString(16)}: ${dd.slice(0, 2).join(' ')}`); data.set(setup()); }
        }
      }
    }
    ok(`the words the unit sets from others (CHORUS 1 -FDBK: RFDBK and LFDBK, DELAY 2 +FDBK: FDBK, INVERSE and GATE word 1: PDLY, DELAY 1 word 0: FDBK3, CHORUS 2 word 1: TUNE): ${n} source values 0000h-FFFFh every ${step.toString(16)}h, the editor's model (applyLinks) and its read-back equal the RAM`, d);
  }

  // ------------------------------------------------------------------ the patches move the linked words (controllers)
  {
    const d = [];
    for (const [a, src, scale] of [[3, 0, 0x40], [4, 0, 0x20], [8, 0, 0x7f], [5, 1, 0x40], [6, 1, 0xc0], [7, 1, 0x80]]) {
      const x = L.romPreset(presetOf(a));
      x[L.SRC_AT] = 1; x[L.DEST_AT] = src; x[L.SCALE_AT] = scale;
      x[L.SRC_AT + 1] = 0x20; x[L.DEST_AT + 1] = src; x[L.SCALE_AT + 1] = 0x10; // controller 64 too
      send(L.loadMessages(x)); simSync();
      for (const m of [[0xb0, 1, 32], [0xb0, 64, 127], [0xb0, 1, 127], [0xb0, 1, 0], [0xb0, 64, 0]]) {
        exchange(b, m, { quiet: cyc(100) }); sim.handle(Uint8Array.from(m));
        d.push(...diffs(sim.state.setup, setup()).slice(0, 2).map((y) => `alg ${a} scale ${scale.toString(16)} CC ${m[1]} = ${m[2]}: ${y}`));
      }
    }
    ok('the patches move the linked words: a controller patched to a source word (Scale +200 % to -200 %, two patches at once) makes the unit write the words it sets from the word plus the patch outputs; the editor simulator does the same (the Setup page shows it after Get)', d);
  }

  // ------------------------------------------------------------------ Send, Store into register, slots
  {
    const d = [];
    const send1 = eff.sendAll;
    const store1 = eff.actions.find((x) => x.label === 'Store into register');
    for (const [k, a] of L.ALGS.map((x) => x.v).entries()) {
      for (const same of [false, true]) {
        const x = L.romPreset(presetOf(a));
        L.setWord(x, 3, 0x9a40 + k); L.setName(x, `SEND ${k}${same ? 's' : ''}`);
        send(L.loadMessages(L.romPreset(same ? presetOf(a) : presetOf(a === 1 ? 2 : 1))));
        const data = Uint8Array.from(x);
        applyReplies(send(send1.build(data, ctx)), data);
        const want = L.unitLoad(Uint8Array.from(x));
        d.push(...diffs(want, setup()).slice(0, 2).map((y) => `Send ${a}${same ? ' (same algorithm)' : ''} ${y}`));
        d.push(...diffs(data, setup()).slice(0, 2).map((y) => `Send ${a} read back ${y}`));
        const r = k === 0 ? 0 : 127 - k;
        api.data = Uint8Array.from(x);
        forms.push({ n: r + 1 });
        api.send = (out) => applyReplies(send(out), api.data);
        await store1.run(api);
        api.send = (out) => send(out);
        d.push(...diffs(want, reg(r)).slice(0, 2).map((y) => `Store ${a} ${y}`));
        d.push(...diffs(reg(r), api.data).slice(0, 2).map((y) => `Store ${a} read back ${y}`));
      }
    }
    const slots = [0, 1, 126, 127];
    for (const i of slots) {
      const x = L.romPreset((i * 7) % 16); L.setName(x, `SLOT ${i + 1}`); L.setWord(x, 9, 0x8123 + i);
      send(sl.store(0, i, ctx, x));
      d.push(...diffs(x, reg(i)).slice(0, 2).map((y) => `store ${i + 1} ${y}`));
      d.push(...diffs(x, await sl.fetch(api, 0, i)).slice(0, 2).map((y) => `fetch ${i + 1} ${y}`));
      simSync(); for (const m of sl.recall(0, i, ctx)) { send(m); sim.handle(Uint8Array.from(m)); }
      d.push(...diffs(sim.state.setup, setup()).slice(0, 2).map((y) => `recall ${i + 1} ${y}`));
    }
    const names = [];
    if (!quick) { await sl.scanBank(api, 0, (i, s) => { names[i] = s; }); for (let i = 0; i < 128; i++) if (names[i] !== L.nameOf(reg(i))) d.push(`scan ${i + 1}: ${names[i]}`); }
    ok(`Send to the active setup (41h to another algorithm, the setup dump, read back) and Store into register (the same, 6n 70, read back) for a setup of each algorithm, over a setup of another algorithm and of the same one: the unit keeps every value as sent (CHORUS 2: TUNE from word 1) and the editor shows what it keeps; slots: store (register dump) into registers 1, 2, 127, 128, Edit reads each back (3n 61), Play loads it (6n 71, as the simulator)${quick ? '' : ', the names of all 128 registers read'}`, d);
  }

  // ------------------------------------------------------------------ the button: channel learning and the store by program change
  {
    const d = [];
    // Teach the MIDI channel: the button held, a request on channel 7
    b.buttons.add('button'); exchange(b, [], { quiet: cyc(100) });
    forms.push({ ch: 7 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    if (b.ram[U.channel - 0x8000] !== 6 || ctx.channel !== 6) d.push(`teach: unit ${b.ram[U.channel - 0x8000] + 1}, editor ${ctx.channel + 1}`);
    // a program change while the button is held stores the active setup into that register
    const before = setup();
    exchange(b, [0xc6, 40], { quiet: cyc(300) });
    d.push(...diffs(before, reg(40)).slice(0, 2).map((y) => `button + program change ${y}`));
    b.buttons.delete('button'); exchange(b, [], { quiet: cyc(100) });
    // the old channel is not answered, the new one is; Find from the wrong channel
    if (send(L.requestMessage(L.REQ.setup, null, 0)).length) d.push('answered on channel 1');
    if (send(L.requestMessage(L.REQ.setup, null, 6)).length !== 1) d.push('no answer on channel 7');
    ctx.channel = 0;
    await eff.actions.find((x) => x.label === 'Find the MIDI channel').run(api);
    if (ctx.channel !== 6) d.push(`find: ${ctx.channel + 1}`);
    // Teach without the button: nothing changes
    forms.push({ ch: 3 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    if (b.ram[U.channel - 0x8000] !== 6 || ctx.channel !== 6) d.push('teach without the button changed the channel');
    // back to channel 1
    b.buttons.add('button'); exchange(b, [], { quiet: cyc(100) });
    forms.push({ ch: 1 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    b.buttons.delete('button'); exchange(b, [], { quiet: cyc(100) });
    if (b.ram[U.channel - 0x8000] !== 0 || ctx.channel !== 0) d.push('back to channel 1');
    ok('MIDI channel: Teach the MIDI channel with the button held (a request on the new channel: the unit takes it, 02B9) sets channel 7 on the unit and in the editor; a program change with the button held stores the active setup into that register (0287); the old channel is not answered; Find the MIDI channel (a request on each channel) finds 7; Teach without the button changes nothing; back to 1', d);
  }

  // ------------------------------------------------------------------ the knobs on the unit
  {
    const d = [];
    const data = setup();
    for (const a of [1, 8, 4, 3]) {
      send(L.loadMessages(L.romPreset(presetOf(a)))); data.set(setup());
      for (const [k, v] of [[1, 5], [2, 9], [1, 15], [2, 0]]) {
        b.sw[k] = v;
        for (const r of exchange(b, [], { quiet: cyc(300) })) { const got = eff.receive(r, data, ctx); if (got) data.set(got); }
        d.push(...diffs(data, setup()).slice(0, 2).map((y) => `alg ${a} knob ${k + 1} = ${v}: ${y}`));
      }
    }
    // the preset selector: the unit sends 2n 40 (the program); the editor reads the setup again (Get)
    b.sw[0] = 3;
    const sent = exchange(b, [], { quiet: cyc(300) }).map((x) => L.parse(x));
    if (sent.length !== 1 || sent[0]?.p !== 0x40 || sent[0].v !== 0x83) d.push(`preset selector sent ${JSON.stringify(sent)}`);
    d.push(...diffs(L.presetData(3), setup()).slice(0, 2).map((y) => `preset 4 ${y}`));
    d.push(...diffs(setup(), await fetch(eff)).slice(0, 2).map((y) => `Get ${y}`));
    b.sw = [0, 0, 0]; exchange(b, [], { quiet: cyc(300) });
    ok('the knobs on the unit: the two adjust knobs set words 0 and 1 (8000h + 400h a position) and send them (2n): the editor takes each (with the words they set in DELAY 1 / DELAY 2 / CHORUS 1) and equals the RAM; the preset selector loads ROM preset n as the preset copy of the editor (patches cleared) and sends 2n 40 (80h + n): Get reads it', d);
  }

  // ------------------------------------------------------------------ the MRC texts for the values the unit holds
  {
    const d = [];
    let n = 0;
    if (!mrc) d.push('MRC EPROMs missing');
    for (const ma of MA) {
      if (!mrc) break;
      const a = L.ALGS.find((x) => x.v === ma.v);
      send(L.loadMessages(L.romPreset(presetOf(a.v))));
      const data = setup();
      for (const [pi, pg] of ma.pages.entries()) for (const r of pg.recs) {
        const p = eff.params.find((q) => q.key === `a${a.v}w${r.w}`);
        const steps = quick ? [0, 1, Math.floor(r.steps / 2), r.steps - 1] : Array.from({ length: r.steps }, (_, v) => v);
        for (const v of steps) {
          const x = L.stepWord(a.pages[pi].items.find((it) => it.slot === r.slot), v);
          const out = setParam(eff, data, p, x, ctx);
          if (out) applyReplies(send(out), data);
          const w = L.wordOf(setup(), r.w); // the unit's word, back to the MRC fader step
          const it = a.pages[pi].items.find((q) => q.slot === r.slot);
          const st = L.stepOf(it, w);
          const shown = mrc.display(r.disp, st, r.steps, r.arg);
          const t = view(p, setup(), ctx).options.find(([o]) => o === w)?.[1];
          n++;
          if (st !== v || shown !== t) d.push(`${ma.name} ${r.name} step ${v}: unit ${w.toString(16)} MRC "${shown}" editor "${t}"`);
        }
      }
      // the patch page: Src, Dest and Scale as the unit holds them
      const vals = quick ? [[0, 0, 0], [0x45, 10, 0x80], [0x7f, 0x7f, 0xff]] : [...L.SRC.map(([v]) => [v, v % 11, v * 2 + 1]), ...Array.from({ length: 11 }, (_, t) => [3, t, t * 23]), [0x7f, 0x7f, 0x7f]];
      for (const [k, [s, t, c]] of vals.entries()) {
        const pk = k % 4;
        for (const [key, v] of [[`src${pk}`, s], [`a${a.v}dest${pk}`, t], [`scale${pk}`, c]]) { const out = setParam(eff, data, eff.params.find((q) => q.key === key), v, ctx); if (out) send(out); }
        const u = setup();
        const shown = mrcPatch1(mrc, ma.mrc, pk, u[L.SRC_AT + pk], u[L.DEST_AT + pk], u[L.SCALE_AT + pk]);
        const text = (key) => { const p = view(eff.params.find((q) => q.key === key), u, ctx); return p.options.find(([o]) => o === readParam(u, p))?.[1]; };
        const mine = [text(`src${pk}`).replace(/ \(top of the MRC fader\)$/, ''), text(`a${a.v}dest${pk}`), text(`scale${pk}`)];
        n += 3;
        if (shown.join('|') !== mine.join('|')) d.push(`${ma.name} patch ${pk + 1} ${s}/${t}/${c}: MRC ${shown.join('|')} editor ${mine.join('|')}`);
      }
    }
    ok(`texts: ${n} values set through the editor and read from the unit's RAM, shown by the MRC's own routines (each fader's display routine for the step of the unit's word; the patch page 067Bh for the unit's Src, Dest and Scale): equal to the editor's texts`, d);
  }

  // ------------------------------------------------------------------ complete dump, send back
  {
    const steps = fullDumpSteps(def);
    const d = [];
    if (steps?.length !== 2) d.push(`${steps?.length} steps`);
    const dump = () => (steps || []).flatMap((st) => send(st.bytes(ctx), { quiet: cyc(st.quiet ?? 2000) }).filter((x) => L.isLxp(x)));
    for (let i = 0; i < 16; i++) send(sl.store(0, 100 + i, ctx, L.romPreset(i)));
    send(L.loadMessages(L.romPreset(14)));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    const unparsed = items.filter((it) => it.object && !eff.fromSyx(it.msgs));
    d.push(...unparsed.map((it) => `unparsed ${it.label}`));
    // change the unit, then send the dump back
    for (let i = 0; i < 6; i++) send(sl.store(0, 100 + i, ctx, L.romPreset(15 - i)));
    send(L.loadMessages(L.romPreset(3)));
    const sent = sendBack(first);
    exchange(b, [], { quiet: cyc(1500) });
    const second = dump();
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => {
      const mx = L.parse(x), my = second[i] && L.parse(second[i]);
      const dd = my ? [...diffs(mx.data, my.data), ...(my.ok ? [] : ['checksum'])] : ['missing'];
      if (dd.length) d.push(`${mx.kind}: ${dd.slice(0, 4).join(' ')}`);
    });
    d.push(...errors());
    ok(`complete dump: ${first.length} messages (all registers, the active setup in DELAY 1), ${items.length} library items each parsed by its object; after changes to registers and the setup it is sent back (${sent.length} messages: the all-registers dump, then 41h and the setup dump: rewriteOnSend sends a setup over another algorithm) at the librarian's pace, and a second dump equals the first byte for byte`, d);
  }

  // ------------------------------------------------------------------ pacing
  {
    const d = [];
    const xs = Array.from({ length: quick ? 16 : 128 }, (_, i) => { const x = L.romPreset(i % 16); L.setName(x, `PACE ${i}`); return x; });
    for (const [i, x] of xs.entries()) sendBack(sl.store(0, i, ctx, x));
    exchange(b, [], { quiet: cyc(500) });
    xs.forEach((x, i) => d.push(...diffs(x, reg(i)).slice(0, 1).map((y) => `register ${i + 1} ${y}`)));
    // live edits the editor's minGap apart (the page faders and patches of the algorithm loaded)
    send(L.loadMessages(L.romPreset(1)));
    const data = setup();
    const ps = eff.params.filter((p) => p.lxp && !view(p, data, ctx).hidden && p.key !== 'alg' && !/^w\d$/.test(p.key));
    for (let k = 0; k < (quick ? 60 : 300); k++) {
      const p = ps[k % ps.length];
      const pv = view(p, data, ctx);
      const [lo, hi] = ends(pv);
      const v = pv.options ? pv.options[(k * 7919) % pv.options.length][0] : lo + ((k * 7919) % (hi - lo + 1));
      applyReplies(send(setParam(eff, data, p, v, ctx) || [], { paced: true }), data);
    }
    applyReplies(exchange(b, [], { quiet: cyc(500) }), data);
    d.push(...diffs(data, setup()).slice(0, 3).map((y) => `burst ${y}`));
    // Play, then at once an edit, a register dump and Store (the editor's pace: minGap + gapAfter)
    for (const i of [12, 14]) {
      send(sl.recall(1, i, ctx), { paced: true });
      const x = L.unitLoad(L.presetData(i));
      const p = eff.params.find((q) => q.key === `a${x[0]}w2`);
      setParam(eff, x, p, ends(view(p, x, ctx))[1], ctx);
      send(eff.sendParam(p, L.wordOf(x, 2), x, ctx), { paced: true });
      send(sl.store(0, 100 + i, ctx, L.romPreset(i - 10)), { paced: true });
      send(L.storeMessage(110 + i), { paced: true });
      exchange(b, [], { quiet: cyc(1000) });
      d.push(...diffs(x, setup()).slice(0, 2).map((y) => `play ${i + 1} then edit ${y}`));
      d.push(...diffs(L.romPreset(i - 10), reg(100 + i)).slice(0, 2).map((y) => `play ${i + 1} then store ${y}`));
      d.push(...diffs(x, reg(110 + i)).slice(0, 2).map((y) => `play ${i + 1} then Store ${y}`));
    }
    d.push(...errors());
    if (b.missedTicks !== missed0) d.push(`${b.missedTicks - missed0} timer interrupts missed`);
    ok(`pacing (def.gapAfter: 0.8 s after a setup dump, 0.45 s after 41h, 0.3 s after a register load, a dump's wire time + 20 ms): ${xs.length} register dumps back to back at the librarian's pace, ${quick ? 60 : 300} live edits ${def.minGap} ms apart, Play followed at once by an edit, a register dump and Store: all taken, no 8251 overrun or lost byte, no timer interrupt lost`, d);
  }
  ok('no bus access outside the board model', [...b.unknown.keys()].slice(0, 6));
}

const PLANS = { lxp15: lxp15Plan, lxp1: lxp1Plan, lxp5: async (b, def, ok, o) => (await import('./check_lxp5.mjs')).lxp5Plan(b, def, ok, { ...o, helpers: { harness, setParam, diffs, view, ends, hex } }) };

export async function check(key, { quick = false, log = () => {}, opts = {} } = {}) {
  const def = (await import(`../../../js/devices/defs/${UNITS[key].def}.js`)).default;
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} ${UNITS[key].name}: ${label}${d.length ? ` (${d.length}: ${d.slice(0, 8).join(', ')})` : ''}`; report.push(line); log(line); };
  const b = key === 'lxp15' ? unit15(opts) : lxpUnit(key, opts);
  try { await PLANS[key](b, def, ok, { quick }); } catch (e) { ok('stopped', [e.stack || e.message]); }
  return report;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const mhz = Number(args.find((a) => a.startsWith('--mhz='))?.slice(6)) || undefined;
  const keys = args.filter((a) => !a.startsWith('--'));
  for (const k of keys.length ? keys : Object.keys(PLANS)) {
    if (!present(k)) { console.log(`skip ${k}: firmware not present`); continue; }
    const t0 = Date.now();
    const r = await check(k, { quick, log: (l) => console.log(l), opts: mhz ? { mhz } : {} });
    console.log(`${k}: ${r.length} checks, ${r.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}

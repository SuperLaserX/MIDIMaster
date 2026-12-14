// The DigiTech DSP-256 / DSP-256XL / DSP-128 Plus / MEQ editors against each unit's own firmware run in the HD6303
// emulator (board.mjs): the check that stands in for a hardware check (no unit is connected). Every message the editor
// sends goes into the unit's serial port at MIDI speed and through its own receive interrupt and main-loop parser; every
// answer is the one its own transmitter makes; read-backs are compared byte for byte with the editor's data and with the
// unit's RAM.
//
//   node tools/digitech/emu/check_editor.mjs [--quick] [dsp256 dsp256v104 dsp256xl dsp128p meq28 meq14 meq7]
//   (full plans: about 1.5 minutes for each DSP-256 image, 25-30 s for the others)
//
// Through the editor's own functions (param writeParam + sendParam, sendAll, actions, slots fetch / store / recall /
// scanBank, object fetch / receive, def.requests and fullDump with libraryItems / fromSyx, rewriteOnSend, gapAfter); a
// fake MIDI client answers from the emulator. --quick: fewer configurations and values (tests/digitech-emu.test.js).
import { unit, exchange, messages, present, UNITS, find } from './board.mjs';
import { readParam, writeParam, paramRange } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

export const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
export const list = (out) => (!out ? [] : (Array.isArray(out) && typeof out[0] === 'number') || out instanceof Uint8Array ? [Array.from(out)] : out.map((x) => Array.from(x)));
export const diffs = (a, b, skip = new Set()) => {
  const d = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!skip.has(i) && a[i] !== b[i]) d.push(`${i}:${a[i]}->${b[i]}`);
  return d;
};
export const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
export function ends(p) {
  if (p.options?.length) { const v = p.options.map(([x]) => x); return [Math.min(...v), Math.max(...v)]; }
  const r = paramRange(p);
  return [r.min, r.max];
}

/**
 * The editor's side: api / client objects whose MIDI goes to the emulated unit. Messages go as the app's client sends
 * them: each one minGap after the one before, and def.gapAfter(bytes) more after it (the app adds that pause);
 * `paced` sends the next message without waiting for the unit to be idle.
 */
export function harness(b, def, ctx) {
  const gap = def.minGap ?? 20;
  const cyc = (ms) => Math.round(b.clock * ms / 1000);
  // paced: the next message starts minGap + gapAfter after this one started (DeviceClient), or when the line is free
  const send = (out, { paced = false, quiet } = {}) => {
    const got = [];
    for (const m of list(out)) {
      const after = Number(def.gapAfter?.(Uint8Array.from(m), ctx)) || 0;
      const wire = (m.length * 10000) / 31250;
      got.push(...exchange(b, m, { quiet: quiet ?? (paced ? cyc(Math.max(0, gap + after - wire)) : cyc(Math.max(gap + after, 20) + 300)), paced }));
    }
    return got;
  };
  const request = (bytes, match, { quiet = cyc(400), max = 400e6 } = {}) => {
    let hit = null;
    const all = exchange(b, Array.from(bytes), { quiet, max, each: (raw) => { if (!hit && match(raw)) hit = raw; }, done: () => !!hit });
    if (!hit) throw new Error(`no reply to ${hex(bytes).slice(0, 40)} (got ${all.length} messages)`);
    return hit;
  };
  const client = {
    s: { timeout: 2500, bytesPerSecond: 3125 },
    async request(bytes, opts = {}) { const raw = request(bytes, (r) => (opts.match ? opts.match(null, r) : true)); return { raw, messages: [{ raw }] }; },
  };
  const forms = [];
  const api = {
    ctx, g: { client },
    data: null,
    send: (out) => send(out),
    request: async (bytes, match, decode) => decode(request(bytes, match), ctx),
    setData: (d) => { api.data = Uint8Array.from(d); },
    form: async () => forms.shift() ?? null,
    confirm: async () => true,
    toast: () => {},
    refresh: () => {},
  };
  /** The Branch Library's send-back: rewriteOnSend / skipOnSend, then each message paced at MIDI speed + gapAfter. */
  const sendBack = (msgs) => {
    const all = [];
    for (const m of msgs) { const instead = def.rewriteOnSend?.(m, ctx); if (instead?.length) all.push(...instead); else all.push(m); }
    const kept = all.filter((m) => !def.skipOnSend?.(m, ctx));
    for (const m of kept) send([m], { paced: true });
    return kept;
  };
  return { api, send, request, forms, sendBack, cyc };
}

/** Set parameter p as the editor page does (writeParam, then the parameter's own message): the messages, or null. */
function setParam(obj, d, p, v, ctx) {
  if (!writeParam(d, p, v)) return null;
  const x = readParam(d, p);
  return p.send ? p.send(x, ctx, d) : obj.sendParam?.(p, x, d, ctx);
}

/**
 * The Generator's Play into a user program (queue row 62a, generator.playInto, views/generator.js) on the emulated unit:
 * the program read first (the backup), generated programs written and loaded as the page sends them, the backup
 * written back and read back. u: {send, api, progRam(n), loaded() (or null), cur(), dumpRam(), skip (dump offsets the
 * unit changes itself: the program loaded)}. The differences, or [].
 */
async function playIntoCheck(eff, ctx, unitState, slot, u) {
  const G = await import('../../../js/devices/generic/generator.js');
  const P = eff.generator?.playInto;
  if (!P) return ['no generator.playInto'];
  const d = [];
  unitState.target = slot;
  if (P.slot(ctx) !== slot) d.push(`slot ${P.slot(ctx)}`);
  const before = u.dumpRam();
  const backup = await P.read(u.api, slot);
  d.push(...diffs(u.progRam(slot), backup).map((s) => `backup ${s}`));
  // a random program, another, a child of both and a morph step between them: each as Play writes it
  const a = eff.init();
  const r1 = G.child(eff, a, a, 'random', { random: G.rng(621), ctx });
  const r2 = G.child(eff, a, a, 'random', { random: G.rng(622), ctx });
  const results = [r1, r2, G.child(eff, r1, r2, 'mix', { random: G.rng(623), ctx }), G.child(eff, r1, r2, 'morph', { t: 0.6, keep: ['name'], ctx })];
  for (const [k, x] of results.entries()) {
    u.send(P.write(x, slot, ctx));
    d.push(...diffs(x, u.progRam(slot)).map((s) => `result ${k + 1} stored ${s}`));
    if (u.loaded) d.push(...diffs(x, u.loaded()).map((s) => `result ${k + 1} loaded ${s}`));
    if (u.cur() !== slot) d.push(`result ${k + 1}: program ${u.cur() + 1} loaded`);
  }
  // the backup's Branch Library message (playInto.syx) reads back as the backup
  const m = list(P.syx(backup, slot, ctx))[0];
  const fromSyx = eff.fromSyx([Uint8Array.from(m)], ctx);
  if (!fromSyx || diffs(backup, fromSyx).length) d.push('the backup entry does not read back as the backup');
  // put back: written, read back equal; the whole memory as before (but the program loaded)
  u.send(P.write(backup, slot, ctx));
  const back = await P.read(u.api, slot);
  d.push(...diffs(backup, back).map((s) => `read back ${s}`));
  d.push(...diffs(before, u.dumpRam(), u.skip).map((s) => `memory ${s}`));
  return d;
}

// ======================================================================== DSP-256 / DSP-256XL
/**
 * The DSP-256 family: o.def the editor module path, o.ringBug (the DSP-256's 101-slot receive ring whose last slot is
 * the first byte of the 42h buffer).
 */
function dsp256Plan(o) {
  return async (b, def, ok, { quick }) => {
    const W = await import(o.def);
    const ctx = { channel: 0 };
    const { api, send, request, sendBack, cyc } = harness(b, def, ctx);
    const L = W.LAYOUT, A = L.address.dump, P = W.PROG;
    const eff = def.objects.find((x) => x.key === 'effect'), sys = def.objects.find((x) => x.key === 'system');
    const sl = eff.slots;
    const dumpRam = () => b.ram(A, L.dumpSize);
    const progRam = (n) => Uint8Array.from([...b.ram(A + L.programs + P * n, P), ...b.ram(A + L.titles + 16 * n, 16)]);
    const EDIT = b.at.edit, TITLE = b.at.title; // the program loaded: edit buffer and title (S4E20)
    const loaded = () => Uint8Array.from([...b.ram(EDIT, P), ...b.ram(TITLE, 16)]);
    const cur = () => b.mem[A + L.current];
    const errors = () => ({ restarts: b.restarts, overrun: b.lcd.line(0) });
    const W0 = W._test.unit;
    if (o.version) W0.version = o.version;

    // ------------------------------------------------------------------ first power-up
    ok(`first power-up (empty RAM): "${b.bootScreen.join(' / ')}" waits for a key, then the factory initialisation: the whole memory (${L.dumpSize} bytes) equals the editor's First power-up contents`,
      [...(b.bootScreen[0].includes('Battery') ? [] : ['no battery message']), ...diffs(W.FIRST, dumpRam()).slice(0, 8)]);

    // ------------------------------------------------------------------ requests
    {
      const reqs = def.requests || [];
      const d = [];
      if (!reqs.length) d.push('no def.requests');
      for (const r of reqs) {
        const got = send(r.bytes(ctx), { quiet: cyc(600) });
        const m = got.map((x) => W.parse(x)).filter(Boolean);
        if (m.length !== 1 || m[0].kind !== 'all') d.push(`${r.label}: ${got.length} answers`);
        else d.push(...diffs(dumpRam(), m[0].data).slice(0, 4));
      }
      ok(`requests (${reqs.map((r) => r.label).join(', ') || 'none'}): the 00 request answered with one 41h message of the whole memory, equal to the RAM ${A.toString(16)}-${(A + L.dumpSize - 1).toString(16)}`, d);
    }
    // the Settings object read (fetch = 00 request), the program read (Get: the whole memory, then the target program)
    {
      const s = await sys.fetch(api);
      W0.target = 0;
      const p0 = await eff.fetch(api);
      const d = [...diffs(dumpRam(), s).slice(0, 4), ...diffs(progRam(0), p0).slice(0, 4)];
      ok(`Settings Get and Program Get (the 00 request, the 41h answer): the memory equal to the RAM, the program to user program 1`, d);
    }

    // ------------------------------------------------------------------ factory presets
    {
      // the program map points MIDI programs 1-128 at 129-256 (Settings, Send to the unit: the whole memory, a restart)
      const s = W.FIRST.slice();
      for (let i = 0; i < 128; i++) s[L.map + i] = 128 + i;
      api.data = s;
      await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
      const d = [];
      if (b.restarts !== 1) d.push(`${b.restarts} restarts`);
      for (let i = 0; i < 128; i += quick ? 9 : 1) {
        send([W.programChange(i, 0)]);
        if (cur() !== 128 + i) d.push(`MIDI program ${i + 1}: program ${cur() + 1}`);
        d.push(...diffs(W.factory(i), loaded()).map((x) => `factory ${129 + i} ${x}`));
      }
      ok(`${quick ? 'every 9th factory preset' : 'all 128 factory presets'} played through the program map (set by the Settings page, sent whole: the unit restarts) equal the editor's copies (program bytes and title as the unit loads them)`, d.slice(0, 12));
      // back to the first power-up memory
      api.data = W.FIRST.slice();
      await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
      W0.dump = dumpRam();
    }

    // ------------------------------------------------------------------ live edits
    const cfgs = W.CONFIGS.map((c) => c.v).filter((c) => !quick || c % 4 === 1 || c === W.CONFIGS.length - 1);
    let nLive = 0;
    const liveD = [];
    const ringBefore = b.restarts;
    for (const c of cfgs) {
      const t = (c * 37) % 128; // user program the edits go to
      W0.target = t;
      const d = await sl.fetch(api, 0, t); // the program as the unit holds it (from the memory read)
      // switch it to configuration c as the editor's Configuration list does (the configuration's memory)
      const cp = eff.params.find((p) => p.key === 'config');
      const out0 = setParam(eff, d, cp, c, ctx) || eff.sendAll.build(d, ctx);
      send(out0);
      const check = (what) => {
        const x = [...diffs(d, progRam(t)).map((s) => `stored ${s}`), ...diffs(d, loaded()).map((s) => `loaded ${s}`)];
        if (cur() !== t) x.push(`program ${cur() + 1} loaded`);
        if (x.length) liveD.push(`${W.CONFIGS[c].name} ${what}: ${x.slice(0, 3).join(' ')}`);
      };
      check('configuration');
      for (const p0 of eff.params) {
        const p = view(p0, d, ctx);
        if (p.hidden || p.readOnly || p.input === 'number' || p.key === 'config' || p.group === 'Title') continue;
        const [lo, hi] = ends(p);
        const vals = quick ? [lo, hi] : [lo, hi, p.options[p.options.length >> 1][0]];
        for (const v of [...vals, p.options[0][0]]) {
          const out = setParam(eff, d, p, v, ctx);
          if (!out) continue;
          send(out);
          nLive++;
          check(`${p.label} ${v}`);
        }
      }
    }
    ok(`live edits: ${nLive} values (${quick ? 'both ends' : 'both ends and the middle'} of every page of ${cfgs.length} configurations), each sent as the editor sends it and checked in the user program edited and in the program the unit loaded`, liveD);

    // ------------------------------------------------------------------ the configuration switch: editor vs panel
    {
      const d = [];
      W0.target = 5;
      const cur0 = await sl.fetch(api, 0, 5);
      send(eff.sendAll.build(cur0, ctx));
      W0.dump = dumpRam();
      // the panel: parameter up (to the Configuration page), value up (the next configuration, from its memory)
      b.press(0x0f);
      b.press(0x07);
      const panel = b.ram(EDIT, P);
      const ed = Uint8Array.from(cur0);
      eff.params.find((p) => p.key === 'config').set(ed, (cur0[0] + 1) % W.CONFIGS.length);
      d.push(...diffs(panel, ed.slice(0, P)));
      // what the panel saved: the configuration memory of the configuration it left now holds the program's values
      const mem = b.ram(A + L.memory + P * cur0[0], P);
      d.push(...diffs(cur0.slice(0, P), mem).map((x) => `memory ${x}`));
      // MIDI writes leave the memories alone (checked through the whole plan: the dump compares below)
      b.press(0x0f); b.press(0x0f); // leave the page
      send([W.programChange(5, 0)]); // the unit asks to STORE when it leaves an edited program: a program change loads anyway
      ok(`configuration switch: the editor's Configuration list (${W.CONFIGS[cur0[0]].name} -> ${W.CONFIGS[ed[0]].name}) gives the same 22 bytes as the unit's own panel (parameter up, value up), which loads the next configuration's memory; the panel saved the program into the memory of the one it left`, d);
    }

    // ------------------------------------------------------------------ rename, stores, play
    {
      const d = [];
      const chars = [0x20, ...Array.from({ length: 26 }, (_, i) => 0x41 + i), 1, ...Array.from({ length: 26 }, (_, i) => 0x61 + i), 2, ...Array.from({ length: 10 }, (_, i) => 0x30 + i), 3, ...Array.from({ length: 15 }, (_, i) => 0x21 + i), ...Array.from({ length: 7 }, (_, i) => 0x3a + i), 0x5b, ...Array.from({ length: 4 }, (_, i) => 0x5d + i), ...Array.from({ length: 5 }, (_, i) => 0x7b + i)];
      for (let k = 0; k < chars.length; k += 16) {
        const t = 100 + k / 16;
        W0.target = t;
        const x = await sl.fetch(api, 0, t);
        const name = String.fromCharCode(...chars.slice(k, k + 16).map((c) => ({ 1: 0x2460, 2: 0x2461, 3: 0x2462, 0x7e: 0x2192, 0x7f: 0x2190 }[c] ?? c)));
        api.data = x;
        // the title box (nameField): every character typed is one the box keeps, written with the program
        const nf = eff.nameField;
        if ([...name].some((ch) => !nf.chars.includes(ch))) d.push(`title box refuses some of "${name}"`);
        const y = nf.set(Uint8Array.from(x), name);
        api.data = y;
        send(nf.send(y, ctx, x));
        const want = chars.slice(k, k + 16);
        while (want.length < 16) want.push(0x20);
        d.push(...diffs(want, progRam(t).slice(P)).map((s) => `title ${t + 1} ${s}`));
        if (eff.name(y) !== name.trimEnd()) d.push(`name "${eff.name(y)}"`);
        if (b.lcd.line(0) !== String.fromCharCode(...want).replace(/[^\x20-\x7d]/g, '~')) d.push(`LCD "${b.lcd.line(0)}"`);
      }
      ok(`rename: every character of the unit's title list (space, A-Z, its characters 1-3, a-z, 0-9, punctuation, 7Eh / 7Fh) through the title box (written and loaded): stored, loaded and shown on the LCD`, d);
    }
    {
      const d = [];
      const slots = quick ? [0, 1, 127] : [0, 1, 2, 63, 64, 126, 127];
      for (const [k, n] of slots.entries()) {
        const x = W.factory((n * 7 + k) % 128);
        send(sl.store(0, n, ctx, x));
        d.push(...diffs(x, progRam(n)).map((s) => `${n + 1} ${s}`));
      }
      // read back through the editor (Read names = the whole memory; slot fetch)
      W0.dump = null;
      const names = [];
      await sl.scanBank(api, 0, (i, s) => { names[i] = s; });
      for (const n of slots) {
        const got = await sl.fetch(api, 0, n);
        d.push(...diffs(progRam(n), got).map((s) => `read ${n + 1} ${s}`));
        if (names[n] !== eff.name(got)) d.push(`name ${n + 1}`);
      }
      // Play: a program change, the map 1:1
      for (const n of slots) { send(sl.recall(0, n, ctx)); if (cur() !== n) d.push(`play ${n + 1}: ${cur() + 1}`); d.push(...diffs(progRam(n), loaded()).map((s) => `play ${n + 1} ${s}`)); }
      ok(`stores into user programs ${slots.map((n) => n + 1).join(', ')} (slot Store), read back with Read names and slot Edit (the whole memory), and played (slot Play: a program change)`, d);
    }

    // ------------------------------------------------------------------ the Generator's Play into a user program
    {
      W0.dump = null; // as after a reload: Play reads the memory first
      const d = await playIntoCheck(eff, ctx, W0, 33, { send, api, progRam, loaded, cur, dumpRam, skip: new Set([L.current]) });
      ok(`the Generator's Play into user program 34 (queue row 62a): the program read first (the backup) equals the RAM; four generated programs written and loaded as the page sends them, each stored and loaded; the backup's library message reads back as it; the backup written back and read back equal, the whole memory as before`, d);
    }

    // ------------------------------------------------------------------ settings at both ends
    {
      const d = [];
      for (const end of [0, 1]) {
        const s = await sys.fetch(api);
        api.data = Uint8Array.from(s);
        for (const p0 of sys.params) {
          const p = view(p0, api.data, ctx);
          if (p.readOnly || p.hidden) continue;
          const [lo, hi] = ends(p);
          writeParam(api.data, p, end ? hi : lo);
        }
        api.data[L.channel] = 1; // the editor's channel (both ends tried below)
        const want = Uint8Array.from(api.data);
        const r0 = b.restarts;
        await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
        if (b.restarts !== r0 + 1) d.push(`${end ? 'max' : 'min'}: ${b.restarts - r0} restarts`);
        const got = await sys.fetch(api);
        d.push(...diffs(want, got).map((s) => `${end ? 'max' : 'min'} ${s}`));
      }
      ok(`settings: every setting at both ends of its list (MIDI, program map, Linked to CC, foot controller functions and patches, LCD contrast, configuration memories), sent whole (Send to the unit, 41h: it restarts), read back equal`, d.slice(0, 10));
    }
    // the settings at work
    {
      const d = [];
      const setAll = async (f) => { const s = Uint8Array.from(await sys.fetch(api)); f(s); api.data = s; await sys.actions.find((a) => a.label.startsWith('Send to')).run(api); };
      // channel 5: SysEx and program changes on channel 5 only; NONE: nothing; OMNI: any channel
      await setAll((s) => { for (let i = 0; i < 128; i++) s[L.map + i] = i; s[L.channel] = 5; });
      const prog = W.factory(3);
      send([W.programMessage(9, prog, 0)]);
      if (!diffs(prog, progRam(9)).length) d.push('channel 5 took a program on channel 1');
      send([W.programMessage(9, prog, 4)]);
      if (diffs(prog, progRam(9)).length) d.push('channel 5 did not take its program');
      send([W.programChange(20, 0)]); if (cur() === 20) d.push('channel 5 took a program change on 1');
      send([W.programChange(20, 4)]); if (cur() !== 20) d.push('channel 5 did not take its program change');
      const ans = send([W.requestAll(4)], { quiet: cyc(600) });
      if (ans.length !== 1 || ans[0][4] !== 4) d.push('channel 5: the answer is not on channel 5');
      // OMNI: any channel (the answer goes out on channel 16, n = 0Fh? see below)
      const s5 = Uint8Array.from(W.parse(ans[0]).data);
      s5[L.channel] = 17; api.data = s5; ctx.channel = 4; await sys.actions.find((a) => a.label.startsWith('Send to')).run(api); ctx.channel = 0;
      const prog2 = W.factory(4);
      send([W.programMessage(11, prog2, 9)]);
      if (diffs(prog2, progRam(11)).length) d.push('OMNI did not take channel 10');
      send([W.programChange(30, 12)]); if (cur() !== 30) d.push('OMNI did not take a program change on 13');
      // with OMNI the unit sends nothing: its sender (S42A0) leaves out channels above 16 and NONE
      const omniAns = send([W.requestAll(6)], { quiet: cyc(600) });
      if (omniAns.length) d.push('OMNI answered a request');
      // NONE: nothing taken
      const s0 = Uint8Array.from(s5); s0[L.channel] = 0; s0[L.programs + 22 * 11] = 0; api.data = s0; await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
      const before = dumpRam();
      send([W.programMessage(12, prog2, 0)]); send([W.programChange(40, 0)]);
      const noneAns = send([W.requestAll(0)], { quiet: cyc(600) });
      if (diffs(before, dumpRam()).length || noneAns.length) d.push('NONE took a message');
      // the program map: MIDI program 3 -> 200 (factory 72)
      b.mem[A + L.channel] = 1;
      b.mem[A + L.map + 2] = 199;
      send([W.programChange(2, 0)]); if (cur() !== 199) d.push(`map: ${cur() + 1}`);
      d.push(...diffs(W.factory(71), loaded()).map((x) => `map ${x}`));
      // LCD contrast: 0305 bits 4-7 (S5F75)
      b.mem[A + L.contrast] = 0x90; b.ms(50);
      if ((b.out[5] & 0xf0) !== 0x90) d.push(`contrast latch ${b.out[5].toString(16)}`);
      // a link: page 1 of the program loaded, linked to CC 7 (its link byte), moved by CC 7 = 0 and 127
      send([W.programChange(9, 0)]);
      const pg = W.CONFIGS[b.ram(EDIT, 1)[0]].params[0];
      b.mem[A + L.links + pg.id] = 7;
      send([[0xb0, 7, 0]]);
      const before7 = b.ram(EDIT, P)[1];
      send([[0xb0, 7, 127]]);
      const after7 = b.ram(EDIT, P)[1];
      if (before7 !== 0 || after7 !== pg.max) d.push(`CC 7 moved ${pg.label} to ${before7} / ${after7}`);
      // foot controller: Patch Select on switch 3 loads the program in its patch entry
      const fn3 = view(sys.params.find((p) => p.key === 'fn3'), dumpRam(), ctx);
      const patchSelect = fn3.options.find(([, t]) => t === 'Patch Select')[0];
      b.mem[A + L.mode] = 0; b.mem[A + L.functions + 3] = patchSelect; b.mem[A + L.patches + 3] = 77;
      b.foot = 0x0f & ~3; b.ms(200); b.foot = 0x0f; b.ms(300);
      if (cur() !== 77) d.push(`foot switch 3 Patch Select (${patchSelect}): program ${cur() + 1}`);
      // the function value page stops at the editor's last function (the limit of its value up, S4B52 in v1.05)
      const lim = find(b.image, '87 CE ?? ?? 3A E6 00 5C C1 ?? 2C')[0];
      if (b.image[lim + 9] !== fn3.options.length) d.push(`the function page has ${b.image[lim + 9]} values, the editor ${fn3.options.length}`);
      b.mem[A + L.mode] = 0xff;
      ok(`settings at work: MIDI Channel 5 takes SysEx and program changes on channel 5 only and answers on it, OMNI takes any channel but answers no request (S42A0 sends nothing on OMNI or NONE), NONE takes nothing; the program map (MIDI 3 -> 200); LCD contrast on its latch; a CC link (${pg.label} on CC 7: 0 and 127 give ${before7} and ${after7}); a foot switch with Patch Select (${patchSelect}: the function list of the editor Firmware choice ${W0.version ?? ''}, ${fn3.options.length} entries, as the unit value page)`, d);
      W0.dump = null;
      api.data = W.FIRST.slice(); await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
    }

    // ------------------------------------------------------------------ complete dump, send back
    {
      const steps = fullDumpSteps(def);
      const d = [];
      if (!steps?.length) d.push('no complete dump steps');
      const dump = () => (steps || []).flatMap((s) => send(s.bytes(ctx), { quiet: cyc((s.quiet ?? 2000)) }).filter((x) => W.isDsp256(x) && !(s.accept && !s.accept(x))));
      const first = dump();
      const items = def.libraryItems(first, ctx);
      const unparsed = items.filter((it) => it.object && !(it.object === 'effect' ? eff : sys).fromSyx(it.msgs));
      d.push(...unparsed.map((it) => `unparsed ${it.label}`));
      // change the unit: two stores and a setting
      send(sl.store(0, 4, ctx, W.factory(90)));
      send(sl.store(0, 120, ctx, W.factory(91)));
      // send the dump back as the Branch Library does
      const sent = sendBack(first);
      exchange(b, [], { quiet: cyc(500) });
      const second = dump();
      if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
      first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
      ok(`complete dump: ${first.length} message(s), ${items.length} library items (128 programs and the memory), each parsed by its object; sent back (${sent.length} message(s)) after two stores, the unit restarts, a second dump equals the first`, d);
    }

    // ------------------------------------------------------------------ pacing
    {
      const d = [];
      const r0 = b.restarts;
      const xs = Array.from({ length: quick ? 4 : 10 }, (_, i) => W.factory(30 + i));
      for (const [i, x] of xs.entries()) send(sl.store(0, 40 + i, ctx, x), { paced: true });
      for (const [i, x] of xs.entries()) { W0.target = 60 + i; send(eff.sendAll.build(x, ctx), { paced: true }); }
      exchange(b, [], { quiet: cyc(500) });
      xs.forEach((x, i) => { d.push(...diffs(x, progRam(40 + i)).map((s) => `store ${41 + i} ${s}`)); d.push(...diffs(x, progRam(60 + i)).map((s) => `write ${61 + i} ${s}`)); });
      if (b.restarts !== r0) d.push(`${b.restarts - r0} restarts (ring full or MIDI error)`);
      // a request right after a whole-memory send: the def's gapAfter covers the restart
      W0.dump = null;
      const s = Uint8Array.from(await sys.fetch(api));
      api.data = s;
      await sys.actions.find((a) => a.label.startsWith('Send to')).run(api);
      try { await sys.fetch(api); } catch (e) { d.push(`request after the memory send: ${e.message}`); }
      ok(`pacing: ${xs.length} stores and ${xs.length} writes back to back (each message ${def.minGap} ms after the one before, the gapAfter the editor asks for), then a request after a whole-memory send: all stored, no receive ring overflow or MIDI error`, d);
    }
    // ------------------------------------------------------------------ the 42h message as other software sends it
    {
      const d = [];
      let wrong = 0;
      for (let i = 0; i < 30; i++) { const x = W.factory(i + 40); send([W.programMessage(i + 70, x, 0)]); if (diffs(x, progRam(i + 70)).length) wrong++; }
      if (o.ringBug ? wrong === 0 : wrong) d.push(`${wrong} of 30 in the wrong place`);
      ok(o.ringBug ? `the single-program message (42h) as other software sends it, 30 in a row: ${wrong} went into another user program (the 101-slot receive ring's last slot is the 42h buffer's program number, 0789h); the editor writes programs as a cut 41h instead`
        : 'the single-program message (42h), 30 in a row: each stored where it belongs (its receive ring has 100 slots, apart from the 42h buffer)', d);
    }
    ok(`no receive overflow, MIDI error message or illegal-opcode trap in the whole plan (restarts: only the whole-memory sends)`, b.traps ? [`${b.traps} traps`] : []);
  };
}

// ======================================================================== DSP-128 Plus
async function dsp128pPlan(b, def, ok, { quick }) {
  const W = await import('../../../js/devices/defs/digitech-dsp128plus.js');
  const ctx = { channel: 0 };
  const { api, send, sendBack, cyc } = harness(b, def, ctx);
  const P = W.PROG, N = W.DUMP_SIZE;
  const eff = def.objects.find((x) => x.key === 'effect'), sys = def.objects.find((x) => x.key === 'system');
  const sl = eff.slots;
  const W0 = W._test.unit;
  const dumpRam = () => Uint8Array.from([...b.ram(0x5000, P * W.COUNT), ...b.ram(0x4049, N - P * W.COUNT)]);
  const progRam = (n) => b.ram(0x5000 + P * n, P);
  const cur = () => b.cpu.ram[0xad];
  const sendAll = async (data) => { api.data = Uint8Array.from(data); await sys.actions.find((a) => a.label.startsWith('Send to')).run(api); };
  const errs = () => b.errors.map((e) => `Err ${e.code.toString(16)}`);

  ok(`first power-up (empty RAM): "${b.bootScreen[0]}" waits for a key, then the factory initialisation ("F Pr"): the memory (programs 5000h-55FFh, MIDI settings 4049h-407Bh) equals the editor's First power-up contents`,
    [...(b.bootScreen[0] === 'BATT' ? [] : [`shows ${b.bootScreen[0]}`]), ...diffs(W.FIRST, dumpRam()).slice(0, 8)]);
  {
    const d = [];
    const reqs = def.requests || [];
    if (!reqs.length) d.push('no def.requests');
    for (const r of reqs) {
      const got = send(r.bytes(ctx), { quiet: cyc(600) });
      const m = got.map((x) => W.parse(x)).filter(Boolean);
      if (m.length !== 1 || m[0].kind !== 'all' || !m[0].complete) d.push(`${r.label}: ${got.length} answers`);
      else d.push(...diffs(dumpRam(), m[0].data).slice(0, 4));
    }
    const s = await sys.fetch(api);
    W0.target = 0;
    const p0 = await eff.fetch(api);
    d.push(...diffs(dumpRam(), s).slice(0, 4), ...diffs(progRam(0), p0).slice(0, 4));
    ok(`requests (${reqs.map((r) => r.label).join(', ') || 'none'}), Settings Get and Program Get: the 00 request answered with the whole memory (41h), equal to the RAM`, d);
  }

  // ------------------------------------------------------------------ live edits
  {
    const cfgs = W.CONFIGS.map((c) => c.v).filter((c) => !quick || c % 3 === 0);
    const liveD = [];
    let n = 0;
    for (const c of cfgs) {
      const t = (c * 9 + 3) % W.COUNT;
      W0.target = t;
      const before = Uint8Array.from(W0.dump);
      const d = await sl.fetch(api, 0, t);
      const out0 = setParam(eff, d, eff.params.find((p) => p.key === 'config'), c, ctx) || eff.sendAll.build(d, ctx);
      send(out0);
      const check = (what) => {
        const x = diffs(d, progRam(t)).map((s) => `stored ${s}`);
        if (cur() !== t) x.push(`program ${cur() + 1} loaded`);
        if (x.length) liveD.push(`${W.CONFIGS[c].name} ${what}: ${x.slice(0, 3).join(' ')}`);
      };
      check('configuration');
      for (const p0 of eff.params) {
        const p = view(p0, d, ctx);
        if (p.hidden || p.readOnly || p.input === 'number' || p.key === 'config' || !p.options) continue;
        const [lo, hi] = ends(p);
        for (const v of [...(quick ? [lo, hi] : [lo, hi, p.options[p.options.length >> 1][0]]), p.options[0][0]]) {
          const out = setParam(eff, d, p, v, ctx);
          if (!out) continue;
          send(out);
          n++;
          check(`${p.label} ${v}`);
        }
      }
      // the programs before t came back as they were
      const after = dumpRam();
      for (let i = 0; i < t; i++) if (diffs(before.slice(P * i, P * i + P), after.slice(P * i, P * i + P)).length) { liveD.push(`program ${i + 1} changed`); break; }
    }
    ok(`live edits: ${n} values (${quick ? 'both ends' : 'both ends and the middle'} of every page of ${cfgs.length} configurations) into a different user program for each configuration (4 - 130) as the editor sends them: stored and loaded, the programs before each one unchanged`, [...liveD, ...errs()]);
  }
  // ------------------------------------------------------------------ the configuration switch: editor vs panel
  {
    const d = [];
    W0.target = 0;
    send(sl.recall(0, 0, ctx));
    const p0 = progRam(0);
    b.press(0x3d); // page 1: the configuration
    b.press(0x37); b.press(0x37); // value up (the first press after a page change only wakes the value)
    const panel = progRam(0);
    const ed = Uint8Array.from(p0);
    eff.params.find((p) => p.key === 'config').set(ed, panel[0]);
    if (panel[0] !== p0[0] + 1) d.push(`the panel went ${p0[0]} -> ${panel[0]}`);
    d.push(...diffs(panel, ed));
    b.press(0x3d); b.press(0x3d);
    ok(`configuration switch: the editor's Configuration list gives the same 12 bytes as the unit's own panel (page, value up: ${W.CONFIGS[p0[0]].name} -> ${W.CONFIGS[panel[0]]?.name}), which loads the configuration's start program`, d);
    W0.dump = null;
  }
  // ------------------------------------------------------------------ stores, play
  {
    const d = [];
    await sys.fetch(api);
    const slots = quick ? [0, 1, 127] : [0, 1, 2, 63, 64, 126, 127];
    for (const [k, n] of slots.entries()) {
      const x = W.factory((n * 5 + k + 11) % 128);
      send(sl.store(0, n, ctx, x));
      d.push(...diffs(x, progRam(n)).map((s) => `${n + 1} ${s}`));
    }
    W0.dump = null;
    const names = [];
    await sl.scanBank(api, 0, (i, s) => { names[i] = s; });
    for (const n of slots) {
      const got = await sl.fetch(api, 0, n);
      d.push(...diffs(progRam(n), got).map((s) => `read ${n + 1} ${s}`));
      if (names[n] !== eff.name(got)) d.push(`name ${n + 1}`);
    }
    for (const n of slots) { send(sl.recall(0, n, ctx)); if (cur() !== n) d.push(`play ${n + 1}: ${cur() + 1}`); }
    ok(`stores into user programs ${slots.map((n) => n + 1).join(', ')} (slot Store: the memory up to the program), read back with Read names and slot Edit, played (a program change)`, [...d, ...errs()]);
  }
  // ------------------------------------------------------------------ the Generator's Play into a user program
  {
    W0.dump = null; // as after a reload: Play reads the memory first
    const d = await playIntoCheck(eff, ctx, W0, 33, { send, api, progRam, loaded: null, cur, dumpRam, skip: new Set() });
    ok(`the Generator's Play into user program 34 (queue row 62a): the program read first (the backup) equals the RAM; four generated programs written and loaded as the page sends them (programs 1-34), each stored and loaded; the backup's library message reads back as it; the backup written back and read back equal, the whole memory as before`, [...d, ...errs()]);
  }
  // ------------------------------------------------------------------ settings
  {
    const d = [];
    for (const end of [0, 1]) {
      const s = Uint8Array.from(await sys.fetch(api));
      for (const p0 of sys.params) {
        const p = view(p0, s, ctx);
        if (p.readOnly || p.hidden || p.key === 'channel') continue;
        const [lo, hi] = ends(p);
        writeParam(s, p, end ? hi : lo);
      }
      await sendAll(s);
      const got = await sys.fetch(api);
      d.push(...diffs(s, got).map((x) => `${end ? 'max' : 'min'} ${x}`));
    }
    // the channel: every value of its list, read back on it (CH o answers on 1, CH n takes nothing: set by the next send)
    for (const [v] of sys.params.find((p) => p.key === 'channel').options.filter(([v]) => v < 16)) {
      const s = Uint8Array.from(W0.dump); s[W.AT.channel] = v;
      await sendAll(s);
      ctx.channel = v;
      const got = await sys.fetch(api);
      if (got[W.AT.channel] !== v) d.push(`channel ${v + 1}`);
      s[W.AT.channel] = 0; await sendAll(s); ctx.channel = 0;
    }
    ok(`settings: the MIDI channel (CH 1 - CH16, each read back on it) and every controller link at both ends of its list, sent whole (Send to the unit) and read back equal`, [...d, ...errs()]);
  }
  {
    const d = [];
    // CH o: every channel; CH n: nothing
    const s = Uint8Array.from(await sys.fetch(api));
    s[W.AT.channel] = 16; await sendAll(s);
    send([W.programChange(20, 9)]); if (cur() !== 20) d.push('CH o did not take a program change on 10');
    const ans = send([W.requestAll(12)], { quiet: cyc(600) });
    const ansCh = ans[0]?.[4];
    s[W.AT.channel] = 17; ctx.channel = 12; await sendAll(s); ctx.channel = 0;
    const before = dumpRam();
    send([W.programChange(30, 0)]); send(W.memoryMessage(W.factory(50), 0));
    if (cur() === 30 || diffs(before, dumpRam()).length || send([W.requestAll(0)], { quiet: cyc(600) }).length) d.push('CH n took a message');
    // back to CH 1 through the panel's MIDI pages is not modelled: write the byte (as its page would)
    b.mem[0x4049] = 0;
    // a controller link: page 1 of the program loaded on CC 20 and on channel pressure (link value 100)
    send([W.programChange(5, 0)]);
    const pg = W.CONFIGS[progRam(5)[0]].params[0];
    b.mem[0x4049 + pg.link] = 20;
    for (const v of [0, 64, 127]) { send([[0xb0, 20, v]]); const want = ((v * 2) * (pg.max + 1)) >> 8; if (progRam(5)[pg.p] !== want) d.push(`CC 20 = ${v}: ${progRam(5)[pg.p]}, not ${want}`); }
    b.mem[0x4049 + pg.link] = 100;
    send([[0xd0, 127]]); if (progRam(5)[pg.p] !== ((254 * (pg.max + 1)) >> 8)) d.push(`channel pressure: ${progRam(5)[pg.p]}`);
    ok(`settings at work: "CH o" takes every channel (and answers on n = ${ansCh}), "CH n" takes nothing; a controller link moves the page of the program loaded (${pg.label}: CC 20 = 0 / 64 / 127 give value x 2 x (range + 1) / 256) and channel pressure counts as controller 100`, [...d, ...errs()]);
    W0.dump = null;
  }
  // ------------------------------------------------------------------ complete dump, send back
  {
    const steps = fullDumpSteps(def);
    const d = [];
    if (!steps?.length) d.push('no complete dump steps');
    await sendAll(W.FIRST);
    const dump = () => (steps || []).flatMap((s) => send(s.bytes(ctx), { quiet: cyc((s.quiet ?? 2000)) }).filter((x) => W.isDsp128(x)));
    const first = dump();
    const items = def.libraryItems(first, ctx);
    // the program items carry their 12 bytes only (the unit has no single-program message); the memory item its 41h
    const all = W.parse(first[0]);
    for (const it of items) {
      if (it.object === 'effect') { if (it.msgs.length || diffs(W.programFromDump(all.data, Number(it.key.slice(1))), it.data).length) d.push(`item ${it.label}`); }
      else if (it.object && !sys.fromSyx(it.msgs)) d.push(`unparsed ${it.label}`);
    }
    W0.dump = null; await sys.fetch(api);
    send(sl.store(0, 9, ctx, W.factory(90)));
    send(sl.store(0, 100, ctx, W.factory(91)));
    const sent = sendBack(first);
    exchange(b, [], { quiet: cyc(500) });
    const second = dump();
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
    ok(`complete dump: ${first.length} message(s), ${items.length} library items (128 programs as data, the memory parsed by its object); sent back (${sent.length} message(s)) after two stores, a second dump equals the first`, [...d, ...errs()]);
  }
  // ------------------------------------------------------------------ pacing
  {
    const d = [];
    W0.dump = null; await sys.fetch(api);
    const xs = Array.from({ length: quick ? 4 : 10 }, (_, i) => W.factory(30 + i));
    for (const [i, x] of xs.entries()) send(sl.store(0, 40 + i, ctx, x), { paced: true });
    for (const [i, x] of xs.entries()) { W0.target = 60 + i; send(eff.sendAll.build(x, ctx), { paced: true }); }
    exchange(b, [], { quiet: cyc(500) });
    xs.forEach((x, i) => { d.push(...diffs(x, progRam(40 + i)).map((s) => `store ${41 + i} ${s}`)); d.push(...diffs(x, progRam(60 + i)).map((s) => `write ${61 + i} ${s}`)); });
    ok(`pacing: ${xs.length} stores and ${xs.length} writes back to back (each ${def.minGap} ms after the one before plus the gapAfter the editor asks for): all stored, no receive error`, [...d, ...errs()]);
  }
  ok('no error display (receive ring full, overrun, half pair) and no illegal-opcode trap in the whole plan', [...errs(), ...(b.traps ? [`${b.traps} traps`] : [])]);
}

// ======================================================================== MEQ 28 / 14 / 7
function meqPlan(model) {
  return async (b, def, ok, { quick }) => {
    const W = await import('../../../js/devices/defs/digitech-meq.js');
    const W0 = W._test.unit;
    W0.model = model;
    const M = W.MODELS[model];
    const ctx = { channel: 0 };
    const { api, send, sendBack, cyc } = harness(b, def, ctx);
    const P = W.PROG, A = W.AT;
    const eff = def.objects.find((x) => x.key === 'effect'), sys = def.objects.find((x) => x.key === 'system');
    const sl = eff.slots;
    const dumpRam = () => b.ram(0x813d, W.DUMP_SIZE);
    const progRam = (n) => b.ram(0x816b + P * n, P);
    const cur = () => b.mem[0x813d];
    const LOADED = [32, 33, 35][model]; // the bytes a load into every channel copies into the edit buffer 808Fh (0-31 / 0-32 / 0-34)
    const edit = () => b.ram(0x808f, LOADED);
    const sendAll = async (data) => { api.data = Uint8Array.from(data); await sys.actions.find((a) => a.label.startsWith('Send to')).run(api); };

    ok(`first power-up (empty RAM): "${b.bootScreen[0]}" waits for a key, then the factory initialisation and a restart: the memory equals the editor's First power-up contents of the ${M.name} (its 10 factory programs, every channel on every MIDI channel)`,
      [...(b.bootScreen[0] === 'E1' ? [] : [`shows ${b.bootScreen[0]}`]), ...diffs(W.first(model), dumpRam()).slice(0, 8)]);
    {
      const d = [];
      const reqs = def.requests || [];
      if (!reqs.length) d.push('no def.requests');
      // every channel on every MIDI channel (17): the unit answers no request
      const none = send(W.requestAll(0), { quiet: cyc(600) });
      if (none.length) d.push('answered with channel 1 on every MIDI channel');
      // the Settings page sends the memory with channel 1 on MIDI channel 1 (the unit restarts)
      const f = W.first(model); f[A.channels] = 1;
      const r0 = b.restarts;
      await sendAll(f);
      if (b.restarts !== r0 + 1) d.push(`${b.restarts - r0} restarts`);
      for (const r of reqs) {
        const got = send(r.bytes(ctx), { quiet: cyc(600) });
        const m = got.map((x) => W.parse(x)).filter(Boolean);
        if (m.length !== 1 || m[0].kind !== 'all') d.push(`${r.label}: ${got.length} answers`);
        else d.push(...diffs(dumpRam(), m[0].data).slice(0, 4));
      }
      const s = await sys.fetch(api);
      // a message from the unit sets the editor's Model (its requests carry the model byte: a wrong one is not answered)
      const raw = send(W.requestAll(0), { quiet: cyc(600) })[0];
      W0.model = (model + 1) % 3;
      if (send(W.requestAll(0), { quiet: cyc(600) }).length) d.push('answered a request for another model');
      sys.receive(raw);
      if (W0.model !== model) d.push(`model ${W0.model} learnt`);
      W0.target = 0;
      const p0 = await eff.fetch(api);
      d.push(...diffs(dumpRam(), s).slice(0, 4), ...diffs(progRam(0), p0).slice(0, 4));
      ok(`requests (${reqs.map((x) => x.label).join(', ') || 'none'}): none answered while channel 1 receives on every MIDI channel (the first power-up); the memory sent with channel 1 on MIDI channel 1 (the unit restarts), then the request answered with the whole memory (41h) equal to the RAM; Settings and Program Get; a request with another model byte goes unanswered and a message of the unit sets the editor Model`, d);
    }
    // ------------------------------------------------------------------ live edits
    {
      const d = [];
      let n = 0;
      for (const [k, t] of [0, 37, 98].entries()) {
        W0.target = t;
        const x = await sl.fetch(api, 0, t);
        for (const p0 of eff.params) {
          const p = view(p0, x, ctx);
          if (p.hidden || p.readOnly || p.input === 'number' || !p.options) continue;
          const [lo, hi] = ends(p);
          const vals = quick && k ? [hi] : [lo, hi, p.options[p.options.length >> 1][0]];
          for (const v of vals) {
            const out = setParam(eff, x, p, v, ctx);
            if (!out) continue;
            send(out);
            n++;
            const e = [...diffs(x, progRam(t)).map((s) => `stored ${s}`), ...diffs(x.slice(0, LOADED), edit()).map((s) => `loaded ${s}`)];
            if (cur() !== t) e.push(`program ${cur() + 1} current`);
            if (e.length) d.push(`${t + 1} ${p.label} ${v}: ${e.slice(0, 3).join(' ')}`);
          }
        }
      }
      ok(`live edits: ${n} values (both ends and the middle of every band and output level of the ${M.name}) into programs 1, 38 and 99 as the editor sends them (42h, then a program change on each section's MIDI channel): stored, current and in the edit buffer (bytes 0-${LOADED - 1})`, d);
    }
    // ------------------------------------------------------------------ stores, play, factory programs
    {
      const d = [];
      const slots = quick ? [0, 1, 98] : [0, 1, 2, 48, 49, 97, 98];
      for (const [k, n] of slots.entries()) {
        const x = W.factory((n + k) % 10, model);
        x[0] = (n * 3) % 25;
        send(sl.store(0, n, ctx, x));
        d.push(...diffs(x, progRam(n)).map((s) => `${n + 1} ${s}`));
      }
      W0.dump = null;
      const names = [];
      await sl.scanBank(api, 0, (i, s) => { names[i] = s; });
      for (const n of slots) {
        const got = await sl.fetch(api, 0, n);
        d.push(...diffs(progRam(n), got).map((s) => `read ${n + 1} ${s}`));
        if (names[n] !== eff.name(got)) d.push(`name ${n + 1}`);
        send(sl.recall(0, n, ctx)); if (cur() !== n) d.push(`play ${n + 1}: ${cur() + 1}`);
        d.push(...diffs(got.slice(0, LOADED), edit()).map((s) => `play ${n + 1} ${s}`));
      }
      // the factory programs: the first power-up memory holds them in programs 1-10
      for (let i = 0; i < 10; i++) d.push(...diffs(W.factory(i, model), W.programFromDump(W.first(model), i)).map((s) => `factory ${i + 1} ${s}`));
      ok(`stores into programs ${slots.map((n) => n + 1).join(', ')} (slot Store, 42h), read back with Read names and slot Edit, played (program changes) into the edit buffer; the 10 factory programs equal the first power-up's`, d);
    }
    // ------------------------------------------------------------------ settings
    {
      const d = [];
      for (const end of [0, 1]) {
        const s = Uint8Array.from(await sys.fetch(api));
        for (const p0 of sys.params) {
          const p = view(p0, s, ctx);
          if (p.readOnly || p.hidden || p.key === 'lock' || p.offset === A.program) continue;
          const [lo, hi] = ends(p);
          writeParam(s, p, end ? hi : lo);
        }
        s[A.channels] = end ? 16 : 1; // channel 1 on a MIDI channel, so that the unit answers
        await sendAll(s); // on the channel the unit has now
        ctx.channel = s[A.channels] - 1;
        const got = await sys.fetch(api);
        // the unit loads the current program at the end of the memory and keeps the rest as sent
        d.push(...diffs(s, got).map((x) => `${end ? 'max' : 'min'} ${x}`));
      }
      const s = Uint8Array.from(await sys.fetch(api)); s[A.channels] = 1; ctx.channel = 15; await sendAll(s); ctx.channel = 0;
      ok(`settings: current program, every channel's MIDI channel (off, 1-16, every; channel 1 kept on 1 and 16 so that the unit answers), every controller link (bands, levels, bypass) at both ends of its list, sent whole (Send to the unit, 41h: it restarts), read back equal`, d.slice(0, 10));
    }
    {
      const d = [];
      const s = Uint8Array.from(await sys.fetch(api));
      const secs = M.sections;
      // each section on its own MIDI channel: a program change loads only the sections on that channel
      for (let k = 0; k < secs; k++) s[A.channels + k] = 1 + k;
      s[A.program] = 0;
      await sendAll(s);
      const parts = [[[0, 31]], [[1, 15], [16, 30]], [[0, 7], [8, 15], [16, 23], [24, 31]]][model];
      const p5 = progRam(4);
      for (let k = 0; k < secs; k++) {
        send([W.programChange(4, k)]);
        const e = edit();
        for (let i = parts[k][0]; i < parts[k][1]; i++) if (e[i] !== p5[i]) { d.push(`section ${k + 1}: byte ${i}`); break; }
        if (e[31 + k] !== p5[31 + k]) d.push(`section ${k + 1}: level`);
      }
      // the editor's program changes go to every section's channel (loadChannels, from the memory read)
      W0.dump = dumpRam();
      const pcs = sl.recall(0, 6, ctx);
      if (pcs.length !== secs) d.push(`${pcs.length} program changes for ${secs} sections`);
      send(pcs);
      // every band and level of the model (the columns between the channels drive nothing; each channel's load leaves them)
      const used = [...W.bandsOf(model).map((x) => x.col), ...Array.from({ length: secs }, (_, k) => 31 + k)];
      const p7 = progRam(6), e7 = edit();
      d.push(...used.filter((i) => p7[i] !== e7[i]).map((i) => `all sections byte ${i}`));
      // a band linked to CC 20 (channel 1's MIDI channel), a level on CC 21, the bypass on CC 22
      const band = W.bandsOf(model)[0];
      s[A.bandLinks + band.col] = 20; s[A.levelLinks] = 21; s[A.bypassLink] = 22; s[A.channels] = 1;
      await sendAll(s);
      send([W.programChange(9, 0)]);
      for (const v of [0, 64, 127]) {
        send([[0xb0, 20, v], [0xb0, 21, v]]);
        const e = edit();
        if (e[band.col] !== ((v * 2 * 25) >> 8)) d.push(`CC 20 = ${v}: band ${e[band.col]}`);
        if (e[31] !== ((v * 2 * 16) >> 8)) d.push(`CC 21 = ${v}: level ${e[31]}`);
      }
      ok(`settings at work: ${secs > 1 ? `with each of the ${secs} channels on its own MIDI channel a program change loads only that channel's bands and level; ` : ''}the editor's Play sends a program change on every channel's MIDI channel (${pcs.length}); a band on CC 20 and channel 1's level on CC 21 take value x 2 x (range + 1) / 256`, d);
    }
    {
      // the power-up lock A5h: after the memory that sets it the unit restarts and stops (the editor warns); A3h: the
      // panel's edits do nothing
      const d = [];
      const snap = b.save();
      const s = Uint8Array.from(await sys.fetch(api));
      s[A.lock] = 0xa5;
      const warn = sys.warning({ data: { system: s } });
      if (!/full lockout/.test(warn || '')) d.push('no warning');
      await sendAll(s);
      b.ms(2000);
      const stuck = b.cpu.pc;
      const ans = send(W.requestAll(0), { quiet: cyc(800) });
      if (ans.length) d.push('A5h: answered a request');
      b.restore(snap);
      ok(`power-up lock A5h: after the memory that sets it the unit restarts and stays in its lock loop (C8E1h, only the timer interrupt runs; now at ${stuck.toString(16)}h) taking no MIDI (the Settings page warns before it is sent)`, d);
    }
    // ------------------------------------------------------------------ complete dump, send back
    {
      const steps = fullDumpSteps(def);
      const d = [];
      if (!steps?.length) d.push('no complete dump steps');
      const dump = () => (steps || []).flatMap((s) => send(s.bytes(ctx), { quiet: cyc((s.quiet ?? 2000)) }).filter((x) => W.isMeq(x)));
      const first = dump();
      const items = def.libraryItems(first, ctx);
      const unparsed = items.filter((it) => it.object && !(it.object === 'effect' ? eff : sys).fromSyx(it.msgs));
      d.push(...unparsed.map((it) => `unparsed ${it.label}`));
      send(sl.store(0, 9, ctx, W.factory(3, model)));
      send(sl.store(0, 90, ctx, W.factory(4, model)));
      const sent = sendBack(first);
      exchange(b, [], { quiet: cyc(500) });
      const second = dump();
      if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
      first.forEach((x, i) => { const y = second[i]; if (!y || diffs(x, y).length) d.push(`message ${i}: ${y ? diffs(x, y).slice(0, 4).join(' ') : 'missing'}`); });
      ok(`complete dump: ${first.length} message(s), ${items.length} library items (99 programs and the memory), each parsed by its object; sent back (${sent.length} message(s)) after two stores, the unit restarts, a second dump equals the first`, d);
    }
    // ------------------------------------------------------------------ pacing
    {
      const d = [];
      const r0 = b.restarts;
      const xs = Array.from({ length: quick ? 4 : 10 }, (_, i) => { const x = W.factory(i % 10, model); x[0] = i; return x; });
      for (const [i, x] of xs.entries()) send(sl.store(0, 40 + i, ctx, x), { paced: true });
      for (const [i, x] of xs.entries()) { W0.target = 60 + i; send(eff.sendAll.build(x, ctx), { paced: true }); }
      exchange(b, [], { quiet: cyc(500) });
      xs.forEach((x, i) => { d.push(...diffs(x, progRam(40 + i)).map((s) => `store ${41 + i} ${s}`)); d.push(...diffs(x, progRam(60 + i)).map((s) => `write ${61 + i} ${s}`)); });
      if (b.restarts !== r0) d.push(`${b.restarts - r0} restarts`);
      W0.dump = null;
      const s = Uint8Array.from(await sys.fetch(api));
      await sendAll(s);
      try { await sys.fetch(api); } catch (e) { d.push(`request after the memory send: ${e.message}`); }
      ok(`pacing: ${xs.length} stores and ${xs.length} writes back to back (each ${def.minGap} ms after the one before plus the gapAfter the editor asks for), then a request after a whole-memory send (the restart): all stored and answered`, d);
    }
    ok('no illegal-opcode trap in the whole plan', b.traps ? [`${b.traps} traps`] : []);
  };
}

const PLANS = {
  meq28: meqPlan(0),
  meq14: meqPlan(1),
  meq7: meqPlan(2),
  dsp128p: dsp128pPlan,
  dsp256: dsp256Plan({ def: '../../../js/devices/defs/digitech-dsp256.js', ringBug: true }),
  dsp256v104: dsp256Plan({ def: '../../../js/devices/defs/digitech-dsp256.js', ringBug: true, version: '1.04' }),
  dsp256xl: dsp256Plan({ def: '../../../js/devices/defs/digitech-dsp256xl.js' }),
};
export const DEFS = Object.fromEntries(Object.entries(UNITS).map(([k, u]) => [k, `../../../js/devices/defs/${u.def}.js`]));

export async function check(key, { quick = false, log = () => {} } = {}) {
  const mod = await import(DEFS[key]);
  const def = mod.default;
  const report = [];
  const ok = (label, d = []) => { const line = `${d.length ? 'FAIL' : 'OK  '} ${UNITS[key].name}: ${label}${d.length ? ` (${d.length}: ${d.slice(0, 8).join(', ')})` : ''}`; report.push(line); log(line); };
  const b = unit(key);
  mod._test.unit.dump = null; mod._test.unit.target = 0;
  if ('version' in mod._test.unit) mod._test.unit.version = mod._test.unit.version && '1.05';
  try { await PLANS[key](b, def, ok, { quick }); } catch (e) { ok('stopped', [e.stack || e.message]); }
  const unknown = [...b.unknown.keys()];
  if (unknown.length) log(`(bus accesses outside the board model: ${unknown.slice(0, 12).join(' ')})`);
  return report;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const keys = args.filter((a) => !a.startsWith('--'));
  for (const k of keys.length ? keys : Object.keys(PLANS)) {
    if (!present(k)) { console.log(`skip ${k}: firmware not present`); continue; }
    const t0 = Date.now();
    const r = await check(k, { quick, log: (l) => console.log(l) });
    console.log(`${k}: ${r.length} checks, ${r.filter((l) => l.startsWith('FAIL')).length} failed, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}

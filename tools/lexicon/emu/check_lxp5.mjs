// The Lexicon LXP-5 editor (js/devices/defs/lexicon-lxp5.js) against its own v1.12 firmware run from reset in the Z80 emulator
// (units.mjs, LXP5), with the Lexicon MRC v4.00 firmware beside it for the texts (mrc.mjs): the check that stands in for a
// hardware check (no unit is connected). Run through check_editor.mjs (`node tools/lexicon/emu/check_editor.mjs lxp5`).
//
// Every message goes through the editor's own functions (param writeParam + send / sendParam, actions, slots fetch / store /
// play / scanBank, object request / match / decode / receive, def.requests / fullDump / libraryItems / rewriteOnSend,
// gapAfter) into the unit's 8251 at MIDI speed; read-backs are compared with the RAM, and what the unit does itself with the
// editor's simulator (def.simulate). Patch outputs driven by the LFO or by the tempo (a delay patched to TEMPO) keep moving
// on the unit and are not compared. The shared helpers (harness, setParam, diffs, view, ends, hex) come from check_editor.mjs
// as opts.helpers (a static import would be a cycle with the entry module).
import { exchange } from './board.mjs';
import { readParam } from '../../../js/core/model/memmap.js';
import { fullDumpSteps } from '../../../js/devices/generic/fulldump.js';

const REC = 0xe000; // the MRC's setup record for the LXP-5 module (CC20h / FAD6h point at it; values at + 9 + slot)

/** The MRC's LXP-5 module as the MRC walks it (header 1B09h: algorithms, pages, parameter records). */
function mrcLxp5(m) {
  const MODULE = 0x1b09;
  const SEND = { 0x43ab: 'plain', 0x43d5: 'pitch' };
  const algs = [];
  for (let i = 0; i < m.read(MODULE + 7); i++) {
    const r = m.w(m.w(MODULE + 8) + 2 * i);
    const pages = [];
    for (let p = 0; p < m.read(r + 3); p++) {
      const pg = m.w(m.w(r + 4) + 2 * p);
      const label = m.cstr(m.w(pg));
      const recs = [];
      for (let k = 0; k < 10; k++) {
        const rec = m.w(pg + 2 + 2 * k);
        if (!rec) continue;
        const b = Array.from({ length: 8 }, (_, j) => m.read(rec + j));
        recs.push({ name: label.slice(6 * k, 6 * k + 6).trim(), slot: b[0], steps: b[1], send: SEND[b[2] | (b[3] << 8)], p: b[4], disp: b[5] | (b[6] << 8), arg: b[7] });
      }
      const words = label.split(/\s+/).filter(Boolean);
      if (words.length === recs.length) recs.forEach((x, j) => { x.name = words[j]; });
      pages.push({ label, recs });
    }
    algs.push({ mrc: i, name: m.cstr(m.w(r)).trim(), v: m.read(r + 2), pages });
  }
  return algs;
}

export async function lxp5Plan(b, def, ok, { quick, helpers }) {
  const { harness, setParam, diffs, view, ends, hex } = helpers;
  const L = await import('../../../js/devices/defs/lexicon-lxp5.js');
  const { Mrc, mrcPresent } = await import('./mrc.mjs');
  const U = b.u;
  const ctx = { channel: 0 };
  const { api, send, request, fetch, forms, sendBack, cyc } = harness(b, def, ctx);
  api.g = { get channel() { return ctx.channel; }, set channel(c) { ctx.channel = c; } };
  const eff = def.objects.find((o) => o.key === 'effect'), sys = def.objects.find((o) => o.key === 'system');
  const sl = eff.slots;
  const SZ = L.SIZE;
  const setupRam = () => b.mem(U.setup, L.SETUP_SIZE);
  const dump = (x) => Uint8Array.from(x, (v) => v & 0x7f); // what a dump carries
  const setup = () => dump(L.registerOf(setupRam())); // the active setup in register form, as a dump carries it
  const settings = () => dump(L.settingsOf(setupRam()));
  const reg = (n) => dump(b.mem(U.registers + SZ * n, SZ));
  // patch outputs that keep moving on the unit (the LFO, a delay patched to TEMPO, patches that move their own Src, Thrsh or Scale
  // directly or through others: they change on every main loop pass, and a patch whose Src, Thrsh or Scale such a patch moves):
  // register form offsets
  const moving = (r) => {
    const into = (k) => { const s = r[L.PATCH_AT + 5 * k], d = r[L.PATCH_AT + 5 * k + 2]; return s === 0x7f ? -1 : [0, 1, 2, 3].find((j) => d >= 0x2c + 5 * j && d <= 0x2f + 5 * j) ?? -1; };
    const inCycle = (k) => { let j = into(k); for (let n = 0; n < 4 && j >= 0; n++) { if (j === k) return true; j = into(j); } return false; };
    const m = new Set([0, 1, 2, 3].filter((k) => { const s = r[L.PATCH_AT + 5 * k], d = r[L.PATCH_AT + 5 * k + 2]; return s === 0x46 || (s === 0x44 && [0, 3, 6].includes(d)) || inCycle(k); }));
    for (let more = true; more;) {
      more = false;
      for (let k = 0; k < 4; k++) {
        if (m.has(k)) continue;
        if ([...m].some((j) => { const d = r[L.PATCH_AT + 5 * j + 2]; return r[L.PATCH_AT + 5 * j] !== 0x7f && d >= 0x2c + 5 * k && d <= 0x2f + 5 * k; })) { m.add(k); more = true; }
      }
    }
    return new Set([...m].map((k) => L.PATCH_AT + 5 * k + 4));
  };
  const movingSetup = (s) => new Set([...moving(L.registerOf(s))].map((o) => o + 8));
  const outputs = new Set([0, 1, 2, 3].map((k) => L.PATCH_AT + 5 * k + 4));
  const errors = () => [...(b.uart.overruns ? [`${b.uart.overruns} overruns`] : []), ...(b.uart.rxLost ? [`${b.uart.rxLost} bytes lost`] : [])];
  const missed0 = b.missedTicks;
  const presetOf = (a) => L.PRESETS.findIndex((p) => parseInt(p[1].slice(0, 2), 16) === a);
  const quiet = (r) => { const x = Uint8Array.from(r); for (let k = 0; k < 4; k++) { x[L.PATCH_AT + 5 * k] = 0x7f; x[L.PATCH_AT + 5 * k + 2] = 0x7f; x[L.PATCH_AT + 5 * k + 4] = 0; } return x; };
  // the replies of the unit taken by both objects, as the generic editor takes unsolicited messages
  const objData = { effect: null, system: null };
  const take = (msgs) => { for (const r of msgs) { for (const o of [eff, sys]) { const got = objData[o.key] && o.receive(r, objData[o.key], ctx); if (got) objData[o.key] = Uint8Array.from(got); } } };
  const sync = () => { objData.effect = setup(); objData.system = settings(); };
  api.send = (out) => take(send(out));
  api.setData = (d) => { api.data = Uint8Array.from(d); objData.effect = Uint8Array.from(d); };
  // the simulator, started from the unit's state
  let sim = def.simulate();
  const simSync = () => {
    sim = def.simulate();
    sim.state.setup.set(setupRam());
    sim.state.registers = Array.from({ length: 128 }, (_, i) => b.mem(U.registers + SZ * i, SZ));
    sim.state.kept = b.mem(0xaa10, 65);
    sim.state.table = b.word(0xa463) === 0x35bf ? 2 : 1;
    sim.state.size = b.ram[0xa793 - 0x8000];
    sim.state.channel = ctx.channel;
    for (let i = 0; i < 0x49; i++) sim.state.src[i] = (b.ram[0xa8e6 - 0x8000 + i] << 24) >> 24;
    for (let k = 0; k < 4; k++) sim.state.last[k] = (b.word(0xa5ea + 2 * k) << 16) >> 16;
    for (let i = 0; i < 0x17; i++) sim.state.direct[i] = b.ram[0xa6f7 - 0x8000 + i];
    sim.state.knobLast = (b.word(0xa5e8) << 16) >> 16;
    sim.state.knobPos = b.sw[2];
    sim.state.footCount = b.ram[0xa066 - 0x8000];
  };
  const both = (m, q) => { const got = send(m, q ? { quiet: cyc(q) } : {}); sim.handle(Uint8Array.from(m)); return got; };
  const simDiff = (tag) => { const u = setupRam(), s = sim.state.setup, skip = movingSetup(u); return diffs(s, u, skip).slice(0, 3).map((x) => `${tag}: sim/unit ${x}`); };

  // ------------------------------------------------------------------ power-up
  {
    const d = [];
    const want = ['ROM checksum', 'RAM test', 'Interrupt Test'];
    if (want.some((t, i) => b.powerUp[i] !== t) || b.powerUp.length !== 3) d.push(`power-up ${b.powerUp.join(', ')}`);
    if (b.slaveTestsPassed !== 5) d.push(`${b.slaveTestsPassed} slave tests`);
    if (b.mem(U.registers, L.ALL_SIZE).some((x) => x)) d.push('registers not empty');
    d.push(...diffs(def.simulate().state.setup, setupRam()).slice(0, 3).map((x) => `setup ${x}`));
    if (b.ram[U.channel - 0x8000] !== 0) d.push('channel');
    ok(`power-up from reset with empty RAM: the firmware's own tests pass (${want.join(', ')} at ${(b.clock / b.tickT).toFixed(0)} Hz and ${b.mhz} MHz; the five slave processor / DSP tests answered as passed), the main loop runs; the registers stay empty (the unit has no factory fill), the active setup equals the simulator's first power-up (DLY/RVB, all zeros, 41h NONE), MIDI channel 1`, d);
  }

  // ------------------------------------------------------------------ the MRC module against the editor's tables
  const mrc = mrcPresent() ? new Mrc() : null;
  const MA = mrc ? mrcLxp5(mrc) : [];
  if (mrc) { mrc.write(0xcc24, 2); mrc.write(0xcc20, REC & 0xff); mrc.write(0xcc21, REC >> 8); mrc.write(0xfad6, REC & 0xff); mrc.write(0xfad7, REC >> 8); }
  {
    const d = [];
    if (!mrc) d.push('MRC EPROMs missing');
    else {
      if (mrc.cstr(0x1b03) !== 'LXP-5') d.push('not the LXP-5 module');
      if (MA.length !== L.ALGS.length) d.push(`${MA.length} algorithms`);
      for (const ma of MA) {
        const a = L.ALGS.find((x) => x.v === ma.v);
        if (!a || a.name !== ma.name || a.mrc !== ma.mrc || a.pages.length !== ma.pages.length) { d.push(`algorithm ${ma.name}`); continue; }
        ma.pages.forEach((pg, pi) => {
          if (pg.label !== a.pages[pi].label) d.push(`${ma.name} page ${pi + 1} label`);
          if (pg.recs.length !== a.pages[pi].items.length) d.push(`${ma.name} page ${pi + 1}: ${pg.recs.length} faders`);
          pg.recs.forEach((r) => {
            const it = a.pages[pi].items.find((x) => x.slot === r.slot);
            if (!it || it.name !== r.name || it.p !== r.p || it.steps !== r.steps || it.send !== r.send || parseInt(it.disp, 16) !== r.disp || it.arg !== r.arg) d.push(`${ma.name} page ${pi + 1} ${r.name}`);
          });
        });
      }
    }
    ok(`the MRC v4.00 LXP-5 module (U102 bank A, header 1B09h, walked as the MRC walks it) has the editor's algorithms, page labels, MRC slots, parameters, steps, send forms and display routines (${MA.reduce((n, a) => n + a.pages.reduce((k, p) => k + p.recs.length, 0), 0)} faders)`, d);
  }

  // ------------------------------------------------------------------ requests, Get
  {
    const d = [];
    const reqs = def.requests || [];
    if (reqs.length !== 2) d.push(`${reqs.length} def.requests`);
    for (let i = 0; i < 4; i++) send(L.registerMessage(i * 40, L.romPreset(i * 20)));
    send(L.presetMessages(57, 0, false));
    for (const r of reqs) {
      const got = send(r.bytes(ctx), { quiet: cyc(4000) }).map((x) => L.parse(x)).filter(Boolean);
      if (got.length !== 1 || !got[0].ok) { d.push(`${r.label}: ${got.length} answers`); continue; }
      const ram = got[0].kind === 'all' ? dump(b.mem(U.registers, L.ALL_SIZE)) : dump(setupRam());
      d.push(...diffs(ram, got[0].data).slice(0, 3).map((x) => `${r.label} ${x}`));
    }
    for (const n of [0, 1, 40, 64, 127]) {
      const m = L.parse(request(L.requestMessage(L.REQ.register, n), (x) => L.parse(x)?.kind === 'register'));
      if (m.n !== n || !m.ok) d.push(`register ${n}`); else d.push(...diffs(reg(n), m.data).slice(0, 2).map((x) => `register ${n + 1} ${x}`));
    }
    const ps = [0, 1, 14, 22, 0x17, 0x18, 0x1f, 0x2a, 0x2b, 0x2c, 0x30, 0x3f, 0x40, 0x41, 0x42, 0x45, 0x46, 0x5c];
    for (const p of ps) {
      const m = L.parse(request(L.requestMessage(L.REQ.param, p), (x) => L.parse(x)?.kind === 'param'));
      if (m.p !== p || m.v !== Math.min(0x7f, L.effective(setupRam(), p))) d.push(`param ${p.toString(16)}: ${JSON.stringify(m)}`);
    }
    d.push(...diffs(setup(), await fetch(eff)).slice(0, 3).map((x) => `Get Setup ${x}`));
    d.push(...diffs(settings(), await fetch(sys)).slice(0, 3).map((x) => `Get Settings ${x}`));
    ok(`requests: ${reqs.map((r) => r.label).join(', ')} (def.requests, the complete dump) each answered once with what the RAM holds (7 bits); registers 1, 2, 41, 65, 128 (3n 61); ${ps.length} parameters (3n 62: delays, panel steps, name end, 2Bh, patches, 40h-46h, 5Ch; the unit answers the value as it uses it, with the patch outputs added, at most 7Fh); Get on the Setup and Settings pages equals the RAM`, d);
  }

  // ------------------------------------------------------------------ ROM presets and registers played, loads, program changes
  {
    const d = [];
    const ps = quick ? [0, 5, 16, 56, 57, 63, 64] : L.PRESETS.map((_, i) => i);
    for (const i of ps) {
      simSync();
      sync();
      await sl.play(api, 1, i); // 41h over a preset of the other algorithm, then the setup read back
      for (const m of L.presetMessages(i, 0, false)) sim.handle(Uint8Array.from(m));
      const r = setup(), skip = moving(r);
      d.push(...diffs(L.romPreset(i), r, new Set([...skip, ...outputs])).slice(0, 2).map((x) => `preset ${i + 1} ${x}`));
      d.push(...diffs(r, objData.effect, skip).slice(0, 2).map((x) => `preset ${i + 1} read back ${x}`));
      d.push(...simDiff(`preset ${i + 1}`));
      if ((setupRam()[65] !== 0x80 + i) || setupRam()[66] !== i) d.push(`preset ${i + 1}: program ${setupRam()[65].toString(16)} / ${setupRam()[66]}`);
    }
    // registers: Play (over the other algorithm), then plain loads and program changes over the same and the other algorithm
    const xs = (quick ? [57, 56, 16, 21, 63] : [0, 5, 16, 21, 30, 48, 50, 56, 57, 58, 62, 63, 64]).map((i, k) => {
      const x = L.romPreset(i);
      x[2] = (k * 37) & 0x7f; x[5] = (k * 53 + 9) & 0x7f; x[8] = (k * 29) & 0x7f; x[15] = (k * 7 + 3) % L.countOf(L.tableOf(x[0]), 14); // FINE values, SIZE
      return x;
    });
    xs.forEach((x, k) => send(sl.store(0, 10 + k, ctx, x)));
    for (const [k, x] of xs.entries()) {
      simSync(); sync();
      await sl.play(api, 0, 10 + k);
      for (const m of L.registerLoadMessages(10 + k, x[0], 0, false)) sim.handle(Uint8Array.from(m));
      const r = setup(), skip = moving(r);
      d.push(...diffs(x, r, new Set([...skip, ...outputs])).slice(0, 2).map((y) => `Play register ${11 + k} ${y}`));
      d.push(...diffs(r, objData.effect, skip).slice(0, 2).map((y) => `Play register ${11 + k} read back ${y}`));
      d.push(...simDiff(`Play register ${11 + k}`));
    }
    let rebuilt = 0;
    for (const [k] of xs.entries()) {
      for (const [j] of xs.entries()) {
        if (quick && (j + k) % 2) continue;
        send(L.registerLoadMessages(10 + j, xs[j][0], 0, false)); simSync();
        for (const m of [L.loadMessage(10 + k), [0xc0, 10 + k], L.loadMessage(10 + k)]) {
          both(m);
          d.push(...simDiff(`register ${11 + k} after ${11 + j} (${m[0] === 0xc0 ? 'program change' : '6n 71'})`));
        }
        if (diffs(xs[k], setup(), new Set([...outputs, ...moving(setup())])).length) rebuilt++;
      }
    }
    ok(`Play: ${ps.length} ROM presets (41h over a preset of the other algorithm, then the setup read back) and ${xs.length} registers with FINE values (Edit reads the register, then 41h / 42h to the other algorithm and 6n 71): the active setup equals the preset or register as stored (the patch outputs are the unit's), the read-back equals the RAM and the simulator equals the RAM (program 80h + n, 41h n); register loads and program changes (6n 71, Cn) of registers over each other: the simulator equals the RAM after each (a load of the program loaded does nothing; over the same algorithm with another SIZE the unit rebuilt the delays in ${rebuilt} loads)`, d);
  }

  // ------------------------------------------------------------------ live edits
  {
    const d = [];
    let n = 0, reads = 0;
    const ap = eff.params.find((p) => p.key === 'alg');
    for (const a of [1, 2, 3]) {
      send(L.registerLoadMessages(0, 0, 0, false)); // something of another algorithm first
      const start = quiet(L.romPreset(presetOf(a)));
      send(L.setupLoadMessages([...start.slice(0, 24), 0, 0, 0, 0, 0, 0, 0, 0, ...start.slice(24), ...settings().slice(8)]));
      sync();
      const data = objData.effect;
      take(send(setParam(eff, data, ap, a, ctx)));
      d.push(...diffs(data, setup(), moving(setup())).slice(0, 2).map((x) => `algorithm ${a}: ${x}`));
      for (const p of eff.params) {
        const v = view(p, data, ctx);
        if (v.hidden || !p.lxp || p.readOnly || p.key === 'alg') continue;
        const [lo, hi] = ends(v);
        const vals = quick ? [lo, hi] : [lo, hi, v.options ? v.options[Math.floor(v.options.length / 2)][0] : 64];
        for (const x of vals) {
          objData.effect = data;
          const out = setParam(eff, data, p, x, ctx);
          if (!out) continue;
          n++;
          const got = send(out);
          take(got);
          reads += got.length;
          data.set(objData.effect);
          const dd = diffs(data, setup(), moving(setup()));
          if (dd.length) { d.push(`alg ${a} ${p.label} = ${x}: ${dd.slice(0, 2).join(' ')}`); data.set(setup()); }
        }
      }
    }
    // the name box: the changed characters as parameter messages
    sync();
    { const before = Uint8Array.from(objData.effect); api.data = eff.nameField.set(Uint8Array.from(before), 'Emu Check~'); api.send(eff.nameField.send(api.data, ctx, before)); }
    d.push(...diffs(api.data, setup(), moving(setup())).slice(0, 3).map((x) => `name ${x}`));
    if (L.nameOf(setup()) !== 'Emu Check~') d.push(`name ${L.nameOf(setup())}`);
    // the settings: footswitch, memory protect, MIDI sources (off), the source of each parameter
    sync();
    let ns = 0;
    for (const p of sys.params) {
      const v = view(p, objData.system, ctx);
      if (v.hidden || !p.lxp || p.readOnly) continue;
      const [lo, hi] = ends(v);
      for (const x of quick ? [hi, lo] : [hi, v.options ? v.options[Math.floor(v.options.length / 2)][0] : 64, lo]) {
        const sd = objData.system;
        const out = setParam(sys, sd, p, x, ctx);
        if (!out) continue;
        ns++;
        take(send(out));
        const dd = diffs(objData.system, settings());
        if (dd.length) { d.push(`settings ${p.label} = ${x}: ${dd.slice(0, 2).join(' ')}`); objData.system = settings(); }
      }
    }
    d.push(...errors());
    ok(`live edits: ${n} parameter messages (every parameter of DLY/RVB, PTCH/DLY and BYPASS: MRC pages, KNOB DEST, patches, typed bytes, at both ends${quick ? '' : ' and the middle'}, each algorithm change first) with ${reads} setup read-backs after the patch bytes (3n 60: the patch outputs are the unit's) and Rename (2n 1Fh-29h): the active setup equals the editor data after each; ${ns} settings changes (footswitch, memory protect, MIDI sources, the source of each parameter): the settings equal the editor data`, d);
  }

  // ------------------------------------------------------------------ the delays the unit rebuilds, the patch outputs, the MIDI sources, the value knob
  {
    const d = [];
    let n = 0;
    // loads over the same algorithm with another SIZE, delays and FINE values and patch outputs on the delays
    const cases = quick ? 12 : 60;
    for (let k = 0; k < cases; k++) {
      const a = k % 2 ? 2 : 1;
      const x = L.romPreset(presetOf(a));
      for (const p of [0, 1, 3, 4, 6, 7]) x[1 + p] = (k * (17 + p * 11) + p * 5) % (p % 3 === 1 ? 128 : L.countOf(a, p));
      x[15] = (k * 5 + 1) % L.countOf(a, 14);
      for (let q = 0; q < 4; q++) { const at = L.PATCH_AT + 5 * q; x.set([q === 3 ? 0x7f : 0x45, 0, [0, 1, 3, 4, 6][(k + q) % 5], (k * 9 + q * 31) & 0x7f, (k * 23 + q * 41) & 0x7f], at); }
      send(sl.store(0, 100, ctx, x));
      const y = Uint8Array.from(x); y[15] = (x[15] + 7) % L.countOf(a, 14);
      send(sl.store(0, 101, ctx, y));
      send(L.registerLoadMessages(101, a, 0, false)); simSync();
      both(L.loadMessage(100));
      n++;
      d.push(...simDiff(`case ${k} load`));
      // and as a setup dump over the same algorithm (no other algorithm first)
      both(L.loadMessage(101)); simSync();
      const s = setupRam(); // keep the settings
      const sd = new Uint8Array(94); sd.set(x.slice(0, 24)); sd.set(x.slice(24, 37), 32); sd.set(x.slice(37), 45); sd.set(s.slice(65), 65);
      both(L.setupMessage(sd)); n++;
      d.push(...simDiff(`case ${k} setup dump`));
    }
    // controllers move the patch outputs (thresholds, scales, a scale patched by another patch); the MIDI sources (45h)
    const x = quiet(L.romPreset(59));
    x.set([1, 10, 11, 20, 0], L.PATCH_AT); x.set([1, 0, 12, 0x62, 0], L.PATCH_AT + 5); x.set([0x20, 5, 0x34, 63, 0], L.PATCH_AT + 10); x.set([7, 64, 14, 0x41, 0], L.PATCH_AT + 15);
    send(sl.store(0, 102, ctx, x));
    send(L.registerLoadMessages(102, 1, 0, false)); simSync();
    const ccs = quick ? [[1, 64], [64, 127], [7, 0], [1, 127], [64, 3]] : [[1, 0], [1, 64], [1, 127], [64, 127], [64, 10], [7, 0], [7, 127], [7, 64], [1, 33], [0, 99], [64, 0], [1, 5]];
    for (const m of ccs) { both([0xb0, ...m], 300); n++; d.push(...simDiff(`CC ${m.join(' = ')}`)); }
    sync();
    for (const [sources, srcs] of [[1, [[3, 1], [11, 7], [22, 0x20]]], [2, [[0, 1], [13, 7]]]]) {
      for (const [i, s] of srcs) take(both(L.paramMessage(0x46 + i, s)));
      take(both(L.paramMessage(0x45, sources)));
      for (const m of ccs.slice(0, quick ? 3 : 8)) { both([0xb0, ...m], 300); n++; d.push(...simDiff(`MIDI sources ${sources}, CC ${m.join(' = ')}`)); }
      both(L.loadMessage(101)); both(L.loadMessage(102)); n += 2; d.push(...simDiff(`MIDI sources ${sources}, loads`));
    }
    both(L.paramMessage(0x45, 0));
    for (let i = 0; i < 0x17; i++) both(L.paramMessage(0x46 + i, 0x7f));
    // the value knob: the panel set to the program loaded (the knob first selects the row and slot again), then turned
    let knobMsgs = 0;
    for (const [r, x2] of [[103, L.romPreset(56)], [104, L.romPreset(0)], [105, L.romPreset(15)]]) {
      send(sl.store(0, r, ctx, x2));
      send(L.registerLoadMessages(r, x2[0], 0, false));
      b.sw[0] = 8 + (r >> 4); b.sw[1] = r & 15; exchange(b, [], { quiet: cyc(900) });
      simSync(); sync();
      for (const pos of [3, 12, 7, 0, 15]) {
        b.sw[2] = pos;
        const got = exchange(b, [], { quiet: cyc(600) });
        const want = sim.knob(pos).map((m) => hex(m));
        knobMsgs += got.length;
        take(got);
        n++;
        if (got.map((m) => hex(m)).join() !== want.join()) d.push(`knob ${pos} register ${r + 1}: unit sent ${got.map((m) => hex(m)).join(' | ')}, simulator ${want.join(' | ')}`);
        d.push(...simDiff(`knob ${pos} register ${r + 1}`));
        d.push(...diffs(setup(), objData.effect, outputs).slice(0, 2).map((y) => `knob ${pos} register ${r + 1}: editor ${y}`));
      }
      // the knob moves the KNOB patch outputs too, which the unit does not send: Get reads them
      d.push(...diffs(setup(), await fetch(eff), moving(setup())).slice(0, 2).map((y) => `register ${r + 1}: Get after the knob ${y}`));
    }
    b.sw = [8, 0, 0]; exchange(b, [], { quiet: cyc(900) });
    ok(`what the unit does itself, against the editor's simulator (${n} steps): loads and setup dumps over a setup of the same algorithm with another SIZE (${cases} delay / FINE / patch output cases: the second set-up pass rebuilds the delays from the panel steps), patch outputs moved by controllers (thresholds, scales, a scale patched by another patch), the MIDI sources On and On at loads, the value knob setting KNOB DEST (${knobMsgs} parameter messages it sent, taken by the editor: its data equals the RAM)`, d);
  }

  // ------------------------------------------------------------------ Send, Store into register, memory protect, slots
  {
    const d = [];
    const send1 = eff.sendAll;
    const store1 = eff.actions.find((x) => x.label === 'Store into register');
    for (const [k, a] of [1, 2, 3].entries()) {
      for (const same of [false, true]) {
        const x = L.romPreset(presetOf(a));
        x[2] = 0x23 + k; x[5] = 0x51 - k; x[15] = (x[15] + 3) % L.countOf(L.tableOf(a), 14); L.setName(x, `SEND ${k}${same ? 's' : ''}`);
        send(L.presetMessages(same ? presetOf(a) : L.otherPreset(L.tableOf(a)), 0, false));
        sync();
        objData.effect = Uint8Array.from(x);
        take(send(send1.build(objData.effect, ctx)));
        const r = setup(), skip = moving(r);
        d.push(...diffs(x, r, new Set([...skip, ...outputs])).slice(0, 2).map((y) => `Send ${a}${same ? ' (same algorithm)' : ''} ${y}`));
        d.push(...diffs(r, objData.effect, skip).slice(0, 2).map((y) => `Send ${a} read back ${y}`));
        const rn = k === 0 ? 0 : 127 - k;
        api.data = Uint8Array.from(x);
        forms.push({ n: rn + 1 });
        await store1.run(api);
        d.push(...diffs(x, reg(rn), new Set([...moving(x), ...outputs])).slice(0, 2).map((y) => `Store ${a} ${y}`));
        d.push(...diffs(L.registerOf(dump(setupRam())), reg(rn), moving(reg(rn))).slice(0, 2).map((y) => `Store ${a} = setup ${y}`));
        if (setupRam()[65] !== rn) d.push(`Store ${a}: program ${setupRam()[65]}`);
      }
    }
    // memory protect: a store and a register dump are refused
    sync();
    const sd = objData.system;
    take(send(setParam(sys, sd, sys.params.find((p) => p.key === 'protect'), 1, ctx)));
    const before = reg(5);
    send(L.storeMessage(5));
    send(sl.store(0, 5, ctx, L.romPreset(9)));
    d.push(...diffs(before, reg(5)).slice(0, 2).map((y) => `memory protect ${y}`));
    take(send(setParam(sys, sd, sys.params.find((p) => p.key === 'protect'), 0, ctx)));
    if (setupRam()[69] !== 0) d.push('memory protect left on');
    // slots
    for (const i of [0, 1, 126, 127]) {
      const x = L.romPreset((i * 7) % 65); L.setName(x, `SLOT ${i + 1}`); x[3] = (0x11 + i) & 0x7f;
      send(sl.store(0, i, ctx, x));
      d.push(...diffs(x, reg(i)).slice(0, 2).map((y) => `store ${i + 1} ${y}`));
      d.push(...diffs(x, await sl.fetch(api, 0, i)).slice(0, 2).map((y) => `fetch ${i + 1} ${y}`));
      sync();
      await sl.play(api, 0, i);
      const r = setup();
      d.push(...diffs(x, r, new Set([...moving(r), ...outputs])).slice(0, 2).map((y) => `play ${i + 1} ${y}`));
      d.push(...diffs(r, objData.effect, moving(r)).slice(0, 2).map((y) => `play ${i + 1} read back ${y}`));
      if (setupRam()[65] !== i) d.push(`play ${i + 1}: program ${setupRam()[65]}`);
    }
    const names = [];
    if (!quick) { await sl.scanBank(api, 0, (i, s) => { names[i] = s; }); for (let i = 0; i < 128; i++) if (names[i] !== L.nameOf(reg(i))) d.push(`scan ${i + 1}: ${names[i]}`); }
    ok(`Send to the active setup (the parameter messages, read back) and Store into register (the same, 6n 70, read back) for a setup of each algorithm with FINE values and another SIZE, over a preset of another and of the same algorithm: the unit keeps every value as sent (the patch outputs are its own) and the register equals the setup; memory protect On refuses a store and a register dump, Off again; slots: store (register dump) into registers 1, 2, 127, 128, Edit reads each back (3n 61), Play loads it (the program loaded is the register)${quick ? '' : ', the names of all 128 registers read'}`, d);
  }

  // ------------------------------------------------------------------ the button: channel learning and the store by program change; the footswitch
  {
    const d = [];
    b.buttons.add('button'); exchange(b, [], { quiet: cyc(200) });
    forms.push({ ch: 7 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    if (b.ram[U.channel - 0x8000] !== 6 || ctx.channel !== 6) d.push(`teach: unit ${b.ram[U.channel - 0x8000] + 1}, editor ${ctx.channel + 1}`);
    const before = dump(L.registerOf(setupRam()));
    exchange(b, [0xc6, 40], { quiet: cyc(300) });
    d.push(...diffs(before, reg(40), moving(before)).slice(0, 2).map((y) => `button + program change ${y}`));
    b.buttons.delete('button'); exchange(b, [], { quiet: cyc(200) });
    if (send(L.requestMessage(L.REQ.setup, null, 0)).length) d.push('answered on channel 1');
    if (send(L.requestMessage(L.REQ.setup, null, 6)).length !== 1) d.push('no answer on channel 7');
    ctx.channel = 0;
    await eff.actions.find((x) => x.label === 'Find the MIDI channel').run(api);
    if (ctx.channel !== 6) d.push(`find: ${ctx.channel + 1}`);
    forms.push({ ch: 3 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    if (b.ram[U.channel - 0x8000] !== 6 || ctx.channel !== 6) d.push('teach without the button changed the channel');
    b.buttons.add('button'); exchange(b, [], { quiet: cyc(200) });
    forms.push({ ch: 1 });
    await eff.actions.find((x) => x.label === 'Teach the MIDI channel').run(api);
    b.buttons.delete('button'); exchange(b, [], { quiet: cyc(200) });
    if (b.ram[U.channel - 0x8000] !== 0 || ctx.channel !== 0) d.push('back to channel 1');
    // the footswitch (43h): INPUT / OUTPUT off and BYPASS leave the stored values; Next program loads the next one
    send(L.registerLoadMessages(10, 1, 0, false));
    for (const mode of [0, 1, 2, 3]) {
      take(send(L.paramMessage(0x43, mode)));
      const s0 = setupRam().slice(), prog = s0[65];
      simSync();
      b.buttons.add('foot'); exchange(b, [], { quiet: cyc(900) }); sim.foot(true);
      d.push(...simDiff(`footswitch ${mode} closed`));
      b.buttons.delete('foot'); exchange(b, [], { quiet: cyc(900) }); sim.foot(false);
      d.push(...simDiff(`footswitch ${mode} opened`));
      if (mode === 3 && setupRam()[65] !== prog + 1) d.push(`footswitch next program: ${prog} -> ${setupRam()[65]}`);
      if (mode < 3) d.push(...diffs(s0, setupRam(), new Set([...movingSetup(s0), 19, 21, 22])).slice(0, 2).map((y) => `footswitch ${mode} ${y}`));
    }
    take(send(L.paramMessage(0x43, 0)));
    ok('MIDI channel: Teach the MIDI channel with the button held (the unit takes the channel of the request, 2A46) sets channel 7 on the unit and in the editor; a program change with the button held stores the active setup into that register (009C); the old channel is not answered; Find the MIDI channel finds 7; Teach without the button changes nothing; back to 1. The footswitch (43h), the simulator equal to the RAM: INPUT off and OUTPUT off put INPUT / OUTPUT back as the unit uses it, BYPASS RLVL (with the patch outputs added), Next program loads the next register', d);
  }

  // ------------------------------------------------------------------ the MRC texts for the values the unit holds
  {
    const d = [];
    let n = 0;
    if (!mrc) d.push('MRC EPROMs missing');
    const recFromUnit = (ma) => {
      const s = setupRam();
      for (let i = 0; i < 0x2f; i++) mrc.write(REC + i, 0);
      mrc.write(REC + 8, ma.mrc);
      for (let slot = 0; slot < 22; slot++) {
        const p = slot < 8 ? slot : slot + 1;
        mrc.write(REC + 9 + slot, slot === 8 ? (s[1 + 8] ? s[1 + 9] + 1 : 0) : s[1 + p]);
      }
    };
    for (const ma of MA) {
      if (!mrc) break;
      const a = L.ALGS.find((x) => x.v === ma.v);
      send(L.registerLoadMessages(0, 0, 0, false));
      send(L.setupLoadMessages((() => { const z = quiet(L.romPreset(presetOf(a.v))); const s = new Uint8Array(94); s.set(z.slice(0, 24)); s.set(z.slice(24, 37), 32); s.set(z.slice(37), 45); s.set(setupRam().slice(65), 65); return s; })()));
      sync();
      const data = objData.effect;
      for (const [pi, pg] of ma.pages.entries()) for (const r of pg.recs) {
        const it = a.pages[pi].items.find((q) => q.slot === r.slot);
        const p = eff.params.find((q) => q.key === `a${a.v}p${pi + 1}s${r.slot}`);
        let steps = quick ? [0, 1, Math.floor(r.steps / 2), r.steps - 1] : Array.from({ length: r.steps }, (_, v) => v);
        if (it.pair != null) steps = quick ? [0, 1, Math.floor(r.steps / 2), r.steps - 1] : Array.from({ length: r.steps }, (_, v) => v).filter((v) => v % 3 === 0 || v === r.steps - 1);
        const fines = it.pair != null && it.slot === it.coarseSlot ? (quick ? [0, 127] : [0, 1, 37, 64, 127]) : [null];
        for (const f of fines) {
          if (f != null) { const fk = new RegExp(`^a${a.v}p\\d+s${it.fineSlot}$`); const fp = eff.params.find((q) => fk.test(q.key)); const out = setParam(eff, data, fp, f, ctx); if (out) take(send(out)); }
          for (const v of steps) {
            const out = setParam(eff, data, p, v, ctx);
            if (out) take(send(out));
            recFromUnit(ma);
            const s = setupRam();
            const unitStep = it.send === 'pitch' ? (s[1 + 8] ? s[1 + 9] + 1 : 0) : s[1 + it.p];
            const shown = mrc.display(r.disp, unitStep, r.steps, r.arg);
            const t = view(p, dump(L.registerOf(s)), ctx).options.find(([o]) => o === readParam(dump(L.registerOf(s)), p))?.[1];
            n++;
            if (unitStep !== v || shown !== t) d.push(`${ma.name} ${r.name} ${v}${f != null ? ` (FINE ${f})` : ''}: unit ${unitStep} MRC "${shown}" editor "${t}"`);
          }
        }
      }
      // the patch page (2143h): Src, Thrsh, Dest, Scale as the unit holds them
      const inv = new Map(Object.entries(L.PATCH.destRemap).map(([k, v]) => [v, Number(k)]));
      const vals = quick ? [[0, 0, 0, 0], [0x45, 127, 22, 0x40], [0x7f, 5, 0x7f, 127], [0x47, 64, 0x3e, 63]]
        : [...L.PATCH.src.map(([v], i) => [v, (i * 7) & 127, L.PATCH.dest[ma.mrc][i % L.PATCH.dest[ma.mrc].length][0], (i * 11) & 127]), ...Array.from({ length: 128 }, (_, v) => [3, v, v % 23, v])];
      for (const [k, [sv, tv, dv, cv]] of vals.entries()) {
        const q = k % 4;
        const dest = dv === 0x7f ? 0x7f : (L.PATCH.destRemap[String(dv)] ?? dv);
        for (const [key, v] of [[`src${q}`, sv], [`thr${q}`, tv], [`a${a.v}dest${q}`, dest], [`scale${q}`, cv]]) { const out = setParam(eff, data, eff.params.find((z) => z.key === key), v, ctx); if (out) take(send(out)); }
        const s = setupRam(), at = 45 + 5 * q;
        for (let i = 0; i < 16; i++) mrc.write(REC + 0x1f + i, (i % 4 === 0 || i % 4 === 2) ? 0x7f : 0);
        mrc.write(REC + 8, ma.mrc);
        mrc.write(REC + 0x1f + 4 * q, s[at]); mrc.write(REC + 0x20 + 4 * q, s[at + 1]);
        mrc.write(REC + 0x21 + 4 * q, s[at + 2] === 0x7f ? 0x7f : (inv.get(s[at + 2]) ?? s[at + 2])); mrc.write(REC + 0x22 + 4 * q, s[at + 3]);
        mrc.write(0xfad8, q + 1);
        const l2 = mrc.screen(0x2143)[1];
        const shown = [l2.slice(0, 6), l2.slice(6, 12), l2.slice(12, 18), l2.slice(18, 24)].map((x) => x.trim());
        const u = dump(L.registerOf(s));
        const text = (key) => { const pr = view(eff.params.find((z) => z.key === key), u, ctx); return pr.options.find(([o]) => o === readParam(u, pr))?.[1]; };
        const mine = [text(`src${q}`).replace(/ \(top of the MRC fader\)$/, ''), text(`thr${q}`), text(`a${a.v}dest${q}`), text(`scale${q}`)];
        n += 4;
        if (shown.join('|') !== mine.join('|')) d.push(`${ma.name} patch ${q + 1} ${sv}/${tv}/${dv}/${cv}: MRC ${shown.join('|')} editor ${mine.join('|')}`);
      }
    }
    ok(`texts: ${n} values set through the editor and read from the unit's RAM, shown by the MRC's own routines (each fader's display routine for the value the unit holds, the delay pairs with their FINE values, PITCH as parameters 8 and 9; the patch page 2143h for the unit's Src, Thrsh, Dest and Scale): equal to the editor's texts`, d);
  }

  // ------------------------------------------------------------------ complete dump, send back
  {
    const steps = fullDumpSteps(def);
    const d = [];
    if (steps?.length !== 2) d.push(`${steps?.length} steps`);
    const dumpAll = () => (steps || []).flatMap((st) => send(st.bytes(ctx), { quiet: cyc(st.quiet ?? 2000) }).filter((x) => L.isLxp(x)));
    for (let i = 0; i < 8; i++) send(sl.store(0, 100 + i, ctx, L.romPreset(i * 8)));
    send(L.presetMessages(21, 0, false));
    take(send(L.paramMessage(0x43, 2))); take(send(L.paramMessage(0x45, 1))); take(send(L.paramMessage(0x50, 7)));
    const first = dumpAll();
    const items = def.libraryItems(first, ctx);
    for (const it of items.filter((x) => x.object)) { const o = def.objects.find((z) => z.key === it.object); if (!o.fromSyx(it.msgs)) d.push(`unparsed ${it.label}`); }
    // change the unit, then send the dump back
    for (let i = 0; i < 6; i++) send(sl.store(0, 100 + i, ctx, L.romPreset(60 - i)));
    send(L.presetMessages(57, 0, false));
    take(send(L.paramMessage(0x43, 0))); take(send(L.paramMessage(0x45, 0))); take(send(L.paramMessage(0x50, 0x7f)));
    const sent = sendBack(first);
    exchange(b, [], { quiet: cyc(1500) });
    const second = dumpAll();
    if (second.length !== first.length) d.push(`${first.length} -> ${second.length} messages`);
    first.forEach((x, i) => {
      const mx = L.parse(x), my = second[i] && L.parse(second[i]);
      const skip = mx.kind === 'setup' ? movingSetup(mx.data) : new Set();
      const dd = my ? [...diffs(mx.data, my.data, skip), ...(my.ok ? [] : ['checksum'])] : ['missing'];
      if (dd.length) d.push(`${mx.kind}: ${dd.slice(0, 4).join(' ')}`);
    });
    take(send(L.paramMessage(0x43, 0))); take(send(L.paramMessage(0x45, 0))); take(send(L.paramMessage(0x50, 0x7f)));
    d.push(...errors());
    ok(`complete dump: ${first.length} messages (all registers, the active setup with settings changed), ${items.length} library items each parsed by its object; after changes to registers, the setup and the settings it is sent back (${sent.length} messages: the all-registers dump, then 42h to the other algorithm and the setup dump: rewriteOnSend) at the librarian's pace, and a second dump equals the first byte for byte`, d);
  }

  // ------------------------------------------------------------------ pacing
  {
    const d = [];
    const xs = Array.from({ length: quick ? 16 : 128 }, (_, i) => { const x = L.romPreset(i % 65); L.setName(x, `PACE ${i}`); return x; });
    for (const [i, x] of xs.entries()) sendBack(sl.store(0, i, ctx, x));
    exchange(b, [], { quiet: cyc(500) });
    xs.forEach((x, i) => d.push(...diffs(x, reg(i)).slice(0, 1).map((y) => `register ${i + 1} ${y}`)));
    // live edits the editor's minGap apart (the page faders and patches of the algorithm loaded)
    send(L.registerLoadMessages(1, xs[1][0], 0, false));
    sync();
    const data = objData.effect;
    const ps = eff.params.filter((p) => p.lxp && !p.readOnly && !view(p, data, ctx).hidden && p.key !== 'alg' && !/^b\d/.test(p.key));
    for (let k = 0; k < (quick ? 60 : 300); k++) {
      const p = ps[k % ps.length];
      const pv = view(p, data, ctx);
      const [lo, hi] = ends(pv);
      const v = pv.options ? pv.options[(k * 7919) % pv.options.length][0] : lo + ((k * 7919) % (hi - lo + 1));
      objData.effect = data;
      take(send(setParam(eff, data, p, v, ctx) || [], { paced: true }));
      data.set(objData.effect);
    }
    take(exchange(b, [], { quiet: cyc(1500) }));
    data.set(objData.effect);
    d.push(...diffs(data, setup(), moving(setup())).slice(0, 3).map((y) => `burst ${y}`));
    // Play, then at once an edit, a register dump and Store (the editor's pace: minGap + gapAfter)
    for (const i of [16, 57]) {
      sync();
      for (const m of L.presetMessages(i, 0, false)) take(send(m, { paced: true }));
      const x = L.romPreset(i);
      const p = eff.params.find((q) => q.key === 'b2');
      take(send(setParam(eff, x, p, 77, ctx), { paced: true }));
      send(sl.store(0, 100, ctx, L.romPreset(i - 10)), { paced: true });
      send(L.storeMessage(110), { paced: true });
      exchange(b, [], { quiet: cyc(1500) });
      d.push(...diffs(x, setup(), new Set([...outputs, ...moving(setup())])).slice(0, 2).map((y) => `play ${i + 1} then edit ${y}`));
      d.push(...diffs(L.romPreset(i - 10), reg(100)).slice(0, 2).map((y) => `play ${i + 1} then store ${y}`));
      d.push(...diffs(x, reg(110), new Set([...outputs, ...moving(reg(110))])).slice(0, 2).map((y) => `play ${i + 1} then Store ${y}`));
    }
    d.push(...errors());
    if (b.missedTicks !== missed0) d.push(`${b.missedTicks - missed0} timer interrupts missed`);
    ok(`pacing (def.gapAfter: 0.9 s after a load, a program change, 40h / 41h and a setup dump, 0.45 s after 42h, 0.4 s after SIZE, 0.35 s after a patch byte, a dump's wire time + 20 ms): ${xs.length} register dumps back to back at the librarian's pace, ${quick ? 60 : 300} live edits ${def.minGap} ms apart (with the patch output read-backs), Play followed at once by an edit, a register dump and Store: all taken, no 8251 overrun or lost byte, no timer interrupt lost`, d);
  }
  ok('no bus access outside the board model', [...b.unknown.keys()].slice(0, 6));
}

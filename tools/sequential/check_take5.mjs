// Runs the Sequential Take 5's own Main OS 2.1.0.2 in unicorn (tools/sequential/take5_emu.py: the OS booted to its main
// loop, MIDI fed through its own input step, MIDI task and UI state machine) against the editor (js/devices/defs/seq-take5.js)
// and prints "all as the OS" when everything agrees:
//  1. the Basic Program: the edit buffer an empty flash loads (06 reply) = initProgram() (with the empty slot's name);
//  2. edit buffer dumps (03) of random programs (values over their maxima included) and the 384 published factory
//     programs: the OS's 06 reply = clampProgram();
//  3. program dumps (02) into user slots, then selected (CC 32 bank + program change): the OS's flash = the bytes sent,
//     its 05 reply = them with zeros after 954, its 06 reply = loadProgram() (the format byte and Overdrive Mix upgrade);
//  4. every program parameter, the length, the name and 640 sequence bytes by the editor's NRPN messages: the OS's
//     parameter setter gets the parameter and value the editor means, and the 06 reply = the editor's program;
//  5. every global by its NRPN: the OS's global setter gets it, the 0E reply = the editor's globals (decodeGlobals);
//  6. the identity reply; the requests the editor sends; bank select + program change reach the slot recall() means;
//  7. alternative tunings (MIDI Tuning Standard) into slots 1-64: stored and selected as the global Scale; one dump keeps
//     key 127's last byte from the input ring (takeTuning); the editor's two dumps (Send, .syx, the Head Library items,
//     a preset; after a dump, an identity request between, on DIN) store all 401 bytes; requests answered right after;
//  8. the sequence: the OS's own rest / tie getters (0x8941C404 / 0x8941C470) and its next-untied-step function
//     (0x8941C568) on random sequences agree with the editor's step parameters and laneNotes();
//  9. the sequencer playing: the OS's player (0x8941C598) run tick by tick on the default and 15 random sequences (rests,
//     ties, velocity 0, lengths, clock divides): its note-ons and releases = laneNotes() at the editor's step timing;
// 10. the bytes the ARM OS only passes on: edit buffer dumps with random values in them and Reverb Type Off / Reverb: the
//     OS's words into the mailboxes to both SHARC+ cores carry each one; the cores' own message handlers, run in
//     tools/sequential/sharc_emu.mjs (take5_sharc.mjs), do with each what the editor says (core 1 only stores it, core 2
//     ignores it; 55 sets the reverb slot's type), and the reverb slot, built and switched by core 2's own code, runs
//     its Off engine for Off and the reverb for Reverb (and Off with Reverb On off).
//
//   node tools/sequential/check_take5.mjs [Take5_Main_v2.1.0.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/take5/fw/Take 5 Main OS 2.1.0.2 and Panel OS 1.1.2/Take5_Main_v2.1.0.2.syx');
const SOUNDS = path.join(ROOT, 're/sequential/take5/sounds');
const T5 = await import('../../js/devices/defs/seq-take5.js');
const { unpackMS } = await import('../../js/devices/defs/dsi-common.js');
const { tuningInit, tuningFrame, setKeyPitch, setTuningName, takeTuning } = await import('../../js/devices/defs/oberheim-ob6-tuning.js');
const def = T5.default;
const prog = def.objects[0];
const fails = [];
const fail = (what) => { if (fails.length < 60) console.log('FAIL', what); fails.push(what); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't5c-'));
function emu(cases) {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(cases));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/take5_emu.py'), SYX, 'midi', path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  for (const r of out) if (r.error) fail(`${r.name}: ${r.error}`);
  return out;
}
let seed = 0x7a5e;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const USB = 1; // the default MIDI Syx Cable: SysEx on USB
const flat = (msgs) => msgs.flat();
const split = (bytes) => { const out = []; let cur = null; for (const b of bytes) { if (b === 0xf0) cur = [b]; else if (cur) { cur.push(b); if (b === 0xf7) { out.push(cur); cur = null; } } } return out; };
const replies = (sent) => split(sent.usb);
const dumpOf = (raw, at) => unpackMS(raw.slice(at, -1), T5.PROGRAM_SIZE);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diff = (a, b) => { const d = []; for (let i = 0; i < a.length && d.length < 6; i++) if (a[i] !== b[i]) d.push(`${i}: ${a[i]} != ${b[i]}`); return d.join(', '); };
const res = {};

// ------------------------------------------------------------------ the factory programs
const factory = [];
for (const f of ['Take5-Factory-Programs-Set1_v2', 'Take5-Factory-Programs-Set2']) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.syx') && !e.name.startsWith('._') ? [path.join(d, e.name)] : []));
  for (const file of walk(path.join(SOUNDS, f))) {
    const d = fs.readFileSync(file);
    for (let i = 0; i < d.length;) { const j = d.indexOf(0xf7, i); if (j < 0) break; factory.push(Array.from(d.subarray(i, j + 1))); i = j + 1; }
  }
}
if (factory.length !== 384 || !factory.every(T5.isProgram)) fail(`factory programs: ${factory.length}`);

// ------------------------------------------------------------------ 1-3: dumps
const randomProgram = () => {
  const d = new Uint8Array(T5.PROGRAM_SIZE);
  for (let p = 0; p < T5.PROGRAM_SIZE; p++) { const r = T5._test.RANGE.get(p); d[p] = rnd(5) === 0 ? rnd(256) : rnd(Math.min(r.max, 255) + 1); }
  if (rnd(3) === 0) d[173] = rnd(30); // BPM under 30
  if (rnd(2)) d[194] = rnd(4); // the format byte
  return d;
};
const progs = [...Array.from({ length: 60 }, randomProgram), ...factory.map((m) => unpackMS(m.slice(6, -1), T5.PROGRAM_SIZE))];
const cases = [];
cases.push({ name: 'basic', port: USB, steps: [[T5.requestEdit()]] });
for (let i = 0; i < progs.length; i += 40) {
  const chunk = progs.slice(i, i + 40);
  cases.push({ name: `edit ${i}`, port: USB, steps: chunk.map((d) => [T5.editFrame(d), T5.requestEdit()]) });
}
const stored = progs.filter((_, i) => i % 3 === 0).slice(0, 96).map((d, i) => ({ d, bank: i % 16, prog: (i * 7) % 16 }));
for (let i = 0; i < stored.length; i += 24) {
  const chunk = stored.slice(i, i + 24);
  cases.push({ name: `store ${i}`, port: USB,
    steps: chunk.map(({ d, bank, prog: p }) => [T5.programFrame(d, bank, p), T5.requestProgram(bank, p), ...prog.slots.recall(bank, p, { channel: 0 }), T5.requestEdit()]) });
}
let out = emu(cases);
{
  const [basic] = replies(out[0].sent[0]);
  const want = T5.initProgram(); T5.setName(want, 'Basic P1');
  if (!basic || !T5.isEdit(basic)) fail('basic: no edit buffer reply');
  else if (!same(dumpOf(basic, 4), want)) fail(`basic program: ${diff(dumpOf(basic, 4), want)}`);
  let n = 0;
  for (const c of out.filter((r) => r.name.startsWith('edit'))) {
    const base = Number(c.name.split(' ')[1]);
    c.sent.forEach((s, k) => {
      const [r] = replies(s), want2 = T5.clampProgram(progs[base + k]);
      n++;
      if (!r || !T5.isEdit(r)) fail(`edit ${base + k}: no reply`);
      else if (!same(dumpOf(r, 4), want2)) fail(`edit ${base + k}: ${diff(dumpOf(r, 4), want2)}`);
      else if (!same(T5.decodeProgram(r).data, want2)) fail(`edit ${base + k}: decodeProgram`);
    });
  }
  res.editDumps = n;
  let m = 0;
  for (const c of out.filter((r) => r.name.startsWith('store'))) {
    const base = Number(c.name.split(' ')[1]);
    c.sent.forEach((s, k) => {
      const { d, bank, prog: p } = stored[base + k];
      const [r5, r6] = replies(s);
      m++;
      const zeros = new Uint8Array(T5.PROGRAM_SIZE); zeros.set(d);
      if (!r5 || !T5.isProgram(r5) || r5[4] !== bank || r5[5] !== p) fail(`store ${bank}/${p}: no 05 reply`);
      else { const all = unpackMS(r5.slice(6, -1), 4102); if (!same(all.subarray(0, T5.PROGRAM_SIZE), d) || all.subarray(T5.PROGRAM_SIZE).some((x) => x)) fail(`store ${bank}/${p}: 05 reply ${diff(all, zeros)}`); }
      if (!r6 || !same(dumpOf(r6, 4), T5.loadProgram(d))) fail(`store ${bank}/${p}: loaded ${r6 ? diff(dumpOf(r6, 4), T5.loadProgram(d)) : 'no reply'}`);
      if (r5 && !same(T5.decodeProgram(r5).data, T5.loadProgram(d))) fail(`store ${bank}/${p}: decodeProgram`);
    });
  }
  res.storedPrograms = m;
}

// ------------------------------------------------------------------ 4: every parameter by NRPN
{
  const base = T5.initProgram();
  const isStep = (p) => /^Step /.test(p.group);
  const params = T5.PARAMS.filter((p) => p.nrpn != null && !p.readOnly && !isStep(p));
  const steps = T5.PARAMS.filter(isStep).filter((_, i) => i % 2 === 0);
  const nameText = () => Array.from({ length: 20 }, () => String.fromCharCode(32 + rnd(95))).join('');
  const plan = [];
  for (const chunk of [params, steps.slice(0, 320), steps.slice(320)]) {
    const d = Uint8Array.from(base);
    const stepMsgs = [], expect = [];
    for (const p of chunk) {
      const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max;
      const min = p.min ?? 0;
      const v = min + rnd(max - min + 1);
      p.set(d, v);
      stepMsgs.push(p.send ? p.send(v, { channel: 0 }, d) : prog.sendParam(p, v, d, { channel: 0 }));
      expect.push(p);
    }
    T5.setName(d, nameText());
    stepMsgs.push(prog.nameField.send(d, { channel: 0 }));
    plan.push({ d, expect, steps: stepMsgs });
  }
  const outs = emu(plan.map((pl, i) => ({ name: `nrpn ${i}`, port: USB, globals: { 7: 2 }, steps: [...pl.steps, [T5.requestEdit()]] })));
  let n = 0;
  outs.forEach((r, ci) => {
    const { d, expect } = plan[ci];
    expect.forEach((p, k) => {
      const sets = r.sets[k];
      n++;
      // a rest / tie byte is sent whole (the editor's byte at the end may differ for the other steps sharing it)
      if (/^Step (Rests|Ties)/.test(p.group)) { if (!sets.some(([q]) => q === p.offset)) fail(`NRPN ${p.nrpn} (${p.label}): no write of ${p.offset}`); return; }
      const v = p.get(d);
      if (!sets.some(([q, x]) => q === p.offset && x === v)) fail(`NRPN ${p.nrpn} (${p.label} = ${v}): the OS set ${JSON.stringify(sets)}`);
    });
    const [reply] = replies(r.sent[r.sent.length - 1]);
    if (!reply) fail(`nrpn ${ci}: no 06 reply`);
    else if (!same(dumpOf(reply, 4), d)) fail(`nrpn ${ci}: the program after the NRPNs ${diff(dumpOf(reply, 4), d)}`);
  });
  res.nrpnParameters = n;
}

// ------------------------------------------------------------------ 5-7: globals, identity, requests, tunings
{
  const globals = Uint8Array.from(T5.GLOBALS.map((g) => def.objects[2].init()[g.offset]));
  const msgs = [];
  const order = T5.GLOBALS.filter((g) => ![2, 7, 8, 9, 10].includes(g.offset)); // keep the channel, NRPN receive and SysEx path
  for (const g of order) {
    const max = Math.max(...g.options.map(([v]) => v));
    const v = rnd(max + 1);
    globals[g.offset] = v;
    msgs.push(def.objects[2].sendParam(g, v, globals, { channel: 0 }));
  }
  globals[7] = 2;
  const tun = Array.from({ length: 3 }, (_, i) => { const t = tuningInit(); t[0] = [1, 33, 64][i]; setTuningName(t, `Check ${i}`); for (let k = 0; k < 128; k++) setKeyPitch(t, k, (k << 14) + rnd(16384)); return t; });
  const cases3 = [
    { name: 'globals', port: USB, globals: { 7: 2 }, steps: [...msgs.map((m) => m), [T5.requestGlobals()]] },
    { name: 'identity', port: USB, steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]], [def.requests[0].bytes()], [def.requests[1].bytes()]] },
    { name: 'tunings', port: USB, steps: tun.map((t) => [tuningFrame(t)]), gtexts: [], flashRead: tun.map((t) => [(t[0] - 1 + 0x1790) * 0x200, 16 + 384]) },
  ];
  const [g, id, tu] = emu(cases3);
  let k = 0;
  for (const gp of order) {
    const sets = g.gsets[k++];
    if (!sets.some(([q, x]) => q === gp.offset && x === globals[gp.offset])) fail(`global ${gp.label}: the OS set ${JSON.stringify(sets)}`);
  }
  const [gr] = replies(g.sent[g.sent.length - 1]);
  if (!gr || !T5.isGlobals(gr)) fail('globals: no 0E reply');
  else if (!same(T5.decodeGlobals(gr), globals)) fail(`globals reply ${diff(T5.decodeGlobals(gr), globals)}`);
  else if (!same(gr, T5.globalsFrame(globals))) fail('globals reply: not globalsFrame()');
  res.globals = order.length;
  const [idr] = replies(id.sent[0]);
  if (!idr || !def.identity(idr) || def.describeIdentity(idr) !== 'Take 5 (main OS 2.1.0)') fail(`identity ${idr}`);
  else if (!same(idr, T5._test.identityReply(0x7f))) fail(`identity reply ${idr} != the demo's`);
  if (!replies(id.sent[1]).some(T5.isEdit) || !replies(id.sent[2]).some(T5.isGlobals)) fail('the requests list');
  tun.forEach((t, i) => { if (!tu.gsets[i].some(([q, x]) => q === 21 && x === t[0])) fail(`tuning ${t[0]}: not selected (${JSON.stringify(tu.gsets[i])})`); });
  if (tu.globals[21] !== 64) fail(`tunings: Scale ${tu.globals[21]}`);
  // one dump: the receiver (0x89409604, state 0x67) runs when the countdown 0x895F82DE, set to 400 after the sub-ID
  // (0x89409956), runs out, and reads 401 bytes from the input ring 0x896078FC: key 127's last byte is the ring's byte 404
  // from the dump's 7E (0 after start-up, then the dump before's): takeTuning; stored at (tt - 1 + 0x1790) * 0x200
  // (0x8940EC20: the name, then the keys)
  tun.forEach((t, i) => {
    const kept = Array.from(takeTuning(t, i ? tun[i - 1][400] : 0).subarray(1));
    if (!same(tu.flash[i], kept)) fail(`tuning ${t[0]}: flash ${diff(tu.flash[i], kept)}`);
  });
  res.tunings = tun.length;
}

// ------------------------------------------------------------------ 7: the editor's tunings, sent twice
{
  // each tuning twice (Send, the .syx export, the Head Library items, a preset): whole in the flash and selected as the
  // global Scale; one dump after an edit buffer dump takes that dump's data byte 404 (its data land from ring[0]); the
  // Take 5 answers requests right after the two copies (its UI stays in its main state)
  let tseed = 0x75e1;
  const trnd = (n) => { tseed = (tseed * 1103515245 + 12345) >>> 0; return (tseed >>> 8) % n; };
  const mkT = (slot, name) => { const t = tuningInit(); t[0] = slot; setTuningName(t, name); for (let k = 0; k < 128; k++) setKeyPitch(t, k, (k << 14) + trnd(16384)); t[400] |= 1; return t; };
  const tune = def.objects.find((o) => o.key === 'tuning');
  const ID_REQ = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
  const viaSend = (t) => tune.sendAll.build(t);
  const viaSyx = (t) => split(tune.toSyx(t));
  const preset = (t, label) => { let d = Uint8Array.from(t); tune.actions.find((a) => a.label === label).run({ data: d, setData: (x) => { d = x; } }); return d; };
  const dump = T5.initProgram();
  for (let p = 231; p < 953; p++) dump[p] = 1 + trnd(120);
  const dumpFrame = T5.editFrame(dump);
  const cases = [
    { what: 'one dump after an edit buffer dump', once: true, held: dumpFrame[4 + 404], steps: (t) => [[dumpFrame], [tuningFrame(t)]] },
    { what: 'Send', steps: (t) => [viaSend(t)] },
    { what: 'Send with an identity request between the two copies', steps: (t) => { const [a, b] = viaSend(t); return [[a], [ID_REQ], [b]]; } },
    { what: 'Send after an edit buffer dump', steps: (t) => [[dumpFrame], viaSend(t)] },
    { what: 'the .syx export on the MIDI DIN port', port: 0, globals: { 10: 0 }, steps: (t) => [viaSyx(t)] },
    { what: 'the Head Library item of the .syx export', steps: (t) => { const items = def.libraryItems(viaSyx(t)); return items.length === 1 ? [items[0].msgs] : [[ID_REQ]]; } },
    { what: 'the Head Library item of a file holding the tuning once', steps: (t) => [def.libraryItems([tuningFrame(t)])[0].msgs] },
    { what: 'the Just (C) preset, sent', make: (t) => preset(t, 'Just (C)'), steps: (t) => [viaSend(t)] },
  ].map((c, i) => ({ ...c, t: (c.make || ((x) => x))(mkT(3 + 7 * i, `Editor ${i}`)) }));
  const after = mkT(60, 'Requests');
  const out = emu([
    ...cases.map((c) => ({ name: `tuning: ${c.what}`, port: c.port ?? USB, globals: c.globals, steps: c.steps(c.t), flashRead: [[(c.t[0] - 1 + 0x1790) * 0x200, 16 + 384]] })),
    { name: 'tuning: requests right after it', port: USB, steps: [[...viaSend(after), T5.requestGlobals()]] },
  ]);
  let whole = 0;
  cases.forEach((c, i) => {
    const o = out[i], keep = c.once ? takeTuning(c.t, c.held) : c.t;
    if (c.once && same(Array.from(keep), Array.from(c.t))) fail(`${o.name}: the held byte is the sent one`);
    if (!same(o.flash[0], Array.from(keep.subarray(1))) || o.globals[21] !== c.t[0]) fail(`${o.name}: flash ${diff(o.flash[0], Array.from(keep.subarray(1)))}, Scale ${o.globals[21]}`);
    else if (!c.once) whole++;
  });
  const gr = replies(out[cases.length].sent[0]).find(T5.isGlobals);
  const answered = !!gr && T5.decodeGlobals(gr)[21] === after[0];
  if (!answered) fail('tuning: a 0E right after the two copies not answered with the tuning as the Scale');
  res.tuningsSentTwice = `${whole}/${cases.length - 1} (${cases.filter((c) => !c.once).map((c) => c.what).join('; ')}); one dump after an edit buffer dump takes that dump's byte 404` +
    `${answered ? '; a 0E right after the two copies answered' : ''}`;
}

// ------------------------------------------------------------------ 8: the sequence through the OS's own accessors
{
  const cases4 = [], seqs = [];
  for (let c = 0; c < 6; c++) {
    const d = T5.initProgram();
    d[231] = rnd(65);
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s++) {
      d[T5.noteAt(k, s)] = rnd(121); d[T5.velocityAt(k, s)] = rnd(4) ? 1 + rnd(127) : 0;
      if (rnd(4) === 0) d[T5.restAt(k, s)] |= 1 << (s & 7); else d[T5.restAt(k, s)] &= ~(1 << (s & 7));
      if (rnd(3) === 0) d[T5.tieAt(k, s)] |= 1 << (s & 7); else d[T5.tieAt(k, s)] &= ~(1 << (s & 7));
    }
    seqs.push(d);
    const calls = [];
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s++) calls.push([0x8941c404, k, s], [0x8941c470, k, s]);
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s += 7) calls.push([0x8941c568, k, s]);
    cases4.push({ name: `seq ${c}`, port: USB, steps: [[T5.editFrame(d)]], calls });
  }
  const outs = emu(cases4);
  outs.forEach((r, c) => {
    const d = seqs[c];
    let i = 0;
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s++) {
      const rest = !!r.calls[i++], tie = !!r.calls[i++];
      const pr = T5.PARAMS.find((p) => p.key === `s${s + 1}r${k + 1}`), pt = T5.PARAMS.find((p) => p.key === `s${s + 1}t${k + 1}`);
      if (rest !== !!pr.get(d) || rest !== T5.isRest(d, k, s)) fail(`seq ${c} lane ${k + 1} step ${s + 1}: rest ${rest}`);
      if (tie !== !!pt.get(d) || tie !== T5.isTie(d, k, s)) fail(`seq ${c} lane ${k + 1} step ${s + 1}: tie ${tie}`);
    }
    // the next untied step (0x8941C568): from s, on while the tie bit is set, never past length - 1
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s += 7) {
      const got = r.calls[i++];
      const len = d[231];
      let x = s;
      while (!(len - 1 <= x) && T5.isTie(d, k, x) && x + 1 < len) x++;
      if (len === 0) x = s; // 0 - 1 wraps: the OS returns at once
      if (got !== x >>> 0 && !(len === 0 && got === s)) fail(`seq ${c} lane ${k + 1}: next untied from ${s} = ${got}, the editor ${x}`);
    }
    // laneNotes: every note it plays starts on a step whose rest bit is clear and velocity set, held over the tie bits
    for (let k = 0; k < 5; k++) for (const nt of T5.laneNotes(d, k)) {
      if (T5.isRest(d, k, nt.step) || !d[T5.velocityAt(k, nt.step)]) fail(`seq ${c} lane ${k + 1}: a note on a rest`);
    }
  });
  res.sequences = seqs.length;
}

// ------------------------------------------------------------------ 9: the sequencer playing (0x8941C598 tick by tick)
{
  // ticks a step for each clock divide (the OS's clock runs 96 ticks a quarter note); the gate: n steps tied - half a step
  const TICKS = [192, 96, 48, 32, 24, 16, 12, 6];
  const seqs = [T5.initProgram()];
  for (let c = 0; c < 15; c++) {
    const d = T5.initProgram();
    d[231] = 1 + rnd(64); d[222] = rnd(8);
    for (let k = 0; k < 5; k++) for (let s = 0; s < 64; s++) {
      d[T5.noteAt(k, s)] = rnd(121); d[T5.velocityAt(k, s)] = rnd(5) ? 1 + rnd(127) : 0;
      const b = 1 << (s & 7);
      d[T5.restAt(k, s)] = rnd(4) === 0 ? d[T5.restAt(k, s)] | b : d[T5.restAt(k, s)] & ~b;
      d[T5.tieAt(k, s)] = rnd(3) === 0 ? d[T5.tieAt(k, s)] | b : d[T5.tieAt(k, s)] & ~b;
    }
    seqs.push(d);
  }
  const cyc = (d) => T5.sequenceLength(d) * TICKS[d[222]];
  fs.writeFileSync(path.join(tmp, 's.json'), JSON.stringify(seqs.map((d) => ({ frame: T5.editFrame(d), ticks: Math.min(2 * cyc(d), 4000) }))));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/take5_emu.py'), SYX, 'seq', path.join(tmp, 's.json'), path.join(tmp, 't.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const outs = JSON.parse(fs.readFileSync(path.join(tmp, 't.json'), 'utf8'));
  let notes = 0;
  outs.forEach((r, c) => {
    const d = seqs[c];
    if (r.error) { fail(`seq play ${c}: ${r.error}`); return; }
    const T = TICKS[d[222]], ticks = Math.min(2 * cyc(d), 4000);
    const want = [];
    for (let pass = 0; pass * cyc(d) < ticks; pass++) for (let k = 0; k < 5; k++) for (const n of T5.laneNotes(d, k)) {
      const on = pass * cyc(d) + n.step * T, off = on + n.steps * T - (T >> 1);
      if (on < ticks) want.push(`on ${on} ${n.note} ${n.velocity}`);
      if (off < ticks) want.push(`rel ${off} ${n.note}`);
    }
    const got = r.events.map((e) => (e[0] === 'on' ? `on ${e[1]} ${e[2]} ${e[3]}` : `rel ${e[1]} ${e[2]}`));
    want.sort(); got.sort();
    notes += want.filter((x) => x.startsWith('on')).length;
    if (!same(got, want)) {
      const g = new Set(got), w = new Set(want);
      fail(`seq play ${c} (length ${d[231]}, divide ${d[222]}): OS only ${got.filter((x) => !w.has(x)).slice(0, 4)} / editor only ${want.filter((x) => !g.has(x)).slice(0, 4)}`);
    }
  });
  res.playedSequences = seqs.length;
  res.playedNotes = notes;
}

// ------------------------------------------------------------------ 10: on to the SHARC+ cores (their own code)
{
  // the SHARC+ programs from the same update (tools/sequential/take5_ldr.py writes them next to the ARM image)
  const DIR = path.join(ROOT, 're/sequential/take5');
  if (!fs.existsSync(path.join(DIR, 'sharc2_blocks.txt'))) execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/take5_ldr.py'), SYX, DIR], { stdio: 'ignore' });
  const S = await import('./take5_sharc.mjs');
  const c1 = S.loadCore(1), c2 = S.loadCore(2);
  const kept = new Set(T5.PARAMS.filter((p) => p.group === 'Kept as read').map((p) => p.offset));
  const rev = T5.PARAMS.find((p) => p.key === 'p55');
  const progs = [0, 1, 2].map((c) => {
    const d = T5.initProgram();
    for (const p of S.FORWARDED_UNREAD) d[p] = rnd(T5._test.RANGE.get(p).max + 1);
    d[55] = c % 2;
    return d;
  });
  const outs = emu(progs.map((d, c) => ({ name: `sharc ${c}`, port: USB, steps: [[T5.editFrame(d)]] })));
  let words = 0;
  for (const [c, r] of outs.entries()) {
    const d = T5.clampProgram(progs[c]);
    const sent = r.sharc[0];
    for (const p of S.FORWARDED_UNREAD) {
      const v = d[p];
      // the OS passes the byte on to both cores (0x8941B864 -> 0x8940A4E4 -> the mailboxes 0x20004000 / 0x20005008)
      for (const core of [1, 2]) if (!sent.some(([k, w]) => k === core && w === ((p << 16) | v))) fail(`sharc ${c}: parameter ${p} = ${v} not sent to core ${core}`);
      words++;
      // and the cores' own handlers do with it what the editor says
      const e1 = S.effectOf(c1, p, v, await S.runHandler(c1, p, v));
      const e2 = S.effectOf(c2, p, v, await S.runHandler(c2, p, v));
      if (e1 !== 'store') fail(`parameter ${p}: core 1 ${e1}`);
      if (p === 55 ? e2 !== `type ${v} of the reverb slot` : e2 !== 'none' || !kept.has(p)) fail(`parameter ${p}: core 2 ${e2}`);
    }
    // Reverb Type as the editor shows it = the engine core 2's reverb slot runs (with Reverb On on)
    const eng = (await S.slotEngine(c2, S.C2.reverb, d[55])).engine;
    const shows = rev.options[d[55]][1];
    if ((shows === 'Reverb') !== (eng === S.C2.reverbEngine) || (shows === 'Off') !== (eng === S.C2.offEngineReverb)) fail(`Reverb Type ${shows}: core 2 runs ${eng.toString(16)}`);
  }
  if ((await S.slotEngine(c2, S.C2.reverb, 1, false)).engine !== S.C2.offEngineReverb) fail('Reverb On off: the reverb still runs');
  res.sharcWords = words;
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(res));
console.log(fails.length ? `${fails.length} differences` : 'all as the OS');
process.exitCode = fails.length ? 1 : 0;

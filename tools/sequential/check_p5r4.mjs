// Runs the Prophet-5 / Prophet-10 Rev4's own Main OS 2.1.0 in unicorn (tools/sequential/p5r4_emu.py: the ARM program
// booted to its scheduler start with the SPI flash modelled, MIDI fed through its own 1 ms input step, the MIDI task's
// CC / NRPN parser and the UI active object) against the editor (js/devices/defs/seq-prophet5rev4.js) and prints
// "all as the OS" when everything agrees:
//  1. the Basic Program: the edit buffer an empty flash loads (06 reply, OS words) = initProgram(); the globals = their
//     defaults (0E reply = initGlobals());
//  2. edit buffer dumps (03) of random programs (values over their maxima, old format bytes, every Mode), the 400
//     published factory programs (user and factory sets) and the 23 INHALT stack / split programs: the OS's edit
//     buffer = takeProgram();
//  3. program dumps (02) into user and factory slots: the OS's flash = the bytes sent (Mode 0 unless Stack / Split), its
//     05 reply = them, the program it then plays = takeProgram(); 4E writes the edit buffer into a slot;
//  4. every program parameter and the name by the editor's NRPN messages, to layer A and layer B: the OS's setter gets
//     the layer, parameter and value the editor means and its edit buffer = the editor's program; CC 80 switches the
//     panel to layer B in a stack program and Get / Send (06 / 03) then use it;
//  5. every global with an NRPN by the editor's messages (MIDI Channel last: the next message on the new channel): the
//     OS's global setter gets it, the 0E reply = the editor's globals;
//  6. the identity reply (Prophet-5, Prophet-10); the requests the editor sends; recall (CC 0, CC 32, program change)
//     selects the slot the editor means;
//  7. alternative tunings (MIDI Tuning Standard) into slots 1, 2, 63 and 64: stored in the flash and selected as Alt
//     Tuning (64 stored, not selectable); one dump keeps key 127's last byte from the input ring (takeTuning); the
//     editor's two dumps (Send, .syx, the Head Library items, a preset; after another tuning, an identity request
//     between, on DIN) store all 401 bytes; the state an MTS dump leaves the UI in (requests not answered) takes the
//     second copy;
//  8. a five-voice unit (no voice expansion): Stack / Split received as Normal, as takeProgram({voices: 5}).
//
//   node tools/sequential/check_p5r4.mjs [prophet5_main_2.1.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet5rev4/fw/main.syx');
const SOUNDS = path.join(ROOT, 're/sequential/prophet5rev4/sounds');
const P5 = await import('../../js/devices/defs/seq-prophet5rev4.js');
const { unpackMS, packMS } = await import('../../js/devices/defs/dsi-common.js');
const { tuningInit, tuningFrame, setKeyPitch, setTuningName, takeTuning } = await import('../../js/devices/defs/seq-prophet5rev4-tuning.js');
const def = P5.default;
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const fails = [];
const fail = (what) => { if (fails.length < 60) console.log('FAIL', what); fails.push(what); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p5c-'));
function emu(cases) {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(cases));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p5r4_emu.py'), SYX, 'midi', path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  for (const r of out) if (r.error) fail(`${r.name}: ${r.error}`);
  return out;
}
let seed = 0x5a4e;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const USB = 1; // MIDI SysEx is USB by default (global 5)
const AO = 0x20057390;
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diff = (a, b) => { const out = []; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(`${i}: ${a[i]} != ${b[i]}`); return out.slice(0, 6).join(', '); };
const flat = (ms) => ms.flat();
const res = {};
const readSyx = (file) => {
  const d = fs.readFileSync(file), out = [];
  for (let i = 0; ;) { const s = d.indexOf(0xf0, i); if (s < 0) break; const e = d.indexOf(0xf7, s); out.push(Array.from(d.subarray(s, e + 1))); i = e + 1; }
  return out;
};
const FACTORY = [...readSyx(path.join(SOUNDS, 'Prophet-5+10-Factory-Programs-ReadMe1.03/P5_Factory_Programs_USER_v1.03.syx')),
  ...readSyx(path.join(SOUNDS, 'Prophet-5+10-Factory-Programs-ReadMe1.03/P5_Factory_Programs_FACTORY_v1.03.syx'))];
if (FACTORY.length !== 400 || !FACTORY.every(P5.isProgram)) fail(`factory programs: ${FACTORY.length}`);
const rawOf = (m) => unpackMS(m.slice(6, -1), 99);
const edit = (r, k, layer = 0) => r.edits[k][layer];
const replyData = (bytes) => { if (!P5.isEdit(bytes) && !P5.isProgram(bytes)) return null; return P5.decodeProgram(bytes).data; };
const firstSysex = (b, cmd) => { const i = b.findIndex((x, j) => x === 0xf0 && b[j + 3] === cmd); if (i < 0) return null; return b.slice(i, b.indexOf(0xf7, i) + 1); };

// ------------------------------------------------------------------ 1. the Basic Program and the default globals
{
  const [r] = emu([{ name: 'basic', port: USB, steps: [[P5.requestEdit()], [P5.requestGlobals()]], editEach: true }]);
  const init = P5.initProgram();
  if (!same(edit(r, 0), Array.from(init))) fail(`basic program: ${diff(edit(r, 0), init)}`);
  const reply = firstSysex(r.sent[0].usb, 0x03);
  if (!reply || !prog.match(reply) || !same(Array.from(prog.decode(reply)), Array.from(init))) fail('basic program 06 reply');
  const g = firstSysex(r.sent[1].usb, 0x0f);
  if (!g || !glob.match(g)) fail('globals reply');
  else if (!same(Array.from(glob.decode(g)), Array.from(glob.init()))) fail(`default globals: ${diff(Array.from(glob.decode(g)), Array.from(glob.init()))}`);
  res.basic = 'ok';
}

// ------------------------------------------------------------------ 2. edit buffer dumps: random and factory
{
  const progs = [];
  for (let c = 0; c < 120; c++) {
    const d = new Uint8Array(99);
    for (let p = 0; p < 99; p++) {
      const r = P5._test.RANGE.get(p);
      d[p] = rnd(5) === 0 ? rnd(256) : rnd(r.max + 1);
    }
    d[92] = [0, 1, 2, 3, 4, 4, 4, 60, 255, 5, 200][rnd(11)];
    d[89] = rnd(4);
    progs.push(d);
  }
  for (const m of FACTORY) progs.push(rawOf(m));
  // the published INHALT stack / split programs (one of its 24 messages has command 00: not a program, the OS ignores it)
  for (const m of readSyx(path.join(SOUNDS, 'INHALT-Stack-and-Split-Programs.syx'))) if (P5.isProgram(m)) progs.push(rawOf(m));
  // the raw bytes (the format byte as it is: the editor itself always sends format 4), as a unit or another editor sends them
  const cases = [];
  for (let i = 0; i < progs.length; i += 60) cases.push({ name: `edit ${i}`, port: USB, steps: progs.slice(i, i + 60).map((d) => [rawEdit(d)]), editEach: true });
  const outs = emu(cases);
  let n = 0;
  outs.forEach((r, ci) => r.edits.forEach(([a], k) => {
    const src = progs[ci * 60 + k];
    const want = P5.takeProgram(src);
    if (!same(a, Array.from(want))) fail(`edit dump ${ci * 60 + k}: ${diff(a, want)}`);
    n++;
  }));
  res.editDumps = n;
}
function rawEdit(d) {
  // an 03 message carrying exactly these 99 bytes (the format byte included), as a unit or another editor sends it
  const x = new Uint8Array(133);
  x.set(d.subarray(0, 99));
  return [0xf0, 0x01, 0x32, 0x03, ...packMS(x), 0xf7];
}

// ------------------------------------------------------------------ 3. program dumps into slots, 05 replies, 4E
{
  const slots = [[0, 0], [0, 39], [4, 17], [5, 0], [9, 39], [7, 20]];
  const cases = slots.map(([g, p], k) => {
    const m = FACTORY[(k * 67) % 400];
    const raw = Array.from(m);
    raw[4] = g; raw[5] = p;
    return { name: `slot ${g}:${p}`, port: USB, steps: [[raw], [P5.requestProgram(g, p)], [P5.requestEdit()]], editEach: true, src: m };
  });
  // the editor's own store message for a user slot and its write-edit (4E)
  const d = P5.takeProgram(rawOf(FACTORY[123]));
  P5.setName(d, 'Editor Store');
  cases.push({ name: 'store', port: USB, steps: [[prog.slots.store(2, 33, {}, d)], [P5.requestProgram(2, 33)], [P5.editFrame(P5.initProgram())], [P5.writeEdit(3, 5)], [P5.requestProgram(3, 5)]], editEach: true });
  const outs = emu(cases.map(({ src, ...c }) => c));
  outs.slice(0, slots.length).forEach((r, k) => {
    const [g, p] = slots[k];
    const raw = rawOf(cases[k].src);
    const reply = firstSysex(r.sent[1].usb, 0x02);
    if (!reply || !P5.isProgram(reply) || reply[4] !== g || reply[5] !== p) { fail(`slot ${g}:${p}: no 05 reply`); return; }
    // the flash keeps the bytes sent (Mode not Stack / Split -> Normal), the reply carries them
    const kept = Array.from(raw); if (kept[89] !== 2 && kept[89] !== 3) kept[89] = 0;
    const got = Array.from(unpackMS(reply.slice(6, -1), 99));
    if (!same(got, kept)) fail(`slot ${g}:${p} 05 reply: ${diff(got, kept)}`);
    if (!same(Array.from(P5.decodeProgram(reply).data), Array.from(P5.takeProgram(raw)))) fail(`slot ${g}:${p} decode`);
    // the program it plays after the dump
    if (!same(edit(r, 0), Array.from(P5.takeProgram(raw)))) fail(`slot ${g}:${p} loaded: ${diff(edit(r, 0), P5.takeProgram(raw))}`);
  });
  const r = outs[slots.length];
  const reply = firstSysex(r.sent[1].usb, 0x02);
  if (!reply || !same(Array.from(P5.decodeProgram(reply).data), Array.from(d)) || P5.nameOf(P5.decodeProgram(reply).data) !== 'Editor Store') fail('editor store -> 05');
  const w = firstSysex(r.sent[4].usb, 0x02);
  if (!w || !same(Array.from(P5.decodeProgram(w).data), Array.from(P5.initProgram()))) fail('4E write edit -> 05');
  res.slots = slots.length + 2;
}

// ------------------------------------------------------------------ 4. every parameter by NRPN, layers A and B; CC 80
{
  const steps = [], want = [];
  const base = P5.initProgram();
  base[89] = 2; // a stack program: layer B exists
  steps.push([P5.editFrame(base)]);
  want.push(null);
  for (const layer of [0, 1]) {
    P5._test.unit.layer = layer;
    for (const p of prog.params) {
      if (p.readOnly) continue;
      const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max;
      for (const v of [max, rnd(max + 1)]) {
        const d = layer === 0 ? Uint8Array.from(base) : P5.initProgram();
        p.set(d, v);
        const out = prog.sendParam(p, v, d, { channel: 0 });
        steps.push(out);
        want.push([layer, p.offset, v]);
      }
    }
    // the name
    const d = P5.initProgram();
    P5.setName(d, layer ? 'Layer B Name' : 'Layer A Name');
    steps.push(prog.nameField.send(d, { channel: 0 }));
    want.push(['name', layer, d]);
  }
  P5._test.unit.layer = 0;
  // Get / Send through layer B (CC 80 first)
  const bProg = P5.takeProgram(rawOf(FACTORY[3]));
  P5._test.unit.layer = 1;
  const sendB = prog.sendAll.build(bProg, { channel: 0 });
  P5._test.unit.layer = 0;
  // a stack program again (the Mode tests above left layer A's Mode as they set it)
  steps.push(prog.sendParam(prog.params.find((p) => p.offset === 89), 2, base, { channel: 0 })); want.push(null);
  steps.push(sendB); want.push(['sendB']);
  steps.push([P5.selectLayer(0, 1), P5.requestEdit()]); want.push(['getB']);
  steps.push([P5.selectLayer(0, 0), P5.requestEdit()]); want.push(['getA']);
  const [r] = emu([{ name: 'nrpn', port: USB, steps, editEach: true }]);
  let n = 0;
  const nameAfter = [null, null];
  r.edits.forEach(([a, b, layer], k) => {
    const w = want[k];
    if (!w) return;
    if (w[0] === 'name') {
      const got = (w[1] ? b : a).slice(P5.NAME_AT, P5.NAME_AT + P5.NAME_LENGTH);
      if (!same(got, Array.from(w[2].subarray(P5.NAME_AT, P5.NAME_AT + P5.NAME_LENGTH)))) fail(`name layer ${w[1]}: ${got}`);
      n++; return;
    }
    if (w[0] === 'sendB') { if (!same(b, Array.from(bProg)) || layer !== 1) fail(`Send to layer B: ${diff(b, bProg)} layer ${layer}`); n++; return; }
    if (w[0] === 'getB' || w[0] === 'getA') {
      const reply = firstSysex(r.sent[k].usb, 0x03);
      const exp = w[0] === 'getB' ? b : a;
      if (!reply || !same(Array.from(prog.decode(reply)), exp.map((x) => x))) fail(`${w[0]}: the 06 reply is not that layer`);
      n++; return;
    }
    const [lay, p, v] = w;
    const s = r.sets[k];
    if (!s.some(([l, pp, vv, src]) => l === lay && pp === p && vv === v && src === 1)) fail(`NRPN layer ${lay} parameter ${p} = ${v}: the setter got ${JSON.stringify(s.slice(0, 3))}`);
    const got = (lay ? b : a)[p];
    if (got !== v) fail(`NRPN layer ${lay} parameter ${p} = ${v}: the edit buffer has ${got}`);
    n++;
  });
  res.nrpn = n;
}

// ------------------------------------------------------------------ 5. globals by NRPN; 0E reply
{
  const steps = [], want = [];
  const gd = glob.init();
  const order = glob.params.filter((p) => p.nrpn != null && !p.readOnly && p.key !== 'g1');
  for (const p of order) {
    const max = p.options ? Math.max(...p.options.map(([v]) => v)) : p.max;
    // Param Rcv / MIDI Control: values that keep the next messages working
    const v = p.key === 'g4' ? 1 : p.key === 'g3' ? 2 : p.key === 'g5' ? 1 : rnd(max + 1);
    p.set(gd, v);
    steps.push(glob.sendParam(p, v, gd, { channel: 0 }));
    want.push([p.number, v]);
  }
  // MIDI Channel last: 5, then a global on channel 5 must be taken
  const chP = glob.params.find((p) => p.key === 'g1');
  chP.set(gd, 5);
  steps.push(glob.sendParam(chP, 5, gd, { channel: 0 })); want.push([1, 5]);
  const tp = glob.params.find((p) => p.key === 'g0');
  tp.set(gd, 3);
  steps.push(glob.sendParam(tp, 3, gd, { channel: 4 })); want.push([0, 3]);
  steps.push([P5.requestGlobals()]); want.push(null);
  const [r] = emu([{ name: 'globals', port: USB, steps }]);
  want.forEach((w, k) => {
    if (!w) return;
    if (!r.gsets[k].some(([g, v, src]) => g === w[0] && v === w[1] && src === 1)) fail(`global ${w[0]} = ${w[1]}: the setter got ${JSON.stringify(r.gsets[k])}`);
  });
  const g = firstSysex(r.sent[steps.length - 1].usb, 0x0f);
  if (!g) fail('no 0E reply');
  else {
    const got = Array.from(glob.decode(g));
    const exp = Array.from(gd).map((x, i) => (glob.params[i].nrpn == null ? got[i] : x));
    if (!same(got, exp)) fail(`globals reply: ${diff(got, exp)}`);
    if (!same(got.slice(0, 29), r.globals.map((x) => x & 0xff))) fail('globals reply vs OS words');
  }
  res.globals = order.length + 2;
}

// ------------------------------------------------------------------ 6. identity, requests, recall
{
  const recall = prog.slots.recall(7, 29, { channel: 0 });
  const [r, r10] = emu([
    { name: 'identity', port: USB, steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]], recall, ...def.requests.map((q) => [q.bytes()])], read: [[AO + 0x88, 8, 'b']] },
    { name: 'identity 10', port: USB, poke: [[0x20057545, 1, 1]], steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] },
  ]);
  const id = r.sent[0].usb;
  if (!def.identity(id) || !same(id, P5._test.identityReply(0x7f, false)) || def.describeIdentity(id) !== 'Prophet-5 Rev4 (main OS 2.1.0)') fail(`identity ${id}`);
  const id10 = r10.sent[0].usb;
  if (!def.identity(id10) || !same(id10, P5._test.identityReply(0x7f, true)) || !/^Prophet-10/.test(def.describeIdentity(id10))) fail(`identity Prophet-10 ${id10}`);
  // recall: factory group 3 (7), program 29 = bank 4 program 6
  const sel = r.read[0];
  if (sel[0] !== 1 || sel[2] !== 2 || sel[4] !== 3 || sel[6] !== 5) fail(`recall F3 4 6: the OS selected ${sel}`);
  if (!prog.match(firstSysex(r.sent[2].usb, 0x03) || [])) fail('edit buffer request');
  if (!glob.match(firstSysex(r.sent[3].usb, 0x0f) || [])) fail('globals request');
  res.identity = 'ok';
}

// ------------------------------------------------------------------ 7. alternative tunings
{
  const tunings = [1, 2, 63, 64].map((slot) => {
    const d = tuningInit();
    d[0] = slot;
    setTuningName(d, `Tuning ${slot}`);
    for (let k = 0; k < 128; k++) setKeyPitch(d, k, (k << 14) + rnd(16384));
    return d;
  });
  const [r] = emu([{ name: 'tunings', port: USB, steps: tunings.map((d) => [tuningFrame(d)]), flashRead: tunings.map((d) => [(d[0] - 1 + 0x2848) * 0x200, 16 + 384]) }]);
  tunings.forEach((d, k) => {
    const slot = d[0];
    const want = slot <= 63 ? slot : 0;
    if (!r.gsets[k].some(([g, v]) => g === 11 && v === slot)) fail(`tuning ${slot}: not selected`);
    // the name and keys 0-126 and key 127's note and fraction MSB as sent; key 127's fraction LSB is not: the
    // dispatcher runs after 400 of the 401 bytes it reads (counter 400, 0x20034B3A), so the last one comes from the
    // SysEx input ring before it arrives (an earlier message's byte, or 0): takeTuning
    const f = r.flash[k];
    const kept = Array.from(takeTuning(d, k ? tunings[k - 1][400] : 0).subarray(1));
    if (!same(f, kept)) fail(`tuning ${slot}: flash ${diff(f, kept)}`);
    if (k === tunings.length - 1 && r.globals[11] !== want) fail(`tuning 64: Alt Tuning ${r.globals[11]}`);
  });

  // the editor's messages: each tuning twice (Send, the .syx export, the Head Library items, a preset), whole in the flash
  // ((tt - 1 + 0x2848) * 0x200) and selected as Alt Tuning; the state an MTS dump leaves the UI in (0x200387B8: requests
  // not answered until the Panel Timer has counted 84 down) takes the second copy
  const tun = def.objects.find((o) => o.key === 'tuning');
  const ID_REQ = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
  const WAIT = { wait: true }; // that state over (p5r4_emu.py wait_received)
  const COUNT = AO + 0x164; // the messages it counts
  const mkT = (slot, name) => { const t = tuningInit(); t[0] = slot; setTuningName(t, name); for (let k = 0; k < 128; k++) setKeyPitch(t, k, (k << 14) + rnd(16384)); t[400] |= 1; return t; };
  const viaSend = (t) => tun.sendAll.build(t);
  const viaSyx = (t) => { const b = tun.toSyx(t), out = []; for (let i = 0; i < b.length;) { const e = b.indexOf(0xf7, i); out.push(b.slice(i, e + 1)); i = e + 1; } return out; };
  const preset = (t, label) => { let d = Uint8Array.from(t); tun.actions.find((a) => a.label === label).run({ data: d, setData: (x) => { d = x; } }); return d; };
  const other = mkT(40, 'Other');
  const cases = [
    { what: 'Send', steps: (t) => [viaSend(t)] },
    { what: 'Send with an identity request between the two copies', steps: (t) => { const [a, b] = viaSend(t); return [[a], [ID_REQ], [b]]; } },
    { what: 'Send after another tuning', steps: (t) => [[tuningFrame(other)], viaSend(t)] },
    { what: 'Send with that state over between the two copies', steps: (t) => { const [a, b] = viaSend(t); return [[a], [WAIT], [b]]; } },
    { what: 'the .syx export on the MIDI DIN port', port: 0, globals: { 5: 0 }, steps: (t) => [viaSyx(t)] },
    { what: 'the Head Library item of the .syx export', steps: (t) => { const items = def.libraryItems(viaSyx(t)); return items.length === 1 ? [items[0].msgs] : [[ID_REQ]]; } },
    { what: 'the Head Library item of a file holding the tuning once', steps: (t) => [def.libraryItems([tuningFrame(t)])[0].msgs] },
    { what: 'the Just (C) preset, sent', make: (t) => preset(t, 'Just (C)'), steps: (t) => [viaSend(t)] },
  ].map((c, i) => ({ ...c, t: (c.make || ((x) => x))(mkT(3 + 7 * i, `Editor ${i}`)) }));
  const screen = mkT(62, 'State');
  const out = emu([
    ...cases.map((c) => ({ name: `tuning: ${c.what}`, port: c.port ?? USB, globals: c.globals, steps: c.steps(c.t), flashRead: [[(c.t[0] - 1 + 0x2848) * 0x200, 16 + 384]] })),
    { name: 'tuning: requests after it', port: USB, steps: [[...viaSend(screen), P5.requestGlobals(), P5.requestEdit()]], read: [[COUNT, 4, 'b']] },
    { name: 'tuning: requests after that state', port: USB, steps: [[...viaSend(screen)], [WAIT, P5.requestGlobals()]] },
  ]);
  let whole = 0;
  cases.forEach((c, i) => {
    const o = out[i];
    if (!same(o.flash[0], Array.from(c.t.subarray(1))) || o.globals[11] !== c.t[0]) fail(`${o.name}: flash ${diff(o.flash[0], Array.from(c.t.subarray(1)))}, Alt Tuning ${o.globals[11]}`);
    else whole++;
  });
  const st = out[cases.length], after = out[cases.length + 1];
  const count = st.read[0].reduce((a, x, k) => a + (x << (8 * k)), 0);
  const anyReply = (s) => [...s.usb, ...s.din].includes(0xf0);
  const stOk = !anyReply(st.sent[0]) && count === 2;
  const g = firstSysex(after.sent[1].usb, 0x0f);
  const afterOk = !!g && glob.decode(g)[11] === screen[0];
  if (!stOk) fail(`tuning: right after the two copies (count ${count}) a request was answered`);
  if (!afterOk) fail('tuning: after that state no 0E answer with the tuning as Alt Tuning');
  res.tunings = tunings.length;
  res.tuningsSentTwice = `${whole}/${cases.length} (${cases.map((c) => c.what).join('; ')})${stOk ? '; the second copy taken in the state 0x200387B8 (count 2), 0E / 06 then not answered' : ''}${afterOk ? ', after it answered' : ''}`;
}

// ------------------------------------------------------------------ 8. a five-voice unit
{
  const progs = [2, 3, 1, 0].map((mode) => { const d = P5.takeProgram(rawOf(FACTORY[mode * 11])); d[89] = mode; return d; });
  const [r] = emu([{ name: 'five voices', port: USB, poke: [[0x2004e758, 5, 4]], steps: progs.map((d) => [P5.editFrame(d)]), editEach: true }]);
  r.edits.forEach(([a], k) => { if (!same(a, Array.from(P5.takeProgram(progs[k], { voices: 5 })))) fail(`five voices ${k}: ${diff(a, P5.takeProgram(progs[k], { voices: 5 }))}`); });
  res.fiveVoices = progs.length;
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(res));
console.log(fails.length ? `${fails.length} differences` : 'all as the OS');
process.exitCode = fails.length ? 1 : 0;

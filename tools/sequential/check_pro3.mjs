// Runs the Sequential Pro 3's own Main OS 1.2.1.0 in unicorn (tools/sequential/pro3_emu.py: the OS booted to its
// scheduler start, MIDI fed through its own input step, MIDI task and UI state machine) against the editor
// (js/devices/defs/seq-pro3.js) and prints "all as the OS" when everything agrees:
//  1. the Basic Program: the edit buffer an empty flash loads (06 reply) = initProgram();
//  2. edit buffer dumps (03) of the 512 factory programs (formats 1 and 2), the 128 add-on programs (formats 4 and 5),
//     40 random programs (values over their maxima, every format 0-5): the OS's 06 reply = loadProgram() (put together,
//     upgraded, clamped, split again);
//  3. program dumps (02) into user and factory slots, read back by 05 (the bytes as sent, zeros after 4093) and
//     selected by CC 32 + program change (the 06 reply = loadProgram());
//  4. every program parameter the editor sends by NRPN (the sound, the tracks, the name, 600 sequence bytes) and edits
//     the OS's setter follows up (the morph amount, the sequence buttons, chain places and track destinations sent as
//     the whole edit buffer, velocities on note tracks): the OS's parameter setter gets the parameter and value the
//     editor means, and the 06 reply = the editor's program;
//  5. every global with an NRPN: the OS's global setter gets it; the 0E reply = globalsFrame() of its globals;
//  6. the identity reply; 4E writes the edit buffer into a slot;
//  7. alternative tunings (MIDI Tuning Standard) into slots 1-64: stored at the flash and selected as the global Scale;
//     one dump keeps key 127's last byte from the input ring (takeTuning); the editor's two dumps (Send, .syx, the Head
//     Library items, a preset; after a dump, an identity request between, on DIN) store all 401 bytes; the received
//     screen;
//  8. the sequencer playing (pro3_emu.py seq: the player 0x884292F4 once a clock tick): what it schedules for every step
//     of the 16 tracks = sequencerSteps(); the edit buffer words it reads (none of the +80 / +96 bytes, velocities of
//     note tracks only);
//  9. wavetables (6A) into the OS's receiver, stored at the flash with their names; play lists: the 5D reply as the
//     editor reads it; one 5C keeps its first 128 bytes and takes the rest from the OS's input ring (takePlaylists); the
//     editor's two 5C (Send, .syx, the Head Library item; after a dump, a wavetable, an identity request between, on
//     DIN) set all 320 bytes in RAM, the flash and the 5D reply; the received screen; the complete dump's two 5D; the
//     stored lists read back at start-up;
// 10. the kept bytes and the SHARC+ voice program: not sent by a program load, sent by a live NRPN and only stored by
//     the SHARC+ handler (pro3_sharc.mjs);
// 11. the step screen (queue row 52a): the value display 0x8841415C for every value the step screen hands it = the
//     editor's texts; the step screen 0x88410748 drawn (pro3_emu.py steps) for every track and step on each page in
//     programs with every track kind = stepScreen();
// 12. the tracker's merged cells (stepCell): typed edits sent as their NRPNs reach the setter as meant, and the 06
//     reply = the editor's program.
//
//   node tools/sequential/check_pro3.mjs [Pro3_Main_1.2.1.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/pro3/fw/Pro-3-OS-1.2.1.0/Main OS - Install then Restart Synth/Pro3_Main_1.2.1.0.syx');
const SOUNDS = path.join(ROOT, 're/sequential/pro3/sounds');
const P3 = await import('../../js/devices/defs/seq-pro3.js');
const { unpackMS, nrpn } = await import('../../js/devices/defs/dsi-common.js');
const { tuningInit, tuningFrame, setKeyPitch, setTuningName, takeTuning } = await import('../../js/devices/defs/oberheim-ob6-tuning.js');
const def = P3.default;
const prog = def.objects[0];
const fails = [];
const fail = (what) => { if (fails.length < 150) console.log('FAIL', what); fails.push(what); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p3c-'));
function emu(cases) {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(cases));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, 'midi', path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  for (const r of out) if (r.error) fail(`${r.name}: ${r.error}`);
  return out;
}
const emuAsync = (cases, tag) => new Promise((resolve, reject) => {
  const i = path.join(tmp, `${tag}.i.json`), o = path.join(tmp, `${tag}.o.json`);
  fs.writeFileSync(i, JSON.stringify(cases));
  execFile('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, 'midi', i, o], { maxBuffer: 1 << 28 }, (err) => {
    if (err) { reject(err); return; }
    const out = JSON.parse(fs.readFileSync(o, 'utf8'));
    for (const r of out) if (r.error) fail(`${r.name}: ${r.error}`);
    resolve(out);
  });
});
let seed = 0x3e03;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const USB = 1; // the default MIDI Sysex Cable: SysEx on USB
const flat = (msgs) => msgs.flat();
const split = (bytes) => { const out = []; let cur = null; for (const b of bytes) { if (b === 0xf0) cur = [b]; else if (cur) { cur.push(b); if (b === 0xf7) { out.push(cur); cur = null; } } } return out; };
const replies = (sent) => split(sent.usb);
const dumpOf = (raw, at) => unpackMS(raw.slice(at, -1), P3.PROGRAM_SIZE);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diff = (a, b, max = 6) => { const d = []; let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { n++; if (d.length < max) d.push(`${i}: ${a[i]} != ${b[i]}`); } return d.join(', ') + (n > d.length ? ` (${n} bytes)` : ''); };
const res = {};
const msgs = (file) => split([...fs.readFileSync(file)]);
const programsIn = (file) => msgs(file).filter(P3.isProgram).map((m) => unpackMS(m.slice(6, -1), P3.PROGRAM_SIZE));

// ------------------------------------------------------------------ 1-2: the Basic Program; edit buffer dumps
const factory = programsIn(path.join(SOUNDS, 'Pro3-Factory-Programs-ReadMe1.01/Pro3-Factory-Programs-ReadMe1.01/P3_Factory_Sounds_v1.01.syx'));
const addOn = programsIn(path.join(SOUNDS, 'Pro-3-Add-on-Program-BankREADME/Pro 3 Add-on Program Bank+README/Pro 3 Add-on Program Bank.syx'));
if (factory.length !== 512 || addOn.length !== 128) fail(`published programs: ${factory.length} + ${addOn.length}`);
const randomProgram = (format) => {
  const d = new Uint8Array(P3.PROGRAM_SIZE);
  for (let p = 0; p < d.length; p++) d[p] = rnd(8) === 0 ? rnd(256) : rnd(P3._test.MAX[p] > 255 ? 256 : P3._test.MAX[p] + 1);
  d[320] = format;
  for (let t = 3; t < 16; t++) d[358 + t] = rnd(4) === 0 ? 255 : rnd(204);
  return d;
};
const randoms = Array.from({ length: 40 }, (_, i) => randomProgram(i % 6));
// a flash as a unit has it: a program in every slot (the factory programs in banks 0-3 and again in 4-7), so a program
// whose Morph Source is on finds its morph target (an empty slot would make the OS build a "Basic P<n>" program there)
const FLASH_IMAGE = path.join(tmp, 'flash.bin');
{
  const img = Buffer.alloc(1024 * 4096);
  for (let s = 0; s < 1024; s++) Buffer.from(Array.from(factory[s % 512])).copy(img, s * 4096);
  fs.writeFileSync(FLASH_IMAGE, img);
}
const FLASH_FILES = [[0x400000, FLASH_IMAGE]];
const edits = [...factory, ...addOn, ...randoms];
{
  const CHUNK = 80;
  let n = 0, ok = 0;
  const basic = emu([{ name: 'basic', port: USB, steps: [[P3.requestEdit()]] }])[0];
  const basicWant = P3.setName(prog.init(), 'Basic P1'); // the empty flash's U1 P1, named by the OS (sprintf: a 0 after it)
  basicWant[329] = 0;
  const b = replies(basic.sent[0]).find(P3.isEdit);
  if (!b || !same(Array.from(dumpOf(b, 4)), Array.from(basicWant))) fail(`Basic Program: ${b ? diff(dumpOf(b, 4), basicWant) : 'no reply'}`);
  // the chunks run in parallel, each on its own freshly booted OS
  const starts = Array.from({ length: Math.ceil(edits.length / CHUNK) }, (_, j) => j * CHUNK);
  const runs = await Promise.all(starts.map((i) => emuAsync([{ name: `edits ${i}`, port: USB, flashFiles: FLASH_FILES, steps: edits.slice(i, i + CHUNK).map((d) => [P3.editFrame(d), P3.requestEdit()]) }], `e${i}`)));
  let wavetableLoads = 0;
  for (const [j, i] of starts.entries()) {
    const part = edits.slice(i, i + CHUNK);
    const r = runs[j][0];
    wavetableLoads += r.wavetables.length;
    part.forEach((d, k) => {
      n++;
      const reply = replies(r.sent[k] || { usb: [] }).find(P3.isEdit);
      const want = P3.loadProgram(d);
      if (!reply) { fail(`edit ${i + k}: no reply`); return; }
      const got = dumpOf(reply, 4);
      if (!same(Array.from(got), Array.from(want))) fail(`edit ${i + k} (format ${d[320]}): ${diff(got, want)}`);
      else ok++;
      if (!same(Array.from(P3.decodeProgram(reply).data), Array.from(want))) fail(`edit ${i + k}: decodeProgram`);
    });
  }
  res.edits = `${ok}/${n} edit buffer dumps (512 factory, 128 add-on, 40 random) as the OS loads them (${wavetableLoads} wavetable copies to the SHARC+ on the way)`;
}

// ------------------------------------------------------------------ 3: program dumps into slots, read back, selected
{
  const slots = [[0, 0], [1, 5], [2, 64], [3, 127], [4, 0], [7, 127]];
  const steps = [], want = [];
  slots.forEach(([bk, pg], i) => {
    const d = i < 3 ? factory[i * 50] : randoms[i];
    steps.push([P3.programFrame(d, bk, pg)], [P3.requestProgram(bk, pg)], [...prog.slots.recall(bk, pg, { channel: 0 }), P3.requestEdit()]);
    want.push(d);
  });
  const r = emu([{ name: 'slots', port: USB, flashFiles: FLASH_FILES, steps }])[0];
  let ok = 0;
  slots.forEach(([bk, pg], i) => {
    const back = replies(r.sent[3 * i + 1]).find(P3.isProgram);
    const sel = replies(r.sent[3 * i + 2]).find(P3.isEdit);
    const sent = Array.from(want[i]);
    if (!back || back[4] !== bk || back[5] !== pg || !same(Array.from(unpackMS(back.slice(6, -1), 4096)), [...sent, 0, 0, 0])) fail(`slot ${bk}/${pg}: 05 reply ${back ? diff(unpackMS(back.slice(6, -1), 4096), [...sent, 0, 0, 0]) : 'none'}`);
    else if (!sel || !same(Array.from(dumpOf(sel, 4)), Array.from(P3.loadProgram(want[i])))) fail(`slot ${bk}/${pg}: selected ${sel ? diff(dumpOf(sel, 4), P3.loadProgram(want[i])) : 'no reply'}`);
    else ok++;
  });
  res.slots = `${ok}/${slots.length} program dumps stored (user and factory banks), read back by 05 and selected by CC 32 + program change`;
}

// ------------------------------------------------------------------ 4: every program parameter by NRPN
{
  const ps = prog.params.filter((p) => p.nrpn != null && !p.readOnly && !(p.key.startsWith('s') && !p.key.match(/^s[A-D][vkdrta]\d+_\d+$/)));
  const steps = [], wants = [];
  const base = prog.init();
  let d = Uint8Array.from(base);
  // a parameter as the editor shows it for the current program (a step's range and read-only state follow its track)
  const view = (p) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
  const pick = (p) => { const q = view(p); return q.options ? q.options[rnd(q.options.length)][0] : (q.min ?? 0) + rnd((q.max ?? 255) - (q.min ?? 0) + 1); };
  const byKey = new Map(prog.params.map((p) => [p.key, p]));
  const stepSample = ps.filter((p) => /^s[A-D]/.test(p.key));
  const chosen = [...ps.filter((p) => !/^s[A-D]/.test(p.key)).map((p) => [p]), ...Array.from({ length: 600 }, () => [stepSample[rnd(stepSample.length)]])];
  // the setter's own follow-up edits, on purpose: the morph amount cleared by a morph source change; the sequence
  // buttons in the Single and Extended seq modes (the last lit one kept); chain places (sent whole); a track's
  // destination moved between 16-bit and 8-bit kinds with its steps edited in between (sent whole); velocities under
  // 128 on a note track
  const scripted = [['p308', 200], ['p304', 3], ['p430', 0], ['p432', 1], ['p434', 1], ['p434', 0], ['p430', 1], ['p431', 1], ['p433', 1], ['p431', 0],
    ['p436', 3], ['p437', 0], ['td5', 24], ...Array.from({ length: 6 }, (_, k) => [`sBv5_${k + 1}`]), ['td5', 150], ...Array.from({ length: 6 }, (_, k) => [`sBd5_${k + 1}`]),
    ...Array.from({ length: 4 }, (_, k) => [`sBv5_${k + 3}`]), ['td5', 0], ['td6', 120], ...Array.from({ length: 4 }, (_, k) => [`sCk6_${k + 1}`, 40 + k]),
    ['sAk1_3', 50], ['sAk1_4', 200]];
  for (const [key, v] of scripted) chosen.push([byKey.get(key), v]);
  let whole = 0;
  for (const [p, fixed] of chosen) {
    if (view(p).readOnly) continue;
    p.set(d, fixed ?? pick(p));
    const value = p.get(d);
    const msg = prog.sendParam(p, value, d, { channel: 0 });
    if (!msg) { fail(`${p.key}: nothing sent`); continue; }
    steps.push(msg);
    if (msg.length === 1 && P3.isEdit(msg[0])) { whole++; wants.push(null); continue; }
    // the NRPN carries the parameter's number and the value the editor means (a bit field's whole byte)
    if (((msg[0][2] << 7) | msg[1][2]) !== p.number) fail(`NRPN ${p.key}: number ${(msg[0][2] << 7) | msg[1][2]}`);
    wants.push([p.number, (msg[2][2] << 7) | msg[3][2], p.key]);
  }
  const nameMsgs = prog.nameField.send(P3.setName(d, 'Editor Check 2026!'), { channel: 0 });
  // the OS starts from the editor's base program (an 03 dump), then takes the changes: its live edit buffer = the editor's
  const r = emu([{ name: 'nrpn', port: USB, flashFiles: FLASH_FILES, steps: [[P3.editFrame(base)], ...steps, nameMsgs, [P3.requestEdit()]] }])[0];
  r.sets.shift(); r.sent.shift();
  let ok = 0;
  wants.forEach((w, i) => {
    if (!w) return;
    const [num, v, key] = w;
    const s = (r.sets[i] || []).filter((x) => x[0] === num);
    if (!s.length || s[s.length - 1][1] !== v) fail(`NRPN ${key} (${num}) = ${v}: setter ${JSON.stringify(r.sets[i])}`);
    else ok++;
  });
  const reply = split(r.sent[r.sent.length - 1].usb.length ? r.sent[r.sent.length - 1].usb : r.sent[r.sent.length - 1].din).find(P3.isEdit);
  const want = d;
  if (!reply || !same(Array.from(dumpOf(reply, 4)), Array.from(want))) fail(`after the NRPNs: ${reply ? diff(dumpOf(reply, 4), want, 60) : 'no reply'}`);
  res.nrpn = `${ok}/${wants.length - whole} program NRPNs (${chosen.length - 600 - scripted.length} parameters, 600 sequence bytes, ${scripted.length} edits the setter follows up) reach the setter as meant; ` +
    `${whole} chain / track destination changes sent as the whole edit buffer; the name; the 06 reply = the editor's program (the setter's follow-up edits included)`;
}

// ------------------------------------------------------------------ 5-6: globals; identity; 4E
{
  const gobj = def.objects.find((o) => o.key === 'global');
  const gps = gobj.params.filter((p) => p.nrpn != null && !p.readOnly && p.key !== 'g2' && p.key !== 'g10' && p.key !== 'g7' && p.key !== 'g8');
  const steps = [], wants = [];
  for (const p of gps) {
    const v = p.options ? p.options[rnd(p.options.length)][0] : rnd(p.max + 1);
    steps.push(gobj.sendParam(p, v, null, { channel: 0 }));
    wants.push([p.number, v, p.key]);
  }
  const r = emu([{ name: 'globals', port: USB, steps: [...steps, [P3.requestGlobals()], [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] }])[0];
  let ok = 0;
  wants.forEach(([g, v, key], i) => {
    const s = (r.gsets[i] || []).filter((x) => x[0] === g);
    if (!s.length || s[s.length - 1][1] !== v) fail(`global ${key} = ${v}: ${JSON.stringify(r.gsets[i])}`); else ok++;
  });
  const gr = replies(r.sent[steps.length]).find(P3.isGlobals);
  if (!gr || !same(Array.from(P3.decodeGlobals(gr)), r.globals.map((x) => x & 0xff))) fail(`globals reply ${gr ? diff(P3.decodeGlobals(gr), r.globals.map((x) => x & 0xff)) : 'none'}`);
  if (gr && !same(gr, P3.globalsFrame(r.globals.map((x) => x & 0xff)))) fail('globalsFrame');
  const id = replies(r.sent[steps.length + 1]).find((m) => m[1] === 0x7e);
  if (!id || !same(id, P3._test.identityReply(0x7f)) || !def.identity(id)) fail(`identity ${JSON.stringify(id)}`);
  res.globals = `${ok}/${wants.length} global NRPNs reach the global setter; the globals reply = globalsFrame() of the OS's globals; the identity`;
  // 4E: the edit buffer written into a slot and read back
  const d = factory[7];
  const r2 = emu([{ name: '4E', port: USB, steps: [[P3.editFrame(d)], [P3.saveEdit(1, 9)], [P3.requestProgram(1, 9)]] }])[0];
  const back = replies(r2.sent[2]).find(P3.isProgram);
  const want = [...P3.loadProgram(d)];
  // 4E names the stored program from the write dialog's text (UI + 0x188: the name of the program last selected on the
  // unit, empty after the boot), not from the edit buffer: compared without the name
  const got = back ? Array.from(unpackMS(back.slice(6, -1), P3.PROGRAM_SIZE)) : null;
  const noName = (a) => a.map((x, p) => (p >= 321 && p <= 340 ? 0 : x));
  if (!got || !same(noName(got), noName(want))) fail(`4E: ${got ? diff(noName(got), noName(want)) : 'no reply'}`);
  else res.save = `4E writes the edit buffer into the slot (05 reply = it, the name from the write dialog: ${JSON.stringify(P3.nameOf(Uint8Array.from(got)))})`;
}

// ------------------------------------------------------------------ 7: alternative tunings
{
  const steps = [], want = [];
  for (const slot of [1, 2, 33, 64]) {
    const t = tuningInit();
    t[0] = slot;
    setTuningName(t, `Check ${slot}`);
    for (let k = 0; k < 128; k++) setKeyPitch(t, k, k * 16384 + rnd(16384));
    steps.push([tuningFrame(t)]);
    want.push(t);
  }
  const r = emu([{ name: 'tunings', port: USB, steps, flashRead: [1, 2, 33, 64].map((s) => [(s - 1 + 0x1790) * 0x200, 16 + 384]) }])[0];
  let ok = 0;
  want.forEach((t, i) => {
    const f = r.flash[i];
    const name = String.fromCharCode(...f.slice(0, 16)).replace(/\0/g, ' ').trimEnd();
    // the OS's receiver runs after 400 of the 401 data bytes (the countdown 0x88648314 set to 400 at 0x884090A4) and
    // reads the last one (key 127's fine low 7 bits) from its input ring before it has arrived: 0 after start-up, then the
    // dump before's (takeTuning)
    const kept = Array.from(takeTuning(t, i ? want[i - 1][400] : 0).subarray(1));
    if (name !== `Check ${t[0]}` || !same(f, kept)) fail(`tuning ${t[0]}: ${name} ${diff(f, kept)}`); else ok++;
  });
  if (r.globals[23] !== 64) fail(`tuning: global Scale ${r.globals[23]}`);

  // the editor's messages: each tuning twice (Send, the .syx export, the Head Library item, a preset), whole at the flash
  // (name and keys, 0x8840D110) and selected as the global Scale; one dump after an edit buffer dump takes key 127's last
  // byte from that dump's data byte 404 (its data land from ring[0]); the demo keeps what the OS keeps
  let tseed = 0x7a11;
  const trnd = (n) => { tseed = (tseed * 1103515245 + 12345) >>> 0; return (tseed >>> 8) % n; };
  const mkT = (slot, name) => { const t = tuningInit(); t[0] = slot; setTuningName(t, name); for (let k = 0; k < 128; k++) setKeyPitch(t, k, k * 16384 + trnd(16384)); t[400] |= 1; return t; };
  const tun = def.objects.find((o) => o.key === 'tuning');
  const ID_REQ = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
  const WAIT = { wait: true }; // the "Received N sysex messages." screen over (pro3_emu.py wait_received)
  const RECEIVED = 0x88649614 + 0x260; // the received screen's count (UI + 0x260, state 0x8841804C)
  const viaSend = (t) => tun.sendAll.build(t);
  const viaSyx = (t) => split(tun.toSyx(t));
  const preset = (t, label) => { let d = Uint8Array.from(t); tun.actions.find((a) => a.label === label).run({ data: d, setData: (x) => { d = x; } }); return d; };
  const dumpFrame = P3.editFrame(edits.find((p) => P3.editFrame(p)[4 + 404] > 1)); // an 03 whose data byte 404 is not 0
  const cases = [
    { what: 'one dump after an edit buffer dump', once: true, held: dumpFrame[4 + 404], steps: (t) => [[dumpFrame], [tuningFrame(t)]] },
    { what: 'Send', steps: (t) => [viaSend(t)] },
    { what: 'Send with an identity request between the two copies', steps: (t) => { const [a, b] = viaSend(t); return [[a], [ID_REQ], [b]]; } },
    { what: 'Send after an edit buffer dump', steps: (t) => [[dumpFrame], viaSend(t)] },
    { what: 'Send with the received screen over between the two copies', steps: (t) => { const [a, b] = viaSend(t); return [[a], [WAIT], [b]]; } },
    { what: 'the .syx export on the MIDI DIN port', port: 0, globals: { 10: 0 }, steps: (t) => [viaSyx(t)] },
    { what: 'the Head Library item of the .syx export', steps: (t) => { const items = def.libraryItems(viaSyx(t)); return items.length === 1 ? [items[0].msgs] : [[ID_REQ]]; } },
    { what: 'the Head Library item of a file holding the tuning once', steps: (t) => [def.libraryItems([tuningFrame(t)])[0].msgs] },
    { what: 'the Just (C) preset, sent', make: (t) => preset(t, 'Just (C)'), steps: (t) => [viaSend(t)] },
  ].map((c, i) => ({ ...c, t: (c.make || ((x) => x))(mkT(3 + 7 * i, `Editor ${i}`)) }));
  // the received screen: a 0E right after the two copies gets no answer (the screen counts 2), one after it does
  const screen = mkT(60, 'Screen');
  const out = emu([
    ...cases.map((c) => ({ name: `tuning: ${c.what}`, port: c.port ?? USB, globals: c.globals, steps: c.steps(c.t), flashRead: [[(c.t[0] - 1 + 0x1790) * 0x200, 16 + 384]] })),
    { name: 'tuning: the received screen', port: USB, steps: [[...viaSend(screen), P3.requestGlobals()]], read: [[RECEIVED, 4, 'b']] },
    { name: 'tuning: after the received screen', port: USB, steps: [[...viaSend(screen)], [WAIT, P3.requestGlobals()]] },
  ]);
  let whole = 0;
  cases.forEach((c, i) => {
    const o = out[i], keep = c.once ? takeTuning(c.t, c.held) : c.t;
    const sim = def.simulate();
    for (const step of c.steps(c.t)) for (const m of step) if (Array.isArray(m)) sim.handle(m);
    if (c.once && same(Array.from(keep), Array.from(c.t))) fail(`${o.name}: the held byte is the sent one`);
    if (!same(o.flash[0], Array.from(keep.subarray(1))) || o.globals[23] !== c.t[0]) fail(`${o.name}: flash ${diff(o.flash[0], Array.from(keep.subarray(1)))}, Scale ${o.globals[23]}`);
    else if (!same(Array.from(sim.state.tunings[c.t[0] - 1]), Array.from(keep)) || sim.state.globals[23] !== c.t[0]) fail(`${o.name}: the demo keeps ${diff(sim.state.tunings[c.t[0] - 1], keep)}`);
    else if (!c.once) whole++;
  });
  const scr = out[cases.length], after = out[cases.length + 1];
  const count = scr.read[0].reduce((a, x, k) => a + (x << (8 * k)), 0);
  const scrOk = !replies(scr.sent[0]).some(P3.isGlobals) && count === 2;
  const g = replies(after.sent[1]).find(P3.isGlobals);
  const afterOk = !!g && P3.decodeGlobals(g)[23] === screen[0];
  if (!scrOk) fail(`tuning: during the received screen (count ${count}) a 0E was answered`);
  if (!afterOk) fail('tuning: after the received screen no 0E answer with the tuning as the global Scale');
  res.tunings = `${ok}/4 single MTS dumps stored at the flash with key 127's last byte from the input ring (0 after start-up, then the dump before's), the last selected as the global Scale; ` +
    `one dump after an edit buffer dump takes that dump's byte 404; ${whole}/${cases.length - 1} times the editor's two dumps store all 401 bytes and select the tuning, the demo the same ` +
    `(${cases.filter((c) => !c.once).map((c) => c.what).join('; ')})${scrOk ? '; the second copy taken during the "Received 2 sysex messages." screen, a 0E then not answered' : ''}${afterOk ? ', after it answered' : ''}`;
}

// ------------------------------------------------------------------ 8: the sequencer playing (0x884292F4 tick by tick)
{
  // the program in by 03, the play button's start, then the player once a clock tick: what it schedules for each step
  // of the 16 tracks = sequencerSteps() (Single seq mode, forward, no swing; random sequences: lengths, values,
  // velocities, durations, rests, ties, ratchets; random destinations of every kind, mutes, Para Seq / Paraphonic,
  // Note Trig/Step, the played sequence A-D, clock divides 16th-64th); the edit buffer words it reads on the way
  const progs = [];
  for (let c = 0; c < 10; c++) {
    let d = prog.init();
    for (let p = 445; p < P3.PROGRAM_SIZE; p++) d[p] = rnd(256);
    for (let s = 0; s < 4; s++) for (let t = 0; t < 16; t++) d[P3.lengthAt(s, t)] = 1 + rnd(16);
    const kinds = [() => rnd(100), () => 100 + rnd(4), () => 104 + rnd(4), () => 108 + rnd(32), () => 140 + rnd(32), () => 172 + rnd(16), () => 188 + rnd(15), () => 0];
    for (let t = 3; t < 16; t++) d[358 + t] = kinds[rnd(kinds.length)]();
    for (let t = 0; t < 16; t++) d[374 + t] = rnd(8) === 0 ? 2 : 0;
    d[430] = 0; d[422] = 0; d[423] = 0; d[302] = 0; d[351] = 4 + rnd(4);
    d[428] = rnd(2); d[64] = rnd(2); d[426] = c === 3 ? 0 : 1; d[29] = c === 5 ? 1 : 0;
    for (let s = 0; s < 4; s++) d[431 + s] = s === c % 4 ? 1 : 0;
    d = P3.loadProgram(d);
    progs.push(d);
  }
  const STEPS_RUN = 34;
  const cases = progs.map((d, i) => ({ frame: P3.editFrame(d), ticks: STEPS_RUN * P3.STEP_TICKS[d[351]], watch: i < 3 }));
  fs.writeFileSync(path.join(tmp, 's.json'), JSON.stringify(cases));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, 'seq', path.join(tmp, 's.json'), path.join(tmp, 'so.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'so.json'), 'utf8'));
  let n = 0, notes = 0, okCases = 0;
  const key = (e) => JSON.stringify(e);
  const reads = new Set();
  out.forEach((r, i) => {
    if (r.error) { fail(`sequencer ${i}: ${r.error}`); return; }
    for (const p of r.reads || []) reads.add(p);
    // velocities are read for note tracks only (the parameter tracks' velocity block is never read)
    const velTracks = new Set((r.reads || []).filter((p) => p >= 445 && (p - 445) % 912 >= 400 && (p - 445) % 912 < 656).map((p) => (((p - 445) % 912) - 400) >> 4));
    for (const t of velTracks) if (!P3.isNoteTrack(progs[i], t)) fail(`sequencer ${i}: the velocity of parameter track ${t + 1} read`);
    const got = r.events.map(([kind, , ...a]) => (kind === 'note' ? { kind, track: a[0], note: a[1], next: a[2], velocity: a[3], start: a[4], end: a[5], length: a[6] }
      : { kind, track: a[0], a: a[1], b: a[2], start: a[3], end: a[4], length: a[5] }));
    const want = P3.sequencerSteps(progs[i], STEPS_RUN);
    const gs = got.map(key).sort(), ws = want.map(key).sort();
    let bad = 0;
    for (let k = 0; k < Math.max(gs.length, ws.length); k++) if (gs[k] !== ws[k]) { if (bad < 4) fail(`sequencer ${i}: OS ${gs[k]} editor ${ws[k]}`); bad++; }
    if (!bad) okCases++;
    n += got.length; notes += got.filter((e) => e.kind === 'note').length;
  });
  // the edit buffer words the player read (three of the runs): none of the sequences' +80 / +96 bit bytes
  const spare = [...reads].filter((p) => p >= 445 && ((p - 445) % 912 >= 80) && ((p - 445) % 912 < 112));
  if (spare.length) fail(`the player read the +80 / +96 bytes ${spare.slice(0, 8).join(' ')}`);
  const vel = [...reads].filter((p) => p >= 445 && (p - 445) % 912 >= 400 && (p - 445) % 912 < 656).map((p) => (((p - 445) % 912) - 400) >> 4);
  res.sequencer = `${okCases}/${progs.length} programs played as sequencerSteps() says: ${n} scheduled steps (${notes} notes, the rest values) over ${STEPS_RUN} steps of 16 tracks; ` +
    `it read ${reads.size} edit buffer words, none of the +80 / +96 bytes, velocities of the note tracks only (${[...new Set(vel)].sort((a, b) => a - b).map((t) => t + 1).join(' ')})`;
}

// ------------------------------------------------------------------ 9: wavetables (6A) and play lists (5C / 5D)
{
  // the 32 published add-on wavetables decode (checksums as the OS checks them) and re-encode as sent (the OS keeps
  // 8 name characters: the 9th the files carry is sent as 0); three tables sent to the OS's receiver (0x884067E8),
  // renamed and moved: the samples land byte-swapped in the flash at 0x800000 + slot * 0x18000, the name at
  // 0x2FB000 + slot * 9
  const dir = path.join(SOUNDS, 'Pro-3-Add-on-Wavetables-33-64/Pro 3 Add-on Wavetables 33-64');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.syx')).sort();
  let dec = 0;
  const tables = [];
  for (const f of files) {
    const raw = [...fs.readFileSync(path.join(dir, f))];
    const t = P3.decodeWavetables(raw);
    if (!t || t.length !== 1) { fail(`wavetable ${f}: not decoded`); continue; }
    const again = P3.wavetableFrame(t[0]);
    const exp = raw.slice(); exp[16] = 0;
    if (!same(again, exp)) fail(`wavetable ${f}: re-encoded ${diff(again, exp)}`); else dec++;
    tables.push(t[0]);
  }
  const sendT = [Uint8Array.from(tables[0]), Uint8Array.from(tables[31]), P3.wavetableInit()];
  sendT[0][0] = 39; P3.setWavetableName(sendT[0], 'MM Check');
  sendT[1][0] = 63;
  for (let k = 9; k < P3.WT_SIZE; k++) sendT[2][k] = rnd(256);
  sendT[2][0] = 32; P3.setWavetableName(sendT[2], 'Random');
  const r = emu([{ name: 'wavetables', port: USB, steps: sendT.map((t) => [P3.wavetableFrame(t)]).concat([[P3.requestEdit()]]),
    flashRead: sendT.flatMap((t) => [[0x800000 + t[0] * 0x18000, 0x18000], [0x2fb000 + t[0] * 9, 9]]) }])[0];
  let stored = 0;
  sendT.forEach((t, i) => {
    const f = r.flash[2 * i], nm = r.flash[2 * i + 1];
    const swapped = Array.from({ length: 0x18000 }, (_, k) => t[9 + (k ^ 1)]);
    const name = [...Array.from(t.subarray(1, 9)), 0];
    if (!same(f, swapped) || !same(nm, name)) fail(`wavetable to slot ${t[0] + 1}: ${!same(f, swapped) ? `samples ${diff(f, swapped)}` : `name ${nm}`}`); else stored++;
  });
  if (!replies(r.sent[3]).find(P3.isEdit)) fail('after the wavetables: no edit buffer reply');
  res.wavetables = `${dec}/${files.length} published wavetables decoded and re-encoded; ${stored}/3 sent (moved, renamed, random samples) stored by the OS's receiver at the flash with their names`;

  // play lists (the 5D sender 0x88406380, the 5C receiver 0x884063CA): the 5D reply of an empty unit = playlistsInit();
  // random lists put where the OS keeps them (0x8867738A) come back by 5D as the editor reads them
  const PL_RAM = 0x8867738a, PL_FLASH = 0x2fa000;
  const randomLists = (maxBank = 8) => { const d = new Uint8Array(P3.PL_SIZE); for (let k = 0; k < P3.PL_SIZE; k += 2) { d[k] = rnd(maxBank); d[k + 1] = rnd(128); } return d; };
  const lists = randomLists();
  const plObj = def.objects.find((o) => o.key === 'playlist');
  const WAIT = { wait: true }; // the "Received N sysex messages." screen over (pro3_emu.py wait_received)
  const ID_REQ = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
  const before = P3.initProgram(); P3.setName(before, 'Before the lists');
  for (let p = 445; p < P3.PROGRAM_SIZE; p++) before[p] = rnd(128);
  // the editor's own messages: Send (sendAll), the .syx export, the Head Library item of a complete dump's two replies
  const ed = Array.from({ length: 7 }, (_, i) => randomLists(i === 4 ? 128 : 8)); // 4: banks over 7 (the OS makes them U1)
  const viaSend = (d) => plObj.sendAll.build(d);
  const viaSyx = (d) => split(plObj.toSyx(d));
  const viaLibrary = (d) => def.libraryItems([P3.playlistsFrame(d), P3.playlistsFrame(d)])[0].msgs;
  const editorCases = [
    { what: 'Send', port: USB, steps: (d) => [viaSend(d)] },
    { what: 'Send with an identity request between the two', port: USB, steps: (d) => { const [a, b] = viaSend(d); return [[a], [ID_REQ], [b]]; } },
    { what: 'Send after an edit buffer dump', port: USB, steps: (d) => [[P3.editFrame(before)], viaSend(d)] },
    { what: 'the .syx export on the MIDI DIN port', port: 0, globals: { 10: 0 }, steps: (d) => [viaSyx(d)] },
    { what: 'the .syx export with banks over 7', port: USB, steps: (d) => [viaSyx(d)] },
    { what: 'the Head Library item', port: USB, steps: (d) => [viaLibrary(d)] },
    { what: 'the Head Library item after a wavetable', port: USB, steps: (d) => [[P3.wavetableFrame(Object.assign(P3.wavetableInit(), { 0: 40 }))], viaLibrary(d)] },
  ];
  const plCases = [
    { name: 'play lists', port: USB, steps: [[P3.requestPlaylists()]] },
    { name: 'play lists 2', port: USB, poke: Array.from(lists, (v, k) => [PL_RAM + k, v, 1]), steps: [[P3.requestPlaylists()]] },
    // one 5C after start-up and one after an edit buffer dump: its first 128 bytes, the rest from the input ring
    { name: 'one 5C', port: USB, steps: [[P3.playlistsFrame(ed[0])], [WAIT, P3.requestPlaylists()]], read: [[PL_RAM, P3.PL_SIZE, 'b']] },
    { name: 'one 5C after a dump', port: USB, steps: [[P3.editFrame(before)], [P3.playlistsFrame(ed[1])], [WAIT, P3.requestPlaylists()]], read: [[PL_RAM, P3.PL_SIZE, 'b']] },
    ...editorCases.map((c, i) => ({ name: `editor lists: ${c.what}`, port: c.port, globals: c.globals, steps: [...c.steps(ed[i]), [WAIT, P3.requestPlaylists()]],
      read: [[PL_RAM, P3.PL_SIZE, 'b']], flashRead: [[PL_FLASH, 8 * 160]] })),
    // the received screen: a 5D right after the two 5C gets no answer, one after the screen is over does
    { name: 'the received screen', port: USB, steps: [[...viaSend(ed[0]), P3.requestPlaylists()], [WAIT, P3.requestPlaylists()]] },
    // the complete dump's step: two 5D in a row, two replies
    { name: 'complete dump step', port: USB, steps: [def.fullDump[def.fullDump.length - 1].bytes()] },
  ];
  const pl = emu(plCases);
  const plSteps = (c) => c.steps.map((s) => s.filter((m) => Array.isArray(m)));
  const r0 = replies(pl[0].sent[0]).find(P3.isPlaylists), r1 = replies(pl[1].sent[0]).find(P3.isPlaylists);
  if (!r0 || !same(Array.from(plObj.decode(r0)), Array.from(P3.playlistsInit()))) fail(`play lists: the empty unit's ${r0 ? diff(plObj.decode(r0), P3.playlistsInit()) : 'no reply'}`);
  let plOk = 0;
  if (!r1) fail('play lists: no reply');
  else {
    const got = plObj.decode(r1);
    // each entry as the play list screen reads it (0x8841786C: List 0x1D4, Set 0x1D8, position 0x1DC -> 0x88426630 /
    // 0x88426648): the editor's bank and program lists
    for (let set = 0; set < 10; set++) for (let list = 0; list < 4; list++) for (let pos = 0; pos < 4; pos++) {
      const at = 2 * (pos + 4 * (set + 10 * list)), k = `${set + 1}_${list + 1}_${pos + 1}`;
      const b = plObj.params.find((p) => p.key === `plb${k}`), q = plObj.params.find((p) => p.key === `plp${k}`);
      if (b.get(got) !== lists[at] || q.get(got) !== lists[at + 1]) fail(`play list ${k}: ${b.get(got)} ${q.get(got)}`); else plOk++;
    }
  }
  // the demo's model of the input ring (simulate) on the same messages: the play lists it keeps = the OS's
  const simLists = (c) => { const s = def.simulate(); for (const step of plSteps(c)) for (const m of step) s.handle(m); return s.state.playlists; };
  // what the OS keeps: in RAM, in the flash (32-bit words: bank, program), and in its 5D reply after the received screen
  const kept = (r) => {
    const ram = r.read[0], f = r.flash?.[0];
    const flash = f && Array.from({ length: P3.PL_SIZE }, (_, k) => { const w = 8 * (k >> 1) + 4 * (k & 1); return f[w] | (f[w + 1] << 8) | (f[w + 2] << 16) | (f[w + 3] << 24); });
    const last = r.sent[r.sent.length - 1];
    const reply = split([...last.usb, ...last.din]).find(P3.isPlaylists); // the DIN case answers on DIN
    return { ram, flash, reply: reply && Array.from(plObj.decode(reply)) };
  };
  let one = 0;
  [[2, P3.takePlaylists(ed[0])], [3, P3.takePlaylists(ed[1], P3.editFrame(before).slice(4 + 128, 4 + P3.PL_SIZE))]].forEach(([i, want]) => {
    const k = kept(pl[i]);
    if (!same(k.ram, Array.from(want)) || !same(k.reply || [], Array.from(want)) || same(k.ram, Array.from(ed[i - 2]))) fail(`${pl[i].name}: RAM ${diff(k.ram, want)} reply ${k.reply ? diff(k.reply, want) : 'none'}`);
    else if (!same(Array.from(simLists(plCases[i])), Array.from(want))) fail(`${pl[i].name}: the demo keeps ${diff(simLists(plCases[i]), want)}`);
    else one++;
  });
  let whole = 0;
  editorCases.forEach((c, i) => {
    const r = pl[4 + i], k = kept(r), want = Array.from(P3.takePlaylists(ed[i], ed[i].subarray(128)));
    const exact = i === 4 || same(want, Array.from(ed[i])); // banks over 7 become U1 (0)
    if (!exact || !same(k.ram, want) || !same(k.flash, want) || !same(k.reply || [], want)) fail(`${r.name}: RAM ${diff(k.ram, want)} flash ${diff(k.flash, want)} reply ${k.reply ? diff(k.reply, want) : 'none'}`);
    else if (!same(Array.from(simLists(plCases[4 + i])), want)) fail(`${r.name}: the demo keeps ${diff(simLists(plCases[4 + i]), want)}`);
    else if (!same(Array.from(plObj.fromSyx(split(plObj.toSyx(ed[i])))), want)) fail(`${r.name}: fromSyx`);
    else whole++;
  });
  const scr = pl[4 + editorCases.length], cd = pl[5 + editorCases.length];
  const scrOk = !replies(scr.sent[0]).some(P3.isPlaylists) && same(Array.from(plObj.decode(replies(scr.sent[1]).find(P3.isPlaylists) || [0, 0, 0, 0, 0])), Array.from(ed[0]));
  if (!scrOk) fail('play lists: a 5D during the received screen answered, or none after it');
  const cdOk = replies(cd.sent[0]).filter(P3.isPlaylists).length === 2;
  if (!cdOk) fail(`play lists: the complete dump's two 5D got ${replies(cd.sent[0]).filter(P3.isPlaylists).length} replies`);
  // the stored lists read back at start-up (0x8840CF48: the flash 0x2FA000 before the boot)
  const reboot = emu([{ name: 'play lists after a restart', port: USB, bootFlash: [[PL_FLASH, pl[4].flash[0]]], steps: [[P3.requestPlaylists()]] }])[0];
  const rb = replies(reboot.sent[0]).find(P3.isPlaylists);
  const rebootOk = !!rb && same(Array.from(plObj.decode(rb)), Array.from(ed[0]));
  if (!rebootOk) fail(`play lists after a restart: ${rb ? diff(plObj.decode(rb), ed[0]) : 'no reply'}`);
  res.playlists = `the 5D reply = the empty unit's lists and ${plOk}/160 entries of lists the OS holds; ${one}/2 single 5C keep their first 128 bytes and take 128-319 from the input ring ` +
    `(after start-up, after a dump) as takePlaylists() and the demo say; ${whole}/${editorCases.length} times the editor's two 5C set all 320 bytes in RAM, in the flash 0x2FA000 and in the 5D reply ` +
    `(${editorCases.map((c) => c.what).join('; ')}); ${scrOk ? 'a 5D during the "Received 2 sysex messages." screen not answered, after it answered; ' : ''}` +
    `${cdOk ? 'the complete dump\'s two 5D answered twice; ' : ''}${rebootOk ? 'the stored lists read back at start-up' : ''}`;
}

// ------------------------------------------------------------------ 10: the kept bytes on to the SHARC+ voice program
{
  // a program load sends the SHARC+ its parameter words (0x88426760: parameter << 16 | value) but none of the 75 bytes
  // the ARM OS never shows or reads (two edit buffer dumps with random values in them); a live NRPN to one of them
  // (the editor sends none: they are read only) is passed on by the setter (0x8842602C, every parameter under 444),
  // and the SHARC+ program's own handler (run in tools/sequential/sharc_emu.mjs through pro3_sharc.mjs) only stores it
  const S3 = await import('./pro3_sharc.mjs');
  const core = S3.loadCore();
  const progs = [0, 1].map(() => { const d = Uint8Array.from(factory[rnd(512)]); for (const p of S3.KEPT) d[p] = rnd(P3._test.MAX[p] + 1); return P3.loadProgram(d); });
  const live = S3.KEPT.map((p) => [p, 1 + rnd(P3._test.MAX[p] || 1)]);
  const r = emu([{ name: 'mailbox', port: USB, flashFiles: FLASH_FILES, mailbox: true, steps: [...progs.map((d) => [P3.editFrame(d)]), ...live.map(([p, v]) => nrpn(0, p, v))] }])[0];
  let loads = 0, carried = 0, stored = 0;
  progs.forEach((d, i) => {
    const words = r.mailbox[i] || [];
    const sent = words.filter((x) => S3.KEPT.includes(x >>> 16));
    if (!words.some((x) => (x >>> 16) < 444) || sent.length) fail(`load ${i}: ${sent.length} kept bytes sent to the SHARC+`); else loads++;
  });
  for (const [k, [p, v]] of live.entries()) {
    const w = (r.mailbox[progs.length + k] || []).filter((x) => (x >>> 16) === p).pop();
    const want = Math.min(v, P3._test.MAX[p]);
    if (w === undefined || (w & 0xffff) !== want) { fail(`kept byte ${p} = ${want} by NRPN: mailbox ${w === undefined ? 'none' : (w & 0xffff)}`); continue; }
    carried++;
    const e = S3.effectOf(p, w & 0xffff, await S3.runHandler(core, w >>> 16, w & 0xffff));
    if (e !== 'store') fail(`kept byte ${p}: the SHARC+ handler does ${e}`); else stored++;
  }
  res.sharc = `${loads}/2 program loads send the SHARC+ none of the ${S3.KEPT.length} kept bytes; ${carried}/${live.length} sent by NRPN reach its mailbox, ${stored} only stored by its handler 0x124A59 (pro3_sharc.mjs params: never read)`;
}

// ------------------------------------------------------------------ 11: the step screen (queue row 52a)
{
  // the value display 0x8841415C for the step parameters, every value the step screen hands it: notes 0-128 (the
  // note's name), velocities (v - 127, at least 1), durations, ratchets, the values of each track kind (a sound
  // parameter, a CV out, a MIDI CC, a gate, track 2 off the note tracks), the sequence's track lengths
  const runTexts = (items) => {
    fs.writeFileSync(path.join(tmp, 't.json'), JSON.stringify(items));
    execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, 'texts', path.join(tmp, 't.json'), path.join(tmp, 'to.json')], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'inherit'] });
    return JSON.parse(fs.readFileSync(path.join(tmp, 'to.json'), 'utf8'));
  };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const T = [ // [what, parameter, program words, the values shown, the editor's text of each]
    ['notes', P3.valueAt(0, 0, 0), {}, range(0, 128), (n) => P3.noteText(n)],
    ['velocities', P3.velocityAt(0, 0, 0), {}, range(1, 128), (x) => P3.velocityText(x + 127)],
    ['durations', P3.durationAt(0, 0, 0), {}, range(0, 255), (v) => P3.durationText(v)],
    ['ratchets 1-2', P3.ratchetAt(0, 0, 0), {}, range(0, 7), (r) => prog.params.find((p) => p.key === 'sAa1_1').format(r)],
    ['ratchets 3-4', P3.ratchetAt(0, 2, 0), {}, range(0, 7), (r) => prog.params.find((p) => p.key === 'sAa3_1').format(r)],
    ['sound parameter values', P3.valueAt(0, 3, 0), { 361: 24 }, range(0, 1022), (v) => String(P3.valueShown('wide', v))],
    ['CV values', P3.valueAt(0, 3, 0), { 361: 101 }, range(0, 1022), (v) => String(P3.valueShown('wide', v))],
    ['MIDI CC values', P3.valueAt(0, 3, 0), { 361: 150 }, range(0, 255), (v) => String(P3.valueShown('cc', v))],
    ['gate values', P3.valueAt(0, 3, 0), { 361: 105 }, range(0, 255), (v) => String(P3.valueShown('gate', v))],
    ['track 2 values', P3.valueAt(0, 1, 0), { 359: 205, 428: 0, 64: 0 }, range(0, 255), (v) => String(P3.valueShown('low', v))],
    ['seq lengths', P3.lengthAt(0, 0), {}, range(1, 16), (v) => prog.params.find((p) => p.key === 'sAl1').format(v)],
  ];
  const out = runTexts(T.map(([, param, program, vals]) => ({ param, max: Math.max(...vals), program })));
  let shown = 0;
  T.forEach(([what, , , vals, text], i) => {
    for (const v of vals) {
      const os = out[i][v].replace('%%', '%');
      if (os !== text(v)) fail(`${what} ${v}: OS "${out[i][v]}", editor "${text(v)}"`); else shown++;
    }
  });
  // the step screen itself (pro3_emu.py steps): programs with every track kind, Para Seq / Paraphonic, rests, ties,
  // ratchet nibbles 0-15, velocities and durations over their ranges; for each track and step of sequence A (the lit
  // one) its value line and the line of each page = stepScreen()
  const progs = [];
  for (let c = 0; c < 6; c++) {
    let d = Uint8Array.from(factory[rnd(512)]);
    const kinds = [() => 1 + rnd(99), () => 100 + rnd(4), () => 104 + rnd(4), () => 108 + rnd(32), () => 140 + rnd(32), () => 172 + rnd(16), () => 188 + rnd(15), () => 0];
    for (let t = 3; t < 16; t++) d[358 + t] = kinds[(t + c) % kinds.length]();
    d[428] = c & 1; d[64] = (c >> 1) & 1 || c & 1; d[430] = 0; d[431] = 1; d[432] = d[433] = d[434] = 0;
    for (let t = 0; t < 16; t++) {
      d[P3.lengthAt(0, t)] = 1 + rnd(16);
      for (let st = 0; st < 16; st++) {
        d[P3.valueAt(0, t, st)] = rnd(256); d[P3.velocityAt(0, t, st)] = rnd(256); d[P3.durationAt(0, t, st)] = rnd(256);
      }
      for (const o of [16, 32, 48, 64]) d[445 + o + t] = rnd(256);
    }
    for (let k = 0; k < 32; k++) d[445 + 112 + k] = rnd(256);
    d = P3.loadProgram(d);
    progs.push(d);
  }
  const shows = progs.map((d) => { const out = []; for (let t = 0; t < 16; t++) for (let st = 0; st < 16; st++) for (const page of P3.isNoteTrack(d, t) ? [0, 1, 2] : [0]) out.push([t, st, page]); return out; });
  fs.writeFileSync(path.join(tmp, 'st.json'), JSON.stringify(progs.map((d, i) => ({ frame: P3.editFrame(d), show: shows[i] }))));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, 'steps', path.join(tmp, 'st.json'), path.join(tmp, 'sto.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const screens = JSON.parse(fs.readFileSync(path.join(tmp, 'sto.json'), 'utf8'));
  let ok = 0, n = 0;
  const kindsSeen = new Set();
  screens.forEach((list, i) => list.forEach((r, k) => {
    const [t, st, page] = shows[i][k];
    n++;
    kindsSeen.add(P3.trackKind(progs[i], t));
    if (r.error) { fail(`step screen ${i} ${t + 1}.${st + 1}: ${r.error}`); return; }
    const os = [r.lines[2] ?? '', (r.lines[3] ?? '').replace('%%', '%')];
    const want = P3.stepScreen(progs[i], 0, t, st, page);
    if (os[0] !== want[0] || os[1] !== want[1]) fail(`step screen ${i}, track ${t + 1} step ${st + 1} page ${page}: OS ${JSON.stringify(os)}, editor ${JSON.stringify(want)}`); else ok++;
  }));
  res.stepScreen = `${shown}/${T.reduce((s, x) => s + x[3].length, 0)} step texts of the value display (notes C0-G10, velocities, durations, ratchets, the values of every track kind, lengths) as the editor's; ` +
    `${ok}/${n} step screens (6 programs, track kinds ${[...kindsSeen].join(' ')}, every step of sequence A on each page) as stepScreen() says`;
}

// ------------------------------------------------------------------ 12: the tracker's merged cells (queue row 52a)
{
  // edits typed into the tracker's note / value cells (a note with a rest, a tie from the step before, a ratchet; a
  // value with * and +) on every track kind of the four sequences, each sent as the cell's NRPNs: the setter gets each
  // byte the editor means, and the 06 reply = the editor's program
  const base = P3.loadProgram((() => { const d = Uint8Array.from(factory[rnd(512)]); d[361] = 24; d[362] = 101; d[363] = 150; d[364] = 105; d[365] = 120; d[366] = 0; d[428] = 1; d[64] = 1; return d; })());
  const d = Uint8Array.from(base);
  const steps = [], wants = [];
  const noteTexts = ['60', '3C', 'C#6', '0x40 -1', '62 -2', '-1', '-2', '64 -4', 'x8', '-1 -9', '127', '0', '128', 'G10 -3'];
  const valueTexts = ['0', '-12', '511', '-511', '*', '+', '5 *', '+ *', '100', '128'];
  for (let k = 0; k < 120; k++) {
    const s = rnd(4), t = rnd(10), st = rnd(16);
    const kind = P3.trackKind(d, t);
    const cell = P3.stepCell(s, t, st);
    const texts = kind === 'note' ? noteTexts : valueTexts;
    const code = P3.cellParse(kind, texts[rnd(texts.length)], cell.get(d), { first: st === 0, ratchets: t < 4 });
    if (code == null) continue;
    cell.set(d, code);
    const out = cell.send(code, { channel: 0 }, d);
    steps.push(out);
    const nums = [];
    for (let i = 0; i < out.length; i += 4) nums.push([(out[i][2] << 7) | out[i + 1][2], (out[i + 2][2] << 7) | out[i + 3][2]]);
    wants.push(nums);
  }
  const r = emu([{ name: 'cells', port: USB, flashFiles: FLASH_FILES, steps: [[P3.editFrame(base)], ...steps, [P3.requestEdit()]] }])[0];
  r.sets.shift(); r.sent.shift();
  let ok = 0, bytes = 0;
  wants.forEach((nums, i) => {
    let good = true;
    for (const [num, v] of nums) {
      bytes++;
      const s = (r.sets[i] || []).filter((x) => x[0] === num);
      if (!s.length || s[s.length - 1][1] !== v) { good = false; fail(`cell edit ${i}: NRPN ${num} = ${v}: setter ${JSON.stringify(r.sets[i])}`); }
    }
    if (good) ok++;
  });
  const reply = split(r.sent[r.sent.length - 1].usb).find(P3.isEdit);
  if (!reply || !same(Array.from(dumpOf(reply, 4)), Array.from(d))) fail(`after the cell edits: ${reply ? diff(dumpOf(reply, 4), d, 60) : 'no reply'}`);
  res.trackerCells = `${ok}/${wants.length} tracker cell edits (notes typed as numbers, hex and names with rests, ties and ratchets; values with * and +; ${bytes} NRPNs) reach the setter as meant; the 06 reply = the editor's program`;
}

fs.rmSync(tmp, { recursive: true, force: true });
for (const [k, v] of Object.entries(res)) console.log(`${k}: ${v}`);
console.log(fails.length ? `${fails.length} differences` : 'all as the OS');
process.exit(fails.length ? 1 : 0);

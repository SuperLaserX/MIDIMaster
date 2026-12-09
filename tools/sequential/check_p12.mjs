// Holds the Prophet 12 editor (js/devices/defs/dsi-prophet12.js) to its own Main OS 1.4.2.3, run in unicorn by
// tools/sequential/p12_emu.py (no unit: the OS's own code is the check), as check_pro2.mjs does for the Pro 2:
//   - clamp:   random programs with values past their maxima through the receive clamp 0x9D00631C, against the
//              editor's clampProgram;
//   - upgrade: random programs, each layer of format 0-4, through the format upgrade 0x9D002FDC (layer A, then B, as
//              the OS takes an edit buffer), against upgradeProgram; the setter's limit 0x9D0062B0 against LIMITS;
//   - midi:    the editor's messages through the OS's MIDI input (the ring 0xA000BB50, the input step 0x9D02C474, the
//              NRPN parser 0x9D02B90C, the SysEx collector and receiver, the panel state machine 0xA0000A20): every
//              program parameter the editor sends in both layers changes only its own byte to the editor's value
//              (Split Point and A / B Mode both layers' copies); the names; every global with an NRPN only its own
//              global; MIDI Control off / Param Receive CC stop program NRPNs; the setter's limits; NRPN 500 / 501 load
//              a layer (why the editor sends a name change at characters 18-19 as the edit buffer); the lock length
//              the OS counts with Lock Notes on; an edit buffer dump lands upgraded and clamped, a program dump goes to
//              the flash clamped and loads upgraded, bank select + program change loads a slot, the playlist (5C)
//              lands; the edit buffer, program, globals, playlist and identity requests are answered in the editor's
//              framing; and the loads from the
//              edit buffer while it does all this reach none of the bytes the editor keeps as read outside the bulk
//              loops.
//
//   node tools/sequential/check_p12.mjs [P12_Keyboard_Main_1.4.2.3.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  PROGRAM_SIZE, initProgram, clampProgram, upgradeProgram, takeProgram, takeStored, lockLength, editFrame, programFrame, requestEdit, requestGlobals, requestProgram,
  decodeProgram, decodeGlobals, isProgram, isEdit, isGlobals, setName, _test, initPlaylist, playlistFrame, requestPlaylist, decodePlaylist, isPlaylist, PLAYLIST_SIZE,
} from '../../js/devices/defs/dsi-prophet12.js';
import { DESCRIPTOR, LIMITS, KEPT } from '../../js/devices/defs/dsi-prophet12-data.js';
import { nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet12/fw/Prophet12_Keyboard_OS1.4.2.3-ReadMe/P12_Keyboard_Main_1.4.2.3.syx');
const EDIT = 0xa0001fb4, GLOBALS = 0xa00027b4;
const F = { clamp: 0x9d00631c, upgrade: 0x9d002fdc, limit: 0x9d0062b0, lockLength: 0x9d033348 };
// the bulk loops (whole layers by index): their loads of kept bytes are not a use (EditArgs.java, the doc)
const BULK = [[0x9d002fdc, 0x9d0034d4, 'format upgrade'], [0x9d0034d4, 0x9d003654, 'program load'], [0x9d003654, 0x9d0037d4, 'load copies'], [0x9d005f7c, 0x9d006150, 'Basic Program'],
  [0x9d006220, 0x9d0062b0, 'layer copy / swap'], [0x9d00631c, 0x9d0063ac, 'receive clamp'], [0x9d0041fc, 0x9d004360, 'program store'], [0x9d030220, 0x9d0304fc, 'dump packer'],
  [0x9d0304fc, 0x9d030918, 'dump unpacker'], [0x9d02ae7c, 0x9d02af50, 'voice processor sends'], [0x9d00c554, 0x9d00c660, 'revert loop']];

let seed = 12;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p12c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p12_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
const words = (d) => Array.from(d);
let bad = 0;
const report = (what, wrong, total, extra = '') => { console.log(`${what}: ${total - wrong}/${total} as the OS${extra}`); if (wrong) bad++; };
const max = (p) => DESCRIPTOR.max[p % 512];

// ------------------------------------------------------------------ clamp, format upgrade, setter limit
const randomProgram = (over, formats) => {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let i = 0; i < PROGRAM_SIZE; i++) d[i] = over && rnd(5) === 0 ? rnd(256) : rnd(max(i) + 1 > 256 ? 256 : max(i) + 1);
  if (formats) {
    for (const l of [0, 1]) {
      const o = 512 * l;
      d[o + 293] = formats[l];
      // destinations around every threshold the upgrade has (13 / 14, 24 / 25, 25 / 26, 52 / 53) and 41 (Pan), voices 1
      const pick = () => [0, 13, 14, 24, 25, 26, 41, 52, 53, 60, 99, 103, rnd(105)][rnd(13)];
      for (const p of [...Array.from({ length: 16 }, (_, k) => 238 + k), 144, 145, 146, 147, 196, 197]) d[o + p] = pick();
      if (rnd(3) === 0) d[o + 259] = 1;
      for (let k = 0; k < 32; k++) d[o + 306 + k] = rnd(3) ? rnd(128) : 128 + rnd(128);
      if (rnd(4) === 0) d[o + 301] = 0;
    }
  }
  return d;
};
{
  const clamps = Array.from({ length: 60 }, () => randomProgram(true));
  clamps.forEach((d, i) => { if (i % 3 === 0) { d[256] = rnd(30); d[768] = rnd(30); } });
  const ups = Array.from({ length: 250 }, (_, i) => randomProgram(false, [i % 5, rnd(5)]));
  const limits = [];
  for (const [p, v] of [[256, 0], [256, 29], [256, 30], [256, 251], [338, 0], [338, 1], [369, 0], [370, 0], [337, 0], [0, 200], [425, 3], [301, 33]]) for (const l of [0, 1]) limits.push([l, p, v]);
  const fnItems = [
    ...clamps.map((d) => ({ program: words(d), calls: [[F.clamp]], edit: true })),
    ...ups.map((d) => ({ program: words(d), calls: [[F.upgrade, d[293], 0], [F.upgrade, d[805], 1]], edit: true })),
    { calls: limits.map(([l, p, v]) => [F.limit, l, p, v]) },
    ...ups.slice(0, 40).map((d) => ({ program: words(d), calls: [[F.lockLength, 0], [F.lockLength, 1]] })),
  ];
  const res = runOs('fn', fnItems);
  const cmp = (what, list, offset, mine) => {
    let wrong = 0;
    list.forEach((d, i) => {
      const r = res[offset + i];
      const m = mine(Uint8Array.from(d));
      const diff = [];
      if (r.error) diff.push(r.error);
      else for (let p = 0; p < PROGRAM_SIZE; p++) if (m[p] !== (r.edit[p] & 0xff)) diff.push(`${p}: OS ${r.edit[p]}, editor ${m[p]}, sent ${d[p]}`);
      if (diff.length) { wrong++; if (wrong <= 4) console.log(`  ${what} #${i} (formats ${d[293]} / ${d[805]}):`, diff.slice(0, 6).join('; ')); }
    });
    report(what, wrong, list.length);
  };
  cmp('clamp (a received program, 0x9D00631C)', clamps, 0, clampProgram);
  cmp('format upgrade (formats 0-4 per layer, 0x9D002FDC)', ups, clamps.length, upgradeProgram);
  const lr = res[clamps.length + ups.length];
  const mineLimit = (p, v) => { const m = max(p); if (v > m) return m; return Math.max(LIMITS[p]?.min ?? 0, v); };
  let lw = 0;
  limits.forEach(([l, p, v], i) => { const os = lr.ret[i] & 0xffff, me = mineLimit(p, v); if (os !== me) { lw++; console.log(`  setter limit layer ${l} parameter ${p} value ${v}: OS ${os}, editor ${me}`); } });
  report('setter limit (0x9D0062B0: BPM, locked velocities, maxima)', lw, limits.length);
  let ll = 0;
  ups.slice(0, 40).forEach((d, i) => { const r = res[clamps.length + ups.length + 1 + i]; const os = r.ret.map((x) => x & 0xff), me = [lockLength(d, 0), lockLength(d, 1)]; if (JSON.stringify(os) !== JSON.stringify(me)) { ll++; console.log(`  lock length #${i}: OS ${os}, editor ${me}`); } });
  report('lock length (0x9D033348)', ll, 40);
}

// ------------------------------------------------------------------ MIDI in
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const MIDI_GLOBALS = { 2: 0, 6: 2, 7: 1, 8: 1, 9: 1 }; // channel All, NRPN received, MIDI Control on, SysEx on, SysEx on the MIDI port
const msgs = (x) => (typeof x[0] === 'number' ? [x] : x);
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const pick = (p, not) => { const vs = values(p).filter((v) => v !== not); return vs[rnd(vs.length)]; };
const ctx = { channel: 0 };
const cases = [];
const LOCK_LEN = [301, 813]; // the OS counts them again live only for the panel's layer with Lock Notes on (case "lock length")

// every program parameter the editor sends, both layers, one after the other, from the Basic Program
const start = initProgram();
const mine = Uint8Array.from(start);
const progSteps = [], progWant = [];
for (const p of prog.params.filter((q) => !q.readOnly && q.nrpn != null)) {
  const before = Uint8Array.from(mine);
  const v = pick(p, p.get(mine));
  p.set(mine, v);
  progSteps.push(prog.sendParam(p, v, mine, ctx));
  p.after?.(mine, v, ctx);
  progWant.push([p.key, before, Uint8Array.from(mine)]);
}
cases.push({ name: 'program NRPNs', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE], steps: progSteps, reads: [0, 511] });

// the names: characters 1-17 and 20 by NRPN; a change at 18-19 (NRPN 500 / 501, 1012 / 1013) as the edit buffer
const nameSteps = [], nameWant = [];
{
  let d = takeProgram(Uint8Array.from(start));
  for (const [layer, text, label] of [[0, 'Emu Check A 1.4.2', 'A, characters 1-17'], [1, 'Layer B Check', 'B, characters 1-13'], [0, 'Emu Check A 1.4.2XY', 'A, characters 18-19'], [1, 'Layer B Check     Q', 'B, character 20']]) {
    const box = prog.nameField[layer];
    const next = box.set(d, text);
    nameSteps.push(box.send(next, ctx, d));
    nameWant.push([label, d, next]);
    d = next;
  }
}
cases.push({ name: 'names', globals: MIDI_GLOBALS, program: words(takeProgram(Uint8Array.from(start))), diff: [EDIT, PROGRAM_SIZE], steps: nameSteps });

// every global with an NRPN (the MIDI channel followed; MIDI Control and Param Receive, which can stop NRPNs, apart)
const OS_GLOBAL = (i) => (i < 21 ? i : 30 + i - 21);
const g0 = Uint8Array.from(_test.simulate().state.globals.subarray(0, 26));
for (const [i, v] of Object.entries(MIDI_GLOBALS)) g0[i] = v;
const gMine = Uint8Array.from(g0);
const gSteps = [], gWant = [];
let gch = 0;
for (const p of glob.params.filter((q) => q.nrpn != null && ![6, 7, 9].includes(q.number))) {
  const before = Uint8Array.from(gMine);
  const v = pick(p, p.get(gMine));
  p.set(gMine, v);
  gSteps.push(glob.sendParam(p, v, gMine, { channel: gch }));
  gWant.push([p.key, before, Uint8Array.from(gMine)]);
  if (p.number === 2) gch = v >= 1 && v <= 16 ? v - 1 : 0;
}
cases.push({ name: 'global NRPNs', globals: Object.fromEntries(Array.from(g0, (v, i) => [OS_GLOBAL(i), v])), diff: [GLOBALS, 38], steps: gSteps });
// MIDI Control Enable off, then Param Receive CC: a program NRPN after each is ignored (globals still taken)
cases.push({ name: 'gates', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE], watch: [[GLOBALS + 2 * 7, 2], [GLOBALS + 2 * 6, 2]],
  steps: [nrpn(0, 0, 30), nrpn(0, 1031, 0), nrpn(0, 0, 31), nrpn(0, 1031, 1), nrpn(0, 1030, 1), nrpn(0, 0, 32)] });
// the setter's limits through NRPN: BPM, a locked velocity of 0, over a maximum, NRPN 102 (byte 255), Split Point by
// layer B's NRPN (both layers)
cases.push({ name: 'limits', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE],
  steps: [nrpn(0, 296, 10), nrpn(0, 296 + 512, 251), nrpn(0, 333, 0), nrpn(0, 77, 5), nrpn(0, 102, 1), nrpn(0, 287 + 512, 72)] });
// NRPN 501 (bank) and 500 (program x 2 + layer) load a layer of a stored program into layer A
const slotL0 = randomProgram(false, [3, 3]); setName(slotL0, 'Emu Layer 3-01 A', 0);
const slotL = randomProgram(false, [3, 3]); setName(slotL, 'Emu Layer Source', 0); setName(slotL, 'Emu Layer B Source', 1);
cases.push({ name: 'layer load', globals: MIDI_GLOBALS, program: words(start), slots: [[2, 0, words(slotL0)], [2, 5, words(slotL)]], diff: [EDIT, PROGRAM_SIZE], steps: [nrpn(0, 501, 2), nrpn(0, 500, 2 * 5 + 1)] });
// Lock Notes on (layer A, the panel's layer): a locked note by NRPN counts the length again
{
  const d = takeProgram(Uint8Array.from(start)); d[300] = 1;
  const p = prog.params.find((q) => q.key === 'a312r'); // step 7's rest bit: 0 -> a note at step 7
  const m = Uint8Array.from(d); p.set(m, 0); p.after(m, 0, ctx);
  cases.push({ name: 'lock length', globals: MIDI_GLOBALS, program: words(d), diff: [EDIT, PROGRAM_SIZE], steps: [prog.sendParam(p, 0, m, ctx)], want: [d, m] });
}

// SysEx: an edit buffer dump, a program dump to bank 3 program 8, program change, the requests, identity
const dumpE = randomProgram(true, [1, 0]); setName(dumpE, 'Emu Edit Dump', 0);
const dumpP = randomProgram(true, [2, 1]); setName(dumpP, 'Emu Program Dump', 0);
const slotA = randomProgram(false, [3, 3]); setName(slotA, 'Emu Slot 5-12', 0);
cases.push({
  name: 'sysex', globals: MIDI_GLOBALS, program: words(start), slots: [[4, 11, words(slotA)]], diff: [EDIT, PROGRAM_SIZE],
  steps: [msgs(prog.sendAll.build(dumpE, ctx)), [requestEdit()], msgs(prog.slots.store(2, 7, ctx, dumpP)), [requestProgram(4, 11)], prog.slots.recall(4, 11, ctx), [requestGlobals()],
    [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]],
  read: [[GLOBALS, 38, 'h'], [EDIT, PROGRAM_SIZE, 'h']], readslots: [[2, 7]], reads: [0, 511],
});

// the playlist: 5C lands (a bank over 8 or a program over 98 taken as 0) and is saved to the flash; 5D answers it
const pl = initPlaylist(); for (let i = 0; i < PLAYLIST_SIZE; i++) pl[i] = i & 1 ? rnd(99) : rnd(8);
const plSent = Uint8Array.from(pl); plSent[2] = 9; plSent[7] = 120;
cases.push({ name: 'playlist', globals: MIDI_GLOBALS, steps: [[playlistFrame(plSent)], [requestPlaylist()]], read: [[0xa0001674, PLAYLIST_SIZE, 'b']] });

const res = runOs('midi', cases);
const byName = new Map(res.map((r) => [r.name, r]));
for (const r of res) if (r.error) { bad++; console.log(`midi ${r.name}: stopped: ${r.error}`); }
function checkDiffs(what, r, want, skip = []) {
  let wrong = 0;
  want.forEach(([key, before, after], i) => {
    const exp = [];
    for (let b = 0; b < before.length; b++) if (before[b] !== after[b] && !skip.includes(b)) exp.push([b, before[b], after[b]]);
    const got = (r.diffs[i] || []).map(([b, x, y]) => [b, x & 0xff, y & 0xff]).filter(([b]) => !skip.includes(b));
    if (JSON.stringify(got) !== JSON.stringify(exp)) { wrong++; if (wrong <= 6) console.log(`  ${what} ${key}: OS ${JSON.stringify(got).slice(0, 300)}, editor ${JSON.stringify(exp).slice(0, 300)}`); }
  });
  report(`${what} (each changes only what the editor changes)`, wrong, want.length);
}
checkDiffs('program NRPNs, both layers', byName.get('program NRPNs'), progWant, LOCK_LEN);
checkDiffs('names (characters 18-19 as the edit buffer)', byName.get('names'), nameWant);
{
  const gr = byName.get('global NRPNs');
  const want = gWant.map(([k, b, a]) => { const B = new Array(38).fill(0), A = new Array(38).fill(0); for (let i = 0; i < 26; i++) { B[OS_GLOBAL(i)] = b[i]; A[OS_GLOBAL(i)] = a[i]; } return [k, B, A]; });
  checkDiffs('global NRPNs (reply position -> OS global: 0-20, 30-34)', gr, want);
}
{
  const r = byName.get('gates');
  const ok = JSON.stringify(r.diffs.map((d) => d.map(([b, , y]) => [b, y]))) === JSON.stringify([[[0, 30]], [], [], [], [], []])
    && JSON.stringify(r.watch) === JSON.stringify([[1, 2], [0, 2], [0, 2], [1, 2], [1, 1], [1, 1]]);
  console.log(`gates (MIDI Control Enable off stops program NRPNs, not global ones; Param Receive CC stops program NRPNs): ${ok ? 'as expected' : JSON.stringify([r.diffs, r.watch])}`);
  if (!ok) bad++;
}
{
  const r = byName.get('limits');
  const got = r.diffs.map((d) => d.map(([b, , y]) => [b, y]));
  const want = [[[256, 30]], [[768, 250]], [[338, 1]], [[64, 1]], [[255, 1]], [[424, 72], [936, 72]]];
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`limits (BPM 10 -> 30, 251 -> 250; locked velocity 0 -> 1; over the maximum -> the maximum (FM Mode 5 -> 1); NRPN 102 sets 255; Split Point by layer B's NRPN sets both layers): ${ok ? 'as expected' : JSON.stringify(got)}`);
  if (!ok) bad++;
  const p256 = prog.params.find((p) => p.offset === 256), p338 = prog.params.find((p) => p.offset === 338), p424 = prog.params.find((p) => p.offset === 424);
  const m = initProgram(); p424.set(m, 72);
  const eok = p256.min === 30 && p338.min === 1 && m[424] === 72 && m[936] === 72 && !prog.params.some((p) => p.offset === 936);
  console.log(`  the editor offers BPM 30-250, locked velocities 1-127, one Split Point for both layers: ${eok ? 'yes' : 'no'}`);
  if (!eok) bad++;
}
{
  const r = byName.get('layer load');
  const after = (i) => { const d = Uint8Array.from(start); for (let s2 = 0; s2 <= i; s2++) for (const [b, , y] of r.diffs[s2]) d[b] = y & 0xff; return d; };
  const errs = [];
  // NRPN 501 = 2: bank 3, with the program NRPN 500 had (0): layer A of 3-01 into layer A; and name character 19 (NRPN
  // 501's own parameter, 420) set to 2
  const a0 = after(0), s0 = takeStored(Uint8Array.from(slotL0));
  for (let p = 0; p < 422; p++) if (a0[p] !== (p === 420 ? 2 : s0[p])) { errs.push(`bank: ${p}: OS ${a0[p]}, slot 3-01 layer A ${s0[p]}`); break; }
  // NRPN 500 = 11: program 6, its layer B, into layer A; and name character 18 (NRPN 500's own parameter, 419) set to 11
  const a1 = after(1), s1 = takeStored(Uint8Array.from(slotL));
  for (let p = 0; p < 422; p++) if (a1[p] !== (p === 419 ? 11 : s1[512 + p])) { errs.push(`program: ${p}: OS ${a1[p]}, slot 3-06 layer B ${s1[512 + p]}`); break; }
  for (let p = 422; p < PROGRAM_SIZE; p++) if (a1[p] !== a0[p] || a0[p] !== start[p]) { errs.push(`${p} changed (only words 0-421 of layer A load)`); break; }
  const ok = !errs.length;
  console.log(`layer load (NRPN 501 = bank, 500 = program x 2 + layer: layer A becomes that program's layer, words 0-421, and each also sets its name character (19 / 18) to its value: why a name change at characters 18-19 goes as the edit buffer): ${ok ? 'as expected' : errs.join('; ')}`);
  if (!ok) bad++;
}
{
  const r = byName.get('lock length');
  const c = cases.find((x) => x.name === 'lock length');
  const [d, m] = c.want;
  const got = r.diffs[0].map(([b, , y]) => [b, y]);
  const exp = []; for (let b = 0; b < PROGRAM_SIZE; b++) if (d[b] !== m[b]) exp.push([b, m[b]]);
  const ok = JSON.stringify(got) === JSON.stringify(exp) && m[301] === 7;
  console.log(`lock length (Lock Notes on, the panel's layer A: a note at step 7 makes 7, counted by the OS as by the editor): ${ok ? 'as expected' : `OS ${JSON.stringify(got)}, editor ${JSON.stringify(exp)}`}`);
  if (!ok) bad++;
}
{
  const sx = byName.get('sysex');
  const errs = [];
  const after = (i) => { const d = Uint8Array.from(start); for (let s = 0; s <= i; s++) for (const [b, , y] of sx.diffs[s]) d[b] = y & 0xff; return d; };
  // 03: upgraded (A, then B), then clamped; the bytes after 434 as sent
  const e0 = after(0), c0 = takeProgram(Uint8Array.from(dumpE));
  { const m = []; for (let p = 0; p < PROGRAM_SIZE; p++) if (e0[p] !== c0[p]) m.push(`${p}: OS ${e0[p]}, sent ${dumpE[p]}, editor ${c0[p]}`); if (m.length) errs.push(`edit buffer dump: ${m.length} differ: ${m.slice(0, 10).join('; ')}`); }
  if (JSON.stringify(Array.from(decodeProgram(editFrame(dumpE)).data)) !== JSON.stringify(Array.from(e0))) errs.push('the editor reads an edit buffer message differently from what the OS keeps');
  if (JSON.stringify(sx.sent[1]) !== JSON.stringify(editFrame(e0)) || !isEdit(sx.sent[1])) errs.push('the edit buffer request is not answered with the editor\'s edit buffer message');
  // 02: the flash slot clamped as sent, words 0-434 of each layer (zeros after them: the store 0x9D0041FC); the edit
  // buffer loaded from it (words 0-434 upgraded and clamped; 435-511 as the dump put them)
  const e2 = after(2), c2 = clampProgram(Uint8Array.from(dumpP)), t2 = takeStored(Uint8Array.from(dumpP));
  for (const o of [0, 512]) c2.fill(0, o + 435, o + 512);
  { const m = []; for (let p = 0; p < PROGRAM_SIZE; p++) if (sx.slots[0][p] !== c2[p]) m.push(`${p}: flash ${sx.slots[0][p]}, clamped ${c2[p]}, sent ${dumpP[p]}`); if (m.length) errs.push(`program dump: the flash slot: ${m.length} differ: ${m.slice(0, 8).join('; ')}`); }
  { const m = []; for (let p = 0; p < PROGRAM_SIZE; p++) if (e2[p] !== t2[p]) m.push(`${p}: OS ${e2[p]}, editor ${t2[p]}`); if (m.length) errs.push(`program dump: the edit buffer: ${m.length} differ: ${m.slice(0, 8).join('; ')}`); }
  if (JSON.stringify(Array.from(decodeProgram(programFrame(dumpP, 2, 7)).data)) !== JSON.stringify(Array.from(t2))) errs.push('the editor reads a program message differently from what the OS loads');
  // 05: the slot as stored
  const pr = sx.sent[3];
  if (!isProgram(pr) || pr[4] !== 4 || pr[5] !== 11 || JSON.stringify(pr) !== JSON.stringify(programFrame(slotA, 4, 11))) errs.push(`the program request is not answered with the slot as a program message (${pr.length} bytes)`);
  // bank select + program change: the slot loaded (words 0-434 upgraded and clamped; 435-511 kept from before)
  const e4 = after(4), t4 = takeStored(Uint8Array.from(slotA));
  { const m = []; for (const o of [0, 512]) for (let p = 0; p < 512; p++) { const want = p < 435 ? t4[o + p] : e2[o + p]; if (e4[o + p] !== want) m.push(`${o + p}: OS ${e4[o + p]}, editor ${want}`); } if (m.length) errs.push(`program change: ${m.length} differ: ${m.slice(0, 8).join('; ')}`); }
  // 0E: globals 0-20 and 30-34, one byte each
  const gr = sx.sent[5], gw = sx.read[0];
  const gwant = [...gw.slice(0, 21), ...gw.slice(30, 35)].map((x) => x & 0x7f);
  if (!isGlobals(gr) || gr.length !== 31 || JSON.stringify(Array.from(decodeGlobals(gr).subarray(0, 26))) !== JSON.stringify(gwant)) errs.push(`globals reply ${JSON.stringify(gr)}`);
  // identity
  if (JSON.stringify(sx.sent[6]) !== JSON.stringify(_test.identityReply(0x7f)) || !def.identity(sx.sent[6])) errs.push(`identity reply ${JSON.stringify(sx.sent[6])}`);
  console.log(`sysex (an edit buffer dump upgraded and clamped, a program dump to the flash clamped and loaded upgraded, bank select + program change, the requests answered in the editor's framing, identity ${def.describeIdentity(sx.sent[6])}): ${errs.length ? errs.slice(0, 6).join('; ') : 'as expected'}`);
  if (errs.length) bad++;
}
{
  const r = byName.get('playlist');
  const want = decodePlaylist(playlistFrame(plSent));
  const errs = [];
  if (JSON.stringify(r.read[0]) !== JSON.stringify(Array.from(want))) errs.push(`RAM ${JSON.stringify(r.read[0].slice(0, 12))}, editor ${JSON.stringify(Array.from(want).slice(0, 12))}`);
  if (want[2] !== 0 || want[7] !== 0) errs.push('the editor does not take a bank over 8 / a program over 98 as 0');
  if (JSON.stringify(r.sent[1]) !== JSON.stringify(playlistFrame(want)) || !isPlaylist(r.sent[1])) errs.push(`5D answered ${JSON.stringify(r.sent[1]).slice(0, 60)}`);
  console.log(`playlist (5C lands, a bank over 8 / a program over 98 as 0; 5D answered in the editor's framing): ${errs.length ? errs.join('; ') : 'as expected'}`);
  if (errs.length) bad++;
}
// what the OS loads from the edit buffer (and its two copies) while it handles all of this: none of the kept bytes
// outside the bulk loops
{
  const kept = new Set(KEPT.map((r) => r[0]));
  const hits = new Map();
  let total = 0;
  for (const r of res) {
    for (const [pc, ws] of Object.entries(r.reads || {})) {
      const a = parseInt(pc, 16);
      const bulk = BULK.find(([lo, hi]) => a >= lo && a < hi);
      for (const w of ws) {
        const p = Number(w.slice(1)) % 512;
        total++;
        if (!kept.has(p) || bulk) continue;
        (hits.get(pc) || hits.set(pc, new Set()).get(pc)).add(w);
      }
    }
  }
  const outside = new Set(), byBulk = new Map();
  for (const r of res) for (const [pc, ws] of Object.entries(r.reads || {})) {
    const a = parseInt(pc, 16), bulk = BULK.find(([lo, hi]) => a >= lo && a < hi);
    for (const w of ws) { const p = Number(w.slice(1)) % 512; if (!bulk) outside.add(p); else if (kept.has(p)) byBulk.set(bulk[2], (byBulk.get(bulk[2]) || 0) + 1); }
  }
  console.log(`loads from the edit buffer and its copies during the MIDI cases: ${outside.size} parameters read outside the bulk loops; kept bytes among them: ${hits.size ? [...hits].map(([pc, s]) => `${pc}: ${[...s].join(' ')}`).join('; ') : 'none'} (the kept bytes are loaded only by ${[...byBulk.keys()].join(', ')})`);
  if (hits.size) bad++;
}

console.log(bad ? `${bad} differ` : 'all as the OS');
process.exitCode = bad ? 1 : 0;

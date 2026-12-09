// Checks the Evolver editor's Poly Evolver parts (js/devices/defs/dsi-evolver-poly.js) and its program format
// (dsi-evolver.js) against the Poly Evolver Keyboard Main OS 2.2 (dsPIC30F; Poly_Evolver_Key_Main_2.2.syx from
// sequential.com's Poly_Evolver_Key_OS_2.2_2.2_3.5.zip, kept in re/sequential/evolver/poly-dl). Static: the tables
// and code the OS reads (found in Ghidra, re/sequential/evolver/poly-os; docs/devices/dsi-evolver.md), no emulator:
//   - the program parameter maxima (PSV 0x8120) and step maxima (0x81A0) = the editor's 192;
//   - the combo maxima (0x85D6) = the combo's 64 bytes + the name (64-79: 127);
//   - the globals: SysEx number -> setting (0x85B8; 28 = none), maxima by setting (0x8564) = the Poly globals;
//   - the screen strings (a table of 450 at PSV 0x88F4): the combo part labels (176-191) and the value lists;
//   - the display routines' tables (combo 0x7C7A, globals 0x7DBE) point at those lists;
//   - the SysEx receiver's byte counts for 22 / 37 / 2A / 09 (0xD06E) = the editor's message lengths;
//   - the identity reply's fixed bytes; every factory combo (keyboard and rack sets) inside the combo's ranges.
// usage: node tools/sequential/check_pek.mjs [Poly_Evolver_Key_Main_2.2.syx]   ("all as the OS" when it passes)
import fs from 'node:fs';
import { unpackPek, psvOf } from './pek_unpack.mjs';

export const PEK_OS = 're/sequential/evolver/poly-dl/key-os/Poly_Evolver_Key_OS_2.2_2.2_3.5/Poly_Evolver_Key_Main_2.2.syx';
const FACTORY = ['re/sequential/evolver/poly-dl/key-progs/PolyKey_Programs_Combos_1.01.syx', 're/sequential/evolver/poly-dl/rack-progs/Poly_all_v1.0.syx'];
const maxOf = (p) => (p.options ? Math.max(...p.options.map(([v]) => v)) : p.max);
const norm = (s) => s.replace(/\s+/g, ' ').trim().replace(/:$/, '').trim();

export async function checkPek(syx) {
  const img = unpackPek(syx);
  const psv = psvOf(img);
  const at = (a) => psv[a - 0x8000];
  const word = (a) => psv.readUInt16LE(a - 0x8000);
  const str = (a) => { let s = ''; for (let i = a - 0x8000; psv[i] >= 32 && psv[i] < 127 && s.length < 40; i++) s += String.fromCharCode(psv[i]); return s; };
  const S = (n) => str(word(0x88f4 + 2 * n)); // screen string n
  /** MOV #lit16, Wd immediates in the program-address range [s, e). */
  const imms = (s, e) => { const out = new Set(); for (let p = s; p < e; p += 2) { const i = (p / 2) * 3; const w = img[i] | (img[i + 1] << 8) | (img[i + 2] << 16); if ((w >> 20) === 2) out.add((w >> 4) & 0xffff); } return out; };
  const E = await import('../../js/devices/defs/dsi-evolver.js');
  const P = await import('../../js/devices/defs/dsi-evolver-poly.js');
  const fails = [];
  const fail = (t) => fails.push(t);
  const res = { banner: `${str(0x88b0)} / ${str(0x88d2)}` };

  // 1. program and step maxima
  for (const p of E.PARAMS) { const os = p.offset < 128 ? at(0x8120 + p.offset) : at(0x81a0 + p.offset - 128); if (maxOf(p) !== os) fail(`program byte ${p.offset} ${p.key}: OS max ${os}, editor ${maxOf(p)}`); }
  res.program = E.PARAMS.length;

  // 2. combo maxima, labels and value lists
  const byOff = new Map(P.COMBO_PARAMS.map((p) => [p.offset, p]));
  for (let b = 0; b < 80; b++) {
    const os = at(0x85d6 + b), p = byOff.get(b);
    if (b >= 64) { if (os !== 127 || p) fail(`combo name byte ${b}: OS max ${os}`); continue; }
    if (!p) { fail(`combo byte ${b}: no parameter`); continue; }
    if (maxOf(p) !== os) fail(`combo byte ${b} ${p.key}: OS max ${os}, editor ${maxOf(p)}`);
    if (norm(S(176 + (b & 15))) !== p.label) fail(`combo byte ${b}: OS label "${norm(S(176 + (b & 15)))}", editor "${p.label}"`);
  }
  const list = (first, n) => Array.from({ length: n }, (_, i) => norm(S(first + i)));
  const same = (what, os, ed, cmp = (a, b) => a === b) => { if (os.length !== ed.length || os.some((t, i) => !cmp(t, ed[i]))) fail(`${what}: OS ${JSON.stringify(os)}, editor ${JSON.stringify(ed)}`); };
  const T = P._test;
  same('part Mode (425-429)', list(425, 5), T.MODES.map(([, t]) => t));
  same('MIDI mode (418-421)', list(418, 4), T.MIDI_MODES.map(([, t]) => t));
  same('Sequencer (430-431)', list(430, 2), T.SEQ.map(([, t]) => t), (a, b) => b.startsWith(a));
  same('Trigger (246-259)', list(246, 14), T.TRIGGERS.map(([, t]) => t));
  const clock = byOff.get(7).options;
  same('Clock Div (231-243)', list(231, 13).map((_, i) => i), clock.map(([v]) => v));
  const notes = Array.from({ length: 128 }, (_, v) => `${S(192 + (v % 12)).trim()}${S(204 + Math.floor(v / 12)).trim()}`);
  same('Low / High Key (192-203 + 204-214)', notes, byOff.get(12).options.map(([, t]) => t));
  // the combo display routine reads those lists
  const cd = imms(0x7c7a, 0x7dbe);
  for (const [n, what] of [[425, 'Mode'], [418, 'MIDI mode'], [430, 'Sequencer'], [231, 'Clock Div'], [246, 'Trigger'], [192, 'note'], [204, 'octave']]) {
    if (!cd.has(0x88f4 + 2 * n)) fail(`combo display: no table at string ${n} (${what})`);
  }
  res.combo = P.COMBO_PARAMS.length;

  // 3. globals
  const byNum = new Map(P.POLY_GLOBALS.map((p) => [p.offset, p]));
  for (let n = 0; n < 28; n++) {
    const idx = at(0x85b8 + n), p = byNum.get(n);
    if (idx === 28) { if (p) fail(`global ${n}: unused in the OS, the editor has ${p.key}`); continue; }
    if (!p) { fail(`global ${n}: setting ${idx} in the OS, nothing in the editor`); continue; }
    if (maxOf(p) !== at(0x8564 + idx)) fail(`global ${n} ${p.key}: OS max ${at(0x8564 + idx)}, editor ${maxOf(p)}`);
  }
  same('Clock (411-417)', list(411, 7).map((_, i) => i), T.POLY_CLOCK.map(([v]) => v));
  same('Pedal (444-449)', list(444, 6).map((_, i) => i), T.PEDALS.map(([v]) => v));
  same('Input Gain (402-410)', list(402, 9), byNum.get(10).options.map(([, t]) => t));
  same('Off / On (219-220)', list(219, 2), byNum.get(26).options.map(([, t]) => t));
  same('PotMode (global pages 12-14)', [0, 1, 2].map((i) => norm(str(word(0x8dfa + 2 * i)))), ['Relative', 'Passthru', 'Jump']);
  const gd = imms(0x7dbe, 0x7fac);
  for (const [a, what] of [[0x8aaa, 'Off / On'], [0x8c2a, 'Clock'], [0x8ac2, 'Clock Div'], [0x8c18, 'Input Gain'], [0x8c6c, 'Pedal'], [0x8dfa, 'PotMode']]) if (!gd.has(a)) fail(`global display: no table ${a.toString(16)} (${what})`);
  // Input Gain: the receiver raises a received global 10 under 30 to 30 (0xD446..0xD454), so the editor does not send it
  if (!(P._test.NOT_SENT.has(10) && byNum.get(10).readOnly)) fail('global 10 (Input Gain) must not be sent');
  res.globals = P.POLY_GLOBALS.length;

  // 4. the receiver's byte counts after the command (0xD06E): 22 -> 94, 37 -> 92 (the editor's frames carry them)
  const rx = imms(0xd06e, 0xd234);
  const c = P.initCombo();
  if (!rx.has(0x5e) || P.comboFrame(c, 0, 0).length !== 6 + 0x5e) fail('combo dump: 94 bytes after the command');
  if (!rx.has(0x5c) || P.comboEditFrame(c).length !== 6 + 0x5c) fail('combo edit buffer: 92 bytes after the command');
  if (P.comboParamMsg(64, 65).length !== 9 || P.polyGlobalMsg(27, 1).length !== 9) fail('parameter messages: 3 bytes after the command');

  // 5. identity reply: ... 06 02 01 21 01 00 00 22 ... (mov #0x21 / #0x22 near the reply)
  const sim = E.default.simulate();
  const id = sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7])[0];
  if (!E.default.identity(id) || !/Poly Evolver \(main OS 2\.2/.test(E.default.describeIdentity(id))) fail('identity reply not recognised as a Poly Evolver 2.2');

  // 6. factory combos
  let combos = 0;
  for (const f of FACTORY.filter((x) => fs.existsSync(x))) {
    const b = fs.readFileSync(f);
    for (let i = 0, s = -1; i < b.length; i++) {
      if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) {
        const m = b.subarray(s, i + 1); s = -1;
        if (!P.isCombo(m)) continue;
        const d = P.decodeCombo(m).data;
        for (const p of P.COMBO_PARAMS) { const v = p.get(d); const ok = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max; if (!ok) fail(`${f} combo ${m[5]}:${m[6]} ${p.key} = ${v}`); }
        for (let k = 64; k < 80; k++) if (d[k] < 32 || d[k] > 127) fail(`${f} combo ${m[5]}:${m[6]} name byte ${k} = ${d[k]}`);
        if (Buffer.compare(Buffer.from(P.comboFrame(d, m[5], m[6])), Buffer.from(m))) fail(`${f} combo ${m[5]}:${m[6]}: not rebuilt byte for byte`);
        combos++;
      }
    }
  }
  res.factoryCombos = combos;
  return { fails, res };
}

if (process.argv[1] && process.argv[1].endsWith('check_pek.mjs')) {
  const { fails, res } = await checkPek(fs.readFileSync(process.argv[2] || PEK_OS));
  console.log(JSON.stringify(res));
  if (fails.length) { console.log(fails.join('\n')); process.exitCode = 1; } else console.log('all as the OS');
}

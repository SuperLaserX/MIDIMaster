// Fourm editor check (js/devices/defs/seq-fourm.js) against everything Sequential publishes for the Fourm. The Fourm's
// main OS (the one that handles programs and MIDI) is not published, so nothing runs its receiver: this holds the editor
// to the documents, the factory programs and the tuning file instead, and shows what the one published update is.
//
//   node tools/sequential/check_fourm.mjs
//
// Reads (never writes): re/sequential/fourm/fw (Fourm-Key-OS-1.0.0.2.zip unpacked), re/sequential/fourm/dl (the downloads
// from sequential.com: the MIDI Implementation V1.1 and the presets list as text (pdftotext -layout), the factory banks
// U1 / F2, the Pro-One bank U2, Alternate_Tunings_1-64.syx).
//  1. the Key OS update: its packing, its Cortex-M vector table and the peripherals it uses (the keybed controller);
//  2. the MIDI Implementation's program table: every NRPN it names is the editor's parameter at that byte;
//  3. the 296 factory programs: each decodes, every parameter inside the editor's range or list, the names as the presets
//     list prints them, and the editor's program message for the same slot is the factory message byte for byte;
//  4. the 64 factory tunings: decoded into their slots with the names the editor lists, and the editor's tuning messages
//     carry the same payload;
//  5. the globals: 29 NRPNs 4096-4124 in the reply's order; the demo unit's request / store round trip;
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import def, * as F from '../../js/devices/defs/seq-fourm.js';
import { readParam } from '../../js/core/model/memmap.js';
import { isTuning, decodeTuning, tuningName, tuningMessages } from '../../js/devices/defs/oberheim-ob6-tuning.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FW = path.join(ROOT, 're/sequential/fourm/fw/Fourm Key OS 1.0.0.2/Fourm_Key_v1.0.0.2.syx');
const DL = path.join(ROOT, 're/sequential/fourm/dl');
const prog = def.objects.find((o) => o.key === 'program');
let bad = 0;
const fail = (msg) => { bad++; console.log(`  FAIL ${msg}`); };
const messages = (buf) => { const out = []; let s = -1; for (let i = 0; i < buf.length; i++) { if (buf[i] === 0xf0) s = i; else if (buf[i] === 0xf7 && s >= 0) { out.push(Array.from(buf.subarray(s, i + 1))); s = -1; } } return out; };
const hex = (n) => `0x${n.toString(16).toUpperCase().padStart(8, '0')}`;

// ------------------------------------------------------------------ 1. the Key OS
console.log('1. Fourm Key OS 1.0.0.2');
if (fs.existsSync(FW)) {
  const syx = fs.readFileSync(FW);
  const msgs = messages(syx);
  if (msgs.length !== 1 || syx[1] !== 0x01 || syx[2] !== F.ID) fail('not one F0 01 3B message');
  // F0 01 3B 7C, then 8-byte groups (the high bits first, bit 0 for the first byte), as the Take 5 / Pro 3 updates
  const b = syx.subarray(4, syx.length - 1);
  const u = [];
  for (let g = 0; g < b.length; g += 8) for (let k = 0; k < 7 && g + 1 + k < b.length; k++) u.push(b[g + 1 + k] | (((b[g] >> k) & 1) << 7));
  const img = Uint8Array.from(u.slice(7));
  const w = (o) => (img[o] | (img[o + 1] << 8) | (img[o + 2] << 16) | (img[o + 3] << 24)) >>> 0;
  const vec = Array.from({ length: 16 }, (_, i) => w(4 * i));
  console.log(`  ${syx.length} bytes, one message F0 01 3B 7C + 7-bit groups -> ${u.length} bytes: update header ${Buffer.from(u.slice(0, 7)).toString('hex')}, then a ${img.length}-byte flash image`);
  console.log(`  vectors: SP ${hex(vec[0])}, reset ${hex(vec[1])}, NMI ${hex(vec[2])}, HardFault ${hex(vec[3])}, SVC ${hex(vec[11])}, PendSV ${hex(vec[14])}, SysTick ${hex(vec[15])}`);
  if (vec[0] !== 0x20002000 || (vec[1] & 0xfff00001) !== 0x08000001) fail('not a Cortex-M image at 0x08000000');
  const per = new Set();
  for (let o = 0; o + 4 <= img.length; o += 4) { const x = w(o); if ([0x40013800, 0x40012400, 0x40012708, 0x40020000, 0x40021000, 0x40022000, 0x50000000, 0x50000400, 0x50000800, 0x45670123].includes(x)) per.add(x); }
  const names = { 0x40013800: 'USART1', 0x40012400: 'ADC', 0x40012708: 'ADC common', 0x40020000: 'DMA1', 0x40021000: 'RCC', 0x40022000: 'FLASH', 0x50000000: 'GPIOA (IOPORT)', 0x50000400: 'GPIOB', 0x50000800: 'GPIOC', 0x45670123: 'flash unlock key' };
  console.log(`  literal pool: ${[...per].sort((a, z) => a - z).map((x) => `${names[x]} ${hex(x)}`).join(', ')}`);
  const strs = (Buffer.from(img).toString('latin1').match(/[\x20-\x7e]{8,}/g) || []);
  console.log(`  printable runs of 8 or more: ${strs.length} (no screen text, no program parameter names)`);
  console.log('  -> an STM32G0 (Cortex-M0+: 8 KB RAM at 0x20000000, flash at 0x08000000, GPIO on the IOPORT bus at 0x50000000) program: the keybed controller (keys, velocity and pressure sensors through the ADC and DMA, reported to the main board over USART1; it rewrites its own flash for this update). Readable, not encrypted; no program data passes through it.');
} else console.log('  (re/sequential/fourm/fw not unpacked: skipped)');

// ------------------------------------------------------------------ 2. the MIDI Implementation's program table
console.log('2. MIDI Implementation V1.1: program parameters');
const DOC = path.join(DL, 'Fourm-MIDI-Implementation-Document_V1.1.txt');
// [NRPN, the document's name]: transcribed from its table (two columns per page in the text)
const DOC_ROWS = [[1, 'Osc 1 Octave'], [2, 'Osc 2 Octave'], [3, 'Osc 1 Freq'], [4, 'Osc 1 Freq MSB'], [5, 'Osc 2 Freq'], [6, 'Osc 2 Freq MSB'], [7, 'Osc 1 Sync'],
  [8, 'Osc 2 Tri'], [9, 'Osc 1 Saw'], [10, 'Osc 2 Saw'], [11, 'Osc 1 Pulse'], [12, 'Osc 2 Pulse'], [13, 'Osc 1 PW'], [14, 'Osc 2 PW'], [15, 'Osc 1 Level'], [16, 'Osc 2 Level'],
  [17, 'Feedback On'], [18, 'Feedback Level'], [19, 'Noise On'], [20, 'Noise Level'], [21, 'Noise Type'], [23, 'Glide On'], [24, 'Glide Mode'], [25, 'Glide Rate'],
  [26, 'Pitch Bend Range'], [27, 'Filter Cutoff'], [28, 'Filter Cutoff MSB'], [29, 'Filter Resonance'], [30, 'Filter KeyTrack'], [31, 'Filter Key Amount'], [33, 'LFO Sync'],
  [34, 'LFO Freq'], [35, 'LFO Freq Sync'], [36, 'LFO Shape'], [37, 'LFO Reverse Saw'], [38, 'LFO S/H Type'], [40, 'Filt Env Attack'], [41, 'Amp Env Attack'], [42, 'Filt Env Decay'],
  [43, 'Amp Env Decay'], [44, 'Filt Env Sustain'], [45, 'Amp Env Sustain'], [46, 'Filt Env Release'], [47, 'Amp Env Release'], [48, 'Filt Env Vel On'], [49, 'Amp Env Vel On'],
  [50, 'Filt Env Vel Amt'], [51, 'Amp Env Vel Amt'], [52, 'Env Retrig'], [53, 'Filt Env Amt'], [54, 'Amp Env Amt'], [56, 'Voice Volume'], [57, 'Vintage'], [58, 'Unison On'],
  [59, 'Unison Voices'], [60, 'Unison Detune'], [61, 'Unison Note 1'], [62, 'Unison Note 2'], [63, 'Unison Note 3'], [64, 'Unison Note 4'], [65, 'ModSrc_FilterEnvRoute'],
  [66, 'ModSrc_OscBRoute'], [67, 'ModSrc_LFORoute'], [68, 'ModSrc_FilterEnvAmt'], [69, 'ModSrc_OscBAmt'], [70, 'ModSrc_LFOAmt'], [71, 'ModSrc_AftertouchAmt'],
  [72, 'ModDst_FreqASrcRoute'], [73, 'ModDst_FreqBSrcRoute'], [74, 'ModDst_PWASrcRoute'], [75, 'ModDst_PWBSrcRoute'], [76, 'ModDst_CutoffSrcRoute'], [77, 'ModDst_AmpSrcRoute'],
  [78, 'ModDst_LFOFrqSrcRoute'], [79, 'ModDst_LFOAmtSrcRte'], [80, 'ModDst_ATDest1'], [81, 'ModDst_ATDest2'], [82, 'ModDst_ATDest3'], [83, 'Key Mode'], [84, 'Scale'],
  [85, 'Transpose'], [86, 'Category'], [87, 'Clock BPM'], [88, 'Clock Div'], ...Array.from({ length: 20 }, (_, i) => [89 + i, `Name ${i + 1}`]), [109, 'Editor Byte'],
  [110, 'Arp On'], [111, 'Arp Mode'], [112, 'Arp Range'], [113, 'Arp Repeat'], [114, 'Arp Relatch'], [115, 'Arp Beat Sync'], [116, 'Seq Reset'], [117, 'Seq Play Mode'],
  [118, 'Seq Mod Dest']];
const DOC_SEQ = [['Seq1_RestFlags', 119, 8], ['Seq2_RestFlags', 127, 8], ['Seq3_RestFlags', 135, 8], ['Seq4_RestFlags', 143, 8], ['Seq1_TieFlags', 151, 8], ['Seq2_TieFlags', 159, 8],
  ['Seq3_TieFlags', 167, 8], ['Seq4_TieFlags', 175, 8], ['Seq1_Note', 183, 64], ['Seq2_Note', 247, 64], ['Seq3_Note', 311, 64], ['Seq4_Note', 375, 64], ['Seq1_Vel', 439, 64],
  ['Seq2_Vel', 503, 64], ['Seq3_Vel', 567, 64], ['Seq4_Vel', 631, 64], ['Seq1_GlideFlags', 695, 8], ['Seq2_GlideFlags', 703, 8], ['Seq3_GlideFlags', 711, 8], ['Seq4_GlideFlags', 719, 8]];
if (fs.existsSync(DOC)) {
  const text = fs.readFileSync(DOC, 'latin1');
  for (const [n, name] of DOC_ROWS) if (!new RegExp(`(^|\\s)${n}\\s+${name.replace(/[/]/g, '\\/')}(\\s|$)`, 'm').test(text)) fail(`NRPN ${n} "${name}" not in the document`);
  for (const [name] of DOC_SEQ) if (!text.includes(name)) fail(`${name} not in the document`);
  console.log(`  ${DOC_ROWS.length} named NRPNs and ${DOC_SEQ.length} sequence ranges found in the document`);
}
const byByte = new Map();
for (const p of prog.params) { for (const b of [p.offset, ...(F.HIGH[p.offset] != null && !p.key.startsWith('lfo') ? [F.HIGH[p.offset]] : [])]) byByte.set(b, [...(byByte.get(b) || []), p]); }
for (const [n, name] of DOC_ROWS) {
  if (n >= 89 && n <= 108) continue; // the name box
  if (!byByte.has(n)) fail(`NRPN ${n} ${name}: no parameter`);
  for (const p of byByte.get(n) || []) if (p.nrpn !== (Object.values(F.HIGH).includes(n) ? n - 1 : n)) fail(`NRPN ${n} ${name}: the editor sends ${p.nrpn}`);
}
for (const [, at, count] of DOC_SEQ) for (let b = at; b < at + count; b++) if (!(byByte.get(b) || []).every((p) => p.nrpn === b) || !byByte.has(b)) fail(`sequence byte ${b}`);
const covered = new Set([...byByte.keys(), ...Array.from({ length: 20 }, (_, i) => 89 + i)]);
const uncovered = Array.from({ length: F.PROGRAM_SIZE }, (_, b) => b).filter((b) => !covered.has(b));
if (uncovered.length) fail(`bytes without a parameter: ${uncovered}`);
const kept = prog.params.filter((p) => p.group === 'Kept as read').map((p) => p.offset);
console.log(`  every byte 0-${F.PROGRAM_SIZE - 1} has its parameter (NRPN = byte; the 16-bit values sent on their low byte's NRPN); kept as read (no parameter in the document): ${kept.join(', ')}`);

// ------------------------------------------------------------------ 3. the factory programs
console.log('3. Factory programs');
const BANK_FILES = [['x_Fourm-Factory-Programs_U1/Fourm Factory Programs_U1/Fourm_Factory_Programs_U1_USER_v1.0.syx', 0, 128],
  ['x_Fourm-Factory-Programs_F2/Fourm Factory Programs_F2/Fourm_Factory_Programs_F2_FACTORY_V1.0.syx', 3, 128],
  ['x_Punch-and-Presence-Pro-One-Sound-Bank-U2/Punch and Presence Pro-One Sound Bank U2/Fourm_PRO1_U2_1-40_V1.syx', 1, 40]];
const LIST = path.join(DL, 'Fourm-Factory-Presets_v2.txt');
const listed = new Map(); // `${bank}:${prog}` -> name
if (fs.existsSync(LIST)) {
  const t = fs.readFileSync(LIST, 'latin1');
  const f2 = t.indexOf('BANK F2');
  for (const [part, bank] of [[t.slice(0, f2), 0], [t.slice(f2), 3]]) {
    for (const line of part.split(/\r?\n/)) for (const m of line.matchAll(/(?:^|\s{2,})(\d{1,3})\s+(\S(?:\S| (?=\S))*)/g)) if (Number(m[1]) >= 1 && Number(m[1]) <= 128 && !/^\d+-\d+$/.test(m[2])) listed.set(`${bank}:${Number(m[1]) - 1}`, m[2]);
  }
}
const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();
let progs = 0, inRange = 0, same = 0, named = 0, listedN = 0;
const nameMiss = [];
for (const [file, bank, count] of BANK_FILES) {
  const p = path.join(DL, file);
  if (!fs.existsSync(p)) { console.log(`  (${file} missing: skipped)`); continue; }
  const msgs = messages(fs.readFileSync(p));
  if (msgs.length !== count) fail(`${file}: ${msgs.length} messages`);
  for (const m of msgs) {
    progs++;
    if (!F.isProgram(m)) { fail(`${file}: not a program message (${m.length} bytes)`); continue; }
    const r = F.decodeProgram(m);
    if (r.bank !== bank) fail(`${file}: bank ${r.bank}`);
    let ok = true;
    for (const q of prog.params) {
      const v = readParam(r.data, q);
      if (q.options ? !q.options.some(([x]) => x === v) : (v < (q.min ?? 0) || v > q.max)) { ok = false; fail(`${F.progLabel(r.bank, r.prog)} ${F.nameOf(r.data)}: ${q.key} ${q.label} = ${v}`); }
    }
    if (ok) inRange++;
    const back = F.programFrame(r.data, r.bank, r.prog);
    if (back.length === m.length && back.every((x, i) => x === m[i])) same++; else fail(`${F.progLabel(r.bank, r.prog)}: the editor's message differs`);
    if (F.nameOf(r.data)) named++;
    const want = listed.get(`${r.bank}:${r.prog}`);
    if (want) { listedN++; if (norm(want) !== norm(F.nameOf(r.data))) nameMiss.push(`${F.progLabel(r.bank, r.prog)} "${F.nameOf(r.data)}" / list "${want}"`); }
  }
}
console.log(`  ${progs} programs (U1 128, F2 128, the Pro-One bank's 40 in U2): ${inRange} with every parameter in range, ${same} re-sent byte for byte by the editor, ${named} named`);
console.log(`  names against the presets list: ${listedN - nameMiss.length} of ${listedN} the same${nameMiss.length ? ` (the list differs: ${nameMiss.join('; ')})` : ''}`);
// categories: the list's order checked by the programs' names
const catOf = new Map();
for (const [file] of BANK_FILES) { const p = path.join(DL, file); if (!fs.existsSync(p)) continue; for (const m of messages(fs.readFileSync(p))) { const d = F.decodeProgram(m).data; catOf.set(F.nameOf(d), d[86]); } }
const CAT_PROBES = [['Bounce Bass', 'Bass'], ['Four Keys', 'Keys'], ['Cubic Bells', 'Bell'], ['Marimba Arp', 'Arp'], ['Velvet Horns', 'Brass'], ['Spectral Choir', 'Voice'],
  ['Beethorgan', 'Organ'], ['Kick', 'Percussion'], ['Xylo', 'Tuned Percussion'], ['String Cheese', 'String'], ['Recorder', 'Lead'], ['Halo Pad', null]];
for (const [n, cat] of CAT_PROBES) if (cat && catOf.has(n) && F.CATEGORIES[catOf.get(n)] !== cat) fail(`category of ${n}: ${F.CATEGORIES[catOf.get(n)]}`);
console.log(`  categories: ${CAT_PROBES.filter(([, c]) => c).length} programs named after their category land on it (Bass, Keys, Bell, Arp, Brass, Voice, Organ, Percussion, Tuned Percussion, String, Lead)`);

// ------------------------------------------------------------------ 4. the factory tunings
console.log('4. Alternative tunings');
const TF = path.join(DL, 'x_Alternate_Tunings_1-64.syx_/Alternate_Tunings_1-64.syx');
if (fs.existsSync(TF)) {
  const msgs = messages(fs.readFileSync(TF));
  let n = 0;
  for (const m of msgs) {
    if (!isTuning(m)) { fail('a message is not a tuning dump'); continue; }
    const { slot, data } = decodeTuning(m);
    if (tuningName(data) !== F.TUNING_NAMES[slot - 1].trimEnd()) fail(`tuning ${slot}: "${tuningName(data)}" / "${F.TUNING_NAMES[slot - 1]}"`);
    const [a, b] = tuningMessages(data, { twice: true });
    // the editor's dump: the same payload (the file's device byte is 01 and its checksum 00; the editor sends 00 and the XOR)
    if (!(a.length === m.length && a.slice(5, -2).every((x, i) => x === m[5 + i]) && b.every((x, i) => x === a[i]))) fail(`tuning ${slot}: payload differs`);
    n++;
  }
  console.log(`  ${n} tuning dumps (slots ${decodeTuning(msgs[0]).slot}-${decodeTuning(msgs[msgs.length - 1]).slot}): names as the editor lists them, the same payload in the editor's messages (sent twice)`);
}

// ------------------------------------------------------------------ 5. globals and the demo unit
console.log('5. Globals and the demo unit');
const glob = def.objects.find((o) => o.key === 'global');
if (glob.params.length !== 29 || glob.params.some((p, i) => p.nrpn !== 4096 + i)) fail('globals: not NRPN 4096-4124');
const sim = def.simulate();
const d = prog.init();
F.setName(d, 'Check Fourm');
sim.handle(F.programFrame(d, 1, 5));
const reply = sim.handle(F.requestProgram(1, 5))[0];
if (F.nameOf(F.decodeProgram(reply).data) !== 'Check Fourm') fail('demo: store / request');
const g = F.decodeGlobals(sim.handle(F.requestGlobals())[0]);
if (g.length !== 29) fail('demo: globals');
console.log('  29 globals at NRPN 4096-4124 (Pot Mode 4112, Preset Mode 4113, Category 4122, Foot Control 4123, Seq Review 4124); the demo unit stores, returns and answers the globals request');
console.log(bad ? `${bad} FAILED` : 'all as the documents and the factory programs (the Fourm\'s main OS is not published: no emulator run)');
process.exitCode = bad ? 1 : 0;

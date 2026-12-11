// Generated programs through the unit's own OS (queue row 58): children of the generator (random, mix, mutate, patch maker)
// and two morphs (between two random children; between a child and one with the same sequencer), sent as the
// Generator page sends them (the whole edit buffer first, then each step's changes as their own messages, or the whole
// edit buffer when a change has none), each step through the OS's MIDI input in its emulator; the OS's edit buffer after
// every step must be the editor's program. Every step goes as changes here (the page sends the whole edit buffer
// instead when that is shorter: counted).
//
//   node tools/sequential/check_generator.mjs p6|ob6|rev2|pro3

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as G from '../../js/devices/generic/generator.js';
import { sysexMessages } from '../../js/core/midi/smf.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const which = process.argv[2] || 'p6';
const MIDI6 = { 2: 0, 3: 0, 5: 0, 6: 2, 7: 1, 8: 0, 9: 0, 10: 1, 11: 0 }; // channel All, NRPN received, SysEx on MIDI
const UNITS = {
  p6: { def: 'dsi-prophet6.js', emu: 'p6_emu.py', syx: 're/sequential/prophet6/fw/P6_Main_1.7.5.syx', edit: 0x80000280, count: 896, globals: MIDI6 },
  ob6: { def: 'oberheim-ob6.js', emu: 'ob6_emu.py', syx: 're/sequential/ob6/fw/OB6_Main_1.8.0.syx', edit: 0x80000280, count: 896, globals: MIDI6 },
  rev2: { def: 'dsi-rev2.js', emu: 'rev2_emu.py', syx: 're/sequential/rev2/fw/Rev2_OS_1.2.5/Rev2_Main_1.2.5.0.0.syx', edit: 0x8000236c, count: 2048 },
  // the Pro 3: each step followed by an edit buffer request, its reply compared (SysEx on USB)
  pro3: { def: 'seq-pro3.js', emu: 'pro3_emu.py', syx: 're/sequential/pro3/fw/Pro-3-OS-1.2.1.0/Main OS - Install then Restart Synth/Pro3_Main_1.2.1.0.syx', count: 4093, reply: true },
};
const U = UNITS[which];
if (!U) throw new Error(`unknown unit ${which}`);
const mod = await import(`../../js/devices/defs/${U.def}`);
const def = mod.default;
const prog = def.objects.find((o) => o.generator);
const ctx = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} };
const syx = path.join(ROOT, U.syx);

function runOs(items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gen58-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential', U.emu), syx, 'midi', path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
const asMsgs = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out.map((m) => Array.from(m)) : [Array.from(out)]);
const bytes = (msgs) => msgs.reduce((n, m) => n + m.length, 0);

// the programs
const a = prog.init();
const r1 = G.child(prog, a, a, 'random', { random: G.rng(101), ctx });
const r2 = G.child(prog, a, a, 'random', { random: G.rng(202), ctx });
const { parts } = G.genesOf(prog);
const seqParts = parts.filter((p) => /seq/i.test(p.key)).map((p) => p.key);
const sound = G.child(prog, r1, r2, 'mix', { random: G.rng(7), keep: seqParts, ctx }); // r1's sequencer, a mixed sound
const progs = [
  ['random 1', r1], ['random 2', r2],
  ['mix', G.child(prog, r1, r2, 'mix', { random: G.rng(3), ctx })],
  ['mutate', G.child(prog, r1, r2, 'mutate', { random: G.rng(4), spread: 0.1, ctx })],
  ['patch maker', G.patchMaker(prog, r1, { a: r1, b: r2 }, Object.fromEntries(parts.map((p, i) => [p.key, i % 2 ? 'b' : 'a'])), { ctx })],
  ...[0.1, 0.45, 0.55, 1].map((t) => [`morph ${t}`, G.child(prog, r1, r2, 'morph', { t, keep: ['name'], ctx })]),
  ['random 1 again', r1],
  ...[0.2, 0.4, 0.6, 0.8, 1].map((t) => [`sound morph ${t}`, G.child(prog, r1, sound, 'morph', { t, keep: ['name'], ctx })]),
];
const steps = [];
let whole = 0, changes = 0, shorter = 0;
progs.forEach(([, d], i) => {
  const list = i === 0 ? null : G.changeMessages(prog, progs[i - 1][1], d, ctx);
  const all = asMsgs(prog.sendAll.build(d, ctx));
  if (!list) { whole++; steps.push(all); return; }
  changes++;
  const msgs = list.flatMap((c) => asMsgs(c.out));
  if (bytes(msgs) > bytes(all)) shorter++;
  steps.push(msgs);
});
const editRequest = () => def.objects.find((o) => o.generator).request?.() || null;
let bad = 0;
if (U.reply) {
  const req = editRequest();
  // a flash as a unit has it (the factory programs in every slot), so a program whose Morph Source is on finds its morph
  // target (an empty slot would make the OS build a "Basic P<n>" program there, and it lands in the edit buffer)
  const factory = path.join(ROOT, 're/sequential/pro3/sounds/Pro3-Factory-Programs-ReadMe1.01/Pro3-Factory-Programs-ReadMe1.01/P3_Factory_Sounds_v1.01.syx');
  const progsIn = sysexMessages(Uint8Array.from(fs.readFileSync(factory))).filter((m) => mod.isProgram(m)).map((m) => mod.decodeProgram(m).data);
  const img = Buffer.alloc(1024 * 4096);
  for (let s = 0; s < 1024; s++) Buffer.from(Array.from(progsIn[s % progsIn.length])).copy(img, s * 4096);
  const imgFile = path.join(os.tmpdir(), `gen58-pro3-flash-${process.pid}.bin`);
  fs.writeFileSync(imgFile, img);
  const [r] = runOs([{ name: 'generated', port: 1, flashFiles: [[0x400000, imgFile]], steps: steps.map((s) => [...s, req]) }]);
  fs.rmSync(imgFile, { force: true });
  if (r.error) { console.log('stopped:', r.error); process.exit(1); }
  progs.forEach(([what, d], i) => {
    const sent = r.sent[i] || { usb: [], din: [] };
    const reply = sysexMessages(Uint8Array.from(sent.usb.length ? sent.usb : sent.din)).find((m) => prog.match(m));
    const got = reply ? prog.decode(reply) : null;
    const diff = [];
    if (got) for (let p = 0; p < U.count; p++) if (got[p] !== d[p]) diff.push(`${p}: OS ${got[p]}, editor ${d[p]}`);
    if (!got || diff.length) { bad++; console.log(`${what} (${steps[i].length} messages): ${got ? `${diff.slice(0, 8).join('; ')}${diff.length > 8 ? ` (${diff.length})` : ''}` : 'no reply'}`); }
    else console.log(`${what} (${steps[i].length} messages): as sent`);
  });
} else {
  const item = { name: 'generated', program: Array.from(a.subarray(0, U.count)), diff: [U.edit, U.count], steps };
  if (U.globals) item.globals = U.globals;
  const [r] = runOs([item]);
  if (r.error) { console.log('stopped:', r.error); process.exit(1); }
  const held = Uint8Array.from(a.subarray(0, U.count));
  progs.forEach(([what, d], i) => {
    for (const [b, , y] of r.diffs[i] || []) held[b] = y & 0xff;
    const diff = [];
    for (let p = 0; p < U.count; p++) if (held[p] !== d[p]) diff.push(`${p}: OS ${held[p]}, editor ${d[p]}`);
    if (diff.length) { bad++; console.log(`${what} (${steps[i].length} messages): ${diff.slice(0, 8).join('; ')}${diff.length > 8 ? ` (${diff.length})` : ''}`); }
    else console.log(`${what} (${steps[i].length} messages): as sent`);
  });
}
console.log(`${which}: ${progs.length - bad}/${progs.length} generated programs as the OS holds them (${whole} whole edit buffers, ${changes} steps of changes, ${shorter} of them longer than the edit buffer: the page sends those whole)`);
process.exitCode = bad ? 1 : 0;

// Runs the Tetra's own Main OS 1.5 (tools/sequential/tetra_emu.py: unicorn, the MIDI parser fed through its ring)
// on the editor's messages (js/devices/defs/dsi-tetra.js) and compares what lands in its memory and what it sends:
//   - a program sent to the edit buffer (03) is the OS's edit buffer word for word (0xA0001290), and the edit buffer
//     request (06) answers with the editor's own message;
//   - every program parameter's NRPN (both layers, the name) changes only that parameter's byte, to the value sent;
//   - the same for a combo (37 / 38; 0xA0000410) and every combo NRPN (512 + 256 part + n);
//   - the globals reply (0E) decodes to the globals set, and every global NRPN changes only its own word (0xA000189C);
//   - the program and combo requests (05 / 21) are answered in the editor's stored-program and combo framing;
// the stores (02 / 22) and those answers' contents use memory outside the PIC32 (not modelled): their messages are
// the edit buffers' under a bank and number (the OS's dispatcher expects 441 and 1172 bytes for them).
//
//   node tools/sequential/check_tetra.mjs [Tetra_Main_1.5.syx]      writes re/sequential/tetra/check_os.json

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

import def, * as T from '../../js/devices/defs/dsi-tetra.js';
import { nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OS = process.argv[2] || path.join(ROOT, 're/sequential/tetra/fw/Tetra_OS_M1.5_V1.2/Tetra_Main_1.5.syx');
const EDIT = 0xa0001290, COMBO = 0xa0000410, GLOBALS = 0xa000189c;
const objOf = (k) => def.objects.find((o) => o.key === k);

let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const pick = (p, not) => { const vs = values(p).filter((v) => v !== not); return vs[rnd(vs.length)]; };
function randomData(o) {
  const d = o.init();
  for (const p of o.params) p.set(d, pick(p));
  return d;
}
const flat = (msgs) => msgs.map((m) => m);

const cases = [];
// programs: the edit buffer both ways, then every NRPN
const prog = objOf('program');
const dp = randomData(prog);
T.setName(dp, 'Emu Check 1.5');
cases.push({ name: 'program edit buffer', steps: [[T.editFrame(dp)], [T.requestEdit()]], read: [[EDIT, 384, 'h']] });
const progNrpns = prog.params.map((p) => [p, pick(p, p.get(dp))]);
const nameChars = Array.from({ length: 16 }, (_, i) => [184 + i, 65 + i]);
cases.push({
  name: 'program NRPNs', diff: [EDIT, 384, 'h'],
  steps: [[T.editFrame(dp)], ...progNrpns.map(([p, v]) => nrpn(0, p.nrpn, v)), ...nameChars.map(([n, c]) => nrpn(0, n, c))],
});
// combos
const combo = objOf('combo');
const dc = randomData(combo);
for (let p = 0; p < 4; p++) T.setName(dc.subarray(256 * p), `Emu Part ${p + 1}`);
cases.push({ name: 'combo edit buffer', steps: [[T.comboEditFrame(dc)], [T.requestComboEdit()]], read: [[COMBO, 1024, 'h']] });
const comboNrpns = combo.params.filter((p) => p.nrpn != null).map((p) => [p, pick(p, p.get(dc))]);
const MODE = 0xa0008020 - 0x7e3a; // the OS's mode byte: bit 1 = Combo mode (program NRPNs need it clear, combo NRPNs set)
cases.push({
  name: 'combo NRPNs', diff: [COMBO, 1024, 'h'], poke: [[MODE, 2, 1]],
  steps: [[T.comboEditFrame(dc)], ...comboNrpns.map(([p, v]) => nrpn(0, p.nrpn, v)), ...Array.from({ length: 16 }, (_, i) => nrpn(0, 512 + 184 + i, 97 + i))],
});
// globals
const gl = objOf('global');
const gv = gl.params.map((p) => pick(p));
cases.push({ name: 'globals reply', globals: Object.fromEntries(gv.map((v, i) => [i, v]).filter(([i]) => ![2, 5, 6, 7].includes(i))), steps: [[T.requestGlobals()]], read: [[GLOBALS, 20, 'w']] });
const gNrpns = gl.params.filter((p) => p.nrpn != null).map((p) => [p, pick(p, gl.init()[p.offset])]);
// each global from a fresh state (a new MIDI channel, or controllers off, would make the Tetra ignore what follows)
const G0 = { 3: 0, 9: 0, 10: 0, 11: 1, 13: 0, 14: 0, 15: 14, 16: 14, 17: 14, 18: 14, 19: 0 };
for (const [p, v] of gNrpns) cases.push({ name: `global ${p.key}`, globals: G0, diff: [GLOBALS, 20, 'w'], steps: [nrpn(0, p.nrpn, v)] });

// the stored program and combo requests: the replies' framing (their contents come from memory outside the PIC32)
cases.push({ name: 'program request', steps: [[T.requestProgram(1, 3)]] }, { name: 'combo request', steps: [[T.requestCombo(8)]] });
cases.push({ name: 'identity', steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tetra-'));
fs.writeFileSync(path.join(tmp, 'req.json'), JSON.stringify(cases));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/tetra_emu.py'), OS, path.join(tmp, 'req.json'), path.join(tmp, 'out.json')], { stdio: 'inherit', timeout: 1800000 });
const out = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(tmp, 'out.json'), 'utf8')).map((r) => [r.name, r]));
fs.rmSync(tmp, { recursive: true, force: true });

const fails = [];
const res = {};
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
for (const r of Object.values(out)) if (r.error) fails.push(`${r.name}: ${r.error}`);
// 1. program edit buffer
{
  const r = out['program edit buffer'];
  const bad = r.read[0].map((v, i) => (v !== dp[i] ? i : -1)).filter((i) => i >= 0);
  if (bad.length) fails.push(`program edit buffer: bytes ${bad.slice(0, 12).join(' ')} differ`);
  if (!same(r.sent[1], T.editFrame(dp))) fails.push(`edit buffer reply (${r.sent[1].length} bytes) is not the editor's message`);
  res.programEdit = { bytes: 384, differing: bad.length, reply: r.sent[1].length };
}
// 2. program NRPNs: each changes only its byte, to the value
function nrpnSteps(r, list, base, label, start) {
  let ok = 0;
  const state = Array.from(start);
  list.forEach(([p, v], i) => {
    const ch = r.diffs[i + 1] || [];
    const want = [[p.offset - base, v]];
    const other = { arp: 'seqGated', seqGated: 'arp' }[p.key];
    if (other && v) { const q = list.find(([x]) => x.key === other)?.[0]; if (q && state[q.offset - base]) want.push([q.offset - base, 0]); }
    want.sort((a, b) => a[0] - b[0]);
    for (const [k, , n] of ch) state[k] = n;
    const got = ch.map(([k, , n]) => [k, n]);
    if (JSON.stringify(got) === JSON.stringify(want)) ok++;
    else fails.push(`${label} ${p.key} (NRPN ${p.nrpn} = ${v}): ${JSON.stringify(ch.slice(0, 4))}`);
  });
  return ok;
}
{
  const r = out['program NRPNs'];
  const ok = nrpnSteps(r, progNrpns, 0, 'program', dp);
  const names = r.diffs.slice(1 + progNrpns.length).map((ch) => ch.map(([k, , n]) => `${k}=${n}`).join(' '));
  const wantNames = nameChars.map(([n, c]) => `${n}=${c}`);
  if (!same(names, wantNames)) fails.push(`program name NRPNs: ${names.slice(0, 4).join(', ')}`);
  res.programNrpns = { params: progNrpns.length, ok, name: names.length };
}
// 3. combo
{
  const r = out['combo edit buffer'];
  const bad = r.read[0].map((v, i) => (v !== dc[i] ? i : -1)).filter((i) => i >= 0);
  if (bad.length) fails.push(`combo edit buffer: bytes ${bad.slice(0, 12).join(' ')} differ`);
  if (!same(r.sent[1], T.comboEditFrame(dc))) fails.push(`combo edit buffer reply (${r.sent[1].length} bytes) is not the editor's message`);
  res.comboEdit = { bytes: 1024, differing: bad.length, reply: r.sent[1].length };
  const rn = out['combo NRPNs'];
  const ok = nrpnSteps(rn, comboNrpns, 0, 'combo', dc);
  const names = rn.diffs.slice(1 + comboNrpns.length).map((ch) => ch.map(([k, , n]) => `${k}=${n}`).join(' '));
  if (!same(names, Array.from({ length: 16 }, (_, i) => `${184 + i}=${97 + i}`))) fails.push(`combo name NRPNs: ${names.slice(0, 4).join(', ')}`);
  res.comboNrpns = { params: comboNrpns.length, ok, name: names.length };
}
// 4. globals
{
  const r = out['globals reply'];
  const reply = r.sent[0];
  const dec = T.decodeGlobals(reply);
  const words = r.read[0];
  const bad = words.map((w, i) => (dec[i] !== (w & 0xff) ? i : -1)).filter((i) => i >= 0);
  if (!T.isGlobals(reply) || reply.length !== 45) fails.push(`globals reply: ${reply.length} bytes`);
  if (bad.length) fails.push(`globals reply: indexes ${bad.join(' ')} differ from the OS's words`);
  let ok = 0;
  gNrpns.forEach(([p, v]) => {
    const ch = out[`global ${p.key}`].diffs[0] || [];
    const exp = p.key === 'paramRecv' ? '[]' : JSON.stringify([[p.offset, v]]);
    if (JSON.stringify(ch.map(([k, , n]) => [k, n])) === exp) ok++;
    else fails.push(`global ${p.key} (NRPN ${p.nrpn} = ${v}): ${JSON.stringify(ch)}`);
  });
  res.globals = { reply: reply.length, nrpns: gNrpns.length, ok, note: 'Parameter Receive (391) is ignored by the OS (0x9D011AD4)' };
}
// 5. slot requests
{
  const p = out['program request'].sent[0], c = out['combo request'].sent[0];
  if (!T.isProgram(p) || p[4] !== 1 || p[5] !== 3) fails.push(`program request answered with ${p.length} bytes ${p.slice(0, 6)}`);
  if (!T.isCombo(c) || c[4] !== 8) fails.push(`combo request answered with ${c.length} bytes ${c.slice(0, 5)}`);
  res.slotRequests = { program: p.length, combo: c.length };
  const id = out.identity.sent[0];
  if (!def.identity(id) || def.describeIdentity(id) !== 'Tetra (main OS 1.5)') fails.push(`identity reply ${id}`);
  res.identity = def.describeIdentity(id);
}
res.fails = fails;
fs.writeFileSync(path.join(ROOT, 're/sequential/tetra/check_os.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1).slice(0, 4000));
console.log(fails.length ? `${fails.length} failures` : 'all checks pass');
process.exitCode = fails.length ? 1 : 0;

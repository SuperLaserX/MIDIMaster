// Holds the Prophet Rev2 editor (js/devices/defs/dsi-rev2.js) to its own Main OS 1.2.5, run in unicorn by
// tools/sequential/rev2_emu.py (no unit: the OS's own code is the check), as check_p12.mjs does for the Prophet 12:
//   - clamp:    random programs with values past their maxima through the receive clamp 0x9D0CAEB0, against the
//               editor's clampProgram;
//   - upgrade:  random programs of format 0-3 (synced LFOs, every Time Sig, FX types) through the format upgrade
//               0x9D0C3B2C (format, both layers), against upgradeProgram; the setter's limit 0x9D0CAE74;
//   - midi:     the editor's messages through the OS's MIDI input (the ring 0x8000AD8C, the input step 0x9D0D19A0, the
//               NRPN parser 0x9D0D16C4, the SysEx collector and receiver 0x9D0DC8B8, the panel state machine): every
//               program parameter the editor sends in both layers changes only its own byte to the editor's value; the
//               poly sequencer's ties and length; the names; every global with an NRPN only its own global (sent LSB
//               first; the MIDI channel followed); an edit buffer dump lands clamped and upgraded, its last words as the
//               editor expects and then set by the editor's NRPNs; a program dump goes to the flash clamped and loads
//               upgraded; bank select + program change loads a slot; the factory programs through the program dump;
//               the edit buffer, program, globals and identity requests are answered in the editor's framing.
//
//   node tools/sequential/check_rev2.mjs [Rev2_Main_1.2.5.0.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  PROGRAM_SIZE, DUMP_SIZE, LAYER, PARAMS, GLOBALS, initProgram, clampProgram, upgradeProgram, takeProgram, takeStored, storeProgram, loadProgram, editFrame, programFrame, tailNrpns,
  requestEdit, requestGlobals, requestProgram, decodeProgram, decodeGlobals, isProgram, isEdit, isGlobals, setName, identityReply, sequenceLength, setSequenceLength,
} from '../../js/devices/defs/dsi-rev2.js';
import { DESCRIPTOR, KEPT } from '../../js/devices/defs/dsi-rev2-data.js';
import { nrpn, unpackMS } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/rev2/fw/Rev2_OS_1.2.5/Rev2_Main_1.2.5.0.0.syx');
const FACTORY = path.join(ROOT, 're/sequential/rev2/sounds/Rev2_Programs_v1.0.syx');
const EDIT = 0x8000236c, GLOBAL_WORDS = 0x80006cf8;
const F = { clamp: 0x9d0caeb0, upgrade: 0x9d0c3b2c, limit: 0x9d0cae74 };

let seed = 42;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rev2c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/rev2_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
let bad = 0;
const report = (what, wrong, total, extra = '') => { console.log(`${what}: ${total - wrong}/${total} as the OS${extra}`); if (wrong) bad++; };
const max = (i) => DESCRIPTOR.max[i % LAYER];
const same = (a, b, n = a.length) => { for (let i = 0; i < n; i++) if ((a[i] & 0xff) !== (b[i] & 0xff)) return i; return -1; };
const randomProgram = (over) => { const d = new Uint8Array(PROGRAM_SIZE); for (let i = 0; i < PROGRAM_SIZE; i++) d[i] = over && rnd(5) === 0 ? rnd(256) : rnd(Math.min(256, max(i) + 1)); return d; };
const errs = (out) => out.filter((o) => o.error).map((o) => `${o.name}: ${o.error}`);

// ------------------------------------------------------------------ clamp, format upgrade, setter limit
{
  const clamps = Array.from({ length: 60 }, (_, i) => { const d = randomProgram(true); if (i % 3 === 0) { d[130] = rnd(30); d[LAYER + 130] = rnd(30); } return d; });
  const ups = Array.from({ length: 250 }, (_, i) => {
    const d = randomProgram(false);
    for (const o of [0, LAYER]) {
      d[o + 233] = i % 4; d[o + 131] = i % 5 === 4 ? rnd(140) : rnd(13);
      for (let k = 0; k < 4; k++) { d[o + 69 + k] = rnd(2); d[o + 53 + k] = [0, 1, 2, 4, 9, 15, 18, 27, 99, 126, 135, 150, rnd(151)][rnd(13)]; }
      d[o + 115] = rnd(14);
    }
    return d;
  });
  const out = runOs('fn', [...clamps.map((d) => ({ program: Array.from(d), calls: [[F.clamp]], edit: true })),
    ...ups.map((d) => ({ program: Array.from(d), calls: [[F.upgrade, d[233], 2]], edit: true }))]);
  let wrong = 0;
  clamps.forEach((d, i) => { if (same(out[i].edit, clampProgram(Uint8Array.from(d))) >= 0 || out[i].error) wrong++; });
  report('receive clamp 0x9D0CAEB0 (60 programs)', wrong, 60);
  wrong = 0;
  ups.forEach((d, i) => { const o = out[60 + i]; const e = same(o.edit, upgradeProgram(Uint8Array.from(d))); if (e >= 0 || o.error) { wrong++; if (wrong < 4) console.log('  upgrade', i, 'word', e, o.edit[e], upgradeProgram(Uint8Array.from(d))[e], o.error || ''); } });
  report('format upgrade 0x9D0C3B2C (250 programs, formats 0-3)', wrong, 250);
  // the setter's limit (parameter, value): over the maximum -> the maximum, BPM under 30 -> 30
  const cases = [];
  for (let n = 0; n < 200; n++) { const p = [0, 2, 22, 32, 118, 130, 130, 131, 232, 256, 320, rnd(1024)][rnd(12)]; cases.push([p, rnd(300)]); }
  const lim = runOs('fn', [{ calls: cases.map(([p, v]) => [F.limit, p, v]) }])[0];
  wrong = 0;
  cases.forEach(([p, v], i) => { const want = v >= max(p) ? max(p) : p === 130 && v < 30 ? 30 : v; if (lim.ret[i] !== want) wrong++; });
  report('setter limit 0x9D0CAE74 (200 cases)', wrong, 200);
}

// ------------------------------------------------------------------ MIDI in: program NRPNs, names, globals
const base = initProgram();
{
  const items = [], expect = [];
  for (const layer of [0, 1]) {
    const d = Uint8Array.from(base), steps = [], want = [];
    for (const p of PARAMS.filter((q) => Math.floor(q.offset / LAYER) === layer && q.nrpn != null && !q.readOnly)) {
      const before = Uint8Array.from(d);
      const range = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - (p.min ?? 0) + 1 }, (_, i) => (p.min ?? 0) + i);
      const cur = p.get(d);
      const choices = range.filter((v) => v !== cur);
      if (!choices.length) continue;
      p.set(d, choices[rnd(choices.length)]);
      const msgs = p.send ? p.send(p.get(d), { channel: 0 }, d) : def.objects[0].sendParam(p, p.get(d), d, { channel: 0 });
      steps.push(msgs);
      want.push([p.key, [...d.keys()].filter((i) => d[i] !== before[i]).map((i) => [i, d[i]])]);
    }
    items.push({ name: `program NRPNs layer ${layer ? 'B' : 'A'}`, program: Array.from(base), steps, diff: [EDIT, PROGRAM_SIZE] });
    expect.push(want);
  }
  // the names: every character by NRPN in both layers
  for (const layer of [0, 1]) {
    const d = Uint8Array.from(base);
    setName(d, layer ? 'Layer B ~ test 12345' : 'A name: !"#$%&/()=?', layer);
    const nb = def.objects[0].nameField[layer];
    items.push({ name: `name layer ${layer ? 'B' : 'A'}`, program: Array.from(base), steps: [nb.send(d, { channel: 0 }, base)], read: [[EDIT, PROGRAM_SIZE, 'h']] });
    expect.push(d);
  }
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  for (const layer of [0, 1]) {
    let wrong = 0;
    out[layer].diffs.forEach((dif, i) => {
      const [key, w] = expect[layer][i];
      const got = dif.map(([idx, , b]) => [idx, b & 0xff]);
      if (JSON.stringify(got) !== JSON.stringify(w)) { wrong++; if (wrong < 6) console.log('  ', key, 'OS', JSON.stringify(got).slice(0, 120), 'editor', JSON.stringify(w).slice(0, 120)); }
    });
    report(`program NRPNs layer ${layer ? 'B' : 'A'} (each changes only its own byte, ${out[layer].diffs.length} parameters)`, wrong, out[layer].diffs.length);
  }
  for (const layer of [0, 1]) {
    const o = out[2 + layer];
    report(`name by NRPN, layer ${layer ? 'B' : 'A'}`, same(o.read[0], expect[2 + layer]) >= 0 ? 1 : 0, 1);
  }
}
{
  // globals by NRPN, LSB first; the MIDI channel last of all, then a program NRPN on the new channel
  const g = def.objects[1];
  const cur = Array.from({ length: 41 }, () => null);
  const steps = [], want = [];
  let channel = 0;
  const gs = GLOBALS.filter((p) => p.nrpn != null && p.number !== 2);
  for (const p of [...gs, GLOBALS.find((q) => q.number === 2)]) {
    const range = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max + 1 }, (_, i) => i);
    const v = range[(range.indexOf(initGlobalsValue(p.number)) + 1 + rnd(range.length - 1)) % range.length];
    const m = nrpn(channel, p.nrpn, v);
    steps.push([m[0], m[1], m[3], m[2]]);
    want.push([p.number, v]);
    if (p.number === 2) channel = v ? v - 1 : 0;
    cur[p.number] = v;
  }
  // MIDI Param Rcv back to NRPN (the sweep changed it), then Cutoff (NRPN 15 -> parameter 22) on the new channel
  { const m = nrpn(channel, 4102, 2); steps.push([m[0], m[1], m[3], m[2]]); }
  steps.push(nrpn(channel, 15, 77));
  // the editor's own send for a global (LSB first) on a read-only global: none
  const out = runOs('midi', [{ name: 'globals', steps, diff: [GLOBAL_WORDS, 41], read: [[EDIT + 2 * 22, 1, 'h']] }])[0];
  if (out.error) console.log('  error', out.error);
  let wrong = 0;
  want.forEach(([gi, v], i) => { const dif = out.diffs[i]; if (JSON.stringify(dif.map(([a, , b]) => [a, b])) !== JSON.stringify([[gi, v]])) { wrong++; if (wrong < 5) console.log('  global', gi, v, JSON.stringify(dif)); } });
  report(`globals by NRPN (each changes only its own global, ${want.length} with an NRPN; LSB first)`, wrong, want.length);
  report('a program NRPN on the MIDI channel just set', out.read[0][0] === 77 ? 0 : 1, 1);
  report('editor sends no NRPN for the read-only globals', GLOBALS.filter((p) => p.readOnly && g.sendParam(p, 1, new Uint8Array(34), {})).length, 1);
  void cur;
}
function initGlobalsValue(gi) { return def.objects[1].init()[gi]; }

// ------------------------------------------------------------------ dumps, requests, program change
{
  const progs = Array.from({ length: 12 }, (_, i) => { const d = randomProgram(i % 3 === 0); d[233] = i % 4; d[LAYER + 233] = i % 4; if (i < 4) { d[115] = 13; d[LAYER + 115] = 12 + (i & 1); } setName(d, `Random ${i}`); setName(d, `Random B ${i}`, 1); return d; });
  const items = [];
  // edit buffer dump: words 0-2043 clamped and upgraded; 2044 / 2045 only their bit 7 (the receiver reads them before
  // they arrive); 2046 / 2047 kept; the editor's NRPNs after the dump set all four
  for (const d of progs) items.push({ name: 'edit dump', program: Array.from(base), steps: [[editFrame(d)], tailNrpns(d, { channel: 0 })], diff: [EDIT, PROGRAM_SIZE], read: [[EDIT, PROGRAM_SIZE, 'h']] });
  // program dump to a slot: stored clamped (words 0-2043; 2046 / 2047 from the edit buffer, which the editor sets first
  // by NRPN), loaded back upgraded; the request answers from the flash
  progs.slice(0, 6).forEach((d, i) => items.push({ name: 'program dump', steps: def.objects[0].slots.store(i % 8, 10 + i, { channel: 0 }, d).map((m) => [m]), readslots: [[i % 8, 10 + i]], read: [[EDIT, PROGRAM_SIZE, 'h']] }));
  progs.slice(6, 9).forEach((d, i) => items.push({ name: 'program request', slots: [[i + 2, 40 + i, Array.from(d)]], steps: [[requestProgram(i + 2, 40 + i)]] }));
  progs.slice(9, 12).forEach((d, i) => items.push({ name: 'program change', slots: [[i + 5, 3 + i, Array.from(d)]], steps: [def.objects[0].slots.recall(i + 5, 3 + i, { channel: 0 })], read: [[EDIT, PROGRAM_SIZE, 'h']] }));
  items.push({ name: 'edit request', program: Array.from(progs[0]), steps: [[requestEdit()]] });
  items.push({ name: 'globals request', steps: [[requestGlobals()]], read: [[GLOBAL_WORDS, 34, 'h']] });
  items.push({ name: 'identity', steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] });
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  let k = 0, wrong = 0;
  for (const d of progs) {
    const o = out[k++];
    const want = takeProgram(Uint8Array.from(d));
    const e = o.read[0];
    const after = o.diffs[0].reduce((w, [i, , b]) => { w[i] = b; return w; }, Array.from(base));
    const bit7 = [2044, 2045].every((w) => (after[w] & 0xff) === (d[w] & 0x80));
    if (same(after, want, 2044) >= 0 || !bit7 || same(e, Uint8Array.from([...want.subarray(0, 2044), ...d.subarray(2044)])) >= 0) { wrong++; if (wrong < 4) console.log('  edit dump word', same(after, want, 2044), same(e, d)); }
  }
  report('edit buffer dump (12 programs: words 0-2043 clamped and upgraded, 2044-2045 only bit 7 until the editor\'s NRPNs)', wrong, 12);
  wrong = 0;
  progs.slice(0, 6).forEach((d) => {
    const o = out[k++];
    const stored = storeProgram(Uint8Array.from(d)), slot = o.slots[0];
    if (same(slot, stored) >= 0 || same(o.read[0], takeStored(Uint8Array.from(slot))) >= 0) { wrong++; console.log('  program dump', same(slot, stored), same(o.read[0], takeStored(Uint8Array.from(slot)))); }
  });
  report('program dump (6 programs: stored clamped in all 2048 bytes with the editor NRPNs and primer, loaded upgraded)', wrong, 6);
  wrong = 0;
  progs.slice(6, 9).forEach((d, i) => {
    const o = out[k++];
    const reply = o.sent[0];
    if (!isProgram(reply) || reply[4] !== i + 2 || reply[5] !== 40 + i || same(decodeProgram(reply).data, d, DUMP_SIZE) >= 0 || JSON.stringify(reply) !== JSON.stringify(programFrame(d, i + 2, 40 + i))) { wrong++; console.log('  request', reply.length, reply.slice(0, 8).join(' '), same(decodeProgram(reply).data, d, DUMP_SIZE)); }
  });
  report('program request answered from the flash in the editor\'s framing (3)', wrong, 3);
  wrong = 0;
  progs.slice(9, 12).forEach((d) => {
    const o = out[k++];
    const want = loadProgram(Uint8Array.from(d));
    if (same(o.read[0], want) >= 0) { wrong++; const w = same(o.read[0], want); console.log('  program change word', w, 'OS', o.read[0][w], 'editor', want[w], 'in', d[w], 'fmt', d[233], 'ts B', d[LAYER + 131], 'sync', d[w + 16]); }
  });
  report('bank select + program change loads the slot (upgraded, step 1 tie cleared, clamped; 3)', wrong, 3);
  const er = out[k++].sent[0];
  if (JSON.stringify(er) !== JSON.stringify(editFrame(progs[0]))) console.log('  edit request', er.length, er.slice(0, 8).join(' '));
  report('edit buffer request answered as editFrame', JSON.stringify(er) === JSON.stringify(editFrame(progs[0])) && isEdit(er) ? 0 : 1, 1);
  const go = out[k++];
  const gr = go.sent[0];
  report('globals request answered: 34 globals, decodeGlobals = the OS\'s', isGlobals(gr) && same(decodeGlobals(gr), go.read[0]) < 0 ? 0 : 1, 1);
  const id = out[k++].sent[0];
  report('identity reply (then NRPN 4191: 0 = 8 voices)', JSON.stringify(id.slice(0, 14)) === JSON.stringify(identityReply(0x7f)) && def.identity(id.slice(0, 14)) ? 0 : 1, 1, ` ${id.slice(14).join(' ')}`);
}

// ------------------------------------------------------------------ the poly sequencer's tie and length; the factory programs
{
  const d = Uint8Array.from(base);
  const tie = PARAMS.find((p) => p.key === 'as5tie'), len = PARAMS.find((p) => p.key === 'aseqLength'), tieB = PARAMS.find((p) => p.key === 'bs9tie');
  const steps = [];
  tie.set(d, 1); steps.push(tie.send(1, { channel: 0 }, d));
  len.set(d, 23); steps.push(len.send(23, { channel: 0 }, d));
  tieB.set(d, 1); steps.push(tieB.send(1, { channel: 0 }, d));
  const out = runOs('midi', [{ name: 'poly seq', program: Array.from(base), steps, read: [[EDIT, PROGRAM_SIZE, 'h']], calls: [[0x9d0d8c1c, 0], [0x9d0d8c1c, 1]] }])[0];
  report('poly sequencer tie (all six lanes) and length by NRPN', same(out.read[0], d) >= 0 || out.error ? 1 : 0, 1, ` (length ${sequenceLength(d)})`);
  const lens = runOs('fn', [{ program: Array.from(d), calls: [[0x9d0d8c1c, 0], [0x9d0d8c1c, 1]] }])[0].ret;
  report('sequence length 0x9D0D8C1C as sequenceLength (both layers)', lens[0] === sequenceLength(d, 0) && lens[1] === sequenceLength(d, 1) ? 0 : 1, 1);
  void setSequenceLength;
}
if (fs.existsSync(FACTORY)) {
  const raw = fs.readFileSync(FACTORY);
  const msgs = [];
  for (let i = 0; i < raw.length; i++) if (raw[i] === 0xf0) { const j = raw.indexOf(0xf7, i); msgs.push(Array.from(raw.subarray(i, j + 1))); i = j; }
  const progs = msgs.filter(isProgram);
  // in batches: each dump to its own slot, then the slots read back
  const batches = [];
  for (let i = 0; i < progs.length; i += 64) batches.push(progs.slice(i, i + 64));
  const out = runOs('midi', batches.map((b, n) => ({ name: `factory ${n}`, steps: b.map((m) => [m]), readslots: b.map((m) => [m[4], m[5]]) })));
  for (const e of errs(out)) console.log('  error', e);
  let wrong = 0, total = 0;
  batches.forEach((b, n) => b.forEach((m, i) => {
    total++;
    const d = decodeProgram(m).data, slot = out[n].slots[i];
    if (same(slot, storeProgram(Uint8Array.from(d)), 2044) >= 0) { wrong++; if (wrong < 4) console.log('  factory', m[4], m[5], same(slot, storeProgram(Uint8Array.from(d)), 2044)); }
  }));
  report(`factory programs (${progs.length} program dumps stored as the editor reads and clamps them)`, wrong, total);
}

// ------------------------------------------------------------------ gates, the alternate NRPNs, Seq Start/Stop, the kept parameters
{
  const cut = (v) => nrpn(0, 15, v); // Cutoff (parameter 22)
  const items = [
    { name: 'Param Rcv Off', globals: { 6: 0 }, program: Array.from(base), steps: [cut(10)], read: [[EDIT + 44, 1, 'h']] },
    { name: 'Param Rcv CC', globals: { 6: 1 }, program: Array.from(base), steps: [cut(11)], read: [[EDIT + 44, 1, 'h']] },
    { name: 'MIDI Control Off', globals: { 7: 0 }, program: Array.from(base), steps: [cut(12)], read: [[EDIT + 44, 1, 'h']] },
    { name: 'alternate NRPNs', program: Array.from(base), steps: [nrpn(0, 27, 99), nrpn(0, 176, 77), nrpn(0, 127, 0x51), nrpn(0, 2048 + 127, 0x52)], read: [[EDIT, PROGRAM_SIZE, 'h']] },
    { name: 'Seq Start/Stop', program: Array.from(base), steps: [nrpn(0, 164, 1), nrpn(0, 164, 0)], diff: [EDIT, PROGRAM_SIZE] },
  ];
  // a busy session with every load from the edit buffer logged: an edit buffer dump, every program NRPN of both layers,
  // a program dump, a program change, the requests
  const d = randomProgram(false), steps = [[editFrame(d)]];
  for (const p of PARAMS.filter((q) => q.nrpn != null && !q.readOnly && !q.key.includes('s'))) steps.push(def.objects[0].sendParam(p, p.get(d), d, { channel: 0 }));
  steps.push(def.objects[0].slots.store(1, 2, { channel: 0 }, d), def.objects[0].slots.recall(1, 2, { channel: 0 }), [requestEdit(), requestProgram(1, 2), requestGlobals()]);
  items.push({ name: 'reads', program: Array.from(base), steps, reads: [0, 1023] });
  items.push({ name: 'voice', slots: [[0, 9, Array.from(d)]], steps: [def.objects[0].slots.recall(0, 9, { channel: 0 })], voice: true });
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  report('program NRPNs ignored with MIDI Param Rcv Off / CC', out[0].read[0][0] === base[22] && out[1].read[0][0] === base[22] ? 0 : 1, 1);
  console.log(`  MIDI Control Off: a program NRPN ${out[2].read[0][0] === 12 ? 'is still taken (the OS tests only Param Rcv)' : 'is ignored'}`);
  const r = out[3].read[0];
  report('the other NRPNs the OS takes (27 -> VCA Env Amt, 176 -> BPM, 127 / 2175 -> name character 1)', r[33] === 99 && r[130] === 77 && r[235] === 0x51 && r[LAYER + 235] === 0x52 ? 0 : 1, 1);
  report('Seq Start/Stop (NRPN 164) stores nothing', out[4].diffs.every((x) => x.length === 0) ? 0 : 1, 1);
  // loads of the kept parameters (and layer B's copies of the program-level settings) outside the bulk loops
  const kept = new Set([...KEPT.map(([p]) => p), ...KEPT.map(([p]) => p + LAYER), LAYER + 230, LAYER + 231, LAYER + 232]);
  const BULK = [[0x9d0ca9c0, 0x9d0cabcc, 'Basic Program'], [0x9d0caeb0, 0x9d0caf48, 'receive clamp'], [0x9d0c453c, 0x9d0c47dc, 'layer load'], [0x9d0c47dc, 0x9d0c4b00, 'program load'],
    [0x9d0c4b00, 0x9d0c4bd4, 'load copies'], [0x9d0c519c, 0x9d0c52a8, 'program store'], [0x9d0b6a14, 0x9d0b6bd0, 'dump packer'], [0x9d0b6bd0, 0x9d0b9680, 'dump unpacker'],
    [0x9d0e3d18, 0x9d0e3e04, 'voice sends'], [0x9d0e3e20, 0x9d0e3f18, 'load clamp'], [0x9d0cbf70, 0x9d0cc5b0, 'layer copy / swap'], [0x9d0cc268, 0x9d0cc5b0, 'layer copy'], [0x9d0d90e8, 0x9d0d91f0, 'layer copy']];
  const inBulk = (a) => BULK.some(([lo, hi]) => a >= lo && a < hi);
  const hits = [];
  let total = 0;
  for (const [key, ws] of Object.entries(out[5].reads)) {
    total += ws.length;
    const [pc, caller] = key.split('<').map((x) => parseInt(x, 16));
    if (inBulk(caller ?? pc)) continue;
    for (const w of ws) if (kept.has(w)) hits.push(`${key}:${w}`);
  }
  // what a program load sends to the voice processor ((parameter << 16) | value; layer B's parameter + 512)
  const sent = new Set(out[6].voice[0].map((w) => w >>> 16));
  const vk = [125, 204, 205, 206, 207];
  report('a program load sends parameters 0-209 (125 and 204-207 among them) of both layers to the voice processor, none of 210-229',
    [...vk, ...vk.map((p) => p + 512)].every((p) => sent.has(p)) && ![...sent].some((p) => (p & 511) >= 210 && (p & 511) <= 229) ? 0 : 1, 1);
  report(`loads from the edit buffer outside the bulk loops reach no kept parameter (${Object.keys(out[5].reads).length} places)`, hits.length ? 1 : 0, 1, hits.length ? ` ${hits.slice(0, 12).join(' ')}` : '');
}

console.log(bad ? `${bad} check(s) differ from the OS` : 'all as the OS');
process.exitCode = bad ? 1 : 0;

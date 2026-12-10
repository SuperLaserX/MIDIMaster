// Holds the Prophet X editor (js/devices/defs/seq-prophetx.js) to its own Main OS 2.2.2, run in unicorn by
// tools/sequential/px_emu.py (no unit: the OS's own code is the check), as check_rev2.mjs does for the Prophet Rev2:
//   - clamp:  random programs with values past their maxima through the receive clamp 0x9D04D6D4, against clampProgram;
//   - midi:   the editor's messages through the OS's MIDI input (the ring 0x8001AA10, the input step 0x9D05DECC, the CC /
//             NRPN parser 0x9D05DABC, the SysEx collector and receiver 0x9D078694, the panel state machine 0x80052E18):
//             every program parameter the editor sends in both layers changes only its own word to the editor's value
//             (or what the editor models of the setter's follow-up edits); the names; every global with an NRPN only its
//             own global (sent LSB first; the MIDI channel last); an edit buffer dump lands clamped with layer B's first
//             parameter set by the editor's NRPN after it; a program dump goes to the flash as the editor stores it; the
//             program, edit buffer, globals and identity requests are answered in the editor's framing; bank select +
//             program change loads a slot; the factory programs through the program dump;
//   - setter: the setter's own cases value by value (LFO Frequency / Sync Freq, Clock Divide, Arp, Loop Size, Voices,
//             Split Point, A/B Mode, Unison Mode);
//   - load:   the format upgrade 0x9D03F6D0 on its own; edit buffer dumps, program dumps and program changes of every
//             format on either keyboard, every word compared (takeEdit / storeProgram / loadProgram);
//   - library: the instrument checks after a program with instruments (names, moves by name, empty slots, the follow-ups,
//             the records the format upgrade reads) and the 69 reply from the OS's own sender (USB and the MIDI port);
//   - play lists: the OS's 5C receiver (one message: its first 128 bytes, the rest from the receive buffer; the editor's two
//             messages: all 320), the RAM and the flash, its 5D replies, its start-up lists;
//   - tunings: MIDI Tuning Standard dumps through the OS's receiver (the editor's and the 64 factory ones: the flash, Alt.
//             Tunings, the keys sent to the audio processor; tunings 0 and 65, the dump request) and its sender (Send One
//             Scale, Send All Scales) decoded by the editor.
// The audio processor (the x86 program that holds the sample library) is modelled by px_emu.py's instrument directory,
// which px_emu.py also writes into the OS's own copy of the library in its flash.
//
//   node tools/sequential/check_prophetx.mjs [--quick] [PxUpdate_V2.2.2.0.0.bin]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  PROGRAM_SIZE, COUNT, LAYER, PARAMS, GLOBALS, SIXTEEN, MODEL_AT, EDIT_LAYER_AT, initProgram, editMessages, takeEdit, clampProgram, storeProgram, loadProgram, upgradeLayers, recordsOf, editFrame, programFrame, tailNrpns, wordsOf, putWords,
  requestEdit, requestGlobals, requestProgram, requestNames, decodeProgram, decodeGlobals, decodeNames, namesComplete, isProgram, isEdit, isGlobals, isNames, setName, identityReply, sequenceLength,
  PL_SIZE, requestPlaylists, playlistsFrame, playlistsMessages, isPlaylists, playlistsInit, takePlaylists,
} from '../../js/devices/defs/seq-prophetx.js';
import * as TU from '../../js/devices/defs/seq-prophetx-tuning.js';
import { DESCRIPTOR, FACTORY as FACTORY_LIST, RENUMBER } from '../../js/devices/defs/seq-prophetx-data.js';
import { nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ARGS = process.argv.slice(2), QUICK = ARGS.includes('--quick'); // --quick: leave out the program NRPNs and the factory programs
const BIN = ARGS.find((a) => !a.startsWith('--')) || path.join(ROOT, 're/sequential/prophetx/fw/Prophet_X_OS_2.2.2.0.0+README/PxUpdate_V2.2.2.0.0.bin');
const FACTORY = path.join(ROOT, 're/sequential/prophetx/sounds/PX_Programs_v2.0.syx');
const EDIT = 0x8000046c, WORDS = 2 * COUNT, GLOBAL_WORDS = 0x80006fdc;
const F = { clamp: 0x9d04d6d4, upgrade: 0x9d03f6d0 };
// the audio processor's instruments for the emulator: the factory list (bank 0), each with its velocity layers and loop
const FACTORY_DIR = FACTORY_LIST.map((list, t) => [0, t, Array.from(list, (e) => (e ? [`${e[0]} ${e[1]}`.slice(0, 16), e[2], e[3]] : ["", 1, 0]))]);

let seed = 47;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pxc-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  try {
    execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/px_emu.py'), BIN, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28 });
  } catch (e) { console.log(String(e.stderr || e)); throw new Error(`px_emu.py ${mode} failed`); }
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
let bad = 0;
const report = (what, wrong, total, extra = '') => { console.log(`${what}: ${total - wrong}/${total} as the OS${extra}`); if (wrong) bad++; };
const errs = (out) => out.filter((o) => o.error).map((o) => `${o.name}: ${o.error}`);
/** The edit buffer's 3438 words of a program (layer A's 1719, then layer B's); the word after a 16-bit sample point is no
 *  parameter in the edit buffer (it holds a dump's low byte until the next dump): left out of the comparisons (-1). */
const LOW = new Set([...SIXTEEN.map((p) => p + 1), ...SIXTEEN.map((p) => COUNT + p + 1)]);
const words = (d) => [...wordsOf(d, 0), ...wordsOf(d, 1)].map((x, i) => (LOW.has(i) ? -1 : x));
/** The edit buffer as it stands after an unpack (the low byte kept in the word after a sample point). */
const osWords = (d) => [...wordsOf(d, 0), ...wordsOf(d, 1)];
const fromWords = (w) => { const d = new Uint8Array(PROGRAM_SIZE); putWords(d, 0, w.slice(0, COUNT)); putWords(d, 1, w.slice(COUNT)); return d; };
const sameW = (a, b) => { for (let i = 0; i < a.length; i++) if (!LOW.has(i) && (a[i] & 0xffff) !== (b[i] & 0xffff)) return i; return -1; };
const randomProgram = (over) => {
  const w = new Uint16Array(WORDS);
  for (let i = 0; i < WORDS; i++) { const p = i % COUNT; const mx = DESCRIPTOR.max[p]; w[i] = over && rnd(5) === 0 ? rnd(Math.max(256, mx + 50)) : rnd(mx + 1); }
  for (const o of [0, COUNT]) for (const p of SIXTEEN) w[o + p + 1] = 0;
  // the instruments left out (none; Loop off, the velocity layers within the "none" record's 5): what a load does with an
  // instrument depends on the library on the Prophet X's drive (docs/devices/seq-prophetx.md, open)
  for (const o of [0, COUNT]) { for (const p of [34, 35, 36, 99, 100, 101, 5, 70, 17, 82]) w[o + p] = 0; for (let i = 0; i < 20; i++) { w[o + 37 + i] = 0; w[o + 102 + i] = 0; } for (const p of [19, 28, 84, 93]) w[o + p] = rnd(6); }
  return fromWords(w);
};
const INSTRUMENT = new Set([34, 35, 36, 99, 100, 101]);

// ------------------------------------------------------------------ the receive clamp
{
  const progs = Array.from({ length: 40 }, (_, i) => { const d = randomProgram(true); if (i % 3 === 0) { d[386] = rnd(30); d[LAYER + 386] = rnd(30); } return d; });
  const out = runOs('fn', progs.map((d) => ({ program: osWords(d), calls: [[F.clamp]], edit: true })));
  let wrong = 0;
  progs.forEach((d, i) => { const want = words(clampProgram(Uint8Array.from(d))); const e = sameW(out[i].edit, want); if (e >= 0 || out[i].error) { wrong++; if (wrong < 4) console.log('  clamp word', e, out[i].edit[e], want[e], out[i].error || ''); } });
  report('receive clamp 0x9D04D6D4 (40 programs)', wrong, 40);
}

// ------------------------------------------------------------------ MIDI in: program NRPNs, names
const base = initProgram();
if (!QUICK) {
  const items = [], expect = [];
  for (const layer of [0, 1]) {
    const d = Uint8Array.from(base), steps = [], want = [];
    for (const p of PARAMS.filter((q) => Math.floor(q.offset / LAYER) === layer && q.nrpn != null && !q.readOnly && !INSTRUMENT.has(q.offset % LAYER))) {
      const before = words(d);
      const range = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - (p.min ?? 0) + 1 }, (_, i) => (p.min ?? 0) + i);
      const cur = p.get(d);
      const choices = range.filter((v) => v !== cur);
      if (!choices.length) continue;
      p.set(d, choices[rnd(choices.length)]);
      const msgs = p.send ? p.send(p.get(d), { channel: 0 }, d) : def.objects[0].sendParam(p, p.get(d), d, { channel: 0 });
      steps.push(msgs);
      const now = words(d);
      want.push([p.key, now.map((x, i) => [i, x]).filter(([i, x]) => x !== before[i] && !LOW.has(i))]);
    }
    items.push({ name: `program NRPNs layer ${layer ? 'B' : 'A'}`, program: osWords(base), steps, diff: [EDIT, WORDS], dir: FACTORY_DIR });
    expect.push(want);
  }
  for (const layer of [0, 1]) {
    const d = Uint8Array.from(base);
    setName(d, layer ? 'Layer B ~ test 12345' : 'A name: !"#$%&/()=?', layer);
    items.push({ name: `name layer ${layer ? 'B' : 'A'}`, program: osWords(base), steps: [def.objects[0].nameField[layer].send(d, { channel: 0 }, base)], read: [[EDIT, WORDS, 'h']] });
    expect.push(words(d));
  }
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  for (const layer of [0, 1]) {
    let wrong = 0;
    out[layer].diffs.forEach((dif, i) => {
      const [key, w] = expect[layer][i];
      const got = dif.filter(([idx]) => !LOW.has(idx)).map(([idx, , b]) => [idx, b]);
      if (JSON.stringify(got) !== JSON.stringify(w)) { wrong++; if (wrong < 12) console.log('  ', key, 'OS', JSON.stringify(got).slice(0, 140), 'editor', JSON.stringify(w).slice(0, 140)); }
    });
    report(`program NRPNs layer ${layer ? 'B' : 'A'} (each changes only its own word, ${out[layer].diffs.length} parameters)`, wrong, out[layer].diffs.length);
  }
  for (const layer of [0, 1]) report(`name by NRPN, layer ${layer ? 'B' : 'A'}`, sameW(out[2 + layer].read[0], expect[2 + layer]) >= 0 ? 1 : 0, 1);
}

// ------------------------------------------------------------------ the setter's cases one by one
// Every value, each sent twice, of the parameters the setter 0x9D04DACC has its own case for besides the sample points and
// velocity layers: LFO 1-4 Frequency and Sync Freq (the same value again is not stored or sent), Clock Divide and Arp
// On/Off (the same), Voices (notes off first) under each Unison Mode, Split Point (notes off with A/B Mode on Split) under
// each A/B Mode, A/B Mode, Loop Size (at least 1: the setter's limit 0x9D04D4FC), Unison Mode under each Voices and A/B
// Mode; in both layers where the editor sends them; each change compared in every word of the edit buffer.
{
  const P = (layer, p) => PARAMS.find((q) => q.offset === LAYER * layer + p && q.bitByte == null);
  const cases = [];
  for (const layer of [0, 1]) {
    for (const p of [252, 257, 264, 269, 276, 281, 288, 293, 387, 388]) cases.push({ layer, p, values: Array.from({ length: DESCRIPTOR.max[p] + 1 }, (_, v) => v) });
    for (const p of [11, 76]) cases.push({ layer, p, values: [5, 0, 1, 2, 999, 0, 500] });
  }
  for (const uni of [0, 15, 31, 32]) cases.push({ layer: 0, p: 408, values: [0, 1, 2, 1, 0], pre: { 360: uni } });
  for (const ab of [0, 1, 2]) cases.push({ layer: 0, p: 409, values: Array.from({ length: 121 }, (_, v) => v), pre: { 407: ab } });
  cases.push({ layer: 0, p: 407, values: [0, 1, 2, 0, 2, 1] });
  for (const [voices, ab] of [[0, 0], [1, 0], [2, 0], [2, 1], [0, 2]]) for (const layer of [0, 1]) cases.push({ layer, p: 360, values: Array.from({ length: 33 }, (_, v) => v).concat([32, 5, 32, 31, 0]), pre: { 408: voices, 407: ab } });
  const items = [], expect = [];
  for (const c of cases) {
    const q = P(c.layer, c.p);
    const d = Uint8Array.from(base);
    for (const [pp, v] of Object.entries(c.pre || {})) d[Number(pp)] = v;
    const steps = [], want = [];
    for (const v of c.values) for (let rep = 0; rep < 2; rep++) {
      const before = words(d);
      q.set(d, v);
      steps.push(def.objects[0].sendParam(q, q.get(d), d, { channel: 0 }));
      const now = words(d);
      want.push(now.map((x, i) => [i, x]).filter(([i, x]) => x !== before[i] && !LOW.has(i)));
    }
    const start = Uint8Array.from(base);
    for (const [pp, v] of Object.entries(c.pre || {})) start[Number(pp)] = v;
    items.push({ name: `setter ${c.p}`, program: osWords(start), steps, diff: [EDIT, WORDS] });
    expect.push([`${c.layer ? 'B' : 'A'}${c.p}${c.pre ? ' ' + JSON.stringify(c.pre) : ''}`, want]);
  }
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  let wrong = 0, total = 0;
  out.forEach((o, n) => {
    const [key, want] = expect[n];
    o.diffs.forEach((dif, i) => {
      total++;
      const got = dif.filter(([idx]) => !LOW.has(idx)).map(([idx, , b]) => [idx, b]);
      if (JSON.stringify(got) !== JSON.stringify(want[i])) { wrong++; if (wrong < 8) console.log('  ', key, 'step', i, 'OS', JSON.stringify(got).slice(0, 120), 'editor', JSON.stringify(want[i]).slice(0, 120)); }
    });
  });
  report(`the setter's own cases value by value (${cases.length} runs, ${total} NRPNs: LFO Frequency / Sync Freq, Clock Divide, Arp On/Off, Loop Size, Voices, Split Point, A/B Mode, Unison Mode)`, wrong, total);
}

// ------------------------------------------------------------------ globals by NRPN, LSB first; the MIDI channel last
{
  const g = def.objects.find((o) => o.key === 'global');
  const steps = [], want = [];
  let channel = 0;
  const init = g.init();
  const gs = GLOBALS.filter((p) => p.nrpn != null && !p.readOnly && p.number !== 2);
  for (const p of [...gs, GLOBALS.find((q) => q.number === 2)]) {
    const range = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max + 1 }, (_, i) => i);
    const v = range[(range.indexOf(init[p.number]) + 1 + rnd(range.length - 1)) % range.length];
    steps.push(g.sendParam(p, v, init, { channel }));
    want.push([p.number, v]);
    if (p.number === 2) channel = v ? v - 1 : 0;
  }
  steps.push(nrpn(channel, 172, 77)); // Cutoff on the new channel
  const out = runOs('midi', [{ name: 'globals', steps, diff: [GLOBAL_WORDS, 50], read: [[EDIT + 2 * 172, 1, 'h']] }])[0];
  if (out.error) console.log('  error', out.error);
  let wrong = 0;
  want.forEach(([gi, v], i) => { const dif = out.diffs[i]; if (JSON.stringify(dif.map(([a, , b]) => [a, b])) !== JSON.stringify([[gi, v]])) { wrong++; if (wrong < 6) console.log('  global', gi, v, JSON.stringify(dif)); } });
  report(`globals by NRPN (each changes only its own global, ${want.length}; LSB first)`, wrong, want.length);
  report('a program NRPN on the MIDI channel just set', out.read[0][0] === 77 ? 0 : 1, 1);
}

// ------------------------------------------------------------------ the format upgrade 0x9D03F6D0, called on its own
{
  // random words in both layers, instruments of every type (numbers inside the renumbering tables), every format, the four
  // instrument records' velocity layers poked (0x80037D3C + 64 i + 45)
  const items = [], wants = [];
  for (let i = 0; i < 320; i++) {
    const w = Array.from({ length: WORDS }, (_, j) => rnd(DESCRIPTOR.max[j % COUNT] + 1));
    for (const o of [0, COUNT]) for (const k of [0, 1]) {
      const t = rnd(17), tab = RENUMBER[t];
      w[o + 36 + 65 * k] = i % 4 === 0 ? 14 : t;
      w[o + 35 + 65 * k] = i % 4 === 0 ? 13 + rnd(4) : tab ? rnd(tab.length) : rnd(256);
    }
    if (i % 5 === 0) for (const o of [0, COUNT]) { w[o + 360] = 16; w[o + 57] = 0; w[o + 122] = 0; w[o + 28] = 1; }
    const version = i % 8, records = Array.from({ length: 4 }, () => rnd(17));
    w[410] = version;
    items.push({ program: w, poke: records.map((r, j) => [0x80037d3c + 64 * j + 45, r, 1]), calls: [[F.upgrade, version]], edit: true });
    const L = [Uint16Array.from(w.slice(0, COUNT)), Uint16Array.from(w.slice(COUNT))];
    upgradeLayers(L, records);
    wants.push([...L[0], ...L[1]]);
  }
  const out = runOs('fn', items);
  let wrong = 0;
  out.forEach((o, i) => { const e = wants[i].findIndex((x, j) => x !== o.edit[j]); if (e >= 0 || o.error) { wrong++; if (wrong < 4) console.log('  upgrade from format', i % 8, 'word', e, 'OS', o.edit?.[e], 'editor', wants[i][e], o.error || ''); } });
  report('format upgrade 0x9D03F6D0 (320 programs, formats 0-7, every word of both layers)', wrong, items.length);
}

// ------------------------------------------------------------------ dumps, requests, program change
{
  // random programs of every format (410) and keyboard (378), some past their maxima, the instruments left out (none:
  // their records hold 5 velocity layers); the Prophet X (global 39 = 0) or the XL (1); each load compared in all 3438
  // words of the edit buffer (the low bytes of the 16-bit points aside)
  const N = 16;
  const progs = Array.from({ length: N }, (_, i) => { const d = randomProgram(i % 3 === 0); d[410] = i % 8; d[MODEL_AT] = (i >> 1) & 1; setName(d, `Random ${i}`); setName(d, `Random B ${i}`, 1); return d; });
  const xlOf = (i) => (i >> 2) & 1;
  const items = [];
  // the edit buffer dump: layer B's first parameter is not in it (the editor's NRPN after it sets it)
  progs.forEach((d, i) => { const m = editMessages(d, { channel: 0 }); items.push({ name: 'edit dump', globals: { 39: xlOf(i) }, program: osWords(base), steps: [m.slice(0, 2), m.slice(2)], diff: [EDIT, WORDS], read: [[EDIT, WORDS, 'h']] }); });
  // the program dump: the editor's NRPN, then the dump: stored as storeProgram, the edit buffer then loaded from it
  const slotOf = (i) => [[0, 3, 5, 9, 1, 4, 7, 11][i % 8], 10 + i];
  progs.forEach((d, i) => items.push({ name: 'program dump', globals: { 39: xlOf(i) }, steps: def.objects[0].slots.store(...slotOf(i), { channel: 0 }, d).map((m) => [m]), readslots: [slotOf(i)], read: [[EDIT, WORDS, 'h']] }));
  progs.slice(4, 7).forEach((d, i) => items.push({ name: 'program request', slots: [[[1, 6, 10][i], 40 + i, Array.from(storeProgram(Uint8Array.from(d)))]], steps: [[requestProgram([1, 6, 10][i], 40 + i)]] }));
  // a program change to a slot holding the program as a store left it, and to one holding it as received (its format
  // and keyboard as they were: a program stored by an older OS or on the other keyboard)
  const raw = (d) => { const s = Uint8Array.from(d); for (const l of [0, 1]) s.fill(0xff, l * LAYER + COUNT, (l + 1) * LAYER); return s; };
  progs.forEach((d, i) => items.push({ name: 'program change', globals: { 39: xlOf(i) }, slots: [[[2, 4, 11][i % 3], 3 + i, Array.from(i & 1 ? raw(d) : storeProgram(Uint8Array.from(d)))]], steps: [def.objects[0].slots.recall([2, 4, 11][i % 3], 3 + i, { channel: 0 })], read: [[EDIT, WORDS, 'h']] }));
  items.push({ name: 'edit request', program: osWords(progs[0]), steps: [[requestEdit()]] });
  items.push({ name: 'globals request', steps: [[requestGlobals()]], read: [[GLOBAL_WORDS, 35, 'h']] });
  items.push({ name: 'identity', steps: [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] });
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  const diffCount = (a, b) => a.reduce((n, x, j) => n + (!LOW.has(j) && (x & 0xffff) !== (b[j] & 0xffff) ? 1 : 0), 0);
  let k = 0, wrong = 0;
  progs.forEach((d, i) => {
    const o = out[k++];
    const after = o.diffs[0].reduce((w, [j, , b]) => { w[j] = b; return w; }, osWords(base));
    const want = words(takeEdit(Uint8Array.from(d), base, { xl: xlOf(i) }));
    const wantN = [...want]; wantN[COUNT] = d[LAYER] > DESCRIPTOR.max[0] ? DESCRIPTOR.def[0] : d[LAYER];
    const e1 = sameW(after, want), e2 = sameW(o.read[0], wantN);
    if (e1 >= 0 || e2 >= 0) { wrong++; if (wrong < 4) console.log('  edit dump', i, diffCount(after, want), 'words differ, first', e1, after[e1], want[e1], '| after NRPN', e2, o.read[0][e2], wantN[e2]); }
  });
  report(`edit buffer dump (${N}: formats 0-7, both keyboards; layer B's first parameter only by the NRPN after it)`, wrong, N);
  wrong = 0;
  progs.forEach((d, i) => {
    const o = out[k++];
    const stored = storeProgram(Uint8Array.from(d), { xl: xlOf(i) }), slot = o.slots[0];
    const e = slot.findIndex((x, j) => j < PROGRAM_SIZE && x !== stored[j]);
    const want = words(loadProgram(Uint8Array.from(stored), { prev: base, xl: xlOf(i) }));
    const e2 = sameW(o.read[0], want);
    if (e >= 0 || e2 >= 0) { wrong++; if (wrong < 4) console.log('  program dump', i, 'byte', e, slot[e], stored[e], '| loaded:', diffCount(o.read[0], want), 'words differ, first', e2, o.read[0][e2], want[e2]); }
  });
  report(`program dump (${N}: with the editor's NRPN first, stored in all 4096 bytes; the edit buffer then loaded from it)`, wrong, N);
  wrong = 0;
  progs.slice(4, 7).forEach((d, i) => {
    const o = out[k++];
    const reply = o.sent[0], stored = storeProgram(Uint8Array.from(d));
    if (!isProgram(reply) || reply[4] !== [1, 6, 10][i] || reply[5] !== 40 + i || JSON.stringify(reply) !== JSON.stringify(programFrame(stored, [1, 6, 10][i], 40 + i))) { wrong++; console.log('  request', reply?.length, reply?.slice(0, 8).join(' ')); }
  });
  report('program request answered from the flash in the editor\'s framing (3)', wrong, 3);
  wrong = 0;
  progs.forEach((d, i) => {
    const o = out[k++];
    const want = words(loadProgram(i & 1 ? raw(d) : storeProgram(Uint8Array.from(d)), { prev: base, xl: xlOf(i) }));
    const e = sameW(o.read[0], want);
    if (e >= 0) { wrong++; if (wrong < 4) console.log('  program change', i, diffCount(o.read[0], want), 'words differ, first', e, 'OS', o.read[0][e], 'editor', want[e]); }
  });
  report(`bank select + program change loads the slot (${N}: formats 0-7, both keyboards, stored or as received)`, wrong, N);
  const er = out[k++].sent[0];
  const sentEdit = decodeProgram(er).data, want = Uint8Array.from(progs[0]);
  want[LAYER] = 0; // the sender writes 0 for layer B's first parameter (0x9D0742D0: byte 2048 is on the layer A side)
  want.fill(0, COUNT, LAYER); want.fill(0, LAYER + COUNT, PROGRAM_SIZE - 1);
  const ee = sentEdit.findIndex((x, i) => i < PROGRAM_SIZE - 1 && x !== want[i]);
  report('edit buffer request answered: 4683 packed bytes, the edit buffer with byte 2048 sent as 0', isEdit(er) && ee < 0 ? 0 : 1, 1, ee >= 0 ? ` (byte ${ee}: ${sentEdit[ee]} / ${want[ee]})` : '');
  const go = out[k++];
  const gr = go.sent[0];
  report('globals request answered: 35 globals, decodeGlobals = the OS\'s', isGlobals(gr) && decodeGlobals(gr).every((x, i) => x === go.read[0][i]) ? 0 : 1, 1);
  const id = out[k++].sent[0];
  report('identity reply', JSON.stringify(id.slice(0, 14)) === JSON.stringify(identityReply(0x7f)) && def.identity(id.slice(0, 14)) ? 0 : 1, 1, ` (then ${id.slice(14).join(' ')})`);
}

// ------------------------------------------------------------------ the library: the 69 reply and the instrument checks
// A directory stands in for the audio processor (the library on the instrument's drive): the factory bank and two user
// banks, one holding an instrument named as a factory one. The emulator writes it into the OS's own copy of the library
// in its flash (counts 0x5FD000, records 0xC00000), as the OS's refresh does, and answers the OS's name, record and find
// queries from it; the editor's model asks the same directory (lib).
{
  const user = (g, c, n, f) => [g, c, Array.from({ length: n }, (_, i) => [f(i), 1 + ((g + c + i) % 6), (g + i) & 1, `User set ${i + 1}`])];
  const DIR = [
    ...FACTORY_DIR.map(([g, c, list]) => [g, c, list.map((e, i) => [e[0], e[1], e[2], `Factory set ${i + 1}`])]),
    user(1, 3, 7, (i) => (i === 4 ? FACTORY_DIR[12][2][6][0] : `User 1 T3 #${i + 1}`)),
    user(5, 16, 3, (i) => `Bank 5 piece ${i + 1}`),
    user(64, 0, 2, (i) => `Last bank ${i + 1}`),
  ];
  const map = new Map(DIR.map(([g, c, list]) => [`${g}:${c}`, list]));
  const sorted = [...DIR].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const n16 = (t) => t.padEnd(16).slice(0, 16);
  const lib = {
    name: (b, t, n) => { const e = map.get(`${b}:${t}`)?.[n - 1]; return e ? n16(e[0]) : null; },
    record: (b, t, n) => { if (!n) return { layers: 5, loop: 0 }; const e = map.get(`${b}:${t}`)?.[n - 1]; return e ? { layers: e[1], loop: e[2] } : null; },
    find: (codes) => { const text = String.fromCharCode(...codes); for (const [g, c, list] of sorted) { const i = list.findIndex((e) => n16(e[0]) === text); if (i >= 0) return [g, c, i + 1]; } return null; },
    count: (b, t) => (map.get(`${b}:${t}`)?.length ?? 0) + 1,
  };
  const pick = () => { const [g, c, list] = DIR[rnd(DIR.length)]; return [g, c, 1 + rnd(list.length)]; };
  const putName = (d, o, text) => { for (let i = 0; i < 16; i++) d[o + i] = text ? text.charCodeAt(i) || 32 : 0; };
  // scenarios for one instrument: none with a stale name; an instrument with no name, its own name, another instrument's
  // name (moved), a name nobody has; an empty slot with no name, with another instrument's name
  const scenario = (d, layer, k, kind) => {
    const o = LAYER * layer + 34 + 65 * k;
    let [g, c, n] = pick();
    if (kind >= 5) n = map.get(`${g}:${c}`).length + 1 + rnd(5);
    d[o] = g; d[o + 2] = c; d[o + 1] = kind === 0 ? 0 : n;
    const other = pick();
    putName(d, o + 3, kind === 0 ? 'Stale name here!' : kind === 2 ? lib.name(g, c, n) : kind === 3 || kind === 6 ? lib.name(...other) : kind === 4 ? 'Nobody has this!' : null);
    const b = LAYER * layer + 65 * k;
    d[b + 17] = rnd(2); d[b + 5] = rnd(2); d[b + 28] = rnd(17); d[b + 19] = rnd(17);
  };
  const M = 30;
  const progs = Array.from({ length: M }, (_, i) => {
    const d = randomProgram(false);
    d[410] = i % 4 === 0 ? 3 : 7;
    for (const layer of [0, 1]) for (const k of [0, 1]) scenario(d, layer, k, (i + 3 * layer + 5 * k) % 7);
    return d;
  });
  const prevs = Array.from({ length: M }, () => {
    const d = randomProgram(false);
    d[410] = 7;
    for (const layer of [0, 1]) for (const k of [0, 1]) { const o = LAYER * layer + 34 + 65 * k; [d[o], d[o + 2], d[o + 1]] = pick(); }
    return d;
  });
  const b0 = (d) => (d[LAYER] > DESCRIPTOR.max[0] ? DESCRIPTOR.def[0] : d[LAYER]);
  const taken = (d, prev, opts) => { const t = takeEdit(Uint8Array.from(d), prev, opts); t[LAYER] = b0(d); return t; };
  const items = [];
  progs.forEach((d, i) => {
    const kind = i % 3, slot = [[1, 2, 9][i % 3], 20 + i];
    const steps = [[editMessages(prevs[i], { channel: 0 })].flat()];
    if (kind === 0) steps.push(editMessages(d, { channel: 0 }));
    if (kind === 1) steps.push(...def.objects[0].slots.store(...slot, { channel: 0 }, d).map((m) => [m]));
    if (kind === 2) steps.push(def.objects[0].slots.recall(...slot, { channel: 0 }));
    const stored = kind === 2 ? (i & 4 ? Uint8Array.from(d) : storeProgram(Uint8Array.from(d), { lib, records: [5, 5, 5, 5] })) : null;
    if (stored && i & 4) for (const l of [0, 1]) stored.fill(0xff, l * LAYER + COUNT, (l + 1) * LAYER);
    items.push({ name: ['library edit dump', 'library program dump', 'library program change'][kind], dir: DIR, slots: stored ? [[...slot, Array.from(stored)]] : [], steps, read: [[EDIT, WORDS, 'h']], readslots: kind === 1 ? [slot] : [] });
  });
  // the 69 reply with MIDI Sysex Cable (global 9) on USB, and on the MIDI port (the sender 0x9D074954 puts a bank's records
  // into the 32 KB output ring without waiting for room, 0x9D05D714, so the factory bank's 55 KB overrun it)
  // (the request taken by the MIDI port, as the emulator has no USB input; the reply sent with the cable set to USB)
  items.push({ name: 'names', dir: DIR, at: [[0x9d074954, [[GLOBAL_WORDS + 2 * 9, 1, 2]]]], steps: [[requestNames()]] });
  items.push({ name: 'names by MIDI', dir: DIR, steps: [[requestNames()]] });
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  const wrongs = [0, 0, 0], totals = [0, 0, 0];
  progs.forEach((d, i) => {
    const o = out[i], kind = i % 3;
    totals[kind]++;
    const st0 = taken(prevs[i], base, { lib, records: [5, 5, 5, 5] });
    const panel = st0[EDIT_LAYER_AT], rec = recordsOf(st0, lib);
    let want, slotWant = null;
    if (kind === 0) want = taken(d, st0, { lib, records: rec, panel });
    if (kind === 1) {
      const t = Uint8Array.from(d);
      slotWant = storeProgram(t, { lib, records: rec });
      loadProgram(Uint8Array.from(slotWant), { lib, records: rec });
      want = loadProgram(Uint8Array.from(slotWant), { lib, records: rec, panel });
    }
    if (kind === 2) {
      // the bank select loads the new bank's slot of the program last selected (0: erased here) at once (0x9D0234CC: no
      // countdown running), the program change's load follows when the countdown runs out (0x9D052940)
      const mid = loadProgram(new Uint8Array(PROGRAM_SIZE).fill(0xff), { lib, records: rec, panel });
      want = loadProgram(Uint8Array.from(items[i].slots[0][2]), { lib, records: recordsOf(mid, lib), panel: mid[EDIT_LAYER_AT] });
    }
    const e = sameW(o.read[0], words(want));
    const es = slotWant ? o.slots[0].findIndex((x, j) => j < PROGRAM_SIZE && x !== slotWant[j]) : -1;
    if (e >= 0 || es >= 0) {
      wrongs[kind]++;
      if (wrongs[kind] < 3) console.log('  ', items[i].name, i, 'word', e, 'OS', o.read[0][e], 'editor', words(want)[e], es >= 0 ? `| slot byte ${es}: ${o.slots[0][es]} / ${slotWant[es]}` : '');
      if (process.env.PX_DUMP) fs.writeFileSync(path.join(process.env.PX_DUMP, `item${i}.json`), JSON.stringify(items[i]));
    }
  });
  report(`library: edit buffer dump after a program with instruments (${totals[0]}: names filled in, moved, replaced, empty slots, Loop / Sample Vel follow-ups, the format upgrade's records)`, wrongs[0], totals[0]);
  report(`library: program dump (${totals[1]}: stored with the instruments' names, then loaded twice)`, wrongs[1], totals[1]);
  report(`library: program change (${totals[2]}: stored or as received)`, wrongs[2], totals[2]);
  const reply = out[M].usb[0], din = out[M + 1].sent[0];
  const got = isNames(reply) ? decodeNames(reply) : new Map();
  let bad69 = isNames(reply) ? 0 : 1;
  for (const [g, c, list] of DIR) {
    const want = list.map((e) => [e[0].trimEnd(), e[3].trimEnd(), e[1], e[2]]);
    if (JSON.stringify(got.get(`${g}:${c}`)) !== JSON.stringify(want)) { bad69++; if (bad69 < 3) console.log('  69', g, c, JSON.stringify(got.get(`${g}:${c}`))?.slice(0, 120), JSON.stringify(want).slice(0, 120)); }
  }
  if (got.size !== DIR.filter(([, , l]) => l.length).length) bad69++;
  report(`the 69 reply from the OS's sender 0x9D074954 decoded as the directory (by USB: ${reply?.length} bytes, ${DIR.reduce((n, [, , l]) => n + l.length, 0)} instruments in ${DIR.length} types; namesComplete)`, bad69 + (namesComplete(reply) ? 0 : 1), 1);
  report(`the 69 reply by the MIDI port cut short by the OS's output ring (${din?.length} of ${reply?.length} bytes) and found incomplete by namesComplete`, namesComplete(din) || din?.length >= reply?.length ? 1 : 0, 1);
}

// ------------------------------------------------------------------ play lists: the 5C receiver 0x9D07477C, the 5D sender 0x9D0746E4
// The OS's RAM copy 0x80011DAC (320 bytes) and its flash copy 0x5F5000 (0x9D042520) after each run; the receive buffer's
// bytes 128-319 (0x80022B34 + 128) are where one 5C takes the rest from.
{
  const PL_RAM = 0x80011dac, PL_FLASH = 0x5f5000, RX = 0x80022b34;
  const randomLists = (maxBank = 12) => { const d = new Uint8Array(PL_SIZE); for (let i = 0; i < PL_SIZE; i++) d[i] = i & 1 ? rnd(128) : rnd(maxBank); return d; };
  const lists = Array.from({ length: 10 }, (_, i) => randomLists(i === 9 ? 128 : 12)); // the last with banks over 11 (the OS makes them U1)
  const before = initProgram(); setName(before, 'Before the lists');
  const items = [
    // the start-up lists (0x9D07F694, before the flash is read) and two 5D requests in a row (the complete dump's step)
    { name: 'playlists start', init: [[0x9d07f694]], steps: [[requestPlaylists(), requestPlaylists()]] },
    // one 5C after start-up, one after an edit buffer dump (its packed bytes fill the receive buffer)
    { name: 'one 5C', steps: [[playlistsFrame(lists[0])]], read: [[PL_RAM, PL_SIZE, 'b']] },
    { name: 'one 5C after a dump', steps: [[editFrame(before)], [playlistsFrame(lists[1])]], read: [[PL_RAM, PL_SIZE, 'b']] },
    // the editor's messages (the 5C twice): every list, the RAM, the flash and the 5D reply; an identity request between
    ...lists.slice(2).map((d, i) => ({ name: `editor lists ${i}`, steps: [playlistsMessages(d), ...(i === 3 ? [[[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]] : []), [requestPlaylists()]],
      read: [[PL_RAM, PL_SIZE, 'b']], readflash: [[PL_FLASH, PL_SIZE]] })),
    { name: 'two 5C split by an identity request', steps: [[playlistsFrame(lists[2])], [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]], [playlistsFrame(lists[2])]], read: [[PL_RAM, PL_SIZE, 'b']] },
  ];
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const start = out[0].sent[0];
  const two = start.length === 2 * (PL_SIZE + 5) && isPlaylists(start.slice(0, PL_SIZE + 5)) && same(start.slice(0, PL_SIZE + 5), playlistsFrame(playlistsInit())) && same(start.slice(PL_SIZE + 5), playlistsFrame(playlistsInit()));
  report('play lists: the start-up lists 0x9D07F694 = playlistsInit, two 5D requests answered twice (5C, 320 bytes)', two ? 0 : 1, 1);
  const one = same(out[1].read[0], takePlaylists(lists[0])) && !same(out[1].read[0], lists[0]);
  const held = editFrame(before).slice(4 + 128, 4 + PL_SIZE);
  const oneDump = same(out[2].read[0], takePlaylists(lists[1], held));
  report('play lists: one 5C keeps its first 128 bytes and takes the rest from the receive buffer (after start-up, after a dump) as takePlaylists', one && oneDump ? 0 : 1, 2);
  let wrong = 0;
  lists.slice(2).forEach((d, i) => {
    const o = out[3 + i], want = takePlaylists(d, d.subarray(128));
    const ok = same(o.read[0], want) && same(o.flash[0], want) && same(o.sent[o.sent.length - 1], playlistsFrame(want)) && (i === 7 || same(want, d));
    if (!ok) { wrong++; console.log('  lists', i, o.read[0].findIndex((x, j) => x !== want[j])); }
  });
  wrong += same(out[11].read[0], lists[2]) ? 0 : 1;
  report('play lists: the editor\'s two 5C messages set all 320 bytes (8 random, one with banks over 11 made U1, one with an identity request after; RAM, flash 0x5F5000, the 5D reply), and two 5C with a SysEx between', wrong, 9);
}

// ------------------------------------------------------------------ tunings: MTS dumps in (0x9D07814C state 0x67) and out (0x9D074AF0)
{
  const G25 = GLOBAL_WORDS + 2 * 25;
  const flashAt = (tt) => [0x5f2000, 0x5f3000, 0x5f7000, 0x5f8000, 0x5f9000, 0x5fa000, 0x5fb000, 0x5fc000][(tt - 1) >> 3] + ((tt - 1) & 7) * 0x200;
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const split = (bytes) => { const m = []; for (let i = 0; i < bytes.length; i++) if (bytes[i] === 0xf0) { const j = bytes.indexOf(0xf7, i); m.push(bytes.slice(i, j + 1)); i = j; } return m; };
  /** The keys the OS sends to the audio processor for a tuning (0x9D07D624): for each layer whose Scale is Use Global,
   *  (0x2700 + 0x800 layer + 2 key) << 16 | note, then (... + 1) << 16 | the 14-bit fraction. */
  const voiceWords = (d, layers = [0, 1]) => layers.flatMap((l) => Array.from({ length: 128 }, (_, k) => [((0x2700 + 0x800 * l + 2 * k) << 16 | d[17 + 3 * k]) >>> 0, ((0x2701 + 0x800 * l + 2 * k) << 16 | (d[18 + 3 * k] << 7 | d[19 + 3 * k])) >>> 0]).flat());
  const randomTuning = (tt, name) => {
    const d = TU.tuningInit(); d[0] = tt; TU.setTuningName(d, name);
    for (let k = 0; k < 128; k++) TU.setKeyPitch(d, k, (Math.max(0, Math.min(127, k + rnd(3) - 1)) << 14) + rnd(16384));
    d[17 + 3 * 127 + 2] = 1 + rnd(127); // key 127's last byte (the Prophet-5 Rev4's OS does not take it)
    return d;
  };
  const editor = [1, 2, 63, 64].map((tt) => randomTuning(tt, `Check ${tt} tuning`));
  const odd = [randomTuning(65, 'Past the slots'), randomTuning(0, 'Tuning zero')];
  const raw = fs.readFileSync(path.join(ROOT, 're/sequential/prophetx/sounds/Alternate_Tunings_1-64.syx'));
  const factory = split(Array.from(raw)).filter(TU.isTuning);
  const scaleA = def.objects[0].params.find((p) => p.offset === 377);
  const items = [
    // the editor's dumps one by one; then Send One Scale (Use Global: Alt. Tunings' tuning, 0x9D074AF0(g25 - 1)); tuning 65,
    // tuning 0, the dump request; the editor's dump with layer A's Scale on tuning 4 (only layer B follows the global one),
    // then Send One Scale with that Scale (0x9D074AF0(Scale - 2): the global buffer under the Scale's number)
    { name: 'editor tunings', voice: true, watch: [[G25, 2]],
      steps: [...editor.map((d) => [TU.tuningFrame(d)]), [{ call: [0x9d074af0, 63] }], [TU.tuningFrame(odd[0])], [TU.tuningFrame(odd[1])], [TU.tuningRequest(5)],
        def.objects[0].sendParam(scaleA, 5, null, { channel: 0 }), [TU.tuningFrame(editor[1])], [{ call: [0x9d074af0, 3] }]],
      readflash: editor.map((d) => [flashAt(d[0]), 400]) },
    // the 64 factory dumps (as Sequential publishes them: dumped by a Prophet X) through the receiver, then Send All Scales
    // (0x9D040D14 (0, i) + 0x9D074AF0 (i) for each, Alt. Tunings put back: the Global menu's command)
    { name: 'factory tunings', watch: [[G25, 2]],
      steps: [...factory.map((m) => [m]), [...Array.from({ length: 64 }, (_, i) => [{ call: [0x9d040d14, 0, i] }, { call: [0x9d074af0, i] }]).flat(), { call: [0x9d04d764, 1, 25, 64] }]],
      readflash: factory.map((m) => [flashAt(m[5]), 400]) },
  ];
  const out = runOs('midi', items);
  for (const e of errs(out)) console.log('  error', e);
  const o = out[0];
  let wrong = 0;
  editor.forEach((d, i) => {
    const kept = TU.storedTuning(d);
    const ok = same(o.flash[i], Array.from(kept.subarray(1))) && o.watch[i][0] === d[0] && same(o.voice[i], voiceWords(kept)) && !o.sent[i].length;
    if (!ok) { wrong++; console.log('  tuning', d[0], 'flash', same(o.flash[i], Array.from(kept.subarray(1))), 'Alt', o.watch[i][0], 'voice', o.voice[i].length); }
  });
  report('tunings: the editor\'s MTS dumps into 1, 2, 63, 64 stored whole (key 127\'s last byte too), selected in Alt. Tunings, every key sent to the audio processor for both layers', wrong, 4);
  const one = split(o.sent[4]);
  report('tunings: Send One Scale (0x9D074AF0) sends Alt. Tunings\' tuning as the editor decodes it (device 01, checksum 0)', one.length === 1 && TU.isTuning(one[0]) && same(TU.decodeTuning(one[0]).data, TU.storedTuning(editor[3])) && same(one[0], TU.sentFrame(TU.storedTuning(editor[3]))) ? 0 : 1, 1);
  const eq = TU.tuningInit();
  const odd65 = o.watch[5][0] === 0 && same(o.voice[5], voiceWords(eq));
  const ignored = o.watch[6][0] === 0 && !o.voice[6].length && o.watch[7][0] === 0 && !o.voice[7].length && !o.sent[7].length;
  report('tunings: tuning 65 not stored, Alt. Tunings back to Equal Temperment (sent to the audio processor); tuning 0 and the dump request ignored (nothing sent)', odd65 && ignored ? 0 : 1, 3);
  const scaled = o.watch[9][0] === 2 && same(o.voice[9], voiceWords(TU.storedTuning(editor[1]), [1]));
  const slip = split(o.sent[10]);
  const slipOk = slip.length === 1 && slip[0][5] === 4 && same(slip[0].slice(6, 406), Array.from(TU.storedTuning(editor[1]).subarray(1)));
  report('tunings: with layer A\'s Scale on tuning 4 only layer B follows the dump; Send One Scale then sends the global tuning numbered 4 (an OS slip)', scaled && slipOk ? 0 : 1, 2);
  const f = out[1];
  wrong = 0;
  factory.forEach((m, i) => { const kept = TU.storedTuning(TU.decodeTuning(m).data); if (!same(f.flash[i], Array.from(kept.subarray(1))) || f.watch[i][0] !== m[5]) { wrong++; if (wrong < 4) console.log('  factory tuning', m[5]); } });
  const all = split(f.sent[64]);
  let back = 0, asFile = 0;
  all.forEach((m, i) => { const kept = TU.storedTuning(TU.decodeTuning(factory[i]).data); if (TU.isTuning(m) && same(TU.decodeTuning(m).data, kept)) back++; if (same(m, factory[i])) asFile++; });
  report(`tunings: the 64 factory dumps stored and selected; Send All Scales sends them back as storedTuning (${asFile} byte for byte as the file: 5 have bytes after a name's NUL, which the OS's strncpy 0x9D081208 makes 0)`, wrong + (all.length === 64 && back === 64 ? 0 : 1), 65);
}

// ------------------------------------------------------------------ the factory programs
if (!QUICK && fs.existsSync(FACTORY)) {
  const raw = fs.readFileSync(FACTORY);
  const msgs = [];
  for (let i = 0; i < raw.length; i++) if (raw[i] === 0xf0) { const j = raw.indexOf(0xf7, i); msgs.push(Array.from(raw.subarray(i, j + 1))); i = j; }
  const progs = msgs.filter(isProgram);
  const batches = [];
  for (let i = 0; i < progs.length; i += 64) batches.push(progs.slice(i, i + 64));
  const out = runOs('midi', batches.map((b, n) => ({ name: `factory ${n}`, steps: b.map((m) => [m]), readslots: b.map((m) => [m[4], m[5]]), dir: FACTORY_DIR })));
  for (const e of errs(out)) console.log('  error', e);
  // the instruments' names: empty in the factory programs; the Prophet X fills them in from its library when it stores
  const NAMES = new Set([0, LAYER].flatMap((o) => [37, 102].flatMap((a) => Array.from({ length: 16 }, (_, i) => o + a + i))));
  let wrong = 0, total = 0, named = 0;
  batches.forEach((b, n) => b.forEach((m, i) => {
    total++;
    const d = storeProgram(decodeProgram(m).data), slot = out[n].slots[i];
    const e = slot.findIndex((x, j) => j < PROGRAM_SIZE && j !== LAYER && !NAMES.has(j) && x !== d[j]);
    if (e >= 0) { wrong++; if (wrong < 4) console.log('  factory', m[4], m[5], 'byte', e, slot[e], d[e]); }
    for (const o of [0, LAYER]) for (const a of [34, 99]) {
      const [bank, num, type] = [d[o + a], d[o + a + 1], d[o + a + 2]];
      const want = num ? FACTORY_DIR[type]?.[2][num - 1]?.[0].padEnd(16) : String.fromCharCode(0).repeat(16);
      if (num && bank === 0 && String.fromCharCode(...slot.slice(o + a + 3, o + a + 19)) === want) named++;
    }
  }));
  report(`factory programs (${progs.length} program dumps stored as the editor reads and clamps them; byte 2048 and the instrument names aside)`, wrong, total, ` (${named} instrument names filled in from the library)`);
}
void sequenceLength;

console.log(bad ? `${bad} check(s) differ from the OS` : 'all as the OS');
process.exitCode = bad ? 1 : 0;

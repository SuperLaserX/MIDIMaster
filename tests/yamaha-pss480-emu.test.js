// Yamaha PSS-480 / PSS-580 and PSS-680: the editor against the keyboards' own programs in an emulator (tools/yamaha/pss480_board.mjs).
// Skipped without the emulator and the ROMs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import def480 from '../js/devices/defs/yamaha-pss480.js';
import def680 from '../js/devices/defs/yamaha-pss680.js';
import * as M from '../js/devices/defs/yamaha-pss480-format.js';
import * as V from '../js/devices/defs/yamaha-pss480-voice.js';
import * as G from '../js/devices/defs/yamaha-pss480-groove.js';
import { PRESETS } from '../js/devices/defs/yamaha-pss480-data.js';
import { findPresets } from '../js/devices/defs/yamaha-pss480.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';

const at = (p) => [fileURLToPath(new URL(`../${p}`, import.meta.url)), `z:/MIDIMaster/${p}`].find(existsSync);
const TOOL = at('tools/yamaha/pss480_board.mjs'), ROMS = { 480: at('re/pss/480.bin'), 680: at('re/pss/680.bin') };
const skip = !TOOL || !ROMS[480] || !ROMS[680] ? 'needs the PSS emulator and both ROMs' : false;
const T = skip ? {} : await import(pathToFileURL(TOOL).href);
const DEF = { 480: def480, 680: def680 }, both = (name, f) => { for (const n of [480, 680]) test(`PSS-${n}: ${name}`, { skip }, () => f(n, T.MODELS[n], DEF[n])); };
const boot = (n) => { const b = new T.PssBoard(readFileSync(ROMS[n])); b.boot(1500); return b; };
const read = (b, a, size) => Uint8Array.from(b.ram.subarray(a - 0x2000, a - 0x2000 + size));
/** As over a cable: whole messages, each with the pause the editor leaves. */
const send = (b, def, list, after = 60) => { for (const m of list) { b.midi([...m]); b.run(m.length * 0.32 + def.gapAfter(m)); } b.run(after); };
const mem = (b, X, kind, i) => (kind === 'voice' ? read(b, X.voices + 32 * i, 32) : kind === 'song' ? read(b, X.song, M.SONG) : kind === 'accomp' ? Uint8Array.from([...read(b, X.accomp + 200 * i, 200), read(b, X.tempo + i, 1)[0]]) : read(b, X.drums, M.DRUMS));
const some = (n, k) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + k * 7) & 255);
const noise = Uint8Array.from([0x21, 0x31, 0x1c, 0x14, 0x33, 0x22, 0x5a, 0x6b, 0x45, 0x46, 0x47, 0x48, 0x55, 0x66, 0x18, 0x21, 0, 0, 0, 7, 6, 5, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0, 0]);
/** What the unit writes to its sound chip for a voice: register -> value, when it is chosen, at a note, and at its end. */
function chip(b, def, d, note = 60, ms = 60) {
  send(b, def, [M.message('voice', 0, d), [0xc0, 100]], 30);
  const set = b.fm.slice(); b.log = true; b.chip = [];
  b.midi([0x90, note, 100]); b.run(ms); const on = b.chip; b.chip = []; b.midi([0x80, note, 0]); b.run(60); const off = b.chip; b.log = false;
  const last = (l) => { const o = new Map(); for (const [r, v] of l) o.set(r & 0xe8, v); return o; };
  return { set, on: last(on), off: last(off), list: on };
}

both('what the unit sends is read; its dump and the editor\'s messages load the same, the rhythm running or not', (n, X, def) => {
  const b = boot(n); b.press(...T.TRANSMIT); b.press(...T.TRANSMIT); b.out = []; b.key(...T.PLUS); b.run(6500);
  const raw = b.out.filter((v) => v < 0xf8), list = []; for (let i = 0; i < raw.length;) { const e = raw.indexOf(0xf7, i); if (e < 0) break; list.push(Uint8Array.from(raw.slice(i, e + 1))); i = e + 1; }
  assert.equal(list.length, def.panelDump.expect);
  for (const m of list) { const p = M.parse(m); assert.ok(p, 'read'); assert.deepEqual([...p.data], [...mem(b, X, p.kind, p.i)]); assert.deepEqual([...M.message(p.kind, p.i, p.data)], [...m]); }
  for (const run of [false, true]) {
    const c = boot(n); if (run) send(c, def, [[0xfa]], 200);
    const items = [['voice', 0], ['voice', 3], ['song', 0], ['accomp', 0], ['accomp', 4], ['drums', 0]].map(([k, i], j) => [k, i, some(M.KINDS[k].size, j)]);
    send(c, def, items.map(([k, i, d]) => M.message(k, i, d)), 200);
    for (const [k, i, d] of items) assert.deepEqual([...mem(c, X, k, i)], [...d], `${k} ${i}`);
  }
});

both('a damaged message empties the memory it is for, so the editor never sends one', (n, X, def) => {
  const b = boot(n), bank = mem(b, X, 'voice', 1), d = some(32, 3), a = some(201, 1);
  send(b, def, [M.message('voice', 1, d), M.message('accomp', 1, a)]); assert.deepEqual([...mem(b, X, 'voice', 1)], [...d]);
  for (const m of [M.message('voice', 1, d), M.message('accomp', 1, a)]) { m[m.length - 2] ^= 1; assert.ok(M.refuse(m)); send(b, def, [m], 200); }
  // the factory voice comes back (the bytes past 22 have no use in a sound)
  assert.deepEqual([...mem(b, X, 'voice', 1).slice(0, 23)], [...bank.slice(0, 23)]); assert.equal(mem(b, X, 'accomp', 1)[200], 0); assert.equal(M.accompWord(mem(b, X, 'accomp', 1)), 'empty');
});

both('the display of the unit shows the editor\'s numbers, and + changes the same byte', (n, X, def) => {
  const [voice] = def.objects, P = Object.fromEntries(voice.params.map((p) => [p.key, p])), KEYS = ['m_ar', 'c_ar', 'm_d2', 'c_d2', 'm_mul', 'c_mul', 'fb', 'm_tl', 'c_tl'];
  for (const [at0, val] of [[0, 3], [1, 9], [2, 2]]) for (let k = 0; k < 9; k++) {
    const p = P[KEYS[k]], d = noise.slice(), tl = /_tl$/.test(p.key), v = tl ? 127 - [20, 97, 127][at0] : Math.min(val, paramRange(p).max); writeParam(d, p, v);
    const b = boot(n); send(b, def, [M.message('voice', 0, d), [0xc0, 100]]);
    for (let t = 0; t < 3 && read(b, X.menu, 1)[0] !== k; t++) b.press(...T.SETTING_KEYS[k]);
    assert.equal(read(b, X.menu, 1)[0], k); const [no, ...two] = b.digits(); assert.equal(no, k); assert.equal(Number(two.join('')), tl ? parseInt(V.levelText(127 - v), 10) : v, `${p.key} ${v}`);
    b.key(...T.PLUS); const now = mem(b, X, 'voice', 5), want = d.slice(), up = tl && v === 0 ? 29 : v + 1; // level 0 is 127 in the chip, level 1 is 98
    if (up > paramRange(p).max) continue; writeParam(want, p, up);
    if (/_mul$/.test(p.key)) want[p.key === 'm_mul' ? 0 : 1] &= 0x0f; // the button of the unit also puts the fine tuning at 0
    assert.deepEqual([...now.slice(0, 22)], [...want.slice(0, 22)], `${p.key} +`);
  }
});

both('every setting of a voice reaches the sound chip where the editor says', (n, X, def) => {
  const [voice] = def.objects, b = boot(n), REG = { 0: 0x40, 1: 0x48, 6: 0x80, 7: 0x88, 8: 0xa0, 9: 0xa8, 10: 0xc0, 11: 0xc8, 12: 0xe0, 13: 0xe8 };
  for (const p of voice.params.filter((q) => !q.hidden)) for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max, paramRange(p).min + 1]) {
    const d = noise.slice(); if (p.key === 'delay') continue; writeParam(d, p, v);
    const { set, on, off } = chip(b, def, d);
    for (const [i, r] of Object.entries(REG)) assert.equal(set[r], d[i], `${p.key} ${v}: register ${Number(r).toString(16)}`);
    assert.equal(set[0x20] & 0x38, d[14] & 0x38); assert.equal(on.get(0x60), d[2] & 127, 'modulator level'); assert.equal(on.get(0x68), d[3] & 127 ? Math.min(127, on.get(0x68)) : on.get(0x68));
    const sus = !!(d[23] & 0x40); assert.deepEqual([off.get(0xe0), off.get(0xe8)], sus ? [d[12] & 0xf0 | d[19] & 15, d[13] & 0xf0 | d[20] & 15] : [d[12], d[13]], `${p.key} ${v}: release`);
  }
  // vibrato: not without its lamp; tremolo always; the delay counts
  const depth = (f, ms) => { const d = noise.slice(); f(d); const l = chip(b, def, d, 60, ms).list.filter(([r]) => (r & 0xe8) === 0x08 && r & 0x10 && r < 0x20).map(([, v]) => v & 0x73); return l; };
  assert.ok(depth((d) => { d[21] = 0; }, 200).includes(0x21)); assert.ok(!depth((d) => { d[21] = 0; d[23] = 0; }, 200).includes(0x21)); assert.ok(!depth((d) => { d[21] = 127; }, 200).includes(0x21));
  assert.ok(depth((d) => { d[23] = 0; }, 100).every((v) => (v & 3) === 1));
});

both('key scaling is what the lists say; velocity counts only in the sound source mode', (n, X, def) => {
  const b = boot(n), d = noise.slice(); d[2] = d[3] = 48; d[4] = d[5] = 0;
  const tl = (x, note) => chip(b, def, x, note, 20).on;
  const low = tl(d, 36), v1 = low.get(0x68); b.midi([0x90, 60, 1]); b.run(20); b.midi([0x80, 60, 0]); b.run(40); assert.equal(v1, tl(d, 96).get(0x68));
  b.press(...T.MIDI_MODE); b.key(...T.PLUS); assert.notEqual(read(b, X.mode, 1)[0], 0);
  const at24 = (x, note) => { send(b, def, [M.message('voice', 0, x), [0xc0, 100]], 30); b.log = true; b.chip = []; b.midi([0x90, note, 127]); b.run(20); b.midi([0x80, note, 0]); b.run(30); b.log = false; const get = (r) => b.chip.find(([a]) => a < 0x80 && (a & 0xe8) === r)?.[1]; return [get(0x60), get(0x68)]; };
  at24(d, 60);
  for (let k = 0; k < 16; k++) { const x = d.slice(); x[4] = x[5] = k; assert.deepEqual(at24(x, 24), [48 + V.LOW[k], 48 + V.LOW[k]], `low ${k}`); assert.deepEqual(at24(x, 60), [48, 48]); x[4] = x[5] = k << 4; assert.deepEqual(at24(x, 108), [48 + V.HIGH[k], 48 + V.HIGH[k]], `high ${k}`); }
});

both('presets, voice banks and rhythms are chosen by program change; the presets are in the ROM', (n, X, def) => {
  const b = boot(n), rom = readFileSync(ROMS[n]), whole = findPresets(rom); assert.ok(whole); assert.deepEqual([...whole], [...rom.subarray(X.presets, X.presets + 3200)]);
  assert.deepEqual(M.seq(100, (i) => V.voiceWord(whole.subarray(32 * i, 32 * i + 32))), PRESETS);
  const slots = def.objects[0].slots;
  for (const i of [0, 37, 99]) { send(b, def, [slots.recall('p', i, {})]); assert.equal(read(b, X.voice, 1)[0], i); }
  for (let i = 0; i < 5; i++) { send(b, def, [slots.recall('u', i, {})]); assert.equal(read(b, X.voice, 1)[0], 0xfa + i); }
  send(b, def, [[0xcf, 42]]); assert.equal(read(b, X.rhythm, 1)[0], 42);
});

both('the Custom Drummer plays the grid the editor made', (n, X, def) => {
  const add = (part, tick, sound, vel = 110) => ({ part, tick, note: 32 + sound, vel, gate: 3 });
  const g = { ...G.toGroove(M.initDrums()), length: 4 * 24, timeSig: [4, 4], events: [add('r', 0, 13), add('r', 48, 13), add('r', 27, 20, 60), ...[72, 76, 80, 84, 88, 92].map((t) => add('r', t, 31))] };
  for (const beats of [1, 2, 7]) { const d = G.fromGroove({ ...G.toGroove(M.initDrums()), length: beats * 24, events: [add('r', 0, 13)] }).bytes, b = boot(n); send(b, def, [M.message('drums', 0, d)]); assert.equal(M.beatsOf(mem(b, X, 'drums', 0)), beats); }
  const d = G.fromGroove(g).bytes; d.set([9, 6, 4, 2], M.LEVEL_AT);
  const b = boot(n); send(b, def, [M.message('drums', 0, d)]); b[X.drumPlay[0]](...X.drumPlay.slice(1)); b.out = []; b.midi(def.groove.transport.start()[0]);
  const hits = []; for (const end = b.cpu.cycles + 10e6; b.cpu.cycles < end; b.step()) if (b.cpu.pc === T.HIT && b.bank === 2) hits.push([b.out.filter((x) => x === 0xf8).length, b.zp[3] & 63, b.zp[5]]);
  const from = hits[0][0], loop = hits.filter(([t]) => t - from >= 96 && t - from < 192).map(([t, s, lv]) => `${t - from - 96}:${s}@${lv}`).sort();
  assert.deepEqual(loop, ['0:13@9', '48:13@9', '27:20@4', ...[72, 76, 80, 84, 88, 92].map((t) => `${t}:31@9`)].sort());
  send(b, def, [def.groove.transport.stop()[0]], 100); const calls = []; b.midi(def.groove.audition({}, 32 + 21, 100)[0]); for (const end = b.cpu.cycles + 1e5; b.cpu.cycles < end; b.step()) if (b.cpu.pc === T.HIT) calls.push(b.zp[3] & 63); assert.ok(calls.includes(21));
});

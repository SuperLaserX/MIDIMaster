// Moog Messenger 1.1.0 as a whole: its program from reset, with its own main loop, interrupts, EEPROM and DIN / USB MIDI
// (tools/moog/messenger/board.mjs), against the editor's messages, F0 to F7. Skipped without the firmware file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as F from '../js/devices/defs/moog-messenger-data.js';
import { def } from '../js/devices/defs/moog-messenger.js';

const TOOL = new URL('../tools/moog/messenger/board.mjs', import.meta.url), FILE = new URL('../re/other/pop/mess/FirmwareFile', import.meta.url);
const skip = [TOOL, FILE].every((u) => existsSync(fileURLToPath(u))) ? false : 'no firmware here';
const { Board } = skip ? {} : await import(TOOL.href), { RAM } = skip ? {} : await import(new URL('unit.mjs', TOOL).href);
const { M, presetParams: PP, settingParams: SP } = F, clone = (d) => Uint8Array.from(d);
const mixed = (n, params, init) => { const d = init(); for (const p of params) p.set(d, p.options ? p.options[(n * 7 + p.number * 3) % p.options.length][0] : p.min + ((p.number * 2741 + 99 * n) % (p.max - p.min + 1))); return F.closed(d); };
/** An amount as the unit keeps it: it reads 8191ths as 8192ths, rounded, so one in eight above 2048 comes back one step lower. */
const kept = (v) => { const a = Math.abs(v); return Math.sign(v) * (a > 4095 ? a - (a % 8 === 2) : a > 2047 ? a - (a % 4 === 1) : a); };
const keep1 = (p, d) => (p.kind === 'f' ? kept(p.get(d)) : p.get(d));
const differ = (a, b, tol = 0) => PP.filter((p) => Math.abs(keep1(p, a) - keep1(p, b)) > (p.kind === 'f' ? tol : 0)).map((p) => `${p.group} ${p.label}: ${p.get(a)} ${p.get(b)}`);
const S = (label) => SP.find((p) => p.label === label || p.key === label);
/** Settings that let everything through: volume of a preset used, program changes received. */
const open = () => { const g = F.initSettings(); S('b1').set(g, 1); S('b6').set(g, 1); return g; };
let ee = null; // the contents after the first start, for all tests
const start = (from = ee) => { const u = new Board(from); ee ??= u.ee.d.slice(); return u; };
const panel = (u, port = 1) => F.decodePreset(u.send(M.askPanel(), port));

test('Messenger, whole unit: first start, the panel comes back over USB and DIN, also at the speed of the line', { skip }, () => {
  const u = start(); u.send(M.settings(open())); assert.equal(def.describeIdentity(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 0)), 'Messenger, system 1.1.0');
  for (const [n, port, block] of [[1, 1, 2], [2, 0, 2], [3, 0, 1]]) { u.perBlock = block; const d = F.putName(mixed(n, PP, F.initPreset), `Test ${n}`); u.send(M.panel(d), port); const got = panel(u, port); assert.deepEqual(differ(d, got), []); assert.equal(F.presetName(got), `Test ${n}`); }
});

test('Messenger, whole unit: stores go into its memory, also after power off; program changes play them', { skip }, () => {
  let u = start(); u.send(M.settings(open())); const sets = new Map();
  for (const n of [0, 37, 127, 128, 255]) { const d = F.putName(mixed(n, PP, F.initPreset), `Slot ${n}`); sets.set(n, d); u.send(M.preset(n, d), n % 2); assert.deepEqual(differ(d, F.decodePreset(u.send(M.askPreset(n)))), []); }
  u = start(u.ee.d.slice()); // off and on
  assert.equal(S('b6').get(F.decodeSettings(u.send(M.askSettings()))), 1);
  for (const [n, d] of sets) assert.deepEqual(differ(d, F.decodePreset(u.send(M.askPreset(n), 0))), []);
  const { recall } = def.objects.find((o) => o.slots?.recall).slots;
  for (const n of [37, 255, 128, 0, 127]) for (const port of [0, 1]) {
    for (const m of recall(n >> 4, n & 15, {})) u.send(m, port); u.run(2e7); const got = panel(u); assert.equal(F.presetName(got), `Slot ${n}`); assert.deepEqual(differ(sets.get(n), got), []);
  }
});

for (const half of [0, 1]) test(`Messenger, whole unit: each single value of a preset lands and is answered over USB, part ${half + 1}`, { skip }, () => {
  const u = start(); u.send(M.settings(open())); const t = F.initPreset(), all = mixed(6, PP, F.initPreset), none = [], list = PP.filter((_, i) => i % 2 === half); for (const p of list) p.set(t, p.get(all)); F.closed(t);
  u.send(M.panel(F.initPreset())); // before it a factory preset is played
  for (const p of list) { const [keep, set] = M.set(p.number, p.raw(t)); u.send(keep, 1, 2e5); const one = F.oneOf(u.send(set, 1, 4e5)); if (one?.number !== p.number || one.value !== p.raw(t)) none.push(p.label); }
  assert.deepEqual(none, []); assert.deepEqual(differ(t, panel(u)), []);
  for (const m of M.set(PP[1].number, PP[1].raw(F.initPreset()) ^ 1)) assert.deepEqual(u.send(m, 0), []); // not over DIN
  assert.deepEqual(differ(t, panel(u)), []);
});

test('Messenger, whole unit: settings are taken and kept after power off', { skip }, () => {
  for (const n of [1, 4]) {
    let u = start(); const g = mixed(n, SP, F.initSettings); for (const k of ['MIDI in', 'MIDI out']) S(k).set(g, 3); // else it does not answer
    u.send(M.settings(g)); u = start(u.ee.d.slice()); const got = F.decodeSettings(u.send(M.askSettings())); for (const p of SP) assert.equal(p.get(got), keep1(p, g), p.label);
  }
});

test('Messenger, whole unit: with one channel only that channel is heard', { skip }, () => {
  const u = start(), g = open(); S('b0').set(g, 0); S('w3').set(g, 4); u.send(M.settings(g)); u.send(M.panel(F.initPreset())); const p = PP.find((x) => x.cc !== null && x.options), d = F.initPreset(), was = p.get(d); p.set(d, p.options.map(([v]) => v).find((v) => v !== was));
  for (const [ch, want] of [[0, was], [5, was], [4, p.get(d)]]) for (const port of [0, 1]) { for (const m of F.controlOf(p, d, ch)) u.send(m, port); assert.equal(p.get(panel(u)), want, `channel ${ch + 1}`); }
});

test('Messenger, whole unit: the controllers the editor sends reach the panel', { skip }, () => {
  for (const [n, port] of [[3, 0], [5, 1]]) {
    const u = start(); u.send(M.settings(open())); const t = mixed(n, PP, F.initPreset), list = PP.filter((p) => p.cc !== null);
    for (const p of list) for (const m of F.controlOf(p, t, 0)) u.send(m, port, 4e5);
    u.run(2e8); const has = (p) => { const i = Number(p.key.slice(1)); return p.kind === 'b' ? u.m[RAM.bools + i] : p.kind === 'w' ? u.m[RAM.words + i] : u.float(RAM.floats + 2 * i) * 8191; };
    assert.deepEqual(list.filter((p) => Math.abs(has(p) - p.get(t)) > (p.kind !== 'f' ? 0 : p.cc > 31 ? 64 : 1.6)).map((p) => `${p.label} ${p.get(t)} ${has(p)}`), []);
  }
});

test('Messenger, whole unit: whole messages with another head do nothing', { skip }, () => {
  const u = start(); u.send(M.settings(open())); const was = panel(u), mem = u.ee.writes, d = mixed(2, PP, F.initPreset), change = (m, at, v) => { const o = [...m]; o[at] = v; return o; };
  for (const port of [0, 1]) for (const [at, v] of [[1, 5], [2, 0x30], [2, 0x0c]]) for (const m of [M.panel(d), M.preset(3, d), M.settings(mixed(3, SP, F.initSettings)), M.askPanel(), M.askPreset(3), ...(at === 2 ? M.set(PP[1].number, 1) : [])]) assert.deepEqual(u.send(change(m, at, v), port), []);
  const bad = clone(M.panel(d)); bad[300] ^= 1; u.send([...bad]); assert.equal(u.ee.writes, mem); assert.deepEqual(differ(was, panel(u)), []);
});

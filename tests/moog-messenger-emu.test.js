// Moog Messenger 1.1.0: the messages of the editor in the unit's own functions (its parser, store, sender and controller
// handlers, one by one in an interpreter: tools/moog/messenger/unit.mjs). Skipped without the firmware file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as F from '../js/devices/defs/moog-messenger-data.js';
import { def } from '../js/devices/defs/moog-messenger.js';

const TOOL = new URL('../tools/moog/messenger/unit.mjs', import.meta.url), FILE = new URL('../re/other/pop/mess/FirmwareFile', import.meta.url);
const skip = [TOOL, FILE].every((u) => existsSync(fileURLToPath(u))) ? false : 'no firmware here';
const { messenger, RAM } = skip ? {} : await import(TOOL.href);
const { M } = F, wrote = (u) => u.done.filter((x) => x[0] === 'write').length, panel = (u) => F.decodePreset(u.send(M.askPanel()));
const mixed = (n, params, init) => { const d = init(); for (const p of params) p.set(d, p.options ? p.options[(n * 7 + p.number * 3) % p.options.length][0] : p.min + ((p.number * 2741 + 99 * n) % (p.max - p.min + 1))); return F.closed(d); };
/** An amount as the unit keeps it: it reads 8191ths as 8192ths, rounded, so one in eight above 2048 comes back one step lower. */
const kept = (v) => { const a = Math.abs(v); return Math.sign(v) * (a > 4095 ? a - (a % 8 === 2) : a > 2047 ? a - (a % 4 === 1) : a); };
const keep1 = (p, d) => (p.kind === 'f' ? kept(p.get(d)) : p.get(d));
/** The settings that differ. */
const differ = (a, b, tol = 0) => F.presetParams.filter((p) => Math.abs(keep1(p, a) - keep1(p, b)) > (p.kind === 'f' ? tol : 0)).map((p) => `${p.group} ${p.label}: ${p.get(a)} ${p.get(b)}`);
const parts = (u) => [u.ram(RAM.bools, 0x55), u.ram(RAM.words, 0x1c), u.ram(RAM.floats, 0x56), u.ram(RAM.qBools, 0x180), u.ram(RAM.qWords, 0xf4), u.ram(RAM.qFloats, 0xa6), u.ram(RAM.sBools, 0xf + 0xe + 4)];

test('Messenger program: its own start is our Init, a preset for the panel comes back, also over DIN', { skip }, () => {
  const u = messenger(); u.send(M.settings(F.initSettings())); assert.deepEqual(differ(panel(u), F.initPreset()).filter((x) => !/Movement/.test(x)), []); // steps with no movement recorded: the target is None either way
  // with "Use the volume of the preset" off a loaded preset keeps the volume of the unit
  const g = F.initSettings(), vol = F.presetParams.find((p) => p.label === 'Volume'); u.send(M.panel(mixed(1, F.presetParams, F.initPreset))); assert.equal(vol.get(panel(u)), vol.get(F.initPreset()));
  F.settingParams.find((p) => p.key === 'b1').set(g, 1); u.send(M.settings(g));
  for (const port of [0, 1]) for (const n of [1, 2, 3]) { const d = F.putName(mixed(n + port, F.presetParams, F.initPreset), `Test ${n}`); u.send(M.panel(d), port); assert.equal(wrote(u), 0); const got = F.decodePreset(u.send(M.askPanel(), port)); assert.deepEqual(differ(d, got), []); assert.equal(F.presetName(got), `Test ${n}`); }
});

test('Messenger program: a store writes one place and the request reads it back', { skip }, () => {
  const u = messenger(); { const g = F.initSettings(); F.settingParams.find((p) => p.key === 'b1').set(g, 1); u.send(M.settings(g)); }
  let before = panel(u);
  for (const n of [0, 37, 255]) {
    const d = F.putName(mixed(n, F.presetParams, F.initPreset), `Slot ${n}`), old = u.flash.size; u.send(M.preset(n, d), n % 2); assert.equal(wrote(u), 2); assert.equal(u.flash.size, old + 2);
    const raw = u.send(M.askPreset(n)); assert.ok(def.fullDump[n].accept(raw)); assert.deepEqual(differ(d, F.decodePreset(raw), 0), []); assert.equal(def.libraryItems([raw])[0].name, `Slot ${n}`);
    // what a file holds goes back to the same place
    u.send(def.libraryItems([raw])[0].msgs[0]); assert.deepEqual(differ(d, F.decodePreset(u.send(M.askPreset(n)))), []);
    if (!n) assert.deepEqual(differ(d, panel(u)), []); else assert.deepEqual(differ(panel(u), before), []); // the place in use (1.1) is played at once
    if (!n) { u.send(M.panel(before)); before = panel(u); }
  }
});

test('Messenger program: each single value lands and is answered, over USB only', { skip }, () => {
  const u = messenger(), t = mixed(6, F.presetParams, F.initPreset), none = [];
  for (const p of F.presetParams) { const [keep, set] = M.set(p.number, p.raw(t)); u.send(keep); const one = F.oneOf(u.send(set)); if (one?.number !== p.number || one.value !== p.raw(t)) none.push(p.label); }
  assert.deepEqual(none, []); assert.deepEqual(differ(t, panel(u)), []);
  const was = parts(u), p = F.presetParams[1]; for (const m of M.set(p.number, 77)) u.send(m, 0); assert.deepEqual(parts(u), was);
});

test('Messenger program: the settings are taken, stored and read back', { skip }, () => {
  const u = messenger();
  for (const n of [1, 4]) { const g = mixed(n, F.settingParams, F.initSettings); for (const k of ['MIDI in', 'MIDI out']) F.settingParams.find((p) => p.label === k).set(g, 3); // else it does not answer
    u.send(M.settings(g)); assert.equal(wrote(u), 1); const got = F.decodeSettings(u.send(M.askSettings())); for (const p of F.settingParams) assert.equal(p.get(got), keep1(p, g), p.label); }
  const [a, b] = [F.settingParams.find((p) => p.label === 'Note priority'), F.initSettings()]; a.set(b, 2); const [keep, set] = M.set(a.number, a.raw(b)); u.send(keep); u.send(set); assert.equal(u.c.m[RAM.sWords + 4], 2);
});

test('Messenger program: its controllers do what the editor sends', { skip }, () => {
  for (const n of [3, 5, 8]) {
    const u = messenger(), t = mixed(n, F.presetParams, F.initPreset), list = F.presetParams.filter((p) => p.cc !== null);
    for (const p of list) for (const m of F.controlOf(p, t, 0)) assert.ok(u.control(m[1], m[2]), p.label);
    const has = (p) => { const i = Number(p.key.slice(1)); return p.kind === 'b' ? u.c.m[RAM.bools + i] : p.kind === 'w' ? u.c.m[RAM.words + i] : u.float(RAM.floats + 2 * i) * 8191; };
    assert.deepEqual(list.filter((p) => Math.abs(has(p) - p.get(t)) > (p.kind !== 'f' ? 0 : p.cc > 31 ? 64 : 1.6)).map((p) => `${p.label} ${p.get(t)} ${has(p)}`), []);
  }
});

test('Messenger program: messages with another head are ignored, unchanged and whole', { skip }, () => {
  const u = messenger(), d = mixed(2, F.presetParams, F.initPreset), change = (m, at, v) => { const o = [...m]; o[at] = v; return o; };
  const was = parts(u), flash = u.flash.size;
  for (const [at, v] of [[1, 5], [2, 0x30], [2, 0x0c]]) for (const m of [M.panel(d), M.preset(3, d), M.settings(mixed(3, F.settingParams, F.initSettings)), M.askPanel(), M.askPreset(3)]) { assert.deepEqual(u.send(change(m, at, v)), []); assert.deepEqual(parts(u), was); assert.equal(u.flash.size, flash); }
  for (const at of [14, 15]) assert.deepEqual(u.send(change(M.askPanel(), at, 1)), []);
  const bad = M.panel(d); bad[300] ^= 1; u.send(bad); assert.deepEqual(parts(u), was); assert.throws(() => F.decodePreset(bad), /damaged/);
  assert.equal(def.describeIdentity(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), 'Messenger, system 1.1.0');
});

test('Messenger program: presets of the older systems 3 to 6 are read as the unit reads them', { skip }, () => {
  const OLD = { 3: [81, 22, 41, 320, 243, 81], 4: [83, 23, 41, 384, 243, 83], 5: [83, 24, 42, 384, 243, 83], 6: [84, 24, 42, 384, 244, 83] };
  for (const [v, [b, w, f, qb, qw, qf]] of Object.entries(OLD)) {
    const words = [], part = (bools, bytes, amounts, spare) => {
      for (let i = 0; i < Math.ceil(bools / 16); i++) words.push((i * 4099 + 21 * v) & 0xffff & (16 * i + 16 > bools ? (1 << (bools % 16)) - 1 : 0xffff));
      for (let i = 0; i < Math.ceil(bytes / 2); i++) words.push(spare(2 * i) << 8 | (2 * i + 1 < bytes ? spare(2 * i + 1) : 0)); for (let i = 0; i < amounts; i++) words.push((i * 1777 + 5) % 8000);
    };
    for (const c of 'Old sound   ') words.push(c.charCodeAt(0)); part(b, w, f, (i) => (i === 20 ? 5 : i % 2)); part(qb, qw, qf, (i) => (i < 3 ? 16 : i < 131 ? 40 + (i % 50) : 1));
    const m = [0xf0, 4, 0x31, 4, Number(v), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1, ...words.flatMap((x) => [0x40 | (x >> 12), (x >> 6) & 63, x & 63]), 0xf7];
    const u = messenger(), g = F.initSettings(); F.settingParams.find((p) => p.key === 'b1').set(g, 1); u.send(M.settings(g)); u.send(m);
    const got = panel(u); assert.equal(F.presetName(got), 'Old sound', `version ${v}`); assert.deepEqual(differ(F.decodePreset(m), got, 2), [], `version ${v}`);
  }
});

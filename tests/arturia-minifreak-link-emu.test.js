// Arturia MiniFreak: the editor's USB link against the unit's own OS 5.0.1 in an emulator (tools/arturia/mnf_link_emu.py), the
// USB device a pretend one that hands each packet to the unit's own handler. Needs z:/firmwares and Python with Unicorn.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Emitter } from '../js/core/emitter.js';
import * as X from '../js/devices/defs/arturia-minifreak-protocol.js';
import * as P from '../js/devices/defs/arturia-minifreak-preset.js';
import { MiniFreakLink } from '../js/devices/defs/arturia-minifreak-link.js';
import { fakeUsb, FakeMiniFreak } from '../js/devices/defs/arturia-minifreak-usb-sim.js';

const TOOL = fileURLToPath(new URL('../tools/arturia/mnf_link_emu.py', import.meta.url));
const FW = 'z:/firmwares/Arturia/MiniFreak/minifreak__5_0_1.mnf';
const able = existsSync(TOOL) && existsSync(FW) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: able ? false : 'needs the firmware and Unicorn', timeout: 120000 };
const hex = (b) => Buffer.from(b).toString('hex'); const un = (h) => Uint8Array.from(Buffer.from(h, 'hex')); const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

let child, lines, line = Promise.resolve();
if (able) { child = spawn('python', ['-I', TOOL, FW], { stdio: ['pipe', 'pipe', 'inherit'] }); lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator](); line = lines.next(); }
after(() => child?.stdin.end());
const ask = (q) => { const r = line.then(async () => { child.stdin.write(`${JSON.stringify(q)}\n`); const x = JSON.parse((await lines.next()).value); if (x.error) throw new Error(x.error); return x; }); line = r.catch(() => {}); return r; };
class Unit extends FakeMiniFreak {
  async transferOut(_n, data) { this.gone(); this.log.push(data); const packets = []; for (let i = 0; i < data.length; i += 64) packets.push(hex(data.subarray(i, i + 64))); this.took((await ask({ op: 'out', packets, loops: 1 })).in); return { status: 'ok' }; }
  took(list) { for (const x of list) this.out.push(un(x)); this.flush(); }
  async does(q) { const r = await ask(q); this.took(r.in); await wait(20); }
}
class Editor extends Emitter { objectData = {}; loadedKeys = new Set(); setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); } }
const g = new Editor(); const unit = new Unit(); const L = new MiniFreakLink(g, { usb: fakeUsb({ allowed: true, unit }), timeout: 20000 });
after(() => L.dispose());

test('connects; the unit says its version; its starting preset is ours', opt, async () => {
  await L.connect(); assert.ok(L.unit.includes('app: 5.0.1.2787'));
  await L.play(P.sealed(new Uint8Array(X.PRESET_BYTES))); await ask({ op: 'control' });
  for (let k = 0; k < 40; k++) await unit.does({ op: 'midi', data: '0ef00040', loops: 60 }); // its start: it loads the preset last used
  await wait(400);
  const d = await L.preset(X.PLAYING); assert.ok(P.checkOk(d)); assert.deepEqual(P.differences(P.initPreset(), d), []); assert.ok(L.follows && P.sameSound(g.objectData.preset, d));
});

test('every value of a preset, changed live, is in the sound playing', opt, async () => {
  await L.play(P.initPreset()); g.setObjectData('preset', P.initPreset()); assert.ok(L.follows);
  const d = g.objectData.preset; let n = 0;
  for (const p of P.PRESET) { if (p.id === undefined || p.hidden) continue; if (p.id >> 12 === 6) d[P.placeOf(p.id)] = (n * 7 + 1) & 255; else P.putValue(d, p.id, (n * 137) % 30000 - 3000); n++; }
  for (let s = 0; s < 64; s++) P.putValue(d, 0x8004 + 6 * s, s & 15);
  const want = Uint8Array.from(d); const list = P.differences(L.seen, want); assert.ok(list.length > 1850, `${list.length}`);
  L.edit({}); await wait(5); await L.pumping;
  // a new oscillator or effect type brings its own starting values, and the unit tells them: the page has them too
  await wait(900); const now = await L.preset(X.PLAYING); const seen = new Set(P.PRESET.filter((p) => !p.hidden).map((p) => p.id));
  assert.deepEqual(P.differences(want, now).filter(([id]) => seen.has(id)), []); assert.deepEqual(P.differences(g.objectData.preset, now), []);
});

test('a type changed alone: the unit brings that type\'s own values and the page follows', opt, async () => {
  for (const [id, v] of [[0x2001, 13107], [0x1003, 20000], [0x100d, 9000]]) {
    P.putValue(g.objectData.preset, id, v); L.edit({ id }); await wait(5); await L.pumping; await L.ask((x) => X.M.versions(x), 'versions'); await wait(900);
    assert.deepEqual(P.differences(g.objectData.preset, await L.preset(X.PLAYING)), [], id.toString(16));
  }
});

test('stores: read back, kept with name and number; an abandoned one changes nothing', opt, async () => {
  const d = Uint8Array.from(g.objectData.preset); d.set([...'Test 5'].map((c) => c.charCodeAt(0)).concat(0), P.AT.name);
  for (const n of [5, 511]) assert.equal(await L.store(n, d), true);
  assert.deepEqual(await L.preset(5), P.sealed(d, 5)); assert.ok(!P.isEmpty(await L.name(5))); assert.ok(P.isEmpty(await L.name(6)));
  const other = P.sealed(P.initPreset(), 5);
  for (let at = 0; at < 8 * X.CHUNK; at += X.CHUNK) await L.ask((id) => X.M.write(id, 5, at === 0, other.subarray(at, at + X.CHUNK)), 'done');
  assert.deepEqual(await L.preset(5), P.sealed(d, 5)); assert.equal(await L.store(7, other), true); assert.deepEqual(await L.preset(5), P.sealed(d, 5));
});

test('knobs, settings and a preset chosen on the unit show here', opt, async () => {
  await unit.does({ op: 'turn', list: [[0x1019, 1234], [0x9012, 32767], [0x4004, 99]] }); await wait(120);
  assert.equal(P.valueOf(g.objectData.preset, 0x1019), 1234); assert.equal(P.valueOf(g.objectData.preset, 0x4004), 99);
  const s = await L.settings(); for (const n of X.SETTING_IDS) { P.putSetting(s, n, n & 1 ? 0 : 32767); }
  const was = await L.settings(); await L.set([[0x9000, 0], [0x9002, 32767], [0x9024, 32767], [0x9012, 1000]]);
  const now = await L.settings(); assert.equal(P.settingValue(now, 0x24), 32767); assert.equal(P.settingValue(now, 0x12), 1000);
  await unit.does({ op: 'midi', data: '0bb000000cc00500', loops: 30 }); await wait(500);
  assert.deepEqual(P.differences(g.objectData.preset, await L.preset(5)), []); assert.equal(g.objectData.preset[P.AT.name], 'T'.charCodeAt(0));
  assert.equal(was.length, s.length); assert.ok(unit.log.every((b) => !X.refused(b)));
});

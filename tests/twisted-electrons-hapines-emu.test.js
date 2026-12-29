// hapiNES L: the editor's USB link against the unit's own firmware R10 in an emulator (tools/twisted/hapines.py): the serial port is a
// pretend one that hands every byte to the unit's own receive buffer. Skipped without the firmware or Unicorn.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/twisted-electrons-hapines.js';
import * as H from '../js/devices/defs/twisted-electrons-hapines-data.js';
import { linkOf } from '../js/devices/defs/twisted-electrons-hapines-link.js';
import { FakeHapines, demoMemory } from '../js/devices/defs/twisted-electrons-hapines-sim.js';
import { FakePort, fakeSerial } from '../js/core/link/fake-serial.js';
import { Emitter } from '../js/core/emitter.js';
import { writeParam } from '../js/core/model/memmap.js';

const path = (x) => fileURLToPath(new URL(x, import.meta.url)), TOOL = path('../tools/twisted/hapines.py'), FW = path('../re/other/te-small/hapiNES_L_R10.bin');
const able = existsSync(TOOL) && existsSync(FW) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = { skip: able ? false : 'needs the firmware and Unicorn', timeout: 60000 };
const hex = (b) => Buffer.from(b).toString('hex'), un = (h) => Uint8Array.from(Buffer.from(h, 'hex')), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
let child, lines, line = Promise.resolve();
if (able) { child = spawn('python', ['-I', TOOL, FW], { stdio: ['pipe', 'pipe', 'inherit'] }); lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator](); line = lines.next(); }
after(() => child?.stdin.end());
const unit = (q) => { const r = line.then(async () => { child.stdin.write(`${JSON.stringify(q)}\n`); return JSON.parse((await lines.next()).value); }); line = r.catch(() => {}); return r; };
const port = new FakePort({ vendorId: H.VENDOR, productId: H.PRODUCT, hear: (b) => { unit({ serial: [hex(b)] }).then(([a]) => { if (a) port.say(un(a)); }); return []; } });
class Editor extends Emitter { objectData = { pattern: H.initPattern(), settings: H.initSettings() }; loadedKeys = new Set(); kept = []; entry = { id: 'twisted-electrons-hapines' }; ctx = { channel: 0, data: this.objectData }; host = { library: { put: async (e) => { this.kept.push(e); } } }; serialForTest = { serial: fakeSerial({ ports: [port], allowed: true }), clicked: () => true, timeout: 20000, poll: 0 }; setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); } }
const g = new Editor(), L = able ? linkOf(g) : null; T.follow(g); after(() => L?.dispose());
const settle = async () => { do { await wait(1); await L.pumping; } while (L.pumping); }, RAM = 0x200016c7, same = (a, b, m) => assert.deepEqual([...a], [...b], m);

test('connects; a whole memory goes in, is read back, and is there after switching off and on', opt, async () => {
  await L.connect(); assert.equal(L.unit.firmware, 10); const x = H.ofMemory(demoMemory());
  for (const d of x.patterns) assert.equal(await L.pattern(d), true); assert.equal(await L.settings(x.settings), true); assert.equal(g.kept.length, 1); await L.save(); assert.equal(H.readNow(await L.ask(8)).unsaved, false);
  await unit({ off: true }); const y = H.ofMemory(await L.dump());
  for (const k of [0, 1, 2, 3]) for (const i of [14, 15]) { const a = H.readStep(y.patterns[15], k, i); assert.deepEqual([a.octave, a.repeat], [2, 0]); H.writeStep(y.patterns[15], k, i, { ...a, octave: H.readStep(x.patterns[15], k, i).octave, repeat: H.readStep(x.patterns[15], k, i).repeat }); } // the fault of the firmware that the page names
  assert.deepEqual(y.patterns, x.patterns); for (const i of H.USED) assert.equal(H.setting(y.settings, i), H.setting(x.settings, i), `${i}`);
});
test('every control of the pattern page, one by one, is in the memory of the unit', opt, async () => {
  g.setObjectData('pattern', L.patternAt(9)); const d = g.objectData.pattern;
  for (const [k, p] of T.pattern.params.entries()) { const v = p.options ? p.options[(k * 7 + 1) % p.options.length][0] : 11; writeParam(d, p, v); T.pattern.sendParam(p, v, d, g.ctx); } await settle(); same(H.patternOf(await L.dump(), 9), d); assert.equal(H.lengthOf(d), 11);
});
test('every control of the settings page: stored, and its control change does what the page says', opt, async () => {
  const d = g.objectData.settings, before = T.settings.params.filter((p) => p.cc); assert.equal(before.length, 16);
  for (const [k, p] of T.settings.params.entries()) { const list = p.options ? p.options.map((o) => o[0]) : H.upTo(p.max - p.min + 1).map((i) => p.min + i), v = list[(k * 5 + 3) % list.length]; writeParam(d, p, v); T.settings.sendParam(p, v, d, g.ctx); } await settle(); const s = H.settingsOf(await L.dump()); for (const i of H.USED) assert.equal(H.setting(s, i), H.setting(d, i), `${i}`);
  // what the unit loads from its settings when it starts, and what the control changes put there: the same values in its working memory
  const AT = { width1: [0x20003084, 1], width2: [0x20003085, 1], decayTriangle: [0x20001658, 4], decay1: [0x2000165c, 4], decay2: [0x20001660, 4], decayDrums: [0x20000648, 4], arp1: [0x2000158c, 1], arp2: [0x2000158d, 1], arpType1: [0x200015a0, 1], arpType2: [0x200015a1, 1], arpSpeed1: [0x200015a4, 1], arpSpeed2: [0x200015a5, 1], vibrato1: [0x200031e9, 1], vibrato2: [0x200031ea, 1], depth1: [0x200031f8, 4], depth2: [0x200031fc, 4] };
  const see = async () => Object.fromEntries(await Promise.all(Object.entries(AT).map(async ([k, a]) => [k, await unit({ mem: a })])));
  await L.save(); await unit({ off: true }); const start = await see(); const say = []; for (const p of before) say.push(hex(T.settings.sendParam(p, p.get(d), d, { channel: 4 }))); await unit({ midi: say }); const now = await see(); const f = (h) => Buffer.from(h, 'hex').readFloatLE(0);
  for (const k of Object.keys(AT)) { const a = start[k], b = now[k]; if (AT[k][1] === 1) assert.equal(b, a, k); else assert.ok(Math.abs(f(a) - f(b)) <= Math.max(0.02, Math.abs(f(a)) * 0.05), `${k}: ${f(a)} ${f(b)}`); }
});
test('the unit plays the chain and the transpositions of the page, at the tempo of the page', opt, async () => {
  for (const n of [0, 1]) { const p = H.initPattern(n); H.setLength(p, 4); await L.pattern(p); }
  const d = H.initSettings(), set = (k, v) => writeParam(d, T.settings.params.find((p) => p.key === k), v); set('chainLength', 2); set('chain2', 1); set('transposeLength', 3); set('transpose1', 1); set('transpose2', 5); set('transpose3', 7); set('stepTime', 100);
  await L.settings(d); await L.save(); await unit({ off: true }); await unit({ button: 0x12 }); const seen = [];
  for (let k = 0; k < 60; k++) { await unit({ tick: 50 }); const now = H.readNow(await L.ask(8)); assert.ok(now.playing); const c = `${now.pattern}/${await unit({ mem: [0x200031a4, 1] })}`; if (seen.at(-1) !== c) seen.push(c); }
  assert.deepEqual(seen.slice(0, 4), ['0/01', '1/05', '0/07', '1/01']); assert.ok(Math.abs(3000 / 800 - seen.length) < 1.5); await unit({ button: 0x12 });
});
test('Play selects a pattern and makes it the chain; MIDI Start and Stop; a panel button reaches the page', opt, async () => {
  await L.select(6); await unit({ tick: 40 }); assert.equal(H.readStatus(await L.ask(1)).pattern, 6); assert.equal(L.chained, false); assert.equal(H.setting(H.settingsOf(L.memory), H.SET.chain), 6);
  await unit({ din: 'b02100' }); const clocks = async (n) => { const at = new Set(); for (let k = 0; k < n; k++) { await unit({ din: 'f8' }); await unit({ tick: 4 }); at.add(H.readNow(await L.ask(8)).position); } return at.size; }; // (division 0: a step each 24 clocks, 12 with this unit's double speed)
  await unit({ din: 'fa' }); assert.ok(await clocks(100) > 3); await unit({ din: 'fc' }); assert.equal(await clocks(60), 1);
  await L.dump(); g.setObjectData('pattern', L.patternAt(6)); const was = Uint8Array.from(g.objectData.pattern); await unit({ button: 13 }); await unit({ button: 0 }); await L.look(); assert.notDeepEqual(g.objectData.pattern, was);
});
test('the pretend unit answers as the real program does', opt, async () => {
  const sim = new FakeHapines({ memory: L.memory }), ask = async (m) => (await unit({ serial: [hex(m)] }))[0]; const list = [H.frame(3, 1, [2, 1, 3, 14, 6, 1, 1, 9, 1]), H.frame(3, 2, [2, 0, 3, 4, 2, 0, 0, 1, 1]), H.frame(3, 3, [16, 0, 0, 0, 0, 0, 0, 0, 0]), H.frame(5, 4, [5, 14]), H.frame(5, 5, [5, 3]), H.frame(5, 6, [0x3d, 7]), H.frame(5, 7, [0x3f, 6]), H.frame(5, 8, [8, 40]), H.frame(7, 9, [16]), H.frame(9, 10), H.frame(4, 11, [1, 2]), H.frame(6, 12), H.frame(4, 13, [15, 3, ...H.upTo(32).map((i) => i * 8)])];
  const broken = Uint8Array.from(H.frame(1, 14)); broken[7] ^= 1; for (const m of [...list, broken, H.frame(2, 15)]) assert.equal(await ask(m), sim.hear(m).map(hex).join(''), hex(m).slice(0, 24)); assert.ok(def.noSysex);
  assert.equal((await unit({ mem: [RAM, 16] })).length, 32);
});

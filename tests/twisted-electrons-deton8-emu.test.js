// Deton8: the editor against the unit's own firmware R11 in an emulator (tools/twisted/deton8.py): the serial port is a pretend one
// that hands every byte to the unit's own receive buffer. Skipped without the firmware or Unicorn.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { _test as T } from '../js/devices/defs/twisted-electrons-deton8.js';
import * as D from '../js/devices/defs/twisted-electrons-deton8-data.js';
import * as H from '../js/devices/defs/twisted-electrons-hapines-data.js';
import { linkOf } from '../js/devices/defs/twisted-electrons-deton8-link.js';
import { FakeDeton8, demoPatterns } from '../js/devices/defs/twisted-electrons-deton8-sim.js';
import { FakePort, fakeSerial } from '../js/core/link/fake-serial.js';
import { Emitter } from '../js/core/emitter.js';
import { writeParam } from '../js/core/model/memmap.js';

const path = (x) => fileURLToPath(new URL(x, import.meta.url)), TOOL = path('../tools/twisted/deton8.py'), FW = path('../re/other/te-small/deton8R11.bin'), TOOL2 = path('../tools/twisted/hapines.py'), FW2 = path('../re/other/te-small/hapiNES_L_R10.bin');
const able = existsSync(TOOL) && existsSync(FW) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0, opt = { skip: able ? false : 'needs the firmware and Unicorn', timeout: 60000 };
const hex = (b) => Buffer.from(b).toString('hex'), un = (h) => Uint8Array.from(Buffer.from(h, 'hex')), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), same = (a, b, m) => assert.deepEqual([...a], [...b], m);
function start(tool, fw) { const child = spawn('python', ['-I', tool, fw], { stdio: ['pipe', 'pipe', 'inherit'] }), lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator](); let line = lines.next(); after(() => child.stdin.end()); return (q) => { const r = line.then(async () => { child.stdin.write(`${JSON.stringify(q)}\n`); return JSON.parse((await lines.next()).value); }); line = r.catch(() => {}); return r; }; }
const unit = able ? start(TOOL, FW) : null, tell = async (m) => (await unit({ serial: [hex(m)] }))[0];
const port = new FakePort({ vendorId: D.VENDOR, productId: D.PRODUCT, hear: (b) => { tell(b).then((a) => { if (a) port.say(un(a)); }); return []; } });
class Editor extends Emitter { objectData = { pattern: D.initPattern(), setup: D.initSetup() }; loadedKeys = new Set(); kept = []; entry = { id: 'twisted-electrons-deton8' }; ctx = { channel: 9, data: this.objectData }; host = { library: { put: async (e) => { this.kept.push(e); } } }; serialForTest = { serial: fakeSerial({ ports: [port], allowed: true }), clicked: () => true, timeout: 20000, poll: 0 }; setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); } }
const g = new Editor(), L = able ? linkOf(g) : null; T.follow(g); after(() => L?.dispose());
const settle = async () => { do { await wait(1); await L.pumping; } while (L.pumping); }, off = () => unit({ off: true }), mem = async (a, n) => un(await unit({ mem: [a, n] })), word = async (a) => new DataView((await mem(a, 4)).buffer).getInt32(0, true);
const DEMO = Uint8Array.from([16, ...D.upTo(16).map((i) => 15 - i), 7, 1, 1]), STEP = 0x2000354c, PLACES = [0x20003258, 0x20003438], KIT = 0x08011800;

test('the USB ids of both units are the ones their programs report', opt, async () => {
  const ids = (b) => { same(b.subarray(0, 2), [18, 1]); return [b[8] | b[9] << 8, b[10] | b[11] << 8]; }; same(ids(await mem(0x200005f5, 18)), [D.VENDOR, D.PRODUCT]);
  if (!existsSync(FW2)) return; const other = start(TOOL2, FW2); same(ids(un(await other({ mem: [0x200006db, 18] }))), [H.VENDOR, H.PRODUCT]);
  // the first question of each editor means nothing to the other unit
  const before = await other({ mem: [0x200016c7, 0xa80] }); same(await other({ serial: ['72', '72'.repeat(26)] }), ['', '']); assert.equal(await other({ mem: [0x200016c7, 0xa80] }), before); assert.ok((await other({ serial: [hex(H.frame(1, 9))] }))[0]);
  await tell([]); await unit({ tick: 400 }); await tell([]); const all = async () => hex(await mem(0x20002a43, 0x130)), was = await all(); assert.equal(await tell(H.frame(1, 1)), ''); assert.equal(await all(), was);
});
test('connects; everything goes in, is read back, and is there after switching off and on', opt, async () => {
  await L.connect(); for (const d of demoPatterns()) await L.pattern(d); await L.setup(DEMO); assert.equal(g.kept.length, 1); await L.store(); await off(); await L.readAll(); assert.deepEqual(L.patterns, demoPatterns()); same(L.setupNow, DEMO); assert.equal((await unit({ flash: true })).length, 0);
});
test('every step of the page and every setting, one by one', opt, async () => {
  g.setObjectData('pattern', L.patterns[9]); g.setObjectData('setup', L.setupNow); const d = g.objectData.pattern, s = g.objectData.setup;
  for (const [k, p] of T.pattern.params.entries()) { const v = k % 3 ? 1 : 0; writeParam(d, p, v); T.pattern.sendParam(p, v, d, g.ctx); if (k % 40 === 39) await settle(); } await settle();
  for (const [k, p] of T.setup.params.entries()) { const v = p.options ? p.options[(k * 5 + 2) % p.options.length][0] : 13; writeParam(s, p, v); T.setup.sendParam(p, v, s, g.ctx); await settle(); } const want = [Uint8Array.from(d), Uint8Array.from(s)]; await L.readAll(); same(L.patterns[9], want[0]); same(L.setupNow, want[1]);
});
test('a panel edit comes by itself; the unit stores four seconds later; Play makes the song this pattern', opt, async () => {
  await L.setup(DEMO); await L.select(6); same(L.setupNow.subarray(0, 2), [1, 6]); assert.equal(L.chained, false); await unit({ tick: 6000 }); await off(); await L.readAll(); same(L.setupNow.subarray(0, 2), [1, 6]); assert.equal(L.now.pattern, 6);
  g.setObjectData('pattern', L.patterns[6]); const was = Uint8Array.from(g.objectData.pattern); await unit({ button: 5 }); await unit({ tick: 100 }); port.say(un((await unit({ said: 1 })))); await wait(5); assert.notDeepEqual(g.objectData.pattern, was); const page = Uint8Array.from(g.objectData.pattern); await L.readAll(); same(L.patterns[6], page);
});
test('MIDI: notes play the voices on the channel of the page only; the two clock settings; it tells each step', opt, async () => {
  const d = Uint8Array.from(L.setupNow), VO = 0x200035b8, hits = async (m) => { await unit({ poke: [VO, '00'.repeat(8)] }); await unit({ midi: [hex(m)] }); return hex(await mem(VO, 8)); }; d[D.SONG] = 5; d[D.SONG + 2] = 0; await L.setup(d);
  const seen = new Set(); for (const v of D.upTo(8)) { const a = await hits([0x94, 24 + v, 100]); assert.notEqual(a, '00'.repeat(8)); assert.equal(await hits([0x94, 36 + 4 + v, 100]), a); seen.add(a); } assert.equal(seen.size, 8); assert.equal(await hits([0x95, 24, 100]), '00'.repeat(8));
  assert.equal(await unit({ mem: [0x20002b43, 8] }), 'f'.repeat(16)); await unit({ poke: [0x20002b43, '00'.repeat(8)] }); // the lengths (4 bits each, 0 is 16): an empty memory has 15 steps; the editor never moved them
  for (const clock of [0, 1]) { d[D.SONG + 2] = clock; await L.setup(d); await unit({ said: 1 }); await unit({ din: 'fa' }); const at = [], told = []; for (const _ of D.upTo(24)) { await unit({ din: 'f8' }); await unit({ tick: 4 }); at.push(await word(STEP)); } await unit({ din: 'fc' }); new D.Frames((m) => { if (m.tag === 'ST') told.push(m.data[1]); }).feed(un(await unit({ said: 1 }))); assert.ok(told.length >= (clock ? 16 : 4) && told.every((v, i) => !i || v === (told[i - 1] + 1) % 16), `${told}`); assert.equal(at.filter((v, i) => i && v !== at[i - 1]).length, clock ? 23 : 4, `${at}`); }
});
test('every control of the Sounds page reaches its value', opt, async () => {
  const d = T.sounds.init(), say = async (key, v) => { const p = T.sounds.params.find((x) => x.key === key); writeParam(d, p, v); let m = T.sounds.sendParam(p, v, d, g.ctx); if (!Array.isArray(m[0])) m = [m]; await unit({ midi: m.map(hex) }); }, ram = () => mem(0x20000000, 0x4400);
  for (const p of T.sounds.params) { const v = p.options ? p.options.at(-1)[0] : p.key === 'resonance' ? 0 : p.max === 127 ? 20 : p.min + 2; await say(p.key, v ? 0 + v : 0); const a = await ram(); const w = p.options ? 0 : v + (p.max > 100 ? 40 : 3); await say(p.key, w); const b = await ram(); let moved = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) moved++; assert.ok(moved > 0, `${p.key} moves nothing`); }
});
test('a kit over the USB link and as MIDI messages: the same bytes in the unit, also after a restart', { ...opt, timeout: 110000 }, async () => {
  const sounds = D.upTo(7).map((i) => (i === 3 ? null : { data: Uint8Array.from({ length: 900 + i * 500 }, (_, k) => 128 + Math.round((40 + i * 10) * Math.sin(k / (3 + i)))) })), kit = D.kitImage(sounds);
  const check = async (t) => { const now = await mem(KIT, D.KIT_BYTES); same(now.map((_, i) => now[i ^ 1]), kit.image, t); for (const [k, a] of PLACES.entries()) for (const i of D.upTo(7)) assert.equal(await word(a + 4 * i), (kit.info[(i + k * 7) * 2] << 8 | kit.info[(i + k * 7) * 2 + 1]) / 2, `${t} ${i}`); };
  await L.sendKit(kit); await off(); await check('link'); await L.readAll(); same(L.setupNow.subarray(0, 2), [1, 6]); // (the patterns and the song are not touched)
  await L.sendKit(D.kitImage([])); for (const m of D.kitMessages(kit)) await unit({ sysex: hex(m.bytes) }); await off(); await check('midi');
  // each voice plays its own sound, 17/16 of a byte each turn: the pitch it was recorded at, at the rate of the page
  await unit({ tick: 1500 }); // (the kick turns the others down; the unit starts with them down)
  for (const v of [0, 1, 2, 4, 5, 6]) {
    await unit({ midi: [hex([0x90 | L.setupNow[D.SONG] - 1, 24 + v, 100])] }); const x = (await unit({ audio: 600 })).map((o) => o | 0), d = sounds[v].data, at = (i) => d[Math.floor((i + 1) * 17 / 16)] - 128, like = (a, b) => { let p = 0, q = 0, r = 0; a.forEach((y, i) => { p += y * b[i]; q += y * y; r += b[i] * b[i]; }); return p / Math.sqrt(q * r); };
    assert.ok(Math.max(like(x, x.map((_, i) => at(i))), like(x, x.map((_, i) => at(i + 1)))) > 0.99, `voice ${v}`); await unit({ audio: 8000 });
  }
});
test('the pretend unit answers as the real program does', opt, async () => {
  await L.readAll(); const sim = new FakeDeton8(); sim.patterns = L.patterns.map((p) => Uint8Array.from(p)); sim.song = L.setupNow.slice(0, D.SONG); sim.settings = L.setupNow.slice(D.SONG); sim.pattern = L.now.pattern;
  const bad = Uint8Array.from(D.SAY.settings(Uint8Array.of(3, 0, 0))); bad[9] ^= 1; const list = [D.ASK.pattern(255), D.ASK.pattern(4), Uint8Array.of(0x70, 16), D.ASK.song(), D.ASK.settings(), D.SAY.pattern(4, Uint8Array.from(D.upTo(17).map((i) => i * 9))), D.ASK.pattern(4), D.SAY.song(Uint8Array.from([3, 2, 1, ...new Array(14).fill(0)])), D.ASK.pattern(255), D.SAY.song(Uint8Array.from([0, ...new Array(16).fill(0)])), D.SAY.song(Uint8Array.from([2, 16, ...new Array(15).fill(0)])), D.SAY.settings(Uint8Array.of(16, 1, 1)), D.SAY.settings(Uint8Array.of(17, 0, 0)), D.SAY.settings(Uint8Array.of(3, 2, 0)), bad, D.SAY.select(11), D.ASK.song(), D.ASK.pattern(255), Uint8Array.of(0x51, 16), Uint8Array.of(1, 2, 3, 0x72), D.SAY.store(), D.ASK.settings()];
  for (const m of list) assert.equal(await tell(m), sim.hear(m).map(hex).join(''), hex(m));
});

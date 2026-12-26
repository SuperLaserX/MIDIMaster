// The Yamaha RY30 editor against the unit's own OS 1.10 (tools/yamaha/ry30_emu.mjs). Skipped without the program ROM and the started
// unit in re/yamaha/r11/ry30 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import v8 from 'node:v8';
import def, { _test as T } from '../js/devices/defs/yamaha-ry30.js';
import * as F from '../js/devices/defs/yamaha-ry30-format.js';
import * as S from '../js/devices/defs/yamaha-ry30-model.js';
import { PRESET_PATTERNS } from '../js/devices/defs/yamaha-ry30-data.js';
import { ry30Simulator, demoMemory } from '../js/devices/defs/yamaha-ry30-sim.js';

const DIR = new URL('../re/yamaha/r11/ry30/', import.meta.url), STATE = new URL('clr.v8', DIR), ROM = new URL('yamaha_ry30_prog.bin', DIR);
const skip = !(existsSync(STATE) && existsSync(ROM)) && 'the RY30 program ROM is not here';
const eq = (a, b, m = 'the same bytes') => assert.ok(a.length === b.length && Array.from(a).every((x, i) => x === b[i]), m);
const ctx0 = { deviceId: 0 };
async function unit() { const { Ry30 } = await import('../tools/yamaha/ry30_emu.mjs'); return new Ry30().back(v8.deserialize(readFileSync(STATE))); }
const wait = (b) => (b[3] === 0x7e ? 15000 : 700);
/** The editor on the emulated unit; every byte sent is kept. */
function editor(u) {
  const sent = [], said = [], run = (b) => { sent.push(Array.from(b)); return u.say(Array.from(b), b[2] >> 4 === 2 ? wait(b) : 60); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = Uint8Array.from(run(b)); if (!r.length || !match(null, r)) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 };
  return { g, ctx, sent, st: S.stateOf(g), api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} }, said };
}

test('RY30 1.10: reads, takes the demo memory and gives the same back', { skip, timeout: 300000 }, async () => {
  const u = await unit(), e = editor(u); await T.readMemory(e.api);
  const demo = demoMemory();
  demo.patterns.forEach((p, i) => S.keep(e.st, 'patterns', i, p)); S.keep(e.st, 'songs', 0, demo.songs[0]);
  const pads = Uint8Array.from(e.g.objectData.pads); pads[3] = 70; S.PAGES.pads.into(new Uint8Array(F.HEAD_SIZE), pads); e.g.setObjectData('pads', pads);
  const setup = Uint8Array.from(e.g.objectData.setup); setup[S.SETUP.sync] = 1; setup[S.SETUP.tempo] = 133; e.g.setObjectData('setup', setup);
  assert.deepEqual(await def.groove.batch.send(e.api), [], 'read back the same');
  assert.equal(u.ram(0x16e8, 4)[3], 70); assert.equal(u.ram(0x1482, 1)[0], 112, 'the tempo of the song it is on');
  assert.deepEqual(S.differences(e.st.copy, F.parseMemory(F.memoryBytes(Uint8Array.from(u.say(F.askMemory(ctx0), 15000))))), []);
  // MIDI clock and Start play the pattern the unit is on; a dump is refused meanwhile
  const hits = async (n) => { u.chip.length = 0; for (let i = 0; i < n; i++) u.say([0xf8], 18); return u.chip.length; };
  assert.equal(await hits(24), 0, 'silent before Start');
  u.say([0xfa], 1); assert.ok(await hits(48) > 100, 'plays');
  assert.equal(u.say(F.askMemory(ctx0), 800).length, 0, 'no reply while it plays');
  u.say([0xfc], 50); assert.equal(u.say(F.askVoice(ctx0, 0), 800).length > 100, true, 'answers when stopped');
});

test('RY30 1.10: a voice edit is stored and heard; the demo unit answers byte for byte as the unit', { skip, timeout: 300000 }, async () => {
  const u = await unit(), e = editor(u), voice = def.objects.find((o) => o.key === 'voice');
  voice.target.options(e.ctx); voice.target.set(20);
  const d = await voice.fetch(e.api); e.g.setObjectData('voice', d); d[0] = 17;
  u.say(voice.sendParam(voice.params.find((p) => p.key === 'level'), 17, d, e.ctx)[0], 60);
  assert.equal(u.ram(0x1bfa + 46 * 20, 1)[0], 17); u.chip.length = 0;
  const note = u.ram(0x18e7 + 20, 1)[0]; u.say([0x90, note, 100], 150); assert.ok(u.chip.length > 0, 'the voice plays');
  const real = Uint8Array.from(u.say(F.askMemory(ctx0), 15000)), sim = ry30Simulator(F.parseMemory(F.memoryBytes(real)));
  eq(sim.handle(Uint8Array.from(F.askMemory(ctx0)))[0], real, 'whole memory');
  for (const n of [0, 20, 95, 96, 127]) eq(sim.handle(Uint8Array.from(F.askVoice(ctx0, n)))[0], u.say(F.askVoice(ctx0, n), 700), `voice ${n}`);
});

test('RY30 1.10: a hit played by the editor sounds as the same hit in the unit\'s pattern', { skip, timeout: 300000 }, async () => {
  const run = (u) => u.chip.map(([a, v]) => [a & 255, v]).filter(([a]) => a >= 0xd0).join(' '); // C2h-CFh name the chip's own voice slot
  const plain = new Set();
  for (const x of [{}, { pitch: -12 }, { pitch: 60 }, { decay: -20 }, { pan: 32 }, { pan: -9 }, { filter: -30 }, { balance: 40 }, { pitch: 3, decay: -5, pan: 4, filter: 9, balance: -9 }]) {
    const u = await unit(), m = F.parseMemory(F.memoryBytes(Uint8Array.from(u.say(F.askMemory(ctx0), 15000)))), s = S.PAGES.setup.from(m.head);
    s[S.SETUP.sync] = 1; s[S.SETUP.option] = 1; S.PAGES.setup.into(m.head, s);
    const v = S.plainVoice(3); v[31] = 20; v[32] = 50; v[22] = v[37] = 2; v[23] = v[38] = 60; F.putVoice(m.head, 3, v);
    m.patterns[0] = { name: 'x', meter: 3, flags: 4, data: F.writePattern([{ tick: 0, voice: 3, vel: 51, ...x }], 96) };
    u.say(F.memoryMessage(ctx0, F.buildMemory(m)), 2500);
    const note = u.ram(0x18e7 + 3, 1)[0], play = () => { u.chip.length = 0; for (const b of S.hitMessages(x, 0)) u.say(b, 2); u.say([0x90, note, 101], 60); const r = run(u); u.say([0x80, note, 0], 300); return r; };
    const mine = play(); u.chip.length = 0; u.say([0x90, note, 101], 60); plain.add(run(u)); u.say([0x80, note, 0], 300);
    u.chip.length = 0; u.say([0xfa], 1); for (let i = 0; i < 3; i++) u.say([0xf8], 18);
    assert.equal(mine, run(u), JSON.stringify(x)); u.say([0xfc], 50);
  }
  assert.equal(plain.size, 1, 'the next note is plain again');
});

test('RY30: the preset patterns open from the program ROM and come back byte for byte', { skip, timeout: 60000 }, async (t) => {
  const rom = new Uint8Array(readFileSync(ROM)), tables = await S.firmware.read([{ name: 'ry30.bin', bytes: rom }]);
  S.firmware.use(tables); t.after(() => S.firmware.clear());
  for (let i = 100; i < 200; i++) {
    const p = S.presetPattern(i), info = PRESET_PATTERNS[i - 100], hits = F.readPattern(p.data, 0, F.patternTicks(p)).hits;
    assert.deepEqual([...F.METERS[p.meter], (p.flags & 3) + 1], [info.beats, info.unit, info.bars], info.name);
    assert.ok(hits.length > 0, info.name); eq(F.writePattern(hits, F.patternTicks(p)), p.data, info.name);
  }
});

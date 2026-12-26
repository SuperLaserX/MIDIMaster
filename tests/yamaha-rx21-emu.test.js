// The Yamaha RX21 editor against the unit's own OS 1.0 (tools/yamaha/rx21_emu.mjs). Skipped without the program ROM and the started unit
// in re/yamaha/r11/rx21 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import v8 from 'node:v8';
import def, { _test as T, firmware, NOTES } from '../js/devices/defs/yamaha-rx21.js';
import * as F from '../js/devices/defs/yamaha-rx21-format.js';

const DIR = new URL('../re/yamaha/r11/rx21/', import.meta.url), STATE = new URL('s.v8', DIR), skip = !(existsSync(STATE) && existsSync(new URL('p.bin', DIR))) && 'the RX21 program ROM is not here';
const { E } = T;
async function unit(presses = 4) { const { Rx21 } = await import('../tools/yamaha/rx21_emu.mjs'); const u = new Rx21().back(v8.deserialize(readFileSync(STATE))); for (let i = 0; i < presses; i++) u.key(1, 4); u.ms(60); return u; }
function editor(u) {
  const said = [], run = (b) => u.say(Array.from(b), b[2] >> 4 === 2 ? 3000 : 500);
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = Uint8Array.from(run(b)); if (!r.length || !match(null, r)) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 }; return { g, ctx, said, api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
/** Milliseconds of a tick at tempo 120. */
const PER = 60000 / 48 / 120;

test('RX21 1.0: patterns and songs go in, come back the same and play as they were written', { skip, timeout: 300000 }, () => fast(async () => {
  const u = await unit(), e = editor(u), { api } = e, G = def.groove, hit = (tick, pad, vel = 64) => ({ part: 'D', tick, note: NOTES[F.PADS.indexOf(pad)], vel, gate: 6 });
  let p = await G.patterns.read(api, 'U', 0); assert.match(u.text(), /SYS INFO AVAIL/);
  p = { ...p, length: 180, events: [hit(0, 'BASS', 110), hit(0, 'CLAPS', 110), hit(48, 'SNARE'), hit(54, 'SNARE'), hit(168, 'CLOSED')] };
  G.patterns.keep(api, 'U', 0, p); const st = E.stateOf(e.g);
  assert.equal(T.R.item(st, 'patterns', 0).q, 1, '1/32 takes them all');
  const s = G.songs.open(api, 0); s.steps = [{ pattern: 0, a: 1 }, { pattern: 200, a: 1 }, { pattern: 60, a: 1 }, { pattern: 201, a: 2 }, { pattern: 0, a: 1 }]; G.songs.keep(api, 0, s);
  assert.deepEqual(await E.sendChanges(api), []);
  const back = F.parse(F.BULK.bytesOf(Uint8Array.from(u.say(F.BULK.ask(), 3000))));
  assert.deepEqual(back.songs[0].rows, [{ pattern: 0 }, { start: 1 }, { pattern: 60 }, { times: 2 }, { pattern: 0 }]);
  assert.deepEqual(F.hitsOf(back.patterns[0]).map((h) => [h.tick, F.PADS[h.inst], h.acc]), [[0, 'BASS', true], [0, 'CLAPS', true], [48, 'SNARE', false], [54, 'SNARE', false], [168, 'CLOSED', false]]);
  u.key(1, 0); u.ms(80);
  const t = [], from = u.cpu.cycles, write = u.write; u.write = function (a, v) { if (a === 0x3005 && v & 2) t.push((u.cpu.cycles - from) / 1000 / PER); return write.call(this, a, v); };
  u.key(4, 3, 30); u.ms(1500); delete u.write;
  assert.ok(t.length >= 2 && [48, 54, 6].some((x) => Math.abs(t[1] - t[0] - x) < 1), `snares ${t.map(Math.round)}`);
}));

test('RX21 1.0: it answers only on its SYS INFO page, and the editor says so', { skip, timeout: 120000 }, () => fast(async () => {
  const e = editor(await unit(0)); await assert.rejects(E.read(e.api), /SYS INFO AVAIL/);
}));

test('RX21 1.0: its preset patterns from the program ROM, as the unit plays them', { skip, timeout: 120000 }, () => {
  const t = firmware.open(new Uint8Array(readFileSync(new URL('p.bin', DIR)))); assert.equal(t.length, firmware.size);
  firmware.use(t);
  try { for (let i = 56; i < 100; i++) { const p = def.groove.patterns.open({ g: {}, ctx: {} }, 'P', i - 56); assert.equal(p.length, T.u.presets.ticks(i)); if (i > 59) assert.ok(p.events.length > 1, `preset ${i}`); } } finally { firmware.clear(); }
  assert.equal(def.groove.patterns.open({ g: {}, ctx: {} }, 'P', 10), null);
});

test('RX21 1.0: a tape recording made here loads and verifies, and its own is read here', { skip, timeout: 120000 }, async () => {
  const H = await import('../tools/yamaha/rx_tape.mjs'), { readTape, tapeWav } = await import('../js/devices/defs/yamaha-rx-tape.js'), { parseWav, writeWav, floatToInt16 } = await import('../js/core/wav.js');
  const u = await unit(), m = F.empty(); m.patterns[7] = F.withHits(F.emptyPattern(), [{ tick: 0, inst: 1 }, { tick: 48, inst: 2, acc: true }]); m.songs[1] = { ...F.emptySong(), rows: [{ pattern: 7 }, { pattern: 7 }] };
  const b = F.build(m), w = parseWav(tapeWav(b, F.TAPE.marks)), mem = () => Uint8Array.from(b, (_x, i) => u.cpu.read(0x8125 + i)), result = () => u.cpu.read(0x8100);
  H.play(u, 0xee82, w.channels[0], w.sampleRate); assert.equal(result(), 0); assert.deepEqual(mem(), b);
  H.play(u, 0xee33, w.channels[0], w.sampleRate); assert.equal(result(), 0, 'verify');
  u.cpu.write(0x8125 + 200, 0x5a); const now = mem(), r = H.record(u, 0xede3); assert.equal(result(), 0);
  assert.deepEqual(readTape(writeWav([floatToInt16(r.samples)], 44100), F.TAPE.size, 'RX21'), now);
});

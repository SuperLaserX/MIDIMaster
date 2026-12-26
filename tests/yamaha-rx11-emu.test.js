// The Yamaha RX11 editor against the unit's own OS 1.0 (tools/yamaha/rx11_emu.mjs). Skipped without the program ROM and the started unit
// in re/yamaha/r11/rx11 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import v8 from 'node:v8';
import def, { _test as T } from '../js/devices/defs/yamaha-rx11.js';
import * as F from '../js/devices/defs/yamaha-rx11-format.js';
import { writeParam } from '../js/core/model/memmap.js';

const DIR = new URL('../re/yamaha/r11/rx11/', import.meta.url), STATE = new URL('clr.v8', DIR), skip = !(existsSync(STATE) && existsSync(new URL('p.bin', DIR))) && 'the RX11 program ROM is not here';
const obj = (key) => def.objects.find((o) => o.key === key), { R, E } = T;
async function unit() { const { Rx11 } = await import('../tools/yamaha/rx11_emu.mjs'); return new Rx11().back(v8.deserialize(readFileSync(STATE))); }
export function editor(u) {
  const said = [], run = (b) => u.say(Array.from(b), b[2] >> 4 === 2 ? 6500 : b.length > 20 ? 600 : 60);
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = Uint8Array.from(run(b)); if (!r.length || !match(null, r)) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 }; return { g, ctx, said, api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('RX11 1.0: patterns, songs and the chain go in and come back the same; the edits of the unit stay', { skip, timeout: 300000 }, () => fast(async () => {
  const u = await unit(), e = editor(u), { api } = e, G = def.groove;
  let p = await G.patterns.read(api, 'U', 7);
  assert.equal(p.events.length, 0); assert.match(u.text(), /SELECT/);
  p = { ...p, length: 384, events: [[0, 'BD1', 64], [0, 'HHCL', 110], [23, 'SD1', 64], [96, 'SD2', 120], [96, 'CLAP', 64], [96, 'RIM', 64], [96, 'TOM4', 64], [383, 'CRSH', 64]].map(([tick, pad, vel]) => ({ part: 'D', tick, note: F.NOTES[F.PADS.indexOf(pad)], vel, gate: 6 })) };
  G.patterns.keep(api, 'U', 7, p);
  const s = G.songs.open(api, 3); s.steps = [{ pattern: 7, a: 1, b: 1 }, { pattern: 201, a: -12, b: 1 }, { pattern: 7, a: 1, b: 1 }, { pattern: 200, a: 2, b: 2 }]; G.songs.keep(api, 3, s);
  const chain = await obj('chain').fetch(api); e.g.setObjectData('chain', chain); obj('chain').warning(e.ctx); e.g.objectData.chain[0] = 3;
  assert.deepEqual(E.pending(e.g).map((x) => x.key), ['chain:0', 'patterns:7', 'songs:3']);
  // something changes on the unit meanwhile
  const m = F.parse(F.BULK.bytesOf(Uint8Array.from(u.say(F.BULK.ask(e.ctx), 6500)))); m.patterns[8] = F.withHits(F.emptyPattern(), [{ tick: 12, inst: 5 }]);
  u.say(F.BULK.message(e.ctx, F.build(m)), 600);
  assert.deepEqual(await E.sendChanges(api), []); assert.deepEqual(E.pending(e.g), []);
  const back = F.parse(F.BULK.bytesOf(Uint8Array.from(u.say(F.BULK.ask(e.ctx), 6500))));
  assert.equal(F.hitsOf(back.patterns[8]).length, 1); assert.equal(F.hitsOf(back.patterns[7]).length, 8); assert.equal(back.patterns[7].bars, 2); assert.equal(back.chain[0], 3);
  assert.deepEqual(back.songs[3].rows, [{ pattern: 7 }, { tempo: -12 }, { pattern: 7 }, { to: 2, times: 2 }]);
  assert.deepEqual((await G.patterns.read(api, 'U', 7)).events.map((x) => [x.tick, x.note, x.vel >= 90]).sort(), p.events.map((x) => [x.tick, x.note, x.vel >= 90]).sort());
}));

test('RX11 1.0: the setup: every setting by its own message and in one dump', { skip, timeout: 300000 }, () => fast(async () => {
  const u = await unit(), e = editor(u), S = obj('setup');
  u.say([0xf0, 0x43, 0x10, 3, 0x7d, 1, 0xf7], 60); // SYS EXCL UNAVAIL: the read switches it back
  let d = Uint8Array.from(await S.fetch(e.api)); assert.deepEqual(Array.from(d.slice(0x10, 0x20)), F.NOTES);
  for (const q of S.params) {
    const was = d[q.offset], v = q.options ? q.options.at(q.options.at(-1)[0] === was ? 0 : -1)[0] : was === q.max ? q.max - 1 : q.max;
    writeParam(d, q, v); u.say(S.sendParam(q, v, d, e.ctx), 10); assert.equal(u.mem[0x1000 + q.offset], v, q.label);
  }
  const all = Uint8Array.from(await S.fetch(e.api)); assert.deepEqual(all, d, 'read back');
  const plain = F.emptySetup(); u.say(S.sendAll.build(plain, e.ctx), 200); assert.deepEqual(Uint8Array.from(u.mem.slice(0x1000, 0x1059)), plain);
}));

test('RX11 1.0: a setting changed at its panel arrives in the editor', { skip, timeout: 120000 }, async () => {
  const u = await unit(), S = obj('setup'); u.say([0xf0, 0x43, 0x10, 3, 0x7d, 0, 0xf7], 60);
  let d = Uint8Array.from(u.mem.slice(0x1000, 0x1059));
  u.key(2, 5); u.key(4, 0); const from = u.cpu.tx.length; for (const v of [0x20, 0x60, 0xc0]) { u.ad[0x4001] = v; u.ms(200); } // its slider
  const out = u.cpu.tx.slice(from).map((x) => x[1]).filter((x) => x < 0xf8);
  let n = 0; for (let i = 0; i < out.length; i++) if (out[i] === 0xf0) { const raw = Uint8Array.from(out.slice(i, out.indexOf(0xf7, i) + 1)), x = S.receive(raw, d); if (x) { d = x; n++; assert.match(def.describe(raw), /INST LEVEL/); } }
  assert.ok(n > 0, 'it sends the change'); assert.deepEqual(d, Uint8Array.from(u.mem.slice(0x1000, 0x1059)));
});

test('RX11 1.0: a tape recording made here loads and verifies, and its own is read here', { skip, timeout: 120000 }, async () => {
  const H = await import('../tools/yamaha/rx_tape.mjs'), { readTape, tapeWav } = await import('../js/devices/defs/yamaha-rx-tape.js'), { parseWav, writeWav, floatToInt16 } = await import('../js/core/wav.js');
  const u = await unit(), m = F.empty(); m.patterns[7] = F.withHits(F.emptyPattern(), [{ tick: 0, inst: 1 }, { tick: 48, inst: 2, acc: true }]); m.songs[1] = { ...F.emptySong(), rows: [{ pattern: 7 }, { pattern: 7 }] };
  const b = F.build(m), w = parseWav(tapeWav(b, F.TAPE.marks)), mem = () => Uint8Array.from(b, (_x, i) => u.cpu.read(0x2800 + i)), result = () => u.cpu.read(0x10f5);
  H.play(u, 0xda25, w.channels[0], w.sampleRate); assert.equal(result(), 0); assert.deepEqual(mem(), b);
  H.play(u, 0xd9d6, w.channels[0], w.sampleRate); assert.equal(result(), 0, 'verify');
  u.cpu.write(0x2800 + 200, 0x5a); const now = mem(), r = H.record(u, 0xd986); assert.equal(result(), 0);
  assert.deepEqual(readTape(writeWav([floatToInt16(r.samples)], 44100), F.TAPE.size, 'RX11'), now);
});

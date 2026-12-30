// The SmplTrek editor against the unit's own system 3.2 in the emulator (re/sonicware/c6x): a kit made here is loaded by the unit's own loader,
// and controllers sent as the pages send them reach the settings that the pages name. Needs re/ and skips without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/sonicware-smpltrek.js';
import * as F from '../js/devices/defs/sonicware-smpltrek-files.js';
import * as M from '../js/devices/defs/sonicware-smpltrek-control.js';
import { wavBytes } from '../js/core/sample/file.js';
import { change } from './helpers/app-order.js';

const at = new URL('../re/sonicware/c6x/ui.mjs', import.meta.url), skip = !existsSync(at) || !existsSync(new URL('../re/sonicware/smpltrek/fw.bin', import.meta.url));
const wave = (n, ch, bits, rate, k) => wavBytes({ channels: Array.from({ length: ch }, (_, c) => Float32Array.from({ length: n }, (_x, i) => Math.sin(i / (k + c)) / 3)), rate, bits });

test('SmplTrek: its own loader takes a kit made here, with every setting and every sound', { skip }, async () => {
  const { ui } = await import(at.href), d = F.makeKit('Ours'), pads = [[0, wave(1001, 1, 16, 48000, 9)], [3, wave(501, 2, 16, 48000, 5)], [7, wave(777, 1, 24, 48000, 7)], [14, wave(300, 1, 16, 44100, 3)]];
  pads.forEach(([p, w], i) => { F.setPath(d, p, `SmplTrek/Pool/Audio/s${p}.wav`); F.setSound(d, p, w); F.setValue(d, p, 'level', 50 + p); F.setValue(d, p, 'pan', 7 * i - 10); F.setValue(d, p, 'pitch', 100 * i - 200); F.setValue(d, p, 'choke', i); F.setValue(d, p, 'send', 9 * i); F.setValue(d, p, 'slope', i - 2); F.setValue(d, p, 'reverse', i & 1); }); F.setLofi(d, 1); F.setKitLevel(d, 77);
  const file = F.writeKit(d), path = 'SmplTrek/Pool/Kit/Ours.stk', C = ui({ [path]: Buffer.from(file) }), P = 0xc3e00000, slot = 2, taken = []; C.irqOn = false; [...Buffer.from(`${path}\0`)].forEach((x, i) => C.w8(P + i, x));
  C.hooks.set(0xc15d4a98, () => { C.R[4] = P | 0; }); C.hooks.set(0xc1698bc0, () => { taken.push(C.r32((C.R[6] >>> 0) + 8)); return 'go'; }); // the path of the kit file; each sound in it
  C.call(0xc15864d0, [slot]); assert.equal(C.R[4] | 0, 0); assert.deepEqual(taken, pads.map(([p]) => p));
  assert.deepEqual([...C.bytes(0xc13fb100 + F.KIT * slot, F.KIT)], [...d.subarray(0, F.KIT)]);
  let place = 32 + F.KIT; for (const [p, w] of pads) { // the unit's note of each sound: channels, rate, bits, size, place in the file
    const s = C.r32(0xc14d9714 + 0x140 * slot + 4 * p) >>> 0, v = new DataView(w.buffer, w.byteOffset), half = (a) => C.r32(a & ~3) >>> (8 * (a & 2)) & 0xffff; assert.equal(half(s + 18), v.getUint16(22, true)); assert.equal(C.r32(s + 20), v.getUint32(24, true)); assert.equal(half(s + 30), v.getUint16(34, true)); assert.equal(C.r32(s + 36), v.getUint32(40, true)); assert.equal(C.r32(s + 40), place + 16); place += 16 + ((w.length + 3) & ~3);
  }
});

test('SmplTrek: the controllers of the pages reach the settings they name', { skip }, async () => {
  const { ui } = await import(at.href), C = ui({}, { nocard: 1 }), [, project, tracks] = def.objects, ctx = { channel: 0 }, seen = []; C.go(2e6);
  const types = (v) => { for (let t = 0; t < 10; t++) C.w32(0xc16ed768 + 4 * t, v ? 1 + (t & 1) : 0); }; // LOOP and SHOT tracks, only until a controller is taken
  const s = (n) => C.R[n] | 0, note = (addr, name, regs) => C.hooks.set(addr, () => { seen.push([name, ...regs.map(s)]); types(0); }); // A4, B4 = registers 4, 36. It ends there: the emulated project has no clips
  for (const [a, n] of [[0xc158b284, 'level'], [0xc158b4e8, 'pan'], [0xc158ad98, 'send'], [0xc158b400, 'mute'], [0xc158b380, 'eq'], [0xc158a9e4, 'freq'], [0xc158a9c0, 'amount'], [0xc158b428, 'pitch'], [0xc158b1e4, 'pitch']]) note(a, n, [4, 36]); note(0xc158ca60, 'balance', [4]);
  const data = { project: M.project.init(), tracks: M.tracks.init() }, par = (o, key) => o.params.find((p) => p.key === key);
  const go = (o, key, v) => { seen.length = 0; types(1); change(o, par(o, key), v, data[o.key], ctx, (m) => C.midi(...m)); C.go(3e6); types(0); C.go(1e6); return seen.map((x) => [...x]); };
  const one = (got, name, ...rest) => assert.deepEqual(got.filter((x) => x[0] === name)[0], [name, ...rest]);
  note(0xc1572a24, 'start', []); note(0xc15713a0, 'stop', []); note(0xc151e628, 'scene', [36]); const press = async (i, choice) => { seen.length = 0; await project.actions.slice(-3)[i].run({ ctx, send: (m) => C.midi(...m), form: async () => ({ s: choice }) }); C.go(3e6); return seen.map((x) => [...x]); };
  one(await press(0), 'start'); one(await press(1), 'stop'); for (const n of [0, 5, 15]) one(await press(2, String(n)), 'scene', n);
  const text = (at) => String.fromCharCode(...C.bytes(at, 3)), names = [0x2a, 0x26, 0x22, 0x1e, 0x1a, 0x16, 0x12].map((x) => text(0xc16bf400 + x)); assert.deepEqual(M.EQ.options.map(([, n]) => n), names); // as its MIXER screen names types 0 to 6
  for (const v of [0, 50, 63, 64, 100, 127]) one(go(project, 'balance', v), 'balance', M.centre(v));
  for (const t of [0, 5, 9, 12]) {
    const k = `t${t}`; one(go(tracks, `${k}.level`, 33 + t), 'level', t, 33 + t); one(go(tracks, `${k}.pan`, 20 + t), 'pan', t, 20 + t); one(go(tracks, `${k}.send`, 70 + t), 'send', t, 70 + t); one(go(tracks, `${k}.mute`, 127), 'mute', t, 1); one(go(tracks, `${k}.mute`, 0), 'mute', t, 0);
    M.EQ.options.map(([v]) => v).forEach((v, i) => one(go(tracks, `${k}.eq`, v ? 0 : 1) && go(tracks, `${k}.eq`, v), 'eq', t, i)); one(go(tracks, `${k}.freq`, 40 + t), 'freq', t, 40 + t);
    if (t < 10) for (const v of [0, 1, 31, 63, 65, 100, 126, 127]) one(go(tracks, `${k}.pitch`, v), 'pitch', t, M.cents(v));
  }
});

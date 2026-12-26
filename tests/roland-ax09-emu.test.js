// The Roland AX-09 editor against the unit's own OS 1.10 in tools/roland/sn/ax09.mjs (skipped without the tools or the image): what it takes over MIDI, the
// backup it writes and loads, the names and ranges of its values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-ax09.js';
import { FAVORITE, SYSTEM } from '../js/devices/defs/roland-ax09-data.js';
import * as F from '../js/devices/defs/roland-ax09-file.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const M = await import('../tools/roland/sn/ax09.mjs').catch(() => null), skip = !M?.haveImage('ax09') && 'no image of the AX-09';
const u = skip ? null : M.bootAx(), RAM = 0x0c000000, ctx = { channel: 0 }, upTo = (n) => Array.from({ length: n }, (_, i) => i), hex = (d) => Buffer.from(d).toString('hex');
const send = (msgs, run) => u.tx(msgs.flat(), run), PLAYS = 0xea8595, CC_AT = 0x7361c4; // the tone that plays (bank, program), what the channel holds of each control

test('the table: names, places and ranges are those of the OS', { skip }, () => {
  for (const [key, rows] of [['favorite', FAVORITE], ['system', SYSTEM]]) {
    const list = M.RECORDS[key].flatMap(([a, z, base]) => upTo(z - a).map((i) => ({ base, ...M.descriptor(u.b, a + i) }))).filter((d) => u.name(d.id) !== '!(dummy)');
    assert.deepEqual(rows.map((r) => r.slice(0, 8)), list.map((d) => [u.name(d.id).replace(/\s+/g, ' '), d.base + d.at, d.start, d.bits, d.zero, d.min, d.max, d.first]));
  }
});

test('tones and controls: the OS takes them on its channel only', { skip }, () => {
  const tone = def.objects[0], p = T.TONE[0], d = T.initTone();
  for (const n of [5, 127, 128, 149, 24]) { writeParam(d, p, n); send(tone.sendParam(p, n, d, ctx), 2.4e7); assert.deepEqual([u.b.ram[PLAYS], u.b.ram[PLAYS + 2] * 128 + u.b.ram[PLAYS + 4]], [87, n], F.toneName(n)); }
  // these are kept for the channel; the others go to what plays (the emulator has no tones: they are in the wave memory)
  for (const cc of [7, 10, 11, 91, 93, 74, 71, 73, 75, 72, 65, 5]) { const q = T.TONE.find((x) => x.cc === cc); assert.ok(q, `CC ${cc}`); for (const v of [33, 99]) { d[q.offset] = v; send([tone.sendParam(q, v, d, ctx)], 2e6); assert.equal(u.b.ram[CC_AT + cc], v, q.label); send([tone.sendParam(q, v, d, { channel: 1 })].map((m) => [m[0], m[1], 12]), 2e6); assert.equal(u.b.ram[CC_AT + cc], v, 'channel 2'); } }
});

test('no SysEx: the OS never sets the switch that lets it in, and answers nothing', { skip }, () => {
  const asks = [[0xf0, 0x7e, 0x7f, 6, 1, 0xf7], [0xf0, 0x41, 0x10, 0, 0, 0x3c, 0x11, 2, 0, 0, 0, 0, 0, 0, 4, 0x7a, 0xf7]];
  assert.equal(u.exclusive(), 0); for (const m of asks) assert.deepEqual(u.tx(m), []);
  const d = F.withParts(u.backup(), {}), sys = F.systemOf(d); writeParam(sys, T.SETTINGS.find((p) => p.label === 'Receive exclusive'), 1);
  assert.ok(u.restore(F.withParts(d, { system: sys }))); u.b.run(2e7); assert.equal(u.exclusive(), 0, 'not by its own setting either'); for (const m of asks) assert.deepEqual(u.tx(m), []);
  u.exclusive(true); assert.ok(asks.every((m) => u.tx(m)[0] === 0xf0), 'the code is there'); u.exclusive(false); assert.ok(u.restore(d));
});

test('the backup of the OS opens, the editor changes everything, the OS loads it and writes the same', { skip }, () => {
  const x = u.backup(), g = { objectData: {}, setObjectData(k, v) { g.objectData[k] = v; } }, out = [], api = { g, toast() {}, download: (d) => out.push(d) };
  assert.ok(F.isFile(x)); T.openBytes(g, x); assert.deepEqual(T.saveFile(api), x, 'unchanged');
  const { favorites, setup } = g.objectData;
  for (const [list, d] of [[T.FAVS, favorites], [T.SETTINGS, setup]]) for (const p of list) { const v = p.options ? p.options.at(readParam(d, p) === p.options.at(-1)[0] ? 0 : -1)[0] : readParam(d, p) === p.max ? p.min : p.max; writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
  const y = T.saveFile(api); assert.notDeepEqual(y, x); assert.ok(u.restore(y)); assert.equal(hex(u.backup()), hex(y)); assert.deepEqual(u.log.filter((l) => /^create/.test(l)).at(-1), `create ${M.FILE}`); assert.ok(M.FILE.endsWith(F.PATH.replaceAll('/', '\\')));
  // what the editor says a value is, the OS says too
  const shown = (row, p, d) => u.text(M.RECORDS.system.flatMap(([a, z, base]) => upTo(z - a).map((i) => ({ base, ...M.descriptor(u.b, a + i) }))).find((k) => k.base + k.at === row[1] && k.start === row[2]).id, F.read(d, row) - row[4]).trim().replace('[cent]', ' cent');
  T.SETTINGS.forEach((p) => { const row = SYSTEM[Number(p.key.slice(1))], v = readParam(setup, p), t = p.options ? p.options.find(([n]) => n === v)[1] : p.format ? p.format(v) : String(v); if (!/channel|Device|Output gain|Sound/i.test(p.label)) assert.equal(t.replace('+', ''), shown(row, p, setup).replace('+', ''), p.label); });
  assert.ok(u.restore(x)); assert.deepEqual(u.backup(), x);
  // the demo mode's file is one the OS loads
  assert.ok(u.restore(T.demoFile()));
});

// The AX73 / VX90 editor against the unit's own OS in the emulator (tools/akai/ax73_machine.mjs): what the OS shows, keeps
// and plays. Skipped without the ROMs (re/akai).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ax, * as A from '../js/devices/defs/akai-ax73.js';
import vx from '../js/devices/defs/akai-vx90.js';
import { encodeTape, decodeTape } from '../js/devices/defs/akai-ax73-tape.js';

const there = (p) => fs.existsSync(new URL(p, import.meta.url));
const skip = !(there('../tools/akai/ax73_machine.mjs') && there('../re/akai/ax73/v1.4a') && there('../re/akai/ax73/v1.1') && there('../re/akai/ax80mask/Akai AX80 main CPU mask ROM.bin'));
const ctx = { channel: 0 };
const o = ax.objects[0];
const bank = (n = 0) => { const w = new Uint8Array(A.BANK); for (let i = 0; i < 100; i++) { const d = w.subarray(i * 52, i * 52 + 52); for (let k = 0; k < 40; k++) d[k] = (i * 7 + k * 13 + n) % 101; d[6] = 0; d.fill(32, 40); [...`PROG ${i}`].forEach((c, k) => { d[40 + k] = c.charCodeAt(0); }); d.set(A.tidyProgram(d)); } return w; };
async function unit(opts = {}) {
  const { Ax73 } = await import('../tools/akai/ax73_machine.mjs');
  const ram = new Uint8Array(0x2000); if (opts.programs) ram.set(opts.programs, 0xb41);
  const m = new Ax73({ ...opts, ram }); m.boot(1500); return m;
}
const mem = (m) => m.ram.slice(0xb41, 0xb41 + 5200);
/** Messages at MIDI speed with the editor's pauses. */
const send = (def, m, msgs) => { for (const b of msgs) m.midi(b, { after: Math.max(def.minGap, def.gapAfter(b)) }); };
const use = (def, programs) => { Object.assign(def._unit, { programs: null, known: false, live: true, g: null }); if (programs) def._test.setCopy(programs, true); };

test('AX73 OS: every value of every parameter is shown as the editor names it', { skip }, async () => {
  const m = await unit(); m.press('edit');
  const shown = {
    octave: ["16'", "8'", "4'", "2'"], noise: ['OFF', 'ON'], sampler: ['OFF', 'ON'], egSel: ['A#F', 'A=F'], lfoDest: ['OFF', 'VCO', 'VCF', 'VCA'], chorus: ['OFF', '1', '2'],
    assign: ['POLY', 'DUAL', 'UNI'], split: ['OFF', 'UPP', 'LOW'],
  };
  const odd = new Set();
  let n = 0;
  for (const p of o.params) {
    assert.equal(m.iram[0x20], p.offset); m.press('edit');
    const s = m.snapshot(), values = p.options ? p.options.map((x) => x[0]) : Array.from({ length: p.max + 1 }, (_, i) => i);
    const seen = new Set();
    for (const v of values) {
      m.restore(s);
      const d = A.initProgram(); if (p.key === 'splitKey') d[38] = 1;
      if (p.set) p.set(d, v); else d[p.offset] = v;
      m.midi(A.memoryMsg(d)); m.midi([0xc0, 0], { after: 30 }); m.hold('edit'); m.ms(60); m.hold('edit', false); m.ms(30);
      const text = m.screen(), value = text.slice(12).replace(/^ *[:.]/, '').trim();
      assert.equal(text.slice(0, 3), p.help.match(/On the unit: (E\d\d)/)[1]);
      assert.deepEqual(m.edit(), d, `${p.key} = ${v}: the unit plays the bytes sent`);
      seen.add(value); n++;
      if (shown[p.key]) { if (value !== shown[p.key][v]) odd.add(`${p.key} ${v}: ${value}`); } else if (p.key === 'splitKey') assert.equal(value, A.keyLabel(v)); else if (!p.options) assert.equal(Number(value), Number(p.format ? p.format(v) : v), `${p.key} = ${v}: ${text}`);
    }
    assert.equal(seen.size, values.length, `${p.key}: each value has its own text`);
    m.restore(s); m.press('edit'); m.press('fwd');
  }
  assert.deepEqual([...odd].filter((x) => !/^egSel 0/.test(x)), []); assert.ok(n > 2900, `${n} values`);
});

test('AX73 / VX90 OS: edits are heard through program 00, which is put back; the level by its controller; both ends of the versions', { skip }, async () => {
  for (const [def, opts] of [[ax, {}], [ax, { version: '1.1' }], [vx, { vx90: true }], [vx, { version: '1.1', vx90: true }]]) {
    const programs = bank(), m = await unit({ ...opts, programs, protect: true }); use(def, programs);
    const ob = def.objects[0], d = programs.slice(52 * 9, 52 * 10);
    for (let r = 0; r < 25; r++) { d[8] = r; send(def, m, ob.sendParam(ob.params[8], r, d, ctx)); }
    m.ms(150); assert.deepEqual(m.edit(), d); assert.deepEqual(mem(m), programs, 'the memory is as it was');
    m.midi([0x90, 60, 100]); d[24] = 77; send(def, m, [ob.sendParam(ob.params.find((p) => p.key === 'level'), 77, d, ctx)]); assert.deepEqual(m.edit(), d); assert.deepEqual(mem(m), programs);
    send(def, m, [ob.slots.recall(0, 4, ctx)]); m.ms(60); assert.deepEqual(m.edit(), programs.slice(52 * 4, 52 * 5));
    use(def); send(def, m, ob.sendAll.build(d, ctx)); m.ms(80); assert.deepEqual(m.edit(), d); assert.deepEqual(m.program(0), d, 'without a copy it stays in program 00');
  }
});

test('AX73 / VX90 OS: a store reaches the last program within reach and moves no other, notes held; the VX90 takes all 100', { skip }, async () => {
  for (const [def, opts, last] of [[ax, {}, 6], [ax, { version: '1.1' }, 6], [vx, { vx90: true }, 99], [vx, { version: '1.1', vx90: true }, 99]]) {
    const programs = bank(), m = await unit({ ...opts, programs, protect: true }); use(def, programs);
    for (const k of [48, 52, 55, 60, 64, 67]) m.midi([0x90, k, 100], { after: 3 });
    const d = A.initProgram(); send(def, m, def.objects[0].slots.store(0, last, ctx, d)); m.ms(200);
    const want = bank(); want.set(d, last * 52);
    assert.deepEqual(mem(m), want); assert.deepEqual(m.edit(), d); assert.deepEqual(def._unit.programs, want, 'the copy follows');
  }
  // why the AX73 is not sent more: a whole bank arrives damaged there
  const m = await unit({ programs: bank() }); m.midi(A.memoryMsg(bank(5)), { after: 400 }); assert.notDeepEqual(mem(m), bank(5));
});

test('AX73 OS: its tape recording opens here, and ours loads and verifies there', { skip }, async () => {
  const programs = bank(), m = await unit({ programs });
  m.press('tape'); m.press('d0'); m.press('down'); m.press('down'); m.tape.length = 0; m.press('d0'); // one bank
  for (let i = 0; i < 80 && !/END/.test(m.screen()); i++) m.ms(500);
  assert.match(m.screen(), /END/);
  const e = m.tape, x = new Float32Array(Math.ceil((e.at(-1)[0] - e[0][0]) / 4e6 * 44100)); let k = 0;
  for (let i = 0; i < x.length; i++) { while (k + 1 < e.length && e[k + 1][0] <= e[0][0] + i / 44100 * 4e6) k++; x[i] = e[k][1] ? 0.5 : -0.5; }
  const [r] = decodeTape(x, 44100); assert.equal(r.bad, 0); assert.ok(Array.from({ length: 10 }, (_, b) => programs.slice(b * 520, b * 520 + 520)).some((p) => p.every((v, i) => v === r.data[i])), 'one of its banks');
  const u = await unit(), data = bank(3), w = encodeTape(data);
  const play = (key) => { u.press('tape'); u.press(key); u.hold(key); u.ms(140); u.hold(key, false); const t0 = u.cpu.cycles; u.tapeIn = (c) => (w[Math.floor((c - t0) / 4e6 * 44100)] ?? 0) > 0; for (let i = 0; i < 260 && !/END|GOOD|ERR/.test(u.screen()); i++) u.ms(500); u.tapeIn = null; return u.screen(); };
  assert.match(play('fwd'), /LOAD +END/); assert.deepEqual(mem(u), data);
  u.ms(2000); u.press('tape'); u.ms(200); assert.match(play('bwd'), /GOOD/);
});

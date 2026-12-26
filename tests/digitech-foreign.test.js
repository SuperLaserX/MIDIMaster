// No page of the app sends a DigiTech unit SysEx for another product: the Studio Vocalist and the Workstation 1.02 would ignore all MIDI until Exit,
// a TSR-24S would take no program until it is switched off.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { foreign } from '../js/devices/defs/digitech-foreign.js';

const IDS = ['studiovocalist', 'vocalist-ws', 'vocalist-ws-ex', 'vhm5', 'dhp33', 'ips33', 'tsr24s', 'tsr24', 'tsr12', 'rp10', 'rp20', 'studioquad', 'studio400'], u8 = (l) => Uint8Array.from(l), load = async (id) => (await import(`../js/devices/defs/digitech-${id}.js`)).default;
const others = (product) => [[0, 0, 0x10, 0, product ^ 1], [0, 0, 0x10, 0, product ^ 0x40], [1, 0, 0x10, 0, product], [0, 1, 0x10, 0, product], [0x41, 0x10, 0x42, 0x12, 0x40], [0, 0, 0x39, 0, 1]].flatMap((h) => [0, 0x41, 0x42].map((op) => u8([0xf0, ...h, op, 1, 2, 3, 4, 5, 6, 7, 0xf7])));

test('files of other products are left out, and the SysEx Console refuses them', async () => {
  for (const id of IDS) {
    const def = await load(id); for (const m of others(def.sysex.model)) { assert.match(def.skipOnSend(m), /not for the/, id); assert.match(def.neverSend(m), /not for the/, id); }
    assert.equal(def.neverSend(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), null); assert.equal(def.neverSend(u8([0xc0, 1])), null);
  }
  assert.equal(foreign(() => true, 'x')(u8([0xf0, 1, 0xf7])), null);
});
const DIR = new URL('../re/fx/digitech-vocalist/x/', import.meta.url), here = ['sv.bin', 'boot.ram', 'V102.bin'].every((f) => fs.existsSync(new URL(f, DIR)));
test('what goes through does not close the two units; what is left out does', { skip: !here && 'no DigiTech OS here' }, async () => {
  const { Board } = await import('../tools/digitech/vocalist/board.mjs'), { board } = await import('../tools/digitech/vocalist/check_ws.mjs'), read = (f) => new Uint8Array(fs.readFileSync(new URL(f, DIR)));
  for (const [id, make] of [['studiovocalist', () => { const b = new Board(read('sv.bin'), { ram: read('boot.ram') }); b.run(2500); return b; }], ['vocalist-ws', () => board('V102')]]) {
    const def = await load(id), product = def.sysex.model, b = make(); let closed = 0, sent = 0;
    const list = [...others(product), ...Array.from({ length: 128 }, (_, op) => u8([0xf0, 0, 0, 0x10, 0, product, op, 0, 0, 0, 0xf7])), u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), u8([0xf0, 0xf7])];
    for (const m of list.filter((x) => !def.neverSend(x))) { sent++; b.midi([...m], 400); assert.doesNotMatch(b.screen(), /Invalid/, `${id}: ${[...m].map((v) => v.toString(16)).join(' ')}`); }
    for (const m of others(product).slice(0, 6)) { const x = make(); x.midi([...m], 600); closed += /Invalid/.test(x.screen()) ? 1 : 0; } assert.ok(closed > 0 && sent > 0, `${id}: ${closed} close it, ${sent} sent`);
  }
});

// The DRP 20 editor against the unit's own host program V4.2 in the emulator (tools/dynacord/drp20). Skipped without the firmware
// or the tools. All algorithms: node tools/dynacord/drp20/check_editor.mjs (about 2 minutes)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/dynacord-drp20.js';
import * as M from '../js/devices/defs/dynacord-drp20-data.js';

const url = (n) => new URL(`../tools/dynacord/drp20/${n}`, import.meta.url);
const C = fs.existsSync(url('check_editor.mjs')) ? await import(url('check_editor.mjs').href) : null, B = C && await import(url('board.mjs').href);
const opts = { skip: B?.present() ? false : 'no Dynacord firmware here' };

test('DRP 20 OS: the values of five algorithms as its display shows them', opts, () => {
  const r = C.texts([0, 4, 15, 19, 24]); assert.deepEqual(r.bad, []); assert.ok(r.checked > 5000);
});
test('DRP 20 OS: programs, patches and maps arrive whole and are played as sent; the limits are the unit\'s', opts, () => assert.deepEqual(C.messages().bad, []));
test('DRP 20 OS: the factory programs are read from the image and fit as they are', opts, async () => assert.deepEqual((await C.factory()).bad, []));
test('DRP 20 OS: edits heard one after another at MIDI speed: the unit plays the last one', opts, () => {
  const b = B.boot(), ctx = { channel: 0 }, d = M.initProgram(24);
  for (let v = 0; v < 30; v++) {
    M.put(d, M.find(d, 'MODULATION DEPTH'), v * 3);
    for (const m of T.play(d, ctx)) { B.send(b, m, { quiet: 0 }); b.ms(def.gapAfter(m)); }
  }
  assert.deepEqual(Uint8Array.from(b.mem.subarray(0x24ec, 0x24ec + 44)), d);
});
test('DRP 20 OS: after its reset the maps are those the page starts with', opts, () => {
  const b = B.boot(); assert.deepEqual(M.fitMaps(b.mem.subarray(0x2247, 0x2247 + 640)), M.initMaps());
});
test('DRP 20 OS: a controller patch moves the setting the page names, and only with Use controller patches on', opts, () => {
  const b = B.boot(), cc = (v) => { B.send(b, [0xb0, 1, v]); b.ms(20); return Uint8Array.from(b.mem.subarray(0x24d0, 0x24ec)); }; // what is played now, controllers included
  for (const alg of [2, 7, 13, 18, 23]) for (const [i, slot] of M.ALGORITHMS[alg][2].entries()) for (const on of i === 2 ? [1, 0] : [1]) {
    if (slot[1] < 0) continue;
    const d = M.initProgram(alg), p = M.initPatches(); d[M.FLAGS] = on ? M.FLAG.patches : 0; p.set([5, 2, slot[2] === 'offset' ? 0 : 200, i], 0);
    for (const m of [M.patchesMsg(p), M.programMsg(5, d)]) B.send(b, m);
    B.send(b, [0xc0, 5]); b.ms(100);
    const low = cc(0), high = cc(100), moved = [...low.keys()].filter((k) => low[k] !== high[k]);
    if (on) { // (a delay or a threshold may take its partner along)
      assert.ok(moved.some((k) => k === slot[1] || k === slot[1] + 1) && (moved.length < 3 || /DELAY|VCO|THRESHOLD|CLUSTER|GATE/.test(slot[0])), `${M.ALGORITHMS[alg][0]} ${slot[0]}: moved ${moved}`); } else assert.deepEqual(moved, []);
  }
});

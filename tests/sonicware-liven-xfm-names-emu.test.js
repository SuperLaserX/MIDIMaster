// Sonicware Liven XFM against its own system 3.0.46 in an emulator (re/sonicware/c6x, skipped without it): the names on its display.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as P from '../js/devices/defs/sonicware-liven-xfm-params.js';

const at = new URL('../re/sonicware/c6x/xpad.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));

// What the display shows, in the order of the unit's lists, and what the editor calls it.
const NOTES = [['1/1', '1/1'], ['1/2', '1/2'], ['1/.4', '1/4 dotted'], ['1/4', '1/4'], ['1/.8', '1/8 dotted'], ['1/2T', '1/2 triplet'], ['1/8', '1/8'], ['1/.16', '1/16 dotted'], ['1/4T', '1/4 triplet'], ['1/16.', '1/16'], ['1/32', '1/32']];
const ARPS = [['UP', 'Up'], ['DOWN', 'Down'], ['U.D', 'Up, down'], ['D.U', 'Down, up'], ['U.A.D', 'Up and down'], ['D.A.U', 'Down and up'], ['RNDM', 'Random'], ['UP+1', 'Up, 2 octaves'], ['UP+2', 'Up, 3 octaves'], ['DN-1', 'Down, 2 octaves'], ['DN-2', 'Down, 3 octaves'], ['P.O', 'As played']];
test('Liven XFM: note lengths and arpeggios: its display and what it stores are the names of the editor', { skip, timeout: 600000 }, async () => {
  const { pad } = await import(at), C = pad(); C.go(4.2e8); const midi = (...m) => { C.uart.u0.rx.push(...m); C.go(1e7); }, block = () => D.decodePattern(C.pattern()), shown = () => C.seg().trim(); let enc = 3;
  C.rdDev[0x1e26048] = () => (-4 | enc) | 0; const turn = () => { for (const x of [2, 0, 1, 3]) { enc = x; C.go(4e5); } C.go(3e6); }; // one step of VALUE to the right
  const round = (key, a, want, stored, name) => { const got = new Map(); C.hold(49); C.press(key); for (let i = 0; i <= want.length; i++) { turn(); got.set(shown(), block()[a]); } C.rel(49); assert.deepEqual(want.map(([x]) => [x, got.get(x)]), want.map(([x], i) => [x, stored(i)])); assert.deepEqual(want.map(([, x]) => x), name); };
  C.press(50); round(40, D.AT.play + 4, NOTES, (i) => i, P.STEP_NOTES); midi(0xb0, 55, 93); assert.equal(block()[D.AT.tracks + 0x13], 3, 'Arpeggiator'); round(37, D.AT.tracks + 0x14, ARPS, (i) => 10 * i, P.ARPS);
});

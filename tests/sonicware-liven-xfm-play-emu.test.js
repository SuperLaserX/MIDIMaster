// Sonicware Liven XFM against its own system 3.0.46 in an emulator (re/sonicware/c6x, skipped without it): our steps played by its sequencer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { demoPattern } from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';

const at = new URL('../re/sonicware/c6x/xpad.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));
const PATTERN = def.objects[2], eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);

test('Liven XFM: our steps played by its sequencer', { skip, timeout: 900000 }, async () => {
  const { pad } = await import(at), C = pad(); C.go(4.2e8); const midi = (...m) => C.uart.u0.rx.push(...m);
  const raw = () => { const n = C.call(0xc1046970, [2]) >>> 0, z = C.call(0xc104694c, [2]) >>> 0; return Uint8Array.from(C.bytes(z, n)); };
  // our pattern, its name in 4 bytes: taken as it is and played, each note at its step, a tied note as one
  const demo = demoPattern(), wire = D.encodePattern(demo); assert.equal(wire.length, D.PATTERN - 4); for (const m of PATTERN.toSyx(demo)) { midi(...m); C.go(2.5e6); } C.go(5e6); eq(raw(), wire, 'pattern');
  const tx = C.uart.u0.tx, notes = []; tx.length = 0; let n = 0, m = [], from = 0; const step = 54.6e6; C.down.add(59);
  for (let i = 0; C.cyc - (from || C.cyc) < 8.5 * step && i < 9000; i++) { C.go(2e5); if (i === 15) C.down.delete(59); for (; n < tx.length; n++) { const x = tx[n]; if (x >= 0xf8) continue; if (x & 128) m = [x]; else m = m.length === 3 ? [m[0], x] : [...m, x]; if (m.length === 3 && (m[0] & 0xe0) === 0x80) { from ||= C.cyc; notes.push([(C.cyc - from) / step, m[0] < 0x90 ? 'off' : 'on', m[0] & 15, m[1]]); } } }
  const ons = notes.filter((x) => x[1] === 'on').map(([t, , ch, v]) => [Math.round(t), ch, v]), want = [[0, 0, 36], [0, 1, 60], [0, 1, 64], [4, 2, 72], [6, 0, 36], [8, 1, 62]]; const sort = (l) => l.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]); assert.deepEqual(sort(ons), want);
  assert.equal(Math.round(notes.find((x) => x[1] === 'off' && x[3] === 60)[0]), 4, 'four steps long'); assert.equal(Math.round(notes.find((x) => x[1] === 'off' && x[3] === 36)[0]), 1);
});

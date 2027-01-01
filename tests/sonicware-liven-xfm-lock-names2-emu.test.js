// Sonicware Liven XFM against its own system 3.0.46 in an emulator (re/sonicware/c6x, skipped without it): the names of the parameter locks on its display.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as S from '../js/devices/defs/sonicware-liven-xfm-steps.js';

const at = new URL('../re/sonicware/c6x/xpad.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));

// a lock: key, value of the knob, the display, the editor's name and text
const PLAIN = (v, l) => l.map(([key, label]) => [key, v, String(v), label, String(v)]), POT = [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11];
const LOCKS = [
  [['p1', 60, 'TP08', 'Sound 1', '8'], ['p2', 60, 'TP08', 'Sound 2', '8'], ...PLAIN(60, [['p3', 'Switching time'], ['p4', 'Delay']]), ['p5', 20, 'BK06', 'Bank 1', '6'], ['p6', 20, 'BK06', 'Bank 2', '6'], ['p7', 20, '--.--', 'Pitch and envelope lock', 'Off'], ['p8', 100, 'PRPL', 'Colour', 'Purple']],
  [['p1', 20, 'TP03', 'Sound 1', '3'], ['p2', 100, 'TP13', 'Sound 2', '13'], ...PLAIN(100, [['p3', 'Morph rate']]), ['p4', 100, 'LOG', 'Morph shape', 'Logarithmic'], ['p8', 20, 'ORNG', 'Colour', 'Orange']],
  [['p1', 100, 'BK26', 'Bank', '26'], ['p2', 20, 'TP03', 'Sound', '3'], ['p3', 60, '-03', 'Attack time', '-3'], ...PLAIN(20, [['p4', 'Tone']])],
];

test('Liven XFM: parameter locks of sound engines 1 to 3: the names on its display are those of the editor', { skip, timeout: 600000 }, async () => {
  const { pad } = await import(at), C = pad(); C.go(4.2e8); const midi = (...m) => { C.uart.u0.rx.push(...m); C.go(1e7); }, block = () => D.decodePattern(C.pattern()), shown = () => C.seg().trim();
  C.press(50);
  for (const [i, list] of LOCKS.entries()) {
    const engine = i + 1; midi(0xb0, 27, 31 * engine); assert.equal(block()[D.AT.tracks], engine);
    for (const [key, v, display, label, text] of list) {
      const [x] = S.LOCK.find(([, k]) => k === key), lock = (i) => block()[S.stepAt(0, 1) + S.LOCKS + i]; if (x > 13) C.hold(48); C.hold(33); const pot = POT[x % 14], to = (n) => { C.pots[pot] = (n << 6) + 20; C.go(8e6); }; const old = lock(x), was0 = C.pots[pot] >> 6; if (old < 128 && old !== was0) to(old > was0 ? Math.min(127, old + 6) : Math.max(0, old - 6)); if (C.pots[pot] >> 6 === v) to(v ^ 32); to(v); // a knob takes over when it passes the stored value
      const d = block(), l = S.lockOf(d, 0, key), was = [d[S.stepAt(0, 1) + S.LOCKS + x], shown()]; C.rel(33); if (x > 13) C.rel(48);
      assert.deepEqual([...was, l.label, l.text(v)], [v, display, label, text], `engine ${engine} ${key}`);
    }
  }
});

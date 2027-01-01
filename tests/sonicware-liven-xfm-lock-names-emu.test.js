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
  [['p1', 100, 'TP13', 'Sound 1', '13'], ['p2', 20, 'TP03', 'Sound 2', '3'], ['p3', 100, '37>', 'Sound 1 to 2 balance', '37>'], ['p3', 20, '<44', 'Sound 1 to 2 balance', '<44'], ['p4', 100, 'BLUE', 'Colour', 'Blue'],
    ['cutoff', 100, '100', 'Filter cutoff', '100'], ['fdepth', 20, '-43', 'Filter envelope depth', '-43'], ...PLAIN(100, [['ftime', 'Filter envelope time'], ['rate', 'LFO rate'], ['lpitch', 'LFO pitch'], ['lfilter', 'LFO filter'], ['gate', 'Release and gate']]),
    ['p5', 60, 'BK16', 'Bank 1', '16'], ['p6', 100, 'BK26', 'Bank 2', '26'], ['p7', 60, '--.EG', 'Pitch and envelope lock', 'Envelope'], ['p7', 80, 'PT.--', 'Pitch and envelope lock', 'Pitch'], ['p7', 100, 'PT.EG', 'Pitch and envelope lock', 'Pitch and envelope'], ...PLAIN(60, [['p8', 'Tone'], ['reso', 'Filter resonance']]),
    ['pan', 60, 'L. 3', 'Pan', 'L3'], ...PLAIN(60, [['level', 'Level']]), ['dice', 100, '84', 'Probability', '84%'], ['swing', 60, '35', 'Swing', '35%'], ['speed', 20, '5', 'Sweep speed', '5'], ...PLAIN(20, [['send', 'Effect send'], ['velocity', 'Key velocity']])],
];

test('Liven XFM: parameter locks of sound engine 0: the names on its display are those of the editor', { skip, timeout: 600000 }, async () => {
  const { pad } = await import(at), C = pad(); C.go(4.2e8); const midi = (...m) => { C.uart.u0.rx.push(...m); C.go(1e7); }, block = () => D.decodePattern(C.pattern()), shown = () => C.seg().trim();
  C.press(50);
  for (const [engine, list] of LOCKS.entries()) {
    midi(0xb0, 27, 31 * engine); assert.equal(block()[D.AT.tracks], engine);
    for (const [key, v, display, label, text] of list) {
      const [x] = S.LOCK.find(([, k]) => k === key), lock = (i) => block()[S.stepAt(0, 1) + S.LOCKS + i]; if (x > 13) C.hold(48); C.hold(33); const pot = POT[x % 14], to = (n) => { C.pots[pot] = (n << 6) + 20; C.go(8e6); }; const old = lock(x), was0 = C.pots[pot] >> 6; if (old < 128 && old !== was0) to(old > was0 ? Math.min(127, old + 6) : Math.max(0, old - 6)); if (C.pots[pot] >> 6 === v) to(v ^ 32); to(v); // a knob takes over when it passes the stored value
      const d = block(), l = S.lockOf(d, 0, key), was = [d[S.stepAt(0, 1) + S.LOCKS + x], shown()]; C.rel(33); if (x > 13) C.rel(48);
      assert.deepEqual([...was, l.label, l.text(v)], [v, display, label, text], `engine ${engine} ${key}`);
    }
  }
});

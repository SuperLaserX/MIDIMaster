// Sonicware Liven XFM against its own system 3.0.46 in an emulator (re/sonicware/c6x, skipped without it): a parameter lock of a step
// reaches the sound engine. Two machines run the same steps; only the lock of step 1 differs. What each writes to memory while the step
// plays is compared: without a lock nothing differs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { demoSounds } from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as S from '../js/devices/defs/sonicware-liven-xfm-steps.js';

const at = new URL('../re/sonicware/c6x/xpad.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));
const STEP = [0xc0fb9e40, 0xc0fc1d60], BANK = 0xc0f63000, SOUND = 0xc0f83684; // step 1 of the playing pattern, the bank of the track, the number of sound 1 in it

test('Liven XFM: a parameter lock reaches the sound engine', { skip, timeout: 900000 }, async () => {
  const { pad } = await import(at), M = [pad(), pad()], demo = demoSounds(); let bank = D.initBank();
  for (let i = 0; i < 16; i++) { const s = Uint8Array.from(demo[i % demo.length]); for (let k = 0; k < 40; k++) if (s[k] > 2 && s[k] < 90) s[k] = (s[k] + 3 * i) & 127; bank = D.putSound(bank, i, s) ?? bank; }
  const raw = D.encodeBank(bank); for (const C of M) { C.go(4.2e8); C.press(50); C.hold(32); C.press(4); C.rel(32); raw.forEach((x, i) => C.w8(BANK + i, x)); }
  const play = (C, x, v) => { const m = new Map(); if (x !== null) for (const a of STEP) C.w8(a + 24 + x, v); C.watch = (a, w) => { if (!m.has(a)) m.set(a, []); if (m.get(a).length < 400) m.get(a).push(w); }; C.down.add(59); C.go(2e6); C.down.delete(59); C.go(8e6); C.watch = null; C.press(59); if (x !== null) for (const a of STEP) C.w8(a + 24 + x, 255); C.go(2.5e7); return m; };
  const differ = (key) => { const x = key ? S.LOCK.find((l) => l[1] === key)[0] : null, [A, B] = M.map((C, i) => play(C, x, i ? 37 : 111)); return [...new Set([...A.keys(), ...B.keys()])].filter((a) => JSON.stringify(A.get(a)) !== JSON.stringify(B.get(a))).map((a) => [a, A.get(a), B.get(a)]); };
  assert.equal(differ(null).length, 0, 'no lock: the same');
  const one = differ('p1').find(([a]) => a === SOUND); assert.deepEqual([one[1].at(-1), one[2].at(-1)], [13, 4], 'another sound of the bank'); // 111 and 37 of 128 in 16 sounds
  assert.ok(differ('cutoff').length > 0, 'cutoff');
});

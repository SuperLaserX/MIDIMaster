// Sonicware Liven XFM against its own system 3.0.46 in an emulator (re/sonicware/c6x, skipped without it): steps set on its panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as S from '../js/devices/defs/sonicware-liven-xfm-steps.js';
import { writeParam } from '../js/core/model/memmap.js';

const at = new URL('../re/sonicware/c6x/xpad.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));
const PATTERN = def.objects[2], eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), par = (o, k) => o.params.find((p) => p.key === k);

test('Liven XFM: steps set on its own keys and knobs are the steps of the editor', { skip, timeout: 900000 }, async () => {
  const { pad } = await import(at), C = pad(); C.go(4.2e8); const midi = (...m) => C.uart.u0.rx.push(...m);
  const raw = () => { const n = C.call(0xc1046970, [2]) >>> 0, z = C.call(0xc104694c, [2]) >>> 0; return Uint8Array.from(C.bytes(z, n)); }, block = () => D.decodePattern(raw());
  // keys: 0 F3 on, 32 to 47 steps, 48 shift, 49 func, 50 to 53 tracks, 59 play, 60 record, 62 1/3, 63 2/4. What they set, set in our editor
  const own = block(), same = (m) => eq(block(), own, m); C.press(50); C.hold(36); C.press(4); C.press(6); C.rel(36); S.setNote(own, 0, 4, 0, 60); S.setNote(own, 0, 4, 1, 64); same('two notes on step 5');
  C.hold(40); midi(0x90, 48, 37); C.go(2e6); midi(0x80, 48, 64); C.go(2e6); C.rel(40); S.setNote(own, 0, 8, 0, 48); S.setVelocity(own, 0, 8, 0, 37); same('a note over MIDI, with its velocity');
  C.press(51); C.press(60); C.press(36); C.hold(4); C.press(39); C.rel(4); C.press(60); S.setNote(own, 1, 4, 0, 60); S.setLength(own, 1, 4, 0, 4); same('a tied note of four steps');
  C.press(53); C.hold(49); C.press(41); C.press(41); C.rel(49); writeParam(own, par(PATTERN, 't4.length'), 32); same('32 steps'); C.press(63); C.hold(34); C.press(8); C.rel(34); S.setNote(own, 3, 18, 0, 67); same('track 4, step 19'); C.press(62); C.press(50);
  const lock = (key, v, i, shift) => { if (shift) C.hold(48); C.hold(33); C.pots[i] = v << 6; C.go(9e6); C.rel(33); if (shift) C.rel(48); const [x] = S.LOCK.find(([, k]) => k === key); own[S.stepAt(0, 1) + S.LOCKS + x] = v; same(`lock ${key}`); };
  lock('cutoff', 90, 5); lock('p1', 70, 0); lock('rate', 50, 4); lock('pan', 20, 6, true);
});

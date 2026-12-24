// V-Synth GT, demo mode: the unit as its OS answers (tests/roland-vsynthgt-emu.test.js compares the two): the identity
// reply, an RQ1 over a range answered with every block inside it in address order, a DT1 stored in its area. The patch
// number in the setup loads the patch and its two tones, a part's tone number in the temporary patch loads the tone.

import { dt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import {
  MODEL, SETUP, TEMP_PATCH, TEMP_TONE, SPAN, PATCHES, TONES, userPatch, userTone, toneBuilt, patchBuilt, sysBuilt, sysDefaults,
} from './roland-vsynthgt-core.js';
import { initTone, initPatch, setName } from './roland-vsynthgt-init.js';

export const IDENTITY = [0x41, 0x21, 0x02, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00];
const partAt = (i) => patchBuilt.parts.find((p) => p.key === `p${i}`);
export const MAX_MESSAGE = 0x200;

export function simulate() {
  const sys = sysDefaults(), temp = { patch: initPatch(), tones: [initTone(), initTone()] };
  const patches = new Map(), tones = new Map();
  const user = (map, n, init, name) => { if (!map.has(n)) map.set(n, setName(init(), n < 8 ? `${name} ${n + 1}` : `INIT ${name === 'Demo' ? 'PATCH' : 'TONE'}`)); return map.get(n); };
  const patch = (n) => { const fresh = !patches.has(n), d = user(patches, n, initPatch, 'Demo'); if (fresh && n < 8) { d[partAt(0).offset + 3] = n; d[partAt(1).offset + 3] = n + 8; } return d; };
  const tone = (n) => user(tones, n, initTone, 'Demo tone');
  const loadTone = (i) => { const o = partAt(i).offset, [msb, lsb, pc] = temp.patch.slice(o + 1, o + 4), n = lsb * 128 + pc; if (msb === 87 && n < TONES) temp.tones[i] = Uint8Array.from(tone(n)); };
  const loadPatch = () => { const n = sys[1] * 128 + sys[2]; if (sys[0] !== 87 || n >= PATCHES) return; temp.patch = Uint8Array.from(patch(n)); loadTone(0); loadTone(1); };
  const sorted = (built) => [...built.parts].sort((x, y) => x.at - y.at);
  const areas = [
    { first: 0, count: 1, span: 0x40000000, parts: sorted(sysBuilt), get: () => sys },
    { first: TEMP_TONE, count: 2, span: SPAN, parts: sorted(toneBuilt), get: (n) => temp.tones[n] },
    { first: userTone(0), count: TONES, span: SPAN, parts: sorted(toneBuilt), get: tone },
    { first: TEMP_PATCH, count: 1, span: SPAN, parts: sorted(patchBuilt), get: () => temp.patch },
    { first: userPatch(0), count: PATCHES, span: SPAN, parts: sorted(patchBuilt), get: patch },
  ];
  /** The blocks that hold addresses a .. a + n - 1: [address, bytes, offset, size]. */
  function* blocks(a, n) {
    const end = a + n;
    for (const { first, count, span, parts, get } of areas) {
      for (let k = Math.max(0, Math.floor((a - first) / span)); k < count && first + k * span < end; k++) {
        for (const p of parts) { const at = first + k * span + p.at; if (at < end && at + p.size > a) yield [at, get(k), p.offset, p.size]; }
      }
    }
  }
  return {
    handle(d) {
      if (d[0] !== 0xf0) return null;
      const mine = d[2] === 0x10 || d[2] === 0x7f;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return mine ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, ...IDENTITY, 0xf7]] : [];
      if (d[1] !== 0x41 || !mine || MODEL.some((b, i) => d[3 + i] !== b)) return [];
      if (d[6] === 0x11) {
        const a = addrToInt(Array.from(d.slice(7, 11))), n = addrToInt(Array.from(d.slice(11, 15))), out = [];
        for (const [at, bytes, offset, size] of blocks(a, n)) {
          const from = Math.max(a, at), to = Math.min(a + n, at + size);
          out.push(dt1(MODEL, 0x10, intToAddr(from), Array.from(bytes.subarray(offset + from - at, offset + to - at))));
        }
        return out;
      }
      // a DT1 stays in the block it starts in; the OS stores it whatever its checksum says, and takes 512 bytes at most
      if (d[6] !== 0x12 || d.length > MAX_MESSAGE || d.length < 14) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), data = d.slice(11, d.length - 2), hits = (at, n) => a < at + n && a + data.length > at;
      for (const [at, bytes, offset, size] of blocks(a, 1)) for (let i = 0; i < data.length && a + i < at + size; i++) bytes[offset + a + i - at] = data[i];
      if (hits(SETUP, 3)) loadPatch();
      for (const i of [0, 1]) if (hits(TEMP_PATCH + partAt(i).at + 1, 3)) loadTone(i);
      return [];
    },
  };
}

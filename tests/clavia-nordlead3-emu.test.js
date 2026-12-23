// The Nord Lead 3 editor's data against the unit's own OS 1.20 in the board emulator (tools/clavia/nl3-lab.mjs).
// Skipped without the firmware file.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/clavia-nordlead3-data.js';

const lab = await import('../tools/clavia/nl3-lab.mjs').catch(() => null);
const skip = !lab?.haveOs?.();
const hash = (n) => { let x = n + 1; return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 8; }; };
export function randomProgram(seed) {
  const r = hash(seed), d = D.initProgram();
  for (let i = 0; i < 104; i++) d[i] = r() % (D.MAX[i] + 1);
  for (let i = 104; i < 208; i++) d[i] = r();
  d[D.CHORD] = 1 + r() % 15; for (let i = 0; i < 24; i++) d[D.NOTES + i] = r();
  d[D.CATEGORY] = r() % 15;
  return D.clean(D.withName(d, D.NAME, `Sound ${seed}`));
}
const diff = (a, b) => [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', ');
/** A message as an older OS would have written it: only the version changes (and the sum). */
function aged(m, v) {
  const b = m.slice(41, -1).map((x) => x.toString(2).padStart(7, '0')).join(''), n = b.length >> 3;
  let s = v.toString(2).padStart(16, '0') + b.slice(16, (n - 1) * 8), t = 0; for (let i = 0; i < n - 1; i++) t += parseInt(s.slice(i * 8, i * 8 + 8), 2);
  s = (s + (t & 255).toString(2).padStart(8, '0') + '000000').slice(0, b.length);
  const o = m.slice(); o[39] = v >> 7; o[40] = v & 127; for (let i = 0; i * 7 < s.length; i++) o[41 + i] = parseInt(s.slice(i * 7, i * 7 + 7), 2); return o;
}

test('programs, controllers, performances and older versions agree with the OS', { skip }, async (t) => {
  const l = await lab.Lab3.open();
  const back = (slot = 0) => l.ask(D.ask(0x7f, 0x30, slot), 4e5);
  await t.test('a program comes back as it was sent', () => {
    for (let k = 0; k < 24; k++) { const d = randomProgram(k); l.ask(D.encodeProgram(3, 0x20, k & 3, 0, d), 2e5); const r = back(k & 3); assert.ok(D.isProgram(r)); assert.equal(diff(d, D.decodeProgram(r)), ''); assert.deepEqual(D.encodeProgram(0x7f, 0x20, k & 3, r[6], d), r); }
  });
  await t.test('sounds of OS 1.02 to 1.17 are converted as the unit does it', () => {
    for (let v = 102; v < 120; v++) for (let k = 0; k < 3; k++) { const d = randomProgram(v * 5 + k); if (!k) d[94] = 0; const m = aged(D.encodeProgram(3, 0x20, 0, 0, d), v); l.ask(m, 1e6); assert.equal(diff(D.decodeProgram(m), D.decodeProgram(back())), '', `version ${v}`); }
  });
  await t.test('every controller sets its parameter to every value', () => {
    const d = randomProgram(7); l.ask(D.encodeProgram(3, 0x20, 0, 0, d), 2e5); const ch = 0;
    for (const p of Object.keys(D.CC_OF).map(Number)) {
      const top = D.MAX[p]; const vals = top < 12 ? D.range(top + 1) : top === 127 ? [0, 127] : [0, 1, 31, 48, 50, top - 1, top];
      const want = D.decodeProgram(back()); if (p === 73 || p === 83) { want[81] = p === 83 ? 1 : 0; }
      for (const v of vals) { want[p] = v; const [cc, x] = D.controllerFor(p, want); l.b.midiIn.push(0xb0 | ch, cc, x); l.settle(1e5); const got = D.decodeProgram(back()); assert.equal(diff(want, got), '', `parameter ${p} = ${v} (controller ${cc} = ${x})`); }
      if (top < 127) { const cc = D.CC_OF[p]; for (const x of [42, 43, 64, 100]) { l.b.midiIn.push(0xb0 | ch, cc, x); l.settle(1e5); D.applyController(want, cc, x); assert.equal(diff(want, D.decodeProgram(back())), '', `controller ${cc} = ${x}`); } }
    }
  });
  await t.test('a performance comes back as it was sent, also from older versions', () => {
    l.touch('112:9:5'); l.settle(1e6);
    const ask = () => l.ask(D.ask(0x7f, 0x38), 8e5);
    for (let k = 0; k < 8; k++) {
      const p = D.initPerf(), r = hash(k); for (const [i, n] of [[0, 16], [1, 4], [2, 17], [3, 17], [4, 17], [5, 17], [6, 6], [7, 6], [8, 6], [9, 6], [10, 128], [11, 2], [12, 16], [13, 16], [14, 16], [15, 8], [16, 128], [21, 8], [22, 128], [23, 3], [24, 2], [25, 2], [36, 13], [37, 16], [38, 25], [39, 25]]) p[i] = r() % n;
      for (let s = 0; s < 4; s++) p.set(randomProgram(k * 4 + s), D.PERF_SOUND + s * D.SIZE);
      const d = D.withName(p, D.PERF_NAME, `Perf ${k}`); const v = [120, 118, 116, 113, 111, 108, 104, 102][k];
      const m = aged(D.encodePerf(3, 0x28, 0, 0, d), v); l.ask(m, 1e6); const got = ask(); assert.ok(D.isPerf(got)); assert.equal(diff(D.decodePerf(m), D.decodePerf(got)), '', `version ${v}`);
    }
  });
});

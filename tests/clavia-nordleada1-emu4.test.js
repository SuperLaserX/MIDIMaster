// Fourth part of clavia-nordleada1-emu.test.js: sounds of the older formats 0-6, against the unit's OS 1.36, run in Unicorn (tools/clavia/nla1_emu.py). Skipped without
// the unpacked firmware or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { D } from '../js/devices/defs/clavia-nordleada1-data.js';
import { step } from './helpers/random.js';

const EMU = 'tools/clavia/nla1_emu.py';
const ok = fs.existsSync('re/clavia/newer/img/Nord_Lead_A1_v1.36_main_CODE.bin') && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const range = (n) => Array.from({ length: n }, (_, i) => i);
let proc; const waiting = [];
const next = () => new Promise((r) => { waiting.push((l) => r(JSON.parse(l))); });
const call = (q) => { const p = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); return p; };
const list = (m) => (Array.isArray(m[0]) ? m : [m]);
const send = async (m, t = 4) => (await call({ m: list(m), t })).out;
const ask = async (m, t = 4) => { const r = await send(m, t); assert.equal(r.length, 1, 'one answer'); return r[0]; };
const edit = async (s) => D.decodeProgram(await ask(D.ask(1, s)));
before(async () => { if (!ok) return; proc = spawn('python', ['-I', EMU], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l)); await next(); });
after(() => { proc?.stdin.end(); });

let seed = 41; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const same = (a, b, what) => assert.equal([...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', '), '', what);

test('sounds of older versions become what the unit makes of them', opt, async () => {
  const bits = (n, v) => v.toString(2).padStart(n, '0').split('').map(Number), septets = (s) => { const o = []; for (let i = 0; i < s.length; i += 7) o.push(parseInt([...s.slice(i, i + 7), 0, 0, 0, 0, 0, 0].slice(0, 7).join(''), 2)); return o; };
  const seal = (m) => { const b = m.slice(0, -2); let r = 0xffff; for (const x of b) { r ^= x << 8; for (let i = 0; i < 8; i++) r = r & 0x8000 ? ((r << 1) ^ 0x1021) & 0xffff : (r << 1) & 0xffff; } return [...b, r >> 9, 0xf7]; };
  let n = 0;
  for (let v = 0; v < 7; v++) for (let k = 0; k < 14; k++) {
    // raw bits, reserved ones too, as the older formats kept values there; list fields within their range
    const s = range(760).map(() => rnd(2)); for (const [at, w, top] of [[0, 3, 5], [3, 2, 3], [30, 3, 5], [145, 3, 7], [WAVE, 7, v ? 55 : 60], [148, 7, v > 3 ? 103 : v ? 102 : 94], [593, 3, 6]]) s.splice(at, w, ...bits(w, rnd(top)));
    if (k & 1) s.splice(148, 7, ...bits(7, k & 2 ? 0 : 1)); if (k % 3 === 0) s.splice(593, 3, 0, 1, 1);
    const m = D.encodeStored(3, k, D.initProgram()), raw = seal([...m.slice(0, 43), ...septets([...bits(16, v), ...s.slice(0, 752)]), 0, 0]);
    assert.equal(raw.length, m.length);
    await send(raw, 6); await send([[0xb0, 119, 0], [0xb0, 32, 3], [0xc0, k]], 60);
    const unit = await edit(0), mine = D.decodeProgram(raw); same(mine, D.clean(unit), `format ${v}, ${k}`); n++;
  }
  assert.equal(n, 98);
});
const WAVE = 155;

// Arturia MiniFreak: the editor's messages and texts against the unit's own OS 5.0.1, run in tools/arturia/mnf_emu.py.
// Skips without the update file or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/arturia-minifreak.js';
import * as P from '../js/devices/defs/arturia-minifreak-params.js';
import { OSC1, OSC2, FX } from '../js/devices/defs/arturia-minifreak-data.js';

const FW = 'z:/firmwares/Arturia/MiniFreak/minifreak__5_0_1.mnf';
const EMU = 'tools/arturia/mnf_emu.py';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const sound = def.objects.find((o) => o.key === 'sound');
let proc; const waiting = [];
const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(r.error)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
before(() => { if (!ok) return; proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l)); });
after(() => { proc?.stdin.end(); });

let seed = 77; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Random panel choices in the data, and the same for the emulator. */
function choices(d) {
  const a = (k, n) => (d[P.AT[k]] = rnd(n));
  const fx = [1, 2, 3].map((n) => { const t = a(`fx${n}`, FX.length); const subs = FX[t][1].length; return [t, a(`fx${n}p`, subs || 1), subs || 1]; });
  return { osc1: a('osc1', OSC1.length), osc2: a('osc2', OSC2.length), fx, lfo1: a('lfo1', 2), lfo2: a('lfo2', 2), glide: a('glideSync', 2) ? 5 : 0, cyc: a('cyc', 3), cycSync: a('cycSync', 2) };
}

test('every control change sets the parameter the editor shows it as, with the value sent', opt, async () => {
  const d = sound.init(); const items = []; const want = [];
  for (const v of [0, 1, 63, 64, 90, 127]) for (const sync of [0, 1]) {
    const st = { lfo1: sync, lfo2: 1 - sync };
    for (const [key, , , [g, id]] of P.CONTROLS) {
      const p = P.PARAMS.find((x) => x.key === key); d[p.offset] = v;
      const m = sound.sendParam(p, v, d, { channel: 0 });
      items.push([m[1], m[2], st]);
      const raw = v * 0x102 + (v >> 6); const both = ['tune1', 'tune2', 'envamt'].includes(key);
      want.push([[g, id + ((key === 'lfo1rate' && st.lfo1) || (key === 'lfo2rate' && st.lfo2) ? 1 : 0), both ? Math.max(-32767, Math.min(32767, (raw - 0x4000) * 2)) : raw]]);
    }
  }
  assert.deepEqual((await call({ op: 'cc', items })).sets, want);
});

test('nothing else among the control changes sets a parameter', opt, async () => {
  const known = new Set([...P.BY_CC.keys(), 1, 64, 120, 123]); // mod wheel, sustain, sound off, notes off
  const others = Array.from({ length: 128 }, (_, i) => i).filter((i) => !known.has(i));
  assert.deepEqual((await call({ op: 'cc', items: others.map((i) => [i, 100, {}]) })).sets, others.map(() => []));
});

test('names and values as on the display, with the choices made on the unit', opt, async () => {
  const items = []; const want = [];
  const keys = P.CONTROLS.map((c) => c[0]).filter((k) => !['macro1', 'macro2', 'gate', 'spice', 'volume'].includes(k)); // these show no number
  for (let round = 0; round < 60; round++) {
    const d = sound.init(); const st = choices(d);
    for (const k of keys) { const v = rnd(128); d[P.AT[k]] = v; items.push([k, v, st]); const [label, table] = P.shown(d, k); want.push([label, P.textOf(table, v)]); }
  }
  const { texts } = await call({ op: 'text', items });
  texts.forEach(([label, value], i) => {
    const [wl, wv] = want[i]; const at = JSON.stringify(items[i]);
    const l = label.replace(/ :$/, '').replace(/^LFO(\d) Sync$/, 'LFO$1 Rate');
    if (wl.includes(' / ')) { assert.ok(wl.split(' / ').includes(l), at); assert.equal(`${value} ${l}`, wv, at); return; }
    assert.equal(l, wl.replace(/ :$/, ''), at); assert.equal(value, wv.replace(/ (left|right)$/, ''), at);
  });
});

test('the types and presets on the unit', opt, async () => {
  const n = await call({ op: 'names' });
  assert.deepEqual([n.osc1, n.osc2, n.fx], [OSC1, OSC2, FX].map((t) => t.map((x) => x[0])));
  assert.deepEqual(n.presets.map((l) => l.filter(Boolean)), FX.map((x) => x[1]));
});

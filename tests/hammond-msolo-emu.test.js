// The Hammond M-solo editor against the unit's own program: its controller handler runs in an emulator (tools/hammond/msolo_messages.py).
// Skipped without the program or without unicorn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import def from '../js/devices/defs/hammond-msolo.js';

const { table, ROWS, TYPES } = def._test, page = def.objects[0], ctx = { channel: 0 };
/** Where the program keeps each setting: [group, index] in its table of parameters, and what it stores for a value of the editor. */
const same = (v) => v, onOff = (v) => Number(v > 63), from64 = (v) => v - 64, PLACE = {
  type: [7, 0, same], octave: [3, 0, from64], transpose: [53, 1, from64], expression: [66, 0, null],
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`d${i}`, [16, i, same]])), ...Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`e${i}`, [7, 14 + i, same]])),
  'p.on': [8, 0, onOff], 'p.third': [8, 1, onOff], 'p.fast': [8, 2, onOff], 'p.soft': [8, 3, onOff], 'v.on': [9, 4, onOff], 'v.mode': [9, 6, same],
  'e.attack': [7, 21, same], 'e.release': [7, 22, same], 's.wave': [19, 16, same], 's.pitch': [19, 18, same], 's.cutoff': [19, 29, same], 's.reso': [19, 30, same], 's.eg': [19, 32, (v) => 64 + (v >> 1)],
  's.fa': [19, 42, same], 's.fd': [19, 43, same], 's.aa': [19, 46, same], 's.ad': [19, 47, same], 's.ar': [19, 49, same],
  'l.bypass': [9, 0, onOff], 'l.stop': [9, 1, onOff], 'l.fast': [9, 2, onOff], 'm.on': [11, 0, onOff], 'm.level': [11, 2, same], 'r.on': [2, 0, onOff], 'r.level': [2, 2, same],
  'k.click': [82, 0, same], 'k.leakage': [82, 1, same], 'k.vmc': [82, 2, same],
};
const message = (p, v) => { const d = table.init(); table.set(d, p.key, v); return p.send(v, ctx, d); };

async function start() {
  const py = spawn(process.platform === 'win32' ? 'python' : 'python3', ['tools/hammond/msolo_messages.py'], { stdio: ['pipe', 'pipe', 'ignore'] });
  py.on('error', () => {}); py.stdin.on('error', () => {});
  const lines = readline.createInterface({ input: py.stdout })[Symbol.asyncIterator](), first = await lines.next().catch(() => ({ done: true }));
  if (first.done) return null;
  const ask = async (q) => { py.stdin.write(`${JSON.stringify(q)}\n`); const r = JSON.parse((await lines.next()).value); assert.ok(!r.err, `${r.err}: ${JSON.stringify(q)}`); return r; };
  return { ask, cc: async (n, v) => (await ask({ cc: [n, v] })).set, midi: async (...q) => (await ask({ midi: q })).set, stop: () => py.kill() };
}
const at = (set, [g, i]) => set.filter(([a, b]) => a === g && b === i).map(([, , v]) => v);

test('M-solo: its own program takes every value as the editor shows it, and the editor reads every controller value as the program does', async (t) => {
  const unit = await start();
  if (!unit) { t.skip('no M-solo program here'); return; }
  try {
    const wrong = []; let sent = 0, read = 0;
    assert.deepEqual(ROWS.map((r) => r.key).filter((k) => !PLACE[k]), []);
    for (const p of table.params) {
      const place = PLACE[p.key], [lo, hi] = (await unit.ask({ limits: place.slice(0, 2) })).limits, shown = p.options ? p.options.map(([v]) => v) : null;
      const [min, max] = shown ? [shown[0], shown.at(-1)] : [p.min ?? 0, p.max ?? 127]; let last = -1;
      for (const v of shown ?? Array.from({ length: max - min + 1 }, (_, i) => min + i)) {
        const m = message(p, v); assert.equal(m.length, 1); const got = at(await unit.cc(m[0][1], m[0][2]), place); sent++;
        if (got.length !== 1 || got[0] < lo || got[0] > hi) wrong.push(`${p.key} ${v}: ${got} outside ${lo}-${hi}`);
        else if (place[2] ? got[0] !== place[2](v) : got[0] < last) wrong.push(`${p.key} ${v}: ${got}`);
        last = got[0];
      }
      // every raw value: what the page shows then is what the program keeps
      const cc = message(p, min)[0][1];
      for (let raw = 0; raw < 128 && place[2]; raw++) {
        const got = at(await unit.cc(cc, raw), place).filter((v) => v >= lo && v <= hi), d = page.receive([0xb0, cc, raw], table.init(), ctx), v = d ? table.value(d, p.key) : null; read++;
        if (got.length && (v === null || v === undefined || place[2](v) !== got[0])) wrong.push(`${p.key} raw ${raw}: program ${got[0]}, page ${v}`);
      }
    }
    assert.deepEqual(wrong.slice(0, 40), []); assert.ok(sent > 1500 && read > 4000, `${sent} ${read}`);
    assert.deepEqual([at(await unit.cc(11, 0), [66, 0]), at(await unit.cc(11, 127), [66, 0])], [[0], [32767]], 'expression, from nothing to all');
    // both MIDI ports (0Fh, 10h), with the settings the unit has from the factory
    const PATCH = [51, 2], select = page.actions.find((a) => /patch/i.test(a.label));
    for (const port of [15, 16]) {
      const offered = []; await select.run({ ctx, form: async (_t, [f]) => { offered.push(...f.options.map((o) => Number(o.value))); return null; } });
      assert.deepEqual(offered, [0, 1, 2, 127]);
      for (let n = 0; n < 128; n++) assert.deepEqual(await unit.midi(port, 5, 0, n), offered.includes(n) ? [[...PATCH, n === 127 ? 3 : n]] : [], `Program Change ${n}`);
      assert.deepEqual(await unit.midi(port, 5, 1, 0), [], 'another channel'); assert.deepEqual(await unit.midi(port, 4, 1, 12, 127), [], 'another channel');
      assert.equal(at(await unit.midi(port, 4, 0, 11, 100), [66, 0]).length, 1, 'expression is taken'); assert.deepEqual(await unit.midi(port, 9, 0, 7, 0, 0, 1, 0), [], 'no parameter messages on the MIDI ports');
    }
    // a new instrument type: the settings the program changes with it are the ones the page changes
    const back = Object.entries(PLACE);
    for (let type = 0; type < TYPES.length; type++) {
      const set = await unit.cc(72, type), before = table.init(); for (const p of table.params) if (p.key !== 'type') p.set(before, p.options ? p.options.at(-1)[0] : p.max ?? 127);
      const d = page.receive([0xb0, 72, type], before, ctx);
      for (const [key, place] of back) {
        const [v] = at(set, key === 'm.level' && type > 3 ? [13, 9] : place).slice(-1), now = table.value(d, key);
        if (key === 'expression') continue;
        if (v === undefined) assert.equal(now, table.value(before, key), `${TYPES[type]}: ${key} stays`);
        else if (key === 's.wave') assert.ok(now === null || now === undefined, 'no waveform: "?"');
        else assert.equal(place[2](now), v, `${TYPES[type]}: ${key}`);
      }
    }
  } finally { unit.stop(); }
});

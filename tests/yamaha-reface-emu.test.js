// Yamaha reface CS and reface DX: the editors and their simulators against the units' own program (OS 1.30), run by
// tools/yamaha/reface_emu.py. Skipped without the image in re/ or without Python's unicorn module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import cs from '../js/devices/defs/yamaha-reface-cs.js';
import dx from '../js/devices/defs/yamaha-reface-dx.js';
import * as R from '../js/devices/defs/yamaha-reface-common.js';
import * as C from '../js/devices/defs/yamaha-reface-cs-tone.js';
import * as V from '../js/devices/defs/yamaha-reface-dx-voice.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const IMAGE = at('re/yamaha/reface/csdx.bin'), TOOL = at('tools/yamaha/reface_emu.py');
const ready = existsSync(IMAGE) && existsSync(TOOL) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
const skip = ready ? false : 'needs re/yamaha/reface/csdx.bin and Python with unicorn';
const ctx = { deviceId: 0, channel: 0, data: {} };
const hex = (m) => Buffer.from(m).toString('hex');
/** The octave lever of the CS is not read here (no panel): its byte is left out of a sound. */
const seen = (m) => { const p = R.parse(m); return p?.model === 3 && p.at[0] === 0x30 && p.kind === 'bulk' && p.ok ? hex([...m.slice(0, 12), 0, ...m.slice(13, -2)]) : hex(m); };

/** Every message into the unit's program: the answers of each, as lists of messages. */
function run(model, msgs) {
  const r = spawnSync('python', [TOOL, IMAGE, model], { input: `${msgs.map((m) => `m ${hex(m)}`).join('\n')}\n`, maxBuffer: 1 << 28, encoding: 'utf8' });
  const lines = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, msgs.length, r.stderr);
  return lines.map((l, i) => { assert.equal(l.error, undefined, `${hex(msgs[i])}: ${l.error}`); return split(Buffer.from(l.out, 'hex')); });
}
function split(b) { const out = []; let s = 0; b.forEach((v, i) => { if (v === 0xf7) { out.push(Array.from(b.subarray(s, i + 1))); s = i + 1; } }); return out; }
let seed = Number(process.env.REFACE_SEED) || 7; // other random values: REFACE_SEED=8, 9...
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };

const reads = { CS: [R.bulkRequest(3, R.SYSTEM_AT), R.soundRequest(3, R.EDIT)], DX: [R.bulkRequest(5, R.SYSTEM_AT), R.soundRequest(5, R.EDIT)] };

for (const [model, def, key, main] of [['CS', cs, 'tone', (s) => s.tone], ['DX', dx, 'voice', (s) => s.edit]]) {
  test(`reface ${model}: every control of the page arrives in the unit's program`, { skip }, () => {
    const id = model === 'CS' ? 3 : 5, msgs = [], want = [];
    const start = key === 'tone' ? C.toneMessages(C.toneInit(), ctx) : V.voiceMessages(V.init(), ctx);
    msgs.push(...start);
    for (const o of def.objects) {
      const d = o.init();
      if (o.key === 'system') msgs.push(...R.systemMessages(id, d, ctx));
      for (const p of o.params) {
        if (p.readOnly) continue;
        const values = p.options ? p.options.map(([v]) => v) : [p.min, p.max, Math.floor((p.min + p.max) / 2)];
        for (const v of values) {
          writeParam(d, p, v);
          msgs.push(p.send ? p.send(v, { ...ctx, data: { [o.key]: d } }, d) : o.sendParam(p, v, d, ctx));
          want.push([msgs.length, o, p, v]);
          msgs.push(o.key === 'system' ? reads[model][0] : reads[model][1]);
        }
      }
    }
    const got = run(model, msgs);
    for (const [i, o, p, v] of want) assert.equal(readParam(o.fromSyx(got[i]), p), v, `${o.key} ${p.key} = ${v}`);
    assert.ok(want.length > 40);
  });

  test(`reface ${model}: the simulator answers as the unit's program does, right and wrong messages mixed`, { skip }, () => {
    const id = model === 'CS' ? 3 : 5, sim = def.simulate(), msgs = [];
    const both = (m) => msgs.push(Array.from(m));
    // the same start: the sound, every memory and the settings
    if (id === 3) C.toneMessages(sim.tone, ctx).forEach(both);
    else { sim.voices.forEach((v, n) => V.voiceMessages(v, ctx, n).forEach(both)); V.voiceMessages(sim.edit, ctx).forEach(both); }
    R.systemMessages(id, sim.system, ctx).forEach(both);
    both([0xf0, 0x7e, 0, 6, 1, 0xf7]); both([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
    const params = def.objects.flatMap((o) => o.params.filter((p) => !p.get).map((p) => (o.key === 'system' ? [0, 0, p.offset] : id === 3 ? [0x30, 0, p.offset] : V.placeOf(p.offset)[0])));
    for (let i = 0; i < 1500; i++) {
      const k = rnd(20), place = params[rnd(params.length)];
      if (k < 9) both(R.change(id, place, [rnd(128)], ctx));
      else if (k < 11) both([0xb0 | rnd(16), [1, 7, 17, 18, 19, 20, 71, 74, 78, 80, 82, 85, 86, 87, 88, 89, 90, 102, 105, 112, 119][rnd(21)], rnd(128)]);
      else if (k === 11) both([0xc0 | rnd(16), rnd(40)]);
      else if (k === 12) { const m = R.change(id, place, [rnd(128)], ctx); m[[1, 3, 4, 5][rnd(4)]] ^= 1 << rnd(7); both(m); } // a wrong head
      else if (k === 13) { const m = R.bulk(id, [0, 0, 0], Array.from(sim.system, (v, n) => (n < 2 ? v : rnd(3))), ctx); if (rnd(2)) m[m.length - 2] ^= 1; both(m); } // a right or a wrong sum
      else if (k === 14 && id === 5) { const v = V.legal(Uint8Array.from({ length: V.SIZE }, () => rnd(128))); V.voiceMessages(v, ctx, rnd(3) ? rnd(32) : null).forEach(both); }
      else if (k === 14) C.toneMessages(Uint8Array.from({ length: C.SIZE }, (_, n) => (n === 1 ? 64 : rnd(128))), ctx).forEach(both);
      else both(reads[model][rnd(2)]);
    }
    if (id === 5) for (let n = 0; n < 32; n++) both(R.soundRequest(5, [0, n], ctx));
    reads[model].forEach(both);
    const got = run(model, msgs);
    let answers = 0;
    msgs.forEach((m, i) => {
      const want = sim.handle(m).map(seen);
      answers += want.length;
      assert.deepEqual(got[i].map(seen), want, `message ${i} ${hex(m)}\nbefore: ${msgs.slice(Math.max(0, i - 6), i).map(hex).join('\n')}`);
    });
    assert.ok(answers > 400);
  });
}

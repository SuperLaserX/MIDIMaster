// The PSR-230 editor against the unit's own program in an emulator (tools/yamaha/psr230_emu.mjs): what its main processor passes on to the sound
// processor for each setting. Skipped without the image.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as U } from '../js/devices/defs/yamaha-psr230.js';
import { Psr230, haveRom } from '../tools/yamaha/psr230_emu.mjs';

const opt = haveRom() ? {} : { skip: 'no firmware image' }, ctx = { channel: 0 }, param = (o, key) => o.params.find((p) => p.key === key), ADDRESS = { '63.85': 0, 'f5.1': 4 }; let u;
/** The stream to the sound processor: [channel, 'cc7', value], [channel, 'voice', program, bank], [null, 'volume' ...]. */
function decode(l) {
  const out = []; let set = 0; const bank = {};
  for (let i = 0; i < l.length;) {
    const b = l[i], c = b & 15, k = b >> 4;
    if (b === 0xa0) { set = ADDRESS[`${l[i + 2].toString(16)}.${l[i + 3].toString(16)}`]; assert.notEqual(set, undefined); i += 4; } else if (k === 3) { if (l[i + 1] === 0) bank[c] = l[i + 2]; out.push([c, `cc${l[i + 1]}`, l[i + 2]]); i += 3; }
    else if (k === 5) { out.push([c, 'voice', l[i + 1], bank[c] ?? 0, set]); i += 2; } else if (b === 0x80) { out.push([l[i + 2] & 15, 'set', l[i + 1]]); i += 3; } else if (b === 0x83 || b === 0x84) { out.push([null, b === 0x83 ? 'volume' : 'tuning', l[i + 1]]); i += 3; }
    else if (b === 0x86) i += 3; else assert.fail(`byte ${b.toString(16)} at ${i}`);
  }
  return out;
}
const put = (o, key, v, ms = 40) => { u.toSub = []; for (const m of param(o, key).send(v, ctx)) u.midiIn.push(...m); u.ms(ms); return u.toSub; };

test('PSR-230: every voice of the list, on two channels', opt, () => {
  u = new Psr230(8000); for (const [v] of U.list) for (const c of [0, 12]) {
    const l = decode(put(U.channels, `voice${c}`, v, 25)), panel = v >= 1 << 21, last = l.filter((x) => x[1] === 'voice').at(-1); assert.deepEqual(last, [c, 'voice', v & 127, panel ? ((v & 127) === 99 ? 127 : 0) : v >> 14, panel ? 4 : 0]);
    assert.ok(l.some((x) => x[1] === 'set' && x[2] === (panel ? 4 : 0)));
  }
});

test('PSR-230: the other settings of every channel', opt, () => {
  const CC = { volume: 7, expression: 11, pan: 10, reverb: 91 }, RPN = { bend: 0, fine: 1, coarse: 2 };
  for (const r of U.rows.filter((x) => x.what !== 'voice')) for (const v of [r.min ?? 0, r.max ?? 127]) {
    const l = decode(put(U.channels, r.key, v, 20)), k = r.key.replace(/\d+$/, ''); assert.ok(l.every((x) => x[0] === r.c));
    if (CC[k]) assert.deepEqual(l, [[r.c, `cc${CC[k]}`, v]]); else { assert.ok(l.some((x) => x[1] === 'cc100' && x[2] === RPN[k])); assert.ok(l.some((x) => x[1] === 'cc6' && x[2] === v)); }
  }
});

test('PSR-230: reverb types, volume and tuning', opt, () => {
  const seen = new Set(); for (const [v] of param(U.effects, 'reverb').options.filter(([x]) => x !== 0xffffff)) { put(U.effects, 'reverb', 0, 700); const l = put(U.effects, 'reverb', v, 700); seen.add(Buffer.from(l).toString('hex')); } assert.equal(seen.size, 9);
  const ends = [28, 128, 228].map((v) => decode(put(U.effects, 'tuning', v)).at(-1)); assert.deepEqual(ends, [[null, 'tuning', 0], [null, 'tuning', 64], [null, 'tuning', 128]]); assert.deepEqual(decode(put(U.effects, 'volume', 77)), [[null, 'volume', 77]]);
});

test('PSR-230: "GM on" and Disk Orchestra set the voices of all channels', opt, () => {
  const run = (i) => { u.toSub = []; U.channels.actions[i].run({ data: U.channels.init(), send: (m) => u.midiIn.push(...m), setData() {} }); u.ms(200); return decode(u.toSub).filter((x) => x[1] === 'set').map((x) => `${x[0]}:${x[2]}`); };
  assert.deepEqual(run(1), Array.from({ length: 16 }, (_, c) => `${c}:2`)); assert.deepEqual(run(0), Array.from({ length: 16 }, (_, c) => `${c}:0`));
});

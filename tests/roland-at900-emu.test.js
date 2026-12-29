// Roland Atelier AT-900 against its own OS (tests/helpers/atelier-emu.js): the sound board that gets what comes in at MIDI IN, and the main
// computer, which hands the messages to that board. Skipped without the OS files or tools/. About three minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-at900.js';
import { EFFECTS, MIDI_TONES } from '../js/devices/defs/roland-at900-data.js';
import { atelierTests } from './helpers/atelier-emu.js';

await atelierTests({
  file: 'at900.mjs', def, T, EFFECTS, MIDI_TONES, named: 15,
  model: [0, 0x13], start: T.resetMessages, // (the board's own number; its master pan is 0 until a message sets it)
  at: { PART: 0x0c60beba, SYS: { 0: 0x0c60bf54, 4: 0x0c60bf56, 5: 0x0c60bf57, 6: 0x0c60bf58 }, RESERVE: 0x0c60bf2f, FX: 0x0c60bf3f, DRUM_MAPS: [0x0c60ffc0, 0x0c60fab4], EFFECT: 0x0c60bed5, NAMES: [0x0c2f6c64, 0x0c2f8b68] },
});

const TOOL = new URL('../tools/roland/atelier/main.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
test('the main computer answers the identity request and hands on what the editor sends as it is', tool?.haveFiles() ? {} : { skip: 'the organ\'s OS files or tools/ are not here' }, () => {
  const u = tool.unit(), ctx = { deviceId: 0x10 }, hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), all = [];
  assert.deepEqual(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 1e7).out.map(hex), [hex([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...T.ANSWER.family, ...T.ANSWER.model, 1, 1, 0, 0, 0xf7])]);
  for (const o of def.objects.filter((x) => x.key !== 'keys')) { // (the Keyboards page is for MODE 2)
    const m = list(o.sendAll.build(o.init(), ctx)); all.push(...m.filter((_, i) => i < 6 || i % 40 === 0)); }
  for (const m of [...all.map((x) => Array.from(x)), [0x9f, 60, 100], [0xe9, 0, 80], [0xb4, 7, 90]]) {
    const got = u.send(m, 3e6).boards.map(([b, x]) => `${b} ${hex(x)}`);
    if (m[0] >> 4 === 0xb && [0, 32].includes(m[1])) assert.deepEqual(got, []); // bank select waits for the program change
    else assert.equal(got.at(-1), `1 ${hex(m)}`);
  }
});

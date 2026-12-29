// The PPG editors against the units' own OS (V6 and V8) in the emulator. Skipped without the firmware archives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { have } from '../tools/ppg/emu.mjs';
import { run } from '../tools/ppg/check.mjs';

test('PPG Wave: dumps, pages, knobs and restarts as the OS does them', { skip: have() ? false : 'no firmware archives' }, () => { assert.equal(run().length, 10); });

// The SX-240 editor against the unit's own programs in the emulator (tools/kawai/sx240_machine.mjs): the replacement
// master and slave programs, and Kawai's own master program. The short form of tools/kawai/check_sx240.mjs (its
// `quick` parts); the whole of it is run by hand, one part at a time. Skipped without the ROMs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tool = new URL('../tools/kawai/check_sx240.mjs', import.meta.url), board = new URL('../tools/kawai/sx240_machine.mjs', import.meta.url);
const M = fs.existsSync(board) ? await import(board.href) : null;
const have = !!M?.haveRom();
const C = have && fs.existsSync(tool) ? await import(tool.href) : null;
const opts = { skip: C ? false : 'no SX-240 ROMs here' };
const lines = [];
if (C) C.out.log = (l) => lines.push(l);
const run = async (part) => { lines.length = 0; const fails = await C.PARTS[part]({ quick: true }); assert.deepEqual(fails, [], lines.join('\n')); };

test('SX-240 replacement OS: every controller on channel A changes the upper sound as the editor says', opts, () => run('upper'));
test('SX-240 replacement OS: every controller on channel A + 1 changes the lower sound', opts, () => run('lower'));
test('SX-240 replacement OS: channel 16 with the lower sound on 1; program changes and the lower patch they name', opts, () => run('modes'));
test('SX-240 replacement OS: Store into all 48 patches, the name on the display, MEMORY PROTECT, the checksum', opts, () => run('store'));
test('SX-240 replacement OS: the panel\'s two dumps as the editor reads them, sequence messages in and out', opts, () => run('dump'));
test('SX-240 Kawai\'s own OS: SysEx and sound controllers change nothing, program changes load', { skip: C && M.haveRom('kawai') ? false : 'no Kawai ROM here' }, () => run('kawai'));
test('SX-240 replacement OS: the pauses the unit needs, and what it loses without them', opts, () => run('pace'));
test('SX-240 replacement OS: Store and the whole sound through the app\'s own sendOut and queue', opts, () => run('app'));

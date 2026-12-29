// The unit's own display shows what the editor shows, page by page (tests/helpers/kawai-es920.js). Skipped as kawai-es920-write-a-emu.test.js.
import { test } from 'node:test';
import { checkPages, skip } from './helpers/kawai-es920.js';

for (const n of [10, 11]) test(`es920: the unit shows the texts of the editor, settings ${n}`, { skip }, () => checkPages(n));

// The MB-10 editor's own messages through the unit's own program in an emulator (tools/creative/mb10/): needs the ROM under re/ (git-ignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/creative/mb10/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;
test('MB-10: start values, sounds, kits, 700 changes, Send all, demo unit', { skip: !T?.present() && 'no firmware here' }, () => {
  const l = T.run(); assert.deepEqual(l.filter((x) => x.r), []); assert.equal(l.length, 8);
});

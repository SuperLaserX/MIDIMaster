// The Voyetra Eight's editor against the unit's own programs, revision 3 and 4 (tools/voyetra/check.mjs). Skips without the firmware archives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../tools/voyetra/emu.mjs';
import * as C from '../tools/voyetra/check.mjs';

const skip = E.have() ? false : 'no firmware archives';
for (const rev of [4, 3]) {
  test(`revision ${rev}: programs, steps and edit buffers are stored and sent as the editor packs them`, { skip }, () => { assert.deepEqual(C.checkMessages(rev), []); });
  test(`revision ${rev}: a program is called by its buttons, a step sets programs, split key and trimmers`, { skip }, () => { assert.deepEqual(C.checkCalls(rev), []); assert.deepEqual(C.checkStep(rev), []); });
  test(`revision ${rev}: each button of the edit pages and of the panel changes the setting the editor names so`, { skip }, () => { assert.deepEqual(C.checkEditButtons(rev), []); assert.deepEqual(C.checkStepButtons(rev), []); });
}
test('revision 4: single changes, their fault with a stored program, velocity and pedals', { skip }, () => {
  assert.deepEqual(C.checkChanges(), { ok: 40, stored: true }); assert.ok(C.checkChanges(0).ok < 40); assert.deepEqual(C.changeOfStored(), [0]); assert.deepEqual(C.checkTouch(), []);
});

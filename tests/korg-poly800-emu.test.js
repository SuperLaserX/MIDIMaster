// The Poly-800 family's editor against the units' own programs in an 8085 emulator (tools/korg/poly800). Skipped without them (re/korg/poly800/w).
import { test } from 'node:test';
import assert from 'node:assert/strict';

let tool = null, board = null;
try { board = await import('../tools/korg/poly800/board.mjs'); tool = await import('../tools/korg/poly800/check.mjs'); } catch { /* not on this machine */ }
for (const kind of ['ii', 'mdk', 'ex']) {
  test(`${kind}: displays, limits, chord memory, sequence, settings, stores and Hear it`, { skip: !board?.have?.() }, async () => {
    const r = await tool.check(kind, { rounds: 40 });
    assert.deepEqual(r.notes, []); assert.equal(r.different, 0); assert.ok(r.displays > 1700 && r.limits >= 94 && r.stores === 6 && r.hears === 6); assert.deepEqual(r.said, []); assert.equal(r.omniAfterShown, false);
  });
}

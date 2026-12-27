// The SV-1 editor against the unit's own system program 1.3 (tools/korg/sv1/check.mjs has the checks). Skips without the image (it stays on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const at = new URL('../tools/korg/sv1/check.mjs', import.meta.url), here = fs.existsSync(at) && fs.existsSync(new URL('../re/korg/sv1/img/main.bin', import.meta.url)), C = here ? await import(at) : null, opt = { skip: !here };

test('every setting of every effect, the sound and the unit: the value sent is the value it gives back', opt, async () => { const r = await C.settings(3); assert.deepEqual(r.bad, []); assert.equal(r.settings, 314); assert.ok(r.n > 850, String(r.n)); });
test('another type of Total FX after a change is heard, with all of its settings', opt, async () => { assert.deepEqual(await C.totalType(), [0, 0, 0]); });
test('sounds and favorites stored by the slot list come back with every setting and the name', opt, async () => { const r = await C.store([7, 38]); assert.equal(r.at(-1).length, 2); for (const x of r.slice(0, -1)) { assert.ok(x.stored && x.name && x.place === x.n && x.all > 60); assert.deepEqual(x.differ, []); } });
test('a tuning curve of 88 keys stored as User #2 and read back', opt, async () => { const r = await C.curve(1); assert.ok(r.stored && r.same); assert.equal(r.name, 'Test curve'); assert.equal(r.no, 7); assert.equal(r.other[0], 2); });
test('another maker, channel or model in the header is ignored', opt, async () => { assert.deepEqual(await C.ignored(), [0, 0, 0, 0, 5]); });

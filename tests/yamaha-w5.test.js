// Yamaha W5 (js/devices/defs/yamaha-w5.js): the W7's editor under the W5's name; the same bytes both ways, no other unit's name on its pages. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import w5 from '../js/devices/defs/yamaha-w5.js';
import w7 from '../js/devices/defs/yamaha-w7.js';
import { diskOf } from '../js/devices/defs/yamaha-w7-disk-page.js';

const texts = (x, seen = new Set()) => (typeof x === 'string' ? [x] : !x || typeof x !== 'object' || ArrayBuffer.isView(x) || seen.has(x) ? [] : (seen.add(x), Object.values(x).flatMap((y) => texts(y, seen))));

test('the W5 has the W7\'s pages, settings and messages', () => {
  assert.equal(w5.fromDocs, true); assert.deepEqual(w5.identity, w7.identity);
  assert.deepEqual(w5.objects.map((o) => [o.key, o.size, o.params.map((p) => p.key)]), w7.objects.map((o) => [o.key, o.size, o.params.map((p) => p.key)]));
  const ctx = { deviceId: 2, channel: 0, data: {}, names: {} };
  w5.objects.forEach((o, i) => { const d = o.init(), m = o.toSyx(d, ctx); assert.deepEqual(m, w7.objects[i].toSyx(d, ctx), o.key); assert.deepEqual(o.fromSyx([m].flat(Array.isArray(m[0]) ? 1 : 0)), w7.objects[i].fromSyx([m].flat(Array.isArray(m[0]) ? 1 : 0)), o.key); });
  assert.equal(w5.fullDump.length, w7.fullDump.length); assert.ok(w5.recognise(Uint8Array.from(w7.objects[0].toSyx(w7.objects[0].init(), ctx))), 'sounds go from one to the other');
});

test('its pages name the W5, the W7\'s pages the W7', () => {
  const own = (def) => texts({ objects: def.objects, unitSetup: def.unitSetup, files: def.files, pages: def.pages });
  assert.deepEqual(own(w5).filter((t) => /W7/.test(t)), []); assert.deepEqual(own(w7).filter((t) => /W5/.test(t)), []);
  assert.deepEqual(w5.objects.map((o) => o.sendAll?.label).filter(Boolean), Array(4).fill('Send to W5'));
  assert.equal(diskOf('W5').diskFile.kind, w7.files[0].kind, 'the same files');
});

test('a voice, the song and the system come from the simulated unit', async () => {
  const sim = w5.simulate(), ctx = { deviceId: 0, channel: 0, data: {} };
  const g = { objectData: ctx.data, client: { request: async (b, { match }) => { const r = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x)).find((x) => match(null, x)); if (!r) throw new Error('No answer'); return { raw: r }; } } };
  for (const key of ['voice', 'multi', 'system']) { const o = w5.objects.find((x) => x.key === key), d = await o.fetch({ g, ctx }); assert.equal(d.length, o.size); if (o.name) assert.ok(o.name(d).trim(), key); }
});

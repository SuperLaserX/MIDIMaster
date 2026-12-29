// Pioneer DJ DJS-1000: the controller list of its manual on the 16 channels, "?", both tables in the demo unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { SETTINGS, TRACK_ROWS, MIX_ROWS } from '../js/devices/defs/pioneer-dj-djs-1000.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { param } from './helpers/cc-unknown.js';

const [mixer, tracks] = def.objects, ctx = { channel: 5 };
test('the controllers of the manual, on every channel once', () => {
  const list = [7, 10, 14, 15, 16, 17, 18, 20, 21, 22, 23, 26, 27, 28, 29, 46, 47, 48, 49, 50, 51, 54, 55, 56, 60, 61, 62];
  assert.deepEqual([...SETTINGS.map((s) => s[3]), 7, 10, 17, 18].sort((a, b) => a - b), list); assert.equal(TRACK_ROWS.length, 16 * 23); assert.equal(MIX_ROWS.length, 64);
  const seen = new Set(); for (const o of [mixer, tracks]) for (const p of o.params) { const d = o.init(); assert.equal(formatParam({ ...p, ...p.dynamic(d) }, readParam(d, p)), '?'); assert.ok(writeShown(d, p, 127, ctx)); const m = p.send(127, ctx, d); assert.equal(m.length, 1); assert.equal(m[0][0] & 0xf0, 0xb0); seen.add(`${m[0][0]} ${m[0][1]}`); assert.deepEqual(o.sendAll.build(d, ctx), m); }
  assert.equal(seen.size, 16 * 27);
});
test('messages by track', () => {
  const at = (o, key, v) => { const d = o.init(), p = param(o, key); writeShown(d, p, v, ctx); return p.send(v, ctx, d); };
  assert.deepEqual(at(mixer, 'm16.volume', 90), [[0xbf, 7, 90]]); assert.deepEqual(at(mixer, 'm2.mute', 127), [[0xb1, 18, 127]]); assert.deepEqual(at(tracks, 't1.fx6', 3), [[0xb0, 51, 3]]); assert.deepEqual(at(tracks, 't9.release', 4), [[0xb8, 29, 4]]);
  const s = def.simulate(); assert.deepEqual(s.handle([0xb3, 61, 9]), []); assert.equal(readParam(s.state.tracks.data, param(tracks, 't4.depth')), 9); s.handle([0xb3, 7, 8]); assert.equal(readParam(s.state.mixer.data, param(mixer, 'm4.volume')), 8); assert.ok(def.fromDocs);
});

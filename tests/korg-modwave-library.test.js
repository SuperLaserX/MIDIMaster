// Korg modwave performances and programs as Head Library patches (js/devices/patches.js): the size of a patch with
// obj.libraryParams = 'shown', and the native round trip (objectFromPatch fits the bytes into obj.init()'s length).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { patchFromObject, objectFromPatch, paramsOf } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import { soundsOf } from '../js/devices/defs/korg-modwave-perf.js';

const def = (await import('../js/devices/defs/korg-modwave.js')).default;
const entry = getDevice('korg-modwave');
const objOf = (key) => def.objects.find((o) => o.key === key);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// the user's own files when they are there (D:\midi\modwave), else the factory Init sounds only
const USER = 'D:/midi/modwave/base';
function samples() {
  const out = [{ name: 'Init Performance', object: 'perf', data: M.initPerformance() }, { name: 'Init Program', object: 'prog', data: M.initProgram() }];
  if (!fs.existsSync(USER)) return out;
  const files = fs.readdirSync(USER).filter((f) => /\.mw(perf|prog)$/i.test(f)).slice(0, 6);
  for (const f of files) for (const s of soundsOf(new Uint8Array(fs.readFileSync(path.join(USER, f))))) out.push({ name: s.name, object: s.object, data: s.data });
  return out;
}

test('modwave: Head Library patches keep only the settings a sound shows, and come back byte for byte', () => {
  assert.equal(objOf('perf').libraryParams, 'shown');
  assert.equal(objOf('prog').libraryParams, 'shown');
  for (const s of samples()) {
    const obj = objOf(s.object);
    const patch = patchFromObject(entry, def, obj, s.data, { name: s.name });
    const size = JSON.stringify(patch).length;
    const all = Object.keys(paramsOf({ ...obj, libraryParams: undefined }, s.data)).length;
    const kept = Object.keys(patch.params).length;
    assert.ok(kept < all, `${s.name}: ${kept} of ${all} raw values kept`);
    // a performance well under a megabyte of JSON (it was ~2.3 MB with every setting of every type)
    assert.ok(size < (s.object === 'perf' ? 1_200_000 : 500_000), `${s.name}: ${size} bytes of JSON`);
    const back = objectFromPatch(entry, def, obj, patch);
    assert.equal(back.mode, 'native');
    const a = M.unpack(s.data);
    const b = M.unpack(back.data);
    assert.ok(b, `${s.name}: readable after the native load`);
    assert.ok(same(a.msg, b.msg) && same(a.info, b.info), `${s.name}: the same message and ObjectInfo`);
  }
});

test('modwave: a sound packed larger than obj.init() survives the native load (only zero slack is cut)', () => {
  const obj = objOf('perf');
  const x = M.unpack(M.initPerformance());
  const big = M.pack('perf', Uint8Array.from(x.msg), Uint8Array.from(x.info), obj.init().length + 16384);
  const patch = patchFromObject(entry, def, obj, big, { name: 'Big' });
  const back = objectFromPatch(entry, def, obj, patch);
  const b = M.unpack(back.data);
  assert.ok(b && same(b.msg, x.msg) && same(b.info, x.info));
});

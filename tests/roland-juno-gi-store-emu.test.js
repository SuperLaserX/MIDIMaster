// Storing in the JUNO-Gi against the unit's own OS 1.11 in tools/roland/sn (skipped without the tools or the images): live sets written by the
// messages of js/devices/defs/roland-juno-gi-store.js come back, the OS writes the flash sector they lie in, in place, a unit started with that flash has
// them, and one whose power fails between the two starts with empty ones: that is the risk the question names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dt1, rq1, intToAddr, addrToInt, parseDt1 } from '../js/core/midi/roland.js';
import { _test as T, MODEL } from '../js/devices/defs/roland-juno-gi.js';
import { M, skip, obj, fill, same } from './helpers/juno-gi-emu.js';

const SECTORS = [0x720000, 0x740000], WORDS = [65536, 51824], START = { cycles: 6e8 };
test('JUNO-Gi: a stored live set is written by the OS and is there after a restart; a power cut in between loses them all', { skip }, () => {
  const u = M.bootGi(START), f = u.m.flash, o = obj('live'), places = [0, 200, 255];
  const put = (i, d) => { const base = T.userAt('live', i); for (const p of T.STORE.pieces(T.blocksOf.live.map((b) => ({ a: base + b.at, data: Array.from(d.slice(b.from, b.from + b.size)) })))) u.send(Array.from(dt1(MODEL, 0x10, intToAddr(p.a), p.data)), 3e5); };
  const get = (i, unit) => { // the editor's own request for each block
    const base = T.userAt('live', i), out = o.init();
    for (const b of T.blocksOf.live) {
      const got = unit.send(Array.from(rq1(MODEL, 0x10, intToAddr(base + b.at), b.size)), 1e6).map((m) => parseDt1(Uint8Array.from(m), MODEL)).find((p) => p?.ok && addrToInt(p.addr) === base + b.at);
      assert.equal(got?.data.length, b.size, `${i} ${b.at}`);
      out.set(got.data, b.from);
    }
    return out;
  };
  const again = (flash) => { const x = M.bootGi({ ...START, fresh: true, setup: (w) => w.m.flash.m.set(flash) }); x.run(7e8); return x; }; // it loads the live sets one after the other after its start
  const fresh = places.map(() => fill(o)), was = [f.writes, f.erases.length], old = Uint8Array.from(f.m);
  places.forEach((i, n) => { put(i, fresh[n]); same('live', get(i, u), fresh[n], 'answered at once'); });
  // the end of the last rewrite: no write for a while
  const rest = () => { for (let last = -1, k = 0; k < 400 && last !== f.writes; k++) { last = f.writes; u.run(5e7); } };
  rest();
  assert.deepEqual([...new Set(f.erases.slice(was[1]))].sort(), SECTORS, 'both sectors, in place, nothing else');
  // one live set: only the sector it lies in
  const change = (i, at, data) => { u.send(Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt('live', i) + at), data)), 3e5); fresh[places.indexOf(i)].set(data, at); };
  for (const [i, k] of [[0, 0], [255, 1]]) { const w = f.writes, e = f.erases.length; change(i, 0, [66, 67]); rest(); assert.deepEqual([f.erases.slice(e), f.writes - w], [[SECTORS[k]], WORDS[k]], `live set ${i + 1}`); }
  { // a message that comes while the OS writes stays in the RAM until one more comes, also one that changes nothing: what the store does after a pause
    const e = f.erases.length;
    change(0, 0, [70]);
    while (f.erases.length === e) u.run(65536);
    change(0, 1, [71]); rest();
    assert.equal(f.erases.length, e + 1, 'the second message is not in the flash');
    change(0, 1, [71]); rest();
    assert.equal(f.erases.length, e + 2, 'now it is');
  }
  places.forEach((i, n) => same('live', get(i, u), fresh[n], 'after the write'));
  const kept = Uint8Array.from(f.m), next = again(kept);
  places.forEach((i, n) => same('live', get(i, next), fresh[n], 'after a restart'));
  assert.equal(next.m.flash.writes, 0);
  // the power fails when the second sector is erased and not written
  const cut = Uint8Array.from(kept); cut.fill(0xff, SECTORS[1], SECTORS[1] + 0x20000);
  const lost = again(cut), names = [0, 100, 255].map((i) => o.name(get(i, lost)).trimEnd());
  assert.deepEqual(names, ['INIT LIVE', 'INIT LIVE', 'INIT LIVE']);
  assert.notDeepEqual(kept.slice(SECTORS[0], SECTORS[0] + 0x40000), old.slice(SECTORS[0], SECTORS[0] + 0x40000));
});

// Storing in the JUPITER-80 and the JUPITER-50 against their own OS: the messages of js/devices/defs/roland-jupiter80-store.js open the librarian
// mode, whole sounds go in and come back, the save writes the whole user memory, and a unit started with that flash has them. Slow (about 20
// minutes): the restart starts all processors again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../../js/core/emitter.js';
import { dt1, rq1, intToAddr, addrToInt, parseDt1 } from '../../js/core/midi/roland.js';
import { MODE_AT, OPEN, SAVE, CLOSE } from '../../js/devices/defs/roland-jupiter80-store.js';

export function storeTests(E) {
  const { N, def, T, MODEL, skip, obj, fill, same } = E;
  const { sector: SECTOR, from: FROM, sectors: SECTORS, few, start } = E.flash;
  test(`${N}: closed, a stored sound cannot be written; open, whole sounds go in; close keeps the flash, save writes it all; a restart has them`, { skip }, async () => {
    const u = E.boot(), c1 = E.main(u), f = c1.flash;
    u.ask(0x01000000, 1);
    const mode = (v) => u.send(Array.from(dt1(MODEL, 0x10, MODE_AT, [v])));
    const put = (kind, i, d) => { const base = T.userAt(kind, i); for (const p of T.STORE.pieces(T.blocksOf[kind].map((b) => ({ a: base + b.at, data: Array.from(d.slice(b.from, b.from + b.size)) })))) u.send(Array.from(dt1(MODEL, 0x10, intToAddr(p.a), p.data)), 3e5); };
    const get = (kind, i, unit = u, quiet = 6e6) => { // the editor's own request for each block
      const base = T.userAt(kind, i), out = obj(kind).init();
      for (const b of T.blocksOf[kind]) {
        const got = unit.send(Array.from(rq1(MODEL, 0x10, intToAddr(base + b.at), b.size)), quiet).map((m) => parseDt1(Uint8Array.from(m), MODEL)).find((p) => p?.ok && addrToInt(p.addr) === base + b.at);
        assert.equal(got?.data.length, b.size, `${kind} ${i} ${b.at}`);
        out.set(got.data, b.from);
      }
      return out;
    };
    const places = [['tone', 2047], ['liveset', 0], ['registration', 255]], old = places.map(([k, i]) => get(k, i)), fresh = places.map(([k]) => fill(obj(k)));
    put('tone', 2047, fresh[0]);
    same('tone', get('tone', 2047), old[0], 'closed: ignored');
    mode(SAVE); u.run(3e7);
    assert.equal(f.writes, start[0], 'closed: a save does nothing');
    mode(OPEN);
    places.forEach(([k, i], n) => { put(k, i, fresh[n]); same(k, get(k, i), fresh[n], 'open: taken'); });
    // what is there already goes back, then the mode is closed: the flash was not touched
    places.forEach(([k, i], n) => { put(k, i, old[n]); same(k, get(k, i), old[n], 'put back'); });
    mode(CLOSE); u.run(3e7);
    assert.deepEqual([f.writes, f.erases.length], start);
    f.erases.length = 0;
    // the editor's own store, with a flash that needs 200 ms for a sector. The editor asks from the save on
    let until = 0, toggle = 0, last = 0, saved = false;
    const MS = 256000, r0 = f.read.bind(f), w0 = f.write.bind(f), asked = [], errors = [], transport = new Emitter(), sleep = (ms) => { if (ms > 0) u.run(ms * MS); };
    f.read = (o, n) => { if (c1.cycles >= until) return r0(o, n); toggle ^= 0x40; const v = toggle | 8; return n === 4 ? ((v << 16) | v) >>> 0 : v; }; // DQ7 low, DQ6 toggles
    f.write = (o, v, n) => { const e = f.erases.length, w = f.writes; w0(o, v, n); if (f.erases.length !== e) until = c1.cycles + 200 * MS; if (f.erases.length !== e || f.writes !== w) last = c1.cycles; };
    transport.send = (bytes, at) => {
      if (at > c1.cycles / MS) sleep(at - c1.cycles / MS);
      const m = Array.from(bytes), request = m[6] === 0x11, got = u.send(m, 3e5, 200 * MS);
      if (addrToInt(m.slice(7, 11)) === addrToInt(MODE_AT) && m[11] === SAVE) saved = true;
      if (request && saved) asked.push([f.erases.length, got.filter((x) => x[6] === 0x12).length, last]);
      for (const x of got) transport.emit('sysex', Uint8Array.from(x));
    };
    const g = Object.assign(new Emitter(), { entry: { id: E.id, model: N }, def, client: { hold: null, pending: 0 }, transport, ctx: { deviceId: 0x10, names: {} }, setBusy() {}, error: (e) => errors.push(e.message), host: { library: { put: async () => 1 } } });
    Object.assign(T.STORE.times, { write: 120000, start: 0, ask: 5, step: 0, earliest: 0, now: () => c1.cycles / MS, sleep: async (ms) => sleep(ms) });
    const r = await T.STORE.store({ g, ctx: g.ctx, toast: () => {}, confirm: async () => false, askRisk: async () => 'store' }, places.flatMap(([k, i], n) => T.STORE.writesOf(T.place(T.userAt(k, i)), fresh[n])), { title: '', what: '' });
    assert.deepEqual([r, errors], [{ done: true, differ: [] }, []]);
    const during = asked.filter(([e, , l]) => e > 0 && l !== last), after = asked.filter(([, , l]) => l === last);
    assert.ok(asked.some(([e, got]) => e === 0 && got), 'answered between the save message and the first erase: such an answer must not count');
    assert.ok(during.length > 5 && during.filter(([, got]) => got).length <= 1, `${during.length} requests while it wrote, answered ${during.filter(([, got]) => got).length}`);
    assert.ok(after.filter(([, got]) => got).length >= 8, 'the answers that count came after the last write to the flash');
    assert.ok(c1.cycles > 0 && until < c1.cycles);
    assert.deepEqual(f.erases.map((a) => (a - FROM) / SECTOR), Array.from({ length: SECTORS }, (_, i) => i), 'the whole user memory, in place');
    places.forEach(([k, i], n) => same(k, get(k, i), fresh[n], 'after the save'));
    // a message that comes while the OS writes stays in the RAM when its sector is over: the editor sends none then
    const late = [T.userAt('liveset', 5), Array.from('Late        ', (c) => c.charCodeAt(0))], before = f.erases.length;
    mode(OPEN); for (const [k, i] of [['liveset', 1], ['tone', 1], ['tone', 2046]]) u.send(Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt(k, i)), Array.from('Changed     ', (c) => c.charCodeAt(0)))), 3e5);
    E.midiIn(u).in.push(...dt1(MODEL, 0x10, MODE_AT, [SAVE]));
    for (let k = 0; k < 2000 && f.erases.length < before + 2; k++) u.run(1e6);
    E.midiIn(u).in.push(...dt1(MODEL, 0x10, intToAddr(late[0]), late[1]));
    for (let w = -1, k = 0; k < 200 && (w !== f.writes || c1.cycles < until); k++) { w = f.writes; u.run(3e7); }
    assert.deepEqual(f.erases.slice(before).map((a) => (a - FROM) / SECTOR), few, 'one rewrite, only of the sectors that changed');
    const nameOf = (unit) => Array.from(unit.ask(0x20050000, 12, 2e6));
    assert.deepEqual(nameOf(u), late[1]);
    // switched on again and asked at once: the first answers come when everything is loaded, never an empty place
    const next = E.restart(Uint8Array.from(f.m)), seen = new Set();
    for (let k = 0; k < 400 && seen.size < places.length; k++) { const [kind, i] = places[k % 3], n = 12;
      for (const p of next.send(Array.from(rq1(MODEL, 0x10, intToAddr(T.userAt(kind, i)), n)), 1.5e6, 4e6).map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((x) => x?.ok)) {
        const at = places.findIndex(([q, j]) => T.userAt(q, j) === addrToInt(p.addr));
        assert.deepEqual(Array.from(p.data), Array.from(fresh[at].slice(0, p.data.length)), `${places[at]} from the first answer on`); seen.add(at);
      } }
    assert.equal(seen.size, places.length);
    assert.notDeepEqual(nameOf(next), late[1], 'the late one is not in the flash');
    places.forEach(([k, i], n) => same(k, get(k, i, next, 6e7), fresh[n], 'after a restart')); // it still starts: its answers take longer
    assert.ok(E.main(next).flash.writes <= start[0], 'nothing of it is written again');
  });
}

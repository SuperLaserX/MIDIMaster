// Storing in the INTEGRA-7 and the AE-10 against their own OS in tools/roland (skipped without the tools or the image): what the save command takes, the
// editor's own store with a slow flash, which parts of the user memory it writes, a message during the write, a restart, a power cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../../js/core/emitter.js';
import { dt1, rq1, intToAddr, addrToInt, parseDt1 } from '../../js/core/midi/roland.js';

const MS = 256000, SECTOR = 0x20000, codes = (s) => Array.from(s.padEnd(12), (c) => c.charCodeAt(0));
/** boot({flash}): a started unit; fill(kind): a sound with everything somewhere in its range; from, sectors: its user memory; places: [kind, memory];
 *  one: the sector (counted from the first) of the last place alone; head: a sector without which no stored sound is found. */
export function snStoreEmu({ name, id, def, T, MODEL, skip, boot, fill, from, sectors, places, one, head }) {
  const CMD = 3 + MODEL.length, at = (m) => addrToInt(m.slice(CMD + 1, CMD + 5)), DT = (a, d) => Array.from(dt1(MODEL, 0x10, intToAddr(a), d)), obj = (k) => def.objects.find((o) => o.key === k);
  test(`${name}: the editor's store with a slow flash: only what changed is written, a restart has it; nothing else starts a save`, { skip }, async () => {
    const u = boot({}), { b } = u, f = b.flash, answers = (msgs) => msgs.map((m) => parseDt1(Uint8Array.from(m), MODEL)).filter((p) => p?.ok);
    const get = (kind, i, unit = u) => { // the editor's own request for each block
      const base = T.userAt(kind, i), out = obj(kind).init();
      for (const x of T.blocksOf[kind]) {
        const got = answers(unit.send(Array.from(rq1(MODEL, 0x10, intToAddr(base + x.at), x.size)), 3e6)).find((p) => addrToInt(p.addr) === base + x.at);
        assert.equal(got?.data.length, x.size, `${kind} ${i} ${x.at}`);
        out.set(got.data, x.from);
      }
      return Array.from(out);
    };
    const nameAt = (kind, i, unit = u) => String.fromCharCode(...answers(unit.send(Array.from(rq1(MODEL, 0x10, intToAddr(T.userAt(kind, i)), 12)), 3e6))[0]?.data ?? []).trimEnd();
    const quiet = () => { for (let w = -1, still = 0; still < 4; b.run(4e7)) { still = w === f.writes ? still + 1 : 0; w = f.writes; } }; // no write for longer than a sector takes
    f.writes = 0; f.erases.length = 0; // (the OS writes a few words of its own while it starts)
    // what does not save: a stored sound alone, other values, a command cut short
    u.send(DT(T.userAt('pcm', 3), codes('RAM only')), 3e6);
    for (const v of [0, 2, 127]) u.send(DT(T.SAVE_AT, [v]), 3e6);
    u.send(DT(T.SAVE_AT, [1]).slice(0, -2), 3e6); u.send([0xf7], 3e6); b.run(6e7);
    assert.deepEqual([f.writes, f.erases.length, nameAt('pcm', 3)], [0, 0, 'RAM only']);
    // the editor's own store, with a flash that needs 200 ms for a sector
    let until = 0, toggle = 0, last = 0, saved = false, early = 0;
    const r0 = f.read.bind(f), w0 = f.write.bind(f), asked = [], errors = [], transport = new Emitter(), sleep = (ms) => { if (ms > 0) b.run(ms * MS); };
    f.read = (o, n) => { if (b.cycles >= until) return r0(o, n); toggle ^= 0x40; return n === 4 ? ((toggle << 16) | toggle) >>> 0 : toggle; }; // DQ7 low, DQ6 toggles
    f.write = (o, v, n) => { if (b.cycles < until && o > 7) early++; /* 0-7: null pointers of the OS where the board has a stand-in, no flash command */ if (o >= from && o < from + sectors * SECTOR) last = b.cycles; const e = f.erases.length; w0(o, v, n); if (f.erases.length !== e) until = b.cycles + 200 * MS; };
    transport.send = (bytes, when) => {
      if (when > b.cycles / MS) sleep(when - b.cycles / MS);
      const m = Array.from(bytes), request = m[CMD] === 0x11, got = u.send(m, request ? 3e6 : 3e5);
      if (m[CMD] === 0x12 && at(m) === T.SAVE_AT) saved = true;
      if (request && saved) asked.push([f.erases.length, got.filter((x) => x[CMD] === 0x12).length, last]);
      for (const x of got) transport.emit('sysex', Uint8Array.from(x));
    };
    const g = Object.assign(new Emitter(), { entry: { id, model: name }, def, client: { hold: null, pending: 0 }, transport, ctx: { deviceId: 0x10, names: {} }, setBusy() {}, error: (e) => errors.push(e.message), host: { library: { put: async () => 1 } } });
    Object.assign(T.STORE.times, { write: 120000, start: 0, ask: 5, step: 0, earliest: 0, now: () => b.cycles / MS, sleep: async (ms) => sleep(ms) });
    const store = (list) => T.STORE.store({ g, ctx: g.ctx, toast: () => {}, confirm: async () => false, askRisk: async () => 'store' }, list.flatMap(([k, i, d]) => T.STORE.writesOf(T.place(T.userAt(k, i)), d)), { title: '', what: '' });
    const fresh = places.map(([k, i]) => [k, i, fill(k)]);
    assert.deepEqual([await store(fresh), errors], [{ done: true, differ: [] }, []]);
    quiet();
    const during = asked.filter(([e, , l]) => e > 0 && l !== last), done = asked.filter(([, got, l]) => got && l === last);
    assert.ok(during.length > 5 && during.filter(([, got]) => got).length <= 1, `${during.length} requests while it wrote, answered ${during.filter(([, got]) => got).length}`);
    assert.ok(done.length >= 8, 'the answers that count came after the last write to the flash');
    assert.equal(early, 0, 'the OS waits for the flash');
    const inUser = f.erases.map((a) => (a - from) / SECTOR).filter((s) => s >= 0 && s < sectors);
    assert.deepEqual(inUser, Array.from({ length: sectors }, (_, i) => i), 'the first save: the whole user memory, in place');
    for (const [k, i, d] of fresh) assert.deepEqual(get(k, i), Array.from(d), `${k} ${i} after the save`);
    // one sound more: one sector. A message during the write stays in the RAM
    const [k1, i1] = places.at(-1), before = f.erases.length;
    u.send(DT(T.userAt(k1, i1), codes('Changed')), 3e5);
    b.midi.in.push(...DT(T.SAVE_AT, [1]));
    for (let k = 0; k < 2000 && f.erases.length === before; k++) b.run(1e6);
    b.midi.in.push(...DT(T.userAt('studio', 5), codes('Late')));
    quiet();
    assert.deepEqual(f.erases.slice(before).map((a) => (a - from) / SECTOR), [one], 'only the changed part');
    assert.equal(nameAt('studio', 5), 'Late');
    // switched on again
    const next = boot({ flash: new Uint8Array(f.m) });
    for (const [k, i, d] of fresh.slice(0, -1)) assert.deepEqual(get(k, i, next), Array.from(d), `${k} ${i} after a restart`);
    assert.equal(nameAt(k1, i1, next), 'Changed');
    assert.notEqual(nameAt('studio', 5, next), 'Late', 'the late one is not in the flash');
    // the power failed while the first part was cleared: the OS finds no stored sound any more. This is the risk the question names
    const cut = new Uint8Array(f.m); cut.fill(255, from + head * SECTOR, from + (head + 1) * SECTOR);
    const lost = boot({ flash: cut });
    for (const [k, i] of places) assert.notEqual(nameAt(k, i, lost), nameAt(k, i), `${k} ${i} is lost`);
  });
}

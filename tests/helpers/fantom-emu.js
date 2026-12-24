// The editors of the Fantom generation (roland-fantom.js) against the units' own OS, run in tools/roland/fantom (skipped without its image):
// the messages the editor sends go into the OS's SysEx receiver, and what the OS then answers to a request must be what the editor holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam } from '../../js/core/model/memmap.js';
import { parseDt1, intToAddr, addrToInt } from '../../js/core/midi/roland.js';
import { fxTypes } from '../../js/devices/defs/roland-xv-map.js';

let Unit = null, haveImage = () => false;
try { ({ Unit, haveImage } = await import('../../tools/roland/fantom/unit.mjs')); } catch { /* the emulator is not in this copy */ }
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

/** id: the OS image; at: routines and variables of that OS (named for what they do). A unit without a save command (T.autoSave) has saver and
 * request in place of pcOn, pcOpens and pcCloses. */
export function fantomEmu({ id, def, T, at }) {
  const opts = { skip: haveImage(id) ? false : 'no OS image' };
  const obj = (k) => def.objects.find((o) => o.key === k);
  const list = (m) => (Array.isArray(m[0]) || m[0]?.length ? m : [m]);
  const give = (u, msgs) => { for (const m of list(msgs)) { const p = parseDt1(Uint8Array.from(m), T.MODEL); assert.ok(p.ok); u.write(p.addr, Array.from(p.data)); } };
  const ask = (u, a, n) => u.read(intToAddr(a), n).flatMap((x) => x.data);
  const isCommand = (m) => parseDt1(Uint8Array.from(m), T.MODEL).addr[0] === 0x0f;
  const writes = (msgs) => msgs.filter((m) => !isCommand(m));
  const SAVE_MSG = T.autoSave ? null : obj('patch').slots.store(0, 0, ctx, obj('patch').init()).at(-2);
  /** Values a stored field can take: written raw, so that ranges are the OS's and not writeParam's. */
  function put(d, p, v) { if (p.set) p.set(d, v); else for (let i = (p.nibbles || 1) - 1, x = v; i >= 0; i--) { d[p.offset + i] = p.nibbles ? x & 15 : x; x >>= 4; } }

  /** Lowest and highest value of every parameter, by the message the editor sends for it. */
  function ends(u, key, only = () => true) {
    const built = T.BUILT[key];
    const bad = [];
    let n = 0;
    for (const p of built.params) {
      if (p.hidden || p.fx || p.fxSlot !== undefined || !only(p)) continue;
      for (const v of [p.min, p.max]) {
        const d = T.defaults(built);
        put(d, p, v);
        const m = list(p.send(v, ctx, d));
        give(u, m);
        const q = parseDt1(Uint8Array.from(m[0]), T.MODEL);
        if (ask(u, addrToInt(q.addr), q.data.length).join() !== Array.from(q.data).join()) bad.push(`${p.section} ${p.label} ${v}`);
        n++;
      }
    }
    assert.deepEqual(bad, [], key);
    return n;
  }

  test('the OS keeps the lowest and highest value of every parameter: system, patch, arpeggio, pattern, chord, rhythm group', opts, () => {
    const u = new Unit(id);
    const n = ['system', 'patch', 'arp', 'pattern', 'chord', 'group'].reduce((s, k) => s + ends(u, k), 0);
    assert.ok(n > (T.ZONE[0] ? 3900 : 3700), String(n));
  });

  test('the same for the performance: common, zones, controllers, channels and parts 1 and 16', opts, () => {
    assert.ok(ends(new Unit(id), 'performance', (p) => !/^p\d+$/.test(p.section) || p.section === 'p0' || p.section === 'p15') > (T.ZONE[0] ? 1000 : 500));
  });

  test('the same for the rhythm set: common, lowest and highest key', opts, () => {
    const u = new Unit(id);
    u.kind(2);
    assert.ok(ends(u, 'rhythm', (p) => !/^k\d/.test(p.section) || p.section === 'k21' || p.section === 'k108') > 500);
  });

  test('every effect type goes in with its first values and lowest and highest parameters', opts, () => {
    const u = new Unit(id);
    const built = T.BUILT.patch;
    let n = 0;
    for (const p of built.params.filter((x) => x.fx)) {
      const at = built.parts.find((x) => p.offset >= x.offset && p.offset < x.offset + x.size);
      for (let v = 0; v < fxTypes(T.id, p.fx).length; v++) {
        const d = T.defaults(built);
        put(d, p, v);
        p.after(d, v);
        give(u, p.send(v, ctx, d));
        const slots = built.params.filter((x) => x.typeOffset === p.typeOffset && x.fxSlot !== undefined);
        for (const x of slots) {
          const q = { ...x, ...x.dynamic(d, ctx) };
          if (q.hidden) continue;
          for (const w of [q.min, q.max]) { put(d, x, w + q.bias); give(u, x.send(w, ctx, d)); assert.equal(readParam(Uint8Array.from([...d.slice(0, x.offset), ...ask(u, x.address, 4), ...d.slice(x.offset + 4)]), { ...x, dynamic: undefined }), w, `${fxTypes(T.id, p.fx)[v].name} ${q.label}`); n++; }
        }
        assert.deepEqual(ask(u, at.address, at.size).slice(0, 1), [v]);
      }
    }
    assert.ok(n > 1190, String(n));
  });

  if (T.autoSave) test('user memories are closed until the Librarian page is open; then a store is kept and the OS asks itself to save it', opts, () => {
    const u = new Unit(id);
    const { m } = u;
    for (const a of at.drawing) m.stub(a, 0);
    let asked = 0;
    m.stub(at.request, 0, () => { asked++; return 0; });
    const page = (routine) => { m.call(routine, [0x8fb80000], 1e7); m.call(at.changed, [], 1e6); return m.r8(at.protect); };
    for (const kind of Object.keys(T.USER)) {
      const o = obj(kind), d = o.init();
      o.setName(d, `Kept ${kind}`.slice(0, 12));
      const msgs = o.slots.store(0, 1, ctx, d), to = T.userAddress(kind, 1);
      const kept = () => { const got = o.init(); const { parts } = T.BUILT[kind]; for (const q of parts) got.set(ask(u, to + q.address - parts[0].address, q.size), q.offset); return T.used(T.BUILT[kind]).every((k) => got[k] === d[k]); };
      assert.equal(page(at.librarianCloses), 1);
      asked = 0;
      give(u, msgs);
      assert.equal(kept(), false, `${kind} closed`);
      assert.equal(asked, 0);
      assert.equal(page(at.librarianOpens), 0);
      give(u, msgs);
      assert.equal(kept(), true, `${kind} open`);
      assert.equal(asked, msgs.length, `${kind}: every write asks for a save`);
      asked = 0;
      give(u, o.sendAll.build(d, ctx));
      assert.equal(asked, 0, `${kind} being played: no save`);
    }
    give(u, writes(obj('system').sendAll.build(obj('system').init(), ctx)));
    assert.equal(asked, 0, 'system: no save');
  });
  else test('user memories are closed until PC mode is open (Fantom-X, XR: or the Librarian page); what a store reads back is what the OS kept', opts, async () => {
    const u = new Unit(id);
    const { m } = u;
    for (const a of at.drawing) m.stub(a, 0);
    const page = (routine) => { m.call(routine, [0x8fb80000], 1e7); m.call(at.changed, [], 1e6); return m.r8(at.protect); }; // then the event a changed setting brings
    const { pcOpens, pcCloses, librarianOpens } = at;
    assert.equal(page(pcCloses), 1);
    for (const kind of Object.keys(T.USER)) {
      const o = obj(kind), d = o.init();
      o.setName(d, `Kept ${kind}`.slice(0, 12));
      const msgs = o.slots.store(0, 1, ctx, d);
      const to = T.userAddress(kind, 1);
      const kept = () => { const got = o.init(); const { parts } = T.BUILT[kind]; for (const q of parts) got.set(ask(u, to + q.address - parts[0].address, q.size), q.offset); return T.used(T.BUILT[kind]).every((k) => got[k] === d[k]); };
      assert.equal(page(pcCloses), 1);
      give(u, msgs.slice(0, 1));
      assert.equal(m.r8(at.pcOn), 1);
      give(u, msgs.slice(1, -2)); // the page is not open yet: refused
      assert.equal(kept(), false, `${kind} closed`);
      assert.equal(page(pcOpens), 0);
      give(u, msgs.slice(1, -2));
      assert.equal(kept(), true, `${kind} open`);
      give(u, msgs.slice(-1));
      assert.equal(m.r8(at.pcOn), 0);
    }
    assert.equal(page(pcCloses), 1);
    if (librarianOpens) assert.equal(page(librarianOpens), 0);
  });

  test('whole objects go into every kind of user memory and come back; the save writes them all to the file of user memories', opts, () => {
    const u = new Unit(id);
    const { m } = u;
    const file = [];
    m.stub(at.seek, 0);
    m.stub(at.fileWrite, 0, (_m, _fd, from, size) => { file.push(Buffer.from(m.bytes(from, size))); return size; });
    m.stub(at.fileOpen, 1); m.stub(at.fileClose, 1);
    m.w32(at.fileReady, 1);
    const save = () => (T.autoSave ? m.call(at.saver, [], 2e8) : give(u, [SAVE_MSG]));
    save();
    const before = Buffer.concat(file.splice(0));
    assert.equal(before.length, at.fileSize);
    let expected = 0;
    for (const kind of Object.keys(T.USER)) {
      const [, step, count] = T.USER[kind];
      for (const i of [0, count - 1]) {
        const o = obj(kind);
        const d = o.init();
        o.setName(d, `${kind} ${i}`.slice(0, 12));
        const bank = kind === 'patch' ? i >> 7 : 0;
        const msgs = o.slots.store(bank, kind === 'patch' ? i & 127 : i, ctx, d);
        give(u, writes(msgs));
        const { parts, params } = T.BUILT[kind];
        const got = Uint8Array.from(d);
        for (const q of parts) got.set(ask(u, T.userAddress(kind, i) + q.address - parts[0].address, q.size), q.offset);
        for (const p of params) if (p.hidden && p.group !== 'Name') got.set(d.slice(p.offset, p.offset + (p.nibbles || 1)), p.offset); // reserved: the OS keeps nothing there
        assert.deepEqual([...got], [...d], `${kind} ${i}`);
        assert.equal(ask(u, T.userAddress(kind, i), step).length, d.length, `${kind}: one request brings the whole memory`);
        expected++;
      }
    }
    const sys = obj('system'), other = sys.init();
    const key = sys.params.find((p) => p.block === 'sysCommon' && !p.hidden && p.max > p.min && !p.nibbles);
    put(other, key, other[key.offset] === key.max ? key.min : key.max);
    give(u, sys.sendAll.build(other, ctx));
    save();
    const after = Buffer.concat(file);
    assert.equal(after.length, before.length);
    // each memory written is a run of changed bytes in its section of the file
    const section = {};
    for (let i = 16; i < 16 + 17 * 16; i += 16) section[before.toString('latin1', i, i + 3)] = [before.readUInt32BE(i + 8), before.readUInt32BE(i + 12)];
    let changed = 0;
    for (const k of ['PRF', 'PAT', 'RHY', 'ARP', 'CHD', 'PTN', 'PGP']) {
      const [at, size] = section[k];
      const half = at + (size >> 1);
      for (const [a, b] of [[at, half], [half, at + size]]) if (before.compare(after, a, b, a, b)) changed++;
    }
    assert.equal(changed, expected);
    const [sysAt, sysSize] = section.SYS;
    assert.ok(before.compare(after, sysAt, sysAt + sysSize, sysAt, sysAt + sysSize), 'the system settings are in the file');
  });
}

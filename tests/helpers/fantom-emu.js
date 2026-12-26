// The editors of the Fantom generation (roland-fantom.js) against the units' own OS, run in tools/roland/fantom (skipped without its image):
// the messages the editor sends go into the OS's SysEx receiver, and what the OS then answers to a request must be what the editor holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam } from '../../js/core/model/memmap.js';
import { parseDt1, intToAddr, addrToInt, rq1, dt1 } from '../../js/core/midi/roland.js';
import { headerCheck, NO_SUM } from './roland-header-check.js';
import { fxTypes } from '../../js/devices/defs/roland-xv-map.js';
import { rangesAsOnUnit } from './range-emu.js';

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

  test('whole messages in the OS\'s own receiver: a wrong header is ignored; it does not look at the checksum, so the editor holds damaged messages back', opts, async () => {
    const u = new Unit(id), m = dt1(T.MODEL, 0x10, [0x01, 0, 0, 0], [1]);
    await headerCheck({ model: T.MODEL, obj: obj('patch'), send: (b) => u.receive(b), lax: NO_SUM, ctx });
    m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/); assert.deepEqual(def.tidySend([m], ctx), []);
  });

  test('the ends of a range moved past each other: the unit holds what the editor shows', opts, () => {
    const u = new Unit(id);
    assert.equal(rangesAsOnUnit(u, T, T.BUILT.patch, ctx), 8);
    assert.ok(rangesAsOnUnit(u, T, T.BUILT.performance, ctx) > 0);
    u.kind(2);
    assert.equal(rangesAsOnUnit(u, T, T.BUILT.rhythm, ctx), 353);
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

  test('what a zone sends to MIDI OUT has the texts of the unit\'s page: programs 1 to 128, OFF after them', at.zonePage ? opts : { skip: 'no zones, or its page is not found' }, () => {
    const { m } = new Unit(id), [page, text, first] = at.zonePage, o = 0x8fd50000, s = 0x8fd40000; // the page's class, where its text routine stands in it, its first item
    for (let i = 0; i < 64; i++) m.w32(o + 4 * i, i ? 0 : page);
    for (const [k, label] of ['bank select msb', 'bank select lsb', 'program number', 'level', 'pan'].entries()) {
      const p = T.BUILT.performance.params.find((x) => x.section === 'z0' && new RegExp(`^(external )?${label}$`, 'i').test(x.label)) ?? T.BUILT.performance.params.find((x) => x.block === 'zone' && new RegExp(`external ${label}|^${label}$`, 'i').test(x.label));
      assert.ok(p, label);
      for (let v = p.min; v <= p.max; v++) {
        m.w8(s, 0); m.call(m.r32(page + 8 * text + 4) >>> 0, [o, s, first + k, v], 5e6);
        const shown = String.fromCharCode(...m.bytes(s, 16)).split('\0')[0].replace(/ /g, '').replace(/^0(?=\dR)|(?<=^L)0/, ''), mine = p.options ? p.options.find(([x]) => x === v)[1] : p.format ? p.format(v) : String(v);
        assert.equal(mine === 'NO-SEND' ? 'OFF' : mine, shown, `${label} ${v}`);
      }
    }
  });

  test('a request that follows the save is answered only when every byte of the file is written and the file is closed', at.receive ? opts : { skip: 'saves by itself' }, () => {
    const u = new Unit(id), { m } = u, seen = [];
    let size = 0;
    const file = { [at.seek]: () => 0, [at.fileWrite]: (_m, _fd, _from, n) => { size += n; return n; }, [at.fileOpen]: () => 1, [at.fileClose]: () => { seen.push(`closed after ${size}`); return 1; } };
    for (const [a, f] of Object.entries(file)) m.stub(Number(a), 0, f);
    m.stub(u.at.send, 0, () => { seen.push('answer'); });
    m.w32(at.fileReady, 1); m.w8(u.at.deviceId, 0x10);
    const whole = (msg) => { const p = 0x8fd10000; m.w32(p, msg.length); m.put(p + 4, Uint8Array.from(msg)); m.call(at.receive, [u.at.sysex, p], 2e8); }; // one message as the MIDI input hands it over
    whole(SAVE_MSG); whole(rq1(T.MODEL, 0x10, [2, 0, 0, 0], 4));
    assert.deepEqual(seen, [`closed after ${at.fileSize}`, 'answer']);
  });

  test(at.groupKit ? 'a rhythm group chooses its rhythm set (in a performance for the part of the Pad Transmit Channel), not a pattern; the editor sends its own again' : 'a rhythm group chooses no rhythm set and no pattern', at.publish ? opts : { skip: 'not known here' }, () => {
    const u = new Unit(id), { m } = u, events = [], place = 0x8fd70000;
    m.hooks.set(at.publish, () => { events.push([m.r32(m.cpu.r[5]), m.r32(m.cpu.r[6])]); }); // what the receiver says has changed
    const settle = () => { for (let n = 0; events.length && n < 200; n++) { const [type, what] = events.shift(); if (type >>> 24 === 0x40) { m.w32(place, what); m.call(at.changedJob, [place], 3e7); } } }; // the task that works on it
    const send = (msgs) => { for (const x of list(msgs)) { give(u, [x]); settle(); } };
    const PERF = 0x10 * 0x200000, part = (n) => PERF + 0x20 * 128 + n * 128 + 4, own = [86, 64, 9];
    for (const [key, kitAt, title] of [['system', () => 1 * 0x200000 + 7, 'patch mode'], ['performance', () => part(4), 'performance']]) {
      const { params } = T.BUILT[key], p = (re) => params.find((x) => !x.hidden && re.test(x.label)), group = p(/^Rhythm pattern group number$/i), bank = p(/^Rhythm pattern group bank$/i);
      const d = T.defaults(T.BUILT[key]), kit = params.find((x) => x.address === kitAt());
      d.set(own, kit.offset);
      if (key === 'performance') { const pad = params.find((x) => x.address === PERF + 0x60 * 128 + 0x23); d[pad.offset] = 4; u.write(intToAddr(pad.address), [4]); }
      else { u.write([1, 0, 0, 0x22], [1]); u.write([1, 0, 0, 0x23], [12, 9]); }
      u.write(intToAddr(kitAt()), own); settle();
      const now = () => ask(u, kitAt(), 3), others = () => [0, 9, 15].map((n) => ask(u, part(n), 3).join()).join(' '), pattern = () => ask(u, 1 * 0x200000 + 0x22, 3).join(), before = [others(), pattern()];
      for (const [q, v] of [[bank, 1], [group, 1], [group, 31], [group, 7]]) {
        put(d, q, v);
        const msgs = list(q.send(v, ctx, d));
        assert.equal(msgs.length, at.groupKit ? 2 : 1);
        send(msgs.slice(0, 1));
        if (at.groupKit) assert.notDeepEqual(now(), own, `${title}: ${q.label} ${v}`); else assert.deepEqual(now(), own);
        if (at.groupKit) send(msgs.slice(1));
        assert.deepEqual(now(), own, `${title}: the editor's own set`);
        assert.deepEqual([others(), pattern()], before, 'nothing else');
      }
      put(d, group, 3); send(writes(obj(key).sendAll.build(d, ctx)));
      assert.deepEqual(now(), own, `${title}: after a whole send`);
    }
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

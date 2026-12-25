// The Roland VG-99 / VB-99 editor against the units' own OS in tools/roland/gr (skipped without the tools or the images): the tracked files
// are what the generator reads, the requests get the blocks the editor expects, what the pages send is kept byte for byte, the display
// shows what the pages show, the selections load the patches they name, and stored patches and settings outlast a power cycle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';

const tool = new URL('../tools/roland/gr/vg.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

test('VG-99 / VB-99: the tracked parameter files are what the generator reads from the OS', { skip: !(M?.haveImage('vg99') && M.haveImage('vb99')) && 'no image' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'vg99-'));
  try {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/gr/gen_vg99.mjs', import.meta.url)), '--out', dir], { encoding: 'utf8', timeout: 600000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    const text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    for (const id of ['vg99', 'vb99']) assert.ok(text(join(dir, `roland-${id}-fw.js`)) === text(new URL(`../js/devices/defs/roland-${id}-fw.js`, import.meta.url)), `${id}: the files differ`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

for (const id of ['vg99', 'vb99']) {
  const N = id === 'vg99' ? 'VG-99' : 'VB-99', skip = !M?.haveImage(id) && 'no image';
  const { default: def, _test: T } = await import(`../js/devices/defs/roland-${id}.js`);
  const fw = await import(`../js/devices/defs/roland-${id}-fw.js`);
  const obj = (k) => def.objects.find((o) => o.key === k);
  const SW = obj('patch').params.filter((p) => /^(ctl|fc|as1|as2|link)$/.test(p.section) && /^Switch \d$/.test(p.label));

  /** A started unit with the editor's side of the cable. flash: the memory of an earlier run (a power cycle). */
  function power(flash) {
    const b = M.up(id, 6e8, flash), ctx = { deviceId: 0, channel: 0, data: {}, loaded: {}, names: {}, settings: {} };
    const raw = (m, quiet) => M.split(M.talk(b, Array.from(m), quiet));
    const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor holds back'); const gap = def.gapAfter(Uint8Array.from(m)); raw(m, gap >= 1000 ? 60 : gap >= 300 ? 30 : gap ? 15 : 4); } };
    const client = { request: async (bytes, { collect }) => { for (const m of raw(bytes)) collect({ raw: Uint8Array.from(m) }); } };
    return { b, ctx, raw, send, api: { g: { client, demo: true }, ctx, toast: (m) => assert.fail(m), send } };
  }
  let unit = null;
  const on = () => (unit ??= power());
  const now = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { loaded: {} }) } : p);
  // (a PU Select is no target here: the OS shortens its range when the E.GTR type uses another one)
  const PU = new Set(T.TARGET_LIST.filter(([, n]) => /PU Select/.test(n)).map(([v]) => v));
  const pick = (q) => (q.options ? q.options.filter(([v]) => !(q.after && PU.has(v)))[rnd(q.options.length - (q.after ? PU.size : 0))][0] : q.min + rnd(q.max - q.min + 1));
  /** Every parameter somewhere in its range, those that do not show too; the assigns are off, as they move their targets by themselves. */
  function fill(o) {
    const d = o.init();
    for (let pass = 0; pass < 2; pass++) for (const p of o.params) if (!!p.relayout === !pass) { const q = now(p, d); writeParam(d, { ...q, dynamic: undefined }, p.kind === 'char' ? 65 + rnd(26) : pick(q)); p.after?.(d, readParam(d, p), {}); }
    for (const p of o.key === 'patch' ? SW : []) writeParam(d, p, 0);
    // MIDI Thru sends our messages back; USB MIDI Out from MIDI or RRC2 waits for the USB cable, and the strings to MIDI
    // for the pitch detection: the emulator has neither
    for (const l of o.key === 'system' ? ['USB MIDI Out', 'MIDI Thru', 'Switch'] : []) writeParam(d, o.params.find((p) => p.section === 'mid' && p.label === l), 0);
    return d;
  }
  const same = (key, got, want, what) => {
    const built = T.BUILT[key], bad = [];
    for (const p of built.all) if (!T.HELD.some(([a, n]) => key === 'system' && p.address >= a && p.address < a + n)) { const g = p.get(got), w = p.get(want); if (g !== w && bad.length < 8) bad.push(`${p.sx.toString(16)} ${p.section} ${p.group} ${p.label}: sent ${w}, the unit has ${g}`); }
    assert.deepEqual(bad, [], `${key}: ${what}`);
  };

  test(`${N}: identity, and each kind of request answered as the simulator answers`, { skip }, () => {
    const { raw, ctx } = on(), sim = def.simulate(), asked = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], ident = raw(asked);
    assert.equal(ident.length, 1); assert.ok(def.identity(Uint8Array.from(ident[0]))); assert.deepEqual(sim.handle(Uint8Array.from(asked)), ident);
    // the editor needs the bytes, wherever the unit splits them
    const shape = (msgs) => { const at = new Set(); for (const m of msgs) { const p = parseDt1(Uint8Array.from(m), T.MODEL); assert.ok(p?.ok); p.data.forEach((_v, i) => at.add(addrToInt(p.addr) + i)); } return at; };
    const users = def.fullDump.filter((s) => /^User patch/.test(s.label)); assert.equal(users.length, 200);
    for (const s of [...def.requests, users[0], users[127], users[199]]) {
      const m = s.bytes(ctx), got = shape(raw(m, 10)), want = shape(sim.handle(Uint8Array.from(m)));
      assert.ok(want.size, s.label); assert.deepEqual([...want].filter((a) => !got.has(a)).slice(0, 4), [], s.label);
    }
    for (const s of def.fullDump.filter((x) => /^Favorite/.test(x.label)).slice(-2)) assert.ok(shape(raw(s.bytes(ctx), 10)).size > 1000, s.label);
    assert.deepEqual(raw(rq1(T.MODEL, 0x10, intToAddr(T.PATCH), 64)), [], 'another device ID');
  });

  test(`${N}: a whole send of every page is kept byte for byte`, { skip }, async () => {
    const { send, api } = on(); assert.equal(SW.length, 78);
    try {
      for (const [key, times] of [['patch', 3], ['gk', 1], ['global', 1], ['cat', 1], ['map', 1], ['system', 1]]) for (let i = 0; i < times; i++) {
        Object.assign(T.target, { gk: 4, global: 9, cat: 7, map: 2 });
        const o = obj(key), d = fill(o);
        send(o.sendAll.build(d, api.ctx)); same(key, await o.fetch(api), d, `send ${i + 1}`);
      }
      const neutral = obj('system').init(); send(obj('system').sendAll.build(neutral, api.ctx));
    } finally { Object.assign(T.target, { gk: 0, global: 0, cat: 0, map: 0 }); }
  });

  test(`${N}: single changes reach the setting they name, the effect chain and the targets included`, { skip }, async () => {
    const { send, api } = on(), o = obj('patch'), d = await o.fetch(api);
    const ps = o.params.filter((p) => p.kind !== 'char' && !SW.includes(p)), chain = ps.filter((p) => p.group === 'Effect chain'), targets = ps.filter((p) => p.after);
    assert.ok(targets.length >= 60);
    const some = [...ps.filter((_p, i) => i % 6 === seed % 6), ...chain, ...targets.filter((_p, i) => i % 5 === 0)];
    for (const p of some) { const q = now(p, d), v = pick(q); writeParam(d, { ...q, dynamic: undefined }, v); p.after?.(d, v, api.ctx); send(p.send(v, api.ctx, d)); }
    same('patch', await o.fetch(api), d, 'after the single changes');
    for (const n of [0, 1]) assert.deepEqual([...new Set(chain.slice(n * T.L.links, (n + 1) * T.L.links).map((p) => readParam(d, p)))].length, T.L.links, 'each effect once');
  });

  test(`${N}: the number the page sends is the setting the OS has, by its own table`, { skip }, async () => {
    const { send, api, b } = on(), o = obj('patch'), d = await o.fetch(api), table = M.params(b, 5);
    const rows = fw.PATCH.filter((_r, i) => i % 40 === 7);
    for (const [no, sx] of rows) {
      const p = T.BUILT.patch.bySx.get(sx); if (!o.params.includes(p) || SW.includes(p) || p.group === 'Effect chain') continue;
      assert.equal(table[no].sx, sx);
      assert.deepEqual([p.min, p.max], [table[no].min, table[no].max]);
      const q = now(p, d), v = pick(q); writeParam(d, { ...q, dynamic: undefined }, v); p.after?.(d, v, api.ctx); send(p.send(v, api.ctx, d));
      assert.equal(M.get(b, 5, no), p.get(d), `${sx.toString(16)} ${p.label}`);
    }
  });

  test(`${N}: an assign that is on moves the target the page names, over the range it shows`, { skip }, async () => {
    const { send, raw, api, b } = on(), o = obj('patch'), d = o.init(), g = (l) => o.params.find((q) => q.group === 'Assign 1' && q.label === l);
    const change = (q, v) => { const x = now(q, d); writeParam(d, { ...x, dynamic: undefined }, v); q.after?.(d, v, api.ctx); send(q.send(v, api.ctx, d)); };
    send(o.sendAll.build(d, api.ctx));
    change(g('Source'), now(g('Source'), d).options.find(([, t]) => t === 'CC#1')[0]); change(g('Switch 1'), 1);
    const targets = [...T.TARGETS].filter(([v, t]) => v < 0x3800 && t.max - t.min > 1 && !/chain|PU Select/i.test(t.name));
    const ordered = targets.filter(([sx]) => T.BUILT.patch.bySx.get(sx).order); assert.equal(ordered.length, id === 'vg99' ? 4 : 9);
    for (const [sx, t] of [...ordered, ...targets.filter((_t, i) => i % 60 === 30)]) {
      const p = T.BUILT.patch.bySx.get(sx), got = [];
      raw([0xb0, 1, 64], 12); change(g('Target 1'), sx); b.run(3e7);
      for (const v of [0, 127]) { raw([0xb0, 1, v], 12); got.push(M.get(b, 5, p.no)); }
      assert.deepEqual(got, p.order ? [p.order[0], p.order.at(-1)] : [t.min, t.max], `${sx.toString(16)} ${t.name}`);
    }
    change(g('Switch 1'), 0);
  });

  test(`${N}: selections, names, storing and a power cycle`, { skip }, async () => {
    const { send, api, b } = on(), o = obj('patch'), s = o.slots, sys = obj('system'), nameNow = async (x) => o.name(await o.fetch(x));
    const names = []; await s.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 200); assert.ok(new Set(names).size > 100);
    for (const i of [0, 73, 199]) { const d = await s.fetch(api, 1, i); assert.equal(o.name(d), names[i]); assert.equal(await s.fetchName(api, 1, i), names[i]); }
    const mine = fill(o); o.setName(mine, 'Kept in flash');
    const before = [await s.fetchName(api, 0, 149), await s.fetchName(api, 0, 151)];
    send(s.store(0, 150, api.ctx, mine)); assert.equal(await s.stored(api, 0, 150, mine), true);
    const direct = fill(o); o.setName(direct, 'Straight in'); send(def.tidySend(T.writeParts(T.BUILT.patch, direct, 0, T.userAt(12)))); // a file with a user patch
    assert.equal(await s.stored(api, 0, 12, direct), true);
    const sysd = await sys.fetch(api), bpm = sys.params.find((p) => p.label === 'D Beam Disable'), want = 1 - readParam(sysd, bpm); writeParam(sysd, bpm, want); send(bpm.send(want, api.ctx, sysd));
    const vol = sys.params.find((p) => p.group === 'GK volume' && p.label === 'Function'); writeParam(sysd, vol, 1); send(vol.send(1, api.ctx, sysd)); // (the VB-99's GK volume sets the patch level at once)
    b.run(1e9); unit = null;
    const two = power(b.flash[1].mem.slice());
    assert.equal(readParam(await sys.fetch(two.api), bpm), want);
    assert.deepEqual([await s.fetchName(two.api, 0, 149), await s.fetchName(two.api, 0, 151)], before, 'the patches beside it');
    for (const [i, d] of [[150, mine], [12, direct]]) { two.send(s.recall(0, i, two.api.ctx)); same('patch', await o.fetch(two.api), d, `user patch ${i + 1} after a power cycle`); assert.equal(await nameNow(two.api), o.name(d)); }
  });
}

// The Roland VG-99 / VB-99 editor against the units' own OS in tools/roland/gr (tests/roland-vg99-emu.test.js, tests/roland-vb99-emu.test.js: one file a unit, so they can run side by side; skipped without the tools or the images): the tracked files
// are what the generators read, the requests get the blocks the editor expects, what the pages send is kept byte for byte, the display
// shows what the pages show, the selections load the patches they name, and stored patches and settings outlast a power cycle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { wrongHeaders } from './roland-header.js';
import { parseDt1, addrToInt, intToAddr, rq1 } from '../../js/core/midi/roland.js';

import { FAVORITES as PLACES } from '../../js/devices/defs/roland-vg-blocks.js';
import { step } from './random.js';

const tool = new URL('../../tools/roland/gr/vg.mjs', import.meta.url);
const M = existsSync(tool) ? await import(tool) : null;
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
let seed = 5;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };

/** The files that a generator writes are the tracked ones. job: the generator's name and arguments, out: [written, tracked] pairs. */
export const sameFiles = (what, ids, tool, args, pairs) => test(what, { skip: !(M && ids.every((x) => M.haveImage(x))) && 'no image' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'vg99-')), text = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  try {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../../tools/roland/gr/${tool}.mjs`, import.meta.url)), ...args(dir)], { encoding: 'utf8', timeout: 600000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    for (const [out, file] of pairs) assert.ok(text(join(dir, out)) === text(new URL(`../../js/devices/defs/${file}`, import.meta.url)), `${file} differs`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** Time for the unit to write to its flash (it waits a while after the last change). */
const settle = (b, cycles = 4e8) => b.run(cycles);

/** Every test of one unit. */
export async function suite(id) {
  const N = id === 'vg99' ? 'VG-99' : 'VB-99', skip = !M?.haveImage(id) && 'no image';
  const { default: def, _test: T } = await import(`../../js/devices/defs/roland-${id}.js`);
  const fw = await import(`../../js/devices/defs/roland-${id}-fw.js`);
  const obj = (k) => def.objects.find((o) => o.key === k);
  const SW = obj('patch').params.filter((p) => /^(ctl|fc|as1|as2|link)$/.test(p.section) && /^Switch \d$/.test(p.label));

  /** A started unit with the editor's side of the cable. flash: the memory of an earlier run (a power cycle). */
  function power(flash) {
    const b = M.up(id, 6e8, flash), ctx = { deviceId: 0, channel: 0, data: {}, loaded: {}, names: {}, settings: {} };
    const raw = (m, quiet) => M.split(M.talk(b, Array.from(m), quiet));
    /** A request's answer: complete as soon as the bytes that it asks for are in, else as with raw. */
    const answer = (m) => {
      const u = b.uarts[0], size = m[6] === 0x11 && m.length === 17 ? (m[11] << 21) | (m[12] << 14) | (m[13] << 7) | m[14] : 0;
      if (!size) return raw(m);
      u.out.length = 0; u.in.push(...m); let k = 0, got = [];
      for (; k < 40; k++) { b.run(1e6); if (u.out.at(-1) !== 0xf7) continue; got = M.split(u.out.filter((x) => x < 0xf8)); if (got.reduce((n, x) => n + x.length - 13, 0) >= size) return got; }
      return [...got.length ? got : M.split(u.out.filter((x) => x < 0xf8)), ...raw([])];
    };
    const send = (msgs) => { for (const m of list(msgs)) { assert.equal(def.skipOnSend(m), null, 'a message the editor holds back'); const gap = def.gapAfter(Uint8Array.from(m)); raw(m, gap >= 1000 ? 60 : gap >= 300 ? 30 : gap ? 15 : 1); } raw([], 3); };
    const client = { request: async (bytes, { collect }) => { for (const m of answer(bytes)) collect({ raw: Uint8Array.from(m) }); } };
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

  test(`${N}: whole messages with a wrong header: no answer, nothing changed`, { skip }, () => {
    const { raw, ctx } = power(), o = obj('patch'), p = o.params.find((x) => x.max >= 100 && !x.dynamic && !x.options && (x.nibbles || x.size || 1) === 1), d = o.init(); writeParam(d, p, 41); const write = list(p.send(41, ctx, d))[0], get = rq1(T.MODEL, 0, Array.from(write).slice(7, 11), 1);
    const now = () => { const r = raw(get, 10); assert.equal(r.length, 1); return parseDt1(Uint8Array.from(r[0]), T.MODEL).data[0]; }, was = now(); assert.notEqual(was, 41);
    for (const [what, m] of wrongHeaders(get, T.MODEL)) if (what !== 'a wrong checksum') assert.deepEqual(raw(m, 10), [], `a request with ${what}`);
    for (const [what, m] of wrongHeaders(write, T.MODEL)) { raw(m, 10); if (what !== 'a wrong checksum') assert.equal(now(), was, `a write with ${what}`); }
    assert.equal(now(), 41, 'their OS does not look at the sum'); writeParam(d, p, 42); raw(list(p.send(42, ctx, d))[0], 10); assert.equal(now(), 42);
  });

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
    // (the OS shortens the range of a PU Select target with some guitar types: its MIN and MAX stay)
    const onPu = (p) => { const m = /^(?:Min|Max)( \d)?$/i.exec(p.label), t = m && ps.find((x) => x.group === p.group && x.label === `Target${m[1] ?? ''}`); return !!t && PU.has(t.get(d)); };
    for (const p of some) { if (onPu(p)) continue; const q = now(p, d), v = pick(q); writeParam(d, { ...q, dynamic: undefined }, v); p.after?.(d, v, api.ctx); send(p.send(v, api.ctx, d)); }
    const got = await o.fetch(api); for (const p of ps) if (onPu(p)) p.set(d, p.get(got)); // (such a type chosen now shortened them)
    same('patch', got, d, 'after the single changes');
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

  // the page's own buttons on the running unit: forms and questions are answered by the test
  function desk() {
    const u = on(), P = T.BUILT.patch, objectData = {};
    const client = { ...u.api.g.client, send: async (m) => { u.raw(m, 4); } };
    const g = { client, wait: async (ms) => { u.b.run(ms * 1e5); }, entry: { id }, setBusy() {}, on: () => () => {}, emit() {}, error: (e) => assert.fail(e), objectData, setObjectData: (k, d) => { objectData[k] = d; }, host: { library: { put: async () => {} } } };
    const press = (o, label, form) => o.actions.find((a) => a.label === label).run({ g, ctx: u.ctx, toast: (t) => assert.doesNotMatch(t, /only in part/), confirm: async () => true, form: async () => form, get data() { return objectData.fav; }, setData: (d) => { objectData.fav = d; } });
    return { u, P, g, press, objectData, api: u.api };
  }
  test(`${N}: a stored favorite leaves the edited patch as it plays`, { skip }, async () => {
    const { u, g, api } = desk(), patch = obj('patch'), o = obj('fav'), d = patch.init(), [t, x] = [...T.X.types].at(-1), full = { ...api, g, toast: (m) => assert.fail(m) };
    patch.nameField.set(d, 'EDITED'); u.send(patch.sendAll.build(d, u.ctx)); const was = await patch.fetch(api), f = await o.slots.fetch(api, t, 9); for (const p of x.own) p.set(f, p.default);
    const msgs = o.slots.store(t, 9, u.ctx, f); u.send(msgs); settle(u.b); assert.notDeepEqual(await patch.fetch(api), was, 'the OS loads its patch again');
    u.send(patch.sendAll.build(d, u.ctx)); assert.equal(await def.beforeWrite(full, msgs, {}), true); u.send(msgs); assert.equal(await o.slots.stored(full, t, 9, f), true); assert.deepEqual(await patch.fetch(api), was);
  });

  const flashOf = (b) => Uint8Array.from(b.flash[1].mem), differs = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);

  test(`${N}: copy and exchange do what the page expects, in the patch that plays only`, { skip }, async () => {
    const { u, P, press, api } = desk(), patch = obj('patch'), X = T.X, was = flashOf(u.b);
    const jobs = [...X.EXCHANGES.map((_, i) => ['Exchange parts', i]), ...X.COPIES.map((_, i) => ['Copy part', i]).filter((_, i) => i % 4 === 1)];
    for (const link of id === 'vg99' ? [0, 1] : [0]) for (const [label, i] of link ? [['Exchange parts', 0], ['Copy part', 0], ['Copy part', 1]] : jobs) {
      const [s, d] = (label === 'Copy part' ? X.COPIES : X.EXCHANGES)[i], from = s === d ? 200 + rnd(200) : X.NOW, x = patch.init();
      for (const p of patch.params) if (p.kind !== 'char' && !/^(ctl|fc|as1|as2|patch|send)$/.test(p.section) && !p.set.toString().includes('findIndex') && !p.after) p.set(x, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
      if (link !== undefined && id === 'vg99') P.byNo.get(1152).set(x, link);
      u.send(patch.sendAll.build(x, u.ctx)); const a = await patch.fetch(api), src = from === X.NOW ? a : await T.fetchParts(api, P, T.presetAt(from - 200));
      assert.equal(await press(patch, label, { part: String(i), from: String(from) }), true);
      const z = await patch.fetch(api), want = X.moved(a, src, s, d, label === 'Exchange parts');
      // (a new guitar type can shorten the range of an assign: MIN and MAX that nobody moved)
      assert.deepEqual(P.all.filter((p) => p.read(z) !== p.read(want) && !(/^(MIN|MAX)$/.test(p.name) && p.read(want) === p.read(a))).map((p) => `${p.no} ${p.name}: ${p.read(z)}, not ${p.read(want)}`), [], `${label} ${X.blocks.get(s).name} ${X.blocks.get(d).name} ${from}`);
    }
    assert.equal(differs(was, flashOf(u.b)), 0, 'nothing in the memory changed');
    u.send(patch.sendAll.build(patch.init(), u.ctx));
  });

  test(`${N}: the favorites a page stores are the ones the unit's own store makes (every type with VG_ALL=1, else a sample), and outlast a power cycle`, { skip }, async () => {
    const { u, P, press, api, objectData } = desk(), X = T.X, o = obj('fav'), patch = obj('patch'), kept = [], n = PLACES[id].length;
    for (const [t, x] of [...X.types].filter((_, k, l) => process.env.VG_ALL || k % 9 === 0 || k > l.length - 3)) {
      const i = rnd(9), d = await o.slots.fetch(api, t, i);
      for (const p of x.own) { const q = now(p, d); if (!q.hidden) p.set(d, q.options ? pick(q) : q.min + rnd(q.max - q.min + 1)); }
      o.nameField.set(d, `T${t} ${i}`); u.send(o.slots.store(t, i, u.ctx, d)); settle(u.b);
      const y = await o.slots.fetch(api, t, i); assert.equal(await o.slots.stored(api, t, i, d), true, x.label); kept.push([t, i, y]);
      // into the patch, then stored by the unit itself (72 00 01 00) into the next favorite: the same bytes in every place
      const place = rnd(x.places.length); objectData.fav = y; assert.equal(await press(o, 'Use in patch', { at: String(place) }), true, x.label);
      const row = PLACES[id].findIndex((r) => r[1] === x.places[place].no); assert.ok(row >= 0 && row < n);
      u.raw([0xf0, 0x41, 0, ...T.MODEL, 0x12, 0x72, 0, 1, 0, row >> 7, row & 127, i + 2, (256 - ((0x72 + 1 + (row >> 7) + (row & 127) + i + 2) & 127)) & 127, 0xf7], 15); settle(u.b);
      const nos = x.places.flatMap((q) => q.nos).map((k) => P.byNo.get(k)).filter(Boolean);
      const page = async (s) => { const m = new Map(); for (const p of nos) m.set(p.sx, null); const all = await T.fetchParts(api, P, X.pageOf(t, s)); return nos.map((p) => p.read(all)).join(); };
      assert.equal(await page(i + 1), await page(i), `${x.label}: the unit's own store`);
    }
    u.send(patch.sendAll.build(patch.init(), u.ctx));
    const again = power(flashOf(u.b)); for (const [t, i, y] of kept) assert.deepEqual(await o.slots.fetch(again.api, t, i), y, `${X.types.get(t).label} after a power cycle`);
  });

  test(`${N}: a favorite that only got a new name keeps it over a power cycle, from the page and from a file`, { skip }, async () => {
    const { u, api } = desk(), X = T.X, o = obj('fav'), [t, x] = [...X.types].at(3), want = new Map([[2, 'NEW NAME'], [7, 'FROM A FILE']]);
    const d = await o.slots.fetch(api, t, 2); o.nameField.set(d, want.get(2)); u.send(o.slots.store(t, 2, u.ctx, d)); settle(u.b);
    const f = await o.slots.fetch(api, t, 7), name = o.slots.store(t, 7, u.ctx, (o.nameField.set(f, want.get(7)), f))[0], out = def.tidySend([Uint8Array.from(name)], u.ctx); assert.equal(out.length, 3); u.send(out.map((m) => Array.from(m))); settle(u.b, 1e9);
    const again = power(flashOf(u.b)); for (const [i, n] of want) assert.equal(o.slots.name(await o.slots.fetch(again.api, t, i)), n, x.label);
  });

  test(`${N}: Initialize patch empties the selected user patch and no other memory; Put back restores it`, { skip }, async () => {
    const { u, P, press, api } = desk(), patch = obj('patch'), at = (n) => T.fetchParts(api, P, T.userAt(n));
    const sel = (n) => { u.raw(T.select && patch.slots.recall(n < 200 ? 0 : 1, n % 200, u.ctx)[0], 30); u.b.run(2e8); };
    sel(205); const f0 = flashOf(u.b); assert.equal(await press(patch, 'Initialize patch'), false); assert.equal(differs(f0, flashOf(u.b)), 0);
    sel(11); const was = await at(11), near = [await at(10), await at(12)];
    assert.equal(await press(patch, 'Initialize patch'), true); settle(u.b, 1e9); const e = await at(11); assert.notDeepEqual(e, was); assert.equal(String.fromCharCode(...e.slice(0, 16)).trim(), '');
    assert.deepEqual([await at(10), await at(12)], near);
    // as at every load of a patch without them, the OS of the VB-99 sets the GK volume and, from the knob, the level itself
    const z = await patch.fetch(api); assert.deepEqual(P.all.filter((p) => p.read(z) !== p.read(e) && !(id === 'vb99' && (p.group === 'GK volume' || p.name === 'V-BASS LEVEL'))).map((p) => `${p.no} ${p.name}`), []);
    assert.equal(await press(patch, 'Put back'), true); settle(u.b, 1e9); assert.deepEqual(await at(11), was);
    const again = power(flashOf(u.b)); assert.deepEqual(await T.fetchParts(again.api, P, T.userAt(11)), was);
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
    settle(b, 1e9); unit = null;
    const two = power(b.flash[1].mem.slice());
    assert.equal(readParam(await sys.fetch(two.api), bpm), want);
    assert.deepEqual([await s.fetchName(two.api, 0, 149), await s.fetchName(two.api, 0, 151)], before, 'the patches beside it');
    for (const [i, d] of [[150, mine], [12, direct]]) { two.send(s.recall(0, i, two.api.ctx)); same('patch', await o.fetch(two.api), d, `user patch ${i + 1} after a power cycle`); assert.equal(await nameNow(two.api), o.name(d)); }
  });
}

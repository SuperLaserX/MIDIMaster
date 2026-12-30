// Roland R-8M: the editor without a unit. Layouts, addresses, packing, the demo unit, the rules of a list sent back,
// translators. The same editor against the unit's own operating system: roland-r8m-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/roland-r8m-data.js';
import def from '../js/devices/defs/roland-r8m.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const { upTo } = D;
const list = (out) => (!out || !out.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const obj = (k) => def.objects.find((o) => o.key === k);
const byKey = (o, k) => o.params.find((p) => p.key === k);
const hx = (a) => Array.from(a, (v) => v.toString(16).padStart(2, '0')).join(' ');
const view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
let seed = 3; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
function randomData(k) {
  const o = obj(k), d = D.init(k);
  for (const p of o.params) { if (p.readOnly) continue; const v = values(view(p, d, {})); writeShown(d, p, v[rnd(v.length)], {}); }
  return D.clean(k, d);
}

/** The editor connected to the definition's own demo unit. */
function bench(deviceId = 15) {
  const sim = def.simulate(), objectData = {}, loadedKeys = new Set(), toasts = [], sent = [];
  const g = {
    objectData, loadedKeys, deviceId,
    get ctx() { return { deviceId: this.deviceId, channel: 0, data: objectData, loaded: loadedKeys, names: {} }; },
    setObjectData(k, d) { objectData[k] = Uint8Array.from(d); loadedKeys.add(k); }, emit() {}, setBusy() {},
    client: {
      async request(bytes, o) {
        const got = [];
        for (const q of sim.handle(bytes) ?? []) { const raw = Uint8Array.from(q); if (o.collect({}, raw)) { got.push(raw); if (o.complete?.(got)) return { messages: got, complete: true }; } }
        if (!got.length) throw new Error('No reply from the unit within 1 ms');
        return { messages: got, partial: true };
      },
    },
  };
  const api = { g, get ctx() { return g.ctx; }, send: (out) => { for (const q of list(out)) { sent.push(Uint8Array.from(q)); sim.handle(Uint8Array.from(q)); } }, toast: (t) => toasts.push(t) };
  const dump = () => def.fullDump.flatMap((st) => { const got = []; for (const q of sim.handle(Uint8Array.from(st.bytes(g.ctx)))) { const raw = Uint8Array.from(q); if (st.accept(raw)) got.push(raw); } assert.ok(st.expect(got), st.label); return got; });
  return { sim, g, api, toasts, sent, dump };
}

test('R-8M: the definition', () => {
  assert.equal(def.identity, false);
  assert.deepEqual(def.sysex, { manufacturer: [0x41], model: [0x36], deviceIdDefault: 15 });
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['patch', 1191], ['feel', 336], ['setup', 268]]);
  assert.match(def.coverage, /OS 1\.04/); assert.match(def.coverage, /emulator, not on a real R-8M/);
  for (const s of def.unitSetup) {
    assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && (s.when ?? '').length <= 30 && (s.more ?? '').length <= 170, `${s.name}: the lengths of the Connect page`);
    assert.match(s.need, /\.$/);
  }
  assert.equal(def.unitSetup[0].required, true);
  for (const o of def.objects) {
    assert.equal(o.init().length, o.size);
    const secs = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      assert.ok(secs.has(p.section), `${o.key} ${p.key}: its section is a tab`);
      assert.ok(p.offset >= 0 && p.offset + p.len <= o.size && p.label && p.group, `${o.key} ${p.key}`);
      const v = view(p, o.init(), {});
      assert.ok(v.options ? v.options.length > 1 : paramRange(v).max > paramRange(v).min, `${o.key} ${p.key}: a list or a range`);
      for (const text of [p.help, p.label]) assert.ok(!text || !/\b(should|please|e\.g\.)\b|n't/.test(text), `${o.key} ${p.key}: the text rules`);
    }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: every key once`);
    same(D.clean(o.key, o.init()), o.init(), `${o.key}: the start values are in range`);
  }
  // every value with an address has a parameter, except the name (its text box) and the value of a PFM section that is not in use
  const covered = new Uint8Array(1191);
  for (const p of obj('patch').params) covered.fill(1, p.offset, p.offset + p.len);
  assert.deepEqual(upTo(1191).filter((i) => !covered[i]), [...upTo(8), ...upTo(4).map((s) => D.pfmAt(s) + 20)]);
  for (const k of ['feel', 'setup']) { const c = new Uint8Array(D.SIZE[k]); for (const p of obj(k).params) c.fill(1, p.offset, p.offset + p.len); assert.ok(c.every(Boolean), `${k}: every value has a parameter`); }
});
function same(a, b, msg) { const bad = []; for (let i = 0; i < Math.max(a.length, b.length) && bad.length < 8; i++) if (a[i] !== b[i]) bad.push(`[${i}] ${a[i]} / ${b[i]}`); assert.ok(a.length === b.length && !bad.length, `${msg}: ${a.length} / ${b.length} values; ${bad.join(', ')}`); }

test('R-8M: addresses and messages', () => {
  assert.deepEqual(D.addressOf('patch', 0), [0, 0, 0]);
  assert.deepEqual(D.addressOf('patch', byKey(obj('patch'), 'layer').offset), [1, 0, 3]);
  assert.deepEqual(D.addressOf('patch', byKey(obj('patch'), 'c8.prm').offset), [1, 9, 2]);
  assert.deepEqual(D.addressOf('patch', byKey(obj('patch'), 'n21.media').offset), [1, 0x15, 0]);
  assert.deepEqual(D.addressOf('patch', byKey(obj('patch'), 'n108.noteOff').offset), [1, 0x6c, 0x0b]);
  assert.deepEqual(D.addressOf('patch', byKey(obj('patch'), 'p3.noteOff').offset), [2, 3, 0x17]);
  assert.deepEqual(D.addressOf('feel', byKey(obj('feel'), 'f7.rDepth').offset), [3, 7, 0x29]);
  assert.deepEqual(D.addressOf('setup', byKey(obj('setup'), 'pgm127.feel').offset), [4, 1, 0x7f]);
  assert.deepEqual(D.addressOf('setup', byKey(obj('setup'), 'unit').offset), [4, 2, 8]);
  for (const k of D.KEYS) for (const b of D.blocksOf(k)) assert.deepEqual(D.placeOf([b.a[0], b.a[1], b.size - 1]), { key: k, at: b.at + b.size - 1, left: 1 });
  assert.equal(D.placeOf([1, 0x15, 12]), null); assert.equal(D.placeOf([5, 0, 0]), null);
  // a value: its bytes at its address
  const o = obj('patch'), d = o.init(), ctx = { deviceId: 15 };
  writeShown(d, byKey(o, 'n36.pitch'), -5, ctx);
  assert.equal(hx(list(o.sendParam(byKey(o, 'n36.pitch'), -5, d, ctx))[0]), 'f0 41 0f 36 12 01 24 02 7b 7f 5f f7');
  assert.equal(formatParam(byKey(o, 'n36.pitch'), -5), '-50'); assert.equal(formatParam(byKey(o, 'n36.pitch'), 480), '4800');
  writeShown(d, byKey(o, 'p1.kfDecay'), -9, ctx);
  assert.equal(hx(list(o.sendParam(byKey(o, 'p1.kfDecay'), -9, d, ctx))[0]), 'f0 41 0f 36 12 02 01 09 77 7d f7');
  // the name and the Feel offsets go by the bulk areas
  const named = o.nameField.set(d, 'PLAN L$%xyz');
  assert.equal(o.nameField.get(named), 'PLAN Lxy', 'characters the unit does not have are left out');
  assert.equal(hx(list(o.nameField.send(named, ctx))[0]), 'f0 41 0f 36 12 10 00 00 00 05 0c 04 01 04 0e 04 00 02 0c 04 08 07 09 07 13 f7');
  assert.ok(o.nameField.help.length <= 170 && /8 characters/.test(o.nameField.help));
  const fo = obj('feel'), f = fo.init();
  writeShown(f, byKey(fo, 'f2.ofs3'), -5, ctx);
  assert.equal(hx(list(fo.sendParam(byKey(fo, 'f2.ofs3'), -5, f, ctx))[0]), 'f0 41 0f 36 12 11 00 66 0b 0f 6f f7', 'set 3, step 4: nibbles 102 and 103 of the temporary area');
  assert.equal(hx(list(fo.sendParam(byKey(fo, 'f2.sens'), -7, (writeShown(f, byKey(fo, 'f2.sens'), -7, ctx), f), ctx))[0]), 'f0 41 0f 36 12 03 02 28 79 5a f7');
  // requests and the bulk areas
  assert.equal(hx(D.rq1(15, [0, 0, 0], 8)), 'f0 41 0f 36 11 00 00 00 00 00 08 78 f7');
  assert.deepEqual([D.areaAddr('patchTemp'), D.areaAddr('feelTemp'), D.areaAddr('patch', 0), D.areaAddr('patch', 1), D.areaAddr('patch', 8), D.areaAddr('patch', 31), D.areaAddr('feel', 0), D.areaAddr('feel', 15), D.areaAddr('setup')], [[0x10, 0, 0], [0x11, 0, 0], [0x12, 0, 0], [0x12, 0x10, 0], [0x13, 0, 0], [0x15, 0x70, 0], [0x16, 0, 0], [0x16, 0x2d, 0], [0x17, 0, 0]]);
  for (const [kind, n] of [['patchTemp', 0], ['feelTemp', 0], ['patch', 0], ['patch', 31], ['feel', 15], ['setup', 0]]) {
    const size = D.NIB[D.areaKey(kind)], base = D.linear(D.areaAddr(kind, n));
    assert.deepEqual(D.areaOf(base), { kind, n, off: 0 }); assert.deepEqual(D.areaOf(base + size - 1), { kind, n, off: size - 1 });
  }
  assert.equal(D.areaOf(D.linear(D.areaAddr('patch', 0)) + 1410), null, 'between two patches of the memory');
  assert.equal(D.areaOf(D.linear([0x18, 0, 0])), null, 'the RAM card is not covered');
  const msgs = D.bulkMessages(15, 'patch', 1, new Uint8Array(1410));
  assert.deepEqual(msgs.map((q) => [hx(q.slice(5, 8)), q.length - 10]), [['12 10 00', 256], ['12 12 00', 256], ['12 14 00', 256], ['12 16 00', 256], ['12 18 00', 256], ['12 1a 00', 130]]);
  assert.equal(D.parse(Uint8Array.from([...msgs[0].slice(0, -2), 1, 0xf7])), null, 'a wrong sum is no data');
});

test('R-8M: packing into the bulk areas and back', () => {
  for (const k of D.KEYS) {
    for (let i = 0; i < 40; i++) {
      const d = randomData(k), nib = D.pack[k](d);
      assert.equal(nib.length, D.NIB[k]); assert.ok(nib.every((v) => v < 16));
      same(D.unpack[k](nib), d, `${k}: packed and unpacked`);
    }
    same(D.unpack[k](D.pack[k](obj(k).init())), obj(k).init(), `${k}: the start values`);
  }
  // values out of range are put into range (a file from elsewhere)
  const wild = D.clean('patch', new Uint8Array(1191).fill(0x7f));
  assert.equal(readParam(wild, byKey(obj('patch'), 'n21.pitch')), -1); assert.equal(wild[D.noteAt(21) + 7], 12); assert.equal(wild[D.P.basic], 15); assert.equal(D.getName(wild), '');
  const feel = D.clean('feel', new Uint8Array(336).fill(0x40));
  assert.equal(readParam(feel, byKey(obj('feel'), 'f0.sens')), -7); assert.equal(readParam(feel, byKey(obj('feel'), 'f0.ofs0')), -99);
  assert.equal(D.clean('feel', new Uint8Array(336))[0x27], 1, 'Refer Velo starts at 1');
});

test('R-8M: lists, names and the texts of the display', () => {
  assert.equal(D.INSTS.length, 68); assert.equal(new Set(D.INSTS).size, 68);
  assert.deepEqual([D.keyName(0), D.keyName(1), D.keyName(12), D.keyName(60), D.keyName(127)], ['C -', 'C#-', 'C 0', 'C 4', 'G 9']);
  assert.deepEqual([D.patchCode(0), D.patchCode(31), D.patchCode(32), D.patchCode(63), D.patchCode(64)], ['I-01', 'I-32', 'C-01', 'C-32', '----']);
  assert.deepEqual([D.feelCode(0), D.feelCode(15), D.feelCode(16), D.feelCode(31), D.feelCode(32), D.feelCode(33)], ['I-01', 'I-16', 'C-01', 'C-16', 'OFF', '----']);
  assert.deepEqual([D.notePage(0, 29), D.notePage(1, 29), D.notePage(1, 60), D.notePage(1, 61), D.notePage(1, 77), D.notePage(1, 108), D.notePage(0, 108)], ['NOTE 29(F 1)', 'LAYER29(F 1)-1', 'LAYER60(C 4)-1', 'NOTE 61(C#4)', 'LAYER29(F 1)-2', 'LAYER60(C 4)-2', 'NOTE 108(C 8)']);
  const o = obj('patch'), d = o.init();
  // the instrument list follows the media
  const inst = byKey(o, 'n36.inst');
  d[D.noteAt(36)] = 1; assert.equal(view(inst, d).options[49][1], '50:COWBEL1');
  d[D.noteAt(36)] = 5; assert.equal(view(inst, d).options[49][1], '50');
  assert.deepEqual(byKey(o, 'c4.prm').options.map(([, l]) => l), ['PITCH', 'DECAY', 'NUANCE', 'PANPOT']);
  assert.deepEqual(byKey(o, 'c5.prm').options, [[1, 'DECAY'], [2, 'NUANCE'], [3, 'PANPOT']], 'CTRL5 to CTRL8 do not change the pitch');
  assert.equal(formatParam(byKey(o, 'p0.kfPan'), 5), 'OFF'); assert.equal(formatParam(byKey(o, 'p0.kfNuance'), 0), '-2');
  assert.equal(formatParam(byKey(o, 'p0.refer'), 72), '72 (C 5)'); assert.equal(formatParam(byKey(o, 'p0.kfPitch'), 10), '100');
  // the notes as a table, named as the unit names its instruments
  const kit = o.kit, demo = def.simulate().state.temp.patch, map = kit.maps(demo)[0];
  assert.equal(o.sections.some((s) => s.key === kit.section), true);
  assert.equal(map.kit.label, 'DEMO KIT');
  assert.deepEqual(map.kit.notes.find((x) => x.note === 36), { note: 36, label: 'I-01 DRY_K1', title: 'NOTE 36(C 2)' });
  for (const c of kit.columns) assert.equal(kit.param('inst', c.key, 36).key, `n36.${c.key}`);
  assert.equal(kit.param('inst', 'media', 20), null); assert.equal(kit.param('inst', 'media', 109), null);
  assert.equal(kit.channel('inst', { loadedKeys: new Set(['patch']), objectData: { patch: demo } }), 9, 'the INST section of the demo kit receives on channel 10');
  // MIDI channels page: INST and the four PFM sections
  const m = o.multi;
  assert.deepEqual(upTo(m.count).map((i) => [m.partLabel(i), m.section(i)]), [['INST', 'common'], ['PFM1', 'pfm1'], ['PFM2', 'pfm2'], ['PFM3', 'pfm3'], ['PFM4', 'pfm4']]);
  for (const i of upTo(m.count)) for (const c of m.columns) for (const label of c.params) assert.equal(o.params.filter((p) => p.section === m.section(i) && p.label === label).length, 1, `${m.partLabel(i)}: one ${label}`);
  // the Feel offsets are a step grid with a line on what a step sets
  const fo = obj('feel'), info = fo.groupInfo[D.FG.groove];
  assert.ok(info.note.length > 20 && info.steps.end === 'Type' && info.steps.lanes.Ofs);
  assert.equal(fo.params.filter((p) => p.section === 'set1' && /^Ofs step \d+$/.test(p.label)).length, 16);
  const steps = fo.init(); steps[4] = 15;
  assert.equal(readParam(steps, byKey(fo, 'f0.type')), 16, 'the page takes the number of the display: 16 steps');
  writeShown(steps, byKey(fo, 'f0.type'), 1, {}); assert.equal(steps[4], 0);
  // program table: numbers and names
  const so = obj('setup'), pick = byKey(so, 'pgm0.patch');
  assert.equal(pick.options.length, 65); assert.deepEqual(pick.options[32], [32, 'C-01']);
  assert.deepEqual(pick.dynamic(so.init(), { names: { patch: new Map([['I:3', 'Jazz    ']]) } }).options[3], [3, 'I-04 Jazz']);
  assert.deepEqual(byKey(so, 'pgm0.feel').options.slice(-2), [[32, 'OFF'], [33, '----']]);
  assert.deepEqual(so.namesFrom, ['patch']);
});

test('R-8M: the demo unit; reading, Send, Store and Mem Protect', async () => {
  const b = bench(9), po = obj('patch'), fo = obj('feel'), so = obj('setup');
  const d = await po.fetch(b.api);
  assert.equal(b.g.deviceId, 15, 'the editor finds the device ID');
  assert.match(b.toasts[0], /Control Ch 16: device ID 15 set/);
  assert.equal(po.name(d), 'DEMO KIT');
  same(d, b.sim.state.temp.patch, 'the patch of the demo unit');
  const kinds = po.kit.maps(d)[0].kit.notes.map((x) => x.note);
  assert.ok(kinds.includes(36) && kinds.includes(38) && kinds.includes(42) && kinds.length > 12, `a kit of our own: ${kinds.join(' ')}`);
  same(await fo.fetch(b.api), fo.init(), 'the Feel patch');
  const setup = await so.fetch(b.api);
  assert.deepEqual(Array.from(setup.subarray(D.SU.info)), [15, 1, 0], 'Control Ch 16, SysEx ON, Mem Protect OFF');
  // names of the memory
  assert.equal(await po.slots.fetchName(b.api, 'I', 0), 'DEMO KIT'); assert.equal(await po.slots.fetchName(b.api, 'I', 31), 'INIT 32');
  assert.equal(po.slots.slotLabel('I', 8), 'I-09'); assert.equal(fo.slots.count, 16); assert.equal(fo.slots.scannable('I'), false);
  // Send: the temporary area; Store: the memory
  const mine = randomData('patch'), feel = randomData('feel');
  assert.equal(po.sendAll.memory, false); assert.equal(fo.sendAll.memory, false);
  b.api.send(po.sendAll.build(mine, b.g.ctx)); b.api.send(fo.sendAll.build(feel, b.g.ctx));
  same(await po.fetch(b.api), mine, 'Send: the patch plays'); same(await fo.fetch(b.api), feel, 'Send: the Feel patch plays');
  assert.equal(await po.slots.fetchName(b.api, 'I', 4), 'INIT 05', 'the memory is as before');
  b.api.send(po.slots.store('I', 4, b.g.ctx, mine)); b.api.send(fo.slots.store('I', 15, b.g.ctx, feel));
  assert.equal(await po.slots.stored(b.api, 'I', 4, mine), true); assert.equal(await fo.slots.stored(b.api, 'I', 15, feel), true);
  same(await po.slots.fetch(b.api, 'I', 4), mine, 'the patch is in I-05'); same(await fo.slots.fetch(b.api, 'I', 15), feel, 'the Feel patch is in I-16');
  assert.doesNotMatch(po.slots.storeQuestion('I', 4, b.g.ctx), /Mem Protect/, 'the Setup is read and says Mem Protect is OFF');
  // Play: the stored patch into the temporary area
  await po.slots.play(b.api, 'I', 0);
  assert.equal(D.getName(b.sim.state.temp.patch), 'DEMO KIT');
  // Mem Protect ON: nothing is stored, and the editor sees it
  b.sim.state.protect = true;
  b.api.send(po.slots.store('I', 5, b.g.ctx, mine));
  assert.equal(await po.slots.stored(b.api, 'I', 5, mine), false);
  assert.equal((await so.fetch(b.api))[D.SU.info + 2], 1, 'the Setup page shows Mem Protect ON');
  assert.match(po.slots.storeQuestion('I', 5, b.g.ctx), /^Store this patch into I-06\? This replaces what is there\. Mem Protect must be OFF on the unit \(EDIT, SETUP, PROTECT\)\.$/);
  // single values
  const p = byKey(po, 'n36.level');
  writeShown(mine, p, 7, b.g.ctx); b.api.send(po.sendParam(p, 7, mine, b.g.ctx));
  assert.equal(b.sim.state.temp.patch[D.noteAt(36) + 8], 7);
  const sw = byKey(so, 'sw3');
  writeShown(setup, sw, 1, b.g.ctx); b.api.send(so.sendParam(sw, 1, setup, b.g.ctx));
  assert.equal(b.sim.state.setup[D.SU.sw + 3], 1);
  assert.deepEqual(list(so.sendParam(byKey(so, 'protect'), 0, setup, b.g.ctx)), [], 'Mem Protect is read only');
  // SysEx OFF: the editor says what to set
  b.sim.state.on = false; def._test.stateOf(b.g).found = false;
  await assert.rejects(po.fetch(b.api), /The R-8M does not answer\. Set SysEx to ON \(EDIT, SETUP, MIDI\)\./);
});

test('R-8M: complete dump, library items, and the list sent back', async () => {
  const b = bench(), msgs = b.dump();
  assert.equal(msgs.length, 6 + 2 + 192 + 32 + 3);
  assert.deepEqual(def.fullDump.map((s) => s.entry), ['Patch', 'Feel patch', 'Patches', 'Feel patches', 'Setup'], 'one entry a bank');
  assert.equal(def.requests.length, 5);
  const items = def.libraryItems(msgs);
  assert.deepEqual(items.map((x) => x.object), ['patch', 'feel', ...Array(32).fill('patch'), ...Array(16).fill('feel'), 'setup']);
  assert.deepEqual(items.slice(0, 4).map((x) => x.label), ['Patch (temporary area) DEMO KIT', 'Feel patch (temporary area)', 'Patch I-01 DEMO KIT', 'Patch I-02 INIT 02']);
  assert.equal(items[34].label, 'Feel patch I-01'); assert.equal(items.at(-1).label, 'Setup');
  for (const it of items) { const o = obj(it.object); same(o.fromSyx(it.msgs), it.data, `${it.label}: its messages give its data`); assert.equal(it.data.length, o.size); }
  assert.equal(def.libraryItems(msgs.slice(1)).at(-1).label, 'Other messages', 'a patch that is not whole is no patch');
  // .syx of an object: the temporary area
  const po = obj('patch'), mine = randomData('patch');
  same(po.fromSyx(list(po.toSyx(mine, b.g.ctx))), mine, 'a patch file');
  const so = obj('setup'), su = randomData('setup');
  assert.deepEqual(list(so.toSyx(su, b.g.ctx)).map((q) => [hx(q.slice(5, 8)), q.length - 10]), [['04 00 00', 128], ['04 01 00', 128], ['04 02 00', 9]]);
  same(so.fromSyx(list(so.toSyx(su, b.g.ctx))).subarray(0, D.SU.info), su.subarray(0, D.SU.info), 'a Setup file');
  // what a message is
  assert.equal(def.describe(msgs[0]), 'R-8M Patch (temporary area), 256 values (device 15)');
  assert.equal(def.describe(D.bulkRequest(15, 'feel', 3)), 'R-8M request: Feel patch I-04 (device 15)');
  assert.equal(def.describe(D.dt1(3, [1, 0x24, 8], [9])), 'R-8M NOTE 36(C 2) Level (device 3)');
  assert.equal(def.describe(Uint8Array.from([0xf0, 0x41, 0, 0x28, 0x12, 0, 0, 0, 0, 0, 0xf7])), null, 'not an R-8M message');
  assert.equal(def.isRequest(D.rq1(15, [0, 0, 0], 8)), true); assert.equal(def.skipOnSend(D.rq1(15, [0, 0, 0], 8)), 'request');
  assert.equal(def.skipOnSend(D.dt1(15, [0x18, 0, 0], [1])), 'not R-8M data'); assert.equal(def.recognise(D.dt1(15, [0x18, 0, 0], [1])), false);
  // sent back into another unit, with its device ID
  const c = bench(); c.g.deviceId = 3; c.sim.state.dev = 3;
  c.sim.state.patch[9] = randomData('patch');
  assert.equal(def.sendQuestion(msgs), 'This replaces 32 patches, 16 Feel patches, the Setup in the memory of the R-8M. Mem Protect must be OFF on the unit (EDIT, SETUP, PROTECT). After the send, the editor reads them back.');
  assert.equal(def.sendQuestion(msgs.slice(0, 8)), null, 'the temporary areas alone: no question');
  assert.equal(def.sendQuestion(msgs.slice(-3)), 'This replaces the Setup in the memory of the R-8M.');
  const out = msgs.flatMap((q) => def.rewriteOnSend(q, c.g.ctx));
  assert.ok(out.every((q) => q[2] === 3));
  c.api.send(out);
  assert.deepEqual(await def.afterSend(c.api, out), { checked: 48, lost: [], unread: [] });
  same(c.sim.state.patch[9], b.sim.state.patch[9], 'the memory is the first unit\'s');
  // Mem Protect ON: the editor names what was not stored
  c.sim.state.patch[9] = randomData('patch'); c.sim.state.feel[2] = randomData('feel'); c.sim.state.protect = true;
  c.api.send(out);
  assert.deepEqual(await def.afterSend(c.api, out), { checked: 48, lost: ['Patch I-10', 'Feel patch I-03'], unread: [] });
  assert.equal(await def.afterSend(c.api, msgs.slice(0, 8)), null);
  // pauses
  assert.deepEqual([...new Set(out.map((q) => def.gapAfter(q)))], [20, 60]);
  assert.equal(def.gapAfter(D.dt1(15, [1, 0, 0], [1])), 10); assert.equal(def.gapAfter(D.rq1(15, [0, 0, 0], 8)), 0); assert.equal(def.gapAfter([0x90, 36, 100]), 0);
});

test('R-8M: what the unit sends on its own goes into the pages', () => {
  const po = obj('patch'), d = po.init(), ctx = { deviceId: 15, data: { patch: po.init(), feel: obj('feel').init() }, loaded: new Set(['patch', 'feel']) };
  const next = po.receive(D.dt1(15, [1, 0x24, 8], [9]), d);
  assert.equal(next[D.noteAt(36) + 8], 9); assert.equal(d[D.noteAt(36) + 8], 15, 'a new array');
  assert.equal(po.receive(D.dt1(15, [3, 0, 0], [1]), d), null, 'a Feel value is not the patch\'s');
  def.answer(D.dt1(15, [3, 1, 3], [2]), ctx);
  assert.equal(ctx.data.feel[D.SET_W + 3], 2);
  def.answer(D.dt1(15, D.size3(D.linear(D.areaAddr('patchTemp')) + 0x12), [3]), ctx);
  assert.equal(ctx.data.patch[D.P.basic], 3, 'a nibble of the bulk area: Receive Ch');
  assert.equal(def.answer(D.dt1(15, D.areaAddr('patch', 2), [1, 2]), ctx), null);
  same(ctx.data.feel.subarray(0, D.SET_W), obj('feel').init().subarray(0, D.SET_W), 'the memory is not the page');
});

test('R-8M: translators', () => {
  const po = obj('patch'), fo = obj('feel'), demo = def.simulate().state.temp.patch;
  const c = po.toCommon(demo);
  assert.equal(c.kind, 'rhythm'); assert.equal(c.name, 'DEMO KIT');
  const kick = c.notes.find((n) => n.note === 36);
  assert.deepEqual({ label: kick.label, name: kick.name, level: kick.level, pan: kick.pan }, { label: 'I-01 DRY_K1', name: 'Kick DRY_K1', level: 1, pan: 0 });
  const back = po.fromCommon(c, po.init());
  same(back.data, demo, 'an R-8M patch comes back whole');
  assert.deepEqual(back.report.mapped, ['the whole patch']);
  // a rhythm from elsewhere: the nearest instrument on the same note
  const other = { model: c.model, kind: 'rhythm', name: 'Other kit', notes: [{ note: 36, name: 'Kick 1', level: 0.5, pan: -1, coarse: 2, fine: 30 }, { note: 40, name: 'Snare tight', level: 1 }, { note: 42, name: 'Closed hi-hat' }, { note: 12, name: 'Kick low' }, { note: 60, name: 'Sitar' }] };
  const r = po.fromCommon(other, po.init()), d = r.data;
  assert.equal(po.name(d), 'Other ki');
  assert.equal(D.instLabel(d[D.noteAt(36)], d[D.noteAt(36) + 1]), 'I-01 DRY_K1');
  assert.equal(d[D.noteAt(36) + 8], 8); assert.equal(d[D.noteAt(36) + 7], 0); assert.equal(readParam(d, byKey(po, 'n36.pitch')), 23, '2 semitones and 30 cents');
  assert.match(D.instLabel(d[D.noteAt(40)], d[D.noteAt(40) + 1]), /_S\d?$|_S$/); assert.match(D.instLabel(d[D.noteAt(42)], d[D.noteAt(42) + 1]), /CLSD_H1/);
  assert.equal(r.report.approximated.length, 1); assert.match(r.report.dropped.join(' '), /2 drums/);
  same(D.clean('patch', d), d, 'in range');
  // Feel patches: for an R-8M only
  const feel = randomData('feel'), fc = fo.toCommon(feel);
  same(fo.fromCommon(fc, fo.init()).data, feel, 'a Feel patch comes back whole');
  const not = fo.fromCommon({ model: fc.model, kind: 'setup', extra: { family: 'roland-r8-r8-feel', memory: 'AAAA' } }, feel);
  same(not.data, feel, 'another unit\'s Feel patch changes nothing'); assert.match(not.report.dropped[0], /Only Feel patches of an R-8M/);
  assert.equal(obj('setup').mainlib, false); assert.equal(obj('setup').toCommon, undefined);
});

// Alesis Strike MultiPad editor (js/devices/defs/alesis-strike-multipad*.js): kit files, the USB drive, the pads table, the demo unit
// and the translator. Against the unit's own OS: alesis-strike-multipad-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, padMaps } from '../js/devices/defs/alesis-strike-multipad.js';
import * as F from '../js/devices/defs/alesis-strike-multipad-files.js';
import * as P from '../js/devices/defs/alesis-strike-multipad-params.js';
import * as D from '../js/devices/defs/alesis-strike-multipad-data.js';
import * as C from '../js/devices/defs/alesis-strike-multipad-drive.js';
import * as X from '../js/devices/defs/alesis-strike-multipad-translate.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key), get = (d, k) => readParam(d, par(k)), set = (d, k, v) => writeParam(d, shown(d, par(k)), v);
function shown(d, p) { return { ...p, ...(p.dynamic?.(d) ?? {}) }; }
const text = (d, k) => { const p = shown(d, par(k)); return p.options ? p.options.find(([v]) => v === get(d, k))?.[1] : formatParam(p, get(d, k)); };
const device = () => ({ objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {}, setBusy() {} });

test('MultiPad: a kit file there and back; damaged and other files refused', () => {
  const d = F.makeKit('My kit'), f = F.writeKit(d);
  assert.equal(f.length, 0x2660); assert.ok(F.isKitFile(f)); eq(F.writeKit(F.readKit(f)), f); assert.equal(F.kitName(F.readKit(f)), 'My kit');
  const bad = Uint8Array.from(f); bad[400] ^= 1;
  for (const x of [bad, new Uint8Array(0x2660), f.subarray(1), new Uint8Array(0)]) assert.throws(() => F.readKit(x));
  assert.equal(def.files[0].identify(f).name, 'My kit'); assert.equal(def.files[0].identify(bad), null);
  F.setKitName(d, 'A name longer than fifteen'); assert.equal(F.kitName(d), 'A name longer t'); assert.equal(d[F.NAME + 15], 0);
  assert.deepEqual([0, 29, 30, 99].map(F.kitNumber), ['P001', 'P030', 'U001', 'U070']); assert.equal(F.fileName(99), '100.kit'); assert.ok(F.isKitName('100.kit') && !F.isKitName('000.kit') && !F.isKitName('101.kit'));
});

test('MultiPad: every shown kit value is read back as written, for every effect type', () => {
  const keys = new Set(T.KIT_PARAMS.map((p) => p.key)); assert.equal(keys.size, T.KIT_PARAMS.length, 'a key used twice');
  const check = (base, p) => {
    if (shown(base, p).hidden) return false;
    const q = shown(base, p), { min, max } = paramRange(q), all = q.options ? q.options.map(([v]) => v) : [min, max, Math.floor((min + max) / 2)];
    for (const v of all) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); }
    return true;
  };
  const seen = new Set(), run = (d, re) => { for (const p of T.KIT_PARAMS) if ((!re || re.test(p.key)) && check(d, p)) seen.add(p.key); };
  P.setWaves(T.demoWaves()); const d = T.demoKit('x', 0); for (const n of ['1a', '1b', '2a', '2b', '3a', '3b']) set(d, `knob${n}.target`, 1); d[F.waveAt(0, 0) + 2] = 0; run(d, /^(?!p\d+\.(note|sync)$)/);
  for (let t = 0; t < 28; t++) for (const n of [1, 2, 3]) { set(d, `fx${n}.type`, t); run(d, new RegExp(`^fx${n}\\.`)); }
  for (let t = 0; t < 39; t++) { set(d, 'mfx.type', t); run(d, /^mfx\./); }
  const sync = T.KIT_PARAMS.find((p) => p.key.startsWith('mfx.rtsync')); set(d, 'mfx.type', 28); assert.equal(readParam(d, sync), 1); writeParam(d, sync, 0); run(d, /^mfx\./);
  set(d, 'comp.own', 1); set(d, 'eq.own', 1); run(d, /^(comp|eq)\./);
  set(d, 'pad.a.mode', 1); set(d, 'logomode', 5); set(d, 'pad.playmode', 5); set(d, 'pad.stopmode', 4); set(d, 'pad.sync', 3); run(d, /^(pad\.|logo)/);
  for (const p of F.PAD_LIST.map(([x]) => x)) for (const k of ['note', 'sync']) seen.add(`p${p}.${k}`);
  assert.deepEqual(T.KIT_PARAMS.filter((p) => !seen.has(p.key)).map((p) => p.key), []);
});

test('MultiPad: texts and places of values', () => {
  const d = F.makeKit();
  set(d, 'tempo', 1285); assert.equal(text(d, 'tempo'), '128.5'); eq(d.subarray(0x10, 0x12), [5, 5]); assert.equal(text(d, 'time'), '4/4');
  set(d, 'fx1.type', 1); const hpf = T.KIT_PARAMS.find((p) => p.key.startsWith('fx1.hpffreq')); writeParam(d, hpf, 25); assert.equal(formatParam(hpf, 25), '0.25kHz'); assert.equal(F.u16(d, F.FX_AT[0] + 2 + 4), 250);
  set(d, 'mfx.type', 1); const dw = T.KIT_PARAMS.find((p) => p.key.startsWith('mfx.drywet') && !shown(d, p).hidden); assert.deepEqual([0, 7, 12, 21, 64, 128].map((v) => formatParam(dw, v)), ['0%', '6%', '9%', '17%', '50%', '100%']);
  set(d, 'pad', 15); set(d, 'pad.b.pan', 0); assert.equal(d[F.waveAt(15, 1) + 13], 0); assert.equal(text(d, 'pad.b.pan'), 'L15'); assert.equal(text(d, 'pad.note'), D.NOTE_NAMES[35]);
  assert.ok(shown(d, par('pad.playcolor')).hidden); assert.ok(!shown(d, par('pad.sens')).hidden); set(d, 'pad', 17); assert.ok(shown(d, par('pad.sens')).hidden);
  assert.equal(get(d, 'eq.own'), 0); set(d, 'eq.type', 42); set(d, 'eq.own', 1); assert.equal(F.u16(d, F.EQ_AT + 4 + 46), 0xa5a8); set(d, 'eq.own', 0); assert.equal(F.u16(d, F.EQ_AT + 4 + 46), 0);
  set(d, 'knob1a.target', 0); set(d, 'mfx.type', 1); set(d, 'knob1a.type', 1); assert.deepEqual(shown(d, par('knob1a.value')).options.map(([, t]) => t), ['Dry/Wet', 'Diffuse', 'HPF Freq', 'LPF Freq', 'Time']);
});

test('MultiPad: values that belong together change together, as on the unit', () => {
  const d = F.makeKit(); set(d, 'pad', 2);
  set(d, 'pad.a.mode', 5); assert.equal(get(d, 'pad.b.mode'), 5); set(d, 'pad.b.mode', 2); assert.equal(get(d, 'pad.a.mode'), 0); assert.equal(d[F.waveAt(2, 1) + 0x1d], 0); assert.ok(shown(d, par('pad.b.poly')).hidden);
  set(d, 'pad.a.mode', 1); set(d, 'pad.a.click', 1); set(d, 'pad.a.mode', 0); assert.equal(d[F.waveAt(2, 0) + 5], 0);
  set(d, 'pad.a.vhi', 40); set(d, 'pad.a.vlo', 90); assert.equal(get(d, 'pad.a.vlo'), 39); set(d, 'pad.a.fadein', 70); set(d, 'pad.a.fadeout', 70); assert.equal(get(d, 'pad.a.fadeout'), 30);
  set(d, 'pad.ctrl', 1); assert.equal(get(d, 'pad.sound'), 0); set(d, 'pad.ctrl', 0); assert.equal(get(d, 'pad.sound'), 1);
  set(d, 'pad.sync', 4); set(d, 'pad.syncmode', 2); set(d, 'p5.sync', 4); assert.equal(d[F.padAt(5) + 0x11], 2, 'a pad takes the mode of the group it joins'); set(d, 'pad.syncmode', 1); assert.equal(d[F.padAt(5) + 0x11], 1);
  const all = F.makeKit(); for (const [p] of F.PAD_LIST) set(all, `p${p}.sync`, 1); set(all, 'pad.syncmode', 3); assert.notEqual(get(all, 'pad.syncmode'), 3, 'Together takes nine pads');
});

test('MultiPad: the pads table: every pad once, pads on the same note in a second table', () => {
  const d = F.makeKit(); assert.equal(padMaps(d).length, 1); assert.equal(padMaps(d)[0].kit.notes.length, 19);
  set(d, 'p1.note', 36); const m = padMaps(d); assert.deepEqual(m.map((x) => x.kit.notes.length), [18, 1]);
  const k = def.objects[0].kit; assert.equal(k.param(m[0].key, 'note', 36).key, 'p0.note'); assert.equal(k.param(m[1].key, 'note', 36).key, 'p1.note'); assert.equal(k.param(m[0].key, 'note', 99), null);
  assert.ok(k.columns.every((c) => k.param(m[0].key, c.key, 36)));
});

/** The lists of a drive, as the unit writes them. */
function lists() {
  const all = new Uint8Array(0x20 + 8 * 300), names = new Uint8Array(0x20 + 0x90 * 3), groups = new Uint8Array(0x20 + 2 * 0x18 + 12), put = (f, at, t) => [...t].forEach((c, i) => { f[at + i] = c.charCodeAt(0); });
  put(all, 0, 'WLTH'); put(names, 0, 'SLTH'); put(groups, 0, 'SLTH'); names[11] = 3; groups[11] = 2;
  [[5, 0, 'Big Kick'], [101, 1, 'Snare One'], [250, 2, 'Mine']].forEach(([n, no, t], i) => { F.put16(all, 0x20 + 8 * n + 6, no); F.put16(names, 0x20 + 0x90 * i + 2, n); put(names, 0x30 + 0x90 * i, t); });
  F.put16(groups, 0x21, 1); put(groups, 0x28, 'Kick'); F.put16(groups, 0x3a, 5); F.put16(groups, 0x3d, 1); put(groups, 0x44, 'Snare'); F.put16(groups, 0x56, 101);
  return { all, names, groups };
}

test('MultiPad: a drive folder: kits by number, waves by the unit\'s own lists', async () => {
  const w = F.readWaves(lists()); assert.deepEqual(w.waves, [[5, 1, 'Big Kick'], [101, 2, 'Snare One'], [250, 3, 'Mine']]); assert.deepEqual(w.groups, [['Kick', [5]], ['Snare', [101]]]);
  assert.deepEqual(F.readWaves({}), { waves: [], groups: [] });
  const file = (bytes) => { const x = { kind: 'file', bytes, getFile: async () => new Blob([x.bytes]), createWritable: async () => ({ write: async (b) => { x.bytes = b; }, close: async () => {} }) }; return x; };
  const dir = (name, items) => ({ kind: 'directory', name, async* entries() { yield* Object.entries(items); }, getFileHandle: async (n) => (items[n] ??= file(new Uint8Array(0))) });
  const f = F.writeKit(F.makeKit('One')), l = lists();
  const root = dir('E', { KIT: dir('KIT', { '031.kit': file(f), '001.kit': file(new Uint8Array(0x2660)), 'kit_list_chain.lst': file(f) }), WAV: dir('WAV', { LIST: dir('LIST', { 'Wave_list.lst': file(l.all), 'wave_list_sort_name.lst': file(l.names), 'wave_list_sort_group.lst': file(l.groups) }) }) });
  const dr = await C.openFolder(root), g = device(); C.setDrive(g, dr); assert.deepEqual(dr.kits, [{ k: 0, name: null }, { k: 30, name: 'One' }]);
  assert.equal(P.waveText(101), '0002 Snare One'); assert.equal(P.waveText(777), 'Wave 007/77'); assert.deepEqual(P.waveGroups().map(([n]) => n), ['Kick', 'Snare', 'Other']);
  const d = await C.openKit(g, 30); set(d, 'pad.a.group', 1); assert.equal(get(d, 'pad.a.wave'), 101); set(d, 'pad.a.group', -1); assert.equal(get(d, 'pad.a.wave'), 0xffff);
  await assert.rejects(C.openKit(g, 0), /damaged/); await assert.rejects(C.openFolder(dir('Pictures', {})), /No KIT folder/);
  assert.equal(await C.saveKit(g, d, { form: async () => ({ k: '44' }), confirm: async () => assert.fail('nothing to replace') }), 44); assert.deepEqual(dr.kits.map((x) => x.k), [0, 30, 44]); eq(await dr.read(44), F.writeKit(d));
});

test('MultiPad: a kit saved on the drive is read back; the kit it replaces can be put back', async () => {
  const g = device(), dr = T.demoDrive(); C.setDrive(g, dr); const d = await C.openKit(g, 30), was = Uint8Array.from(await dr.read(30)); set(d, 'level', 33);
  let asked = '', yes = false; const o = { form: async (_t, [f]) => { assert.equal(f.value, '30'); assert.equal(f.options.length, 100); return { k: f.value }; }, confirm: async (_t, m) => { asked = m; return yes; } };
  assert.equal(await C.saveKit(g, d, o), null); assert.match(asked, /U001 Demo kit 3/); eq(await dr.read(30), was);
  yes = true; assert.equal(await C.saveKit(g, d, o), 30); eq(await dr.read(30), F.writeKit(d)); assert.equal(await C.putBack(g), 30); eq(await dr.read(30), was); assert.equal(await C.putBack(g), null);
  const write = dr.write; dr.write = async (k, b) => write(k, b.slice(0, 100)); await assert.rejects(C.saveKit(g, d, o), /not the one written/); dr.write = write; await C.putBack(g); eq(await dr.read(30), was);
});

test('MultiPad: a kit to the shared model and back, and a kit of another unit by the names of its drums', () => {
  P.setWaves(T.demoWaves()); const d = T.demoKit('Trip', 1), c = X.kitToCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 11); eq(F.writeKit(X.kitFromCommon(c).data), F.writeKit(d));
  const r = X.kitFromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'demo kick', level: 1, pan: 0 }, { note: 38, name: 'Snare 4', level: 0.5, pan: -1, muteGroup: 2 }, { note: 70, name: 'Shaker' }, { note: 71, name: 'Zither' }] });
  assert.equal(P.waveName(F.u16(r.data, F.waveAt(0, 0))), 'Demo Kick'); assert.match(P.waveName(F.u16(r.data, F.waveAt(1, 0))), /Snare|Rim/); assert.equal(text(r.data, 'p1.apan'), 'L15'); assert.equal(get(r.data, 'p1.avolume'), 50); assert.equal(get(r.data, 'p1.sync'), 2);
  assert.ok(F.PAD_LIST.some(([p]) => r.data[F.padAt(p) + 0x29] === 70 && P.waveName(F.u16(r.data, F.waveAt(p, 0))) === 'Demo Shaker')); assert.match(JSON.stringify(r.report), /1 drum\(s\) with no wave/);
  P.setWaves(); assert.match(JSON.stringify(X.kitFromCommon({ kind: 'rhythm', name: 'x', notes: [{ note: 36, name: 'Kick' }] }).report), /open the MultiPad's drive/);
});

test('MultiPad: no SysEx is taken for its own; the demo unit follows program changes', () => {
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0, 0, 0x0e, 0xf7)), false); assert.deepEqual(def.libraryItems([]), []);
  const s = def.simulate(); s.handle([0xc0, 42]); s.handle([0xb0, 7, 90]); s.handle([0x90, 36, 100]); assert.deepEqual(s.state, { kit: 42, level: 90, notes: [36] });
});

test('MultiPad: effect changes as messages: the whole block first, then single values, nothing for the pads', () => {
  const obj = def.objects[0], d = F.makeKit(), hx = (l) => (l ?? []).map((m) => Buffer.from(m).toString('hex')), edit = (k, v) => { set(d, k, v); return obj.sendParam(par(k), v, d); };
  assert.equal(obj.sendParam(par('level'), 5, d), null); assert.equal(obj.sendParam(par('pad.a.volume'), 5, d), null); assert.equal(obj.sendParam(par('knob1a.target'), 1, d), null);
  edit('fx2.on', 1); const all = edit('fx2.type', 1); assert.equal(hx(all)[0], 'f000202b00050005040400f7'); assert.equal(all.length, 7); assert.equal(all.sendKey, null, 'a block is never dropped from the queue');
  const time = T.KIT_PARAMS.find((p) => p.key.startsWith('fx2.time') && !shown(d, p).hidden); writeParam(d, time, 1000); const one = obj.sendParam(time, 1000, d);
  assert.deepEqual(hx(one), ['f000202b0005010504030768f7']); assert.equal(one.sendKey, undefined); assert.equal(obj.sendParam(time, 1000, d), null, 'nothing new to say');
  assert.deepEqual(hx(edit('fx2.on', 0)), ['f000202b00050005040000f7'], 'off');
  assert.ok(!hx(edit('comp.on', 0)).some((m) => m.startsWith('f000202b000500')), 'the compressor goes off by values'); edit('comp.on', 1); edit('comp.type', 46); edit('comp.own', 1);
  set(d, 'mfx.on', 1); set(d, 'mfx.type', 21); obj.sendParam(par('mfx.type'), 21, d); const cut = T.KIT_PARAMS.find((p) => p.key.startsWith('mfx.cutoff') && !shown(d, p).hidden); writeParam(d, cut, 29);
  assert.deepEqual(hx(obj.sendParam(cut, 29, d)), ['f000202b0005010509040063f7'], 'the one value sent upside down');
  const sent = []; obj.actions.find((a) => a.label === 'Play effects').run({ data: d, send: (l) => sent.push(...l), toast() {} }); assert.ok(sent.length > 40);
  for (const m of sent) assert.ok(m[0] === 0xf0 && m.at(-1) === 0xf7 && m[5] === 5 && m.slice(1, -1).every((x) => x < 128));
  const other = F.makeKit(); set(other, 'fx1.on', 1); assert.ok(obj.sendParam(par('fx1.on'), 1, other), 'another kit starts with whole blocks');
});

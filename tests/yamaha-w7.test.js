// Yamaha W7: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-w7.md). Its own program: yamaha-w7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-w7.js';
import tg500 from '../js/devices/defs/yamaha-tg500.js';
import sy85 from '../js/devices/defs/yamaha-sy85.js';
import * as F from '../js/devices/defs/yamaha-w7-format.js';
import * as D from '../js/devices/defs/yamaha-w7-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, R, T, M, S] = def.objects;
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i));
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  const api = { g, ctx, data: V.init(), send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }) };
  return { sim, handle, sent, api, ctx };
}
const partNow = { voice: 0, drum: 9 };

test('the messages: checked and taken apart', () => {
  const ctx = { deviceId: 2 };
  for (const kind of ['voice', 'drum', 'tone', 'multi', 'system', 'map']) {
    const d = F.asDumped(kind, Uint8Array.from({ length: F.SIZE[kind] }, (_, i) => (i * 37) & 255)), m = F.dumpMsg(ctx, kind, 3, 5, d), x = F.parseDump(m);
    assert.deepEqual([x.kind, x.bank, x.no, x.data], [kind, 3, 5, d]);
    assert.ok(m.slice(1, -1).every((b) => b < 128) && def.recognise(Uint8Array.from(m)) && def.isRequest(F.askDump(ctx, kind)));
    m[40] ^= 1; assert.equal(F.parseDump(m), null);
    if (kind === 'tone' || kind === 'map') continue;
    for (let i = 0; i < F.SIZE[kind]; i++) { const [group, sub, param] = F.addressOf(kind, i, 9), at = F.placeOf({ group, sub, param }); assert.deepEqual([at.kind, at.at], [kind, i]); }
  }
  assert.ok(!def.recognise([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7]));
  for (const other of [tg500, sy85]) for (const o of other.objects) assert.ok(!def.recognise(o.toSyx(o.init(), ctx)), o.key);
  for (const o of def.objects) for (const m of [o.toSyx(o.init(), ctx)]) assert.ok(!tg500.recognise(m) && !sy85.recognise(m), o.key);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const words = (a, n) => seq(0, n).map((i) => a + 2 * i + 1), hex = (s) => s.split(' ').map((x) => parseInt(x, 16));
  // names; the low bytes of effect words; bytes without a page on the unit (docs/devices/yamaha-w7.md, "Bytes without a setting")
  const left = {
    voice: [...seq(0, 10), ...hex('c d e f'), ...words(0x14, 8), 0x35, 0x46, ...seq(0, 4).flatMap((n) => hex('15 1b 1d 23').map((i) => F.elementAt(n) + i))],
    drum: [...seq(0, 10), ...hex('c d e f'), ...words(0x14, 8)], tone: [...seq(0, 0x24), ...hex('36 40 52 56 58 71')],
    multi: [...seq(0, 10), ...hex('d f 11'), ...words(0x18, 24), ...hex('4e 4f 70 71 72 78 79 7a 7b 7c 7d 7e 7f')],
    system: [...seq(0, 40), ...hex('2a 2b 30 34 35 36 37 38 3a 3f 40 41 42 43 44 45 46 47 48 4b 50 51 52 53 54 55')],
  };
  for (const o of def.objects) {
    const has = new Set(o.params.flatMap((p) => seq(p.offset, p.size ?? 1)));
    assert.deepEqual(seq(0, o.size).filter((i) => !has.has(i)), left[o.key], o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const sections = new Set(o.sections.map((s) => s.key)); assert.ok(o.params.every((p) => sections.has(p.section)), o.key);
    if (o.layout) { const groups = new Set(o.layout.map((l) => l.group)); assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), []); }
  }
});

test('every setting goes into the unit, in every effect type', () => {
  const o = open();
  for (const [obj, fx, types] of [[V, 0, 35], [R, 0, 35], [M, 1, 15], [M, 2, 9], [M, 3, 16], [S]]) {
    const d = obj === S ? S.init() : obj.init(), now = () => o.sim.buffer(obj.key, partNow[obj.key]);
    if (obj === V) for (let n = 0; n < 4; n++) d[F.elementAt(n)] |= 128;
    o.api.send(obj.sendAll.build(d, o.ctx));
    if (obj === S) o.sim.mem.system.set(d);
    assert.deepEqual(now(), d, obj.key);
    for (let t = 1; t <= (types ?? 1); t++) {
      if (types) { const p = by(obj, `fx${fx}type`); writeShown(d, p, t, o.ctx); o.api.send(obj.sendParam(p, t, d, o.ctx)); }
      for (const end of ['max', 'min']) for (const p of obj.params) {
        const v = view(p, d, o.ctx);
        if (v.hidden || /type$|^e\don$|_ins$|^protect$|^dev$/.test(p.key) || (t > 1 && p.setting === undefined)) continue;
        const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
        writeShown(d, p, value, o.ctx); o.api.send(obj.sendParam(p, value, d, o.ctx));
        assert.equal(readParam(now(), p), value, `${obj.key} ${p.key} ${v.label} ${end}`);
        assert.ok(String(formatParam(v, value)).length);
      }
      assert.deepEqual(now(), d, `${obj.key} type ${t}`);
    }
  }
  assert.ok(o.sent.every((x) => x[4] !== 0x0d && !(x[2] === 0x10 && x[3] === 0x18)));
});

test('read, store, choose; the internal tones with their list', async () => {
  const o = open(), { api, ctx, sent, sim } = o;
  for (const [obj, bank, slot] of [[V, 0, 127], [V, 0, 5], [R, 0, 1]]) {
    const d = obj.setName(obj.init(), `Mine ${slot}`);
    sim.mem.system[F.PROTECT_AT] = 1;
    api.send(obj.slots.store(bank, slot, ctx, d));
    assert.ok(await obj.slots.stored(api, bank, slot, d), obj.key);
    api.send(obj.slots.recall(bank, slot, ctx));
    assert.deepEqual(await obj.fetch(api), d);
  }
  // presets are chosen, then read; the song has no voices of its own: nothing is stored
  assert.equal(V.name(await V.slots.fetch(api, 3, 0)), D.GM_VOICES[0]);
  assert.equal(R.name(await R.slots.fetch(api, 3, 6)), D.GM_KITS[6]);
  assert.deepEqual([0, 1, 2, 3].map((b) => [V.slots.count(b), R.slots.count(b), V.slots.writable(b)]), [[128, 2, true], [128, 2, true], [128, 2, false], [128, 8, false]]);
  api.send(V.slots.store(1, 3, ctx, V.init()));
  assert.ok(!(await V.slots.stored(api, 1, 3, V.init())) && V.slots.name(await V.slots.fetch(api, 1, 3)) === '');
  // tones: storing one keeps the others in the list, also when the list was not read before
  const tone = T.setName(T.init(), 'MyTone'), msgs = T.slots.store(0, 100, ctx, tone);
  assert.ok(await def.beforeWrite(api, msgs)); api.send(msgs);
  assert.ok(await T.slots.stored(api, 0, 100, tone));
  assert.deepEqual([...sim.mem.map].map((x, i) => (x ? [i, x] : 0)).filter(Boolean), [[0, 15], [12, 16]]);
  assert.deepEqual([await T.slots.fetchName(api, 0, 0), await T.slots.fetchName(api, 0, 1), await T.slots.fetchName(api, 0, 50), await T.slots.fetchName(api, 0, 100)], ['Tone 1', 'Tone 2', '', 'MyTone']);
  assert.equal(T.name(await T.slots.fetch(api, 0, 50)), '');
  // a tone's setting goes to the elements of the shown voice that play it
  await T.slots.fetch(api, 0, 2);
  const v = V.init(); v.set([0xc1, 2], F.elementAt(0)); v.set([0xc1, 3], F.elementAt(1)); v.set([0xc1, 2], F.elementAt(3)); ctx.data.voice = v;
  const p = by(T, 'ar1'), d = T.init(); assert.deepEqual(T.sendParam(p, 9, d, ctx).map((m) => m.slice(4, 8)), [[0, 1, 0, 0x73], [0, 4, 0, 0x73]]);
  assert.deepEqual(T.sendParam(by(T, 'volume'), 9, d, ctx), []);
  // the system: the device number stays
  ctx.data.system = await S.fetch(api);
  const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[0x29] = 80; S.nameField.set(sys, 'Hello'); writeShown(sys, by(S, 'punchin'), 200, ctx);
  api.send(S.sendAll.build(sys, ctx));
  assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[0x29], S.nameField.get(sim.mem.system), readParam(sim.mem.system, by(S, 'punchin'))], [17, 80, 'Hello', 200]);
  assert.equal(V.receive(Uint8Array.from(F.change(ctx, 1, 0, 0x34, 7)), v, ctx)[0x34], 7);
  assert.equal(V.receive(Uint8Array.from(F.change(ctx, 1, 8, 0x34, 7)), v, ctx), null, 'another channel');
  assert.ok(sent.every((x) => x[3] === 0x7a || (x[3] === 0x33 && x[4] <= 7)));
});

test('the song: kinds, banks and the three insertion effects', () => {
  const o = open(), { ctx, api, sim } = o, d = M.init(), set = (key, v) => { writeShown(d, by(M, key), v, ctx); api.send(M.sendParam(by(M, key), v, d, ctx)); };
  api.send(M.sendAll.build(d, ctx));
  for (const n of [1, 9, 10, 16]) set(`p${n}_ins`, 1);
  assert.deepEqual(F.insertsOn(d), [0, 8, 9]);
  set('p16_vol', 9); set('p2_kind', 1); set('p2_bank', 4); set('p2_sound', 7); set('p2_bank', 3); set('tempo', 200);
  assert.deepEqual(sim.mem.multi, d); assert.equal(readParam(d, by(M, 'p2_sound')), 1);
  const c = { data: {}, names: { voice: new Map([['0:3', 'My Pad']]), drum: new Map([['0:1', 'My Kit']]), tone: new Map([['0:5', 'My Tone']]) } };
  set('p1_bank', 1); assert.equal(view(by(M, 'p1_sound'), d, c).options[3][1], '004 My Pad'); set('p2_bank', 1); assert.equal(view(by(M, 'p2_sound'), d, c).options[1][1], 'D02 My Kit');
  const v = V.init(); v[F.elementAt(0)] = 0x81; assert.equal(view(by(V, 'e1tone'), v, c).options[5][1], '006 My Tone');
  for (const x of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === x.params[0]), x.label);
  const r = R.init(), [map] = R.kit.maps(r); assert.equal(map.kit.notes.length, 73);
  for (const x of R.kit.columns) assert.ok(R.kit.param('set', x.key, 36), x.key);
});

test('the complete dump comes back as library items', () => {
  const o = open(), msgs = [], steps = fullDumpSteps(def);
  for (const s of steps) {
    assert.ok(s.entry); const [r] = o.handle(s.bytes(o.ctx));
    assert.ok(r, s.label);
    if (s.end?.(r)) continue;
    assert.ok(s.accept(r), s.label); assert.ok(!steps.some((x) => x !== s && x.accept(r)), s.label); msgs.push(r);
  }
  const items = def.libraryItems(msgs);
  assert.deepEqual(['voice', 'drum', 'tone', 'multi', 'system', null].map((k) => items.filter((x) => x.object === k).length), [128, 2, 4, 1, 1, 1]);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  for (const x of items) if (x.object) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
});

test('translation: exact here, sensible outside', () => {
  const o = open(), ctx = o.ctx;
  for (const [obj, d] of [[V, o.sim.mem.voices[2]], [R, o.sim.mem.drums[0]], [T, o.sim.mem.tones[1]], [M, o.sim.mem.multi]]) {
    const c = obj.toCommon(d);
    assert.deepEqual(obj.fromCommon(c, obj.init()).data, d, obj.key);
    delete c.extra;
    const r = obj.fromCommon(c, obj.init());
    assert.equal(obj.name(r.data), obj.name(d));
    for (const p of obj.params) { const v = view(p, r.data, ctx); if (v.hidden) continue; const x = readParam(r.data, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${obj.key} ${p.key} ${x}`); }
    if (obj === V) for (let n = 0; n < 4; n++) assert.deepEqual([d[F.elementAt(n)] & 128, d[F.elementAt(n) + 1] * (d[F.elementAt(n)] >> 7)], [r.data[F.elementAt(n)] & 128, r.data[F.elementAt(n) + 1] * (r.data[F.elementAt(n)] >> 7)]);
    if (obj === R) for (let i = 0; i < F.KEYS; i++) { const k = F.keyAt(i); if (d[k] & 128) assert.equal(F.toneName(r.data[k] & 15, r.data[k + 1]), F.toneName(d[k] & 15, d[k + 1])); }
  }
  // a TG500's voice becomes a tone; a saw becomes the preset tone Saw1
  const x = tg500.objects[0].init(), t = T.fromCommon(tg500.objects[0].toCommon(x), T.init()); assert.ok(t.report.mapped.length);
  const saw = V.fromCommon({ model: 1, kind: 'patch', name: 'Saw', osc: [{ wave: 'saw' }], effects: { delay: { on: true, level: 0.5 } } }, V.init()).data;
  assert.equal(F.toneName(saw[F.elementAt(0)] & 15, saw[F.elementAt(0) + 1]), 'Saw1'); assert.equal(saw[F.INSERT_TYPE], 17);
});

test('W7 disk files: read again byte for byte, songs from and to MIDI files, disk images, Branch Library messages', async () => {
  const K = await import('../js/devices/defs/yamaha-w7-disk.js'), { writeSmf } = await import('../js/core/midi/smf.js'), { toHfe } = await import('../js/core/disk/hfe.js'), { diskFile } = await import('../js/devices/defs/yamaha-w7-disk-page.js');
  const long = [60, 5], midi = writeSmf({ ppq: 480, tempo: 400000, tracks: [
    { name: 'Lead', events: [{ tick: 0, bytes: [0xff, 0x58, 4, 3, 2, 24, 8] }, { tick: 1440 * 130, bytes: [0xff, 0x58, 4, 7, 3, 24, 8] }, { tick: 1920, bytes: [0xff, 0x51, 3, 15, 66, 64] }] },
    { name: 'A', events: [[0, 0xb2, 0, 1], [0, 0xb2, 32, 2], [0, 0xc2, 9], [5, 0x92, 60, 100], [70, 0x82, 60, 0], [480, 0x92, ...long], [480 + 5 * 3000, 0x92, 60, 0], [480 * 700, 0xe2, 1, 65], [480 * 700, 0xd2, 7], [480 * 700, 0xa2, 60, 8], [480 * 700, 0xf0, 4, 0x43, 1, 2, 0xf7]].map(([tick, ...bytes]) => ({ tick, bytes })) },
    { name: 'B', events: [{ tick: 0, bytes: [0x99, 36, 127] }, { tick: 100, bytes: [0x89, 36, 0] }] }] });
  const { song, report } = K.midiToSong(midi, F.multiInit(), 'My Song'); assert.deepEqual(report, []); assert.equal(K.channelOf(song, 0), 2); assert.equal(K.channelOf(song, 1), 9); assert.equal(K.tempoOf(song), 150);
  assert.deepEqual(K.meters(song.lists[K.METER_TRACK]), [{ bar: 0, num: 3, den: 4 }, { bar: 130, num: 7, den: 8 }]);
  assert.deepEqual(K.events(song.lists[0]).filter((e) => e.type === 'note'), [{ tick: 1, type: 'note', gate: 13, note: 60, velocity: 100 }, { tick: 96, type: 'note', gate: 3000, note: 60, velocity: 5 }]);
  const again = K.midiToSong(K.songToMidi(song), song.multi).song; assert.deepEqual(again.lists.map((l) => l && Array.from(l)), song.lists.map((l) => l && Array.from(l))); assert.deepEqual(again.multi, song.multi);
  const map = new Uint8Array(16); map[0] = 0x21;
  const f = { kind: 'ALL', map, system: new Uint8Array(88).fill(3), voices: Array.from({ length: 128 }, (_, i) => F.setName(F.voiceInit(), `V${i}`)), drums: [0, 1].map((i) => F.setName(F.drumInit(), `D${i}`)), tones: [0, 5].map((no) => ({ no, data: F.setName(F.toneInit(), `T${no}`) })),
    songs: Array.from({ length: 16 }, (_, no) => (no === 3 ? { ...song, no } : { no, multi: F.multiInit(), lists: new Array(K.LISTS).fill(null) })) };
  for (const kind of ['ALL', 'VCE', 'SV', 'SNG']) {
    const b = K.writeFile({ ...f, kind, songs: kind === 'ALL' ? f.songs : [song] }), r = K.readFile(b); assert.equal(K.kindOf(b), kind); assert.equal(b.length % 1024, 0); assert.deepEqual(K.writeFile(r), b, kind);
    if (kind !== 'SNG') { assert.deepEqual(r.voices[77], f.voices[77]); assert.deepEqual(r.drums[1], f.drums[1]); assert.deepEqual(r.tones, f.tones); }
    if (kind !== 'VCE') { const s = r.songs.find(K.hasNotes); assert.equal(F.nameOf(s.multi).trim(), 'My Song'); assert.deepEqual(s.lists[0], song.lists[0]); assert.deepEqual(s.multi, song.multi); }
    assert.ok(diskFile.identify(b)); assert.equal(diskFile.patches(b).length, { ALL: 133, VCE: 132, SV: 133, SNG: 1 }[kind]);
    const img = K.diskImage([{ name: `X.${K.KINDS[kind].ext}`, bytes: b }, { name: 'S.MID', bytes: midi }, { name: 'READ.ME', bytes: Uint8Array.of(1, 2) }]);
    for (const bytes of kind === 'SNG' ? [img, toHfe(img, K.DISKS[0])] : [img]) { const o = await K.openFiles([{ name: 'disk', bytes }]); assert.deepEqual(K.writeFile(o.files[0].f), b); assert.ok(o.files[1].midi); assert.deepEqual(o.others, ['READ.ME']); }
  }
  const msgs = K.messagesOf(K.readFile(K.writeFile(f))); assert.equal(msgs.length, 1 + 1 + 2 + 128 + 2 + 1); assert.ok(msgs.every((m) => F.parseDump(m))); assert.equal(def.libraryItems(msgs).filter((x) => x.object).length, 134);
  assert.equal(diskFile.identify(Uint8Array.of(1, 2, 3)), null); assert.equal(K.diskName('My long name', 'A1Q', ['MY_LONG_.A1Q']), 'MY_LON_2.A1Q');
  const keys = F.storeSong({ deviceId: 0 }, [[0xf0, 0xf7]]).flat().filter((m) => m.length > 2); assert.deepEqual(keys.filter((_k, i) => !(i & 1)).map((k) => k[7]), [0, 9, 0x1f, 0x31, 0x2c]); assert.ok(keys.every((k) => F.gapAfter(k) >= 60));
});

// Yamaha DTX900 (operating system 1.10): the editor's objects, messages, dumps, translator and the files of its USB memory. Its own OS:
// yamaha-dtx900-emu.test.js. Files that the OS saved: re/yamaha/motif/saved-dtx (skipped without them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import def, { _test } from '../js/devices/defs/yamaha-dtx900.js';
import { F, dtxParams, init, keep, keyAt, EVENTS_AT, playsOf, keysOf } from '../js/devices/defs/yamaha-dtx900-params.js';
import { SOURCES, INPUTS } from '../js/devices/defs/yamaha-dtx900-labels.js';
import * as E from '../js/devices/defs/yamaha-dtx900-events.js';
import * as X from '../js/devices/defs/yamaha-dtx900-files.js';
import * as S from '../js/devices/defs/yamaha-dtx900-song.js';
import * as V from '../js/devices/defs/yamaha-dtx900-voices.js';
import { toCommon, fromCommon } from '../js/devices/defs/yamaha-dtx900-translate.js';
import { simulate } from '../js/devices/defs/yamaha-dtx900-sim.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const ctx = { deviceId: 0, channel: 9, data: {}, names: {}, loaded: new Set() }, object = (key) => def.objects.find((o) => o.key === key), KEYS = Object.keys(F.KIND);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
const DIR = new URL('../re/yamaha/motif/saved-dtx/', import.meta.url), have = existsSync(DIR), file = (n) => new Uint8Array(readFileSync(new URL(n, DIR)));
const unit = () => { const s = simulate(), send = (list) => list.flatMap((m) => s.handle(Uint8Array.from(m)) ?? []); return { s, send, dump: (key) => { const d = new Uint8Array(F.KIND[key].size); for (const b of F.KIND[key].blocks) d.set(F.parseBulk(send([F.ask(ctx, b.addr)])[0]).data, b.at); return d; } }; };
const apiOf = (u) => ({ ctx, data: null, send: async (m) => { u.send(Array.isArray(m[0]) ? m : [m]); }, g: { client: { request: async (b, { match }) => { const r = u.send([b]).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; } } } });

test('DTX900: every byte of every block has a control, a name or the stack list', () => {
  for (const o of def.objects) {
    const seen = new Set(o.params.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i)));
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.ok(o.params.every((p) => o.sections.some((s) => s.key === p.section)));
    for (const b of F.KIND[o.key].blocks) { if (b.base === '160000') continue; const names = o.nameField && b.at === 0 ? 12 : 0; for (const [off, , lo, hi] of b.rows) assert.ok(off < names || lo === hi || seen.has(b.at + off), `${o.key} ${b.base}+${off.toString(16)}`); }
  }
  assert.deepEqual(def.objects.map((o) => F.KIND[o.key].blocks.length), [166, 16, 65, 1, 52]);
});

test('DTX900: start values are inside their ranges and lists; an object is kept as it is', () => {
  for (const o of def.objects) { const d = o.init(); same(keep(o.key, Uint8Array.from(d)), d); for (const p of o.params) { const q = shown(p, d); if (q.hidden) continue; const v = readParam(d, p), { min, max } = paramRange(q); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= min && v <= max, `${o.key} ${p.key} ${v}`); } }
});

test('DTX900: messages: one block, one byte at a time for pairs of values, the list of notes as a block', () => {
  const o = object('kit'), d = o.init(), p = (k) => o.params.find((q) => q.key === k);
  assert.deepEqual(F.ask(ctx, [0x14, 0, 0]), [0xf0, 0x43, 0x20, 0x7f, 8, 0x14, 0, 0, 0xf7]);
  writeShown(d, p('k25_100000_03'), 88, ctx); assert.deepEqual(o.sendParam(p('k25_100000_03'), 88, d, ctx), [0xf0, 0x43, 0x10, 0x7f, 8, 0x10, 25, 3, 88, 0xf7]);
  writeShown(d, p('k25_100000_00'), 120 << 8 | 1, ctx); const l = o.sendParam(p('k25_100000_00'), 120 << 8 | 1, d, ctx); assert.equal(l.length, 3); assert.deepEqual(l.map((m) => m.slice(5, -1)), [[0x10, 25, 0, 120], [0x10, 25, 1, 1], [0x10, 25, 2, 0]]);
  writeShown(d, p('k25_100000_0a'), 2500, ctx); assert.deepEqual(o.sendParam(p('k25_100000_0a'), 2500, d, ctx).slice(5, -1), [0x10, 25, 10, 19, 68]);
  writeShown(d, p('s0_note'), 50, ctx); const m = o.sendParam(p('s0_note'), 50, d, ctx); assert.equal(m.length, E.SIZE + 12); assert.equal(E.eventsOf(d.subarray(EVENTS_AT), 0)[0].note, 50);
  assert.equal(def.gapAfter([0xc9, 1], ctx), 100); assert.equal(def.gapAfter(m, ctx), 0);
  for (const x of def.objects) if (x.sendAll) assert.equal(x.sendAll.memory, x.key === 'system');
});

test('DTX900: a type of pad brings its values, an effect type its own; a chain step shows what its type uses', () => {
  const t = object('trigger'), d = t.init(), type = t.params.find((p) => p.key === 't0_210000_00'), gain = t.params.find((p) => p.key === 't0_210000_01'), before = Array.from(d);
  writeShown(d, gain, 77, ctx); writeShown(d, type, 14, ctx); assert.ok(d.filter((v, i) => v !== before[i]).length > 2);
  const c = object('chain'), e = c.init(), q = (k) => c.params.find((p) => p.key === `x0_310000_${k}`), vis = () => ['02', '03', '04', '05', '06', '08', '09'].filter((k) => !shown(q(k), e).hidden).join();
  const seen = [0, 1, 2, 3, 4].map((v) => { writeShown(e, q('01'), v, ctx); return vis(); }); assert.deepEqual(seen, ['02,03', '04,05', '06,08', '09', '']);
  const k = object('kit'), f = k.init(), fx = k.params.find((p) => p.effectType === 'var'), rows = () => k.params.filter((p) => p.block.base === '144000' && !shown(p, f).hidden).map((p) => shown(p, f).label).join(), names = new Set(fx.options.map(([v]) => { writeShown(f, fx, v, ctx); return rows(); }));
  assert.ok(fx.options.length > 40 && names.size > 20);
});

test('DTX900: stack and alternate: the list of notes, both ways; which pad plays a key', () => {
  const all = E.defaultEvents(); assert.equal(E.total(all), 47); all[0] = [E.newEvent(38, 0), E.newEvent(40, 1), E.newEvent(50, 0)];
  const d = E.write(all), back = E.read(d); assert.deepEqual(back[0].map((e) => [e.step, e.note]), [[0, 38], [0, 50], [1, 40]]); same(E.write(back), d); assert.deepEqual(back.slice(1), all.slice(1));
  assert.equal(E.total(E.read(E.write(all.map((l, i) => (i ? l : Array.from({ length: 600 }, () => E.newEvent())))))), E.MAX);
  const k = init('kit'); assert.deepEqual(playsOf(k).get(36), [SOURCES[33]]); assert.deepEqual(keysOf(k, INPUTS.indexOf('kick')), [23]);
});

test('DTX900: the simulated unit: reading, sending and selecting kits; voice sets and presets are read again', async () => {
  const u = unit(), api = apiOf(u), kit = object('kit'); assert.deepEqual(u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]), [_test.IDENTITY]);
  for (const o of def.objects) { const d = o.init(); if (o.name) o.setName(d, 'Test 1'); u.send(o.sendAll.build(d, ctx)); same(await o.fetch(api), d); same(u.dump(o.key), d); }
  const d = await kit.slots.fetch(api, 1, 4); assert.equal(kit.name(d), 'Demo User 05'); assert.equal(await kit.slots.fetchName(api, 0, 2), 'Demo 03'); assert.deepEqual(kit.slots.recall(1, 4, ctx), [[0xb9, 0, 125], [0xb9, 32, 1], [0xc9, 4]]); assert.equal(kit.slots.writable(1), false);
  const cat = kit.params.find((p) => p.key === 'i9_130000_00'), set = kit.params.find((p) => p.key === 'i9_130000_01'), e = u.dump('kit'); assert.equal(set.loads, 'input9'); assert.equal(shown(set, e).options.length, 59);
  writeShown(e, set, 3, ctx); const was = u.dump('kit'); u.send([kit.sendParam(set, 3, e, ctx)]); const now = u.dump('kit'); assert.notDeepEqual(Array.from(now.subarray(keyAt(23), keyAt(23) + 3)), Array.from(was.subarray(keyAt(23), keyAt(23) + 3))); assert.ok(cat.loads);
  assert.deepEqual(u.send([[0xf0, 0x43, 0x20, 0x7f, 9, 0x14, 0, 0, 0xf7], [0xf0, 0x43, 0x20, 0x7f, 8, 0x7f, 0x7f, 0x7f, 0xf7]]), []);
});

test('DTX900: a whole send of the settings keeps the connection and the device number that the unit has', async () => {
  const u = unit(), o = object('system'), api = apiOf(u), d = await o.fetch(api), other = Uint8Array.from(d); other[0x29] ^= 1; other[0x2c] = 5; other[0] = 99;
  const m = F.parseBulk(o.sendAll.build(other, ctx)[0]).data; assert.deepEqual([m[0x29], m[0x2c], m[0]], [d[0x29], d[0x2c], 99]);
});

test('DTX900: a complete dump: its steps, its items, and back', () => {
  const u = unit(), steps = fullDumpSteps(def, ctx), kits = steps.filter((s) => s.optional); assert.equal(steps.length, 105); assert.equal(kits.length, 100); assert.ok(steps.every((s) => s.entry));
  const take = (s) => { const out = s.bytes(ctx), list = Array.isArray(out[0]) ? out : [out], got = []; for (const m of list) { if (s.record?.(m)) got.push(Uint8Array.from(m)); for (const r of u.send([m])) if (s.accept(Uint8Array.from(r))) got.push(Uint8Array.from(r)); } assert.equal(got.length - (s.record ? 3 : 0), s.expect); return got; };
  const items = def.libraryItems([steps[0], steps[1], steps[2], steps[3], steps[4], kits[0], kits[1]].flatMap(take));
  assert.deepEqual(items.map((i) => [i.object, i.label, i.name]), [['system', 'Utility', ''], ['trigger', 'Trigger setup', 'User Trigger'], ['chain', 'Drum kit chain', 'Init Chn'], ['click', 'Click set', ''], ['kit', 'Current kit', 'Demo 01'], ['kit', 'USR 01', 'Demo User 01'], ['kit', 'USR 02', 'Demo User 02']]);
  for (const i of items) { const d = object(i.object).fromSyx(i.msgs); assert.equal(d.length, F.KIND[i.object].size); assert.ok(i.msgs.every((m) => def.recognise(m))); }
});

test('DTX900: a kit in the shared model and back', () => {
  const d = Uint8Array.from(simulate().state.kits[1][3]), c = toCommon(d), kick = c.notes.find((n) => n.note === 36); assert.equal(c.kind, 'rhythm'); assert.ok(kick.name); same(fromCommon(c).data, d);
  const { extra, ...plain } = c, { data, report } = fromCommon(plain); assert.ok(extra); assert.equal(F.nameOf('kit')(data), 'Demo User 04'); assert.deepEqual(toCommon(data).notes.map((n) => [n.note, n.name, n.level, n.pan]), c.notes.map((n) => [n.note, n.name, n.level, n.pan])); assert.ok(report.mapped.length);
  const far = fromCommon({ kind: 'rhythm', name: 'X', notes: [{ note: 5 }, { note: 38, name: 'Something else', level: 0.5, coarse: 3 }] }); assert.ok(far.report.dropped.some((t) => /outside/.test(t))); assert.equal(far.data[keyAt(25) + 3], 64); assert.equal(far.data[keyAt(25) + 10] << 7 | far.data[keyAt(25) + 11], 2700);
});

test('DTX900: songs: record, MIDI file and back; what the format cannot hold is said', () => {
  const s = S.emptySong('Song 1'); Object.assign(s, { measures: 3, tempo: 133, repeat: 1, meters: [{ measure: 1, meter: 0x12 }] }); s.mixer[9] = { ...s.mixer[9], transmit: 1, program: 4, volume: 90 };
  s.tracks[0] = [{ tick: 0, ch: 1, note: 60, vel: 90, gate: 2000 }, { tick: 0, ch: 9, note: 36, vel: 100, gate: 60 }, { tick: 1920, ch: 9, tempo: 140 }, { tick: 1920, ch: 9, ctl: 4, value: 20 }, { tick: 2400, ch: 9, bend: -100 }]; s.tracks[1] = [{ tick: 960, ch: 9, note: 42, vel: 80, gate: 30 }];
  const d = S.writeSong(s), r = S.readSong(d); assert.deepEqual([r.name, r.measures, r.tempo, r.repeat, r.meters], ['Song 1', 3, 133, 1, s.meters]); same(S.writeSong(r), d); assert.deepEqual(r.tracks[1], s.tracks[1]); assert.deepEqual(r.mixer, s.mixer);
  const m = S.fromMidi(S.toMidi(r)); assert.deepEqual(m.report, []); same(S.writeSong({ ...m.song, repeat: 1 }), d);
  assert.throws(() => S.readSong(new Uint8Array(400)), /damaged/); assert.equal(S.readSong(S.writeSong({ ...s, tempo: 290 })).tempo, 290); assert.match(S.holds(r), /^3 notes, channels 2, 10, 3 measures$/);
});

const wav = (n, sides, rate = 44100, bits = 16) => { const b = Buffer.alloc(44 + n * sides * bits / 8); b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(sides, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * sides * bits / 8, 28); b.writeUInt16LE(sides * bits / 8, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(n * sides * bits / 8, 40); for (let i = 0; i < n * sides; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / 9)), 44 + 2 * i); return new Uint8Array(b); };
test('DTX900: user voices: WAV both ways, byte for byte; settings; places', async () => {
  for (const sides of [1, 2]) {
    const { data, own, text } = await V.fromAudio(wav(1000, sides), 'Clap one two'), x = V.voiceInfo(data); assert.equal(own, false); assert.equal(text, ''); assert.deepEqual(x, { name: 'Clap one t', sides, mode: 1, rate: 44100, start: 0, loop: 0, end: 1000, frames: 1000 });
    const looped = V.setVoice(data, { mode: 0, loop: 200, end: 900, name: 'L' }), back = await V.fromAudio(V.toWav(looped), 'other'); assert.equal(back.own, true); same(back.data, looped); same(V.sidesOf(data)[0], V.sidesOf(looped)[0]);
    const w = V.toWav(looped), at = Buffer.from(w).indexOf('smpl') + 8 + 44; w[at] = 100; const changed = await V.fromAudio(w, 'N'); assert.equal(changed.own, false); assert.equal(V.voiceInfo(changed.data).loop, 100);
  }
  const r = await V.fromAudio(wav(960, 1, 96000)); assert.match(r.text, /44\.1 kHz/); assert.equal(V.voiceInfo(r.data).rate, 44100); assert.equal(V.voiceInfo((await V.fromAudio(wav(960, 1, 22050))).data).rate, 22050);
  assert.deepEqual([V.placeText(0), V.placeText(126), V.placeText(256), V.placeText(V.PLACES.at(-1)), V.PLACES.length], ['USR-A 001', 'USR-A 127', 'USR-B 001', 'USR-H 127', 1016]);
});

test('DTX900: files: every kind written and read, faults refused, the Head Library entry', () => {
  for (const kind of Object.keys(X.KINDS)) { const f = { kind }; for (const t of X.KINDS[kind][2]) f[t] = X.emptySet(t); const b = X.writeFile(f), r = X.readFile(b); assert.equal(X.kindOf(b), kind); for (const t of X.KINDS[kind][2]) assert.equal(r[t].length, f[t].length); same(X.writeFile(r), b); assert.ok(def.files[0].identify(b)); }
  const b = X.writeFile({ kind: 'kits', KIT: [X.recordOf('KIT', 3, simulate().state.kits[0][0])] }); assert.deepEqual(def.files[0].patches(b).map((p) => p.name), ['Demo 01']); assert.equal(def.files[0].identify(b).name, 'Demo 01');
  const old = Uint8Array.from(b); old[21] = 0x31; assert.throws(() => X.readFile(old), /version/); assert.throws(() => X.readFile(new Uint8Array(1000)), /Not a DTX900/); assert.equal(def.files[0].identify(new Uint8Array(1000)), null); assert.throws(() => X.readFile(b.subarray(0, 3000)));
});

test('DTX900: limits of the unit: four PadSongs, 50 songs of a user bank, lowest below highest, the click voices as a whole block, pauses', () => {
  const kit = def.objects.find((o) => o.key === 'kit'), click = def.objects.find((o) => o.key === 'click'), d = kit.init(), on = kit.params.filter((p) => p.label === 'PadSong');
  for (const p of on.slice(0, 6)) writeShown(d, p, 1, ctx);
  assert.equal(on.filter((p) => readParam(d, p)).length, 4);
  const song = kit.params.find((p) => p.key === 's0_110000_02'); assert.equal(song.dynamic(d).options.length, 87); d[song.offset - 1] = 1; assert.equal(song.dynamic(d).options.length, 50);
  const t = def.objects.find((o) => o.key === 'trigger'), e = t.init(), low = t.params.find((p) => p.key === 't0_210000_05'); assert.equal(low.dynamic(e).max, readParam(e, t.params.find((p) => p.key === 't0_210000_06')) - 1);
  const c = click.init(), tune = click.params.find((p) => p.key === '400000_32'), m = click.sendParam(tune, 2500, c, { deviceId: 0 }); assert.equal(m.length, 12 + 76); assert.deepEqual(Array.from(m.slice(7, 10)), [0x40, 0, 0]);
  assert.equal(def.gapAfter(F.bulk(ctx, [0, 0, 0], new Uint8Array(46)), ctx), 300); assert.equal(def.gapAfter(F.change(ctx, [0x11, 3, 0], [1]), ctx), 100); assert.equal(def.gapAfter(F.change(ctx, [0x10, 3, 0], [1]), ctx), 0);
});

test('DTX900: the files that its operating system saved come back byte for byte; songs and voices as it made them', { skip: have ? false : 'no saved files here' }, async () => {
  let n = 0;
  for (const name of readdirSync(DIR).filter((f) => /\.T3.$/.test(f))) { const b = file(name), r = X.readFile(b); same(X.writeFile(r), b); for (const s of r.SNG ?? []) same(S.writeSong(S.readSong(s.data)), s.data); for (const v of r.VCE ?? []) { const back = await V.fromAudio(V.toWav(v.data)); assert.ok(back.own); same(back.data, v.data); } n++; }
  assert.ok(n >= 12, String(n));
  for (const name of ['HELLO', 'RICH2', 'RICH3']) { const s = X.readFile(file(`${name}.T3S`)).SNG[0]; const m = S.fromMidi(file(`${name}.MID`), name).song; m.name = s.name.trim(); same(S.writeSong(m), s.data); }
  const v = X.readFile(file('STER.T3V')).VCE[0], places = (b) => Uint8Array.from(b).fill(0, 0x48, 0x50); same(places((await V.fromAudio(file('STER.WAV'), 'STER')).data), places(v.data)); // but for where the sides stood in the unit's memory
  const all = X.readFile(file('0-------.T3A')); for (const t of ['UTL', 'CLC', 'CHN', 'TRI']) for (const r of all[t]) same(X.dataOf(t, r), r.data);
});

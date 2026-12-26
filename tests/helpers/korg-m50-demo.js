// The M50 family's editors: the pages, what they send and store, the demo unit, .PCG files, translators. The units' own programs: korg-m50-emu.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../js/devices/defs/korg-m50-params.js';
import { FN, MODE } from '../../js/devices/defs/korg-m50-midi.js';
import { readPcg, writePcg, pcgKinds } from '../../js/devices/defs/korg-m50-files.js';
import { banksOf, bankLabel, layoutOf } from '../../js/devices/defs/korg-m50-layout.js';
import { writeSng, readSng, emptyCue } from '../../js/devices/defs/korg-m50-sng.js';
import { drumModel, drumData, emptyDrum, readable } from '../../js/devices/defs/korg-m50-drums.js';
import { ordered } from '../../js/devices/defs/korg-m50-words.js';
import { songSmf, songFits } from '../../js/devices/defs/korg-m50-song.js';
import { formatParam, readParam, writeShown, paramRange, byteLength } from '../../js/core/model/memmap.js';

export function demoTests(def, _test) {
const { M, T, unit, init } = _test;
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i.toString(16)}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 8).join(', ')}`); };
const param = (k, group, label) => obj(k).params.find((p) => p.group === group && p.label === label);
const KINDS = ['program', 'combi', 'song', 'kit', 'pattern', 'global'].filter((k) => T.size[k]), KINDS_PCG = pcgKinds(T), TA = layoutOf(T).adjustAt;
/** A bank's place in the demo unit's memory. */
const bankAt = (kind, id) => banksOf(T, kind).findIndex((b) => b.id === id), lastBank = (kind) => banksOf(T, kind).at(-1).id;
const FIRST = T.size.song - 5828; // where the places of a song's notes begin
const M50 = T.id === 'korg-m50';

function demo({ link = 'usb', protect = 0 } = {}) {
  Object.assign(unit, { mode: null, protect: null, kit: 0, pattern: 0, song: 0, details: null });
  for (const k of KINDS) _test.have[k] = null;
  const sim = def.simulate(); sim.state.protect = protect;
  const ctx = { deviceId: 0, channel: 0, names: {}, data: {}, link: { key: link } }, back = [], sent = [], said = [], library = [], asked = [];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); const r = (sim.handle(Uint8Array.from(raw)) || []).map((x) => Uint8Array.from(x)); for (const x of r) { back.push(M.parse(x)); for (const o of def.objects) if (o.receive && ctx.data[o.key]) o.receive(x, ctx.data[o.key], ctx); } return r; };
  const request = async (bytes, { match = () => false, collect, complete }) => { const all = send(bytes), got = all.filter((x) => collect?.(null, x)), r = all.find((x) => match(null, x)); if (got.length && complete?.(got)) return { messages: got, complete: true }; if (!r) throw new Error('timeout'); return { raw: r }; };
  const g = { ctx, set deviceId(c) { ctx.deviceId = c; }, def, entry: { id: _test.T.id }, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request }, host: { library: { put: async (e) => library.push(e) } }, setBusy() {}, emit() {}, nav() {} };
  const api = { g, ctx, send: (o) => list(o).forEach(send), setData: (d) => { ctx.data.program = d; }, toast: (t) => said.push(t), confirm: async (...a) => { asked.push(a); return true; }, form: async (_t, f) => ({ [f[0].key]: f[0].value }) };
  return { sim, ctx, back, sent, said, library, asked, api, send: (o) => list(o).forEach(send), state: sim.state };
}
const now = (u, kind) => ({ program: () => u.state.edit.program, combi: () => u.state.edit.combi, song: () => u.state.song[u.state.current.song], kit: () => u.state.kit[unit.kit], pattern: () => u.state.pattern[unit.pattern], global: () => u.state.global[0] })[kind]();

/** Two values the OS itself starts outside their range. */
const OWN_START = /^Drum Track (Trigger Zone Bottom Velocity|EQ Input Trim)$/;
test('every value of the starting data is in range and has a text', () => {
  for (const kind of KINDS) {
    const { params, size, init: start } = obj(kind), d = start(), ctx = { names: {}, data: {} };
    assert.equal(d.length, size, kind);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, kind);
    for (const p of params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (q.hidden) continue;
      assert.ok(p.offset + byteLength(p) <= size, `${kind} ${p.key}`);
      const { min, max } = paramRange(q), v = readParam(d, p);
      if (!q.readOnly && !OWN_START.test(`${p.group} ${p.label}`)) assert.ok(v >= min && v <= max, `${kind} ${p.key} ${p.group} ${p.label} ${v} in ${min}..${max}`);
      for (const x of q.options ? q.options.slice(0, 200).map(([o]) => o) : [min, max, Math.round((min + max) / 2)]) { const t = formatParam(q, x); assert.ok(t && !/undefined|NaN/.test(t), `${kind} ${p.key} ${x}: ${t}`); }
    }
  }
});

test('changes: each one leaves the unit with what the page shows', async () => {
  for (const kind of KINDS) {
    const u = demo(), o = obj(kind);
    if (kind === 'program') u.state.edit.program = (() => { const d = init.program(); d[T.at.mode] = 1; P.BLOCKS.forEach((b, i) => P.loadEffect(T, d, b, 20 + 9 * i)); return d; })();
    const d = await o.fetch(u.api); u.ctx.data[kind] = d; same(now(u, kind), d, kind);
    const params = o.params.filter((p) => !p.readOnly), step = kind === 'kit' ? 23 : kind === 'song' || kind === 'combi' ? 5 : 1;
    let n = 0, single = 0;
    for (let i = 0; i < params.length; i += step) {
      const p = params[i], v = { ...p, ...p.dynamic?.(d, u.ctx) };
      if (v.hidden || v.readOnly || p.key === 'gev') continue;
      const { min, max } = paramRange(v), x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
      if (!writeShown(d, p, x, u.ctx)) continue;
      const out = list(o.sendParam(p, x, d, u.ctx));
      if (kind === 'global') await new Promise((ok) => setTimeout(ok, 1));
      if (kind === 'global' && !out.length) { u.send(o.sendAll.build(d, u.ctx)); } else { assert.ok(out.length, `${kind} ${p.key}`); u.send(out); }
      if (out.length === 1 && [FN.param, FN.kitParam, FN.patternParam].includes(M.parse(out[0]).fn)) single++;
      n++;
      same(now(u, kind), d, `${kind} ${p.key} ${p.group} ${p.label} = ${x}`);
    }
    assert.ok(n > 100 || kind === 'global', `${kind} ${n}`); assert.ok(kind === 'global' || single > n / 4, `${kind} ${single} of ${n} alone`);
    assert.ok(u.back.every((m) => m.fn !== FN.answer || m.code === 0), `${kind}: nothing refused`);
    const nf = [o.nameField].flat()[0], next = nf.set(d, 'Hello'); u.ctx.data[kind] = next; u.send(nf.send?.(next, u.ctx) ?? []); if (kind !== 'global') { same(now(u, kind), next, `${kind} name`); assert.equal(o.name(next), 'Hello'); }
    if (o.params.some((p) => p.reread)) await new Promise((ok) => setTimeout(ok, 500)); // a new GE's parameters are read
  }
});

test('the unit in another mode: the page brings it back with the whole object', async () => {
  const u = demo(), o = obj('program'), p = param('program', 'Filter A (OSC1)', 'Frequency');
  const d = await o.fetch(u.api); u.ctx.data.program = d;
  const move = (v) => { writeShown(d, p, v, u.ctx); const out = o.sendParam(p, v, d, u.ctx); u.send(out); return list(out).map((m) => M.parse(m).fn); };
  assert.deepEqual(move(50), [FN.setMode, FN.edit]); assert.deepEqual(move(51), [FN.param]);
  o.receive(M.setMode(u.ctx, MODE.combi), d); u.state.mode = MODE.combi;
  assert.deepEqual(move(52), [FN.setMode, FN.edit]); assert.deepEqual(move(53), [FN.param]); same(u.state.edit.program, d);
  // the generator and the checks ask with data of their own: complete messages, and the page's knowledge stays
  const other = init.program(); assert.deepEqual(list(o.sendParam(p, 3, other, u.ctx)).map((m) => M.parse(m).fn), [FN.param]); assert.deepEqual(move(54), [FN.param]);
  unit.mode = MODE.program; assert.deepEqual(list(o.sendParam(p, 3, other, u.ctx)).map((m) => M.parse(m).fn), [FN.setMode, FN.param]); assert.equal(unit.mode, MODE.program);
  // a list with a mode change is never replaced in the queue
  assert.equal(o.sendParam(p, 3, d, u.ctx).sendKey, null);
});

test('changes on the panel reach the page', async () => {
  const u = demo();
  for (const [kind, group, label, v] of [['program', 'Pitch (OSC1)', 'Tune', -77], ['combi', 'Scale', 'Random', 5], ['global', 'Foot Controllers', 'Damper Polarity', 1]]) {
    const o = obj(kind), p = param(kind, group, label), d = await o.fetch(u.api), to = Uint8Array.from(d);
    writeShown(to, p, v, u.ctx);
    same(o.receive(M.param(u.ctx, kind, p.g, p.i, p.wire ? p.wire(v) : v), d), to, `${kind} ${label}`);
  }
  assert.equal(obj('program').receive(M.param(u.ctx, 'combi', 13, 5, 3), init.program()), null, 'a combination\'s change is not the program\'s');
});

test('memories: fetch, store with what it replaces, protect', async () => {
  for (const kind of ['program', 'combi', 'kit', 'pattern'].filter((k) => T.size[k])) {
    const u = demo(), o = obj(kind), s = o.slots, bank = kind === 'program' || kind === 'combi' ? lastBank(kind) : 0;
    const names = []; await s.scanBank(u.api, bank, (i, t) => { names[i] = t; });
    assert.equal(names.length, s.count, kind); assert.ok(names.every(Boolean), kind);
    const d = await s.fetch(u.api, bank, 33); u.ctx.data[kind] = d; assert.equal(o.name(d), names[33]);
    if (kind === 'program' || kind === 'combi') { same(now(u, kind), d); assert.equal(u.state.current[kind], bankAt(kind, bank) * 128 + 33); assert.equal(await s.fetchName(u.api, bank, 32), names[32]); }
    const next = [o.nameField].flat()[0].set(d, 'Stored here');
    if (kind === 'kit' || kind === 'pattern') u.send(o.sendAll.build(next, u.ctx)); // heard in the unit's memory before it is stored
    const msgs = list(s.store(bank, 33, u.ctx, next));
    assert.deepEqual(msgs.map((m) => M.parse(m).fn), [FN.data, FN.keep]);
    assert.ok(await def.beforeWrite(u.api, msgs, {}));
    const kept = def.libraryItems([Uint8Array.from(u.library[0].bytes)]); same(kept[0].data, d, `${kind}: the copy is what was there`);
    u.send(msgs); assert.equal(await s.stored(u.api, bank, 33, next), true); assert.equal(u.state.kept.length, 1);
    assert.match(s.storeQuestion(bank, 33, u.ctx, next), /then keeps all/);
    await def.beforeWrite(u.api, msgs, {}); assert.equal(u.library.length, 1, 'one copy of a memory');
    u.state.protect = 0x1f; const other = [o.nameField].flat()[0].set(next, 'Not stored'); u.send(s.store(bank, 33, u.ctx, other));
    assert.equal(await s.stored(u.api, bank, 33, other), false); assert.match(u.said.at(-1), /Memory Protect/);
  }
});

test('songs: settings go out, the places of the notes stay the unit\'s', async () => {
  const u = demo(), o = obj('song');
  for (let i = 0; i < 4; i++) u.state.song[1][FIRST + i] = 0x11 * (i + 1); // where the first track's notes are
  const d = await o.slots.fetch(u.api, 0, 1); u.ctx.data.song = d; assert.equal(unit.song, 1); assert.equal(o.name(d), 'Ballad');
  const tempo = param('song', 'Song', 'Tempo at the start');
  for (let i = 0; i < 4; i++) d[FIRST + i] = 0;
  writeShown(d, tempo, 9000, u.ctx); u.send(o.sendParam(tempo, 9000, d, u.ctx));
  assert.equal(readParam(u.state.song[1], tempo), 9000); same(u.state.song[1].slice(FIRST, FIRST + 4), [0x11, 0x22, 0x33, 0x44]);
  await assert.rejects(o.slots.fetch(u.api, 0, 77), /Song 077 is empty/); assert.equal(await o.slots.fetchName(u.api, 0, 77), '');
  // never read: the details are not sent
  unit.details = null; writeShown(d, tempo, 9100, u.ctx); const out = list(o.sendParam(tempo, 9100, d, u.ctx)); assert.ok(out.every((m) => M.parse(m).kind !== 'control'));
});

test('dumps, the library, descriptions, never-send', async () => {
  const u = demo(), got = [];
  for (const s of def.fullDump) { const r = u.api.g.client.request(s.bytes(u.ctx), { match: (_m, raw) => s.accept(raw) }); got.push((await r).raw); }
  const items = got.flatMap((raw) => def.libraryItems([raw]));
  assert.equal(items.length, 1 + (_test.more?.dump.length ?? 0) + T.kits + (T.size.pattern ? T.patterns : 0) + 128 * (banksOf(T, 'program').length + banksOf(T, 'combi').length)); assert.equal(items.filter((i) => i.object === 'program')[129].label, `Program ${bankLabel(T, 'program', banksOf(T, 'program')[1].id)}001`);
  same(M.items(M.parse(Uint8Array.from(items.find((i) => i.label === 'Drum kit 40').msgs[0])))[0].data, u.state.kit[40]);
  assert.match(def.describe(got[0]), new RegExp(`^${T.name} global settings`)); assert.equal(def.recognise(got[3]), true); assert.equal(def.recognise(Uint8Array.from([0xf0, 0x42, 0x30, 0x7a, 0x10, 0xf7])), false);
  // no page, request or command sends the factory test, the loader or the format messages
  const all = [...got.length ? def.requests.map((r) => r.bytes(u.ctx)) : [], ...u.sent];
  for (const m of all) if (m[0] === 0xf0 && m[1] === 0x42) { assert.equal(m[2] >> 4, 3); assert.ok(Object.values(FN).includes(M.norm(m)[6]), M.norm(m)[6].toString(16)); }
  assert.ok(def.awaitOnSend(got[3]).ok(M.frame(u.ctx, FN.answer, 0))); assert.equal(def.awaitOnSend(got[3]).ok(M.frame(u.ctx, FN.answer, 2)), false);
  assert.equal(def.link({ output: `${T.name} SOUND` }).key, 'usb'); assert.equal(def.link({ output: 'MIDI (Interface)' }).key, 'din');
});

/** A .PCG as the unit's program writes one (docs/devices/korg-m50.md). */
function pcg(model = 0x85) {
  const word = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255], id = (s) => [...s].map((c) => c.charCodeAt(0));
  const chunk = (name, body) => [...id(name), ...word(body.length), 0, 0, 0, 0x20, ...body], bank = (name, items, number) => [...id(name), ...word(12 + items.length * items[0].length), 0, 0, 0, 0x20, ...word(items.length), ...word(items[0].length), ...word(number), ...items.flatMap((x) => [...x])];
  const named = (kind, n) => { const d = init[kind](); P.putText(d, 0, `${kind} ${n}`); return d; };
  const body = [...chunk('DIV1', new Array(52).fill(0)), ...chunk('PRG1', bank('PBK1', [named('program', 0), named('program', 1)], 2)), ...chunk('CMB1', bank('CBK1', [named('combi', 0)], 3)), ...chunk('DKT1', [...bank('DBK1', [named('kit', 0)], 0), ...bank('DBK1', [named('kit', 32)], 0x20000)]), ...(init.pattern ? chunk('ARP1', bank('ABK1', [named('pattern', 900)], 0x20000)) : []), ...chunk('GLB1', [...init.global()])];
  return Uint8Array.from([...id('KORG'), model, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...chunk('PCG1', body)]);
}
test('.PCG files: read, open, store a bank', async () => {
  if (!M50) { // (pcg() above has the M50's byte order) a file of all programs, as this unit writes it
    const programs = Array.from({ length: 128 * banksOf(T, 'program').length }, (_, i) => { const d = init.program(); P.putText(d, 0, `file ${i}`); return d; }), b = writePcg(T, { program: programs }), u = demo(), file = def.files[0];
    assert.match(file.identify(b, 'A.PCG').notes, new RegExp(`${programs.length} programs`)); assert.equal(readPcg(pcg(), T), null, 'an M50\'s');
    await file.actions[0].run(u.api, { bytes: b, name: 'A' }); assert.equal(P.text(u.ctx.data.program), 'file 0');
    await file.actions[1].run(u.api, { bytes: b, name: 'A' }); assert.equal(P.text(u.state.program[127]), 'file 127'); assert.notEqual(P.text(u.state.program[128]), 'file 128'); assert.deepEqual(u.state.kept, [['program', 0]]);
    return;
  }
  const b = pcg(), items = readPcg(b, T);
  assert.deepEqual(items.map((i) => `${i.kind} ${i.bank} ${i.n}`), ['program 2 0', 'program 2 1', 'combi 3 0', 'kit 0 0', 'kit 0 32', 'pattern 0 900', 'global 0 0']);
  assert.equal(readPcg(pcg(0x95), T), null, 'a Krome\'s'); assert.equal(readPcg(b.slice(0, 5000), T), null, 'cut');
  const u = demo(), file = def.files[0]; assert.match(file.identify(b, 'A.PCG').notes, /2 programs, 1 combination, 2 drum kits, 1 arpeggio pattern, global settings/);
  await file.actions[0].run(u.api, { bytes: b, name: 'A' }); assert.equal(P.text(u.ctx.data.program), 'program 0');
  await file.actions[1].run(u.api, { bytes: b, name: 'A' }); assert.equal(P.text(u.state.program[2 * 128 + 1]), 'program 1'); assert.deepEqual(u.state.kept, [['program', 2]]);
  u.state.protect = 1; await file.actions[1].run(u.api, { bytes: b, name: 'A' }); assert.match(u.said.at(-1), /Memory Protect is on. Nothing was changed/);
});

test('translators: the same model exactly, others by the shared sound', () => {
  const u = demo();
  for (const [kind, d] of [['program', u.state.program[6]], ['combi', u.state.combi[3]], ['song', u.state.song[0]], ['kit', u.state.kit[2]], ...(T.size.pattern ? [['pattern', u.state.pattern[9]]] : [])]) {
    const o = obj(kind), c = o.toCommon(d); same(o.fromCommon(c, o.init()).data, d, kind);
    const plain = { ...c, extra: undefined }, r = o.fromCommon(plain, o.init()); assert.equal(r.data.length, d.length);
    if (kind === 'pattern') continue;
    const back = o.toCommon(r.data);
    if (kind === 'program') { assert.deepEqual(back.osc.map((x) => [x.wave, x.coarse, x.fine]), c.osc.map((x) => [x.wave, x.coarse, x.fine])); for (const k of ['cutoff', 'resonance', 'envDepth']) assert.ok(Math.abs(back.filter[k] - c.filter[k]) < 0.02, k); for (const k of ['attack', 'release', 'sustain']) assert.ok(Math.abs(back.amp.env[k] - c.amp.env[k]) < 0.02, k); }
    else if (kind === 'kit') assert.deepEqual(back.notes.map((x) => [x.note, x.wave]), c.notes.map((x) => [x.note, x.wave]));
    else assert.equal(back.parts.filter((p) => p.on).length, c.parts.filter((p) => p.on).length);
  }
  const song = obj('song').fromCommon(obj('combi').toCommon(u.state.combi[3]), init.song()).data; same(song.slice(P.partOffset(T, 0), P.partOffset(T, 0) + 2), u.state.combi[3].slice(P.partOffset(T, 0), P.partOffset(T, 0) + 2));
});

test('Tone Adjust: the program being edited comes with 0 and Off, a stored one as it is; the page says it', async () => {
  const u = demo(), d = init.program(); d[TA + 3] = 40; d[TA + 0x21] |= 1; u.state.edit.program = Uint8Array.from(d);
  const got = await obj('program').fetch(u.api); assert.deepEqual([got[TA + 3], got[TA + 0x21] & 1], [0, 0]);
  const help = obj('program').params.filter((p) => /gives 0 and Off/.test(p.help ?? '')); assert.equal(help.length, 16);
});

test('.PCG: the whole memory read and written, and read back the same', async () => {
  const u = demo(), sets = await _test.readForPcg(u.api, KINDS_PCG), file = writePcg(T, sets), items = readPcg(file, T);
  for (const k of KINDS_PCG) { const mine = items.filter((x) => x.kind === k); assert.equal(mine.length, sets[k].length, k); mine.forEach((x, i) => same(x.data, sets[k][i].data ?? sets[k][i], `${k} ${i}`)); }
  assert.deepEqual(writePcg(T, sets), file);
  assert.deepEqual(readPcg(writePcg(T, { kit: sets.kit }), T).map((x) => x.kind).filter((k) => k !== 'kit'), []);
});

test('songs with their notes: read, saved as .SNG and MIDI, sent back with a copy of what was there', async () => {
  const u = demo(), { songs } = _test, s = await songs.readWhole(u.api, 0);
  assert.ok(songFits(s)); assert.equal(await songs.readWhole(u.api, 90), null); assert.equal((await songs.readWhole(u.api, 1)).events.length, 0);
  const smf = songSmf(s); assert.deepEqual([smf.tracks, smf.notes, smf.left], [1, 16, 0]);
  const file = writeSng(T, [s, { ...s, n: 90 }]), back = readSng(file, T); assert.deepEqual(back.songs.map((x) => x.n), [0, 90]); same(back.songs[1].data, s.data); same(back.songs[1].events, s.events); assert.equal(back.cues.length, 20);
  assert.equal(readSng(file.slice(0, -5), T), null); assert.equal(readSng(new Uint8Array(100), T), null);
  // over an empty song and into a new one; the replaced one is kept
  u.state.current.song = 1; assert.equal(await songs.sendSongs(u.api, [{ ...s, n: 1 }, { ...s, n: 90 }], [[3, emptyCue(3)]]), true);
  for (const n of [1, 90]) { const g = await songs.readWhole(u.api, n); same(g.data, s.data, `song ${n}`); same(g.events, s.events, `notes ${n}`); }
  assert.deepEqual(u.library.map((e) => [e.kind, readSng(e.bytes, T).songs.map((x) => x.n)]), [[`${T.id}-sng`, [1]]]); same(u.state.cue[3], emptyCue(3));
  // the page's own song: the page follows
  unit.song = 1; await songs.sendSongs(u.api, [{ ...s, n: 1 }]); same(u.ctx.data.song, s.data);
  u.state.protect = 0xff; assert.equal(await songs.sendSongs(u.api, [{ ...s, n: 1 }]), false);
});

test('cue lists: nothing goes out before Send', () => {
  const u = demo(), o = obj('cue'), d = o.init(), p = o.params.find((x) => x.key === 'cu0s'); unit.cue = 4;
  assert.ok(writeShown(d, p, 7, u.ctx)); assert.deepEqual(o.sendParam(p, 7, d, u.ctx), []); assert.equal(typeof o.fetch, 'undefined');
  u.send([o.sendAll.build(d, u.ctx)]); same(u.state.cue[4], d); assert.equal(d[28], 7); same(o.fromSyx([Uint8Array.from(o.toSyx(d, u.ctx))]), d);
});

test('user drum patterns: the page\'s pattern and the unit\'s bytes; stored with a copy of what was there', async () => {
  const u = demo(), { drums } = _test, was = await drums.read(u.api, 0);
  same(drumData(drumModel(was)).data, was, 'read and written back');
  // notes over a bar line, at the same place, a controller, the bender: 2 bars of 3/4
  const p = { ...emptyDrum('Over the bar', 2, 0x12), events: [{ part: 'drum', tick: 1300, note: 36, vel: 100, gate: 400 }, { part: 'drum', tick: 0, note: 42, vel: 80, gate: 60 }, { part: 'drum', tick: 0, note: 38, vel: 90, gate: 60 }, { part: 'drum', tick: 240, ctl: 7, value: 99 }, { part: 'drum', tick: 480, ctl: 'bend', value: 8192 + 100 }] };
  const { data, report } = drumData(p), m = drumModel(data); assert.deepEqual(report, []); assert.equal(m.length, p.length);
  const key = (e) => JSON.stringify([e.tick, e.note ?? '', e.vel ?? '', e.gate ?? '', e.ctl ?? '', e.value ?? '']); assert.deepEqual(m.events.map(key).sort(), p.events.map(key).sort());
  for (const e of [data, was]) same(ordered(T, 'drums', ordered(T, 'drums', e)), e, 'the byte order goes both ways');
  await drums.store(u.api, [{ n: 0, data }]); same(await drums.read(u.api, 0), data, 'stored'); assert.equal(u.library.length, 1);
  same(def.libraryItems([M.data(u.ctx, 'drum', 0, 0, was.slice(0, 32))])[0].msgs[0], M.data(u.ctx, 'drum', 0, 0, was.slice(0, 32)));
  assert.match(def.describe(drums.messages(u.ctx, 3, data)[0]), /drum pattern/i);
  // a number the unit has not would erase all of them
  const bad = Uint8Array.from(M.data(u.ctx, 'drum', 0, 999, data.slice(0, 32))); assert.equal(def.neverSend(bad), null); bad[M.norm(bad).length - bad.length ? 8 : 10] = 0x68; assert.match(def.neverSend(bad), /erases all/); assert.match(def.skipOnSend(bad), /erases all/);
  for (const fn of [0, 5, 9, 0x3c, 0x6f, 0x7f]) assert.match(def.neverSend(Uint8Array.from(M.frame(u.ctx, fn, 0, 0, 0))), /system message/); assert.match(def.neverSend(Uint8Array.from([0xf0, 0x42, 0x22, 0, 0, 0, 0, 0xf7])), /factory test/);
  for (const r of def.requests) assert.equal(def.neverSend(Uint8Array.from(r.bytes(u.ctx))), null, r.label);
  for (const n of [0, Math.min(readable(T), 999), 999]) assert.ok(drums.messages(u.ctx, n, data).every((x) => M.parse(x).n === n)); assert.throws(() => drums.messages(u.ctx, 1000, data));
});

test('Track View goes out with the song\'s details', { skip: !T.trackView && 'only on the KROME' }, async () => {
  const u = demo(), o = obj('song'), d = await o.slots.fetch(u.api, 0, 0); u.ctx.data.song = d;
  const view = o.params.filter((p) => p.section === 'Track View'); assert.equal(view.length, 2 + 17 + 16 * 5 + 1);
  for (const p of view) { const { max, min } = paramRange(p), v = readParam(d, p) === max ? min : max; assert.ok(writeShown(d, p, v, u.ctx), p.key); u.send(o.sendParam(p, v, d, u.ctx)); assert.equal(readParam(now(u, 'song'), p), v, `${p.group} ${p.label}`); }
  same(now(u, 'song'), d);
});

test('realtime controls: channel messages on the global channel', () => {
  const o = def.objects.find((x) => x.key === 'live'), d = o.init(), ctx = { channel: 3, data: {}, names: {} };
  const [, one, cc, , , from] = T.panel?.given.find((g) => !g[4]) ?? [, 'Arp Gate', 22, , , 'Arpeggiator CC'];
  const labels = o.params.map((p) => p.label); for (const l of ['Value Slider', ...(T.panel ? T.panel.given.map((g) => g[1]) : ['Arp Gate', 'Arp On/Off'])]) assert.ok(labels.includes(l), l);
  ctx.deviceId = 3;
  for (const p of o.params) for (const m of list(p.send(p.max, ctx))) assert.ok(m[0] < 0xf0 && (m[0] & 15) === 3, p.label);
  // the controllers of the ARP knobs (M3: of KARMA) are global settings
  const gate = o.params.find((p) => p.label === one), g = init.global(), at = param('global', from, one); assert.deepEqual(gate.send(5, ctx), [[0xb3, cc, 5]]);
  ctx.data.global = g; writeShown(g, at, 30, ctx); assert.deepEqual(gate.send(5, ctx), [[0xb3, 30, 5]]); writeShown(g, at, -1, ctx); assert.deepEqual(gate.send(5, ctx), []);
  // the unit takes no change message for these: they go with all global settings
  assert.equal(at.whole, true);
});
return { demo, obj, param, same };
}

// Boss DR-880: messages, the pattern and song file, patterns, songs, kits, and the editor against a demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { packMemory, unpackMemory, rewrite, sendChanges, readMemory, sysAt, _test as T } from '../js/devices/defs/boss-dr880.js';
import { favoriteAt, putFavorite } from '../js/devices/defs/boss-dr880-lists.js';
import * as M from '../js/devices/defs/boss-dr880-memory.js';
import * as S from '../js/devices/defs/boss-dr880-model.js';
import * as D from '../js/devices/defs/boss-dr880-data.js';
import * as Tr from '../js/devices/defs/boss-dr880-translate.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
/** An editor connected to a demo unit; confirms: the answers to the questions, in turn (default yes). */
function bench({ confirms = [], spoil = null } = {}) {
  const sim = def.simulate(), sent = [], asked = [], toasts = [], ctx = { deviceId: 0x10 };
  const g = {
    demo: true, ctx, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {},
    setObjectData(k, d) { g.objectData[k] = d; g.loadedKeys.add(k); },
    client: {
      send: async (b) => { sent.push(b); sim.handle(Uint8Array.from(b)); },
      request: async (b, o) => {
        let r = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => ({ raw: Uint8Array.from(x) }));
        if (spoil) r = spoil(r);
        r = r.filter((x) => o.collect(x, x.raw));
        if (!r.length || !o.complete(r)) throw new Error('timeout');
        return { messages: r };
      },
    },
  };
  ctx.loadedKeys = g.loadedKeys;
  const api = { g, ctx, toast: (t) => toasts.push(t), confirm: async (t) => { asked.push(t); return confirms.length ? confirms.shift() : true; }, refresh() {}, send: (m) => { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  return { sim, g, api, sent, asked, toasts, st: S.stateOf(g) };
}

test('messages: a file goes out in 128-byte pieces and comes back the same; damaged ones do not', () => {
  const sys = S.initSystem(), msgs = M.dumpMessages({ sys });
  assert.equal(msgs.length, 2 + 17); // start, 17 pieces, end
  assert.ok(M.isStart(msgs[0]) && M.isEnd(msgs.at(-1)));
  assert.deepEqual(M.filesOf(msgs).files.sys, sys);
  assert.deepEqual(M.filesOf(msgs.filter((_, i) => i !== 5)), { files: {}, bad: ['System'] });
  const bent = msgs.map((m) => Uint8Array.from(m)); bent[4][20] ^= 1;
  assert.equal(M.filesOf(bent).files.sys, undefined, 'a wrong checksum');
  assert.deepEqual([...M.askFile('kit', 0x12)].slice(0, 12), [0xf0, 0x41, 0x12, 0, 0, 2, 0x11, 0x20, 0, 0, 0, 0]);
});

const update = firmware('Boss/DR-880/DR880v2.00.zip');
test('the presets here are those of the update; loaded from it, they are used', { skip: !update && NO_FIRMWARE }, async () => {
  await S.loadPresets();
  const here = S.firmware.tables(), kit = S.presetKit(41), gfx = S.presetGfx(7), notes = S.presets().patterns[77].notes, fill = S.presets().fills[9].notes;
  const t = await S.firmware.read(update);
  assert.deepEqual(t, here);
  assert.deepEqual(S.firmware.open(S.firmware.pack(t)), t);
  S.firmware.use(t);
  const P = await S.loadPresets();
  assert.deepEqual([S.presetKit(41), S.presetGfx(7), P.patterns[77].notes, P.fills[9].notes], [kit, gfx, notes, fill]);
});
test('init and demo hold no factory preset', async () => {
  await S.loadPresets();
  const f = def.simulate().state.files;
  for (const [key, size, count, preset] of [['kit', S.KIT_SIZE, 100, S.presetKit], ['tsc', S.TSC_SIZE, 20, S.presetTsc], ['gfx', S.GFX_SIZE, 50, S.presetGfx]]) {
    const all = new Set(Array.from({ length: count }, (_, i) => preset(i).slice(12).join())), mine = obj(key).init();
    assert.ok(!all.has(mine.slice(12).join()), key); assert.deepEqual(f[key].slice(0, size), mine); assert.equal(S.fault(key, f[key]), null);
  }
  assert.ok(S.SLOTS.every(({ note }) => S.instAt(S.firstKit(), note) > 0));
});

test('every parameter shows and takes its whole range', () => {
  for (const o of ['kit', 'tsc', 'gfx', 'system'].map(obj)) {
    const d = o.init(), keys = new Set();
    assert.equal(d.length, o.size, o.key);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      const vals = p.options ? p.options.map(([v]) => v) : [p.min, p.max];
      for (const v of [vals[0], vals[vals.length >> 1], vals.at(-1)]) { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p), v, `${o.key} ${p.key}`); assert.ok(formatParam(p, v, x) !== ''); }
    }
  }
});

test('kit: the unit\'s records, its texts, the spare bytes stay', async () => {
  await S.loadPresets();
  const kit = obj('kit'), p = (k) => kit.params.find((x) => x.key === k);
  for (let i = 0; i < 100; i++) {
    const d = S.presetKit(i), x = Uint8Array.from(d);
    for (const q of kit.params) writeParam(x, q, readParam(d, q));
    assert.deepEqual(kit.params.filter((q) => readParam(x, q) !== readParam(d, q)).map((q) => q.key), []);
    assert.equal(S.nameOf(d), D.KIT_NAMES[i]);
  }
  const d = kit.init();
  assert.equal(kit.kit.maps(d)[0].kit.notes.length, 60);
  assert.equal(formatParam(p('n35.3b'), 439, d), '440 Bass Glis2');
  assert.equal(formatParam(p('n35.3f'), 10, d), '-50');
  assert.equal(formatParam(p('n35.3d'), 0, d), 'L50');
  assert.equal(p('n35.44').options.length, 7);
});

test('guitar effects: only the blocks of the effect type and of the chosen FX are shown', () => {
  const o = obj('gfx'), d = o.init(), shown = () => o.params.filter((p) => !p.dynamic?.(d)?.hidden).map((p) => p.group);
  for (const [type, word] of [[0, 'Guitar'], [1, 'Bass'], [2, 'Acoustic']]) { d[12] = type; assert.ok(shown().every((g) => g === 'Patch' || g.startsWith(word)), word); assert.ok(shown().length > 10); }
  d[12] = 0;
  const sel = o.params.find((p) => p.key === 'pc6'), n = [];
  for (const [v] of sel.options) { writeParam(d, sel, v); n.push(shown().length); }
  assert.ok(new Set(n).size > 2);
});

test('patterns and songs: preset patterns go through the editor unchanged', async () => {
  const P = await S.loadPresets(), st = S.stateOf({});
  for (let i = 0; i < 500; i += 7) { const p = P.patterns[i], q = S.patternBytes(S.patternModel(p, st)); assert.deepEqual([[...q.head], [...q.chords], [...q.notes]], [[...p.head], [...p.chords], [...p.notes]], D.PATTERN_NAMES[i]); }
  assert.equal(S.chordText(S.chordNumber({ root: 9, on: 1, type: 0x1b, octave: 0 })), 'A/C#');
  const s = { ...S.emptySong(), steps: [0, 500, 1099] };
  assert.deepEqual(S.songBytes(S.songModel(s)).steps, s.steps);
});

test('the pattern file: filled, built, parsed, and a full one refused', async () => {
  const P = await S.loadPresets(), m = M.parseUseq(M.blankUseq(S.emptyPattern().head, S.emptySong().head));
  assert.equal(M.room(m).used, 0);
  for (let i = 0; i < 60; i++) m.patterns[i * 3] = P.patterns[i];
  m.songs[99] = { ...S.emptySong(), steps: Array.from({ length: 200 }, (_, i) => i) };
  const back = M.parseUseq(M.buildUseq(m));
  assert.deepEqual(S.differences({ useq: m }, { useq: back }), []);
  for (let i = 0; i < 500; i++) m.patterns[i] = P.patterns[i];
  assert.throws(() => M.buildUseq(m), /more blocks/);
  const bad = M.buildUseq(back); bad[0x2bcb8] ^= 1;
  assert.match(S.fault('useq', bad), /damaged/);
});

test('system: favorites', () => {
  const s = putFavorite(S.initSystem(), 79, { kind: 2, bank: 1, no: 499, gfxOn: 1, gfxBank: 1, gfxNo: 49 });
  assert.deepEqual(favoriteAt(s, 79), { kind: 2, bank: 1, no: 499, gfxOn: 1, gfxBank: 1, gfxNo: 49 });
  assert.equal(sysAt(s, 510), 49);
});

test('sending: reads first, sends only the files with changes, reads back; panel changes stay', async () => {
  const b = bench();
  await readMemory(b.api);
  const kit = Uint8Array.from(S.itemAt(b.st, 'kits', 4)); S.putName(kit, 0, 12, 'My Kit');
  S.keep(b.st, 'kits', 4, kit);
  b.sim.state.files.kit.set([65, 66], 888 * 9); // changed on the panel meanwhile
  b.sent.length = 0;
  await sendChanges(b.api);
  assert.equal(b.sim.state.loads, 1);
  assert.deepEqual([...new Set(b.sent.map((m) => m[7]))], [0x70, 0x20]);
  assert.equal(S.nameOf(b.sim.state.files.kit.subarray(888 * 4)), 'My Kit');
  assert.equal(b.sim.state.files.kit[888 * 9 + 1], 66);
  assert.equal(b.st.kits.size, 0);
  assert.deepEqual(b.asked, ['Send to the DR-880', 'Check']);
});

test('sending: nothing is written when a read fails, or the answer is no; unchecked is said', async () => {
  const b = bench({ spoil: (r) => r.filter((_, i) => i !== 3) });
  S.keep(b.st, 'songs', 1, { ...S.emptySong(), steps: [1] });
  await assert.rejects(sendChanges(b.api), /did not come over complete/);
  assert.equal(b.sent.length, 0); assert.equal(b.st.songs.size, 1);
  const off = bench(); off.sim.state.waiting = false;
  S.keep(off.st, 'songs', 1, { ...S.emptySong(), steps: [1] });
  await assert.rejects(sendChanges(off.api), /BULK LOAD/); assert.equal(off.sent.length, 0);
  const no = bench({ confirms: [false] });
  S.keep(no.st, 'songs', 1, { ...S.emptySong(), steps: [1] });
  assert.equal(await sendChanges(no.api), null); assert.equal(no.sent.length, 0);
  const un = bench({ confirms: [true, false] });
  S.keep(un.st, 'songs', 1, { ...S.emptySong(), steps: [1] });
  assert.deepEqual(await sendChanges(un.api), ['Sent, not read back.']);
  const play = bench(); play.st.playing = true;
  await assert.rejects(rewrite(play.api, { title: '', text: '', button: '', keys: ['sys'], change: (x) => x }), /Stop playing/);
});

test('system edits: only the settings changed here are sent', async () => {
  const b = bench();
  await readMemory(b.api);
  const d = Uint8Array.from(b.g.objectData.system); d[4 * 8] = 9; b.g.objectData.system = d;
  b.sim.state.files.sys[4 * 7] = 3; // contrast turned on the unit
  assert.equal(T.pending(b.api).length, 1);
  await sendChanges(b.api);
  assert.equal(sysAt(b.sim.state.files.sys, 8), 9); assert.equal(sysAt(b.sim.state.files.sys, 7), 3);
  assert.equal(T.pending(b.api).length, 0);
});

test('whole memory: packed, saved as SysEx, listed, put back', async () => {
  const b = bench(), mem = obj('memory');
  await readMemory(b.api);
  const d = b.g.objectData.memory;
  assert.equal(T.memoryTitle(d), 'Everything');
  assert.deepEqual(packMemory(unpackMemory(d)), d);
  const msgs = mem.toSyx(d, {});
  assert.deepEqual(mem.fromSyx(msgs), d);
  assert.ok(msgs.every((m) => def.recognise(m)));
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 171); assert.equal(items[0].object, 'memory'); assert.equal(items[0].msgs.length, msgs.length);
  assert.equal(def.fullDump.length, 5); assert.ok(def.fullDump.every((s) => s.entry));
  S.keep(b.st, 'tscs', 0, S.presetTsc(3));
  const before = Uint8Array.from(b.sim.state.files.tsc);
  await sendChanges(b.api);
  assert.notDeepEqual(b.sim.state.files.tsc, before);
  await mem.actions[1].run(b.api);
  assert.deepEqual(b.sim.state.files.tsc, before);
});

test('translation: own data whole, and through common values', async () => {
  await S.loadPresets();
  const kit = S.presetKit(20), c = Tr.kitToCommon(kit);
  assert.deepEqual(Tr.kitFromCommon(c, null).data, kit);
  const k2 = Tr.kitFromCommon({ ...c, extra: undefined }, S.firstKit());
  assert.equal(k2.data.length, S.KIT_SIZE); assert.ok(k2.report);
  for (const [to, from, x] of [[Tr.tscToCommon, Tr.tscFromCommon, S.presetTsc(2)], [Tr.gfxToCommon, Tr.gfxFromCommon, S.presetGfx(30)]]) { const y = to(x); assert.deepEqual(from(y, null).data, x); assert.equal(from({ ...y, extra: undefined }, x).data.length, x.length); }
});

test('playing: the kit is chosen first; ports and pace', () => {
  const st = S.stateOf({});
  assert.deepEqual(T.selectKit(st, 'U7'), [[0xb9, 0, 1], [0xc9, 7]]);
  assert.equal(def.link({ output: 'DR-880' }).key, 'usb'); assert.equal(def.link({ output: 'MIDI 1' }).key, 'din');
  const m = M.dumpMessages({ sys: S.initSystem() })[1];
  assert.ok(def.gapAfter(m, { link: { key: 'din' } }) > 95); assert.equal(def.gapAfter(m, { link: { key: 'usb' } }), 25);
});

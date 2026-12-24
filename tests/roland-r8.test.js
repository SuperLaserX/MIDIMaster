// Roland R-8 and R-8 MkII: the editor without a unit. Layouts, the pattern and song codecs, the demo unit, the rules of
// a list sent back, translators. The same editor against the units' own operating systems: roland-r8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/devices/defs/roland-r8-data.js';
import * as S from '../js/devices/defs/roland-r8-seq.js';
import r8 from '../js/devices/defs/roland-r8.js';
import mk2 from '../js/devices/defs/roland-r8mk2.js';
import { readParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { upTo } = D;
const list = (out) => (!out || !out.length ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const objOf = (def, key) => def.objects.find((o) => o.key === key);

/** The editor connected to the definition's own demo unit. */
function bench(def) {
  const sim = def.simulate(), objectData = {}, loadedKeys = new Set(), toasts = [], sent = [];
  const g = {
    objectData, loadedKeys, deviceId: 9, grooveState: {},
    get ctx() { return { deviceId: this.deviceId, channel: 0, data: objectData, loaded: loadedKeys }; },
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
  const api = { g, get ctx() { return g.ctx; }, send: (out) => { for (const q of list(out)) { sent.push(Uint8Array.from(q)); sim.handle(Uint8Array.from(q)); } }, toast: (t) => toasts.push(t), get data() { return objectData.songs; } };
  const dump = () => def.fullDump.flatMap((st) => { const got = []; for (const q of sim.handle(Uint8Array.from(st.bytes(g.ctx)))) { const raw = Uint8Array.from(q); if (st.accept(raw)) got.push(raw); } assert.ok(st.expect(got), st.label); return got; });
  return { def, sim, g, api, toasts, sent, dump };
}
/** A list sent back as the Branch Library does. */
function sendBack(def, msgs, ctx) {
  const left = new Map(), go = [];
  for (const raw of msgs.flatMap((q) => { const r = def.rewriteOnSend(q, ctx); return r ? list(r).map((x) => Uint8Array.from(x)) : [q]; })) { const why = def.skipOnSend(raw, ctx); if (why) left.set(why, (left.get(why) ?? 0) + 1); else go.push(raw); }
  const out = go.length ? def.tidySend(go, ctx) : [];
  return { left, out, question: out.length ? def.sendQuestion(out, ctx) : null };
}

for (const def of [r8, mk2]) {
  const { m } = def._test, NAME = m.name;

  test(`${NAME}: the definition`, () => {
    assert.equal(def.identity, false);
    assert.deepEqual(def.sysex.manufacturer, [0x41]);
    assert.deepEqual(def.sysex.model, [m.model]);
    assert.equal(def.sysex.deviceIdDefault, 9, 'INST SECTION channel 10 after initialise');
    assert.deepEqual(def.objects.map((o) => o.key), ['sounds', 'pads', 'feel', 'patterns', 'songs', 'midi', 'system']);
    assert.deepEqual(def.groove.pages, ['pattern', 'song']);
    assert.equal(def.unitSetup.length, 2);
    for (const u of def.unitSetup) { assert.ok(u.name.length <= 50 && u.value.length <= 45 && u.where.length <= 90 && u.need.length <= 80 && u.more.length <= 170, JSON.stringify(u)); assert.match(u.need, /\.$/); }
    assert.match(def.coverage, /emulator/);
    // pattern rows for both pages, drum pads named as the unit names them
    assert.equal(def.groove.patterns.count, 100);
    assert.equal(def.groove.patterns.banks.length, m.wide ? 2 : 1);
    assert.equal(def.groove.songs.count, 10);
  });

  test(`${NAME}: every object: sizes, settings inside the data, unique keys, start values that stay`, () => {
    const L = D.LAYOUT(m);
    for (const o of def.objects.filter((x) => L[x.key])) {
      const l = L[o.key], d = o.init();
      assert.equal(o.size, l.size);
      assert.equal(d.length, l.size);
      assert.equal(l.segs.reduce((a, s) => a + s.size, 0), l.size, `${o.key}: the parts add up`);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`);
      for (const p of o.params) {
        assert.ok(p.offset >= 0 && p.offset + (p.len ?? 1) <= l.size, `${o.key} ${p.key}`);
        const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p, v = readParam(d, p), { min, max } = paramRange(q);
        if (!q.hidden && !p.readOnly) assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= min && v <= max, `${o.key} ${p.key} starts at ${v}`);
        assert.equal(typeof formatParam(q, v), 'string');
        assert.ok(p.label && p.group, `${o.key} ${p.key} has a label and a card`);
      }
      assert.deepEqual(Array.from(D.clean(m, o.key, d)), Array.from(d), `${o.key}: the start values are clean`);
      // every address of the object goes out in its messages, once
      const sent = D.messagesOf(m, o.key, 9, d).map((q) => D.parse(m, q));
      assert.equal(sent.reduce((a, x) => a + x.data.length, 0), l.segs.filter((s) => !s.fixed).reduce((a, s) => a + s.size, 0), `${o.key}: message bytes`);
      assert.ok(sent.every((x) => x.data.length <= 256));
    }
    // the bytes no setting reads: the pads' eighth byte (always 0), DECAY 2 and NUANCE of instruments without NUANCE,
    // the names of the copy instruments (a text box), two bytes before the ROM card's name
    const free = (key) => { const used = new Uint8Array(L[key].size); for (const p of objOf(def, key).params) used.fill(1, p.offset, p.offset + (p.len ?? 1)); return used.filter((v) => !v).length; };
    assert.equal(free('pads'), 96);
    assert.equal(free('feel'), 0);
    assert.equal(free('midi'), 0);
    assert.equal(free('system'), 2);
    assert.equal(free('sounds'), 2 * upTo(m.insts).filter((n) => n < m.internal && !m.nuance[n]).length + D.COPIES * D.NAME_LEN, 'only DECAY 2 and NUANCE of instruments without NUANCE, and the copy names (text boxes)');
  });

  test(`${NAME}: names, lists and step grids as the pages need them`, () => {
    const sounds = objOf(def, 'sounds');
    assert.equal(sounds.nameField.length, D.COPIES);
    for (const o of def.objects) for (const nf of [].concat(o.nameField ?? [])) { assert.ok(nf.length > 0 && nf.chars && nf.help, `${o.key} name box`); assert.match(nf.help, /characters/); }
    // a name keeps only the unit's characters, at the unit's length
    const nf = sounds.nameField[0], d = nf.set(sounds.init(), 'a\u00e9B~1234567890');
    assert.equal(nf.get(d).length <= D.NAME_LEN, true);
    assert.ok([...nf.get(d)].every((c) => D.NAME_CHARS.includes(c)));
    // instrument pickers are lists with number and name
    const inst = objOf(def, 'pads').params.find((p) => p.key === 'instA0');
    assert.equal(inst.control, 'list');
    assert.match(inst.options[0][1], /^[A-Z]\d\d \S/);
    assert.equal(inst.options.length, m.insts);
    // Step 1-8 settings are a step grid with a line on what a step sets
    const feel = objOf(def, 'feel');
    assert.ok(feel.groupInfo?.GROOVE?.steps && feel.groupInfo.GROOVE.note, 'the GROOVE card is a step grid');
    if (!m.wide) { const sys = objOf(def, 'system'); assert.ok(sys.groupInfo?.['MACRO 0']?.steps && sys.groupInfo['MACRO 0'].note, 'the MACRO cards are step grids'); }
    // MIDI channels page over the PFM sections
    assert.ok(objOf(def, 'midi').multi);
    for (const k of ['patterns', 'songs', 'midi', 'system']) assert.equal(objOf(def, k).mainlib, false);
  });

  test(`${NAME}: patterns: model, bytes and messages`, () => {
    const P = S.patternModel(m), parts = S.partsOf(m);
    assert.equal(parts.reduce((a, p) => a + p.count, 0), m.insts, 'every instrument is a row of a part');
    P.length = 384 * 3;
    P.events = upTo(200).map((i) => { const part = parts[i % parts.length]; return { part: part.key, tick: Math.floor(i * 5.7), note: (i * 7) % part.count, vel: 1 + (i * 37) % 127, gate: 6, pitch: 10 * ((i * 53) % 961 - 480), decay: (i * 11) % 127 - 63, nuance: (i * 3) % 15 - 7, pan: i % 8, flam: i % 2 }; });
    const { raw, report } = S.patternOf(m, P);
    assert.deepEqual(report, []);
    assert.equal(raw.ev.length, 200 * S.EVENT);
    const back = S.patternModel(m, raw), key = (e) => `${e.tick}|${e.part}|${e.note}`;
    assert.deepEqual([...back.events].sort((a, b) => key(a).localeCompare(key(b))), [...P.events].sort((a, b) => key(a).localeCompare(key(b))), 'every field of a note comes back');
    // messages: 256 values at most, read back by the reader
    const msgs = S.patternMessages(m, 9, 7, raw), rd = S.patternReader(m);
    for (const q of msgs) { const x = D.parse(m, q); assert.ok(x && x.region === 10 && x.data.length <= 256); rd.add(x); }
    assert.deepEqual(Array.from(rd.all().get(7).ev), Array.from(raw.ev));
    assert.equal(msgs.length, 1 + Math.ceil(raw.ev.length * 2 / 256));
    // limits
    assert.equal(S.maxEvents(m), m.wide ? 2047 : 1008);
    const many = S.patternOf(m, { ...P, length: 384 * 99, events: upTo(2100).map((i) => ({ part: parts[0].key, tick: i * 4, note: 0, vel: 100 })) });
    assert.equal(many.raw.ev.length / S.EVENT, S.maxEvents(m));
    assert.match(many.report.join(' '), /a pattern holds/);
    assert.ok(many.raw.ev.length * 2 <= 16383 * 2, 'the count of the first message stays under the unit\'s limit');
    // the memory: blocks of 128 bytes; a pattern needs one block more than its full ones
    assert.deepEqual([0, 8, 127, 128, 129, 256].map((n) => S.needBlocks(m, n)), [0, 1, 1, 2, 2, 3]);
    assert.deepEqual([0, 8, 127, 128, 129, 256].map(S.blocksOf), [0, 1, 1, 1, 2, 2]);
    // DELAY has its highest value by POINT
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(S.maxDelay), [23, 15, 11, 7, 5, 3, 2]);
    // settings that cannot be: the header is made clean
    const h = S.cleanHeader(Uint8Array.from([...raw.hdr.slice(0, 9), 99, 9, 0, 0, 0, 0xff, 0xff, 0, 200]));
    assert.ok(h[9] <= 64 && h[10] >= 1 && h[10] <= 7 && h[11] >= 1 && h[11] <= 99);
  });

  test(`${NAME}: songs: parts, steps and the block`, () => {
    const steps = [{ pattern: 5, repeats: 1, tempo: 0, level: 0 }, { pattern: 32, repeats: 4, tempo: 5, level: -3 }, { pattern: 7, repeats: 1, tempo: -12, level: 0, label: 'BRIDGE' }, { pattern: m.patterns - 1, repeats: 2, tempo: 0, level: 8 }];
    const parts = S.songParts(m, { steps });
    assert.deepEqual(S.stepsOf(S.tokensOf(m, parts)), steps);
    // a pattern in a part: R-8 80h + number; MkII bank A its number, bank B 80h + number
    assert.equal(parts[0], m.wide ? 5 : 0x85);
    assert.equal(parts.at(-3), m.wide ? 0x80 + 99 : 0x80 + 99);
    assert.deepEqual(S.tokensOf(m, Uint8Array.from(m.wide ? [0x07, 0xa1, 0xe3, 0x63] : [0x87, 0xe3])).map((k) => k.v), m.wide ? [7, 133, 199, 99] : [7, 99]);
    // a byte no part starts with ends the list: such a song is never sent as it is
    assert.equal(S.tokensOf(m, Uint8Array.from(m.wide ? [5, 0x70, 6] : [0x85, 0x05, 0x86])).length, 1);
    assert.equal(S.tokensOf(m, Uint8Array.from([0xf5, 1, 2])).length, 0);
    const songs = upTo(S.SONGS).map((i) => ({ name: `SONG ${i}`.padEnd(8), tempoOn: i & 1, tempo: 100 + i, level: 20 + i, chain: i === 3 ? 4 : -1, parts: i === 3 ? parts : new Uint8Array(0) }));
    const bytes = S.buildSongs(m, songs), rd = S.songReader();
    for (const q of S.songMessages(m, 9, bytes)) rd.add(D.parse(m, q));
    assert.ok(rd.whole());
    assert.deepEqual(S.parseSongs(rd.bytes()).map((s) => ({ ...s, parts: Array.from(s.parts) })), songs.map((s) => ({ ...s, parts: Array.from(s.parts) })));
    assert.throws(() => S.buildSongs(m, songs.map((s) => ({ ...s, parts: new Uint8Array(300).fill(m.wide ? 1 : 0x81) }))), /The songs need 3000 bytes/);
    // a repeat of several parts stays as it was read while the steps are not changed
    const nested = S.bytesOf(m, [{ t: 'from' }, { t: 'ptn', v: 1 }, { t: 'ptn', v: 2 }, { t: 'rep', v: 3 }]);
    const model = S.songModel(m, { name: 'X', chain: -1, parts: nested });
    assert.equal(model.steps.length, 6);
    assert.deepEqual(Array.from(S.songParts(m, model)), Array.from(nested));
  });

  test(`${NAME}: the demo unit: every page reads, patterns and songs go there and come back`, async () => {
    const b = bench(def), { api, g } = b;
    for (const o of def.objects) { const d = await o.fetch(api); assert.equal(d.length, o.size, o.key); g.setObjectData(o.key, d); }
    const P = def.groove.patterns, bank = P.banks[0][0], p0 = await P.read(api, bank, 0);
    assert.ok(p0.events.length > 0 && p0.name);
    assert.match(P.slotLabel(bank, 0), new RegExp(p0.name));
    assert.match(objOf(def, 'patterns').sections[0].label, new RegExp(p0.name), 'a pattern\'s section carries its name');
    // rows of the grid: every instrument of the part, with its pad as the unit names it
    const kit = await def.groove.kits(def.groove.parts[0].kit, api);
    assert.equal(kit.map.length, S.partsOf(m)[0].count);
    assert.match(kit.map[0].label, /^[A-Z]\d\d \S+ \([A-E]-\d\d\)$/);
    // a pattern to another place, read back
    const model = { ...p0, events: p0.events.map((e) => ({ ...e, pitch: 120, pan: 2 })) };
    assert.deepEqual(await P.write(api, bank, 5, model), []);
    assert.deepEqual((await P.read(api, bank, 5)).events, model.events);
    // Pattern settings: a change sends the pattern again with its notes
    const po = objOf(def, 'patterns'), pd = Uint8Array.from(g.objectData.patterns), par = po.params.find((x) => x.key === 'bars_5');
    pd[par.offset] = 2;
    api.send(po.sendParam(par, 2, pd, g.ctx));
    assert.equal(b.sim.state.patterns.get(5).hdr[11], 2);
    assert.equal(b.sim.state.patterns.get(5).ev.length, model.events.length * S.EVENT);
    // a pattern that is not read: nothing goes, and the page says why
    const fresh = bench(def), unread = objOf(def, 'patterns').params.find((x) => x.key === 'bars_9');
    assert.deepEqual(list(objOf(def, 'patterns').sendParam(unread, 2, objOf(def, 'patterns').init(), fresh.g.ctx)), []);
    assert.match(unread.after(null, 2, fresh.g.ctx), /Press Get from device first/);
    // songs
    const G = def.groove.songs, s0 = await G.read(api, 0);
    await G.write(api, 3, { ...s0, loop: 0, steps: [...s0.steps, { pattern: 5, repeats: 2, tempo: -5, level: 3 }] });
    const s3 = await G.read(api, 3);
    assert.deepEqual([s3.steps.length, s3.steps.at(-1).tempo, s3.loop], [s0.steps.length + 1, -5, 0]);
    const so = objOf(def, 'songs');
    g.setObjectData('songs', so.nameField[3].set(await so.fetch(api), 'My Song!'));
    await so.actions[0].run(api);
    assert.equal(b.sim.state.songs[3].name, 'My Song!');
    assert.ok(b.sim.state.songs[3].parts.length > 0, 'Store keeps the parts');
    // a sound is heard by its NOTE NUMBER on the INST SECTION channel
    const hit = def.groove.audition(def.groove.parts[0], 0, 100, g.ctx);
    assert.ok(hit.length === 0 || (hit[0][0] === 0x99 && hit[0][2] === 100));
    assert.deepEqual(def.groove.audition(def.groove.parts[0], 0, 100, bench(def).g.ctx), [], 'nothing without the Instruments page read');
  });

  test(`${NAME}: the R-8 does not check its pattern memory, the MkII does: what the editor sends`, async () => {
    const b = bench(def), { api, g } = b, P = def.groove.patterns, bank = P.banks[0][0], st = def._test.stateOf(g);
    const notes = (count) => { const p = P.empty(); p.length = 384 * 99; p.events = upTo(count).map((i) => ({ part: p.parts[0].key, tick: i * 8, note: i % 10, vel: 100 })); return p; };
    if (!m.onePattern) {
      await assert.rejects(() => P.write(api, bank, 5, notes(4)), /Press Get first\. The R-8 does not check its pattern memory/);
      await P.read(api, bank, 0);
      let slot = 60, free = S.freeBlocks(m, st.patterns, slot);
      while (free > 63) { await P.write(api, bank, slot++, notes(1008)); free = S.freeBlocks(m, st.patterns, slot); }
      assert.ok(free > 0 && free < 64);
      await assert.rejects(() => P.write(api, bank, slot, notes(free * 16)), new RegExp(`The pattern has ${free * 16} notes\\. The pattern memory has room for ${free * 16 - 1}\\.`));
      await P.write(api, bank, slot++, notes(free * 16 - 1));
      await assert.rejects(() => P.write(api, bank, slot, notes(1)), /The pattern memory has room for 0/);
      // the demo unit answers a request for one pattern as the R-8 does: with pattern 0
      const got = b.sim.handle(S.patternRequest(m, 9, 5)).map((q) => D.parse(m, q));
      assert.ok(got.length && got.every((x) => x.off < S.patternSpan(m)));
    } else {
      // a pattern that does not fit is refused by the unit; the editor reads back and says so
      await P.write(api, 'B', 0, notes(2047));
      await P.write(api, 'B', 1, notes(31 * 16 - 1));
      await assert.rejects(() => P.write(api, 'B', 2, notes(16)), /did not take the pattern: pattern memory B is full/);
      assert.equal(st.patterns.get(102)?.ev.length ?? 0, 0, 'the editor keeps what the unit kept');
    }
  });

  test(`${NAME}: a complete dump: what the files hold, and what goes back`, async () => {
    const b = bench(def), { api, g } = b, dump = b.dump();
    const items = def.libraryItems(dump), names = items.map((x) => x.label);
    for (const t of ['Instruments', 'Pads', 'Feel patches', 'Songs', 'Patterns']) assert.ok(names.some((x) => x.includes(t)), `${t} in ${names.join(', ')}`);
    assert.ok(!names.some((x) => /Other messages/.test(x)), names.join(', '));
    assert.ok(dump.every((q) => def.recognise(q) && def.isOwn(q)));
    assert.ok(def.requests.every((r) => def.isRequest(Uint8Array.from(r.bytes(g.ctx)))));
    assert.match(def.describe(dump[0]), new RegExp(NAME));
    // bank by bank: every step of the dump names its entry
    assert.ok(def.fullDump.every((st) => st.entry && st.label));
    // the object pages take the dump's messages
    for (const o of def.objects.filter((x) => x.fromSyx)) { const d = o.fromSyx(dump); assert.ok(d && d.length === o.size, o.key); assert.deepEqual(Array.from(d), Array.from(await o.fetch(api)), `${o.key} from the dump`); }

    // sent back whole
    const whole = sendBack(def, dump, g.ctx);
    assert.equal(whole.left.size, 0);
    assert.match(whole.question, new RegExp(`This replaces all ${m.patterns} patterns and all 10 songs in the ${NAME}\\. Stop the sequencer first\\.`));
    // every place of the patterns is emptied before the first pattern arrives
    const xs = whole.out.map((q) => D.parse(m, q)), firstPattern = xs.findIndex((x) => x.region === 10);
    assert.ok(xs.slice(0, firstPattern).every((x) => x.region < 10));
    assert.ok(xs.slice(firstPattern).every((x) => x.region === 10));
    assert.ok(xs.slice(firstPattern, firstPattern + m.patterns).every((x) => x.data.length <= 2 + 36), 'empty patterns first');
    for (const q of whole.out) b.sim.handle(q);
    assert.deepEqual(await def.afterSend(api, whole.out), { checked: m.patterns, lost: [], unread: [] });
    assert.deepEqual(b.dump().map((q) => Array.from(q)), dump.map((q) => Array.from(q)), 'the unit holds the same again');

    // a part of the patterns into a unit the editor has not read
    const some = dump.filter((q) => { const x = D.parse(m, q); return x?.region === 10 && Math.floor(x.off / S.patternSpan(m)) < 3; });
    const part = sendBack(def, some, { deviceId: 9, data: {}, loaded: new Set() });
    if (!m.onePattern) assert.match([...part.left.keys()].join(' '), /first read the patterns: Pattern settings, Get from device/);
    else assert.equal(part.left.size, 0, 'the MkII checks by itself: all go, and are read back');
    // requests and foreign messages do not go
    const bad = sendBack(def, [Uint8Array.from(def.requests[0].bytes(g.ctx)), dump[0]], g.ctx);
    assert.deepEqual([...bad.left.keys()], ['request']);
    // the function switch never goes out above 15 (16 would switch EXCLSV RX; more switches the four functions off)
    const fnAt = D.LAYOUT(m).midi.segs[1].off, raw = D.message(m, 9, 0x12, [...D.addr4(D.regionAddr(7, fnAt)), 0x7f]);
    assert.equal(D.parse(m, Uint8Array.from(def.rewriteOnSend(Uint8Array.from(raw), g.ctx)[0])).data[0], 15);
    // the device ID of the connection replaces the file's
    assert.equal(def.rewriteOnSend(dump[0], { ...g.ctx, deviceId: 3 })[0][2], 3);
  });

  test(`${NAME}: pauses: only what the unit needs after a message`, () => {
    const b = bench(def), dump = b.dump(), ctx = b.g.ctx, gaps = dump.map((q) => def.gapAfter(Array.from(q), ctx));
    assert.deepEqual([...new Set(gaps)].sort((x, y) => x - y), m.wide ? [10, 20, 40] : [20, 40]);
    // the MkII drops a pattern when its next message starts some 45 ms after the last: the pause stays far below
    for (const [q, i] of dump.map((q, i) => [q, i])) if (D.parse(m, q).region === 10) assert.equal(gaps[i], m.wide ? 10 : 40);
    assert.equal(def.gapAfter([0x90, 60, 100], ctx) || 0, 0, 'notes go without a pause');
  });

  test(`${NAME}: translators: instruments to the shared model and back`, () => {
    const sounds = objOf(def, 'sounds'), d = sounds.init();
    const c = sounds.toCommon(d, {});
    assert.equal(c.kind, 'rhythm');
    const same = sounds.fromCommon(c, d, {});
    assert.deepEqual(Array.from(same.data), Array.from(D.clean(m, 'sounds', d)), 'an own sound comes back whole');
    // a rhythm of another unit: the nearest instruments get level, pitch, pan and note number
    const other = sounds.fromCommon({ kind: 'rhythm', notes: [{ note: 36, name: 'Kick', level: 0.5, pan: -1 }, { note: 38, name: 'Snare', level: 1 }, { note: 99, name: 'Zither' }] }, d, {});
    assert.equal(other.data.length, sounds.size);
    assert.ok(other.report.approximated.length + other.report.dropped.length > 0);
    for (const k of ['pads', 'feel']) {
      const o = objOf(def, k), x = o.init(), back = o.fromCommon(o.toCommon(x, {}), x, {});
      assert.deepEqual(Array.from(back.data), Array.from(D.clean(m, k, x)), k);
      assert.ok(o.fromCommon({ kind: 'single' }, x, {}).report.dropped.length, `${k}: a sound of another unit does not fit`);
    }
  });
}

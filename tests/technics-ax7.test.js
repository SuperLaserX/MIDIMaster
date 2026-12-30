// Technics SX-AX7, SX-AX5 and SX-AX3 without their firmware: the messages, the demo unit, reading, storing, the Head Library.
// Against the units' own program: technics-ax7-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { step as nextSeed } from './helpers/random.js';

const restore = installFakeDom(); test.after(() => restore());
const defs = { ax7: (await import('../js/devices/defs/technics-ax7.js')).default, ax5: (await import('../js/devices/defs/technics-ax5.js')).default, ax3: (await import('../js/devices/defs/technics-ax3.js')).default };
const S = await import('../js/devices/defs/technics-ax7-sequence.js'), F = await import('../js/devices/defs/technics-ax7-format.js'), { readParam, writeParam } = await import('../js/core/model/memmap.js'), { Emitter } = await import('../js/core/emitter.js');
const def = defs.ax7, upTo = (n) => Array.from({ length: n }, (_, i) => i), of = (d, k) => d.objects.find((o) => o.key === k), by = (o, k) => o.params.find((p) => p.key === k);

/** The demo unit behind a transport; ctx is new at every use, as in the app. */
const bench = (d = def) => {
  const unit = d.simulate(), transport = new Emitter(), data = {}, sent = [], asked = []; transport.sim = unit; let yes = true;
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : out.length ? [out] : []) { sent.push(m); unit.handle(m); } };
  const g = { transport, objectData: data, emit() {}, get ctx() { return { channel: 0, data }; } };
  return { unit, g, sent, asked, send, answer: (v) => { yes = v; }, api: (k) => ({ g, get ctx() { return g.ctx; }, get data() { return of(d, k).init(); }, send, confirm: async (t) => { asked.push(t); return yes; } }) };
};

test('the pages of the three models', () => {
  assert.deepEqual(Object.values(defs).map((d) => d.objects.map((o) => o.key).join()), ['solo,poly,bass,rhythm,memories,panel,sequencer', 'solo,poly,bass,rhythm,memories,panel,sequencer', 'solo,poly,bass,panel,sequencer']);
  const counts = (d) => ['solo', 'poly', 'bass'].map((k) => [0, 1].map((b) => of(d, k).slots.count(b)).join('+')); assert.deepEqual(Object.values(defs).map(counts), [['32+16', '32+32', '8+8'], ['16+16', '16+32', '8+8'], ['4+8', '8+16', '1+3']]);
});

test('every setting holds its first and last value and changes only its own bytes', () => {
  for (const d of Object.values(defs)) for (const obj of d.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length); const start = obj.init(); assert.equal(start.length, obj.size);
    for (const p of obj.params) {
      if (p.readOnly) continue; assert.ok(obj.layout.some((l) => l.group === p.group), `${p.group} has no place`); const list = p.dynamic?.(start)?.options ?? p.options, vals = list ? [list[0][0], list.at(-1)[0]] : [p.min, p.max];
      for (const v of vals) { const c = Uint8Array.from(start); writeParam(c, p, v); assert.equal(readParam(c, p), v, `${obj.key} ${p.key} ${v}`); if (!/Channel$|Note/.test(p.key)) assert.ok(upTo(obj.size).filter((i) => c[i] !== start[i]).length <= 2, p.key); }
    }
  }
});

test('the messages: built, read, damaged, of another model', () => {
  const d = F.initSound(), md = F.MODELS.ax7, [m] = F.soundMessages(md, 'solo', 5, d); assert.equal(m.length, 75); assert.deepEqual(m.slice(0, 9), [0xf0, 0x50, 0x20, 0, 0, 9, 0, 3, 5]); assert.equal(m.slice(1, -1).reduce((a, b) => a ^ b), 0);
  assert.equal(F.collect(md, [m]).sounds.solo.get(5)[31], 5); assert.ok(def.recognise(m)); assert.equal(def.describe(m), 'Solo sound User 6'); assert.equal(defs.ax5.describe(m), 'Data of another model'); assert.equal(defs.ax5.recognise(m), false);
  for (const i of [3, 5, 6, 7, 20, 72]) { const bad = [...m]; bad[i] ^= 1; assert.equal(F.parse(md, bad), null, String(i)); } assert.equal(F.parse(md, m.toSpliced(20, 1)), null); assert.equal(F.parse(md, m.toSpliced(20, 2)) && F.collect(md, [m.toSpliced(20, 2)]).sounds.solo.size, null);
  assert.deepEqual(F.soundMessages(md, 'bass', 8, d).map((x) => F.parse(md, x)), [null]); // a place the model does not have
  const r = F.rhythmMessages(md, 0, F.initRhythm()); assert.deepEqual(r.map((x) => x.length), [235, 230, 230, 230, 197]); assert.deepEqual(F.collect(md, r).rhythms.get(0), F.initRhythm()); assert.equal(F.collect(md, r.toSpliced(2, 1)).rhythms.size, 0); assert.equal(F.collect(md, r.slice(0, 4)).rhythms.size, 0);
  assert.deepEqual([m, r[1], [0xc3, 1], [0x90, 1, 1]].map((x) => def.gapAfter(x)), [100, 100, 150, 0]); assert.ok([...r, m].flat().every((x) => x < 128 || x === 0xf0 || x === 0xf7));
});

test('a file: first messages sorted in front of the others are read too, and only the right model reads them', () => {
  for (const d of Object.values(defs)) {
    const unit = d.simulate(), dump = unit.dump(), items = d.libraryItems(dump); assert.equal(items.length, Object.values(unit.sounds).flat().length + unit.rhythms.length + (unit.rhythms.length ? 3 : 2)); assert.ok(dump.every((m) => d.recognise(m)));
    for (const o of Object.values(defs)) if (o !== d) assert.ok(dump.every((m) => !o.recognise(m)));
    const sorted = [...dump.filter((m) => m[2] !== 0x7e), ...dump.filter((m) => m[2] === 0x7e)]; assert.deepEqual(d.libraryItems(sorted).map((x) => [x.key, x.data]), items.map((x) => [x.key, x.data]));
    const seq = items.at(-1); assert.equal(seq.object, 'sequencer'); assert.deepEqual(of(d, 'sequencer').fromSyx(seq.msgs), unit.sequencer);
  }
});

test('reading: the dump started on the panel fills the pages', async () => {
  for (const d of Object.values(defs)) {
    const { unit, g, api, sent } = bench(d), solo = of(d, 'solo'); await assert.rejects(solo.slots.fetch(api('solo'), 0, 1), /start the dump/); assert.deepEqual(await solo.fetch(api('solo')), unit.sounds.solo[0]); assert.deepEqual(await solo.slots.fetch(api('solo'), 0, 2), unit.sounds.solo[2]);
    await assert.rejects(solo.slots.fetch(api('solo'), 1, 0), /preset/); assert.deepEqual(await of(d, 'panel').fetch(api('panel')), unit.panel); assert.deepEqual(await of(d, 'sequencer').fetch(api('sequencer')), unit.sequencer); assert.equal(sent.length, 0);
    if (of(d, 'rhythm')) { assert.deepEqual(await of(d, 'rhythm').fetch(api('rhythm')), unit.rhythms[0]); assert.deepEqual(await of(d, 'memories').fetch(api('memories')), unit.memories); }
    const other = bench(d); d.status(other.g); for (const m of F.soundMessages(d._test.md, 'poly', 1, unit.sounds.poly[1])) other.g.transport.emit('sysex', Uint8Array.from(m)); other.g.transport.emit('sysex', Uint8Array.from(F.dumpEnd(d._test.md)));
    await new Promise((r) => setTimeout(r, 80)); assert.deepEqual(await of(d, 'poly').slots.fetch(other.api('poly'), 0, 1), unit.sounds.poly[1]); d.status(null);
  }
});

test('Send, Live and Store write a place and select it on the channel of the part', async () => {
  const { unit, g, api, send, sent } = bench(), solo = of(def, 'solo'), d = F.initSound(); writeParam(d, by(solo, 'attackSource'), 12); send(solo.sendAll.build(d, g.ctx)); assert.equal(unit.sounds.solo[31][0], 12); assert.deepEqual(sent.at(-1), [0xc3, 31]);
  send(solo.slots.store(0, 4, g.ctx, d)); assert.equal(unit.sounds.solo[4][0], 12); assert.equal(unit.sounds.solo[4][31], 4); assert.match(solo.slots.storeQuestion(0, 4), /User 5.*MIDI data page/); assert.deepEqual(solo.sendParam(null, 0, d, g.ctx), []);
  const [live] = solo.actions; assert.equal(await live.run(api('solo')), true); assert.equal(solo.badge(g).text, 'Live'); d[0] = 3; send(solo.sendParam(null, 0, d, g.ctx)); assert.equal(unit.sounds.solo[31][0], 3); assert.equal(await live.run(api('solo')), false); assert.equal(solo.badge(g), null);
  const panel = of(def, 'panel'), p = F.initPanel(F.MODELS.ax7); writeParam(p, by(panel, 'midiSoloChannel'), 9); send(panel.sendAll.build(p, g.ctx)); assert.deepEqual(unit.panel.with(0x30, 0), p.with(0x30, 0)); assert.equal(unit.panel[0x30] & 31, 2); // the block shows Poly, whose channel stays
  assert.deepEqual([solo.slots.recall(0, 3, g.ctx), solo.slots.recall(1, 3, g.ctx)], [[0xc9, 3], [0xc9, 35]]);
  const rhythm = of(def, 'rhythm'), r = F.initRhythm(); writeParam(r, by(rhythm, 'd1.Note1'), 36); send(rhythm.sendAll.build(r, g.ctx)); assert.deepEqual(unit.rhythms[11], r); assert.deepEqual(sent.at(-1), [0xce, 31]); assert.deepEqual([rhythm.slots.recall(0, 0, g.ctx), rhythm.slots.recall(1, 0, g.ctx)], [[0xce, 20], [0xce, 0]]);
});

test('a store over a place that was not read asks, and a store given up leaves no trace', async () => {
  const { api, asked, answer, g } = bench(), solo = of(def, 'solo'), msgs = () => solo.slots.store(0, 4, g.ctx, F.initSound()); assert.equal(await def.beforeWrite(api('solo'), msgs()), true); assert.equal(asked.length, 1); await solo.fetch(api('solo')); const was = await solo.slots.fetch(api('solo'), 0, 4);
  assert.equal(await def.beforeWrite(api('solo'), msgs()), true); assert.equal(asked.length, 1);
  const b = bench(), other = () => solo.slots.store(0, 5, b.g.ctx, F.initSound()); b.answer(false); assert.equal(await def.beforeWrite(b.api('solo'), other()), false); await assert.rejects(solo.slots.fetch(b.api('solo'), 0, 5), /start the dump/); assert.equal(was.length, 32); answer(true);
});

test('the settings: channels stay different, buttons never go out', () => {
  const md = F.MODELS.ax7, panel = of(def, 'panel'), d = F.initPanel(md), ch = () => upTo(5).map((i) => F.channelOf(d, i)); assert.deepEqual(ch(), [3, 0, 4, 2, 14]); writeParam(d, by(panel, 'midiSoloChannel'), 0); assert.deepEqual(ch(), [0, 3, 4, 2, 14]);
  let seed = 7; const dice = () => (seed = nextSeed(seed)) >> 12 & 255;
  for (const _ of upTo(50)) { const c = F.legalPanel(Uint8Array.from({ length: 64 }, dice)); assert.deepEqual(F.legalPanel(c), c); assert.equal(c[0x2d] & 1, 0); assert.equal(c[0x2f] & 7, 0); const l = upTo(5).map((i) => F.channelOf(c, i)); assert.equal(new Set(l).size, 5); assert.ok(l.every((x) => x < 15)); }
  for (const legal of [F.legalSound, F.legalMemories, F.legalRhythm]) { const c = legal(Uint8Array.from({ length: 544 }, dice)); assert.deepEqual(legal(c), c); }
  const s = F.legalSound(new Uint8Array(32).fill(255)); assert.deepEqual([s[0], s[2], s[9], s[30]], [16, 9, 19, 4]);
});

test('sends of files: whole parts of this model only', () => {
  const { unit, g } = bench(), dump = unit.dump(), out = def.tidySend(dump, g.ctx); assert.equal(out.length, dump.length - 2); assert.match(def.sendQuestion(out), /32 Solo sounds, 32 Poly sounds, 8 Bass sounds, 12 rhythms.*sequencer/);
  assert.deepEqual(def.tidySend([...F.rhythmMessages(F.MODELS.ax7, 0, F.initRhythm()).slice(1), [0xb0, 7, 1]], g.ctx), [[0xb0, 7, 1]]); assert.deepEqual(def.tidySend(defs.ax5.simulate().dump(), g.ctx), []);
  const seq = Uint8Array.from(unit.sequencer); seq[30] ^= 1; assert.deepEqual(def.tidySend(F.sequencerMessages(F.MODELS.ax7, seq), g.ctx), []); assert.equal(F.isSequencer(F.MODELS.ax5, unit.sequencer), false);
});

test('the rhythm grid: a rest is empty, a new note sounds', () => {
  const o = of(def, 'rhythm'), d = o.init(), note = by(o, 'c1.Note5'), level = by(o, 'c1.Level5'); assert.equal(level.dynamic(d).hidden, true); writeParam(d, note, 64); assert.deepEqual([d[0x104], d[0x124]], [0xc0, 0x28]); assert.equal(level.dynamic(d).hidden, false); writeParam(d, note, 0); assert.deepEqual([d[0x104], d[0x124]], [0, 0]);
  assert.equal(o.params.filter((p) => /Note/.test(p.key)).length, 256);
});

test('Head Library: whole at home and between the models, the bodies and envelopes elsewhere', () => {
  for (const g of ['solo', 'poly', 'bass']) for (const d of def.simulate().sounds[g].slice(0, 6)) {
    const o = of(def, g), c = o.toCommon(d), back = of(defs.ax3, g).fromCommon(c).data; assert.deepEqual(back, F.legalSound(d.with(31, 0))); const { extra: _x, ...plain } = c, r = o.fromCommon(plain);
    for (const k of ['attackSource', 'lowSource', 'octave', 'lowAttack', 'lowSustain', 'level', ...(readParam(d, by(o, 'highLevel')) ? ['highSource', 'interval'] : [])]) assert.equal(readParam(r.data, by(o, k)), readParam(d, by(o, k)), `${g} ${k}`);
  }
  const r = of(def, 'poly').fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'saw', coarse: 0 }, { wave: 'square', coarse: 7 }], filter: { type: 'lpf' }, pitch: { lfo1: 0.5 }, lfo: [{ wave: 'sine', rate: 0.5 }] });
  assert.equal(readParam(r.data, by(of(def, 'poly'), 'interval')), 5); assert.equal(r.data[17], 1); assert.ok(r.report.dropped.includes('the filter') && r.report.approximated.length >= 2);
});

test('the settings that a send leaves out: what the unit does now goes out as 0, an odd tempo and wrong variations never', () => {
  const md = F.MODELS.ax7, d = F.initPanel(md).fill(0xff, 0x0a, 0x14), c = F.legalPanel(d); assert.deepEqual([...c.slice(0x0a, 0x0d), ...c.slice(0x0e, 0x10), ...c.slice(0x11, 0x14)], [3, 0, 0x26, 2, 0, 0, 0, 0x46]); const p = of(def, 'panel'), z = F.initPanel(md);
  assert.deepEqual(['split', 'chordMode', 'chordMemory', 'rhythmVariation', 'synchroStart', 'accompOnly', 'tempo'].map((k) => readParam(z, by(p, k))), [2, 0, 0, 0x80, 0, 0, 0x46]); assert.equal(by(p, 'tempo').options.find(([v]) => v === 0x46)[1], '96.0'); assert.ok(by(p, 'tempo').options.every(([v]) => !(v & 1) && v <= 250));
  const m = of(def, 'memories'), q = m.init(); assert.deepEqual(['split', 'chordMode', 'rhythmVariation'].map((k) => readParam(q, by(m, `m3${k}`))), [2, 0, 0x20]);
});

test('the tracks: read, written, edited; what is no track is refused', () => {
  const size = 4344, raw = (b) => Uint8Array.from({ length: size }, (_, i) => b[i] ?? 1), unit = raw([1, 1, 1, 1, 0, 0xff, 3, 0, 0x49, 0, 0xff, 0x96, 8, 3, 0xbc, 0xe4, 0x35, 0x3c, 0x6c, 0x81, 0x32, 0xff, 0x1b, 0x2e, 0xc3, 0xff, 0x54, 0x43, 0]); // recorded by the program, a longer rest added
  const items = S.readItems(unit), ev = S.toEvents(items); assert.deepEqual(S.writeItems(items, size), unit); assert.deepEqual(S.toItems(ev, ev), items); assert.equal(ev.filter((e) => e.note).map((e) => [e.tick, e.note, e.vel, e.gate].join()).join(' '), `3,60,100,42 ${66 * 192 + 38},67,127,30`);
  const moved = ev.map((e) => (e.note === 60 ? { ...e, tick: 200, gate: 500 } : e)), again = S.toEvents(S.toItems(moved, ev)); assert.deepEqual(again.filter((e) => e.note).map((e) => [e.tick, e.note, e.gate]), [[200, 60, 500], [66 * 192 + 38, 67, 30]]);
  const two = S.toItems([{ tick: 0, note: 60, vel: 90, gate: 300 }, { tick: 96, note: 60, vel: 80, gate: 10 }]); assert.deepEqual(two.map((x) => [x.tick, x.bytes[0]]), [[0, 188], [96, 60], [96, 188], [106, 60]]);
  // a note of velocity 0 stays as it is when another event is edited
  const quiet = S.toEvents([{ tick: 0, bytes: [0xbc, 0x80] }, { tick: 10, bytes: [60] }]); assert.deepEqual(S.toItems([...quiet, { tick: 20, note: 62, vel: 0, gate: 5 }], quiet).map((x) => x.bytes), [[0xbc, 0x80], [60], [0xbe, 0x81], [62]]);
  let seed = 3; const dice = (n) => ((seed = nextSeed(seed)) >> 12) % n;
  for (let k = 0; k < 40; k++) { let tick = 0; const list = upTo(60).map(() => { tick += dice(4) ? dice(90) : dice(20000); return { tick, bytes: [[0x80 | (2 + dice(120)), 1 + dice(255)], [2 + dice(120)], [0x80, dice(128)], [0x81, dice(128)], [0xff, dice(64), dice(256), dice(256)], [0xff, 0x92, dice(256)], [0xff, 0x94, 1, 2], [0]][dice(8)] }; }), b = S.writeItems(list, size); assert.deepEqual(S.readItems(b), list); assert.equal(S.usedBy(list), b.findLastIndex((x) => x !== 1) + 2); const e = S.toEvents(list); assert.deepEqual(S.toItems(e, e), list); }
  for (const bad of [[0, 1, 1, 1], [1, 1, 1, 1, 0, 0xff, 0x55, 1, 1]]) assert.equal(S.readItems(raw(bad)), null); assert.equal(S.readItems(new Uint8Array(size).fill(0x99)), null); assert.deepEqual(S.readItems(raw([])), []); assert.equal(S.writeItems(upTo(2000).map((tick) => ({ tick, bytes: [0x80, 1] })), size), null);
  for (const d of Object.values(defs)) { const { md } = d._test, seq = d.simulate().sequencer, list = S.trackSettings(md); assert.deepEqual(S.tracksOf(md).map((t) => t.label), md.key === 'ax3' ? ['Accomp', 'Drums'] : F.PARTS); for (const t of S.tracksOf(md)) { assert.equal(S.toEvents(S.trackOf(md, seq, t.key)).filter((e) => e.note).length, 16); assert.deepEqual(S.withTrack(md, seq, t.key, S.trackOf(md, seq, t.key)), seq); }
    for (const s of list) for (const [v] of s.options) { const b = S.settingBytes(s, v); assert.ok(b[2] > 0 && b[2] < 256); assert.equal(S.settingsIn(list, b).find((x) => x.s === s).value, v, s.key); assert.equal(S.settingsIn(list, S.withSetting([0xff, s.offset, 0xff, 0x55], s, v)).find((x) => x.s === s).value, v, s.key); }
    assert.ok(S.toSmf(md, seq, [3, 0, 4, 2, 14]).length > 200); }
  const list = S.trackSettings(F.MODELS.ax7); assert.deepEqual([[0xff, 2, 63, 5], [0xff, 0x0d, 0xbf, 0x22], [0xff, 0x15, 0x33, 0x12], [0xff, 0x97, 0x81], [0x80, 74], [0xff, 0x92, 0], [0]].map((b) => S.wordsFor(list, b)), ['Poly sound: User 6', 'Rhythm: Preset 13', 'Reverb: Hall 1, Reverb depth: 1', 'Chord mode: One finger', 'Pitch bend 10', 'Rhythm starts (0)', 'All notes off']);
});

test('the page Tracks shows the events, and an edit is a step of the Sequencer page', async () => {
  const { tracksView, toList, fromList } = await import('../js/devices/defs/technics-ax7-tracks-view.js'), { noteLoad } = await import('../js/devices/generic/edits.js');
  for (const d of Object.values(defs)) {
    const { unit, g } = bench(d), obj = of(d, 'sequencer'), md = d._test.md, first = S.tracksOf(md)[0].key; Object.assign(g, { objectData: { sequencer: unit.sequencer }, loadedKeys: new Set(['sequencer']), on: () => () => {}, setObjectData(k, x, how) { noteLoad(this, k, x, how); this.objectData[k] = Uint8Array.from(x); } });
    const root = document.createElement('div'), view = tracksView(root, g, { md, obj, channels: () => [3, 0, 4, 2, 14] }), text = () => root.textContent, buttons = () => { const out = [], walk = (n) => { if (n.tagName === 'BUTTON') out.push(n); for (const c of n.childNodes ?? []) walk(c); }; walk(root); return out; }, press = (t) => { const b = buttons().find((x) => x.textContent.includes(t)); assert.ok(b, t); return b.onclick ? b.onclick() : b.click(); };
    assert.match(text(), /Notes and wheels/); press('Add note'); const notes = () => S.toEvents(S.trackOf(md, g.objectData.sequencer, first)).filter((e) => e.note); assert.equal(notes().length, 17); const rows = () => buttons().filter((x) => (x.getAttribute?.('title') ?? x.title) === 'Remove this event').length; assert.equal(rows(), 19); press('Undo'); assert.equal(notes().length, 16); assert.equal(rows(), 18); press('Add setting'); assert.equal(S.trackOf(md, g.objectData.sequencer, first).length, 35); assert.match(text(), /Settings in the track/); view.destroy();
  }
  const ev = S.toEvents(S.trackOf(F.MODELS.ax7, def.simulate().sequencer, 0)); assert.deepEqual(fromList(toList(ev, 0)), ev.filter((e) => e.note));
});

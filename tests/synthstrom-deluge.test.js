// The Deluge editor's files, controls, clips, card and translators. The unit's own program is run in synthstrom-deluge-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate, dxVoices, _test as T } from '../js/devices/defs/synthstrom-deluge.js';
import * as D from '../js/devices/defs/synthstrom-deluge-data.js';
import * as F from '../js/devices/defs/synthstrom-deluge-files.js';
import * as C from '../js/devices/defs/synthstrom-deluge-card.js';
import * as P from '../js/devices/defs/synthstrom-deluge-params.js';
import * as Q from '../js/devices/defs/synthstrom-deluge-seq.js';
import * as S from '../js/devices/defs/synthstrom-deluge-song.js';
import { lineOf, posText, parsePos } from '../js/devices/defs/synthstrom-deluge-lanes.js';
import * as X from '../js/devices/defs/synthstrom-deluge-xml.js';
import { bulk } from '../js/devices/defs/yamaha-dx-sysex.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [synth, kit, song, live] = def.objects, text = new TextDecoder(), enc = new TextEncoder();
/** A stand-in for the app: pages' data, dialogs answered by `form`, the unit by the simulator. */
function host(form = {}) {
  const unit = simulate(), g = { objectData: {}, channel: 0, connected: true, told: [], on() {}, emit() {}, setObjectData(k, d) { g.objectData[k] = d; }, client: { request: async (b, { match }) => { for (const r of unit.handle(b)) if (match(null, r)) return { raw: r }; throw new Error('No answer'); } } };
  const api = (key) => ({ g, get data() { return g.objectData[key] ?? def.objects.find((o) => o.key === key).init(); }, setData: (d) => g.setObjectData(key, d), toast: (t) => g.told.push(t), form: async () => form, confirm: async () => true, pickFiles: async () => [], download() {} });
  return { g, api, unit };
}

test('a file prints as it was read, with elements the editor does not know, and only edits change it', () => {
  const file = '<?xml version="1.0" encoding="UTF-8"?>\n<sound\n\tfirmwareVersion="c1.3.0"\n\tpolyphonic="poly"\n\tmode="subtractive"\n\tsomethingNew="7">\n\t<osc1\n\t\ttype="saw" />\n\t<defaultParams\n\t\tlpfFrequency="0x7FFFFFFF00112233445566778899AABB">\n\t\t<unknown>x</unknown>\n\t</defaultParams>\n</sound>\n';
  const d = F.read(enc.encode(file), 'A'); assert.equal(F.text(d), file);
  F.put(d, 0, 'lpffreq', D.VIEW.u.to(10));
  assert.equal(F.text(d), file.replace('0x7FFFFFFF0011', '0xB333332A0011'), 'the automation after the first value stays');
  assert.throws(() => F.read(enc.encode('<?xml version="1.0"?>\n<sound a="1"><osc1>'), 'A'), /damaged/); assert.throws(() => F.read(enc.encode('<html></html>'), 'A'), /not a synth/);
});

test('every control writes and reads its values, on a synth, each kind of kit row, a kit and a song', () => {
  const check = (obj, d) => {
    for (const p of obj.params) {
      const dyn = p.dynamic?.(d) ?? {}; if (dyn.hidden) continue; const opts = dyn.options ?? p.options, before = readParam(d, p);
      const values = opts ? [opts[0][0], opts.at(-1)[0]] : [p.min, p.max, Math.round((p.min + p.max) / 2)];
      for (const v of values) { const e = Uint8Array.from(d); writeParam(e, p, v); if (!dyn.relayout && !p.relayout) assert.equal(readParam(e, p), v, `${obj.key} ${p.key} ${v}`); }
      if (opts) assert.ok(opts.some(([v]) => v === before), `${obj.key} ${p.key}: ${before} is in its list`); else assert.ok(before >= p.min && before <= p.max, `${obj.key} ${p.key}: ${before}`);
    }
  };
  P.setWaves([{ path: 'SAMPLES/A.WAV', frames: 1000 }]);
  check(synth, F.newSynth()); const fm = F.newSynth(); F.put(fm, 0, 'mode', P.FM); check(synth, fm); const dx = F.newSynth(); F.put(dx, 0, 'osc1type', P.DX); check(synth, dx); const smp = F.newSynth(); F.put(smp, 0, 'osc1type', P.SAMPLE); F.put(smp, 0, 'osc2type', P.WAVE); check(synth, smp);
  let k = F.editRows(F.newKit(), (l) => { l.push(F.newRow('midi', 'M'), F.newRow('gate', 'G')); }); for (const b of [1, 5, 6]) { F.showRow(k, b); check(kit, k); } check(song, T.newSong());
  for (const o of def.objects) { assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); for (const p of o.params) assert.ok(o.sections.some((s) => s.key === p.section), p.key); }
});

test('rows of a kit: added, copied, moved and removed; the table reaches them', async () => {
  const { g, api } = host({ kind: 'midi', name: 'EXT' }), act = (label) => T.kitActions.find((a) => a.label === label).run(api('kit')), names = () => Array.from({ length: F.rows(g.objectData.kit) }, (_, i) => F.rowName(g.objectData.kit, i + 1));
  g.objectData.kit = F.newKit('K', ['A', 'B']); await act('Add row'); assert.deepEqual(names(), ['A', 'B', 'EXT']); assert.equal(F.rowShown(g.objectData.kit), 3); assert.equal(F.blockKind(g.objectData.kit, 3), 1);
  await act('Row down'); assert.deepEqual(names(), ['A', 'EXT', 'B']); F.showRow(g.objectData.kit, 1); await act('Duplicate row'); assert.deepEqual(names(), ['A', 'A 2', 'EXT', 'B']); await act('Remove row'); assert.deepEqual(names(), ['A', 'EXT', 'B']);
  const d = g.objectData.kit; writeParam(d, kit.kit.param('rows', 'volume', 38), 33); assert.equal(D.VIEW.u.from(F.get(d, 3, 'volume')), 33); assert.deepEqual(kit.params.find((p) => p.key === 'r2.volume').dynamic(d), { hidden: true });
  kit.nameField[1].set(d, 'BASS'); assert.equal(F.kindOf(F.read(F.bytes(d), 'K')), 'kit'); assert.match(F.text(d), /name="BASS"/);
});

test('files of an oscillator by note, and DX7 voices from a .syx file', async () => {
  const { g, api } = host(); const d = F.newSynth(); F.put(d, 0, 'osc1type', P.SAMPLE); F.setFile(d, 0, 1, 0, 'SAMPLES/A.WAV'); g.objectData.synth = d;
  await T.rangeAction(api('synth'), 'synth', true); let n = g.objectData.synth; assert.equal(F.ranges(n, 0, 1), 2); assert.equal(F.rangeGet(n, 0, 1, 0, 'top'), 59); F.setFile(n, 0, 1, 1, 'SAMPLES/B.WAV'); assert.match(F.text(n), /<sampleRanges>[\s\S]*rangeTopNote="59"[\s\S]*SAMPLES\/B.WAV/);
  assert.deepEqual(F.files(n), ['SAMPLES/A.WAV', 'SAMPLES/B.WAV']); await T.rangeAction(api('synth'), 'synth', false); n = g.objectData.synth; assert.equal(F.ranges(n, 0, 1), 1); assert.doesNotMatch(F.text(n), /sampleRanges/);
  const v = F.dx(F.newSynth(), 0).slice(0, 155); v[0] = 42; const got = dxVoices(Uint8Array.from(bulk(0, 0, v))); assert.equal(got.length, 1); assert.equal(got[0][0], 42);
});

test('clips: notes with all their settings, lengths, a copy and the sound with the settings of its clip', () => {
  let d = F.read(T.demoFiles()['SONGS/Demo Song.XML'], 'S'); assert.deepEqual(Q.clips(d).map((c) => [c.kind, c.name, c.sound, c.notes]), [['kit', 'Beat', 'Demo Kit', 13], ['synth', 'Line', 'Demo Lead', 8], ['audio', 'Texture', 'AUDIO1', 0]]);
  const n = { part: 'x', tick: 50, note: 61, vel: 5, gate: 7, lift: 3, prob: 130, iter: 0x0305, fill: 2 }; const p = Q.toPattern(d, 1); p.events = [n, { ...n, tick: 0, note: 2, gate: 9999 }, { ...n, tick: 54 }]; p.length = 96; d = Q.fromPattern(d, 1, p);
  assert.deepEqual(Q.toPattern(d, 1).events, [{ ...n, tick: 0, note: 2, gate: 96 }, { ...n, gate: 4 }, { ...n, tick: 54 }], 'notes of a row do not overlap');
  assert.throws(() => Q.fromPattern(d, 0, { ...Q.toPattern(d, 0), events: [{ ...n, note: 90 }] }), /no row for note 90/);
  const two = Q.doubleClip(d, 1); assert.deepEqual(Q.clips(two).map((c) => [c.name, c.on]), [['Beat', true], ['Line', true], ['Line 2', false], ['Texture', false]]);
  const s = Q.soundOf(d, 1); assert.equal(s.kind, 'synth'); assert.equal(D.VIEW.u.from(F.get(s.data, 0, 'lpffreq')), 28); assert.equal(Q.soundOf(d, 0).data[4], 1);
  const row = (name, hex) => Q.notesOf(X.node('noteRow', { y: '1', [name]: `0x${hex}` }))[0];
  assert.deepEqual(row('noteData', '0000000A0000000C4000'), { at: 10, len: 12, vel: 64, lift: 64, prob: 20, iter: 0, fill: 2 }); assert.equal(row('noteDataWithLift', '0000000A0000000C404015').iter, 0x0201); assert.equal(row('noteDataWithIteranceAndFill', '0000000A0000000C404014' + '0201').iter, 0x0202);
  const t = T.newSong(); for (const v of [401, 973, 1200, 2999]) { const q = song.params[0]; q.set(t, v); assert.equal(q.get(t), v); }
  const scale = song.params.find((x) => x.key === 'scale'); scale.set(t, 0x5ad); assert.match(F.text(t), /<modeNote>0<\/modeNote>\s*<modeNote>2<\/modeNote>\s*<modeNote>3</); assert.equal(scale.get(F.read(F.bytes(t), 'x')), 0x5ad);
});

test('automation: lanes of a clip, a kit row and the song, exact, cleared, copied with the clip and cut with it', () => {
  let d = F.read(T.demoFiles()['SONGS/Demo Song.XML'], 'S'); const pts = [{ at: 10, value: -5, ramp: false }, { at: 90, value: 7, ramp: true }, { at: 191, value: 3, ramp: false }];
  for (const [clip, host] of [[0, ''], [0, 'd1'], [1, ''], [1, 'y60'], [2, ''], ['song', '']]) {
    assert.ok(S.hosts(d, clip).some((h) => h.key === host)); const { id } = S.lanes(d, clip, host).at(-1); d = S.setLane(d, clip, host, id, { now: 9, points: pts }); assert.deepEqual(S.lane(d, clip, host, id), { now: 9, points: pts }, `${clip} ${host} ${id}`); assert.equal(S.lanes(d, clip, host).find((l) => l.id === id).points, 3);
  }
  assert.equal(S.lane(S.setLane(d, 2, '', 'stutterRate', { now: 5, points: [] }), 2, '', 'stutterRate').now, 5); assert.throws(() => S.setLane(d, 0, '', 'stutterRate', { now: 0, points: pts }), /cannot have/); assert.throws(() => S.setLane(d, 0, '', 'nothing', { now: 0, points: [] }), /cannot have automation/);
  const id = S.lanes(d, 0, 'd1').at(-1).id, two = S.doubleClip(d, 0); assert.deepEqual(S.lane(two, 1, 'd1', id), S.lane(d, 0, 'd1', id));
  const p = Q.toPattern(d, 0); p.length = 96; p.events = p.events.filter((e) => e.tick < 96); const cut = Q.fromPattern(d, 0, p); assert.deepEqual(S.lane(cut, 0, 'd1', id).points, pts.slice(0, 2));
  const off = S.setLane(d, 0, 'd1', id, { now: 9, points: [] }); assert.deepEqual(S.lane(off, 0, 'd1', id), { now: 9, points: [] });
  const t = S.setLane(d, 'song', '', 'tempo', { now: 9750, points: [{ at: 0, value: 9750, ramp: false }] }); assert.ok(Math.abs(Q.tempoOf(t) - 97.5) < 0.001);
  assert.equal(S.valueAt({ now: 0, points: [{ at: 0, value: 0, ramp: true }, { at: 50, value: 100, ramp: true }] }, 75, 100), 50); assert.deepEqual(lineOf({ now: 1, points: [{ at: 4, value: 8, ramp: false }] }, 10), [[0, 8], [4, 8], [4, 8], [10, 8]]);
  for (const x of [0, 47, 48, 195, 1000]) assert.equal(parsePos(posText(x, 48), 48), x); assert.equal(parsePos('0.1', 48), null); assert.equal(S.typed('p', '-3,5'), S.SCALE.p.to(-3.5));
});

test('the arranger: places, clips of its own, and numbers that follow when a clip is copied', () => {
  let d = F.read(T.demoFiles()['SONGS/Demo Song.XML'], 'S'); const kit = S.tracks(d).findIndex((t) => t.kind === 'kit'), lead = S.tracks(d).findIndex((t) => t.kind === 'synth'), at = (x, t) => S.tracks(x)[t].places.map((p) => [p.at, p.len, p.clip]);
  assert.deepEqual(at(d, kit), [[0, 1536, 0]]); assert.throws(() => S.addPlace(d, kit, 0, 100), /same time/); assert.throws(() => S.addPlace(d, kit, 1, 5000), /another track/); assert.throws(() => S.repeatPlace(S.addPlace(d, kit, 0, 1600), kit, 0), /No room/);
  const two = S.doubleClip(d, 0); assert.deepEqual(at(two, lead), [[384, 1152, 2]], 'the clip behind has a new number, its place follows');
  d = S.addPlace(d, kit, null, 1536, 48); d = S.repeatPlace(d, kit, 1); d = S.setPlace(d, kit, 2, { at: 2000, len: 5 }); d = S.uniquePlace(d, kit, 0); assert.deepEqual(at(d, kit), [[0, 1536, 3], [1536, 48, null], [2000, 5, null]]); assert.ok(S.clipIsOwn(d, 3));
  assert.throws(() => S.addPlace(d, kit, 3, 9000), /one place/); d = S.swapPlace(d, kit, 2, 0); d = S.removePlace(d, kit, 0); assert.equal(Q.clips(d).length, 3, 'a clip of the arranger goes with its place');
  d = S.setTrack(d, kit, 'isMutedInArrangement', true); assert.ok(S.tracks(d)[kit].muted); d = S.setRepeats(d, 0, 4); assert.deepEqual(S.sections(d), [{ id: 0, repeats: 4 }]);
});

test('audio clips: a new one on a track of its own or one that is there, its part and effects', () => {
  let d = S.newAudio(T.newSong(), { file: 'SAMPLES/A.WAV', length: 192, frames: 500 }); d = S.newAudio(d, { file: 'SAMPLES/B.WAV', length: 96, track: 'AUDIO1' }); d = S.newAudio(d, { file: 'SAMPLES/B.WAV', length: 96 });
  assert.deepEqual(Q.clips(d).map((c) => [c.kind, c.name, c.sound, c.length]), [['audio', 'A', 'AUDIO1', 192], ['audio', 'B', 'AUDIO1', 96], ['audio', 'B', 'AUDIO2', 96]]); assert.equal(S.audioValue(d, 0, 'endSamplePos', 1), 500);
  d = S.setAudio(d, 0, { startSamplePos: 9, reversed: 1, transpose: -3 }); assert.deepEqual(['startSamplePos', 'reversed', 'transpose'].map((k) => S.audioValue(d, 0, k, 0)), [9, 1, -3]); assert.throws(() => S.setAudio(d, 0, { endSamplePos: 9 }), /after the start/);
  const fx = S.EFFECTS.find((s) => s.key === 'modfx'); d = S.setEffect(d, 1, fx, 3); assert.equal(S.effect(d, 0, fx), 3, 'clips of a track share its effects'); assert.equal(S.effect(d, 2, fx), 0); assert.ok(F.files(d).includes('SAMPLES/A.WAV'));
});

test('the card in the unit: listed, read, written, read back and put back over SysEx', async () => {
  const { g, api, unit } = host({ name: 'New: Lead', folder: 'SYNTHS/BELLS' }); const card = await T.openUnit(g); assert.deepEqual(card.list, { synth: ['SYNTHS/Demo Lead.XML', 'SYNTHS/BELLS/Demo FM Bell.XML'], kit: ['KITS/Demo Kit.XML'], song: ['SONGS/Demo Song.XML'] });
  const d = await T.openPath(g, 'synth', 'SYNTHS/BELLS/Demo FM Bell.XML'); F.put(d, 0, 'osc1level', 0); await T.saveCard(api('synth'), 'synth'); assert.match(g.told.at(-1), /SYNTHS\/BELLS\/New Lead.XML is written and read back/); assert.deepEqual(unit.state.card.files['SYNTHS/BELLS/New Lead.XML'], F.bytes(d));
  const was = Uint8Array.from(unit.state.card.files['SYNTHS/Demo Lead.XML']); await C.save(card, 'synth', 'SYNTHS', 'demo lead', Uint8Array.of(1, 2, 3)); assert.equal(unit.state.card.files['SYNTHS/Demo Lead.XML'].length, 3); assert.equal(await C.putBack(card), 'SYNTHS/Demo Lead.XML'); assert.deepEqual(unit.state.card.files['SYNTHS/Demo Lead.XML'], was);
  const all = Uint8Array.from({ length: 256 }, (_, i) => i); assert.deepEqual(C.unpack(C.pack(all)), all); assert.ok(C.pack(all).every((x) => x < 128)); assert.ok(C.message(4, 1, { write: { fid: 99, addr: 1e7, size: 512 } }, new Uint8Array(512)).length < 1024);
  await assert.rejects(card.read('SYNTHS/\u00c4.XML'), /no names with these letters/); await assert.rejects(card.read('SYNTHS/No.XML'), /no such file/);
});

test('the shared model: exact for this unit, near for others, drums by name', () => {
  const files = T.demoFiles(); P.setWaves(['Kick 1', 'Snare 1', 'Closed Hat', 'Open Hat'].map((n) => ({ path: `SAMPLES/DRUMS/${n}.WAV`, frames: 5 })));
  for (const [o, f] of [[synth, 'SYNTHS/BELLS/Demo FM Bell.XML'], [kit, 'KITS/Demo Kit.XML']]) { const c = o.toCommon(F.read(files[f], 'N')); assert.deepEqual(F.bytes(o.fromCommon(c).data), files[f]); }
  const c = synth.toCommon(F.read(files['SYNTHS/Demo Lead.XML'], 'N')); delete c.extra; const { data } = synth.fromCommon(c), again = synth.toCommon(data); delete again.extra; assert.deepEqual(again, c);
  const { data: k, report } = kit.fromCommon({ kind: 'rhythm', name: 'R', notes: [{ note: 36, name: 'Bass Drum', level: 0.8, pan: -1 }, { note: 46, name: 'Open Hat', muteGroup: 1 }, { note: 60, name: 'Cowbell' }] });
  assert.deepEqual([1, 2, 3].map((b) => F.fileOf(k, b, 1, 0)), ['SAMPLES/DRUMS/Kick 1.WAV', 'SAMPLES/DRUMS/Open Hat.WAV', '']); assert.equal(D.LISTS.poly[F.get(k, 2, 'poly')][0], 'choke'); assert.equal(report.dropped.length, 1);
});

test('live controllers: one message each, and they follow the unit', () => {
  assert.equal(new Set(D.FOLLOW.map(([, cc]) => cc)).size, D.FOLLOW.length); for (const p of live.params) assert.ok(p.label, p.key);
  const cut = live.params.find((p) => p.key === 'lpfFrequency'); assert.deepEqual(cut.send(9, { channel: 3 }), [0xb3, 74, 9]);
  const d = live.receive([0xb3, 74, 100], live.init(), { channel: 3 }); assert.equal(d[cut.offset], 100); assert.equal(live.receive([0xb2, 74, 100], d, { channel: 3 }), null); assert.equal(def.describe([0xb0, 74, 9]), 'Deluge LPF frequency 9');
  assert.match(text.decode(C.message(4, 1, { dir: { path: '/KITS' } }).slice(7, -1)), /"dir"/);
});

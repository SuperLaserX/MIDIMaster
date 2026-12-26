// Yamaha Motif ES: its card files (.W7? and .W8?): songs, patterns, arpeggios, waveforms and sounds, written and read again with our own data;
// and files its operating system 1.08 saved in the project's emulator (re/yamaha/motif/saved, skipped without them): the same bytes again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-motif-es.js';
import { card } from '../js/devices/defs/yamaha-motif-es-card.js';

const { F, S, W, A, SMP } = card;
const object = (key) => def.objects.find((o) => o.key === key), named = (key, name) => object(key).setName(object(key).init(), name);
const notes = (n, step = 240) => Array.from({ length: n }, (_, i) => ({ tick: i * step, note: 48 + i, vel: 100, gate: 200 }));
const get = (x, k, i = 0) => S.getField(x.setup, W.fieldsOf(x)[k], i);
/** A WAV file of our own: a sine, 16 bit. */
function wav(frames = 1000, rate = 44100, channels = 1) {
  const b = new Uint8Array(44 + frames * channels * 2), v = new DataView(b.buffer), put = (o, t) => { for (let i = 0; i < 4; i++) b[o + i] = t.charCodeAt(i); };
  put(0, 'RIFF'); v.setUint32(4, b.length - 8, true); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, rate, true); v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, frames * channels * 2, true);
  for (let i = 0; i < frames * channels; i++) v.setInt16(44 + i * 2, Math.round(9000 * Math.sin(i / 9)), true);
  return b;
}
function songs() {
  const s = W.empty('songs', 2), p = W.empty('styles', 5);
  W.setName('songs', s, 'OurSong'); W.setName('styles', p, 'OurPattern');
  s.tracks[0] = F.writeTrack({ events: [...notes(16), { tick: 3840, note: 60, vel: 90, gate: 9000 }], length: 12840 });
  S.setField(s.setup, S.SONG_FIELDS.loop, 0, 1); S.setField(s.setup, S.SONG_FIELDS.port, 4, 2); S.setField(s.setup, S.SONG_FIELDS.switches, 4, 1);
  W.setVoiceOfPart(s, 1, 63, 60, 2); W.setOwnVoice(s, 2, named('voice', 'Own two'));
  W.storeScene(s, 3); W.setSceneEvents(s, [{ tick: 1920, kind: 'scene', value: 3 }]); W.setMeters(s, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x14 }]); W.setTempos(s, 120, [{ tick: 1920, tempo: 99.5 }]);
  W.setPhrase(p, 0, { ...W.newPhrase(p, { name: 'First', measures: 2 }), events: notes(16) }); W.setCell(p, 0, 0, { user: 0 }); S.setField(p.setup, S.STYLE_FIELDS.measures, 0, 1);
  W.setChainMeters(p, [{ measure: 4, meter: 0x14 }]); W.setSections(p, [{ measure: 0, section: 0 }, { measure: 4, section: 2 }]); W.setChainTempos(p, 120, [{ tick: 7680, tempo: 88 }]); W.setChainMutes(p, [{ tick: 1920, kind: 'tracks', value: 5 }]);
  W.setOwnVoice(p, 0, named('voice', 'Pat own'));
  return { s, p };
}
/** Everything a unit's .W7A holds, of our own. */
function full() {
  const ws = { ...W.newWork(), name: 'OURS' }, { s, p } = songs(), rec = (kind, name, no, data) => ({ kind, name, label: Uint8Array.from({ length: 16 }, (_, i) => (i < 10 ? (name.charCodeAt(i) || 0x20) : 0)), no, links: [], data });
  W.put(ws, 'songs', s); W.put(ws, 'styles', p);
  for (let i = 0; i < 2; i++) ws.voices.push(rec('NVC', `Voice ${i}`, 0x80000 + i, named('voice', `Voice ${i}`)));
  const drum = new Uint8Array(object('drum').size + 23 * 50); drum.set(named('drum', 'Kit')); ws.drums.push(rec('DVC', 'Kit', 0, drum));
  ws.performances.push(rec('PFM', 'Perf', 0, named('performance', 'Perf'))); ws.masters.push(rec('MST', 'Mast', 0, named('master', 'Mast')));
  ws.system = rec('SYS', 'System', 0, new Uint8Array(card.unit.system));
  return ws;
}

test('a song: notes, mixing, own voices, scenes, tempo and meters survive a .W7S', () => {
  const { s } = songs(), ws = { ...W.newWork(), songs: [s] }, [[ext, bytes], [ext2, sound]] = W.save('songs', ws), f = W.readFile(bytes), x = f.songs[0];
  assert.deepEqual([ext, ext2, W.kindOf(bytes), W.kindOf(sound), f.songs.length], ['W7S', 'W8S', 'songs', 'sound', 1]);
  assert.deepEqual([x.no, W.nameOf('songs', x), get(x, 'loop'), get(x, 'port', 4), get(x, 'switches', 4)], [2, 'OurSong', 1, 2, 1]);
  assert.deepEqual(x.setup.subarray(0x5e, 0x61e), s.setup.subarray(0x5e, 0x61e));
  assert.deepEqual(W.mixing(x), W.mixing(s)); assert.deepEqual(F.readTrack(x.tracks[0]), F.readTrack(s.tracks[0]));
  assert.deepEqual(W.ownVoices(x)[2].data, W.ownVoices(s)[2].data); assert.equal(W.ownVoices(x).filter(Boolean).length, 1);
  assert.deepEqual(x.scenes.map((c) => !!c), [false, false, false, true, false]); assert.deepEqual(x.scenes[3].mix, s.scenes[3].mix);
  assert.deepEqual([W.sceneEvents(x), W.tempoList(x), W.readMeterTrack(x).items], [W.sceneEvents(s), W.tempoList(s), W.readMeterTrack(s).items]);
});
test('a pattern: phrases, sections and its chain survive a .W7P; its number in the chain follows', () => {
  const { p } = songs(), ws = W.newWork(); W.put(ws, 'styles', p); W.renumber(ws, 'styles', 5, 7);
  const f = W.readFile(W.save('patterns', ws)[0][1]), x = f.styles[0];
  assert.deepEqual([x.no, W.nameOf('styles', x), W.userPhrase(x, 0).name, W.cellAt(x, 0, 0)?.user, W.sectionLength(x, 0)], [7, 'OurPattern', 'First', 0, 2]);
  assert.deepEqual(W.userPhrase(x, 0).events, notes(16));
  assert.deepEqual([W.readSections(x), W.chainMeters(x), W.chainTempos(x), W.chainMutes(x)], [W.readSections(p), W.chainMeters(p), W.chainTempos(p), W.chainMutes(p)]);
  assert.equal(F.readChain(x.chain.tracks[0]).items[0].style.user, 7);
});
test('a new song: each track plays the part of its number; a scene brings its values back', () => {
  const x = W.empty('songs', 0), vol = S.partParam(3, 'Volume').offset, was = W.mixing(x)[vol];
  assert.deepEqual(Array.from({ length: 16 }, (_, t) => W.partOf(x, t)), Array.from({ length: 16 }, (_, t) => t));
  W.storeScene(x, 0); W.mixing(x)[vol] = 5; S.setField(x.setup, S.SONG_FIELDS.tempo, 0, 900); W.useScene(x, 0);
  assert.deepEqual([W.mixing(x)[vol], get(x, 'tempo')], [was, 1200]);
});
test('a .W7A of everything: read and written again it is the same', () => {
  const ws = full();
  ws.arpeggios = [A.newArp(4)]; ws.songChain = [2, 0x7d, 0x7f];
  const one = W.save('all', ws)[0][1], f = W.readFile(one), again = { ...W.newWork(), ...f, name: 'OURS' };
  assert.deepEqual([f.voices.length, f.drums.length, f.performances.length, f.masters.length, f.songs.length, f.styles.length, f.arpeggios.length, f.songChain.join()], [2, 1, 1, 1, 1, 1, 1, '2,125,127']);
  assert.deepEqual(W.save('all', again)[0][1], one);
  assert.throws(() => W.save('all', { ...ws, system: null }), /First open a .W7A/);
});
test('sounds in a file: to the live page and back, templates, system, Head Library', async () => {
  const ws = full(), bank = W.SOUNDS[0], r = ws.voices[0], data = named('voice', 'Changed');
  assert.deepEqual(W.pageData(bank, r), named('voice', 'Voice 0'));
  W.putRecord(ws, 'voices', W.withData(bank, r, data)); assert.deepEqual([ws.voices[0].name, ws.voices[1].name], ['Changed', 'Voice 1']);
  const kit = W.withData(W.SOUNDS.find((b) => b.list === 'drums'), ws.drums[0], named('drum', 'New kit')); assert.deepEqual([kit.name, kit.data.length], ['New kit', ws.drums[0].data.length]);
  const mix = object('mixing').init(); mix[S.partParam(0, 'Volume').offset] = 77; W.setTemplate(ws, 31, mix); assert.deepEqual(W.template(ws, 31), mix);
  const sys = object('system').init(); W.setSystem(ws, sys); assert.deepEqual(W.systemData(ws), sys); assert.deepEqual(W.template(ws, 31), mix);
  const items = W.libraryItems(W.save('voices', ws)[0][1]).filter((i) => i.object);
  assert.deepEqual(items.map((i) => [i.object, i.name, i.label]), [['voice', 'Changed', 'User 1 001'], ['voice', 'Voice 1', 'User 1 002'], ['drum', 'Kit', 'User drums 001']]);
  assert.equal(await def.readFile('X.W7S', W.save('songs', ws)[0][1]), null);
});
test('arpeggios: a track of each type is the same again; more than 16 notes is refused', () => {
  const a = A.change(A.newArp(9), { name: 'Ours', category: 15, measures: 2, meter: 0x14, root: 62 }), events = notes(5);
  a.tracks = [A.takeTrack(events, 0, 2 * F.meterTicks(0x14), 'normal'), A.takeTrack(events, 240, 2 * F.meterTicks(0x14), 'fixed'), null, A.takeTrack(events, 0, 2 * F.meterTicks(0x14), 'chord')];
  assert.equal(A.placesOf(a), 4 + 5 + 5);
  const [b] = A.readArps(A.writeArps([a]));
  assert.deepEqual({ ...b, raw: null }, { ...a, raw: null });
  assert.deepEqual(b.tracks[0].events.map((e) => e.note), [0, 1, 2, 3, 4]);
  assert.throws(() => A.writeArps([A.change(a, { tracks: [{ ...a.tracks[1], events: notes(17, 60) }, null, null, null] })]), /uses 17/);
});
test('waveforms: WAV files both ways, and new numbers when files come together', async () => {
  const ws = full(), song = ws.songs[0], r = await SMP.fromAudio(wav()), st = await SMP.fromAudio(wav(500, 22050, 2), 40);
  assert.deepEqual([r.own, r.sound.length, st.sound.length, SMP.elementInfo(st.sound[0]).rate, SMP.elementInfo(st.sound[0]).low], [false, 1, 2, 22050, 40]);
  W.putSample(ws, W.newSample(0, 'Tone', SMP.elementsOf([r.sound, st.sound]))); W.setSampleAt(song.table, 5, 0);
  const saved = W.save('songs', ws), sounds = SMP.readWaves(saved[1][1]).get(0);
  assert.deepEqual(sounds.map((e) => e.data), ws.samples[0].elements.map((e) => e.data));
  const back = SMP.soundsOf(sounds).map((x) => SMP.fromOwnWav(SMP.toWav(x)));
  assert.deepEqual(SMP.elementsOf(back), sounds);
  const other = { ...W.newWork(), samples: [W.newSample(0, 'Other', r.sound)] }, file = W.readFile(saved[0][1]);
  W.takeFile(other, file, 'X'); assert.deepEqual([other.samples.map((s) => s.name), W.sampleAt(file.songs[0].table, 5)], [['Other', 'Tone'], 1]);
  assert.deepEqual(W.missing(other.samples).length, 1); assert.deepEqual(W.takeWaves(other, saved[1][1], 'x'), { count: 1, known: true }); assert.equal(W.missing(other.samples).length, 0);
  W.removeSample(ws, 0); assert.equal(W.sampleAt(song.table, 5), W.NO_SAMPLE);
});
test('damaged files are refused', () => {
  const b = W.save('all', full())[0][1];
  for (const n of [100, 700, b.length >> 1, b.length - 40]) assert.throws(() => W.readFile(b.slice(0, n)), Error, String(n));
  assert.equal(W.kindOf(new Uint8Array(64)), null);
});

const SAVED = new URL('../re/yamaha/motif/saved/', import.meta.url);
test('files the operating system saved are the same bytes again', { skip: existsSync(SAVED) ? false : 'no saved files here' }, () => {
  let n = 0;
  for (const name of readdirSync(SAVED).filter((f) => /\.W7A$/.test(f))) {
    const bytes = new Uint8Array(readFileSync(new URL(name, SAVED))), stem = name.slice(0, -4), sound = new URL(`${stem}.W8A`, SAVED), ws = { ...W.newWork(), ...W.readFile(bytes) };
    W.adopt(ws, W.readFile(bytes), null, stem);
    if (existsSync(sound)) W.takeWaves(ws, new Uint8Array(readFileSync(sound)), stem);
    const [[, a], [, b]] = W.save('all', ws);
    assert.ok(Buffer.compare(a, bytes) === 0, name);
    if (existsSync(sound)) assert.ok(Buffer.compare(b, readFileSync(sound)) === 0, `${stem}.W8A`);
    n++;
  }
  assert.ok(n > 3);
});

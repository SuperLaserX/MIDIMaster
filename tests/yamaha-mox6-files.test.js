// Yamaha MOX6 / MOX8: their files on a USB device, with our own data written and read again; and files the operating system 1.02 saved in the
// project's emulator (re/yamaha/motif/saved-mox, skipped without them): the same bytes again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import mox from '../js/devices/defs/yamaha-mox6.js';
import { card } from '../js/devices/defs/yamaha-mox6-card.js';
import { card as moCard } from '../js/devices/defs/yamaha-mo6-card.js';

const { F, W, S, A, unit } = card;
const object = (key) => mox.objects.find((o) => o.key === key), named = (key, name) => object(key).setName(object(key).init(), name);
const note = (tick, n, vel = 100, gate = 200) => ({ tick, note: n, vel, gate });
const OWN_MIX = object('mixing').init(); OWN_MIX[object('mixing').params.find((p) => p.section === 'part9' && p.label === 'Volume').offset] = 77;
const PART = ['Volume', 'Pan', 'Reverb send', 'Chorus send', 'Cutoff', 'Resonance', 'Attack', 'Release'];
/** Everything a file of everything holds, of our own. */
function full() {
  const ws = { ...W.newWork(), name: 'OURS' }, rec = (kind, name, no, data, size = 20) => ({ kind, name, label: F.zeros(name.padEnd(size), 32), no, links: [], data });
  const put = (list, kind, key, no, name) => ws[list].push(rec(kind, name, no, S.FORM.toFile(key, named(key, name), new Uint8Array(object(key).size))));
  put('voices', 'NVC', 'voice', 0x80000, 'A Voice With A Name'); put('voices', 'NVC', 'voice', 0xa0005, 'Third Bank'); put('drums', 'DVC', 'drum', 3, 'Kit'); put('performances', 'PFM', 'performance', 0x410001, 'Perf'); put('masters', 'MST', 'master', 0, 'Mast');
  ws.remotes.push(rec('RMT', 'Plug', 7, S.FORM.toFile('remote', named('remote', 'Plug'), new Uint8Array(339)), 13));
  ws.system = rec('SYS', 'system', 0, new Uint8Array(unit.system)); W.setSystem(ws, object('system').init()); W.setTemplate(ws, 31, OWN_MIX);
  return ws;
}
function song(no) {
  const s = W.empty('songs', no), mix = W.mixing(s);
  W.setName('songs', s, 'OurSong'); s.tracks[0] = F.writeTrack({ events: Array.from({ length: 8 }, (_, i) => note(i * 480, 60 + i)), length: 3840 });
  for (let p = 0; p < 16; p++) PART.forEach((l, k) => { mix[S.partParam(p, l).offset] = p * 4 + k + 1; });
  W.setOwnVoice(s, 2, named('voice', 'Our Mixing Voice')); W.setVoiceOfPart(s, 2, ...W.OWN_BANK, 2);
  for (const i of [0, 5]) W.storeScene(s, i);
  W.setSceneEvents(s, [{ tick: 1920, kind: 'scene', value: 5 }]);
  return s;
}

test('a .X4A of everything, and a file for each kind', async () => {
  const ws = full(), p = W.empty('styles', 5);
  W.setPhrase(p, 0, { ...W.newPhrase(p, { name: 'First', measures: 1 }), events: [note(0, 60)] }); W.setSections(p, [{ measure: 0, section: 0 }]);
  W.put(ws, 'songs', song(2)); W.put(ws, 'styles', p); ws.arpeggios = [A.newArp(4)]; ws.songChain = [2, 0x7e, 2];
  const saved = W.save('all', ws), one = saved[0][1], f = W.readFile(one);
  assert.deepEqual(saved.map(([ext]) => ext), ['X4A']);
  assert.deepEqual([f.voices.length, f.drums.length, f.performances.length, f.masters.length, f.remotes.length, f.songs.length, f.styles.length, f.arpeggios.length, f.songChain.join()], [2, 1, 1, 1, 1, 1, 1, 1, '2,126,2']);
  assert.deepEqual(W.save('all', { ...W.newWork(), ...f })[0][1], one);
  for (const [kind, ext] of [['songs', 'X4S'], ['patterns', 'X4P'], ['voices', 'X4V'], ['arpeggios', 'X4G']]) { const [[e, bytes], ...rest] = W.save(kind, ws); assert.deepEqual([e, rest.length, W.kindOf(bytes), moCard.W.kindOf(bytes)], [ext, 0, kind, null]); }
  const items = (await mox.readFile('X.X4A', one)).filter((i) => i.object);
  assert.deepEqual(items.map((i) => [i.object, i.name]), [['voice', 'A Voice With A Name'], ['voice', 'Third Bank'], ['drum', 'Kit'], ['performance', 'Perf']]);
});

test('sounds: a record has the blocks in another order than the page, and comes back the same', () => {
  const ws = full(), bank = W.SOUNDS.find((b) => b.key === 'voices12'), r = ws.voices[1], page = W.pageData(bank, r);
  assert.deepEqual(page, named('voice', 'Third Bank')); assert.notDeepEqual(r.data, page);
  page[object('voice').params.find((p) => p.section === 'el8' && p.label === 'Level').offset] = 33;
  const again = W.withData(bank, r, page); assert.deepEqual(W.pageData(bank, again), page); assert.equal(again.name, 'Third Bank');
  assert.deepEqual(W.template(ws, 31), OWN_MIX); assert.deepEqual(W.systemData(ws), object('system').init());
});

test('a song: six scenes, levels in the first five; the sixth place lies in front of the rest of the setup', () => {
  const s = song(0), [[, bytes]] = W.save('songs', { ...W.newWork(), songs: [s] }), raw = F.readFile(bytes), x = raw.songs[0];
  assert.deepEqual(x.scenes.map((c) => (c ? [!!c.seq, !!c.mix] : null)), [[true, true], null, null, null, null, [true, false]]);
  assert.deepEqual([...x.scenes[0].mix.subarray(0, 10)], [1, 2, 3, 4, 5, 6, 7, 8, 5, 6]);
  assert.deepEqual(x.setup.subarray(0x44, 0x4e), Uint8Array.from([0, 0, ...Array(8).fill(0xfe)])); assert.deepEqual([...x.setup.subarray(0x6fe, 0x700)], [0, 5]);
  assert.deepEqual(W.sceneEvents(x), [{ tick: 1920, kind: 'scene', value: 5 }]);
  for (let i = 0; i < 16; i++) W.mixing(x)[S.partParam(i, 'Cutoff').offset] = 99;
  W.useScene(x, 0); assert.equal(W.mixing(x)[S.partParam(3, 'Cutoff').offset], 17);
});

test('a scene whose levels the unit lost gets those of the song', () => {
  const s = song(0); s.scenes[0].mix.fill(0, 1);
  const x = W.readFile(W.save('songs', { ...W.newWork(), songs: [s] })[0][1]).songs[0];
  assert.deepEqual([...x.scenes[0].mix.subarray(0, 4)], [1, 2, 3, 4]); assert.equal(x.scenes[0].mix[127], 68);
});

test('arpeggios: every type, category, time signature and controller is the same again', () => {
  const track = (type, events, length) => ({ type, length, events }), three = F.meterByte({ num: 3, den: 4 });
  const list = [
    { ...A.newArp(0), name: 'Fixed And Normal Keys', category: 12 << 8, tracks: [track('fixed', [note(0, 36), note(480, 38, 90, 700), { tick: 960, ctl: 7, value: 90 }, { tick: 970, bend: -300 }, { tick: 980, param: 'rpn', flags: 0x20, lsb: 0, msb: 0, dataLsb: 127, dataMsb: 12 }, { tick: 990, param: 'nrpn', flags: 0x61, lsb: 8, msb: 1, dataLsb: 5, dataMsb: 70 }], 1920), track('normal', [note(0, 0), note(480, 3)], 1920), null, null] },
    { ...A.newArp(255), name: 'Last', meter: three, measures: 2, root: 62, tracks: [track('chord', [note(0, 62), note(1440, 69)], 2880), null, null, null] },
  ];
  const d = A.writeArps(list), back = A.readArps(d);
  assert.deepEqual(back.map((a) => ({ ...a, name: a.name, raw: null, tracks: a.tracks.map((t) => t && track(t.type, t.events, t.length)) })), list.map((a) => ({ ...a, name: a.name.slice(0, 20) })));
  assert.deepEqual(A.writeArps(back), d); assert.deepEqual(A.writeArps(back.map((a) => A.change(a, {}))), d);
  assert.ok(A.CATEGORIES.some(([v, t]) => v === (12 << 8) && t === 'Drum / percussion: rock')); assert.ok(A.isDrums(12 << 8 | 3)); assert.ok(!A.isDrums(-1));
  const many = { ...A.newArp(1), tracks: [track('fixed', Array.from({ length: 17 }, (_, i) => note(i * 60, 40 + i)), 1920), null, null, null] };
  assert.throws(() => A.writeArps([many]), /17 different/); assert.equal(A.memoryUsed([many]), null);
});

test('damaged files are refused', () => {
  const [[, b]] = W.save('songs', { ...W.newWork(), songs: [song(0)] });
  assert.throws(() => W.readFile(b.slice(0, 3000)), Error); assert.throws(() => A.readArps(new Uint8Array(100)), Error); assert.equal(W.kindOf(Uint8Array.from(b, (v, i) => (i === 1 ? 0 : v))), null);
});

const SAVED = new URL('../re/yamaha/motif/saved-mox/', import.meta.url);
test('files the operating system saved are the same bytes again', { skip: existsSync(SAVED) ? false : 'no saved files here' }, () => {
  for (const name of readdirSync(SAVED)) {
    const bytes = new Uint8Array(readFileSync(new URL(name, SAVED))), f = F.readFile(bytes), strays = /^(patterns|own)\.X4[PS]$/.test(name); // the unit also puts the mixing voices of what the file does not hold into it
    if (f.arpeggios) {
      const list = A.readArps(f.arpeggios.data), again = A.writeArps(list);
      if (name === 'parameters.X4G') assert.deepEqual(A.readArps(again), list); // an arpeggio replaced on the unit goes to the end of their memory
      else assert.deepEqual(again, f.arpeggios.data, name);
    }
    const out = F.writeFile(f);
    if (strays) { assert.deepEqual(F.writeFile(F.readFile(out)), out); continue; }
    assert.equal(out.length, bytes.length, name);
    assert.ok(bytes.every((v, i) => v === out[i] || (i >= 0x230 && i < 0x240)), name); // what stands behind the name of the root is left over from before
  }
});

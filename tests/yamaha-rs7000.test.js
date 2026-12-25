// Yamaha RS7000 editor (js/devices/defs/yamaha-rs7000*.js): messages, demo unit, translators, files, songs, styles, phrases, chains and samples.
// The checks against the unit's own operating system: yamaha-rs7000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-rs7000.js';
import * as X from '../js/devices/defs/yamaha-rs7000-tg.js';
import * as F from '../js/devices/defs/yamaha-rs7000-files.js';
import * as S from '../js/devices/defs/yamaha-rs7000-setup.js';
import * as W from '../js/devices/defs/yamaha-rs7000-work.js';
import * as SMP from '../js/devices/defs/yamaha-rs7000-samples.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const bytes = (x) => Array.from(x);
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Every setting of an object at some value it can have. */
function scramble(key) {
  const d = obj(key).init();
  for (const p of X.PARAMS[key]) {
    const q = { ...p, ...p.dynamic?.(d) };
    if (q.hidden) continue;
    const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
    if (p.set) p.set(d, v); else if (p.size === 2) { d[p.offset] = v >> 8; d[p.offset + 1] = v & 255; } else d[p.offset] = v;
  }
  return d;
}

test('RS7000: Send all sets the demo unit as the page, and is recognised', () => {
  for (const key of ['system', 'effects', 'parts', 'master']) for (let n = 0; n < 4; n++) {
    const d = n ? scramble(key) : obj(key).init(), sim = def.simulate();
    if (key === 'master') { sim.state.mem.master[0] = d[0]; for (let i = 0; i < 8; i++) if (i !== d[0]) d.set(sim.state.mem.master.subarray(1 + i * 32, 33 + i * 32), 1 + i * 32); }
    const msgs = obj(key).sendAll.build(d, {});
    for (const m of msgs) { assert.ok(key === 'system' && m[1] === 0x7f || m[0] === 0xe0 + (m[0] & 15) || def.recognise(m)); assert.equal(def.neverSend(m), null); assert.ok(m.slice(1, -1).every((x) => x < 128)); sim.handle(m); }
    const plain = (b) => obj(key).sendAll.build(Uint8Array.from(b), {}).filter((m) => m[0] === 0xf0);
    assert.deepEqual(plain(sim.state.mem[key]), msgs.filter((m) => m[0] === 0xf0), key);
    if (key === 'parts') assert.deepEqual(plain(obj(key).fromSyx(msgs)), msgs.filter((m) => m[0] === 0xf0));
  }
  assert.equal(def.recognise([0xf0, 0x43, 0x10, 0x4c, 8, 0, 1, 0, 0xf7]), false, 'an XG message is not for it');
});

test('RS7000: every setting sends messages that set it', () => {
  for (const key of ['system', 'effects', 'parts']) {
    const d = scramble(key);
    for (const p of X.PARAMS[key]) {
      if (p.dynamic?.(d)?.hidden) continue;
      const msgs = X.sendParam(p, null, d), got = X.applyMessages(key, msgs, obj(key).init());
      if (!msgs.length) { assert.ok(p.pgm); continue; }
      const value = (b) => (p.get ? p.get(b) : p.size === 2 ? (b[p.offset] << 8) | b[p.offset + 1] : b[p.offset]);
      if (p.slot === undefined) assert.equal(value(got.data), value(d), p.key);
    }
  }
});

test('RS7000: a voice brings its own settings, an effect type its own', () => {
  const d = obj('parts').init(), at = (k) => X.PARAMS.parts.find((p) => p.key === k);
  d[X.PART_SIZE + 9] = 5;
  at('p1_bank').set(d, 63 * 128 + 2); at('p1_voice').set(d, 3);
  assert.deepEqual([d[X.PART_SIZE], d[X.PART_SIZE + 1], d[X.PART_SIZE + 2], d[X.PART_SIZE + 9]], [63, 2, 3, 0]);
  const e = obj('effects').init();
  for (const kind of Object.keys(X.FX)) for (const t of X.FX[kind].types) { X.loadType(kind, t[1], e); assert.equal(X.typeOf(kind, e), t); for (const p of X.PARAMS.effects.filter((q) => q.fx === kind && q.slot !== undefined)) { const y = p.dynamic(e), v = (e[p.offset] << 8) | e[p.offset + 1]; if (!y.hidden) assert.ok(v >= y.min && v <= y.max && (y.options ? y.options.some(([k]) => k === v) : y.format(v)), `${t[0]} ${y.label} ${v}`); } }
});

test('RS7000: sections, and what is never sent', () => {
  const sim = def.simulate();
  sim.handle(X.sectionMessage(15)); assert.equal(sim.state.section, 15);
  assert.equal(def.neverSend(X.sectionMessage(15)), null);
  for (const m of [[0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7], [0xf0, 0x43, 0x1f, 0x18, 1, 0xf7], [0xf0, 0x43, 0x7e, 0, 16, 0x7f, 0xf7]]) assert.ok(def.neverSend(m));
});

test('RS7000: translators', () => {
  for (const key of ['effects', 'parts']) { const o = obj(key), d = scramble(key), c = o.toCommon(d); assert.deepEqual(bytes(o.fromCommon(c, o.init()).data), bytes(d), key); }
  const o = obj('parts'), c = o.toCommon(o.init()); delete c.extra;
  const r = o.fromCommon(c, o.init()).data;
  for (let p = 0; p < 16; p++) assert.equal(X.isKitBank(r[p * X.PART_SIZE]), p < 8, `part ${p + 1}: kits stay kits`);
  const e = obj('effects'), f = e.fromCommon({ effects: { reverb: { type: 'Plate', level: 0.5, seconds: 2 }, delay: { type: 'Delay', level: 1, ms: 300, feedback: 0.4 }, chorus: { type: 'Chorus', level: 0.3, rate: 0.2 } } }, e.init()), back = e.toCommon(f.data).effects;
  assert.deepEqual([back.reverb.type, back.reverb.seconds, back.delay.type, back.chorus.type], ['PLATE', 2, 'DELAY LR', 'CHORUS 1']);
  assert.ok(Math.abs(back.delay.ms - 300) < 20 && Math.abs(back.delay.feedback - 0.4) < 0.02);
});

test('RS7000: names, sections of 66 bytes, tracks of 92', () => {
  assert.equal(X.KITS.length, 46); assert.equal(X.kitNotes().length, 72); assert.equal(X.kitNotes()[23][0], 36);
  assert.equal(W.kindCode(9), 'SD2'); assert.equal(W.PHRASE_CATEGORIES.length, 192);
  const y = W.empty('styles', 0), D = S.STYLE_FIELDS, seen = new Set();
  for (const d of Object.values(D)) for (let i = 0; i < d.n; i++) { const o = d.per ? d.at + Math.floor(i / d.per) * d.group + (i % d.per) * d.step : d.at + i * d.step; for (let k = 0; k < d.size; k++) { assert.ok(o + k < F.STYLE_SETUP); assert.ok(!seen.has(o + k), (o + k).toString(16)); seen.add(o + k); } }
  S.setField(y.setup, D.grooveClock, 3 * 16 + 5, -17); assert.equal(S.getField(y.setup, D.grooveClock, 53), -17); assert.equal(y.setup[0x678 + 3 * 92 + 0x1c + 5 * 4 + 1], 256 - 17);
});

const wav = (n, rate = 44100, ch = 1) => { const b = new Uint8Array(44 + n * 2 * ch), v = new DataView(b.buffer); b.set([82, 73, 70, 70], 0); v.setUint32(4, b.length - 8, true); b.set([87, 65, 86, 69, 102, 109, 116, 32], 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2 * ch, true); v.setUint16(32, 2 * ch, true); v.setUint16(34, 16, true); b.set([100, 97, 116, 97], 36); v.setUint32(40, n * 2 * ch, true); for (let i = 0; i < n * ch; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 9) * 20000), true); return b; };
async function work() {
  const ws = W.newWork(), song = W.empty('songs', 3), style = W.empty('styles', 7), chain = W.empty('chains', 0);
  const one = SMP.elementsOf([(await SMP.fromAudio(wav(300))).sound]), kit = SMP.elementsOf([(await SMP.fromAudio(wav(200, 22050, 2), 38)).sound, (await SMP.fromAudio(wav(100), 36)).sound]);
  W.putSample(ws, W.newSample(4, 'SINE', one)); W.putSample(ws, W.newSample(9, 'KIT', kit));
  W.setSampleAt(W.tableOf(ws, style), 3, 4); W.setSampleAt(ws.common, 100, 9);
  W.setName('songs', song, 'MY SONG'); W.setPartVoice(song, 8, 64, 1, 100);
  const p = W.songPattern(song);
  W.keepSongPattern(song, { ...p, events: [{ part: 't0', tick: 0, note: 36, vel: 100, gate: 60 }, { part: 't9', tick: 500, note: 60, vel: 1, gate: 5000 }] });
  W.setMeters(song, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x24 }]); W.setTempos(song, 98.5, [{ tick: 3840, tempo: 133.3 }]);
  const ph = { ...W.newPhrase(style, { name: 'KICK', measures: 2 }), bank: [64, 0], program: 3 };
  W.setPhrase(style, 254, W.phraseFromPattern(ph, { ...W.phrasePattern(style, ph, 0), events: [{ part: 'p', tick: 480, note: 36, vel: 99, gate: 20 }] }));
  W.setName('styles', style, 'SIXTEEN LETTERS!'); W.setCell(style, 1, 4, { user: 254 }); W.setCell(style, 1, 5, { category: 191, no: 255 }); W.copySection(style, 1, 15);
  W.setName('chains', chain, 'CHAIN'); W.setChain(chain, [{ measure: 0, style: { user: 7 }, section: 2 }, { measure: 9, style: F.NO_STYLE }]); W.setChainTempos(chain, 101, [{ measure: 2, tempo: 77 }]);
  const other = W.empty('chains', 5); W.setName('chains', other, 'OTHER');
  W.put(ws, 'songs', song); W.put(ws, 'styles', style); W.put(ws, 'chains', chain); W.put(ws, 'chains', other);
  return { ws, song, style, chain };
}

test('RS7000: a file with everything, written and read again', async () => {
  const { ws, song, style, chain } = await work(), files = W.filesOf('all', null, ws);
  assert.deepEqual(files.map(([e]) => e), ['R2A', 'R3A']);
  assert.deepEqual(files.map(([, b]) => W.kindOf(b)), ['all', 'waves']);
  const f = W.readFile(files[0][1]), got = { ...W.newWork(), ...f };
  W.takeSamples(got, f, null, 'x'); assert.deepEqual(W.takeWaves(got, files[1][1], 'X'), { count: 2, known: true });
  assert.deepEqual(got.samples.map((s) => [s.no, s.name, s.elements.length]), [[4, 'SINE', 1], [9, 'KIT', 3]]);
  got.samples.forEach((s, i) => s.elements.forEach((e, k) => assert.deepEqual(bytes(e.data), bytes(ws.samples[i].elements[k].data))));
  assert.deepEqual(bytes(got.settings), bytes(S.newSettings())); assert.deepEqual(bytes(got.common), bytes(ws.common));
  const [s2] = got.songs, [y2] = got.styles, [c2, c5] = got.chains;
  s2.tracks.forEach((t, i) => assert.deepEqual((i === F.METER_TRACK ? F.readMeters : F.readTrack)(t), (i === F.METER_TRACK ? F.readMeters : F.readTrack)(song.tracks[i]), `track ${i}`));
  assert.deepEqual(y2.phrases.map((t) => t.length > 0), style.phrases.map((t) => t.length > 0));
  y2.phrases.forEach((t, i) => assert.deepEqual(t.length ? F.readPhrase(t) : 0, t.length ? F.readPhrase(style.phrases[i]) : 0, `phrase ${i}`));
  assert.equal(W.nameOf('styles', y2), 'SIXTEEN LETTERS!'); assert.deepEqual(W.cellAt(y2, 15, 5), { category: 191, no: 255 }); assert.deepEqual(W.partVoice(s2, 8), { msb: 64, lsb: 1, pgm: 100 });
  assert.deepEqual([c2.name, c2.tempo, W.chainTempos(c2), W.readChain(c2)], ['CHAIN', 101, [{ measure: 2, tempo: 77 }], W.readChain(chain)]); assert.equal(c5.name, 'OTHER');
  const again = { ...got }; assert.deepEqual(W.filesOf('all', null, again).map(([, b]) => bytes(b)), files.map(([, b]) => bytes(b)));
});

test('RS7000: a style and a song by themselves bring their samples to free places', async () => {
  const a = await work(), sf = W.filesOf('styles', a.style, a.ws), gf = W.filesOf('songs', a.song, a.ws);
  assert.deepEqual([sf[0][0], gf[1][0]], ['R2P', 'R3S']);
  const to = await work(), s = W.readFile(gf[0][1]), y = W.readFile(sf[0][1]);
  W.setSampleAt(to.ws.common, 0, 4); // place 100 holds another sample there already
  const said = W.takeSamples(to.ws, s, s.songs[0], 'gf'); assert.equal(said.length, 1); assert.deepEqual(W.takeSamples(to.ws, y, y.styles[0], 'sf'), []);
  assert.throws(() => W.filesOf('songs', s.songs[0], to.ws), /missing/);
  W.takeWaves(to.ws, gf[1][1], 'gf'); W.takeWaves(to.ws, sf[1][1], 'sf');
  const v = W.partVoice(s.songs[0], 8); assert.equal(v.pgm, 1, 'its common voice moved'); assert.equal(W.sampleVoiceName(to.ws, null, 1, 1), 'KIT');
  assert.equal(W.sampleVoiceName(to.ws, y.styles[0], 0, 3), 'SINE'); assert.equal(to.ws.samples.length, 4);
  W.removeSample(to.ws, W.sampleAt(W.tableOf(to.ws, y.styles[0]), 3)); assert.equal(W.sampleVoiceName(to.ws, y.styles[0], 0, 3), '');
});

test('RS7000: samples to WAV and back to the same bytes; a changed WAV becomes a new sample', async () => {
  const { ws } = await work();
  for (const s of ws.samples) for (const sound of SMP.soundsOf(s.elements)) {
    const file = SMP.toWav(sound), back = SMP.fromOwnWav(file);
    sound.forEach((e, i) => { assert.deepEqual(bytes(back[i].head), bytes(e.head)); assert.deepEqual(bytes(back[i].data), bytes(e.data)); });
    const cut = SMP.toWav(sound); new DataView(cut.buffer).setUint32(24, 32000, true); assert.equal(SMP.fromOwnWav(cut), null);
  }
  assert.ok(SMP.isKit(ws.samples[1].elements)); assert.equal(SMP.elementInfo(ws.samples[1].elements[0]).key, 36);
});

test('RS7000: a song as a MIDI file and back; the live pages\' bytes in a setup', async () => {
  const { song, style } = await work(), m = W.songToMidi(song), r = W.songFromMidi(m.bytes, 0);
  const notes = (s) => W.songPattern(s).events.map((e) => [e.tick, e.note, e.vel, e.gate]);
  assert.deepEqual(notes(r.song), notes(song)); assert.deepEqual([0, 1].map((t) => S.getField(r.song.setup, S.SONG_FIELDS.toTg, t)), [0, 9]);
  assert.deepEqual(bytes(W.parts(style)), bytes(obj('parts').init())); assert.deepEqual(bytes(W.effects(style)), bytes(obj('effects').init())); assert.equal(W.volume(style), 127);
  assert.throws(() => F.readFile(new Uint8Array(3000)), /Not an RS7000/);
  const cut = W.filesOf('styles', style, (await work()).ws)[0][1].subarray(0, 2000); assert.throws(() => F.readFile(cut), /damaged|cut|Unknown/);
});

test('RS7000: scene memories, mute memories and the events that call them', () => {
  const ws = W.newWork(), events = [{ tick: 0, kind: 'scene', value: 4 }, { tick: 1920, kind: 'mute', value: 2 }, { tick: 1920, kind: 'mute', value: 0x83 }, { tick: 5000, kind: 'tracks', value: 0xa5c3 }];
  for (const [kind, D] of [['songs', S.SONG_FIELDS], ['styles', S.STYLE_FIELDS]]) {
    const x = W.empty(kind, 1), isStyle = kind === 'styles';
    W.setName(kind, x, 'SCENES');
    assert.deepEqual([0, 1, 2, 3, 4].map((i) => S.getField(x.setup, D.mutes, i)), [0xffff, 0x00ff, 0xff00, 0, 0]);
    S.setField(x.setup, D.mutes, 3, 0x8001);
    x.scenes[1] = S.makeScene(x.setup, isStyle, { transpose: 70, mutes: 0x1234 });
    assert.equal(x.scenes[1].length, isStyle ? 0x9e6 : 0x5c6);
    const at = isStyle ? 0x678 : 0x5e, before = bytes(x.setup);
    x.setup[at + 3] ^= 1; x.scenes[4] = S.makeScene(x.setup, isStyle);
    assert.notDeepEqual(bytes(x.scenes[1]).slice(6), bytes(x.scenes[4]).slice(6));
    S.useScene(x.setup, isStyle, x.scenes[1]); assert.equal(x.setup[at + 3], before[at + 3], 'using a scene puts its settings back');
    if (!isStyle) W.setSceneEvents(x, events);
    W.put(ws, kind, x);
  }
  const c = W.empty('chains', 0); W.setName('chains', c, 'C'); W.setChain(c, [{ measure: 0, style: { user: 1 }, section: 0 }]); W.setSceneEvents(c, events.slice(1)); W.put(ws, 'chains', c);
  const f = F.readFile(W.filesOf('all', null, ws)[0][1]);
  for (const [got, x] of [[f.songs[0], ws.songs[0]], [f.styles[0], ws.styles[0]]]) assert.deepEqual(got.scenes.map((b) => b && bytes(b)), x.scenes.map((b) => b && bytes(b)));
  assert.deepEqual(W.sceneEvents(f.songs[0]), events); assert.deepEqual(W.sceneEvents(f.chains[0]), events.slice(1));
  const song = f.songs[0]; W.setMeters(song, [{ measure: 0, meter: 0x18 }]); // 4/4 to another time signature: the events keep measure and beat
  assert.equal(W.sceneEvents(song).length, 4); assert.equal(W.sceneEvents(song)[0].tick, 0);
});

// Yamaha RS7000 against its own operating system 1.22 in the project's SH-3 emulator (tools/yamaha/rs7000_emu.mjs). Needs the work files in
// re/yamaha/qy/rs, which are not in git; without them the tests are skipped. docs/devices/yamaha-rs7000.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as X from '../js/devices/defs/yamaha-rs7000-tg.js';
import * as F from '../js/devices/defs/yamaha-rs7000-files.js';
import * as S from '../js/devices/defs/yamaha-rs7000-setup.js';
import * as W from '../js/devices/defs/yamaha-rs7000-work.js';
import * as SMP from '../js/devices/defs/yamaha-rs7000-samples.js';

const TOOL = new URL('../tools/yamaha/rs7000_emu.mjs', import.meta.url);
const { rs7000, HERE, EFFECTS_AT, PARTS_AT } = existsSync(TOOL) ? await import(TOOL.href) : { HERE: false };
const opt = { skip: HERE ? false : 'no firmware image', timeout: 900000 };
const bytes = (x) => Array.from(x), hex = (v) => v.toString(16);
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** Every setting of an object at some value it can have. */
function scramble(key, d) {
  for (const p of X.PARAMS[key]) {
    const q = { ...p, ...p.dynamic?.(d) };
    if (q.hidden) continue;
    const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
    if (p.set) p.set(d, v); else if (p.size === 2) { d[p.offset] = v >> 8; d[p.offset + 1] = v & 255; } else d[p.offset] = v;
  }
  return d;
}
/** Places of the effects a type does not use: the unit may fill them. */
const unused = (d) => new Set(Object.entries(X.FX).flatMap(([kind, x]) => Array.from({ length: x.slots }, (_, i) => i).filter((i) => !X.slotRow(kind, d, i)).flatMap((i) => [x.at + 2 + i * 2, x.at + 3 + i * 2])));

test('RS7000: identity, and a whole send is in the unit byte for byte', opt, () => {
  const u = rs7000().key('PATTERN');
  assert.ok(Buffer.from(u.say([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])).includes(Buffer.from([0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x14, 4, 0, 0, 0, 1, 0xf7])));
  let d;
  for (let n = 0; n < 2; n++) {
    if (n) u.key('SONG');
    const e = scramble('effects', X.INIT.effects()); d = scramble('parts', X.INIT.parts());
    u.send(X.objectMessages('effects', e)); u.send(X.objectMessages('parts', d));
    const skip = unused(e), fx = u.ram(EFFECTS_AT, X.EFFECTS_SIZE), parts = u.ram(PARTS_AT, X.PARTS * X.PART_SIZE);
    assert.deepEqual(bytes(fx).flatMap((v, i) => (v !== e[i] && !skip.has(i) ? [`${hex(i)}: ${v}, not ${e[i]}`] : [])), []);
    // 1D: the step the unit's own page shows
    assert.deepEqual(bytes(parts).flatMap((v, i) => (v !== d[i] && i % X.PART_SIZE !== 0x1d ? [`part ${Math.floor(i / X.PART_SIZE) + 1} ${hex(i % X.PART_SIZE)}: ${v}, not ${d[i]}`] : [])), []);
  }
  u.key('K1+1', 'K1-1'); // another song and back: all but pitch bend stays (in a style, a track that plays its phrase's voice gets that again)
  const kept = (b) => bytes(b).filter((_, i) => ![0x1d, 0x38, 0x39].includes(i % X.PART_SIZE));
  assert.deepEqual(kept(u.ram(PARTS_AT, X.PARTS * X.PART_SIZE)), kept(d));
});

const wav = (n, rate, ch) => { const b = new Uint8Array(44 + n * 2 * ch), v = new DataView(b.buffer); b.set(Buffer.from('RIFF')); v.setUint32(4, b.length - 8, true); b.set(Buffer.from('WAVEfmt '), 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2 * ch, true); v.setUint16(32, 2 * ch, true); v.setUint16(34, 16, true); b.set(Buffer.from('data'), 36); v.setUint32(40, n * 2 * ch, true); for (let i = 0; i < n * ch; i++) v.setInt16(44 + i * 2, Math.round(Math.sin(i / 9) * 20000), true); return b; };
async function ours() {
  const ws = W.newWork(), events = [{ tick: 0, kind: 'scene', value: 1 }, { tick: 1920, kind: 'mute', value: 3 }, { tick: 3840, kind: 'mute', value: 0x82 }, { tick: 5000, kind: 'tracks', value: 0xa5c3 }];
  const scenes = (x, isStyle, D) => { x.scenes[1] = S.makeScene(x.setup, isStyle, { transpose: 70, mutes: 0x1234 }); x.scenes[4] = S.makeScene(x.setup, isStyle); S.setField(x.setup, D.mutes, 3, 0x8001); };
  W.putSample(ws, W.newSample(11, 'SINE', SMP.elementsOf([(await SMP.fromAudio(wav(1200, 44100, 1))).sound])));
  W.putSample(ws, W.newSample(200, 'KIT', SMP.elementsOf([(await SMP.fromAudio(wav(900, 22050, 2), 38)).sound, (await SMP.fromAudio(wav(500, 32000, 1), 36)).sound])));
  W.setSampleAt(ws.common, 100, 200);
  const style = (no, name) => {
    const y = W.empty('styles', no);
    W.setName('styles', y, name); W.setSampleAt(W.tableOf(ws, y), 7, 11); W.setPartVoice(y, 3, 64, 0, 7);
    for (const k of [4, 9, 199]) { const ph = W.newPhrase(y, { name: `PH ${k}`, measures: 1 + rnd(4) }); W.setPhrase(y, k, W.phraseFromPattern(ph, { ...W.phrasePattern(y, ph, 0), events: Array.from({ length: 30 }, (_, i) => ({ part: 'p', tick: i * 60, note: 36 + rnd(48), vel: 1 + rnd(127), gate: 1 + rnd(400) })) })); W.setCell(y, k % 16, k % 7, { user: k }); }
    S.setField(y.setup, S.STYLE_FIELDS.grooveClock, 53, -17); S.setField(y.setup, S.STYLE_FIELDS.swing, 2, 33); scenes(y, true, S.STYLE_FIELDS);
    return y;
  };
  W.put(ws, 'styles', style(2, 'Sixteen letters!')); W.put(ws, 'styles', style(63, 'LAST'));
  for (const no of [1, 19]) {
    const s = W.empty('songs', no);
    W.setName('songs', s, `SONG ${no}`); W.setPartVoice(s, 0, 64, 1, 100);
    W.keepSongPattern(s, { ...W.songPattern(s), events: Array.from({ length: 80 }, (_, i) => ({ part: i & 1 ? 't0' : 't9', tick: i * 60, note: 36 + rnd(48), vel: 1 + rnd(127), gate: 1 + rnd(4000) })) });
    W.setMeters(s, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x24 }]); W.setTempos(s, 98.5, [{ tick: 3840, tempo: 133.3 }]);
    scenes(s, false, S.SONG_FIELDS); S.setField(s.setup, S.SONG_FIELDS.transpose, 0, 60); W.setSceneEvents(s, events);
    W.put(ws, 'songs', s);
  }
  for (const no of [0, 19]) { const c = W.empty('chains', no); W.setName('chains', c, `CHAIN ${no}`); W.setChain(c, [{ measure: 0, style: { user: 2 }, section: 1 }, { measure: 2 + no, section: 3 }, { measure: 40, style: F.NO_STYLE }]); W.setChainTempos(c, 101, [{ measure: 2, tempo: 77 }]); W.setSceneEvents(c, events); W.put(ws, 'chains', c); }
  return ws;
}
const table = (d) => (_, i) => i < d.at || i >= d.at + d.n * 2; // places in the unit's memory, which it fills in anew
const places = (at) => (_, i) => i < at || i >= at + 10; // the same for the scene memories
const plain = (f) => ({ settings: f.settings && bytes(f.settings), common: f.common && bytes(f.common), samples: f.samples.map((s) => [s.no, s.name, s.row]),
  songs: f.songs.map((s) => ({ no: s.no, scenes: s.scenes.map((b) => b && bytes(b)), events: W.sceneEvents(s), setup: bytes(s.setup).filter(places(0x44)), tracks: s.tracks.map((t, i) => (i === F.METER_TRACK ? F.readMeters(t).items : i === F.SCENE_TRACK ? null : bytes(t))) })),
  styles: f.styles.map((y) => ({ no: y.no, scenes: y.scenes.map((b) => b && bytes(b)), setup: bytes(y.setup).filter((_, i) => table(S.STYLE_FIELDS.userTable)(_, i) && places(0x23e)(_, i)), phrases: y.phrases.map(bytes) })),
  chains: f.chains.map((c) => ({ no: c.no, name: c.name, tempo: c.tempo, items: W.readChain(c).items, tempos: W.chainTempos(c), events: W.sceneEvents(c) })) });
/** The sounds of a sample file, without the places in the unit's memory. */
const sounds = (b) => [...SMP.readWaves(b)].map(([row, list]) => [row, list.map((e) => [bytes(e.head).filter((_, i) => i < 0x18 || i > 0x1f), bytes(e.data)])]);

test('RS7000: a file with everything made here, with samples: the unit loads it and saves the same', opt, async () => {
  const files = W.filesOf('all', null, await ours()), u = rs7000();
  u.load([['OURS.R2A', files[0][1]], ['OURS.R3A', files[1][1]]]);
  const back = u.save(), of = (x) => new Uint8Array(back.find((f) => f.name.endsWith(x))?.bytes ?? []);
  assert.deepEqual(plain(F.readFile(of('.R2A'))), plain(F.readFile(files[0][1])));
  assert.deepEqual(sounds(of('.R3A')), sounds(files[1][1]));
});

test('RS7000: a style by itself with its samples', opt, async () => {
  const ws = await ours(), y = ws.styles[0], files = W.filesOf('styles', y, ws), u = rs7000();
  u.load([['ONE.R2P', files[0][1]], ['ONE.R3P', files[1][1]]], 0);
  const back = u.save(), got = F.readFile(new Uint8Array(back.find((f) => f.name.endsWith('.R2A')).bytes)), s = got.styles.find((x) => W.nameOf('styles', x) === 'Sixteen letters!');
  assert.ok(s, 'the style is in the unit');
  y.phrases.forEach((t, i) => assert.deepEqual(bytes(s.phrases[i]).slice(0, t.length), bytes(t), `phrase ${i + 1}`));
  assert.deepEqual(got.samples.map((x) => x.name), ['SINE']);
  assert.deepEqual(sounds(new Uint8Array(back.find((f) => f.name.endsWith('.R3A')).bytes)), sounds(files[1][1]));
});

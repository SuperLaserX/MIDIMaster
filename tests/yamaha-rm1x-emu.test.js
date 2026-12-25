// Yamaha RM1x: the editor's messages and files against the unit's own operating system 1.13 in the project's SH-2 emulator
// (tools/yamaha/rm1x_emu.mjs). Skipped without the firmware image (re/yamaha/qy/img/rm1x.bin). Emulator only, no hardware.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-rm1x.js';
import * as X from '../js/devices/defs/yamaha-rm1x-xg.js';
import * as F from '../js/devices/defs/yamaha-rm1x-files.js';
import * as W from '../js/devices/defs/yamaha-rm1x-work.js';
import { PART_AT, SONG_FIELDS, getField } from '../js/devices/defs/yamaha-rm1x-setup.js';
import { buildFloppy } from '../js/core/disk/fatwrite.js';
import { FatVolume } from '../js/core/disk/fat.js';
import { BytesSource } from '../js/core/disk/source.js';

const TOOL = new URL('../tools/yamaha/rm1x_emu.mjs', import.meta.url);
const { rm1x, HERE } = existsSync(TOOL) ? await import(TOOL.href) : { HERE: false };
const opt = { skip: HERE ? false : 'no firmware image', timeout: 600000 };
const bytes = (x) => Array.from(x);
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
const SAVE = ['DISK', 'F4', 'F1:14000']; // Save, one letter as the name, SAVE!
async function saved(u, name) {
  const vol = await FatVolume.open(new BytesSource(u.m.fd.disk)), e = (await vol.list()).find((x) => x.name === name);
  assert.ok(e, `${name} on the disk`);
  return new Uint8Array(await vol.fileSource(e).read(0, e.size));
}

test('identity, a whole send without pauses into a song, saved by the unit', opt, async () => {
  const u = rm1x();
  assert.ok(Buffer.from(u.say([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])).includes(Buffer.from([0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x1d, 3, 0, 0, 0, 1, 0xf7])));
  u.key('SONG');
  const s = X.systemInit(), e = X.effectsInit(), d = X.partsInit();
  s[s.length - 2] = 70; s[s.length - 1] = 20;
  for (const [kind, at, msb] of [['reverb', 0, 3], ['chorus', 0x20, 0x42], ['variation', 0x40, 0x43]]) { e[at] = msb; e[at + 1] = 0; X.loadType(kind, X.typeOf(kind, e), e); e[at + 0x0c] = kind === 'variation' ? e[at + 0x0c] : rnd(128); }
  for (let p = 0; p < 16; p++) { for (const a of [0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x15, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x50, 0x68]) d[p * X.PART_SIZE + a] = 1 + rnd(126); d.set([63, 2, 20 + p], p * X.PART_SIZE + 1); d[p * X.PART_SIZE + 7] = 0; }
  const all = { system: s, effects: e, parts: d };
  u.send(def.objects.flatMap((o) => o.sendAll.build(all[o.key], {})), 0);
  u.key('E1:1', 'E1:-1', ...SAVE); // another song and back: it stays
  const { songs: [song] } = F.readFile(await saved(u, 'A.R1S')), got = X.partsOf(song.setup);
  // 07, the part mode: the unit sets it for a kit and leaves it set for the next voice, from its own panel too
  for (let i = 0; i < d.length; i++) if (i % X.PART_SIZE !== 7 && PART_AT[i % X.PART_SIZE] !== undefined) assert.equal(got[i], d[i], `part ${Math.floor(i / X.PART_SIZE) + 1} ${(i % X.PART_SIZE).toString(16)}`);
  assert.deepEqual(bytes(X.effectsOf(song.setup)), bytes(e));
  assert.deepEqual([getField(song.setup, SONG_FIELDS.lowBoostGain), getField(song.setup, SONG_FIELDS.lowBoostFreq)], [70, 20]);
});

test('an All file made here: the unit loads it and saves the same songs, styles, phrases and chains', opt, async () => {
  const ws = W.newWork();
  for (const no of [0, 19]) {
    const s = W.empty('songs', no); W.setName('songs', s, `SONG ${no}`); W.setPartVoice(s, 8, 63, 2, 9);
    W.keepSongPattern(s, { ...W.songPattern(s), events: Array.from({ length: 120 }, (_, i) => ({ part: i & 1 ? 't0' : 't9', tick: i * 60, note: 36 + rnd(48), vel: 1 + rnd(127), gate: 1 + rnd(4000) })) });
    s.tracks[4] = F.writeTrack({ events: [{ tick: 0, program: 5, flag: 1, bank: [63, 3] }, { tick: 100, ctl: 7, value: 33 }, { tick: 200, bend: -300 }, { tick: 201, touch: 9 }, { tick: 204, sysex: [0xf0, 0x43, 0x10, 0x4c, 2, 1, 0, 1, 0, 0xf7] }], length: 7680 });
    W.setMeters(s, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x24 }]); W.setTempos(s, 98.5, [{ tick: 3840, tempo: 133.3 }]);
    W.put(ws, 'songs', s);
  }
  for (const no of [0, 49]) {
    const y = W.empty('styles', no); W.setName('styles', y, `STYLE ${no}`);
    for (const k of [0, 46, 254]) { const ph = W.newPhrase(y, { name: `PH ${k}`, measures: 1 + rnd(4) }); W.setPhrase(y, k, W.phraseFromPattern(ph, { ...W.phrasePattern(y, ph, 0), events: Array.from({ length: 30 }, (_, i) => ({ part: 'p', tick: i * 60, note: 36 + rnd(48), vel: 1 + rnd(127), gate: 1 + rnd(400) })) })); W.setCell(y, k % 16, k % 7, { user: k }); }
    W.setCell(y, 2, 2, { category: 0, no: 3 }); W.put(ws, 'styles', y);
  }
  for (const no of [0, 19]) { const c = W.empty('chains', no); W.setName('chains', c, `CHAIN${no}`); W.setChain(c, [{ measure: 0, style: { preset: 49 }, section: 1 }, { measure: 4, style: { user: 0 }, section: 2 }, { measure: 9, style: F.NO_STYLE, section: 0 }]); W.put(ws, 'chains', c); }
  const file = W.saveAll(ws), u = rm1x();
  u.m.insert(buildFloppy([{ name: 'EDITED.R1A', bytes: file }]));
  u.key('SONG', 'DISK', 'DISK:3000', 'E1:1', 'F1:2000', 'YES:20000', 'EXIT', 'CHAIN', ...SAVE);
  const got = F.readFile(await saved(u, 'A.R1A')), want = F.readFile(file);
  // the unit fills in its own places of the phrases in memory, and the end of the meter track
  const plain = (f) => ({ settings: bytes(f.settings),
    songs: f.songs.map((s) => ({ no: s.no, setup: bytes(s.setup), tracks: s.tracks.map((t, i) => (i === F.METER_TRACK ? F.readMeters(t).items : bytes(t))) })),
    styles: f.styles.map((y) => ({ no: y.no, setup: bytes(y.setup).map((v, i) => (i >= 0x9d8 && i < 0xbd8 ? v === 0xfe : v)), phrases: y.phrases.map(bytes) })),
    chains: f.chains.map((c) => ({ no: c.no, name: c.name, items: W.readChain(c).items })) });
  assert.deepEqual(plain(got), plain(want));
});

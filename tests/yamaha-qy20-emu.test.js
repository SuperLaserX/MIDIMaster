// Yamaha QY20: the editor's dumps against the unit's own program, 1.70 and 1.A0, on the project's H8/500 core
// (tools/yamaha/qy20_emu.mjs). Skipped without the firmware images (re/yamaha/qy/img). Emulator only, no hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as S from '../js/devices/defs/yamaha-qy20-song.js';
import * as U from '../js/devices/defs/yamaha-qy20-ui.js';
import { writeMidi } from '../js/devices/defs/yamaha-qy700-smf.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/qy20_emu.mjs', import.meta.url), T = existsSync(TOOL) ? await import(TOOL.href) : null;
const hex = (b) => Buffer.from(b).toString('hex'), plain = (x) => JSON.parse(JSON.stringify(x, (_, v) => (v instanceof Uint8Array ? hex(v) : v)));
const split = (o) => { const l = []; let a = 0; o.forEach((b, i) => { if (b === 0xf7) { l.push(o.slice(a, i + 1)); a = i + 1; } }); return l; };
const SHOWN = 0xedb8; // the pattern it shows, user patterns from 100 on

function random(seed) {
  const R = (n) => { seed = step(seed); return (seed >> 8) % n; };
  const events = () => ({ events: Array.from({ length: 1 + R(60) }, (_, k) => ({ tick: k * R(900), note: R(128), vel: 1 + R(127), gate: R(90000) })).sort((a, b) => a.tick - b.tick), length: 60000 });
  const song = (i) => {
    const s = S.emptySong(), t = [0, 1, 2, 3].map((k) => (!k || R(4) ? events() : null));
    Object.assign(s, { name: `Song ${i}`, tempo: 30 + R(220), voices: s.voices.map((_, k) => (k === 7 ? 100 + R(8) : R(109))), volumes: s.volumes.map(() => R(128)), pans: s.pans.map((_, k) => (k === 7 ? 0 : 1 + R(15))), pattern: { user: !!R(2), no: R(100), section: R(6) } });
    s.tracks = [...t.map((x, k) => x && S.writeTrack(k, x, { controls: new Set() })), R(3) ? S.writeBacking({ tracks: t, meters: [{ measure: 0, meter: 0x14 }], chords: [{ beat: 3, root: 4, type: 2, bass: 12, push: 0 }, { beat: 9, root: 5, type: 7, bass: 3, push: 1 }] }, { user: false, no: R(100), section: 1 }) : null];
    return s;
  };
  const pattern = (i) => {
    const b = [0xf3, 0x1c, 3, ...Buffer.from(`Pat${String(i).padStart(5)}`), 0, 40, 0, 0, 0, 0, 0, 0, 95, 95, 77, 103, 127, 0, 127, 0, 127, 0, 8, 8, 8, 120, 7, 7, 3, 0, 0x19, 0, 0], t = [];
    for (let k = 0; k < 4; k++) { const at = 40 + t.length; b[11 + 2 * k] = at >> 8; b[12 + 2 * k] = at & 255; t.push(...Array.from({ length: 3 + R(20) }, () => [0xd0, R(128), R(128), 1 + R(127), 0xa0 | R(4), R(128)]).flat(), 0xf2); }
    return Uint8Array.from([...b, ...t, 0xf1]);
  };
  const set = S.emptySet(); for (const i of [0, 1, 5, 19]) set.songs[i] = song(i); for (const i of [0, 3, 49, 50, 51, 99]) set.patterns[i] = pattern(i);
  set.settings = Uint8Array.from([1, 1, 17, 0x45, 2, 0, 12, 36, 54, 5, 1, 3, 2, 0, 1, 0, 0, 4, 2, 1, 1]);
  return set;
}

for (const version of ['1a0', '170']) {
  const opt = { skip: T?.haveRom(version) ? false : 'no firmware image', timeout: 120000 };
  const used = (u) => u.w16(0xeda2);

  test(`QY20 ${version}: all songs, all patterns and all, into the unit and out again`, opt, () => {
    const set = random(5), u = new T.Qy20({ version });
    for (const [kind, page] of [['songs', 'song'], ['patterns', 'pattern'], ['all', 'song']]) {
      u.factory(); u.page(page); const [msg] = S.setDump(set, kind);
      assert.deepEqual([...u.midi(msg)], [], kind);
      if (kind === 'all') assert.equal(used(u), S.blocksUsed(set), 'its memory, as the page counts it');
      const out = split(u.dump(kind)), back = S.parseDump(out);
      assert.equal(out.length, 1); assert.equal(back.kind, kind);
      if (kind === 'patterns') assert.equal(hex(out[0]), hex(msg));
      else back.set.songs.forEach((s, i) => { const a = plain(s), b = plain(set.songs[i]); if (a) { delete a.pattern; delete b.pattern; } assert.deepEqual(a, b, `song ${i}`); }); // the song it shows goes to the start of its backing
      if (kind === 'all') { assert.deepEqual(plain(back.set.patterns), plain(set.patterns)); assert.deepEqual(back.set.settings, set.settings); }
    }
  });

  test(`QY20 ${version}: one song and one pattern, only into empty places`, opt, () => {
    const set = random(9), u = new T.Qy20({ version }); u.page('song');
    U.forget(); U.openMidi(Uint8Array.from(writeMidi({ name: 'Tune', tempo: 100, meters: [{ measure: 0, meter: 0x1c }], chords: [], tracks: [{ name: 'A', channel: 0, events: [{ tick: 0, note: 60, vel: 90, gate: 240 }], length: 3840 }] })), 'tune');
    const song = U.fileSong(); for (const m of S.songDump(song)) assert.deepEqual([...u.midi(m)], []);
    const back = S.parseDump(split(u.dump('song', 0))).song;
    assert.deepEqual(plain([back.name, back.tempo, back.volumes, back.tracks.filter((t) => t && t.length > 3)]), plain([song.name, song.tempo, song.volumes, song.tracks.filter(Boolean)]));
    const again = S.songDump(song).flatMap((m) => [...u.midi(m)]); assert.ok(again.length && again.every((e) => e === 13), `Data Exist: ${again}`);
    u.factory(); u.page('pattern'); u.ram[SHOWN] = 107; const [msg] = S.patternDump(set.patterns[3]);
    assert.deepEqual([...u.midi(msg)], []); assert.equal(hex(split(u.dump('pattern', 7))[0]), hex(msg));
    u.ram[SHOWN] = 5; assert.ok(u.midi(msg).includes(16), 'Preset Pattern');
  });

  test(`QY20 ${version}: all without settings leaves its settings, a damaged dump gives Check Sum`, opt, () => {
    const set = random(7), u = new T.Qy20({ version }); u.page('song'); u.midi(S.setDump(set, 'all')[0]);
    assert.deepEqual([...u.midi(S.setDump({ ...set, settings: null }, 'all')[0])], []);
    assert.deepEqual(S.parseDump(split(u.dump('all'))).set.settings, set.settings);
    const bad = Uint8Array.from(S.setDump(set, 'all')[0]); bad[60] ^= 1; assert.ok(u.midi(bad).includes(9));
  });
}

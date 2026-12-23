// The QY700's file formats (js/devices/defs/yamaha-qy700-files.js, -setup.js): built here, written, read back. What the unit's
// own operating system makes of such files is in tests/yamaha-qy700-emu.test.js. No real disk has been read yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as S from '../js/devices/defs/yamaha-qy700-setup.js';
import { phraseInfo, PHRASES, STARTS, CATEGORIES } from '../js/devices/defs/yamaha-qy700-phrases.js';

test('tracks: notes, controllers, programs, bends and tempo survive writing and reading', () => {
  const events = [
    { tick: 0, program: 12, flag: 0 }, { tick: 0, note: 60, vel: 100, gate: 100 }, { tick: 480, note: 64, vel: 90, gate: 5000 },
    { tick: 7000, ctl: 7, value: 33 }, { tick: 7001, note: 67, vel: 1, gate: 1 }, { tick: 7200, bend: -8192 }, { tick: 7201, bend: 8191 },
  ];
  const back = F.readTrack(F.writeTrack({ events, length: 480 * 16 }));
  assert.equal(back.length, 480 * 16);
  assert.equal(back.events.length, events.length);
  events.forEach((e, i) => { for (const [k, v] of Object.entries(e)) assert.equal(back.events[i][k], v, `event ${i} ${k}`); });
  const tempo = F.readTrack(F.writeTrack({ events: [{ tick: 0, tempo: 133.3 }, { tick: 1920, tempo: 87.5 }], length: 7680 }));
  assert.deepEqual(tempo.events.map((e) => [e.tick, e.tempo]), [[0, 133.3], [1920, 87.5]]);
});

test('meter, pattern and chord tracks; style sections; phrases', () => {
  const meters = { items: [{ measure: 0, meter: 0x1c }, { measure: 5, meter: F.meterByte({ num: 6, den: 8 }) }], measures: 9 };
  assert.deepEqual(F.readMeters(F.writeMeters(meters)).items, meters.items);
  assert.deepEqual(F.meterOf(0x2a), { num: 6, den: 8 });
  assert.equal(F.meterTicks(0x2a), 1440);
  const pats = F.readPatterns(F.writePatterns({ items: [{ measure: 0, style: 3, section: 2 }, { measure: 2, section: 4 }], measures: 4 }));
  assert.deepEqual(pats.items.map((x) => [x.measure, x.style ?? null, x.section]), [[0, 3, 2], [2, null, 4]]);
  const chords = [{ beat: 0, push: 0, root: 0, type: 0, bass: F.NO_BASS, bassType: F.NO_BASS_CHORD }, { beat: 9, push: 1, root: 9, type: 3, bass: 2, bassType: 6 }];
  assert.deepEqual(F.readChords(F.writeChords({ items: chords, beats: 16 })).items, chords);
  const tracks = Array.from({ length: 16 }, () => ({ items: [], measures: 0 }));
  tracks[0] = { measures: 4, items: [{ measure: 0, phrase: 0 }, { measure: 3, phrase: 1300 }] };
  tracks[2] = { measures: 4, items: [{ measure: 1, phrase: { user: 5 } }, { measure: 2, phrase: 'rest' }] };
  const back = F.readSection(F.writeSection({ tracks }));
  assert.deepEqual(back.tracks[0].items, tracks[0].items);
  assert.deepEqual(back.tracks[2].items, tracks[2].items);
});

test('setups: fields are read back as written, and no two overlap', () => {
  for (const [name, fields, size] of [['song', S.SONG_FIELDS, F.SONG_SETUP], ['style', S.STYLE_FIELDS, F.STYLE_SETUP]]) {
    const used = new Map();
    for (const [key, d] of Object.entries(fields)) for (let i = 0; i < d.n; i++) for (let b = 0; b < d.size; b++) {
      const at = d.at + i * d.step + b;
      assert.ok(at < size, `${name} ${key} inside the setup`);
      assert.ok(!used.has(at), `${name} ${key} and ${used.get(at)} at ${at.toString(16)}h`);
      used.set(at, key);
    }
    const setup = new Uint8Array(size);
    S.setField(setup, fields.name, 0, 'My name');
    assert.equal(S.getField(setup, fields.name), 'My name');
    S.setField(setup, fields.clockShift, 3, -42);
    assert.equal(S.getField(setup, fields.clockShift, 3), -42);
    S.setField(setup, fields.tempo, 0, 1204);
    assert.equal(S.getField(setup, fields.tempo), 1204);
    S.setField(setup, fields.quantize, 1, 99);
    assert.equal(S.getField(setup, fields.quantize, 1), 9, 'held to its range');
  }
});

test('the preset phrases: 3 876 names with code, length and meter', () => {
  assert.equal(PHRASES, 3876);
  assert.equal(STARTS.length, CATEGORIES.length * 3);
  assert.deepEqual(phraseInfo(0), { index: 0, category: 0, beat: 0, no: 1, code: 'Da 16 001', name: 'DA BreakBt 1', measures: 1, meter: 0x1c });
  assert.equal(phraseInfo(3875).code, 'SE 34 001');
  for (let i = 0; i < PHRASES; i += 97) assert.ok(phraseInfo(i).name && phraseInfo(i).meter, String(i));
});

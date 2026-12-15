// Kurzweil K2000 songs (queue row 31): the song object's layout, the EditSong pages' texts and the Standard MIDI File
// import / export, against what the OS 3.87J itself does. tools/k2000/songs.py ran the OS's SMF import (0x170742),
// its SMF export (0x1716DC) and the edit pages' value routine (0x15EDFA) in a 68000 emulator on crafted and random
// files and wrote tests/k2000-songs.vectors.json.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

import * as song from '../js/devices/kurzweil-k2000/model/song.js';
import { MASTER_DEFAULT } from '../js/devices/kurzweil-k2000/model/fwparams.js';
import { T } from '../js/devices/kurzweil-k2000/model/types.js';
import { MockK2000 } from '../js/devices/kurzweil-k2000/mock.js';
import { seedDemo } from '../js/devices/kurzweil-k2000/demo.js';
import { K2Client } from '../js/devices/kurzweil-k2000/client.js';
import { k2000Patch, objectKind } from '../js/devices/kurzweil-k2000/disk/mainlib.js';
import { kindLabel } from '../js/core/ui/mainlib.js';
import { installFakeDom, settle, answer, change, openDialog } from './helpers/fakedom.js';

const V = JSON.parse(fs.readFileSync(new URL('./k2000-songs.vectors.json', import.meta.url), 'utf8'));
const bytes = (b) => Uint8Array.from(typeof b === 'string' ? Buffer.from(b, 'hex') : zlib.inflateSync(Buffer.from(b.z, 'base64')));
const hex = (b) => Buffer.from(b).toString('hex');
const importsByLabel = new Map(V.imports.map((c) => [c.label, c]));
const songOf = (c) => (c.song.from ? bytes(importsByLabel.get(c.song.from).songs[0].data) : bytes(c.song.data));
const osLoaded = (c) => c.ok === 1 && !c.eof && c.songs.length === 1;

/** What a K2000 song should hold of a MIDI file: events at 768 per quarter note (sorted), the end, and facts. */
function readSmf(f) {
  const div = (f[12] << 8) | f[13];
  const ntr = (f[10] << 8) | f[11];
  const ev = [];
  let end = 0;
  const facts = { packets: false, escape: false, emptySysex: false, firstTempo: null, pow: null };
  let p = 14;
  for (let t = 0; t < ntr && p + 8 <= f.length; t++) {
    const len = (f[p + 4] << 24) | (f[p + 5] << 16) | (f[p + 6] << 8) | f[p + 7];
    let q = p + 8;
    const stop = Math.min(f.length, q + len);
    p = q + len;
    let cum = 0;
    let st = 0;
    const at = () => Math.floor((cum * 768) / div);
    const vlq = () => {
      let v = 0;
      for (;;) {
        const b = f[q++];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
    };
    while (q < stop) {
      cum += vlq();
      let b = f[q];
      if (b >= 0x80) q++;
      else b = st;
      if (b === 0xff) {
        const type = f[q++];
        const L = vlq();
        const d = f.slice(q, q + L);
        q += L;
        if (type === 0x2f) break;
        if (type === 0x51) {
          const e = { time: at(), text: `${at()} tempo ${hex(d)}` };
          if (!facts.firstTempo) facts.firstTempo = e;
          ev.push(e);
        }
        if (type === 0x58 && facts.pow === null) facts.pow = d[1];
      } else if (b === 0xf0 || b === 0xf7) {
        const t0 = at();
        let L = vlq();
        let body = [...f.slice(q, q + L)];
        q += L;
        if (b === 0xf0) {
          while (body[body.length - 1] !== 0xf7) {
            facts.packets = true;
            cum += vlq();
            q++;
            L = vlq();
            body.push(...f.slice(q, q + L));
            q += L;
          }
          body.pop();
          if (!body.length) facts.emptySysex = true;
        } else {
          // an escape: the song keeps what it carries, without a leading F0 and a trailing F7, when it is all data
          facts.escape = true;
          if (body[body.length - 1] === 0xf7) body.pop();
          if (body[0] === 0xf0) body.shift();
          if (body.some((x) => x >= 0x80)) body = [];
        }
        if (body.length) ev.push({ time: t0, text: `${t0} sysex ${hex(body)}` });
      } else {
        st = b;
        const n = [0xc0, 0xd0].includes(b & 0xf0) ? 1 : 2;
        ev.push({ time: at(), text: `${at()} ${b.toString(16)} ${hex(f.slice(q, q + n))}` });
        q += n;
      }
    }
    end = Math.max(end, at());
  }
  return { ev, end, facts };
}

/** The same of a K2000 song, from its own event stream. */
function readSong(data) {
  const ev = [];
  let end = null;
  for (const e of song.songEvents(data)) {
    if (e.status === 0xff && e.type === 0x2f) end = e.time;
    else if (e.status === 0xff) ev.push(`${e.time} tempo ${hex(e.data)}`);
    else if (e.status === 0xf0) ev.push(`${e.time} sysex ${hex(e.data)}`);
    else ev.push(`${e.time} ${e.status.toString(16)} ${hex(e.data)}`);
  }
  return { ev: ev.sort(), end };
}

test('K2000 songs: the constants are the OS\'s', () => {
  assert.equal(hex(song.NEW_SONG), V.newSong, 'the ROM NewSong');
  assert.equal(V.master, MASTER_DEFAULT.slice(0, V.master.length), 'the ROM Master table is the default one');
  const d = song.decodeSong(song.NEW_SONG);
  assert.equal(d.tempo, 120);
  assert.equal(d.steps.length, 1);
  assert.equal(hex(song.encodeSong(d)), V.newSong);
});

test('K2000 songs: every song the OS wrote decodes and encodes back', () => {
  let n = 0;
  for (const c of V.imports) {
    for (const s of c.songs) {
      const data = bytes(s.data);
      const d = song.decodeSong(data);
      assert.ok(d.common, `${c.label}: the arrangement is found`);
      assert.equal(hex(song.encodeSong(d)), hex(data), c.label);
      n++;
    }
  }
  assert.ok(n > 100);
});

test('K2000 songs: the EditSong COMMON and ARRANGE texts are the OS\'s', () => {
  // the song the texts ran on: NewSong with three arrangement steps; RAM songs 96, 97 and 98 (IDs 200-202)
  const base = [...song.NEW_SONG.slice(0, 42)];
  base[14] = 3;
  const data0 = Uint8Array.from([...base, ...[0, 1, 2].flatMap(() => [...song.NEW_SONG.slice(42, 52)]), 0, 0x3e]);
  const names = { 1: { name: 'NewSong', inRam: false }, 200: { name: 'Other Song', inRam: true }, 201: { name: '', inRam: true }, 202: { name: 'Edited', inRam: true } };
  const lookup = (id) => names[id] || null;
  const G7 = { 0: 'tempo', 1: 'timeSigNum', 40: 'timeSigDen', 2: 'effectChan', 3: 'chainTo', 20: 'startStep', 21: 'tempoControl', 22: 'triggerChan', 23: 'triggerCtl' };
  const G4A = { 1: 'song', 18: 'xpose', 19: 'times', 20: 'mode', 21: 'loKey', 22: 'hiKey', 23: 'latch', 24: 'velTrk' };
  const byKey = (list, k) => list.find((f) => f.key === k);
  let n = 0;
  for (const tv of V.texts) {
    const data = Uint8Array.from(data0);
    for (const [off, v] of tv.writes) data[off] = v;
    let text;
    if (tv.group === 7 && G7[tv.item]) {
      const f = byKey(song.COMMON_FIELDS, G7[tv.item]);
      text = song.fieldText(f, song.readField(data, f), lookup);
    } else if (tv.group === 7 && tv.item >= 4 && tv.item <= 19) {
      const f = byKey(song.TRACK_FIELDS, 'drumTrack');
      const track = tv.item - 3;
      text = song.fieldText(f, song.readField(data, f, { track }), lookup, track);
    } else if (tv.group === 7 && tv.item >= 24 && tv.item <= 39) {
      const f = byKey(song.TRACK_FIELDS, 'trackDest');
      const track = tv.item - 23;
      text = song.fieldText(f, song.readField(data, f, { track }), lookup, track);
    } else if (tv.group === 0x4a && G4A[tv.item]) {
      const f = byKey(song.STEP_FIELDS, G4A[tv.item]);
      text = song.fieldText(f, song.readField(data, f, { step: tv.step }), lookup);
    } else if (tv.group === 0x4a && tv.item >= 2 && tv.item <= 17) {
      const t = tv.item - 1;
      text = song.fieldText({ p: song.muteParam(t) }, song.readMute(data, tv.step, t));
    } else if (tv.group === 0x4a && tv.item === 0) {
      text = String(tv.step);
    } else assert.fail(`no field for group ${tv.group} item ${tv.item}`);
    assert.equal(text, tv.text.replace(/ +$/, ''), `group ${tv.group} item ${tv.item} step ${tv.step} ${JSON.stringify(tv.writes)}`);
    n++;
  }
  assert.ok(n > 2000);
});

test('K2000 songs: writing a value changes only its bits', () => {
  const data = Uint8Array.from(song.NEW_SONG);
  const c = song.commonOffset(data);
  const f = (list, k) => list.find((x) => x.key === k);
  song.writeField(data, f(song.STEP_FIELDS, 'latch'), 1);
  song.writeField(data, f(song.STEP_FIELDS, 'mode'), 0);
  assert.equal(data[c + 32 + 6], 0b110, 'Mode off, Latch on, VelTrk kept on');
  song.writeField(data, f(song.TRACK_FIELDS, 'drumTrack'), 1, { track: 10 });
  assert.equal(data[c + 6], 0b10, 'DrumTrack of track 10: +6 bit 1');
  song.writeField(data, f(song.TRACK_FIELDS, 'trackDest'), 3, { track: 6 });
  assert.equal(data[c + 30], 0b1100, 'TrackDest of track 6: +30 bits 2-3');
  song.writeField(data, f(song.TRACK_FIELDS, 'channel'), 9, { track: 3 });
  assert.equal(data[c + 8 + 2], 9);
  song.writeMute(data, 1, 16, 1);
  assert.equal(data[c + 32 + 8], 0x80);
  song.writeField(data, f(song.COMMON_FIELDS, 'tempo'), 300);
  assert.equal(data[1], 255, 'the page\'s tempo range is 1-255');
  const patch = song.writeField(data, f(song.STEP_FIELDS, 'xpose'), -12);
  assert.equal(data[c + 32 + 4], 0xf4);
  assert.equal(patch.bytes ? patch.bytes.length : 1, 1);
});

test('K2000 songs: the import made exact is the OS\'s, byte for byte', () => {
  let n = 0;
  for (const c of V.imports) {
    const file = bytes(c.smf);
    if (osLoaded(c)) {
      const r = song.importSmf(file, { name: c.name, exact: true });
      assert.equal(hex(r.data), hex(bytes(c.songs[0].data)), c.label);
      assert.equal(r.name, c.songs[0].name, `${c.label}: the name`);
      const warned = c.messages.some(([kind, m]) => kind === 'warning' && /too large/.test(m));
      assert.equal(!!r.warning, warned, `${c.label}: the warning`);
      n++;
    } else if (c.ok === 1 && c.eof) {
      // the OS reads a track header past the file's end; the editor stops there
      const r = song.importSmf(file, { name: c.name, exact: true });
      assert.ok(r.notes.some((x) => /does not hold/.test(x)), c.label);
    } else {
      // the OS refused it (format 2, a chunk that is not a track) or loops for ever (an empty SysEx packet)
      assert.throws(() => song.importSmf(file, { name: c.name, exact: true }), song.ImportError, c.label);
    }
  }
  assert.ok(n > 130, `${n} files`);
});

test('K2000 songs: the import keeps every event at its time, and is the OS\'s song wherever the OS gets it right', () => {
  let same = 0;
  let checked = 0;
  for (const c of V.imports) {
    const file = bytes(c.smf);
    let r;
    try {
      r = song.importSmf(file, { name: c.name });
    } catch (e) {
      // refused: the OS's refusals and times past 28 bits (the OS wraps them)
      assert.ok(e instanceof song.ImportError, c.label);
      assert.ok(c.ok !== 1 || /large deltas/.test(c.label), `${c.label}: ${e.message}`);
      continue;
    }
    if (r.warning || r.notes.some((x) => /does not hold/.test(x))) continue;
    checked++;
    const want = readSmf(file);
    const got = readSong(r.data);
    // the song's tempo is the one at time 0; later ones stay events
    const base = want.ev.find((e) => e.text.includes('tempo') && e.time === 0);
    const wantEv = want.ev.filter((e) => e !== base).map((e) => e.text).sort();
    assert.deepEqual(got.ev, wantEv, `${c.label}: the events`);
    assert.equal(got.end, want.end, `${c.label}: the end`);
    if (!osLoaded(c)) continue;
    // the OS's song is right when it holds the same events and end, and none of its mistakes applies
    const os = bytes(c.songs[0].data);
    const osEv = readSong(os);
    const f = want.facts;
    const osRight = osEv.ev.join('|') === wantEv.join('|') && osEv.end === want.end && !f.packets && !f.escape &&
      !f.emptySysex && (!f.firstTempo || f.firstTempo.time === 0) && (f.pow === null || f.pow <= 4);
    if (osRight) {
      assert.equal(hex(r.data), hex(os), `${c.label}: the OS's song`);
      assert.equal(r.name, c.songs[0].name, `${c.label}: the name`);
      same++;
    }
  }
  assert.ok(checked > 130, `${checked} files`);
  assert.ok(same >= 35, `${same} songs as the OS's`);
});

test('K2000 songs: two tracks on one channel stay whole (the OS copies its F8 marker as data)', () => {
  const c = importsByLabel.get('two tracks, one channel, events at the same time');
  const r = song.importSmf(bytes(c.smf), { name: c.name });
  assert.deepEqual(readSong(r.data).ev, readSmf(bytes(c.smf)).ev.map((e) => e.text).sort());
  assert.notEqual(hex(r.data), hex(bytes(c.songs[0].data)));
  // an empty SysEx packet: the OS loops for ever; here the message is empty, and left out
  const empty = song.importSmf(bytes(importsByLabel.get('an empty sysex packet (the OS reads past it)').smf));
  assert.ok(empty.notes.some((x) => /without data/.test(x)));
  const large = importsByLabel.get('too large for one song');
  const big = song.importSmf(bytes(large.smf), { name: 'Big' });
  assert.ok(big.warning);
  assert.ok(big.data.length <= bytes(large.songs[0].data).length, 'no larger than the OS\'s song');
});

test('K2000 songs: the export made exact is the OS\'s, byte for byte', () => {
  let n = 0;
  for (const c of V.exports) {
    const data = songOf(c);
    const ram = new Map(c.ram.map((o) => [o.id, o.name]));
    const ctx = {
      program: (id) => (ram.has(id) ? { name: ram.get(id), inRam: true, drum: false } : song.romProgramInfo(id)),
      master: Uint8Array.from(Buffer.from(V.master, 'hex')),
    };
    const run = () => song.exportSmf({ data, name: c.song.name }, c.type, ctx, { exact: true });
    if (c.ok === 1 && !c.overrun) {
      assert.equal(hex(run()), typeof c.smf === 'string' ? c.smf : hex(bytes(c.smf)), `${c.label} type ${c.type}`);
      n++;
    } else {
      // the OS stops (a stored F7, a song without a name) or reads past the song's end
      assert.throws(run, song.ExportError, `${c.label} type ${c.type}`);
    }
  }
  assert.ok(n > 250, `${n} exports`);
});

test('K2000 songs: the export is the OS\'s, but keeps times past 32767 ticks', () => {
  let n = 0;
  for (const c of V.exports) {
    const data = songOf(c);
    let exact;
    try {
      exact = song.exportSmf({ data, name: c.song.name }, c.type, {}, { exact: true });
    } catch {
      continue;
    }
    const plain = song.exportSmf({ data, name: c.song.name }, c.type);
    const ev = song.songEvents(data);
    const long = ev.some((e, i) => e.time - (i ? ev[i - 1].time + (ev[i - 1].gaps || 0) : 0) > 32767);
    const gaps = ev.some((e) => e.gaps);
    if (!long && !gaps) {
      assert.equal(hex(plain), hex(exact), `${c.label} type ${c.type}`);
      n++;
    } else {
      // the OS keeps the low 16 bits of each time gap (NewSong ends 24576000 ticks on: the OS writes 0x8000 less),
      // and counts the last gap of each SysEx packet twice
      const events = (f) => readSmf(f).ev.map((e) => e.text).filter((x) => !x.includes('tempo')).sort();
      const own = readSong(data);
      assert.deepEqual(events(plain), own.ev.filter((x) => !x.includes('tempo')), `${c.label} type ${c.type}`);
      assert.equal(readSmf(plain).end, own.end, `${c.label} type ${c.type}: the end`);
      if (long) assert.notEqual(readSmf(exact).end, own.end);
    }
  }
  assert.ok(n > 80, `${n} exports as the OS's`);
});

test('K2000 songs: an imported file exports and imports back to the same song', () => {
  for (const c of V.imports.filter((x) => x.label.startsWith('random')).slice(0, 60)) {
    let r;
    try {
      r = song.importSmf(bytes(c.smf), { name: c.name || 'Song' });
    } catch {
      continue;
    }
    if (r.warning) continue;
    const name = r.name || 'Song';
    const smf = song.exportSmf({ data: r.data, name }, 0);
    const again = song.importSmf(smf, { name });
    assert.deepEqual(readSong(again.data).ev, readSong(r.data).ev, c.label);
    assert.equal(song.decodeSong(again.data).tempo, song.decodeSong(r.data).tempo, c.label);
  }
});

test('K2000 songs: the export names each channel track after its program, as the OS does', () => {
  const c = V.exports.find((x) => x.label === 'channel track names' && x.type === 1);
  const smf = song.exportSmf({ data: songOf(c), name: 'Names' }, 1, {
    program: (id) => (id === 201 ? { name: 'RAM Prog', inRam: true, drum: false } : song.romProgramInfo(id)),
  });
  const names = [];
  for (let i = 0; i + 4 < smf.length; i++) {
    if (smf[i] === 0xff && smf[i + 1] === 0x03) {
      names.push(Buffer.from(smf.slice(i + 3, i + 3 + smf[i + 2] - 1)).toString('latin1'));
    }
  }
  assert.ok(names.includes('Names'));
  assert.ok(names.includes('Pipes 1'), 'bank 1 program 7: program 107');
  assert.ok(names.includes('bank  2 prog  0'), 'a program the K2000 does not hold');
  assert.ok(names.includes('RAM Prog'), 'a RAM program');
  assert.ok(names.some((x) => /^3 /.test(x)), 'an invalid bank: the Master table\'s program on the channel');
});

test('K2000 songs: a Head Library kind of their own, with their settings by name', () => {
  const p = k2000Patch({ id: 'kurzweil-k2000', maker: 'Kurzweil', model: 'K2000' }, {
    name: 'NewSong', kind: objectKind(T.SONG), objs: [{ type: T.SONG, id: 1, name: 'NewSong', data: song.NEW_SONG }],
  });
  assert.equal(p.kind, 'song');
  assert.equal(kindLabel('song'), 'Song');
  assert.equal(p.settings.Common.Tempo, '120');
  assert.equal(p.settings.Common.TimeSig, '4/4');
  assert.equal(p.settings.Arrangement['Step 1'], '0 None, 0ST, 1x, Next, keys Off-Off');
});

// ------------------------------------------------------------------ the Songs page on the software K2000
let restoreDom;
before(() => { restoreDom = installFakeDom(); });
after(() => restoreDom());

function fakeApp(k2) {
  const client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 1500 });
  const errors = [];
  return {
    client, connected: true, online: true, errors, names: new Map(), memory: { programFreeK: 700, sampleFreeK: 0 },
    rememberInfo() {}, refreshMemory() {}, nav() {},
    error: (e) => errors.push(e),
    on: () => () => {},
    host: { entry: { id: 'kurzweil-k2000', maker: 'Kurzweil', model: 'K2000' }, shell: {} },
  };
}
const waitFor = async (pred, ms = 4000) => { for (let t = 0; t < ms && !pred(); t += 20) await new Promise((r) => setTimeout(r, 20)); return pred(); };
const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];

test('K2000 songs page: the list, the settings edited live, a step added and written, the tracks', async () => {
  const { songsView } = await import('../js/devices/kurzweil-k2000/views/songs.js');
  const k2 = new MockK2000();
  seedDemo(k2);
  const app = fakeApp(k2);
  const root = document.createElement('div');
  songsView(root, app, { id: 200 });
  assert.ok(await waitFor(() => root.textContent.includes('Arrangement')), 'the song open');
  const picker = root.findAll((e) => e.tagName === 'SELECT')[0];
  const groups = picker.findAll((e) => e.tagName === 'OPTGROUP').map((g) => [g.attributes.label, g.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent)]);
  assert.deepEqual(groups, [['RAM', ['200*Demo Song']], ['ROM', ['1 NewSong']]]);
  // the tracks: bass, chords and drums on channels 2, 3 and 10
  const rows = root.findAll((e) => e.tagName === 'TR' && !e.classList.contains('muted'));
  assert.ok(rows.some((r) => r.textContent.startsWith('2') && r.textContent.includes('program 21')), 'track 2');
  // the tempo, typed: a LOAD of the tempo's byte
  const tempo = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'number')[0];
  assert.equal(String(tempo.value), '120');
  change(tempo, '96');
  assert.ok(await waitFor(() => k2.get(T.SONG, 200).data[1] === 96), 'the K2000 has the tempo');
  // a mute: the step's bits
  const mute = root.findAll((e) => e.tagName === 'BUTTON' && e.classList.contains('k2-mute'))[9];
  mute.click();
  const muted = () => { const d = k2.get(T.SONG, 200).data; return d[song.commonOffset(d) + 32 + 8]; };
  assert.ok(await waitFor(() => muted() === 0x02), `track 10 muted in step 1 (${muted()})`);
  // a step added: written whole
  button(root, 'Add step').click();
  await settle(5);
  button(root, 'Write').click();
  assert.ok(await waitFor(() => !!openDialog()), 'the Write dialog');
  await answer('Write');
  assert.ok(await waitFor(() => song.decodeSong(k2.get(T.SONG, 200).data).steps.length === 2), 'two steps on the K2000');
  assert.equal(app.errors.length, 0, app.errors.map((e) => e.message).join());
  await waitFor(() => !app.client.pending);
  await settle(10);
  app.client.dispose();
});

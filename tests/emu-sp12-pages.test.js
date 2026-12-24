// E-mu SP-12 / SP-1200: the MidiDisk page (js/devices/defs/emu-mididisk-page.js) in a fake DOM. The drive answers in
// the MIDI input's event, the disks are kept (the library; in memory for the demo), a save by the unit lands on the
// disk in the drive, the format question is a visible dialog, and the content before a change can be put back.
// The sounds of a sound disk go out as WAV files in one ZIP file, and a disk is made from WAV files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, change, answer, openDialog, byText } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { midiDiskPage, stationOf, imageOf, MAX_BLOCKS } = await import('../js/devices/defs/emu-mididisk-page.js');
const { library } = await import('../js/core/library.js');
const { LoopbackTransport } = await import('../js/core/midi/loopback.js');
const { CMD, BLOCK, frame, describeDisk } = await import('../js/devices/defs/emu-mididisk.js');
const { StandInUnit, makeSounds, makeSequences } = await import('../js/devices/defs/emu-mididisk-unit.js');
const sp12 = (await import('../js/devices/defs/emu-sp12.js')).default;
const sp1200 = (await import('../js/devices/defs/emu-sp1200.js')).default;

const tone = (n) => Array.from({ length: n }, (_, i) => (i * 29) & 0xfff);
const cards = (root) => root.findAll((e) => e.classList?.contains('card')).map((c) => c.findAll((x) => x.tagName === 'H2')[0]?.textContent);
const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
const wait = async (cond, ms = 4000) => { for (let t = 0; t < ms; t += 10) { if (cond()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; };

/** A device context as the page needs it. demo: the loopback transport with the definition's stand-in unit. */
function makeG(def, id, demo) {
  const g = new Emitter();
  const entry = { id, model: id === 'emu-sp12' ? 'SP-12' : 'SP-1200', sysex: '18' };
  const errors = [];
  if (demo) Object.assign(g, { transport: new LoopbackTransport(entry, def) });
  else { const tr = new Emitter(); tr.sent = []; tr.send = (b) => { tr.sent.push(Uint8Array.from(b)); tr.onSend?.(Uint8Array.from(b)); }; g.transport = tr; }
  Object.assign(g, { def, entry, demo, error: (e) => errors.push(e), errors });
  return g;
}

test('demo: the page, a save by the stand-in unit, the format question, Put back', async () => {
  const g = makeG(sp12, 'emu-sp12', true), root = document.createElement('div');
  const page = midiDiskPage(root, g, 'sp12');
  const st = stationOf(g);
  await st.ready; await settle(2);
  assert.deepEqual(cards(root), ['Drive', 'On this disk', 'On the unit', 'Stand-in unit (demo)']);
  assert.equal(st.disk?.name, 'Demo disk'); assert.match(root.textContent, /Empty\. 0 blocks\./);
  assert.match(root.textContent, /Ready\. Start a function on the unit\./);
  assert.ok(button(root, 'Save as file').disabled, 'no file export of made-up data in the demo');
  assert.deepEqual((await library.list('emu-mididisk')).length, 0, 'the demo keeps its disks out of the library');
  // the unit's panel text: the ten functions with their numbers
  for (const n of ['30', '36', '39']) assert.ok(root.findAll((e) => e.tagName === 'TD' && e.textContent === n).length, `function ${n} is listed`);

  // "Save sounds (32)" on the stand-in unit
  button(root, 'Save sounds (32)').click();
  assert.ok(await wait(() => /The stand-in unit shows: Complete/.test(root.textContent)), 'the unit ends with Complete');
  await settle(40);
  assert.equal(describeDisk(st.disk.bytes).summary, 'Sounds: 2 sounds, 15000 samples');
  assert.match(root.textContent, /Sounds: 2 sounds, 15000 samples\. 94 blocks\./);
  assert.ok(byText(root, 'td', 'User 1') && byText(root, 'td', 'User 2'), 'the sounds are listed');
  const saved = st.disk.bytes;

  // Format (30): the dialog, and nothing happens before the answer
  button(root, 'Format (30)').click();
  assert.ok(await wait(() => !!openDialog()), 'the question opens');
  const dlg = openDialog();
  assert.equal(dlg.attributes.label, 'Format the disk'); assert.match(dlg.textContent, /The unit asks to format "Demo disk"/); assert.match(dlg.textContent, /It holds: sounds: 2 sounds/);
  await settle(60);
  assert.equal(st.disk.bytes, saved, 'the disk is untouched while the question is open');
  assert.ok(g.transport.sim.unit.busy, 'and the unit waits');
  assert.match(root.textContent, /Waiting for your answer\./);
  await answer('Do not format');
  assert.ok(await wait(() => /The stand-in unit shows: Data Read Error/.test(root.textContent)));
  assert.equal(st.disk.bytes, saved);
  button(root, 'Format (30)').click();
  assert.ok(await wait(() => !!openDialog()));
  await answer('Format');
  assert.ok(await wait(() => /The stand-in unit shows: Complete/.test(root.textContent)));
  await settle(40);
  assert.equal(st.disk.bytes.length, 0); assert.match(root.textContent, /Empty\. 0 blocks\./);

  // Put back: the content before the format
  assert.ok(!button(root, 'Put back').disabled);
  button(root, 'Put back').click();
  await answer('Put back');
  assert.equal(st.disk.bytes, saved); assert.match(root.textContent, /Sounds: 2 sounds, 15000 samples\. 94 blocks\./);

  // the unit gives up while a question is open: the dialog closes by itself
  button(root, 'Format (30)').click();
  assert.ok(await wait(() => !!openDialog()));
  button(root, 'NO').click();
  assert.ok(await wait(() => !openDialog()), 'the question is taken back');
  assert.equal(st.disk.bytes, saved);
  assert.deepEqual(g.errors, []);
  page.destroy(); g.emit('destroyed');
});

test('a unit on MIDI: answered inside the input event; its save lands on the stored disk; protect; files', async () => {
  for (const e of await library.list('emu-mididisk')) await library.remove(e.id);
  const g = makeG(sp12, 'emu-sp12', false), tr = g.transport;
  await sp12.restore(g); // the drive opens with the device, before any page
  const st = stationOf(g);
  assert.equal(st.disk, null, 'no disk is in the drive at first');
  tr.emit('sysex', frame(CMD.STATUS));
  assert.deepEqual(tr.sent.map((m) => Array.from(m)), [[0xf0, 0x18, 1, 0x40, 0xf7]], 'the status went out before the event returned: no disk');
  const root = document.createElement('div');
  const page = midiDiskPage(root, g, 'sp12');
  await settle(2);
  assert.deepEqual(cards(root), ['Drive', 'On this disk', 'On the unit']); assert.match(root.textContent, /No disk in the drive\./);

  // a new disk, kept in the library
  button(root, 'New disk').click();
  await answer('Make');
  assert.equal(st.disk?.name, 'Disk');
  let kept = await library.list('emu-mididisk');
  assert.deepEqual(kept.map((e) => [e.name, e.kind, e.bytes.length]), [['Disk', 'mididisk', 0]]);

  // a stand-in unit on the cable saves its sounds
  const memory = { sequences: makeSequences([{ number: 4, bytes: [0, 1] }]), sounds: makeSounds([{ number: 24, samples: tone(5000) }, { number: 31, samples: tone(2000), part: 1 }]) };
  const unit = new StandInUnit({ memory, send: (m) => queueMicrotask(() => tr.emit('sysex', m)) });
  tr.onSend = (b) => queueMicrotask(() => unit.receive(b));
  unit.press('save-sounds');
  assert.ok(await wait(() => unit.result === 'Complete'));
  await settle(40);
  kept = await library.list('emu-mididisk');
  assert.deepEqual(Array.from(kept[0].bytes), Array.from(memory.sounds), 'the stored disk is the unit\'s file');
  assert.equal(kept[0].before.length, 0, 'with what it held before');
  assert.ok(byText(root, 'td', 'User 8'), 'the page lists the sounds');
  assert.match(root.textContent, /Saved: sounds: 2 sounds, 7000 samples/);

  // protected: the unit is told so, and its save changes nothing
  const box = root.findAll((e) => e.tagName === 'INPUT' && e.attributes.type === 'checkbox')[0];
  change(box, true); await settle(4);
  unit.press('save-sequences');
  assert.ok(await wait(() => unit.result === 'Write Protected'));
  assert.equal(tr.sent.filter((m) => m.length === 5 && m[3] === 0x43).length, 1, 'the status says: protected');
  assert.deepEqual(Array.from((await library.list('emu-mididisk'))[0].bytes), Array.from(memory.sounds));
  change(box, false); await settle(4);

  // the SP-1200 shares the shelf: the same disk is there
  const g2 = makeG(sp1200, 'emu-sp1200', false), root2 = document.createElement('div');
  const page2 = midiDiskPage(root2, g2, 'sp1200');
  await stationOf(g2).ready; await settle(2);
  assert.ok(root2.findAll((e) => e.tagName === 'OPTION').some((o) => /^Disk \(sounds: 2 sounds/.test(o.textContent)), 'its disk list has the SP-12\'s disk');
  assert.match(root2.textContent, /1 = Cassette 2 = MidiDisk/); assert.match(root2.textContent, /MakeDsk/);
  page2.destroy(); g2.emit('destroyed');

  // delete asks first
  button(root, 'Delete').click();
  assert.match(openDialog().textContent, /Deletes "Disk" from the app/);
  await answer('Cancel');
  assert.equal((await library.list('emu-mididisk')).length, 1);
  button(root, 'Delete').click();
  await answer('Delete');
  assert.equal((await library.list('emu-mididisk')).length, 0); assert.equal(st.disk, null);

  // the device closes: the app answers no more
  page.destroy(); g.emit('destroyed');
  tr.sent.length = 0; tr.emit('sysex', frame(CMD.STATUS));
  assert.equal(tr.sent.length, 0);
  assert.deepEqual(g.errors, []);
});

test('sounds as WAV files: the list, one ZIP file out, a disk made from files, refusals', async () => {
  for (const e of await library.list('emu-mididisk')) await library.remove(e.id);
  const { readZip } = await import('../js/core/disk/zip.js');
  const { BytesSource } = await import('../js/core/disk/source.js');
  const { writeWav } = await import('../js/core/wav.js');
  // what the page gives to the browser, and what it shows as messages
  const toasts = document.createElement('div'), made = [], blobs = [];
  const keep = { get: document.getElementById, create: document.createElement, url: URL.createObjectURL, timer: globalThis.setTimeout };
  document.getElementById = (id) => (id === 'toasts' ? toasts : null);
  document.createElement = (t) => { const e = keep.create(t); made.push(e); return e; };
  URL.createObjectURL = (b) => { blobs.push(b); return 'blob:test'; };
  globalThis.setTimeout = (fn, ms, ...a) => { const t = keep.timer(fn, ms, ...a); if (ms >= 1000) t.unref?.(); return t; };
  const said = () => toasts.textContent;
  const pick = async (root, files) => {
    made.length = 0;
    button(root, 'Make a disk from WAV files').click();
    const inp = made.filter((e) => e.tagName === 'INPUT').pop();
    assert.ok(inp, 'the file choice opens');
    inp.files = files.map((f) => ({ name: f.name, arrayBuffer: async () => f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength) }));
    change(inp, '');
    await settle(30);
  };
  try {
    const g = makeG(sp12, 'emu-sp12', false);
    await sp12.restore(g);
    const st = stationOf(g), root = document.createElement('div');
    const page = midiDiskPage(root, g, 'sp12');
    await st.ready; await settle(2);
    assert.ok(!button(root, 'Make a disk from WAV files').disabled, 'a disk can be made with no disk in the drive');
    assert.equal(button(root, 'Save sounds as WAV'), undefined, 'nothing to save as WAV yet');
    const wav = (n, seed) => new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => ((i * seed) % 4096 - 2048) * 16)], 26040));

    // an SP-12 needs one of its own sound disks to start from
    await pick(root, [{ name: 'kick.wav', bytes: wav(2000, 7) }]);
    assert.match(said(), /Put a sound disk of this unit in the drive first\./);
    assert.equal((await library.list('emu-mididisk')).length, 0, 'nothing was made');

    // a sound disk in the drive: its sounds with their place, length and loop
    const bytes = makeSounds([{ number: 24, samples: tone(5000) }, { number: 31, samples: tone(2000), part: 1 }]);
    bytes[0x8f + 240 + 6] = 0xa0; bytes[0x8f + 240 + 7] = 0x0f; bytes[0x8f + 240 + 8] = ~990 & 0xff; bytes[0x8f + 240 + 9] = (~990 >> 8) & 0xff; // User 1 loops its last 990 samples
    const d = await st.create('Kit', bytes); st.insert(d.id); await settle(4);
    const cells = (tag) => root.findAll((e) => e.tagName === 'TABLE')[0].findAll((e) => e.tagName === 'TR').map((r) => r.findAll((e) => e.tagName === tag).map((e) => e.textContent)).filter((r) => r.length);
    assert.deepEqual(cells('TH'), [['Sound', 'Samples', 'Seconds', 'Memory part', 'Loop']]);
    assert.deepEqual(cells('TD'), [['User 1', '5000', '0.19', '1', '990'], ['User 8', '2000', '0.08', '2', '-']]);
    assert.match(root.textContent, /Memory used: 0\.19 s of 2\.51 s in part 1, 0\.08 s of 2\.51 s in part 2\./);
    assert.match(root.textContent, /This disk has no settings for the unit's own 24 sounds\./, 'the stand-in\'s disk has none: the SP-12 page says what that means');

    // Save sounds as WAV: one ZIP file
    const before = st.disk.bytes;
    button(root, 'Save sounds as WAV').click(); await settle(4);
    const link = made.filter((e) => e.tagName === 'A').pop();
    assert.equal(link.attributes.download ?? link.download, 'Kit-sounds.zip');
    assert.match(said(), /Saved 2 sounds as WAV in one ZIP file\. Keep sounds\.json with the WAV files: it makes the same disk again\./);
    const zip = new Uint8Array(await blobs.at(-1).arrayBuffer());
    assert.deepEqual((await readZip(new BytesSource(zip, 'a.zip'))).entries.map((e) => e.name), ['User 1.wav', 'User 8.wav', 'sounds.json']);
    assert.equal(st.disk.bytes, before, 'the disk itself is as it was'); assert.deepEqual(Array.from(before), Array.from(bytes));

    // the ZIP file back: a new disk with the same bytes, put into the drive; the first one stays
    await pick(root, [{ name: 'Kit-sounds.zip', bytes: zip }]);
    assert.match(said(), /Made "Kit 2": the same disk as the one the files came from\./);
    let kept = await library.list('emu-mididisk');
    assert.deepEqual(kept.map((e) => e.name).sort(), ['Kit', 'Kit 2']);
    assert.deepEqual(Array.from(kept.find((e) => e.name === 'Kit 2').bytes), Array.from(bytes));
    assert.equal(st.disk.name, 'Kit 2');

    // other WAV files: new sounds, with the disk in the drive as the start
    await pick(root, [{ name: 'snare.wav', bytes: wav(3000, 11) }, { name: 'kick.wav', bytes: wav(2000, 7) }]);
    assert.match(said(), /Made "Sounds from WAV": 2 sounds\. Memory used: 0\.19 s of 2\.51 s in part 1, 0\.00 s of 2\.51 s in part 2\./);
    assert.equal(st.disk.name, 'Sounds from WAV');
    assert.deepEqual(cells('TD'), [['User 1', '2016', '0.08', '1', '-'], ['User 2', '3016', '0.12', '1', '-']]);

    // too many files: a message, no disk
    await pick(root, Array.from({ length: 9 }, (_, i) => ({ name: `s${i}.wav`, bytes: wav(100, i + 3) })));
    assert.match(said(), /A disk holds 8 user sounds\. 9 files were selected\./);
    assert.equal((await library.list('emu-mididisk')).length, 3);
    assert.deepEqual(g.errors, []);
    page.destroy(); g.emit('destroyed');

    // the SP-1200 page: a disk from nothing, and no line about an SP-12's own sounds
    for (const e of await library.list('emu-mididisk')) await library.remove(e.id);
    const g2 = makeG(sp1200, 'emu-sp1200', false), root2 = document.createElement('div');
    const page2 = midiDiskPage(root2, g2, 'sp1200');
    await stationOf(g2).ready; await settle(2);
    await pick(root2, [{ name: 'kick.wav', bytes: wav(2000, 7) }]);
    assert.equal(stationOf(g2).disk?.name, 'Sounds from WAV');
    assert.match(root2.textContent, /Sounds: 1 sound, 2016 samples/);
    assert.doesNotMatch(root2.textContent, /own 24 sounds/);
    page2.destroy(); g2.emit('destroyed');

    // the demo: no WAV export of made-up data
    const g3 = makeG(sp12, 'emu-sp12', true), root3 = document.createElement('div');
    const page3 = midiDiskPage(root3, g3, 'sp12');
    await stationOf(g3).ready; await settle(2);
    button(root3, 'Save sounds (32)').click();
    assert.ok(await wait(() => /The stand-in unit shows: Complete/.test(root3.textContent)));
    await settle(40);
    assert.ok(button(root3, 'Save sounds as WAV').disabled, 'off in the demo');
    assert.doesNotMatch(root3.textContent, /own 24 sounds/);
    page3.destroy(); g3.emit('destroyed');
  } finally {
    document.getElementById = keep.get; document.createElement = keep.create; URL.createObjectURL = keep.url; globalThis.setTimeout = keep.timer;
  }
});

test('a file as a disk image: whole blocks, a size limit', () => {
  assert.equal(imageOf(new Uint8Array(BLOCK * 3)).length, BLOCK * 3);
  assert.equal(imageOf(new Uint8Array(BLOCK * 3 + 1)).length, BLOCK * 4);
  assert.throws(() => imageOf(new Uint8Array(0)), /empty/);
  assert.throws(() => imageOf(new Uint8Array(MAX_BLOCKS * BLOCK + 1)), /too large/);
});

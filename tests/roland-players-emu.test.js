// Roland MT-120 and SD-35 on their own main programs (tools/roland/players/board.mjs): what these pass on to the sound part. The program of the
// sound part itself is in no archive. Skipped without the images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const at = new URL('../tools/roland/players/board.mjs', import.meta.url);
const B = fs.existsSync(at) ? await import(at) : null, ready = !!B && B.haveRom('mt120') && B.haveRom('sd35'), skip = ready ? false : 'needs tools/roland/players and the ROM images';
const { default: MT } = await import('../js/devices/defs/roland-mt120.js'), { default: SD, GS } = await import('../js/devices/defs/roland-sd35.js'), { UNITS, TONES } = await import('../js/devices/defs/roland-sc-data.js');
const { rq1 } = await import('../js/core/midi/roland.js');
const ctx = { deviceId: 0x10 }, hex = (b) => Buffer.from(b).toString('hex'), REQUEST = Array.from(rq1([0x42], 0x10, [0x40, 0, 4], 1)), RESET = GS.reset(ctx), NOTE = [0x95, 60, 64];
const whole = (def) => def.objects.flatMap((o) => o.sendAll.build(o.init(), ctx)).map((m) => Array.from(m));
const stream = (m, msgs, input) => { m.uart[0].out.length = 0; for (const x of msgs) { m.receive(x, input); m.run(x.length * 0.32 + 40); } m.run(1000); return hex(m.uart[0].out.filter((b) => b < 0xf8)); };

test('MT-120: whole sends reach the sound part byte for byte, a data request does not', { skip }, () => {
  const m = B.boot('mt120'); assert.match(m.text, /Sequencer.*Sound Module.*NEW SONG/s); assert.ok(hex(m.start).includes(hex(RESET))); // it resets the sound part itself at power on
  const msgs = whole(MT); assert.ok(stream(m, msgs, 1) === hex(msgs.flat()));
  assert.deepEqual(m.play(REQUEST), { sound: [], out: [] }); assert.equal(hex(m.play(RESET).sound), hex(RESET)); assert.deepEqual(m.play(NOTE).sound, NOTE);
});

test('MT-120: MIDI Out at 1-16CH keeps the messages from the sound part; Rx CH Conv moves the channels', { skip }, () => {
  assert.deepEqual(B.boot('mt120', { only1: false }).play(RESET).sound, []);
  const m = B.boot('mt120', { chConv: true }); assert.deepEqual(m.play(NOTE).sound, []); assert.equal(hex(m.play(RESET).sound), hex(RESET));
});

test('MT-120: the tone and kit table of its display is the editor\'s', { skip }, () => {
  const rom = B.readRom('mt120'), text = (a) => rom.toString('latin1', a, a + 12).trimEnd(), tones = new Map();
  for (let a = 0x26ee2; rom[a] !== 0xff; a += 14) tones.set(`${rom[a]}/${rom[a + 1]}`, text(a + 2));
  const list = TONES[UNITS.sc50.tones].flatMap((x, pc) => x.map(([bank, n]) => [`${pc}/${bank}`, n])); assert.equal(tones.size, list.length);
  for (const [k, n] of list) assert.ok(tones.get(k) === n || (n === 'Elec Perc.' && tones.get(k) === 'Elec Perc 1'), `${k} ${n}: ${tones.get(k)}`);
  UNITS.sc50.kits.forEach(([, n], i) => assert.equal(text(0x26e58 + 14 * i).toUpperCase(), n));
});

test('SD-35: both MIDI inputs pass whole sends and data requests on', { skip }, () => {
  for (const input of [0, 1]) {
    const m = B.boot('sd35'), msgs = whole(SD); if (input) msgs.splice(8); assert.ok(stream(m, msgs, input) === hex(msgs.flat()), `input ${input + 1}`);
    for (const r of [REQUEST, ...SD.requests.map((x) => Array.from(x.bytes(ctx)))]) assert.equal(hex(m.play(r, input).sound), hex(r));
  }
});

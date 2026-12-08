// Sequential Circuits Prophet VS (js/devices/defs/sequential-prophet-vs.js): the 82-byte program against the v1.2
// ROM's width table (0x48F6), the SysEx messages of its parser (0x4A54), the NRPN scaling of its data slider (0x3A44),
// the factory bank, the name, the translator, the simulator and the dump. The OS itself is checked in an emulator by
// tools/sequential/vs_check.py (Python, Unicorn): re/sequential/prophet-vs/check.json.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, {
  WIDTHS, PARAMS, ROUTES, PROGRAM_SIZE, NAME_CHARS, getField, setField, requestFrame, programFrame, decodeProgram, isProgram, isBank,
  bankPrograms, nrpnValue, liveMessages, nameOf, setName, initProgram, SOURCES,
} from '../js/devices/defs/sequential-prophet-vs.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const ROM = 're/sequential/prophet-vs/fw/vs12.bin';
const BANK = 're/sequential/prophet-vs/patches/vs_preset_patches.syx';
const P = (k) => PARAMS.find((p) => p.key === k);

test('Prophet VS program: the ROM\'s 116 field widths, MSB first, 647 bits in 82 bytes; 102 parameters and 49 routing switches', () => {
  if (fs.existsSync(ROM)) {
    const b = fs.readFileSync(ROM);
    const rom = [];
    for (let a = 0x48f6; b[a] < 0x80; a++) rom.push(b[a]);
    assert.deepEqual(WIDTHS, rom, 'the width table at 0x48F6');
  }
  assert.equal(WIDTHS.length, 116);
  assert.equal(WIDTHS.reduce((a, w) => a + w, 0), 647);
  assert.equal(PROGRAM_SIZE, 82);
  assert.equal(PARAMS.length, 102);
  assert.equal(ROUTES.length, 49);
  assert.deepEqual(SOURCES.map(([, d]) => d.length), [10, 10, 15, 5, 4, 2, 3]);
  const d = new Uint8Array(82);
  setField(d, 0, 1);
  assert.equal(d[0], 0x02, 'wave A: bits 0-6, MSB first');
  d.fill(0); P('splitPoint').set(d, 0x7f);
  assert.equal(getField(d, 60), 127);
  d.fill(0); P('pan1').set(d, -63);
  assert.equal(P('pan1').get(d), -63, 'pans are signed 7-bit');
  d.fill(0); ROUTES.find((r) => r.key === 'route0_0').set(d, 1);
  assert.equal(getField(d, 103), 1, 'LFO 1 -> FREQ A: bit 0 of the LFO 1 row');
});

test('Prophet VS messages: F0 01 00 pp F7 asks; F0 01 0A pp + 164 nibbles (each word high nibble first) + F7', () => {
  assert.deepEqual(requestFrame(42), [0xf0, 0x01, 0x00, 42, 0xf7]);
  const d = initProgram();
  d[0] = 0xab; d[1] = 0xcd;
  const f = programFrame(d, 7);
  assert.equal(f.length, 169);
  assert.deepEqual(f.slice(0, 8), [0xf0, 0x01, 0x0a, 7, 0x0a, 0x0b, 0x0c, 0x0d]);
  assert.ok(isProgram(f));
  assert.deepEqual(Array.from(decodeProgram(f).data), Array.from(d));
  assert.equal(nameOf(d), 'INIT    ');
  assert.match(def.describe(f), /program 07 INIT/);
});

test('Prophet VS factory bank: 100 programs in one message, the names the unit shows', { skip: !fs.existsSync(BANK) }, () => {
  const b = [...fs.readFileSync(BANK)];
  assert.ok(isBank(b));
  const progs = bankPrograms(b);
  assert.deepEqual(progs.slice(0, 6).map((d) => nameOf(d).trim()), ['ZENNY 1', 'CHOIR 1', 'PACBELL', 'VOLKANIK', 'STRING 1', 'FEEDBACK']);
  assert.equal(P('keyMode').get(progs[5]), 2, 'FEEDBACK is a double');
  assert.equal(P('linkProgram').get(progs[5]), 5);
  const items = def.libraryItems([b]);
  assert.equal(items.length, 100);
  assert.equal(items[1].name, 'CHOIR 1');
});

test('Prophet VS live edits: the NRPN value the OS\'s slider (floor(v * N / 256) - N / 2 when bipolar) turns into each value', () => {
  for (const p of PARAMS.filter((x) => x.nrpn)) {
    const { n, off } = p.nrpn;
    for (let x = off ? -off : 0; x <= n - 1 - off; x++) {
      const v = nrpnValue(x, n, off);
      assert.equal(Math.floor((v * n) / 256) - off, x, `${p.key} ${x}`);
    }
  }
  const d = initProgram();
  assert.deepEqual(liveMessages(P('cutoff'), 50, d, 2), [[0xb2, 98, 12], [0xb2, 99, 0], [0xb2, 38, 0], [0xb2, 6, 64]]);
  assert.deepEqual(liveMessages(ROUTES.find((r) => r.key === 'route2_4'), 1, d, 0), [[0xb0, 98, 0x24], [0xb0, 99, 1], [0xb0, 38, 0x40], [0xb0, 6, 127]], 'a routing switch: CC 99 = 1, CC 98 = source << 4 | destination');
  assert.equal(liveMessages(P('linkProgram'), 3, d, 0), null, 'Single mode: no link change (the OS would restart)');
  P('keyMode').set(d, 2);
  assert.ok(liveMessages(P('linkProgram'), 3, d, 0));
  assert.equal(liveMessages(P('splitPoint'), 60, d, 0), null, 'no NRPN for the split point');
  const out = def.objects[0].sendParam(P('glide'), 10, d, { channel: 0 });
  assert.deepEqual(out[0], [0xf0, 0x01, 0x7e, 0xf7], 'the MIDI options enable first');
});

test('Prophet VS name: eight characters of A-Z, 1-5 and space; the name box sends one NRPN per character', () => {
  assert.equal(NAME_CHARS, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ12345 ');
  const d = setName(initProgram(), 'vector 9');
  assert.equal(nameOf(d), 'VECTOR  ', '9 is not in the set: a space');
  const nf = def.objects[0].nameField;
  assert.equal(nf.length, 8);
  assert.equal(nf.send(d, { channel: 0 }).length, 32);
});

test('Prophet VS: ranges as the programs hold them, value texts from the display, the translator, the simulator and the dump', () => {
  assert.deepEqual([P('ampLevel3').min, P('ampLevel3').max], [0, 127]);
  assert.match(P('ampLevel3').help, /panel sets 0 to 99/);
  assert.equal(P('arpScan').options[7][1], '7 (shown as UP)');
  assert.equal(P('mixLoop').options[4][1], '0↔3');
  assert.equal(P('doubleDelay').format(64), '256 ms');
  assert.equal(P('splitPoint').format(60), 'C3');
  const obj = def.objects[0];
  const d = initProgram();
  P('cutoff').set(d, 33);
  assert.deepEqual(Array.from(obj.fromCommon(obj.toCommon(d), initProgram()).data), Array.from(d));
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 2);
  const sim = def.simulate();
  const r = sim.handle(Uint8Array.from(steps[0].bytes()));
  assert.ok(steps[0].accept(r[0]));
  assert.ok(steps[1].accept(sim.handle(Uint8Array.from(steps[1].bytes()))[0]));
  const send = obj.sendAll.build(d, { channel: 3 });
  assert.deepEqual([send[0].slice(0, 4), send[1]], [[0xf0, 0x01, 0x0a, 99], [0xc3, 99]]);
});

test('Prophet VS from the unit: its NRPN edits (98, 99, 38, 6) and program dumps follow in the editor', async () => {
  const { makeReceiver, programFrame: frame } = await import('../js/devices/defs/sequential-prophet-vs.js');
  const rx = makeReceiver();
  let d = initProgram();
  const feed = (msgs) => { for (const m of msgs) { const r = rx(m, d); if (r) d = r; } };
  for (const [k, v] of [['cutoff', 42], ['waveB', 100], ['fineA', 7]]) {
    feed(liveMessages(P(k), v, d, 0));
    assert.equal(P(k).get(d), v, k);
  }
  const route = ROUTES[3];
  feed(liveMessages(route, 1, d, 0));
  assert.equal(route.get(d), 1, 'a routing switch');
  const other = initProgram(); setName(other, 'DUMPED');
  feed([frame(other, 12)]);
  assert.equal(nameOf(d).trim(), 'DUMPED');
});

test('Prophet VS tools (Vector Surgeon\'s actions) and Vary', async () => {
  const { applyTool, TOOLS, varyBank, varyRange, VARY_PARAMS } = await import('../js/devices/defs/sequential-prophet-vs.js');
  const d = initProgram();
  P('ampLevel0').set(d, 50); P('fineB').set(d, 9);
  const adsr = applyTool('ampADSR', d).data;
  assert.deepEqual(['ampLevel0', 'ampLevel1', 'ampRate2', 'ampLevel2'].map((k) => P(k).get(adsr)), [0, 99, 0, 99]);
  assert.deepEqual(['fineA', 'fineB', 'fineC', 'fineD'].map((k) => P(k).get(applyTool('detune', d).data)), [0, 2, 4, 8]);
  for (const [id] of TOOLS) applyTool(id, d); // every tool's keys exist
  const bank = varyBank(d, [{ key: 'wave', way: 'romNumber' }, { key: 'cutoff', way: 'random', min: 10, max: 20 }, { key: 'fineD', way: 'copy', from: 'fineB' }, { key: 'resonance', way: 'set', value: 5 }], () => 0.999);
  assert.equal(bank.length, 100);
  assert.deepEqual(['waveA', 'waveB', 'waveC', 'waveD'].map((k) => P(k).get(bank[0])), [32, 32, 32, 32]);
  assert.equal(P('waveA').get(bank[99]), 127, 'the number + 32, at most 127');
  assert.equal(P('cutoff').get(bank[5]), 20);
  assert.equal(P('fineD').get(bank[5]), 9);
  assert.equal(P('resonance').get(bank[5]), 5);
  assert.ok(VARY_PARAMS.every((p) => varyRange(p)[0] <= varyRange(p)[1]));
});

test('Prophet VS user waves: 12-bit samples in the dump\'s layout, imports as Vector Surgeon makes them', async () => {
  const F = await import('../js/devices/defs/sequential-prophet-vs-format.js');
  const { parseAiff } = await import('../js/core/wav.js');
  const mem = new Uint8Array(F.WAVES_BYTES);
  const s = F.waveShape('saw');
  F.setWaveSamples(mem, 5, s);
  assert.deepEqual(Array.from(F.waveSamples(mem, 5)), Array.from(s));
  assert.deepEqual(Array.from(F.wavesOf(F.wavesFrame(mem))), Array.from(mem));
  const waves = 're/sequential/prophet-vs/patches/vs_keyboard_waves.syx';
  if (fs.existsSync(waves)) {
    const raw = new Uint8Array(fs.readFileSync(waves));
    const m = F.wavesOf(raw);
    for (let n = 0; n < 32; n++) F.setWaveSamples(m, n, F.waveSamples(m, n));
    assert.deepEqual(F.wavesFrame(m), Array.from(raw), 'the factory waves round-trip');
  }
  // a 600-sample sine as one cycle: 128 averages
  const c = F.cycleFrom(Float32Array.from({ length: 600 }, (_, i) => Math.sin((2 * Math.PI * i) / 600)));
  assert.ok(c[32] > 2000 && c[96] < -2000 && Math.abs(c[0]) < 120);
  assert.equal(F.rawCycle(new Uint8Array(128).fill(128))[0], 0, '8-bit raw files are unsigned');
  assert.deepEqual(Array.from(F.waveEdit('reverse', F.waveEdit('reverse', s))), Array.from(s));
  // AIFF: 16-bit big-endian at 44100 Hz
  const n = 64, buf = new ArrayBuffer(12 + 26 + 16 + 2 * n), v = new DataView(buf);
  const put = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  put(0, 'FORM'); v.setUint32(4, buf.byteLength - 8); put(8, 'AIFF');
  put(12, 'COMM'); v.setUint32(16, 18); v.setUint16(20, 1); v.setUint32(22, n); v.setUint16(26, 16); v.setUint16(28, 0x400e); v.setUint32(30, 0xac440000); v.setUint32(34, 0);
  put(38, 'SSND'); v.setUint32(42, 8 + 2 * n); v.setUint32(46, 0); v.setUint32(50, 0);
  for (let i = 0; i < n; i++) v.setInt16(54 + 2 * i, i < n / 2 ? 16384 : -16384);
  const a = parseAiff(buf);
  assert.equal(a.sampleRate, 44100);
  assert.equal(a.frames, n);
  assert.equal(a.channels[0][0], 0.5);
  assert.equal(a.channels[0][n - 1], -0.5);
});

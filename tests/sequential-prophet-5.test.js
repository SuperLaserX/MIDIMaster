// Sequential Circuits Prophet-5 Rev 3: the 24-byte program (every bit named once), the MIDI kit's messages (with and
// without F7, the factory files' framing), SCI's A41 example, the cassette codec (both ways, a bank, a wrong checksum,
// slower tapes), the translator, the Branch / Head Library hooks, the Tape page, and (when the OS image is in re/) the
// whole check against the Rev 3.0 OS V8.1 in its emulator (tools/sequential/check_p5.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { installFakeDom, settle } from './helpers/fakedom.js';
import def, * as P from '../js/devices/defs/sequential-prophet-5.js';
import * as T from '../js/devices/defs/sequential-prophet-5-tape.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { resampleLinear } from '../js/core/wav.js';

const ROM = 're/sequential/prophet-5/work/p5_v81.bin';
const prog = (seed) => { const d = new Uint8Array(24); let x = seed; for (let i = 0; i < 24; i++) { x = (x * 1103515245 + 12345) >>> 0; d[i] = (x >>> 16) & 0xff; } return d; };
// SCI's "System Exclusive Description": program A41 of the factory presets as the MIDI kit sends it (no F7)
const A41 = [0xf0, 0x01, 0x01, 0x18, 0x00, 0x08, 0, 0, 0, 0, 0, 0, 0x07, 0x09, 0x0e, 0x02, 0x09, 0x05, 0x0a, 0x06, 0x01, 0x03, 0x00, 0x08, 0, 0, 0x0e, 0x03, 0x08, 0x0f,
  0x09, 0x03, 0x00, 0x08, 0x03, 0x0c, 0x00, 0x00, 0x05, 0x05, 0x00, 0x08, 0x08, 0x05, 0x00, 0x00, 0x01, 0x0b, 0x0b, 0x01, 0x0e, 0x00];

test('program: 24 knobs (bits 0-6 of bytes 0-23), 22 switches and 2 kept bits (bit 7): every bit once', () => {
  const owner = new Map();
  for (const p of P.PARAMS) {
    const lo = p.shift || 0, n = p.bits;
    for (let b = lo; b < lo + n; b++) { const k = `${p.offset}.${b}`; assert.ok(!owner.has(k), `${k} twice (${owner.get(k)}, ${p.key})`); owner.set(k, p.key); }
  }
  assert.equal(owner.size, 24 * 8);
  assert.equal(P.PARAMS.filter((p) => p.control === 'knob').length, 24);
  assert.equal(P.PARAMS.filter((p) => p.control === 'switch').length, 22);
  assert.deepEqual(P.PARAMS.filter((p) => p.readOnly).map((p) => p.offset), [22, 23]);
  // memmap and the helpers agree
  const d = prog(5);
  for (const p of P.PARAMS) assert.equal(readParam(d, p), P.get(d, p.key), p.key);
  const e = new Uint8Array(24);
  writeParam(e, P.BY_KEY.get('cutoff'), 100); writeParam(e, P.BY_KEY.get('sawB'), 1);
  assert.deepEqual([e[8], e[3]], [100, 0x80]);
  assert.ok(P.PARAMS.every((p) => p.group && p.label));
});

test('labels: A11-C58 (file, bank, program) and the panel\'s bank-program', () => {
  assert.deepEqual([0, 7, 8, 39, 40, 119].map(P.programLabel), ['A11', 'A18', 'A21', 'A58', 'B11', 'C58']);
  assert.deepEqual([0, 24, 47].map(P.panelLabel), ['1-1', '4-1', '1-8']);
});

test('frequency knobs: half the value in semitones up to 48; Lo Freq the value up to 108', () => {
  assert.deepEqual([0, 1, 2, 96, 97, 127].map((v) => P.freqSemis(v)), [0, 0, 1, 48, 48, 48]);
  assert.deepEqual([0, 50, 108, 127].map((v) => P.freqSemis(v, true)), [0, 50, 108, 108]);
  const d = P.initProgram();
  const fb = P.BY_KEY.get('freqB');
  assert.equal(fb.dynamic(d).format(40), '20 st');
  P.set(d, 'loFreqB', 1);
  assert.equal(fb.dynamic(d).format(40), '40 (Lo)');
});

test('messages: request, dump with F7, OS 10.5 dumps without F7, the factory files\' F0-closed framing', () => {
  assert.deepEqual(P.requestFrame(83), [0xf0, 0x01, 0x00, 83, 0xf7]);
  const d = prog(9);
  const f = P.programFrame(d, 77);
  assert.equal(f.length, 53);
  assert.ok(P.isProgram(f) && P.isProgram(f.slice(0, 52)));
  assert.ok(!P.isProgram([...f.slice(0, 52), 0x00]), 'a 53rd byte that is not F7');
  assert.deepEqual(P.decodeProgram(f), { pp: 77, data: d });
  assert.ok(!P.isProgram(P.programFrame(d, 120)));
  // back to back without F7, each closed by the next F0 (factory set files), and one with F7
  const blob = [...P.programFrame(d, 0).slice(0, 52), 0xf0, ...P.programFrame(prog(2), 1).slice(0, 52), 0xf0, ...P.programFrame(prog(3), 2)];
  const list = P.splitDumps(blob);
  assert.deepEqual(list.map((x) => x.pp), [0, 1, 2]);
  assert.deepEqual(list[2].data, prog(3));
});

test('SCI\'s A41 example decodes to the values its table lists', () => {
  const { pp, data } = P.decodeProgram(A41);
  assert.equal(pp, 24);
  assert.equal(P.programLabel(pp), 'A41');
  const want = { pulseA: 1, triB: 1, ampAtk: 23, ampDec: 46, ampSus: 89, ampRel: 106, cutoff: 49, pmodPwA: 1, pwB: 62, lfoTri: 1, mixA: 120, pwA: 57, filtKbd: 1, reso: 67, release: 1, lfoFreq: 85, wmodPwA: 1, pmodOscB: 88, loFreqB: 1, freqA: 49, freqB: 27, fineB: 14, sawA: 0, unison: 0, noise: 0 };
  for (const [k, v] of Object.entries(want)) assert.equal(P.get(data, k), v, k);
});

test('tape: leader, start bit, bytes MSB first, the sum; 13 changes a 1, 4 a 0', () => {
  const bytes = Uint8Array.from([0x80, 0x01]);
  const bits = T.tapeBits(bytes);
  assert.equal(bits.length, T.LEADER_BITS + 1 + 24);
  assert.equal(bits.slice(0, T.LEADER_BITS).every((b) => b === 1), true);
  assert.equal(bits[T.LEADER_BITS], 0);
  assert.deepEqual([...bits.slice(T.LEADER_BITS + 1)], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1]); // 80, 01, sum 81
  const e = T.edgeTimes(bytes);
  const ones = bits.reduce((a, b) => a + b, 0);
  assert.equal(e.length, ones * 13 + (bits.length - ones) * 4);
  assert.ok(Math.abs(e[1] - e[0] - 586 / T.CLOCK) < 1e-12);
});

test('tape: the editor\'s audio reads back (40 programs at 44.1 and 22.05 kHz, a bank, a tape 3 % slow)', () => {
  const mem = new Uint8Array(960);
  for (let i = 0; i < 960; i++) mem[i] = (i * 151 + 7) & 0xff;
  for (const rate of [44100, 22050]) {
    const r = T.decodeTape(T.tapeAudio(mem, { rate }), rate);
    assert.ok(r.ok && r.length === 960 && r.bytes.every((x, i) => x === mem[i]), `at ${rate}`);
  }
  const bank = mem.slice(192 * 2, 192 * 3);
  const rb = T.decodeTape(T.tapeAudio(bank, { start: 0x0c00 + 384 }), 44100);
  assert.ok(rb.ok && rb.length === 192);
  // a slow tape: the same audio played 3 % longer
  const a = T.tapeAudio(mem.slice(0, 192), { rate: 44100 });
  const slow = resampleLinear(a, 44100, 44100 * 1.03);
  const rs = T.decodeTape(slow, 44100);
  assert.ok(rs && rs.ok && rs.length === 192, 'a 3 % slow tape');
  // the WAV file: 16-bit mono at 44.1 kHz
  const wav = new DataView(T.tapeWav(Uint8Array.from([1, 2, 3, 4])));
  assert.deepEqual([wav.getUint16(22, true), wav.getUint32(24, true), wav.getUint16(34, true)], [1, 44100, 16]);
});

test('tape: a corrupted byte fails the checksum', () => {
  const bytes = Uint8Array.from([0x10, 0x20, 0x30]);
  const e = Array.from(T.edgeTimes(bytes));
  // the first data bit of byte 0 (0x10: bit 7 = 0, 4 changes) becomes a 1: 9 more changes inside its cell
  const first = 13 * T.LEADER_BITS + 4; // the leader's ones, the start bit's 4
  const t0 = e[first];
  const add = Array.from({ length: 12 }, (_, k) => t0 + ((k + 1) * 586) / T.CLOCK).filter((t) => !e.includes(t));
  const changed = Float64Array.from([...e, ...add].sort((x, y) => x - y));
  const r = T.decodeEdges(changed, { speed: 1 });
  assert.equal(r.bytes[0], 0x90);
  assert.equal(r.ok, false);
});

test('translator: exact within the family; a common patch to a program', () => {
  const d = prog(21);
  const c = def.objects[0].toCommon(d);
  assert.equal(c.kind, 'patch');
  const back = def.objects[0].fromCommon(c, P.initProgram());
  assert.deepEqual(back.data, d);
  const generic = { kind: 'patch', voice: { mode: 'unison', portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'saw', level: 1, coarse: 0 }, { wave: 'pulse', pulseWidth: 0.25, level: 0.5, coarse: 12 }, { wave: 'noise', level: 0.2 }],
    filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, keyTrack: 1, envDepth: 0.6, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.3 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 1, release: 0.4 } },
    lfo: [{ wave: 'square', rate: 0.3, targets: { pitch: true } }] };
  const { data, report } = def.objects[0].fromCommon(generic, P.initProgram());
  const g = (k) => P.get(data, k);
  assert.deepEqual([g('sawA'), g('pulseB'), g('sawB'), g('freqA'), g('freqB'), g('unison'), g('filtKbd'), g('lfoSqr'), g('lfoTri'), g('wmodFreqA')], [1, 1, 0, 48, 72, 1, 1, 1, 0, 1]);
  assert.equal(g('pwB'), 32);
  assert.equal(g('noise'), 25);
  assert.ok(report.mapped.length > 5);
});

test('Branch / Head Library hooks: recognise, requests, items from a blob of dumps without F7', () => {
  const d = prog(4);
  assert.ok(def.recognise(P.programFrame(d, 5)));
  assert.ok(def.recognise(A41));
  assert.ok(def.isRequest(P.requestFrame(3)) && !def.isRequest(P.programFrame(d, 3)));
  assert.ok(def.isOwn(P.requestFrame(3)) && def.isOwn(A41));
  assert.match(def.describe(A41), /program A41/);
  const items = def.libraryItems([Uint8Array.from([...A41, 0xf0, ...P.programFrame(d, 80)])]);
  assert.deepEqual(items.map((i) => i.label), ['Program A41', 'Program C11']);
  assert.ok(items.every((i) => i.object === 'program' && P.isProgram(i.msgs[0]) && i.msgs[0].length === 53));
  assert.deepEqual(def.objects[0].fromSyx([A41]), P.decodeProgram(A41).data);
});

test('slots, Send, the complete dump (120 programs, files B and C optional) and demo mode', async () => {
  const o = def.objects[0];
  assert.equal(o.slots.slotLabel(2, 39), 'C58');
  assert.deepEqual(o.slots.store(1, 3, {}, prog(1)).slice(0, 4), [0xf0, 0x01, 0x01, 43]);
  assert.deepEqual(o.slots.recall(1, 3, { channel: 2 }), [0xc2, 3]);
  const sent = o.sendAll.build(prog(1), { channel: 0 });
  assert.equal(sent[0][3], 39);
  assert.deepEqual(sent[1], [0xc0, 39]);
  assert.equal(def.fullDump.length, 120);
  assert.equal(def.fullDump.filter((s) => s.optional).length, 80);
  assert.deepEqual(def.fullDump.filter((s) => s.entry).map((s) => s.entry), ['File A', 'File B', 'File C']);
  const sim = def.simulate();
  const [reply] = sim.handle(P.requestFrame(50));
  assert.ok(P.isProgram(reply) && reply[3] === 50);
  sim.handle(P.programFrame(prog(8), 50));
  assert.deepEqual(P.decodeProgram(sim.handle(P.requestFrame(50))[0]).data, prog(8));
  let got = null;
  const api = { request: async (bytes, match, decode) => { const [r] = sim.handle(bytes); assert.ok(match(r)); return (got = decode(r)); } };
  await o.slots.fetch(api, 1, 10);
  assert.deepEqual(got, prog(8));
});

test('Tape page: the three files, the programs and the tape and file buttons', async () => {
  const restore = installFakeDom();
  try {
    const { tapePage } = await import('../js/devices/defs/sequential-prophet-5-tape-page.js');
    const g = { def, entry: { id: 'sequential-prophet5', model: 'Prophet-5' }, objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, error: (e) => { throw e; }, nav: () => {} };
    const root = document.createElement('div');
    tapePage(root, g);
    await settle();
    assert.ok(root.textContent.includes('File A (0)'));
    assert.ok(root.textContent.includes('A58'));
    assert.ok(root.textContent.includes('Load recording (WAV)'));
  } finally { restore(); }
});

test('the OS in the emulator: every check as the OS (when the OS image is in re/)', { skip: !fs.existsSync(ROM), timeout: 600000 }, () => {
  const r = spawnSync(process.execPath, ['tools/sequential/check_p5.mjs', '--quick'], { encoding: 'utf8' });
  assert.match(r.stdout, /checks: all as the OS/, r.stdout.slice(-2000));
});

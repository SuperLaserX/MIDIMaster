// Sonicware ELZ_1 (sonicware-elz1*.js): the memory and pattern files, the settings, the notes, waves and the translator. The round trip over the
// blocks of its own system runs only where the work files are; no names or values of them are kept here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T, waveData } from '../js/devices/defs/sonicware-elz1.js';
import * as D from '../js/devices/defs/sonicware-elz1-data.js';
import * as F from '../js/devices/defs/sonicware-elz1-file.js';
import * as N from '../js/devices/defs/sonicware-elz1-notes.js';
import { toCommon, fromCommon, nearest } from '../js/devices/defs/sonicware-elz1-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { readAudio, wavBytes } from '../js/core/sample/file.js';

const { memory, pattern } = T, by = (k) => memory.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) }), shown = (d, group) => memory.params.filter((p) => p.group === group && !look(p, d).hidden);
const upTo = (n) => [...Array(n).keys()], same = (a, b, why) => assert.deepEqual([...a], [...b], why), tag = (b, at) => String.fromCharCode(...b.subarray(at, at + 4)), u32 = (b, at) => new DataView(b.buffer, b.byteOffset).getInt32(at, true);
const chunkAt = (b, t) => { for (let at = 12; at < b.length; at += u32(b, at + 4)) if (tag(b, at) === t) return at; return -1; };
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
/** Everything the page shows, set by chance. */
function shake(d, r) { for (const p of memory.params) { if (look(p, d).hidden) continue; const o = look(p, d).options; writeParam(d, p, o ? o[r(o.length)][0] : p.min + r(p.max - p.min + 1)); } return d; }

test('a memory file: tag, size, number of parts, every part in the order of the unit', () => {
  const d = F.initMemory('Abcde'), b = F.writeMemory(d), tags = []; assert.equal(tag(b, 0), 'LZ1M'); assert.equal(u32(b, 4), b.length); for (let at = 12; at < b.length; at += u32(b, at + 4)) tags.push(tag(b, at));
  assert.deepEqual(tags, ['PTNM', 'OSCR', 'OSCM', 'EVLP', 'FLTR', 'FLTM', 'EDRV', 'EMOD', 'EDLY', 'ERVB', 'ARPG', 'VCMD', 'PSTG']); assert.equal(u32(b, 8), tags.length); assert.equal(u32(b, 24), 5); assert.equal(b.length % 4, 0); same(F.readMemory(b), d);
  for (const e of D.ORDER.osc) { F.setType(d, 'osc', e); const w = D.wavesOf(d, F.value), x = F.writeMemory(d), at = chunkAt(x, 'WVMD'); assert.equal(at < 0 ? 0 : u32(x, at + 12), w); const m = chunkAt(x, 'OSCM'); assert.equal(u32(x, m + 8), e === 8 || e === 5 ? -1 : 0); if (e === 8 || e === 5) assert.equal(u32(x, m + 12), e === 8 ? 4 : 3); same(F.writeMemory(F.readMemory(x)), x, String(e)); }
});
test('every setting at every type goes to the file and back', () => {
  for (const seed of upTo(60)) { const d = shake(F.initMemory(), dice(seed + 1)), b = F.writeMemory(d), back = F.readMemory(b); same(F.writeMemory(back), b); for (const p of memory.params) if (!look(p, d).hidden) assert.equal(readParam(back, p), readParam(d, p), p.key); }
});
test('only the settings of the chosen types are shown', () => {
  const d = F.initMemory(); assert.deepEqual(shown(d, 'Engine').map((p) => p.label), ['Engine', 'Wave', 'Duty']); assert.equal(shown(d, 'Wave 1').length, 0); assert.deepEqual(shown(d, 'Modulation 1'), []);
  writeParam(d, by('osc.type'), 8); assert.equal(upTo(4).every((i) => shown(d, `Operator ${i + 1}`).length === 4), true); assert.equal(shown(d, 'Modulation').length, 0); assert.equal(shown(d, 'Modulation 4').length, 1);
  writeParam(d, by('m2.type'), 1); assert.equal(look(by('m2.1.0'), d).options.length, 17); writeParam(d, by('osc.type'), 5); assert.equal(shown(d, 'Modulation 3').length, 1); assert.equal(shown(d, 'Modulation 4').length, 0); assert.equal(F.typeOf(d, 'm2'), 0);
  writeParam(d, by('osc.type'), 4); assert.equal(shown(d, 'Wave 3').length, 32); writeParam(d, by('osc.4.2'), -1); assert.equal(shown(d, 'Wave 3').length, 0); assert.equal(shown(d, 'Modulation').length, 1);
  writeParam(d, by('filter.type'), 6); writeParam(d, by('fmod.type'), 2); assert.deepEqual(look(by('fmod.2.0'), d).options.map((o) => o[1]), ['Frequency', 'Band width', 'Gain', 'Pre gain']);
  for (const [t, info] of [[0, 'keys'], [2, 'times']]) { F.setType(d, 'env', t); const spec = memory.groupInfo.Envelope.envelope([], d); assert.ok(spec[info]); for (const k of Object.values(spec.keys ?? spec.times)) assert.ok(!look(by(k), d).hidden, k); }
});
test('older files have fewer values: they stay so until one of the newer is changed', () => {
  const d = F.initMemory(); F.setType(d, 'mod', 1); const b = F.writeMemory(d), at = chunkAt(b, 'OSCM'), cut = new Uint8Array(b.length - 16); cut.set(b.subarray(0, at + 36)); cut.set(b.subarray(at + 52), at + 36);
  const v = new DataView(cut.buffer); v.setInt32(4, cut.length, true); v.setInt32(at + 4, 36, true); v.setInt32(at + 12, 5, true);
  const old = F.readMemory(cut); assert.equal(readParam(old, by('mod.1.8')), 1); same(F.writeMemory(old), cut); writeParam(old, by('mod.1.4'), 77); assert.equal(F.writeMemory(old).length, cut.length); writeParam(old, by('mod.1.5'), 3); assert.equal(F.writeMemory(old).length, b.length);
});
test('files that are damaged, unknown or from another unit are refused', () => {
  const b = F.writeMemory(F.initMemory('X')), bad = (fn, why) => { const x = Uint8Array.from(b); fn(x, new DataView(x.buffer)); assert.throws(() => F.openFile(x), why); };
  assert.throws(() => F.openFile(b.subarray(0, 100)), /damaged/); bad((x) => { x.set([0x4c, 0x32, 0x32, 0x4d]); }, /play or core/); bad((x) => { x[12] = 0x51; }, /not known/); bad((x, v) => v.setInt32(16, 7, true), /damaged/); bad((x, v) => v.setInt32(8, 9, true), /missing/); bad((x, v) => v.setInt32(chunkAt(x, 'OSCR') + 8, 40, true), /not known/); assert.throws(() => F.openFile(new Uint8Array(40)), /No memory/);
});
test('a backup is searched for its memories and patterns', async () => {
  const a = F.writeMemory(F.initMemory('One')), p = F.writePattern(F.initPattern('Two')), z = new Uint8Array(37), all = Uint8Array.from([...z, ...a, ...z, ...p, ...a, 1, 2, 3]), got = F.openFile(all); assert.equal(got.memories.length, 2); assert.equal(got.patterns.length, 1);
  assert.deepEqual(def.files[0].identify(all, 'b.ebk'), { name: 'b', notes: '2 memories, 1 pattern' }); assert.equal(def.files[0].patches(all).length, 2); assert.equal(def.files[0].identify(z, 'x'), null);
  const put = {}, api = { g: { setObjectData: (k, d) => { put[k] = d; } }, pickFiles: async () => [{ name: 'b.ebk', arrayBuffer: async () => all.buffer }], form: async (_t, f) => { assert.equal(f[0].options.length, 3); return { i: '2' }; }, toast() {} }; await T.openFile(api, 'memory'); assert.equal(F.nameOf(put.pattern), 'Two');
});
test('names: 15 characters', () => { const d = F.initMemory(); memory.nameField.set(d, 'Abcdefghij klmnopqr'); assert.equal(memory.name(F.readMemory(F.writeMemory(d))), 'Abcdefghij klmn'); });
test('patterns: file, long notes, places', () => {
  const d = F.initPattern('P'); const b = F.writePattern(d); assert.equal(tag(b, 0), 'E1SQ'); same(F.readPattern(b), d); F.putNote(d, 0, 2, { note: 60, vel: 90, tie: true }); F.putNote(d, 1, 2, { note: 60, vel: 40, tie: false }); F.putNote(d, 3, 0, { note: 64, vel: 100 });
  const p = N.toPattern(d); assert.equal(p.ppq, 96); assert.deepEqual(p.events.map((e) => [e.tick, e.note, e.gate, e.vel]), [[0, 60, 36, 90], [72, 64, 12, 100]]); same(N.fromPattern(d, p), d, 'nothing moves by itself');
  p.events.push({ part: 'x', tick: 0, note: 67, vel: 80, gate: 24 }); let n = N.fromPattern(d, p); assert.deepEqual(F.noteAt(n, 0, 0), { note: 67, vel: 80, tie: false }); assert.deepEqual(F.noteAt(n, 0, 2), { note: 60, vel: 90, tie: true });
  assert.throws(() => N.fromPattern(d, { ...p, events: upTo(7).map((i) => ({ tick: 0, note: 40 + i, vel: 1, gate: 9 })) }), /six notes/); n = N.fromPattern(d, { ...p, length: 24 }); assert.equal(F.field(n, 'length'), 1); assert.deepEqual(F.noteAt(n, 3, 0).note, 64, 'steps after the end stay'); assert.equal(F.noteAt(n, 0, 2).tie, false);
  const r = dice(7), full = F.initPattern(); F.setField(full, 'length', 64); for (const s of upTo(64)) for (const v of upTo(6)) if (r(3)) F.putNote(full, s, v, { note: 30 + v * 12 + r(11), vel: 1 + r(127) }); same(N.fromPattern(full, N.toPattern(full)), full); same(F.readPattern(F.writePattern(full)), full);
});
test('waves: the page, the Wavetables page and WAV files agree', async () => {
  const d = F.initMemory(); F.setType(d, 'osc', 11); const g = { objectData: { memory: d }, setObjectData(k, x) { g.objectData[k] = x; } }, hook = T.wavetables; assert.equal(hook.slots(g).length, 2); assert.deepEqual(hook.slots({ objectData: {} }), []);
  F.wave(d, 1).set(upTo(32).map((i) => i * 8 - 128)); const t = await hook.read(g, 1); await hook.send(g, t, 0); same(F.wave(g.objectData.memory, 0), F.wave(d, 1)); assert.equal(readParam(g.objectData.memory, by('w1.1')), -128);
  const w = readAudio(T.waveFile(F.wave(d, 1))); assert.deepEqual([w.rate, w.bits, w.channels.length, w.channels[0].length], [48000, 8, 1, 32]); same(T.toWave(w.channels[0]), F.wave(d, 1));
});
test('recordings: 16-bit, 48 kHz, mono, five seconds', async () => {
  const file = (o) => { const b = wavBytes(o); return new File([b], 'x.wav'); }, x = Float32Array.from({ length: 1000 }, (_, i) => Math.round(Math.sin(i / 9) * 9000) / 32768), a = await waveData(file({ channels: [x], rate: 48000, bits: 16 })); same(readAudio(a.bytes).channels[0], x); assert.equal(a.cut, false);
  const long = await waveData(file({ channels: [new Float32Array(300000), new Float32Array(300000)], rate: 44100, bits: 16 })), s = readAudio(long.bytes); assert.deepEqual([long.cut, s.rate, s.channels.length, s.channels[0].length], [true, 48000, 1, 240000]);
});
test('translator: the own memory comes back whole, others get valid settings', () => {
  for (const seed of upTo(40)) { const d = shake(F.initMemory('T'), dice(seed + 90)), c = toCommon(d); same(fromCommon(JSON.parse(JSON.stringify(c))).data, d); const { extra, ...bare } = c, r = fromCommon(bare); same(F.readMemory(F.writeMemory(r.data)), r.data); for (const p of memory.params) { const q = look(p, r.data); if (q.hidden) continue; const v = readParam(r.data, p); assert.ok(q.options ? q.options.some(([o, t]) => o === v && !/^Other/.test(t)) : v >= p.min && v <= p.max, `${p.key} ${v}`); } }
  const c = { kind: 'patch', name: 'Lead', voice: { mode: 'mono', octave: 1, portamento: { on: true, time: 0.5 } }, osc: [{ wave: 'square', coarse: -12, pulseWidth: 0.25 }, { wave: 'saw' }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.4, envDepth: 0.6, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, amp: { level: 0.8, env: { attack: 0.1, decay: 0.4, sustain: 0.6, release: 0.2 } }, pitch: { lfo1: 0.2 }, lfo: [{ wave: 'triangle', rate: 0.5 }], effects: { chorus: { type: 'chorus', level: 0.4 }, reverb: { type: 'Hall', level: 0.3 } } };
  const { data: d, report: r } = fromCommon(c), v = (k) => readParam(d, by(k)); assert.deepEqual(['osc.type', 'osc.1.0', 'osc.1.1', 'voice.type', 'voice.1.1', 'filter.type', 'filter.2.0', 'filter.2.1', 'fmod.type', 'fmod.2.3', 'mod.type', 'mod.1.0', 'mod.1.2', 'reverb.type', 'modfx.type', 'set.0'].map(v), [1, 1, 5, 1, 50, 2, 26, 41, 2, 60, 1, 2, 2, 2, 1, 0]); assert.match(r.dropped.join(), /Oscillator 2/);
  const back = toCommon(d); assert.equal(back.osc[0].wave, 'square'); assert.ok(Math.abs(back.amp.env.decay - 0.4) < 0.01); assert.ok(Math.abs(back.filter.env.release - 0.3) < 0.01);
  for (const [i, w] of ['sine', 'saw', 'square', 'triangle'].entries()) assert.equal(nearest([...D.standardWave(i)]), w);
});
test('demo mode takes notes and choices', () => { const s = def.simulate(); s.handle([0x92, 60, 5]); s.handle([0xc2, 9]); s.handle([0xf3, 4]); assert.deepEqual([s.state.notes.length, s.state.memory, s.state.pattern], [1, 9, 4]); });

const BIN = new URL('../re/elz1/pkg/ELZ_1.bin', import.meta.url);
test('every memory and pattern in the system goes through unchanged, with known values', { skip: !existsSync(BIN) }, () => {
  const b = readFileSync(BIN), count = { LZ1M: 0, E1SQ: 0 };
  for (let a = 0; a + 12 < b.length; a++) {
    const c = b[a]; if (c !== 0x4c && c !== 0x45) continue; const t = b.toString('latin1', a, a + 4), n = b.readUInt32LE(a + 4); if (!(t in count) || n < 100 || n > 5000) continue; const x = Uint8Array.from(b.subarray(a, a + n)), end = 28 + u32(x, 24); for (let k = end; k % 4; k++) x[k] = 255; // what fills the name up is chance
    if (t === 'LZ1M') { const d = F.readMemory(x); same(F.writeMemory(d), x); for (const p of memory.params) { const q = look(p, d); if (q.hidden) continue; const v = readParam(d, p); assert.ok(q.options ? !q.options.some(([o, s]) => o === v && /^Other/.test(s)) : v >= p.min && v <= p.max, `${a.toString(16)} ${p.key} ${v}`); } }
    else { const d = F.readPattern(x); same(F.writePattern(d), x); same(N.fromPattern(d, N.toPattern(d)), d, a.toString(16)); } count[t]++;
  }
  assert.deepEqual(count, { LZ1M: 256, E1SQ: 11 });
});

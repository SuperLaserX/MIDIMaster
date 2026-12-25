// Roland TR-6S: the TR-8S's modules made for the TR-6S (js/devices/defs/roland-tr-models.js). Its program is encrypted, so
// the checks stand on two things: the simulator (the TR-8S's, checked against a TR-8S), and the factory memory in the
// unit's own update (128 kits, 128 patterns, the system), read at run time where the update is kept and skipped where not.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as S from '../js/devices/defs/roland-tr-8s-samples.js';
import * as M from '../js/devices/defs/roland-tr-8s-mem.js';
import * as J from '../js/devices/defs/roland-tr-8s-jobs.js';
import { STRUCTS } from '../js/devices/defs/roland-tr-8s-map.js';
import { makePattern } from '../js/devices/defs/roland-tr-8s-pattern.js';
import { TR6S, TR8S } from '../js/devices/defs/roland-tr-models.js';
import tr8s, { _test as T8 } from '../js/devices/defs/roland-tr-8s.js';
import def, { _test as T } from '../js/devices/defs/roland-tr-6s.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { firmware, member, NO_FIRMWARE } from './helpers/firmware.js';

const { KIT, PTN, SYS } = M;
const PT = makePattern(TR6S);
const SIX = ['BD', 'SD', 'LT', 'HC', 'CH', 'OH'];
const [kit, pattern, system, state] = def.objects;
const by = (o, key) => o.params.find((p) => p.key === key);

/** A module over the simulator (its replies a moment later); every message sent is kept. */
function fakeG(sim) {
  const listeners = new Set();
  const sent = [];
  return {
    sent, def, entry: { model: 'TR-6S', id: 'roland-tr-6s' }, ctx: { deviceId: 0x10 }, connected: true, demo: false, destroyed: false, job: null, objectData: {},
    transport: {
      send: (b) => { sent.push(Array.from(b)); const r = sim.handle(Array.from(b)); queueMicrotask(() => { for (const x of r) for (const l of [...listeners]) l(Uint8Array.from(x)); }); },
      on: (_t, fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    },
    on: () => () => {}, emit() {}, renderStatus() {}, error: (e) => { throw e; }, can: () => true, cannot: () => null,
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
  };
}

// ------------------------------------------------------------------ the factory memory of the update
/** Roland's LZSS (4 KiB window from 0xFEE): the stream starts at 0x30 of the file. */
function lzss(src, size) {
  const win = new Uint8Array(4096);
  const out = new Uint8Array(size);
  let r = 0xfee;
  let n = 0;
  const put = (c) => { if (n < size) out[n++] = c; win[r] = c; r = (r + 1) & 0xfff; };
  for (let i = 0; i < src.length && n < size;) {
    const flags = src[i++];
    for (let bit = 0; bit < 8 && i < src.length && n < size; bit++) {
      if (flags & (1 << bit)) { put(src[i++]); continue; }
      const pos = src[i] | ((src[i + 1] & 0xf0) << 4);
      const len = (src[i + 1] & 15) + 3;
      i += 2;
      for (let k = 0; k < len; k++) put(win[(pos + k) & 0xfff]);
    }
  }
  return out;
}
/** A file of a tar archive by the end of its name. */
function tarFile(b, end) {
  const text = (o, n) => String.fromCharCode(...b.subarray(o, o + n)).replace(/\0.*$/s, '');
  for (let o = 0; o + 512 <= b.length && b[o];) {
    const size = parseInt(text(o + 124, 12), 8) || 0;
    if (text(o, 100).endsWith(end)) return b.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return null;
}
async function factory() {
  const zip = firmware('Roland/TR-6S/tr6s_sys_v200.zip');
  if (!zip) return null;
  const [{ bytes }] = await member(zip, 'TR6S_UP.bin');
  const b = lzss(tarFile(bytes, 'init_param.bin').subarray(0x30), 0x33ffd0);
  return {
    system: b.subarray(0x60, 0x60 + SYS.bin),
    patterns: Array.from({ length: 128 }, (_, n) => b.subarray(0x370 + n * PTN.bin, 0x370 + (n + 1) * PTN.bin)),
    kits: Array.from({ length: 128 }, (_, n) => b.subarray(0x2fdf90 + n * KIT.bin, 0x2fdf90 + (n + 1) * KIT.bin)),
  };
}
const fact = await factory();
const skip = fact ? false : NO_FIRMWARE;
/** The fields (by name) in which a binary block differs from its way through the editor's data. */
function changed(area, bin) {
  const back = M.toBinary(area, M.fromBinary(area, bin), bin);
  const out = new Set();
  for (const s of area.structs) for (const [name, , form, min, max, , at] of STRUCTS[s.struct].fields) {
    const n = form[0] === 's' ? Number(form.slice(1)) : { b: 1, n2: 1, n4: 2, n8: 4 }[form];
    if (Array.from({ length: n }, (_, i) => bin[s.binOff + at + i] === back[s.binOff + at + i]).every(Boolean)) continue;
    let v = 0;
    for (let i = n - 1; i >= 0; i--) v = v * 256 + bin[s.binOff + at + i];
    assert.ok(form[0] !== 's' && form !== 'n8' && (v < min || v > max), `${s.struct} ${name}: ${v} is in its range and must stay`);
    out.add(`${s.struct}.${name}`);
  }
  return [...out];
}

test('factory memory: every kit, pattern and the system go through the editor byte for byte', { skip }, () => {
  assert.deepEqual(changed(SYS, fact.system), []);
  const odd = new Set(fact.kits.flatMap((k) => changed(KIT, k)));
  // the CTRL User rows 2-4 hold numbers past the script's range in some kits (the TR-8S's own kits do too)
  assert.ok([...odd].every((x) => /^kitCtrl\.User/.test(x)), [...odd].join(' '));
  for (const p of fact.patterns) assert.deepEqual(changed(PTN, p), []);
});

test('factory memory: every variation of every pattern through the step grid and back, the unused tracks too', { skip }, () => {
  let steps = 0;
  for (const bin of fact.patterns) {
    const d = M.fromBinary(PTN, bin);
    for (let v = 0; v < 10; v++) {
      const m = PT.toModel(d, v);
      steps += m.events.filter((e) => e.note !== undefined).length;
      assert.ok(m.events.every((e) => e.note === undefined || TR6S.notes.includes(e.note)));
      const back = PT.fromModel(m, d, v);
      assert.ok(Buffer.from(back).equals(Buffer.from(d)), `variation ${v}`);
    }
  }
  assert.ok(steps > 10000, `${steps} steps`);
});

test('factory memory: six instruments, their notes and the values of the shorter lists', { skip }, () => {
  const sys = M.fromBinary(SYS, fact.system);
  assert.deepEqual(T.notesFromSystem(sys), TR6S.notes);
  assert.deepEqual(TR6S.system.notes, Array.from({ length: 22 }, (_, i) => M.getField(sys, M.structAt(SYS, 'sysMidi').offset + 4 + 2 * i, 'n2')));
  for (const p of system.params) if (p.options) assert.ok(p.options.some(([v]) => v === readParam(sys, p)), `${p.key}: ${readParam(sys, p)}`);
  for (const [n, bin] of fact.kits.entries()) {
    const d = M.fromBinary(KIT, bin);
    for (const p of kit.params) {
      if (/\.mute$|mixerTone/.test(p.key)) continue;
      const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p;
      if (q.hidden || !q.options) continue;
      assert.ok(q.options.some(([v]) => v === readParam(d, p)), `kit ${n + 1} ${p.key}: ${readParam(d, p)} is not in its list`);
    }
  }
});

// ------------------------------------------------------------------ the definition
test('the pages show the six instruments only, and name the unit', () => {
  assert.deepEqual(kit.multi.count, 6);
  assert.deepEqual(kit.kit.maps(kit.init())[0].kit.notes.map((x) => x.note), TR6S.notes);
  assert.deepEqual(PT.TRACKS, SIX);
  for (const key of ['inst[6].INST TONE', 'kitCmn.INST GROUP(HC)', 'kitCmn.SLIDER COLOR(CC)', 'kitOut.INST01 OUT', 'kitRef.KIT REF 7', 'kitCtrl.User106']) assert.equal(by(kit, key), undefined, key);
  assert.equal(by(kit, 'kitCmn.SLIDER COLOR(MT)').label, 'HC', 'the fourth place of the map is HC here');
  assert.deepEqual(by(kit, 'kitExtIn.SideChainSrc').options.map(([, t]) => t), SIX);
  assert.deepEqual(by(kit, 'kitRef.KIT REF 5').options.map(([, t]) => t), ['OFF', ...SIX]);
  for (const key of ['ptn.INST07 SCALE', 'ptn.TRIGGER SCALE', 'ptn.TRIGGER LAST STEP']) assert.equal(by(pattern, key), undefined, key);
  for (const key of ['sysSound.Assign 1', 'sysSound.ExtInMode', 'sysMidi.Inst Note06', 'sysMidi.Inst Note17', 'sysMidi.Inst Note22']) assert.equal(by(system, key), undefined, key);
  assert.equal(by(system, 'sysMidi.Inst Note03').label, 'Inst Note HC');
  assert.equal(by(system, 'sysMidi.Inst Note14').label, 'Inst Note HC Alt');
  assert.deepEqual(by(system, 'sysGeneral.ManualMode').options.map(([, t]) => t), ['OFF', 'LVL']);
  for (const key of ['sysGeneral.USB Audio', 'sysGeneral.Inst Pad', 'sysSound.Mix Out']) assert.equal(by(system, key).readOnly, true, key);
  assert.equal(by(state, 'stp.CTRL_KNOB7'), undefined);
  // no text speaks of the other unit, or claims its hardware checks (the port note says what the TR-8S has shown)
  const texts = [];
  const seen = new Set();
  const walk = (v) => { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object' && !ArrayBuffer.isView(v) && !seen.has(v)) { seen.add(v); Object.values(v).forEach(walk); } };
  walk(def);
  for (const t of texts) assert.ok(!/TR-8S|OS 3\.00|checked (on|with) the unit/i.test(t), t);
  assert.match(def.coverage, /encrypted.*Not tested on hardware/);
});

test('the ports: TR-6S CTRL carries SysEx, TR-6S and the MIDI sockets do not', () => {
  assert.deepEqual(def.link({ output: 'TR-6S CTRL' }).can, ['sysex', 'notes', 'cc', 'pc']);
  assert.equal(def.link({ output: 'TR-6S' }).key, 'usb');
  assert.equal(def.link({ output: 'MIDI Out 1' }).key, 'din');
  assert.ok(def.ports.input.test('TR-6S CTRL') && !def.ports.input.test('TR-8S CTRL') && !def.ports.input.test('TR-6S'));
  assert.equal(def.identity, undefined, 'its identity reply is not known');
});

test('kit, pattern and system over the simulator; WRITE; the places the unit does not have keep their bytes', async () => {
  const sim = T.demoSim();
  // stray bytes in place 8 (the TR-8S\'s CH) of kit 1 and in track 9 of pattern 1-01
  const at = S.INST_TONE_AT + S.INST_STRIDE * 7;
  sim.kits[0][at] = 77;
  const p0 = M.fromBinary(PTN, sim.pattern(0));
  M.setField(p0, PT.varOffsets(0).step(8), 'n8', 100);
  M.setField(p0, PT.varOffsets(0).motion(8), 'n8', 0x40001200);
  sim.patterns.set(0, M.toBinary(PTN, p0));
  const g = fakeG(sim);
  const api = { g, ctx: g.ctx, send: (m) => m.forEach((x) => (Array.isArray(x) || ArrayBuffer.isView(x) ? g.transport.send(x) : null)), toast() {} };
  const sys = await system.fetch(api);
  assert.deepEqual(T.unit.notes, TR6S.notes);
  assert.equal(T.unit.channel, 9);
  assert.equal(M.getField(sys, M.structAt(SYS, 'sysMidi').offset + 4 + 2 * 7, 'n2'), 128);
  const d = await kit.fetch(api);
  assert.equal(readParam(d, by(kit, 'inst[4].INST TONE')), S.USER_FIRST + 2, 'the demo hat is on CH');
  const tune = by(kit, 'inst[3].INST TUNE');
  writeParam(d, tune, 12);
  for (const m of kit.sendParam(tune, 12, d, g.ctx)) g.transport.send(m);
  await T.writeKit(api, 0);
  assert.equal(sim.saved.kits[0][at], 77);
  assert.equal(readParam(M.fromBinary(KIT, sim.saved.kits[0]), tune), 12);
  // a step on HC: into track 4 of the map, the stray track 9 as it was
  const m = await def.groove.patterns.read(api, 0, 0);
  assert.ok(!m.events.some((e) => e.track > 5));
  m.events.push({ part: 'TR', tick: 3, note: 39, vel: 90 });
  await def.groove.patterns.write(api, 0, 0, m);
  await new Promise((r) => setTimeout(r, 20));
  const p1 = M.fromBinary(PTN, sim.pattern(0));
  assert.equal(M.getField(p1, PT.varOffsets(0).step(3) + 8 * 3, 'n8') & 127, 90);
  assert.equal(M.getField(p1, PT.varOffsets(0).step(8), 'n8'), 100);
  assert.equal(M.getField(p1, PT.varOffsets(0).motion(8), 'n8'), 0x40001200);
});

test('the firmware update commands are never built: not by the dump, the pages or the jobs', async () => {
  const sim = T.demoSim();
  const g = fakeG(sim);
  const api = { g, ctx: g.ctx, send: (m) => g.transport.send(m), toast() {} };
  await T.readSampleMemory(api);
  await T.writeKit(api, 5);
  await T.writePattern(api, 7);
  const slots = await S.readUserSlots(S.makeIo({ model: TR6S, send: g.transport.send, on: (fn) => g.transport.on('sysex', fn) }));
  const all = [...g.sent, ...def.fullDump.map((s) => s.bytes(g.ctx)).flatMap((x) => (Array.isArray(x[0]) ? x : [x]))];
  assert.ok(slots.length && all.length > 260);
  for (const raw of all) {
    const p = S.parse(raw);
    if (p?.addr[0] === 0x50 && p.addr[2] === 0) assert.ok(!S.FORBIDDEN.has(p.addr[3]), `command ${p.addr[3].toString(16)}`);
  }
  for (const c of [0x10, 0x11, 0x12, 0x13, 0x74, 0x75]) { assert.ok(S.FORBIDDEN.has(c)); assert.throws(() => S.command(c)); assert.ok(!Object.values(S.CMD).includes(c)); }
});

test('samples: WAV in, audio out as sent, on a kit by category; the card folder; the error texts name the unit', async () => {
  const sim = T.demoSim();
  const io = S.simIo(sim);
  assert.equal(io.model, TR6S);
  const slots = await S.readUserSlots(io);
  const decoded = { sampleRate: 44100, frames: 4410, channels: [Float32Array.from({ length: 4410 }, (_, i) => 0.5 * Math.sin(i / 9))] };
  const files = ['Kick x.wav', 'Tom x.wav', 'Hat x.wav', 'Hat y.wav'].map((name, i) => ({ name, decoded, conv: S.convert(decoded, { trim: false }), category: [1, 3, 6, 6][i] }));
  const plan = S.planImport(files, slots, {});
  const out = await S.importRows(io, plan, slots, {});
  assert.equal(out.length, 4);
  const after = await S.readUserSlots(io);
  const got = after.find((s) => s.tone === out[0].row.tone);
  assert.deepEqual([...await S.readAudio(io, got.record)], [...S.pcmBytes(files[0].conv)]);
  const pairs = S.assignPlan(out.map((x) => ({ tone: x.row.tone, category: x.row.category })), 'category', TR6S);
  assert.deepEqual(pairs.map((p) => SIX[p.inst]), ['BD', 'LT', 'CH', 'OH']);
  const k = await S.assignTones(io, 9, pairs);
  assert.equal(k.tones.length, 6);
  assert.equal(S.assignPlan(Array.from({ length: 9 }, (_, i) => ({ tone: 700 + i, category: 9 })), 'order', TR6S).length, 6);
  const card = S.cardImport(plan, after, { folder: 'MY', model: TR6S });
  assert.ok(card.files.every((f) => f.path.startsWith('ROLAND/TR-6S/SAMPLE/MY/')));
  // a sample replaced in every kit: only the six instruments count
  const res = await J.replaceTone(io, out[0].row.tone, out[1].row.tone);
  assert.deepEqual(res.changes.map((c) => [c.kit, c.inst]), [[9, 0]]);
  const silent = S.makeIo({ model: TR6S, send() {}, on: () => () => {} });
  await assert.rejects(S.readBlock(silent, S.CMD.readKits, [0], 10, { timeout: 5 }), /the TR-6S did not answer.*TR-6S CTRL/);
});

test('sample memory is written only when the unit counts it as the editor does (no TR-6S was checked)', async () => {
  const sim = T.demoSim();
  const io = S.simIo(sim);
  const slots = await S.readUserSlots(io);
  const unit = await S.readUnitCounts(io);
  assert.equal(S.layoutProblem(slots, unit, TR6S), null);
  assert.match(S.layoutProblem(slots, { ...unit, free: unit.free - S.BLOCK }, TR6S), /Nothing sent/);
  assert.match(S.layoutProblem(slots, null, TR6S), /TR-6S/);
  assert.equal(S.layoutProblem(slots, null, TR8S), null);
});

test('kits between a TR-8S and a TR-6S: the instruments both have byte for byte, by name', () => {
  const sim = T8.demoSim();
  const from = tr8s.objects[0];
  const src = M.fromBinary(KIT, sim.kits[0]);
  writeParam(src, by(from, 'inst[7].INST TUNE'), 21); // CH
  writeParam(src, by(from, 'kitRef.KIT REF 9'), 8); // OH muted by CH
  writeParam(src, by(from, 'kitRef.KIT REF 7'), 11); // HC muted by RC (not on the TR-6S)
  writeParam(src, by(from, 'kitRev.REVERB TIME'), 99);
  writeParam(src, by(from, 'kitCmn.SLIDER COLOR(HC)'), 5);
  const { data, report } = kit.fromCommon(from.toCommon(src), kit.init());
  assert.equal(readParam(data, by(kit, 'inst[4].INST TUNE')), 21);
  assert.equal(readParam(data, by(kit, 'inst[4].INST TONE')), S.USER_FIRST + 2);
  assert.equal(readParam(data, by(kit, 'kitRef.KIT REF 6')), 5, 'OH muted by CH, by the TR-6S\'s numbers');
  assert.equal(readParam(data, by(kit, 'kitRef.KIT REF 4')), 0);
  assert.equal(readParam(data, by(kit, 'kitRev.REVERB TIME')), 99);
  assert.equal(readParam(data, by(kit, 'kitCmn.SLIDER COLOR(MT)')), 5);
  assert.ok(report.dropped.some((x) => /MT, HT, RS, CC, RC/.test(x)), JSON.stringify(report));
  const back = from.fromCommon(kit.toCommon(data), src).data;
  writeParam(src, by(from, 'kitRef.KIT REF 7'), 0);
  for (const i of [0, 1, 2, 6, 7, 8]) for (const st of ['instCommon', 'instShare', 'instFxCommon', 'instFxShare']) {
    const s = M.structAt(KIT, st, i);
    assert.deepEqual([...back.subarray(s.offset, s.offset + STRUCTS[st].size)], [...src.subarray(s.offset, s.offset + STRUCTS[st].size)], `${st} ${i}`);
  }
  // its own kits whole; patterns stay with the model
  assert.deepEqual([...kit.fromCommon(kit.toCommon(data), kit.init()).data], [...data]);
  const p = tr8s.objects[1];
  assert.ok(pattern.fromCommon(p.toCommon(p.init()), pattern.init()).report.dropped.length);
});

test('the two editors hold their own state', async () => {
  assert.notEqual(T.unit, T8.unit);
  assert.notEqual(TR6S.tones, TR8S.tones);
  await T.readSampleMemory({ io: S.simIo(T.demoSim()), ctx: {} });
  assert.ok(TR6S.memory.summary);
  assert.notEqual(TR6S.memory, S.memoryState);
  assert.ok(T.status({ connected: true, can: () => true }).some((x) => /TR-6S/.test(x.title ?? '')));
});

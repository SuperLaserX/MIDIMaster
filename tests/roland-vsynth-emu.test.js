// Roland V-Synth (keyboard, OS 2.00): the editor's messages against the unit's own code.
//
// tools/roland/vsynth/unit.mjs runs the OS image (re/roland/vsynth/img/vsynth200.bin, the "SYRB1" 2.00 part of Roland's
// update file) on an SH-4 core: its start-up code and constructors, then its SysEx parser (FUN_8c1dc560) for every
// message, with the replies taken where the OS hands them to its MIDI OUT queue. A hook on the OS's field store
// (FUN_8c230410: block base, parameter table entry, value) shows what each DT1 stored and where. Expected values come
// from the OS: its parameter table, its replies, its memory, its display routine. Skipped without the image.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { _test, isVsynth, digitalOutAction } from '../js/devices/defs/roland-vsynth.js';
import xt, { rq1Msg, userPatch, A, digitalOutMsg, writeParts, blockChange } from '../js/devices/defs/roland-vsynthxt.js';
import { P, PACK } from '../js/devices/defs/roland-vsynthxt-fw.js';
import { readP00, packedAt, isP00 } from '../js/devices/defs/roland-vsynthxt-p00.js';
import { parseDt1, addrToInt, dt1, intToAddr, checksum } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { headerCheck } from './helpers/roland-header-check.js';

// tools/ and re/ are not in the repository: without them every test here is skipped
const TOOL = new URL('../tools/roland/vsynth/unit.mjs', import.meta.url), IMAGE = new URL('../re/roland/vsynth/img/vsynth200.bin', import.meta.url);
const here = fs.existsSync(TOOL) && fs.existsSync(IMAGE);
const { Unit, hex } = here ? await import(TOOL.href) : {};
const skip = !here && 'needs the V-Synth OS image (re/roland/vsynth/img/vsynth200.bin) and tools/roland/vsynth';
const { patchBuilt, sysBuilt, PATCH } = _test;
const [sysObj, patchObj] = def.objects;
const MODEL = [0x00, 0x53];
const ctx = { deviceId: 0x10 };

// The OS image's tables and areas (docs/devices/roland-vsynth.md)
const P_TABLE = 0x8c3a0768, NAMES = 0x8c36ecfc, STORE = 0x8c230410, DISPLAY = 0x8c1aafa0;
const TEMP = 0x8ca68559, USER = 0x8c7c4ef4, STRIDE = 0x14fa, SYSTEM = 0x8c7c4c94, SYSTEM_END = 0x8c7c4ef4;

let U = null;
function unit() {
  if (U) return U;
  const u = U = new Unit();
  u.stores = [];
  u.io = 0;
  u.m.hooks.set(STORE, (mm) => { u.stores.push([mm.cpu.r[4] >>> 0, ((mm.cpu.r[5] >>> 0) - P_TABLE) / 12, mm.cpu.r[6] >>> 0]); return false; });
  u.m.io.write = () => { u.io++; };
  return u;
}
const list = (x) => (x && typeof x[0] === 'number' ? [x] : Array.from(x || []));
/** Messages to the OS: the replies; u.stores and u.io then hold what it stored and its hardware writes. */
function tell(msgs) {
  const u = unit();
  u.stores = []; u.io = 0;
  const out = [];
  for (const m of list(msgs)) out.push(...u.send(Array.from(m)));
  return out;
}
/** RQ1 over a range: the editor's data of `built` at `base` as the OS answers it, and the blocks answered. */
function ask(built, base, span) {
  const out = new Uint8Array(built.size).fill(0xff);
  const keys = [];
  const take = (raw) => {
    const p = parseDt1(raw, MODEL);
    assert.ok(p?.ok, `a DT1 with a good checksum: ${hex(raw[0], 2)} ...`);
    assert.equal(raw[2], 0x10, 'answered with the Device ID');
    const part = built.parts.find((x) => base + x.at === addrToInt(p.addr));
    assert.ok(part, `block at ${hex(addrToInt(p.addr))} is one of the editor's`);
    assert.equal(p.data.length, part.size, `${part.key}: block size`);
    out.set(p.data, part.offset);
    keys.push(part.key);
  };
  if (span) tell([rq1Msg(0x10, base, span)]).forEach(take);
  else for (const part of built.parts) tell([rq1Msg(0x10, base + part.at, part.size)]).forEach(take);
  return { data: out, keys };
}
const osEntry = (m, id) => {
  const e = P_TABLE + id * 12;
  const bits = m.bus.r8(e + 2) << 24 >> 24;
  const center = m.r16(e + 4);
  const min = m.r16(e + 8);
  // FUN_8c2306e0: small signed fields travel as 64 + value
  const bias = ((min - center) < 0 && center < 0x40) ? 0x40 - center : 0;
  return { offset: m.r16(e), bits, pos: m.r8(e + 3), center, def: m.r16(e + 6), min, max: m.r16(e + 10), bias };
};
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Every parameter at one end of its range (the type lists and effect slots as they come). */
function atEnds(obj, built, hi) {
  const d = obj.init();
  for (const p of built.params) if (!p.get) writeParam(d, p, hi ? p.max : p.min);
  return d;
}

test('V-Synth OS: start-up, Device ID and identity reply', { skip }, () => {
  const u = unit();
  assert.ok(u.bootSteps > 2e8, `the start-up code and constructors ran (${u.bootSteps} instructions)`);
  assert.equal(u.deviceId, 0x10, 'Device ID 17 after start-up: the editor\'s default');
  const [reply] = tell([[0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]]);
  assert.deepEqual(Array.from(reply), [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7]);
  assert.equal(isVsynth(reply), true);
  assert.equal(def.describeIdentity(reply), 'V-Synth, or a VariOS with VariOS-8 or VariOS 303');
  assert.equal(tell([[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]).length, 1, 'the broadcast request is answered too');
  assert.equal(tell([[0xf0, 0x7e, 0x11, 0x06, 0x01, 0xf7]]).length, 0, 'another Device ID is not');
});

test('V-Synth OS: its parameter table is the editor\'s (names, ranges, defaults, packed fields)', { skip }, () => {
  const m = unit().m;
  let n = 0;
  for (let id = 0; id < P.length; id++) {
    const f = P[id];
    if (!f) continue;
    const [name, nib, min, max, dflt, segs] = f;
    const e = osEntry(m, id);
    // the OS spells the envelopes' sustain level "Sustine": the only names the editor's table changes
    assert.equal(m.str(m.r32(NAMES + id * 4)).trim().replace('Sustine', 'Sustain'), name, `name of ${hex(id, 3)}`);
    assert.deepEqual(PACK[id], [e.offset, Math.abs(e.bits), e.pos], `${name}: packed field`);
    assert.equal(nib > 1 ? -4 * nib : e.bits, e.bits, `${name}: ${nib} nibble(s)`);
    if (segs[0]?.[0] !== 'E') {
      assert.deepEqual([min, max, dflt], [e.min + e.bias, e.max + e.bias, e.def + e.bias], `${name}: range and default`);
    }
    n++;
  }
  assert.equal(n, 986, 'parameters with a value of their own');
});

test('V-Synth OS: the address map (RQ1 answers)', { skip }, () => {
  const u = unit();
  // one RQ1 over the temporary patch: every block of the editor, in address order
  const temp = ask(patchBuilt, PATCH, A('00 01 00 00'));
  assert.deepEqual(temp.keys, [...patchBuilt.parts].sort((a, b) => a.at - b.at).map((p) => p.key), 'the editor\'s 103 blocks, in address order');
  assert.equal(patchObj.name(temp.data), 'INIT PATCH', 'the patch the constructors make');
  // the system blocks; the XT's knob block is answered as well, though this editor has no use for it
  assert.deepEqual(ask(sysBuilt, 0).keys, ['s0', 's1', 's2']);
  const [knobs] = tell([rq1Msg(0x10, A('02 00 50 00'), 0x48)]);
  assert.equal(parseDt1(knobs, MODEL).data.length, 0x48, 'user sets and knob CCs: stored and answered by the OS');
  // user patches: the first, the last, none after it
  assert.equal(ask(patchBuilt, userPatch(0), A('00 01 00 00')).keys.length, 103);
  assert.equal(ask(patchBuilt, userPatch(511), A('00 01 00 00')).keys.length, 103);
  assert.equal(tell([rq1Msg(0x10, userPatch(512), 12)]).length, 0, 'no patch 513');
  assert.equal(tell([rq1Msg(0x10, A('03 00 00 00'), 16)]).length, 0, 'nothing between the system and the temporary patch');
  // the names request of the patch list: 12 bytes of one user patch
  const [name] = tell([rq1Msg(0x10, userPatch(7), 12)]);
  assert.equal(parseDt1(name, MODEL).data.length, 12);
  assert.equal(u.io, 0);
});

test('V-Synth OS: every parameter\'s own message is stored as its value', { skip }, () => {
  const u = unit();
  let n = 0;
  for (const [obj, built] of [[patchObj, patchBuilt], [sysObj, sysBuilt]]) {
    for (const p of built.params) {
      if (p.get) continue; // Part n Patch: three parameters with messages of their own
      const e = osEntry(u.m, p.fwId);
      for (const v of [p.min, p.max]) {
        const d = obj.init();
        writeParam(d, p, v);
        const [msg] = list(p.send(v, ctx, d));
        const bytes = parseDt1(Uint8Array.from(msg), MODEL).data;
        let raw = 0;
        if (p.nibbles) for (const b of bytes) raw = raw * 16 + b; else raw = bytes[0];
        assert.equal(tell([msg]).length, 0, 'a DT1 is not answered');
        assert.equal(u.stores.length, 1, `${p.key} ${p.name}: one value stored`);
        const [, id, stored] = u.stores[0];
        assert.equal(id, p.fwId, `${p.key} ${p.name}: the OS's parameter`);
        assert.equal(stored, raw - e.bias, `${p.key} ${p.name} = ${v}: stored value`);
        if (!p.fxSlot) assert.ok(stored >= e.min && stored <= e.max, `${p.key} ${p.name} = ${v}: inside the OS's range ${e.min}-${e.max}`);
        assert.equal(u.io, 0, 'no hardware write');
        n++;
      }
    }
  }
  assert.equal(n, 2 * (5775 + 151 - 16));
});

test('V-Synth OS: whole sends are read back equal; the temporary patch send writes the temporary area only', { skip }, () => {
  const u = unit(), m = u.m;
  const area = (a, n) => Uint8Array.from(m.bytes(a, n));
  const inside = (lo, hi) => u.stores.every(([base]) => base >= lo && base < hi);
  // the temporary patch (Send to V-Synth, Audition): sendAll.memory is false
  assert.equal(patchObj.sendAll.memory, false);
  const work = area(USER, 512 * STRIDE), system = area(SYSTEM, SYSTEM_END - SYSTEM);
  for (const data of [patchObj.init(), atEnds(patchObj, patchBuilt, true), atEnds(patchObj, patchBuilt, false)]) {
    tell(patchObj.sendAll.build(data, ctx));
    assert.equal(u.stores.length, 5791, 'every value of the patch stored');
    assert.ok(inside(TEMP, TEMP + STRIDE), 'all of them in the temporary area of part 1');
    assert.equal(u.io, 0, 'no hardware write');
    assert.ok(sameBytes(ask(patchBuilt, PATCH, A('00 01 00 00')).data, data), 'read back equal');
  }
  assert.ok(sameBytes(area(USER, 512 * STRIDE), work), 'the work area (the 512 user patches) is untouched');
  assert.ok(sameBytes(area(SYSTEM, SYSTEM_END - SYSTEM), system), 'the system area is untouched');
  // 10 0n 00 00: the temporary area of part n + 1
  tell(writeParts(patchBuilt, patchObj.init(), 0x10, PATCH + 5 * A('00 01 00 00')));
  assert.ok(inside(TEMP + 5 * STRIDE, TEMP + 6 * STRIDE), 'part 6');
  // Store: a user patch in the work area, lost at power off until the project is saved on the unit
  const temp = area(TEMP, STRIDE);
  for (const [bank, i] of [[0, 0], [1, 77], [3, 127]]) {
    const n = bank * 128 + i;
    const data = atEnds(patchObj, patchBuilt, n & 1);
    patchObj.setName(data, `Stored ${n + 1}`);
    tell(patchObj.slots.store(bank, i, ctx, data));
    assert.ok(inside(USER + n * STRIDE, USER + (n + 1) * STRIDE), `user patch ${n + 1} in its place in the work area`);
    assert.equal(u.io, 0, 'no hardware write: nothing goes to the disk');
    assert.ok(sameBytes(ask(patchBuilt, userPatch(n), A('00 01 00 00')).data, data), 'read back equal');
    assert.equal(patchObj.name(parseDt1(tell([rq1Msg(0x10, userPatch(n), 12)])[0], MODEL).data), `Stored ${n + 1}`);
  }
  assert.ok(sameBytes(area(TEMP, STRIDE), temp), 'a Store leaves the temporary patch as it is');
  // system
  for (const data of [sysObj.init(), atEnds(sysObj, sysBuilt, true), atEnds(sysObj, sysBuilt, false)]) {
    tell(sysObj.sendAll.build(data, ctx));
    assert.ok(inside(SYSTEM, SYSTEM_END), 'system area');
    assert.equal(u.io, 0);
    assert.ok(sameBytes(ask(sysBuilt, 0).data, data), 'system read back equal');
  }
  tell(sysObj.sendAll.build(sysObj.init(), ctx));
});

test('V-Synth OS: what the receiver takes and refuses', { skip }, () => {
  const u = unit();
  const coarse = patchBuilt.params.find((p) => p.name === 'Patch Coarse Tune');
  const octave = patchBuilt.params.find((p) => p.name === 'Octave Shift');
  const msg = (dev, at, data, sum) => { const body = [...intToAddr(PATCH + at), ...data]; return [0xf0, 0x41, dev, ...MODEL, 0x12, ...body, sum ?? checksum(body), 0xf7]; };
  tell([msg(0x10, coarse.at, [70])]);
  assert.deepEqual(u.stores.map((s) => s.slice(1)), [[coarse.fwId, 70]]);
  tell([msg(0x7f, coarse.at, [71])]);
  assert.equal(u.stores.length, 1, 'Device ID 7F is taken as a broadcast');
  tell([msg(0x11, coarse.at, [72])]);
  assert.equal(u.stores.length, 0, 'another Device ID is ignored');
  // the OS reports a checksum error (FUN_8c222720 -> FUN_8c2222b0(3)) and stores the data all the same
  tell([msg(0x10, coarse.at, [73], (checksum([...intToAddr(PATCH + coarse.at), 73]) + 1) & 127)]);
  assert.deepEqual(u.stores.map((s) => s.slice(1)), [[coarse.fwId, 73]]);
  // no range check: a value the field can hold is stored as it comes; one too wide for the field becomes the default.
  // So the editor never sends a value outside the range (writeParam clamps).
  tell([msg(0x10, coarse.at, [127])]);
  assert.equal(u.stores[0][2], 127, 'above the range, stored');
  tell([msg(0x10, octave.at, [10])]);
  assert.equal(u.stores[0][2], 4, 'too wide for the 3-bit field: the default (0)');
  // a message of more than 512 bytes is not parsed
  tell([[0xf0, 0x41, 0x10, ...MODEL, 0x12, ...intToAddr(PATCH), ...new Array(600).fill(0x41), 0, 0xf7]]);
  assert.equal(u.stores.length, 0);
  // Device ID 7E, the factory test remote: bytes 0-2 set Digital Output Frequency (parameter 77h), the editor's button
  for (const sub of [1, 2, 0]) {
    tell([digitalOutMsg(sub)]);
    assert.deepEqual(u.stores.map((s) => s.slice(1)), [[0x77, sub]]);
  }
  assert.equal(typeof digitalOutAction.run, 'function');
  tell(patchObj.sendAll.build(patchObj.init(), ctx));
});

test('V-Synth OS: wave names (model 00 24) and the messages it takes beside its own', { skip }, () => {
  const u = unit();
  const sim = def.simulate();
  const waveName = (dev, kind, n) => { const body = [kind, (n - 1) >> 7, (n - 1) & 127, 0, 0, 0, 0, 0, 0, 16]; return [0xf0, 0x41, dev, 0x00, 0x24, 0x11, ...body, checksum(body), 0xf7]; };
  const flat = (msgs) => Array.from(msgs || [], (m) => Array.from(m));
  // no project is loaded here (the disk is not modelled): every wave answers 16 zeros, as a number without a wave
  // does on the unit. The demo answers the same for a number outside the factory set; for a factory wave only the
  // 16 name bytes differ.
  for (const n of [300, 999]) assert.deepEqual(flat(tell([waveName(0x10, 4, n)])), flat(sim.handle(Uint8Array.from(waveName(0x10, 4, n)))), `wave ${n}`);
  for (const [kind, n] of [[4, 1], [5, 1], [4, 224]]) {
    const [os] = flat(tell([waveName(0x10, kind, n)])), [demo] = flat(sim.handle(Uint8Array.from(waveName(0x10, kind, n))));
    assert.equal(os.length, 29);
    assert.deepEqual(os.slice(0, 11), demo.slice(0, 11), 'model 00 24, DT1, the 5-byte address');
    assert.deepEqual(os.slice(11, 27), new Array(16).fill(0), 'no wave loaded: zeros');
    assert.equal(demo.length, 29);
    assert.equal(demo[27], checksum(demo.slice(6, 27)));
    assert.equal(os[27], checksum(os.slice(6, 27)));
  }
  assert.equal(tell([waveName(0x11, 4, 1)]).length, 0, 'another Device ID');
  assert.deepEqual(flat(sim.handle(Uint8Array.from(waveName(0x11, 4, 1)))), []);
  assert.equal(u.io, 0);
  // universal device control: master volume, fine tune and coarse tune set three system values; nothing else is taken
  const name = (id) => u.m.str(u.m.r32(NAMES + id * 4)).trim();
  const sysParam = (id) => sysBuilt.params.find((p) => p.fwId === id);
  for (const [msg, id, value, label] of [
    [[0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7], 0x3e, 127, 'Master Level'],
    [[0xf0, 0x7f, 0x10, 0x04, 0x03, 0x00, 0x40, 0xf7], 0x3c, 1024, 'Master Tune'],
    [[0xf0, 0x7f, 0x7f, 0x04, 0x04, 0x00, 0x42, 0xf7], 0x3d, 34, 'Master Key Shift'],
  ]) {
    tell([msg]);
    assert.deepEqual(u.stores.map((x) => x.slice(1)), [[id, value]], label);
    assert.ok(u.stores[0][0] >= SYSTEM && u.stores[0][0] < SYSTEM_END, 'in the system area');
    assert.equal(name(id), label);
    assert.equal(sysParam(id).name, label, 'the editor\'s System page has it');
    assert.equal(u.io, 0);
  }
  for (const [what, msg] of Object.entries({
    'master volume for another Device ID': [0xf0, 0x7f, 0x11, 0x04, 0x01, 0x7f, 0x7f, 0xf7],
    'GM on': [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7],
    'GM off': [0xf0, 0x7e, 0x7f, 0x09, 0x02, 0xf7],
    'sample dump request': [0xf0, 0x7e, 0x10, 0x03, 0x01, 0x00, 0xf7],
    'sample dump header': [0xf0, 0x7e, 0x10, 0x01, 0x01, 0x00, 16, 0x20, 0x2c, 0x01, 0x10, 0, 0, 0, 0, 0, 0, 0x0f, 0, 0, 0, 0xf7],
    'file dump request': [0xf0, 0x7e, 0x10, 0x07, 0x03, 0x00, 0, 0, 0, 0, 0xf7],
    'GS reset': [0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7f, 0x00, 0x41, 0xf7],
    'a DT1 to 00 00 00 00 with the unit\'s own Device ID': dt1(MODEL, 0x10, [0, 0, 0, 0], [1]),
    'a DT1 to 30 00 00 00': dt1(MODEL, 0x10, [0x30, 0, 0, 0], [1]),
    'a DT1 to 7F 00 00 00': dt1(MODEL, 0x10, [0x7f, 0, 0, 0], [1]),
    'an RQ1 to the factory remote': rq1Msg(0x7e, 0, 1),
    'another model (00 1D)': [0xf0, 0x41, 0x10, 0x00, 0x1d, 0x11, 0, 0, 0, 0, 0, 0, 0, 1, 0x7f, 0xf7],
  })) {
    assert.equal(tell([msg]).length, 0, `${what}: no reply`);
    assert.equal(u.stores.length, 0, `${what}: nothing stored`);
    assert.equal(u.io, 0, `${what}: no hardware write`);
  }
  // put the system values back as the editor's defaults have them
  tell(sysObj.sendAll.build(sysObj.init(), ctx));
});

test('V-Synth OS: its value display routine prints what the XT\'s prints (14,008 values)', { skip }, () => {
  const m = unit().m;
  const esc = (a) => { let s = ''; for (let i = 0; i < 64; i++) { const c = m.r8(a + i); if (!c) break; s += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : `\\x${hex(c, 2)}`; } return s; };
  const show = (id, v, withUnit) => { const r = m.call(DISPLAY, [id, v, withUnit], 2e6) >>> 0; return r ? esc(r) : '!null'; };
  const rows = fs.readFileSync(new URL('../tools/roland/vsynth_display_vapp1.tsv', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
  assert.equal(rows.length, 14008);
  for (const [id, v, text, unit] of rows) {
    assert.equal(show(Number(id), Number(v), 0), text, `parameter ${id} value ${v}`);
    assert.equal(show(Number(id), Number(v), 1), unit, `parameter ${id} value ${v} with its unit`);
  }
});

test('V-Synth OS: the demo simulator answers as the OS does', { skip }, () => {
  const sim = def.simulate();
  const both = (msg, what) => {
    const os = tell([msg]).map((m) => Array.from(m));
    assert.deepEqual((sim.handle(Uint8Array.from(msg)) || []).map((m) => Array.from(m)), os, what);
    return os.length;
  };
  // the same contents in both: system, the knob block, the temporary patch, a user patch
  const d = atEnds(patchObj, patchBuilt, true);
  patchObj.setName(d, 'Same data');
  const knobs = dt1(MODEL, 0x10, intToAddr(A('02 00 50 00')), Array.from({ length: 0x48 }, (_, i) => i % 24));
  for (const m of [...sysObj.sendAll.build(sysObj.init(), ctx), knobs, ...patchObj.sendAll.build(d, ctx), ...patchObj.slots.store(1, 2, ctx, patchObj.init())]) assert.equal(both(m, 'a DT1 is not answered'), 0);
  assert.equal(both([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7], 'identity'), 1);
  assert.equal(both(rq1Msg(0x10, PATCH, A('00 01 00 00')), 'the whole temporary patch'), 103);
  assert.equal(both(rq1Msg(0x10, userPatch(130), A('00 01 00 00')), 'a whole user patch'), 103);
  assert.equal(both(rq1Msg(0x10, userPatch(130), 12), 'a name'), 1);
  assert.equal(both(rq1Msg(0x10, PATCH + 5, 3), 'three bytes inside a block'), 1);
  assert.equal(both(rq1Msg(0x10, PATCH + A('00 02 00'), A('00 03 00')), 'a range over two blocks'), 2);
  assert.equal(both(rq1Msg(0x10, PATCH + 0x70, 0x10), 'a range that runs past its block'), 1);
  for (const part of sysBuilt.parts) assert.equal(both(rq1Msg(0x10, part.at, part.size), `system block ${part.key}`), 1);
  assert.equal(both(rq1Msg(0x10, A('02 00 50 00'), 0x48), 'the knob block'), 1);
  assert.equal(both(rq1Msg(0x10, A('01 00 00 00'), A('02 00 00 00')), 'setup and system in one request'), 4);
  assert.equal(both(rq1Msg(0x11, PATCH, 12), 'another Device ID'), 0);
  assert.equal(both(rq1Msg(0x10, userPatch(512), 12), 'no patch 513'), 0);
  tell(patchObj.sendAll.build(patchObj.init(), ctx));
});

const PATCHES = new URL('../re/roland/vsynth/disk/Internal.prj/Patch/', import.meta.url);
test('V-Synth OS: factory .p00 files, sent as the editor reads them, are packed in memory as in the file', { skip: skip || (!fs.existsSync(PATCHES) && 'needs the factory project (re/roland/vsynth/disk)') }, () => {
  const u = unit(), m = u.m;
  const files = fs.readdirSync(PATCHES).filter((f) => /\.p00$/i.test(f)).sort();
  assert.equal(files.length, 512);
  // where the OS keeps each block of the temporary patch
  const base = new Map();
  for (const part of patchBuilt.parts) {
    tell([dt1(MODEL, 0x10, intToAddr(PATCH + part.at), Array.from(patchObj.init().slice(part.offset, part.offset + part.size)))]);
    base.set(part.key, u.stores[0][0]);
  }
  const bits = (get, at, pos, n) => { let v = 0; for (let k = 0; k < n; k++) { const b = pos + k; v = v * 2 + ((get(at + (b >> 3)) >> (7 - (b & 7))) & 1); } return v; };
  let values = 0;
  for (let k = 0; k < files.length; k += 16) {
    const file = new Uint8Array(fs.readFileSync(new URL(encodeURIComponent(files[k]), PATCHES)));
    assert.ok(isP00(file), files[k]);
    const data = readP00(file, patchBuilt, patchObj.init());
    assert.equal(`${String(k + 1).padStart(3, '0')} ${patchObj.name(data)}`.trim(), files[k].replace(/\.p00$/i, '').trim(), 'the name in the file name');
    tell(patchObj.sendAll.build(data, ctx));
    for (const part of patchBuilt.parts) {
      const os = base.get(part.key);
      for (const p of patchBuilt.params) {
        if (!p.key.startsWith(`${part.key}_`)) continue;
        const [off, n, pos] = PACK[p.fwId];
        const inFile = 0x20 + packedAt(part.key, off);
        assert.equal(bits((a) => m.r8(a), os + off, pos, n), bits((a) => file[a], inFile, pos, n), `${files[k]}: ${p.key} ${p.name}`);
        values++;
      }
    }
  }
  assert.equal(values, 32 * 5775);
  tell(patchObj.sendAll.build(patchObj.init(), ctx));
});

const XT_IMAGE = new URL('../re/vsynthxt/img/os.2.0B001C.bin', import.meta.url);
test('V-Synth OS and the XT\'s V-Synth application: the same tables', { skip: skip || (!fs.existsSync(XT_IMAGE) && 'needs the XT application image (re/vsynthxt/img)') }, () => {
  const m = unit().m;
  const x = fs.readFileSync(XT_IMAGE), XB = 0x89300000;
  const xs = (a) => { let s = ''; for (let i = a - XB; x[i]; i++) s += String.fromCharCode(x[i]); return s; };
  const x32 = (a) => x.readUInt32LE(a - XB);
  const XT = { N: 0x89790338, P: 0x897a167c, E: 0x897a56d8, T: 0x8979288c, S: 0x89792ba0, ES: 0x89794114 };
  const VS = { N: 0x8c36ecfc, P: P_TABLE, E: 0x8c3a47c4, T: 0x8c371250, S: 0x8c371564, ES: 0x8c372ad8 };
  for (const [t, n] of [['N', 2389], ['S', 0x55d], ['ES', 2389 - 0x55d]]) {
    for (let i = 0; i < n; i++) assert.equal(m.str(m.r32(VS[t] + 4 * i), 16384), xs(x32(XT[t] + 4 * i)), `${t} ${i}`);
  }
  for (const [t, n, size] of [['P', 0x55d, 12], ['E', 2389 - 0x55d, 8]]) {
    assert.ok(sameBytes(Uint8Array.from(m.bytes(VS[t], n * size)), Uint8Array.from(x.subarray(XT[t] - XB, XT[t] - XB + n * size))), `table ${t}`);
  }
  for (let k = 0; k < 98; k++) {
    assert.equal(m.r32(VS.T + 8 * k), x32(XT.T + 8 * k), `effect type ${k}: ids`);
    assert.equal(m.str(m.r32(VS.T + 8 * k + 4)), xs(x32(XT.T + 8 * k + 4)), `effect type ${k}: name`);
  }
  assert.equal(xt.objects[1].params.length, patchBuilt.params.length);
});

test('V-Synth OS: a changed span longer than 128 bytes arrives whole; a value cut in two would be lost', { skip }, () => {
  const read = (pt) => { const [r] = tell([rq1Msg(0x10, PATCH + pt.at, pt.size)]); return Array.from(parseDt1(r, MODEL).data); };
  for (const key of ['m', 'e0', 'e15']) {
    const pt = patchBuilt.parts.find((p) => p.key === key), inside = patchBuilt.params.filter((p) => p.offset >= pt.offset && p.offset < pt.offset + pt.size);
    for (const first of inside.filter((p) => p.offset - pt.offset < pt.size - 128)) {
      const from = patchObj.init(), to = Uint8Array.from(from);
      for (const p of inside) if (p.offset >= first.offset) writeParam(to, p, readParam(from, p) === p.max ? p.min : p.max);
      tell(patchObj.sendAll.build(from, ctx));
      tell(blockChange(patchBuilt, PATCH, first, ctx, to, from));
      assert.deepEqual(read(pt), Array.from(to.subarray(pt.offset, pt.offset + pt.size)), `${key} from ${first.name}`);
    }
  }
  // the reason: Env 11's two nibbles in two messages leave the value as it was
  const pt = patchBuilt.parts.find((p) => p.key === 'e0'), p = patchBuilt.params.find((x) => x.offset === pt.offset + 132 && x.nibbles === 2);
  const from = patchObj.init(), at = PATCH + pt.at + 132, old = readParam(from, p);
  tell(patchObj.sendAll.build(from, ctx));
  tell([dt1(MODEL, 0x10, intToAddr(at), [3]), dt1(MODEL, 0x10, intToAddr(at + 1), [2])]);
  assert.equal(read(pt)[132] * 16 + read(pt)[133], old, 'cut in two: not stored');
  tell([dt1(MODEL, 0x10, intToAddr(at), [3, 2])]);
  assert.equal(read(pt)[132] * 16 + read(pt)[133], 50, 'in one message: stored');
  tell(patchObj.sendAll.build(patchObj.init(), ctx));
});

// the OS reports a wrong sum and takes the message all the same (see above)
test('V-Synth OS: a whole message with a wrong header changes nothing and gets no answer', { skip }, async () => { for (const obj of [sysObj, patchObj]) await headerCheck({ model: MODEL, obj, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'], send: (m) => tell([Array.from(m)]) }); });

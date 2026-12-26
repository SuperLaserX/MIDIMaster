// Roland V-Synth GT, OS 2.00: the editor's messages against the unit's own code.
//
// tools/roland/vsynthgt/unit.mjs runs the OS of Roland's update file on an SH-4A core: its start-up code, then its SysEx
// parser for every message, its answers taken where it hands them to MIDI OUT, its own work for the events a message
// posts (a patch or tone number that loads one). Expected values come from the OS: its parameter tables, its answers,
// its display routines, its factory files. Skipped without the image; the file part without the factory files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def from '../js/devices/defs/roland-vsynthgt.js';
import * as C from '../js/devices/defs/roland-vsynthgt-core.js';
import { initTone, initPatch, setName } from '../js/devices/defs/roland-vsynthgt-init.js';
import { TONE, PATCH } from '../js/devices/defs/roland-vsynthgt-fw.js';
import { TONE_FILE, PATCH_FILE, readFile, writeFile } from '../js/devices/defs/roland-vsynthgt-files.js';
import { edit } from '../js/devices/defs/roland-vsynthgt-ui.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { readParam, writeParam, readText, formatParam } from '../js/core/model/memmap.js';
import { headerCheck } from './helpers/roland-header-check.js';

// tools/ and re/ are not in the repository: without them every test here is skipped
const ROOT = new URL('../', import.meta.url), TOOL = new URL('tools/roland/vsynthgt/unit.mjs', ROOT);
const tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null;
const here = !!tool && tool.haveImage(), shown = here ? await import(new URL('tools/roland/vsynthgt/display.mjs', ROOT).href) : null;
const skip = !here && 'needs the V-Synth GT OS image (re/roland/vsynthgt) and tools/roland/vsynthgt';
const [system, patch, tone] = def.objects;
const ctx = { deviceId: 0x10, names: {}, loaded: new Set() };
const { toneBuilt, patchBuilt, sysBuilt } = C;

let U = null;
const unit = () => { U ??= new tool.Unit(); return U; };
const list = (x) => (x && typeof x[0] === 'number' ? [x] : Array.from(x || []));
/** Messages to the OS, with the work they start: the OS's answers. */
const tell = (msgs) => { const u = unit(); return list(msgs).flatMap((m) => { const out = u.send(Array.from(m)); u.pump(); return Array.from(out); }); };
/** An object as the OS answers one RQ1 over its span (the system: block by block), and the blocks in the order they came. */
function ask(built, base) {
  const out = new Uint8Array(built.size).fill(0xff), keys = [];
  const msgs = built === sysBuilt ? built.parts.map((p) => C.rq(0x10, p.at, p.size)) : [C.rq(0x10, base, C.SPAN)];
  for (const raw of tell(msgs)) {
    const p = parseDt1(Uint8Array.from(raw), C.MODEL);
    assert.ok(p?.ok, 'a DT1 with a good checksum');
    const part = built.parts.find((x) => base + x.at === addrToInt(p.addr));
    assert.equal(p.data.length, part?.size, `block at ${addrToInt(p.addr).toString(16)}`);
    out.set(p.data, part.offset); keys.push(part.key);
  }
  assert.equal(new Set(keys).size, built.parts.length, 'every block answered');
  return { data: out, keys };
}
const differ = (built, a, b) => built.params.filter((p) => !p.get && Array.from({ length: p.nibbles || 1 }, (_, i) => p.offset + i).some((i) => a[i] !== b[i])).map((p) => `${p.key} ${p.name}`);
/** Every value somewhere in its range (the same for a seed); effect slots within what their type takes. */
function mixed(obj, built, blocks, seed) {
  const d = obj.init();
  let s = seed;
  const next = (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
  for (const p of built.params) if (!p.get && !p.fxSlot) writeParam(d, { ...p, set: undefined }, p.min + next(p.max - p.min + 1));
  if (built === toneBuilt) C.apParam && (d[C.apParam.offset] = 1 + next(125));
  if (built === patchBuilt) for (const i of [0, 1]) { const o = built.parts.find((p) => p.key === `p${i}`).offset; d[o + 1] = 87; d[o + 2] = next(7); }
  for (const b of blocks) for (const p of b.slots) { const v = p.dynamic(d); if (!v.hidden) writeParam(d, p, v.min + next(v.max - v.min + 1)); }
  return d;
}
const nameAt = (a) => readText(parseDt1(Uint8Array.from(tell(C.rq(0x10, a, 12))[0]), C.MODEL).data, 0, 12);

test('V-Synth GT OS: identity, Device ID, INIT TONE and INIT PATCH', { skip }, () => {
  assert.equal(unit().deviceId, 0x10, 'Device ID 17, the editor\'s default');
  const [who] = tell([[0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]]);
  assert.deepEqual(Array.from(who), [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x21, 0x02, 0, 0, 0, 1, 0, 0, 0xf7]);
  assert.equal(def.describeIdentity(who), 'V-Synth GT');
  assert.equal(tell([[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]).length, 1);
  assert.equal(tell([[0xf0, 0x7e, 0x11, 0x06, 0x01, 0xf7]]).length, 0, 'another Device ID gets no answer');
  for (const [built, base, init] of [[toneBuilt, C.TEMP_TONE, initTone], [patchBuilt, C.TEMP_PATCH, initPatch]]) assert.deepEqual(differ(built, init(), ask(built, base).data), []);
});

test('V-Synth GT OS: its parameter tables are the editor\'s (ranges, defaults, packed fields)', { skip }, () => {
  const m = unit().m, s16 = (v) => (v << 16) >> 16;
  let n = 0;
  for (const [frame, T, builts] of [['tone', TONE, [toneBuilt]], ['patch', PATCH, [patchBuilt, sysBuilt]]]) {
    const { ptab } = shown.FRAMES[frame];
    for (const id of new Set(builts.flatMap((b) => b.params.map((p) => p.fwId)).filter((x) => x !== undefined))) {
      const f = T.P[id];
      if (!f) continue;
      const e = ptab + 12 * id, bits = m.r8(e + 2) << 24 >> 24, [lo, hi] = shown.range(m, frame, id);
      assert.deepEqual(T.PACK[id], [m.r16(e), Math.abs(bits), m.r8(e + 3)], `${f[0]}: packed field`);
      if (f[5][0]?.[0] === 'E') { n++; continue; } // an effect slot: its range is the type's
      assert.equal(f[3] - f[2], hi - lo, `${f[0]}: range`);
      assert.equal(f[4] - f[2], s16(m.r16(e + 6)) - lo, `${f[0]}: default`);
      n++;
    }
  }
  assert.ok(n > 900, `${n} parameters`);
});

test('V-Synth GT OS: the texts the editor shows are the OS\'s display texts', { skip }, () => {
  const m = unit().m, plain = (s) => String(s).replace(/\[(.*?)\]/, ' $1').trim().replace(/^\+0\b/, '0').replace(/^\+/, '').replace(/\s+/g, ' ').toLowerCase().replace(/^(cc\d\d) .*/, '$1');
  // drawn by the page scripts, the display routine gives the bare number or nothing: note names, lists, note values
  const drawn = /Category|Current Zone|Range|Keyboard Velocity|End Point|Knob Set|^OSC \d Wave$|Start Offset|^Env .* Time$|LFO \d Rate|Step \d+ Velocity|Velocity Curve|Tempo|Grid|MIDI Ch|Type$|Track \d+ Zone|Number of|Track \d+ .*Rate/;
  let n = 0;
  for (const [frame, built] of [['tone', toneBuilt], ['patch', patchBuilt], ['patch', sysBuilt]]) for (const p of built.params) {
    if (p.unused || p.fwId === undefined || p.fxSlot || p.kind === 'char' || (/^\D+\d+_/.test(p.key) && !/^(t0|e0|l0|ca0|st0|p\d|s\d)_/.test(p.key)) || drawn.test(p.label) || drawn.test(p.name)) continue;
    const shift = p.min - shown.range(m, frame, p.fwId)[0] + m.r16(shown.FRAMES[frame].ptab + 12 * p.fwId + 4), step = Math.max(1, Math.floor((p.max - p.min) / 32));
    for (let v = p.min; v <= p.max; v += step) {
      const os = [0, 1].map((u) => plain(shown.text(m, frame, p.fwId, v - shift, u)));
      const mine = plain(p.options?.find(([x]) => x === v)?.[1] ?? formatParam(p, v));
      assert.ok(os.includes(mine), `${p.key} ${p.label} ${v}: "${mine}", the OS "${os[1]}"`);
      n++;
    }
  }
  assert.ok(n > 5000, `${n} values`);
});

test('V-Synth GT OS: whole sends arrive in the temporary memory only; Store writes the user memory only', { skip }, () => {
  for (const [obj, built, blocks, user] of [[tone, toneBuilt, C.TONE_SLOTS, C.userTone], [patch, patchBuilt, C.PATCH_SLOTS, C.userPatch]]) {
    const temp = () => (obj === tone ? C.tempTone(edit.part) : C.TEMP_PATCH);
    for (const n of [0, 5, (obj === tone ? C.TONES : C.PATCHES) - 1]) {
      const d = mixed(obj, built, blocks, 7 + n), stored = mixed(obj, built, blocks, 99 + n);
      edit.part = n & 1;
      assert.deepEqual(tell(obj.slots.store(n >> 7, n & 127, ctx, stored)), []);
      assert.deepEqual(tell(obj.sendAll.build(d, ctx)), []);
      assert.deepEqual(differ(built, d, ask(built, temp()).data), [], 'the temporary memory holds what was sent');
      const back = ask(built, user(n));
      assert.deepEqual(differ(built, stored, back.data), [], 'the user memory what was stored');
      assert.equal(back.keys.length, built.parts.length);
    }
  }
  edit.part = 0;
});

test('V-Synth GT OS: every parameter\'s own message, at both ends of its range', { skip }, () => {
  for (const [obj, built, base] of [[tone, toneBuilt, C.TEMP_TONE], [patch, patchBuilt, C.TEMP_PATCH], [system, sysBuilt, 0]]) {
    for (const end of ['min', 'max']) {
      const d = ask(built, base).data;
      for (const p of obj.params) {
        // a patch or tone number loads one (its own test); the slots go with their type below
        if (p.fxSlot || p.get || p.unused || /Bank Select (M|L)SB|Program Number/.test(p.name)) continue;
        if (built !== sysBuilt && /^[a-z]+(\d+)_/.test(p.key) && Number(/^[a-z]+(\d+)_/.exec(p.key)[1]) > 1) continue;
        writeParam(d, p, p[end]);
        tell(p.send(p[end], ctx, d));
      }
      assert.deepEqual(differ(built, d, ask(built, base).data), [], `${obj.key} at ${end}`);
    }
  }
  tell(system.sendAll.build(system.init(), ctx));
});

test('V-Synth GT OS: an effect type goes with its values; the AP-Synthesis lists', { skip }, () => {
  tell(tone.sendAll.build(initTone(), ctx));
  let d = initTone(), n = 0;
  for (const b of C.TONE_SLOTS.filter((x) => !/^c[ab]([1-9]|1\d)$/.test(x.key) && x.kind !== 'aps')) {
    for (const [v] of b.typeParam.options) { writeParam(d, b.typeParam, v); tell(b.typeParam.send(v, ctx, d)); n++; if (v % 5 === 0) assert.deepEqual(differ(toneBuilt, d, ask(toneBuilt, C.TEMP_TONE).data), [], `${b.key} type ${v}`); }
  }
  assert.ok(n > 100, `${n} types`);
  const [wave, model] = ['ap_wave', 'ap_model'].map((k) => tone.params.find((p) => p.key === k));
  for (let w = 1; w < C.AP_WAVES.length; w++) {
    writeParam(d, wave, w); tell(wave.send(w, ctx, d));
    for (const [v] of model.dynamic(d).options) {
      writeParam(d, model, v); tell(model.send(v, ctx, d));
      assert.deepEqual([wave.get(d), model.get(d)], [w, v], `${C.AP_WAVES[w]} with ${C.AP_MODELS[v - 1]}`);
    }
  }
  assert.deepEqual(differ(toneBuilt, d, ask(toneBuilt, C.TEMP_TONE).data), []);
});

test('V-Synth GT OS: selecting a patch or a tone; what loads and what does not', { skip }, () => {
  const p0 = patchBuilt.parts.find((p) => p.key === 'p0').offset, p1 = patchBuilt.parts.find((p) => p.key === 'p1').offset;
  for (const n of [300, 301, 895]) tell(tone.slots.store(n >> 7, n & 127, ctx, setName(initTone(), `Tone ${n}`)));
  const made = (name, a, b) => { const d = setName(initPatch(), name); d.set([87, a >> 7, a & 127], p0 + 1); d.set([87, b >> 7, b & 127], p1 + 1); return d; };
  tell(patch.slots.store(3, 127, ctx, made('Patch 512', 300, 895)));
  tell(patch.slots.store(0, 9, ctx, made('Patch 10', 301, 300)));
  const names = () => [C.TEMP_PATCH, C.tempTone(0), C.tempTone(1)].map((a) => nameAt(a).trim());
  tell(patch.slots.recall(3, 127, ctx));
  assert.deepEqual(names(), ['Patch 512', 'Tone 300', 'Tone 895']);
  // System's whole send leaves out the patch number, so the patch being edited stays
  tell(C.writeAt(0x10, C.TEMP_PATCH, [88]));
  tell(system.sendAll.build(system.init(), ctx));
  assert.deepEqual(names(), ['Xatch 512', 'Tone 300', 'Tone 895']);
  // the list on the System page, and the parts' lists on the Patch page
  const s = ask(sysBuilt, 0).data, pick = system.params.find((p) => p.key === 's0_patch');
  assert.equal(pick.get(s), 87 * 16384 + 511);
  writeParam(s, pick, 87 * 16384 + 9);
  tell(pick.send(0, ctx, s));
  assert.deepEqual(names(), ['Patch 10', 'Tone 301', 'Tone 300']);
  const d = ask(patchBuilt, C.TEMP_PATCH).data, lower = patch.params.find((p) => p.key === 'p1_tone');
  writeParam(d, lower, 87 * 16384 + 895);
  tell(lower.send(0, ctx, d));
  assert.deepEqual(names(), ['Patch 10', 'Tone 301', 'Tone 895']);
  edit.part = 0; tell(tone.slots.recall(2, 44, ctx));
  edit.part = 1; tell(tone.slots.recall(2, 45, ctx));
  edit.part = 0;
  assert.deepEqual(names(), ['Patch 10', 'Tone 300', 'Tone 301']);
  // a whole patch send names both tones, so it loads the stored ones (the Patch page says so)
  tell(C.writeAt(0x10, C.tempTone(0), [88]));
  assert.equal(names()[1], 'Xone 300');
  tell(patch.sendAll.build(ask(patchBuilt, C.TEMP_PATCH).data, ctx));
  assert.equal(names()[1], 'Tone 300');
});

test('V-Synth GT OS: its receiver\'s rules', { skip }, () => {
  const a = C.userTone(9) + 13, at = (x, n = 1) => tell(C.rq(0x10, x, n)).flatMap((r) => Array.from(r).slice(11, -2));
  const put = (v, dev = 0x10) => tell(C.writeAt(dev, a, [v]));
  put(70); assert.deepEqual(at(a), [70]);
  put(71, 0x11); assert.deepEqual(at(a), [70], 'another Device ID');
  put(72, 0x7f); assert.deepEqual(at(a), [72], 'the broadcast Device ID');
  const bad = C.writeAt(0x10, a, [73]); bad[bad.length - 2] ^= 1;
  tell([bad]); assert.deepEqual(at(a), [73], 'a DT1 with a bad checksum is stored all the same');
  const long = (n) => tell(C.writeAt(0x10, a, [80 + (n & 7), ...Array(n - 1).fill(1)]));
  long(499); assert.deepEqual(at(a), [83], 'a message of 512 bytes');
  long(500); assert.deepEqual(at(a), [83], 'one of 513 bytes is dropped');
  // the V-Synth's own messages (model 00 53) reach the GT's tones too; model 00 24 (wave names) and Device ID 7E do nothing
  const m53 = (addr, v) => { const b = [...addr, v]; return [0xf0, 0x41, 0x10, 0x00, 0x53, 0x12, ...b, (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127, 0xf7]; };
  tell(C.writeAt(0x10, C.TEMP_TONE + 14, [60])); tell([m53([0x10, 0, 0, 14], 66)]);
  assert.deepEqual(at(C.TEMP_TONE + 14), [66]);
  const u = unit(), before = Buffer.from(u.m.bus.m.subarray(0, 0x1d1e000));
  for (const [dev, model] of [[0x10, [0, 0x24]], [0x7e, [0, 0x53]], [0x7e, C.MODEL], [0x10, [0, 0x10]], [0x10, [0x46]], [0x10, [0x6a]]]) for (const top of [0, 1, 0x10, 0x20, 0x40, 0x41, 0x50, 0x60]) {
    const b = [top, 0, 0, 0, 1];
    tell([[0xf0, 0x41, dev, ...model, 0x12, ...b, (128 - ((top + 1) & 127)) & 127, 0xf7]]);
  }
  assert.ok(before.equals(u.m.bus.m.subarray(0, 0x1d1e000)), 'nothing below the receiver\'s own work area changed');
});

test('V-Synth GT OS: the editor\'s requests and the demo unit answer as the OS does', { skip }, () => {
  const sim = def.simulate(), same = (m) => assert.deepEqual((sim.handle(Uint8Array.from(m)) || []).map((x) => Array.from(x)), tell([m]).map((x) => Array.from(x)));
  // the same memory on both sides first
  tell(system.sendAll.build(system.init(), ctx)); for (const m of system.sendAll.build(system.init(), ctx)) sim.handle(Uint8Array.from(m));
  const load = [...patch.slots.store(1, 3, ctx, mixed(patch, patchBuilt, C.PATCH_SLOTS, 3)), ...tone.slots.store(0, 4, ctx, mixed(tone, toneBuilt, C.TONE_SLOTS, 4)), ...tone.slots.store(6, 5, ctx, mixed(tone, toneBuilt, C.TONE_SLOTS, 5))];
  const p = patch.init(); p.set([87, 0, 4], patchBuilt.parts.find((x) => x.key === 'p0').offset + 1); p.set([87, 6, 5], patchBuilt.parts.find((x) => x.key === 'p1').offset + 1);
  load.push(...patch.slots.store(1, 4, ctx, p), patch.slots.recall(1, 4, ctx), C.writeAt(0x10, C.TEMP_TONE + 0x70, Array.from({ length: 0x40 }, (_, i) => i & 1)));
  for (const m of load) same(Array.from(m));
  same([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  for (const [a, n] of [[C.TEMP_PATCH, C.SPAN], [C.tempTone(0), C.SPAN], [C.tempTone(1), C.SPAN], [C.userTone(4), C.SPAN], [C.userPatch(131), 2 * C.SPAN], [C.SETUP, 14], [C.SYSTEM, 30], [C.SYSTEM + 0x2000, 29], [C.TEMP_TONE + 0x70, 0x20], [C.TEMP_TONE + 0x75, 4], [C.userTone(4), 0]]) same(C.rq(0x10, a, n));
});

test('V-Synth GT OS: generated tones, and the messages of a morph step', { skip }, async () => {
  const G = await import('../js/devices/generic/generator.js'), c = { ...ctx, channel: 0, data: {}, settings: {} }, a = tone.init();
  let was = a, steps = 0;
  tell(tone.sendAll.build(a, c));
  for (let s = 1; s <= 6; s++) {
    // odd steps: a random tone; even ones: half way to the first tone. The page sends the whole tone where it gets no list
    const d = s % 2 ? G.child(tone, a, a, 'random', { random: G.rng(s), ctx: c }) : G.child(tone, was, a, 'morph', { t: 0.5, ctx: c });
    const changes = G.changeMessages(tone, was, d, c), msgs = changes ? changes.flatMap((x) => x.out) : tone.sendAll.build(d, c);
    if (changes) steps++;
    for (const p of tone.params) { const v = { ...p, ...p.dynamic?.(d, c) }; if (!v.hidden && v.min !== undefined) { const x = readParam(d, p); assert.ok(x >= v.min && x <= v.max, `${p.key} ${v.label}: ${x} in ${v.min} to ${v.max}`); } }
    tell(msgs);
    const os = ask(toneBuilt, C.TEMP_TONE).data;
    assert.deepEqual(tone.params.filter((p) => !p.hidden && !p.dynamic?.(d, c)?.hidden && readParam(os, p) !== readParam(d, p)).map((p) => p.key), []);
    was = d;
  }
  assert.ok(steps > 0, 'a change list was sent');
});

const DISK = new URL('re/roland/vsynthgt/disk/vol1/Internal.prj/', ROOT);
test('V-Synth GT OS: the factory\'s tone and patch files, read, sent, read back and written', { skip: skip || (!fs.existsSync(DISK) && 'needs the factory files') }, () => {
  for (const [dir, F, obj, built, step] of [['Tone', TONE_FILE, tone, toneBuilt, 40], ['Patch', PATCH_FILE, patch, patchBuilt, 40]]) {
    const at = new URL(`${dir}/`, DISK), files = fs.readdirSync(at).filter((f) => f.toLowerCase().endsWith(F.ext));
    assert.ok(files.length > 300);
    files.forEach((f, i) => {
      const bytes = new Uint8Array(fs.readFileSync(new URL(encodeURIComponent(f), at))), d = readFile(F, bytes);
      assert.ok(d, f);
      assert.ok(Buffer.from(writeFile(F, d)).equals(Buffer.from(bytes)), `${f} written back byte for byte`);
      if (i % step) return;
      tell(obj.slots.store(1, 1, ctx, d));
      assert.deepEqual(differ(built, d, ask(built, (obj === tone ? C.userTone : C.userPatch)(129)).data), [], f);
    });
  }
});

// the OS does not look at the sum
test('V-Synth GT OS: a whole message with a wrong header changes nothing and gets no answer', { skip }, async () => { for (const obj of [system, patch, tone]) await headerCheck({ model: C.MODEL, obj, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'], send: (m) => tell([Array.from(m)]) }); });

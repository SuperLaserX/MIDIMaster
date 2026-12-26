// The DSS-1 editor against the unit's own system program 3.6 (tools/korg/dss1/board.mjs and check.mjs).
// Skips without the images (they stay on this computer). The long check of every page is `node tools/korg/dss1/check.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dss1.js';
import * as P from '../js/devices/defs/korg-dss1-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/dss1/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have() }, { M, fnOf, BY_KEY } = P, [program, multisound] = def.objects, { stateOf } = def._test, u8 = (m) => Uint8Array.from(m);
const split = (b) => { const out = []; let at = 0; for (let i = 0; i < b.length; i++) if (b[i] === 0xf7) { out.push(u8(b.slice(at, i + 1))); at = i + 1; } if (at < b.length) out.push(u8(b.slice(at))); return out; };
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; };

/** The emulated unit with the app's side of a device: messages go at the cable's speed, then the pause the definition gives them. */
function start(g = {}) {
  const unit = new K.Unit(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), sent = [], errors = [], obj = { data: null }; // the app makes ctx anew each time
  const paced = (out) => { let got = []; for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) { sent.push(u8(m)); got = [...got, ...split(unit.tell(m, Math.max(1, def.gapAfter(u8(m)))))]; } return got; };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); }, error: (e) => errors.push(e.message), setSlotName() {}, ...g }, get data() { return obj.data; }, toast() {}, send: paced,
    request: async (b, match, decode) => { sent.push(u8(b)); const r = split(unit.ask(b)).find((m) => match(m)); assert.ok(r, `answer to ${Array.from(b.slice(4, 8))}`); return decode(r); } };
  return { unit, sent, errors, obj, api, paced, get ctx() { return fresh(); }, stored: (i) => u8([...unit.ram(0xa950 + 80 * i, 80), ...unit.ram(0xbc00 + 8 * i, 8)]), edit: () => u8([...unit.edit(), ...unit.ram(0xbd00, 8)]) };
}

test('which model, its nine modes, and Play mode from each', opt, () => {
  const x = start(), { unit } = x, ctx = x.ctx;
  assert.deepEqual([...unit.ask(M.ask(ctx))], [0xf0, 0x42, 0x30, 0x0b, 0xf7]); assert.equal(unit.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { quiet: 200 }).length, 0, 'no answer to the universal request');
  assert.equal(unit.mode(), 6, 'without a disk it starts in System mode');
  const titles = { F1: [1, /SAMPLE MODE/, 'Sample'], F2: [2, /EDIT SAMPLE/, 'Edit Sample'], F3: [3, /CREATE W\.FORM/, 'Create Waveform'], F4: [4, /M\.SOUND MODE/, 'Multi Sound'], F5: [5, /MIDI MODE/, 'MIDI'], F7: [7, /DISK UTILITY/, 'Disk Utility'], F8: [8, /PROGRAM PARAMETER/, 'Program Parameter'] };
  unit.play(); assert.equal(unit.mode(), 0);
  for (const [key, [mode, title, text]] of Object.entries(titles)) {
    unit.u.press(key, 45); unit.u.run(300); assert.equal(unit.mode(), mode, key); assert.match(unit.lcd()[0], title); assert.equal(P.MODES[mode], text);
    // a single change waits in the unit's queue while it is in another mode ...
    const d = u8([...unit.edit(), 32, 32, 32, 32, 32, 32, 32, 32]), was = d[8]; d[8] = (was + 5) % 64; unit.tell(M.value(ctx, 8, d), 30); assert.equal(unit.edit()[8], was, `${key}: not taken yet`);
    // ... and the editor's own change brings it to Play mode first
    d[8] = (was + 9) % 64; x.paced(program.sendParam(BY_KEY.get('reso'), d[8], d, ctx)); unit.u.run(40); assert.equal(unit.mode(), 0, key); assert.equal(unit.edit()[8], d[8], key);
  }
  assert.equal(unit.tell(M.play(ctx), 100).length, 0, 'in Play mode "go to Play mode" does nothing'); assert.equal(unit.mode(), 0);
});

test('programs through the editor: sent, shown on the unit\'s pages, written, read back with their names', opt, async () => {
  const x = start(), { unit } = x; unit.play(); assert.equal(fnOf(unit.ask(M.setList(x.ctx, K.LIST))), 0x23);
  for (const i of [0, 1, 37, 64, 77, 110, 127]) {
    const d = K.pattern(i), n = i % 32; unit.play();
    x.paced(program.slots.store(0, n, x.ctx, d)); unit.u.run(60);
    const e = P.tidy(d); e[62] = unit.edit()[62];
    assert.deepEqual(x.stored(n), e, `pattern ${i} in program ${n + 1}`); assert.ok(await program.slots.stored(x.api, 0, n, d));
    assert.deepEqual(K.wrongPages(unit, d), [], `pattern ${i}`);
  }
  unit.play(); const names = []; await program.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[5], 'PAT 037'); assert.equal(names[13], 'PAT 077'); assert.equal(names.length, 32);
  // open: the stored program with its name goes into the editor and into the unit's sound
  unit.ask(M.dump(x.ctx, P.initProgram())); const d = await program.slots.fetch(x.api, 0, 5); unit.u.run(400);
  assert.deepEqual(d, x.stored(5)); assert.deepEqual(x.edit(), x.stored(5)); assert.match(unit.lcd().join('|'), /PLAY SOUND:PAT 037\s*\|\s*LOADED FROM HOST/);
  assert.ok(!x.sent.some((m) => (m[0] & 0xf0) === 0xc0), 'the editor sends no program change');
  // the unit's own program message has no name: sent back as it is, the unit refuses it
  const own = unit.ask(M.request(x.ctx, 5)); assert.equal(own.length, 86); assert.equal(fnOf(unit.ask(own)), 0x24); assert.match(unit.lcd().join(' '), /DATA LOAD ERROR/);
  unit.play(); assert.equal(fnOf(unit.ask(def.rewriteOnSend(own, x.ctx)[1])), 0x23, 'through the editor it gets a blank name and is taken');
});

test('every value of every setting as the editor sends it: the unit holds it and shows it; the three it does not pass on go as a whole program', opt, () => {
  const x = start(), { unit } = x, base = P.initProgram(); unit.play(); assert.equal(fnOf(unit.ask(M.setList(x.ctx, K.LIST))), 0x23); unit.ask(M.dump(x.ctx, base));
  let n = 0;
  for (const p of P.PARAMS) {
    if (p.readOnly) continue;
    const values = p.options ? p.options.map(([v]) => v) : p.size === 2 ? [0, 1, 127, 128, 255, 256, 499, 500] : Array.from({ length: p.max - p.min + 1 }, (_, k) => p.min + k);
    for (const v of values) {
      const d = x.edit(); writeParam(d, p, v);
      const out = program.sendParam(p, v, d, x.ctx), whole = out.some((m) => m[4] === 0x40); assert.equal(whole, P.DEAF.has(p.offset), p.key);
      x.paced(out);
      assert.deepEqual(unit.edit(), d.subarray(0, 80), `${p.key} = ${v}`); n++;
    }
    assert.deepEqual(K.wrongPages(unit, x.edit(), [p.page]), [], p.key); unit.play();
  }
  assert.ok(n > 3100, `${n} values`);
});

test('every setting through the editor leaves the unit\'s two programs as the whole program does; bare single changes of five do not', opt, () => {
  const x = start(), { unit } = x; unit.play(); assert.equal(fnOf(unit.ask(M.setList(x.ctx, K.LIST))), 0x23);
  const base = P.withName(K.pattern(58), 'BASE'), where = K.settled(unit, base), was = K.held(unit); assert.ok(where.length > 24000);
  /** The places a whole program with `to` moves, and those of them that `messages` after `base` leave different. */
  const compare = (to, messages) => {
    K.whole(unit, to); const a = K.held(unit); K.whole(unit, base); messages(); unit.u.run(250); const s = K.held(unit);
    const moved = where.filter((i) => a[i] !== was[i]); return [moved.length, moved.filter((i) => s[i] !== a[i]).map(K.heldAt)];
  };
  let n = 0;
  for (const p of P.PARAMS) {
    if (p.readOnly) continue;
    const now = readParam(base, p), values = (p.options ? p.options.map(([v]) => v) : [p.min, p.max, (p.min + p.max) >> 1]).filter((v) => v !== now).slice(0, 2); let seen = 0;
    for (const v of values) {
      const to = base.slice(); writeParam(to, p, v);
      const [moved, wrong] = compare(to, () => x.paced(program.sendParam(p, v, to, x.ctx))); seen += moved; n++;
      assert.deepEqual(wrong, [], `${p.key} = ${v}`);
    }
    assert.ok(seen > 0, `${p.key}: the whole program moves something that is compared`);
  }
  assert.ok(n >= 140, `${n} changes`);
  // the unit's own faults, seen by the same comparison: these single changes are stored and not passed on to the voices
  const bare = (o) => { const to = base.slice(); for (const [k, v] of Object.entries(o)) writeParam(to, BY_KEY.get(k), v); return compare(to, () => { for (const k of Object.keys(o)) unit.tell(M.value(x.ctx, BY_KEY.get(k).offset, to), 60); })[1]; };
  for (const [k, v] of [['time2', 500], ['invert2', 1 - readParam(base, BY_KEY.get('invert2'))], ['uniDetune', (readParam(base, BY_KEY.get('uniDetune')) + 3) % 8]]) assert.ok(bare({ [k]: v }).length > 0, k);
  // after-touch to the VCF: the amount alone clears it in the Cutoff mode, and in the wrong order the amount is lost
  assert.ok(bare({ atVcfMode: 1, atVcf: 9 }).length > 0 || bare({ atVcfMode: 0, atVcf: 9 }).length > 0, 'one of the two orders is wrong for each mode');
  assert.ok(bare({ atVcf: 9, atVcfMode: 0 }).length > 0, 'mode MG Mod: the mode last clears the amount');
  assert.deepEqual(bare({ atVcf: 9, atVcfMode: 1 }), [], 'mode Cutoff: the mode last'); assert.deepEqual(bare({ atVcfMode: 0, atVcf: 9 }), [], 'mode MG Mod: the amount last');
});

test('what the unit warns of follows its range limit', opt, () => {
  const x = start(), { unit } = x; unit.play(); unit.ask(M.setList(x.ctx, K.LIST.slice(0, 2)));
  for (const [top, orig, rate, limit] of [[72, 60, 0, 0], [67, 60, 0, 5], [60, 60, 0, 12], [70, 60, 1, 7], [60, 60, 3, 5], [80, 60, 0, 120]]) {
    const m = P.initMultisound(); m[P.SOUND_AT] = top; m[P.SOUND_AT + 1] = orig; m[P.SOUND_AT + 20] = rate; m[12] = P.highestShift(m);
    unit.play(); assert.equal(fnOf(unit.ask(M.msDump(x.ctx, 0, m))), 0x23);
    for (const [range, polarity, int] of [[3, 0, 30], [12, 0, 1], [0, 0, 0], [5, 1, 127], [8, 0, 16], [6, 0, 11], [5, 0, 10]]) {
      const d = set(P.initProgram(), { ms1: 0, ms2: 1, bendRange: range, abPolarity: polarity, abInt: int }); unit.play(); unit.ask(M.dump(x.ctx, d));
      assert.equal(unit.edit()[62], limit, 'the limit is 12 less the highest key shift'); assert.deepEqual(K.wrongPages(unit, d, [19, 61]), [], `limit ${limit}, range ${range}, bend ${polarity}/${int}`);
    }
  }
});

test('multisounds through the editor: list, settings, changes, the name', opt, async () => {
  const x = start(), { unit } = x, p = (k) => multisound.params.find((q) => q.key === k); unit.play();
  // three multisounds as a host would load them
  unit.ask(M.setList(x.ctx, [{ name: 'KICK', words: 4000 }, { name: 'SNARE', words: 6000 }, { name: 'TOM', words: 9000 }]));
  const made = (i) => { const d = P.withMsName(P.initMultisound(), ['KICK', 'SNARE', 'TOM'][i]); d[11] = 3 | (i === 1 ? 0x40 : 0); d[8] = [4000, 6000, 9000][i] & 255; d[9] = [4000, 6000, 9000][i] >> 8;
    for (let k = 0; k < 3; k++) { const at = P.SOUND_AT + k * P.SOUND_SIZE, a = 20000 * i + 3000 * k; d.set([48 + 12 * k + (k === 2 ? 43 : 0), 40 + 12 * k, 60 + k, 50 + k, 30 + k, a & 255, (a >> 8) & 255, a >> 16, k, 0, 0, 0xb8, 0x0b, 0, 100, 1, 0, 0x20, 3, 0, (k === 1 ? 0x40 : 0) | k], at); }
    d[12] = P.highestShift(d); return d; };
  for (let i = 0; i < 3; i++) { unit.play(); assert.equal(fnOf(unit.ask(M.msDump(x.ctx, i, made(i)))), 0x23); }
  const names = []; await multisound.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names, ['KICK', 'SNARE', 'TOM']); assert.equal(multisound.slots.count(0, x.ctx), 3);
  const d = await multisound.slots.fetch(x.api, 0, 1), used = P.SOUND_AT + 3 * P.SOUND_SIZE; assert.deepEqual(d, made(1)); assert.deepEqual(d.subarray(0, used), u8(unit.ram(0xe000 + 349, used)), 'the unit\'s own bytes');
  await assert.rejects(multisound.slots.fetch(x.api, 0, 3), /has 3 multisounds/);
  // the unit's pages show what the editor shows (M.SOUND mode: F2 tune, level, cutoff of a sound; F3 its keys)
  assert.deepEqual([readParam(d, p('tune1')), readParam(d, p('level1')), readParam(d, p('cutoff1')), readParam(d, p('transpose1')), readParam(d, p('rate2')), readParam(d, p('loop'))], [-3, 51, 31, 1, 2, 1]);
  // changes: written at once, one multisound at a time, read back equal
  const e = d.slice(); writeParam(e, p('tune0'), 17); writeParam(e, p('level2'), 64); writeParam(e, p('loopStart1'), 123456); writeParam(e, p('loopLength1'), 2222); writeParam(e, p('top0'), 70); writeParam(e, p('loop'), 0); writeParam(e, p('transpose0'), 1);
  x.obj.data = e; assert.equal(multisound.sendParam(p('tune0'), 17, e, x.ctx), null); await stateOf(x.ctx).writing; assert.deepEqual(x.errors, []);
  assert.deepEqual(u8(unit.ram(0xe000 + 349, P.SOUND_AT + 3 * P.SOUND_SIZE)), e.subarray(0, P.SOUND_AT + 3 * P.SOUND_SIZE)); assert.equal(e[12], P.highestShift(e));
  assert.deepEqual(P.msOf(unit.ask(M.multisound(x.ctx, 1))).data, e);
  // from another mode: the editor waits for Play mode before the long message goes
  unit.u.press('F5', 45); unit.u.run(300); assert.equal(unit.mode(), 5); writeParam(e, p('cutoff0'), 7); multisound.sendParam(p('cutoff0'), 7, e, x.ctx); await stateOf(x.ctx).writing;
  assert.deepEqual(x.errors, []); assert.equal(unit.mode(), 0); assert.equal(unit.ram(0xe000 + 349 + P.SOUND_AT + 4, 1)[0], 7);
  // a new name: in the multisound and in the unit's list, whose length stays
  const f = multisound.nameField.set(e.slice(), 'SNARE 2'); x.obj.data = f; multisound.nameField.send(f, x.ctx); await stateOf(x.ctx).writing; assert.deepEqual(x.errors, []);
  assert.deepEqual(P.listOf(unit.ask(M.list(x.ctx))), [{ name: 'KICK', words: 4000 }, { name: 'SNARE 2', words: 6000 }, { name: 'TOM', words: 9000 }]);
  unit.ask(M.dump(x.ctx, set(P.initProgram(), { ms1: 1 }))); assert.match(unit.page(12)[1], /^02:SNARE 2\s+L=006000/);
});

test('a multisound of 16 sounds on a main processor that is too slow: the damage is found, and the kept copy goes back when it can', opt, async () => {
  const x = start(), { unit } = x, p = (k) => multisound.params.find((q) => q.key === k), asked = [], speed = (mhz) => { unit.u.clock = mhz; unit.u.cpu.cycles = (unit.u.voice.cycles * mhz) / 2; }; unit.play();
  const d = P.withMsName(P.initMultisound(), 'BIG'); d[11] = 16; P.putWord24(d, 8, 9600);
  for (let i = 0; i < 16; i++) { const at = P.SOUND_AT + P.SOUND_SIZE * i, from = 600 * i; d.set([30 + 6 * i, 28 + 6 * i, 60 + (i % 9), 40 + i, 20 + i], at); [600, from, 600, from + 100 + i, 500 - i].forEach((v, k) => P.putWord24(d, at + 5 + 3 * k, v)); d[at + 20] = i & 3; }
  d[12] = P.highestShift(d);
  unit.ask(M.setList(x.ctx, [{ name: 'BIG', words: 9600 }])); assert.equal(fnOf(unit.ask(M.msDump(x.ctx, 0, d))), 0x23);
  x.api.setData = (v) => { x.obj.data = v; }; let then = () => {}; x.api.confirm = async (...a) => { asked.push(a); then(); return true; };
  const table = () => u8(unit.ram(0xe000, d.length)), change = async (v) => { writeParam(x.obj.data, p('tune0'), v); multisound.sendParam(p('tune0'), v, x.obj.data, x.ctx); await stateOf(x.ctx).writing; };
  x.obj.data = await multisound.slots.fetch(x.api, 0, 0); const was = x.obj.data.slice(); await change(11); assert.deepEqual(x.errors, []); assert.deepEqual(table(), x.obj.data); const good = x.obj.data.slice(); assert.notDeepEqual(good, was);
  // at 3 MHz the message is longer than its queue bears; back at full speed the kept copy arrives
  speed(3); then = () => speed(5); await change(-20); assert.equal(asked.length, 1); assert.match(x.errors[0], /as before the change/); assert.deepEqual(table(), good); assert.deepEqual(x.obj.data, good);
  // it stays slow: said plainly, and nothing more is sent
  speed(3); then = () => {}; await change(-21); assert.match(x.errors[1], /from disk again/); assert.equal(stateOf(x.ctx).ms, undefined); const n = x.sent.length; multisound.sendParam(p('tune0'), 1, x.obj.data, x.ctx); assert.equal(x.sent.length, n);
});

test('a complete dump, sent back into an emptied unit', opt, async () => {
  const x = start(), { unit } = x; unit.play();
  unit.ask(M.setList(x.ctx, [{ name: 'ONE', words: 100 }, { name: 'TWO', words: 200 }]));
  const ms = [0, 1].map((i) => { const d = P.withMsName(P.initMultisound(), ['ONE', 'TWO'][i]); d[P.SOUND_AT + 2] = 70 + i; d[8] = 100 * (i + 1); unit.play(); assert.equal(fnOf(unit.ask(M.msDump(x.ctx, i, d))), 0x23); return d; });
  const progs = [3, 9, 31].map((n) => { const d = K.pattern(n + 40); unit.play(); x.paced(program.slots.store(0, n, x.ctx, d)); unit.u.run(60); return [n, x.stored(n)]; });
  unit.u.press('F8', 45); unit.u.run(300); // the dump starts from another mode
  const results = [];
  for (const step of def.fullDump) {
    const req = def.requests.find((r) => r.label === step.request), out = (step.bytes ?? req.bytes)(x.ctx), list = Array.isArray(out[0]) ? out : [out];
    let got = []; for (const m of list.slice(0, -1)) x.paced([m]); got = split(unit.send(list[list.length - 1], { quiet: 250, done: (b) => b[b.length - 1] === 0xf7 })); unit.u.run(Math.max(1, def.gapAfter(u8(list[list.length - 1]))));
    const kept = got.filter((m) => step.accept?.(m)); results.push({ step, messages: kept, count: kept.length });
  }
  assert.equal(unit.mode(), 0); await def.afterFullDump({ results, ctx: x.ctx });
  const msgs = results.filter((r) => r.count).flatMap((r) => r.messages.map(u8)); assert.equal(msgs.length, 64 + 1 + 2, 'programs with their writes, the list, the two multisounds the unit counts');
  // empty the unit, then send the dump as the Branch Library does
  for (const [n] of progs) { unit.play(); x.paced(program.slots.store(0, n, x.ctx, P.initProgram())); } for (let i = 0; i < 2; i++) { unit.play(); unit.ask(M.msDump(x.ctx, i, P.initMultisound())); }
  unit.u.press('F5', 45); unit.u.run(300);
  let refused = 0;
  for (const m of msgs.filter((y) => !def.skipOnSend(y)).flatMap((y) => def.rewriteOnSend(y, x.ctx) ?? [y])) {
    const w = def.awaitOnSend(u8(m));
    if (!w) { x.paced([m]); continue; }
    const a = split(unit.ask(m)).find((r) => w.answer(r)); if (!a || !w.ok(a)) refused++; unit.u.run(Math.max(1, def.gapAfter(u8(m))));
  }
  assert.equal(refused, 0); for (const [n, d] of progs) assert.deepEqual(x.stored(n), d, `program ${n + 1}`);
  for (let i = 0; i < 2; i++) assert.deepEqual(u8(unit.ram(0xe000 + 349 * i, P.SOUND_AT + P.SOUND_SIZE)), ms[i].subarray(0, P.SOUND_AT + P.SOUND_SIZE));
  assert.deepEqual(P.listOf(unit.ask(M.list(x.ctx))).map((e) => e.name), ['ONE', 'TWO'], 'the list was not sent and is as it was');
});

test('what the unit refuses, and how long it takes', opt, () => {
  const x = start(), { unit } = x, ctx = x.ctx; unit.play();
  const d = P.initProgram(), h = [0xf0, 0x42, 0x30, 0x0b], timed = (m) => { const t0 = unit.u.voice.cycles; const a = unit.ask(m); return [fnOf(a) ?? a[4], (unit.u.voice.cycles - t0) / 2000 - m.length * 0.32]; };
  const [took, ms] = timed(M.dump(ctx, d)); assert.equal(took, 0x23); assert.ok(ms > 100 && ms < def.gapAfter(u8(M.dump(ctx, d))), `a program takes it ${Math.round(ms)} ms: the pause covers that`);
  assert.equal(timed([...h, 0x40, ...d.subarray(0, 80), 0xf7])[0], 0x24, 'a program without its name');
  assert.equal(timed([...h, 0x10, 32, 0xf7])[0], 0x24); assert.equal(timed([...h, 0x11, 32, 0xf7])[0], 0x22);
  assert.equal(timed(M.write(ctx, 31))[0], 0x21); assert.ok(timed(M.names(ctx))[1] < 200);
  assert.equal(unit.send([...h, 0x7f, 0xf7], { quiet: 150 }).length, 0, 'an unknown function: no answer');
  // Unison Voices and Assign Mode: the unit loses what arrives while it clears its voices; the definition's pause keeps the next change
  const reso = (v) => { const e = x.edit(); e[8] = v; return program.sendParam(BY_KEY.get('reso'), v, e, ctx); };
  for (let i = 0; i < 16; i++) for (const k of ['uniVoices', 'assign']) {
    const p = BY_KEY.get(k), v = p.options[i % p.options.length][0], e = x.edit(); writeParam(e, p, v);
    x.paced(program.sendParam(p, v, e, ctx)); x.paced(reso(i + 1)); assert.deepEqual([readParam(unit.edit(), p), unit.edit()[8]], [v, i + 1], `${k} ${v}, then resonance`);
  }
  let lost = 0;
  for (const [i, gap] of [0, 0.5, 1, 1.5, 2.5, 3, 4, 4.5].entries()) {
    const e = x.edit(); e[79] = i % 4; e[8] = 40 + i; unit.u.voice.midiIn([...M.value(ctx, 79, e)]); while (unit.u.voice.rx.length) unit.u.run(0.05);
    unit.u.run(gap); unit.u.voice.midiIn([...M.value(ctx, 8, e)]); unit.u.run(100);
    if (unit.edit()[8] !== 40 + i) { lost++; unit.tell([0xf7], 30); unit.ask(M.dump(ctx, P.initProgram())); unit.u.run(300); }
  }
  assert.ok(lost >= 4, `without the pause the change behind Unison Voices is lost (${lost} of 8)`);
  // a multisound and a delay keep it busy longer than other changes: the pauses cover that too
  for (const [k, v] of [['ms1', 5], ['ms2', 9], ['time1', 333], ['feedback1', 7], ['fx2', 9]]) {
    const p = BY_KEY.get(k), f = x.edit(); writeParam(f, p, v); const m = program.sendParam(p, v, f, ctx)[1];
    unit.u.voice.midiIn([...m, ...M.value(ctx, 8, f)]); let t = 0; while (unit.u.voice.rx.length) unit.u.run(0.1); f[8] = (f[8] + 1) % 64; unit.u.voice.midiIn([...M.value(ctx, 8, f)]);
    while (t < 300 && unit.edit()[8] !== f[8]) { unit.u.run(1); t++; } assert.ok(t < def.gapAfter(u8(m)), `${k}: busy ${t} ms, pause ${def.gapAfter(u8(m))} ms`); unit.u.run(50);
  }
  // the wave memory: 12 bits a word, by its place; an empty word reads 800h
  const pcm = unit.ask(M.pcm(ctx, 16, 20)); assert.equal(fnOf(pcm), 0x43); assert.deepEqual([...pcm.slice(17, 25)], [0, 0x40, 0, 0x40, 0, 0x40, 0, 0x40]);
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const x = start(), { unit } = x; unit.play(); const d = u8([...unit.edit(), 32, 32, 32, 32, 32, 32, 32, 32]); d[8] = (d[8] + 5) % 64;
  await ignoresOthers({ write: M.value(x.ctx, 8, d), request: M.request(x.ctx, 0), send: (m) => unit.ask(m), memory: () => unit.edit() });
});

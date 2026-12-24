// Yamaha VL7 and VL1-m: the VL1's editor for one element and 64 voices, and with the program change table, against their simulators (built from
// Yamaha's MIDI document; no firmware of either was at hand: docs/devices/yamaha-vl7.md). At the end: what the VL1's own OS does with a VL7's voice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vl1 from '../js/devices/defs/yamaha-vl1.js';
import vl7 from '../js/devices/defs/yamaha-vl7.js';
import vl1m from '../js/devices/defs/yamaha-vl1m.js';
import * as F from '../js/devices/defs/yamaha-vl1-format.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { importSysex } from '../js/core/mainlib/importers.js';

const UNITS = { VL1: vl1, VL7: vl7, 'VL1-m': vl1m };
const obj = (def, key) => def.objects.find((o) => o.key === key);
const ctx = { deviceId: 0, channel: 0, data: {} };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
function open(def) {
  const sim = def.simulate(), sent = [];
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: {}, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  return { sim, handle, sent, api: { g, ctx, send: (b) => { sent.push(Array.from(b)); handle(b); } } };
}

test('VL7, VL1-m: the parameters each unit has', () => {
  const at = (def) => obj(def, 'voice').params, seven = at(vl7);
  assert.equal(obj(vl7, 'voice').size, 1588);
  assert.equal(obj(vl1m, 'voice').size, 3068);
  assert.ok(seven.every((p) => p.offset + p.size <= 1588 && !/Element 2|Key Mode|Voice Mode|Split|Poly/.test(p.label)));
  // all of element 1 is there, and the common settings without the mark "VL1,1-m only"
  assert.equal(seven.filter((p) => p.msg.type === F.ELEMENT).length, at(vl1).filter((p) => p.msg.type === F.ELEMENT && p.msg.element === 0).length);
  const common = [...new Set(seven.filter((p) => p.msg.type === F.COMMON).map((p) => p.msg.at))];
  assert.deepEqual([27, 29, 30, 36, 37, 39, 41, 43, 45, 47, 49, 50, 53, 54, 59, 60, 61, 74, 75, 95].filter((o) => !common.includes(o)), []);
  assert.deepEqual(common.filter((o) => F.TWO_ELEMENTS.has(o)), []);
  for (const def of [vl7, vl1m]) {
    const V = obj(def, 'voice'), drawn = new Set(V.layout.flatMap((l) => l.rows?.flatMap((r) => r.keys) ?? V.params.filter((p) => p.group === l.group).map((p) => p.key)));
    assert.deepEqual(V.params.filter((p) => !drawn.has(p.key)), []);
    assert.deepEqual([...drawn].filter((k) => !V.params.some((p) => p.key === k)), []);
    assert.deepEqual([...new Set(V.params.map((p) => p.section))].filter((s) => !V.sections.some((x) => x.key === s)), []);
    // no text claims what was only seen in the VL1
    const texts = JSON.stringify([def.coverage, def.unitSetup, def.objects.map((o) => [o.note, o.groupInfo, o.sendAll, o.params.map((p) => [p.label, p.help])])]);
    assert.doesNotMatch(texts, /VL1(?!-m)|has no screen|without a screen/);
  }
  const sys = (def) => obj(def, 'system').params.map((p) => p.offset);
  assert.deepEqual(sys(vl7), sys(vl1));
  assert.deepEqual(sys(vl1).filter((o) => !sys(vl1m).includes(o)), [20, 22, 27, 28, 30, 31, 32, 33, 34, 35]);
  assert.equal(obj(vl7, 'voice').multi, undefined);
  assert.equal(obj(vl1m, 'voice').multi.count, 2);
});

test('VL7: every parameter goes into the unit, in every effect type; the changes name element 1', () => {
  const V = obj(vl7, 'voice');
  let n = 0;
  for (let mod = 0; mod < 10; mod++) {
    const o = open(vl7), d = V.init();
    d[F.MOD] = mod; d[F.FBD] = 1 + (mod % 3); d[F.REV] = 1 + (mod % 8); d[53] = mod % 3; d[56] = mod % 3; d[F.VOICE_MODE] = mod & 1; // (a VL1's Dual: no matter here)
    o.handle(V.sendAll.build(d, ctx));
    assert.deepEqual(o.sim.mem.voice, d);
    for (const end of ['max', 'min']) for (const p of V.params) {
      if (/^c(53|56|61|75|95)$/.test(p.key) || (mod && p.key[0] === 'e')) continue;
      const v = shown(p, d);
      if (v.hidden) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
      writeParam(d, v, value);
      const m = V.sendParam(p, value, d, ctx);
      assert.ok(m.length === 1622 || m[5] === 0, p.key);
      o.handle(m);
      assert.equal(readParam(o.sim.mem.voice, p), value, `${p.key} ${p.label}`);
      n++;
    }
    assert.deepEqual(o.sim.mem.voice, d);
  }
  assert.ok(n > 2500, String(n));
  assert.equal(shown(V.params.find((p) => p.key === 'c53'), V.init()).options.length, 3);
});

test('VL7, VL1-m: reading, memories, dumps by bank', async () => {
  for (const [name, def, steps, banks] of [['VL7', vl7, 68, 4], ['VL1-m', vl1m, 133, 8]]) {
    const o = open(def), V = obj(def, 'voice');
    for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, `${name} ${x.key}`);
    assert.equal(V.slots.banks.length, banks);
    const d = F.setName(V.init(), 'Kept');
    o.handle(V.slots.store(banks - 1, 15, ctx, d));
    assert.equal(await V.slots.stored(o.api, banks - 1, 15, d), true);
    const all = fullDumpSteps(def, ctx), msgs = all.map((s) => { const [r] = o.handle(s.bytes(ctx)); assert.ok(s.accept(r), s.label); assert.ok(s.entry); return r; });
    assert.equal(msgs.length, steps);
    const items = def.libraryItems(msgs);
    assert.deepEqual([items.at(-1).label, items.at(-1).name], [`Voice ${'ABCDEFGH'[banks - 1]}16`, 'Kept']);
    assert.ok(items.every((x) => x.object));
    for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  }
  // a VL7 that answers with both elements is read all the same
  const o = open(vl7), whole = F.setName(F.voiceInit(), 'Whole');
  o.api.g.client.request = async () => ({ raw: Uint8Array.from(F.dumpMsg(ctx, 'voice', whole, F.EDIT)) });
  assert.deepEqual(await obj(vl7, 'voice').fetch(o.api), whole.slice(0, 1588));
});

test('VL1-m: the program change table, and Play through it', async () => {
  const o = open(vl1m), P = obj(vl1m, 'program'), V = obj(vl1m, 'voice');
  const table = await P.fetch(o.api);
  assert.deepEqual(table, F.tableInit());
  table[4] = 17; table[17] = 4;
  const m = P.sendParam(P.params[4], 17, table, ctx);
  assert.deepEqual(m, [0xf0, 0x43, 0x10, 0x54, 7, 0, 1, 0, 4, 17, 0xf7]);
  o.handle(m); o.handle(P.sendParam(P.params[17], 4, table, ctx));
  assert.deepEqual(o.sim.mem.program, table);
  assert.equal(P.receive(m, F.tableInit())[4], 17);
  await V.slots.play(o.api, 1, 1); // B02 is voice 18: program 5 calls it now
  assert.deepEqual(o.sent.at(-1), [0xc0, 4]);
  assert.equal(F.voiceName(o.sim.mem.voice), 'Demo 018');
  o.sim.mem.program.fill(0); // no number calls voice 18: it is sent instead
  await V.slots.play(o.api, 1, 1);
  assert.equal(F.voiceName(o.sim.mem.voice), 'Demo 018');
  const names = { names: { voice: new Map([['1:1', 'Reed']]) } };
  assert.equal(P.params[0].dynamic(table, names).options[17][1], '018 (B02) Reed');
  assert.deepEqual(P.fromSyx([P.toSyx(table, ctx)]), table);
});

test('whose dump it is: the VL7 by its length, the VL1-m by its table, the rest is the same in all three', async () => {
  const who = (m) => Object.keys(UNITS).filter((k) => UNITS[k].recognise(Uint8Array.from(m))).join(' ');
  const dump = (def, key) => obj(def, key).toSyx(obj(def, key).init(), ctx);
  assert.equal(who(dump(vl7, 'voice')), 'VL7');
  assert.equal(who(dump(vl1, 'voice')), 'VL1 VL1-m');
  assert.equal(who(dump(vl1, 'system')), 'VL1 VL7 VL1-m');
  assert.equal(who(F.change(ctx, F.TABLE, 0, 3, [1])), 'VL1-m');
  assert.equal(who(F.change(ctx, F.ELEMENT, 1, 3, [1])), 'VL1 VL1-m');
  const read = async (list, hint) => [...new Set((await importSysex(list.map((x) => Uint8Array.from(x)), { hint })).patches.map((p) => p.device.id))].join(' ');
  const voice = dump(vl1, 'voice');
  assert.equal(await read([dump(vl7, 'voice')]), 'yamaha-vl7');
  assert.equal(await read([voice]), 'yamaha-vl1');
  assert.equal(await read([voice], 'yamaha-vl1m'), 'yamaha-vl1m');
  assert.equal(await read([voice, dump(vl1m, 'program')]), 'yamaha-vl1m');
  // a VL7 voice into a VL1's page: element 2 stays as it is
  const d = F.setName(F.voiceInit(), 'Two'); d[F.EL[1] + 5] = 9;
  const got = obj(vl1, 'voice').receive(dump(vl7, 'voice'), d);
  assert.deepEqual([got.length, F.voiceName(got), got[F.EL[1] + 5]], [3068, 'Init Voice', 9]);
});

test('translation among the three: VL1 and VL1-m exact; the VL7 keeps element 1', () => {
  const V = (k) => obj(UNITS[k], 'voice'), d = F.setName(F.voiceInit(), 'Duo');
  d[F.VOICE_MODE] = 1; d[F.KEY_MODE] = 1; d[F.EL[0] + 900] = 5; d[F.EL[1] + 900] = 7;
  assert.deepEqual(V('VL1-m').fromCommon(V('VL1').toCommon(d)).data, d);
  const seven = V('VL7').fromCommon(V('VL1').toCommon(d));
  assert.deepEqual(seven.data, d.slice(0, 1588));
  assert.ok(seven.report.dropped.some((x) => /element 2/.test(x)));
  const back = V('VL1').fromCommon(V('VL7').toCommon(seven.data)).data;
  assert.deepEqual([back.length, back[F.VOICE_MODE], back[F.KEY_MODE]], [3068, 0, 0]);
  assert.deepEqual(back.subarray(F.EL[0], F.EL[1]), d.subarray(F.EL[0], F.EL[1]));
  assert.deepEqual(V('VL7').fromCommon(V('VL7').toCommon(seven.data)).data, seven.data);
  const other = V('VL7').fromCommon({ name: 'Pad', mix: { level: 0.5 } }, V('VL7').init()).data;
  assert.deepEqual([other.length, F.voiceName(other), other[47]], [1588, 'Pad', 64]);
});

const ROM = new URL('../re/yamaha/vl1/rom/vl1.bin', import.meta.url), TOOL = new URL('../tools/yamaha/vl1_emu.mjs', import.meta.url);
test('the VL1\'s OS V2.00 takes a VL7\'s voice (common and element 1) and leaves element 2 as it was', { skip: existsSync(ROM) && existsSync(TOOL) ? false : 'no VL1 ROM or emulator here' }, async () => {
  const { Vl1 } = await import(TOOL.href), m = new Vl1(readFileSync(ROM));
  m.run(24000);
  const send = (b) => { m.midi(Array.from(b)); m.run(b.length * 0.32 + 600); }, V = obj(vl7, 'voice');
  const full = F.setName(F.voiceInit(), 'Full'); full[F.EL[1] + 47] = 33;
  const one = F.setName(V.init(), 'One'); one[47] = 55; one[F.EL[0] + 47] = 21;
  send(F.dumpMsg(ctx, 'voice', full, 0, 70));
  send(V.slots.store(4, 6, ctx, one)); // number 70
  m.take(); m.midi(F.askDump(ctx, 'voice', 0, 70)); m.run(2500);
  const out = m.take().filter((x) => x !== 0xfe), a = out.indexOf(0xf0), r = F.parseDump(out.slice(a, out.indexOf(0xf7) + 1));
  assert.equal(r.data.length, 3068);
  assert.deepEqual(r.data.slice(0, 1588), Array.from(one));
  assert.deepEqual(r.data.slice(1588), Array.from(full.slice(1588)));
});

// Yamaha VL70-m: the editor against its simulator. The unit's own operating system: tests/yamaha-vl70m-emu*.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-vl70m.js';
import ex5 from '../js/devices/defs/yamaha-ex5.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { F } = T;
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

function open() {
  const sim = def.simulate();
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = {
    demo: true, objectData: {}, loadedKeys: new Set(), setBusy() {}, emit() {}, error(e) { throw e; }, setObjectData(k, d) { g.objectData[k] = d; },
    client: { send: async (b) => { handle(b); }, request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } },
    get ctx() { return { deviceId: 0, data: g.objectData, loaded: g.loadedKeys }; },
  };
  const api = (key, extra = {}) => ({ g, get ctx() { return g.ctx; }, get data() { return g.objectData[key] ?? obj(key).init(); }, setData: (d) => { g.objectData[key] = Uint8Array.from(d); }, toast(m) { throw new Error(m); }, ...extra });
  const load = async (key) => (g.objectData[key] = await obj(key).fetch(api(key)));
  return { sim, g, api, load, handle, mode: (v) => T.changeModule(api('system', { form: async () => ({ mode: String(v) }) })) };
}

test('VL70-m: connect, both sound modules, the voices of each by name', async () => {
  const o = open();
  assert.deepEqual(await o.load('system'), F.systemInit());
  const d = await o.load('voice');
  assert.equal(F.voiceName(d), 'Mad Tube');
  await o.mode(1);
  assert.equal(o.g.objectData.system[F.MODE_AT], 1);
  o.sim.mem.system[F.PART_AT] = 5;
  const x = await o.load('voice');
  assert.equal(o.g.objectData.system[F.PART_AT], 5);
  assert.equal(F.voiceName(x), 'Silence');
  const bank = shown(F.VOICE_PARAMS.find((p) => p.key === 'bank'), x, o.g.ctx);
  assert.deepEqual(bank.options.slice(0, 5).map(([, t]) => t), ['033/000 Pr1', '033/001 Pr2', '033/002 Custom', '033/003 Internal', '081/112']);
  x[F.PART + 1] = 81; x[F.PART + 2] = 113; x[F.PART + 3] = 33;
  for (const m of obj('voice').sendParam(F.VOICE_PARAMS.find((p) => p.key === 'program'), 33, x, o.g.ctx)) { assert.equal(m[5], 5); o.handle(m); }
  assert.equal(F.voiceName(await o.load('voice')), 'Birdland');
});

test('VL70-m: every byte of the voice and system is a parameter or one the unit holds; every parameter goes into the unit', async () => {
  const seen = new Set(F.VOICE_PARAMS.flatMap((p) => Array.from({ length: p.nibbles || p.size || 1 }, (_, i) => p.offset + i)));
  for (let i = 0; i < F.NAME_LEN; i++) seen.add(F.NAME + i);
  for (const b of F.BLOCKS) for (let o = b.at; o < b.at + b.size; o++) assert.ok(seen.has(o) || F.UNUSED.has(o), o.toString(16));
  assert.equal(new Set(F.VOICE_PARAMS.map((p) => p.key)).size, F.VOICE_PARAMS.length);
  for (const mode of [0, 1]) for (const key of ['system', 'voice']) {
    const o = open();
    if (mode) await o.mode(1);
    await o.load('system'); await o.load('voice');
    const d = o.g.objectData[key];
    for (const p of obj(key).params) {
      const v = shown(p, d, o.g.ctx);
      if (v.hidden || v.readOnly || p.kind === 'voice' || p.kind === 'element') continue;
      const value = v.options ? v.options.at(-1)[0] : paramRange(v).max;
      writeParam(d, v, value);
      for (const m of list(obj(key).sendParam(p, readParam(d, v), d, o.g.ctx))) o.handle(m);
      p.after?.(d, value, o.g.ctx);
      assert.equal(readParam(o.sim.mem[key], v), readParam(d, v), `${mode} ${key} ${p.key}`);
      assert.ok(v.options || formatParam(v, value) !== '', p.key);
    }
  }
});

test('VL70-m: files, memories, the complete dump by bank, libraries, messages never sent', async () => {
  const ctx = { deviceId: 0, data: {} };
  const d = F.voiceInit();
  d[F.PART9 + 0x1b] = 1; d[F.PART9 + 0x1c] = 7; d[F.PART + 0x18] = 80; d[F.ELEMENT + 900] = 5;
  const V = obj('voice'), back = (bytes) => V.fromSyx(splitSysex(Uint8Array.from(bytes)));
  assert.deepEqual(back(V.toSyx(d, ctx)), d);
  assert.deepEqual([F.INTERNAL.length, F.CUSTOM.length], [163, 163]);
  const cus = back(V.slots.store(F.CUS, 3, ctx, d).flat());
  assert.deepEqual([...cus.subarray(F.ELEMENT, F.PARTIAL + 1)], [...d.subarray(F.ELEMENT, F.PARTIAL + 1)]);
  assert.deepEqual([...cus.subarray(F.PART9 + 0x1b, F.PART9 + 0x1d)], [2, 3]);
  // an Internal memory in a file has the element's number, not the element
  const int = back(V.slots.store(F.INT, 9, ctx, d).flat());
  assert.deepEqual([int[F.PARTIAL], int[F.PART9 + 0x1b], int[F.PART9 + 0x1c], int[F.PART + 0x18]], [1, 1, 7, 80]);
  assert.throws(() => V.slots.store(F.CUS, 0, ctx, int), /read it back/);
  assert.ok(F.voiceMessages(int, ctx).every((m) => m[2] === 0x10));
  // Store, then Get from the slot
  const o = open();
  await o.load('system'); await o.load('voice');
  F.setName(d, 'Mine');
  for (const m of V.slots.store(F.INT, 20, o.g.ctx, d)) o.handle(m);
  assert.equal(await T.slotName(o.api('voice'), F.INT, 20), 'Mine');
  const got = await V.slots.fetch(o.api('voice'), F.INT, 20);
  assert.deepEqual([F.voiceName(got), got[F.PART + 0x18], got[F.PART9 + 0x1c]], ['Mine', 80, 7]);
  // dump
  const steps = fullDumpSteps(def), msgs = [];
  assert.equal(steps.length, 1 + 15 + 12 + 64);
  for (const s of steps) { const [r] = o.handle(s.bytes(o.g.ctx)); assert.ok(s.accept(r), s.label); assert.ok(def.recognise(r) && def.isOwn(r)); msgs.push(r); }
  assert.deepEqual([...new Set(steps.map((s) => s.entry))], ['System', 'Current voice', 'Custom voices', 'Internal voices']);
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 1 + 1 + 6 + 64);
  assert.equal(items.find((i) => i.key === 'int-20').name, 'Mine');
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 1, 0xf7]), /test program/);
  assert.equal(def.neverSend(F.modeMsg(ctx, 1)), null);
});

test('VL70-m: Head Library: its own voices whole, the VL element to and from the EX5', () => {
  const V = obj('voice'), E = ex5.objects.find((x) => x.key === 'vl');
  const d = F.voiceInit();
  F.setName(d, 'Reed'); F.setVlName(d, 'Reed Elem', F.ELEMENT); d[F.ELEMENT + 700] = 9; d[F.PART + 0x72] = 70;
  const c = JSON.parse(JSON.stringify(V.toCommon(d)));
  assert.deepEqual(V.fromCommon(c, V.init()).data, d);
  assert.deepEqual([...E.fromCommon(c, E.init()).data], [...d.subarray(F.ELEMENT, F.PARTIAL)]);
  const e = E.init();
  e[700] = 3; F.setVlName(e, 'EX voice');
  const { data } = V.fromCommon(JSON.parse(JSON.stringify(E.toCommon(e))), V.init());
  assert.equal(F.voiceName(data), 'EX voice');
  const same = [...e.keys()].filter((i) => e[i] !== data[F.ELEMENT + i]);
  assert.ok(same.every((i) => [61, 62, 64, 68, 69].includes(i)), same.join()); // the VL70-m's reserve bytes
  const other = V.fromCommon({ kind: 'patch', name: 'Pad', amp: { env: { attack: 0.5, decay: 0.2, sustain: 0.8, release: 0.5 } }, mix: { level: 0.5 } }, V.init());
  assert.equal(other.data[F.PART + 0x0b], 64);
  assert.ok(other.report.mapped.length);
});

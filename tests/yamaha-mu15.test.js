// Yamaha MU15: the editor against its simulator. The unit's own operating system: tests/yamaha-mu15-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-mu15.js';
import mu50 from '../js/devices/defs/yamaha-mu50.js';
import db50xg from '../js/devices/defs/yamaha-db50xg.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const { X } = T, { MODE } = X, KEYS = ['system', 'effects', 'parts', 'drums'];
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

function open() {
  const sim = def.simulate();
  const g = {
    demo: true, objectData: {}, loadedKeys: new Set(), setBusy() {}, emit() {},
    client: { send: async (b) => { sim.handle(b); } },
    get ctx() { return { deviceId: 0, data: g.objectData, loaded: g.loadedKeys }; },
  };
  const api = (key, extra = {}) => ({
    g, get ctx() { return g.ctx; }, get data() { return g.objectData[key] ?? obj(key).init(); }, setData: (d) => { g.objectData[key] = Uint8Array.from(d); }, toast(m) { throw new Error(m); },
    request: async (b, match, decode) => { for (const r of sim.handle(Uint8Array.from(b)) ?? []) if (match(Uint8Array.from(r))) return decode(Uint8Array.from(r)); throw new Error('no reply'); }, ...extra,
  });
  const load = async (key) => (g.objectData[key] = await obj(key).fetch(api(key)));
  const mode = (v) => T.changeModule(api('system', { form: async () => ({ mode: String(v) }) }));
  return { sim, g, api, load, mode };
}

test('MU15: both sound module modes arrive, are recognised, and read back as their start values', async () => {
  const o = open();
  for (const mode of [MODE.XG, MODE.TG300B, MODE.XG]) {
    await o.mode(mode);
    assert.equal(o.g.objectData.system[7], mode);
    for (const key of KEYS.slice(1)) assert.deepEqual(await o.load(key), X.startOf(key, mode), `${mode} ${key}`);
  }
});

test('MU15: every parameter sent puts its value into the unit and has a text', async () => {
  for (const key of KEYS) {
    const o = open();
    for (const k of KEYS) o.g.objectData[k] = obj(k).init();
    const d = o.g.objectData[key];
    for (const p of obj(key).params) {
      const v = shown(p, d, o.g.ctx);
      if (v.hidden || v.readOnly || ['Element Reserve', 'Part Mode'].includes(p.label) || p.kind === 'voice') continue;
      const value = v.options ? v.options.at(-1)[0] : paramRange(v).max;
      writeParam(d, v, value);
      for (const m of list(obj(key).sendParam(p, readParam(d, v), d, o.g.ctx))) o.sim.handle(Uint8Array.from(m));
      p.after?.(d, value, o.g.ctx);
      assert.equal(readParam(o.sim.mem[key], v), readParam(d, v), `${key} ${p.key}`);
      assert.ok(v.options || formatParam(v, value) !== '', p.key);
    }
  }
});

test('MU15: every effect type, with the names of its display; every value of a type\'s parameters inside its range or without a name', () => {
  assert.deepEqual(['reverb', 'chorus', 'variation'].map((k) => X.EFFECT_TYPES[k].length), [12, 12, 45]);
  assert.equal(X.EFFECT_TYPES.variation.find((t) => t[0] === 0x50)[2], 'PitchCng');
  const over = [];
  for (const kind of ['reverb', 'chorus', 'variation']) for (const t of X.EFFECT_TYPES[kind]) {
    assert.ok(t[2].length <= 8);
    const d = X.effectsInit();
    X.loadType(kind, t, d);
    for (let i = 0; i < 16; i++) {
      const s = X.fxParam(kind, t, i);
      if (!s) continue;
      const p = X.PARAMS.effects.find((x) => x.key === `${kind}P${i + 1}`), v = readParam(d, p);
      if (v < (s.min ?? s.options[0][0]) || v > (s.max ?? s.options.at(-1)[0])) over.push(`${kind} ${t[2]} ${s.label} ${v}`);
    }
  }
  // the unit starts Density at 4, but takes 3 at most
  assert.ok(over.length === 9 && over.every((x) => / Density 4$/.test(x)), over.join(', '));
});

test('MU15: files, the complete dump, libraries, messages never sent', async () => {
  for (const o of def.objects) {
    const d = o.init();
    if (o.key === 'parts') d[11] = 33;
    const msgs = splitSysex(Uint8Array.from(o.toSyx(d, { deviceId: 0, data: {} })));
    assert.deepEqual(o.fromSyx(msgs), d, o.key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
  }
  const sim = def.simulate(), steps = fullDumpSteps(def), got = [];
  assert.equal(steps.length, 197);
  for (const s of steps) { const [r] = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0 }))); assert.ok(s.accept(r), s.label); got.push(Uint8Array.from(r)); }
  assert.deepEqual([...new Set(steps.map((s) => s.entry))], ['System', 'Effects', 'Parts 1-16', 'Drum setups 1-2']);
  assert.deepEqual(def.libraryItems(got).map((i) => [i.object, i.msgs.length]), [['system', 1], ['effects', 6], ['parts', 32], ['drums', 158]]);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]), /test program/);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /All Parameter Reset/);
  assert.equal(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7e, 0, 0xf7]), null);
});

test('MU15: Head Library: the same family keeps every byte, also from the MU50 and DB50XG; foreign effects find a type', () => {
  for (const key of KEYS.slice(1)) {
    const o = obj(key), d = o.init();
    d[2] = 21;
    const c = JSON.parse(JSON.stringify(o.toCommon(d)));
    assert.equal(c.extra.family, 'yamaha-mu15');
    assert.deepEqual(o.fromCommon(c, o.init()).data, d, key);
    for (const other of [mu50, db50xg]) { const src = other.objects.find((x) => x.key === key), e = src.init(); e[2] = 22; assert.deepEqual(o.fromCommon(src.toCommon(e), o.init()).data, e, key); }
  }
  const type = (fx, at) => { const { data } = obj('effects').fromCommon({ kind: 'effect', effects: fx }, X.effectsInit()); return [data[at], data[at + 1]]; };
  assert.deepEqual(type({ reverb: { type: 'Plate', seconds: 2 } }, 0), [4, 0]);
  assert.deepEqual(type({ reverb: { type: 'Small Room', time: 0.2 } }, 0), [2, 0]);
  assert.deepEqual(type({ chorus: { type: 'Flanger', rate: 0.2, depth: 0.5 } }, 0x20), [0x43, 0]);
  assert.deepEqual(type({ delay: { ms: 300, feedback: 0.4, level: 0.5 } }, 0x40), [6, 0]);
});

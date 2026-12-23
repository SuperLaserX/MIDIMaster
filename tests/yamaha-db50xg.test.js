// Yamaha DB50XG, DB60XG, MU10: the editors (js/devices/defs/yamaha-xg-boards.js) against their simulator, which never answers, as
// the units. The units' own operating systems: tests/yamaha-{db50xg,db60xg,mu10}-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import db50xg, { _test as T50 } from '../js/devices/defs/yamaha-db50xg.js';
import db60xg, { _test as T60 } from '../js/devices/defs/yamaha-db60xg.js';
import mu10, { _test as T10 } from '../js/devices/defs/yamaha-mu10.js';
import * as MU from '../js/devices/defs/yamaha-mu50-xg.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const UNITS = [['yamaha-db50xg', db50xg, T50, 'DB50XG'], ['yamaha-db60xg', db60xg, T60, 'DB60XG'], ['yamaha-mu10', mu10, T10, 'MU10']];
const { MODE } = MU, KEYS = ['system', 'effects', 'parts', 'drums'];
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

function open(def, T, seed = 1) {
  const sim = def.simulate(), rnd = random(seed);
  const g = { objectData: Object.fromEntries(def.objects.map((o) => [o.key, o.init()])), emit() {}, get ctx() { return { deviceId: 0, data: g.objectData }; } };
  const send = (out) => { for (const m of list(out)) { assert.ok(m.every((b) => b >= 0 && b < 256), String(m)); assert.equal(def.neverSend(m), null); assert.equal(sim.handle(Uint8Array.from(m)), null, 'no answer'); } };
  const api = (key, extra) => ({ g, send, get ctx() { return g.ctx; }, get data() { return g.objectData[key]; }, confirm: async () => true, ...extra });
  const live = (key, p, value) => {
    const o = def.objects.find((x) => x.key === key), d = g.objectData[key], v = { ...p, ...(p.dynamic?.(d, g.ctx) ?? {}) };
    if (v.hidden || v.readOnly) return;
    const r = paramRange(v);
    writeParam(d, v, value ?? (v.options ? v.options[rnd(v.options.length)][0] : r.min + rnd(r.max - r.min + 1)));
    const now = readParam(d, v);
    send(o.sendParam(p, now, d, g.ctx));
    p.after?.(d, now, g.ctx);
  };
  const same = (what) => { for (const k of KEYS) assert.deepEqual((k === 'system' ? sim.mem[k].slice(0, 7) : sim.mem[k]), k === 'system' ? g.objectData[k].slice(0, 7) : g.objectData[k], `${what}: ${k}`); };
  const mode = (v) => T.changeModule(api('system', { form: async () => ({ mode: String(v) }) }));
  return { sim, g, send, api, live, same, mode, rnd };
}

for (const [id, def, T, name] of UNITS) {
  test(`${name}: what the pages show is what the unit holds, in each mode, whatever is changed in any order`, async () => {
    for (const mode of [MODE.XG, MODE.TG300B]) {
      const o = open(def, T, 5 + mode);
      await o.mode(mode);
      assert.equal(o.sim.own.mode, mode);
      o.same('start values');
      for (const obj of def.objects) for (const p of obj.params) if (obj.key !== 'drums' || p.addr[1] % 8 === 6) o.live(obj.key, p);
      o.same('every parameter');
      const voice = def.objects[2].params.filter((p) => p.kind === 'voice' || ['Part Mode', 'Element Reserve', 'Channel'].includes(p.label));
      for (let i = 0; i < 300; i++) o.live('parts', voice[o.rnd(voice.length)]);
      o.same('voices, kits, part modes');
      for (const p of def.objects[3].params.filter((x) => x.addr[1] === 38)) o.live('drums', p);
      o.send(def.objects[2].sendAll.build(o.g.objectData.parts, o.g.ctx));
      o.same('Send parts keeps the edited drum setups');
      const other = open(def, T, 9);
      other.g.objectData = o.g.objectData;
      other.send(T.everything(other.g));
      other.same('Send everything into a unit that held something else');
      await T.reset(o.api('system'));
      o.same('Start values');
      assert.equal(o.g.objectData.system[7], mode);
    }
  });

  test(`${name}: files, libraries, the Head Library, messages never sent`, () => {
    for (const o of def.objects) {
      const d = o.init();
      if (o.key === 'parts') d[11] = 33;
      const msgs = splitSysex(Uint8Array.from(o.toSyx(d, { deviceId: 0, data: {} })));
      assert.deepEqual(o.fromSyx(msgs), d, o.key);
      assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
      const [item] = def.libraryItems(msgs);
      assert.equal(item.object, o.key);
      if (!o.toCommon) continue;
      d[2] = 21;
      const c = JSON.parse(JSON.stringify(o.toCommon(d)));
      assert.equal(c.extra.family, id);
      for (const [, def2] of UNITS) assert.deepEqual(def2.objects.find((x) => x.key === o.key).fromCommon(c, o.init()).data, d, o.key);
    }
    assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]), /test program/);
    assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /Start values/);
    assert.equal(def.fullDump, undefined);
    assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad), 'nothing is asked for');
    assert.ok(!def.link({ output: 'x' }).can.includes('reply'));
  });
}

test('DOC: on the DB50XG only; there a voice goes as a program change and nothing else is sent', async () => {
  const modes = (def) => def.objects[0].params[0].options.map(([, l]) => l);
  assert.deepEqual(modes(db50xg), ['XG', 'TG300B', 'DOC']);
  assert.deepEqual(modes(db60xg), ['XG', 'TG300B']);
  assert.deepEqual(modes(mu10), ['XG', 'TG300B']);
  const o = open(db50xg, T50);
  await o.mode(MODE.DOC);
  o.same('DOC');
  const [, effects, parts] = db50xg.objects, voice = parts.params.find((p) => p.part === 2 && p.label === 'Voice'), d = o.g.objectData.parts;
  d[2 * 128 + 3] = 40;
  assert.deepEqual(parts.sendParam(voice, 40, d, o.g.ctx), [0xc2, 40]);
  assert.equal(effects.sendParam(effects.params[0], 0, o.g.objectData.effects, o.g.ctx), null);
  const options = voice.dynamic(d, o.g.ctx).options.map(([v]) => v);
  assert.ok(options.includes(20) && !options.includes(21) && !options.includes(127));
});

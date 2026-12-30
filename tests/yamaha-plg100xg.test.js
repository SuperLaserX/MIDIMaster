// Yamaha PLG100-XG: the editor (js/devices/defs/yamaha-plg100xg.js) against its simulator, and against the text of the board's manual
// where that is at hand. No program of the board exists here: nothing below proves the board itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-plg100xg.js';
import * as D from '../js/devices/defs/yamaha-mu15-data.js';
import mu15 from '../js/devices/defs/yamaha-mu15.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const KEYS = ['system', 'effects', 'parts', 'drums'], X = T.X;
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

function open(seed = 1) {
  const sim = def.simulate(), rnd = random(seed);
  const g = { objectData: Object.fromEntries(def.objects.map((o) => [o.key, o.init()])), emit() {}, get ctx() { return { deviceId: 0, data: g.objectData }; } };
  const sent = [];
  const send = (out) => { for (const m of list(out)) { assert.ok(m.every((b) => b >= 0 && b < 256), String(m)); assert.equal(def.neverSend(m), null); sent.push(m); assert.equal(sim.handle(Uint8Array.from(m)), null, 'no answer'); } };
  const api = (key) => ({ g, send, get ctx() { return g.ctx; }, get data() { return g.objectData[key]; }, confirm: async () => true });
  const live = (key, p, value) => {
    const o = def.objects.find((x) => x.key === key), d = g.objectData[key], v = { ...p, ...(p.dynamic?.(d, g.ctx) ?? {}) };
    if (v.hidden || v.readOnly) return;
    const r = paramRange(v);
    writeParam(d, v, value ?? (v.options ? v.options[rnd(v.options.length)][0] : r.min + rnd(r.max - r.min + 1)));
    const now = readParam(d, v);
    send(o.sendParam(p, now, d, g.ctx));
    p.after?.(d, now, g.ctx);
  };
  const same = (what) => { for (const k of KEYS) assert.deepEqual(k === 'system' ? sim.mem[k].slice(0, 7) : sim.mem[k], k === 'system' ? g.objectData[k].slice(0, 7) : g.objectData[k], `${what}: ${k}`); };
  return { sim, g, send, sent, api, live, same, rnd };
}
const param = (key, k) => def.objects.find((o) => o.key === key).params.find((p) => p.key === k);

test('what the pages show is what the board holds, whatever is changed in any order', async () => {
  const o = open(5);
  o.same('start values');
  for (const obj of def.objects) for (const p of obj.params) if (obj.key !== 'drums' || p.addr[1] % 8 === 6) o.live(obj.key, p);
  o.same('every parameter');
  const voice = def.objects[2].params.filter((p) => p.kind === 'voice' || ['Part Mode', 'Element Reserve', 'Channel'].includes(p.label));
  for (let i = 0; i < 300; i++) o.live('parts', voice[o.rnd(voice.length)]);
  o.same('voices, kits, part modes');
  o.send(def.objects[2].sendAll.build(o.g.objectData.parts, o.g.ctx));
  o.same('Send parts keeps the edited drum setups');
  const other = open(9);
  other.g.objectData = o.g.objectData;
  other.send(T.everything(other.g));
  other.same('Send everything into a board that held something else');
  await T.reset(o.api('system'));
  o.same('Start values');
  assert.ok([...o.sent, ...other.sent].every((m) => m[1] === 0x43 && m[3] === 0x4c), 'only messages of the board\'s own tables');
});

test('the Dance Kit: chosen by name, with instrument names and its own settings', () => {
  const o = open(3), p = param('parts', 'p9_voice');
  assert.equal(p.dynamic(o.g.objectData.parts, o.g.ctx).options.find(([v]) => v === 27)[1], '028 DanceKit');
  assert.equal(p.dynamic(o.g.objectData.parts, o.g.ctx).options.length, 10);
  o.live('parts', p, 27);
  assert.deepEqual(o.sent.slice(-3), [[0xf0, 0x43, 0x10, 0x4c, 8, 9, 1, 127, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 8, 9, 2, 0, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 8, 9, 3, 27, 0xf7]]);
  o.same('Dance Kit');
  const row = (d, note) => Buffer.from(d.slice(X.drumAt(0, note), X.drumAt(0, note) + 16)).toString('hex');
  assert.equal(row(o.g.objectData.drums, 23), '40405c00407f7f7f0000014040404040');
  assert.notEqual(row(o.g.objectData.drums, 37), row(def.objects[3].init(), 37));
});

test('one mode only, no PitchCng effect, nothing asked for', () => {
  assert.deepEqual(def.objects[0].actions.map((a) => a.label), ['Start values', 'Send everything']);
  assert.equal(X.EFFECT_TYPES.variation.some((t) => t.includes('PitchCng')), false);
  assert.equal(def.fullDump, undefined);
  assert.ok(def.objects.every((x) => !x.fetch && !x.request && !x.autoLoad));
  assert.ok(!def.link({ output: 'x' }).can.includes('reply'));
  for (const x of def.objects) assert.match(x.note({ deviceId: 0, data: {} }), /not checked with the board/);
});

test('files, libraries, the Head Library with the MU15', () => {
  for (const o of def.objects) {
    const d = o.init();
    if (o.key === 'parts') d[11] = 33;
    const msgs = splitSysex(Uint8Array.from(o.toSyx(d, { deviceId: 0, data: {} })));
    assert.deepEqual(o.fromSyx(msgs), d, o.key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
    assert.equal(def.libraryItems(msgs)[0].object, o.key);
    if (!o.toCommon) continue;
    const c = JSON.parse(JSON.stringify(o.toCommon(d)));
    assert.equal(c.extra.family, 'yamaha-plg100xg');
    assert.deepEqual(o.fromCommon(c, o.init()).data, d, o.key);
  }
  const m = mu15.objects.find((o) => o.key === 'parts'), d = m.init();
  d[3] = 48;
  assert.equal(def.objects[2].fromCommon(JSON.parse(JSON.stringify(m.toCommon(d))), def.objects[2].init()).data[3], 48);
});

const MANUAL = 're/docs_found/Yamaha/PLG100-XG/manual.txt';
test('every voice name stands in the board\'s manual', { skip: !existsSync(MANUAL) && 'no text of the manual' }, () => {
  const plain = (s) => s.toLowerCase().replace(/[\s.'\u2019]/g, ''), text = plain(readFileSync(MANUAL, 'utf8'));
  const names = [...D.VOICES, ...Object.values(D.BANKS).join('|').split('|').map((e) => e.replace(/^\d+:/, '')), ...D.SFX_VOICES.split('|').map((e) => e.replace(/^\d+:/, ''))];
  assert.equal(names.length, 480);
  assert.deepEqual(names.filter((n) => !text.includes(plain(n))), ['BrssSect', 'Clavi K'], 'only two are spelled otherwise: BrasSect, Clav K');
});

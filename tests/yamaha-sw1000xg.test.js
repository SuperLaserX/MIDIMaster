// Yamaha SW1000XG: the editor against its simulator, which never answers, as the card. The card's own operating system:
// tests/yamaha-sw1000xg-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-sw1000xg.js';
import mu100 from '../js/devices/defs/yamaha-mu100.js';
import db50xg from '../js/devices/defs/yamaha-db50xg.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const { X, M } = T, { MODE } = M, KEYS = ['system', 'effects', 'parts', 'drums'], SIZE = 128;
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const param = (key, k) => obj(key).params.find((p) => p.key === k);
const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

function open(seed = 1) {
  const sim = def.simulate(), rnd = random(seed);
  const g = { objectData: Object.fromEntries(def.objects.map((o) => [o.key, o.init()])), emit() {}, get ctx() { return { deviceId: 0, data: g.objectData }; } };
  const send = (out) => { for (const m of list(out)) { assert.ok(m.every((b) => Number.isInteger(b) && b >= 0 && b < 256), String(m)); assert.equal(def.neverSend(m), null); assert.ok(m[0] !== 0xf0 || (m[2] & 0xf0) !== 0x20, 'nothing is asked for'); assert.equal(sim.handle(Uint8Array.from(m)), null, 'no answer'); } };
  const api = (key, extra) => ({ g, send, get ctx() { return g.ctx; }, get data() { return g.objectData[key]; }, confirm: async () => true, ...extra });
  const live = (key, p, value) => {
    const o = obj(key), d = g.objectData[key], v = { ...p, ...(p.dynamic?.(d, g.ctx) ?? {}) };
    if (v.hidden || v.readOnly) return;
    const r = paramRange(v), x = value ?? (v.options ? v.options[rnd(v.options.length)][0] : r.min + rnd(r.max - r.min + 1));
    assert.ok(v.options || formatParam(v, x) !== '', p.key);
    writeParam(d, v, x);
    const now = readParam(d, v);
    send(o.sendParam(p, now, d, g.ctx));
    p.after?.(d, now, g.ctx);
  };
  const same = (what) => { for (const k of KEYS) { const a = Uint8Array.from(sim.mem[k]), b = Uint8Array.from(g.objectData[k]); if (k === 'system') a[7] = b[7]; const i = a.findIndex((v, n) => v !== b[n]); assert.ok(i < 0, `${what}: ${k} ${i} (${Math.floor(i / SIZE)}.${(i % SIZE).toString(16)}): the card has ${a[i]}, the page ${b[i]}`); } };
  const mode = (v) => T.changeModule(api('system', { form: async () => ({ mode: String(v) }) }));
  return { sim, g, send, api, live, same, mode, rnd };
}

test('SW1000XG: what the pages show is what the card holds, in each mode, whatever is changed in any order', async () => {
  for (const mode of [MODE.XG, MODE.TG300]) {
    const o = open(5 + mode);
    // the locks, and the switch for mode messages: the button gets through them
    for (const k of ['set1', 'set2', 'set11']) o.live('system', param('system', k), 1);
    o.live('system', param('system', 'set3'), 0);
    await o.mode(mode);
    assert.equal(o.sim.own.mode, mode);
    o.same('start values');
    // (the PLG150-AP page's Voice sets a bank that this card without the board refuses)
    for (const ob of def.objects.filter((x) => !x.notLive && x.key !== 'plgap')) for (const p of ob.params) if (!/^set(1|2|3|11)$/.test(p.key) && (ob.key !== 'drums' || p.addr[1] % 8 === 6)) o.live(ob.key, p);
    o.same('every parameter');
    const voice = obj('parts').params.filter((p) => p.kind === 'voice' || p.kind === 'adProgram' || ['Part Mode', 'Element Reserve', 'Channel'].includes(p.label));
    for (let i = 0; i < 400; i++) o.live('parts', voice[o.rnd(voice.length)]);
    o.same('voices, kits, part modes, A/D programs');
    for (const p of obj('drums').params.filter((x) => x.addr[1] === 38)) o.live('drums', p);
    o.send(obj('parts').sendAll.build(o.g.objectData.parts, o.g.ctx));
    o.same('Send parts keeps the edited drum setups');
    for (const k of ['set1', 'set2', 'set11']) o.live('system', param('system', k), 1);
    const other = open(9);
    other.g.objectData = o.g.objectData;
    other.send(T.everything(other.g));
    other.same('Send everything, locks on, into a card that held something else');
    await T.reset(o.api('system'));
    o.same('Start values');
    assert.equal(o.g.objectData.system[7], mode);
  }
});

test('SW1000XG: voices, kits and effect types by name', () => {
  const at = (msb, lsb, map = 1) => { const system = M.systemInit(); system[M.MORE_AT + 2] = map; const d = obj('parts').init(); d.set([msb, lsb], 1); return param('parts', 'p0_voice').dynamic(d, { data: { system } }).options; };
  assert.equal(at(0, 0)[0][1], '001 GrandP #');
  assert.equal(at(0, 0, 0)[0][1], '001 GrandPno');
  assert.deepEqual(['reverb', 'chorus', 'variation', 'insertion'].map((k) => X.EFFECT_TYPES[k].length), [14, 16, 72, 45]);
  // every start value lies inside its parameter's range
  for (const kind of ['reverb', 'chorus', 'variation', 'insertion']) for (const t of X.EFFECT_TYPES[kind]) for (let i = 0; i < 16; i++) {
    const s = M.fxParam(kind, t, i);
    if (!s || (t[2] === 'PHASER 2' && i === 11)) continue; // the unit starts it at 1 and takes 4 to 124
    const v = kind === 'variation' ? (i < 10 ? t[6][i * 2] * 128 + t[6][i * 2 + 1] : t[6][i + 10]) : t[6][i];
    assert.ok(v >= (s.min ?? s.options[0][0]) && v <= (s.max ?? s.options.at(-1)[0]), `${kind} ${t[2]} ${s.label} ${v}`);
  }
  assert.deepEqual(param('system', 'module').options.map(([, l]) => l), ['XG', 'TG300B']);
});

test('SW1000XG: files, libraries, the Head Library, messages never sent', () => {
  for (const o of def.objects) {
    const d = o.init();
    if (o.key === 'parts') d[11] = 33;
    if (o.key === 'system') { d[M.STEREO_AT] = 1; d[M.MORE_AT + 2] = 0; }
    const msgs = splitSysex(Uint8Array.from(o.toSyx(d, { deviceId: 0, data: {} })));
    assert.deepEqual(o.fromSyx(msgs), d, o.key);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)), o.key);
    const items = def.libraryItems(msgs);
    assert.deepEqual(items.map((x) => x.object), [o.key]);
    assert.equal(items[0].msgs.length, msgs.length);
    if (!o.toCommon) continue;
    d[2] = 21;
    const c = JSON.parse(JSON.stringify(o.toCommon(d)));
    assert.equal(c.extra.family, { plgvl: 'yamaha-vl', plgan: 'yamaha-an1x', plgdx: 'yamaha-dx', plgdr: 'yamaha-plg150dr', plgpc: 'yamaha-plg150dr' }[o.key] ?? 'yamaha-sw1000xg'); // the plug-in boards' pages
    assert.deepEqual(o.fromCommon(c, o.init()).data, d, o.key);
    // the MU100R's own bytes fit
    const other = mu100.objects.find((x) => x.key === o.key), e = other.init();
    e[2] = 22;
    assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(other.toCommon(e))), o.init()).data, e, `${o.key} from the MU100R`);
  }
  const parts = db50xg.objects.find((x) => x.key === 'parts'), p = parts.init();
  p[11] = 44;
  assert.equal(obj('parts').fromCommon(JSON.parse(JSON.stringify(parts.toCommon(p))), obj('parts').init()).data[11], 44);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /Start values/);
  assert.equal(def.fullDump, undefined);
  assert.ok(def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad), 'nothing is asked for');
  assert.ok(!def.link({ output: 'x' }).can.includes('reply'));
});

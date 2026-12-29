// Casio CTK / WK / AT keyboards: messages, settings, the demo units behind the app's own client, files, stored sets and translators,
// against Casio's MIDI Implementations (docs/devices/casio-ctk-6000.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/casio-ctk-params.js';
import { PRESETS, STEPS, TYPES } from '../js/devices/defs/casio-ctk-data.js';
import { CMD } from '../js/devices/defs/casio-codec.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const { X, CAT, MEM } = P, IDS = ['casio-ctk-6000', 'casio-ctk-7000', 'casio-ctk-6200', 'casio-ctk-7200', 'casio-at-3'];
const DEFS = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, (await import(`../js/devices/defs/${id}.js`)).default])));
const [SMALL, BIG, NEW, NEWBIG, AT] = IDS.map((id) => DEFS[id]), obj = (def, k) => def.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), bytes = (t) => t.split(' ').map((x) => parseInt(x, 16));
const param = (def, o, group, label, section) => { const p = obj(def, o).params.find((q) => q.group === group && q.label === label && (!section || q.section === section)); assert.ok(p, `${o} ${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, { names: {} }) ?? {}) });

function demo(def) {
  const sim = def.simulate(), t = new Emitter(), log = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} }, send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); };
  return { state: sim.state, log, send, done: async () => { await client.drain(); await tail; }, api: { g: { client, ctx, transport: t, demo: true }, ctx, send, toast: (m) => log.push(m) } };
}

test('CTK: addresses, sizes and values of the document', () => {
  const at = (def, o, group, label, v, section) => { const x = obj(def, o), d = x.init(), p = param(def, o, group, label, section); writeParam(d, p, v); return list(x.sendParam(p, v, d)).map((m) => { const r = X.readParam(m); return [r.cat, r.param, r.blocks[0], r.index, r.values(p.run.bits)[0]]; })[0]; };
  same(X.askParam({ cat: CAT.system, param: 0 }, 8), bytes('F0 44 16 02 7F 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 07 00 F7'));
  assert.deepEqual(at(SMALL, 'mixer', 'Pitch', 'Fine tuning', -512, 'p31'), [2, 0x6b, 31, 0, 0]);
  assert.deepEqual(at(SMALL, 'mixer', 'Part', 'Tone number', 16383, 'p0'), [2, 0x6a, 0, 0, 16383]);
  assert.deepEqual(at(SMALL, 'mixer', 'Tuning', 'Transpose', -24), [2, 1, 0, 0, 0x28]);
  assert.deepEqual(at(SMALL, 'tone', 'Level and pitch', 'Octave', -2), [3, 0x0f, 0, 0, 0x3e]);
  assert.deepEqual(at(SMALL, 'tone', 'Level and pitch', 'Touch sense', 63), [3, 0x11, 0, 0, 0x7f]);
  assert.deepEqual(at(BIG, 'organ', 'Drawbars', "1'", 3), [3, 0x1e, 8, 0, 3]); assert.deepEqual(at(NEWBIG, 'organ', 'Drawbars', "16'", 8), [3, 0x1e, 0, 0, 8]);
  assert.deepEqual(at(NEWBIG, 'organ', 'Tone', 'Key off click', 1), [3, 0x24, 0, 0, 1]); assert.deepEqual(at(AT, 'scale', 'Tuning', 'B', 0), [0x12, 0, 11, 0, 0x8000]);
  assert.deepEqual(at(BIG, 'dsp', 'Settings', 'Value 3', 5), [0x13, 3, 0, 2, 5]);
  assert.deepEqual(IDS.map((id) => DEFS[id].objects.map((o) => o.key).join(' ')), ['mixer tone dsp scale', 'mixer tone organ dsp scale', 'mixer tone dsp scale', 'mixer tone organ dsp scale', 'mixer tone dsp scale']);
  const has = (def, g, l) => obj(def, 'mixer').params.some((p) => p.group === g && (!l || p.label === l));
  assert.deepEqual([SMALL, BIG, NEW, NEWBIG, AT].map((d) => [has(d, 'Microphone'), has(d, 'External input', 'Auto level'), has(d, 'Audio from the card'), has(d, 'Master', 'Equalizer')]), [[true, false, false, false], [false, true, true, false], [true, false, false, true], [false, true, true, true], [false, true, true, false]]);
  for (const def of Object.values(DEFS)) { for (const o of def.objects) for (const m of o.toSyx(o.init())) assert.ok(m.length <= 48, `${o.key}: ${m.length} bytes`); for (const m of X.writeSet(CAT.dsp, MEM.store, 3, new Uint8Array(100))) assert.ok(m.length <= 48); }
});

test('CTK: every setting has its own place, a list value or a range, and a text', () => {
  for (const def of Object.values(DEFS)) for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`); assert.equal(init.length, o.size);
    for (const p0 of o.params) {
      const p = shown(p0, init); if (p.hidden) continue; const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`;
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`); assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const d = Uint8Array.from(init); writeParam(d, p, x); assert.equal(readParam(d, p), x, `${what} = ${x}`); }
    }
  }
});

test('CTK: the DSP types, their settings and the built-in DSPs', () => {
  assert.equal(TYPES.length, 46); assert.equal(PRESETS.length, 100); assert.ok(PRESETS.every((x) => x.name.length <= 8 && TYPES[x.type - 1]));
  const id = (n) => TYPES.find((t) => t.name === n).id; assert.deepEqual(['Rotary', 'Wah - Auto Pan', 'Compressor - Tremolo', 'Distortion - Auto Pan', 'Chorus - Auto Pan', 'Flanger - Auto Pan', 'Reflection - Auto Pan', 'Tremolo - Reflection'].map(id), [0x0c, 0x47, 0x4d, 0x57, 0x5f, 0x67, 0x6f, 0x75]);
  const o = obj(BIG, 'dsp'), d = o.init(), type = param(BIG, 'dsp', 'DSP', 'Type'), labels = () => o.params.filter((p) => p.group === 'Settings').map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
  assert.equal(readParam(d, type), 9); writeParam(d, type, 0x0c); assert.deepEqual(labels(), ['Overdrive gain', 'Overdrive level', 'Speed', 'Brake', 'Fall acceleration', 'Rise acceleration', 'Slow rate', 'Fast rate']);
  // a choice is read from its range and sent as its own value
  const speed = shown(param(BIG, 'dsp', 'Settings', 'Value 3'), d), at = P.dsp({ buttons: [] }).dsp; P.put(d, { ...at.values }, 2, 0x50); assert.equal(readParam(d, speed), 127); writeParam(d, speed, 0); assert.equal(X.readParam(o.sendParam(speed, 0, d)).values(7)[0], 0);
  assert.ok(Object.values(STEPS).every((l) => l.every(([v,, from], i) => v >= from && (!i || from > l[i - 1][2]) && (i === l.length - 1 || v < l[i + 1][2]))));
  const sent = o.sendParam(type, 0x0c, d); assert.deepEqual(sent.map((m) => X.readParam(m)).map((m) => [m.param, m.count]), [[2, 1], [3, 8]]);
  const which = param(BIG, 'dsp', 'Rotary button', 'Moves'); writeParam(d, which, 3); const on = shown(param(BIG, 'dsp', 'Rotary button', 'Value when on'), d); assert.deepEqual([on.hidden, on.options], [false, [[0, 'Slow'], [127, 'Fast']]]);
});

test('CTK: reads and sends each page through the client', async () => {
  for (const [id, def] of Object.entries(DEFS)) {
    const u = demo(def);
    for (const o of def.objects.filter((x) => x.fetch)) {
      const d = o.init(); for (const [i, p] of o.params.entries()) { if (p.universal || p.isType || ['Settings', 'Modulation button', 'Rotary button'].includes(p.group) || p.run?.param === 0x83) continue; const r = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
      if (o.nameField) o.nameField.set(d, 'Round trip'); u.send(o.sendAll.build(d)); await u.done(); same(await o.fetch(u.api), d, `${id} ${o.key}`);
    }
    assert.deepEqual(u.log.filter((x) => typeof x === 'string'), [], 'nothing was left out');
  }
});

test('CTK: system effects and the scale go as universal messages, and are kept on a read', async () => {
  const o = obj(SMALL, 'mixer'), d = o.init(), type = param(SMALL, 'mixer', 'System effects', 'Reverb'); assert.equal(formatParam(type, readParam(d, type)), 'As on the unit'); assert.deepEqual(o.sendParam(type, 255, d), []);
  writeParam(d, type, 5); same(o.sendParam(type, 5, d)[0], bytes('F0 7F 7F 04 05 01 01 01 01 01 00 05 F7')); assert.equal(formatParam(type, 5), 'Hall 1');
  const n = param(NEW, 'mixer', 'System effects', 'Reverb'); assert.deepEqual([formatParam(n, 4), formatParam(n, 127)], ['Hall 1', 'Off']); assert.equal(type.options.some(([v]) => v === 127), false);
  const e = o.receive(bytes('F0 7F 7F 04 05 01 01 01 01 02 01 33 F7'), d); assert.equal(readParam(e, param(SMALL, 'mixer', 'System effects', 'Chorus rate')), 0x33); assert.equal(readParam(o.receive(bytes('F0 7F 7F 04 01 00 40 F7'), d), param(SMALL, 'mixer', 'Master', 'Volume')), 64);
  const u = demo(SMALL); u.api.data = e; same((await o.fetch(u.api)).slice(-4), e.slice(-4)); u.send(o.sendAll.build(e)); await u.done(); assert.equal(u.state.heard.length, 2);
  const s = obj(SMALL, 'scale'), k = s.init(); writeParam(k, s.params[0], -99); writeParam(k, s.params[11], 99); const [m] = s.toSyx(k); same(m.slice(0, 8), bytes('F0 7F 7F 08 09 03 7F 7F')); assert.equal(m.length, 33); same(s.receive(m), k); same(s.fromSyx([m]), k); same(s.toSyx(s.init())[0].slice(8, 12), [64, 0, 64, 0]);
});

test('CTK: DSPs by number, user tones and their names', async () => {
  const u = demo(BIG), o = obj(BIG, 'dsp'); const d = await o.slots.fetch(u.api, 0, 52); assert.equal(o.name(d), 'Rotary 1'); assert.equal(P.dspType(P.dsp({ buttons: [[0, 'a'], [1, 'b']] }), d).name, 'Rotary');
  const m = X.readParam(o.slots.recall(1, 99)); assert.deepEqual([m.cat, m.param, m.values(8)[0]], [2, 0x83, 200]); const names = []; await o.slots.scanBank(u.api, 1, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[0], names[99]], [100, 'Demo 1', '']);
  const t = obj(BIG, 'tone'), e = await t.slots.fetch(u.api, 0, 4); assert.equal(e.length, t.size); assert.ok(u.log.some((x) => X.readParam(x)?.mem === MEM.store && X.readParam(x).number === 4)); await assert.rejects(t.slots.fetch(u.api, 0, 60), /can be empty/);
  assert.equal((await obj(BIG, 'organ').slots.fetch(u.api, 0, 1)).length, obj(BIG, 'organ').size); assert.ok(u.log.some((x) => X.readParam(x)?.mem === MEM.store && X.readParam(x).number === 101));
});

test('CTK: files hold whole pages', () => {
  for (const def of Object.values(DEFS)) {
    const all = def.objects.flatMap((o) => o.toSyx(o.init())); assert.deepEqual(def.libraryItems(all).map((x) => x.object), def.objects.map((o) => o.key));
    assert.ok(all.every((m) => def.isOwn(m) && def.skipOnSend(m) === null && def.describe(m) && !/undefined/.test(def.describe(m)))); same(def.tidySend(all).flatMap((m) => [...m]), all.flatMap((m) => [...m])); assert.equal(def.sendQuestion(all), null);
    for (const o of def.objects) same(o.fromSyx(all), o.init(), o.key); assert.equal(obj(def, 'mixer').fromSyx([all[0]]), null, 'one setting is no page');
  }
  assert.equal(SMALL.skipOnSend(BIG.objects[2].toSyx(BIG.objects[2].init())[0]), 'setting the editor does not know');
});

test('CTK: the stored memory goes both ways, whole', async () => {
  const u = demo(NEWBIG), step = NEWBIG.fullDump.find((s) => s.label === 'Organ tone 02'), got = []; const off = u.api.g.transport.on('sysex', (r) => { if (step.accept(r)) got.push(r); });
  u.send(step.bytes()); await u.done(); off?.(); assert.ok(step.expect(got)); assert.ok(u.log.some((m) => m[5] === CMD.ack), 'each packet is acknowledged'); assert.equal(NEWBIG.libraryItems(got)[0].label, 'Organ tone 02');
  const out = NEWBIG.tidySend(got); assert.match(NEWBIG.sendQuestion(out).text, /Organ tone 02 in the user memory of the CTK-7200/); const want = u.state.sets.get('3:101'); u.state.sets.set('3:101', new Uint8Array(5)); u.send(out); await u.done(); same(u.state.sets.get('3:101'), want);
  const bad = got.map((m) => Uint8Array.from(m)); bad[0][20] ^= 1; assert.deepEqual(NEWBIG.tidySend(bad), []); assert.equal(X.parse(NEWBIG.answer(bad[0])).cmd, CMD.error);
  assert.ok(step.end(X.frame(CMD.error, [1]))); assert.deepEqual(IDS.map((id) => DEFS[id].fullDump.length), [176, 456, 176, 456, 407]);
});

test('CTK: pages come back whole through the shared model, and others find near ones', () => {
  for (const def of Object.values(DEFS)) for (const o of def.objects.filter((x) => x.toCommon)) {
    const d = o.init(); for (const [i, p] of o.params.entries()) if (i % 3 === 0 && !p.isType) { const r = paramRange(p); writeParam(d, p, p.options ? p.options.at(-1)[0] : r.max); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d, o.key); delete c.extra; const { report } = o.fromCommon(c, o.init()); assert.ok(report.mapped.length + report.approximated.length, o.key);
  }
  const org = obj(NEWBIG, 'organ'), e = org.init(), back = org.toCommon(e); delete back.extra; same(org.fromCommon(back, org.init()).data, e);
  const fx = obj(NEW, 'dsp'), { data } = fx.fromCommon({ name: 'Deep', effects: { modulation: { type: 'Stereo Phaser', level: 1 } } }, fx.init()); assert.equal(readParam(data, param(NEW, 'dsp', 'DSP', 'Type')), 7); assert.equal(fx.name(data), 'Deep');
});

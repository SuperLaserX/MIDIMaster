// Casio WK-3300 / 3800 / 8000 and PX-410R / 575R: messages, settings, the demo unit behind the app's own client, files, stored sets and
// translators, against Casio's MIDI Implementation (docs/devices/casio-wk-3800.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import wk from '../js/devices/defs/casio-wk-3800.js';
import px from '../js/devices/defs/casio-px-575r.js';
import * as P from '../js/devices/defs/casio-wk-params.js';
import { CTL } from '../js/devices/defs/casio-wk-codec.js';
import { TYPES } from '../js/devices/defs/casio-wk-data.js';
import { CMD } from '../js/devices/defs/casio-codec.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const { X, CAT } = P, obj = (def, k) => def.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), param = (def, o, group, label, section) => { const p = obj(def, o).params.find((q) => q.group === group && q.label === label && (!section || q.section === section)); assert.ok(p, `${o} ${group} ${label}`); return p; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, { names: {} }) ?? {}) });
function demo(def) {
  const sim = def.simulate(), t = new Emitter(), log = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} }, send = (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); };
  return { state: sim.state, handle: sim.handle, log, send, done: async () => { await client.drain(); let t0; do { t0 = tail; await t0; await new Promise((r) => { setTimeout(r); }); } while (t0 !== tail); }, api: { g: { client, ctx, transport: t, demo: true }, ctx, send, toast: (m) => log.push(m) } };
}

test('WK: single settings as chapter 17 writes them', () => {
  const at = (o, group, label, v, section) => { const x = obj(px, o), d = x.init(), p = param(px, o, group, label, section); writeParam(d, p, v); return hex(list(x.sendParam(p, v, d))[0]); };
  assert.equal(at('mixer', 'Part', 'Volume', 100, 'p15'), 'f0 44 11 02 7f 00 01 56 06 00 00 0f 64 f7');
  assert.equal(at('mixer', 'Part', 'Tone number', 967, 'p0'), 'f0 44 11 02 7f 00 01 50 0d 00 00 00 47 07 f7');
  assert.equal(at('mixer', 'Pitch', 'Fine tuning', -128, 'p1'), 'f0 44 11 02 7f 00 01 54 07 00 00 01 00 00 f7');
  assert.equal(at('mixer', 'Equalizer', 'High gain', 0x7b), 'f0 44 11 02 7f 00 01 28 06 00 00 00 7b f7');
  assert.equal(at('organ', 'Drawbars', "1'", 2), 'f0 44 11 02 7f 00 01 0c 01 00 00 08 02 f7'); assert.equal(at('setup', 'Keyboard', 'Transpose', -24), 'f0 44 11 02 7f 00 00 31 06 00 00 00 28 f7'); assert.equal(at('setup', 'Pedal', 'Half-damper depth', 0), 'f0 44 11 02 7f 00 00 3b 06 00 00 00 00 f7');
  // a name is two numbers of 32 bits, its first character highest; the default of the document is "Untitled"
  const t = obj(wk, 'tone'), d = t.setName(t.init(), 'Untitled'), n = t.nameField.send(d); assert.deepEqual(n.map((m) => X.readParam(m).values(32)[0]), [0x556e7469, 0x746c6564]); assert.equal(n[0][8], 31); assert.equal(n[0].length, 18); assert.equal(t.name(d), 'Untitled');
  same(X.askParam({ cat: CAT.system, param: 0 }), [0xf0, 0x44, 0x11, 2, 0x7f, 1, 0, 0, 0, 0, 0, 0, 0xf7]);
  // store: part, category, number (20.2, note 4)
  const s = t.slots.store(1, 99, {}, d); assert.equal(X.readParam(s.at(-1)).values(32)[0], 0x2042a); assert.equal(s.length, 21); assert.equal(0x42a, 967 + 99);
  assert.equal(obj(wk, 'setup').params.length + 2, obj(px, 'setup').params.length);
});

test('WK: every setting has its own place, a list value or a range, and a text', () => {
  for (const def of [wk, px]) for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`); assert.equal(init.length, o.size);
    for (const p0 of o.params) {
      const p = shown(p0, init); if (p.hidden) continue; const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`;
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`); assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const d = Uint8Array.from(init); writeParam(d, p, x); assert.equal(readParam(d, p), x, `${what} = ${x}`); }
    }
  }
});

test('WK: DSP types name their values', () => {
  assert.equal(TYPES.size, 62); assert.deepEqual([...TYPES.keys()].slice(28, 32), [28, 29, 32, 33]);
  const o = obj(wk, 'dsp'), d = o.init(), run = P.dsp().type, labels = () => o.params.filter((p) => /alues/.test(p.group)).map((p) => shown(p, d)).filter((p) => !p.hidden).map((p) => p.label);
  P.put(d, run, 0, 0x30); assert.deepEqual(labels(), ['Overdrive: Gain', 'Overdrive: Level', 'Rotary: Speed', 'Rotary: Slow rate', 'Rotary: Fast rate', 'Reflection: Wet level', 'Reflection: Feedback', 'Reflection: Tone', 'Rotary: Fall acceleration', 'Rotary: Rise acceleration', 'Rotary: Brake', 'Reflection: Type']);
  P.put(d, run, 0, 2); const gain = shown(param(wk, 'dsp', 'Values', 'Value 2'), d); assert.equal(formatParam(gain, readParam(d, gain)), '0'); P.put(d, gain.run, 0, 0x3b); assert.equal(formatParam(gain, readParam(d, gain)), '-1'); writeParam(d, gain, 0x44); assert.equal(formatParam(gain, readParam(d, gain)), '+1');
});

test('WK: reads and sends each page through the client', async () => {
  for (const def of [wk, px]) {
    const u = demo(def);
    for (const o of def.objects) {
      o.target?.set(9); const d = await o.fetch(u.api); for (const [i, p] of o.params.entries()) { if (p.readOnly || p.run?.param === P.DSP_NUMBER || p.run?.param === P.TONE_NUMBER || /alues/.test(p.group)) continue; const r = paramRange(p); writeParam(d, p, p.options ? p.options[i % p.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
      o.nameField?.set(d, 'My sound'); u.send(o.sendAll.build(d)); await u.done(); same(await o.fetch(u.api), d, o.key); o.target?.set(0);
    }
    assert.deepEqual(u.log.filter((x) => typeof x === 'string'), [], 'nothing was left out');
  }
});

test('WK: a tone of a part is chosen, changed and stored; a new macro asks for its values', async () => {
  const u = demo(wk), o = obj(wk, 'tone'); o.target.set(3); const d = await o.slots.fetch(u.api, 1, 5); assert.equal(o.name(d), 'Tone972'); assert.ok(u.log.some((m) => hex(m) === 'f0 44 11 02 7f 00 01 50 0d 00 00 03 4c 07 f7'));
  o.setName(d, 'Mine'); u.send(o.slots.store(1, 7, {}, d)); await u.done(); assert.deepEqual(u.state.saved, [3 * 2 ** 24 + 0x20000 + 974]); assert.equal(o.name(await o.slots.fetch(u.api, 1, 7)), 'Mine'); o.target.set(0);
  const names = []; await o.slots.scanBank(u.api, 1, (i, n) => { names[i] = n; }); await u.done(); assert.deepEqual([names.length, names[0], names[7]], [100, 'Tone967', 'Mine']); const back = X.readParam(u.log.at(-1)); assert.deepEqual([back.param, back.blocks[0], back.values(14)[0]], [0x50, 0, 0], 'the tone before the scan');
  const m = obj(wk, 'mixer'), e = m.init(), p = param(wk, 'mixer', 'Chorus', 'Type'), out = m.sendParam(p, 4, e).map((x) => X.readParam(x)); assert.deepEqual(out.map((x) => [x.cmd === CMD.set, x.param]), [[true, 16], [false, 17], [false, 18], [false, 19], [false, 20], [false, 21]]);
  const q = param(wk, 'mixer', 'Equalizer', 'Type'); assert.equal(m.sendParam(q, 1, e).length, 9);
});

test('WK: a DSP of another type is asked about first, and its type is never sent', async () => {
  const u = demo(px), o = obj(px, 'dsp'), a = await o.slots.fetch(u.api, 0, 12); assert.equal(o.name(a), 'DSP 12'); assert.equal(o.sendAll.question(a), null); const b = Uint8Array.from(a); P.put(b, P.dsp().type, 0, 0x20); assert.match(o.sendAll.question(b), /Multi 00.*uses Overdrive Rotary/);
  assert.ok(o.sendAll.build(b).every((m) => X.readParam(m).param !== 0x32)); const file = o.toSyx(b); same(o.fromSyx(file), b); assert.equal(file.filter((m) => px.skipOnSend(m)).length, 1);
});

test('WK: files hold whole pages; delete and initialize commands never go out of a file', () => {
  for (const def of [wk, px]) {
    const all = def.objects.flatMap((o) => o.toSyx(o.init())); assert.deepEqual(def.libraryItems(all).map((x) => x.object), def.objects.map((o) => o.key)); assert.ok(all.every((m) => def.isOwn(m) && def.recognise(m) && def.describe(m) && !/undefined/.test(def.describe(m)))); assert.equal(def.sendQuestion(all), null);
    for (const o of def.objects) same(o.fromSyx(all), o.init(), o.key); assert.equal(obj(def, 'mixer').fromSyx([all[0]]), null, 'one setting is no page');
  }
  for (const prm of [0x20, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x29]) assert.ok(wk.skipOnSend(X.setParam({ cat: CAT.system, blocks: [0], param: prm }, 0, 16)), `command ${prm}`); assert.match(wk.describe(X.setParam({ cat: CAT.system, blocks: [0], param: 0x29 }, 2, 7)), /INITIALIZES/);
});

test('WK: the stored memory goes both ways, packet by packet', async () => {
  const u = demo(wk), step = wk.fullDump.find((s) => s.label === 'Registration 1-2'), got = []; u.api.g.transport.on('sysex', (r) => { if (step.accept(r)) got.push(r); });
  u.send(step.bytes()); await u.done(); assert.ok(step.expect(got)); assert.equal(got.length, 4); assert.equal(u.log.filter((m) => m[5] === 7).length, 3, 'each packet is acknowledged'); same(got[0].slice(5, 14), [4, 0x0c, 0, 0x4f, 33, 0, 0, 0, 64]); assert.equal(got[0].length, 208);
  const [s] = X.sets(got); same(s.data, u.state.sets.get('12:33')); assert.equal(wk.libraryItems(got)[0].label, 'Registration 1-2'); const out = wk.tidySend(got); assert.match(wk.sendQuestion(out).text, /Registration 1-2 in the user memory of the WK-3800/);
  u.state.sets.set('12:33', new Uint8Array(2)); for (const m of out) { const w = wk.awaitOnSend(m), a = u.handle(m) ?? []; assert.equal(!!w, m[5] === 4); if (w) assert.ok(w.answer(a[0]) && w.ok(a[0])); } same(u.state.sets.get('12:33'), s.data);
  // a damaged packet: asked again, and the good copy takes its place
  const bad = Uint8Array.from(got[1]); bad[20] ^= 1; assert.equal(X.parse(wk.answer(bad)).code, CTL.error); assert.deepEqual(wk.tidySend([got[0], bad, got[2], got[3]]), []); same(X.sets([got[0], bad, got[1], got[2], got[3]])[0].data, s.data); assert.ok(wk.awaitOnSend(bad).answer(u.handle(bad)[0]) && !wk.awaitOnSend(bad).ok(u.handle(bad)[0]));
  assert.ok(step.end(X.control(CTL.reject, 12, 33))); assert.ok(wk.fullDump.some((x) => x.label === 'Voice 80')); assert.equal(X.parse(wk.fullDump.find((x) => x.label === 'Voice 01').bytes()[0]).number, 1070); assert.equal(X.parse(px.fullDump.find((x) => x.label === 'Voice 01').bytes()[0]).number, 1270);
});

test('WK: pages come back whole through the shared model, and others find near ones', () => {
  for (const o of wk.objects.filter((x) => x.toCommon)) {
    const d = o.init(); for (const [i, p] of o.params.entries()) if (i % 3 === 0) { const r = paramRange(p); writeParam(d, p, p.options ? p.options.at(-1)[0] : r.max); }
    const c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d, o.key); delete c.extra; const { report } = o.fromCommon(c, o.init()); assert.ok(report.mapped.length + report.approximated.length, o.key);
  }
  const t = obj(wk, 'tone'), { data } = t.fromCommon({ name: 'Bright pad', filter: { cutoff: 1, resonance: 0.8 }, lfo: [{ wave: 'sine', rate: 0.5 }] }, t.init()); assert.equal(t.name(data), 'Bright p'); assert.equal(readParam(data, param(wk, 'tone', 'Sound', 'Resonance')), 38); assert.equal(readParam(data, param(wk, 'tone', 'Vibrato', 'Waveform')), 3);
});

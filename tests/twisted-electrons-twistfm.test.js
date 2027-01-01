// TWISTfm: bytes, controls, the demo unit, presets on the card, dumps, files, translator. The unit's own firmware: twisted-electrons-twistfm-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import def, { soundMessages, soundsIn, sendQuestion, cleanName, _test } from '../js/devices/defs/twisted-electrons-twistfm.js';
import * as M from '../js/devices/defs/twisted-electrons-twistfm-data.js';
import * as P from '../js/devices/defs/twisted-electrons-twistfm-params.js';
import { toCommon, fromCommon } from '../js/devices/defs/twisted-electrons-twistfm-translate.js';
import { demoSound } from '../js/devices/defs/twisted-electrons-twistfm-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [sound, global] = def.objects;
const { AT, CMD, FILE } = M;
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });

/** The demo unit behind the app's own message queue. */
function demo() {
  const sim = def.simulate(), heard = new Set(), out = [], drawn = [];
  const answer = (r) => { for (const f of [...heard]) f(Uint8Array.from(r)); };
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { if (ev === 'sysex') heard.add(f); return () => heard.delete(f); },
    send: (raw) => { out.push(Uint8Array.from(raw)); const back = sim.handle(Uint8Array.from(raw)) || []; if (back.length) setTimeout(() => back.forEach(answer), 1); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'TWISTfm' });
  client.gapAfterFn = () => 0;
  const g = asContext({ objectData: { sound: M.initSound(), global: M.initSettings() }, client, transport, can: () => true, emit: (e, k) => drawn.push([e, k]), names: new Map(), setSlotName: (k, b, i, n) => g.names.set(`${b}/${i}`, n) });
  const ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx;
  const send = (o) => { for (const m of list(o)) transport.send(m); };
  const api = { g, ctx, send, data: g.objectData.sound, setData: (d) => { api.data = d; }, toasts: [], toast: (t) => api.toasts.push(t), confirm: async () => true, form: async (t, f) => api.answers.shift()(f), answers: [] };
  return { sim, g, ctx, api, send, out, answer, drawn };
}

test('every value has one control, every control a text, and is read back as set', () => {
  for (const [ps, layout, init] of [[P.SOUND, P.LAYOUT, M.initSound], [P.SETTINGS, P.SETTINGS_LAYOUT, M.initSettings]]) {
    const by = new Map(ps.map((p) => [p.key, p])); assert.equal(by.size, ps.length);
    for (const c of layout) { assert.ok(ps.some((p) => p.group === c.group), c.group); for (const k of c.rows?.flatMap((r) => r.keys) ?? []) assert.ok(by.has(k), k); }
    for (const p of ps) {
      assert.ok(layout.some((c) => c.group === p.group), p.group);
      const d = init();
      for (let v = p.min; v <= p.max; v++) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(seen(p, d), v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); }
    }
  }
  // the 200 parameters: what no control shows is unused, or the unit's own working value
  const used = new Set(P.SOUND.flatMap((p) => (p.param === undefined && !p.controlId ? [] : [p.offset, p.param])));
  const left = Array.from({ length: M.PARAMS }, (_, i) => i).filter((i) => !used.has(i));
  assert.deepEqual(left, LEFT);
  assert.equal(P.SOUND.filter((p) => p.linkOf !== undefined).length, M.TARGETS.length * M.SOURCES - M.TARGETS.reduce((n, p) => n + [0, 1, 2, 3, 4].filter((s) => M.isOwnTarget(s, p)).length, 0));
});
const LEFT = [0, 104, 134, 142, 155, 170]; // loop mode bits (with 140), multiple bits (with the multiples), the ribbon's second byte (with 133), the tempo twice (with 208), unused

test('the clocked times and rates as the display names them', () => {
  const text = (key, v, on) => { const p = P.SOUND.find((x) => x.key === key), d = M.initSound(); for (const s of [86, 109, 119, 147, 163, 167, 169]) d[s] = on; writeParam(d, p, v); return formatParam(seen(p, d), v); };
  assert.deepEqual([0, 24, 47, 116, 255].map((v) => text('lfo1Rate', v, 1)), ['4 bars', '2 bars', '1 bar', '1/3', '1/32']);
  assert.deepEqual([2, 24, 232, 255].map((v) => text('envAttack', v, 1)), ['1/32', '1/16', '2 bars', '4 bars']);
  assert.equal(text('lfo1Rate', 255, 0), '99'); assert.equal(text('envAttack', 255, 0), '15'); assert.equal(text('tune', 85, 0), '100%');
  assert.deepEqual([0, 1, 13, 61, 128].map(P.noteText), ['None', 'C-2', 'C-1', 'C3', 'G8']);
});

test('no value leaves its limits: the whole-sound message is not checked by the unit', () => {
  const wild = new Uint8Array(M.SOUND_SIZE).fill(255), d = M.parse(M.presetMessage(wild)).bytes;
  for (let p = 0; p < M.PARAMS; p++) { const [a, b] = M.limits(p); assert.ok(d[p] >= a && d[p] <= b, `${p}: ${d[p]}`); }
  assert.equal(M.presetMessage(wild).length, 252); same(M.safe(M.safe(wild)), M.safe(wild));
  same(M.unpack(M.pack([...Array(214).keys()])), Array(214).keys());
});

test('a sound as messages: every byte of it there and back, on the demo unit too', () => {
  for (let n = 0; n < 24; n++) {
    const d = demoSound(n), msgs = soundMessages(d); assert.equal(msgs.length, 1 + 81 + 2 + 128); same(soundsIn(msgs)[0].data, d); same(M.safe(d), d);
    const { sim, send } = demo(); send(msgs); same(sim.state.sound, d);
  }
  for (const m of soundMessages(demoSound(1)).slice(0, 90)) { assert.ok(M.parse(m)); assert.equal(M.parse(m.slice(0, -1)), null); assert.equal(M.parse(m.map((x, i) => (i === 2 ? 0x55 : x))), null); }
  const bad = Uint8Array.from(M.linkMessage(demoSound(1), 48)); bad[bad.length - 2] ^= 1; assert.equal(M.parse(bad), null);
});

test('reading, every single change, the settings', async () => {
  const { sim, g, ctx, api, send } = demo();
  api.data = await sound.fetch(api); same(api.data, sim.state.sound);
  for (const p of P.SOUND) { const v = readParam(api.data, p) === p.max ? p.min : p.max; writeParam(api.data, p, v); send(sound.sendParam(p, v, api.data, ctx)); }
  const want = api.data.slice(), got = sim.state.sound.slice(); for (const p of [134, 142, 155]) want[p] = got[p] = 0; // the unit's own
  same(got.slice(0, AT.tempo), want.slice(0, AT.tempo)); same(got.slice(AT.tempo), want.slice(AT.tempo));
  const s = g.objectData.global; for (const p of P.SETTINGS) { writeParam(s, p, p.max); send(global.sendParam(p, p.max, s, ctx)); }
  same(await global.fetch(api), s);
  assert.ok(!list(global.sendAll.build(s)).some((m) => M.parse(m).n === 2), 'the MIDI channel is not sent with the rest');
  await new Promise((r) => setTimeout(r, 20));
});

test('presets on the card: listed, loaded, stored by name', async () => {
  const { sim, g, ctx, api, send } = demo();
  await sound.fetch(api); assert.deepEqual(sound.slots.banks(ctx), [[0, 'BANKA'], [1, 'BANKB']]); assert.equal(sound.slots.count(1, ctx), 0);
  assert.throws(() => sound.slots.store(1, 2, ctx, M.initSound()), /names/);
  const names = []; await sound.slots.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.deepEqual(names, ['DM13', 'DM14', 'DM15', 'DM16', 'DM17']); assert.equal(sound.slots.count(1, ctx), 5);
  const d = await sound.slots.fetch(api, 1, 3); same(d, demoSound(15)); assert.equal(sound.slots.name(d), 'DM16'); assert.equal(sim.state.file, 3);
  const x = demoSound(40), out = sound.slots.store(1, 2, ctx, x); assert.match(sound.slots.storeQuestion(1, 2, ctx, x), /DM15/); send(out); same(sim.state.folders[1].files[2].data, x);
  const last = M.parse(out.at(-1)); assert.deepEqual([last.cmd, last.body[1]], [CMD.file, FILE.replace]);
  send(sound.slots.recall(0, 4, ctx)); same(sim.state.sound, demoSound(4));
  sim.state.folders[1].files.splice(2, 1); await assert.rejects(sound.slots.fetch(api, 1, 2), /not on the card/); // the list is old: nothing else is loaded
});

test('new presets, folders, copies and new names; nothing is replaced', async () => {
  const { sim, api } = demo(), act = (t) => sound.actions.find((a) => a.label.startsWith(t)).run(api), files = (n) => sim.state.folders.find((f) => f.name === n)?.files.map((f) => f.name);
  api.data = demoSound(33);
  api.answers = [() => ({ name: 'LIVE' })]; await act('New folder'); assert.deepEqual(files('LIVE'), []);
  api.answers = [() => ({ name: 'Bass 1.tfm', folder: '2' })]; await act('Save as'); assert.deepEqual(files('LIVE'), ['Bass 1.tfm']); assert.equal(M.name(sim.state.folders[2].files[0].data), 'Bass');
  api.answers = [() => ({ name: 'Bass 1', folder: '2' })]; await assert.rejects(act('Save as'), /there already/);
  api.answers = [() => ({ folder: '0' }), (f) => { assert.equal(f[0].options.length, 12); return { file: '0', what: 'copy', name: '', folder: '2' }; }]; await act('Copy or rename'); assert.deepEqual(files('LIVE'), ['Bass 1.tfm', 'DM01.tfm']); assert.equal(files('BANKA').length, 12);
  api.answers = [() => ({ folder: '2' }), () => ({ file: '1', what: 'move', name: 'Lead', folder: '2' })]; await act('Copy or rename'); assert.deepEqual(files('LIVE'), ['Bass 1.tfm', 'Lead.tfm']);
  assert.equal(cleanName('../a:b*.TFM'), 'ab'); assert.equal(cleanName(' /. '), null);
});

test('the panel\'s moves are followed, the unit\'s repeats of our own are not', () => {
  const { g, answer, api, sim } = demo(); const d = g.objectData.sound; g.toast = api.toast; def.status(g);
  answer(M.cmd(CMD.isParam, 48, 0, 72, 1)); assert.equal(d[48], 200); answer(M.cmd(CMD.isParam, 80, 1, 12, 1)); assert.equal(M.tempo(d), 140);
  answer(M.cmd(CMD.isSetting, 9, 0, 1, 0)); assert.equal(g.objectData.global[9], 1);
  const s = Uint8Array.from(M.stepMessage(demoSound(0), 1)); s[5] = CMD.isStep; answer(s); assert.deepEqual(M.step(d, 1), M.step(demoSound(0), 1));
  const l = Uint8Array.from(M.linkMessage(demoSound(0), 48)); l[5] = CMD.isLink; answer(l); assert.deepEqual(M.link(d, 48, 0), M.link(demoSound(0), 48, 0));
  d[48] = 10; sound.sendParam(P.SOUND.find((p) => p.key === 'cutoff'), 10, d); answer(M.cmd(CMD.isParam, 48, 0, 5, 0)); assert.equal(d[48], 10);
  answer(M.cmd(CMD.changed, 0x6c)); assert.match(api.toasts[0], /another preset/); assert.ok(sim); _test.heard.off(); _test.heard.g = null;
});

test('the unit\'s refusals have their reason, and a stored preset waits for its answer', () => {
  const done = (op, s) => M.cmd(CMD.fileDone, 1, op, s);
  assert.match(def.refusal(done(FILE.create, 4)), /there already/); assert.match(def.refusal(done(FILE.replace, 2)), /not on the card/); assert.match(def.refusal(done(FILE.create, 1)), /did not take/); assert.equal(def.refusal(done(FILE.create, 0)), null);
  assert.equal(def.refusal(done(FILE.folder, 4)), null); assert.match(def.refusal(M.cmd(CMD.placeDone, 1, 2, 0, 0, 0, 0)), /not there/);
  const w = def.awaitOnSend(M.fileMessage(FILE.replace, '', '/A/B.tfm')); assert.ok(w.answer(done(FILE.replace, 0)) && w.ok(done(FILE.replace, 0)) && !w.ok(done(FILE.replace, 2)) && !w.answer(M.cmd(CMD.changed))); assert.equal(def.awaitOnSend(M.setParam(48, 1)), null);
});

test('the whole card: read, kept as separate sounds, sent back', async () => {
  const { sim, g } = demo(), spec = _test.dumpSpec(g), before = sim.state.sound.slice(), all = [];
  await spec.around(async () => { for (const s of await spec.plan({ g })) all.push(await s.read()); }); same(sim.state.sound, before);
  assert.equal(all.length, 1 + 2 + 17);
  const msgs = []; for (const b of all) for (let i = 0, from = 0; i < b.length; i++) if (b[i] === 0xf7) { msgs.push(b.slice(from, i + 1)); from = i + 1; }
  const items = def.libraryItems(msgs), sounds = items.filter((i) => i.object === 'sound'); assert.equal(sounds.length, 17); assert.deepEqual(items.map((i) => i.object).filter((o) => o === 'global').length, 1);
  sounds.forEach((s, n) => { same(s.data, demoSound(n)); assert.equal(s.name, `DM${String(n + 1).padStart(2, '0')}`); assert.equal(s.label, n < 12 ? 'BANKA' : 'BANKB'); });
  assert.match(sendQuestion(msgs).text, /17 presets.*settings/); assert.equal(sendQuestion(soundMessages(demoSound(1))), null);
  const other = demo(); other.sim.state.folders.length = 1; other.sim.state.folders[0].files.length = 0; other.send(msgs);
  assert.deepEqual(other.sim.state.folders.map((f) => f.files.length), [12, 5]); same(other.sim.state.folders[1].files[4].data, demoSound(16));
  for (const m of msgs) assert.ok(def.isOwn(m) && def.describe(m)); assert.equal(def.recognise(msgs[0]), true); assert.equal(def.recognise(Uint8Array.from([0xf0, 0x7d, 1, 2, 3, 4, 0xf7])), false);
});

test('translator: its own sounds whole, others as four operators and the filter', () => {
  for (let n = 0; n < 10; n++) { const d = demoSound(n), c = toCommon(d), r = fromCommon(structuredClone(c)); same(r.data, d); delete c.extra.twistfm; const x = fromCommon(c); same(M.safe(x.data), x.data); assert.ok(x.report.mapped.length); }
  const x = fromCommon({ name: 'Pad', kind: 'va', oscillators: [{ wave: 'saw', level: 1 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.2, envDepth: -0.5, env: { attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.3 } }, envelopes: {}, lfos: [] });
  assert.equal(x.data[48], 128); assert.equal(x.data[99], 1); assert.equal(M.name(x.data).trim(), 'Pad');
});

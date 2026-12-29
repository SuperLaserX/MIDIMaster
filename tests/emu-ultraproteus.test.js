// E-mu UltraProteus: messages, the unit's lists, the demo unit, stores, effects, the translator. From its manual only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/emu-ultraproteus.js';
import { EFFECTS_A } from '../js/devices/defs/emu-ultraproteus-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const X = def._codec, P = def._params, { CMD, message } = X;
const obj = (key) => def.objects.find((o) => o.key === key), param = (o, key) => o.params.find((p) => p.key === key || p.num === key);
const ctx = (more) => ({ channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set(), ...more });
const slotOf = (kind, n) => { const b = X.KINDS[kind].bank; return [Math.floor(n / b), n % b]; };
/** The editor's connection to a demo unit. */
function connected(sim = def.simulate()) {
  const settings = {}, names = {}, c = ctx({ settings, names }), sent = [];
  const say = (list) => [list].flat().flatMap((m) => { sent.push(m); return (m instanceof Uint8Array ? [m] : [m]).flatMap((x) => sim.handle(x) ?? []); });
  const client = { request: async (b, o) => { const r = say(b); if (o.collect) { const l = r.filter((m) => o.collect(m, m)); assert.ok(o.complete(l)); return { messages: l }; } const m = r.find((x) => o.match(x, x)); if (!m) throw new Error('no reply'); return m; } };
  const api = { ctx: c, data: null, setData(d) { this.data = d; }, g: { client, emit() {}, host: { device: { update: (x) => Object.assign(settings, x) } }, setSlotName: (k, b, i, n) => { (names[k] ??= new Map()).set(`${b}:${i}`, n); } } };
  return { sim, api, c, names, settings, send: (l) => say(l), sent };
}
const link = connected(); await def.connectTasks[0].run(link.api);

test('the messages of the manual, byte for byte', () => {
  const o = obj('preset'), hex = (m) => [...m].map((x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.equal(hex(o.sendParam(param(o, 93), 0, o.init(), ctx())[0]), 'f0 18 0c 00 03 5d 40 00 00 f7', 'LFO 1 to random (page 278)');
  assert.equal(hex(o.sendParam(param(o, 93), 4, o.init(), ctx())[0]), 'f0 18 0c 00 03 5d 40 04 00 f7');
  assert.equal(hex(obj('master').sendParam(param(obj('master'), 'm256'), 4, null, ctx())[0]), 'f0 18 0c 00 03 00 02 04 00 f7', 'basic channel 5 (page 279)');
  const fx = obj('midimap'); assert.equal(hex(fx.sendParam(param(fx, 355), 50, fx.init(), ctx())[0]), 'f0 18 0c 00 03 63 12 32 00 f7', 'effect A at 50% (page 280)');
  assert.deepEqual(X.w14(-8), [0x78, 0x7f]); assert.equal(X.n14(1, 127), -127);
  const m = X.soundMessage('preset', 3, 200, o.init()); assert.equal(m.length, 566); assert.deepEqual([...m.slice(0, 8)], [0xf0, 0x18, 0x0c, 3, 1, 1, 0x48, 1]); assert.ok(X.checksumFits(m)); assert.equal(X.soundNumber(m), 200);
  assert.deepEqual([X.soundMessage('hyper', 0, 0, obj('hyper').init()).length, X.soundMessage('midimap', 0, 0, fx.init()).length], [484, 730]);
});

test('connecting reads the unit\'s own lists', () => {
  const l = link.settings.ultraLayout, c = ctx({ settings: link.settings, names: link.names });
  assert.deepEqual([l.instruments.length, l.filters.length, l.fxA.length, l.presets, l.hypers, l.maps, l.version], [470, 289, EFFECTS_A.length + 1, 256, 128, 16, '1.00']);
  const o = obj('preset'), list = param(o, P.P.pri).dynamic(o.init(), c).options;
  assert.deepEqual(list.slice(0, 2), [[0, 'I000 None'], [2305, 'I001 Stereo Gran']]); assert.equal(list.length, 471);
  assert.equal(param(o, P.P.pri + P.L.filter).dynamic(o.init(), c).options[1][1], 'F001 Low Pass Fl');
  assert.deepEqual(o.slots.banks(c).map(([, n]) => n), ['RAM', 'ROM']); assert.deepEqual([0, 1, 2].map((b) => o.slots.writable(b)), [true, false, true]);
  assert.equal([...link.names.preset.values()].length, 256); assert.equal(link.names.preset.get('1:0'), 'Stereo Grand');
  const card = { ultraLayout: { ...l, presets: 320, hypers: 256, maps: 32 } }, cc = ctx({ settings: card });
  assert.deepEqual([o.slots.banks(cc).length, o.slots.count(2, cc), obj('hyper').slots.banks(cc).length, obj('midimap').slots.banks(cc).length], [3, 64, 2, 2]);
  const prog = P.programOptions(ctx({ names: link.names }), l, 0); assert.equal(prog.length, 384); assert.equal(prog[128][1], '000 ROM Stereo Grand'); assert.equal(P.programOptions(null, card.ultraLayout, 0).length, 576);
  assert.deepEqual([0, 127, 128, 255, 256, 383].map((n) => [P.programOf('preset', n), P.programOf('hyper', n)][0]), [0, 127, 128, 255, 384, 511]); for (let n = 0; n < 640; n++) assert.equal(P.programOf(...P.programPlace(n)), n);
});

test('another unit of the same family is told apart', async () => {
  const other = connected({ handle: (b) => (b[4] === CMD.askVersion ? [message(0, CMD.version, 1, 0x31, 0x30, 0x30)] : []) });
  await assert.rejects(def.connectTasks[0].run(other.api), /Another unit answered/);
  assert.ok(!def.recognise(message(0, CMD.version, 1, 49, 48, 48))); assert.ok(def.recognise(message(0, CMD.version, 2, 49, 48, 48)));
});

test('the name list also under the command the manual prints', () => {
  const l = link.api.g.client, names = link.sim.handle(message(0, CMD.askPresets))[0], other = Uint8Array.from(names); other[4] = CMD.instruments;
  assert.ok(l && X.isNameList(names, CMD.presets) && X.isNameList(other, CMD.presets) && !X.isInstrumentList(other)); assert.deepEqual(X.readNames(other), X.readNames(names));
  assert.ok(!X.isNameList(link.sim.handle(message(0, CMD.askInstruments))[0], CMD.presets));
});

/** Other values in every parameter, each within its range. */
function shuffled(o, c, seed) {
  const d = o.init(); let x = seed;
  for (const p of o.params.filter((q) => !q.hidden && !q.readOnly && !q.fx)) { x = (x * 1103515245 + 12345) % 2147483648; const r = x >> 9, y = { ...p, ...(p.dynamic?.(d, c) ?? {}) }, v = y.hidden ? 0 : y.options ? y.options[r % y.options.length][0] : y.min + (r % (y.max - y.min + 1)); writeParam(d, p, v); }
  return o.setName ? o.setName(d, `Test ${seed % 1000}`) : d;
}
test('every object: a whole send reaches the edit buffer and reads back; a store keeps it', async () => {
  const { api, c, sim, send } = connected(); await def.connectTasks[0].run(api);
  for (const o of def.objects) {
    const d = shuffled(o, c, 77);
    if (o.key === 'master') { P.setWord(d, P.masterAt(274), 0); P.setWord(d, P.masterAt(320), 9); /* the map stored before */ }
    send(o.sendAll.build(d, c));
    const back = o.fetch ? await o.fetch(api) : o.decode(sim.handle(o.request(c))[0]);
    assert.deepEqual(back, d, o.key); assert.deepEqual(o.fromSyx([o.toSyx(d, c)].flat()), d, `${o.key} as messages`);
    if (!o.slots) continue;
    const n = o.key === 'midimap' ? 9 : 77, [b, i] = slotOf(o.key, n), e = shuffled(o, c, 1234);
    send(o.slots.store(b, i, c, e)); assert.ok(await o.slots.stored(api, b, i, e)); assert.deepEqual(await o.fetch(api), e, `${o.key} in use after the store`);
    assert.equal((await o.slots.fetch(api, b, i)).length, o.size);
  }
  const before = sim.state.preset[200].slice(); send(X.soundMessage('preset', 0, 200, obj('preset').init())); assert.deepEqual(sim.state.preset[200], before, 'ROM');
});

test('each change alone gives what the whole send gives', async () => {
  const { api, c, sim, send } = connected(); await def.connectTasks[0].run(api);
  for (const key of ['preset', 'hyper', 'midimap', 'master', 'maps']) {
    const o = obj(key), want = shuffled(o, c, 4242), now = o.fetch ? await o.fetch(api) : o.init();
    if (key === 'master') { P.setWord(want, P.masterAt(274), 0); P.setWord(want, P.masterAt(320), 0); }
    for (const p of o.params.filter((q) => !q.readOnly)) { const v = readParam(want, p); if (v === readParam(now, p) && !p.map) continue; const m = o.sendParam(p, v, now, c); writeParam(now, p, v); if (key !== 'maps' || p.key.endsWith('.127')) send(m); }
    assert.deepEqual(now, want, key); assert.deepEqual(await o.fetch(api), want, `${key} in the unit`);
  }
  assert.ok(sim);
});

test('an effect brings its own settings, with their names and ranges', () => {
  const o = obj('midimap'), d = o.init(), c = ctx({ settings: link.settings }), l = link.settings.ultraLayout, hall = l.fxA.find(([, n]) => n === 'Hall 1'), flange = l.fxA.find(([, n]) => n === 'StereoFlange'), type = param(o, P.M.fxA);
  const see = (i) => param(o, P.M.fxA + i).dynamic(d, c);
  assert.equal(type.dynamic(d, c).options.find(([v]) => v === readParam(d, type))[1], 'No Effect'); assert.ok(see(1).hidden);
  const m = o.sendParam(type, flange[0], d, c); writeParam(d, type, flange[0]);
  assert.deepEqual(X.pairsOf(m[0]).slice(0, 5), [[2381, flange[0]], [2382, 36], [2383, 50], [2384, 50], [2385, 40]]);
  assert.equal(X.pairsOf(m[0]).length, 5, 'only the settings it has');
  assert.deepEqual([see(1).label, see(4).label, see(4).min, see(5).hidden], ['Min Delay', 'Feedback', -127, true]);
  writeParam(d, type, hall[0]); assert.deepEqual([see(1).label, see(1).min, P.word(d, 334), see(2).hidden], ['Decay Time', 10, 120, true]);
  assert.equal(formatParam(param(o, 357), 101), 'Only');
});

test('function generators: levels with their kind, jumps and their settings', () => {
  const o = obj('preset'), d = o.init(), kind = param(o, 'fg1.0lt'), level = param(o, 'fg1.0lv');
  writeParam(d, level, -100); assert.deepEqual([P.word(d, 104), readParam(d, kind), readParam(d, level)], [156, 0, -100]);
  writeParam(d, kind, 3); assert.deepEqual([P.word(d, 104), readParam(d, level)], [3 * 256 + 156, -100]);
  P.setWord(d, 104, -100); assert.deepEqual([readParam(d, kind), readParam(d, level)], [0, -100], 'a negative word');
  const hidden = (k) => param(o, k).dynamic(d).hidden; assert.ok(hidden('fg1.0v') && hidden('fg1.0d'));
  writeParam(d, param(o, 'fg1.0c'), 14); assert.ok(!hidden('fg1.0v') && !hidden('fg1.0d'));
  assert.equal(param(obj('hyper'), 'fr.0c').options.length, 12);
});

test('only what counts is shown', () => {
  const o = obj('preset'), c = ctx({ settings: link.settings }), d = o.init(), hidden = (n) => !!param(o, n).dynamic?.(d, c).hidden, S = P.P.sec, L = P.L;
  assert.ok(hidden(S + L.volume)); writeParam(d, param(o, S), 2400); assert.ok(!hidden(S + L.volume));
  assert.ok(hidden(S + L.track) && hidden(S + L.trans2), 'a filter of two frames');
  const by = (t) => link.settings.ultraLayout.filters.find((f) => f[2] === t)[0];
  writeParam(d, param(o, S + L.filter), by(1)); assert.ok(!hidden(S + L.track) && hidden(S + L.trans2)); writeParam(d, param(o, S + L.filter), by(3)); assert.ok(!hidden(S + L.trans2));
});

test('a complete dump comes apart into its sounds', () => {
  const { sim, c } = connected(), msgs = [];
  for (const s of def.fullDump) { const l = sim.handle(s.bytes(c)).filter((m) => s.accept(m)); assert.equal(l.length, s.expect, s.label); msgs.push(...l); }
  const items = def.libraryItems(msgs, c); assert.equal(items.length, 256 + 128 + 16 + 4);
  const rom = items.find((x) => x.label === 'Preset 000 ROM'); assert.ok(rom.msgs.length > 1 && rom.msgs.every((m) => m[4] === CMD.set), 'a ROM preset goes to the edit buffer');
  assert.ok(items.find((x) => x.key === 'master').msgs.every((m) => X.pairsOf(m).every(([n]) => n !== 274)), 'never the device ID');
});

test('the translator: both ways, other makers\' sounds, no names yet', () => {
  const o = obj('preset'), c0 = ctx({ settings: link.settings }), d = o.init(), put = (n, v) => writeParam(d, param(o, n), v), l = link.settings.ultraLayout, id = (n) => l.instruments.find((x) => x[1] === n)[0], filter = (n) => l.filters.find((x) => x[1] === n)[0];
  P.setName(d, 'Pad'); put(208, id('Sawtooth')); put(243, id('Square')); put(248, 12); put(216, 1); put(217, 50); put(236, filter('HiQ 4PoleLP')); put(239, 100); put(97, 127); put(58, 7); put(59, 1); put(60, 30);
  const c = o.toCommon(d, c0); assert.deepEqual(c.osc.map((x) => [x.on, x.wave, x.coarse]), [[true, 'saw', 0], [true, 'square', 12]]);
  assert.ok(Math.abs(c.pitch.lfo1 - 30 / 127) < 0.01 && Math.abs(c.amp.env.attack - 50 / 99) < 0.01); assert.equal(c.filter.slope, 24); assert.ok(Math.abs(c.filter.cutoff - 100 / 255) < 0.01);
  assert.deepEqual(o.fromCommon(c, o.init()).data, d, 'the same unit: every value');
  const back = o.fromCommon({ ...c, extra: undefined }, o.init()); assert.deepEqual([208, 243, 248, 216, 217, 239].map((n) => P.word(back.data, n)), [id('Sawtooth'), id('Square'), 12, 1, 50, 100]); assert.equal(P.word(back.data, 236), filter('HiQ 4PoleLP'));
  assert.equal(o.toCommon(back.data, c0).pitch.lfo1.toFixed(2), c.pitch.lfo1.toFixed(2));
  const kit = o.fromCommon({ model: 1, kind: 'rhythm', name: 'Kit', notes: [] }, o.init()); assert.equal(P.instrumentName(l, P.word(kit.data, 208)), 'Standard 1');
  for (const p of o.params) { const y = { ...p, ...(p.dynamic?.(back.data, c0) ?? {}) }, v = readParam(back.data, p); assert.ok(y.options ? y.options.some(([x]) => x === v) : v >= y.min && v <= y.max, p.key); }
  P.setKnown(null); const blind = o.fromCommon({ model: 1, kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }] }, o.init()); P.setKnown(l);
  assert.ok(blind.report.dropped.some((x) => /connect the unit/.test(x))); assert.equal(blind.choices.length, 0);
});

test('the program change and the other device ID', () => {
  const { sim, c } = connected(); sim.handle([0xc0, 5]); assert.equal(P.nameOf(sim.state.edit.preset), P.nameOf(sim.state.preset[5]));
  assert.deepEqual(sim.handle(message(5, CMD.askVersion)), []); assert.ok(def.gapAfter(X.soundMessage('midimap', 0, 1, obj('midimap').init())) >= 100); assert.ok(def.fromDocs && c);
});

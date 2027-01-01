// The Genesys editor against the unit's own OS 1.03, run in an emulator (tools/gem/wk_unit.mjs): what it stores and plays, single settings,
// reading the preset being played, and the texts of its pages. Skipped without the OS file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const emu = await import('../tools/gem/wk_unit.mjs').catch(() => null);
const X = await import('../js/devices/defs/gem-equinox-protocol.js'), P = await import('../js/devices/defs/gem-wk-params.js'), D = await import('../js/devices/defs/gem-wk-data.js'), G = await import('../js/devices/defs/gem-genesys-params.js');
const { writeParam, readParam, paramRange } = await import('../js/core/model/memmap.js');
const def = (await import('../js/devices/defs/gem-genesys.js')).default, [preset, global] = def.objects;

const ENTER = 0x703, ESC = 0x706, DOWN = 0x4702, R = 0x4708, IMAGE = emu?.IMAGE['gem-genesys'], skip = !(IMAGE && emu.present(IMAGE)), ctx = { deviceId: 0, data: {}, names: {} };
let u = null, start = null;
const unit = () => { if (!u) { u = emu.unit(IMAGE); u.press(0x901, 1500); u.press(ENTER, 1000); u.ask(X.setLive(10, 0, 0, [1]), 200); start = u.save(); } else u.load(start); return u; };
const answer = (b, match, decode) => { const r = u.ask(Array.from(b), 400).map((m) => Uint8Array.from(m)).find(match); assert.ok(r, 'an answer'); return decode(r); };
const api = { ctx, request: async (b, match, decode) => answer(b, match, decode), g: { client: { request: async (b, o) => { const got = u.ask(Array.from(b), 4000).map((m) => Uint8Array.from(m)).filter((m) => o.collect(null, m)); return { messages: got }; } } } };
/** The preset being played; and selecting a user one over MIDI (Common channel 1, bank 56). */
const now = () => Uint8Array.from(u.bytes(u.performance(), P.PERFORMANCE));
const select = (b, i) => { u.press(ESC, 300); u.ask([0xb0, 0, 56], 100); u.ask([0xc0, b * 8 + i], 1500); return now(); };
const shown = (p, d) => { const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }; return q; };
const texts = (q, v) => { const t = String(q.options?.find(([x]) => x === v)?.[1] ?? (q.format ? q.format(v) : v)); return [t, t.replace(/^\+/, '')]; };

test('user presets: stored, selected and played; a second one of the same bank keeps the first', { skip }, () => {
  unit(); ctx.data = {}; const d = preset.init(), p = (k) => preset.params.find((x) => x.key === k); P.namePerformance(d, 'Editor Made'); for (const [k, v] of [['t1.program', 4], ['t1.volume', 77], ['play', 5], ['ped2.does', 0x5028], ['pad3.does', 0xbd00], ['pad3.track', 6], ['t2.keys', 1]]) writeParam(d, p(k), v);
  u.dump(preset.slots.store(3, 1, ctx, d)); const two = Uint8Array.from(d); P.namePerformance(two, 'Second'); u.dump(preset.slots.store(3, 6, ctx, two)); assert.match(preset.slots.storeQuestion(3, 0, ctx), /The 2 that/);
  const got = select(3, 1); assert.equal(P.performanceName(got), 'Editor Made');
  for (const x of preset.params) if (!/^style/.test(x.key)) assert.equal(readParam(got, x), readParam(d, x), x.key);
  assert.equal(P.performanceName(select(3, 6)), 'Second');
  u.dump(preset.slots.store(15, 7, ctx, two)); assert.equal(P.performanceName(select(15, 7)), 'Second'); assert.equal(P.performanceName(select(3, 1)), 'Editor Made', 'the other bank is still there');
});

test('style presets: styles 1 and 128, each alone', { skip }, () => {
  unit(); const d = preset.init(), files = (n) => u.dump(preset.slots.store(G.BANKS, n, ctx, d)); assert.doesNotThrow(() => { files(0); files(127); });
});

test('the preset being played is read as it is, except what no message carries', { skip }, async () => {
  unit(); ctx.data = {}; const p = (k) => preset.params.find((x) => x.key === k), d = preset.init();
  for (const [k, v] of [['t1.program', 9], ['t3.bank', 5], ['t2.pan', -12], ['t16.cutoff', 20], ['t4.fin2', p('t4.fin2').options[3][0]], ['t1.midiIn', 0], ['t5.keys', 1], ['t6.sound', 0], ['t6.midiOut', 0], ['t7.bend', 5], ['fxA.type1', 9], ['fxB.type2', 22], ['t9.pedal2', 0]]) writeParam(d, p(k), v);
  u.dump(preset.slots.store(0, 0, ctx, d)); select(0, 0); const got = await preset.fetch({ ...api, data: preset.init() }), real = now();
  const silent = /^(style|play|ped\d|pad\d)|\.(touch|mod|velLow|velHigh)$/;
  for (const x of preset.params) { if (silent.test(x.key) || (/^t6\.(keys|midiIn)$/.test(x.key))) continue; assert.equal(readParam(got, x), readParam(real, x), x.key); assert.equal(readParam(got, x), readParam(d, x), x.key); }
  // part 6 makes no sound and sends nothing: the unit then keeps byte 17h as it was when it takes the message
  // and Send puts all of it into another preset being played
  u.load(start); for (const m of preset.sendAll.build(got, ctx)) u.ask(m, 60); const after = now();
  for (const x of preset.params) if (!silent.test(x.key) && !/\.(keys|sound|midiOut|midiIn|bend)$/.test(x.key)) assert.equal(readParam(after, x), readParam(d, x), `sent ${x.key}`);
  for (const n of [0, 4]) assert.deepEqual(Array.from(after.slice(P.TRACK + n * P.TRACK_SIZE + 0x16, P.TRACK + n * P.TRACK_SIZE + 0x18)), Array.from(real.slice(P.TRACK + n * P.TRACK_SIZE + 0x16, P.TRACK + n * P.TRACK_SIZE + 0x18)));
});

test('every live setting of a preset sets its own byte, at both ends of its range', { skip }, () => {
  unit(); const d = now(); let n = 0;
  for (const p of preset.params) {
    if (!P.liveOf(p, d) || (/^t(\d+)\./.test(p.key) && !['1', '16'].includes(/\d+/.exec(p.key)[0]))) continue; // two of the parts: all are laid out alike
    const q = shown(p, d); if (q.hidden) continue; const { min, max } = paramRange(q);
    for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [min, max]) {
      writeParam(d, q, v); const o = P.liveOf(p, d); u.ask(preset.sendParam(p, v, d, ctx), 100); n++;
      const t = P.TRACK + o.track * P.TRACK_SIZE, first = p.live ? { 0x13: p.offset, 0x14: p.offset, 0x15: t + 0x10, 0x16: t + 0x16, 0x18: t + 0x31 }[o.object] : p.offset;
      assert.deepEqual(u.bytes(u.performance() + first, o.bytes.length), o.bytes, `${p.key} = ${v}`);
    }
  }
  assert.ok(n > 150, String(n));
});

test('global settings: read as they are, and each set to both ends of its range', { skip }, async () => {
  unit(); const at = u.global(), place = (o) => at + (o >= 0x200 && o < 0xe84 ? o + 0x1f8 : o >= 0xe84 ? o + 0x1f8 : o), d = await global.fetch(api); let n = 0;
  for (const p of global.params) assert.equal(d[p.offset], u.b.r8(place(p.offset)), p.key);
  for (const p of global.params) {
    if (/^lock(?!1$|16$)/.test(p.section)) continue; const { min, max } = paramRange(p);
    for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) { const was = d[p.offset]; writeParam(d, p, v); u.ask(global.sendParam(p, v, d, ctx), 100); for (let k = 0; k < 10 && u.b.r8(place(p.offset)) !== d[p.offset]; k++) u.b.run(100); assert.equal(u.b.r8(place(p.offset)), d[p.offset], `${p.section} ${p.label} = ${v}`); d[p.offset] = was; u.ask(global.sendParam(p, readParam(d, p), d, ctx), 60); n++; }
  }
  assert.ok(n > 120, String(n));
});

test('the pages of the unit show the texts of the editor', { skip }, () => {
  unit(); const base = u.save(), show = (obj, key, v, keys, own) => {
    u.load(base); const d = obj === preset ? now() : obj.init(), p = obj.params.find((x) => x.key === key || (obj === global && x.label === key)); assert.ok(p, key);
    writeParam(d, p, v); u.ask(obj.sendParam(p, v, d, ctx), 200); const q = shown(p, d), want = own ? [own] : texts(q, v), seen = u.press(keys);
    assert.ok(want.some((t) => seen.includes(t)), `${key} = ${v}: ${want[0]} is not in ${seen.join(' | ')}`);
  };
  const T = 't8.', FX = [0x20a];
  for (const [k, v, keys, own] of [[`${T}transpose`, -7, 0x202], [`${T}detune`, 33, [0x202, 0x2503]], [`${T}mode`, 2, [0x202, 0x2506]], [`${T}volume`, 45, 0x208], [`${T}pan`, -13, [0x208, 0x2502], '-13'], [`${T}inCh`, 11, [0x206, 0x2508]]]) show(preset, k, v, keys, own);
  D.REVERBS.forEach((t, i) => { if (i % 6 === 1) show(preset, 'fxA.type1', i, FX, t); });
  for (const [k, v, keys] of [['Midi clock', 1, [0x206, 0x2504]], ['General midi', 1, [0x206, 0x2504]], ['Velocity', 5, [0x207, ENTER]], ['Damper', 1, [0x207, ENTER]], ['Split modes', 2, 0x21f], ['Full modes', 4, 0x21f]]) show(global, k, v, keys);
});

test('stored functions of the pedals and pads, and the keyboard modes, as the pages name them', { skip }, () => {
  unit(); const base = u.save(), p = (k) => preset.params.find((x) => x.key === k); let n = 0;
  const load = (set, keys) => { u.load(base); const d = preset.init(); for (const [k, v] of set) writeParam(d, p(k), v); u.dump(X.buildDump(2, [{ bank: 0, program: 0, content: Array.from(d) }], 'P', { version: 0 })); select(0, 0); n++; return [u.press(keys, 1200), d]; };
  const some = (list, k) => list.filter((_, i) => i % k === 0 || i === list.length - 1);
  for (const [v, t] of G.PLAY_MODES.map((t, i) => [i + 1, t])) assert.ok(load([['play', v]], 0x505)[0].includes(t), t);
  for (const kind of [0, 1]) { const list = p('ped1.does').dynamic(Uint8Array.from({ length: P.PERFORMANCE }, (_, i) => (i === 0x62 ? kind : 0))).options; for (const [v, t] of some(list, 5)) { const seen = load([['ped1.kind', kind], ['ped1.does', v]], [0x201, 0x2503]).flat(); assert.ok(seen.some((x) => String(x).replace(/ +/g, ' ') === t), `${t} is not in ${seen.slice(22, 40).join(' | ')}`); } }
  for (const [v, t] of some(p('pad1.does').options, 6)) { const [seen] = load([['pad1.does', v]], 0x220); assert.ok(seen.includes(t), `${t} is not in ${seen.join(' | ')}`); }
  const [seen] = load([['pad2.does', 0xbd00], ['pad2.track', 11], ['pad4.does', 0xc000], ['pad4.dynamic', 99], ['pad4.note', 60]], 0x220); for (const t of ['Mute/Demute', 'Track', '12', 'Note', 'Dyn', '100', 'C4']) assert.ok(seen.includes(t), `${t}: ${seen.join(' | ')}`);
  assert.ok(n > 20);
});

test('setup: its dump comes back and goes in again; presets are never sent', { skip }, () => {
  unit(); const files = u.files(0); assert.ok(files.length); assert.equal(u.files(2).length, 0); const msgs = u.ask(X.requestDump(0), 40000); assert.ok(msgs.length > 10); u.ask(X.setLive(0x0a, 0, 5, [1]), 200); const was = u.bytes(u.global(), 0x500); u.dump(def.tidySend(msgs, ctx)); assert.ok(was.length); assert.deepEqual(u.files(0)[0].content.length, files[0].content.length);
});

test('sound names by the action of the page', { skip }, async () => {
  unit(); const d = P.initSound(); P.part.editSound(d, (s) => { const e = s.layers[0].elements[0]; e.zones = [[0x7f, 0]]; e.data = Array(8).fill(1); }); u.dump(X.buildDump(1, [P.placeSound(P.nameSound(d, 'Alpha'), 2, 3)], 'S', { version: 0 }));
  await preset.actions[1].run({ ...api, data: preset.init(), setData: () => {} }); assert.equal(ctx.names.unit.get('2:3'), 'Alpha');
  const t = Uint8Array.from(preset.init()), p = preset.params.find((x) => x.key === 't1.bank'); writeParam(t, p, 2); assert.ok(preset.params.find((x) => x.key === 't1.program').dynamic(t, ctx).options.some(([v, n]) => v === 3 && n === '004 Alpha'));
});

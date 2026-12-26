// MEGAfm: the editor's messages, presets and texts against the unit's own firmware (5.0, 5.1, 5.3), run in
// tools/twisted/megafm.mjs. Skips without the emulator and the firmware (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { soundMessages, _test } from '../js/devices/defs/twisted-electrons-megafm.js';
import * as M from '../js/devices/defs/twisted-electrons-megafm-data.js';
import * as P from '../js/devices/defs/twisted-electrons-megafm-params.js';
import { ALGORITHMS } from '../js/devices/defs/twisted-electrons-megafm-translate.js';
import { writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const tool = await import('../tools/twisted/megafm.mjs').catch(() => null);
const opt = { skip: !tool?.ready() };
const ctx = { channel: 0, data: {} };
const [sound, half, global] = def.objects;
const { AT } = M;
const list = (o) => (typeof o[0] === 'number' ? [o] : o);
const random = rng(77); const R = (n) => Math.floor(random() * n);
const clean = M.toRaw(M.initSound());
const plain = () => tool.memory(() => clean);
const send = (u, o, wait = 0) => { for (const m of list(o)) u.midi([...m], def.gapAfter(m)); return u.ms(wait); };
const messages = (out) => { const all = []; for (let i = out.indexOf(0xf0); i >= 0; i = out.indexOf(0xf0, i + 1)) all.push(out.slice(i, out.indexOf(0xf7, i) + 1)); return all; };
const playing = (u, from = null) => { u.take(); send(u, from ?? M.nrpn(10, 1), 700); const m = M.parse(messages(u.take()).at(-1)); assert.equal(m?.kind, 'dump'); return m; };
/** What counts of a sound: the steps in use, no target the unit's dump leaves out. */
const core = (d, version) => { const x = Uint8Array.from(d); x[44] = 0; x[45] = 0; for (let l = 0; l < 3; l++) for (const t of [44, 45]) M.setLink(x, l, t, 0); for (let i = x[AT.steps]; i < 16; i++) x[AT.seq + i] = 0; if (version === '5.0') x.fill(0, AT.env + 1, AT.env + 3); return Array.from(x); };
const anySound = () => {
  const d = new Uint8Array(M.SOUND_SIZE); for (let i = 0; i < 51; i++) d[i] = i === 44 || i === 45 ? 0 : R(256);
  d[AT.voice] = R(6); d[AT.arp] = R(8); for (let i = 0; i < 3; i++) { d[AT.shape + i] = R(9); d[AT.loop + i] = R(2); d[AT.retrig + i] = R(2); } for (let i = 0; i < 4; i++) d[AT.env + i] = R(3);
  d[AT.octave] = R(4); d[AT.glide] = R(16); d[AT.fine] = R(256); d[AT.volume] = R(128) * 2; d[AT.steps] = 1 + R(16); for (let i = 0; i < 16; i++) d[AT.seq + i] = R(i ? 256 : 255);
  for (let l = 0; l < 3; l++) for (const t of M.LINK_TARGETS) M.setLink(d, l, t, R(2)); return d;
};
const anyRaw = () => { const r = Uint8Array.from({ length: 79 }, () => R(256)); for (let i = 0; i < 4; i++) r[6 * i + 1] &= 127; r[30] &= 7; r[31] &= 7; if ((r[39] & 7) > 5) r[39] &= ~4; r[59] = R(255); r[77] = 1 + R(128); return r; };

for (const version of ['5.0', '5.1', '5.3']) {
  test(`${version}: a sound sent whole and every single change are read back as sent`, opt, () => {
    const u = tool.power(version, plain());
    for (let k = 0; k < 8; k++) { const d = anySound(); send(u, soundMessages(d)); assert.deepEqual(core(M.soundOf(playing(u))), core(d)); }
    const d = anySound(); send(u, soundMessages(d));
    for (const p of P.SOUND) { writeParam(d, p, p.min + R(p.max - p.min + 1)); send(u, sound.sendParam(p, 0, d, ctx)); }
    assert.deepEqual(core(M.soundOf(playing(u))), core(d));
  });

  test(`${version}: stored presets are played and read as the unit loads them`, opt, () => {
    const mem = tool.memory(anyRaw), u = tool.power(version, mem);
    for (const n of [0, 49, 50, 99, 100, 257, 399, 480, 599]) {
      const got = M.soundOf(playing(u, sound.slots.recall(Math.floor(n / 100), n % 100))), want = M.fromRaw(tool.stored(u, n));
      for (let i = 0; i < 3; i++) if (got[AT.shape + i] > 5) got[AT.shape + i] = 5; // the random length is the unit's
      assert.deepEqual(core(got, version), core(want, version), `preset ${n}`);
      assert.deepEqual(core(M.fromRaw(M.toRaw(want, tool.stored(u, n)))), core(want));
    }
  });
}

test('the bytes the unit stores from its panel are those the editor writes', opt, () => {
  for (const version of tool.VERSIONS) {
    const u = tool.power(version, plain());
    for (let k = 0; k < 2; k++) {
      const d = anySound(); d[AT.steps] = 16;
      const at = tool.stored, all = Array.from({ length: 600 }, (_, i) => i), before = all.map((i) => at(u, i).slice());
      const changed = () => all.filter((i) => at(u, i).some((x, j) => x !== before[i][j]));
      let n = [];
      // both buttons, then the unit counts down and stores; pressed too far apart they step to the next preset: once more then
      for (let s = 0; s < 10 && !n.length; s++) { send(u, soundMessages(d), 1500); u.down('presetUp').ms(40 + 13 * s).down('presetDown').ms(200).up('presetUp').up('presetDown').ms(9000); n = changed(); }
      assert.equal(n.length, 1, `${version}: one preset changed`);
      const got = at(u, n[0]).slice(), want = M.toRaw(d, before[n[0]]); got[58] &= 0x7f; want[58] &= 0x7f; // its last bit is left over
      if (version === '5.0') for (const x of [got, want]) for (const b of [6, 8, 12, 14]) x[b] &= b % 6 ? 0xdf : 0x7f; // 5.0: the loops of operators 2 and 3 change places
      assert.deepEqual(Array.from(got), Array.from(want), version);
    }
  }
});

const BUTTONS = ['square', 'triangle', 'saw', 'noise', 'retrig', 'loop'];
const choose = (u, h) => { const b = h >> 1; if (b || h & 1) u.press(BUTTONS[b], 80); if (b && h & 1) u.press(BUTTONS[b], 80); };
test('half a bank: sent by the unit, taken back by it, nothing else changed', opt, () => {
  const mem = tool.memory(anyRaw);
  for (const [version, h] of [['5.0', 1], ['5.1', 0], ['5.3', 7]]) {
    let u = tool.power(version, mem, 'presetDown'); assert.match(u.text(), /^5A/); choose(u, h); assert.equal(u.text(), h & 1 ? '5b' : '5A');
    u.take(); u.press('presetDown', 80).ms(10500); const raw = Uint8Array.from(messages(u.take())[0]);
    assert.ok(def.recognise(raw)); assert.deepEqual(half.fromSyx([raw]), tool.stored(u, h * 50, 50).slice()); assert.deepEqual(half.toSyx(half.fromSyx([raw])), raw);
    if (version !== '5.3') continue; // (45 s of the unit's time)
    u = tool.power(version, mem, 'presetUp'); choose(u, h); assert.equal(u.text(), h & 1 ? 'rb' : 'rA'); u.press('presetUp', 80); assert.equal(u.text(), 'rE');
    const next = new Uint8Array(M.HALF_BYTES); for (let i = 0; i < 50; i++) next.set(anyRaw(), i * 79);
    const before = [u.u.eeprom.slice(0, 3950), u.ext.slice()]; u.take(); send(u, half.sendAll.build(next));
    let s = 0; while (!u.out.length && s < 70) { u.ms(1000); s++; } assert.ok(s < 60, 'restarted within a minute');
    assert.deepEqual(tool.stored(u, h * 50, 50).slice(), next); (h ? tool.stored(u, h * 50, 50) : u.u.eeprom.subarray(0, 3950)).set((h ? before[1] : before[0]).subarray(h ? h * 3950 - 3950 : 0, h ? h * 3950 : 3950));
    assert.deepEqual([u.u.eeprom.slice(0, 3950), u.ext.slice()], before, 'the other presets are as they were');
  }
});

test('receive mode: one clock byte in place of the dump empties the half bank, and a good one repairs it', opt, () => {
  const u = tool.power('5.3', plain(), 'presetUp'); u.press('presetUp', 80).midi([0xf8], 20000);
  assert.ok(tool.stored(u, 0, 50).every((x) => x === 0)); u.take(); assert.equal(u.ms(3000).take().length, 0, 'it no longer starts');
  const v = tool.power('5.3', { eeprom: u.u.eeprom.slice(), ext: u.ext.slice() }, 'presetUp'); v.press('presetUp', 80); send(v, half.sendAll.build(M.initHalf()), 20000);
  assert.deepEqual(tool.stored(v, 0, 50).slice(), M.initHalf()); assert.equal(playing(v).kind, 'dump');
});

test('messages that are not whole, not the unit\'s or not known change nothing', opt, () => {
  const u = tool.power('5.3', plain()), d = anySound(); send(u, soundMessages(d)); const good = M.loadMessage(M.initSound());
  const bad = [good.map((x, i) => (i === 3 ? 0x45 : x)), good.map((x, i) => (i === 4 ? M.CMD.dump : x)), Uint8Array.from([...good.slice(0, -2), 0xf7]), Uint8Array.from([...M.HEAD, M.CMD.load, 17, 0, 127, 0xf7]), Uint8Array.from([...M.HEAD, 0xf7])];
  for (const m of bad) { u.midi([...m], 100); assert.deepEqual(core(M.soundOf(playing(u))), core(d)); }
  for (const m of [M.nrpn(231, 0, 3), M.nrpn(20, 600), M.nrpn(16000, 1)]) { send(u, m, 50); assert.deepEqual(core(M.soundOf(playing(u))), core(d)); }
});

test('the settings: every one written and read back, by its message or in the tool mode', opt, () => {
  for (const version of tool.VERSIONS) {
    const u = tool.power(version, plain()), d = M.initSettings(); d[M.VERSION_AT] = 5;
    const check = (what) => {
      const s = M.applySettings(M.initSettings(), playing(u).entries); u.take(); send(u, M.HANDSHAKE, 200); const o = u.take(), got = new Map(); for (let i = 0; i + 2 < o.length; i++) if (o[i] === 0x8f) { got.set(o[i + 1], o[i + 2]); i += 2; }
      send(u, M.nrpn(207, d[M.SETTING.get('fatMode').at]));
      for (const x of M.SETTINGS) assert.equal(x.cc ? got.get(x.cc) : s[x.at], d[x.at], `${version} ${what}: ${x.key}`);
      assert.deepEqual([got.get(0), `${got.get(82)}.${got.get(83)}`], [3, version]);
    };
    check('at first');
    for (const p of P.SETTINGS) { if (p.key === 'channel' || p.key === 'thru') continue; d[p.offset] = d[p.offset] === p.max ? p.min : p.max; send(u, global.sendParam(p, d[p.offset], d, ctx)); }
    check('changed');
    // what a second handshake does to the fat range, and that the editor puts it back
    const fat = P.SETTINGS.find((p) => p.key === 'fatMode'), up = P.SETTINGS.find((p) => p.key === 'bendUp'); d[fat.offset] = 0; d[up.offset] = 7; send(u, global.sendParam(fat, 0, d, ctx)); send(u, global.sendParam(up, 7, d, ctx)); check('with a second handshake');
    const channel = P.SETTINGS.find((p) => p.key === 'channel'); d[channel.offset] = 5; send(u, global.sendParam(channel, 5, d, ctx)); u.take(); send(u, M.nrpn(10, 1), 500); assert.equal(u.take().length, 0); send(u, M.nrpn(10, 1, 4), 700); assert.equal(messages(u.take()).length, 1);
  }
});

test('the display shows the editor\'s texts', opt, () => {
  const u = tool.power('5.3', plain()), d = M.initSound(); send(u, soundMessages(d)); send(u, M.nrpn(11, 1), 1500);
  const read = (t) => t.replace('0n', 'On').replace(/^0F$/, 'OF').trim();
  const show = (key, v) => { const p = P.SOUND.find((x) => x.key === key); writeParam(d, p, v); send(u, sound.sendParam(p, v, d, ctx), 60); const text = p.options ? p.options.find((o) => o[0] === v)[1] : p.format ? p.format(v) : String(v); return [read(u.text()), text]; };
  const near = ([a, b], what) => assert.equal(Number(a), Math.floor(Number.parseFloat(b)), `${what}: ${a} / ${b}`);
  for (const o of [1, 2, 3, 4]) {
    for (let v = 0; v < 8; v++) { const [a, b] = show(`op${o}detune`, v); assert.equal(Number(a), v < 3 ? 99 : Number.parseInt(b, 10), `detune ${v}`); }
    for (let v = 0; v < 16; v++) { const [a, b] = show(`op${o}mult`, v); assert.equal(Number(a), Number(b)); near(show(`op${o}sustain`, v), 'sustain'); near(show(`op${o}release`, v), 'release'); }
    for (let v = 0; v < 32; v++) for (const k of ['attack', 'decay', 'sustainRate']) near(show(`op${o}${k}`, v), k);
    for (let v = 0; v < 128; v += 9) near(show(`op${o}level`, v), 'level');
    for (let v = 0; v < 4; v++) near(show(`op${o}rs`, v), 'rate scaling');
  }
  for (let v = 0; v < 8; v++) { near(show('algorithm', v), 'algorithm'); near(show('feedback', v), 'feedback'); }
  for (let v = 0; v < 256; v += 17) for (const k of ['lfo1rate', 'lfo2rate', 'lfo3rate', 'lfo1depth', 'lfo2depth', 'lfo3depth', 'arpRate', 'vibRate', 'vibDepth', 'fat']) near(show(k, v), k);
  for (let v = 0; v < 4; v++) { near(show('arpRange', v), 'range'); near(show('octave', v), 'octave'); }
  for (let v = 0; v < 16; v++) near(show('glide', v), 'glide'); for (let v = 127; v >= 0; v -= 7) near(show('volume', v), 'volume'); // (the display follows a changed volume only)
  for (let v = 0; v < 9; v++) { u.ms(1500); const [a, b] = show('lfo1shape', v); const t = /\((.+)\)/.exec(b)?.[1] ?? ''; assert.equal(a.replace('5', 'S'), t, b); }
  for (let v = 1; v < 9; v++) { u.ms(1500); const [a, b] = show('arpMode', v & 7); assert.equal(a.toUpperCase().replace('5', 'S'), /\((.+)\)/.exec(b)[1].toUpperCase(), b); }
});

test('what the chips get: envelopes, levels, loops, detune, algorithms, Dual CH3 pitches, octaves', opt, () => {
  const u = tool.power('5.3', plain()), regs = (b, o) => u.ym[0][b + [0, 8, 4, 12][o]];
  for (let k = 0; k < 6; k++) {
    const d = M.asStored(anySound()); d[AT.voice] = 0; d[AT.arp] = 0; d.fill(0, AT.links); for (let i = 36; i < 41; i++) d[i] = 0; send(u, soundMessages(d), 400);
    M.OPS.forEach(({ at, rs }, o) => {
      assert.equal(regs(0x30, o) & 15, d[at + 1] >> 4); const dt = (regs(0x30, o) >> 4) & 7; assert.equal(dt < 4 ? dt : 4 - dt, P.DETUNE_HEARD[d[at] >> 5], 'detune');
      assert.equal(regs(0x40, o), 127 - (d[at + 2] >> 1)); assert.equal(regs(0x50, o), ((d[rs] >> 6) << 6) | (31 - (d[at + 4] >> 3))); assert.equal(regs(0x60, o) & 31, 31 - (d[at + 5] >> 3)); assert.equal(regs(0x70, o) & 31, 31 - (d[at + 6] >> 3));
      assert.equal(regs(0x80, o), ((15 - (d[at + 7] >> 4)) << 4) | (15 - (d[at + 8] >> 4)));
      assert.equal(regs(0x90, o) & 8 ? regs(0x90, o) : 0, [0, 0x0e, 0x08][d[AT.env + o]], 'loop');
    });
    assert.equal(u.ym[0][0xb0] & 63, ((d[43] >> 5) << 3) | (d[42] >> 5));
  }
  const d = M.initSound(); d[AT.voice] = 2; M.OPS.forEach(({ at }, o) => { d[at] = 40 + 50 * o; }); send(u, soundMessages(d)); u.midi([0x90, 60, 100], 100);
  const f = (h, l) => { const x = (u.ym[0][h] << 8) | u.ym[0][l]; return (x & 2047) * 2 ** ((x >> 11) & 7); };
  const got = [f(0xad, 0xa9), f(0xae, 0xaa), f(0xac, 0xa8), f(0xa6, 0xa2)], want = M.OPS.map(({ at }) => d[at] / 127 + 0.2); // the chip's own order for operators 1 to 4
  for (let o = 1; o < 4; o++) assert.ok(Math.abs(got[o] / got[0] / (want[o] / want[0]) - 1) < 0.01, `pitch of operator ${o + 1}`);
  u.midi([0x80, 60, 0], 100); d[AT.voice] = 3; send(u, soundMessages(d));
  const pitch = (oct, fine) => { d[AT.octave] = oct; d[AT.fine] = fine; send(u, soundMessages(d)); u.midi([0x90, 57, 100], 100); const x = f(0xa4, 0xa0); u.midi([0x80, 57, 0], 60); return x; };
  const base = pitch(0, 128); for (const o of [1, 2]) assert.ok(Math.abs(pitch(o, 128) / base / 4 ** o - 1) < 0.01, 'two octaves a step');
  const fine = P.SOUND.find((p) => p.key === 'fine'); for (const x of [0, 60, 200, 255]) assert.ok(Math.abs(1200 * Math.log2(pitch(1, x) / pitch(1, 128)) - Number.parseInt(fine.format(x), 10)) < 12, `fine ${x}`);
  assert.equal(ALGORITHMS.length, 8);
});

test('the panel: every knob the unit sends moves the same value in the editor', opt, () => {
  const u = tool.power('5.3', plain()); send(u, soundMessages(M.initSound()));
  const heard = { midi: new Set(), sysex: new Set() }, g = { ctx: { channel: 0 }, objectData: { sound: M.initSound(), global: M.initSettings() }, transport: { on: (e, f) => { heard[e].add(f); return () => heard[e].delete(f); } }, client: {}, emit() {} };
  _test.follow(g); u.take();
  for (let n = 0; n < 49; n++) { u.knob(n, 60 + 3 * n, 80); u.knob(n, 200 - n, 80); }
  const o = u.take(); for (let i = 0; i + 2 < o.length; i += 3) for (const f of heard.midi) f(Uint8Array.from(o.slice(i, i + 3)));
  const moved = g.objectData.sound, was = M.initSound(); assert.ok(moved.filter((x, i) => x !== was[i]).length > 35);
  assert.deepEqual(core(M.soundOf(playing(u))), core(moved));
  // a change that ends as the unit's last message: it passes over the controllers, not over the sysex message
  const p = P.SOUND.find((x) => x.key === 'fat'), last = _test.heard.cc; assert.equal(last[0], 38); moved[50] = last[1]; u.midi(M.nrpn(228, last[1]).flat(), 50); assert.notEqual(M.soundOf(playing(u, Object.assign(M.nrpn(10, last[1] ^ 1))))[50], last[1]);
  send(u, sound.sendParam(p, last[1], moved, { channel: 0, loaded: new Set(['sound']) }), 50); assert.equal(M.soundOf(playing(u, M.nrpn(10, last[1] ^ 1)))[50], last[1]);
  _test.follow({ objectData: {} });
});

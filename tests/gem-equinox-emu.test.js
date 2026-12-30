// The Equinox modules against that unit's own OS, run in an emulator (tools/gem/mios_board.mjs): sounds and settings go in and out over its
// MIDI port, and every sound setting is read back and written by the routines of its sound editor. Skipped without the OS file.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/gem-equinox-protocol.js';
import * as X from '../js/devices/defs/gem-equinox-protocol.js';
import * as S from '../js/devices/defs/gem-equinox-sound.js';
import * as Q from '../js/devices/defs/gem-equinox-params.js';
import def, { performanceMessages } from '../js/devices/defs/gem-equinox.js';
import { FX_PARAMS, FX_TYPES, SCALES, SOUND_NAMES, PROEFX, REVERBS } from '../js/devices/defs/gem-equinox-data.js';
import { writeParam, paramRange } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const emu = await import('../tools/gem/mios_board.mjs').catch(() => null);
const skip = !emu?.present();
const TABLES = 0x1404df6, USER = 4394, FACTORY = 298; // the RAM disk's table of objects and where the two kinds of sound start in it
let seed = 11; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const pick = (lo, hi) => lo + rnd(hi - lo + 1);

let unit = null, RAM = 0; // RAM = memory the unit gave us for the calls
const board = () => { if (!unit) { unit = new emu.Board(); unit.run(6000); unit.out.length = 0; RAM = unit.call(0x1003fd0, 0x6000) >>> 0; assert.ok(RAM > 0x1400000); } return unit; };
const bytes = (b, a, n) => Array.from({ length: n }, (_, i) => b.r8(a + i));
const poke = (b, a, d) => d.forEach((v, i) => b.w8(a + i, v));
const entry = (b, k) => b.r32(b.r32(TABLES) + 4 * k);
const object = (b, a) => bytes(b, a, (b.r8(a) << 16) | b.r16(a + 1));
const factory = (b, bank, program) => object(b, entry(b, FACTORY + bank * 256 + program));
function ask(b, m, ms = 1500) {
  b.out.length = 0; b.in.push(...m); let quiet = 0;
  for (let t = 0; t < ms && (quiet < 25 || !b.out.length); t += 20) { const n = b.out.length; b.run(20); quiet = !b.in.length && b.out.length === n ? quiet + 1 : 0; }
  const L = []; let c = null;
  for (const v of b.out) { if (v === 0xf0) c = [v]; else if (c && (v < 0x80 || v === 0xf7)) { c.push(v); if (v === 0xf7) { L.push(c); c = null; } } }
  return L;
}
/** MIDI DUMP > Resource Receive: the key on the unit that takes a received dump into its memory. */
const receive = (b) => { b.run(300); b.call(0x10018e6, 0x1401310, 0x20, 0); b.run(5000); };
const SOUNDS = [[1, 95], [1, 99], [1, 101], [1, 103], [4, 5], [4, 55], [11, 9], [11, 24]];

test('the Global page comes back as one dump with good checksums', { skip }, () => {
  const L = ask(board(), P.requestDump(P.DUMPS.global.type), 9000).map(P.parseMessage);
  assert.equal(L[0].count, 1); assert.ok(L.slice(1).every((m) => m.ok));
  const [f] = P.parseFiles(L.slice(1).flatMap((m) => m.data), L[0].size);
  assert.equal(f.type, 0); assert.equal(f.name, 'GLOBAL S'); assert.equal(f.content.length, 3324);
});

test('two sounds go into user banks and come back byte for byte', { skip }, () => {
  const b = board(), files = [];
  for (const [bank, program, to] of [[1, 101, 3], [1, 99, 9]]) {
    const s = S.parseSound(factory(b, bank, program)); Object.assign(s, { cls: S.CLASS_SOUND, bank: 2, program: to, sign: S.SIGN.user });
    files.push({ bank: 2, program: to, content: S.buildSound(s) });
    const p = factory(b, bank, program + 128); p[3] = 5; p[4] = 2; p[5] = to + 128; p[0x18] = to + 128; p[0x1b8] = S.SIGN.user; p[0x1ba] = to + 1; p[0x1bb] = 3;
    files.push({ bank: 2, program: to + 128, content: p });
  }
  for (const m of P.buildDump(P.DUMPS.sounds.type, files, 'Test')) assert.deepEqual(ask(b, m, 60), []);
  assert.equal(entry(b, USER + 2 * 256 + 3), 0, 'nothing is taken in before the key on the unit');
  receive(b);
  for (const f of files) assert.deepEqual(object(b, entry(b, USER + f.bank * 256 + f.program)), f.content);
  const L = ask(b, P.requestDump(P.DUMPS.sounds.type), 60000).map(P.parseMessage);
  assert.equal(L[0].count, 4); assert.ok(L.slice(1).every((m) => m.ok));
  const back = P.parseFiles(L.slice(1).flatMap((m) => m.data), L[0].size);
  for (const f of files) assert.deepEqual(back.find((x) => x.program === f.program).content, f.content);
});

// Where the sound editor keeps each setting on its pages (offsets of its page memory).
const sb = (b, a) => (b.r8(a) << 24) >> 24, sw = (b, a) => (b.r16(a) << 16) >> 16;
const UI = {
  'wave.vector': [0x6b, sb], 'wave.scale': [0x6c, sw], 'wave.scaleMode': [0x86, sw], 'wave.transpose': [0x76, sw], 'wave.fine': [0x78, sw], 'wave.pitchAT': [0x7a, sb],
  'wave.start': [0x7c, (b, a) => b.r32(a)], 'wave.dynMode': [0x80, sb], 'wave.dynSens': [0x82, sw], 'wave.dyn2': [0x84, sw], 'wave.phaseLock': [0x97, sb], 'wave.off': [0x98, sb],
  'amp.volume': [0x30, sw], 'amp.velocity': [0x32, sb], 'amp.aftertouch': [0x33, sb], 'amp.end': [0x9a, sw], 'amp.velAttack': [0xa2, sw], 'amp.velRelease': [0xa4, sw], 'amp.slope': [0xa6, sb], 'amp.sustain': [0xa7, sb],
  'pitch.depth': [0x1f4, sb], 'pitch.velRate': [0x1f5, sb], 'pitch.velEnv': [0x1f7, sb], 'pitch.atEnv': [0x1f6, sb],
  'filter.type': [0x13e, sw], 'filter.cutoff': [0x140, sw], 'filter.resonance': [0x142, sw], 'filter.velCutoff': [0x144, sb], 'filter.velReson': [0x145, sb], 'filter.atCutoff': [0x146, sb], 'filter.atReson': [0x147, sb],
  'filter.depth': [0x148, sb], 'filter.velEnv': [0x149, sb], 'filter.atEnv': [0x14a, sb],
  'pan.depth': [0x27a, sw], 'pan.velocity': [0x27c, sb], 'pan.aftertouch': [0x27d, sb], 'pan.velEnv': [0x27e, sb], 'pan.atEnv': [0x27f, sb],
  'lfo.wave': [0x12a, sb], 'lfo.rate': [0x12c, sw], 'lfo.delay': [0x12e, sw], 'lfo.sync': [0x130, sb],
  'lfo.pitch': [0x131, sb], 'lfo.pitchAT': [0x132, sb], 'lfo.amp': [0x133, sb], 'lfo.ampAT': [0x134, sb], 'lfo.filter': [0x135, sb], 'lfo.filterAT': [0x136, sb],
  'bal.balance': [0x30, sw], 'bal.velocity': [0x32, sb], 'bal.aftertouch': [0x33, sb], 'bal.env': [0x9a, sb], 'bal.envAmount': [0x9b, sb], 'bal.envDyn': [0x9c, sb], 'bal.keyOff': [0x9d, sb], 'bal.lfo': [0x139, sb], 'bal.lfoAT': [0x13a, sb],
};
const LFO2 = 6; // element 2's amounts are six bytes further on the LFO page
const CURVE_AT = { volume: 0x34, ampEnv: 0x104, cutoff: 0x14c, filterEnv: 0x1ce, pitchEnv: 0x254, pan: 0x2dc };
const ENV_AT = { ampOn: 0xa8, ampOff: 0xd6, filterOn: 0x172, filterOff: 0x1a0, pitchOn: 0x1f8, pitchOff: 0x226, panOn: 0x280, panOff: 0x2ae };
const COMMON = [0x10dd2a2, 0x10dd918, 0x10d7fba, 0x10d7ff2, 0x10de03a, 0x10de082, 0x10ddc26, 0x10de0ca, 0x10ddd84, 0x10de112];
const isBalance = (code, i) => i === 1 && (code === 3 || code === 4);

/** The unit's own reading of one element: the page memory after its loader routines. */
function pages(b, body, index) {
  const at = RAM, ui = RAM + 0x4000, code = body[3]; poke(b, at, body); b.w16(0x141ae4e, code); b.w16(0x141ae9e, 1);
  for (let i = 0; i < 0x340; i += 2) b.w16(ui + i, 0);
  const el = b.call(0x10de296, 0, at, index), env = b.call(0x10df990, 0, at, index), bal = isBalance(code, index);
  b.call(0x10df860, env);
  const el2 = (list) => list.forEach(([f, off = 0]) => b.call(f, el, ui + off));
  b.call(0x10dcc64, el, ui);
  if (bal) el2([[0x10dd006], [0x10ddf64, 0x34], [0x10dd0be], [0x10ddfaa, 0x104]]); else el2([[0x10dcf4e], [0x10ddf1e, 0x34], [0x10dd192], [0x10ddff2, 0x104]]);
  const curve = { 0x10de03a: 0x14c, 0x10de082: 0x1ce, 0x10de0ca: 0x254, 0x10de112: 0x2dc };
  for (const f of COMMON) b.call(f, el, ui + (curve[f] ?? 0));
  for (const f of bal ? [0x10df224, 0x10df350] : [0x10df056, 0x10df142]) b.call(f, env, ui);
  for (const f of [0x10decba, 0x10deda6, 0x10deaec, 0x10debd8, 0x10dee88, 0x10def74]) b.call(f, env, ui);
  b.call(0x10de308, el, 3); b.call(0x10dfa8a, env, 3);
  return ui;
}
function checkElement(b, sound, layer, index, what) {
  const body = (() => { const one = S.buildSound({ ...sound, layers: [layer], end: [] }); return one.slice(0x12); })();
  const ui = pages(b, body, index), el = layer.elements[index], code = layer.head[3], bal = isBalance(code, index);
  for (const [id, [off, read]] of Object.entries(UI)) {
    if (id.startsWith('bal.') ? !bal : bal && (id.startsWith('amp.') || id === 'lfo.amp' || id === 'lfo.ampAT')) continue;
    const shift = index === 1 && !id.startsWith('bal.') && /^lfo\.(pitch|amp|filter)/.test(id) ? LFO2 : 0;
    assert.equal(S.getField(el, id), read(b, ui + off + shift), `${what} ${id}`);
  }
  for (const [id, off] of Object.entries(CURVE_AT)) {
    const n = b.r16(ui + off + 0x1e), pts = Array.from({ length: n }, (_, i) => [sw(b, ui + off + 2 + i * 4), sw(b, ui + off + 4 + i * 4)]);
    assert.deepEqual(S.getCurve(el, id), pts, `${what} curve ${id}`);
  }
  for (const [id, off] of Object.entries(ENV_AT)) {
    const n = b.r16(ui + off + 0x2a), steps = Array.from({ length: n }, (_, i) => ({ time: b.r16(ui + off + 2 + i * 4), level: sw(b, ui + off + 4 + i * 4) }));
    assert.deepEqual([el.envelopes[id].steps, el.envelopes[id].loop], [steps, b.r16(ui + off + 0x2c)], `${what} envelope ${id}`);
  }
}

test('every setting of the factory sounds reads as on the pages of the unit', { skip }, () => {
  const b = board();
  for (const [bank, program] of SOUNDS) {
    const s = S.parseSound(factory(b, bank, program));
    s.layers.forEach((l, k) => l.elements.forEach((_, i) => checkElement(b, s, l, i, `${s.name} layer ${k + 1} element ${i + 1}`)));
  }
});

function anyEdit(layer) {
  layer.elements.forEach((el, i) => {
    const bal = isBalance(layer.head[3], i);
    for (const id of Object.keys(S.FIELDS)) {
      if (id.startsWith('bal.') ? !bal : bal && id.startsWith('amp.')) continue;
      S.setField(el, id, pick(S.FIELDS[id].min, S.FIELDS[id].max));
    }
    for (const id of Object.keys(S.CURVES)) {
      const c = bal && id === 'volume' ? S.CURVES.ampEnv : S.CURVES[id], n = [2, 4, 7][rnd(3)], xs = { 2: [1, 44], 4: [1, pick(3, 20), pick(22, 42), 44], 7: [1, pick(2, 8), pick(9, 15), pick(16, 22), pick(23, 30), pick(31, 43), 44] }[n];
      S.setCurve(el, id, xs.map((x) => [x, pick(c.min, c.max)]), bal);
    }
    for (const d of S.ENVELOPES) {
      const lo = d.min === 0 && bal ? -50 : d.min, n = pick(0, S.ENV_STEPS), env = { steps: Array.from({ length: n }, () => ({ time: pick(0, 127), level: pick(lo, d.min === 0 && !bal ? 100 : 50) })), loop: 0 };
      if (!d.release && n > 2 && rnd(2)) env.loop = pick(1, n - 1);
      if (d.id === 'ampOff' && !bal && n) env.steps[n - 1].level = 0;
      el.envelopes[d.id] = env;
    }
  });
}

test('edited sounds, every algorithm: the unit reads the settings, curves and envelopes the editor set', { skip }, () => {
  const b = board();
  for (let k = 0; k < 200; k++) {
    const [bank, program] = SOUNDS[k % 4], s = S.parseSound(factory(b, bank, program)), l = s.layers[0];
    if (l.elements[1]) l.head[3] = [5, 0, 4, 3][rnd(4)];
    anyEdit(l);
    const again = S.parseSound(S.buildSound({ ...s, layers: [l], end: [] })).layers[0];
    l.elements.forEach((_, i) => checkElement(b, s, again, i, `edit ${k} element ${i + 1}`));
  }
});

test('curves are worked out to the same bytes as the unit does', { skip }, () => {
  const b = board(), ui = RAM + 0x4000, out = RAM + 0x5000;
  for (let k = 0; k < 60; k++) {
    const n = [2, 4, 7][k % 3], xs = { 2: [1, 44], 4: [1, pick(3, 20), pick(22, 42), 44], 7: [1, pick(2, 8), pick(9, 15), pick(16, 22), pick(23, 30), pick(31, 43), 44] }[n], pts = xs.map((x) => [x, pick(-63, 63)]);
    for (let i = 0; i < 64; i += 2) { b.w16(ui + i, 0); b.w16(out + i, 0); }
    b.w16(ui + 0x1e, n); pts.forEach(([x, y], i) => { b.w16(ui + 2 + i * 4, x); b.w16(ui + 4 + i * 4, y); });
    b.call(0x10dc840, 0, ui, out);
    const el = { settings: Array(S.SETTINGS).fill(0) }; S.setCurve(el, 'cutoff', pts);
    assert.deepEqual(el.settings.slice(S.CURVES.cutoff.off, S.CURVES.cutoff.off + 50), bytes(b, out, 50), JSON.stringify(pts));
  }
});

const PLAYED = 0x15d2b96, GLOBAL = 0x15d4bb6; // the performance being played and the global settings in the unit's memory
const shown = (p, d) => { const x = p.dynamic?.(d, {}) ?? {}; return x.hidden ? null : { ...p, ...x }; };
const ends = (p) => (p.options ? [p.options.at(-1)[0], p.options[0][0]] : [paramRange(p).max, paramRange(p).min]);

test('settings of the performance being played: each message sets the byte the editor means, at both ends of its range', { skip }, () => {
  const b = board(), [, performance] = def.objects, d = performance.init(), ctx = { deviceId: 0 }; let n = 0, blind = 0;
  for (const p0 of performance.params) {
    const t = /^t(\d+)\./.exec(p0.key); if (t && ![1, 2, 16].includes(Number(t[1]))) continue;
    const p = shown(p0, d); if (!p) continue;
    // the count of the Reverb and MultiFX types is in the memory the OS file lacks: the unit here takes no type
    if (['rev0type', 'mfx0type', 'proType'].includes(p.key)) { blind++; continue; }
    if (!Q.liveField(p.offset) || !performance.sendParam(p, 0, d, ctx).length) continue;
    for (const v of ends(p)) {
      // one limit for the first three numbers of any effect: a message sets a ProEFX one to 99 at most (a store brings 100 and more)
      writeParam(d, p, /^pro[012]$/.test(p.key) ? Math.min(v, 99) : v);
      const was = p.bits ? b.r8(PLAYED + p.offset) & 0xfe : 0;
      b.in.push(...performance.sendParam(p, v, d, ctx)); b.run(60);
      const at = PLAYED + p.offset;
      if (p.bits) assert.equal(b.r8(at) & 1, v, p.key); else assert.deepEqual(bytes(b, at, p.size ?? 1), Array.from(d.slice(p.offset, p.offset + (p.size ?? 1))), `${p.key} ${v}`);
      assert.ok(was >= 0); n++;
    }
  }
  assert.ok(n > 280, String(n)); assert.equal(blind, 3);
});

test('global settings: asked for and set one by one', { skip }, () => {
  const b = board(), AT = { 7: 0x1e, 2: -0x1d4, 8: 0x14, 10: 0x20 };
  Q.GLOBALS.forEach(([object, field, bias], i) => {
    const p = Q.GLOBAL_PARAMS[i], d = new Uint8Array(Q.GLOBALS.length), a = GLOBAL + AT[object] + field, was = b.r8(a);
    for (const v of ends(p)) {
      writeParam(d, p, v); b.in.push(...X.setLive(object, 0, field, [d[i]])); b.run(80);
      assert.equal(b.r8(a), d[i], `${p.label} ${v}`);
      const [r] = ask(b, X.askLive(object, 0, field, 1), 1000).map((m) => X.parseLive(m, bias));
      if (object !== 7 || field === 0) assert.equal(r.data[0], d[i], `${p.label} ${v}, read back`);
    }
    b.in.push(...X.setLive(object, 0, field, [was])); b.run(80);
  });
});

test('performances of the editor go into the unit, bank 8 as a kind of its own, and come back byte for byte', { skip }, () => {
  const b = board(), map = new Map(), [, performance] = def.objects;
  for (const k of [0, 21, 7 * 16 + 2]) {
    const d = performance.init();
    for (const p0 of performance.params) { const p = shown(p0, d); if (!p) continue; const r = p.options ? pick(0, p.options.length - 1) : pick(paramRange(p).min, paramRange(p).max); writeParam(d, p, p.options ? p.options[r][0] : r); }
    d[3] = 6; d[4] = k >> 4; d[5] = k & 15; map.set(k, d);
  }
  for (const bank of [0, 7]) { for (const m of performanceMessages(map, bank, { deviceId: 0 })) ask(b, m, 60); receive(b); }
  const back = [3, 4].flatMap((type) => X.readDumps(ask(b, X.requestDump(type), 30000)).flatMap((x) => x.files));
  assert.deepEqual(back.map((f) => f.bank * 16 + f.program).sort((x, y) => x - y), [...map.keys()]);
  for (const f of back) assert.deepEqual(f.content, Array.from(map.get(f.bank * 16 + f.program)));
});

test('the texts of the ProEFX values are the ones the unit prints; its lists of settings and names too', { skip }, () => {
  const b = board(), buf = RAM + 0x5800; let n = 0;
  const plain = (s) => s.replace(/^-?\d+ ?\((.*[\dB].*)\)$/, '$1').replace(/[()]/g, ' ').replace(/mS\.?/, 'ms').replace(/S\./, 's').replace('Khz', 'kHz').replace('Cents', 'cents').replace(/(\.\d*?)0+(?= )/, '$1').replace(/\.(?= )/, '').replace(/\s+/g, ' ').trim();
  for (const [f, texts] of Object.entries(SCALES)) texts.forEach((t, v) => { for (let i = 0; i < 40; i += 2) b.w16(buf + i, 0); const own = b.text(b.call(b.r32(0x115bba8 + 4 * f), buf, v) >>> 0, 24); assert.equal(plain(t), plain(own), `scale ${f} value ${v}`); n++; });
  assert.ok(n > 700);
  const label = (a) => b.text(a, 24).replace(/\s*:\s*$/, '').trim();
  FX_TYPES.forEach((list, t) => { const r = 0x10c203a + 22 * t; assert.equal(list.length, b.r8(r)); list.forEach((x, i) => { const code = b.r8(r + 1 + i); assert.equal(FX_PARAMS[x][0], label(b.r32(0x115b5da + 4 * code))); assert.equal(FX_PARAMS[x][1], b.r16(0x115b8a0 + 2 * code)); }); });
  REVERBS.forEach((x, i) => assert.equal(x, label(b.r32(0x10c1de8 + 4 * i))));
  PROEFX.forEach((x, i) => { if (x) assert.equal(x, label(b.r32(0x10c1fba + 4 * i))); });
  for (const bank of [0, 3, 5]) for (const p of [0, 64, 127]) assert.equal(SOUND_NAMES[bank][p], String.fromCharCode(...factory(b, bank, p + 128).slice(7, 17)).replace(/\0.*$/s, '').trim());
});

test('an edited sound of the Sound page goes in with its program and comes back', { skip }, () => {
  const b = board(), [sound] = def.objects, map = [];
  for (const [bank, program, to] of [[1, 95, 20], [4, 5, 21]]) {
    let d = Q.joinSound(factory(b, bank, program + 128), factory(b, bank, program));
    for (const p0 of sound.params) { const p = shown(p0, d); if (!p || rnd(3)) continue; const r = p.options ? pick(0, p.options.length - 1) : pick(paramRange(p).min, paramRange(p).max); const c = Uint8Array.from(d); writeParam(c, p, p.options ? p.options[r][0] : r); d = c; }
    Q.nameSound(d, `Edit ${to}`); map.push(...Q.placeSound(d, 0, to));
    const own = S.parseSound(Q.soundBytes(d));
    own.layers.forEach((l, k) => l.elements.forEach((_, i) => checkElement(b, own, l, i, `edit ${to} layer ${k + 1} element ${i + 1}`)));
  }
  for (const m of X.buildDump(1, map, 'Edits')) ask(b, m, 60);
  receive(b);
  for (const f of map) assert.deepEqual(object(b, entry(b, USER + f.program)), f.content);
});

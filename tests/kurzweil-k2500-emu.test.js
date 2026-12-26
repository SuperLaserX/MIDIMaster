// The K2500 editor against the unit's own operating system (OS 5.01 in Unicorn, tools/k2500, not in the repository): its
// object forms, on the factory's objects and on edited ones, and the words of every page. Skipped where those files are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/kurzweil-k2500.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { view } from '../js/devices/defs/kurzweil-k2500-params.js';
import { build, parse, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';

const root = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/');
const tool = (name) => `${root}tools/k2500/${name}.py`, work = `${root}re/tmp/erica-linn/`;
const there = ['forms', 'build'].every((n) => fs.existsSync(tool(n))) && fs.existsSync(`${work}k25/fw/K25V501.KOS`) && spawnSync('python', ['-I', '-c', 'import unicorn, capstone']).status === 0;
const skip = there ? false : 'the operating system and its tools are not here';
const python = (args, input) => { const r = spawnSync('python', ['-I', ...args], { input, maxBuffer: 1e9, env: { ...process.env, TEMP: work, TMP: work, TMPDIR: work } }); assert.equal(r.status, 0, String(r.stderr).slice(-800)); return r.stdout.toString(); };
const hex = (b) => Buffer.from(b).toString('hex');

/** Every value of a factory object is one the editor shows, and set to itself it changes nothing. */
function offered(o, d, name) {
  for (view.layer = 0; view.layer < (o === def.objects[0] ? M.layersOf(d) : 1); view.layer++) for (const p of o.params) {
    const now = p.dynamic?.(d, { names: {} }) ?? {}, list = now.options ?? p.options, v = p.get(d);
    if (p.view || p.hidden || now.hidden) continue;
    assert.ok(list ? list.some((x, i) => (Array.isArray(x) ? x[0] === v : i === v)) : v >= (now.min ?? p.min) && v <= (now.max ?? p.max), `${name}, ${p.key} ${now.label ?? p.label}: ${v}`);
    // a zone's program number sets its MIDI bank and program, an edited FXMod gets its number; two times lie between the steps of their list
    if (/^(z\d\.45\.[02]|fxmod.*|88\.8|91\.3)$/.test(p.key)) continue;
    const e = Uint8Array.from(d); p.set(e, v);
    if (Buffer.compare(e, d)) assert.fail(`${name}, ${p.key} ${now.label ?? p.label} ${v}: changes the object`);
  }
  view.layer = 0;
}

test('the factory\'s programs, setups and keymaps: read, sent and stored as the unit does', { skip }, () => {
  const all = JSON.parse(python([tool('forms'), 'k2500', 'factory'])), count = {}, edited = [];
  assert.ok(all.length > 500);
  const P = def.objects[0], S = def.objects[1];
  all.forEach(([type, id, name, stored, load], n) => {
    const d = M.readObject(type, M.hexBytes(stored)), back = M.readObject(type, M.hexBytes(load));
    assert.equal(hex(M.objectForm(type, d)), load, `${type} ${id} ${name}: LOAD form`);
    assert.equal(hex(M.objectForm(type, back)), load, `${type} ${id} ${name}: read again`);
    count[type] = (count[type] ?? 0) + 1;
    if (type !== 133) offered(type === 132 ? P : S, back, name);
    if (type === 133 || n % 4) return;
    // a few changes by the editor's own parameters, different ones for every object
    const params = (type === 132 ? P : S).params, e = Uint8Array.from(back);
    for (let k = n; k < params.length; k += 37) {
      const p = params[k], now = p.dynamic?.(e, { names: {} }) ?? {}, list = now.options ?? p.options;
      if (p.view || now.hidden || p.hidden) continue;
      if (list) { const o = list[(n + k) % list.length]; p.set(e, Array.isArray(o) ? o[0] : list.indexOf(o)); } else p.set(e, (now.max ?? p.max));
    }
    edited.push([type, name, e]);
  });
  assert.deepEqual(count, { 132: 219, 133: 191, 137: 99 });
  const kept = JSON.parse(python([tool('forms'), 'k2500'], JSON.stringify(edited.map(([type, , e]) => ['back', type, hex(M.objectForm(type, e))]))));
  const again = JSON.parse(python([tool('forms'), 'k2500'], JSON.stringify(kept.map((h, i) => [edited[i][0], h]))));
  edited.forEach(([type, name, e], i) => {
    if (type === 132) assert.equal(kept[i], hex(M.storedProgram(M.readObject(132, M.objectForm(132, e)))), `${name}, edited: stored`);
    assert.equal(again[i], hex(M.objectForm(type, M.readObject(type, M.hexBytes(kept[i])))), `${name}, edited: sent again`);
  });
});

test('every page, name and value text is the operating system\'s own', { skip }, () => {
  const out = fs.mkdtempSync(`${work}k2500-`);
  try {
    python([tool('build'), 'k2500', out]);
    for (const part of ['data', 'fx', 'names']) assert.equal(fs.readFileSync(`${out}/kurzweil-k2500-${part}.js`, 'utf8'), fs.readFileSync(`${root}js/devices/defs/kurzweil-k2500-${part}.js`, 'utf8').replaceAll('\r\n', '\n'), part);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ the whole OS on its board (tools/kurzweil/k25_unit.mjs): what a setting does to the sound chips
const U = await import('../tools/kurzweil/k25_unit.mjs').catch(() => null), offBoard = U?.present() ? false : 'the operating system and its tools are not here';
const NOTE = (n = 60, v = 100) => [0x90, n, v], off = (n = 60) => [0x80, n, 0], cc = (n, v) => [0xb0, n, v];
/** Factory program `id`, asked from the unit, to change and play: play(settings, [[ms, message]], end) gives the board with its chip writes in w. */
function player(id, plain = {}) {
  const o = def.objects.find((x) => x.key === 'program'), P = Object.fromEntries(o.params.map((p) => [p.key, p])), H = M.HEAD, L = M.layerAt(0), A5 = U.A5;
  const D0 = M.readObject(132, U.ask(U.boot(), build.read(0, 132, id), { done: (x) => x[1] === 7, quiet: 4000 }).map(parse).find((m) => m.msg === MSG.WRITE).data);
  const value = (p, d, t) => { if (typeof t !== 'string') return t; const n = { ...p, ...p.dynamic?.(d, { names: {} }) }; if (n.options) { const x = n.options.find((y) => String(y[1]).trim() === t); assert.ok(x, `${p.key}: no ${t}`); return x[0]; } for (let v = n.min; v <= n.max; v++) if (String((n.format ?? String)(v)).trim() === t) return v; return assert.fail(`${p.key}: no ${t}`); };
  const apply = (d, ...sets) => { view.layer = 0; for (const s of sets.flat(4)) if (typeof s === 'function') s(d); else for (const [k, v] of Object.entries(s)) P[k].set(d, value(P[k], d, v)); return d; };
  const play = (set, events = [[300, NOTE()]], end = 420) => {
    const d = apply(Uint8Array.from(D0), plain, set), b = U.boot(), w = [];
    U.ask(b, build.write(0, 132, 5, 0, 'Test', M.objectForm(132, d)), { done: (x) => x[1] === 7, quiet: 4000 });
    const t0 = b.cpu.cycles + 1500 * 12500, w16 = b.w16.bind(b); b.w16 = (a, v) => { if (a >= 0x2200000 && a < 0x3000000) w.push([(b.cpu.cycles - t0) / 12500, a, v]); w16(a, v); };
    b.send([0xb0, 32, 0, 0xc0, 5]); b.run(1500); b.w = w; b.d = d;
    let t = 0; for (const [ms, m] of events) { if (ms > t) b.run(ms - t); t = Math.max(t, ms); b.send(m); } b.run(end - t); return b;
  };
  return { P, H, L, A5, D0, apply, play };
}
const near = (got, want, tol, why) => assert.ok(Math.abs(got - want) <= tol, `${why}: ${got} for ${want}`);

test('the KB3 page does what the editor says, in the running OS', { skip: offBoard }, () => {
  const bars = (...on) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`96.${i + 2}`, on.includes(i + 1) ? 127 : 0]));
  const { P, H, L, A5, apply, play } = player(754, { '96.0': 'Preset', '96.1': '0-127', '98.0': 'On', '98.2': 'None', '98.6': 0, '95.2': 0, '95.7': 'Equal', '95.9': 'Equal', '97.0': 0, '97.2': 0, '97.5': 0, '97.8': 0, '98.4': 'Off', '99.0': 'Off', '100.0': 'Off', ...bars(1) });
  // the level of a wheel: a word its pointer leads to, in the numbers of the OS's own table (1/200 dB from -96 dB)
  const long = (b, a) => ((b.r16(a) << 16) | b.r16(a + 2)) >>> 0, count = (b) => b.r16(A5 + 0xeb8), place = (b, i) => long(b, A5 + 0x1646 + 4 * i), DB = new Map(), dummy = A5 + 0x182c;
  { const b = U.boot(); for (let i = -19200; i <= 4800; i++) { const v = b.r16(0x49ab8 + 2 * i); if (!DB.has(v)) DB.set(v, i / 200); } }
  const wheel = (b, i) => (place(b, i) === dummy ? -99 : DB.get(b.r16(place(b, i))) ?? -98), on = (b) => Array.from({ length: count(b) }, (_, i) => i).filter((i) => wheel(b, i) > -95);
  const gain = (set, i, want, why, ref = {}) => near(wheel(play([ref, set]), i) - wheel(play(ref), i), want, 0.11, why);
  assert.equal(play({}).r8(A5 + 0xd70), 1, 'the organ runs');
  // drawbars: 16', 5 1/3', 8' ...; the first wheel is C 2
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => on(play(bars(n)))), [[12], [31], [24], [36], [43], [48], [52], [55], [60]]); assert.deepEqual(on(play({ '96.20': 7 })), [31], 'Tune'); assert.deepEqual(on(play({ '95.4': 48 })), [0], 'LowestPitch');
  gain({ '96.1': '0-8', '96.11': '4' }, 12, -16.4, 'drawbar 4 of 8'); assert.deepEqual(on(play({}, [[300, NOTE()], [400, off()]], 500)), []);
  gain({ '98.6': '-10dB' }, 12, -10, 'VolAdjust'); gain({ '95.2': '-10dB' }, 12, 0, 'UpperVolAdjust, other half'); gain({ '95.2': '-10dB' }, 60, -10, 'UpperVolAdjust', bars(9)); gain([{ '95.5': 'On' }, { '95.2': '-10dB' }], 12, -10, 'UpperVolAdjust with the halves swapped');
  for (const [g, f, w, ...want] of [['97.0', '97.1', '97.10', 10, 5, 0], ['97.2', '97.3', '97.4', 0, 10, 0], ['97.5', '97.6', '97.7', 0, 10, 0], ['97.8', '97.9', '97.11', 0, 5, 10]]) {
    [1, 4, 9].forEach((bar, k) => gain({ [g]: '10.0dB', [f]: 60, [w]: '12ST' }, [12, 36, 60][k], want[k], `${P[g].label} ${bar}`, bars(bar))); gain({ [g]: '10.0dB', [f]: 60, [w]: '0ST' }, 36, 0, `${P[g].label} without width`, bars(4));
  }
  gain({ tilt: '1.0dB/oct', tiltfreq: 60 }, 60, 1.92, 'Tilt', bars(9)); gain({ tilt: '1.0dB/oct', tiltfreq: 60 }, 12, 0, 'Tilt below its frequency');
  { const leak = (v) => wheel(play({ '98.2': 'TypeA', '98.1': v }), 25); near(leak('0.0dB') - leak('-50.0dB'), 50, 1, 'Leakage'); assert.deepEqual([leak('7.5dB') > -30, leak('8.5dB') < -95], [true, true], 'too much leakage'); }
  // pitch, in cents against the plain program: chips 28h / 2Eh play the keymap (a plain number), 29h / 2Fh the lower wheels (exponent from bit 11)
  const pitches = (b) => new Map(b.w.filter(([, a]) => (a & 0x1f) === ([0x280, 0x2e0].includes(a >>> 16) ? 0x12 : [0x290, 0x2f0].includes(a >>> 16) ? 0 : -1)).map(([, a, v]) => [a, v])), ref = pitches(play({})), log = (a, v) => ([0x280, 0x2e0].includes(a >>> 16) ? Math.log2(v) : (v >> 11) + Math.log2(1 + (v & 2047) / 2048));
  const spare = (a) => [0x2800212, 0x2900200].includes(a); // the voice after the 40 of the organ: its pitch is written once, at the program's start
  const wheelPitch = (a) => !spare(a) && ref.has(a) && ref.has([0x280, 0x2e0].includes(a >>> 16) ? a + 0x100000 - 0x12 : a - 0x100000 + 0x12); // a wheel has both halves; two channels with a small word in one of them are none
  const moved = (set, ev, end) => { const now = pitches(play(set, ev, end)), r = [[], []]; for (const [a, v] of ref) if (v && now.get(a) && wheelPitch(a)) r[[0x280, 0x2e0].includes(a >>> 16) ? 0 : 1].push(1200 * (log(a, now.get(a)) - log(a, v))); return r.map((l) => { l.sort((x, y) => x - y); near(l[0], l.at(-1), 3, `${JSON.stringify(set)}: one shift`); return l[l.length >> 1]; }); };
  const both = (set, a, b, ev, end) => moved(set, ev, end).forEach((v, i) => near(v, [a, b][i], 3, `${JSON.stringify(set)}, ${i ? 'other' : 'keymap'} wheels`));
  both({ '102.0': 7 }, 700, 700); both({ '102.1': 50 }, 50, 50); both({ '95.8': 7 }, 0, 700); both([{ '95.8': 5 }, { '102.0': 2 }], 200, 700); both([(d) => { d[H + 0x148] = 7; }], 0, 0); both([(d) => { d[L + 0xa2] = 7; }], 700, 0);
  both({ '102.6': 'MWheel', '102.7': '700ct' }, 700, 700, [[300, NOTE()], [310, cc(1, 127)]], 800); both({ '102.2': 'MWheel', '102.3': 'ON', '102.5': '700ct' }, 700, 700, [[300, NOTE()], [310, cc(1, 127)]], 800);
  assert.equal(count(play({})), 79, 'wheels: two a voice, the click has the half left over');
  both({ 'kb.up.xposefine': 50 }, 50, 0); both({ 'kb.up.veltrk': 20 }, 19, 0); both({ 'kb.low.veltrk': 20 }, 0, 19); both({}, 200, 200, [[100, [0xe0, 127, 127]], [300, NOTE()]]); both({ '98.7': 0 }, 0, 0, [[100, [0xe0, 127, 127]], [300, NOTE()]]);
  for (const [k, half] of [['kb.up.keytrk', 0x2e0], ['kb.low.keytrk', 0x2f0], ['kb.up.finehz', 0x2e0], ['kb.low.finehz', 0x2f0]]) { const now = pitches(play({ [k]: 20 })), changed = new Set([...ref].filter(([a, v]) => now.get(a) !== v).map(([a]) => a >>> 16)); assert.ok(changed.has(half) && !changed.has(half ^ 0x010), k); }
  // percussion and key click
  const soon = [[300, NOTE()]], PERC = { ...bars(), '99.0': 'On', '99.1': 'Loud', '99.2': 'Slow', '99.3': 'High', '99.4': '0%', '99.5': 'DrawBar4', '99.6': 'DrawBar5', '99.7': 'None', '101.2': 0, '101.5': 0, '101.8': 0, '101.11': 0, '101.3': '6.0dB', '101.4': '5.10s' }, perc = (set) => wheel(play([PERC, set], soon, 310), 43);
  assert.deepEqual([on(play(PERC)), on(play([PERC, { '99.3': 'Low' }])), on(play([PERC, bars(1), { '99.7': 'DrawBar1' }]))], [[43], [36], [43]]);
  for (const [v, s, k] of [['Loud', 'Fast', 0], ['Loud', 'Slow', 3], ['Soft', 'Fast', 6], ['Soft', 'Slow', 9]]) { const set = { '99.1': v, '99.2': s }; near(perc({ ...set, [`101.${k}`]: '18.0dB' }) - perc({ ...set, [`101.${k}`]: '6.0dB' }), 12, 0.6, `${v} ${s}`); near(wheel(play([PERC, bars(1), set, { [`101.${k + 2}`]: '-6.0dB' }]), 12) - wheel(play([PERC, bars(1), set]), 12), -6, 0.1, `Org Level ${v} ${s}`); }
  const CLICK = { '100.0': 'On', '100.1': '-10.0dB', '100.2': '0.505s', '100.3': 0, '100.4': '0%', '100.5': '0%', '100.6': '-46.0dB' }, clicks = (set, ev = soon, end = 420) => { const b = play([CLICK, set], ev, end), p = place(b, count(b)); return b.w.filter(([t, a]) => t >= 299 && a === p + 2).map(([, , v]) => DB.get(v)); }, level = (set, ev) => clicks(set, ev)[0];
  near(level({ '100.1': '-20.0dB' }) - level({}), -10, 0.1, 'click Volume'); near(level({ clicktrim: '-10dB' }) - level({}), -10, 0.1, 'Click Volume Adjust'); assert.ok(level({ '100.4': '100%' }, [[300, NOTE(60, 30)]]) < level({}) - 10); assert.deepEqual([{}, { '100.6': '-10.0dB' }].map((s) => clicks(s, [[300, NOTE()], [380, NOTE(64)]], 460).length), [1, 2], 'ReTrigThresh');
  { const at = (v) => pitches(play([CLICK, { '100.3': v }])), a = at(0), b = at(1), c = [...a].filter(([k, v]) => b.get(k) !== v).map(([k, v]) => [k, Math.round(1200 * Math.log2(b.get(k) / v))]); assert.deepEqual(c, [[0x28001f2, 50]], 'a step of the click\'s Pitch is half a semitone'); }
  { const words = (set) => { const b = play(set, [[300, NOTE()], [380, off()]], 382), p = place(b, 12); return b.w.filter(([t, a]) => t >= 299 && (a === p || a === p + 2)).map(([, a]) => a - p); }; assert.deepEqual([{}, { '100.7': 'Hard' }, { '100.7': 'PercHard' }, { '100.8': 'Hard' }].map(words), [[0, 0], [2, 0], [0, 0], [0, 2]], 'NoteAttack and NoteRelease'); }
  for (const [k, n] of [['98.8', 64], ['98.9', 66]]) assert.deepEqual(['On', 'Off'].map((v) => on(play({ [k]: v }, [[300, NOTE()], [330, cc(n, 127)], [400, off()]], 500)).length), [1, 0], P[k].label);
  // the output, and a change while it plays: a LOAD sets the organ up again
  const out = (set) => { const b = play(set); return [0x2c00016, 0x2c00012].map((a) => b.r16(a)); }, [m0] = out({}); assert.equal(out({ '103.0': '-30dB' })[1] - out({ '103.0': '-42dB' })[1], 4096, 'Adjust, 12 dB'); assert.equal(out({ '104.3': '18dB' })[0] - m0, 16, 'Gain'); assert.equal(out({ '104.0': 'B(DRY)' })[0] - m0, 128, 'Pair'); assert.notEqual(out({ '104.1': 7 })[0] & 15, m0 & 15, 'Pan');
  { const b = play({}), a = M.objectForm(132, b.d), c = M.objectForm(132, apply(Uint8Array.from(b.d), { '102.1': 50 })), before = pitches(b), n = b.w.length; for (let i = 0; i < c.length; i++) if (a[i] !== c[i]) U.ask(b, build.load(0, 132, 5, i, c.subarray(i, i + 1)), { done: (x) => x[1] === 7, quiet: 1500 }); b.run(1500); b.w = b.w.slice(n); const now = pitches(b); for (const a of [0x2e00012, 0x2f00000]) near(1200 * (log(a, now.get(a)) - log(a, before.get(a))), 50, 1, 'edited live'); }
});

test('layer settings without a page, and controls that follow while a note sounds', { skip: offBoard }, () => {
  const { P, D0, play } = player(199), PITCH = 0x2e00012, AMP = 0x2c00010, at = (b, a, t) => b.w.filter(([T, x]) => x === a && T <= t).at(-1)?.[2], p0 = at(play({}), PITCH, 420), cents = (b, t) => 1200 * Math.log2(at(b, PITCH, t) / p0);
  near(cents(play({ xposefine: 50 }), 420), 50, 1, 'Xpose Fine');
  const fade = (v, ...more) => { const b = play({ '86.0': 'User', '86.2': 0, '86.3': 100, '86.10': '3.00s', '86.11': 0, catch: v }, [[300, NOTE()], [400, off()], ...more], 1500); return at(b, AMP, 1500); }, pedal = [600, cc(64, 127)];
  assert.deepEqual([fade('Off', pedal) === fade('Off'), fade('On', pedal) > fade('On')], [true, true], 'Pedal Catch');
  const wheel = (src, ev) => cents(play({ '85.8': src, '85.9': '1200ct' }, [[300, NOTE()], [350, ev]], 700), 700); near(wheel('PPress', [0xa0, 60, 127]), 1200, 5, 'PPress'); near(wheel('BPPress', [0xa0, 60, 127]), 1200, 5, 'BPPress'); near(wheel('FX Depth', cc(91, 127)), 1200, 5, 'FX Depth'); near(wheel('MIDI93', cc(93, 127)), 1200, 5, 'MIDI93');
  // functions the PC2 reads only at the start of a note: here the chip's value changes with the wheel, as when it was up before the note
  for (const [alg, block, f] of [[2, 1, 5], [2, 1, 9], [16, 2, 11], [8, 1, 22], [7, 3, 23], [26, 1, 33], [26, 2, 34]]) {
    const pick = (d) => P[`f${block}`].set(d, f), d = Uint8Array.from(D0); view.layer = 0; P.algorithm.set(d, alg); pick(d);
    const key = (t) => Object.keys(P).find((k) => k.startsWith(`f${block}.`) && P[k].dynamic(d, { names: {} }).label?.endsWith(` ${t}`)), now = P[key('Depth')].dynamic(d, { names: {} }), depth = now.options ? now.options[Math.floor(now.options.length * 0.75)][0] : Math.round(now.max / 2);
    const chip = (ev) => { const b = play([{ algorithm: alg }, pick, (e) => { P[key('Src1')].set(e, 1); P[key('Depth')].set(e, depth); }], ev, 560), a = { 1: 0x2f00000, 2: 0x2f00010, 3: 0x2c00000 }[block]; return b.r16(a); };
    const [down, live, up] = [[[300, NOTE()]], [[300, NOTE()], [400, cc(1, 127)]], [[290, cc(1, 127)], [300, NOTE()]]].map(chip); assert.ok(down !== live && live === up, `function ${f}: ${down} ${live} ${up}`);
  }
  // levels of stages without a time, and two functions that are not what they are called
  assert.equal(at(play({ '86.0': 'User', '86.2': 0, '86.3': 100, '86.4': 0, '86.5': 25, '86.6': 0, '86.7': 10, '86.8': 0, '86.9': 100 }), AMP, 420), at(play({ '86.0': 'User', '86.2': 0, '86.3': 100, '86.8': 0, '86.9': 100 }), AMP, 420));
  const fun = (f, t = 420) => cents(play({ '85.8': 'FUN1', '85.9': '1200ct', '93.0': 'MWheel', '93.1': 'Breath', '93.2': f }, [[200, cc(1, 64)], [210, cc(2, 32)], [300, NOTE()]]), t); near(fun('None'), fun('a+b'), 1, 'None adds'); near(fun('ramp(f=(a+b)/4)', 360), fun('ramp(f=(a+b)/2)', 360), 1, 'ramp');
});

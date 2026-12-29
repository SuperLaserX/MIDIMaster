// The MP6 editor against the unit's own operating system (1.13), run in an emulator (tools/kawai/mp7_machine.mjs). Skipped without the unpacked
// update (re/kawai/mpx/pkg). Messages go in at the unit's MIDI IN; the expected values are what it keeps and shows, and the files its own routines
// read and write. The checks are here; the files tests/kawai-mp6-*emu.test.js each run some, so that none takes long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../../js/devices/defs/kawai-mp6.js';
import * as F from '../../js/devices/defs/kawai-mp-data.js';
import * as P from '../../js/devices/defs/kawai-mp-params.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const tool = await import('../../tools/kawai/mp7_machine.mjs').catch(() => null), upTo = (n) => Array.from({ length: n }, (_, i) => i), [setup, sound] = def.objects, { readFile6, writeFile6 } = def._test;
let first = null; if (tool) try { first = tool.Machine.ready('mp6'); first.run(3e7); } catch { first = null; }
const skip = !first && 'no firmware', opt = { skip, timeout: 280000 }, base = first?.state();
const NOW = 0x7d9903, ctx = () => ({ channel: 0, data: {} }), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) }), MS = 264000;
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const fresh = () => { first.restore(base); first.keys.fill(0); return first; }, now = (m) => m.ram.slice(NOW, NOW + F.SETUP6), text = (m) => m.lines().map((l) => l.replace(/[^ -~]/g, ' '));
const same = (got, want, what = '', but = () => false) => assert.deepEqual(upTo(want.length).filter((i) => got[i] !== want[i] && !but(i, want[i])).map((i) => `${i}: ${got[i]} / ${want[i]}`), [], what);
/** At the speed of a MIDI cable. */
const CABLE = 84480, send = (m, msgs, ms = 250) => { for (const s of m.scif) s.gap = CABLE; for (const x of typeof msgs[0] === 'number' ? [msgs] : msgs) { m.send(Array.from(x)); while (m.scif.some((s) => s.in.length)) m.run(1e6); } m.run(ms * MS); };
/** Until the message "Dump Current" is gone and the display stands still. */
const rest = (m) => { for (let i = 0, was = '', n = 0; i < 400 && n < 3; i++) { m.run(20 * MS); const t = text(m).join('|'); n = t === was && !/Dump|Sys.Ch|Error/.test(t) ? n + 1 : 0; was = t; } return text(m); };
const press = (m, k) => { m.press(k, 26); return rest(m); }, hold = (m, k, ms = 3000) => { const n = 1 << (13 - Math.floor(k / 6)); m.keys[k % 6] |= n; m.run(ms * MS); m.keys[k % 6] &= ~n; return rest(m); };
const NEXT = 52, UP = 54, DOWN = 48, plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9+/&'.-]/g, '');
/** What the unit fills in itself: the tempo (it keeps its own), the effect of the zone selected, SW as Rotary speed. */
const own = (d) => (i) => i < 2 || i === 34 || i === 35 || (i === 59 && d[58] === 2);
const CHECKS = {};
export const check = (...names) => { for (const n of names) CHECKS[n](); };

CHECKS.setups = () => test('mp6: setups go in byte for byte; wrong ones change nothing', opt, () => {
  const m = fresh(), r = dice(7); let d;
  for (let i = 0; i < 6; i++) { d = any(setup, r); send(m, setup.sendAll.build(d, ctx())); same(now(m), d, `setup ${i}`, own(d)); }
  const was = now(m), good = setup.toSyx(any(setup, r), ctx()); for (const [at, v] of [[1, 0x41], [2, 3], [3, 0x30], [5, 0x33]]) { const x = good.slice(); x[at] = v; send(m, [x], 400); same(now(m), was, `byte ${at} = ${v}`); } send(m, [[...good.slice(0, 300), 0xf7]], 400); same(now(m), was, 'cut');
  rest(m); send(m, [good]); same(now(m), setup.fromSyx([good]), 'and the right one', own(good.slice(6)));
});

CHECKS.sounds = () => test('mp6: the place chosen plays its sound, also from a setup with MIDI OUT only', opt, () => {
  const m = fresh(), c = ctx(), outer = setup.init(); writeParam(outer, by(setup, 'z1.mode'), 2);
  for (const i of [0, 4, 11, 18, 37, 42, 43, 82, 83, 90, 133, 134, 187, 204, 207, 252, 253, 254, 255]) { send(m, sound.slots.recall(i >> 5, i & 31, c), 80); const t = F.PANEL.mp6[i], b = now(m); assert.equal(b[84] * 128 + b[85], t, `place ${i}`); if (i % 3 === 0) assert.equal(rest(m)[0].slice(1).trim(), F.toneName('mp6', t)); }
  send(m, [setup.toSyx(outer, c)]); send(m, sound.slots.recall(0, 5, c)); assert.equal(now(m)[85], 5, 'after MIDI OUT only');
});
CHECKS.wheels = () => test('mp6: the drawbars open after Send, and close with another sound', opt, () => {
  const m = fresh(), c = ctx();
  for (const [from, to] of [[4, 84], [84, 5], [32, 95]]) { for (const t of [from, to]) { const d = setup.init(); writeParam(d, by(setup, 'z1.tone'), t); for (let i = 1; i < 10; i++) writeParam(d, by(setup, `z1.bar${i}`), i - 1); send(m, setup.sendAll.build(d, c)); same(now(m), d, `${from} to ${to}`, own(d)); } const got = upTo(4).map(() => press(m, NEXT)[1]).join('|'); assert.equal(/Regist/.test(got), to > 83, got); }
  // a dump alone does not start the tone wheels: why the sound is chosen first
  const w = fresh(), d = setup.init(); writeParam(d, by(setup, 'z1.tone'), 84); send(w, [setup.toSyx(d, c)]); rest(w); assert.doesNotMatch(upTo(4).map(() => press(w, NEXT)[1]).join('|'), /Regist/);
});

const show = (k, d) => { const p = look(by(setup, k), d), v = readParam(d, p); return p.options ? p.options.find((o) => o[0] === v)[1] : p.format ? p.format(v) : String(v); };
const WORD = { 'On, wide': 'On_W', 'Piano, wide': 'Piano_W', 'Pure major': 'Pure Maj', 'Pure minor': 'Pure min', Pythagorean: 'Pythagor', Werckmeister: 'Werkmeis', Kirnberger: 'Kirnberg', Highest: 'Hi', Lowest: 'Lo', Sostenuto: 'Sost', 'SW button': 'SW', Aftertouch: 'AFT', 'Rotary slow / fast': 'RTR', 'Amp simulator': 'AMP', 'Internal sound': 'Int', 'MIDI OUT': 'Ext' };
const CC = { 1: 'MOD', 7: 'VOL', 10: 'PAN', 11: 'EXP', 64: 'HLD', 66: 'SST', 67: 'SFT' };
const INSIDE = [['Zone Mode', 'mode'], ['Damper Reso', 'damperReso'], ['String Reso', 'stringReso'], ['KeyOffEffect', 'keyOff'], ['KeyOffNoise', 'keyOff'], ['KeyOffDelay', 'keyOffDelay'], ['Voicing', 'voicing'], ['Percussion', 'perc'], ['PercsLevel', 'percLevel'], ['PercsDecay', 'percDecay'], ['PercsHarmo', 'percHarm'], ['KeyClick', 'click'], ['EFXTyp', 'effectType'], ['after EFXTyp', 'effectDepth'], ['AMP Simu', 'ampOn'], ['AMP Drive', 'ampDrive'], ['AMP Level', 'ampLevel'], ['AMP EQ Lo', 'ampLow'], ['AMP EQ Hi', 'ampHigh'],
  ['Dynamics', 'velComp'], ['Solo Mode', 'soloMode'], ['Damper', 'damper'], ['Foot SW', 'footSwitch'], ['Exp Pedal', 'expression'], ['Modulation', 'modulation'], ['Bender', 'bender'], ['Bendr Rng', 'bendRange'], ['K.Range Hi', 'high'], ['K.Range Lo', 'low'], ['Vel SW val', 'velValue'], ['Zone Trans', 'transpose'], ['Volume', 'volume'], ['Pan', 'pan'], ['Fine Tune', 'fine']];
const OUTSIDE = [['TrsChannel', 'channel'], ['Program', 'program'], ['Keyboard', 'keyboard'], ['Dynamics', 'velComp'], ['Solo Mode', 'soloMode'], ['Damper', 'damper'], ['Foot SW', 'footSwitch'], ['Exp Pedal', 'expression'], ['Modulation', 'modulation'], ['Bender', 'bender'], ['Bendr Rng', 'bendRange'], ['K.Range Hi', 'high'], ['K.Range Lo', 'low'], ['Zone Trans', 'transpose'], ['Volume', 'volume'], ['Pan', 'pan'], ['Fine Tune', 'fine']];
const COMMON = [['Strtch', 'stretch'], ['Tempr', 'temperament'], ['TemprKey', 'temperKey'], ['FootSW CC', 'footCC'], ['ExpPdl CC', 'expCC'], ['M.WheelCC', 'wheelCC'], ['Left Pedal', 'leftPedal'], ['Master Vol', 'volume']];
/** Every page of the edit menu against the settings of the editor. */
const pages = (name, tone, mode, seed) => test(`mp6: the unit shows what the editor shows: ${name}`, opt, () => {
  const m = fresh(), r = dice(seed), d = any(setup, r), out = mode === 2, set = (k, v) => writeParam(d, by(setup, k), v); set('selected', 0); set('swOn', 0); set('z1.on', 1); set('z1.mode', mode); if (!out) set('z1.tone', tone); const pre = `z1.${out ? 'out.' : ''}`; set(`${pre}solo`, 1); if (!out) { set('z1.effectOn', 1); set('z1.ampOn', 1); } if (out) for (const k of ['sendProgram', 'sendBank', 'keyboard']) set(`z1.out.${k}`, 1);
  if (tone === 84) { set('z1.perc', 1); set('z1.percHarm', 0); }
  set('temperament', 1); set(`${pre}velType`, 1); if (!out && !look(by(setup, 'z1.keyOff'), d).hidden) set('z1.keyOff', 5); // the switches that others hang on
  send(m, setup.sendAll.build(d, ctx())); rest(m); const seen = new Map(); let firstPage = '';
  for (let i = 0; i < 55; i++) { const t = press(m, NEXT)[1], at = t.indexOf('='); if (at < 0) continue; const n = t.slice(0, at).trim(); if (n === firstPage && seen.size > 6) break; firstPage ||= n; if (!seen.has(n)) seen.set(n, t.slice(at + 1).trim()); }
  let count = 0; const missing = [];
  for (const [page, key] of [...(out ? OUTSIDE.map(([p, k]) => [p, `z1.out.${k}`]) : INSIDE.map(([p, k]) => [p, `z1.${k}`])), ...COMMON]) {
    const p = look(by(setup, key), d); if (p.hidden) { assert.ok(/\.(perc|percLevel|percDecay|percHarm|click|damperReso|stringReso|voicing|keyOff|keyOffDelay)$/.test(key) || (tone === 84 && /\.(velComp|solo|soloMode|modulation|bender|bendRange|pan)$/.test(key)), `${key} is hidden: only what the sort of sound decides may be`); continue; } const all = [...seen.keys()], n = page === 'after EFXTyp' ? all[all.indexOf('EFXTyp') + 1] : all.find((x) => x === page) ?? all.find((x) => x.startsWith(page)); if (!n) { missing.push(page); continue; }
    let want = show(key, d); want = WORD[want] ?? want; const cc = /^CC (\d+)/.exec(want); if (cc) want = CC[cc[1]] ?? cc[1]; if (key.endsWith('.effectType')) want = want.replace(/^\d+ /, ''); if (key === 'z1.damper' && want === 'Normal') want = 'Norm'; if (want === '0' && /Reso|keyOff$|click/i.test(key)) want = 'Off'; if (/percHarm/.test(key)) want = want.slice(0, 3); if (/percLevel/.test(key) && want === 'Normal') want = 'Norm';
    assert.equal(plain(seen.get(n).replace(/^0+(?=\d)/, '')).slice(0, 8), plain(want).slice(0, 8), `${page} (${key}): ${seen.get(n)} / ${want}`); count++;
  }
  assert.deepEqual(missing.filter((p) => !(/^Key/.test(p))), [], [...seen.keys()].join(', ')); assert.ok(count > (out ? 18 : 24), `${count} values`);
});
CHECKS.piano = () => pages('piano', 4, 1, 3); CHECKS.epiano = () => pages('electric piano', 32, 1, 11); CHECKS.organ = () => pages('tone wheels', 84, 1, 5); CHECKS.drawbar = () => pages('drawbar organ', 66, 1, 8); CHECKS.outside = () => pages('MIDI OUT', 0, 2, 9);

CHECKS.names = () => test('mp6: effects and reverbs by their names on the display', opt, () => {
  const m = fresh(), list = (button, key, n = 99) => { const d = setup.init(), p = by(setup, key), opts = p.options.slice(0, n); writeParam(d, p, opts[0][0]); writeParam(d, by(setup, 'z1.effectOn'), 1); d[84 + 6 + 10] = 1; send(m, [setup.toSyx(d, ctx())]); rest(m); let t = hold(m, button); opts.forEach(([v, n2], i) => { if (i) t = press(m, UP); const x = /(\d+): *(.*?)\s*$/.exec(t[1]); assert.ok(x, t.join('|')); assert.equal(+x[1], i + 1); assert.equal(plain(x[2]), plain(n2.replace(/^\d+ /, '')).replace('sequencer', 'seq').replace('amplifier', 'amp'), t[1]); assert.equal(readParam(now(m), p), v); }); press(m, 49); };
  list(50, 'z1.effectType'); list(51, 'reverbType');
});
CHECKS.beats = () => test('mp6: the beats of the metronome by their names on the display', opt, () => {
  const m = fresh();
  const d = setup.init(); writeParam(d, by(setup, 'pattern'), 90); send(m, [setup.toSyx(d, ctx())]); rest(m); press(m, 21); press(m, NEXT); for (let i = 91; i < 110; i++) assert.equal(plain(press(m, UP)[1]), plain(F.PATTERNS[i])); assert.equal(plain(press(m, UP)[1]), '1/4'); assert.equal(now(m)[79], 0);
});

// ------------------------------------------------------------------ the unit's own routines for its files
const BUFFER = 0x7e3524, SAVE = { 0: 0xc0a2326, 2: 0xc0a2388, 3: 0xc0a2278, 4: 0xc0a2472, 5: 0xc0a24f4, 6: 0xc0a25e2 }, LOAD = { 0: 0xc0a2808, 2: 0xc0a28d8, 3: 0xc0a26c2, 4: 0xc0a2ac2, 5: 0xc0a2bb8, 6: 0xc0a2d34 };
/** Runs one routine of the program on the stack that is in use, with interrupts off; its answer. */
function call(m, at) { const c = m.cpu, end = 0xc040000; c.sleeping = false; c.pc = at; c.pr = end; c.sr |= 0xf0; c.r[15] = (c.r[15] - 0x400) | 0; let done = false; m.breaks.set(end, () => { done = true; c.pc = end; return 'skip'; }); m.run(4e9, () => done); m.breaks.delete(end); assert.ok(done, 'the routine ends'); return c.r[2] | 0; }
/** Where the program keeps its working copies: setups in blocks of 80, 80 and 96, sounds in two of 128. */
const setupAt = (i) => 0x7a5878 + Math.min(2, Math.floor(i / 80)) * 0x10000 + (i - Math.min(2, Math.floor(i / 80)) * 80) * 528, soundAt = (i) => 0x7afd78 + (i >> 7) * 0x10000 + (i & 127) * 76;
CHECKS.files = () => test('mp6: the unit takes the files made here, and its own files are read here', opt, () => {
  const r = dice(5), setups = upTo(256).map((i) => { const d = i % 9 ? setup.init() : any(setup, r); F.putName(d, `N ${i}`); d[80] = i; return d; }), sounds = upTo(256).map((i) => { const d = i % 9 ? sound.init() : any(sound, r); return d; });
  let m = fresh(); const give = (b) => m.ram.set(b, BUFFER);
  give(writeFile6(3, setups)); assert.equal(call(m, LOAD[3]), 0); setups.forEach((d, i) => same(m.ram.slice(setupAt(i), setupAt(i) + 528), d, `setup ${i}`));
  m = fresh(); give(writeFile6(6, [setups[9]])); for (const i of [21, 100, 250]) { m.ram.set([0, i], 0x7d95a0); assert.equal(call(m, LOAD[6]), 0); same(m.ram.slice(setupAt(i), setupAt(i) + 528), setups[9], 'one setup'); }
  m = fresh(); give(writeFile6(2, sounds)); assert.equal(call(m, LOAD[2]), 0); sounds.forEach((d, i) => same(m.ram.slice(soundAt(i), soundAt(i) + 76), d, `sound ${i}`));
  const one = P.soundAsSetup(sounds[9], 'mp6'); m = fresh(); give(writeFile6(5, [one])); for (const i of [30, 200]) { m.ram.set([0, i], 0x7d959e); assert.equal(call(m, LOAD[5]), 0); same(m.ram.slice(soundAt(i), soundAt(i) + 76), sounds[9], 'one sound'); }
  m = fresh(); give(writeFile6(0, [setups[9]])); assert.equal(call(m, LOAD[0]), 0); same(now(m), setups[9], 'the setup that plays', own(setups[9]));
  m = fresh(); const bad = writeFile6(6, [setups[9]]); bad[9] = 0x37; give(bad); assert.notEqual(call(m, LOAD[6]), 0, 'a file of another model');
  for (const what of [0, 2, 3, 4, 5, 6]) {
    m = fresh(); const cur = now(m); m.ram.fill(0, BUFFER, BUFFER + 0x31000); call(m, SAVE[what]); const file = Uint8Array.from(m.ram.slice(BUFFER, BUFFER + 0x30010)), got = readFile6(what === 0 || what > 4 ? file.slice(0, 544) : file); assert.equal(got?.what, what, `file .km${what}`);
    same(writeFile6(what, [cur]).slice(0, 16), file.slice(0, 16), 'its first bytes'); if (what === 0) same(got.setups[0], cur, 'the setup that plays'); if (what === 6) same(got.setups[0], m.ram.slice(setupAt(0), setupAt(0) + 528), 'the first setup', (i, v) => (i === 1 && !v) || (i > 77 && i < 81 && v === 127));
    if (what === 5) same(got.sounds[0], m.ram.slice(soundAt(0), soundAt(0) + 76), 'the first sound', (i) => i === 30); /* the volume is the fader's */ if (what === 3) { assert.equal(got.setups.length, 256); assert.match(F.nameOf(got.setups[0]), /\S/); assert.match(F.nameOf(got.setups[255]), /\S/); }
    if (what === 2 || what === 4) { assert.equal(got.sounds.length, 256); got.sounds.forEach((x, i) => { assert.equal(x[0], 2, `sound ${i}`); }); }
  }
});

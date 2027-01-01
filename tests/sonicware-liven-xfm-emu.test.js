// Sonicware Liven XFM against its own system 3.0.46 in an emulator: re/sonicware/c6x (skipped without it). What this editor sends goes in at
// the unit's MIDI IN; the unit's memory is read after it. Its panel: sonicware-liven-xfm-steps-emu, -play-emu and -names-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { demoSounds } from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as P from '../js/devices/defs/sonicware-liven-xfm-params.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

const at = new URL('../re/sonicware/c6x/xf.mjs', import.meta.url), skip = !fs.existsSync(at) || !fs.existsSync(new URL('../re/sonicware/liven/LIVEN_XFM_SYSTEM_3_0_46.bin', import.meta.url));
const [SOUND, BANK, PATTERN, LIVE] = def.objects, ctx = { channel: 0 }, eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const EDITED = 0xc0fdaa34, MENU = 0xc0fdb8a8, KNOBS = 0xc0fda798, par = (o, k) => o.params.find((p) => p.key === k);

test('Liven XFM: its own system takes our sounds, banks, patterns and controllers, and we read what it sends', { skip, timeout: 600000 }, async () => {
  const { xfm } = await import(at), { send } = await import(new URL('./xf3.mjs', at)), C = xfm({ audio: 22 }); for (let i = 0; i < 38; i++) C.go(1e7); // its start takes about a second
  const put = (list, n = 2e6) => { for (const m of list) { C.uart.u0.rx.push(...m); C.go(n); } C.go(5e6); }, edited = () => C.bytes(EDITED, D.PARAMS).slice();
  const raw = () => { const n = C.call(0xc1046970, [2]) >>> 0, z = C.call(0xc104694c, [2]) >>> 0; return Uint8Array.from(C.bytes(z, n)); }, block = () => D.decodePattern(raw());
  const split = (t) => { const o = []; let i = 0; while (i < t.length) { const e = t.indexOf(0xf7, i); o.push(Uint8Array.from(t.slice(i, e + 1))); i = e + 1; } return o; };
  // controllers, in the normal mode
  const start = block(), d = LIVE.init(); assert.ok(D.isPattern(raw())); const own = P.initPattern(); D.setPatternName(own, D.patternName(start)); eq(own, start, 'our empty pattern is the unit\'s');
  const table = [['t1.filter', 't1.filter', 9], ['t2.lfo', 't2.lfo', 7], ['t3.octave', 't3.octave', 6], ['t4.transpose', 't4.transpose', 24], ['t1.voice', 't1.voice', 3], ['t2.sweep', 't2.sweep', 2], ['t2.curve', 't2.curve', 2], ['t3.random', 't3.random', 5], ['fx', 'fx', 12], ['mode', 'mode', 2]];
  for (const [cc, key, n] of table) for (const i of [n, 1]) { const o = LIVE.params.find((p) => p.key === cc), list = M(o); change(LIVE, o, list[i][0], d, ctx, (m) => C.uart.u0.rx.push(...m)); C.go(4e6); const q = par(PATTERN, key), v = readParam(block(), q); assert.equal(q.options.findIndex(([x]) => x === v), i, `${cc} ${i}`); }
  for (const [cc, key, v] of [['level', 'level', 99], ['linein', 'linein', 40], ['t1.delay', 't1.delay', 77], ['speed', 'speed', 71], ['amount', 'amount', 22]]) { change(LIVE, par(LIVE, cc), v, d, ctx, (m) => C.uart.u0.rx.push(...m)); C.go(4e6); assert.equal(readParam(block(), par(PATTERN, key)), v, cc); }
  put([[0xb0, 37, 14]]); for (const [k, n] of [['t1.cutoff', 4], ['t1.fdepth', 5], ['t1.ftime', 6], ['t1.rate', 7], ['t1.lpitch', 8], ['t1.lfilter', 9], ['t1.gate', 10]]) for (const v of [90, 21]) { change(LIVE, par(LIVE, k), v, d, ctx, (m) => C.uart.u0.rx.push(...m)); C.go(1e7); assert.equal(C.r8(KNOBS + 12 * n), v, k); }
  change(LIVE, par(LIVE, 't4.mute'), 127, d, ctx, (m) => C.uart.u0.rx.push(...m)); C.go(4e6); assert.equal(readParam(block(), par(PATTERN, 't4.mute')), 1);
  // a pattern
  const p = block(); D.setPatternName(p, 'T.EST'); for (const [k, v] of [['tempo', 1405], ['t1.octave', -2], ['t4.transpose', -7]]) writeParam(p, par(PATTERN, k), v); put(PATTERN.toSyx(p), 2.5e6); eq(block(), p, 'pattern');
  // a sound: left out in the normal mode, taken in the sound editing mode, whole with each change
  const was = edited(), s = demoSounds()[0]; put(SOUND.toSyx(s)); eq(edited(), was, 'normal mode'); C.w32(MENU, C.call(0xc104afd0, []) >>> 0); put(SOUND.toSyx(s)); eq(edited(), s.subarray(0, D.PARAMS), 'sound');
  for (const [k, v] of [['op3.level', 88], ['op2.fb', -125], ['op4.ratio', 1234], ['algorithm', 9]]) { const out = []; change(SOUND, par(SOUND, k), v, s, ctx, (m) => out.push(m)); put(out, 1e6); eq(edited(), s.subarray(0, D.PARAMS), k); }
  const cut = SOUND.toSyx(demoSounds()[1]).slice(0, 2); put([...cut, ...SOUND.toSyx(demoSounds()[2])], 1e6); eq(edited(), demoSounds()[2].subarray(0, D.PARAMS), 'after a cut transfer');
  // a bank, in the sound editing mode: the unit has it whole and asks to save it
  const b = demoSounds().reduce((x, y, i) => D.putSound(x, i, y), D.initBank()); let asked = false, got = null; C.hooks.set(0xc104d30c, () => { got = C.bytes(C.R[4] >>> 0, D.encodeBank(b).length).slice(); return 'go'; }); C.hooks.set(0xc1036f80, () => { asked = true; return 'go'; }); put(BANK.toSyx(b)); assert.ok(asked, 'SAVE'); eq(got, D.encodeBank(b), 'bank');
  // what it sends
  const u = xfm({ audio: 22 }); u.go(6e7); const snd = split(send(u, 0)); eq(D.frames(0, D.transfers(snd)[0].data).flatMap((m) => [...m]), snd.flatMap((m) => [...m])); assert.equal(SOUND.fromSyx(snd).length, D.SOUND);
  const bnk = split(send(u, 1)); eq(BANK.toSyx(BANK.fromSyx(bnk)).flatMap((m) => [...m]), bnk.flatMap((m) => [...m])); assert.equal(D.bankName(BANK.fromSyx(bnk)), 'BK01');
});
/** The unit's own steps of a list, without the "?". */
const M = (p) => p.dynamic(LIVE.init()).options.slice(1);

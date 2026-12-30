// Numa Organ: the editor's messages in the simulated unit and, where the update file is here, in the unit's own panel program 3.5
// (tools/studiologic/numaorg_emu.mjs): its memory, what it tells its sound processor, what it sends itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import organ, { toMessage, fromMessage } from '../js/devices/defs/studiologic-numa-organ.js';

const T = organ._test, { R, P, UNIT } = T, [preset, unit] = organ.objects;
const TOOL = new URL('../tools/studiologic/numaorg_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = !tool?.FILE && 'the update file is not here';
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
const get = (d, p) => (p.get ? p.get(d) : d[p.offset]), put = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
const random = () => { const d = T.init(); for (const p of P) put(d, p, p.min + rnd(p.max - p.min + 1)); return d; };
const split = (b) => { const out = []; for (let i = 0; i < b.length;) { const k = b[i] & 0xf0, n = k === 0xf0 ? b.indexOf(0xf7, i) - i + 1 : k === 0xc0 ? 2 : 3; out.push(b.slice(i, i + n)); i += n; } return out; };
const LIVE = P.filter((p) => p.msgs), STORED = P.filter((p) => !p.msgs).map((p) => p.key);

test('the message of a preset: there and back, damaged ones are refused', () => {
  for (let n = 0; n < 50; n++) { const d = random(), m = toMessage(n % 11, d), p = fromMessage(m); assert.equal(m.length, 46); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.equal(p.n, n % 11); assert.deepEqual([...p.data], [...d]); assert.deepEqual([...T.check(p.data)], [...d]); }
  const m = toMessage(3, T.init()); for (const bad of [m.slice(0, 40), m.with(20, m[20] ^ 1), m.with(6, 11)]) { assert.equal(fromMessage(bad), null); assert.ok(organ.neverSend(bad)); }
  assert.equal(organ.neverSend(m), null); assert.ok(organ.neverSend([0xb0, 84, 1])); assert.equal(organ.neverSend([0xb0, 12, 1]), null);
  assert.equal(organ.libraryItems([m, [0xf0, 0x7e, 0xf7]])[0].label, 'Preset 4'); assert.match(organ.describe(m), /preset 4: 888000000 \/ 888000000/); assert.match(organ.sendQuestion([m]), /preset 4/);
});
test('live controls and store in the simulated unit', () => {
  const sim = organ.simulate(), d = random(); preset.sendAll.build(d).forEach((m) => sim.handle(m)); for (const p of LIVE) assert.equal(get(sim.state.sound, p), get(d, p), p.key);
  for (let n = 0; n < 300; n++) { const p = LIVE[rnd(LIVE.length)]; put(d, p, p.min + rnd(p.max - p.min + 1)); preset.sendParam(p, 0, d).forEach((m) => { assert.equal(organ.neverSend(m), null); sim.handle(m); }); assert.equal(get(sim.state.sound, p), get(d, p), p.key); }
  preset.slots.store(0, 7, {}, d).forEach((m) => sim.handle(m)); assert.deepEqual([...sim.state.bank[7]], [...d]);
  assert.deepEqual(STORED, ['rotary', 'splitOn', 'point', 'octUp', 'pedalLower']); for (const k of STORED) assert.deepEqual(preset.sendParam(P.find((p) => p.key === k), 1, d), []);
  for (const p of UNIT) { unit.sendParam(p, 64).forEach((m) => { assert.equal(organ.neverSend(m), null); sim.handle(m); }); assert.equal(sim.state.unit[p.key], 64); }
});
test('Get from device takes the dump of the panel, and the list then knows all presets', async () => {
  const sim = organ.simulate(), on = new Set(), transport = { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, emit: (_t, m) => [...on].forEach((f) => f(m)) }, data = {}, api = { g: { transport, ctx: { data } }, ctx: { data } };
  assert.equal(preset.slots.names(0, api.ctx), null); const d = await preset.fetch(api); assert.deepEqual([...d], [...sim.state.bank[0]]);
  assert.equal(preset.slots.names(0, api.ctx).filter(Boolean).length, 11); assert.deepEqual([...await preset.slots.fetch(api, 0, 10)], [...sim.state.bank[10]]); assert.equal(on.size, 0);
});
test('translators: there and back, and from another instrument', () => {
  const by = (k) => P.find((p) => p.key === k), d = random(), c = preset.toCommon(d); assert.deepEqual([...preset.fromCommon(c, null).data], [...d]);
  const e = T.init(); for (let i = 0; i < 9; i++) e[i] = rnd(128); put(e, by('vibUpper'), 1); put(e, by('vibType'), 1); e[R.reverb] = 40; e[R.drive] = 9;
  const b = preset.fromCommon({ ...preset.toCommon(e), extra: {} }, null).data; assert.deepEqual([...b.slice(0, 9)], [...e.slice(0, 9)]); assert.equal(b[R.vibrato], e[R.vibrato]); assert.deepEqual([b[R.reverb], b[R.drive], b[R.rotary]], [40, 9, 1]);
  const s = preset.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ on: true, wave: 'saw', coarse: 0, level: 1 }], filter: { cutoff: 0.5 } }, null); assert.equal(s.data[2], 127); assert.match(s.report.dropped.join(), /filter/);
});

test('OS 3.5: a preset is stored only in the transfer mode, is sent back byte for byte, and gives the state that the panel stores', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaOrgan(); u.boot(); u.take(); const list = Array.from({ length: 11 }, random);
  u.receive(toMessage(2, list[2])); assert.equal(u.writes.length, 0, 'not in the mode: ignored'); assert.equal(u.mode(), 1);
  u.dinReceive(toMessage(2, list[2])); assert.equal(u.writes.length, 0, 'the MIDI socket: ignored');
  const bad = toMessage(2, list[2]); bad[44] ^= 1; u.receive(bad); assert.equal(u.writes.length, 0, 'wrong sum: ignored');
  list.forEach((d, n) => { u.receive(toMessage(n, d)); assert.deepEqual(u.writes.at(-1), [32 * n, 32]); assert.deepEqual([...u.memory.slice(32 * n, 32 * n + 32)], [...d]); }); u.take();
  u.click(5); const dump = []; for (let i = 0; i < 2900; i += 100) { u.loop(100); dump.push(...u.take().midi); }
  const got = split(dump).map((m) => fromMessage(m)); assert.deepEqual(got.map((p) => p?.n), list.map((_, i) => i)); got.forEach((p, i) => assert.deepEqual([...p.data], [...list[i]]));
  assert.equal(u.mode(), 0); u.receive(toMessage(2, list[3])); assert.deepEqual([...u.memory.slice(64, 96)], [...list[2]]);
  // chosen on the panel, then stored in another place: the same settings (the vibrato type stored is the position of the switch, so it is set the same)
  list.forEach((d) => { u.memory.set(d, 0); u.recall(0); u.press(d[R.vibrato] & 63); u.store(1); assert.deepEqual([...u.memory.slice(32, 64)], [...d]); });
});
test('OS 3.5: the live messages are what the unit tells its sound processor for the same preset; both inputs pass them on', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaOrgan(); u.boot();
  const last = (l) => { const s = {}; for (const m of l) if (m[0] === 0xc0) s.pc = m[1]; else if ((m[0] & 0xf0) === 0xb0 && m[1] !== 123) s[`${m[0] & 15}:${m[1]}`] = m[2]; return s; };
  for (let n = 0; n < 12; n++) {
    const d = random(); u.memory.set(d, 0); u.take(); u.recall(0); const dsp = split(u.take().dsp), msgs = T.live(d); assert.deepEqual(last(msgs), last(dsp));
    assert.deepEqual(dsp.filter((m) => m[0] === 0xf0).at(-1), [0xf0, 0x7f, 0x7f, 0x10, 1, d[R.rotary], 0xf7]);
    for (const how of ['receive', 'dinReceive']) { u.take(); msgs.forEach((m) => u[how](m)); assert.deepEqual(split(u.take().dsp), msgs, how); }
  }
});
test('OS 3.5: buttons and knobs of the panel send the values of the editor; the page follows drawbars and volume', { skip, timeout: 280000 }, () => {
  const u = new tool.NumaOrgan(); u.boot(); const d = T.init(), by = (k) => P.find((p) => p.key === k), dsp = () => split(u.take().dsp), set = (k, v) => { put(d, by(k), v); return by(k).msgs(d); }; u.take();
  for (const [k, code] of [['percOn', 0x34], ['percSoft', 0x35], ['percFast', 0x36], ['percThird', 0x37], ['vibUpper', 7], ['vibLower', 6]]) { u.click(code); const a = dsp(); u.click(code); const b = dsp(), on = [set(k, 0), set(k, 1)].map(String); assert.deepEqual([String(a), String(b)].sort(), on.sort(), k); }
  T.VIBRATO.forEach(([code, t], i) => { u.click(code); assert.deepEqual(dsp()[0], set('vibType', i)[0], t); });
  for (const [k, n] of [['reverb', 9], ['drive', 10], ['click', 11], ['leakage', 12]]) { u.knob(n, 700); const m = dsp().at(-1); assert.deepEqual(m, set(k, m[2])[0]); }
  for (const [k, n] of [['bass', 13], ['treble', 14], ['level', 15]]) { u.knob(n, 700); const m = dsp().at(-1); assert.deepEqual([m], unit.sendParam(UNIT.find((p) => p.key === k), m[2])); }
  // FATAR DYNAMIC TOUCH: lit, blinking, off
  for (const on of [true, true, false]) {
    u.click(0x33); u.take();
    for (const [target, code, at, bars] of [['upper', 0x25, R.upper, 9], ['lower', 0x24, R.lower, 9], ['pedal', 0x26, R.pedal, 2]]) {
      u.click(code); u.take();
      for (let i = 0; i < bars; i++) {
        u.knob(i, 1000 - 60 * i); u.knob(i, 300 + 60 * i); const { midi, dsp: all } = u.take(), v = split(all).at(-1)[2]; if (!on) { assert.equal(midi.length, 0); continue; }
        const got = split(midi).reduce((s, m) => preset.receive(m, s) ?? s, T.init()); assert.equal(got[at + i], v, `${target} ${i}`);
      }
    }
    u.knob(15, 900); u.knob(15, 500); const { midi } = u.take(); assert.equal(!!midi.length, on); if (on) assert.equal(unit.receive(split(midi).at(-1), T.initUnit())[1], midi.at(-1));
  }
  // the tune mode: drawbar 1 goes down to the lowest value, drawbar 2 up to the highest
  assert.equal(u.mode(), 1); u.take(); const far = (n) => { for (let i = 0; i < 5; i++) u.knob(n, 1023); }; far(0); assert.deepEqual(dsp().at(-1), unit.sendParam(UNIT[5], 1)[0]); far(1); assert.deepEqual(dsp().at(-1), unit.sendParam(UNIT[5], 127)[0]);
});

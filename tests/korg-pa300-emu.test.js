// Korg Pa300: the editor's own effect and scale messages, taken by the unit's own program (tools/korg/pa/pa300, its receiver, effects module
// and scale code; only the audio chip's driver is replaced). Skips without the program, which stays on this computer, or without Python and unicorn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { change } from './helpers/app-order.js';
import { step } from './helpers/random.js';
import { paramRange } from '../js/core/model/memmap.js';
import * as C from '../js/devices/defs/korg-pa-codec.js';
import { putBits } from '../js/devices/defs/korg-pa-fx.js';
import { MENU } from '../js/devices/defs/korg-pa300-fx-data.js';
import def from '../js/devices/defs/korg-pa300.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), TOOL = path.join(ROOT, 'tools/korg/pa/pa300/check.py');
const above = (d) => (fs.existsSync(path.join(d, 're/korg/pa/Pa300/x/omega_sys/OPOS')) ? true : path.dirname(d) === d ? false : above(path.dirname(d)));
const ready = fs.existsSync(TOOL) && above(ROOT) && spawnSync('python', ['-c', 'import unicorn'], { stdio: 'ignore' }).status === 0;
const { _test: T } = def, fx = def.objects.find((o) => o.key === 'effects'), tuning = def.objects.find((o) => o.key === 'tuning'), ctx = () => ({ channel: 0, deviceId: 0, names: {} });
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** The bytes of an effect without the bits that no setting shows: the unit works them out itself (a helper bit beside some sources). */
const shown = (n, data) => { const d = Uint8Array.from(data), m = new Uint8Array(C.BYTES); for (const s of T.E.settings(n)) putBits(m, 0, s, -1); return hex(d.map((b, i) => b & m[i])); };
/** What the unit holds of the four effects, as the page has it. */
const held = (d) => T.SLOTS.map(([, slot], k) => { const r = T.record(d, k); return [r.number, slot ? r.send : null, r.track, shown(r.number, r.data)]; });
const run = (messages) => { const r = spawnSync('python', ['-X', 'utf8', TOOL], { input: JSON.stringify(messages.map((m) => Array.from(m))), encoding: 'utf8', maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr?.slice(-1500)); return JSON.parse(r.stdout); };
const got = (s) => s.fx.map(([n, send, track, data], k) => [n, T.SLOTS[k][1] ? send : null, track, shown(n, data.match(/../g)?.map((x) => parseInt(x, 16)) ?? [])]);

test('the program of the Pa300 takes every message of Effects and Tuning as meant', { skip: !ready }, () => {
  let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
  const messages = [], checks = [], d = fx.init(), P = Object.fromEntries(fx.params.map((p) => [p.key, p]));
  const say = (m, check) => { messages.push(m); checks.push(check); };
  const page = () => { const want = held(d); return (s, i) => assert.deepEqual(got(s), want, `message ${i}`); };
  fx.sendAll.build(d, ctx()).forEach((m, i, l) => say(m, i === l.length - 1 ? page() : () => {}));
  const set = (p, v) => change(fx, p, v, d, ctx(), (m) => say(m, page()));
  MENU.forEach((n, i) => { // every effect: its start, then settings at random
    const key = n >= 154 && n !== 189 ? ['a2', 'b2'][i % 2] : ['a1', 'a2', 'b1', 'b2'][i % 4]; set(P[`${key}type`], n);
    for (let k = 0; k < 6; k++) { const p = P[`${key}set${1 + rnd(Math.max(1, T.E.settings(n).length))}`], v = { ...p, ...p.dynamic(d) }; if (v.hidden) continue; const { min, max } = paramRange(v); set(p, k === 0 ? min : k === 1 ? max : min + rnd(max - min + 1)); }
  });
  for (const key of ['a1', 'a2', 'b1', 'b2']) for (const [v] of P[`${key}track`].options) set(P[`${key}track`], v);
  for (const v of [1, 64, 127, 0]) { set(P.a2send, v); set(P.b2send, v); }
  // wrong headers are ignored: model, group, version, block, slot; Send all brings everything back
  const good = Array.from(T.effectOf(fx.init(), 0)), data = C.open(good), x = (i, v) => { const m = good.slice(); m[i] = v; return m; }, y = (i, v) => { const q = data.slice(); q[i] = v; return C.wrap(q); };
  for (const m of [x(3, 0x50), x(1, 0x41), x(4, 0x42), y(1, 1), y(2, 2), y(3, 2)]) say(m, page());
  def.objects.find((o) => o.key === 'effects').sendAll.build(d, ctx()).forEach((m) => say(m, page()));
  // the scale: 12 cents, C to B
  const t = tuning.init(), TP = Object.fromEntries(tuning.params.map((p) => [p.key, p])), cents = () => Array.from(t.slice(T.TUN.scale, T.TUN.scale + 12), (b) => b.toString(16).padStart(2, '0')).join(' ');
  const tune = (key, v) => change(tuning, TP[key], v, t, ctx(), (m) => { const on = t[T.TUN.on], want = cents(); say(m, (s) => { assert.equal(s.scale.length, 1); assert.equal(s.scale[0][0], on ? 'scale' : 'off'); if (on) assert.equal(s.scale[0][2].slice(0, 35), want); }); });
  tune('on', 1); for (let i = 1; i < 9; i++) tune('preset', i); for (let i = 0; i < 12; i++) { tune(`note${i}`, -99); tune(`note${i}`, 99); tune(`note${i}`, i - 6); } tune('on', 0);
  const r = run(messages); r.steps.forEach((s, i) => checks[i](s, i)); assert.ok(messages.length > 800, String(messages.length));
  // the identity answer of the program is the one that this editor knows
  const id = r.identity[0].split(' ').map((b) => parseInt(b, 16)); assert.ok(def.identity(id), r.identity[0]); assert.deepEqual(id.slice(0, 10), T.IDENTITY.slice(0, 10));
});

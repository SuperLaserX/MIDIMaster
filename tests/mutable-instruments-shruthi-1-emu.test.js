// Mutable Instruments Shruthi-1: the unit's own system (1.02) in an emulator takes and gives what the editor writes: every value, controllers, knobs, filter boards, user wave.
// Skipped without the firmware (tools/mutable/shruthi.mjs). Whole messages, F0 to F7, go into the unit's own receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, kindOf, waveBytes } from '../js/devices/defs/mutable-instruments-shruthi-1.js';
import { CONTROLS, BOARDS } from '../js/devices/defs/mutable-instruments-shruthi-1-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { skip, connect, hex, sample, valuesOf } from './helpers/mutable-instruments-shruthi-1-emu.js';

const { M, dataOf } = I, [patch, , global] = def.objects;

test('Shruthi-1: one write, one request; wrong headers, sums and lengths are ignored', { skip }, () => {
  const b = connect(), d = I.clean(sample(I.PATCH_PARAMS, I.initPatch(), 1)), was = b.patchNow();
  for (const at of [1, 2, 3, 4, 5]) { const m = M.patch(d); m[at] ^= 5; b.send(m); const q = M.askPatch(); q[at] ^= 5; b.sent = []; b.send(q); b.u.ms(250); b.take(); assert.ok(!b.sent.some((x) => Array.isArray(x) && kindOf(x) === 1), `header ${at}`); }
  const bad = M.patch(d); bad[bad.length - 2] ^= 1; b.send(bad); b.send([...M.patch(d).slice(0, -5), 0xf7]); assert.equal(hex(b.patchNow()), hex(was));
  b.send(M.patch(d)); assert.equal(hex(b.patchNow()), hex(d), 'the patch goes in and comes back');
  const old = M.patch(was); old.splice(1, 5, 0, 0x20, 0x77, 0, 2); b.send(old); assert.equal(hex(b.patchNow()), hex(was), 'the header of older files');
  assert.equal(b.ask(M.askVersion(), (r) => kindOf(r) === 0x0c, dataOf).join(), '1,0'); assert.equal(b.ask(M.askBanks(), (r) => kindOf(r) === 0x0b)[7], 1);
});

test('Shruthi-1: every value of a patch, one at a time, ends in the unit as in the editor', { skip }, () => {
  const b = connect(), d = Uint8Array.from(b.patchNow()), live = I.PATCH_PARAMS.filter((p) => !p.readOnly);
  b.send(M.patch(d));
  for (let k = 0; k < 9; k++) {
    for (const p of live) { const v = valuesOf(p), x = k === 0 ? v[0] : k === 1 ? v.at(-1) : v[(k * 29 + p.offset * 7 + (p.slot ?? 0) * 3) % v.length]; writeParam(d, p, x); assert.equal(readParam(d, p), x, p.key); b.all(p.send(x, b.api.ctx, d)); }
    d[76] &= 0x7f; assert.equal(hex(b.patchNow()), hex(d), `round ${k}`);
  }
  b.all(patch.nameField.send(I.clean(Object.assign(d, {})), b.api.ctx)); const named = patch.nameField.set(d, 'New name'); b.all(patch.nameField.send(named, b.api.ctx)); assert.equal(patch.name(b.patchNow()), 'New name');
});

test('Shruthi-1: every controller of the unit is understood', { skip }, () => {
  const b = connect(), d = Uint8Array.from(b.patchNow()), g = Uint8Array.from(b.settings()); let now = d, gl = g; const hear = I.listener();
  for (const v of [0, 1, 37, 64, 90, 126, 127]) {
    for (const c of CONTROLS.keys()) { if (c === 96) continue; const m = [0xb0, c, v]; b.send(m); const x = hear(m); assert.ok(x, `controller ${c}`); if (x[0] >= 142 && x[0] < 144) { gl = Uint8Array.from(gl); gl[x[0] - 142] = x[1]; } else now = patch.receive(m, now, b.api.ctx) ?? assert.fail(`controller ${c}`); }
    assert.equal(hex(b.patchNow()), hex(now), `value ${v}`); assert.equal(hex(b.settings().slice(0, 2)), hex(gl.slice(0, 2)));
  }
});

test('Shruthi-1: the unit follows: a knob of the unit reaches the editor', { skip }, () => {
  const b = connect(), g = Uint8Array.from(b.settings()); g[6] = 3; b.send(M.global(g)); let now = patch.decode(M.patch(b.patchNow())); b.sent = [];
  b.u.pots[0] = 900; b.u.ms(120); b.u.pots[0] = 300; b.u.ms(120); b.take();
  const bytes = b.sent.filter((x) => !Array.isArray(x)); assert.ok(bytes.length >= 3, 'nothing came');
  let st = 0, q = []; for (const x of bytes) { if (x & 0x80) { st = x; q = []; } else { q.push(x); if (q.length === 2) { now = patch.receive([st, ...q], now, b.api.ctx) ?? now; q = []; } } }
  assert.notEqual(now[12], I.initPatch()[12]); assert.equal(hex(b.patchNow()), hex(now));
});

test('Shruthi-1: the filter boards: the names of the settings follow the unit', { skip }, () => {
  const b = connect(), g = Uint8Array.from(b.settings()), d = Uint8Array.from(b.patchNow());
  for (let k = 0; k < 8; k++) {
    g[9] = k; b.send(M.global(g)); b.u.ms(60); const c = { ...b.api.ctx, data: { global: g }, loaded: new Set(['global']) }, cells = I.PATCH_PARAMS.filter((p) => p.dynamic);
    const shown = cells.filter((p) => !p.dynamic(d, c).hidden); assert.equal(shown.length, Object.keys(BOARDS[k]).length);
    for (const p of shown) { const q = { ...p, ...p.dynamic(d, c) }, v = valuesOf({ ...q, options: q.options }); for (const x of [v[0], v.at(-1)]) { p.set(d, x); b.all(p.send(x, c, d)); } }
    assert.equal(hex(b.patchNow().slice(84, 87)), hex(d.slice(84, 87)), `board ${k}`);
  }
});

test('Shruthi-1: the user wave lands in the memory of the oscillator as the page makes it', { skip }, () => {
  const b = connect(), frames = Array.from({ length: 8 }, (_, w) => Float32Array.from({ length: 128 }, (_, i) => Math.sin((2 * Math.PI * (w + 1) * i) / 128) * 0.9)), bytes = waveBytes({ frames });
  assert.equal(bytes.length, 1032); b.all(def.wavetables.toDevice({ frames })); assert.ok(Buffer.from(b.u.u.data).indexOf(Buffer.from(bytes)) > 0);
  const p = I.initPatch(); p[0] = 19; b.send(M.patch(p)); b.send([0x90, 60, 100]); b.u.ms(100); assert.equal(b.patchNow()[0], 19);
});

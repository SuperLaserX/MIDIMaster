// The Yamaha PTX8 editor against the unit's own OS 1.10 (tools/yamaha/ptx8_emu.mjs). Skipped without the program ROM and the started
// unit in re/yamaha/r11/ptx8 (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import v8 from 'node:v8';
import def, { _test as T } from '../js/devices/defs/yamaha-ptx8.js';
import * as P from '../js/devices/defs/yamaha-ptx8-data.js';
import { lmSimulator } from '../js/devices/defs/yamaha-lm.js';
import { writeParam, formatParam, readParam } from '../js/core/model/memmap.js';

const DIR = new URL('../re/yamaha/r11/ptx8/', import.meta.url), STATE = new URL('fac.v8', DIR), skip = !(existsSync(STATE) && existsSync(new URL('p.bin', DIR))) && 'the PTX8 program ROM is not here';
const { E } = T, ctx0 = { deviceId: 0 }, obj = (key) => def.objects.find((o) => o.key === key);
async function unit({ open = true } = {}) { const { Ptx8 } = await import('../tools/yamaha/ptx8_emu.mjs'); const u = new Ptx8().back(v8.deserialize(readFileSync(STATE))); if (open) { u.key(1, 5); u.ms(60); u.key(2, 4); u.ms(60); assert.match(u.text(), /INT=off/); u.key(1, 3); u.ms(60); } return u; }
function editor(u) {
  const said = [], run = (b) => u.say(Array.from(b), b[2] >> 4 === 2 ? 6500 : 300);
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = Uint8Array.from(run(b)); if (!r.length || !match(null, r)) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 }; return { g, ctx, said, api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
async function get(e, key) { const o = obj(key); e.g.setObjectData(key, await o.fetch(e.api)); o.warning(e.ctx); return e.g.objectData[key]; }
const par = (key, p) => obj(key).params.find((x) => x.key === p);

test('PTX8 1.10: changes go in, come back the same, and its display shows them', { skip, timeout: 300000 }, () => fast(async () => {
  const u = await unit(), e = editor(u), v = await get(e, 'voice');
  const set = { wave: 25, level: 3, pitch: -47, loop: 1, gate: 38, attack: 11, decay1: 12, decay1Level: 13, decay2: 14, release: 15, bendRate: 16, bendRange: -17 };
  for (const [k, x] of Object.entries(set)) writeParam(v, par('voice', k), x);
  const m = await get(e, 'program'), pads = { level: -5, pitch: 400, tPitch: -6, tAttack: 7, tDecay: -8, tRev: 9, channel: 4, note: 61, program: 128, gate: 255 };
  for (const [k, x] of Object.entries(pads)) writeParam(m, par('program', `p1.${k}`), x);
  const c = await get(e, 'chains'); writeParam(c, par('chains', 'c0.0'), 3); writeParam(c, par('chains', 'c0.1'), 32); writeParam(c, par('chains', 'c0.last'), 2);
  assert.deepEqual(await E.sendChanges(e.api), []); assert.equal(u.mem[0x79a8], 2, 'it still plays the old memory'); assert.match(e.said.at(-1), /Memory key/);
  u.key(1, 3); u.ms(100); assert.deepEqual(Array.from(u.mem.slice(0x79a0, 0x7a00)), Array.from(m), 'the Memory key takes the new one');
  // the pages of the display, one after the other
  const texts = (n) => { const o = []; for (let i = 0; i < n; i++) { o.push(u.text().split('\n')[1].replace(/\s+/g, '')); u.key(2, 1, 40); u.ms(40); } return o.join(' '); };
  u.key(1, 4); u.ms(80); u.key(2, 3); u.ms(80); const voice = texts(13);
  for (const [key, label] of [['level', 'InstLevel='], ['pitch', 'Pitch='], ['loop', 'SoundLoop='], ['gate', 'GateTime='], ['attack', 'AttackRate='], ['decay1', 'Decay1Rate='], ['decay1Level', 'Decay1Level='], ['decay2', 'Decay2Rate='], ['release', 'ReleaseRate='], ['bendRate', 'BendRate='], ['bendRange', 'BendRange=']]) {
    const p = par('voice', key), t = formatParam(p, readParam(v, p)).replace(/ /g, ''); assert.ok(voice.includes(label + t), `${label}${t} in ${voice}`);
  }
  assert.ok(voice.includes(`Wave=INT-${P.WAVES[25].replace(/ /g, '')}`), voice);
  u.key(1, 1); u.ms(80); assert.match(u.text(), /Chain 1 .*\nStep 1 +=INT 3/); u.key(2, 3); u.ms(60); u.key(2, 5); u.ms(60); assert.match(u.text(), /Chain 1 +End! *\nStep 2 +=INT32/);
}));
test('PTX8 1.10: a protected unit takes nothing and the editor says so', { skip, timeout: 300000 }, () => fast(async () => {
  const u = await unit({ open: false }), e = editor(u), v = await get(e, 'voice'); v[12] = 1;
  const r = await E.sendChanges(e.api); assert.match(r[0], /did not take it/); assert.match(u.text(), /Memory protected/); assert.equal(E.pending(e.g).length, 1);
}));
test('PTX8 1.10: every wave as the unit writes it, the demo answers byte for byte, a voice edit is heard', { skip, timeout: 300000 }, async () => {
  const u = await unit(); u.key(1, 4); u.ms(80); u.key(2, 3); u.ms(80);
  const real = Uint8Array.from(u.say(P.BULK.ask(ctx0), 6500)), b = P.BULK.bytesOf(real); assert.deepEqual(P.BULK.message(ctx0, b), Array.from(real)); assert.deepEqual(lmSimulator(P.BULK, b).handle(Uint8Array.from(P.BULK.ask(ctx0)))[0], Array.from(real));
  P.each(P.VOICES, (n) => { const v = E.part(b, 'voice', n), x = Uint8Array.from(v); P.setWave(x, v[15]); assert.deepEqual(x, v); assert.equal(v[15], P.FACTORY[n]); });
  u.mem[0x7eb8] = 0xff; u.mem[0x7eba] = 1; u.key(1, 3); u.ms(60);
  const hit = () => { u.io.length = 0; u.say([0x90, 60, 100], 30); const r = u.io.filter(([a]) => a === 0x3a || a === 0x3b).map((x) => x[1]).join(' '); u.say([0x80, 60, 0], 200); return r; };
  const a = hit(); b[P.VOICE_AT + 3] = 20; u.say(P.BULK.message(ctx0, b), 300); u.key(1, 3); u.ms(60); assert.ok(a.length > 30); assert.notEqual(hit(), a);
});

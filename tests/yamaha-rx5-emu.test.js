// The Yamaha RX5 editor against the unit's own OS (tools/yamaha/rx5_emu.mjs). Skipped without the two program ROMs and the started unit in
// re/yamaha/r11/rx5a and rx5b (not in git).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import v8 from 'node:v8';
import def, { _test as T } from '../js/devices/defs/yamaha-rx5.js';
import * as F from '../js/devices/defs/yamaha-rx5-format.js';
import { writeParam } from '../js/core/model/memmap.js';

const DIR = new URL('../re/yamaha/r11/', import.meta.url), at = (n) => new URL(n, DIR), STATE = at('rx5a/on.v8'), skip = !['rx5a/on.v8', 'rx5a/p.bin', 'rx5b/p.bin'].every((n) => existsSync(at(n))) && 'the RX5 program ROMs are not here';
const obj = (key) => def.objects.find((o) => o.key === key), { R, E } = T, h = (tick, inst, more) => ({ tick, inst, ...F.HIT, ...more });
const DIGIT = [[3, 6], [2, 5], [2, 6], [2, 7], [1, 5], [1, 6], [1, 7], [0, 5], [0, 6], [0, 7]];
async function unit() { const { Rx5 } = await import('../tools/yamaha/rx5_emu.mjs'); return new Rx5().back(v8.deserialize(readFileSync(STATE))); }
const job = (u, key, n) => { u.key(...key); u.key(3, 4); u.key(...DIGIT[Math.floor(n / 10)]); u.key(...DIGIT[n % 10]); u.ms(80); return u.text(); };
/** The editor's side; the user turns the pages as he is asked to. */
function editor(u) {
  const asked = [], run = (b) => u.say(Array.from(b), b[2] >> 4 === 2 ? 13000 : b.length > 100 ? 1500 : 60);
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = Uint8Array.from(run(b)); if (!r.length || !match(null, r)) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 };
  return { g, ctx, asked, api: { g, ctx, toast() {}, refresh() {}, confirm: async (_t, words) => { const n = Number(/then (\d\d)\. The display shows "(.*?)"/.exec(words)[1]), page = /shows "(.*?)"/.exec(words)[1]; asked.push(n); assert.ok(job(u, [2, 4], n).includes(page), page); return true; } } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('RX5: the memory as the OS sends it; patterns, songs, chains, voices and copies go in and come back', { skip, timeout: 600000 }, () => fast(async () => {
  const u = await unit(), e = editor(u), { api, g } = e, G = def.groove;
  let p = await G.patterns.read(api, 'U', 7); assert.equal(p.events.length, 0); assert.deepEqual(e.asked, [10]);
  const st = E.stateOf(g); assert.deepEqual(F.narrow(F.build(F.parse(st.copy))), Uint8Array.from(u.mem.slice(0x4000, 0x8000)), 'the image is its RAM');
  const hits = [h(0, 0), h(0, 14, { level: -7 }), h(13, 12, { pitch: -590, level: 12, attack: -20, decay: 33, rev: 1 }), h(24, 35), h(190, 23, { damp: 1 })];
  p = { ...p, length: 192, events: hits.map((x) => ({ part: 'D', tick: x.tick, note: F.NOTES[x.inst], gate: 1, ...T.u.play(x) })) }; G.patterns.keep(api, 'U', 7, p);
  const s = G.songs.open(api, 3); s.steps = [{ pattern: 200, a: 1, b: 0 }, { pattern: 7, a: 1, b: 0 }, { pattern: 201, a: 2, b: 0 }, { pattern: 202, a: -12, b: 4 }, { pattern: 203, a: 5, b: 0 }, { pattern: 301, a: 1, b: 0 }, { pattern: 7, a: 1, b: 0 }]; G.songs.keep(api, 3, s); G.songs.setTempo(api, 3, 133);
  R.keep(st, 'songs', 3, { ...R.item(st, 'songs', 3), name: 'TEST 3' });
  for (const [key, set] of [['voice', (d) => { for (const q of obj('voice').params) writeParam(d, q, q.options ? 1 : q.min); }], ['copies', (d) => { d[0] = 23; d[17] = 5; }], ['chain', (d) => { obj('chain').nameField.set(d, 'NIGHT'); d[8] = 3; d[9] = 3; }]]) { g.setObjectData(key, await obj(key).fetch(api)); obj(key).warning(e.ctx); set(g.objectData[key]); }
  assert.deepEqual(E.pending(g).map((x) => x.key), ['voice:0', 'copies:0', 'chain:0', 'patterns:7', 'songs:3']);
  e.asked.length = 0; assert.deepEqual(await E.sendChanges(api), []); assert.deepEqual(e.asked, [10, 9, 10]); assert.deepEqual(E.pending(g), []);
  // what its own pages show of it
  const voice = Uint8Array.from(u.mem.slice(0x4004, 0x4010)); assert.deepEqual(voice, g.objectData.voice);
  while (!/^SONG/.test(u.text())) u.key(0, 0); u.key(...DIGIT[0]); u.key(...DIGIT[3]); u.ms(100); assert.match(u.text(), /SONG 03 meas0008>TEST 3 /);
  u.key(1, 3); u.ms(100); assert.match(u.text(), /CHAIN 0 meas0016/);
  const back = F.parse(st.copy); assert.deepEqual(F.hitsOf(back.patterns[7]), hits); assert.equal(back.songs[3].tempo, 133);
}));

test('RX5: no dump on another page, none taken with the memory protected; one of its own hits reads as recorded', { skip, timeout: 600000 }, () => fast(async () => {
  const u = await unit(); job(u, [2, 4], 1); assert.deepEqual(u.say(F.BULK.ask({ deviceId: 0 }), 500), []);
  // step write on the unit: A with ACCENT held
  while (!/PTN/.test(u.text())) u.key(0, 0); u.key(0, 2); u.key(5, 7); u.ms(150); u.rows[6] |= 0x80; u.ms(60); u.key(7, 6, 40); u.rows.fill(0); u.ms(80); u.key(4, 7); u.ms(200);
  const e = editor(u), x = F.parse(await E.read(e.api).then((st) => st.copy)); assert.deepEqual(F.hitsOf(x.patterns[0]), [h(0, 1, { level: 2 })]);
  job(u, [3, 3], 3); u.key(3, 7); u.ms(80); const was = u.mem.slice(0x4000); R.keep(E.stateOf(e.g), 'patterns', 0, F.emptyPattern());
  assert.match((await E.sendChanges(e.api).catch((err) => [err.message])).join(), /did not take it|did not send/, u.text()); assert.deepEqual(u.mem.slice(0x4000), was);
}));

test('RX5: a note plays the sound the editor has for it, its velocity moves the level', { skip, timeout: 300000 }, async () => {
  const u = await unit(); while (!/PTN/.test(u.text())) u.key(0, 0); const k = u.keep();
  for (let i = 0; i < 36; i++) { u.back(k); u.mem.fill(0xff, 0x35dc, 0x35e8); u.say([0x90, F.NOTES[i], 100], 30); assert.deepEqual([...u.mem.slice(0x35dc, 0x35e8)].filter((v) => v !== 0xff), [i], F.PADS[i]); }
});

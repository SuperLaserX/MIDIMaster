// The WSA1 editor against the program of the unit (WSA1R, OS 2) in an emulator of its two processors: tools/tlcs900,
// tools/technics, state in re/technics. Skipped where these files are missing. Slow: about as fast as the real unit, so the usual
// run is a short form (one start, a part of each check, under a minute). WSA1_FULL=1 runs every check in full (about 10 minutes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import def, { _test as T, soundMessages, noteMessages } from '../js/devices/defs/technics-wsa1.js';
import * as D from '../js/devices/defs/technics-wsa1-data.js';
import * as P from '../js/devices/defs/technics-wsa1-params.js';
import * as I from '../js/devices/defs/technics-wsa1-init.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

const STATE = 're/technics/state.bin', skip = !existsSync(STATE) || !existsSync('tools/technics/wsa1.mjs') ? 'no emulator here' : false;
const FULL = process.env.WSA1_FULL === '1';
let start = null, one = null;
async function boot() {
  if (!FULL && one) { one.press('EXIT', 60, 500); one.take(); return one; }
  const { Wsa1 } = await import('../tools/technics/wsa1.mjs'); start ??= readFileSync(STATE);
  const u = new Wsa1(deserialize(start)); u.run(9000); u.take(); return one = u;
}
const split = (o) => { const r = []; let s = -1; o.forEach((v, i) => { if (v === 0xf0) s = i; if (v === 0xf7 && s >= 0) { r.push(Uint8Array.from(o.slice(s, i + 1))); s = -1; } }); return r; };
/** The editor's `api`, with the emulated unit behind it. */
function apiOf(u) {
  const heard = [];
  const api = { g: { objectData: {} }, send: (list) => { for (const m of list) u.midi([...m]); u.run(20); },
    request: async (b, match, dec) => { u.take(); heard.length = 0; u.midi([...b]); const o = []; for (let t = 0; t < 2000; t += 10) { u.run(10); o.push(...u.take().filter((v) => v < 0xf8)); const m = split(o).find(match); if (m) return dec(m); } throw new Error('no reply'); } };
  return api;
}
/** At the speed of a MIDI cable (the emulator feeds the bytes at 31250 baud), and time for the last ones. */
const feed = (u, msgs) => { let n = 0; for (const m of msgs) { u.midi([...m]); n += m.length; if (n > 2000) { u.run(n * 0.32); n = 0; } } u.run(n * 0.32 + 150); };
const press = (u, ...keys) => { for (const k of keys) u.press(k, 60, 500); };
const rom = skip ? [] : Object.values(JSON.parse(readFileSync('re/technics/romsounds.json', 'utf8'))).map((x) => Uint8Array.from(x.d));
const refused = (v) => v > 50 && v < 206; // muting values that the unit does not take over MIDI
const isMute = (o) => o >= 541 && [22, 32].includes((o - 541) % 43);
// What the unit keeps: muting goes to its nearest limit, "to effect 2" is stored in one of the two outputs, and the delay CHORD (128 and up) can be set on the unit only.
const taken = (d, i) => isMute(i) && refused(d[i]) ? (d[i] < 128 ? 50 : 206) : i === 135 && d[i] === 5 ? 0x50 : i >= 217 && i < 541 && (i - 217) % 81 === 0 && d[i] === 128 ? 0 : d[i];

test('WSA1 program: whole sounds arrive in the edit memory, at MIDI speed', { skip }, async () => {
  const u = await boot(), api = apiOf(u); press(u, 'EDIT SOUND');
  for (const d of [I.initSound(), rom[60], rom[150], rom[200]].slice(0, FULL ? 4 : 2)) {
    const can = d.slice(); feed(u, soundMessages(can)); const got = await T.sound.fetch(api), bad = [];
    for (let i = 0; i < d.length; i++) if (got[i] !== taken(d, i)) bad.push(`${i}: ${d[i]} is ${got[i]}`);
    assert.deepEqual(bad.filter((t) => !/^18[0-3]:/.test(t)), [], D.nameOf(d));
  }
});

test('WSA1 program: every effect type, first and last value of each setting', { skip }, async () => {
  const u = await boot(), api = apiOf(u); press(u, 'EDIT SOUND'); const wrong = [];
  const some = { eff1: [1, 9], eff2: [12], rev: [20] }; // the short form
  for (const [which, at] of [['eff1', 140], ['eff2', 163], ['rev', 186]]) for (const type of Object.keys(D.FX).map(Number)) {
    if (!FULL && !some[which].includes(type)) continue;
    if ((which !== 'rev') === (type >= 20 && type <= 27)) { if (which !== 'rev') continue; }
    if (which !== 'eff1' && type % 3 && type < 20) continue; // the layouts are the same in each block: a part of them for the others
    const byKey = new Map(P.SOUND.map((p) => [p.key, p])); let d = await T.sound.fetch(api); d[at] = type; feed(u, T.sound.sendParam(byKey.get(`${which}Type`), type, d, {})); d = await T.sound.fetch(api);
    if (d[at] !== type) { wrong.push(`${which} type ${type} refused`); continue; }
    for (const side of [0, 1]) { for (let i = 1; i < 20; i++) { const p0 = byKey.get(`${which}P${i}`), p = { ...p0, ...p0.dynamic(d) }; if (p.hidden) continue; const v = p.options ? p.options.at(side ? -1 : 0)[0] : side ? p.max : p.min; change(T.sound, p0, v, d, {}, (m) => feed(u, [m])); }
      const got = await T.sound.fetch(api); for (let o = at; o < at + 17; o++) if (got[o] !== d[o]) wrong.push(`${which} ${D.FX[type][0]} +${o - at}: ${d[o]} is ${got[o]}`); }
  }
  assert.deepEqual(wrong.slice(0, 12), []);
});

test('WSA1 program: a drum sound and the keys of a kit', { skip }, async () => {
  const u = await boot(), api = apiOf(u); api.send(T.kit.slots.recall('kits', 3)); u.run(400); press(u, 'EDIT SOUND'); T.unit.note = 40;
  const d = I.initNote(); D.putName(d, 'Editor test', 0, 13); d[24] = 99; d[37] = 20; feed(u, noteMessages(40, d)); const got = await T.drum.fetch(api);
  assert.deepEqual(Array.from(got.keys()).filter((i) => got[i] !== d[i] && !([86, 96, 129, 139].includes(i) && refused(d[i]))).map((i) => `${i}: ${d[i]} is ${got[i]}`), []);
  const k = await T.kit.fetch(api), p = P.KIT.find((x) => x.key === 'key41'), v = D.DRUMS[40][0]; writeParam(k, p, v); feed(u, T.kit.sendParam(p, v, k, {})); u.run(200);
  const after = await T.kit.fetch(api); assert.equal(readParam(after, p), v); T.unit.note = 41; assert.equal(D.nameOf(await T.drum.fetch(api), 0, 13).slice(0, 6), P.drumName(v).slice(0, 6));
});

test('WSA1 program: system and parts, each setting written and found in the dump', { skip }, async () => {
  const u = await boot(), api = apiOf(u), dump = () => { u.take(); u.midi([...D.ask(D.AT.system, D.DUMP)]); const o = []; for (let t = 0; t < 14000; t += 50) { u.run(50); o.push(...u.take().filter((x) => x < 0xf8)); const m = split(o); if (m[0] && D.isNo(m[0])) return null; if (m.length && D.isEnd(m.at(-1))) return D.systemOf(D.blocksOf(m)); } return null; };
  const list = P.DUMP_PARAMS.filter((p) => p.offset < D.DUMP && !p.readOnly && (FULL ? ['system', 'part2', 'part17'] : ['part2']).includes(p.section)); const wrong = [];
  for (const side of FULL ? [0, 1] : [1]) {
    const want = Uint8Array.from([...dump(), 0, 0]); const set = [];
    for (const p of list) { if (/total$|sound$/.test(p.key) && side) continue; const v = p.options ? p.options.at(side ? -1 : 0)[0] : side ? p.max : p.min; writeParam(want, p, v); set.push([p, v]); feed(u, T.multi.sendParam(p, v)); }
    const got = dump(); for (const [p, v] of set) if (readParam(got, p) !== v) wrong.push(`${p.key} ${v} is ${readParam(got, p)}`);
  }
  assert.deepEqual(wrong, []);
  const back = await api.request(D.ask(D.A(0, 0, 0), 1), (r) => D.parse(r)?.cmd === D.CMD.write, (r) => D.parse(r).data); assert.equal(back.length, 1);
});

test('WSA1 program: a wrong frame or checksum changes nothing; the whole combination bank goes into its memory', { skip }, async () => {
  const u = await boot(), api = apiOf(u), addr = D.A(0, 0x20, 3), vol = () => api.request(D.ask(addr, 1), (r) => D.parse(r)?.addr === addr, (r) => D.parse(r).data[0]); const v0 = await vol();
  const m = [...D.write(addr, [44])]; for (const [i, x] of [[1, 0x51], [3, 5], [4, 2], [5, 0x12], [15, m[15] ^ 1]]) { const b = m.slice(); b[i] = x; u.midi(b); u.run(60); assert.equal(await vol(), v0, `byte ${i}`); }
  u.midi(m); u.run(60); assert.equal(await vol(), 44);
  press(u, 'MIDI'); const page = def.unitSetup.find((s) => /BULK/.test(s.name)); assert.ok(page);
  const combis = new Uint8Array(D.COMBI * D.COMBIS); for (let n = 0; n < D.COMBIS; n++) { const c = I.initCombi(); D.putName(c, `Test ${n + 1}`, 2); c[133] = n; combis.set(c, D.combiAt(n)); }
  const list = D.bulkMessages([{ addr: D.AT.combis, data: new Uint8Array(768).fill(32) }, { addr: D.AT.combis + 768, data: combis }]);
  const ready = () => { u.take(); u.midi([...list[0]]); const o = []; for (let t = 0; t < 400; t += 10) { u.run(10); o.push(...u.take()); if (split(o).some((x) => x[2] === D.CMD.ready)) return true; } return false; };
  assert.equal(ready(), false, 'not ready on another page'); for (const k of BULK_KEYS) press(u, k); assert.ok(ready());
  if (!FULL) return; // the bank takes 15 s on the cable
  feed(u, list.slice(1)); u.run(3000); const flash = u.flash.d.subarray(0x40300, 0x40300 + combis.length); assert.deepEqual(Buffer.from(flash).equals(Buffer.from(combis)), true);
});
const BULK_KEYS = ['R3'];

// The PSR-730 editor against the unit's own program in an SH-2 interpreter, tools/yamaha/psr730_emu.mjs (not in git: skipped without it and without the
// ROM image). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-psr730.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const tool = new URL('../tools/yamaha/psr730_emu.mjs', import.meta.url), E = existsSync(tool) ? await import(tool) : null;
const opt = { skip: E?.havePsr730() ? false : 'the ROM image is not here' };
const obj = (k) => def.objects.find((o) => o.key === k), list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
const hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const XG_ON = own('f0 43 10 4c 00 00 7e 00 f7');
/** XG On, and time for the unit to set everything. */
const reset = (u) => u.talk(XG_ON, 400);

/** The emulated unit behind the editor's own functions. */
function open() {
  const u = new E.Psr730().boot(2500), send = (o) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m, 2); } };
  const request = async (m, match, get) => { u.talk(m, 0); for (let i = 0; i < 40 && !E.messages(u.midiOut).length; i++) u.ms(3);
    for (const r of E.messages(u.midiOut)) if (match(Uint8Array.from(r))) return get(Uint8Array.from(r)); throw new Error(`no answer to ${hex(m)}`); };
  const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
  return { u, send, api: { g, ctx, send, toast() {}, request }, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
}
/** The unit keeps its volumes in 89 steps, so it may answer with the next lower or higher value. */
const volumes = (k, d, real) => { for (const p of obj(k).params) if (/^(Master )?Volume$/.test(p.label) && Math.abs(readParam(d, p) - readParam(real, p)) < 2) writeParam(d, p, readParam(real, p)); return d; };
/** Master volume and transpose act, but the unit always reports 127 and 0. */
const fixed = (k, d, real) => { if (k === 'system') for (const p of obj(k).params) if (/^(Master )?(Volume|Transpose)$/.test(p.label)) writeParam(d, p, readParam(real, p)); };
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

/** After XG On the limits of the settings are those of the types before, and the reverb's Density is 3 in place of its type's 4, until a type is sent. */
async function types({ u, send, read }) { const fx = obj('effects'), now = await read('effects'); for (const p of fx.params) if (p.kind === 'fxType' || p.kind === 'insType') { send(fx.sendParam(p, readParam(now, p), now, ctx)); u.ms(40); } }

test('PSR-730: the unit names itself and starts as the editor shows it', opt, async () => {
  const { u, send, read } = open();
  assert.equal(hex(E.messages(u.talk(own('f0 7e 7f 06 01 f7'), 20))[0]), 'f07e7f06024300441a0a10000001f7');
  assert.equal(String.fromCharCode(...E.messages(u.talk(own('f0 43 20 4c 01 00 00 f7'), 20))[0].slice(9, 16)), 'PSR-730');
  reset(u); await types({ u, send, read });
  for (const k of ['system', 'effects', 'parts', 'drums']) {
    const real = await read(k), d = obj(k).init();
    // the demo's kits have the levels and sends of another XG unit; the editor reads the real ones
    if (k === 'drums') for (const p of obj(k).params) if (['Level', 'Alternate Group', 'Reverb Send', 'Chorus Send'].includes(p.label)) writeParam(d, p, readParam(real, p));
    // Dry/Wet of the two system effects is a place the unit keeps and does not use: it starts at 0 there
    if (k === 'effects') for (const p of obj(k).params) if (/^(reverb|chorus)$/.test(p.section) && { ...p, ...p.dynamic?.(real, ctx) }.label === 'Dry/Wet') writeParam(d, p, readParam(real, p));
    same(real, d, k);
  }
});

test('PSR-730: every setting sent live reads back', opt, async () => {
  const { u, send, read } = open(); reset(u);
  await types({ u, send, read });
  for (const [k, seeds] of [['system', [5, 40]], ['effects', [3, 50]], ['parts', [7, 61]], ['drums', [9, 33]]]) for (const seed of seeds) {
    const o = obj(k), d = Uint8Array.from(await read(k));
    for (const [i, p] of o.params.entries()) {
      const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || s.readOnly || p.relayout || p.kind || /Type$|Part Mode|Panel voice|Bank|Voice/.test(p.label)) continue;
      const r = paramRange(s), v = s.options ? s.options[(i + seed) % s.options.length][0] : r.min + ((i * 13 + seed) % (r.max - r.min + 1));
      writeParam(d, s, v); send(o.sendParam(p, v, d, ctx));
    }
    const real = await read(k); fixed(k, d, real); same(real, volumes(k, d, real), `${k} ${seed}`);
  }
});

test('PSR-730: every effect type plays with the values the editor knows', opt, async () => {
  const { u, send, read } = open(), o = obj('effects'), X = def._test.X; reset(u);
  const types = o.params.filter((p) => p.kind === 'fxType' || p.kind === 'insType'); assert.equal(types.length, 5);
  for (let i = 0; i < Math.max(...types.map((p) => p.options.length)); i++) {
    const d = Uint8Array.from(await read('effects')), now = types.filter((p) => p.options[i]);
    for (const p of now) { writeParam(d, p, p.options[i][0]); send(list(o.sendParam(p, p.options[i][0], d, ctx)).filter((m) => (m[2] & 0xf0) === 0x10)); p.after?.(d, p.options[i][0]); }
    u.ms(40); const real = await read('effects');
    for (const p of now) {
      const kind = p.key.replace('Type', ''), what = `${kind} ${p.options[i][1]}`; assert.equal(readParam(real, p), p.options[i][0], what);
      for (const q of o.params.filter((x) => x.section === p.section && x !== p && x.dynamic)) { const s = { ...q, ...q.dynamic(real) }; if (!s.hidden) assert.equal(readParam(d, q), readParam(real, q), `${what} ${s.label}`); }
    }
  }
  assert.ok(X.EFFECT_TYPES.variation.length > 80);
});

test('PSR-730: the voices and kits of the lists are in the unit', opt, () => {
  const { u } = open(), X = def._test.X, ENTRY = 0x13bc68, STEP = 20, all = new Map();
  for (let i = 0; i < 707; i++) { const [a, b, c] = u.rom.subarray(ENTRY + i * STEP); all.set(`${a}/${b}/${c}`, true); }
  for (const [v, name] of X.PANEL_OPTIONS) assert.ok(all.has(`${v >> 14}/${(v >> 7) & 127}/${v & 127}`), name);
  for (const [bank] of X.BANK_OPTIONS) for (const [pgm, name] of X.voiceOptions(bank >> 7, bank & 127)) assert.ok(all.has(`${bank >> 7}/${bank & 127}/${pgm}`), name);
  assert.ok(all.size > 690, String(all.size));
});

test('PSR-730: style section, tempo and clock work', opt, () => {
  const { u } = open(), panel = obj('panel'), go = (key, v) => { const p = panel.params.find((x) => x.key === key), d = panel.init(); writeParam(d, p, v); for (const m of list(p.send(v, ctx, d))) { assert.equal(def.neverSend(m), null); u.talk(m, 60); } };
  const clocks = (ms) => { u.midiOut = []; u.ms(ms); return u.midiOut.filter((b) => b === 0xf8).length; };
  for (const bpm of [60, 120, 240]) { go('tempo', bpm); u.ms(200); const n = clocks(3000); assert.ok(Math.abs(n - (bpm * 24 * 3) / 60) <= 2, `${bpm}: ${n}`); }
  // where the program keeps the section that it plays next (nothing of the style itself goes out at MIDI OUT here)
  const section = (v) => { go('section', v); u.ms(100); return u.dram[0x265e9]; }, seen = [8, 9, 0, 8, 9].map(section);
  assert.equal(new Set(seen).size, 3); assert.deepEqual(seen.slice(3), seen.slice(0, 2));
  go('clock', 3); assert.equal(clocks(1000), 0, 'its own clock stands still');
  go('clock', 2); assert.ok(clocks(1000) > 30);
});

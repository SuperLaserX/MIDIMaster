// The PSR-530 editor against the unit's own program in an SH-2 interpreter, tools/yamaha/psr530_emu.mjs (not in git: skipped without it and without the
// ROM image). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { dumpFault } from '../js/devices/defs/yamaha-psr530.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const tool = new URL('../tools/yamaha/psr530_emu.mjs', import.meta.url), E = existsSync(tool) ? await import(tool) : null;
const opt = { skip: E?.havePsr530() ? false : 'the ROM image is not here' };
const obj = (k) => def.objects.find((o) => o.key === k), list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
const hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const XG_ON = own('f0 43 10 4c 00 00 7e 00 f7'), DSP_TYPES = ['f0 43 10 4c 02 01 40 01 00 f7', 'f0 43 10 4c 02 01 40 05 00 f7'].map(own);
/** XG On sets the numbers of the DSP, but the unit keeps the limits of the type that played before until a type is sent. */
const reset = (u) => { u.talk(XG_ON, 300); for (const m of DSP_TYPES) u.talk(m, 40); };

/** The emulated unit behind the editor's own functions. */
function open() {
  const u = new E.Psr530().boot(), send = (o) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m, 2); } };
  const request = async (m, match, get) => { u.talk(m, 0); for (let i = 0; i < 40 && !E.messages(u.midiOut).length; i++) u.ms(3);
    for (const r of E.messages(u.midiOut)) if (match(Uint8Array.from(r))) return get(Uint8Array.from(r)); throw new Error(`no answer to ${hex(m)}`); };
  const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
  return { u, send, api: { g, ctx, send, toast() {}, request }, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
}
/** The unit keeps its volumes in 89 steps, so it may answer with the next lower or higher value. */
const volumes = (k, d, real) => { for (const p of obj(k).params) if (/^(Master )?Volume$/.test(p.label) && Math.abs(readParam(d, p) - readParam(real, p)) < 2) writeParam(d, p, readParam(real, p)); return d; };
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

test('PSR-530: the unit names itself and starts as the editor shows it', opt, async () => {
  const { u, read } = open();
  assert.equal(hex(E.messages(u.talk(own('f0 7e 7f 06 01 f7'), 20))[0]), 'f07e7f060243004418' + '0a10000001f7');
  assert.equal(String.fromCharCode(...E.messages(u.talk(own('f0 43 20 4c 01 00 00 f7'), 20))[0].slice(9, 16)), 'PSR-530');
  reset(u);
  for (const k of ['system', 'effects', 'parts', 'drums']) {
    const real = await read(k), d = obj(k).init();
    // the demo's kits have the levels and sends of another XG unit; the editor reads the real ones
    if (k === 'drums') for (const p of obj(k).params) if (['Level', 'Alternate Group', 'Reverb Send', 'Chorus Send'].includes(p.label)) writeParam(d, p, readParam(real, p));
    same(real, d, k);
  }
});

test('PSR-530: every setting sent live reads back', opt, async () => {
  const { u, send, read } = open(); reset(u);
  for (const [k, seeds] of [['system', [5, 40]], ['effects', [3, 50]], ['parts', [7, 61]], ['drums', [9, 33]]]) for (const seed of seeds) {
    const o = obj(k), d = Uint8Array.from(await read(k));
    for (const [i, p] of o.params.entries()) {
      const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || s.readOnly || p.relayout || p.kind || /Type$|Part Mode|Panel voice|Bank|Voice/.test(p.label)) continue;
      const r = paramRange(s), v = s.options ? s.options[(i + seed) % s.options.length][0] : r.min + ((i * 13 + seed) % (r.max - r.min + 1));
      writeParam(d, s, v); send(o.sendParam(p, v, d, ctx));
    }
    const real = await read(k); same(real, volumes(k, d, real), `${k} ${seed}`);
  }
});

test('PSR-530: every effect type plays with the values the editor knows', opt, async () => {
  const { u, send, read } = open(), o = obj('effects'), X = def._test.X; reset(u);
  const types = o.params.filter((p) => p.kind === 'fxType'); assert.equal(types.length, 3);
  for (let i = 0; i < Math.max(...types.map((p) => p.options.length)); i++) {
    const d = Uint8Array.from(await read('effects')), now = types.filter((p) => p.options[i]);
    for (const p of now) { writeParam(d, p, p.options[i][0]); send(list(o.sendParam(p, p.options[i][0], d, ctx)).filter((m) => (m[2] & 0xf0) === 0x10)); p.after?.(d, p.options[i][0]); }
    u.ms(40); const real = await read('effects');
    for (const p of now) {
      const kind = p.key.replace('Type', ''), what = `${kind} ${p.options[i][1]}`; assert.equal(readParam(real, p), p.options[i][0], what);
      for (const q of o.params.filter((x) => x.section === p.section && /P\d+$/.test(x.key))) { const s = { ...q, ...q.dynamic(real) }; if (!s.hidden ) assert.equal(readParam(d, q), readParam(real, q), `${what} ${s.label} ${s.help ?? ''}`); }
    }
  }
  assert.ok(X.EFFECT_TYPES.variation.length > 80);
});

test('PSR-530: the voices and kits of the lists are in the unit', opt, () => {
  const { u } = open(), X = def._test.X, ENTRY = 0xe9868, STEP = 20, all = new Map();
  for (let i = 0; i < 692; i++) { const [a, b, c] = u.rom.subarray(ENTRY + i * STEP); all.set(`${a}/${b}/${c}`, true); }
  for (const [v, name] of X.PANEL_OPTIONS) assert.ok(all.has(`${v >> 14}/${(v >> 7) & 127}/${v & 127}`), name);
  for (const [bank] of X.BANK_OPTIONS) for (const [pgm, name] of X.voiceOptions(bank >> 7, bank & 127)) assert.ok(all.has(`${bank >> 7}/${bank & 127}/${pgm}`), name);
  assert.equal(all.size, 692);
});

test('PSR-530: style section, tempo and clock work', opt, () => {
  const { u } = open(), panel = obj('panel'), go = (key, v) => { const p = panel.params.find((x) => x.key === key), d = panel.init(); writeParam(d, p, v); for (const m of list(p.send(v, ctx, d))) { assert.equal(def.neverSend(m), null); u.talk(m, 60); } };
  const clocks = (ms) => { u.midiOut = []; u.ms(ms); return u.midiOut.filter((b) => b === 0xf8).length; };
  for (const bpm of [60, 120, 240]) { go('tempo', bpm); u.ms(200); const n = clocks(3000); assert.ok(Math.abs(n - (bpm * 24 * 3) / 60) <= 2, `${bpm}: ${n}`); }
  const notes = (section) => { go('section', section); u.talk([0xfa], 20); u.midiOut = []; for (let i = 0; i < 48; i++) { u.in1.push(0xf8); u.ms(20); } const o = u.midiOut.filter((b) => b < 0xf8); u.talk([0xfc], 200); return hex(o); };
  go('clock', 3); assert.equal(clocks(1000), 0, 'its own clock stands still'); const a = notes(8), b = notes(9); assert.ok(a.length > 60 && b.length > 60); assert.notEqual(a, b);
  go('clock', 2); assert.ok(clocks(1000) > 30);
});

test('PSR-530: its own bulk dumps come, pass the checks and go back', opt, () => {
  const first = open().u.bulkSend(); assert.deepEqual(first.map((m) => m[5]), [9, 10, 8, 7]);
  assert.deepEqual(first.map(dumpFault), [null, 'an empty user song, which the unit takes as an error', null, null]);
  for (const m of first) { assert.equal(def.isOwn(m), true); const bad = [...m]; bad[Math.floor(m.length / 2)] ^= 1; assert.ok(def.neverSend(bad)); assert.ok(def.neverSend([...m.slice(0, -20), 0xf7])); }
  // one changed value in each, with its checksums
  const mine = first.map((m) => [...m]), change = (m, at, ...sums) => { const by = m[at] & 1 ? 1 : 127; m[at] ^= 1; for (const s of sums) m[s] = (m[s] + by) & 127; };
  change(mine[0], 10 + 128 + 40, 10 + 128 + 1056, mine[0].length - 2); change(mine[2], 710, mine[2].length - 2); change(mine[3], 3012, mine[3].length - 2);
  const { u } = open(); for (const m of mine) if (!def.skipOnSend(m)) { assert.equal(def.neverSend(m), null); u.talk(m, def.gapAfter(m)); }
  u.ms(1500); assert.deepEqual(u.bulkSend().map(hex), mine.map(hex));
});

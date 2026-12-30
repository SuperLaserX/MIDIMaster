// The PSR-740 editor against the unit's own program, its MIDI side called in an SH-2 interpreter: tools/yamaha/psr740_emu.mjs (skipped without the flash
// image, which is not in git). The CPU's own ROM is missing, so the sound side is not run. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-psr740.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const tool = new URL('../tools/yamaha/psr740_emu.mjs', import.meta.url), E = existsSync(tool) ? await import(tool) : null;
const opt = { skip: E?.havePsr740() ? false : 'the flash image is not here' };
const obj = (k) => def.objects.find((o) => o.key === k), list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
const hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const XG_ON = own('f0 43 10 4c 00 00 7e 00 f7');

/** The unit's program behind the editor's own functions. */
function open() {
  const u = new E.Psr740().boot(), send = (o) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m); } };
  const request = async (m, match, get) => { for (const r of E.messages(u.talk(m))) if (match(Uint8Array.from(r))) return get(Uint8Array.from(r)); throw new Error(`no answer to ${hex(m)}`); };
  const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
  return { u, send, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
}
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

test('PSR-740: the unit names itself', opt, () => {
  const { u } = open();
  assert.equal(hex(u.talk(own('f0 7e 7f 06 01 f7'))), 'f07e7f06024300445e1405000001f7');
  assert.equal(String.fromCharCode(...u.talk(own('f0 43 20 4c 01 00 00 f7')).slice(9, 16)), 'PSR-740');
});

test('PSR-740: after XG On the parts and the system are as the editor shows them', opt, async () => {
  const { u, read } = open(); u.talk(XG_ON);
  for (const k of ['system', 'parts']) {
    const real = await read(k), d = obj(k).init();
    // the part EQ comes from a routine in the missing ROM: its start values are the manual's
    if (k === 'parts') for (const p of obj(k).params) if (/^EQ /.test(p.label)) d[p.offset] = real[p.offset];
    same(real, d, k);
  }
});

test('PSR-740: every setting sent live reads back', opt, async () => {
  const { u, send, read } = open(); u.talk(XG_ON); let count = 0;
  for (const [k, seeds] of [['system', [5, 40]], ['effects', [3, 50]], ['mic', [4, 21]], ['parts', [7, 61]], ['drums', [9, 34]]]) for (const seed of seeds) {
    const o = obj(k), d = Uint8Array.from(await read(k));
    for (const [i, p] of o.params.entries()) {
      const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || s.readOnly || p.relayout || p.kind || /Type$|Part Mode|Panel voice|Bank|Voice|Harmony Mode/.test(p.label)) continue;
      const r = paramRange(s), v = s.options ? s.options[(i + seed) % s.options.length][0] : r.min + ((i * 13 + seed) % (r.max - r.min + 1));
      writeParam(d, s, v); send(o.sendParam(p, v, d, ctx)); count++;
    }
    const real = await read(k); for (const p of o.params) if (/^(Master )?Volume$/.test(p.label) && Math.abs(d[p.offset] - real[p.offset]) < 2) d[p.offset] = real[p.offset]; // the unit keeps volumes in steps
    same(real, d, `${k} ${seed}`);
  }
  assert.ok(count > 5000, String(count));
});

test('PSR-740: every effect type is kept and starts with the values the editor knows', opt, async () => {
  const { u, send, read } = open(), o = obj('effects'); u.talk(XG_ON);
  const types = o.params.filter((p) => p.kind === 'fxType' || (/^insert/.test(p.section ?? '') && /Type$/.test(p.label))); assert.equal(types.length, 7);
  for (let i = 0; i < Math.max(...types.map((p) => p.options.length)); i++) {
    const d = Uint8Array.from(await read('effects')), now = types.filter((p) => p.options[i]);
    for (const p of now) { writeParam(d, p, p.options[i][0]); send(list(o.sendParam(p, p.options[i][0], d, ctx)).filter((m) => (m[2] & 0xf0) === 0x10)); p.after?.(d, p.options[i][0]); }
    const real = await read('effects'); // Dry/Wet has no function in the reverb and chorus blocks: the unit keeps 0 there
    for (const p of now) {
      const what = `${p.section} ${p.options[i][1]}`; assert.equal(readParam(real, p), p.options[i][0], what);
      for (const q of o.params.filter((x) => x.section === p.section && x !== p && x.dynamic)) { const s = { ...q, ...q.dynamic(real) }; if (!s.hidden && !(s.label === 'Dry/Wet' && /^(reverb|chorus)$/.test(p.section))) assert.equal(readParam(d, q), readParam(real, q), `${what}: ${s.label}`); }
    }
  }
});

test('PSR-740: a program change with its bank arrives, and the voices of the lists are in the unit', opt, () => {
  const { u } = open(), X = def._test.X, all = new Set(); u.talk(XG_ON);
  for (let i = 0; i < 761; i++) { const [a, b, c] = u.rom.subarray(0x1ca6ac + i * 56 + 17); all.add(`${a}/${b}/${c}`); }
  for (const [v, name] of X.PANEL_OPTIONS) assert.ok(all.has(`${v >> 14}/${(v >> 7) & 127}/${v & 127}`), name);
  u.talk(own('b2 00 00 20 70 c2 05'.replace(/ 20/, ' b2 20'))); assert.equal(hex(u.talk(own('f0 43 30 4c 08 02 03 f7'))), 'f043104c08020305f7');
});

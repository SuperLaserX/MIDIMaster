// The older Boss effects units (GT-3, GT-5, GT-6, GT-8, GT-PRO, GX-700, SX-700, SE-70) on their own OS in the emulators (tools/boss): the
// editor's request and one of its changes go whole into the MIDI IN of the unit, and the same messages with a wrong header do nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { wrongHeaders } from './helpers/roland-header.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const list = (m) => (typeof m[0] === 'number' ? [m] : m).map((x) => Array.from(x)), hex = (x) => Buffer.from(x).toString('hex');
/** What each OS does with a change whose sum is wrong: only the GT-5 refuses it ("Checksum error !"); the others take a value as it arrives. */
const SUM = { gt3: 'taken', gt5: 'error', gt6: 'taken', gt8: 'taken', gtpro: 'taken', gx700: 'taken', sx700: 'taken' };
const tool = (id, f) => new URL(`../tools/boss/${id}/${f}.mjs`, import.meta.url);
for (const id of ['gt3', 'gt5', 'gt6', 'gt8', 'gtpro', 'gx700', 'sx700', 'se70']) test(`${id}: whole messages at the MIDI IN, a wrong header does nothing`, { timeout: 600000 }, async (t) => {
  if (!existsSync(tool(id, 'board')) || !(await import(tool(id, 'board').href)).haveImage()) { t.skip('firmware or tools not present'); return; }
  const C = await import(tool(id, `check_${id}`).href), { default: def } = await import(`../js/devices/defs/boss-${id}.js`), ctx = { deviceId: 0, channel: 0, data: {}, loaded: {}, names: {} };
  const b = id === 'se70' ? C.boot() : C.board(), { model } = def.sysex; if (C.bulkLoad) assert.ok(C.bulkLoad(b), 'the MIDI Bulk Load page');
  const talk = (m) => (b.talk ? b.talk(m, 300) : b.send(m, 400)).filter((x) => x[0] === 0xf0).map((x) => Array.from(x)), read = () => talk(ask);
  const ask = list(def.requests.find((q) => /played/.test(q.label)).bytes(ctx))[0], before = read(); assert.ok(before.length, 'the request is answered');
  assert.deepEqual(before[0].slice(0, 4 + model.length), [0xf0, 0x41, 0, ...model, 0x12]);
  // (a request is answered whatever its sum, except by the GT-5, which then waits for [EXIT] on its page of the error)
  for (const [what, m] of wrongHeaders(ask, model).slice(0, 5)) assert.equal(talk(Array.from(m)).length, 0, `request with ${what}`);
  const o = def.objects.find((x) => x.key === 'patch'), api = { ctx, toast() {}, g: { demo: true, client: { send: async (m) => { talk(Array.from(m)); }, request: async (m, { collect }) => { for (const x of talk(Array.from(m))) collect({ raw: Uint8Array.from(x) }, Uint8Array.from(x)); } } } }, d = await o.fetch(api);
  const p = o.params.find((x) => x.send && !x.options && !x.hidden && /level/i.test(x.label ?? x.key) && !x.dynamic?.(d, ctx)?.hidden), q = { ...p, ...p.dynamic?.(d, ctx) }, { min, max } = paramRange(q), v = readParam(d, p) === max ? min : max;
  writeParam(d, p, v); const change = list(p.send(v, ctx, d));
  const wrong = wrongHeaders(change[0], model); for (const [what, m] of wrong.slice(0, 5)) { talk(Array.from(m)); assert.equal(hex(read().flat()), hex(before.flat()), `change with ${what}`); }
  for (const m of change) talk(m); assert.notEqual(hex(read().flat()), hex(before.flat()), 'the right change is taken');
  // a wrong sum: the display says so or nothing happens, or the unit does not check it
  if (!C.board) return; const again = C.board(); if (C.bulkLoad) C.bulkLoad(again); again.send(Array.from(wrong[5][1]), 400); const says = [again.text()].flat().join('|'), after = again.send(ask, 400).map((x) => Array.from(x));
  assert.equal(/error/i.test(says) ? 'error' : hex(after.flat()) === hex(before.flat()) ? 'ignored' : 'taken', SUM[id]);
});

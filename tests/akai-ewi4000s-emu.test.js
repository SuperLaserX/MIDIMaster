// EWI4000s: the editor against the unit's own OS 2.4 and 2.3 in an emulator (tools/akai/ewi4000s.mjs), its flash in memory. No port is
// opened. Skipped without the OS files or the processor core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/akai-ewi4000s.js';
import * as D from '../js/devices/defs/akai-ewi4000s-data.js';
import * as P from '../js/devices/defs/akai-ewi4000s-params.js';
import { demoSound } from '../js/devices/defs/akai-ewi4000s-sim.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const at = (x) => new URL(x, import.meta.url), able = existsSync(at('../tools/akai/ewi4000s.mjs')) && existsSync(at('../tools/alesis/emu/bfin/bfin.mjs')), M = able ? await import('../tools/akai/ewi4000s.mjs') : null;
const opt = (v) => ({ skip: M?.available(v) ? false : `needs OS ${v}`, timeout: 110000 }), { S } = D;
const same = (a, b, m) => assert.deepEqual([...a], [...b], m ?? [...a].map((x, i) => (x === b[i] ? '' : `${i}: ${x} not ${b[i]}`)).filter(Boolean).join(', ')), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), [sound, settings, keys] = def.objects;
const SETTINGS = 0x400, FIRST = 0x410, KEYS = 0x3ff;
/** The unit with 100 sounds of ours (98 empty), its settings and key programs, played by the editor's own client calls. */
function unit(version) {
  const page = version === '24' ? 256 : 264, flash = new Uint8Array(2048 * page).fill(255), kept = D.initSettings(); if (version === '23') kept[D.VERSION_AT] = 3;
  for (let n = 0; n < 100; n++) if (n !== 97) flash.set(D.safe(demoSound(n)), (FIRST + n) * page); flash.set(D.settingsPage(kept).slice(0, 42), SETTINGS * page); flash.set(Array.from({ length: 84 }, (_, i) => i % 50), KEYS * page);
  const e = new M.Ewi({ version, flash }); e.tick(1500); const toasts = [], ctx = { channel: 0, data: {}, loaded: new Set() };
  const split = (b) => { const out = []; for (let i = 0; i < b.length;) { if (b[i] === 0xf0) { const j = b.indexOf(0xf7, i); if (j < 0) break; out.push(Uint8Array.from(b.slice(i, j + 1))); i = j + 1; } else i++; } return out; };
  const client = { send: async (m) => { split(e.midi([...m], Math.ceil(Math.max(2, def.gapAfter(m)) / 0.363))); }, request: async (m, o) => { const from = e.sent.length; e.midi([...m], 60); let r; for (let k = 0; k < 90 && !(r = split(e.sent.slice(from)).find((x) => o.match(null, x))); k++) e.tick(60); if (!r) throw new Error('no answer'); return { raw: r }; } };
  const g = { client }; g.ctx = ctx; const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t) };
  return { e, g, ctx, api, toasts, send: async (o) => { for (const m of list(o)) { assert.equal(def.skipOnSend(Uint8Array.from(m)), null); await client.send(m); } }, writes: () => e.ops.filter((x) => x[0] === 'write').map((x) => x[1]) };
}
test('2.4: who it is, the sound playing, programs read, played, stored, empty', opt('24'), async () => {
  const { e, api, ctx, send, writes } = unit('24'), s = sound.slots; same(e.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), [0xf0, 0x7e, 0, 6, 2, 0x47, 0x64, 0, 0, 0, 2, 4, 0, 1, 0xf7]);
  same(await s.fetch(api, 0, 8), demoSound(8)); same(await sound.fetch(api), demoSound(8)); assert.equal(await s.fetchName(api, 0, 97), '(empty)'); await assert.rejects(s.fetch(api, 0, 97), /empty/); assert.deepEqual(writes(), [SETTINGS]); // the program change kept the settings
  const x = D.setName(demoSound(61), 'Stored here'); await send(s.store(0, 97, ctx, x)); assert.deepEqual(writes(), [SETTINGS, FIRST + 97]); assert.equal(await s.stored(api, 0, 97, x), true); assert.equal(await s.stored(api, 0, 96, x), false); same(await sound.fetch(api), demoSound(8));
  await send(sound.sendAll.build(x)); same(await sound.fetch(api), x); await send(D.playMessage(3)); same(await sound.fetch(api), demoSound(3)); await send(s.recall(0, 99, ctx)); same(await sound.fetch(api), demoSound(99)); assert.equal(writes().filter((p) => p !== SETTINGS).length, 1);
});
for (const v of ['24', '23']) test(`${v}: every control of the sound lands in its own byte of the sound playing`, opt(v), async () => {
  const { api, ctx, send, writes } = unit(v); await sound.slots.fetch(api, 0, 5); const d = await sound.fetch(api), was = writes().length;
  for (const p of P.SOUND) { writeParam(d, p, readParam(d, p) === p.max ? p.min : p.max); await send(sound.sendParam(p, 0, d, ctx)); }
  same(await sound.fetch(api), d); assert.equal(writes().length, was);
});
for (const v of ['24', '23']) test(`${v}: every setting, kept by a program change; the sound that was not stored comes back`, opt(v), async () => {
  const { e, api, send, ctx, toasts, writes } = unit(v), d = await settings.fetch(api); assert.equal(d[D.VERSION_AT], v === '24' ? 4 : 3); await send(sound.slots.recall(0, 7, ctx));
  const mine = D.setName(demoSound(20), 'Not stored'); await send(sound.sendAll.build(mine)); api.data = await settings.fetch(api); assert.equal(api.data[S.program], 7);
  for (const p of P.SETTINGS_PARAMS.filter((q) => q.key !== 'channel')) { const t = { ...p, ...(p.dynamic?.(api.data) ?? {}) }; writeParam(api.data, p, t.options ? (readParam(api.data, p) === t.options.at(-1)[0] ? t.options[0][0] : t.options.at(-1)[0]) : readParam(api.data, p) === p.max ? p.min : p.max); }
  if (v === '23') { api.data[S.receive] = 1; api.data[S.keyProgram] = 7; } // not in this OS
  api.data[S.channel] = 5; const want = api.data.slice(); await settings.actions[0].run(api); same(await settings.fetch(api), want); same(await sound.fetch(api), mine); assert.match(toasts.at(-1), /channel 5/);
  assert.ok(writes().every((p) => p === SETTINGS)); const again = new M.Ewi({ version: v, flash: e.flash }); again.tick(1500); same(D.settingsIn(D.parse(Uint8Array.from(again.midi(D.askSettings(), 60))).page), want); // the unit starts with them
});
test('2.4: a store after its backup, Put back: the flash holds the old sound again', opt('24'), async () => {
  const { e, api, g, ctx, send } = unit('24'), saved = [], x = demoSound(61), page = () => e.flash.slice((FIRST + 5) * 256, (FIRST + 5) * 256 + 199); g.entry = { id: 'akai-ewi4000s' }; g.host = { library: { put: async (b) => saved.push(b) } }; api.confirm = async () => true;
  const out = D.storeMessage(5, x); assert.equal(await def.beforeWrite(api, [out]), true); assert.equal(saved[0].bytes.length, 99 * 206); await send(sound.slots.store(0, 5, ctx, x)); assert.deepEqual(await def.afterSend(api, [out]), { lost: [], unread: [] }); same(page(), x); await T.putBack.run(api); same(page(), demoSound(5));
});
test('2.4: the dump of everything is read and never writes; the key programs', opt('24'), async () => {
  const { e, api, writes } = unit('24'), all = []; for (const s of def.fullDump.filter((x, i) => i % 9 === 7 || i > 96)) { const r = Uint8Array.from(e.midi([...s.bytes()], 40)); assert.ok(s.accept(r), s.label); all.push(r); }
  assert.deepEqual(writes(), []); const items = def.libraryItems(all); assert.equal(items.length, all.length - 1); same((await keys.fetch(api)).slice(0, 3), [0, 1, 2]); assert.ok(T.OWN.length);
});

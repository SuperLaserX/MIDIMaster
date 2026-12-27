// The Boss GT-10 editor against the unit's own OS 1.02 (tools/boss/gt10/gt10.mjs): whole messages at its MIDI IN, read back from the unit.
// Needs re/roland/gr/gt10.img and the scripts of tools/; without them the test is left out.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installFakeDom } from './helpers/fakedom.js';
import { wrongHeaders } from './helpers/roland-header.js';
import { hex } from './helpers/gt100-checks.js';
import { writeParam } from '../js/core/model/memmap.js';
import def, { P, _test as T } from '../js/devices/defs/boss-gt10.js';

const file = (p) => fileURLToPath(new URL(p, import.meta.url)), ROOT = process.env.MIDIMASTER_ROOT ?? file('..');
const skip = existsSync(`${ROOT}/re/roland/gr/gt10.img`) && existsSync(`${ROOT}/tools/boss/gt10/gt10.mjs`) ? false : 'no GT-10 OS here';
const { patch, system, quick } = T, U8 = (m) => Uint8Array.from(m), ctx = { deviceId: 0, channel: 0, names: {} };
let U, restore; before(async () => { restore = installFakeDom(); if (!skip) { process.chdir(ROOT); U = await import(new URL(`file:///${ROOT.replace(/\\/g, '/').replace(/\/$/, '')}/tools/boss/gt10/gt10.mjs`).href); } }); after(() => restore?.());
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; };
const fill = (d, params) => { for (const p of params) if (!/_group$/.test(p.key)) writeParam(d, p, p.options ? p.options[Math.floor(rnd() * p.options.length)][0] : p.min + Math.floor(rnd() * (p.max - p.min + 1))); return d; };
const randomPatch = () => P.fit(fill(P.blank(), P.PARAMS)), randomSystem = () => P.fitSystem(fill(P.initSystem(), P.SYSTEM_PARAMS));
/** The unit as the page's client: requests are answered by the OS, writes go in as whole messages. */
const api = (b) => { const client = { send: async (m) => { U.talk(b, Array.from(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of U.split(U.talk(b, Array.from(m)))) if (collect({ raw: U8(r) }, U8(r))) n++; if (!n) throw new Error('No answer'); complete(); } }; return { ctx, g: { client, ctx: {} }, toast() {} }; };
const put = (b, msgs) => { U.talk(b, msgs.flatMap((m) => Array.from(m))); b.run(2e8); };
const diff = (a, z) => Array.from(a).flatMap((x, i) => (x === z[i] ? [] : [`${i.toString(16)}: ${x} ${z[i]}`])).slice(0, 12);

test('GT-10 (its own OS): patches, edits, the chain, memories, system and quick settings go in and come back the same', { skip }, async () => {
  const b = U.up(), a = api(b), send = (msgs) => put(b, msgs);
  assert.deepEqual(U.split(U.talk(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0], [0xf0, 0x7e, 0, 6, 2, 0x41, 0x2f, 2, 0, 0, 0, 0, 0, 0, 0xf7]);
  // the live patch, whole and by single changes
  for (let i = 0; i < 4; i++) { const d = randomPatch(); send(patch.sendAll.build(d, ctx)); assert.deepEqual(diff(await patch.fetch(a), d), []); }
  const d = randomPatch(); send(patch.sendAll.build(d, ctx)); const next = randomPatch(); let n = 0;
  for (const p of P.PARAMS) { if (/^name_|_group$|^fx\d_auto_riff_phrase_|^as\d/.test(p.key) || n++ % 8) continue; p.set ? p.set(d, p.get(next)) : (d[p.offset] = next[p.offset]); U.talk(b, Array.from(p.send(0, ctx, d))); }
  assert.deepEqual(diff(await patch.fetch(a), d), []); patch.nameField[0].set(d, 'Its name {}'); U.talk(b, patch.nameField[0].send(d, ctx)); assert.equal(patch.name(await patch.fetch(a)), 'Its name {}');
  // every place an element of the chain can take
  for (const e of [0, 2, 3, 7, 12, 16, 17, 18]) for (const i of P.placesFor(P.chainOf(d), e).filter((_x, k, l) => k % 6 === 0 || k === l.length - 1)) { const c = U8(d), p = P.PARAMS.filter((x) => /^chain_/.test(x.key))[e]; p.set(c, i); U.talk(b, p.send(0, ctx, c)); assert.equal(hex((await patch.fetch(a)).slice(P.CHAIN, P.CHAIN + 18)), hex(c.slice(P.CHAIN, P.CHAIN + 18)), `${p.key} ${i}`); }
  // memories: store, names, choosing
  const e = randomPatch(); patch.nameField[0].set(e, 'STORED HERE'); send(patch.slots.store(0, 150, ctx, e)); assert.equal(await patch.slots.stored(a, 0, 150, e), true); assert.equal(await patch.slots.stored(a, 0, 151, e), false);
  const names = []; await patch.slots.scanBank(a, 0, (i, x) => { names[i] = x; }); assert.equal(names.length, 200); assert.equal(names[150], 'STORED HERE'); assert.deepEqual(diff(await patch.slots.fetch(a, 0, 150), P.stored(e)), []); assert.deepEqual(diff(await patch.slots.fetch(a, 1, 3), await T.fetchMemory(a, 1, 3)), [], 'the chosen preset is the one of that memory');
  const other = []; await patch.slots.scanBank(a, 1, (i, x) => { other[i] = x; }); assert.equal(other.length, 200); assert.equal(patch.name(await T.fetchMemory(a, 1, 199)), other[199]); assert.deepEqual(diff(await patch.slots.fetch(a, 1, 199), await T.fetchMemory(a, 1, 199)), []);
  // system settings, category names, program map
  for (let i = 0; i < 3; i++) { const s = randomSystem(); system.nameField[i].set(s, `CAT ${i}`); send(system.sendAll.build(s, ctx)); assert.deepEqual(diff(await system.fetch(a), s), []); }
  // quick settings
  const q = await quick.slots.fetch(a, 0, 0); assert.deepEqual(diff(P.fitQuick(q), q), []); const r = randomPatch(); q.set(r); quick.nameField[20].set(q, 'MY SYNTH'); send(quick.slots.store(0, 7, ctx, q)); assert.deepEqual(diff(await quick.slots.fetch(a, 0, 7), P.fitQuick(q)), []); assert.equal(await quick.slots.stored(a, 0, 6, q), false); assert.equal((await quick.slots.fetch(a, 1, 19)).length, P.QUICK_SIZE);
  // all of it is still there after the power was off
  const drive = async (mode) => { const s = await system.fetch(a), p = P.SYSTEM_PARAMS.find((x) => x.key === 'usb_driver_mode'); s[p.offset] = mode; U.talk(b, p.send(mode, ctx, s)); b.run(6e8); return U.up(6e8, U.save(b)); };
  const z = await drive(0), y = api(z); assert.equal(await patch.slots.stored(y, 0, 150, e), true); assert.equal(await quick.slots.stored(y, 0, 7, q), true); assert.equal(system.nameField[2].get(await system.fetch(y)), 'CAT 2');
  // in the other USB driver mode the MIDI connectors are off after the next start
  assert.deepEqual(U.rq(await drive(1), [0x60, 0, 0, 0], [0, 0, 0, 16]), []);
});

test('GT-10 (its own OS): a message with another header changes nothing', { skip }, async () => {
  const b = U.up(), a = api(b), d = await patch.fetch(a), was = hex(d), p = P.byKey.get('comp_sustain'), v = d[p.offset] === 9 ? 8 : 9; d[p.offset] = v; const good = p.send(v, ctx, d);
  // (this OS does not look at the checksum: a wrong one is taken, so the editor's own must be right by itself)
  for (const [name, message] of wrongHeaders(good, P.MODEL)) if (!/checksum/.test(name)) { U.talk(b, Array.from(message)); assert.equal(hex(await patch.fetch(a)), was, name); }
  assert.equal(U.sum(good.slice(7, -2)), good.at(-2));
  U.talk(b, Array.from(good)); assert.equal((await patch.fetch(a))[p.offset], v);
});

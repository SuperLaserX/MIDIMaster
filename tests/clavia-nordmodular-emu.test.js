// The Nord Modular editor against the unit's own OS 3.03 in an emulator (tools/clavia/nm-emu.mjs). Skipped without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/clavia-nordmodular.js';
import * as D from '../js/devices/defs/clavia-nordmodular-data.js';
import { MODULES } from '../js/devices/defs/clavia-nordmodular-modules.js';
import { kitFor } from '../js/devices/defs/clavia-nordmodular-kit.js';
import { assign } from '../js/devices/defs/clavia-nordmodular-page.js';
import * as G from '../js/core/ui/patchbay/graph.js';
import { loadObject, readBankNames } from '../js/devices/generic/objects.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';
import { openUnit, rest } from './helpers/nordmodular.mjs';

const lab = await import('../tools/clavia/nm-emu.mjs').catch(() => null);
let has = false; try { has = !!lab?.osImage?.().length; } catch { has = false; }
const skip = !has;
const [P, S] = def.objects, PATCHES = 're/clavia/docs/nm/ref/patches/';

function unit() {
  const l = lab.NmLab.open({ lcdE: 2, lcdRs: 1 }), b = l.b; let part = null; b.pcOut.length = 0;
  const take = () => { const o = []; for (const x of b.pcOut) { if (x === 0xf0) part = [x]; else if (part) { part.push(x); if (x === 0xf7) { o.push(part); part = null; } } } b.pcOut.length = 0; return o; };
  // runs until the unit has answered (an answer may be several packets), or for a value, which gets no answer, a moment
  const handle = (m) => { b.pcIn.push(...m); const quiet = D.commandOf(m) === 0x13, out = []; for (let k = 0; k < 400; k++) { b.run(5e4); out.push(...take()); const r = out.findLast((x) => D.isAck(x) || D.isError(x) || (D.isPacket(x) && D.commandOf(x) & 2)); if (!b.pcIn.length && !part && (quiet ? k > 2 : r)) break; } if (!quiet) { b.run(4e5); out.push(...take()); } return out; };
  return { handle, b, idle: (n) => { b.run(n); return take(); } };
}
/** What the unit holds now, read apart from the editor. */
function held(h, slot) {
  const id = h(D.askPatch(slot)).find(D.isAck)[6], p = D.emptyPatch(''); for (const part of D.PARTS) D.readSections(h(D.askPart(slot, id, part)).filter(D.isPacket).flatMap((m) => D.packetData(m)), p); return p;
}
const cable = (c) => { const a = [c.from, c.fromOut, c.fromPin].join(), b = [c.to, 0, c.toPin].join(); return [...(c.fromOut || a < b ? [a, b] : [b, a]), c.color].join(' '); };
/** Order aside, and without the values the unit moves itself (a sequencer's running step). */
const plain = (p) => ({ name: p.name, head: { ...p.head, _c: 0 }, knobs: p.knobs, morphs: p.morphs, morphKeys: p.morphKeys, controls: p.controls.map((c) => [c.cc, c.area, c.module, c.param].join()).sort(), morphMap: p.morphMap.map((m) => [m.area, m.module, m.param, m.group, m.range].join()).sort(), areas: p.areas.map((A) => ({ cables: A.cables.map(cable).sort(), modules: [...A.modules].sort((x, y) => x.index - y.index).map((m) => [m.type, m.index, m.x, m.y, m.name, m.values.map((v, i) => (/^Rec/.test(D.paramsOf(m.type)[i][0]) ? '-' : v)).join()].join(' ')) })) });

test('the editor and the OS agree: every module, live edits, memories, settings, a dump', { skip, timeout: 1200e3 }, async (t) => {
  const l = unit(), o = await openUnit(def, l.handle, { timeout: 60000 }), { g, u, errors } = o, kit = kitFor(() => u.patch), check = async (what) => { await u.slot.tail; await rest(5); await u.slot.tail; assert.equal(errors.length, 0, `${what}: ${errors[0]?.message}`); assert.deepEqual(plain(held(l.handle, u.at)), plain(u.patch), what); };
  await t.test('every module type goes in and comes back, 20 at a time', async () => {
    const types = Object.keys(MODULES).map(Number); await loadObject(g, P);
    for (let i = 0; i < types.length; i += 20) { const p = D.emptyPatch(`Types ${i}`); types.slice(i, i + 20).forEach((ty, n) => { const m = D.newModule(ty, n + 1, n % 5, Math.floor(n / 5) * 12); m.values = m.values.map((_, k) => (i + n + k) % (D.paramsOf(ty)[k][1] + 1)); p.areas[n % 2].modules.push(m); }); await u.load(p).catch((e) => { throw new Error(`types from ${i}: ${errors[0]?.message ?? e.message}`); }); await check(`types from ${i}`); }
  });
  await t.test('live edits: add, wire, turn, assign, move, rename, delete, undo', async () => {
    await u.load(D.emptyPatch('Live')); const steps = [
      () => u.change(null, (p) => { for (const [ty, i, x, y] of [[1, 1, 0, 0], [7, 2, 0, 3], [51, 3, 1, 0], [20, 4, 1, 7], [4, 5, 1, 13]]) G.add(p.areas[1], D.newModule(ty, i, x, y, `m${i}`), kit); }),
      () => u.change(null, (p) => { G.connect(p.areas[1], { module: 2, out: 1, pin: 0 }, { module: 3, out: 0, pin: 0 }, kit); G.connect(p.areas[1], { module: 1, out: 1, pin: 1 }, { module: 4, out: 0, pin: 1 }, kit); G.connect(p.areas[1], { module: 3, out: 1, pin: 0 }, { module: 5, out: 0, pin: 0 }, kit); }),
      () => { for (let v = 0; v < 60; v += 7) u.value('t', 1, 3, 3, v); },
      () => u.change(null, (p) => { const x = { area: 1, module: 3, param: 3 }; assign.knob(p, x, 4); assign.control(p, x, 74); assign.morph(p, x, 1, 30); assign.knob(p, { area: 2, module: 1, param: 1 }, 6); p.morphKeys[1] = 1; }),
      () => u.change(null, (p) => { G.move(p.areas[1], new Set([2]), 1, 2, kit); G.moduleAt(p.areas[1], 3).name = 'Renamed'; p.name = 'Live 2'; p.head.voices = 8; p.head.bend = 12; }),
      () => u.change(null, (p) => { G.remove(p.areas[1], new Set([3]), kit); D.sweep(p); }), () => u.step(true), () => u.step(false), () => { while (u.slot.history.past.length > 1) u.step(true); },
    ];
    for (const [i, s] of steps.entries()) { s(); await check(`step ${i + 1}`); }
  });
  await t.test('module lights: every one arrives at its module, after an upload and after edits', async () => {
    // the sound chips are not there: what the OS would read from them is put in its hands (after the call at 116b2a)
    const { cpu } = l.b, step = cpu.step, one = (a, i) => (i * 3 + a) % 2, two = (a, i) => i * 100 + a; let lamps = true;
    cpu.step = function () { if (cpu.pc === 0x116b2e) { const e = cpu.a[4], a = l.b.read16(e) >> 8, i = l.b.read16(e) & 255; cpu.d[0] = lamps && D.LAMPS.level.concat(D.LAMPS.gate, D.LAMPS.rate).includes(u.patch.areas[a].modules.find((m) => m.index === i)?.type) ? one(a, i) : two(a, i); } return step.call(cpu); };
    try {
      const p = D.emptyPatch('Lights'), put = (a, t, i, n) => p.areas[a].modules.push(D.newModule(t, i, n % 6, Math.floor(n / 6) * 6)); let n = 0;
      for (const [k, t] of [20, 24, 25, 46, 84, 2, 21, 26, 110, 15].entries()) put(1, t, 40 - k * 3, n++); for (const [k, t] of [40, 103, 104, 80, 105, 127, 2, 27, 28, 29, 24, 24, 24, 24, 24, 24].entries()) put(0, t, 5 + k * 2, n++);
      const seen = async (what) => { for (const m of l.idle(2.5e7)) transportSay(m); let c = 0; for (const list of ['lamps', 'meters']) for (const [a, i] of D.lightOrder(u.patch, list)) { const v = list === 'lamps' ? one(a, i) : two(a, i); assert.equal(u.lights()(a, i) ?? 0, v, `${what} ${list} ${a}:${i}`); c++; } return c; };
      const transportSay = (m) => o.transport.emit('sysex', Uint8Array.from(m)); await u.load(p); assert.equal(await seen('upload'), 26);
      u.change(null, (q) => { G.remove(q.areas[1], new Set([37, 25]), kit); G.add(q.areas[1], D.newModule(20, 2, 9, 0), kit); G.add(q.areas[0], D.newModule(90, 1, 9, 0), kit); }); await check('edit'); assert.equal(await seen('edit'), 26);
    } finally { cpu.step = step; }
  });
  await t.test('the voices shown are the voices given', { skip: !fs.existsSync(PATCHES) }, async () => {
    const files = fs.readdirSync(PATCHES).sort(); for (let i = 3; i < files.length; i += 71) { const p = D.fromFile(fs.readFileSync(PATCHES + files[i], 'latin1')); p.name = 'File'; p.head.voices = 32; await u.load(p); await check(files[i]); assert.equal(u.voices[0], D.voicesFor(p, 4), files[i]); }
  });
  await t.test('memories: store, names, play, read through slot D, empty places', async () => {
    const p = D.unpack(D.pack(u.patch)); p.name = 'Stored'; await u.load(p); await u.store(2, 5); const d = held(l.handle, 3); await u.keep(Object.assign(D.unpack(D.pack(p)), { name: 'Through D' }), 2, 7); await new Promise((r) => setTimeout(r, 1400)); await u.slots[3].tail;
    assert.deepEqual(plain(held(l.handle, 3)), plain(d), 'slot D has its own patch again'); await readBankNames(g, P, 2); assert.equal(g.slotNames.patch.get('2:5'), 'Stored'); assert.equal(g.slotNames.patch.get('2:7'), 'Through D'); assert.equal(g.slotNames.patch.get('2:6'), '(empty)');
    await u.load(D.emptyPatch('Other')); assert.equal(await u.recall(2, 6), null); await u.recall(2, 5); assert.equal(u.patch.name, 'Stored'); await check('recall'); assert.deepEqual(errors, []);
  });
  await t.test('settings', async () => { const d = Uint8Array.from(await loadObject(g, S)); d[4] = 133; d[9] = (-20) & 255; d[33] = 16; const e = S.nameField.set(d, 'Lab'); S.sendParam(null, 0, e, g.ctx); await rest(250); await u.slots[0].tail; assert.deepEqual(await loadObject(g, S), e); assert.deepEqual(errors, []); });
  await t.test('a complete dump of bank 3, and back into an emptied memory', async () => {
    const steps = [def.fullDump[0], ...def.fullDump.slice(1 + 2 * 99, 1 + 2 * 99 + 9)].map((s) => ({ ...s, timeout: 20000 })), run = await runFullDump({ transport: g.transport, client: g.client, ctx: g.ctx }, steps); assert.deepEqual(run.results.map((r) => !!r.count), [true, false, false, false, false, false, true, false, true, false]);
    await def.afterFullDump({ g, ctx: g.ctx, results: run.results }); await u.slots[3].tail; const msgs = run.results.flatMap((r) => r.messages); l.handle(D.ask.erase(2, 5)); l.handle(D.ask.erase(2, 7)); assert.equal(D.namesIn(l.handle(D.ask.names(2, 0)).find(D.isAck)).list.filter(([b]) => b === 2).length, 0);
    for (const m of msgs) { const w = def.awaitOnSend(m, null); assert.ok(l.handle(m).some((r) => w.answer(r) && w.ok(r))); } assert.deepEqual(D.namesIn(l.handle(D.ask.names(2, 0)).find(D.isAck)).list.map((x) => x[2]), ['Stored', 'Through D']);
  });
  g.destroy();
});

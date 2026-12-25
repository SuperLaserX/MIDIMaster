// DigiTech RP-20 (js/devices/defs/digitech-rp20*.js): the unit's records, the messages, the editor's page, live changes,
// settings and translator, against the simulator. The check against the unit's own OS: digitech-rp20-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { M } from '../js/devices/defs/digitech-rp20.js';

const { def, P, X, N } = M, [prog, sett] = def.objects, { AT, START } = P;
const view = (p, d, ctx = {}) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p), par = (key) => M.programParams.find((p) => p.key === key);
const change = (d, key, v, ctx) => { const p = view(par(key), d, ctx); writeParam(d, p, v, ctx); return prog.sendParam(p, v, d, ctx); };
const kinds = (l) => (l || []).map((m) => X.parse(m).kind);
X.timing.after = 0;
/** An api on the simulator, as the app calls an object's functions. */
function apiOf(ctx = { channel: 0, loaded: new Set(), data: {} }) {
  const sim = def.simulate(), sent = [], put = (m) => { sent.push(Array.from(m)); X.seen('out', m); const r = sim.handle(m) || []; r.forEach((x) => X.seen('in', x)); return r; };
  const client = { send: async (m) => { put(m); }, request: async (m, { match }) => { const r = put(m).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return r; } };
  return { sim, sent, ctx, g: { client }, send: (l) => l.forEach(put), toast() {}, confirm: async () => true };
}
const messages = (d) => X.playMessages(d, 0).map(X.parse);
const linked = (config) => { const d = P.make(config, `Test ${config}`), T = P.targets(d); for (let l = 0; l < 16; l++) { const t = T[(l * 11 + config) % T.length]; P.setLink(d, l, { source: [7, 158, 164, 138, 148, 139, 149, 128, 1, 170, 20, 21, 22, 23, 24, 25][l], module: t.module, param: t.param, max: t.max, min: 0 }); } M.runSources(d); return d; };

test('RP-20: every algorithm at every size shows a card for each value, with a text, and comes back from its messages', () => {
  assert.equal(P.CONFIGS.length, 15); assert.equal(new Set(P.CONFIGS.map((c) => c.name)).size, 15); assert.deepEqual(P.CONFIGS.map((c) => c.rec).sort((a, b) => a - b), Array.from({ length: 15 }, (_, i) => i));
  for (const c of P.CONFIGS) for (let a = 0; a < Math.max(...c.sizes.map((z) => P.ALG[z].length)); a++) {
    const d = P.make(c.v, `T ${a}`); c.sizes.forEach((z, k) => P.setAlgorithm(d, k, (a + k) % P.ALG[z].length)); assert.deepEqual(M.fromMessages(messages(d)), d, `${c.name} ${a}`);
    if ((a + c.v) % 7) continue;
    const cards = M.programParams.filter((p) => !view(p, d).hidden);
    for (const p of cards) { const q = view(p, d), x = readParam(d, q); if (q.options) assert.ok(q.options.some(([v]) => v === x), `${c.name} ${p.key} ${q.label} ${x}`); else if (q.control !== 'text') assert.ok(x >= q.min && x <= q.max, `${p.key} ${x}`); }
    assert.equal(cards.filter((p) => /^e\d_v\d+$/.test(p.key)).length, c.sizes.reduce((n, _z, k) => n + P.moduleOf(d, k).params.filter((p) => !p.hidden).length, 0));
  }
});

test('RP-20: links and their sources in messages and in records; a footswitch works one way in all its links', () => {
  const { record } = def.simulate(); for (const c of P.CONFIGS) { const d = linked(c.v); assert.deepEqual(M.fromMessages(messages(d)), d, c.name); for (let k = 0; k < c.sizes.length; k++) d[P.slotAt(k) + 2] = P.OWN; assert.deepEqual(P.decode(record(d)), d, `${c.name} as a record`); }
  const d = P.make(3, 'Switch'), set = (l, v) => writeParam(d, view(par(`l${l}_src`), d), v, {}); set(0, 160); set(1, 164); set(2, 170); assert.deepEqual(P.linksOf(d).slice(0, 3).map((x) => x.source), [170, 164, 170]); set(0, 160); assert.deepEqual(P.linksOf(d).slice(0, 3).map((x) => x.source), [160, 164, 160]);
  assert.ok(P.targets(d).every((t) => !/sweep/.test(t.label)));
  // an LFO on the type of a reverb would keep the unit busy: not offered, and an LFO as the new source moves another value
  const v = P.make(3, 'Slow'); P.setAlgorithm(v, 0, P.ALG[1].findIndex((m) => m.name === 'Stereo Reverb')); const type = P.targets(v).find((t) => / Reverb: Type$/.test(t.label)), code = type.module * 64 + type.param, to = () => view(par('l0_to'), v).options.some(([x]) => x === code);
  writeParam(v, view(par('l0_src'), v), 20, {}); writeParam(v, view(par('l0_to'), v), code, {}); assert.ok(to()); writeParam(v, view(par('l0_src'), v), 138, {}); assert.ok(!to()); assert.equal(P.linksOf(v)[0].module, 7);
  // a new algorithm takes the links of the old one away, another configuration keeps those of the effects it keeps
  const e = P.make(3, 'Keep'); P.setAlgorithm(e, 0, 9); P.setLink(e, 0, { source: 7, module: P.EFFECT, param: 3, max: 50, min: 0 }); const alg = P.moduleOf(e, 0).name; P.setConfig(e, P.CONFIGS.findIndex((c) => c.rec === 2)); assert.equal(P.moduleOf(e, 0).name, alg); assert.equal(P.linksOf(e)[0].source, 7); P.setAlgorithm(e, 0, 3); assert.equal(P.linksOf(e)[0].source, P.FREE);
});

test('RP-20: messages, pauses and what is held back', () => {
  const m = X.valueMessage(P.make(3, 'x'), P.OUT, 2, 200, 2); assert.deepEqual(Array.from(m), [0xf0, 0, 0, 0x10, 2, 0x4b, 0x18, 0, 10, 0, 2, 1, 72, 0xf7]);
  for (const x of X.write(linked(5), 7, { channel: 0, loaded: new Set() })) { assert.equal(def.skipOnSend(x), null); assert.ok(def.gapAfter(x) >= 500); assert.ok(Array.from(x.slice(1, -1)).every((v) => v < 128)); if (def.isRequest(x)) assert.equal(x[6], 0x11); }
  for (const c of [0x02, 0x20, 0x21, 0x22, 0x30, 0x40, 0x41, 0x47, 0x48, 0x55]) assert.match(def.skipOnSend(X.msg(0, c, [0, 0, 0, 0, 0, 0])), /restart or clear/);
  assert.match(def.skipOnSend(X.storeMessage(120, 0)), /wrong number/); assert.match(def.skipOnSend(X.msg(0, 0x14, X.pairs([31, 9, 1, 0]))), /preset/); const s = M.def.objects[1].init(); assert.equal(def.skipOnSend(X.settingsMessage(s, 0)), null); s[X.S.switches + 1] = 1; assert.match(def.skipOnSend(X.settingsMessage(s, 0)), /footswitch 1/);
  for (const n of [0x7f, 8]) { const [r] = def.simulate().handle(X.msg(0, 0x23, X.pairs([n]))), x = X.parse(r); assert.equal(x.kind, 'modules'); assert.equal(x.mods.length, n === 8 ? 1 : 11); assert.match(def.skipOnSend(r), /an answer/); }
  const other = Uint8Array.from(m); other[5] ^= 1; assert.equal(def.recognise(other), false);
});

test('RP-20: reads what plays, stored programs, names and preset values', async () => {
  const api = apiOf(), d = await prog.fetch(api); api.ctx.data.program = d; assert.equal(P.nameOf(d), 'Demo 1'); assert.ok(X.isLive(api.ctx)); assert.match(prog.warning(api.ctx), /^Changes go to the program/);
  for (const [bank, i] of [[1, 5], [0, 14], [1, 99]]) { const r = await prog.slots.fetch(api, bank, i); assert.equal(P.nameOf(r), `Demo ${i + 1}`); assert.equal(X.waiting(r).length, 0); }
  const names = []; await X.readNames(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, N); assert.equal(names[41], 'Demo 42');
  const ctx = { channel: 0, loaded: new Set(), data: {} }, old = apiOf(ctx), was = old.g.client.request; old.g.client.request = async (m, o) => { const r = Uint8Array.from(await was(m, o)); if (X.parse(r).kind === 'name') r[12] = 0x49; return r; }; await assert.rejects(X.readProgram(old, 0, 1), /made for OS 1\.50/);
});

test('RP-20: Send makes the unit play the program, only Store writes its memory', async () => {
  const api = apiOf(), { ctx, sim } = api, d = await prog.fetch(api); ctx.data.program = d; const e = linked(9); d.set(e); assert.equal(change(d, 'r67', 50, ctx), null, 'the unit plays another program'); assert.match(prog.warning(ctx), /does not play this program/);
  const list = prog.sendAll.build(d, ctx); assert.ok(!kinds(list).includes('store')); api.send(list); assert.deepEqual(sim.state.playing, d); assert.equal(sim.state.user.size, 0); assert.ok(X.isLive(ctx));
  api.send(prog.slots.store(0, 7, ctx, d)); assert.deepEqual(sim.state.user.get(7), d); assert.match(prog.slots.storeQuestion(0, 7, ctx, d), /user program 8\?/);
});

test('RP-20: live changes reach the program that plays, from every kind of value', async () => {
  const api = apiOf(), { ctx, sim } = api, d = await prog.fetch(api); ctx.data.program = d; d.set(P.make(P.CONFIGS.findIndex((c) => c.rec === 1), 'Live')); api.send(prog.sendAll.build(d, ctx));
  const go = (key, v) => { const out = change(d, key, v, ctx); assert.ok(out?.length, `${key} goes out`); for (const m of out) for (const r of (X.seen('out', m), sim.handle(m)) || []) { X.seen('in', r); const next = prog.receive(r, d, ctx); if (next) d.set(next); } assert.deepEqual(sim.state.playing, d, key); assert.ok(X.isLive(ctx)); };
  for (const [key, v] of [['r67', 60], ['r65', 30], ['e1_alg', 5], ['e1_v0', 33], ['e1_on', 0], ['e1_pre', 2], ['e1_v1', 20], ['r11', 2], ['l0_src', 170], ['l0_to', P.OUT * 64 + 2], ['l0_max', 80], ['l1_src', 138], ['lfo0s', 40], ['l0_src', P.FREE], ['config', 9]]) go(key, v);
});

test('RP-20: a link to a footswitch changes the settings memory: the question names it, the settings before are kept and put back', async () => {
  const api = apiOf(), { ctx, sim } = api, way = (bank, i) => (sim.state.settings[X.S.switches + 3 * (10 * bank + i) + 1] >> 5) & 3, act = prog.actions.find((a) => a.label === 'Put back footswitches');
  const d = P.make(3, 'Links'); ctx.data.program = d; writeParam(d, view(par('l0_src'), d), 160, {}); writeParam(d, view(par('l1_src'), d), 174, {});
  X.same(ctx); assert.match(prog.sendAll.question(d, ctx), /^The links also set footswitch 2 to "Link, on and off" and footswitch 6 to "Link, while held" .*could not read how they are set now.*cannot put them back/); assert.equal(act.available(), false);
  await prog.fetch(api); assert.match(prog.sendAll.question(d, ctx), /They then load no program\. Put back footswitches sets them as before\.$/); assert.match(prog.slots.storeQuestion(0, 4, ctx, d), /user program 5\?.*footswitch 2/);
  assert.equal(prog.sendAll.question(P.make(3, 'None'), ctx), null); assert.equal(kinds(prog.sendAll.build(P.make(3, 'None'), ctx))[0], 'value');
  sim.state.footBank = 2; sim.state.settings[X.S.switches + 3 * 25 + 1] |= 0x20; // changed on the unit since: footswitch 6 of bank 3 was a link, on and off
  const list = prog.sendAll.build(d, ctx); assert.equal(kinds(list)[0], 'askSettings'); api.send(list); assert.deepEqual([way(2, 1), way(2, 5), way(0, 1)], [1, 2, 0]); assert.equal(act.available(), true);
  sim.state.footBank = 0; assert.ok(kinds(change(d, 'l0_max', 40, ctx)).every((k) => k !== 'askSettings'), 'a footswitch that is linked already: no new read'); api.send([X.linkMessage(d, 0)]); assert.equal(way(0, 1), 1);
  let asked = ''; const before = api.sent.length; await act.run({ ...api, confirm: async (_t, q) => { asked = q; return false; } }); assert.ok(api.sent.slice(before).every((m) => m[6] !== 0x12)); assert.equal(act.available(), true);
  assert.match(asked, /^Set bank 1, footswitch 2 to "Program", bank 1, footswitch 6 to "Program", bank 3, footswitch 2 to "Program" and bank 3, footswitch 6 to "Link, on and off"\?/);
  await act.run(api); assert.deepEqual([way(2, 1), way(2, 5), way(0, 1), way(0, 5)], [0, 1, 0, 0]); assert.equal(act.available(), false); assert.equal(X.isLive(ctx, d), false);
  // MIDI merge on: the unit takes no settings; what was kept stays
  api.send(prog.sendAll.build(d, ctx)); const was = sim.handle; sim.handle = (m) => (X.parse(m)?.kind === 'settings' ? [] : was(m)); await assert.rejects(act.run(api)); assert.equal(act.available(), true); sim.handle = was; await act.run(api); assert.deepEqual([way(0, 1), way(0, 5)], [0, 0]);
  // a file: asked, and the settings read before
  assert.match(def.sendQuestion(X.playMessages(d, 0), ctx), /footswitch 2/); assert.equal(def.sendQuestion(X.playMessages(P.make(3, 'x'), 0), ctx), null); assert.deepEqual(kinds(def.rewriteOnSend(X.linkMessage(d, 0), ctx)), ['askSettings', 'links']); assert.equal(def.rewriteOnSend(X.noLinks(0), ctx), null);
  // a send that was only asked about does not make the editor believe that the unit plays it; the same list, sent, does
  const e = await prog.fetch(api), f = P.make(5, 'Asked'); const l = prog.sendAll.build(f, ctx); def.sendQuestion(l, ctx); assert.equal(X.isLive(ctx, f), false); assert.equal(X.isLive(ctx, e), true); api.send(l); assert.equal(X.isLive(ctx, f), true);
});

test('RP-20: while something waits, nothing of that effect goes out and the unit keeps what the editor knows of it', async () => {
  const api = apiOf(), { ctx } = api, d = await prog.fetch(api); ctx.data.program = d; d.set(P.make(3, 'Wait')); api.send(prog.sendAll.build(d, ctx)); const had = X.unit.mirror[P.slotAt(0)], name = d[AT.name]; d[AT.name] = 0x5a; // another change that did not go out
  assert.equal(change(d, 'e0_alg', 7, ctx), null); for (const [key, v] of [['e0_v0', 11], ['e0_on', 0], ['r67', 40]]) assert.equal(change(d, key, v, ctx), null, `${key} waits too`); assert.equal(X.unit.mirror[P.slotAt(0)], had); assert.equal(X.isLive(ctx), false);
  d[AT.name] = name; assert.equal(change(d, 'e0_v1', 12, ctx), null, 'the algorithm still waits'); api.send(prog.sendAll.build(d, ctx)); assert.ok(change(d, 'e0_v1', 13, ctx)?.length);
  assert.equal(X.isLive({ ...ctx, loaded: new Set() }), false, 'another connection: nothing known of its unit');
});

test('RP-20: settings, the program map and play', async () => {
  const api = apiOf(), d = await sett.fetch(api); api.data = d; assert.equal(await X.sendSettings(api), 0); d[X.S.map + 14] = 1; d[X.S.map + 15] = 60; assert.equal(await X.sendSettings(api), 1); await X.play(api, 1, 60); assert.deepEqual(api.sent.at(-1), [0xc0, 7]);
  await assert.rejects(X.play(api, 1, 99), /program map/); d[X.S.switches + 1] = 1; const n = api.sent.length; await assert.rejects(X.sendSettings(api), /would stop the unit/); assert.ok(api.sent.slice(n).every((m) => m[6] !== 0x12)); d[X.S.switches + 1] = 0;
  d[X.S.sysex] = 5; await X.sendSettings(api); assert.equal(api.sim.state.settings[X.S.sysex], 0, 'the SysEx channel stays');
  const act = sett.actions[0]; assert.equal(act.sends, true); assert.equal(await act.run({ ...api, confirm: async () => false }), false); assert.equal(await act.run(api), true);
  for (const p of M.settingsParams) { const q = view(p, d); if (q.control === 'text') continue; for (const v of [q.options[0][0], q.options.at(-1)[0]]) { writeParam(d, q, v, api.ctx); assert.equal(readParam(d, q), v, p.key); } } assert.equal(X.badSettings(d), '');
});

test('RP-20: files', () => {
  const a = linked(2), b = P.make(8, 'Second'), msgs = [...X.playMessages(a, 0), ...X.playMessages(b, 0), X.settingsMessage(sett.init(), 0)], items = def.libraryItems(msgs);
  assert.deepEqual(items.map((x) => [x.object, x.name]), [['program', 'Test 2'], ['program', 'Second'], ['settings', '']]); assert.deepEqual(items[0].data, a); assert.deepEqual(items[1].data, b); assert.deepEqual(prog.fromSyx(X.playMessages(a, 0)), a);
});

test('RP-20: translator', () => {
  const d = M.init(); P.setName(d, 'Mine'); const c = M.toCommon(d); assert.ok(c.effects.reverb && c.effects.delay); assert.deepEqual(M.fromCommon(c).data, d);
  const g = M.fromCommon({ ...c, extra: undefined, effects: { ...c.effects, distortion: { type: 'Fuzz', drive: 0.7, level: 0.8 } } }), back = M.toCommon(g.data); assert.ok(Math.abs(back.effects.reverb.time - c.effects.reverb.time) < 0.02); assert.ok(Math.abs(back.effects.delay.time - c.effects.delay.time) < 0.02); assert.equal(back.effects.distortion.type, 'Fuzz');
  assert.ok(M.fromCommon({ name: 'None', effects: {} }).report.dropped.length);
});

// The maker's programs are not in git: read from the OS image at run time.
const image = new URL('../re/fx/digitech-rp20/fw/rp20firmwarev11504.bin', import.meta.url);
test('RP-20: all 100 factory programs of the OS decode', { skip: !fs.existsSync(image) && 'image not present' }, () => {
  const rom = fs.readFileSync(image), names = new Set();
  for (let i = 0; i < N; i++) { const o = 0x616b7 + rom.readUInt32LE(0x61397 + 4 * i), d = P.decode(rom.subarray(o + 2, o + 2 + rom.readUInt16LE(o))); assert.ok(d, `program ${i + 1}`); names.add(P.nameOf(d)); for (const x of P.linksOf(d)) if (x.source !== P.FREE) assert.ok(P.targetOf(d, x), `program ${i + 1} link ${x.l + 1}`); } assert.ok(names.size > 90);
  for (const [m, x] of [[9, 'Treble'], [3, '15 kHz']]) assert.ok(P.PREAMP[m].rows.some((r) => r.label === x)); assert.equal(START.at(-1), P.ROWS);
});

// The PC2 and PC1X editor against the units' own operating systems (OS 4.00 and 2.02 on tools/kurzweil's board, over its MIDI port):
// what it reads, every kind of change it sends, and the words of the units' own pages. Skipped where those files are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import pc2 from '../js/devices/defs/kurzweil-pc2.js';
import pc1x from '../js/devices/defs/kurzweil-pc1x.js';
import * as M from '../js/devices/defs/kurzweil-pc2-model.js';
import { view } from '../js/devices/defs/kurzweil-pc2-params.js';
import { build, parse, MSG } from '../js/devices/defs/kurzweil-k2000-protocol.js';

const tool = new URL('../tools/kurzweil/pc_unit.mjs', import.meta.url), U = existsSync(tool) ? await import(tool.href) : null;
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const norm = (s) => String(s).toLowerCase().replace(/[\s()%]/g, '').replace(/\+/g, '');

for (const [model, def] of [['pc2_76', pc2], ['pc2_88', pc2], ['pc1x', pc1x]]) {
  const skip = U?.present(model) ? false : 'the operating system and its tools are not here';
  const obj = (key) => def.objects.find((o) => o.key === key);
  const refused = [];
  /** The editor's page, connected to the emulated unit. */
  function page(b, key) {
    const o = obj(key), ctx = { deviceId: 0, channel: 0, names: {} };
    const to = (msgs) => flat(msgs).flatMap((m) => {
      if (m[0] !== 0xf0) { b.send(Array.from(m)); b.run(m[0] >= 0xc0 ? 600 : 10); return []; }
      if (m[3] === 0x31) { U.ask(b, m, { quiet: 100 }); return []; } // taken without an answer
      const r = U.ask(b, m, { done: (x) => x[1] === 7, quiet: 4000 }); assert.ok(r.length, `no answer to ${def.describe(m)}`); for (const x of r) if (x[4] === MSG.DNAK) refused.push(`${key}: ${def.describe(x)}`); return r;
    });
    const client = { request: async (m, opt) => { const got = []; let hit = null; U.ask(b, m, { quiet: 2000, done: (r) => { if (opt.collect?.(null, r)) got.push({ raw: r }); if (opt.match(null, r)) hit = r; return !!hit; } }); assert.ok(hit, `no answer to ${def.describe(m)}`); return { raw: hit, messages: got }; } };
    const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => to(m), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
    api.g.objectData[key] = api.data;
    const now = (p) => p.dynamic?.(api.data, ctx) ?? {};
    const text = (p) => { const n = now(p), list = 'options' in n ? n.options : p.options, v = p.get(api.data); return String(list ? list.find((x) => x[0] === v)?.[1] : (n.format ?? p.format ?? String)(v)); };
    return { o, ctx, api, to, now, text, param: (k) => o.params.find((p) => p.key === k), set(p, v) { p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); }, live: () => o.badge(api.g).text };
  }
  /** What the unit holds is what the editor shows. */
  function same(b, p, type, id, why) {
    const r = U.ask(b, build.read(0, type, id), { done: (x) => x[1] === 7, quiet: 3000 }).map(parse).find((m) => m.msg === MSG.WRITE);
    assert.ok(r, why);
    const mine = M.objectForm(type, p.api.data), off = [];
    r.data.forEach((v, i) => { if (v !== mine[i] && !(type === 100 && (i === 0x1a || i === 0x1b))) off.push(`${i.toString(16)}: ${v} for ${mine[i]}`); }); // 1Ah: the program last shown on the unit
    assert.equal(r.data.length, mine.length, why); assert.deepEqual(off.slice(0, 12), [], why);
  }
  const last = (n, p) => { const list = 'options' in n ? n.options : p.options; return list ? list.at(-1)[0] : n.max ?? p.max; };

  test(`${model}: identity, names, and factory sounds read as the unit sends them`, { skip }, async () => {
    const b = U.boot(model), [id] = U.ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
    assert.deepEqual(Array.from(id), def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0].map((v, i) => (model === 'pc2_88' && i === 8 ? 0x1b : v)));
    assert.match(def.describeIdentity(id), { pc2_76: /^PC2, 76 keys \(OS 4\.00\)$/, pc2_88: /^PC2, 88 keys/, pc1x: /^PC1X \(OS 2\.02\)$/ }[model]);
    const p = page(b, 'setup'), got = [];
    await p.o.slots.scanBank(p.api, 0, (i, n) => { got[i] = n; });
    assert.equal(got[1].trim(), 'Unison Line');
    for (const [key, ids] of [['program', def === pc2 ? [1, 100, 513] : [1, 100, 300]], ['setup', [1, 16, 126]]]) for (const n of ids) {
      const q = page(b, key), type = key === 'program' ? 138 : 155;
      q.api.setData(await q.o.slots.fetch(q.api, ...M.slotOf(n)));
      assert.equal(q.live(), 'Only here'); same(b, q, type, n, `${key} ${n}`);
    }
  });

  test(`${model}: programs are stored, edited live, renamed; layers and effects come and go`, { skip }, async () => {
    const b = U.boot(model), p = page(b, 'program'); refused.length = 0; view.layer = 0;
    p.to(p.o.slots.store(1, 5, p.ctx, p.api.data)); assert.equal(p.live(), 'Live: 1:005');
    same(b, p, 138, 134, 'stored');
    const step = model === 'pc2_76' ? 1 : 7;
    const every = (type, id) => { for (let k = 0, n = 0; k < p.o.params.length; k += step) { const q = p.o.params[k], now = p.now(q); if (q.view || now.hidden) continue; p.set(q, last(now, q)); if (n++ % 40 === 0) same(b, p, type, id, `after ${q.key}`); } same(b, p, type, id, 'edited'); };
    every(138, 134);
    p.set(p.param('algorithm'), 1); p.set(p.param('fx.fxa'), 395); p.set(p.param('fx.fxb'), 21);
    for (const a of p.o.actions.filter((x) => /layer/.test(x.label))) await a.run(p.api);
    await p.o.actions[0].run(p.api);
    p.to(p.o.nameField.send(M.setName(p.api.data, 'Renamed') ?? p.api.data, p.ctx));
    same(b, p, 138, 134, 'two layers'); assert.equal(p.live(), 'Live: 1:005');
    const [info] = U.ask(b, build.dir(0, 138, 134), { done: () => true }); assert.equal(parse(info).objName, 'Renamed'); assert.ok(parse(info).inRam);
    if (def === pc2) { // a KB3 program
      p.api.setData(await p.o.slots.fetch(p.api, 4, 0)); assert.ok(M.isKb3(p.api.data));
      p.to(p.o.slots.store(5, 5, p.ctx, p.api.data)); same(b, p, 138, 646, 'KB3, stored'); every(138, 646);
    }
    assert.deepEqual(refused, []); view.layer = 0;
  });

  test(`${model}: setups, stored effects, category buttons and the global settings take changes`, { skip }, async () => {
    const b = U.boot(model); refused.length = 0;
    for (const [key, bank, i, type, id] of [['setup', 1, 3, 155, 132], ['storedfx', 0, 1, 121, 2], ['category', 0, 1, 120, 2]]) {
      const p = page(b, key); view.entry = 3;
      p.to(p.o.slots.store(bank, i, p.ctx, p.api.data)); same(b, p, type, id, `${key} stored`);
      if (key === 'storedfx') p.set(p.param('use'), 1);
      const step = key !== 'setup' ? 1 : model === 'pc2_76' ? 1 : 9;
      for (let k = 1; k < p.o.params.length; k += step) { const q = p.o.params[k], n = p.now(q); if (!q.view && !n.hidden) p.set(q, last(n, q)); }
      same(b, p, type, id, key); assert.match(p.live(), /^Live/);
    }
    const m = page(b, 'master'); m.api.setData(await m.o.fetch(m.api));
    for (const q of m.o.params.filter((x) => !['device', 'gm'].includes(x.key))) { const n = m.now(q); if (!n.hidden) m.set(q, last(n, q)); }
    for (const [k, v] of [['tuning', 7], ['transpose', -5], ['banksel', 3], ['setupchan', 1], ['c2.vol', 90], ['c3.program', 40], ['gmfx', 60]]) m.set(m.param(k), v);
    same(b, m, 100, 16, 'global settings');
    view.entry = 0; assert.deepEqual(refused, []);
  });

  test(`${model}: a setup made here shows the editor's words on the unit's own pages, once it is chosen`, { skip }, async () => {
    const b = U.boot(model), m = page(b, 'master'); refused.length = 0;
    m.api.setData(await m.o.fetch(m.api)); m.set(m.param('setupchan'), 1);
    if (!/^Zone/.test(U.press(b, 0, 600)[0])) U.press(b, 0, 600); // into Setup mode
    const p = page(b, 'setup'), z = (k, v) => p.set(p.param(`z1.${k}`), v);
    p.to(p.o.slots.store(1, 0, p.ctx, p.api.data));
    for (const [k, v] of [['low', 40], ['high', 90], ['map', 2], ['transpose', -12], ['vscale', 150], ['voffset', -9], ['vcurve', 3], ['vmin', 12], ['vmax', 101], ['arp.on', 1], ['arp.latch', 2], ['arp.order', 5], ['arp.beats', 3], ['arp.tempo', 133], ['arp.dur', 55]]) z(k, v);
    await p.o.actions[0].run(p.api); b.run(500);
    const shown = (button, n) => { let s = button ? U.press(b, button, 400) : b.screen(); const out = [s[1]]; for (let i = 1; i < n; i++) out.push((s = U.press(b, 0xa, 250))[1]); return out.map(norm).join('|'); };
    const pages = def === pc2 ? [[0xb, 4], [0xc, 1], [0x12, 5], [0x14, 15]] : [[0x5b, 3]];
    const words = def === pc2 ? { [0xb]: ['low', 'high', 'map'], [0xc]: ['transpose'], [0x12]: ['vscale', 'voffset', 'vcurve', 'vmin', 'vmax'], [0x14]: ['arp.on', 'arp.latch', 'arp.order', 'arp.beats', 'arp.tempo', 'arp.dur'] } : { [0x5b]: ['low', 'high', 'map'] };
    for (const [button, n] of pages) { const all = shown(button, n); for (const k of words[button]) assert.ok(all.includes(norm(p.text(p.param(`z1.${k}`)))), `${k}: ${p.text(p.param(`z1.${k}`))} on ${all}`); }
    assert.deepEqual(refused, []);
  });

  test(`${model}: maps and keymaps of the unit's own are stored, played through, dumped and restored`, { skip }, async () => {
    const b = U.boot(model), p = page(b, 'velocity'), slot = 0x410984 + (def === pc1x ? 0xb66 : 0xb6a), slots = () => [0, 1, 2, 3, 4, 5].map((i) => b.r16(slot + 2 * i));
    p.api.setData(p.o.init()); M.setName(p.api.data, 'My Touch'); p.to(p.o.slots.store(0, 49, p.ctx, p.api.data)); assert.equal(p.live(), 'Live: 50');
    p.set(p.param('m7'), 99); same(b, p, 104, 50, 'a changed map');
    const q = page(b, 'pressure'); q.to(q.o.slots.store(0, 29, q.ctx, q.api.data)); q.set(q.param('m0'), 5); same(b, q, 105, 30, 'a pressure map');
    const m = page(b, 'master'); m.api.setData(await m.o.fetch(m.api)); assert.deepEqual(slots(), [1, 1, 1, 1, 1, 1]);
    for (const [k, v] of [['touch', 50], ['vmap', 50], ['xvmap', 3], ['ptouch', 30], ['pmap', 30], ['xpmap', 4]]) m.set(m.param(k), v);
    b.run(200); same(b, m, 100, 16, 'maps chosen'); assert.deepEqual(slots(), [50, 50, 3, 30, 30, 4]); assert.equal(m.text(m.param('touch')), '50 My Touch');
    const factory = U.ask(b, build.read(0, 133, 1), { done: (x) => x[1] === 7, quiet: 3000 }).map(parse)[0];
    for (const [t, id] of [[133, 900], [122, 40], [123, 41], [124, 42]]) { const f = t === 133 ? factory : U.ask(b, build.read(0, t, 1), { done: (x) => x[1] === 7, quiet: 3000 }).map(parse)[0]; U.ask(b, build.write(0, t, id, 0, 'Mine', f.data), { done: (x) => x[1] === 7, quiet: 3000 }); }
    const dump = (x) => def.fullDump.filter((s) => !/^(Programs|Setups|Stored|Category)/.test(s.label)).flatMap((s) => flat(s.bytes({ deviceId: 0 })).flatMap((y) => U.ask(x, y, { done: s.end ?? ((r) => s.accept(r)), quiet: 2000 })).filter((r) => s.accept(r)));
    const all = dump(b); assert.deepEqual(all.filter((r) => r[4] === MSG.WRITE).map(parse).map((r) => `${r.type}:${r.id}`), ['104:50', '105:30', '122:40', '123:41', '124:42', '133:900', '100:16']);
    const other = U.boot(model); for (const r of all) if (!def.skipOnSend(r)) U.ask(other, r, { done: (x) => x[1] === 7, quiet: r[3] === 0x31 ? 100 : 4000 });
    const again = dump(other), plain = (l) => l.map((r) => { const x = r[4] === MSG.WRITE && r[3] === 0x78 ? parse(r) : null; if (x?.type === 100) { x.data = Uint8Array.from(x.data); x.data[0x1a] = x.data[0x1b] = 0; } return x ? `${x.type}:${x.id} ${x.objName} ${Buffer.from(x.data).toString('hex')}` : Buffer.from(r).toString('hex'); });
    assert.deepEqual(plain(again), plain(all));
  });

  test(`${model}: Local Control, Clock, Xmit Buttons${def === pc1x ? ': no message reaches them' : ''}; the EQ is on the panel only`, { skip }, async () => {
    const b = U.boot(model), m = page(b, 'master'), button = def === pc1x ? 0x1d : 0xd, shown = () => { const l = []; U.press(b, button); for (let k = 0; k < 40; k++) { const t = b.screen()[1].trim(); if (l.includes(t)) break; l.push(t); U.press(b, 0xa, 120); } return l; };
    m.api.setData(await m.o.fetch(m.api));
    if (def === pc1x) { b.out.length = 0; for (const no of [1, 5, 12]) for (const op of [1, 2]) assert.equal(U.ask(b, [0xf0, 7, 0, 0x31, 0x1a, op, 7, no, 0, no, 0, 0, 0xf7], { quiet: 100 }).length, 0); assert.ok(shown().includes('Local Control: On')); return; }
    assert.deepEqual([1, 5, 12].map((n) => m.text(m.param(`panel${n}`))), ['On', 'Internal', 'Off']);
    m.set(m.param('panel1'), 1); m.set(m.param('panel5'), 2); m.set(m.param('panel12'), 2);
    const s = shown(); for (const t of ['Local Control: Off', 'Clock: External', 'Xmit Buttons: On']) assert.ok(s.includes(t), t);
    const again = page(b, 'master'); again.api.setData(await again.o.fetch(again.api)); assert.deepEqual([1, 5, 12].map((n) => again.text(again.param(`panel${n}`))), ['Off', 'External', 'On']);
  });

  test(`${model}: what a layer's output settings do: pan and its mode move the sound, the pair does nothing`, { skip }, () => {
    const src = U.boot(model), d0 = M.readObject(138, U.ask(src, build.read(0, 138, 1), { done: (x) => x[1] === 7, quiet: 4000 }).map(parse)[0].data), prm = (k) => obj('program').params.find((p) => p.key === k);
    /** Everything written to the sound chips while a note plays. */
    const play = (o, note = 36) => {
      const b = U.boot(model), d = Uint8Array.from(d0), w = []; for (let l = 0; l < M.layersOf(d); l++) { view.layer = l; for (const [k, v] of Object.entries(o)) prm(k).set(d, v); } view.layer = 0;
      U.ask(b, build.write(0, 138, 129, 0, 'Test', M.objectForm(138, d)), { done: (x) => x[1] === 7, quiet: 4000 }); b.send([0xb0, 0, 0, 0xb0, 32, 1, 0xc0, 0]); b.run(1200);
      const w8 = b.w8.bind(b); b.w8 = (a, v) => { if (a >= 0x600000 && a < 0x620000) w.push(a * 256 + v); w8(a, v); };
      b.send([0x90, note, 100]); b.run(150); return w.join();
    };
    const pair = Object.keys(Object.fromEntries(obj('program').params.filter((p) => p.label === 'Pair').map((p) => [p.key, 1])));
    const stereo = !!(d0[M.layerAt(0) + 9] & 32), base = play({}); for (const v of [1, 2, 3]) assert.equal(play(Object.fromEntries(pair.map((k) => [k, v]))), base, `pair ${v}`);
    for (const o of [{ [stereo ? 'pan1' : 'pan']: 20 }, { panmode: 2 }, { panmode: 3 }]) assert.notEqual(play({ panmode: 1, ...o }), play({ panmode: 1 }), JSON.stringify(o));
  });
}

// The layer settings the panel never shows, by what they do: one plain layer is changed, played, and the writes to the sound chips of
// its voice are compared with the editor's words. The board's clock runs 1.536 times slower than the OS's own tables count.
for (const [model, def] of [['pc2_76', pc2], ['pc1x', pc1x]]) test(`${model}: the hidden settings of a layer do what the editor says`, { skip: U?.present(model) && U.present('boot_k') ? false : 'the operating system and its tools are not here' }, () => {
  const o = def.objects.find((x) => x.key === 'program'), P = Object.fromEntries(o.params.map((p) => [p.key, p])), L = M.layerAt(0), D0 = o.init(), NOTE = (n = 60, v = 100) => [0x90, n, v], off = (n = 60) => [0x80, n, 0], cc = (n, v) => [0xb0, n, v], MS = 1.536;
  /** The value of a parameter by the text the editor shows. */
  const value = (p, d, t) => { if (typeof t !== 'string') return t; const n = { ...p, ...p.dynamic?.(d, { names: {} }) }, lo = n.min, f = n.format ?? String; if (n.options) { const x = n.options.find((y) => String(y[1]).trim() === t); assert.ok(x, `${p.key}: no ${t}`); return x[0]; } for (let v = lo; v <= n.max; v++) if (String(f(v)).trim() === t) return v; return assert.fail(`${p.key}: no ${t}`); };
  /** set: {parameter: value or text}, or a function on the bytes. events: [ms, message]. Returns the chip writes [ms, address, value]. */
  const play = (set, events = [[0, NOTE()]], end = 100) => {
    const d = Uint8Array.from(D0), b = U.boot(model), w = []; view.layer = 0;
    for (const s of [set].flat()) if (typeof s === 'function') s(d); else for (const [k, v] of Object.entries(s)) P[k].set(d, value(P[k], d, v));
    U.ask(b, build.write(0, 138, 131, 0, 'Test', M.objectForm(138, d)), { done: (x) => x[1] === 7, quiet: 4000 }); b.send([0xb0, 0, 0, 0xb0, 32, 1, 0xc0, 2]); b.run(900);
    const t0 = b.cpu.cycles, w16 = b.w16.bind(b); b.w16 = (a, v) => { if (a >= 0x600000 && a < 0x620000) w.push([(b.cpu.cycles - t0) / 16000, a, v]); w16(a, v); };
    let t = 0; for (const [ms, m] of events) { if (ms > t) b.run(ms - t); t = Math.max(t, ms); b.send(m); } b.run(end - t); return w;
  };
  const reg = (w, a) => w.filter((x) => x[1] === a).map((x) => [x[0], x[2]]), cents = (w) => reg(w, 0x600012).map(([t, v]) => [t, 1200 * Math.log2(v / 0x60ac)]), level = (w) => reg(w, 0x600066).map(([t, v]) => [t, (v - 0x5b2b) * 6 / 1024]);
  const at = (s, t) => s.filter((x) => x[0] <= t).at(-1)?.[1], near = (got, want, tol, why) => assert.ok(Math.abs(got - want) <= tol, `${why}: ${got} for ${want}`);
  const pitch = (set, events, t = 90) => at(cents(play(set, events, t + 10)), t), sounds = (set, events, t = 90) => reg(play(set, events, t + 10), 0x600012).length > 0;
  const USER = { '86.0': 0, '86.2': 0, '86.3': 100, '86.8': 0, '86.9': 100 }, MOVE = { '85.8': 'MWheel', '85.9': '1200ct' };

  // pitch and keymap
  for (const [set, ev, want] of [[{ '85.0': -7 }, undefined, -700], [{ '85.1': 30 }, undefined, 30], [{ xposefine: 50 }, undefined, 50], [{ xposefine: 20 }, undefined, 20], [{ '85.3': '1200ct' }, [[0, NOTE(60, 127)]], 1200], [MOVE, [[0, cc(1, 127)], [2, NOTE()]], 1200], [MOVE, [[0, cc(1, 0)], [2, NOTE()], [30, cc(1, 127)]], 1200], [{ '85.4': 'ON', '85.5': 'MWheel', '85.6': '100ct', '85.7': '700ct' }, [[0, cc(1, 0)], [2, NOTE()]], 100], [{ '85.4': 'ON', '85.5': 'MWheel', '85.6': '100ct', '85.7': '700ct' }, [[0, cc(1, 127)], [2, NOTE()]], 700]]) near(pitch(set, ev), want, 12, JSON.stringify(set));
  const sample = (w) => w.filter((x) => x[1] >= 0x600000 && x[1] <= 0x600012).slice(0, 20).map((x) => x.slice(1)).join(); assert.equal(sample(play({ '83.4': 12 })), sample(play({}, [[0, NOTE(72)]])), 'Xpose plays as another key');
  near(pitch({ '81.0': '700ct' }, [[0, NOTE()], [20, [0xe0, 127, 127]]], 290), 700, 12, 'Bend Range');
  near(pitch([(d) => { d[L + 0xa8] = 12; }]), 0, 0.1, 'the byte of Timbre Shift alone does nothing');
  // sources: those the OS never writes stay 0, and only those are marked
  const list = P['85.8'].options, dead = list.filter((x) => / \(always 0\)$/.test(x[1])).map((x) => x[0]); assert.deepEqual(dead, [91, 92, 93, 94, 102, 103]);
  for (const s of dead) near(pitch({ ...MOVE, '85.8': s }, [[0, NOTE()], [20, s < 100 ? cc(s, 127) : [0xa0, 60, 127]]]), 0, 0.1, `source ${s}`);
  near(pitch({ ...MOVE, '85.8': 4 }, [[0, NOTE()], [20, cc(4, 127)]]), 1200, 12, 'source 4');
  // what decides whether a layer sounds
  for (const [set, ev, want] of [[{ '82.0': 62 }, undefined, false], [{ '82.0': 60 }, undefined, true], [{ '82.1': 59 }, undefined, false], [{ '82.2': 'fff' }, undefined, false], [{ '82.2': 'fff' }, [[0, NOTE(60, 127)]], true], [{ '82.3': 'ppp' }, undefined, false], [{ '82.8': 'MWheel', '82.9': 'Norm', '82.18': '64', '82.19': '127' }, [[0, cc(1, 20)], [2, NOTE()]], false], [{ '82.8': 'MWheel', '82.9': 'Norm', '82.18': '64', '82.19': '127' }, [[0, cc(1, 100)], [2, NOTE()]], true], [{ '82.8': 'MWheel', '82.9': 'Rvrs', '82.18': '64', '82.19': '127' }, [[0, cc(1, 20)], [2, NOTE()]], true], [{ '82.17': 'Rvrs' }, undefined, false], [{ '82.17': 'Rvrs' }, [[0, NOTE()], [30, off()]], true]]) assert.equal(sounds(set, ev), want, JSON.stringify([set, ev]));
  near(play({ '82.5': 'OFF', '82.6': '0.100s' }, undefined, 300).find((x) => x[1] === 0x600012)[0] / MS, 100, 12, 'Min Delay');
  // functions: numbers marked "at note start" ignore a controller while the note sounds, the others follow it
  const f1 = (alg, f, more = () => {}) => (d) => { d[L + 0xb6] = alg; d[L + 0xb9] = f; if (alg === 2) d[L + 0xc9] = 60; more(d); };
  for (const [alg, table] of [[2, [15, 22, 16, 23, 34, 45, 30, 41, 31, 42]], [1, [2, 5, 3, 7, 4, 9, 51, 11]]]) for (const f of table) {
    const d = Uint8Array.from(D0); f1(alg, f)(d); const name = P.f1.dynamic(d, {}).options.find((x) => x[0] === f)[1];
    const w = reg(play([f1(alg, f, (e) => { e[L + 0xba] = 0; e[L + 0xbe] = 1; e[L + 0xbf] = 40; })], [[0, cc(1, 0)], [2, NOTE()], [40, cc(1, 127)]]), 0x600046); assert.equal(at(w, 95) === at(w, 35), /at note start/.test(name), name);
  }
  assert.equal(play([f1(2, 26)], undefined, 40).join(), play([f1(2, 27)], undefined, 40).join(), '26 and 27 are one function');
  // Pad: only its 6 dB bit arrives, but for the first value of 2P Lowpass and the volume; the editor says so where it is so
  const helpOf = (k, d) => P[k].dynamic(d, {}).help ?? '', bits = (set, a) => [0, 1, 2, 3].map((v) => reg(play([...set, (d) => { d[L + a.at] = v; }], undefined, 30), a.reg)[0][1] >> 8 & 3);
  for (const [alg, f, key, want] of [[2, 15, 'f1.10', [0, 1, 0, 1]], [1, 2, 'f1.10', [0, 1, 2, 3]], [1, 2, 'f2.9', [0, 1, 0, 1]]]) { const d = Uint8Array.from(D0), n = key[1] - 1; f1(alg, f)(d); assert.deepEqual(bits([f1(alg, f)], { at: 0xc4 + 16 * n, reg: 0x600040 + 16 * n }), want, `${f} ${key}`); assert.equal(/12dB plays as 0dB/.test(helpOf(key, d)), want[2] === 0, `${f} ${key}`); }
  assert.deepEqual(bits([], { at: 0xe4, reg: 0x600060 }), [0, 1, 2, 3], 'volume');
  // pedals and release
  const release = { ...USER, '86.10': '1.00s', '86.11': 0 }, late = [[0, NOTE()], [50, off()], [400, cc(64, 127)]], fall = (v, ev = late) => { const s = level(play({ ...release, catch: v }, ev, 1200)); return at(s, 550) - at(s, 1150); };
  near(fall('On'), 0, 0.5, 'the pedal catches a fading note'); assert.ok(fall('Off') > 6, 'the pedal leaves a fading note');
  const quick = { ...USER, '86.2': '0.10s', '86.4': '0.20s', '86.5': 25, '86.6': '0.20s', '86.7': 100, '86.10': '0.10s', '86.11': 0 }, early = [[0, NOTE()], [30, off()]], peak = (more) => { const s = level(play({ ...quick, ...more }, early, 1000)); return [at(s, 140) > -4, at(s, 750) > -4]; };
  assert.deepEqual([peak({}), peak({ '82.15': 1 }), peak({ '82.16': 1 })], [[false, false], [true, false], [true, true]], 'ThrAtt, TilDec');
  near(at(level(play({ ...USER, '82.14': 1, '86.10': '0.10s', '86.11': 0 }, [[0, NOTE()], [30, off()]], 500)), 490), 0, 0.5, 'IgnRel');
  // envelopes
  const drop = (more) => { const s = level(play({ ...USER, '86.8': '0.20s', '86.9': 25, ...more }, undefined, 800)), low = Math.min(...s.map((x) => x[1])); return s.find((x) => x[1] < low + 0.3)[0] / MS; };
  near(drop({}), 200, 25, 'Dec1 time'); near(drop({ '89.5': '2.000x' }), 100, 25, 'ENVCTL Decay Adjust');
  const flat3 = { ...USER, '86.4': 0, '86.5': 25, '86.6': 0, '86.7': 10 }; near(at(level(play(flat3)), 90), 0, 0.5, 'levels of stages without a time');
  const env2 = (t) => at(cents(play({ '87.0': '0.20s', '87.1': 100, '87.6': '0.20s', '87.7': -50, '85.8': 'ENV2', '85.9': '1200ct' }, undefined, 900)), t * MS); near(env2(180) - env2(80), 600, 40, 'half the way in half of .2 s'); near(env2(500), -600, 60, 'ENV2 falls below zero');
  // LFO, ASR, FUN
  const wave = (shape, phase, t) => at(cents(play({ '90.0': '1.00Hz', '90.1': '0.00Hz', '90.2': 'OFF', '90.3': shape, '90.4': phase, '85.8': 'LFO1', '85.9': '1200ct' }, undefined, t * MS + 20)), t * MS);
  for (const [shape, phase, t, want] of [['Sine', '0deg', 250, 1200], ['Sine', '0deg', 750, -1200], ['Sine', '90deg', 500, -1200], ['Square', '0deg', 250, 1200], ['Square', '0deg', 750, -1200], ['+Square', '0deg', 750, 0], ['Rise Saw', '0deg', 250, 600], ['Fall Saw', '0deg', 250, -600]]) near(wave(shape, phase, t), want, 80, `${shape} ${phase} at ${t}`);
  const asr = cents(play({ '91.0': 'MWheel', '91.1': '0.10s', '91.2': '0.20s', '91.3': '0.20s', '91.4': 1, '85.8': 'ASR1', '85.9': '1200ct' }, [[0, cc(1, 127)], [2, NOTE()]], 620)); near(at(asr, 90 * MS), 0, 30, 'ASR delay'); near(at(asr, 250 * MS) - at(asr, 150 * MS), 600, 40, 'ASR attack'); near(at(asr, 380 * MS), 1200, 20, 'ASR hold');
  const fun = (f, a, b, t) => pitch({ '85.8': 'FUN1', '85.9': '1200ct', '93.0': 'MWheel', '93.1': 'Breath', '93.2': f }, [[0, cc(1, a)], [1, cc(2, b)], [3, NOTE()]], t) / 1200;
  for (const [f, a, b, want] of [['a+b', 64, 32, 0.75], ['None', 64, 32, 0.75], ['a-b', 64, 32, 0.25], ['a*b', 64, 64, 0.25], ['max(a,b)', 32, 96, 0.75], ['min(a,b)', 32, 96, 0.25]]) near(fun(f, a, b), want, 0.03, f);
});

test('pc2_76: the KB3 page does what the editor says', { skip: U?.present('pc2_76') && U.present('boot_k') ? false : 'the operating system and its tools are not here' }, () => {
  const o = pc2.objects.find((x) => x.key === 'program'), P = Object.fromEntries(o.params.map((p) => [p.key, p])), H = 24, L = M.layerAt(0), NOTE = (n = 60, v = 100) => [0x90, n, v], off = (n = 60) => [0x80, n, 0], cc = (n, v) => [0xb0, n, v];
  const first = U.boot('pc2_76'), D0 = M.readObject(138, U.ask(first, build.read(0, 138, 513), { done: (x) => x[1] === 7, quiet: 4000 }).map(parse).find((m) => m.msg === MSG.WRITE).data); assert.ok(M.isKb3(D0)); // a factory organ, as the unit sends it
  const value = (p, d, t) => { if (typeof t !== 'string') return t; const n = { ...p, ...p.dynamic?.(d, { names: {} }) }; if (n.options) { const x = n.options.find((y) => String(y[1]).trim() === t); assert.ok(x, `${p.key}: no ${t}`); return x[0]; } for (let v = n.min; v <= n.max; v++) if (String((n.format ?? String)(v)).trim() === t) return v; return assert.fail(`${p.key}: no ${t}`); };
  const bars = (...on) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`96.${i + 2}`, on.includes(i + 1) ? 127 : 0]));
  const PLAIN = { '96.0': 'Preset', '96.1': 'Smooth', '98.0': 'On', '98.2': 'None', '98.6': 0, '95.2': 0, '95.7': 'Equal', '95.9': 'Equal', '97.0': 0, '97.2': 0, '97.5': 0, '97.8': 0, '98.4': 'Off', '99.0': 'Off', '100.0': 'Off', ...bars(1) };
  /** events: [ms, message] from 300 ms on. The board, with the chip writes [ms, address, value]. */
  const play = (set, events = [[300, NOTE()]], end = 420) => {
    const d = Uint8Array.from(D0), b = U.boot('pc2_76'), w = []; view.layer = 0;
    for (const s of [PLAIN, set].flat(3)) if (typeof s === 'function') s(d); else for (const [k, v] of Object.entries(s)) P[k].set(d, value(P[k], d, v));
    U.ask(b, build.write(0, 138, 646, 0, 'Test', M.objectForm(138, d)), { done: (x) => x[1] === 7, quiet: 4000 });
    const w16 = b.w16.bind(b); let t0 = b.cpu.cycles; b.w16 = (a, v) => { if (a >= 0x600000 && a < 0x609000) w.push([(b.cpu.cycles - t0) / 16000, a, v]); w16(a, v); };
    b.send([0xb0, 0, 0, 0xb0, 32, 5, 0xc0, 5]); b.run(900); t0 = b.cpu.cycles; b.w = w;
    let t = 0; for (const [ms, m] of events) { if (ms > t) b.run(ms - t); t = Math.max(t, ms); b.send(m); } b.run(end - t); return b;
  };
  // the level of each wheel, 1/200 dB, where the OS keeps it
  const long = (b, a) => ((b.r16(a) << 16) | b.r16(a + 2)) >>> 0, wheel = (b, i) => { const e = (b.cpu.a[5] >>> 0) + 0x4b6c + 6 * i, p = long(b, e); return p ? (b.r16(p + (b.r16(e + 4) === 3 ? 0x64 : 0x5e)) << 16 >> 16) / 200 : -96; };
  const wheels = (b) => Array.from({ length: b.r16((b.cpu.a[5] >>> 0) + 0x43be) }, (_, i) => wheel(b, i)), on = (b) => wheels(b).flatMap((v, i) => (v > -95 ? [i] : []));
  const near = (got, want, tol, why) => assert.ok(Math.abs(got - want) <= tol, `${why}: ${got} for ${want}`), gain = (set, i, want, why, ref = {}, tol = 0.11) => near(wheel(play([ref, set]), i) - wheel(play(ref), i), want, tol, why);
  /** The last value of a register in every voice. */
  const reg = (b, r) => new Map(b.w.filter(([, a]) => (a & 127) === r).map(([, a, v]) => [a, v])), first1 = (b, r) => [...reg(b, r)].sort((x, y) => x[0] - y[0]).filter(([, v]) => v).map(([, v]) => v);
  // the chips take a number as exponent (from bit 10) and mantissa. Cents by which the sine wheels (register 46h) or the keymap wheels (12h) moved
  const log2 = (v) => (v >> 10) + Math.log2(1 + (v & 1023) / 1024);
  const sine = (set, ev, end) => (log2(first1(play(set, ev, end), 0x46)[3]) - log2(first1(play({}), 0x46)[3])) * 1200, key = (b) => reg(b, 0x12), sample = (set, ev, end) => { const x = key(play({})), y = key(play(set, ev, end)), a = [...x.keys()].filter((q) => x.get(q) && y.get(q)).sort((p, q) => x.get(p) - x.get(q))[0]; return 1200 * Math.log2(y.get(a) / x.get(a)); };

  // drawbars: which wheel each one plays (the first wheel is C 2 here), their steps and their tuning
  assert.equal(P['95.4'].get(D0), 36); assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => on(play(bars(n)))[0]), [12, 31, 24, 36, 43, 48, 52, 55, 60]); assert.deepEqual(on(play({ '96.20': 7 })), [31]);
  gain({ '96.1': 'Normal', '96.11': '4' }, 12, -16.4, 'Drawbar 4 of 8'); assert.deepEqual(on(play({}, [[300, NOTE()], [400, off()]], 500)), []);
  // volumes and equaliser
  gain({ '98.6': '-10dB' }, 12, -10, 'Volume Adjust'); gain({ '95.2': '-10dB' }, 12, 0, 'Upper Volume, sine wheel'); gain({ '95.2': '-10dB' }, 60, -10, 'Upper Volume, keymap wheel', bars(9)); gain([{ '95.5': 'On' }, { '95.2': '-10dB' }], 12, -10, 'Upper Volume with the halves swapped');
  for (const [g, f, w, below, at, above] of [['97.0', '97.1', '97.10', 10, 5, 0], ['97.2', '97.3', '97.4', 0, 10, 0], ['97.5', '97.6', '97.7', 0, 10, 0], ['97.8', '97.9', '97.11', 0, 5, 10]]) {
    for (const [bar, want] of [[1, below], [4, at], [9, above]]) gain({ [g]: '10.0dB', [f]: 60, [w]: '12ST' }, [12, 0, 0, 36, 0, 0, 0, 0, 60][bar - 1], want, `${g} ${bar}`, bars(bar));
    gain({ [g]: '10.0dB', [f]: 60, [w]: '0ST' }, 36, 0, `${g} without width`, bars(4));
  }
  gain({ tilt: '1.0dB/oct', tiltfreq: 60 }, 60, 2, 'Tilt', bars(9)); gain({ tilt: '1.0dB/oct', tiltfreq: 60 }, 12, 0, 'Tilt below its frequency');
  { const leak = (v) => wheel(play({ '98.2': 'TypeA', '98.1': v }), 25); near(leak('0.0dB') - leak('-50.0dB'), 50, 1, 'Leakage'); }
  // the keymap wheels have the layer's pitch, the sine wheels that of function 65; Coarse moves both
  near(sine({ '102.0': 7 }), 700, 2, 'Coarse'); near(sample({ '102.0': 7 }), 700, 2, 'Coarse'); near(sine({ '95.8': 7 }), 700, 2, 'Lower Transpose'); near(sample({ '95.8': 7 }), 0, 1, 'Lower Transpose');
  near(sine([(d) => { d[H + 0x110] = 7; }]), 0, 0.1, 'the head\'s own Lower Transpose alone does nothing');
  for (const [half, mine, other] of [['up', sample, sine], ['low', sine, sample]]) for (const [set, ev, want] of [[{ [`kb.${half}0`]: '50ct' }, undefined, 50], [{ [`kb.${half}7`]: 'MWheel', [`kb.${half}8`]: '700ct' }, [[300, NOTE()], [310, cc(1, 127)]], 700], [{ [`kb.${half}3`]: 'ON', [`kb.${half}4`]: 'MWheel', [`kb.${half}5`]: '100ct', [`kb.${half}6`]: '700ct' }, [[100, cc(1, 127)], [300, NOTE()]], 700]]) { near(mine(set, ev, 800), want, 4, `${half} ${JSON.stringify(set)}`); near(other(set, ev, 800), 0, 1, `${half}, the other half`); }
  { const low = (set) => first1(play(set), 0x46); assert.equal(new Set(low({ 'kb.low1': '0ct/key' })).size, 1, 'KeyTrk'); assert.notEqual(low({ 'kb.low9': '6.00Hz' }).join(), low({}).join(), 'FineHz'); assert.notEqual(low({ 'kb.low2': '100ct' }).join(), low({}).join(), 'VelTrk'); }
  // the volume half of function 65 and its Pad reach nothing, whatever their sources
  { const all = (b) => [...new Map(b.w.map(([, a, v]) => [a, v]))].filter(([a]) => ![0x56, 0x58, 0x5a, 0x66, 0x68, 0x6a, 0x10, 0x12, 0x46].includes(a & 127)).sort((x, y) => x[0] - y[0]).join(), plain = play({}), odd = play([(d) => { for (const [a, v] of [[0xc4, 0], [0xc6, 5], [0xc9, 5], [0xca, 20], [0xcb, 5], [0xcc, 20], [0xcd, 20], [0xce, 127], [0xcf, 40], [0xd0, 127], [0xd1, 20], [0xd2, 20], [0xd3, 127], [0xd6, 5], [0xd7, 5]]) d[L + a] = v; }]);
    assert.equal(all(odd), all(plain)); assert.deepEqual(wheels(odd), wheels(plain)); for (const r of [0x12, 0x46]) assert.deepEqual([...reg(odd, r)].sort(), [...reg(plain, r)].sort()); }
  // percussion and key click
  const PERC = { ...bars(), '99.0': 'On', '99.1': 'Loud', '99.2': 'Slow', '99.3': 'High', '99.4': '0%', '99.5': 'DrawBar4', '99.6': 'DrawBar5', '99.7': 'None', '101.2': 0, '101.5': 0, '101.8': 0, '101.11': 0, '101.3': '6.0dB', '101.4': '5.10s' }, soon = [[300, NOTE()]], perc = (set) => wheel(play([PERC, set], soon, 310), 43);
  assert.deepEqual(on(play(PERC)), [43]); assert.deepEqual(on(play([PERC, { '99.3': 'Low' }])), [36]); near(perc({ '101.3': '12.0dB' }) - perc({}), 6, 0.6, 'Perc Level'); for (const [v, s, k] of [['Loud', 'Fast', 0], ['Loud', 'Slow', 3], ['Soft', 'Fast', 6], ['Soft', 'Slow', 9]]) { const set = { '99.1': v, '99.2': s }; near(perc({ ...set, [`101.${k}`]: '18.0dB' }) - perc({ ...set, [`101.${k}`]: '6.0dB' }), 12, 0.6, `${v} ${s}`); near(wheel(play([PERC, bars(1), set, { [`101.${k + 2}`]: '-6.0dB' }]), 12) - wheel(play([PERC, bars(1), set]), 12), -6, 0.1, `Vol Adj ${v} ${s}`); }
  assert.deepEqual(on(play([PERC, bars(1), { '99.7': 'DrawBar1' }])), [43]);
  { const b = (t) => wheel(play([PERC, { '101.4': '1.00s' }], soon, 300 + t), 43); near((b(300) - b(900)) / (600 / 1.536), 0.096, 0.006, 'Perc Decay: 96 dB in the time shown'); }
  const CLICK = { '100.0': 'On', '100.1': '-10.0dB', '100.2': '0.505s', '100.3': 0, '100.4': '0%', '100.5': '0%', '100.6': '-46.0dB' }, clicks = (set, ev = soon, end = 420) => play([CLICK, set], ev, end).w.filter(([t, a, v]) => t >= 295 && (a & 127) === 0x62 && v), level = (set, ev) => log2(clicks(set, ev)[0][2]) * 6.02;
  { const at = (v) => { const w = play([CLICK, { '100.3': v }], soon, 340).w; return new Map(w.filter(([t, a]) => t >= 295 && (a & 127) === 0x12).map(([, a, x]) => [a, x])); }, a = at(0); for (const [v, ct] of [[1, 50], [12, 600]]) assert.deepEqual([...at(v)].filter(([k, x]) => a.get(k) !== x).map(([k, x]) => Math.round(1200 * Math.log2(x / a.get(k)))), [ct], 'a step of the click\'s Pitch is half a semitone'); }
  near(level({ '100.1': '-20.0dB' }) - level({}), -10, 0.1, 'KeyclickVol'); near(level({ clicktrim: '-10dB' }) - level({}), -10, 0.1, 'Click Volume Adjust'); near(level({ '100.4': '100%' }, [[300, NOTE(60, 127)]]) - level({}), 0, 0.1, 'click velocity'); assert.ok(level({ '100.4': '100%' }, [[300, NOTE(60, 30)]]) < level({}) - 10);
  const two = [[300, NOTE()], [600, NOTE(64)]]; assert.equal(clicks({}, two, 700).length, 1); assert.equal(clicks({ '100.6': '-10.0dB' }, two, 700).length, 2, 'Retrigger Threshold');
  { const ramp = (set, ev) => play(set, ev, 700).w.some(([t, a, v]) => t >= 595 && (a & 127) === 0x5a && v === 0x200), start = (set) => play(set, soon, 320).w.some(([t, a, v]) => t >= 295 && (a & 127) === 0x5a && v === 0x6200), ev = [[300, NOTE()], [600, off()]]; assert.deepEqual([ramp({ '100.8': 'Normal' }, ev), ramp({ '100.8': 'Hard' }, ev), start({ '100.7': 'Normal' }), start({ '100.7': 'Hard' }), start({ '100.7': 'PercHard' })], [true, false, true, false, true]); }
  // pedals, the top wheel, the output
  for (const [k, n] of [['98.8', 64], ['98.9', 66]]) assert.deepEqual(['On', 'Off'].map((v) => on(play({ [k]: v }, [[300, NOTE()], [330, cc(n, 127)], [450, off()]], 600)).length), [1, 0], P[k].label);
  assert.deepEqual([43, 44].map((v) => on(play({ '95.4': v }, [[300, NOTE(84)]])).length), [1, 0], 'the last wheel may be C#9');
  const side = (set) => [0x26, 0x36].map((r) => [...new Set(reg(play(set), r).values())]); assert.deepEqual(side({ 'kb.pan': -64 })[1], [0]); assert.deepEqual(side({ 'kb.pan': 63 })[0], [0]); assert.ok(side({ 'kb.mode': 'Auto' })[0].length > 5); assert.equal(side({})[0].length, 1); assert.equal(side({ '104.3': '18dB' })[0][0] - side({ '104.3': '24dB' })[0][0], -8); assert.deepEqual(side({ '104.0': 'D' }), side({ '104.0': 'A' }));
});

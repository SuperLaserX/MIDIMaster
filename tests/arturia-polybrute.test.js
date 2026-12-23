// Arturia PolyBrute: messages, parameters, the demo unit, dumps and translator. The unit's own program:
// arturia-polybrute-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/arturia-polybrute.js';
import freak from '../js/devices/defs/arturia-microfreak.js';
import * as X from '../js/devices/defs/arturia-polybrute-codec.js';
import * as P from '../js/devices/defs/arturia-polybrute-params.js';
import * as L from '../js/devices/defs/arturia-polybrute-live.js';
import * as T from '../js/devices/defs/arturia-polybrute-data.js';
import { presetToCommon, presetFromCommon } from '../js/devices/defs/arturia-polybrute-translate.js';
import { formatParam, readParam, writeParam, writeShown } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const by = new Map(P.PARAMS.map((p) => [p.key, p]));
const seen = (p, d, ctx = {}) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}), hidden: false });

/** The demo unit behind a client; lose(raw, n) -> true drops message n. */
function demo(lose = () => false, link = { key: 'usb' }) {
  const sim = def.simulate();
  let n = 0; let item = null; const heard = { sysex: new Set(), midi: new Set() };
  const send = (raw) => {
    if (lose(raw, n++)) return;
    for (const r of (sim.handle(Uint8Array.from(raw)) || []).map((m) => Uint8Array.from(m))) queueMicrotask(() => { for (const f of heard.sysex) f(r); item?.(r); });
  };
  const client = {
    hold: null, sendNow: send, send: async (b) => { send(b); },
    request: (bytes, { match, collect, complete }) => new Promise((resolve, reject) => {
      if (client.hold) { reject(new Error(client.hold)); return; }
      const got = []; let timer = null;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { item = null; reject(new Error('timeout')); }, 40); };
      const done = (r) => { clearTimeout(timer); item = null; resolve(r); };
      item = (raw) => { if (collect?.(null, raw)) { got.push(raw); if (complete(got)) done({ messages: got }); else arm(); } else if (match?.(null, raw)) done({ raw }); };
      arm(); send(bytes);
    }),
  };
  const errors = [];
  const g = { connected: true, objectData: {}, client, can: () => true, setBusy() {}, error: (e) => errors.push(e), setSlotName() {}, emit() {}, transport: { on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); } } };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set(), names: {}, link };
  g.ctx = ctx; def.status(g);
  const out = (o) => list(o).forEach(send);
  const api = { g, ctx, data: X.initPreset(), send: out, setData: (d) => { api.data = d; } };
  return { sim, g, api, ctx, send: out, errors, heard };
}

test('every byte of a preset has a parameter', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  const used = new Set();
  for (const p of P.PARAMS) { if (p.ids) for (const [g, i] of p.ids) for (const k of [0, 1]) used.add(X.at(g, i) + k); else for (let k = 0; k < (p.size || 1); k++) used.add(p.offset + k); }
  // the matrix cells hold connections and amounts wherever the unit has room
  for (let n = 0; n < 64; n++) for (const [g, i] of [['A', 143 + n], ['B', 143 + n], ['C', 40 + n]]) for (const k of [0, 1]) used.add(X.at(g, i) + k);
  for (let k = 0; k < 2048; k++) used.add(X.MOTION[0] + k); // the motion card
  const left = Array.from({ length: X.SEQ_AT }, (_, o) => o).filter((o) => !used.has(o));
  const head = [0, 1, 2, 3, 4, 5, 7, 8, 29, 61, 62, 63]; // marks and the place in memory, the end of the name, who stored it
  same(left, head);
});

test('every value has a text and is read back as set', () => {
  let n = 0;
  for (const [params, make] of [[P.PARAMS, X.initPreset], [P.SETTING_PARAMS, P.initSettings]]) {
    for (const p of params) {
      if (p.hidden || p.cell || /^s([4-9]|\d\d)[a-z]/.test(p.key)) continue;
      const d = make(); const v = seen(p, d); const span = v.options ? 0 : v.max - v.min + 1; const some = Math.min(300, span);
      for (const x of v.options ? v.options.map((o) => o[0]) : Array.from({ length: some }, (_, i) => Math.round(v.min + (i * (v.max - v.min)) / Math.max(1, some - 1)))) {
        if (x < 0 && v.options?.[0][1] === '(other)') continue;
        writeParam(d, v, x); assert.equal(readParam(d, v), x, `${p.key} ${p.label} ${x}`);
        const t = formatParam(seen(p, d), x); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${x}: ${t}`); n++;
      }
    }
  }
  assert.ok(n > 20000);
});

test('live changes: every parameter reaches the unit on its second USB port', () => {
  const { sim, ctx, send } = demo();
  const p = obj('preset'); const d = X.initPreset(); const wrong = [];
  sim.state.playing = X.initPreset();
  for (const q of P.PARAMS) {
    if (!q.ids || q.hidden || q.cell) continue;
    const v = seen(q, d); const x = v.options ? v.options.filter((o) => o[0] >= 0).at(-1)[0] : v.max;
    writeShown(d, q, x, ctx); send(p.sendParam(q, x, d, ctx));
    for (const [g, i] of q.ids) if (Math.abs(X.valueOf(sim.state.playing, g, i) - X.valueOf(d, g, i)) > 3) wrong.push(`${q.key}: ${X.valueOf(sim.state.playing, g, i)} not ${X.valueOf(d, g, i)}`);
    assert.equal(readParam(sim.state.playing, seen(q, sim.state.playing)), v.options || q.get ? x : X.liveValue(q.ids[0][0], x), q.key);
  }
  same(wrong, []);
  assert.equal(p.sendParam(by.get('s3n0'), 60, d, ctx), null); assert.equal(p.sendParam(by.get('category'), 2, d, ctx), null);
});

test('the matrix: a cell takes a free connection, gives it back at 0, and says when all are used', () => {
  const { sim, ctx, send } = demo();
  const p = obj('preset'); const d = X.initPreset(); sim.state.playing = Uint8Array.from(d);
  const set = (key, v) => { const q = by.get(key); writeParam(d, q, v); send(p.sendParam(q, v, d, ctx)); return q.after?.(d, v); };
  set('c107ma', 0x1000 + 141); assert.equal(X.valueOf(d, 'C', 107), (0x1000 + 141) << 2);
  set('ma4_3', 6000); set('mb4_3', -3000);
  const code = ((4 << 7) | 3) << 2; const n = Array.from({ length: 64 }, (_, i) => X.valueOf(d, 'C', 40 + i)).indexOf(code);
  assert.ok(n >= 0); assert.equal(X.valueOf(sim.state.playing, 'C', 40 + n), code);
  assert.equal(X.valueOf(sim.state.playing, 'A', 143 + n), 6000); assert.equal(X.valueOf(sim.state.playing, 'B', 143 + n), -3000);
  assert.equal(readParam(d, by.get('ma4_3')), 6000); assert.match(seen(by.get('ma4_3'), d).label, /LFO 2 Pitch Vco1/);
  set('ma4_3', 0); assert.equal(X.valueOf(d, 'C', 40 + n), code, 'Sound B still uses it'); set('mb4_3', 0);
  assert.equal(X.valueOf(sim.state.playing, 'C', 40 + n), -4);
  let full = null; for (let k = 0; k < 70 && !full; k++) full = set(`ma${k % 12}_${k % 32}`, 100 + k);
  assert.equal(full, P.FULL_MATRIX);
});

test('presets: read, play, edit, store, names, an empty place', async () => {
  const { sim, api, send, ctx } = demo();
  const p = obj('preset');
  const d = await p.slots.fetch(api, 1, 44);
  same(d.subarray(6), sim.state.preset(140).subarray(6)); same((await p.fetch(api)).subarray(6), d.subarray(6), 'it plays');
  assert.equal(await p.slots.fetchName(api, 1, 44), p.name(d));
  p.setName(d, 'New name'); p.nameField[1].set(d, 'Somebody'); send(p.slots.store(7, 95, ctx, d));
  same(sim.state.preset(767).subarray(6), d.subarray(6)); assert.equal(await p.slots.fetchName(api, 7, 95), 'New name');
  same(p.fromSyx(p.toSyx(d).map((m) => Uint8Array.from(m))).subarray(6), d.subarray(6));
  assert.equal(await p.slots.fetchName(api, 5, 0), '(empty)'); await assert.rejects(p.slots.fetch(api, 5, 0), /empty/);
  await p.slots.play(api, 0, 3); same(sim.state.playing.subarray(6), sim.state.preset(3).subarray(6));
  ctx.link = { key: 'din' }; await p.slots.play(api, 1, 4); same(sim.state.playing.subarray(6), sim.state.preset(100).subarray(6));
  await p.actions.find((a) => a.label === 'Copy A to B').run(api); await p.actions.find((a) => a.label === 'Clear sequence').run(api);
  clearTimeout(def._link.timer);
});

test('a lost block: the read starts again; a store is read back and written again', async () => {
  let drop = 60;
  const { sim, api, send, ctx } = demo((_r, n) => n === drop);
  const p = obj('preset');
  const d = await p.slots.fetch(api, 0, 5); drop = -1;
  X.putValue(d, 'A', 37, 77);
  p.slots.store(0, 6, ctx, d).forEach((m, k) => { if (k !== 60) send(m); });
  await new Promise((r) => setTimeout(r, 5));
  assert.notDeepEqual(Array.from(sim.state.preset(6).subarray(9)), Array.from(d.subarray(9)));
  clearTimeout(def._link.timer); await def._check();
  same(sim.state.preset(6).subarray(9, 61), d.subarray(9, 61)); same(sim.state.preset(6).subarray(64), d.subarray(64));
});

test('the unit\'s panel is followed: NRPN over USB, the knobs over MIDI', async () => {
  const { g, heard, ctx } = demo();
  const d = X.initPreset(); g.objectData.preset = d;
  for (const m of X.nrpn(0, X.nrpnOf('B', 37), 5000)) for (const f of heard.midi) f(Uint8Array.from(m));
  assert.equal(X.valueOf(d, 'B', 37), 5000);
  ctx.link = { key: 'din' };
  for (const f of heard.midi) { f(Uint8Array.of(0xb0, 3, 127)); f(Uint8Array.of(0xb0, 25, 64)); f(Uint8Array.of(0xb0, 24, 0)); }
  assert.equal(X.valueOf(d, 'B', 37), 64 * 129); assert.equal(X.valueOf(d, 'B', 33), -0x4000);
  await new Promise((r) => setTimeout(r, 100));
});

test('over MIDI the knobs change by their controllers, the morph with them', () => {
  const { ctx } = demo(undefined, { key: 'din' });
  const p = obj('preset'); const d = X.initPreset();
  X.putValue(d, 'B', 37, 0x3fff); same(p.sendParam(by.get('b37'), 0, d, ctx).flat(), [0xb0, 3, 127, 0xb0, 25, 127]); assert.equal(X.valueOf(d, 'C', 22), 0x7fff);
  assert.equal(p.sendParam(by.get('a215'), 0, d, ctx), null);
  for (const [cc, [g, i]] of Object.entries(L.CC)) for (const v of [0, 1, 64, 90, 127]) { const x = X.initPreset(); X.putValue(x, 'C', 22, 0); if (Number(cc) === 3) continue; L.applyCc(x, Number(cc), v); const back = L.ccFor(0, g, i, X.valueOf(x, g, i)).at(-1); assert.equal(back[1], [109].includes(Number(cc)) ? back[1] : Number(cc)); assert.equal(back[2], v, `CC ${cc} ${v}`); }
});

test('settings: read, changed; two zones on the MIDI channels page', async () => {
  const { sim, api, send, ctx } = demo();
  const s = obj('global'); sim.state.settings[0x24] = 0;
  const d = await s.fetch(api); assert.equal(d[0x24], 0);
  for (const p of P.SETTING_PARAMS) { const v = p.options.at(-1)[0]; d[p.offset] = v; send(s.sendParam(p, v, d, ctx)); assert.equal(sim.state.settings[p.offset], v); }
  same(s.fromSyx(s.toSyx(d).map((m) => Uint8Array.from(m))), d);
  for (let i = 0; i < 2; i++) for (const c of s.multi.columns) assert.equal(P.SETTING_PARAMS.filter((p) => p.section === s.multi.section(i) && c.params.includes(p.label)).length, 1);
});

test('complete dump: every step answered, saved in the form the unit takes back, gaps read again', async () => {
  const { sim, g, ctx, errors } = demo();
  const steps = def.fullDump.filter((s) => s.preset === undefined || s.preset < 3 || s.preset === 700);
  const results = steps.map((s) => {
    let messages = s.bytes(ctx).flatMap((b) => sim.handle(Uint8Array.from(b)) || []).map((m) => Uint8Array.from(m));
    assert.ok(messages.every((m) => s.accept(m))); assert.equal(messages.length, s.expect, s.label);
    if (s.preset === 2) messages = messages.filter((_, i) => i !== 50);
    return { label: s.label, step: s, messages, count: messages.length };
  });
  g.client.hold = 'dump'; await def.afterFullDump({ g, results, client: g.client });
  assert.equal(g.client.hold, 'dump'); same(errors, []);
  const empty = results.find((r) => r.step.preset === 700); assert.equal(empty.count, 0); assert.ok(empty.step.silentOk);
  const msgs = results.flatMap((r) => r.messages); const items = def.libraryItems(msgs, ctx);
  same(items.map((i) => i.object), ['preset', 'preset', 'preset', 'global']);
  for (const n of [0, 1, 2]) same(items[n].data.subarray(6), sim.state.preset(n).subarray(6), `preset ${n}`);
  const { sim: other } = demo(); other.state.presets.set(2, null); for (const m of msgs) other.handle(m); same(other.state.preset(2).subarray(6), sim.state.preset(2).subarray(6));
  for (const m of msgs) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); }
  // the MicroFreak has the same frame: both claim the same messages, one of them prefers its own
  const own = [...freak.objects[0].toSyx(freak.objects[0].init()), ...freak.objects[1].toSyx(freak.objects[1].init())];
  for (const m of [...msgs, ...own]) assert.equal(!!def.recognise(m), !!freak.recognise(m));
  assert.ok(def.prefer(msgs) > freak.prefer(msgs)); assert.ok(freak.prefer(own) > def.prefer(own));
});

test('links and models', () => {
  const l = (input, output = input) => def.link({ input, output });
  assert.ok(l('PolyBrute12 VST').can.includes('reply')); assert.equal(l('PolyBrute12 VST').model, 12);
  assert.ok(l('MIDIIN2 (PolyBrute)', 'MIDIOUT2 (PolyBrute)').can.includes('nrpn')); assert.equal(l('MIDIIN2 (PolyBrute)', 'MIDIOUT2 (PolyBrute)').model, 6);
  assert.ok(!l('PolyBrute MIDI').can.includes('reply')); same(l('X').can, ['cc', 'pc', 'notes']);
  const d = X.initPreset(); const k = by.get('k42_k40'); const u = by.get('k11');
  assert.ok(k.dynamic(d, { link: { model: 6 } }).hidden); assert.ok(!k.dynamic(d, { link: { model: 12 } }).hidden);
  assert.ok(!u.dynamic(d, { link: { model: 6 } }).options.some(([, t]) => /Twelve/.test(t)));
});

test('translator: exact between PolyBrutes, the shared model otherwise', () => {
  const { sim } = demo();
  for (let n = 0; n < 48; n++) {
    const d = sim.state.preset(n); same(presetFromCommon(presetToCommon(d)).data, d);
    const c = JSON.parse(JSON.stringify(presetToCommon(d))); delete c.extra;
    const r = presetFromCommon(c).data;
    for (const i of [37, 39, 60, 63, 65, 66, 51, 77, 92, 137, 127]) assert.ok(Math.abs(X.valueOf(r, 'A', i) - X.valueOf(d, 'A', i)) <= 1, `${n} A${i}: ${X.valueOf(r, 'A', i)} not ${X.valueOf(d, 'A', i)}`);
    const again = presetToCommon(r); same([again.osc.map((o) => [o.coarse, o.fine]), again.pitch.lfo1.toFixed(3), again.filter.type, again.lfo.map((x) => x.wave)].flat(3), [c.osc.map((o) => [o.coarse, o.fine]), c.pitch.lfo1.toFixed(3), c.filter.type, c.lfo.map((x) => x.wave)].flat(3));
  }
  for (const semis of [-24, -13, -12, -7, -5, -1, 0, 1, 3, 7, 9, 12, 19]) { const r = presetToCommon(presetFromCommon({ osc: [{ wave: 'saw', coarse: semis }] }).data); assert.equal(r.osc[0].coarse, semis); }
  for (const type of ['lpf', 'hpf', 'bpf', 'notch']) assert.equal(presetToCommon(presetFromCommon({ filter: { type, slope: 12 } }).data).filter.type, type);
  assert.ok(T.CATEGORIES.length === 11);
});

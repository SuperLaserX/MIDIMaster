// The Hammond GM-1000 editor against the unit's own system ROM 2.10 in an emulator (tools/hammond/gm1000_board.mjs): every
// message the editor sends goes in at MIDI speed, and what the unit then sends as its bulk dump is compared with the
// editor's data. Skipped without the ROM.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { TONE_OPTIONS, KIT_OPTIONS } from '../js/devices/defs/hammond-gm1000.js';
import * as M from '../js/devices/defs/hammond-gm1000-memory.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

let board = null;
try { board = await import('../tools/hammond/gm1000_board.mjs'); if (!fs.existsSync(board.IMAGE)) board = null; } catch { board = null; }
const opts = { skip: board ? false : 'no GM-1000 ROM here' };
const { F, S, at, upTo } = M, [parts, drums, system] = def.objects, BYTE = 2560; // 8 MHz, 320 us a byte
const asList = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);

/** The unit leaves drum settings out of its dump that are the kit's own: those the editor set to that very value. They are
 *  checked by one step beside it, which the unit must then tell. */
function kitValues(u, x) {
  const got = u.read().drums, list = drums.params.filter((p) => x.drums[p.offset] !== M.KIT && got[p.offset] === M.KIT);
  assert.ok(list.length < 30, `${list.length} left out`);
  const beside = (p) => (x.drums[p.offset] > 64 ? -1 : 1);
  u.send(list.map((p) => M.drumMessage(p.map, p.t, p.note, x.drums[p.offset] + beside(p))));
  const next = u.read().drums;
  for (const p of list) { assert.equal(next[p.offset], x.drums[p.offset] + beside(p), p.key); x.drums[p.offset] = next[p.offset]; }
}
class Unit {
  constructor() { this.b = new board.Board(); this.b.run(3.2 * 8e6); }
  combo(...keys) { for (const k of keys) { this.b.pressed.add(k); this.b.run(5e5); } this.b.pressed.clear(); this.b.run(7e5); }
  key(k, n = 1) { for (let i = 0; i < n; i++) this.b.press(k, 5e5, 7e5); }
  /** At the speed of the cable, one message after the other. */
  send(list, settle = 1.5e6) { let n = 0; for (const m of asList(list)) { this.b.midi(m); n += m.length; this.b.run(m.length * BYTE); } this.b.run(settle); return n; }
  /** As the editor says: ALL MUTE + DISPLAY, DISPLAY, ALL PARAMETER, DATA >. */
  dump() {
    const { b } = this;
    this.combo('allmute', 'display'); this.key('display'); this.key('param-', 3);
    assert.match(b.text(), /ALL PARAMETER/);
    b.uart.forEach((u) => { u.out = []; });
    b.pressed.add('data+'); b.run(5e5); b.pressed.delete('data+');
    for (let quiet = 0, n = -1; quiet < 4;) { b.run(4e6); const len = b.uart[0].out.length; if (len === n) quiet++; else quiet = 0; n = len; }
    const out = [];
    let m = [], st = 0;
    for (const v of b.uart[0].out) {
      if (v === 0xf0) m = [v]; else if (m[0] === 0xf0) { m.push(v); if (v === 0xf7) { out.push(m); m = []; } } else { if (v & 0x80) { st = v; m = [v]; } else { if (!m.length) m = [st]; m.push(v); } if (m.length === ((st & 0xe0) === 0xc0 ? 2 : 3)) { out.push(m); m = []; } }
    }
    this.key('display'); this.key('allmute');
    return out;
  }
  read() { const m = M.read(this.dump()); return { parts: m.parts, drums: m.drums, system: m.system }; }
}
const same = (got, want, what) => { for (const [o, k] of [[parts, 'parts'], [drums, 'drums'], [system, 'system']]) { const bad = o.params.filter((p) => !(p.dynamic?.(want[k]).readOnly) && readParam(got[k], p) !== readParam(want[k], p)).map((p) => `${p.key}: ${readParam(got[k], p)} for ${readParam(want[k], p)}`); assert.deepEqual(bad.slice(0, 12), [], `${what}, ${k}`); } };
const ctxOf = (x) => ({ data: x, loaded: new Set(['parts', 'drums', 'system']) });
/** As the editor: write, follow, send. */
const change = (x, o, p, v) => { const d = x[o.key]; writeParam(d, p, v); const out = asList(o.sendParam(p, v, d, ctxOf(x))); p.after?.(d, v, ctxOf(x)); return out; }; // (in the order of the app)
const rng = (seed) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p; if (q.readOnly) return []; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return upTo(r.max - r.min + 1).map((i) => r.min + i); };

test('the setup after a power-up, and the dump the demo unit makes of it, are the unit\'s own', opts, () => {
  const u = new Unit(), raw = u.dump();
  same(M.read(raw), { parts: M.initParts(), drums: M.initDrums(), system: M.initSystem() }, 'power-up');
  assert.ok(def._test.isWhole(raw));
  const mine = M.bulkDump(M.memory()).map((m) => m.join(' ')).sort(), its = raw.map((m) => m.join(' ')).sort();
  assert.deepEqual(mine.filter((x) => !its.includes(x)).slice(0, 5), []);
  assert.deepEqual(its.filter((x) => !mine.includes(x)).slice(0, 5), []);
});

test('every setting, changed one at a time, arrives; parts that share a channel keep theirs', opts, () => {
  const u = new Unit(), x = u.read(), r = rng(7), sim = def.simulate(), pick = (l) => l[Math.floor(r() * l.length)];
  M.partsMessages(x.parts).concat(M.systemMessages(x.system)).forEach(sim.handle); M.drumsMessages(x.drums, x.parts).forEach(sim.handle);
  let n = 0;
  for (let round = 0; round < 5; round++) {
    // the first two rounds with shared channels
    for (const o of [parts, system, drums]) for (const p of o.params) {
      if (o === drums && r() > 0.12) continue;
      const v = pick(valuesOf(p, x[o.key]).concat([])); if (v === undefined || v === readParam(x[o.key], p) || (o === drums && v === M.KIT)) continue; // the page sends no value that is there already
      const out = change(x, o, p, v); u.send(out, 2e4); out.forEach(sim.handle); n++;
    }
    u.b.run(4e6); kitValues(u, x); [0, 1].flatMap((map) => M.drumEdits(x.drums, map)).forEach(sim.handle);
    const now = u.read(); same(now, x, `round ${round}`);
    same(M.read(sim.panel()), now, `the demo unit, round ${round}`);
  }
  assert.ok(n > 2000, String(n));
});

test('whole sends at MIDI speed: parts, drums and system of one unit into another', opts, () => {
  const r = rng(99), x = { parts: M.initParts(), drums: M.initDrums(), system: M.initSystem() };
  for (const o of [parts, system, drums]) for (const p of o.params) { const l = valuesOf(p, x[o.key]), v = l[Math.floor(r() * l.length)]; if (l.length) { writeParam(x[o.key], p, v); p.after?.(x[o.key], v, ctxOf(x)); } }
  x.parts[at(3, F.type)] = 1; x.parts[at(5, F.type)] = 2; x.parts[at(5, F.bank)] = x.parts[at(3, F.bank)] = 0; x.parts[at(5, F.tone)] = 40; upTo(16).filter((i) => x.parts[at(i, F.type)] === 1).forEach((i) => { x.parts[at(i, F.tone)] = 25; }); upTo(16).filter((i) => x.parts[at(i, F.type)] === 2).forEach((i) => { x.parts[at(i, F.tone)] = 40; });
  const u = new Unit();
  for (const o of [parts, drums, system]) u.send(o.sendAll.build(x[o.key], ctxOf(x)), 4e6);
  kitValues(u, x);
  same(u.read(), x, 'sent whole');
  // the recorded dump, as the Branch Library keeps it, into a fresh unit
  const raw = u.dump(), rec = [...raw.filter((m) => m[0] === 0xf0), ...def.rebuildDump(raw.filter((m) => m[0] !== 0xf0)).msgs];
  const v = new Unit(); v.send(def.tidySend(rec), 4e6);
  same(v.read(), x, 'recorded and sent back');
  // back to the kits' own values
  for (const map of [0, 1]) v.send(M.reloadKit(x.parts, map), 2e6);
  same(v.read(), { ...x, drums: M.initDrums() }, 'kits loaded again');
  // one drum setting back to the kit's
  const p = drums.params.find((q) => q.key === 'd0_1_40'); x.drums[M.drumAt(0, 1, 41)] = 9;
  v.send(drums.sendAll.build(x.drums, ctxOf(x)), 2e6); v.send(change(x, drums, p, M.KIT), 4e6);
  same(v.read(), x, 'one setting back to the kit');
  // power off and on: parts, effects, master and map 1 are kept, map 2 is not; Send all brings it back
  const c = v.b.power(); c.run(3.2 * 8e6); v.b = c;
  const now = v.read(); same({ ...now, drums: x.drums }, x, 'power off and on');
  const set = (map) => drums.params.filter((q) => q.map === map && x.drums[q.offset] !== M.KIT), told = (q) => now.drums[q.offset] !== M.KIT;
  assert.ok(set(0).every((q) => !told(q) || now.drums[q.offset] === x.drums[q.offset]) && set(0).filter(told).length > set(0).length - 25);
  assert.ok(set(1).length > 300 && !drums.params.some((q) => q.map === 1 && told(q)));
  v.send(drums.sendAll.build(x.drums, ctxOf(x)), 4e6); same(v.read(), x, 'drums sent again');
});

test('every sound and kit name, and the words of the values, are those on the display', opts, () => {
  const u = new Unit(), text = () => u.b.text(), x = u.read();
  const tone = parts.params.find((p) => p.key === 'p0_tone');
  for (const [v, label] of TONE_OPTIONS) {
    u.send(change(x, parts, tone, v), 1.2e6);
    const pc = (v & 255) + 1, bank = v >> 8, t = text().slice(7, 24);
    assert.equal(t.trimEnd(), `[${String(pc).padStart(3, '0')}]${String(bank).padStart(3, '0')} ${label.slice(label.indexOf(' ') + 1)}`);
  }
  u.key('part+', 9);
  for (const [v, label] of KIT_OPTIONS) { u.send(change(x, parts, parts.params.find((p) => p.key === 'p9_tone'), v), 1.2e6); assert.ok(text().slice(0, 24).trimEnd().endsWith(label.slice(4)), `${text()} ${label}`); }
  u.key('part-', 9);
  const shown = (label) => { const t = text().slice(25); return t.includes(label) ? t.slice(t.indexOf(label) + label.length).replace(/([+-]|[LR]) (?=\d)/, '$1').trim() : `another page: ${t}`; };
  const pages = ['VOLUME', 'REVERB', 'CHORUS', 'PANPOT', 'KEY SHIFT', 'BEND RANGE', 'MODULATION', 'EXPRESSION', 'FINETUNE', 'RX.NRPN', 'RX.BANKSEL', 'PART TYPE'];
  let n = 0;
  const walk = (list, params, o) => list.forEach((label, k) => {
    if (k) u.key('param+');
    const p = params.find((q) => q.label === label), l = valuesOf(p, x[o.key]);
    for (const v of l.filter((_, i) => i % 9 === 0 || i === l.length - 1)) { u.send(change(x, o, p, v), 1.6e6); const q = p.dynamic ? { ...p, ...p.dynamic(x[o.key]) } : p; assert.equal(shown(label), formatParam(q, readParam(x[o.key], q), x[o.key]), `${label} ${v}`); n++; }
  });
  walk(pages, parts.params.filter((p) => p.part === 0), parts);
  assert.ok(n > 100, String(n));
});

test('a drum pitch set here and one set by NRPN are the same in the unit', opts, () => {
  const u = new Unit(), p = drums.params.find((q) => q.key === 'd0_0_40'), x = u.read();
  u.send([M.partSet(9, 0x0a, 1), [0xb9, 99, 0x18], [0xb9, 98, 40], [0xb9, 6, 64 + 8]]);
  const got = u.read().drums; assert.equal(formatParam(p, readParam(got, p)), '+8');
  u.send(change(x, drums, p, readParam(got, p))); assert.equal(readParam(u.read().drums, p), readParam(got, p));
});

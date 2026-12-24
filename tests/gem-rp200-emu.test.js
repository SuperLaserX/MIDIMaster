// The RP200 editor against the unit's own operating system, run in an emulator (tools/gem/rp_board.mjs). Skipped without the firmware
// (z:/firmwares/GEM) or the tool. The expected values are what the operating system keeps and shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/gem-rp200-params.js';
import def from '../js/devices/defs/gem-rp200.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const tool = await import('../tools/gem/rp_board.mjs').catch(() => null), image = tool?.firmware?.() ?? null, skip = !image && 'no firmware';
const upTo = (n) => Array.from({ length: n }, (_, i) => i), s8 = (v) => (v > 127 ? v - 256 : v), [preset] = def.objects, ctx = { channel: 0, data: {} }, by = (k) => P.PARAMS.find((p) => p.key === k);
const STORE = 0x20000a, EDIT = 0x20f648, VOLUME = 0x20f947;
const up = (model = 0) => { const b = new tool.RpBoard(image, { model }); b.cpu.reset(); let n = 0; while (b.cpu.r32(0x20350a) < 1000 && n++ < 40) b.run(300); b.watch(); b.sent(); return b; };
const stored = (b, n) => Uint8Array.from(b.at(STORE + 128 * n, 128)), TYPES = [0x20f623, 0x20f624];
/** The preset that plays. By MIDI the unit keeps an effect type above 4 as 4 and the rest, apart (its list on the display starts there). */
const played = (b) => { const d = Uint8Array.from(b.at(EDIT, 68)); TYPES.forEach((a, i) => { d[44 + i] += b.r8(a); }); return d; };
/** The bytes that differ, as offset: got / wanted. */
const same = (got, want, what = '') => assert.deepEqual(upTo(want.length).filter((i) => got[i] !== want[i]).map((i) => `${i}: ${got[i]} / ${want[i]}`), [], what);
/** Sends as the app does: the speed of the cable, then the pause of gapAfter. The unit runs at 1000 instructions a ms, slower than the real one. */
const send = (b, msgs) => { let part = 0; const tick = () => b.slice(500); for (const m of msgs) { for (const x of m) { const at = b.iram[0xff23]; b.ram[0x2e00 + at] = x; b.iram[0xff23] = (at + 1) & 127; for (part += 0.32; part >= 1; part--) tick(); } for (let i = def.gapAfter(m, ctx); i > 0; i--) tick(); } };
const dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const any = (roll) => { const d = P.init(); for (const p0 of P.PARAMS) { const p = { ...p0, ...(p0.dynamic?.(d, ctx) ?? {}) }; if (!p.hidden) writeParam(d, p, p.options ? p.options[roll(p.options.length)][0] : p.min + roll(p.max - p.min + 1)); } P.putName(d, `TEST ${roll(999)}`); return d; };

for (const model of [0, 1]) test(`straps ${model}: the unit's own dump is read, and built again byte for byte`, { skip, timeout: 170000 }, () => {
  const b = up(model); for (const k of [0x01, 0x1f, 0x19, 0x1f, 0x1f, 0x1f, 0x19, 0x19]) b.key(k); b.run(9000);
  const out = []; let m = null; for (const x of b.sent()) { if (x >= 0xf8) continue; if (x === 0xf0) m = []; m?.push(x); if (x === 0xf7) { out.push(m); m = null; } }
  assert.equal(out.length, 64); out.forEach((raw, n) => { const p = P.parsePreset(raw); assert.equal(p.n, n); assert.deepEqual(p.data, stored(b, n)); assert.deepEqual(P.buildPreset(p.data, n), raw); for (const q of P.PARAMS) { const x = { ...q, ...(q.dynamic?.(p.data, ctx) ?? {}) }; if (x.hidden) continue; const c = Uint8Array.from(p.data); if (!q.relayout && !/detune/.test(q.key)) { writeParam(c, x, readParam(c, x)); assert.deepEqual(c.slice(0, 68), p.data.slice(0, 68), `preset ${n}, ${q.key}`); } } });
});

test('Send, Store and a whole bank: stored as sent, and played', { skip, timeout: 170000 }, () => {
  const b = up(), roll = dice(5);
  for (const n of [63, 63, 7]) { const d = any(roll); send(b, n === 63 ? preset.sendAll.build(d, ctx) : preset.slots.store(0, n, ctx, d)); same(stored(b, n), d, 'stored'); same(played(b), d.slice(0, 68), 'played'); }
  // the slowest start: the unit plays the first preset of the bank, chosen on its panel
  b.key(0x17); b.key(0x06); b.key(0x07); b.run(500); const bank = upTo(64).map(() => any(roll)); send(b, def.tidySend(bank.map((d, i) => P.buildPreset(d, i)), ctx));
  bank.forEach((d, i) => same(stored(b, i), d, `preset ${i}`)); same(played(b), bank[0].slice(0, 68), 'played');
  const before = stored(b, 0); for (const [k, at] of [['main.volume', VOLUME], ['main.reverb', null], ['main.effect', null]]) { const d = bank[0], p = by(k), was = b.at(0x20f600, 0x400).slice(); d[p.offset] = 77; send(b, [preset.sendParam(p, 77, d, ctx)]); b.run(300); const now = b.at(0x20f600, 0x400); assert.ok(upTo(0x400).some((i) => now[i] === 77 && was[i] !== 77), k); if (at) assert.equal(b.r8(at), 77); }
  assert.deepEqual(stored(b, 0), before, 'controllers store nothing'); send(b, [preset.slots.recall(1, 9, ctx)]); assert.match(b.page(), /INTERNAL +PRESET/); send(b, [preset.slots.recall(0, 9, ctx)]); assert.match(b.page(), /USER +PRESET/); same(played(b), bank[9].slice(0, 68));
});

test('the unit shows what the editor shows', { skip, timeout: 170000 }, () => {
  const b = up(), str = (a) => { let s = ''; for (let c; (c = b.r8(a++)) && s.length < 20;) s += String.fromCharCode(c); return s.trim(); }, plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  b.key(0x17); b.key(0x06); b.key(0x07); b.run(300); // User preset Piano 1: a message for it is played at once
  const put = (d) => { b.midi(P.buildPreset(d, 0)); b.run(500); }, edit = (n) => { for (let i = 0; i < 4 && !/EDIT/.test(b.page()); i++) { b.key(0x28); b.run(200); } for (let i = 0; i < 14 && b.r8(0x20f95a) !== n; i++) b.key(0x1f); b.run(200); return b.page().split('|').map((s) => s.trim()); };
  const base = P.init(); base[0] = 1; put(base); same(played(b), base.slice(0, 68));
  P.REVERBS.forEach((n, i) => { if (i) assert.equal(plain(str(0x20f6ea + 17 * i)), plain(n)); }); P.EFFECTS.forEach((x, i) => { const s = plain(str(0x20f80b + 17 * i)); if (i) assert.ok(s.length > 4 && plain(x.name).startsWith(s), `${s} / ${x.name}`); });
  P.EFFECTS.forEach((x, t) => { if (!t) return; const d = Uint8Array.from(base); writeParam(d, by('effectType'), t); put(d); const page = edit(5).join(' ').toUpperCase(); assert.deepEqual([0, 1].map((w) => [s8(b.r8(0x20f965 + w)), b.r8(0x20f967 + w)]), x.settings.map((s) => [s[1], s[2]]), x.name); for (const s of x.settings) assert.ok(page.includes({ Feedback: 'F', Coarse: 'COAR' }[s[0]] ?? s[0].toUpperCase()), `${x.name}: ${s[0]} in ${page}`); });
  for (const v of [0, 1, 2, 9, 18, 19]) { const d = Uint8Array.from(base); d[46] = v; put(d); assert.equal(Number(edit(5)[2]), Number(by('reverbTime').format(v)), `reverb time ${v}`); }
  for (const i of upTo(64)) { const d = Uint8Array.from(base); d[1] = i; d[2] = 63 - i; put(d); const page = edit(0).map((s) => s.replace(/^\d+ +/, '')); assert.ok(page.includes(P.SOUNDS[i]) && page.includes(P.SOUNDS[63 - i]), `${P.SOUNDS[i]} in ${page}`); }
});

test('settings a type starts with are those of the panel', { skip, timeout: 170000 }, () => {
  const b = up(), edit = (o) => s8(b.r8(EDIT + o));
  for (const [key, at, k] of [[0x24, 44, 'reverbType'], [0x26, 45, 'effectType']]) {
    const seen = new Set(); b.key(0x18); b.key(0x18); b.key(key);
    for (let i = 0; i < 60 && seen.size < 16; i++) { b.key([0x1f, 0x1e, 0x1f, 0x1e, 0x1f, 0x1e, 0x1e, 0x1d, 0x1c][i % 9]); b.run(150); const d = P.init(), t = edit(at); writeParam(d, by(k), t); if (at === 44) assert.equal(edit(46), d[46], P.REVERBS[t]); else assert.deepEqual([edit(47), edit(48)], P.EFFECTS[t].start, P.EFFECTS[t].name); seen.add(t); }
    assert.equal(seen.size, 16);
  }
});

// The DW-6000 editor against the unit's own system program (tools/korg/dw8000/board6000.mjs, 840805).
// Skips without the image (it stays on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dw6000.js';
import { PARAMS, M, BY_KEY, initProgram, tidy, isDump, soundOf, fnOf } from '../js/devices/defs/korg-dw6000-params.js';
import { formatParam, paramRange, writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/dw8000/board6000.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const c = { channel: 0 }, opt = { skip: !K?.have6000() }, { slots, sendParam } = def.objects[0];
const valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const any = () => { const d = new Uint8Array(26); for (const p of PARAMS) { const v = valuesOf(p); writeParam(d, p, v[Math.floor(rnd() * v.length)]); } return d; };
/** Memory 269D: the MIDI channel; 269E bit 5: parameter 82 on 2; 269F bit 5: omni. */
const start = (enable = 0x20, channel = 0) => { const nv = new Uint8Array(0x800); nv[0x69d] = channel; nv[0x69e] = enable; const u = new K.Board6000(nv); u.boot(400); u.sent(); return u; };
const ask = (u) => { const r = u.midi(M.request(c)); assert.ok(isDump(r)); return soundOf(r); }, out = (u, list) => list.map((m) => u.midi(Uint8Array.from(m)));

test('every value of every setting, one at a time', opt, () => {
  const u = start(), d = initProgram(); u.midi(M.dump(c, d)); assert.deepEqual(ask(u), d);
  for (const p of PARAMS) for (const v of valuesOf(p)) { writeParam(d, p, v); u.midi(Uint8Array.from(sendParam(p, v, d, c)), 4); assert.deepEqual(u.ram(0x2680, 26), d); assert.deepEqual(ask(u), d, `${p.key} ${v}`); }
});

test('programs stored and read back; the WRITE switch', opt, () => {
  const u = start(), all = Array.from({ length: 64 }, any); u.enable(true); const work = u.ram(0x269a, 6);
  all.forEach((d, i) => { const [none, done] = out(u, slots.store(0, i, c, d)); assert.equal(none.length, 0); assert.equal(fnOf(done), 0x21, String(i)); });
  all.forEach((d, i) => { const r = u.midi([...slots.recall(0, i, c), ...M.request(c)]); assert.deepEqual(soundOf(r), d, String(i)); });
  u.enable(false); assert.equal(fnOf(out(u, slots.store(0, 3, c, all[9]))[1]), 0x22); u.midi(M.select(c, 3)); assert.deepEqual(ask(u), all[3]);
  for (let i = 0; i < 64; i++) assert.deepEqual(u.ram(0x2000 + 26 * i, 26), all[i]);
  assert.deepEqual(u.ram(0x269e, 2), work.slice(4), 'the MIDI settings are untouched');
});

test('the display shows the number and the value the page gives', opt, () => {
  const u = start(), bad = []; u.press(1, 1);
  for (const p of PARAMS) {
    if (p.key === 'assign') continue; // three lamps
    const list = valuesOf(p);
    u.press(0, Math.floor(p.panel / 10) - 1); u.press(0, (p.panel % 10) - 1);
    for (const v of list.length > 16 ? [list[0], list[1], list.at(-1)] : list) {
      const d = initProgram(); writeParam(d, p, v); u.midi(M.dump(c, d)); u.run(60);
      const [, number, value] = u.shown(), text = /^-?\d+/.exec(formatParam(p, v))?.[0] ?? String(v); // the switches show 0 and 1
      if (number !== String(p.panel) || value.trim() !== text) bad.push(`${p.key} ${v}: ${number} ${value} / ${text}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('who it answers', opt, () => {
  const u = start(); assert.equal(fnOf(u.midi([0xf0, 0x42, 0x40, 0xf7])), 0); assert.equal(u.midi([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).length, 0);
  assert.equal(u.midi([0xf0, 0x42, 0x35, 4, 0x10, 0xf7]).length, 0, 'editing messages carry no channel: always 30');
  assert.equal(start(0).midi(M.request(c)).length, 0, 'parameter 82 on 1: notes only');
  // the channel counts for program changes, once omni is off: showing parameter 81 switches it off
  const w = start(0x20, 5), marked = initProgram(); writeParam(marked, BY_KEY.get('cutoff'), 9); w.mem.set(marked, 26 * 9);
  assert.ok(isDump(w.midi(M.request({ channel: 5 })))); w.midi(M.select({ channel: 7 }, 9)); assert.deepEqual(ask(w), marked, 'omni'); w.midi(M.select(c, 0));
  w.press(1, 1); w.press(0, 7); w.press(0, 0); assert.equal(w.shown().join(), '11,81, 6');
  w.midi(M.select({ channel: 0 }, 9)); assert.notDeepEqual(ask(w), marked); w.midi(M.select({ channel: 5 }, 9)); assert.deepEqual(ask(w), marked);
});

test('the complete dump sent back at the editor\'s pace, with notes held', opt, () => {
  const u = start(), all = Array.from({ length: 64 }, any); u.enable(true); for (let n = 0; n < 6; n++) u.wire([0x90, 48 + n * 3, 100]); u.run(50); u.sent();
  // the answer to the write is waited for (awaitOnSend); before it, only the gap after the program
  all.forEach((d, i) => { const [a, b] = slots.store(0, i, c, d).map((m) => Uint8Array.from(m)); u.wire(a); u.run(def.gapAfter(a)); assert.equal(fnOf(u.midi(b, 5)), 0x21, String(i)); });
  assert.equal(all.filter((d, i) => Buffer.from(d).equals(Buffer.from(u.ram(0x2000 + 26 * i, 26)))).length, 64);
  // fast edits: one packed byte after another, without a pause
  const d = initProgram(); for (let v = 0; v < 64; v++) { writeParam(d, BY_KEY.get('cutoff'), v); u.wire(sendParam(BY_KEY.get('cutoff'), v, d, c)); } u.run(20); assert.equal(u.ram(0x2685)[0], 63);
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const u = start(), d = any(); await ignoresOthers({ write: M.dump(c, d), request: M.request(c), send: (m) => u.midi(Uint8Array.from(m)) });
});

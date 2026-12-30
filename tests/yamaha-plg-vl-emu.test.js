// The PLG100-VL page against the board's own operating system (V1.12) in an H8/300H interpreter, tools/yamaha/vl70_emu.mjs (not in git:
// skipped without it). The messages go to the port the unit passes its MIDI IN to; what the board holds is read on the unit's own
// line to it. Not a check on hardware; the unit around it is not run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/yamaha-mu100.js';
import * as B from '../js/devices/defs/yamaha-plg-vl.js';
import * as F from '../js/devices/defs/yamaha-vl70m-format.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const image = new URL('../re/yamaha/mu/img/plg100vl.bin', import.meta.url);
const ready = [file('vl70_emu.mjs'), file('mu50_check.mjs'), image].every((f) => fs.existsSync(f));
const E = ready ? await import(file('vl70_emu.mjs').href) : null, C = ready ? await import(file('mu50_check.mjs').href) : null;
const opt = { skip: ready ? false : 'firmware not present', timeout: 600000 };
const page = def.objects.find((o) => o.key === B.KEY);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);

class Board {
  constructor() { this.m = new E.Vl70('plg100vl'); this.m.reset(); this.m.ms(3000); this.sent = 0; }
  send(b, ctx) { this.sent++; this.m.midiIn.push(...b); this.m.ms(Math.max(b.length * 0.32 + 8, def.gapAfter(b, ctx))); this.m.sci1Out = []; }
  ask(b, ms) { const o = this.m.talk(b, ms); return o.slice(o.indexOf(0xf0), o.indexOf(0xf7) + 1); }
  value(addr, model) { return F.parse(this.ask([0xf0, 0x43, 0x30, model, ...addr, 0xf7], 9)).data; }
  /** What the board holds, as the page's data. */
  read(part) {
    const d = B.init();
    for (const p of page.params) {
      if (!p.addr || p.kind === 'vl' || p.kind === 'part150') continue;
      const [h, m, l] = p.addr;
      d.set(this.value(h === 8 || h === 9 ? [h, part, l] : [h, m, l], h === 8 || (h === 9 && l < 0x17) ? 0x4c : 0x57), p.offset);
    }
    for (let i = 0; i < 8; i++) d[F.NAME + i] = this.value([0x10, 0, i], 0x57)[0];
    for (const l of [0x1b, 0x1c]) d[F.PART9 + l] = this.value([9, part, l], 0x57)[0];
    d.set(F.parse(this.ask([0xf0, 0x43, 0x20, 0x57, 0x20, 0, 0, 0xf7], 900)).data, F.ELEMENT);
    return d;
  }
}
/** Bytes the page shows ; the voice's bank and program are checked by its name. */
const shownBytes = [...new Set(page.params.filter((p) => !['assign', 'voice', 'part150'].includes(p.kind)).flatMap((p) => Array.from({ length: p.nibbles || p.size || 1 }, (_, i) => p.offset + i)))].sort((a, b) => a - b);
const differ = (a, b) => shownBytes.filter((o) => a[o] !== b[o]).map((o) => `${o.toString(16)}: ${a[o]}/${b[o]}`).join(' ');

test('PLG100-VL: the part, a voice, the whole page, every parameter one by one, the memories', opt, () => {
  const u = new Board(), ctx = { deviceId: 5, data: {} }, rnd = C.random(70);
  const put = (msgs) => { for (const m of list(msgs)) u.send(m, ctx); };
  const d = ctx.data[B.KEY] = B.init();
  d[B.ASSIGN] = 0;
  put(page.sendAll.build(d, ctx));
  assert.equal(differ(d, u.read(0)), '', 'Send to the board');
  // a preset by its name
  put(page.slots.recall(1, 6, ctx));
  assert.equal(F.voiceName(u.read(0)), page.slots.names(1)[6]);
  // every parameter alone
  put(page.sendAll.build(d, ctx));
  let whole = 0;
  for (const p of page.params) {
    if (['assign', 'voice', 'element'].includes(p.kind)) continue;
    const v = C.shown(p, d, ctx);
    if (v.hidden || v.readOnly || (p.whole && whole++ % 12)) continue;
    const value = C.valueOf(v, rnd);
    writeParam(d, v, value);
    put(page.sendParam(p, readParam(d, v), d, ctx));
    p.after?.(d, value, ctx);
  }
  assert.equal(differ(d, u.read(0)), '', 'every parameter');
  assert.ok(page.params.some((p) => p.kind === 'part150')); // the PLG150-VL's Breath Mode: sent above too, and this board let it pass
  // after a choice the board has another element: the next change sends the page's
  put(page.slots.recall(0, 1, ctx));
  const p = page.params.find((x) => x.kind === 'vl' && !x.whole);
  const out = list(page.sendParam(p, readParam(d, p), d, ctx));
  assert.equal(out[0].length > 1300, true);
  put(out);
  assert.deepEqual(u.read(0).slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE), d.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE));
  // memories
  page.setName(d, 'Kept 01'); put(page.slots.store(F.CUS, 4, ctx, d)); page.setName(d, 'Kept 02'); put(page.slots.store(F.INT, 9, ctx, d));
  u.m.ms(1500);
  put(page.slots.recall(F.CUS, 4, ctx)); u.m.ms(300);
  const cus = u.read(0);
  assert.equal(F.voiceName(cus), 'Kept 01');
  assert.deepEqual(cus.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE), d.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE));
  put(page.slots.recall(F.INT, 9, ctx)); u.m.ms(300);
  const int = u.read(0);
  assert.equal(F.voiceName(int), 'Kept 02');
  for (const l of [0x18, 0x1a, 0x69, 0x71]) assert.equal(int[F.PART + l], d[F.PART + l], `Internal keeps 08 ${l.toString(16)}`);
  // another part: the board keeps 16 tables of 110 bytes and answers from the first one only, so part 3 is compared in its RAM
  const table = (part) => Array.from(u.m.mem.slice(0x204d14 + part * 110, 0x204d14 + (part + 1) * 110));
  d.set([33, 2, 0], F.PART + 1); page.setName(d, 'Part one'); put(page.sendAll.build(d, ctx)); u.m.ms(500);
  const first = table(0), third = table(2);
  assert.notDeepEqual(third, first);
  const assign = page.params.find((x) => x.kind === 'assign');
  d[B.ASSIGN] = 2; put(page.sendParam(assign, 2, d, ctx)); u.m.ms(500);
  assert.equal(u.value([8, 2, 5], 0x4c)[0] < 2, true, 'plays part 3');
  assert.equal(u.value([8, 0, 5], 0x4c)[0], 127, 'no longer part 1');
  put(page.slots.recall(1, 6, ctx)); u.m.ms(300);
  assert.equal(String.fromCharCode(...Array.from({ length: 8 }, (_, i) => u.value([0x10, 0, i], 0x57)[0])).trimEnd(), page.slots.names(1)[6]);
  d.set([33, 2, 0], F.PART + 1);
  put(page.sendAll.build(d, ctx)); u.m.ms(500);
  assert.deepEqual(table(2).map((v, i) => (v === first[i] ? null : [i, first[i], v])).filter(Boolean), [[4, 0, 2]], 'only the channel is another');
  assert.equal(String.fromCharCode(...Array.from({ length: 8 }, (_, i) => u.value([0x10, 0, i], 0x57)[0])), 'Part one');
});

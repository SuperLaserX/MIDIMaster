// The JX-8P editor against the unit's own operating system (3.1 and 2.1), run in tools/roland/jx/jx8p_board.mjs: every value of
// every setting and the display's text for it, whole tones, the patch, stores, tones chosen on the panel, the presets.
// Skipped without the EPROM images.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Jx8pBoard, messages, image, present } from '../tools/roland/jx/jx8p_board.mjs';
import * as T from '../js/devices/defs/roland-jx-tone.js';
import def, { parse } from '../js/devices/defs/roland-jx8p.js';
import { paramRange, readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const [tone, patch] = def.objects, { tidyPatch } = def._test, ctx = { channel: 0, loaded: new Set() };
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : T.upTo(max - min + 1).map((i) => min + i); };
let seed = 7; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = () => { const d = T.initTone(); for (const p of T.PARAMS) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } for (let i = 0; i < 10; i++) d[i] = T.CHARS.charCodeAt(rnd(T.CHARS.length)); return d; };
const live = (u) => { const d = u.mem(0x8700, 59); d[10] = 32; return d; }, same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
/** The battery memory of a unit whose MIDI settings are on, channel 1, with 32 (and a cartridge's 32) tones. */
function setup() {
  const mem = T.upTo(64).map(random), ram = new Uint8Array(0x800), cartridge = new Uint8Array(0x800);
  for (const r of [ram, cartridge]) for (let p = 0; p < 8; p++) r.set([32, 9 * p, 0, 0, p & 1, 20, 64, p, r === ram ? 1 : 0], 9 * p);
  ram.fill(127, 0x4e, 0x5b); ram[0x59] = 0; mem.forEach((d, i) => (i < 32 ? ram.set(d, 0x60 + 59 * i) : cartridge.set(d, 0xa0 + 59 * (i - 32))));
  return { mem, ram, cartridge };
}
const send = (u, msgs, ms = 60) => { for (const m of msgs) { u.send(m); u.drain(Math.max(ms, def.gapAfter(m))); } return u; };
const heard = (u) => messages(u.midi()).map((m) => Uint8Array.from(m));

/** The name and the value written last on the display: 9F 20 BF 00 F3, group, number, name; 93 20 B3 00 F3, value; F6 n F7 is a number. */
function screen(bytes) {
  const s = String.fromCharCode(...bytes), part = (head) => { const at = s.lastIndexOf(head); return at < 0 ? '' : s.slice(at + head.length).split('\x93')[0]; };
  return { name: part('\x9f \xbf\0\xf3').slice(3).trim(), value: part('\x93 \xb3\0\xf3').replace(/\xf6(.)\xf7/gs, (_, c) => c.charCodeAt(0)).replace(/[^\x20-\x7e]/g, '').replace(/ /g, '') };
}
/** What the display shows for a choice named here in full. */
const WORDS = { Noise: 'NOIS', Square: 'SQUA', Pulse: 'PULS', Sawtooth: 'SAWT', 'SYNC 1': 'SNC1', 'SYNC 2': 'SNC2', Random: 'RAND', Sine: 'SINE', 'ENV-2': 'ENV2', 'ENV-2 inverted': 'k-2', 'ENV-1 inverted': 'k-1', 'ENV-1': 'j-1' };
for (const model of ['v31', 'v21']) {
  const skip = present(model) ? false : 'no EPROM image';
  test(`${model}: every value of every setting, with the display's name and text for it`, { skip }, () => {
    const { ram } = setup(), u = new Jx8pBoard(model, { ram }).boot(); u.key('edit').run(100); let n = 0;
    let d = live(u); send(u, [tone.toSyx(d, ctx), tone.sendParam(T.paramAt(35), 0, d, ctx)]);
    for (const p of T.PARAMS) values(p).forEach((v, i) => {
      d = d.slice(); writeParam(d, p, v); u.clear(); send(u, [tone.sendParam(p, v, d, ctx)], i ? 60 : 200); n++;
      assert.deepEqual(live(u), d, `${p.key} ${v}`); assert.equal(u.midi().filter((b) => b !== 0xfe).length, 0);
      const { name, value } = screen(u.shown), want = p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v);
      if (!i) assert.equal(name, p.shown); // written when another setting comes, then only the value
      const shown = WORDS[want] ?? want, mode = /Mode$/.test(p.key) && p.key !== 'vcaMode';
      if (/^[+-]?\d+$/.test(shown)) assert.equal(Number(value), Number(shown), `${p.key} ${v}: ${value}`); else assert.equal(value, mode ? shown.replace('ENV2', 'j-2') : shown, `${p.key} ${v}`);
    });
    assert.ok(n > 2000);
  });
  test(`${model}: whole tones, the patch, the memory out and in`, { skip }, async () => {
    const { mem, ram, cartridge } = setup(), u = new Jx8pBoard(model, { ram, cartridge }).boot();
    for (let i = 0; i < 12; i++) { const t = random(); send(u, [tone.toSyx(t, ctx)]); assert.deepEqual(live(u), t); }
    // the patch being played
    let d = patch.init(); send(u, [patch.toSyx(d, ctx)], 200); assert.deepEqual(tidyPatch(u.mem(0x8768, 9)), d); assert.deepEqual(live(u), mem[0], 'its tone comes with it');
    for (const p of patch.params) for (const v of values(p)) {
      if (p.key === 'tone' && v > 63 && v % 9) continue;
      d = d.slice(); writeParam(d, p, v); send(u, [patch.sendParam(p, v, d, ctx)], p.key === 'tone' ? 60 : 25); assert.deepEqual(u.mem(0x8768, 9), d, `${p.key} ${v}`);
      if (p.key === 'tone' && v < 64) assert.deepEqual(live(u), mem[v], `tone ${v}`);
    }
    // as the editor asks for it: the bank button, then the tone buttons 1 to 32
    const all = [];
    for (const k of ['internal', 'cartridge']) { u.key(k).run(100); u.clear(); u.key(k).run(100); for (let i = 0; i < 32; i++) u.press(i >> 3, i & 7).run(80); all.push(...heard(u)); }
    const items = def.libraryItems(all).sort((a, b) => a.label[5].localeCompare(b.label[5]) * -1 || a.label.slice(6) - b.label.slice(6));
    assert.equal(items.length, 64); assert.deepEqual(items.map((i) => i.data), mem);
    // recall, and storing: into an empty unit and its cartridge
    for (const n of [5, 31, 32, 60]) { send(u, [tone.slots.recall(n >> 5, n & 31, ctx)], 60); assert.deepEqual(live(u), mem[n]); }
    const blank = setup(), v = new Jx8pBoard(model, { ram: blank.ram, cartridge: blank.cartridge }).boot(), some = items.filter((_, i) => i % 5 === 0);
    send(v, def.tidySend(some.flatMap((i) => i.msgs), ctx));
    mem.forEach((t, i) => { const at = i < 32 ? v.nv.slice(0x60 + 59 * i, 0x9b + 59 * i) : v.cart.slice(0xa0 + 59 * (i - 32), 0xdb + 59 * (i - 32)); at[10] = 32; assert.ok(same(at, i % 5 ? blank.mem[i] : t), `place ${i}`); });
    assert.ok(same(v.nv.slice(0, 0x4b), blank.ram.slice(0, 0x4b)), 'the patches are left alone');
  });
  test(`${model}: a patch chosen on the panel, the presets from the image, EXCLUSIVE off`, { skip }, () => {
    const { ram } = setup(), u = new Jx8pBoard(model, { ram }).boot(), rom = T.findPresets(image(model)); assert.ok(rom);
    for (let i = 0; i < 64; i++) {
      const raw = rom.slice(59 * i, 59 * i + 59), t = T.tidyTone(raw); assert.equal(T.getName(t).trim().replace('ACC0R', 'ACCOR'), T.PRESET_NAMES[i], `preset ${i}`); send(u, [tone.slots.recall(2 + (i >> 5), i & 31, ctx)], 60);
      const now = live(u); raw[10] = 32; assert.deepEqual(now, raw); for (const p of T.PARAMS) if (p.options) assert.equal(readParam(t, p), readParam(now, p), `preset ${i} ${p.key}`);
    }
    u.clear(); u.key('up').run(200); const sent = heard(u).map(parse), at = [...u.mem(0x8768, 9)]; assert.deepEqual([...sent.find((x) => x.kind === 'patch' && x.op === 'apr').data], at); assert.ok(at[1] % 9 === 0 && at[7] === at[1] / 9, 'a patch of the memory');
    assert.deepEqual(sent.find((x) => x.kind === 'tone').data, live(u));
    const off = ram.slice(); off[0x5a] = 0; const v = new Jx8pBoard(model, { ram: off }).boot(), was = live(v); send(v, [tone.toSyx(random(), ctx)]); assert.deepEqual(live(v), was, 'without EXCLUSIVE nothing is taken');
  });
}
test('the unit setup texts: which buttons show which MIDI setting, and what keeps it', { skip: present('v31') ? false : 'no EPROM image' }, () => {
  const { ram } = setup(); ram[0x5a] = 0; ram[0x4d] = 0;
  const u = new Jx8pBoard('v31', { ram }).boot(), text = () => String.fromCharCode(...u.shown.filter((c) => c > 31 && c < 127)), show = (a, b) => { u.press(0, a - 1).run(100); u.clear(); u.press(0, b - 1).run(200); return text(); };
  u.key('midi').run(100); assert.match(show(1, 1), /MIDI {2}CH +1/); assert.match(show(1, 2), /P\. CHANGE +ON/); assert.match(show(2, 6), /EXCLUSIVE *OFF/);
  u.adc[1] = 30; u.run(300); u.adc[1] = 255; u.run(300); u.clear(); u.key('write').run(1500); assert.match(text(), /WRITTEN +MIDI/); assert.ok(u.nv[0x5a] > 63, 'EXCLUSIVE kept ON');
});

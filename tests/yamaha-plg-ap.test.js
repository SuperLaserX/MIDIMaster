// The PLG150-AP page in the editors of the units that can carry the board: the messages of its manual, and the board's own program in the
// emulator of the MU100R's processor (tools/yamaha/mu100_emu.mjs and the image are not in git: that part is skipped without them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as B from '../js/devices/defs/yamaha-plg-ap.js';
import * as DRUMS from '../js/devices/defs/yamaha-plg-drums.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg', 'cs6x', 'cs6r', 's80'];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const pageOf = (h) => defs[h].objects.find((o) => o.key === B.KEY), page = pageOf('mu100');
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [Array.from(m)]);
const open = (h = 'mu100') => { const parts = defs[h].objects.find((o) => o.key === 'parts'); return { deviceId: 2, data: { ...(parts ? { parts: parts.init() } : {}), [B.KEY]: pageOf(h).init() } }; };

for (const h of HOSTS) {
  test(`PLG150-AP on the ${h}: its page only while its box is ticked; its messages recognised, apart from the drum boards'`, async () => {
    const def = defs[h], settings = { value: {} };
    const host = { device: { get value() { return settings.value; } }, settings: { on: () => () => {} }, shell: { renderNav() {} } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: ['system', 'plgvl', 'plgdr', B.KEY].map((key) => ({ key })), context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['system']);
    settings.value = { [B.SETTING]: true };
    assert.deepEqual(inst.pages.map((p) => p.key), ['system', B.KEY]);
    const pg = pageOf(h), d = pg.init(); d[B.CURVE] = 6; d[B.PART + 1] = 9; d[B.PART + 0x18] = 5;
    const msgs = splitSysex(Uint8Array.from(pg.toSyx(d, { deviceId: 0, data: {} }))).map((m) => Array.from(m));
    assert.equal(msgs.length, 3);
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend?.(m) && !DRUMS.isBoard(m)));
    assert.deepEqual(def.libraryItems(msgs).map((i) => [i.object, i.msgs.length]), [[B.KEY, 3]]);
    assert.deepEqual([...pg.fromSyx(msgs)].slice(1, 2).concat([...pg.fromSyx(msgs)].slice(B.PART)), [6, ...d.subarray(B.PART)]);
  });
}

test('PLG150-AP: messages of the manual', () => {
  const ctx = open(), d = ctx.data[B.KEY], set = (key, v) => { const p = page.params.find((x) => x.key === key); writeParam(d, shown(p, d), v); return list(page.sendParam(p, v, d, ctx)); };
  const own = (...a) => [[0xf0, 0x43, 0x12, 0x67, ...a, 0xf7]];
  assert.deepEqual(set('assign', 4), [[0xf0, 0x43, 0x12, 0x4c, 0x70, 7, 0, 4, 0xf7]]);
  assert.deepEqual(set('curve', 7), own(1, 0, 0, 7));
  assert.deepEqual(set('voice', 31), [32, 1, 31].map((v, i) => [0xf0, 0x43, 0x12, 0x4c, 8, 4, 1 + i, v, 0xf7]));
  assert.deepEqual([...ctx.data.parts.subarray(4 * 128 + 1, 4 * 128 + 4)], [32, 1, 31]);
  assert.deepEqual(set('bassFreq', -64), own(0x61, 4, 0, 0));
  assert.deepEqual(set('reverb', -127), own(0x61, 4, 6, 0x3f, 1));
  assert.deepEqual(set('dryWet', 127), own(0x61, 4, 0x0f, 0x40, 0x7f));
  assert.deepEqual(set('delay', 7149), own(0x61, 4, 0x17, 0x77, 0x6d));
  assert.deepEqual(set('delay', -7149), own(0x61, 4, 0x17, 8, 0x13));
  set('assign', 127);
  assert.deepEqual(set('bassFreq', 3), []);
  assert.throws(() => page.sendAll.build(d, ctx));
});

test('PLG150-AP: a voice shows the offsets the manual lists for it', () => {
  const d = page.init(), hidden = () => page.params.filter((p) => shown(p, d).hidden).map((p) => p.key);
  const fx = ['reverb', 'chorus', 'lfoFreq', 'lfoDepth', 'feedback', 'dryWet', 'offset', 'drive', 'clip', 'delay'];
  assert.deepEqual(hidden(), fx);
  for (const [v, some] of [[13, ['dryWet', 'drive', 'clip']], [45, ['dryWet', 'drive', 'clip']], [25, ['chorus', 'lfoFreq', 'lfoDepth', 'feedback', 'dryWet', 'offset']], [61, ['reverb', 'chorus', 'lfoFreq', 'lfoDepth']]]) {
    d[B.VOICE] = v; assert.deepEqual(fx.filter((k) => !hidden().includes(k)), some, B.voiceName(v));
  }
  assert.equal(page.name(d), 'S&H Pno*');
  for (const p of page.params) { const { min, max } = paramRange(p); for (const v of [min, max]) assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key); }
});

const emu = new URL('../tools/yamaha/mu100_emu.mjs', import.meta.url), image = new URL('../re/yamaha/mu/img/plg150ap.bin', import.meta.url);
const ready = fs.existsSync(emu) && fs.existsSync(image);
test('PLG150-AP: the board\'s own program takes the whole page and every setting alone', { skip: ready ? false : 'firmware not present', timeout: 600000 }, async () => {
  const { Mu100 } = await import(emu.href);
  // the board: the same processor; the unit's MIDI IN goes to its first serial port, the unit asks and hears it on the second
  class Board extends Mu100 {
    constructor() { super('plg150ap'); this.out = []; }
    ioWrite(r, v) { if (r === 0x184 && !(v & 0x80) && (this.ssr[1] & 0x80)) this.out.push(this.reg[0x183]); super.ioWrite(r, v); }
    ask(b, ms) { this.out = []; this.in1.push(...b); this.ms(ms); return this.out.slice(this.out.indexOf(0xf0), this.out.lastIndexOf(0xf7) + 1); }
  }
  const u = new Board(); u.reset(); u.ms(2500);
  const ctx = open(), d = ctx.data[B.KEY], put = (msgs) => { for (const m of list(msgs)) { u.midiIn.push(...m); u.ms(Math.max(m.length * 0.32 + 8, defs.mu100.gapAfter(m, ctx))); } };
  const SIZES = [1, 1, 1, 1, 1, 1, 2, 0, 2, 0, 2, 0, 2, 0, 1, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0];
  const read = (part) => { // what the board answers to requests for single settings
    const out = [u.ask([0xf0, 0x43, 0x30, 0x67, 1, 0, 0, 0xf7], 30)[7]];
    SIZES.forEach((n, l) => { if (n) out.push(...u.ask([0xf0, 0x43, 0x30, 0x67, 0x61, part, l, 0xf7], 30).slice(7, 7 + n)); });
    return out;
  };
  const mine = () => [d[B.CURVE], ...d.subarray(B.PART)];
  assert.deepEqual(read(0), mine(), 'the start values');
  // the names it gives the unit for its display
  const name = (i) => String.fromCharCode(...u.ask([0xf0, 0x43, 0x30, 0x4f, 0x7f, 0x10, 0, 32, 1, i, 8, 0xf7], 30).slice(8, 16)).trimEnd();
  assert.deepEqual(Array.from({ length: 64 }, (_, i) => name(i)), Array.from({ length: 64 }, (_, i) => B.voiceName(i)));
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (const [part, voice] of [[0, 25], [5, 31], [15, 13]]) {
    d[B.ASSIGN] = part; d[B.VOICE] = voice;
    put(page.sendAll.build(d, ctx));
    assert.deepEqual(read(part), mine(), `the page, part ${part + 1}`);
    for (const p of page.params) {
      if (['assign', 'voice'].includes(p.key)) continue;
      const v = p.min + rnd(p.max - p.min + 1);
      writeParam(d, p, v); assert.equal(readParam(d, p), v);
      put(page.sendParam(p, v, d, ctx));
    }
    assert.deepEqual(read(part), mine(), `every setting, part ${part + 1}`);
  }
});

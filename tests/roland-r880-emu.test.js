// The R-880 editor against the unit's own programs (OS 2.00 and 1.01) and the GC-8's in emulators (tools/roland/r880): the
// check that stands in for a hardware check. Skipped without the ROM images (re/roland/r880, not in git) or the tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import def, * as R from '../js/devices/defs/roland-r880.js';
import * as C from '../js/devices/defs/roland-r880-common.js';
import { wrongHeaders } from './helpers/roland-header.js';

const DIR = [new URL('../re/roland/r880/', import.meta.url), new URL('file:///Z:/MIDIMaster/re/roland/r880/')].find((d) => existsSync(new URL('r880_2_00.bin', d)));
const TOOL = new URL('../tools/roland/r880/r880.mjs', import.meta.url), GC8 = new URL('../tools/roland/r880/gc8.mjs', import.meta.url);
const file = (n) => readFileSync(new URL(n, DIR)), ERROR = 0x58f;
const { params, sendParam, unit, gc, errorText } = { ...R._test, errorText: R.errorText };

/** The unit with an empty memory (it starts on MIDI channel 16), and a player that waits as the editor waits. */
async function board(t, version) {
  if (!DIR || !existsSync(TOOL)) { t.skip('ROM images or tools not present'); return null; }
  const { R880 } = await import(TOOL.href), m = new R880(file(`r880_${version}.bin`)).boot(); m.ms(900); m.ram[ERROR] = 0;
  const play = (list) => {
    const msgs = typeof list[0] === 'number' ? [list] : list, bad = []; m.out = [];
    for (const raw of msgs) {
      m.ram[ERROR] = 0; m.inQ.push(...raw); m.nextIn = m.cpu.states; while (m.inQ.length) m.ms(0.5); m.ms(Math.max(8, C.pause(raw)));
      const n = m.ram[ERROR]; if (n) bad.push(`${C.parse(raw).addr}: ${Buffer.from(m.ram.slice(ERROR + 1, ERROR + 1 + n)).toString('latin1')}`);
    }
    m.ms(60); const acks = m.out.join().split('240,65,15,27,67,247').length - 1; if (acks !== msgs.length) bad.push(`${acks} of ${msgs.length} taken`);
    return bad;
  };
  return { m, play };
}

for (const version of ['2_00', '1_01']) {
  test(`R-880 OS ${version.replace('_', '.')}: takes every starting point at the editor's pace, without an error`, { timeout: 600000 }, async (t) => {
    const b = await board(t, version); if (!b) return;
    for (const [label, make] of version === '2_00' ? R.STARTS : R.STARTS.slice(0, 7)) assert.deepEqual(b.play(C.whole(make(), 15)), [], label);
  });
}

test('R-880: takes the ends of every range, in each mode of a block', { timeout: 900000 }, async (t) => {
  const b = await board(t, '2_00'); if (!b) return;
  const seen = new Set(), send = (d, p, v) => { writeShown(d, p, v, {}); return b.play(sendParam(p, v, d, { channel: 15 })); };
  let n = 0;
  for (const i of [0, 4, 2, 5, 6, 8]) {
    const d = R.STARTS[i][1](); if (i === 0) { d[C.SEG[70].at] = C.COMP; C.algorithm(d); }
    b.play(C.whole(d, 15));
    for (const p of params) {
      if (seen.has(p.key) || p.all || /^[eom]\d+[tlab]/.test(p.key) && !/^e1[tl]20$|^m1a$/.test(p.key)) continue;
      const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden || (p.connect && !/M1a|CR1$/.test(p.key))) continue;
      seen.add(p.key); const was = readParam(d, p);
      for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [v.min, v.max]) { const e = send(d, p, x); n++; if (!p.connect) assert.deepEqual(e.filter((y) => !/taken/.test(y)), [], `${p.key} ${x}`); }
      send(d, p, was);
    }
  }
  assert.ok(n > 250, `${n} changes`);
});

test('R-880: the unit page reads the unit itself', { timeout: 300000 }, async (t) => {
  const b = await board(t, '2_00'); if (!b) return; const { m } = b;
  const api = { ctx: { channel: 15 }, replies: () => { const r = []; for (const x of m.out) { if (x === 0xf0) r.push([]); r.at(-1)?.push(x); } return r.filter((x) => x.at(-1) === 0xf7); },
    send(x) { m.out = []; m.inQ.push(...x); m.nextIn = m.cpu.states; while (m.inQ.length) m.ms(0.5); m.ms(30); },
    async request(x, match, decode) { this.send(x); for (let i = 0; i < 40 && !this.replies().find(match); i++) m.ms(5); const r = this.replies().find(match); assert.ok(r, `an answer to ${R._test.describe(x)}`); return decode(r); } };
  let d = await unit.fetch(api); const t2 = (k) => { const p = unit.params.find((q) => q.key === k); return p.dynamic(d, {}).format(); };
  assert.equal(t2('version'), '2.00'); assert.equal(errorText(d), '');
  api.send(unit.sendParam({ key: 'mute' }, 1, d, { channel: 15 })); api.send(C.dat([1, 0x10, 0], [1, 0, 50, 0, 0, 0, 0, 0], 15)); m.ms(300);
  d = await unit.fetch(api); assert.equal(d[0], 1, 'Mute is on'); assert.ok(errorText(d).length > 5, `the reason of a refusal: ${errorText(d)}`);
});

test('R-880: the connection of all 676 algorithm choices is the GC-8\'s own', (t) => {
  if (!DIR || !existsSync(new URL('gc8-connections.json', DIR))) { t.skip('no recording of the GC-8'); return; }
  const all = JSON.parse(file('gc8-connections.json')), bytes = (s) => s.split(' ').map((x) => parseInt(x, 16)); let n = 0;
  for (const [k, [connection, modes]] of Object.entries(all)) {
    const w = [...k].map(Number), d = new Uint8Array(C.SIZE), e = new Uint8Array(C.SIZE);
    [d[C.MD1], d[C.MD2], d[C.IO]] = w; d[C.SEG[70].at] = w[5]; d[C.SEG[70].at + 1] = w[6]; C.route(d); C.readConnection(e, bytes(connection)); n++;
    assert.deepEqual(C.INPUTS.map((i) => C.sourceOf(d, i)), C.INPUTS.map((i) => C.sourceOf(e, i)), k); if (modes) assert.deepEqual(C.dspModes(d), bytes(modes), k);
  }
  assert.equal(n, 676);
});

test('GC-8: takes the program change table', { timeout: 300000 }, async (t) => {
  if (!DIR || !existsSync(GC8) || !existsSync(TOOL)) { t.skip('ROM images or tools not present'); return; }
  const { Gc8 } = await import(GC8.href), { R880 } = await import(TOOL.href);
  const m = new Gc8({ rom: file('gc8rom.bin'), card: file('card.bin'), font: file('font.bin') }), r = new R880(file('r880_2_00.bin')).boot(); r.out = [];
  let cur = null;
  const run = (ms) => { for (let i = 0; i < ms; i++) { m.run(1); r.ms(1); r.inQ.push(...m.uart[0].out.splice(0)); for (const b of r.out.splice(0)) { if (b === 0xf0) cur = []; if (!cur) continue; cur.push(b); if (b === 0xf7) { if (cur[2] !== 0x7f) m.receive(cur, 0); cur = null; } } } };
  run(9000);
  const d = gc.init(); for (let i = 0; i < 128; i++) { d[i * 2] = (i * 37 + 5) % 99; d[i * 2 + 1] = i & 1; }
  const TABLE = 0x58f6, was = Array.from(m.mem.slice(TABLE, TABLE + 128)); // the GC-8's table: the memory, bit 7 for the card
  for (let k = 0; k < 6; k++) { let what; for (const x of gc.sendAll.build(d)) { const [name, bad] = wrongHeaders(x, [0x1c], 3)[k]; what = name; m.receive(bad, 1); run(400); } assert.deepEqual(Array.from(m.mem.slice(TABLE, TABLE + 128)), was, `whole messages with ${what}`); }
  for (const x of gc.sendAll.build(d)) { m.receive(x, 1); run(400); }
  for (let i = 0; i < 128; i++) assert.equal(m.mem[TABLE + i], d[i * 2] | d[i * 2 + 1] << 7, `program ${i + 1}`);
});

test('R-880: whole messages with a wrong header: no answer, nothing changed', { timeout: 300000 }, async (t) => {
  const b = await board(t, '2_00'); if (!b) return; const { m } = b, at = [0, 0, 5];
  const say = (x) => { m.out = []; m.inQ.push(...x); m.nextIn = m.cpu.states; while (m.inQ.length) m.ms(0.5); m.ms(120); return m.out.filter((v) => v < 0xf8); };
  // a request is answered with the data message, which waits for our ACK, then the end, which waits for one more; everything received is passed on as well
  const ask = C.rqd(at, 1, 15), now = () => { const l = say(ask), k = l.indexOf(0x42); assert.ok(k > 0, 'an answer'); for (const _ of [1, 2]) say([0xf0, 0x41, 15, 0x1b, 0x43, 0xf7]); return l[k + 4]; }, was = now(), write = unit.sendParam({ key: 'mute' }, 1 - was, unit.init(), { channel: 15 });
  const reply = (x) => say(x).join().replace(Array.from(x).join(), '').replace(/^,/, ''), error = (what) => (what === 'a wrong checksum' ? '240,65,15,27,78,247' : ''); // ERR
  for (const [what, x] of wrongHeaders(ask, [0x1b], 3)) assert.equal(reply(x), error(what), `a request with ${what}`);
  for (const [what, x] of wrongHeaders(write, [0x1b], 3)) { assert.equal(reply(x), error(what), what); assert.equal(now(), was, `a write with ${what}`); }
  say(write); assert.equal(now(), 1 - was);
});

// The MT-100 editor against the OS 2.0.3 of its sound board, run in an emulator (tools/roland/la/machine.mjs), and the way there through its
// sequencer board (tools/roland/la/pr100.mjs). The MT-100 cannot answer, but its sound board alone can: so the editor's copy of the unit's
// memory is compared with the real one. Skipped without the images in re/roland/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, parseDt1, intToAddr } from '../js/core/midi/roland.js';
import { AT, MODEL, TONE } from '../js/devices/defs/roland-la-common.js';
import def from '../js/devices/defs/roland-mt100.js';

const RE = new URL('../re/roland/', import.meta.url), at = (n) => new URL(n, RE);
const skip = { skip: !existsSync(at('la/mt100_203.bin')) && 're/roland/la/mt100_203.bin is missing' };
const skipSeq = { skip: !existsSync(at('mt100/mt100_400.bin')) && 're/roland/mt100/mt100_400.bin is missing' };
const T = def._test, obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); assert.equal(a.length, b.length, msg); };
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const pick = (p) => (p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
const random = (o) => { const d = o.init(); for (const p of o.params) if (p.label !== 'Partial Reserve') writeParam(d, p, pick(p)); return d; };

async function board() {
  const { LaMachine } = await import('../tools/roland/la/machine.mjs');
  const m = new LaMachine({ kind: 'mt32', rom: readFileSync(at('la/mt100_203.bin')) }).boot(1600);
  const read = (a, n) => { const out = []; for (const x of m.midi([Array.from(rq1(MODEL, 0x10, intToAddr(a, 3), n))], { quiet: 250 })) { const p = parseDt1(Uint8Array.from(x), MODEL, 3); if (p) out.push(...p.data); } assert.equal(out.length, n); return Uint8Array.from(out); };
  return { m, read };
}
const context = () => { const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: { patch: new Map() }, settings: {} }; T.copyOf(ctx); return ctx; };
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/** To the unit and into the editor's copy, as the page does it. */
const sender = (m, ctx) => (out, quiet = 25) => { const msgs = list(out).map((x) => Array.from(x)); m.midi(msgs, { quiet }); for (const x of msgs) T.copyOf(ctx).handle(Uint8Array.from(x)); };
/** The whole memory of the unit is what the editor believes. */
function equal(read, ctx, what) {
  const c = T.copyOf(ctx);
  same(c.get(AT.system, 23), read(AT.system, 23), `${what}: system`);
  for (let p = 0; p < 8; p++) same(c.get(AT.parts + p * 16, 12), read(AT.parts + p * 16, 12), `${what}: part ${p + 1}`);
  same(c.get(AT.rhythmPart + 8, 1), read(AT.rhythmPart + 8, 1), `${what}: rhythm part`);
  same(c.get(AT.rhythm, 340), read(AT.rhythm, 340), `${what}: rhythm setup`);
  same(c.get(AT.timbres, 1024), read(AT.timbres, 1024), `${what}: patches`);
  for (let i = 0; i < 64; i++) same(c.get(AT.tones + i * 256, TONE), read(AT.tones + i * 256, TONE), `${what}: tone i${i + 1}`);
  let known = 0;
  for (let p = 0; p < 8; p++) if (c.known(p)) { known++; same(c.get(AT.tone + p * TONE, TONE), read(AT.tone + p * TONE, TONE), `${what}: tone of part ${p + 1}`); }
  return known;
}

test('switched on: the pages show what the unit holds', skip, async () => {
  const { read } = await board();
  assert.equal(equal(read, context(), 'power on'), 0, 'every part plays a preset tone');
});

test('every setting at both ends of its range, sent as the page sends it', skip, async () => {
  const { m, read } = await board(), ctx = context(), push = sender(m, ctx);
  T.target.part = 0;
  const where = { patch: () => read(AT.tone, TONE), timbre: () => { const d = read(AT.parts, 8); d[7] = 0; return d; }, performance: () => T.pageOf(ctx, 'performance'), rhythm: () => read(AT.rhythm, 340), system: () => Uint8Array.from([read(AT.system, 1)[0], read(AT.system + 0x16, 1)[0]]) };
  let n = 0;
  for (const key of ['timbre', 'performance', 'rhythm', 'system', 'patch']) {
    const o = obj(key), few = key === 'rhythm' ? (p) => ['k24', 'k60', 'k108'].includes(p.section) : key === 'performance' ? (p) => ['common', 'part0', 'part7', 'rhythm'].includes(p.section) : key === 'patch' ? (p) => ['common', 'p1', 'p4'].includes(p.section) : () => true;
    for (const p of o.params.filter(few)) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) {
      const d = T.pageOf(ctx, key);
      if (p.label === 'Partial Reserve') d.fill(0, 13, 22);
      writeParam(d, p, v); push(p.send(v, ctx, d)); n++;
      if (key === 'performance') { same(T.copyOf(ctx).get(AT.system, 23), read(AT.system, 23), `${p.label} = ${v}: system`); same(T.copyOf(ctx).get(AT.parts, 12), read(AT.parts, 12), `${p.label} = ${v}: part 1`); }
      else assert.equal(readParam(where[key](), p), v, `${key} ${p.section} ${p.label} = ${v}`);
      assert.equal(readParam(T.pageOf(ctx, key), p), v, `${key} ${p.label} = ${v} on the page`);
    }
  }
  assert.ok(n > 330, `${n} values`);
  equal(read, ctx, 'after all');
});

test('stores, tone and program changes, controllers, whole sends: the copy stays equal; reset and Send everything', skip, async () => {
  const { m, read } = await board(), ctx = context(), push = sender(m, ctx);
  const tone = obj('patch'), timbre = obj('timbre'), parts = obj('performance');
  const setup = () => { const d = random(parts); d.set([1, 2, 3, 4, 5, 6, 7, 0, 4], 13); for (let p = 0; p < 9; p++) d[22 + p] = p; return d; };
  for (const i of [0, 5, 63]) push(tone.slots.store(0, i, ctx, tone.nameField.set(random(tone), `Slot ${i}`)));
  for (const i of [0, 64, 127]) push(timbre.slots.store(0, i, ctx, random(timbre)));
  push(obj('rhythm').sendAll.build(random(obj('rhythm')), ctx)); push(parts.sendAll.build(setup(), ctx)); push(obj('system').sendAll.build(Uint8Array.from([12, 77]), ctx));
  equal(read, ctx, 'stores and whole objects');
  // an internal tone is known, a preset is not until the first change sends the page
  T.target.part = 3;
  const own = T.pageOf(ctx, 'timbre'); own[0] = 2; own[1] = 5; push(timbre.sendAll.build(own, ctx), 80);
  assert.equal(tone.name(T.pageOf(ctx, 'patch')), 'Slot 5');
  own[0] = 1; push(timbre.sendAll.build(own, ctx), 80);
  assert.equal(T.copyOf(ctx).known(3), false); assert.match(tone.note(ctx), /plays a preset tone/);
  const d = random(tone), p = tone.params.find((x) => x.label === 'TVA Level' && x.section === 'p2');
  push(p.send(d[p.offset], ctx, d)); assert.equal(T.copyOf(ctx).known(3), true); same(read(AT.tone + 3 * TONE, TONE), T.cleanTone(d), 'the first change sends the page');
  assert.equal(list(p.send(1, ctx, d)).length, 1, 'then only the change');
  for (const b of [[0xc0, 0], [0xc1, 64], [0xc6, 127], [0xb2, 7, 99], [0xb8, 7, 30], [0xb1, 10, 3], [0xb4, 101, 0], [0xb4, 100, 0], [0xb4, 6, 30], [0xb5, 6, 9]]) push([b], 80);
  assert.ok(equal(read, ctx, 'channel messages') >= 1);
  // the same settings after a power cycle
  const other = await board(), all = T.everything(ctx).map((x) => Array.from(x));
  other.m.midi(all, { quiet: 100 });
  equal(other.read, ctx, 'Send everything');
  // Reset
  push([[0xf0, 0x41, 0x10, 0x16, 0x12, 0x7f, 0, 0, 0, 1, 0xf7]], 300);
  equal(read, ctx, 'reset: all but the volume'); assert.equal(read(AT.system + 0x16, 1)[0], 77);
});

test('the sequencer board passes everything on with THRU and EXCL on, at full speed', skipSeq, async () => {
  const { Pr100 } = await import('../tools/roland/la/pr100.mjs');
  const s = new Pr100(readFileSync(at('mt100/mt100_400.bin'))).boot(2500); s.press(0);
  const set = (thru, excl) => { s.write(s.phys(0xb7c9), thru); s.write(s.phys(0xc319 + 0x70), excl ? 0 : 1); };
  const ctx = context(), tone = obj('patch'), bytes = [...tone.slots.store(0, 0, ctx, random(tone)), ...obj('rhythm').sendAll.build(random(obj('rhythm')), ctx)].flatMap((x) => Array.from(x));
  const out = (b) => s.midi(b)[0].filter((x) => x !== 0xfe);
  set(1, true); same(out(bytes), bytes, 'THRU ON, EXCL ON'); assert.equal(s.lost || 0, 0);
  assert.deepEqual(out([0x91, 60, 100, 0xc1, 5]), [0x91, 60, 100, 0xc1, 5]);
  set(1, false); assert.notDeepEqual(out(bytes), bytes, 'EXCL OFF spoils it');
  set(0, true); assert.deepEqual(out(bytes), [], 'THRU OFF: nothing');
});

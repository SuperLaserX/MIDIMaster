// Boss DR-880: the editor against the DR-880's own code. OS 2.00 runs in the V850 emulator
// (tools/boss/dr880_machine.mjs): its bulk dump against the editor's messages, a load taken by its receiver and put in
// place by its own installer, patterns and songs read back through its own sequence reader, every value's text.
// Skipped when the OS or the tools are not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/boss-dr880.js';
import * as M from '../js/devices/defs/boss-dr880-memory.js';
import * as S from '../js/devices/defs/boss-dr880-model.js';
import * as D from '../js/devices/defs/boss-dr880-data.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const NAMES = { useq: 'USEQ.DR8', kit: 'UKIT.DR8', tsc: 'UTSC.DR8', gfx: 'UGFX.DR8', sys: 'SYSTEM.DR8' };
const here = ['../re/boss/dr880/os.bin', '../tools/boss/dr880_machine.mjs', ...Object.values(NAMES).map((n) => `../re/boss/dr880/def_${n}`)].every((f) => existsSync(new URL(f, import.meta.url)));
const opts = here ? {} : { skip: 'the DR-880 OS or tools/ are not here' };
const factory = (k) => Uint8Array.from(readFileSync(new URL(`../re/boss/dr880/def_${NAMES[k]}`, import.meta.url)));
const BUF = 0x9fa000;

/** A DR-880 with its factory files (made by its own code), Device ID 17. */
async function unit() {
  const { DR880 } = await import('../tools/boss/dr880_machine.mjs');
  const u = new DR880();
  u.hooks.set(0x18a3d8, () => 0);
  u.call(0x1775e0); u.call(0x185e98); u.call(0x1f55fc, 0x10);
  for (const k in NAMES) u.fs.set(NAMES[k], [...factory(k)]);
  return u;
}
/** Its BULK DUMP of the files in `mask`, as messages. */
function dump(u, mask) {
  const out = [], msgs = [];
  for (const a of [0x1f3b44, 0x188374]) u.hooks.set(a, (r) => { out.push(r[6] & 255); return 0; });
  u.call(0x1e17ac, mask);
  assert.equal(u.call(0x1e15e8), 1);
  let c = null;
  for (const b of out) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7) { msgs.push(Uint8Array.from(c)); c = null; } }
  return msgs;
}
/** Messages into its BULK LOAD receiver, then its installer. -> the receiver's answer for the last one (2: complete). */
function load(u, msgs) {
  const q = [...msgs];
  u.m.w32(0x87c7a8, 1);
  u.hooks.set(0x1b614c, (r) => { const m = q.shift(); if (!m) return 0; m.forEach((b, i) => u.m.w8(BUF + i, b)); u.m.w32(r[7], BUF); return 1; });
  const seen = new Set();
  for (let i = 0; i <= msgs.length; i++) seen.add(u.call(0x1e10d8));
  for (const a of [0x199788, 0x19976c, 0x182f34, 0x1786c4, 0x1dd250, 0x1dd240]) u.hooks.set(a, () => 0); // sound chip and display
  return seen.has(2) ? u.call(0x1e1804) : 0;
}

test('its bulk dump is byte for byte what the editor sends for the same files', opts, async () => {
  const u = await unit(), files = Object.fromEntries(Object.keys(NAMES).map((k) => [k, factory(k).slice(32)]));
  const mine = M.dumpMessages(files, 0x10), its = dump(u, 31);
  assert.equal(its.length, 2306);
  assert.equal(mine.length, its.length);
  its.forEach((m, i) => assert.deepEqual(mine[i], m, `message ${i}`));
  assert.deepEqual(M.filesOf(its).files, files);
  for (const k in files) assert.equal(S.fault(k, files[k]), null, k);
});

test('a load with the editor\'s changes is taken, installed, and dumped back the same', opts, async () => {
  const P = await S.loadPresets(), u = await unit();
  const m = M.parseUseq(factory('useq').slice(32));
  P.patterns.slice(0, 150).forEach((p, i) => { m.patterns[i * 2] = p; });
  m.songs[7] = { ...S.emptySong(), head: S.putName(S.emptySong().head, 0, 14, 'Editor Song'), steps: Array.from({ length: 150 }, (_, i) => (i % 3 ? 500 + i : 1000 + (i % 100))) };
  const kit = factory('kit').slice(32); kit.set(S.presetKit(42), S.KIT_SIZE * 99);
  const files = { useq: M.buildUseq(m), kit };
  assert.equal(load(u, M.dumpMessages(files, 0x10)), 1);
  for (const k in files) assert.deepEqual(Uint8Array.from(u.fs.get(NAMES[k]).slice(32)), files[k], k);
  assert.deepEqual(Uint8Array.from(u.fs.get(NAMES.sys)), factory('sys'), 'a file not in the load stays');
  // its own reader of the pattern memory: open a stream, one event after the other
  u.ram.set(files.useq, 0x1c2000);
  const stream = (n, size) => { const h = u.call(0x1f9594, n), out = []; assert.ok(h >= 0, `stream ${n}`); while (u.call(0x1f9458, h, BUF) === 1) for (let k = 0; k < size; k++) out.push(u.m.r8(BUF + k)); u.m.w16(0x9edb78 + 16 * h, 0); return out; };
  let n = 0;
  for (let i = 0; i < 300; i += 2) for (const [k, key] of [[2 * i + 1, 'chords'], [2 * i + 2, 'notes']]) { u.ram.set(files.useq, 0x1c2000); assert.deepEqual(stream(k, 6), [...m.patterns[i][key]], `pattern ${i} ${key}`); n++; }
  assert.equal(n, 300);
  u.ram.set(files.useq, 0x1c2000);
  const steps = stream(1008, 2);
  assert.deepEqual(steps.filter((_, i) => i % 2 === 0).map((lo, i) => lo | (steps[2 * i + 1] << 8)), m.songs[7].steps);
});

test('a load with a gap is not taken as complete: the old file stays', opts, async () => {
  const u = await unit(), tsc = factory('tsc').slice(32); tsc[0] ^= 1;
  load(u, M.dumpMessages({ tsc }, 0x10).filter((_, i) => i !== 3));
  assert.deepEqual(Uint8Array.from(u.fs.get(NAMES.tsc)), factory('tsc'));
});

test('factory values: the editor\'s defaults are the unit\'s own', opts, () => {
  const f = Object.fromEntries(Object.keys(NAMES).map((k) => [k, factory(k).slice(32)]));
  assert.deepEqual(S.initSystem(), f.sys);
  const m = M.parseUseq(f.useq);
  assert.ok(m.patterns.every((p) => S.same(p.head, S.emptyPattern().head) && S.isEmptyPattern(p)));
  assert.ok(m.songs.every((s) => S.isEmptySong(s)));
});

const VALS = new URL('../re/boss/dr880/vals.json', import.meta.url);
test('every value reads as the DR-880 shows it', here && existsSync(VALS) ? {} : { skip: 'the DR-880\'s value texts (re/boss/dr_vals.mjs) are not here' }, () => {
  const vals = JSON.parse(readFileSync(VALS, 'utf8')), glyph = ['1/1', '1/2', '1/4', '1/8', '1/16']; // its note pictures, characters 10h-14h, with a T (16h) or a dot
  const flat = (t) => String(t).replace(/^BPM([\x10-\x14])(\x16|\.)?$/, (_, c, x) => `BPM ${glyph[c.charCodeAt(0) - 16]}${x === '.' ? ' dotted' : x ? 'T' : ''}`).replace(/\s+/g, ' ').trim();
  let n = 0;
  const bad = []; // the bass tone (81h): that page's name follows the unit's memory, not the value tried, so its number is compared
  const check = (o, p, no) => {
    const v = vals[no];
    if (!v || v.err) return;
    v.vals.forEach((t, i) => { const d = Uint8Array.from(o.init()); writeParam(d, p, v.lo + i); const x = flat(formatParam(p, v.lo + i, d)); n++; if (no === 0x81 ? x.slice(0, 3) !== flat(t).slice(0, 3) : x !== flat(t)) bad.push(`${p.label} ${v.lo + i}: "${x}", unit "${flat(t)}"`); });
  };
  const kit = def.objects.find((o) => o.key === 'kit');
  for (const p of kit.params) { const m = /^(?:n35\.|p)([0-9a-f]+)$/.exec(p.key); if (m) check(kit, p, parseInt(m[1], 16)); }
  for (const k of ['tsc', 'gfx']) { const o = def.objects.find((x) => x.key === k); for (const p of o.params) if (/^p[0-9a-f]+$/.test(p.key)) check(o, p, parseInt(p.key.slice(1), 16)); }
  assert.ok(n > 5000, `${n}`);
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} of ${n}`);
  assert.equal(D.INSTS.length, 440); assert.ok(T.SYSTEM_PARAMS.length > 25);
});

// The Roland Fantom-G editor against the unit's own OS 1.50, run in tools/roland/fantom/fantomg.mjs (skipped without the image).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import def, { _test as T } from '../js/devices/defs/roland-fantom-g.js';
import { KINDS as FILE, unpackBlock } from '../js/devices/defs/roland-fantom-g-files.js';
import { audioOf, readAudio } from '../js/devices/defs/roland-sample-audio.js';
import { addrToInt, intToAddr, parseDt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';

let FantomG = null, haveImage = () => false;
try { ({ FantomG, haveImage } = await import('../tools/roland/fantom/fantomg.mjs')); } catch { /* the emulator is not in this copy */ }
const skip = haveImage() ? false : 'no OS image';
let one = null;
/** The unit, with its sample memory started as the OS starts it, and empty. */
const unit = () => { if (!one) { one = new FantomG(); one.samples(); } return one; };
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const KIND = { patch: 'patch', rhythm: 'rhythm', sset: 'sampleset' };
/** The part an object edits plays that kind of sound. */
const ready = (u, kind, set = 'live', p = 2) => { if (KIND[kind]) { T.target[kind] = `${set}${p}`; u.partKind((set === 'live' ? 0 : 16) + p, KIND[kind]); } };
const hex = (a) => intToAddr(a).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const at = (built, p) => built.rebase?.(p.address) ?? p.address;
const msgs = (x) => (typeof x?.[0] === 'number' ? [x] : x ?? []);

test('Fantom-G: the tracked parameter file is what the generator reads from the OS', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'fantomg-'));
  try {
    const out = join(dir, 'fw.js'), r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/fantom/gen-fg.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 400000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8').replace(/\r\n/g, '\n'), readFileSync(new URL('../js/devices/defs/roland-fantom-g-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Fantom-G: identity, and every block of the editor is a block of the unit', { skip }, () => {
  const u = unit(), ask = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], [id] = u.receive(ask);
  assert.ok(def.identity(Uint8Array.from(id)), String(id));
  assert.deepEqual(id, Array.from(def.simulate().handle(Uint8Array.from(ask))[0]));
  for (const set of ['live', 'studio']) for (const [kind, built] of Object.entries(T.BUILT)) {
    if (set === 'studio' && !KIND[kind] && kind !== 'arp' && kind !== 'chord') continue;
    T.target.style = set; ready(u, kind, set, set === 'live' ? 7 : 15);
    built.parts.forEach((part, i) => {
      if (kind === 'rhythm' && i > 8 && i % 19) return;
      const got = u.readParts(intToAddr(at(built, part)), part.size);
      assert.deepEqual([got[0] && hex(addrToInt(got[0].addr)), got.reduce((n, g) => n + g.data.length, 0)], [hex(at(built, part)), part.size], `${kind} ${part.fw}`);
      if (/In$/.test(part.fw)) return; // the input effect goes on in the same block
      assert.equal(u.readParts(intToAddr(at(built, part)), 1024).filter((g) => addrToInt(g.addr) < at(built, part) + part.size).reduce((n, g) => n + g.data.length, 0), part.size, `${kind} ${part.fw}: its end`);
    });
  }
  T.target.style = 'live';
});

test('Fantom-G: every setting takes its lowest and highest value and keeps them', { skip, timeout: 900000 }, () => {
  const u = unit(), wrong = [];
  for (const [kind, built] of Object.entries(T.BUILT)) {
    ready(u, kind);
    const base = T.defaults(kind);
    const some = (p) => !p.hidden && (kind !== 'rhythm' || !/^k/.test(p.section) || /^k(21|64|108)$/.test(p.section)) && (!/^[ab]\d+$/.test(p.section) || /^(a0|a15|b0|b15)$/.test(p.section)) && (!/^p\d+$/.test(p.section) || /^p(0|7|15)$/.test(p.section))
      && (p.section !== 'zones' || / (1|16)$/.test(p.group)) && (p.section !== 'midi' || / (1|16)$/.test(p.group));
    for (const p of built.params.filter(some)) {
      if (p.fx || p.fxSlot !== undefined || /sound mode/i.test(p.label)) continue; // effects: the test below; the mode would load other sounds
      for (const v of [p.max, p.min]) {
        const d = Uint8Array.from(base);
        if (p.set) p.set(d, v); else writeParam(d, p, v);
        p.after?.(d, v);
        for (const m of msgs(p.send(v, ctx, d)).flatMap((m) => msgs(m))) u.receive(Array.from(m));
        const n = p.get ? p.size ?? 1 : p.nibbles || 1, want = Array.from(d.slice(p.offset, p.offset + n)), got = u.read(intToAddr(at(built, p)), n);
        if (String(got) !== String(want)) wrong.push(`${kind} ${p.section} ${p.label} ${v}: ${got} for ${want}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 20), []); assert.equal(wrong.length, 0);
});

test('Fantom-G: each effect type and its parameters', { skip, timeout: 900000 }, () => {
  const u = unit(), wrong = [];
  let n = 0;
  for (const [kind, key] of [['patch', 'x'], ['patch', 'c'], ['patch', 'r'], ['rhythm', 'r'], ['studio', 'x1'], ['system', 'x'], ['system', 'i']]) {
    const built = T.BUILT[kind], type = built.params.find((p) => p.key === `${key}_0`), slots = built.params.filter((p) => p.key.startsWith(`${key}_`) && p.fxSlot !== undefined);
    ready(u, kind);
    for (const [t] of type.options) for (const end of ['max', 'min']) {
      const d = T.defaults(kind);
      d[type.offset] = t; type.after(d, t);
      for (const m of type.send(t, ctx, d)) u.receive(Array.from(m));
      for (const p of slots) { const q = p.dynamic(d, ctx); if (q.hidden) continue; writeParam(d, p, q[end]); u.receive(Array.from(p.send(q[end], ctx, d))); n++; }
      const part = built.parts.find((x) => type.offset >= x.offset && type.offset < x.offset + x.size), got = u.read(intToAddr(at(built, part)), part.size);
      for (const p of [type, ...slots]) { const k = p.nibbles || 1, a = got.slice(p.offset - part.offset, p.offset - part.offset + k), b = Array.from(d.slice(p.offset, p.offset + k)); if (String(a) !== String(b)) wrong.push(`${kind} ${key} type ${t} ${p.label}: ${a} for ${b}`); }
    }
  }
  assert.deepEqual(wrong.slice(0, 20), []); assert.ok(n > 5000, String(n));
});

test('Fantom-G: only the kind of sound a part plays answers', { skip }, () => {
  const u = unit(), ends = ['patch', 'rhythm', 'sset'];
  for (const [set, p, slot] of [['live', 3, 3], ['studio', 9, 25]]) for (const now of ends) {
    u.partKind(slot, KIND[now]);
    assert.deepEqual(ends.map((k) => u.read(intToAddr(T.partSound(set, p) + T.SOUND_AT[k]), 4).length), ends.map((k) => (k === now ? 4 : 0)), `${set} ${p} ${now}`);
  }
});

/** Where the OS keeps the packed user memories (8D5688A4 ...), and the bytes of each. */
const STORE = { patch: [0x8d6d38a4, 1062], rhythm: [0x8d7584a4, 11962], sset: [0x8d813324, 2158], arp: [0x8d856a24, 27], chord: [0x8d8577a4, 30], arpSet: [0x8d8586a4, 49], chordSet: [0x8d859f24, 49], live: [0x8d5688a4, 2204], studio: [0x8d67c0a4, 2800], multi: [0x8d85b7a4, 1035] };
test('Fantom-G: a store into each kind of user memory, and the sound file packs a sound as the unit does', { skip, timeout: 900000 }, () => {
  const u = unit();
  assert.ok(u.m.r8(0x8d4dc262) & 0x40, 'its hidden setting Exclusive Protect is ON, its first value: a store is taken all the same');
  for (const [kind, [ram, size]] of Object.entries(STORE)) {
    const last = T.USER[kind][2] - 1, built = T.BUILT[kind], d = T.defaults(kind);
    // every visible setting at a value of its own
    let s = 7;
    for (const p of built.params) if (!p.hidden && !p.get && p.fxSlot === undefined && !p.fx) { s = (s * 1103515245 + 12345) % 2147483648; writeParam(d, p, p.min + (s >> 8) % (p.max - p.min + 1)); p.after?.(d, readParam(d, p)); }
    obj(kind).setName(d, `Test ${kind} 16`);
    for (const m of obj(kind).slots.store(0, 0, ctx, d)) u.receive(Array.from(m));
    for (const m of T.writeParts(kind, d, 0x10, T.userAddress(kind, last))) u.receive(Array.from(m));
    for (const i of [0, last]) {
      const sound = u.m.bytes(ram + i * size, size), [, blocks] = Object.values(FILE).find(([k]) => k === kind);
      for (const [block, to, first] of blocks) {
        const mine = unpackBlock(block, sound, first), a = T.userAddress(kind, i) + to, parts = built.parts.filter((p) => T.userAddress(kind, i) + p.address - T.start(built) >= a && T.userAddress(kind, i) + p.address - T.start(built) < a + mine.length);
        if (kind === 'rhythm' && i && to % 7) continue;
        assert.ok(parts.length, `${kind} ${block}`);
        assert.deepEqual(u.read(intToAddr(a), mine.length), mine, `${kind} ${i} ${block}: the file's way and the unit's answer`);
        for (const part of parts) {
          const from = T.userAddress(kind, i) + part.address - T.start(built) - a, shown = T.used(built).filter((o) => o >= part.offset && o < part.offset + part.size);
          assert.deepEqual(shown.map((o) => mine[o - part.offset + from]), shown.map((o) => d[o]), `${kind} ${i} ${block}: what was sent`);
        }
      }
    }
  }
});

test('Fantom-G: the names of its lists', { skip }, () => {
  const u = unit(), seen = {};
  for (const [kind, list] of Object.entries({ live: 'live', studio: 'studio', patch: 'patch', rhythm: 'rhythm' })) for (const b of T.BANKS[list].filter((x) => x.known)) {
    let got = [];
    for (const k of [0, 1, 2, 3, 4, 5, 6]) { got = u.receive(Array.from(rq1(T.MODEL, 0x10, [0x0f, 0, k, 2], addrToInt([b.msb, b.lsb, 0, Math.min(64, b.count)])))).map((m) => parseDt1(Uint8Array.from(m), T.MODEL)).filter((p) => p?.ok).map((p) => Array.from(p.data)); if (got.some((d) => d[0] === b.msb && d.length > 20)) break; }
    const rows = got.filter((d) => d[0] === b.msb && d[1] === b.lsb && b.known[d[2]]);
    seen[kind] = (seen[kind] ?? 0) + rows.length;
    for (const d of rows) assert.equal(String.fromCharCode(...d.slice(-16)).trimEnd(), b.known[d[2]].trimEnd(), `${kind} ${b.label} ${d[2]}`);
  }
  assert.ok(Object.values(seen).every((n) => n > 4), JSON.stringify(seen));
});

const give = (u, x) => { for (const m of msgs(x).flatMap((m) => msgs(m))) u.receive(Array.from(m)); };
const wave = (n, f) => Int16Array.from({ length: n }, (_, i) => Math.round(32000 * Math.sin(i / f)));
const [ONE, LEFT, RIGHT] = [wave(1000, 9), wave(700, 20), wave(700, 5)];
/** Three samples of our own in the unit: a mono one, a stereo one and one with a high number. */
function filled() {
  const u = unit();
  u.sample({ number: 1, record: 0, name: 'Our sine', start: 0x10000, words: ONE });
  u.sample({ number: 2, side: 0, stereo: true, record: 1, name: 'Two sides', start: 0x20000, words: LEFT });
  u.sample({ number: 2, side: 1, stereo: true, record: 2, name: 'Two sides', start: 0x30000, words: RIGHT });
  u.sample({ number: 300, record: 3, name: 'Three hundred', start: 0x40000, words: ONE });
  return u;
}

test('Fantom-G: its samples: names, audio of mono and stereo samples, every setting; reading stores nothing', { skip, timeout: 900000 }, async () => {
  const u = filled(), o = obj('sample'), before = u.stored.length;
  let last = [];
  const answer = (raw) => u.receive(Array.from(raw)).map((x) => Uint8Array.from(x));
  const api = { ctx, g: { client: { async request(raw, q) { for (const r of answer(raw)) { if (q.match(null, r)) return; q.collect?.(null, r); } } } } };
  const io = { waitFor: (f) => Promise.resolve().then(() => last.find(f) ?? null), send: (r) => { last = answer(r); }, progress() {} };
  for (const [n, name, sides] of [[1, 'Our sine', [ONE]], [2, 'Two sides', [LEFT, RIGHT]], [300, 'Three hundred', [ONE]]]) {
    const s = await audioOf(api, T.MODEL, 2, n, { list: 8, sided: true });
    assert.deepEqual([s.name.trim(), s.numbers.length, s.points], [name, sides.length, sides[0].length]);
    const got = await readAudio(io, { MODEL: T.MODEL, deviceId: 0x10, bank: 2, ...s });
    assert.deepEqual(got.map((c) => Array.from(c)), sides.map((c) => Array.from(c, (v) => v & ~3)), name);
  }
  assert.equal(await audioOf(api, T.MODEL, 2, 5, { list: 8, sided: true }), null, 'a place without a sample');
  assert.equal(u.stored.length, before, 'reading stores nothing');

  give(u, o.slots.recall(0, 0, ctx));
  assert.deepEqual(u.read([0x0f, 1, 0, 0], 3), [2, 0, 1]);
  assert.equal(u.read([0x0f, 2, 0, 0], o.size).length, o.size);
  const cannot = new Set();
  let n = 0;
  for (const p of o.params) for (const v of [p.min, p.max]) {
    const d = o.init();
    if (p.set) p.set(d, v); else d[p.offset] = v;
    const m = msgs(p.send(v, ctx, d));
    if (!m[0]?.length) continue;
    give(u, m);
    const q = parseDt1(Uint8Array.from(m[0]), T.MODEL);
    if (String(u.read(q.addr, q.data.length)) === String(Array.from(q.data))) n++; else cannot.add(p.label);
  }
  // the points stay in the sample, in their order
  assert.ok([...cannot].every((l) => /^(Start|Loop start|End|Start beat|Loop start beat|End beat)$/.test(l)), [...cannot].join()); assert.ok(n > 220, String(n));
});

test('Fantom-G: a sample process starts with what the editor sends, and the unit reports as the page reads it', { skip }, () => {
  const u = filled(), m = u.m, o = obj('sample'), c = m.cpu;
  give(u, o.slots.recall(0, 0, ctx));
  let started = 0, fields = {}, said = null;
  const hook = (a, f) => m.hooks.set(a, f), HOOKS = [0x885ab090, 0x885ab0bc, 0x88530214];
  hook(HOOKS[0], () => { started++; c.r[0] = 0; return true; });
  hook(HOOKS[1], () => { fields[c.r[5]] = c.r[6]; return false; });
  hook(HOOKS[2], () => { const b = Array.from(m.bytes(0x8d8b4788, 32)), at = b.indexOf(0xf0); said = { head: b, at }; c.r[0] = 0; return true; });
  try {
    const job = (k, data) => { started = 0; fields = {}; u.write([0x0f, 1, k, 0], data); return [started, { ...fields }]; };
    // field 0: the bank, 1: the number, 3: replace the sample, 4: which process
    for (const [k, which] of [[0x11, 0], [0x13, 5]]) for (const replace of [0, 1]) { const [n, f] = job(k, [replace]); assert.deepEqual([n, f[1], f[3], f[4]], [1, 1, replace, which], k.toString(16)); }
    assert.equal(job(0x12, [0, 1])[1][0x79], 1);
    assert.equal(job(0x14, [0, 3, 16])[1][0x74], 400);
    assert.equal(job(0x15, [7, 41, 64, 4, 9])[0], 1);
    assert.equal(job(0x17, [1, 2, 0, 1, 1, 2, 0, 1])[0], 1);
    for (const [f, v, where, want] of [[0x88530fc0, 50, o._test.PROGRESS, 50], [0x8853119c, 11, o._test.ERROR, 61]]) {
      u.fn(f, [0, v]);
      // the unit adds the checksum and the end when it sends
      const body = [...where, want], text = said.head.join();
      assert.ok(text.includes([...T.MODEL, 0x12, ...body].join()), `${f.toString(16)}: ${text}`);
    }
  } finally { for (const a of HOOKS) m.hooks.delete(a); }
});

test('Fantom-G: a multisample is stored, named in the unit\'s list, and played by the sample its keys name', { skip }, () => {
  const u = filled(), m = u.m, o = obj('multi'), d = T.onKeys(T.onKeys(o.init(), 1, false, 0, 59), 2, true, 60, 127);
  o.setName(d, 'Our multi');
  give(u, o.slots.store(0, 6, ctx, d));
  const list = u.receive(Array.from(rq1(T.MODEL, 0x10, [0x0f, 0, 7, 2], 64))).map((x) => parseDt1(Uint8Array.from(x), T.MODEL)).filter((p) => p?.ok).map((p) => String.fromCharCode(...p.data));
  assert.deepEqual(list.map((s) => s.includes('Our multi')).flatMap((x, i) => (x ? [i] : [])), [6], JSON.stringify(list.slice(0, 8)));
  // the sound engine's own reader: (memory, answer, number from 1, key) gives group ID, sample L, sample R; its finder: (samples, answer, group ID, number, side) gives the record
  const [A, B] = [0x8fd20000, 0x8fd20100], key = (n, k) => { u.fn(0x88529e1c, [m.r32(0x89386414) >>> 0, A, n, k]); return [0, 1, 2].map((i) => m.r16(A + 2 * i) & 0xffff); };
  assert.deepEqual([key(7, 0), key(7, 59), key(7, 60), key(7, 127)], [[2, 1, 0], [2, 1, 0], [2, 2, 2], [2, 2, 2]]);
  const found = (id, n, side) => { m.put(B, new Uint8Array(64)); return (u.fn(0x8852f988, [0x8948b000, B, id, n, side]) | 0) > 0 ? String.fromCharCode(...m.bytes(B, 64)).replace(/[^ -~]/g, '').match(/Our sine|Two sides/)?.[0] ?? 'another' : null; };
  assert.deepEqual([found(2, 1, 0), found(2, 2, 0), found(2, 2, 1), found(1, 1, 0), found(2, 5, 0)], ['Our sine', 'Two sides', 'Two sides', null, null]);
});

test('Fantom-G: the arpeggio styles have the names and variations of the unit', { skip }, () => {
  const u = unit(), name = (n) => { const a = u.fn(0x884b3dcc, [n]) >>> 0; return String.fromCharCode(...u.m.bytes(a, 16)).split('\0')[0].trimEnd(); };
  const p = (l) => T.BUILT.arp.params.find((x) => x.label === l), d = T.defaults('arp');
  for (const n of [0, 1, 53, 74, 90, 127]) {
    writeParam(d, p('Style bank'), 0); writeParam(d, p('Style'), n); writeParam(d, p('Variation'), 0);
    assert.equal(p('Style').dynamic(d, ctx).options[n][1].slice(4), name(n));
    assert.equal(p('Variation').dynamic(d, ctx).options.length, (u.fn(0x884b3e18, [n]) & 255) + 1);
  }
});

test('Fantom-G: patch bank 87 / 32 to 47 is a user sample as a patch', { skip }, () => {
  const u = filled(), m = u.m, [A, B] = [0x8fd20000, 0x8fd20100];
  const what = (lsb, pc) => { m.put(A, Uint8Array.from([0, 87, lsb, pc])); m.put(B, new Uint8Array(8)); u.fn(0x8852f664, [A, B]); const [t, , lo, hi] = m.bytes(B, 4); return [t, lo + 256 * hi]; };
  for (const b of T.SAMPLE_PATCHES) assert.deepEqual(what(b.lsb, 0), [14, b.from + 1], b.label); // the kind of sound, and the first number of the bank
  ready(u, 'patch', 'live', 2);
  m.put(A, Uint8Array.from([0, 2])); m.put(A + 16, Uint8Array.from([300 & 255, 300 >> 8]));
  u.fn(0x88507980, [A, A + 16]);
  const built = T.BUILT.patch, d = new Uint8Array(built.size);
  for (const p of built.parts) d.set(u.read(intToAddr(built.rebase(p.address)), p.size), p.offset);
  assert.equal(obj('patch').name(d).trim(), 'Three hundred');
  const wave1 = built.params.filter((p) => p.section === 't0' && p.wave).map((p) => readParam(d, p));
  assert.deepEqual(wave1, [2, 2, 300, 0]);
  // and the editor sends the same group ID when a tone gets a sample
  const type = built.params.find((p) => p.section === 't0' && p.wave === 'type'), e = T.defaults('patch');
  writeParam(e, type, 2); type.after(e, 2); give(u, type.send(2, ctx, e));
  assert.deepEqual(u.read(intToAddr(built.rebase(type.address)), 5), [2, 0, 0, 0, 2]);
});

test('Fantom-G: a whole message with a wrong header changes nothing and gets no answer', { skip }, async () => {
  const u = unit();
  ready(u, 'patch'); ready(u, 'rhythm', 'live', 5); ready(u, 'sset', 'live', 6);
  for (const k of ['system', 'patch', 'live', 'studio', 'rhythm', 'sset', 'arp']) await headerCheck({ model: T.MODEL, obj: obj(k), send: async (m) => u.receive(Array.from(m)), ctx, lax: NO_SUM });
});

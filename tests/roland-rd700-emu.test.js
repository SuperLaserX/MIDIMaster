// The Roland RD-700 editor against the unit's own OS (1.07): the whole OS runs in tools/roland/ckp (board.mjs), messages go in and out
// by MIDI, its display and buttons work (lcd.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import { parseDt1, intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-rd700.js';
import { headerCheck } from './helpers/roland-header-check.js';

const tool = await import('../tools/roland/ckp/lcd.mjs').catch(() => null), board = await import('../tools/roland/ckp/board.mjs').catch(() => null);
const opts = { skip: tool && board?.haveImage('RD-700') ? false : 'needs the OS image under re/roland/pianos/img' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, B = T.BUILT, S = def.objects[0], Y = def.objects[1], P = T.PLACE;
let unit = null, fresh = null;
/** The unit as it is after it was switched on. */
const boot = () => { if (!unit) { unit = tool.panel('RD-700'); unit.b.run(1e7); fresh = unit.save(); } else fresh(); return unit; };
const own = (l) => l.map((m) => Uint8Array.from(m)).filter((m) => m[5] === 0x12);
/** The setup that plays, by the one request of the editor. */
const readSetup = (u) => { let d = new Uint8Array(S.size), n = 0; for (const m of own(u.send(def.requests[0].bytes(ctx), 3e7))) { d = S.receive(m, d, ctx); n++; } assert.equal(n, 53); return d; };
const readSystem = (u) => { let d = new Uint8Array(Y.size); for (const r of def.requests[1].bytes(ctx)) for (const m of own(u.send(r, 2e6))) d = Y.receive(m, d, ctx); return d; };
const sendAll = (u, l) => { for (const m of l) u.send(Array.from(m), 6e5); u.b.run(2e7); };
const send = (u, m) => (Array.isArray(m[0]) ? m : [m]).flatMap((x) => own(u.send(Array.from(x), 2e6)));
/** Fields that differ. The unit's DT1 takes numbers of tone buttons above 255 wrong, byte 67h stays 0,
 * and only some tones have a stretch tune. */
const differ = (kind, a, b) => B[kind].fields.filter((f) => !(f.kind === 'common' && (f.at === 0x67 || (f.bytes === 3 && b[f.offset]))) && !(f.kind === 'tone' && f.at === 2 && !T.stretches(b[P.part + 16 * f.n + 1] * 16384 + b[P.part + 16 * f.n + 2] * 128 + b[P.part + 16 * f.n + 3]))).filter((f) => { for (let i = 0; i < f.bytes; i++) if (a[f.offset + i] !== b[f.offset + i]) return true; return false; }).map((f) => `${f.kind}${f.n}.${f.at}: ${a[f.offset]}/${b[f.offset]}`);
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const put = (d, f, v) => { if (f.bytes > 1) for (let i = 0; i < f.bytes; i++) d[f.offset + i] = (v >> (4 * (f.bytes - 1 - i))) & 15; else d[f.offset] = v; };

test('the unit answers the identity request and the requests of the editor', opts, () => {
  const { u } = boot();
  assert.ok(u.send([0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7]).some((m) => def.identity(Uint8Array.from(m))));
  assert.deepEqual(own(u.send(def.requests[0].bytes(ctx), 3e7)).map((m) => parseDt1(m, T.MODEL).data.length), B.setup.parts.map((p) => p.size));
  assert.deepEqual(def.requests[1].bytes(ctx).flatMap((r) => own(u.send(r))).map((m) => parseDt1(m, T.MODEL).data.length), B.system.parts.map((p) => p.size));
  assert.equal(own(u.send(def.fullDump[13].bytes(ctx), 4e6)).length, def.fullDump[13].expect);
});

test('whole sends: the lowest, the highest and mixed values of every setting are kept as sent', opts, () => {
  const { u } = boot();
  for (const what of ['min', 'max', 'mix', 'mix', 'init']) for (const kind of ['setup', 'system']) {
    const o = kind === 'setup' ? S : Y; let d = o.init();
    if (what !== 'init') for (const f of B[kind].fields) if (!(kind === 'setup' && f.kind === 'part' && f.at < 4) && !(kind === 'system' && f.at === 5 && f.kind === 'system')) put(d, f, what === 'mix' ? f.min + rnd(f.max - f.min + 1) : f[what]);
    d = T.safe(kind, d); sendAll(u, T.write(kind, d, 0x10));
    assert.deepEqual(differ(kind, kind === 'setup' ? readSetup(u) : readSystem(u), d), [], `${kind} ${what}`);
  }
});

test('every control alone: its message changes its own setting and nothing else', opts, () => {
  const { u } = boot(), start = readSetup(u);
  const picks = S.params.filter((p) => !p.hidden && !p.get && !p.fx && p.fxParam === undefined && !['Source', 'Multi-effect of the tone', 'Control knob changes'].includes(p.label) && !(p.group === 'Tone buttons') && (!/^[ptwx]/.test(p.key) || /^(p1|t1|w9|x2)_/.test(p.key)));
  let d = start.slice();
  for (const p of picks) { const o = p.offset, v = d[o]; writeParam(d, p, p.nibbles ? 137 : v === p.max ? p.min : p.max); send(u, p.send(0, ctx, d)); }
  S.params.filter((p) => /^p1_(9|1\d)$/.test(p.key)).forEach((p) => p.after(d, d[p.offset]));
  assert.ok(picks.length > 150, picks.length); assert.deepEqual(differ('setup', readSetup(u), d), []);
});

test('a tone chosen on the page brings its settings and effect; the unit sends them to the page, and Undo puts the old ones back', opts, () => {
  const { u } = boot(), before = readSetup(u), t = S.params.find((p) => p.label === 'Tone' && p.section === 'p0'); let d = before.slice(), n = 0;
  for (const v of [[87, 64, 4], [87, 67, 20], [87, 70, 14], [86, 64, 1], [121, 2, 0]].map(([a, b, c]) => a * 16384 + b * 128 + c)) {
    writeParam(d, t, v); for (const m of send(u, t.send(v, ctx, d))) { d = S.receive(m, d, ctx) ?? d; n++; }
    assert.deepEqual(differ('setup', readSetup(u), d), [], T.TONE_AT.get(v).text);
  }
  assert.equal(n, 10);
  send(u, t.send(0, ctx, before, d)); assert.deepEqual(differ('setup', readSetup(u), before), []);
});

test('effect types: the first values are those that the unit loads with a type, all settings are kept', opts, () => {
  const { u } = boot(), src = S.params.find((p) => p.label === 'Source'), mine = S.params.find((p) => p.key === 't0_13'), type = S.params.find((p) => p.fx === 'mfx'); let d = readSetup(u);
  writeParam(d, src, 1); src.after(d, 1); send(u, src.send(1, ctx, d));
  for (let t = 1; t < 66; t++) {
    writeParam(d, mine, t); let got; for (const m of send(u, mine.send(t, ctx, d))) got = S.receive(m, d, ctx);
    const e = d.slice(); writeParam(e, type, t); type.after(e, t);
    assert.equal(got[P.mfx], t);
    for (const [place, name] of T.MFX[t].p) assert.deepEqual([...got.slice(P.mfx + place - 2, P.mfx + place + 2)], [...e.slice(P.mfx + place - 2, P.mfx + place + 2)], `${t} ${name}`);
  }
});

test('a setup is stored in the flash memory with its checksum, selected and read again; its neighbours stay', opts, () => {
  const p = boot(), { u, b } = p, read = (i) => own(u.send(def.fullDump[2 + i].bytes(ctx), 4e6)).flatMap((m) => [...parseDt1(m, T.MODEL).data]), near = [read(48), read(50)], d = T.demo(6);
  S.nameField.set(d, 'My stage'); put(d, B.setup.fields.find((f) => f.kind === 'common' && f.at === 0x39), 268);
  for (const m of S.slots.store(0, 49, ctx, d)) u.send(Array.from(m), 1e6);
  b.run(3e7); assert.deepEqual([...T.unpackSetup(read(49))], [...d]); assert.deepEqual([read(48), read(50)], near);
  for (const m of S.slots.recall(0, 49, ctx)) u.send(m, 3e6); b.run(2e7);
  assert.deepEqual(differ('setup', readSetup(u), d), []); assert.equal(S.name(readSetup(u)), 'My stage');
});

test('setups in the memory: the packed form gives what the unit loads, and packs to the same bytes', opts, () => {
  const { u, b } = boot();
  for (const i of [0, 30, 58, 99]) {
    const raw = own(u.send(def.fullDump[2 + i].bytes(ctx), 4e6)).flatMap((m) => [...parseDt1(m, T.MODEL).data]), d = T.unpackSetup(raw);
    assert.deepEqual([...T.packSetup(d)], raw); assert.deepEqual([...T.safe('setup', d)], [...d], `setup ${i + 1}: every value has a place in the editor`);
    for (const m of S.slots.recall(0, i, ctx)) u.send(m, 3e6); b.run(2e7);
    assert.deepEqual(differ('setup', readSetup(u), d), [], `setup ${i + 1}`);
  }
});

test('the display shows the tones, patterns and effects under the names of the editor', opts, () => {
  const p = boot(), { u, b } = p, line = (i) => p.text()[i], see = (address, bytes, i) => { u.set(intToAddr(address), bytes, 4e5); b.run(9e5); return line(i); };
  p.press(2, 0); p.press(4, 0); p.press(4, 7); // [EDIT], 4.Tone Edit
  const at = B.setup.parts.find((x) => x.kind === 'part').address + 1; let n = 0;
  const plain = (s) => s.replace(/ +/g, ' ').trim();
  for (const [, l] of T.GROUPS.slice(0, 11)) for (const [v, text] of l.filter((_, i) => i % 6 === 0)) { see(at, [v >> 14, (v >> 7) & 127, v & 127], 1); assert.equal(plain(see(at, [v >> 14, (v >> 7) & 127, v & 127], 1).slice(5)), text); n++; }
  assert.ok(n > 75, n);
});

test('a system change opens the page of the unit; [EDIT] there writes all system settings to the flash memory', opts, () => {
  const p = tool.panel('RD-700'), { u, b } = p; b.run(2e7);
  const writes = b.flashWrites;
  u.set([0, 0, 0, 5], [4], 2e6); u.set([0, 0, 0x10, 0], [20], 2e6); b.run(2e7);
  assert.equal(b.flashWrites, writes); assert.match(p.text().join(' '), /Rx GM2 System On|Stereo Width/);
  p.press(2, 0, 2e6, 2e7); assert.ok(b.flashWrites > writes); assert.match(p.text().join(' '), /001/);
  const again = tool.panel('RD-700', { flash: b.fl.slice() }).u;
  assert.deepEqual([again.read([0, 0, 0, 5], 1), again.read([0, 0, 0x10, 0], 1)], [[4], [20]]);
});

test('a whole message with a wrong header or sum changes nothing and gets no answer', opts, async () => { const { u } = boot(); await headerCheck({ model: T.MODEL, obj: S, ctx, send: (m) => u.send(Array.from(m), 3e6) }); });

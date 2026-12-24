// The D-20 editor against its own OS (1.12, and 1.00 on the sound board) in an emulator (tools/roland/la/d20.mjs): display texts, pages on which
// it answers, sounds and dumps that pass between it and the D-10, patterns, the song's rhythm track, Start and Clock, its own bulk dump.
// Every parameter at both ends, stores and the whole dump: roland-la-emu.test.js. Skipped without the images in re/roland/la/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { formatParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-d20.js';
import d10 from '../js/devices/defs/roland-d10.js';
import { have, unit, connect, press, D10_KEY as K, tones } from './helpers/roland-la-unit.js';

const skip = { skip: !have('roland-d20', 'roland-d20-100', 'roland-d10') && 're/roland/la is missing' };
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const G = def.groove, ext = def._test.ext;
const KEY = { ...K, tune: 2, data: 6, enter: 7, bank: 8, seq: 28, edit: 1, tempo: 35, up: 37, down: 36, lower: 38 };
const ask = (h, d = def, but = /^$/) => d.requests.filter((r) => !but.test(r.label)).map((r) => [r.label, h(Uint8Array.from(r.bytes({ deviceId: 0x10 })))]);

/** The display; a value that blinks is waited for. */
function lcd(m) { let t = ''; for (let i = 0; i < 40; i++) { t = m.lcd().join('|'); if (!t.includes('{0}')) break; m.ms(20); } return t; }
/** Holds one button and presses others. */
function hold(m, k, ...more) {
  const down = (x) => { m.keys[x >> 3] &= ~(1 << (x & 7)); };
  down(k); m.ms(150); for (const x of more) { down(x); m.ms(80); m.keys[x >> 3] |= 1 << (x & 7); m.ms(80); } const t = lcd(m); m.release(); m.ms(100); return t;
}
const clockMidi = (m) => { assert.match(hold(m, KEY.tempo, KEY.pageUp, KEY.up), /Clock Mode +\|MIDI/); press(m, KEY.exit); };
/** Voices the OS starts in `run`: writes of a wave to the sound chip. */
function voices(m, run) { let n = 0; const w = m.extra.write; m.extra.write = function (a, v) { if (a >= 0x500 && a < 0x540 && a & 1) n++; return w.call(this, a, v); }; run(); m.extra.write = w; return n; }
const clocks = (m, n) => { for (let i = 0; i < n; i++) { m.inQ.push(0xf8); m.ms(20); } };
const drawn = (events, length = 24) => ({ ...G.patterns.empty(), length, events: events.map(([tick, note, vel]) => ({ part: 'R', tick, note, vel, gate: 1 })) });
/** Four patterns of one beat and a track of five measures. */
async function withTrack(id = 'roland-d20') {
  const m = await unit(id), c = connect(m, def);
  for (let i = 0; i < 4; i++) await G.patterns.write(c.api, 'U', i, drawn([[0, 40 + i, 100]]));
  await G.songs.write(c.api, 0, { steps: [32, 33, 34, 35, 32].map((pattern) => ({ pattern, repeats: 1 })) });
  assert.deepEqual((await G.songs.read(c.api, 0)).steps.map((s) => s.pattern), [32, 33, 34, 35, 32]);
  return { m, ...c };
}

for (const [os, tag] of [['1.12', ''], ['1.00', '_100']]) {
  const file = (n) => new URL(`../re/roland/la/d20${tag}_${n}.json`, import.meta.url);
  test(`every value shows as on the display (OS ${os})`, { skip: !['patch', 'tone', 'timbre', 'sys'].every((n) => existsSync(file(n))) && 're/roland/la is missing' }, () => {
    const shown = (p, v) => ((p.options ? p.options.find(([x]) => x === v)?.[1] : formatParam(p, v)) ?? '').replace(/([0-9])[+-](?= Hz)/, '$1'); // the D-110 marks the steps between two numbers with + and -
    const norm = (s) => s.replace(/\s+/g, ' ').trim().replace(/^([+-]?)0+(?=\d)/, '$1').replace(/^[+-]0$/, '0');
    const bad = []; let n = 0;
    for (const [f, key] of [['patch', 'd10patch'], ['timbre', 'timbre'], ['tone', 'patch'], ['sys', 'system']]) for (const e of JSON.parse(readFileSync(file(f)))) {
      if (typeof e.off !== 'number' || (f === 'sys' && e.off)) continue;
      const p = obj(key).params.find((x) => x.offset === e.off && (x.size || 1) === 1 && !x.bits);
      if (!p) continue;
      for (const [v, t] of e.texts) {
        const text = t.split('|')[1] ?? '', pair = f === 'patch' && e.off >= 6 && e.off < 16, col = 4 * Math.floor((e.off - 14) / 58);
        const want = norm(pair ? text.slice(0, 9) : f === 'patch' && e.off === 19 ? text.replace(/(\d) +0?(\d)/, '$1 / $2') : f === 'sys' ? text.replace('Hz', ' Hz') : f === 'tone' && e.off >= 14 && text.slice(4).trim() && text.length === 16 ? text.slice(col, col + 4) : text);
        const got = norm(f === 'tone' && (e.off === 10 || e.off === 11) ? shown(p, v).slice(0, 2) : shown(p, v));
        if (!want) continue;
        n++; if (want !== got) bad.push(`${f} ${e.off} ${p.label} ${v}: ${got} / ${want}`);
      }
    }
    assert.ok(n > 4000, `${n} texts`);
    assert.deepEqual(bad.slice(0, 60), []);
  });
}

test('sounds and dumps pass between the D-10 and the D-20 as they are, preset tones by number', skip, async () => {
  const names = (id) => tones(id).map((t) => String.fromCharCode(...t.slice(0, 10)));
  assert.deepEqual(names('roland-d20'), names('roland-d10'));
  assert.equal(names('roland-d20').length, 192);
  const fill = (o, k) => { const d = o.init(); o.params.forEach((p, i) => { if (/Partial Reserve/.test(p.label)) return; const list = p.options?.map(([v]) => v); const v = list ? list[(i * 7 + k) % list.length] : p.min + ((i * 13 + k * 5) % (p.max - p.min + 1)); if (p.set) p.set(d, v); else if (!p.bits && (p.size || 1) === 1) d[p.offset] = v; }); return d; };
  for (const [[ia, A], [ib, B]] of [[['roland-d10', d10], ['roland-d20', def]], [['roland-d20', def], ['roland-d10', d10]]]) {
    const a = connect(await unit(ia), A), b = connect(await unit(ib), B);
    for (const key of ['patch', 'timbre', 'd10patch']) for (const [k, i] of [[1, 0], [2, 31], [3, 63]]) a.push(obj(key, A).slots.store(0, i, a.ctx, fill(obj(key, A), k)));
    a.push(obj('rhythm', A).slots.store(0, 0, a.ctx, fill(obj('rhythm', A), 4)));
    const from = ask(a.handle, A, /plays|Tone of|^Parts|^System/);
    let n = 0;
    for (const [, x] of from) { n += x.length; b.push(x); }
    assert.ok(n > 150, `${n} messages`);
    const strip = (l) => l.map(([label, x]) => [label, x.map((y) => { const z = Array.from(y.slice(5, -2)); if (label === 'Patch memory') for (let i = 3; i < z.length; i++) if ((((z[0] - 7) << 14 | z[1] << 7 | z[2]) + i - 3) % 38 === 37) z[i] = 0; return z.join(); })]); // the unused last byte of a patch is kept as 0
    assert.deepEqual(strip(ask(b.handle, B, /plays|Tone of|^Parts|^System/)), strip(from), `${ia} -> ${ib}`);
  }
});

test('it answers on every page but the DATA pages; patches and parts as on the D-10', skip, async () => {
  for (const id of ['roland-d20', 'roland-d20-100']) {
    const m = await unit(id), { api, ctx } = connect(m, def);
    const patch = obj('d10patch'), parts = obj('performance');
    assert.equal(await ext.playsPatches(api), false);
    await patch.fetch(api); assert.match(patch.note(ctx), /D-20 is in its multi timbral mode now/);
    press(m, K.mode); assert.equal(await ext.playsPatches(api), true);
    await parts.fetch(api); assert.match(parts.note(ctx), /D-20 plays a patch now/);
    for (const keys of [[K.rhythm], [KEY.seq], [KEY.seq, KEY.edit], [KEY.tune], [3], [KEY.seq, KEY.bank]]) { press(m, 0); for (const k of keys) press(m, k); assert.ok((await patch.slots.fetchName(api, 0, 0)).length, lcd(m)); }
    press(m, 0); press(m, KEY.data); assert.match(lcd(m), /Disk Select/);
    await assert.rejects(patch.slots.fetchName(api, 0, 0), /DATA page/);
    press(m, 0); assert.ok(await patch.slots.fetchName(api, 0, 0));
  }
});

test('Memory Protect does not stop what the editor stores; kept at power off', skip, async () => {
  const m = await unit('roland-d20'), { api, ctx, push } = connect(m, def), patch = obj('d10patch');
  press(m, KEY.tune); press(m, K.pageUp); assert.match(lcd(m), /Memory Protect +\| ON/); press(m, 0);
  push(patch.slots.store(0, 64, ctx, patch.nameField.set(patch.init(), 'My Own D-20 Pch!')));
  assert.equal(await patch.slots.fetchName(api, 0, 64), 'My Own D-20 Pch!');
  const n = connect(await unit('roland-d20', Uint8Array.from(m.nvram)), def);
  assert.equal(await patch.slots.fetchName(n.api, 0, 64), 'My Own D-20 Pch!');
});

test('a pattern from the editor is played by the D-20 as it was drawn', skip, async () => {
  const m = await unit('roland-d20'), { api } = connect(m, def);
  const ev = [[0, 36, 100], [6, 42, 1], [12, 38, 127], [23, 24, 60], [24, 36, 90], [47, 108, 80]];
  assert.deepEqual(await G.patterns.write(api, 'U', 0, drawn(ev, 48)), []);
  assert.deepEqual((await G.patterns.read(api, 'U', 0)).events.map((e) => [e.tick, e.note, e.vel]), ev);
  press(m, K.rhythm); press(m, KEY.bank + 4); assert.match(lcd(m), /P-51/);
  m.out = []; press(m, K.start, 20); const got = []; let n = 0, st = 0, d = [];
  for (let t = 0; t < 3300; t += 2) { m.ms(2); for (; n < m.out.length; n++) { const x = m.out[n]; if (x & 0x80) { st = x; d = []; } else if (d.push(x) === 2) { if (st === 0x99 && d[1]) got.push([t, ...d]); d = []; } } }
  assert.deepEqual(got.slice(0, 12).map((x) => x.slice(1)), [...ev, ...ev].map((x) => x.slice(1)), 'twice round');
  const per = (got[12][0] - got[6][0]) / 48; // ms a tick, second round
  assert.ok(Math.abs(per - 20.83) < 0.3, `${per} ms a tick at tempo 120`);
  ev.forEach(([t], i) => assert.ok(Math.abs(got[i][0] - got[0][0] - t * per) < per + 4, `event ${i} at ${got[i][0]} ms`));
  press(m, K.stop); assert.equal((await G.patterns.read(api, 'U', 0)).events.length, ev.length, 'it answers after playing');
});

for (const id of ['roland-d20', 'roland-d20-100']) test(`the rhythm track from the editor is the song's: pattern by pattern, to its end (${id})`, skip, async () => {
  const { m, api } = await withTrack(id);
  press(m, KEY.seq); press(m, K.pageUp); assert.match(lcd(m), /Meas001 P-51/);
  const seen = []; m.realtime = true; m.out = [];
  const n = voices(m, () => { press(m, K.start, 40); for (let i = 0; i < 40; i++) { const t = /Meas... (\S+)/.exec(lcd(m))?.[1]; if (t && t !== seen.at(-1)) seen.push(t); m.ms(75); } });
  assert.deepEqual(seen, ['P-51', 'P-52', 'P-53', 'P-54', 'P-51', 'END']);
  assert.ok(n >= 5, `${n} voices`);
  assert.deepEqual(m.out.filter((x) => x >= 0xfa && x <= 0xfc), [0xfb, 0xfc], 'it sends Continue and Stop');
  m.realtime = false;
  // 500 measures, and none
  await G.songs.write(api, 0, { steps: [{ pattern: 32, repeats: 499 }, { pattern: 5, repeats: 1 }] });
  assert.deepEqual((await G.songs.read(api, 0)).steps, [{ pattern: 32, repeats: 499 }, { pattern: 5, repeats: 1 }]);
  await G.songs.write(api, 0, { steps: [] });
  assert.deepEqual((await G.songs.read(api, 0)).steps, []);
});

test('OS 1.00: a track dump sent back goes in through rewriteOnSend; as one message it does not', skip, async () => {
  const { api, handle, ctx } = await withTrack('roland-d20-100');
  const r = def.requests.find((x) => x.label === 'Rhythm track'), dump = handle(Uint8Array.from(r.bytes(ctx)));
  const long = dump.find((x) => x[5] === 0x0c && !x[6] && !x[7]);
  assert.ok(long.length > 200);
  const u = connect(await unit('roland-d20-100'), def);
  for (const x of dump) u.push(def.rewriteOnSend(x, ctx) ?? [x]);
  assert.deepEqual((await G.songs.read(u.api, 0)).steps, (await G.songs.read(api, 0)).steps);
  const bad = await unit('roland-d20-100'), b = connect(bad, def); b.push([long]);
  let steps = null; try { steps = (await G.songs.read(b.api, 0)).steps; } catch { /* it stopped */ }
  assert.notDeepEqual(steps, (await G.songs.read(api, 0)).steps);
});

test('Start and Clock run the song with Clock Mode at MIDI, from the pages the editor names', skip, async () => {
  const run = async (midi, keys) => {
    const { m } = await withTrack(); if (midi) clockMidi(m); else press(m, KEY.exit);
    for (const k of keys) press(m, k);
    const n = voices(m, () => { m.inQ.push(...def.groove.transport.start()); clocks(m, 24 * 6); m.inQ.push(0xfc); m.ms(50); });
    return [n, m];
  };
  for (const keys of [[], [K.mode], [KEY.seq], [KEY.tune]]) assert.ok((await run(true, keys))[0] >= 5, `plays: ${keys}`);
  assert.ok((await run(true, [K.rhythm]))[0] > 5, 'the pattern shown');
  assert.equal((await run(true, [KEY.data]))[0], 0, 'nothing on a DATA page');
  assert.equal((await run(false, [KEY.seq]))[0], 0, 'not with Clock Mode at INTERNAL');
  const [, m] = await run(true, [KEY.seq]); assert.match(lcd(m), /Meas006 MIDI/);
});

test('External REC takes a song from MIDI, all channels at once; the D-20\'s own bulk dump holds everything but that song', skip, async () => {
  const { m, handle } = await withTrack();
  clockMidi(m); press(m, KEY.seq); press(m, KEY.edit);
  for (let i = 0; i < 6 && !/External REC/.test(lcd(m)); i++) press(m, K.pageUp);
  press(m, KEY.enter); press(m, KEY.enter); press(m, KEY.lower); assert.match(lcd(m), /REC +\|Meas001 External/);
  m.inQ.push(0xfa);
  for (let i = 0; i < 24 * 9; i++) { m.inQ.push(0xf8); if (i % 24 === 0) m.inQ.push(0x90, 60 + i / 24, 90, 0x91, 72 + i / 24, 80); if (i % 24 === 12) m.inQ.push(0x90, 60 + (i - 12) / 24, 0, 0x91, 72 + (i - 12) / 24, 0); m.ms(20); }
  m.inQ.push(0xfc); m.ms(3000); press(m, KEY.exit);
  for (let i = 0; i < 12 && !/Meas001/.test(lcd(m)); i++) press(m, KEY.down);
  m.link.log = []; m.inQ.push(0xfa); clocks(m, 24 * 4); m.inQ.push(0xfc); m.ms(200);
  const to = m.link.log.filter(([x, b]) => x === '>' && b < 0xf8).map(([, b]) => b.toString(16)).join(' '); m.link.log = null;
  // notes that came with the very first clock are not in it: leave a beat free before them
  for (const x of ['90 3d 5a', '91 49 50', '90 3f 5a', '91 4b 50']) assert.ok(to.includes(x), `the song plays ${x}`);
  // DATA, One-way Bulk, Dump, All
  press(m, KEY.data); for (let i = 0; i < 6 && !/One-way/.test(lcd(m)); i++) press(m, K.pageUp);
  press(m, KEY.lower); for (let i = 0; i < 3 && !/All/.test(lcd(m)); i++) press(m, K.pageUp); press(m, KEY.lower);
  assert.match(lcd(m), /One-way Dump All\|Sure/);
  m.out = []; press(m, KEY.enter); for (let i = 0; i < 60 && /Sending|Sure/.test(lcd(m)); i++) m.ms(1000);
  const { split } = await import('../tools/roland/la/machine.mjs');
  const dump = split(m.out).map((x) => Uint8Array.from(x));
  assert.deepEqual([...new Set(dump.map((x) => x[5]))].sort((a, b) => a - b), [5, 7, 8, 9, 0x0a, 0x0b, 0x0c, 0x10], 'no address beyond the known ones');
  const items = def.libraryItems(dump), count = (re) => items.filter((x) => re.test(x.label)).length;
  assert.deepEqual([count(/^Patch I-/), count(/^Rhythm track$/), count(/^Rhythm patterns$/), count(/^Kept rhythm setup$/)], [128, 1, 1, 1]);
  assert.ok(items.filter((x) => x.object === 'patch').length >= 64);
  press(m, 0); assert.ok(handle(Uint8Array.from(def.requests[0].bytes({ deviceId: 0x10 }))).length);
});

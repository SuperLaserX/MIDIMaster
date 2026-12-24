// The D-10 editor against its own OS (1.06, and 1.02) in an emulator (tools/roland/la/): display texts, modes, the rhythm patterns and
// track as the OS plays them. Parameters, stores and dump: roland-la-emu.test.js. Skipped without the images in re/roland/la/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, formatParam, writeParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-d10.js';
import { patternLabel } from '../js/devices/defs/roland-d10-rhythm.js';
import { have, unit, connect, press, D10_KEY } from './helpers/roland-la-unit.js';

const skip = { skip: !have('roland-d10') && 're/roland/la is missing' };
const file = (n) => new URL(`../re/roland/la/d10_${n}.json`, import.meta.url);
const obj = (k) => def.objects.find((o) => o.key === k);
const G = def.groove, ext = def._test.ext;
const K = D10_KEY;

test('every value shows as on the unit\'s display', { skip: !['patch', 'tone', 'timbre'].every((n) => existsSync(file(n))) && 're/roland/la is missing' }, () => {
  // the lower tone's value stands on the left, the upper one's on the right; the first value of a page blinks (blank)
  const shown = (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] : formatParam(p, v)) ?? '';
  const norm = (s) => s.replace(/\s+/g, ' ').trim().replace(/^([+-]?)0+(?=\d)/, '$1').replace(/^[+-]0$/, '0');
  const bad = []; let n = 0;
  for (const [f, key] of [['patch', 'd10patch'], ['timbre', 'timbre'], ['tone', 'patch']]) for (const e of JSON.parse(readFileSync(file(f)))) {
    if (typeof e.off !== 'number') continue;
    const p = obj(key).params.find((x) => x.offset === e.off && (x.size || 1) === 1 && !x.bits);
    if (!p) continue;
    for (const [v, t] of e.texts) { const text = t.split('|')[1] ?? '', pair = f === 'patch' && e.off >= 6 && e.off < 16; const want = norm(pair ? text.slice(0, 9) : f === 'patch' && e.off === 19 ? text.replace(/(\d) +0?(\d)/, '$1 / $2') : f === 'tone' && e.off >= 14 ? text.slice(4).trim() && text.length === 16 ? text.slice(4 * Math.floor((e.off - 14) / 58), 4 * Math.floor((e.off - 14) / 58) + 4) : text : text), got = norm(f === 'tone' && (e.off === 10 || e.off === 11) ? shown(p, v).slice(0, 2) : shown(p, v)); if (!want) continue; n++; if (want !== got) bad.push(`${f} ${e.off} ${p.label} ${v}: ${got} / ${want}`); }
  }
  assert.ok(n > 4000, `${n} texts`);
  assert.deepEqual(bad.slice(0, 60), []);
});

test('patch mode and multi timbral mode: what the editor sends is taken or told about', skip, async () => {
  const m = await unit('roland-d10');
  const { api, ctx, push } = connect(m, def);
  const patch = obj('d10patch'), tone = obj('patch'), parts = obj('performance');
  assert.equal(await ext.playsPatches(api), false);
  await patch.fetch(api); assert.match(patch.note(ctx), /takes no changes here/);
  await parts.fetch(api); assert.doesNotMatch(parts.note(ctx), /takes no changes here/);
  press(m, K.mode);
  const before = Array.from(await patch.fetch(api));
  assert.equal(await ext.playsPatches(api), true);
  assert.deepEqual(Array.from(await patch.fetch(api)), before, 'the probe leaves the name as it was');
  assert.doesNotMatch(patch.note(ctx), /takes no changes here/);
  await parts.fetch(api); assert.match(parts.note(ctx), /takes no changes here/);
  // tones chosen on the Tone page: part 1 the upper tone, part 2 the lower one, others told
  tone.target.set('0'); assert.equal(tone.name(await tone.slots.fetch(api, 0 + 1, 63 - 63 + 5)), tone.slots.names(1)[5]);
  tone.target.set('1'); assert.equal(tone.name(await tone.slots.fetch(api, 2, 7)), tone.slots.names(2)[7]);
  const d = await patch.fetch(api);
  assert.deepEqual(Array.from(d.subarray(2, 6)), [1, 7, 0, 5]);
  tone.target.set('4'); await assert.rejects(tone.slots.fetch(api, 1, 3), /plays a patch now/);
  tone.target.set('0');
  // a stored patch plays and shows its name
  const mine = patch.nameField.set(Uint8Array.from(d), 'My Own D-10 Pch!');
  push(patch.slots.store(0, 64, ctx, mine));
  await patch.slots.fetch(api, 0, 64);
  assert.match(m.lcd().join(' '), /My Own D-10 Pch!/);
  // dump of the patch that plays goes back in, with the edited tones of its parts
  const t = await tone.fetch(api); t[0] = 90; t[14] ^= 1; push(tone.sendAll.build(t, ctx));
  const { handle } = connect(m, def);
  const ask = (h) => def.requests.filter((r) => /plays|Tone of part/.test(r.label)).flatMap((r) => h(Uint8Array.from(r.bytes(ctx))));
  const dump = ask(handle);
  const u = await unit('roland-d10'); press(u, K.mode);
  const c = connect(u, def); c.push(dump);
  assert.deepEqual(ask(c.handle), dump);
  // kept at power off
  const w = connect(await unit('roland-d10', Uint8Array.from(m.nvram)), def);
  assert.equal(await patch.slots.fetchName(w.api, 0, 64), 'My Own D-10 Pch!');
});

test('the kept rhythm setup is the one that plays after power on; a text shows until another part is chosen', skip, async () => {
  const m = await unit('roland-d10');
  const { api, ctx, push } = connect(m, def);
  const r = obj('rhythm'), d = await r.fetch(api);
  d.set([70, 33, 2, 1], 4 * 12);
  push(r.slots.store(0, 0, ctx, d));
  assert.deepEqual(Array.from(await r.slots.fetch(api, 0, 0)), Array.from(d));
  const n = connect(await unit('roland-d10', Uint8Array.from(m.nvram)), def);
  assert.deepEqual(Array.from(await r.fetch(n.api)), Array.from(d));
  const was = m.lcd().join('|');
  await obj('system').actions[0].run({ ...api, form: async () => ({ text: 'Hello from MIDI' }), send: push });
  assert.match(m.lcd().join(''), /Hello from MIDI/);
  press(m, K.pageUp);
  assert.doesNotMatch(m.lcd().join(''), /Hello/); assert.match(was, /Part1/); assert.match(m.lcd()[0], /Part2/);
});

// what the D-10 plays, as its MIDI OUT says (channel 10): [ms, key, velocity]
function played(m, ms) {
  m.out = []; press(m, K.start, 20); const got = []; let n = 0;
  let st = 0, d = [];
  for (let t = 0; t < ms; t += 2) {
    m.ms(2);
    for (; n < m.out.length; n++) for (const x of [].concat(m.out[n])) { if (x >= 0xf8) continue; if (x & 0x80) { st = x; d = []; continue; } d.push(x); if (d.length === 2) { if (st === 0x99 && d[1]) got.push([t, ...d]); d = []; } }
  }
  press(m, K.stop); return got;
}

test('rhythm patterns written by the editor are played by the D-10 as they were drawn', skip, async () => {
  const m = await unit('roland-d10');
  const { api } = connect(m, def);
  const ev = [[0, 36, 100], [6, 42, 1], [12, 38, 127], [23, 24, 60], [24, 36, 90], [47, 108, 80]];
  const model = { ...G.patterns.empty(), length: 48, events: ev.slice().reverse().map(([tick, note, vel]) => ({ part: 'R', tick, note, vel, gate: 1 })) };
  assert.deepEqual(await G.patterns.write(api, 'U', 0, model), []);
  const back = await G.patterns.read(api, 'U', 0);
  assert.deepEqual([back.length, back.timeSig, back.events.map((e) => [e.tick, e.note, e.vel])], [48, [2, 4], ev]);
  // the last user pattern has its own place
  await G.patterns.write(api, 'U', 31, model);
  assert.equal((await G.patterns.read(api, 'U', 31)).events.length, ev.length);
  const full = { ...model, length: 192, events: Array.from({ length: 100 }, (_, i) => ({ part: 'R', tick: i, note: 40, vel: 100, gate: 1 })) };
  assert.match((await G.patterns.write(api, 'U', 1, full))[0], /4 notes at the end left out/);
  assert.equal((await G.patterns.read(api, 'U', 1)).events.length, 96);
  // played last: the emulated sound chip never reports a finished voice, so the OS here does not answer after it has played
  // RHYTHM, PAGE up, button 12: pattern P-51 is chosen
  press(m, K.rhythm); press(m, K.pageUp); press(m, 12);
  const got = played(m, 1300);
  assert.deepEqual(got.slice(0, ev.length).map((x) => x.slice(1)), ev.map((x) => x.slice(1)));
  const per = (got[4][0] - got[0][0]) / 24;
  ev.forEach(([t], i) => assert.ok(Math.abs(got[i][0] - got[0][0] - t * per) < per + 4, `event ${i} at ${got[i][0]} ms`));
});

test('the rhythm track written by the editor is played measure by measure', skip, async () => {
  const m = await unit('roland-d10');
  const { api } = connect(m, def);
  for (let i = 0; i < 3; i++) await G.patterns.write(api, 'U', i, { ...G.patterns.empty(), length: 24, events: [{ part: 'R', tick: 0, note: 40 + i, vel: 100, gate: 1 }] });
  const song = { steps: [{ pattern: 32, repeats: 2 }, { pattern: 34, repeats: 1 }, { pattern: 33, repeats: 1 }] };
  await G.songs.write(api, 0, song);
  assert.deepEqual((await G.songs.read(api, 0)).steps.map((s) => [s.pattern, s.repeats]), [[32, 2], [34, 1], [33, 1]]);
  // 500 measures
  await G.songs.write(api, 0, { steps: [{ pattern: 32, repeats: 499 }, { pattern: 5, repeats: 1 }] });
  assert.deepEqual((await G.songs.read(api, 0)).steps, [{ pattern: 32, repeats: 499 }, { pattern: 5, repeats: 1 }]);
  assert.equal(patternLabel(5), 'P-16 8Beat 6');
  await assert.rejects(G.songs.write(api, 0, { steps: [{ pattern: 1, repeats: 501 }] }), /holds 500/);
  await G.songs.write(api, 0, song);
  assert.equal((await G.songs.read(api, 0)).steps.length, 3); // both messages have gone out
  press(m, K.rhythm);
  assert.deepEqual(played(m, 3500).map((x) => x[1]), [40, 40, 42, 41]);
});

test('OS 1.02 takes every message, but answers only for what plays', { skip: !have('roland-d10-102') && 're/roland/la is missing' }, async () => {
  const m = await unit('roland-d10-102');
  const { api, ctx, push } = connect(m, def);
  assert.equal(await ext.playsPatches(api), false);
  const ends = (o, hi) => { const d = o.init(); for (const p of o.params) if (p.label !== 'Partial Reserve') writeParam(d, p, p.options ? p.options.at(hi ? -1 : 0)[0] : hi ? p.max : p.min); return d; };
  const roundTrip = async (keys) => { for (const o of keys.map(obj)) for (const hi of [true, false]) { const d = ends(o, hi); push(o.sendAll.build(d, ctx)); assert.deepEqual(Array.from(await o.fetch(api)), Array.from(d), o.key); } };
  await roundTrip(['patch', 'timbre', 'rhythm']);
  press(m, K.mode);
  assert.equal(await ext.playsPatches(api), true);
  await roundTrip(['d10patch']);
  // stored without an answer: the bytes are in its memory
  const patch = obj('d10patch'), d = patch.nameField.set(patch.init(), 'Stored on 1.02');
  push(patch.slots.store(0, 127, ctx, d));
  assert.ok(Buffer.from(m.nvram).includes(Buffer.from('Stored on 1.02')));
  await assert.rejects(patch.slots.fetchName(api, 0, 127), /old OS \(1\.02\)/);
});

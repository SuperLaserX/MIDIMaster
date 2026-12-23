// The GR-50 editor against the unit's own OS (1.14) in an emulator (tools/roland/la/): what the receiver keeps, the texts of its
// display, tones chosen for a string, patches, stores and dump. Skipped without the images in re/roland/la/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import def, { GR_AT, PATCH } from '../js/devices/defs/roland-gr50.js';
import { have, unit, connect, tones, press, GR50_KEY as K } from './helpers/roland-la-unit.js';

const skip = { skip: !have('roland-gr50') && 're/roland/la is missing' };
const file = (n) => new URL(`../re/roland/la/gr50_${n}.json`, import.meta.url);
const obj = (k) => def.objects.find((o) => o.key === k);
const ext = def._test.ext;
const same = (a, b, msg) => { const bad = Array.from(a).map((x, i) => (x === b[i] ? null : `${i}: ${x} / ${b[i]}`)).filter(Boolean); assert.deepEqual(bad.slice(0, 8), [], msg); assert.equal(a.length, b.length, msg); };
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); if (o.key === 'gr50patch') for (const at of [140, 164]) d[at] %= 11; return d; }; // in Mono above channel 11 the OS sends wrong bytes, F0 among them
const start = async (id = 'roland-gr50') => { const m = await unit(id); const c = connect(m, def); ext.live.api = null; ext.live.has.fill(null); ext.live.wants.fill(null); return { m, ...c }; };
const PRESETS = have('roland-gr50') ? tones('roland-gr50') : []; // a, b, r

test('every value shows as on the unit\'s display', { skip: !['int', 'ext', 'com', 'sys', 'rh', 'tun', 'tonec', 'tonep'].every((n) => existsSync(file(n))) && 're/roland/la is missing' }, () => {
  const norm = (s) => s.replace(/\s+/g, ' ').trim().replace(/^[ab] ?(?=\d)/, (x) => x.trim()).replace(/^([+-]?)0+(?=\d)/, '$1');
  const at = { patch: ['gr50patch', 0], sys0: ['system', 0], sys1: ['performance', 0], rhy: ['rhythm', 0], toneP1: ['patch', 0] };
  const bad = [], seen = new Set(); let n = 0;
  for (const f of ['int', 'ext', 'com', 'sys', 'rh', 'tonec', 'tonep']) for (const e of JSON.parse(readFileSync(file(f)))) for (const [where, texts] of e.vals.slice(0, 1)) {
    const [area, off] = where.split('+'), tone = area === 'patch.tone';
    const [key] = at[tone ? 'patch' : area] || []; if (!key) continue;
    const p = obj(key).params.find((x) => x.offset === Number(off)); if (!p) continue; // the names
    for (const [raw, t] of texts) {
      if (raw === null) continue;
      const text = norm(t.split('|')[1].replace(/^.*?=/, ''));
      let v = raw;
      if (tone) { const i = obj(key).params.find((x) => x.offset === Number(off)).options.find(([, l]) => norm(l).replace(' ', ':') === text.replace(/: +/, ':').replace(/^i(\d\d):.*/, 'i$1')); if (!i) bad.push(`${where} ${text}`); n++; continue; }
      if (key === 'rhythm' && Number(off) % 4 === 0) { const l = p.options.find(([x]) => x === (raw > 62 ? 127 : raw + 64))?.[1].replace(/^r\d\d /, ''); n++; if (l !== text) bad.push(`${where} ${l} / ${text}`); continue; }
      if (key === 'system' && raw === 255) v = 1; // Latch
      const got = norm(String((p.options ? p.options.find(([x]) => x === v)?.[1] : formatParam(p, v)) ?? ''));
      if (/Partial|bits/.test(p.label) || p.bits) continue;
      n++; seen.add(`${key}${off}`);
      const structure = key === 'patch' && (off === '10' || off === '11');
      if ((structure ? got.replace(/ .*/, '') : got.replace('NO SUSTAIN', 'NO SUS')) !== text) bad.push(`${where} ${p.label} ${v}: ${got} / ${text}`);
    }
  }
  assert.ok(n > 3000, `${n} texts`);
  assert.deepEqual(bad.slice(0, 40), []);
});

test('every setting at both ends of its range is kept, and nothing else changes', skip, async () => {
  const { api, ctx, push } = await start();
  let n = 0;
  for (const o of def.objects) {
    const few = { rhythm: ['k24', 'k60', 'k108'], chain: ['chain0'], patch: ['common', 'p1', 'p4'], gr50patch: ['common', 'st1', 'st6', 'ext0', 'ext1'] }[o.key];
    const orig = await o.fetch(api);
    for (const p of o.params.filter((x) => (!few || few.includes(x.section)) && (o.key !== 'chain' || x.offset < 6))) {
      for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) {
        const d = Uint8Array.from(orig); writeParam(d, p, v);
        ext.live.api = null; // the tones that follow a number: the next test
        push(p.send(v, ctx, d));
        same(await o.fetch(api), d, `${o.key} ${p.section} ${p.label} = ${v}`);
        n++;
      }
      ext.live.api = null; push(p.send(0, ctx, orig));
    }
  }
  assert.ok(n > 500, `${n} values`);
});

test('a tone chosen for a string or part plays: presets, rhythm sounds, internal tones', skip, async () => {
  const { m, api, ctx, push } = await start();
  const patch = obj('gr50patch'), tone = obj('patch'), timbre = obj('timbre'), parts = obj('performance'), system = obj('system');
  const before = {}; for (const k of ['timbre', 'performance', 'system']) before[k] = await obj(k).fetch(api);
  tone.target.set('12'); const part1 = await tone.fetch(api);
  const slot = Uint8Array.from(await timbre.slots.fetch(api, 0, 127)); // borrowed below: must stay
  push(timbre.sendAll.build(before.timbre, ctx)); await ext.settle(); push(parts.sendAll.build(before.performance, ctx)); await ext.settle(); await ext.live.run;
  // from the Tone page
  for (const [place, bank, i, want] of [[0, 1, 25, PRESETS[25]], [3, 2, 40, PRESETS[104]], [11, 3, 5, PRESETS[133]]]) {
    tone.target.set(String(place));
    same(await tone.slots.fetch(api, bank, i), want, `place ${place}`);
    same(await tone.fetch(api), want, `place ${place} plays it`);
  }
  // from the Patch page, and an internal tone
  const mine = random(tone); tone.nameField.set(mine, 'My Tone'); push(tone.slots.store(0, 7, ctx, mine));
  const d = await patch.fetch(api);
  const p = patch.params.find((x) => x.key === 's2t1tone');
  for (const [n, want] of [[192 + 7, mine], [64 + 3, PRESETS[67]]]) {
    writeParam(d, p, n); push(p.send(n, ctx, d)); await ext.settle();
    tone.target.set('2'); same(await tone.fetch(api), want, `string 2, tone ${n}`);
    assert.equal(readParam(await patch.fetch(api), p), n);
  }
  tone.target.set('0'); assert.equal(tone.name(await tone.fetch(api)), tone.slots.names(1)[25], 'the other places keep theirs');
  // what was borrowed is back
  for (const k of ['timbre', 'performance', 'system']) same(await obj(k).fetch(api), before[k], `${k} as before`);
  tone.target.set('12'); same(await tone.fetch(api), part1, 'the tone of part 1');
  same(await timbre.slots.fetch(api, 0, 127), slot, 'timbre B88');
  void system; tone.target.set('0'); assert.match(m.lcd()[0], /Play/);
});

test('patches, timbres and tones: stored, played and read back; on a play page the display follows', skip, async () => {
  const { m, api, ctx, push } = await start();
  const patch = obj('gr50patch'), tone = obj('patch'), timbre = obj('timbre');
  for (const i of [0, 63]) {
    const d = random(patch); patch.setName(d, `Slot ${i}`); push(patch.slots.store(0, i, ctx, d));
    assert.equal(await patch.slots.fetchName(api, 0, i), `Slot ${i}`);
    same(await patch.slots.fetch(api, 0, i), d, `patch ${i}`);
    assert.equal(m.lcd()[1].trim(), `Slot ${i}`); assert.ok(m.lcd()[0].endsWith(patch.slots.slotLabel(0, i)));
    same(await patch.fetch(api), d, 'the patch that plays');
    for (const p of [0, 7]) { tone.target.set(String(p)); const n = readParam(d, patch.params.find((x) => x.key === `s${(p >> 1) + 1}t${(p & 1) + 1}tone`)); if (n < 192) same(await tone.fetch(api), PRESETS[n], `tone of place ${p}`); }
  }
  // on an edit page the GR-50 takes no patch change: the editor sends the patch and its tones
  press(m, K.int);
  const d = patch.init(); patch.setName(d, 'On an edit page'); d[22 + 1] = 20; d[31 + 1] = 21; push(patch.slots.store(0, 5, ctx, d));
  same(await patch.slots.fetch(api, 0, 5), d, 'sent whole'); await ext.settle();
  tone.target.set('0'); same(await tone.fetch(api), PRESETS[20], '1st tone'); tone.target.set('1'); same(await tone.fetch(api), PRESETS[64 + 21], '2nd tone');
  press(m, K.play);
  for (const i of [0, 127]) for (const part of ['0', '1']) {
    timbre.target.set(part);
    const t = random(timbre); push(timbre.slots.store(0, i, ctx, t));
    same(await timbre.slots.fetch(api, 0, i), t, `timbre ${i}`); same(await timbre.fetch(api), t, `part ${part}`);
    assert.equal((await obj('performance').fetch(api))[Number(part) * 8 + 1], i);
    const n = t[0] * 64 + t[1]; tone.target.set(String(12 + Number(part))); if (n < 192) same(await tone.fetch(api), PRESETS[n], 'its tone');
  }
  timbre.target.set('0'); tone.target.set('0');
  for (const i of [0, 63]) { const t = random(tone); tone.setName(t, `Slot ${i}`); push(tone.slots.store(0, i, ctx, t)); same(await tone.slots.fetch(api, 0, i), t, `tone ${i}`); }
});

test('whole objects, the complete dump into another unit, and what stays at power off', skip, async () => {
  const { m, api, ctx, push, handle } = await start();
  for (const o of def.objects) {
    await o.fetch(api);
    const d = random(o); o.setName?.(d, 'Random');
    push(o.sendAll.build(d, ctx)); clearTimeout(ext.live.timer); await ext.live.run.catch(() => {});
    if (o.key === 'performance' || o.key === 'timbre' || o.key === 'gr50patch') { await ext.settle(); await ext.live.run; }
    same(await o.fetch(api), d, o.key);
  }
  ext.live.api = null;
  const all = (h) => def.requests.flatMap((r) => { const got = h(Uint8Array.from(r.bytes(ctx))).filter((x) => x[0] === 0xf0); assert.ok(r.expect(got), `${r.label}: complete`); assert.deepEqual(got.filter((x) => !r.accept(x)).map((x) => Array.from(x.slice(0, 12))), [], r.label); return got; });
  const dump = all(handle);
  const items = def.libraryItems(dump);
  assert.ok(!items.some((x) => x.key === 'other'), 'every message has a place');
  assert.equal(items.filter((x) => x.object === 'gr50patch').length, 65);
  for (const it of items.filter((x) => x.object)) assert.ok(obj(it.object).fromSyx(it.msgs), `${it.label} reads back`);
  const two = connect(await unit('roland-gr50'), def); two.push(dump);
  assert.deepEqual(all(two.handle).map((x) => Array.from(x)), dump.map((x) => Array.from(x)), 'the same dump again');
  // power off: all but the patch that plays, its tones and the timbres of the parts
  const off = connect(await unit('roland-gr50', Uint8Array.from(m.ram)), def);
  const again = all(off.handle).map((x) => Array.from(x)), kept = (x) => ![3, 4, 0x50].includes(x[5]) || (x[5] === 3 && x[6] >= 1);
  assert.deepEqual(again.filter(kept), dump.map((x) => Array.from(x)).filter(kept));
});

test('OS 1.13 answers and takes the same', { skip: !have('roland-gr50-113') && 're/roland/la is missing' }, async () => {
  const { api, ctx, push } = await start('roland-gr50-113');
  for (const o of def.objects) { await o.fetch(api); const d = random(o); o.setName?.(d, 'Random'); push(o.sendAll.build(d, ctx)); await ext.settle(); await ext.live.run; same(await o.fetch(api), d, o.key); }
  assert.equal(obj('gr50patch').name(await obj('gr50patch').slots.fetch(api, 0, 9)), 'Sample Patch  10');
});

test('the preset tones are inside the ranges, and pass through the shared model unchanged', skip, () => {
  const o = obj('patch');
  assert.equal(PRESETS.length, 192);
  PRESETS.forEach((t, i) => { const bank = (i >> 6) + 1; assert.equal(o.name(t), o.slots.names(bank)[i & 63], `tone ${i}`); same(def._test.cleanTone(t), t, o.name(t)); same(o.fromCommon(o.toCommon(t), o.init()).data, t, `${o.name(t)}: exact in the family`); });
  assert.equal(PATCH, 188); assert.equal(GR_AT.temp, 0x50 << 14);
});

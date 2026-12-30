// Yamaha SY22: shares its definition with the SY35 (yamaha-sy35-family.js). Its form of a voice is checked against the TG33's own program, which has a
// reader for bulks of the SY22 (needs re/tg33/fw; skips without).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { VOICE, MULTI, initVoice, initMulti } from '../js/devices/defs/yamaha-sy22.js';
import sy35 from '../js/devices/defs/yamaha-sy35.js';
import * as B from '../js/devices/defs/yamaha-sy35-bulk.js';
import { VOICE as TG33 } from '../js/devices/defs/yamaha-tg33.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const [voice, multi] = def.objects, ctx = { channel: 0, deviceId: 0, names: {}, data: {}, loaded: new Set() };
const find = (el, label) => VOICE.find((p) => p.el === el && p.label === label), text = (d, p) => formatParam(p, readParam(d, p), d);

test('its own waves and names, no presets of another unit', () => {
  const w = find(0, 'Wave'); assert.equal(w.options.length, 128); assert.match(w.options[67][1], /Stream/); assert.match(w.options[14][1], /BrasAtak/); assert.match(w.options[60][1], /Styroll/);
  assert.deepEqual(voice.slots.banks, [[1, 'Internal']]); assert.deepEqual(multi.slots.banks, [[1, 'Internal']]); assert.equal(def.firmware, undefined); assert.ok(def.fromDocs);
  const p = MULTI.find((x) => x.label === 'Voice'); assert.equal(p.options.length, 64); assert.equal(p.options[0][1], 'P11 Genesis'); assert.equal(p.options[63][1], 'P88 Dr.Kit');
  for (const o of def.objects) for (const x of [o.note, o.sendAll?.title, ...o.params.map((q) => q.help)]) assert.ok(!/SY35/.test(x ?? ''), x);
  assert.ok(!/SY22/.test(JSON.stringify(sy35.objects.flatMap((o) => o.params.map((q) => q.help ?? ''))))); assert.deepEqual(def.deviceIds, ['yamaha-sy22']);
});

test('every setting goes out with the whole voice and comes back', () => {
  for (const p of VOICE.filter((x) => !x.readOnly && x.options && !x.vectorStep)) for (const v of [p.options[0][0], p.options.at(-1)[0]]) {
    const d = initVoice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.label); const back = B.decode(Uint8Array.from(voice.sendParam(p, v, initVoice(), ctx))); assert.ok(back.ok); assert.equal(readParam(back.voice, p), v, p.label);
  }
  const d = initVoice(), w = find(1, 'Wave'); const r = B.decode(Uint8Array.from(voice.sendParam(w, 14, d, ctx))).voice; assert.equal(r[0x24], 14); assert.notDeepEqual([...r.subarray(0x24, 0x46)], [...d.subarray(0x24, 0x46)]);
});

test('to the SY35 and back: waves by name', () => {
  const d = initVoice(); writeParam(d, find(0, 'Wave'), 47); voice.setName(d, 'Mine'); const c = voice.toCommon(d); assert.deepEqual([...voice.fromCommon(c, initVoice()).data], [...d]); assert.equal(c.extra.family, 'yamaha-sy22');
  const to = sy35.objects[0].fromCommon(c, sy35.objects[0].init()).data; assert.equal(to[0x10], 47);
  const m = initMulti(), mc = multi.toCommon(m); assert.deepEqual([...multi.fromCommon(mc, initMulti()).data], [...m]);
});

test('the TG33 reads its voice: each byte in the same place of an element', { skip: !['fw/ic2.bin', 'fw/ic3.bin', 'work_ram_ve.bin', 'backup/tg33_MU_2026-12-07.syx'].every((x) => existsSync(new URL(`../re/tg33/${x}`, import.meta.url))) && 'no TG33 program' }, async () => {
  const { machine, VOICE: AT } = await import('../tools/yamaha/tg33_texts.mjs');
  // the reader's ring buffer holds 256 bytes: filled up while it runs
  const give = (bytes) => { const m = machine(); let at = 0; m.poke(0xff68, 0); m.poke(0xff69, 0); const fill = () => { while (at < bytes.length && ((m.peek(0xff69) + 1) & 255) !== m.peek(0xff68)) { const w = m.peek(0xff69); m.poke(0x50f21 + w, bytes[at++]); m.poke(0xff69, (w + 1) & 255); } }; fill(); m.start(0xb8c54, { br: 0xff }); for (let i = 0; i < 6000; i++) { if (m.run(500)) break; fill(); } assert.equal(at, bytes.length); return Uint8Array.from({ length: 444 }, (_, i) => m.peek(AT + i)); };
  const d = initVoice(); voice.setName(d, 'SY22 one'); writeParam(d, VOICE.find((p) => p.label === 'Configuration'), 1); writeParam(d, VOICE.find((p) => p.label === 'Effect Type'), 10); writeParam(d, VOICE.find((p) => p.label === 'Depth'), 5);
  [47, 100, 67, 201].forEach((w, el) => { const p = find(el, 'Wave'); writeParam(d, p, w); p.after(d, w); }); [['Shift', 7], ['Pan', 3], ['Velocity', 2], ['Speed', 9]].forEach(([l, v], el) => writeParam(d, find(el, l), v)); d[0x24 + 25 + 5] = 40; d[0x5a + 26] = (d[0x5a + 26] & 0xc0) | 33;
  const t = give(Array.from(B.voiceMessage(d)).slice(1));
  assert.equal(String.fromCharCode(...t.subarray(0x0c, 0x14)), 'SY22 one'); assert.equal(t[0x14] & 15, d[0x0a] & 15);
  for (const [from, to, n] of [[0x10, 0x1a, 20], [0x24, 0x30, 34], [0x46, 0x54, 20], [0x5a, 0x6a, 34]]) for (let i = 0; i < n; i++) { if (i === 8) { assert.equal(t[to + 8] & 0xf8, d[from + 8] & 0xf8); assert.equal(t[to + 8] & 7, 4 - (d[from + 8] & 7), 'pan: the TG33 counts it from the other side, and changes it'); continue; } const mask = i === 13 && n === 20 || i === 27 && n === 34 ? 0x3f : 0xff; assert.equal(t[to + i] & mask, d[from + i] & mask, `element at ${from.toString(16)} byte ${i}`); }
  assert.deepEqual([...t.subarray(0x90, 0x90 + 300)], [...d.subarray(0x7e, 0x7e + 300)], 'the two vectors');
  // the same settings on the editor of the TG33
  const g = (el, label) => { const p = TG33.find((x) => x.el === el && x.label === label); return p ? formatParam(p, readParam(t, p), t) : null; }; assert.ok(g(0, 'Wave') === null || /Marimba/.test(g(0, 'Wave'))); assert.match(text(d, find(0, 'Wave')), /Marimba/);
});

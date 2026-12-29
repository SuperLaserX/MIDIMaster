// Yamaha HS-4 to HS-8: the editor against the unit's own program in an emulator (tools/yamaha/hs8_emu.mjs). Skipped without the ROM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import def, { stateOf } from '../js/devices/defs/yamaha-hs8.js';
import * as M from '../js/devices/defs/yamaha-hs8-format.js';
import * as V from '../js/devices/defs/yamaha-hs8-voice.js';
import { VOICES } from '../js/devices/defs/yamaha-hs8-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const TOOL = [fileURLToPath(new URL('../tools/yamaha/hs8_emu.mjs', import.meta.url)), 'z:/MIDIMaster/tools/yamaha/hs8_emu.mjs'].find(existsSync);
const ROM = process.env.HS8_ROM ?? [fileURLToPath(new URL('../re/yamaha/hs8/c/Hs8org.bin', import.meta.url)), 'z:/MIDIMaster/re/yamaha/hs8/c/Hs8org.bin'].find(existsSync);
const skip = !TOOL || !ROM || !existsSync(ROM) ? 'needs the HS-8 emulator and ROM' : false;
if (!skip) process.env.HS8_ROM = ROM;
const { lcdBoard, snap, back } = skip ? {} : await import(pathToFileURL(TOOL).href);
const [reg, voice] = def.objects, u8 = (d) => Uint8Array.from(d), MS = 2000; // (cycles: a byte takes 640 on the cable)
const REG_AT = 0xbef, MEM = { registrations: 0x1b76, voices: 0x19ff, patterns: 0x2000, chords: 0x3441 }, AREA = [0x194f, 0x1872, 0x18c4, 0x1800, 0x1839, 0x198d, 0x19c6, 0x1916];

/** A unit with the editor connected to it: each message with the pause the editor leaves. */
function unit(model = M.HS8) {
  const b = lcdBoard({ model }); b.nv.fill(0xff, 0x3a32, 0x7c35); b.run(3e7);
  const put = (m) => { b.send([...m]); while (b.inq.length) b.step(); b.run(def.gapAfter(m) * MS + 1); };
  const take = () => { const l = []; for (let i = b.out.indexOf(0xf0); i >= 0; i = b.out.indexOf(0xf0, i + 1)) { const e = b.out.indexOf(0xf7, i); if (e > 0) l.push(u8(b.out.slice(i, e + 1))); } return l; };
  const request = async (bytes, { match }) => { b.out = []; put(bytes); for (let n = -1, k = 0; k < 900 && (n !== b.out.length || k < 3); k++) { n = b.out.length; b.run(1e6); } const hit = take().find((r) => match(null, r)); if (!hit) throw new Error('No reply'); return { raw: hit }; };
  const g = { transport: {}, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { g.objectData[k] = u8(d); }, client: { request, send: async (m) => { assert.equal(M.refuse(m), null); put(m); } } };
  g.ctx = { data: g };
  const u = {
    b, g, api: { g, get ctx() { return g.ctx; }, toast() {}, confirm: async () => true, refresh() {} }, send: (l) => { for (const m of (Array.isArray(l?.[0]) || l?.[0] instanceof Uint8Array ? l : [l])) { assert.equal(M.refuse(m), null); put(m); } b.run(4e5); },
    reg: () => b.ram.slice(REG_AT, REG_AT + M.REG), nv: (at, n) => b.nv.slice(at, at + n),
    press(sw, val) { const [grp, code] = key(b, model, sw, val); b.events.push(0xd0 + grp, code); b.run(1.5e6); b.events.push(0xe0 + grp, code); b.run(1.5e6); },
    hold(sw, val) { const [grp, code] = key(b, model, sw, val); b.events.push(0xd0 + grp, code); b.run(1.5e6); },
    page(n) { b.events.push(0x80, [0, 1, 0, 14, 15, 13, 12, 4, 5, 7, 6, 2, 3][n]); b.run(3e6); },
  };
  stateOf(g).model = model;
  return u;
}
function key(b, model, sw, val) {
  for (let g = 0; g < 3; g++) for (let c = 0; c < 128; c++) { const t = 0x11000 + 0x300 * model + 0x100 * g + 2 * c; if (b.rom[t] === sw && b.rom[t + 1] === val) return [g, c]; }
  throw new Error(`no button ${sw} ${val}`);
}
const shown = (o, ctx) => o.params.map((p) => ({ ...p, ...(p.dynamic?.(o.init(), ctx) ?? {}) })).filter((p) => !p.hidden && !p.readOnly);
const textOf = (p, d) => { const v = readParam(d, p); return p.options?.find(([x]) => x === v)?.[1] ?? p.format?.(v) ?? String(v); };

test('Electone HS: the five models say which they are', { skip }, async () => {
  for (const m of [0, 1, 2, 3, 4]) { const u = unit(m); stateOf(u.g).model = -1; await def.connectTasks[0].run(u.api); assert.equal(stateOf(u.g).model, m, M.MODELS[m]); }
});

test('Electone HS registration: the unit\'s own buttons move the settings of the same name', { skip }, () => {
  const u = unit(), s = snap(u.b), P = shown(reg, u.g.ctx);
  const check = (list, page) => {
    for (const [sw, val, group, label, text] of list) {
      back(u.b, s); if (page) u.page(page);
      u.press(sw, val);
      const p = P.find((x) => x.group === group && x.label === label); assert.ok(p, `${group} ${label}`); assert.equal(textOf(p, u.reg()), text, `${group} ${label}`);
    }
  };
  const TC = 'Tremolo, Chorus, Symphonic', FD = 'Flanger, Delay', V8 = [0, 4, 8, 12, 20, 32, 127];
  check([
    [0x31, 0, 'Lower Combination', 'On', 'On'], [0x33, 0, 'Lower Orchestra', 'On', 'Off'], [0x30, 0, 'Upper Combination', 'On', 'On'], [0x32, 0, 'Upper Orchestra', 'On', 'Off'], [0x36, 1, 'Lead', 'On lower keys', 'On'], [0x36, 0, 'Lead', 'On upper keys', 'On'],
    [0x35, 1, 'AWM Preset', 'On lower keys', 'Off'], [0x35, 0, 'AWM Preset', 'On upper keys', 'Off'], [0x02, 3, 'Upper Orchestra', 'Voice', 'Strings'], [0x02, 1, 'Upper Orchestra', 'Voice', 'Wood'], [0x03, 2, 'Lower Orchestra', 'Voice', 'Brass 1'], [0x03, 1, 'Lower Orchestra', 'Voice', 'Brass 2'],
    [0x00, 2, 'Upper Combination', 'Voice', '2'], [0x01, 1, 'Lower Combination', 'Voice', '3'], [0x06, 2, 'Lead', 'Voice', 'Oboe'], [0x05, 1, 'AWM Preset', 'Voice', 'Pipe Organ'], [0x07, 1, 'Bass', 'Voice', 'Elec. Bass'], [0x08, 0, 'Bass', 'AWM Bass', 'String Bass'], [0x09, 1, 'Arpeggio Chord', 'Pattern', '3'], [0x0a, 1, 'Arpeggio Chord', 'User', 'User 2'],
    [0x0b, 9, 'Rhythm', 'Rhythm', 'Bossanova / dotted'], [0x0b, 3, 'Rhythm', 'Rhythm', 'Samba'], [0x56, 0, 'Auto Bass Chord', 'On', 'On'], [0x57, 0, 'Auto Bass Chord', 'A.B.C. Memory', 'On'], [0x58, 0, 'Melody On Chord', 'On', 'On'],
    ...[[0x10, 'Upper Combination'], [0x11, 'Lower Combination'], [0x12, 'Upper Orchestra'], [0x13, 'Lower Orchestra'], [0x15, 'AWM Preset'], [0x16, 'Lead'], [0x17, 'Bass'], [0x18, 'AWM Bass'], [0x19, 'Arpeggio Chord'], [0x1a, 'Rhythm'], [0x1b, 'Reverb']].map(([sw, t]) => [sw, 5, 'Volumes', t, String(V8[5])]),
    [0x20, 2, 'Balance', 'Upper / Lower', '4'], [0x21, 5, 'Balance', 'Rhythm', '10'],
    [0x40, 1, TC, 'Symphonic / Celeste', 'Celeste'], [0x43, 1, TC, 'Tremolo / Chorus', 'Tremolo'], [0x44, 0, TC, 'Upper Combination', 'On'], [0x45, 0, TC, 'Lower Combination', 'On'], [0x41, 0, TC, 'Upper Orchestra', 'Off'], [0x42, 0, TC, 'Lower Orchestra', 'Off'],
    [0x46, 0, FD, 'Upper Orchestra', 'On'], [0x47, 0, FD, 'Lower Orchestra', 'On'], [0x48, 0, FD, 'Lead', 'On'], [0x49, 0, FD, 'AWM Preset', 'On'], [0x4a, 0, FD, 'AWM Bass', 'On'], [0x4b, 0, FD, 'Arpeggio Chord', 'On'],
    [0x50, 0, 'Sustain', 'Upper', 'On'], [0x51, 0, 'Sustain', 'Lower', 'On'], [0x52, 0, 'Sustain', 'Pedals', 'On'], [0x53, 0, 'User Vibrato', 'Lead', 'On'], [0x54, 0, 'User Vibrato', 'Upper Orchestra', 'On'], [0x55, 0, 'User Vibrato', 'Lower Orchestra', 'On'],
    [0x59, 0, 'Pitch wheel', 'Narrow', 'On'], [0x5a, 0, 'Modulation wheel', 'On', 'On'], [0x5b, 0, 'Keyboard Percussion', 'Lower keys', 'On'], [0x5c, 0, 'Keyboard Percussion', 'Pedals', 'On'],
  ]);
  check([[9, 'User Vibrato', 'Lead Delay', '0'], [13, 'User Vibrato', 'Lead Delay', '4'], [15, 'Touch', 'Vibrato: Lead', 'On'], [16, 'Touch', 'Vibrato: Upper Orchestra', 'On'], [17, 'Touch', 'Vibrato: Lower Orchestra', 'On'], [18, 'Touch', 'Tone: Upper and Lower', 'On'], [19, 'Touch', 'Tone: Pedals', 'On']].map((x) => [0x71, ...x]), 10);
  const FC = 'Foot switch and Knee lever', GL = 'Glide and Slide', PW = 'Pitch wheel', MW = 'Modulation wheel';
  check([[FC, 'Foot Switch', 'Rhythm Stop'], [FC, 'Foot Switch', 'Ending'], [FC, 'Foot Switch', 'Fill In 1'], [FC, 'Foot Switch', 'Fill In 2'], [FC, 'Foot Switch', 'User Fill In'], [GL, 'Glide: Lead', 'On'], [GL, 'Glide: Upper Orchestra', 'On'], [GL, 'Glide: Lower Orchestra', 'On'], [GL, 'Lead Slide', 'On'],
    [PW, 'Lead', 'On'], [PW, 'Upper Orchestra', 'On'], [PW, 'Tempo', 'On'], [MW, 'Vibrato: Lead', 'On'], [MW, 'Vibrato: Upper Orchestra', 'On'], [MW, 'Brilliance: Lead', 'On'], [MW, 'Brilliance: Upper Orchestra', 'On']].map((x, i) => [0x71, i, ...x]), 11);
  check([[1, 'Auto Bass Chord', 'Mode', 'Fingered Chord'], [2, 'Auto Bass Chord', 'Mode', 'Custom A.B.C.'], [3, 'Auto Bass Chord', 'Memory: Lower', 'Off'], [4, 'Auto Bass Chord', 'Memory: Pedals', 'Off'], [6, 'Melody On Chord', 'Type', '2'], [7, 'Melody On Chord', 'Type', '3'], [8, FC, 'Knee Control', 'On'], [10, FD, 'Flanger / Delay', 'Delay']].map((x) => [0x71, ...x]), 12);
  // a voice of the menu given to a dotted button: hold its menu button, press the dotted one
  for (const [sw, val, group, label] of [[2, 0, 'Upper Orchestra'], [3, 0, 'Lower Orchestra'], [6, 0, 'Lead'], [7, 0, 'Bass'], [0x0a, 0, 'Arpeggio Chord', 'Voice of User 1'], [0x0a, 1, 'Arpeggio Chord', 'Voice of User 2']]) {
    back(u.b, s); u.page(3); u.hold(0x71, 6); u.press(sw, val);
    assert.equal(textOf(P.find((x) => x.group === group && x.label === (label ?? 'Dotted button')), u.reg()), `27 ${VOICES[27]}`, group);
  }
});

test('Electone HS registration: every setting of every model arrives as it is set, and the unit sends it back', { skip }, async () => {
  for (const m of [4, 3, 2, 1, 0]) {
    const u = unit(m), P = shown(reg, u.g.ctx), start = await reg.fetch(u.api), s = snap(u.b);
    assert.ok(M.same(start, u.reg()), M.MODELS[m]);
    for (const p of P) {
      if (p.key === 'tempoKeep') continue;
      const values = p.options ? p.options.map(([v]) => v) : [p.min, p.max], few = values.length > 4 ? [values[0], values[1], values.at(-1)] : values;
      for (const v of few) {
        back(u.b, s); const d = u8(start); writeParam(d, p, v); u.send(reg.sendParam(p, v, d, u.g.ctx));
        assert.equal(readParam(u.reg(), p), v, `${M.MODELS[m]} ${p.group} ${p.label} ${v}`);
      }
    }
    back(u.b, s); const d = u8(start); d[0x1c] = 9; d[M.TEMPO] = 60; u.send(reg.sendAll.build(d, u.g.ctx)); assert.deepEqual([...await reg.fetch(u.api)], [...d], M.MODELS[m]);
  }
});

test('Electone HS memories: read, select and store one; the rest of the memory stays; a change at the unit is noticed', { skip }, async () => {
  for (const m of [4, 1]) {
    const u = unit(m), S = reg.slots, whole = u.nv(0x1800, 0x2240), n = m === 4 ? 13 : 6; assert.equal(S.count('m', u.g.ctx), m === 4 ? 16 : 8);
    const d = await S.fetch(u.api, 'm', n); assert.ok(M.same(d, u.nv(MEM.registrations + 67 * n, 67)));
    const now = u.reg(); if (d[M.TEMPO] === M.KEEP) now[M.TEMPO] = M.KEEP; assert.ok(M.same(now, d), 'selected');
    const x = u8(d); x[0x10] = 21; x[0x2d] = 77;
    const l = S.store('m', n, u.g.ctx, x); assert.equal(await def.beforeWrite(u.api, l), true); u.send(l);
    const want = u8(whole), at = MEM.registrations - 0x1800 + 67 * n; want.set(x, at);
    const after = u.nv(0x1800, 0x2240), other = seqDiff(want, after).filter((i) => i >= 0x1ff); // (the sections' own voices below 19FFH follow the selection)
    assert.deepEqual(other, []);
    u.b.nv[MEM.registrations + 67 * 2 + 0x2d] ^= 1; // someone stores at the unit
    const l2 = S.store('m', 3, u.g.ctx, x); await assert.rejects(def.beforeWrite(u.api, l2), /have changed/);
    const l3 = S.store('m', 3, u.g.ctx, x); await def.beforeWrite(u.api, l3); u.send(l3); assert.ok(M.same(u.nv(MEM.registrations + 67 * 3, 67), x));
  }
  const u = unit(); for (const [b, i] of [['p', 0], ['p', 18], ['v', 4]]) { const d = await reg.slots.fetch(u.api, b, i); assert.ok(M.same(d, u.reg())); }
});
const seqDiff = (a, b) => [...a.keys()].filter((i) => a[i] !== b[i]);

test('Electone HS voices: the VOICE EDIT page of the unit and the editor agree on every setting', { skip }, async () => {
  for (const voiceNo of [24, 1]) { // (in voice 1 the level byte of OP1 has its top bit clear)
  const u = unit(); await def._test.selectVoice(u.api, voiceNo);
  u.page(5); u.hold(0x71, 0); u.press(2, 0); u.b.events.push(0xe0 + key(u.b, 4, 0x71, 0)[0], key(u.b, 4, 0x71, 0)[1]); u.b.run(1.5e6);
  const PAGE = [['level', 5], ['ar', 6], ['d1r', 7], ['sl', 8], ['d2r', 9], ['rr', 10]], read = () => V.tidyVoice(u.nv(AREA[1], 77));
  for (const op of [1, 2, 3, 4]) for (const [k, button] of PAGE) {
    u.press(0x71, op); u.press(0x71, button);
    const p = voice.params.find((x) => x.key === `op${op}_${k}`), before = read(), v = readParam(before, p), up = v < (p.max ?? 31);
    u.press(0x71, up ? 13 : 12);
    const now = read(); assert.equal(readParam(now, p), v + (up ? 1 : -1), `OP${op} ${k}`); assert.deepEqual(seqDiff(before, now), p.bytes ?? [p.offset], `OP${op} ${k}`);
  }
  }
});

test('Electone HS voices: a change plays at once in its section, byte for byte; all sections read back', { skip }, async () => {
  const u = unit(3), st = stateOf(u.g); // (HS-7: it has the percussive section)
  for (const [i, s] of M.SECTIONS.entries()) {
    const d = await voice.slots.fetch(u.api, 's', i); assert.ok(M.same(d.slice(0, s.size), V.tidyVoice(u.nv(AREA[s.area], s.size)).slice(0, s.size)), s.label); assert.equal(st.section, i);
    for (const k of ['op1_level', 'op4_ar', 'op2_mul', 'alg']) {
      const p = voice.params.find((x) => x.key === k), v = readParam(d, p) ? 1 : 2; writeParam(d, p, v);
      u.b.panel = []; const l = voice.sendParam(p, v, d, u.g.ctx); assert.ok(l[1].length < 10, 'one byte'); u.send(l);
      assert.ok(M.same(u.nv(AREA[s.area], s.size), V.voiceFor(d, s.size)), `${s.label} ${k}`); assert.ok(u.b.panel.length >= 57, 'the tone part gets it');
    }
    const other = V.initVoice(); u.send(voice.sendAll.build(other, u.g.ctx)); assert.ok(M.same(u.nv(AREA[s.area], s.size), V.voiceFor(other, s.size)), `${s.label} whole`);
  }
  for (const n of def._test.LIST) { const d = await voice.slots.fetch(u.api, 'p', def._test.LIST.indexOf(n)); assert.equal(V.voiceWord(d), VOICES[n]); assert.ok(M.same(d, u.nv(AREA[1], 77)), VOICES[n]); }
  // a sound of the unit made whole by the editor gives the tone part the same as the unit's own choice
  const d = await voice.slots.fetch(u.api, 'p', 30), own = (() => { u.b.panel = []; u.send(reg.sendAll.build(u8(st.last), u.g.ctx)); u.send([[0xc0, 0]]); u.b.panel = []; u.send(M.registration(st.last)); return u.b.panel.join(); })();
  u.b.panel = []; u.send(M.writeVoice(1, 0, d)); assert.ok(own.includes(u.b.panel.slice(2, 60).join()));
});

test('Electone HS user voices: stored one at a time, played from the dotted button', { skip }, async () => {
  const u = unit(), S = voice.slots, keep = u.nv(MEM.voices, 0x2241 - 0x200); await S.fetch(u.api, 'u', 0);
  const d = V.initVoice(); d[V.AT.mul] = 5;
  for (const i of [0, 3]) { const l = S.store('u', i, u.g.ctx, d); await def.beforeWrite(u.api, l); u.send(l); keep.set(d, 77 * i); assert.ok(M.same(await S.fetch(u.api, 'u', i), d)); }
  assert.ok(M.same(u.nv(MEM.voices, keep.length), keep));
  await S.play(u.api, 'u', 3); assert.ok(M.same(u.nv(AREA[1], 77), d));
});

test('Electone HS backup: every part comes and goes back whole, through the library too; the dump of all splits into them', { skip }, async () => {
  const u = unit(), b = u.b; for (let a = 0x19ff; a < 0x1b33; a++) b.nv[a] = a * 7; for (let a = 0x2000; a < 0x3a32; a++) b.nv[a] = a * 13 >> 2;
  [[0x3a32, 60], [0x5a33, 150]].forEach(([a, n]) => { for (let k = 0; k < n; k++) b.nv[a + k] = (k * 7 + 3) % 0xf0; b.nv[a + n] = b.nv[a + n + 1] = 0xff; });
  const want = b.nv.slice(), results = [];
  for (const step of def.fullDump) { const { raw } = await u.g.client.request(step.bytes(), { match: (_m, r) => step.accept(r) }); results.push({ messages: [raw], count: 1 }); assert.ok(def.recognise(raw)); }
  await def.afterFullDump({ results }); const saved = results.flatMap((r) => r.messages);
  const { raw: all } = await u.g.client.request([0xf0, 0x43, 0x70, 0x70, 0x10, 0xf7], { match: (_m, r) => r.length > 8000 });
  const items = def.libraryItems([all]).filter((x) => !x.object); assert.deepEqual(items.map((x) => x.label).sort(), def.libraryItems(saved).filter((x) => !x.object).map((x) => x.label).sort());
  for (const list of [saved, items.flatMap((x) => x.msgs)]) {
    const v = unit(); for (let a = 0x2000; a < 0x3a32; a++) v.b.nv[a] = 0; v.send(list); v.b.run(8e6);
    for (const [k, at] of Object.entries(MEM)) assert.ok(M.same(v.nv(at, M.PARTS[k].size), want.slice(at, at + M.PARTS[k].size)), k);
    for (const [a, n] of [[0x3a32, 62], [0x5a33, 152]]) assert.ok(M.same(v.nv(a, n), want.slice(a, a + n)), 'F.M.P.');
  }
});

test('Electone HS: the pauses hold: changes in a row all arrive; damaged data changes nothing', { skip }, async () => {
  const u = unit(), d = await voice.slots.fetch(u.api, 's', 0), p = voice.params.find((x) => x.key === 'op1_level'), seen = new Set();
  for (let i = 0; i < 80; i++) { writeParam(d, p, i); for (const m of voice.sendParam(p, i, d, u.g.ctx)) { u.b.send(m); while (u.b.inq.length) u.b.step(); u.b.run(def.gapAfter(m) * MS); } seen.add(u.b.nv[AREA[1] + V.AT.tl + 3]); }
  assert.equal(seen.size, 80);
  const r = await reg.fetch(u.api); for (let i = 1; i < 30; i++) { r[0x2d] = i; const m = M.registration(r); u.b.send(m); while (u.b.inq.length) u.b.step(); u.b.run(def.gapAfter(m) * MS); assert.equal(u.reg()[0x2d], i); }
  const before = u.nv(0x1800, 0x2240), bad = M.registration(r); bad[9] ^= 1; u.b.send([...bad]); u.b.idle(); u.b.run(2e6); assert.ok(M.same(u.nv(0x1800, 0x2240), before)); assert.ok(M.refuse(bad));
});

test('Electone HS: Lead and Arpeggio Chord get their own channels as the Connect page says', { skip }, () => {
  const u = unit(); u.press(0x36, 0); const s = snap(u.b), tone = (ch) => { u.b.panel = []; u.b.send([0x90 | ch, 60, 100]); u.b.idle(); u.b.run(1e6); return u.b.panel.length; };
  for (const [button, ch] of [[10, 3], [11, 4]]) { back(u.b, s); assert.equal(tone(ch), 0); back(u.b, s); u.page(10); u.hold(0x71, 14); u.press(0x71, button); assert.ok(tone(ch) > 0, `channel ${ch + 1}`); }
});

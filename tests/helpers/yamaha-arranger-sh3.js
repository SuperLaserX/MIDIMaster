// The checks of an arranger editor against the unit's own program in our SH-3 or SH-4 board (tools/yamaha/arranger_sh3_emu.mjs, arranger_sh4_emu.mjs), for
// every unit that the boards run: arrangerTests(def, unit, facts). Skipped without the image, which is not in git. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { paramRange, readParam, writeParam } from '../../js/core/model/memmap.js';

const board = async (n) => { const tool = new URL(`../../tools/yamaha/arranger_${n}_emu.mjs`, import.meta.url); return existsSync(tool) ? import(tool) : null; }, SH3 = await board('sh3'), SH4 = await board('sh4');
const list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

/** facts: { identity: its answer, blocks: how many insertion blocks, held: how many it answers for (the ones past blocks take no part), types: how many effect types the four kinds of blocks have together, harmonies: how many harmony types,
 *  unlike: { page: the labels that XG On leaves as the panel has them }, leds: the number of the lamp of Right 1, Right 2, Left (null: a part that is always on; no list: a unit without lamps, see at.parts),
 *  at: where the program keeps what the messages set: { organ, tempo (microseconds), chord, pitch, pitchPart, harmony, octave, parts: [addresses] (127 for a part that is on), section: the number of the section that plays, depths: { label: address } },
 *  organSwap: true for a program that keeps the attack mode before the response, eqTaken: true for one that takes its master EQ, kits: two kits whose notes start with other values, kitStays: true for one whose kits all start alike } */
export function arrangerTests(def, unit, facts) {
  const E = SH4?.UNITS[unit] ? SH4 : SH3, opt = { skip: E?.haveArranger(unit) ? false : 'the flash image is not here' }, X = def._test.X, name = def._test.name ?? unit;
  const obj = (k) => def.objects.find((o) => o.key === k), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
  let u = null;
  const ask = (a) => { u.sent.length = 0; u.midiIn.push(0xf0, 0x43, 0x20, 0x4c, ...a, 0xf7); u.run(6e6, () => u.sent.at(-1) === 0xf7); const r = E.messages(u.sent).find((m) => m[2] === 0); return r ? r.slice(9, -2) : null; };
  /** One boot serves every test; each starts with XG On. */
  function open() {
    u ??= new E.Arranger(unit).boot();
    const send = (o, ms = 4) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m, ms); } };
    const request = async (m, match, get) => { u.sent.length = 0; u.midiIn.push(...m); let r; u.run(1.5e7, () => u.sent.at(-1) === 0xf7 && (r = E.messages(u.sent).map((x) => Uint8Array.from(x)).find((x) => match(x)))); if (!r) throw new Error(`no answer to ${hex(m)}`); return get(r); };
    const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
    u.talk(own('f0 43 10 4c 00 00 7e 00 f7'), 500);
    return { send, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
  }

  test(`${unit}: the unit names itself, and has the insertion blocks of the editor`, opt, () => {
    open(); assert.equal(hex(E.messages(u.talk(own('f0 7e 7f 06 01 f7'), 60))[0]), facts.identity); assert.equal(X.INSERTIONS, facts.blocks);
    const all = facts.held ?? facts.blocks; for (let i = 0; i <= all; i++) assert.equal(!!ask([3, i, 0]), i < all, `block ${i}`);
    for (let i = facts.blocks; i < all; i++) { u.talk([0xf0, 0x43, 0x10, 0x4c, 3, i, 0x0c, 0, 0xf7], 20); assert.equal(ask([3, i, 0])[12], 127, `block ${i} takes no part`); }
  });

  test(`${unit}: after XG On the pages are as the editor shows them`, opt, async () => {
    const { read } = open();
    for (const k of ['system', 'parts']) { // the microphone keeps the settings of the panel; the values of the drum kits are in the ROM that is not there
      const real = await read(k), d = obj(k).init(), bad = obj(k).params.filter((p) => !{ ...p, ...p.dynamic?.(d, ctx) }.hidden && !((k === 'parts' && p.label === 'Volume') || facts.unlike?.[k]?.test(p.label)) && readParam(real, p) !== readParam(d, p));
      assert.deepEqual(bad.slice(0, 8).map((p) => `${k} ${p.section ?? ''} ${p.label}: ${readParam(real, p)}, not ${readParam(d, p)}`), []);
    }
  });

  test(`${unit}: every setting sent live reads back`, opt, async () => {
    const { send, read } = open(); let count = 0;
    for (const [k, seeds] of [['system', [5, 40]], ['effects', [3, 50]], ['mic', [4]], ['parts', [7]], ['drums', [9]]]) for (const seed of seeds) {
      const o = obj(k), d = Uint8Array.from(await read(k));
      for (const [i, p] of o.params.entries()) {
        const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || s.readOnly || p.section === 'eq' || p.relayout || p.kind || /Type$|Part Mode|Panel voice|Bank|Voice|Harmony Mode/.test(p.label)) continue;
        const r = paramRange(s), v = p.label === 'Key Assign' ? (i + seed) & 1 : s.options ? s.options[(i + seed) % s.options.length][0] : r.min + ((i * 13 + seed) % (r.max - r.min + 1));
        writeParam(d, s, v); send(o.sendParam(p, v, d, ctx), 2); count++;
      }
      const real = await read(k); // the unit scales the part volumes that it reports
      if (k === 'parts') for (const p of o.params) if (p.label === 'Volume') { assert.ok(readParam(real, p) <= readParam(d, p)); writeParam(d, p, readParam(real, p)); }
      same(real, d, `${k} ${seed}`);
    }
    assert.ok(count > 3000, String(count));
  });

  test(`${unit}: the unit ${facts.eqTaken ? 'takes' : 'keeps'} its master EQ ${facts.eqTaken ? 'over' : 'against'} MIDI, as the editor says`, opt, async () => {
    const { send, read } = open(), was = await read('effects'), o = obj('effects'), p = o.params.find((x) => x.section === 'eq' && /Gain/.test(x.label)), d = Uint8Array.from(was);
    writeParam(d, p, readParam(was, p) === 70 ? 71 : 70); send(o.sendParam(p, readParam(d, p), d, ctx), 20);
    if (facts.eqTaken) { assert.equal(readParam(await read('effects'), p), readParam(d, p)); assert.doesNotMatch(o.note, /master EQ/); return; }
    assert.equal(readParam(await read('effects'), p), readParam(was, p)); assert.match(o.note, /master EQ/);
  });

  test(`${unit}: every effect type is kept, and starts with the values the editor knows`, opt, () => {
    open(); const o = obj('effects'); let all = 0;
    for (const p of o.params.filter((x) => x.kind === 'fxType' || x.kind === 'insType').filter((x, i) => i < 4)) {
      const [hi, mid, lo] = p.addr, ins = p.kind === 'insType', wide = lo === 0x40;
      for (const [v, label] of p.options) {
        u.talk([0xf0, 0x43, 0x10, 0x4c, ...p.addr, v >> 7, v & 127, 0xf7], 12); const r = ask(p.addr), what = `${p.section} ${label}`; assert.deepEqual(r.slice(0, 2), [v >> 7, v & 127], what); all++;
        const w = ins ? ask([hi, mid, 0x30]) : wide ? r.slice(2) : null, first = w ? Array.from({ length: 10 }, (_, k) => w[2 * k] * 128 + w[2 * k + 1]) : r.slice(2, 12), raw = [...first, ...ask([hi, mid, ins ? 0x20 : wide ? 0x70 : lo + 0x10])];
        const d = o.init(); writeParam(d, p, v); p.after(d, v);
        for (const q of o.params.filter((x) => x.section === p.section && x !== p && x.dynamic && /parameter \d+$/.test(x.label))) { const n = Number(/ (\d+)$/.exec(q.label)[1]) - 1, s = { ...q, ...q.dynamic(d) }; if (!s.hidden && n < 16) assert.equal(readParam(d, q), raw[n], `${what}: ${s.label}`); }
      }
    }
    assert.equal(all, facts.types);
  });

  test(`${unit}: the harmony types are kept`, opt, () => {
    open(); const type = obj('mic').params.find((p) => p.kind === 'harmonyType'); assert.equal(type.options.length, facts.harmonies);
    for (const [v, label] of type.options) { u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, 0, v >> 7, v & 127, 0xf7], 12); assert.deepEqual(ask([4, 0, 0]).slice(0, 2), [v >> 7, v & 127], label); }
  });

  test(`${unit}: the program takes the messages of the pages Organ Flutes and Panel`, opt, () => {
    const { send } = open(), at = (a, n = 1) => Array.from({ length: n }, (_, i) => u.r8(a + i)), F = facts.at;
    const set = (k, label, v, d = obj(k).init()) => { const p = obj(k).params.find((x) => x.label === label); assert.ok(p, label); writeParam(d, p, v); send(p.send ? p.send(v, ctx, d) : obj(k).sendParam(p, v, d, ctx), 150); };
    const organ = obj('voices').params.filter((p) => p.section === 'c0' && p.organ !== undefined);
    for (const s of [0, 3]) { const d = obj('voices').init(); organ.forEach((p, i) => writeParam(d, p, p.max - ((i + s) % (p.max - p.min + 1)))); send(obj('voices').sendParam(organ[0], 0, d, ctx), 150); const kept = Array.from(d.slice(1, 18)); kept[16]--; if (facts.organSwap) kept.splice(13, 2, kept[14], kept[13]); assert.deepEqual(at(F.organ, 17), kept, 'Organ Flutes'); }
    for (const [label, a] of Object.entries(F.depths ?? {})) for (const v of [64, 9]) { set('voices', label, v); assert.equal(at(a)[0], v, label); }
    for (const v of [1, 0]) { set('panel', 'Pitch to Note', v); assert.equal(at(F.pitch)[0], v); } for (const v of [2, 1]) { set('panel', 'Pitch to Note Part', v); assert.equal(at(F.pitchPart)[0], v); set('panel', 'Harmony Part', v); assert.equal(at(F.harmony)[0], v); }
    for (const v of [60, 200]) { set('panel', 'Tempo', v); assert.equal(at(F.tempo, 4).reduce((n, x) => n * 256 + x, 0), Math.round(6e7 / v), 'tempo'); }
    for (const [root, type] of [[0x34, 8], [0x31, 0]]) { const c = obj('panel').init(); writeParam(c, obj('panel').params.find((x) => x.label === 'Chord Type'), type); set('panel', 'Chord Root', root, c); assert.deepEqual(at(F.chord, 2), [root, type]); }
    const octaves = (i, part) => { for (const v of [0x3e, 0x42, 0x40]) { set('panel', `${part} Octave`, v); assert.equal(at(F.octave + i)[0], ((v - 0x40) * 12) & 255, `${part} ${v}`); } };
    for (const [i, [part]] of [['Right 1'], ['Right 2'], ['Left']].entries()) {
      if (F.parts) for (const v of [127, 0, 127]) { set('panel', part, v); assert.equal(at(F.parts[i])[0], v, part); }
      const lamp = facts.leds?.[i]; if (lamp === undefined) { octaves(i, part); continue; } if (lamp === null) assert.ok(!obj('panel').params.some((p) => p.label === part)); else for (const v of [127, 0]) set('panel', part, v);
      if (lamp !== null) for (const v of [127, 0]) {
        u.panel.length = 0; if (u.i2c) u.i2c.log.length = 0; set('panel', part, v); const p = u.i2c ? u.i2c.log.map(hex).join(' ') : u.panel.map(([r, x]) => (r ? 'c' : '') + x.toString(16)).join(' ');
        assert.match(p, new RegExp(u.i2c ? `301070${lamp}${v ? 'ff' : '00'}` : `30 70 ${lamp} c1 30 70 ${lamp} c${v ? 'ff' : '0'}`), `the lamp of ${part}`);
      }
      octaves(i, part);
    }
  });
  // ---- a unit whose voices and styles are here plays a style
  const notes = () => { const out = []; let st = 0, d = []; for (const b of u.sent) { if (b >= 0xf8) continue; if (b & 0x80) { st = b; d = []; continue; } d.push(b); if (d.length === ((st & 0xe0) === 0xc0 ? 1 : 2)) { if ((st & 0xf0) === 0x90 && d[1]) out.push(`${st & 15}/${d[0]}`); d = []; } } return out; };
  if (facts.at.section) test(`${unit}: a style plays the sections of the page Panel, at its tempo and chord`, opt, () => {
    const { send } = open(), panel = obj('panel'), P = (label) => panel.params.find((p) => p.label === label), own7e = (label, v, ms) => { const p = P(label), d = panel.init(); writeParam(d, p, v); send(p.send(v, ctx, d), ms); };
    const NUMBER = (v) => (v < 4 ? 8 + v : v < 12 ? v - 8 : v < 24 ? v - 12 : v === 24 ? 16 : v - 20), heard = new Map(); // the program's own numbers: Main 0-3, Fill In 4-7, Intro 8-A, Ending C-E, Break 10h
    own7e('Chord Root', 0x31, 50);
    for (const [v, label] of P('Section').options) {
      if (v === 127) continue;
      own7e('Section', v, 150); u.talk(own('f0 43 60 7a f7'), 2500); assert.equal(u.r8(facts.at.section), NUMBER(v), label); heard.set(label, notes().join(' ')); u.talk(own('f0 43 60 7d f7'), 400);
    }
    const main = ['A', 'B', 'C', 'D'].map((l) => heard.get(`Main ${l}`)); assert.equal(new Set(main).size, 4); assert.ok(main.every((x) => x.split(' ').length > 8), main.join('; '));
    const speed = [60, 200].map((bpm) => { own7e('Section', 8, 100); own7e('Tempo', bpm, 100); u.talk(own('f0 43 60 7a f7'), 4000); const n = notes().length; u.talk(own('f0 43 60 7d f7'), 400); return n; }); assert.ok(speed[1] > 2 * speed[0], speed.join(' '));
    own7e('Tempo', 120, 50);
  });

  if (facts.kits || facts.kitStays) test(`${unit}: the drum setup shows the values that the unit's kits start with`, opt, async () => {
    const { send, read } = open(), kit = async ([m, p]) => { send([0xb9, 0, m, 0x20, 0, 0xc9, p], 300); return read('drums'); };
    if (facts.kitStays) { const first = await read('drums'); same(first, obj('drums').init(), 'drums'); same(await kit([127, 24]), first, 'another kit'); return; }
    const [a, b] = [await kit(facts.kits[0]), await kit(facts.kits[1])]; assert.ok(a.filter((x, i) => x !== b[i]).length > 8);
    for (const note of [36, 42]) assert.deepEqual(ask([0x30, note, 0]), Array.from(b.slice((note - 13) * 16, (note - 12) * 16)), `note ${note}`);
  });
}

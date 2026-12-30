// The PSR-9000 editor against the programs of the unit's two CPUs in SH-2 interpreters: tools/yamaha/psr9000_emu.mjs (skipped without the images, which are not
// in git). The voice ROM of the sound CPU is missing: the start values of a part of the effect types come from it. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-psr-9000.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const tool = new URL('../tools/yamaha/psr9000_emu.mjs', import.meta.url), E = existsSync(tool) ? await import(tool) : null;
const opt = { skip: E?.havePsr9000() ? false : 'the flash image is not here' };
const obj = (k) => def.objects.find((o) => o.key === k), list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
const hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const XG_ON = own('f0 43 10 4c 00 00 7e 00 f7');

/** The emulated unit behind the editor's own functions. One boot serves every test; each starts with XG On. */
let unit = null;
function open() {
  const u = (unit ??= new E.Psr9000().boot()), send = (o, ms = 2) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m, ms); } };
  const request = async (m, match, get) => { u.talk(m, 0); for (let i = 0; i < 80; i++) { for (const r of E.messages(u.midiOut)) if (match(Uint8Array.from(r))) return get(Uint8Array.from(r)); u.ms(2); } throw new Error(`no answer to ${hex(m)}`); };
  const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
  u.talk(XG_ON, 500);
  return { u, send, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
}
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

test('PSR-9000: the unit names itself', opt, () => {
  const { u } = open();
  assert.equal(hex(E.messages(u.talk(own('f0 7e 7f 06 01 f7'), 60))[0]), 'f07e7f06024300445f1430000001f7');
  assert.equal(String.fromCharCode(...E.messages(u.talk(own('f0 43 20 4c 01 00 00 f7'), 60))[0].slice(9, 17)), 'PSR-9000');
});

/** The types of the insertion blocks at the start are what the panel chose last: all to a type whose values the program has. */
function insertions(send) { const o = obj('effects'), d = o.init(); for (const p of o.params.filter((x) => x.kind === 'insType')) { writeParam(d, p, 73 * 128); send(list(o.sendParam(p, 73 * 128, d, ctx))[0], 30); } }

test('PSR-9000: after XG On the pages are as the editor shows them', opt, async () => {
  const { u, send, read } = open(); insertions(send);
  same(await read('system'), obj('system').init(), 'system');
  const parts = await read('parts'), d = obj('parts').init();
  // not known in the emulator: the unit scales the volumes it reports, and its voices, which set the modulation, are missing
  for (const p of obj('parts').params) if (/^Volume$|^Modulation Wheel PMod/.test(p.label)) writeParam(d, p, readParam(parts, p));
  same(parts, d, 'parts');
  const real = await read('effects'), e = obj('effects').init();
  for (const p of obj('effects').params.filter((x) => /^(reverb|chorus|variation)$/.test(x.section))) { const x = { ...p, ...p.dynamic?.(real, ctx) }; if (!x.hidden && !/^(Dry\/Wet|Density)$/.test(x.label)) assert.equal(readParam(real, p), readParam(e, p), `${p.section} ${x.label}`); }
  assert.equal(u.talk(own('f0 43 20 4c 08 00 00 f7'), 40).length > 40, true);
});

/** The unit's own Master EQ page holds the master EQ: one byte that the program sets when it starts. Without it the messages act. */
const EQ_LOCK = 0x114d22d;
test('PSR-9000: the unit keeps its master EQ against MIDI, as the editor says', opt, async () => {
  const { u, send, read } = open(), was = await read('effects'), o = obj('effects'), p = o.params.find((x) => x.section === 'eq' && /Gain/.test(x.label)), d = Uint8Array.from(was);
  assert.equal(u.main.r8(EQ_LOCK), 0x7f); writeParam(d, p, readParam(was, p) === 70 ? 71 : 70); send(o.sendParam(p, readParam(d, p), d, ctx), 20);
  assert.equal(readParam(await read('effects'), p), readParam(was, p)); assert.match(o.note, /master EQ/i);
});

test('PSR-9000: every setting sent live reads back', opt, async () => {
  const { u, send, read } = open(); let count = 0; insertions(send); u.main.w8(EQ_LOCK, 0);
  for (const [k, seeds] of [['system', [5, 40]], ['effects', [3, 50]], ['mic', [4, 21]], ['parts', [7, 61]], ['drums', [9]]]) for (const seed of seeds) {
    const o = obj(k), d = Uint8Array.from(await read(k));
    for (const [i, p] of o.params.entries()) {
      const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || s.readOnly || p.relayout || p.kind || /Type$|Part Mode|Panel voice|Bank|Voice|Harmony Mode/.test(p.label)) continue;
      const r = paramRange(s), v = p.label === 'Key Assign' ? (i + seed) & 1 : s.options ? s.options[(i + seed) % s.options.length][0] : r.min + ((i * 13 + seed) % (r.max - r.min + 1));
      writeParam(d, s, v); send(o.sendParam(p, v, d, ctx)); count++;
    }
    const real = await read(k); if (k === 'parts') for (const p of o.params) if (p.label === 'Volume') { assert.ok(readParam(real, p) <= readParam(d, p)); writeParam(d, p, readParam(real, p)); }
    if (k === 'effects') for (const p of o.params) if (/^(reverb|chorus)$/.test(p.section) && { ...p, ...p.dynamic?.(real, ctx) }.label === 'Dry/Wet') writeParam(d, p, readParam(real, p)); // no use there: the unit keeps 0
    same(real, d, `${k} ${seed}`);
  }
  u.main.w8(EQ_LOCK, 0x7f); assert.ok(count > 4000, String(count));
});

/** The tempo effects read a table of the missing ROM without an end, so they are left out here. */
const TEMPO = [21, 22, 100, 101, 102, 103];
test('PSR-9000: every effect type is kept, and starts with the values the editor knows', opt, () => {
  const { u } = open(), o = obj('effects'), get = (a) => E.messages(u.talk([0xf0, 0x43, 0x20, 0x4c, ...a, 0xf7], 25)).find((m) => m[2] === 0).slice(9, -2); let known = 0, all = 0;
  for (const p of o.params.filter((x) => x.kind === 'fxType' || x.kind === 'insType').filter((x, i) => i < 4 || i === 7)) {
    const [hi, mid, lo] = p.addr, size = { 0: 14, 0x20: 15, 0x40: 33 }[lo], ins = p.kind === 'insType';
    for (const [v, name] of p.options) {
      if (TEMPO.includes(v >> 7)) continue;
      u.talk([0xf0, 0x43, 0x10, 0x4c, ...p.addr, v >> 7, v & 127, 0xf7], 25); const r = get(p.addr), what = `${p.section} ${name}`; assert.deepEqual(r.slice(0, 2), [v >> 7, v & 127], what); all++;
      if (r.length !== (ins ? 18 : size)) continue; // FFh: a value of the missing ROM
      const w = ins ? get([hi, mid, 0x30]) : lo === 0x40 ? r.slice(2) : null;
      if (w && w.length < 20) continue;
      const d = o.init(); writeParam(d, p, v); p.after(d, v); known++;
      const more = get([hi, mid, ins ? 0x20 : lo === 0x40 ? 0x70 : lo + 0x10]), first = w ? Array.from({ length: 10 }, (_, k) => w[2 * k] * 128 + w[2 * k + 1]) : r.slice(2, 12), raw = [...first, ...more];
      for (const q of o.params.filter((x) => x.section === p.section && x !== p && x.dynamic)) { const s = { ...q, ...q.dynamic(d) }, n = Number(/ (\d+)$/.exec(q.label)?.[1]) - 1; if (s.hidden || !(n >= 0 && n < 16) || !/parameter \d+$/.test(q.label)) continue; const got = first.every((x) => x < 128) || n >= 10 || w ? raw[n] : r[2 + n]; assert.equal(readParam(d, q), got, `${what}: ${s.label}`); }
    }
  }
  assert.ok(known > 220 && all > 400, `${known} ${all}`);
});

test('PSR-9000: the harmony types are kept, and the voices of the lists are in the unit', opt, () => {
  const { u } = open(), X = def._test.X, rom = u.main.rom, all = new Set(), type = obj('mic').params.find((p) => p.kind === 'harmonyType');
  for (let i = 0; i < 829; i++) { const [a, b, c] = rom.subarray(0x35a710 + i * 70 + 0x29); all.add(`${a}/${b}/${c}`); }
  for (const [v, name] of X.PANEL_OPTIONS) assert.ok(all.has(`${v >> 14}/${(v >> 7) & 127}/${v & 127}`), name);
  assert.ok(X.PANEL_OPTIONS.length > 340); assert.equal(type.options.length, 60);
  for (const [v, name] of type.options) { u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, 0, v >> 7, v & 127, 0xf7], 25); assert.equal(hex(E.messages(u.talk(own('f0 43 30 4c 04 00 00 f7'), 25))[0].slice(7, 9)), hex([v >> 7, v & 127]), name); }
});

test('PSR-9000: the unit takes its own messages of the pages Organ Flutes and Panel', opt, () => {
  const { u, send } = open(), r = (a, n = 1) => Array.from({ length: n }, (_, i) => u.main.r8(a + i));
  const set = (k, label, v, d = obj(k).init()) => { const p = obj(k).params.find((x) => x.label === label); assert.ok(p, label); writeParam(d, p, v); send(p.send ? p.send(v, ctx, d) : obj(k).sendParam(p, v, d, ctx), 100); };
  const organ = obj('voices').params.filter((p) => p.section === 'c0' && p.organ !== undefined), d = obj('voices').init();
  organ.forEach((p, i) => writeParam(d, p, p.max - (i % (p.max + 1)))); send(obj('voices').sendParam(organ[0], 0, d, ctx), 100);
  const kept = Array.from(d.slice(1, 18)); kept[16] = kept[16] ? kept[16] - 1 : 7; // the volume: 0 is the full level, then 1-8
  assert.deepEqual(r(0x114d278, 17), kept); assert.deepEqual(Array.from({ length: 17 }, (_, i) => u.sub.r8(0x10d9b34 + i)), kept);
  for (const v of [127, 0]) { set('voices', 'Glide', v); assert.equal(r(0x114ce95)[0], v); set('voices', 'Volume, Expression, Pan', v); assert.equal(r(0x114ce99)[0], v ? 1 : 0); }
  for (const v of [60, 200]) { set('panel', 'Tempo', v); const t = Math.round(60000000 / v); assert.deepEqual(r(0x114c348, 4), [t >> 21, (t >> 14) & 127, (t >> 7) & 127, t & 127]); }
  for (const [root, type] of [[0x34, 8], [0x31, 0]]) { const c = obj('panel').init(); writeParam(c, obj('panel').params.find((x) => x.label === 'Chord Type'), type); set('panel', 'Chord Root', root, c); assert.deepEqual(r(0x10f3108, 2), [root, type]); }
  for (const v of [3, 2]) { set('panel', 'Clock', v); assert.equal(r(0x1118ed8)[0], v - 2); }
  for (const v of [1, 0]) { set('panel', 'Pitch to Note', v); assert.equal(r(0x114d1c5)[0], v); } for (const v of [2, 1]) { set('panel', 'Pitch to Note Part', v); assert.equal(r(0x114d1c6)[0], v); set('panel', 'Harmony Part', v); assert.equal(r(0x114d1c4)[0], v); }
  const section = [10, 8, 10, 8].map((v) => { set('panel', 'Section', v); return r(0x10f3af8)[0]; }); assert.deepEqual(section.slice(0, 2), section.slice(2)); assert.notEqual(section[0], section[1]);
});

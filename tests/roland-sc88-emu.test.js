// Roland SC-88 and SC-88VL: the editors against the units' own OS, run whole in tools/roland/gs88/machine.mjs (program ROM,
// buttons, display; the sub CPU, whose ROM is not dumped, is a stand-in). Every message the editor sends goes in at MIDI IN
// and the unit's memory is compared with the demo unit's and with the editor's data; tone and kit names and values are read
// from its display. Skipped when the ROMs or the tools are not here.
//   node --test tests/roland-sc88-emu.test.js          OS 1.04, some parts and notes (about two minutes)
//   SC88_UNIT=sc88_102 | sc88vl_104 | all              another OS;  SC88_FULL=1: every tone name

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { existsSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { dt1, rq1 } from '../js/core/midi/roland.js';
import { gather, RAM_SIZE } from '../js/devices/defs/roland-sc88-common.js';
import { TONES } from '../js/devices/defs/roland-sc88-data.js';

const TOOL = new URL('../tools/roland/gs88/machine.mjs', import.meta.url), ROMS = new URL('../re/roland/gs88/rom/', import.meta.url);
const WANT = process.env.SC88_UNIT ?? 'sc88_104', FULL = !!process.env.SC88_FULL;
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex');
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const MAPS = [0x9c8, 0xf84, 0x1ec8, 0x2484];
/** Not compared: panel state (02-1F), the drum maps' pointers and the bytes between them. */
const aside = (a) => (a >= 2 && a < 0x20) || MAPS.some((b) => (a >= b && a < b + 0x180) || (a >= b + 0x58c && a < b + 0x590) || a === b + 0x591 || (a >= b + 0x593 && a < b + 0x5bc));
const dt = (a, d) => dt1([0x42], 0x10, a, d);

/** The app's own client; `answer(bytes)` gives the unit's reply messages. */
const clientOf = (answer) => {
  let hear = () => {};
  return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); setImmediate(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
};

for (const id of ['sc88_104', 'sc88_102', 'sc88vl_104'].filter((x) => WANT === 'all' || WANT === x)) {
  const opts = existsSync(TOOL) && existsSync(new URL(`${id}.bin`, ROMS)) ? {} : { skip: `the ${id} ROM or tools/ is not here` };
  test(id, opts, async (t) => {
    const { powered } = await import(TOOL), vl = id.includes('vl');
    const { default: def, SC } = await import(`../js/devices/defs/roland-${vl ? 'sc88vl' : 'sc88'}.js`);
    const obj = (key) => def.objects.find((o) => o.key === key);
    const u = powered(id), sim = def.simulate(), mem = sim.state.gs, ram = () => u.ram.subarray(0x8000, 0x8000 + RAM_SIZE);
    const off = () => { const a = ram(), out = []; for (let i = 0; i < RAM_SIZE; i++) if (a[i] !== mem.ram[i] && !aside(i)) out.push(`${i.toString(16)}: unit ${a[i].toString(16)}, demo ${mem.ram[i].toString(16)}`); return out; };
    const settle = (what) => { for (let n = 0; n < 20 && off().length; n++) u.run(200000); const o = off(); assert.equal(o.length, 0, `${what}: ${o.length} bytes, ${o.slice(0, 5).join('; ')}`); };
    const send = (raw, after = 200000) => { u.midi(Array.from(raw), { after }); sim.handle(u8(raw)); };
    const packets = () => { const out = []; let c = null; for (const b of u.out) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { out.push(u8(c)); c = null; } } return out; };
    const ask = (raw) => { u.out = []; u.midi(Array.from(raw), { after: 300000 }); for (let n = -1, still = 0; still < 3;) { still = u.out.length === n ? still + 1 : 0; n = u.out.length; u.run(200000); } return packets(); };
    const client = clientOf(ask);
    const api = { g: { client, objectData: {} }, ctx };
    const data = (key) => (key === 'gsUserTone' ? Uint8Array.from({ length: 11 }, (_, i) => mem.ram[0x2a40 + (SC.cur.tone >> 7) * 0x580 + i * 128 + (SC.cur.tone & 127)]) : gather(mem.ram, key));
    let seed = 11; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;

    await t.test('GS reset: the starting values', () => { send(SC.reset(ctx), 6e6); settle('GS reset'); for (const o of def.objects.slice(0, 3)) assert.equal(hex(data(o.key)), hex(o.init()), o.key); });

    await t.test('every setting: only its own bytes, held at its limits', () => {
      const some = {
        gsParts: (p) => ['a0', 'a1', 'b5'].includes(p.section), gsDrums: (p) => [0, 36, 127].includes(p.note), gsUserKits: (p) => [0, 36, 127].includes(p.note), gsSystem: (p) => p.section === 'A', gsUserTone: () => true,
      };
      for (const o of def.objects) for (const p of o.params) {
        if (p.readOnly || !some[o.key](p)) continue;
        const q = p.dynamic ? { ...p, ...p.dynamic(data(o.key), ctx) } : p;
        const values = q.options ? [q.options[0][0], q.options.at(-1)[0], q.options[rnd(q.options.length)][0]] : [q.min, q.max, q.min + rnd(q.max - q.min + 1)];
        for (const v of values) {
          const d = data(o.key), what = `${o.key} ${p.section ?? ''} ${p.label} = ${v}`;
          writeParam(d, p, v);
          for (const m of list(o.sendParam(p, v, d, ctx))) send(m);
          p.after?.(d, v, ctx);
          settle(what);
          assert.equal(hex(data(o.key)), hex(d), `${what}: the editor's own copy`);
        }
        if (p.ad && !p.options && !p.sendAt) for (const v of [0, 127]) { send(dt(p.ad, [v])); settle(`${o.key} ${p.label}: ${v} sent`); }
      }
    });

    await t.test('names', () => {
      for (const o of def.objects) for (const f of [o.nameField ?? []].flat()) {
        if (f.label === 'Name of B') continue;
        const d = f.set(data(o.key), 'A name ~{}|'); send(f.send(d, ctx)); settle(f.label ?? o.key);
        assert.equal(f.get(data(o.key)), 'A name ~{}|');
      }
    });

    await t.test('kits, tone maps, part modes', () => {
      send(SC.reset(ctx), 6e6); settle('GS reset');
      const S = (what, a, d) => { send(dt(a, d)); settle(what); };
      S('A10 kit 9', [0x40, 0x10, 0], [0, 8]);
      S('A1 joins Drum 1', [0x40, 0x11, 0x15], [1]);
      S('A1 kit 25 for both', [0x40, 0x11, 0], [0, 24]);
      S('a kit there is not', [0x40, 0x10, 0], [0, 3]);
      S('A2 alone on Drum 2', [0x40, 0x12, 0x15], [2]);
      S('A2 user drum set 1', [0x40, 0x12, 0], [0, 64]);
      S('A10 SC-55 map, waits for a tone', [0x40, 0x40, 0], [1]);
      S('A10 SC-55 kit', [0x40, 0x10, 0], [0, 0]);
      S('no user set in the SC-55 map', [0x40, 0x10, 0], [0, 65]);
      S('A1 normal', [0x40, 0x11, 0x15], [0]);
      S('B10 on input A', [0, 1, 0x10], [0]);
      S('B10 kit on A Drum 1', [0x50, 0x10, 0], [0, 16]);
      S('user instrument', [0x40, 0x13, 0], [64, 5]);
      S('another tone', [0x40, 0x13, 0], [0, 5]);
      S('a delay send, then a kit', [0x41, 0x09, 36], [90]);
      S('kit after a delay send', [0x40, 0x10, 0], [0, 40]);
      if (id === 'sc88_102') return; // 1.02 loses the kit numbers of a user set that is copied
      for (const [m, s] of [[0, 0], [1, 1], [2, 0], [3, 1]]) { send(SC.copyMap(m, s, ctx), 600000); settle(`map ${m} into user set ${s + 1}`); }
    });

    await t.test('whole sends and reads', async () => {
      send(SC.reset(ctx), 6e6);
      for (const key of ['gsUserKits', 'gsDrums', 'gsSystem', 'gsParts', 'gsUserTone']) {
        const o = obj(key), d = data(key);
        for (const p of o.params) {
          if (p.readOnly || /^(Tone|Tone map|Default map|Part mode|MIDI input|From)/.test(p.label) || (p.section === 'B' && key === 'gsSystem')) continue;
          const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p;
          const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
          writeParam(d, p, v); if (key === 'gsDrums') p.after?.(d, v, ctx);
        }
        if (key === 'gsParts') for (let b = 1; b < 16; b++) { d[SC.P(0, b) + 1] = 3 * b; d[SC.X(0, b)] = 1 + (b & 1); d[SC.PORT + 16 + b] = b & 1; }
        for (const m of o.sendAll.build(d, ctx)) send(m, 400000); // 40 ms apart, as def.minGap
        settle(`whole ${key}`);
        assert.equal(hex(data(key)), hex(d), key);
        assert.equal(hex(await o.fetch(api)), hex(d), `${key} read`);
      }
      assert.equal(u.dropped, 0);
      for (const s of def.fullDump) {
        const raw = s.bytes(ctx), got = ask(raw);
        assert.equal(got.filter((m) => s.accept(m)).length, s.expect, s.label);
        assert.deepEqual(got.map(hex), sim.handle(u8(raw)).map(hex), s.label);
      }
    });

    await t.test('the two system modes', async () => {
      send(dt([0x40, 0x41, 1], [1])); send(dt([0x40, 0x11, 0], [0, 4])); settle('default map');
      send(SC.reset(ctx), 6e6); settle('a GS reset keeps the default map');
      send(dt([0x50, 0, 4], [33])); settle('B is not taken in single mode');
      send(SC.modeMessage(1, ctx), 7e6); settle('double');
      for (const p of obj('gsSystem').params) if (p.section === 'B' && !p.readOnly) { const d = data('gsSystem'), v = p.options ? p.options.at(-1)[0] : p.min + 3; for (const m of list(obj('gsSystem').sendParam(p, v, d, ctx))) send(m); settle(`B ${p.label}`); }
      assert.equal(hex(await obj('gsSystem').fetch(api)), hex(data('gsSystem')));
      send(SC.reset(ctx), 6e6); settle('GS reset of A');
      send(SC.modeMessage(0, ctx), 7e6); settle('single');
    });

    await t.test('who it is', () => {
      const [r] = ask(def.probe.bytes(ctx));
      assert.ok(def.probe.match(r), String.fromCharCode(...r));
      const reply = ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
      assert.deepEqual(reply.map(hex), vl ? [hex(sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])] : []);
    });

    await t.test('the display: tones, kits, values', () => {
      send(SC.reset(ctx), 6e6);
      // The OS redraws the line up to 240000 instructions after a button goes down: read it when it is done and holds still.
      const press = (b) => u.press(b, 120000, 300000), P = ['PART_L', 'PART_R'];
      const line = () => { let was = u.text(); for (let n = 0, still = 0; n < 40 && still < 4; n++) { u.run(20000); const now = u.text(); still = now === was ? still + 1 : 0; was = now; } return was.slice(3, 19); };
      send(dt([0x40, 0x41, 1], [2]));
      const show = (map, bank, pc) => { for (const x of [[[0x40, 0x41, 0], [map]], [[0x40, 0x11, 0], [bank, pc]]]) u.midi(Array.from(dt(...x)), { after: 200000 }); return line(); };
      for (const [i, tones] of TONES.entries()) for (const [pc, all] of tones.entries()) {
        if (!FULL && pc % 16) continue;
        for (const [bank, name] of all) { const s = show(i + 1, bank, pc); assert.ok(s.startsWith(String(pc + 1).padStart(3, '0')) && s.trimEnd().endsWith(name.trim()), `${i} ${bank} ${pc} ${name}: "${s}"`); }
      }
      assert.match(show(2, 9, 1), /No|---|\s{4}/); // a variation there is not: silent
      show(2, 0, 0);
      u.midi(Array.from(dt([0x40, 0x11, 0x15], [2])), { after: 1e6 });
      for (const k of SC.KITS.flat()) { const s = show(k.map, 0, k.pc); assert.ok(s.trimEnd().endsWith(k.name.trim()), `${k.name}: "${s}"`); }
      send(SC.reset(ctx), 6e6);
      // a value on its page, as the editor writes it
      const page = (name, way = 'EQ') => { for (let n = 0; n < 60 && !line().includes(name); n++) press(way); assert.ok(line().includes(name), name); };
      const number = (s) => s.replace(/ (?=\d)/g, '').replace(/^.*?:/, '').trim();
      const values = (key, name, from, vs, text = (s) => s, near = 0) => { const o = obj(key), p = o.params.find(from); page(name); for (const v of vs) { for (const m of list(o.sendParam(p, v, o.init(), ctx))) u.midi(Array.from(m), { after: 200000 }); press('EQ'); page(name, 'MAP'); const got = number(line()), want = text(formatParam(p, v)); assert.ok(got === want || (near && Math.abs(parseFloat(got) - parseFloat(want)) <= near), `${name} ${v}: "${line()}", editor ${want}`); } };
      const range = (a, b, s) => Array.from({ length: Math.floor((b - a) / s) + 1 }, (_, i) => a + i * s), A = (k) => (p) => p.key === `A_${k}`;
      press(P);
      values('gsParts', 'Fine Tune', (p) => p.module === 0 && p.block === 1 && p.a === 0x2a, [0, 1, 5, 64, 4096, 7000, 8110, 8192, 8197, 8274, 9000, 12345, 16383], (s) => s.replace(' cent', ''), 0.101); // the unit's own rounding differs in the last digit
      press(P); press('ALL'); press(P);
      values('gsSystem', 'M. Tune', A('tune'), [24, 500, 1024, 1500, 2024], (s) => s.replace(' Hz', ''));
      values('gsSystem', 'Dly Time C', A('dlyTime'), range(1, 115, 1), (s) => (s === '1 s' ? '1sec' : s.replace(' ms', 'm')));
      values('gsSystem', 'DlyTRatioL', A('dlyLeft'), range(1, 120, 1));
    });
  });
}

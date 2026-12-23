// Roland Sound Canvas, SC-55 generation: each editor against its unit's own OS, run whole in tools/roland/gs/machine.mjs
// (CPU ROM + program ROM, buttons, display, MIDI). Every message the editor sends goes in at the MIDI port and the unit's
// memory is compared; tone and kit names, numbers and texts are read from its display; the demo unit must keep and answer
// what the unit does. Skipped when the ROMs or the tools are not here.
//   SC_UNIT=sc155 node --test tests/roland-sc55-emu.test.js     one unit, or SC_UNIT=all;  SC_FULL=1: every part and
//   every drum note. Without SC_UNIT: the SCC-1 and the SCB-55. SC_PIECE=1/4 (with SC_FULL): a quarter of the parts,
//   drum notes and tune values, to run the pieces side by side.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { dt1, rq1 } from '../js/core/midi/roland.js';

const TOOL = new URL('../tools/roland/gs/machine.mjs', import.meta.url);
const ROMS = new URL('../re/roland/gs/rom/', import.meta.url);
const DEFS = { sc55: 'roland-sc55', sc155: 'roland-sc155', scc1a: 'roland-scc1', sc55mk2: 'roland-sc55mk2', sc50: 'roland-sc50', sc33: 'roland-sc33', scb55: 'roland-scb55' };
const DEFS_DIR = readdirSync(new URL('../js/devices/defs/', import.meta.url));
const FULL = !!process.env.SC_FULL;
const [PIECE, PIECES] = (process.env.SC_PIECE ?? '1/1').split('/').map(Number), mine = (i) => i % PIECES === PIECE - 1;
/** Without SC_UNIT only one unit of each generation runs, both without a display: about a minute instead of ten. */
const UNIT = process.env.SC_UNIT, QUICK = ['scc1a', 'scb55'];
const ctx = { deviceId: 0x10 };
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const hexOf = (raw) => Buffer.from(raw).toString('hex');
const chars = (s) => Array.from(s, (c) => c.charCodeAt(0));
const u8 = (x) => Uint8Array.from(x);

/** The unit's GS memory as the editor's three objects. */
const AREAS = {
  gsSystem: (m) => m.sram.slice(0, 72), gsParts: (m) => m.sram.slice(72, 72 + 1792),
  gsDrums: (m) => { const d = new Uint8Array(1816); for (const k of [0, 1]) d.set(m.sram.subarray(0x848 + k * 0x48c, 0x848 + k * 0x48c + 908), k * 908); return d; },
};
const KEYS = Object.keys(AREAS);
const SIM = { gsSystem: 'system', gsParts: 'parts', gsDrums: 'drums' };

for (const [id, defId] of Object.entries(DEFS)) {
  if (!['all', id].includes(UNIT) && (UNIT || !QUICK.includes(id))) continue;
  if (!DEFS_DIR.includes(`${defId}.js`)) continue;
  const here = existsSync(TOOL) && existsSync(new URL(`${id}_1.bin`, ROMS)) && existsSync(new URL(`${id}_2.bin`, ROMS));
  const opts = here ? {} : { skip: `the ${id} ROMs or tools/ are not here` };
  const panel = !['scc1a', 'scb55'].includes(id);

  test(id, opts, async (t) => {
    const { GS: Machine } = await import(TOOL);
    const { default: def, GS, SC } = await import(`../js/devices/defs/${defId}.js`);
    const obj = (key) => def.objects.find((o) => o.key === key);
    const m = new Machine(id).factory();
    const feed = (raw, after = 60000) => { m.out = []; m.midi(raw, after); return m; };
    /** The packets the unit answers. */
    const ask = (raw) => {
      feed(raw, 100000);
      const count = () => m.out.reduce((n, b) => n + (b < 0xf8 ? 1 : 0), 0);
      for (let n = -1, still = 0; still < 6;) { const c = count(); still = c === n ? still + 1 : 0; n = c; m.run(60000); }
      const out = []; let cur = null;
      for (const b of m.out) { if (b > 0xf7) continue; if (b === 0xf0) cur = []; cur?.push(b); if (b === 0xf7 && cur) { out.push(u8(cur)); cur = null; } }
      return out;
    };
    const client = { request: async (raw, { collect, complete }) => { for (const r of ask(raw)) collect({ raw: r }, r); if (!complete()) throw new Error('No reply'); } };
    const api = { g: { client, objectData: {} }, ctx };
    const same = (key, d, what) => { const x = AREAS[key](m); if (hexOf(x) !== hexOf(d)) assert.fail(`${key} ${what}: ${Array.from(x, (v, i) => (v === d[i] ? '' : `${i}: unit ${v} editor ${d[i]}`)).filter(Boolean).slice(0, 8).join(', ')}`); };
    const reset = () => { feed(GS.reset(ctx), 1500000); for (let i = 0; i < 60 && /Transmitting/.test(m.text()); i++) m.run(200000); };

    await t.test('GS reset gives the editor\'s starting values; the version reply is the probe\'s', () => {
      reset();
      for (const k of KEYS) same(k, obj(k).init(), 'after a GS reset');
      const r = ask(def.probe.bytes(ctx));
      assert.ok(r.length === 1 && def.probe.match(r[0]));
      assert.deepEqual(ask([0xf0, 0x7e, 0x10, 6, 1, 0xf7]), [], 'no identity reply');
    });

    await t.test('every setting lands where the editor keeps it, and nothing else changes', () => {
      reset();
      const blocks = FULL ? Array.from({ length: 16 }, (_, i) => i).filter(mine) : [0, 1, 10];
      let n = 0;
      const state = Object.fromEntries(KEYS.map((k) => [k, AREAS[k](m)]));
      for (const key of KEYS) {
        const o = obj(key);
        for (const p of o.params) {
          if (p.readOnly) continue;
          if (key === 'gsParts' && !blocks.includes(p.block)) continue;
          if (key === 'gsDrums' && (FULL ? !mine(p.note ?? 0) : (p.note * 5 + p.k) % 11)) continue;
          const all = (p.dynamic && p.options ? p.dynamic(AREAS[key](m), ctx) : p).options?.map(([v]) => v) ?? [p.min, (p.min + p.max) >> 1, p.max];
          for (const v of all.length <= 8 ? all : [all[0], all[all.length >> 1], all.at(-1)]) {
            const d = AREAS[key](m);
            if (p.group === 'Voice reserve' && p.key !== 'sys20') { feed(dt1([0x42], 0x10, [0x40, 1, 0x10], Array(16).fill(0))); d.fill(0, 0x18, 0x28); }
            const raws = list(o.sendParam(p, v, d, ctx));
            writeParam(d, p, v);
            p.after?.(d, v, ctx);
            for (const raw of raws) feed(raw, /Tone|Drum part/.test(p.label) ? 200000 : 40000);
            same(key, d, `${p.key} ${p.label} = ${v} (${raws.map(hexOf)})`);
            state[key] = d;
            if (key === 'gsParts' && /Tone|Drum part/.test(p.label)) state.gsDrums = AREAS.gsDrums(m);
            for (const k of KEYS) if (k !== key) same(k, state[k], `after ${key} ${p.key} = ${v}`);
            n++;
          }
        }
      }
      // out of range is held at the end of the range: the editor's ranges are the unit's
      for (const p of [...GS.SYSTEM, ...GS.PARTS.filter((x) => x.block === 1)]) {
        if (p.readOnly || !p.wire || p.wire.len !== 1 || p.key === 'b1_15') continue;
        for (const v of [0, 127]) {
          feed(dt1([0x42], 0x10, p.wire.addr, [v]), 60000);
          const d = AREAS[GS.SYSTEM.includes(p) ? 'gsSystem' : 'gsParts'](m), got = readParam(d, p);
          const lo = p.options ? p.options[0][0] : p.min, hi = p.options ? p.options.at(-1)[0] : p.max;
          assert.equal(got, Math.max(lo, Math.min(hi, v)), `${p.key} ${p.label}: ${v} sent`);
        }
      }
      assert.ok(n > 1000 / PIECES, String(n));
    });

    await t.test('whole sends at the editor\'s pace, whole reads and files', async () => {
      reset();
      let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
      for (const key of ['gsParts', 'gsDrums', 'gsSystem']) { // parts first: they load the kits
        const o = obj(key), d = o.init();
        for (const p of o.params) if (!p.readOnly && (p.group !== 'Voice reserve' || p.key === 'sys20') && p.label !== 'Drum part' && p.label !== 'Tone' && !/Macro/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
        [o.nameField ?? []].flat().forEach((f, i) => f.set(d, `Name ${i}`));
        if (key === 'gsParts') { d[112] = 0; d[113] = 48; }
        for (const raw of list(o.sendAll.build(d, ctx))) feed(raw, 65000); // 40 ms
        m.run(1500000);
        same(key, d, 'sent whole');
        assert.equal(hexOf(await o.fetch(api)), hexOf(d), `${key} read back`);
        assert.equal(hexOf(o.fromSyx(list(o.sendAll.build(d, ctx)).map(u8))), hexOf(d), `${key} from a file`);
      }
      for (const step of def.fullDump) if (!step.silentOk) assert.equal(ask(step.bytes(ctx)).filter((r) => step.accept(r)).length, step.expect, step.label);
    });

    await t.test('the demo unit keeps and answers what the unit does', () => {
      reset();
      const sim = def.simulate();
      if (id === 'sc33') sim.state.multi = true; // its Single mode: tests/roland-sc33-emu.test.js
      const both = (raw, wait = 60000) => { sim.handle(u8(raw)); feed(raw, wait); };
      const check = (what) => { for (const k of KEYS) same(k, sim.state.gs[SIM[k]], what); };
      const read = (addr, size) => { const raw = rq1([0x42], 0x10, addr, size); assert.deepEqual((sim.handle(u8(raw)) ?? []).map(hexOf), ask(raw).map(hexOf), hexOf(raw)); };
      const w = (addr, data) => dt1([0x42], 0x10, addr, data);
      const kitPcs = [0, 8, 25, 26, 48, 49, 60, 64, 127, 5];
      let s = 5; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
      for (let i = 0; i < 250; i++) { // tones and drum parts in any order
        const b = rnd(4), raw = rnd(3) ? w([0x40, 0x10 | b, 0], [rnd(4) ? 0 : 8, kitPcs[rnd(10)]]) : w([0x40, 0x10 | b, 0x15], [rnd(3)]);
        both(raw, 220000); check(`${i}: ${hexOf(raw)}`);
      }
      // several settings in one message, sizes that do not fit, a reset value that is none
      const seq = (n, f) => Array.from({ length: n }, (_, i) => (f + i * 3) & 127);
      for (const [a, d] of [[[0x40, 1, 0x33], seq(12, 17)], [[0x40, 1, 0x36], [9, 3, 3, 3]], [[0x40, 1, 0x37], [9, 3]], [[0x40, 1, 0x20], [3, 1, 2]], [[0x40, 1, 0], chars('Sixteen letters!')], [[0x40, 1, 0], seq(18, 40)],
        [[0x40, 1, 0x10], [...Array(12).fill(2), 0, 0, 0, 0]], [[0x40, 1, 0x10], Array(16).fill(2)], [[0x40, 0, 0], [0, 4, 4, 1]], [[0x40, 0, 0], [0, 0, 0, 1]], [[0x40, 0, 0], [0, 4, 4, 1, 77]],
        [[0x40, 0x11, 0x16], [0x41, 8, 1]], [[0x40, 0x11, 0x17], [7, 3]], [[0x40, 0x11, 0x1e], seq(12, 100)], [[0x40, 0x11, 0x36], seq(6, 33)], [[0x40, 0x11, 2], [3, 0, 0, 0, 1]], [[0x40, 0x11, 0x40], seq(12, 40)], [[0x40, 0x11, 0x40], seq(14, 40)],
        [[0x40, 0x21, 8], seq(12, 49)], [[0x40, 0x11, 0], [8, 4, 3, 0]], [[0x40, 0x11, 0x15], [0, 0x42]], [[0x41, 1, 126], seq(5, 17)], [[0x41, 0x18, 126], [1, 0]], [[0x41, 0, 0], chars('Kit name abc')], [[0x40, 0, 0x7f], [5]], [[0x40, 0, 0x7f], [0x7f]],
        [[0x48, 1, 0x10], [0, 8, 0, 4]], [[0x49, 1, 0x7c], [1, 2, 3, 4]], [[0x49, 0x0e, 0], seq(24, 0).map((x) => x & 15)], [[0x4a, 0, 0], [1]], [[0x40, 0x11, 0x2f], [1]]]) { if (id === 'sc33' && d[0] === 0x7f && a[2] === 0x7f) continue; both(w(a, d), 220000); check(hexOf([...a, ...d])); } // 7F: the SC-33 leaves Multi mode
      for (const p of [...GS.SYSTEM, ...GS.PARTS.filter((x) => x.block === 1), ...GS.DRUMS.filter((x) => x.note === 40)]) if (p.wire) read(p.wire.addr, p.wire.len);
      read([0x40, 1, 0x33], 3); read([0x48, 0, 0], 144); read([0x49, 0x12, 0], 256); read([0x49, 0x1e, 0], 24);
    });

    await t.test('tones and kits: the names in the lists are the ones on the display', { skip: !panel || id === 'sc33' }, () => {
      reset();
      const show = () => m.text().slice(3, 19);
      for (const [v] of GS.TONE_OPTIONS) {
        const bank = v >> 8, pc = v & 127;
        feed(dt1([0x42], 0x10, [0x40, 0x11, 0], [bank, pc]), 150000);
        for (let i = 0; i < 20 && show().slice(4).trimEnd() !== GS.toneName(bank, pc); i++) m.run(50000);
        assert.equal(show().slice(4).trimEnd(), GS.toneName(bank, pc), `${bank}/${pc}: "${show()}"`);
        assert.equal(Number(show().slice(0, 3)), bank === 127 || bank === 126 ? Number(show().slice(0, 3)) : pc + 1);
      }
      feed(dt1([0x42], 0x10, [0x40, 0x11, 0x15], [2]), 200000);
      for (const k of SC.kits) {
        feed(dt1([0x42], 0x10, [0x40, 0x11, 0], [0, k.pc]), 400000);
        for (let i = 0; i < 20 && !show().includes(k.name); i++) m.run(50000);
        assert.ok(show().includes(k.name), `${k.pc} ${k.name}: "${show()}"`);
        assert.equal(hexOf(AREAS.gsDrums(m).subarray(908)), hexOf(GS.kitValues(k.pc)), k.name);
      }
    });

    await t.test('numbers and texts as the display shows them', { skip: !panel || id === 'sc33' }, () => {
      reset();
      const P = (a, mid = 0x10) => GS.PARTS.find((p) => p.block === 1 && p.a === a && p.mid === mid), S = (k) => GS.SYSTEM.find((p) => p.key === k);
      const plain = (x) => String(x).replace(/ (Hz|semitones|cent)$/, '').replace(/[ +]/g, '').toLowerCase();
      let n = 0;
      const shown = (p, get, values, map = (x) => x) => {
        for (const v of values ?? (p.options ? p.options.map(([x]) => x) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i))) {
          const d = p.block === undefined ? AREAS.gsSystem(m) : AREAS.gsParts(m);
          writeParam(d, p, v);
          const want = plain(map(formatParam(p, v, d, ctx), v));
          feed(dt1([0x42], 0x10, p.wire.addr, p.wire.get(d)), 60000);
          for (let i = 0; i < 30 && plain(get()) !== want; i++) m.run(40000);
          assert.equal(plain(get()), want, `${p.label} = ${v}: "${m.text()}"`);
          n++;
        }
      };
      const F = (a) => () => m.text().slice(a, a + 3);
      shown(P(0x19), F(40)); shown(P(0x1c), F(43)); shown(P(0x22), F(49)); shown(P(0x21), F(46)); shown(P(0x16), F(52), null, (x) => x.replace('+', '')); shown(P(0x02), F(55), Array.from({ length: 16 }, (_, i) => i), (x) => String(Number(x)).padStart(2, '0'));
      // the part menu (PART < and > together), then the menu of ALL
      const page = (name, keys) => { for (let i = 0; i < 30 && !m.text().includes(name); i++) m.press(keys); assert.ok(m.text().includes(name), `${name}: "${m.text()}"`); return () => m.text().slice(m.text().indexOf(name) + name.length, 19).trim(); };
      m.press(['PART_L', 'PART_R']);
      const PAGES = [['Bend Range:', P(0x10, 0x20), GS.PARTS.find((p) => p.block === 1 && p.a === 0x10 && p.mid === 0x20)], ['K. Range L:', P(0x1d)], ['K. Range H:', P(0x1e)], ['Velo Depth:', P(0x1a)], ['Velo Offset:', P(0x1b)], ['Vib. Rate:', P(0x30)], ['Vib. Depth:', P(0x31)], ['Vib. Delay:', P(0x37)], ['Cutoff Freq:', P(0x32)], ['Resonance:', P(0x33)], ['Attack Tm.:', P(0x34)], ['Decay Tm.:', P(0x35)], ['Release Tm.:', P(0x36)]];
      for (const [name, p] of PAGES) shown(p, page(name, 'MUTE'));
      m.press(['PART_L', 'PART_R']); m.press('ALL'); m.press(['PART_L', 'PART_R']);
      // the SC-55mkII and SC-50 show the tune set on the panel (DC86), not one sent to them
      const tune = page('M. Tune:', 'MUTE'), at = [0x5c86, 0x5c87], own = GS.PARTS.some((p) => p.a === 0x23 && !p.hidden);
      const redraw = own && (() => { const d = m.sram.slice(0, 2); [m.sram[at[0]], m.sram[at[1]]] = d; m.press('MUTE'); m.press('ALL'); return tune(); });
      shown(S('tune'), redraw || tune, Array.from({ length: 2001 }, (_, i) => 24 + i).filter((v) => (FULL && mine(v)) || v % 61 === 0 || v < 36 || v > 2012 || Math.abs(v - 1024) < 6));
      shown(S('revMacro'), page('Reverb:', 'MUTE')); shown(S('choMacro'), page('Chorus:', 'MUTE'));
      m.press(['PART_L', 'PART_R']);
      shown(S('volume'), F(40)); shown(S('pan'), F(43)); shown(S('keyShift'), F(52));
      m.press('ALL');
      assert.ok(n > 1500, String(n));
    });

    await t.test('a text on the display', { skip: !panel || id === 'sc33' }, () => {
      reset();
      feed(SC.textMessage('Hello there', ctx), 200000);
      assert.match(m.text(), /Hello there/);
      m.run(8e6);
      assert.doesNotMatch(m.text(), /Hello/);
    });
  });
}

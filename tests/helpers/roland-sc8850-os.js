// Checks shared by tests/roland-sc8850-emu.test.js, roland-sc8820-emu.test.js and roland-scd70-emu.test.js: the editor against the
// unit's own OS. Every message the editor sends goes in at its MIDI IN (1); the unit's memory is compared with the demo unit's and
// the editor's data.
//   osTests(t, { def, SC, u, T, at, fx, starts })
//     u: the emulator, started; T: the module of tones; fx: the OS's tables of effect parameters (units with a display); at: where the OS keeps its settings in RAM:
//     ports (one address per 32 parts), master, texts (the name; reverb, chorus, delay, EQ and effect follow it), parts, drums, tones, kits
//   SC88_FULL=1: every tone and kit chosen
import assert from 'node:assert/strict';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import { dt1, rq1 } from '../../js/core/midi/roland.js';

const FULL = !!process.env.SC88_FULL;
const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex');
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const dt = (a, d) => dt1([0x42], 0x10, a, d);
const GROUP = [0x40, 0x1540, 0x6060, 0x7560], KIT = 0x590;

/** [offset in the editor's memory, offset in the unit's RAM, length]: where the OS keeps what the editor knows; the fine tune of a part only its dumps show. */
const mapOf = (at, GROUPS) => { const S = at.texts - 0x604; return [
  [0x20, at.ports[0], 32], ...(at.ports[1] ? [[0x8a80, at.ports[1], 32]] : []), // MIDI inputs
  [0x40, at.master, 3], [0x45, at.master + 5, 2], ...[[0x48, 0x604, 16], [0x6a, 0x626, 7], [0x72, 0x62e, 9], [0x7b, 0x637, 11], // master, name, reverb, chorus, delay
  [0x788, 0x644, 4], [0x78c, 0x648, 2], [0x78f, 0x64c, 0x17], [0x7a7, 0x668, 4], [0x7ab, 0x666, 1]].map(([a, p, n]) => [a, p + S, n]), // EQ, insertion effect
  ...GROUPS.flatMap((m) => Array.from({ length: 16 }, (_, b) => { const o = GROUP[m] + 0x48 + b * 112, x = GROUP[m] + 0x788 + b * 32, r = at.parts + m * 0x4500 + b * 0x450; return [[o, r, 0x19], [o + 0x19, r + 0x76, 1], [o + 0x1a, r + 0x1a, 0x11], [o + 0x2c, r + 0x2c, 11], [o + 0x38, r + 0x38, 0x38], [x, r + 0x79, 2], [x + 3, r + 0x7c, 1], [x + 15, r + 0x7d, 2]]; }).flat()),
  ...GROUPS.flatMap((m) => [0, 1].flatMap((i) => { const a = GROUP[m] + (i ? 0xf44 : 0x988), r = at.drums + (2 * m + i) * 0x50c; return [[a + 0x180, r + 0x80, 128], [a + 0x200, r, 128], ...[0x100, 0x180, 0x200, 0x280].map((t, k) => [a + 0x280 + 128 * k, r + t, 128]), [a + 0x480, r + 0x380, 128], [a + 0x50c, r + 0x300, 128], [a + 0x500, r + 0x400, 12]]; })),
  ...[0, 1].flatMap((s) => [[0x2a40 + s * 0x580, at.tones + s * 0x580, 0x580], ...[[0, 0x80], [0x80, 0], [0x100, 0x100], [0x180, 0x180], [0x200, 0x200], [0x280, 0x280], [0x300, 0x380], [0x380, 0x300], [0x400, 0x40c], [0x480, 0x48c], [0x500, 0x50c]].map(([t, r]) => [0x3540 + s * KIT + t, at.kits + s * 0x68c + r, 128]), [0x3540 + s * KIT + 0x580, at.kits + s * 0x68c + 0x400, 12]]),
]; };

/** Channel of part 10 of each group: a bulk message leaves it without the MIDI input; the part still listens to its own input. */
const FIRST = GROUP.map((g) => g + 0x4c);

/** What its dumps show otherwise than its RAM holds it: channel (with the MIDI input; off: the number of parts), receive flags, EQ switch. */
const inRam = (ram, a, off) => {
  const m = GROUP.findLastIndex((g) => a >= g), i = a - GROUP[m], v = ram[a];
  if (i >= 0x788 && i < 0x988) return (i - 0x788) % 32 === 3 ? v & 1 : v;
  if (i < 0x48 || i >= 0x748) return v;
  const b = Math.floor((i - 0x48) / 112), k = (i - 0x48) % 112;
  return k === 0x18 ? v ^ 3 : k === 4 ? (v > 15 ? off : v + 16 * ram[(m > 1 ? 0x8a60 : 0x20) + m * 16 + b]) : v;
};

/** The app's own client; the answers arrive before any timer runs: the emulator can take longer than the client waits. */
const clientOf = (answer) => {
  let hear = () => {};
  return new DeviceClient({ on: (_e, fn) => { hear = fn; return () => {}; }, send: (raw) => { const out = answer(u8(raw)); queueMicrotask(() => (out ?? []).forEach((r) => hear(u8(r)))); } }, { minGap: 0, timeout: 1000 });
};

export async function osTests(t, { def, SC, u, T: { TONES, EFFECTS, EFX_TEXTS }, at, fx }) {
  const G = SC.COUNT / 16, GROUPS = [0, 1, 2, 3].slice(0, G), MAP = mapOf(at, GROUPS);
  def = { ...def, objects: def.objects.filter((o) => o.key !== 'gsHidden') }; // tests/roland-sc8850-hidden.test.js
  const obj = (key) => def.objects.find((o) => o.key === key), sim = def.simulate(), mem = sim.state.gs;
  const off = () => { const out = []; for (const [a, r, n] of MAP) for (let i = 0; i < n; i++) if (u.ram[r + i] !== inRam(mem.ram, a + i, 16 * G) && !(FIRST.includes(a + i) && u.ram[r + i] === mem.ram[a + i])) out.push(`${(a + i).toString(16)}: unit ${u.ram[r + i].toString(16)}, demo ${inRam(mem.ram, a + i, 16 * G).toString(16)}`); return out; };
  const settle = (what) => { for (let n = 0; n < 15 && off().length; n++) u.ms(20); const o = off(); assert.equal(o.length, 0, `${what}: ${o.length} bytes, ${o.slice(0, process.env.MANY ? 400 : 8).join('; ')}`); };
  const send = (raw, after = 25) => { u.midi(Array.from(raw), { after }); sim.handle(u8(raw)); };
  const packets = () => { const out = []; let c = null; for (const b of u.out) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7 && c) { out.push(u8(c)); c = null; } } return out; };
  const ask = (raw) => { u.out.length = 0; u.midi(Array.from(raw), { after: 20 }); for (let n = -1, still = 0; still < 10;) { still = u.out.length === n ? still + 1 : 0; n = u.out.length; u.ms(20); } return packets(); };
  const full = () => ({ ...ctx, loaded: new Set(['gsSystem', 'gsUserKits']), data: { gsSystem: data('gsSystem'), gsUserKits: data('gsUserKits') } }); // as the app has it once these pages are read
  const api = { g: { client: clientOf(ask), objectData: {} }, ctx };
  const data = (key) => (key === 'gsUserTone' ? Uint8Array.from({ length: 11 }, (_, i) => mem.ram[0x2a40 + (SC.cur.tone >> 7) * 0x580 + i * 128 + (SC.cur.tone & 127)]) : SC.gather(mem.ram, key));
  let seed = 11; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
  const edit = (o, p, v, what) => {
    const d = data(o.key);
    writeParam(d, p, v);
    for (const m of list(o.sendParam(p, v, d, full()))) send(m);
    p.after?.(d, v, ctx);
    settle(what);
    assert.equal(hex(data(o.key)), hex(d), `${what}: the editor's own copy`);
  };

  await t.test('GS reset: the starting values', () => { settle('power on'); send(SC.reset(ctx), 400); settle('GS reset'); for (const o of def.objects) assert.equal(hex(data(o.key)), hex(o.init()), o.key); });

  await t.test('every setting: only its own bytes', () => {
    const some = {
      gsParts: (p) => (G > 2 ? ['a0', 'a1', 'b5', 'c0', 'c1', 'd6'] : ['a0', 'a1', 'b0', 'b5']).includes(p.section), gsDrums: (p) => [0, 36, 64, 127].includes(p.note) && (G > 2 ? [0, 1, 3, 4, 7] : [0, 1, 2, 3]).includes(p.map),
      gsUserKits: (p) => [0, 36, 127].includes(p.note), gsSystem: (p) => !/^fx\d/.test(p.key), gsUserTone: () => true,
    };
    for (const o of def.objects) for (const p of o.params) {
      if (p.readOnly || !some[o.key](p)) continue;
      const q = shown(p, data(o.key));
      if (q.hidden) continue;
      const values = q.options ? [q.options[0][0], q.options.at(-1)[0], q.options[rnd(q.options.length)][0]] : [q.min, q.max, q.min + rnd(q.max - q.min + 1)];
      for (const v of new Set(values)) if (p.label !== 'MIDI input' || v !== readParam(data(o.key), p)) edit(o, p, v, `${o.key} ${p.section ?? ''} ${p.label} = ${v}`);
    }
  });

  await t.test('the insertion effect: every parameter of all 64 types, sends, controllers', () => {
    const o = obj('gsSystem'), P = (k) => o.params.find((p) => p.key === `fx${k}`);
    for (const e of SC.fxs.EFFECTS) {
      edit(o, P(0), e.type[0] * 256 + e.type[1], e.name);
      for (let n = 1; n <= 20; n++) {
        const q = shown(P(n + 2), data('gsSystem'));
        if (q.hidden) continue;
        const l = q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max, q.min + rnd(q.max - q.min + 1)];
        for (const v of new Set(l)) edit(o, P(n + 2), v, `${e.name} ${q.label} = ${v}`);
      }
    }
    for (const k of [0x17, 0x18, 0x19, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f]) for (const v of P(k).options ? P(k).options.map(([x]) => x).filter((_x, i, a) => !(i % 16) || i > a.length - 3) : [0, 127, 50]) edit(o, P(k), v, `${P(k).label} = ${v}`);
  });

  if (fx) await t.test('the effect parameters: names, controllers, ranges and texts of the OS\'s own tables', () => {
    const rom = Buffer.from(fx.rom), ram = Buffer.from(u.ram), mem = (p) => (p >= 0x1000000 ? [ram, p & 0x7ffff] : [rom, p - fx.base]), u32 = (p) => { const [b, i] = mem(p); return b.readUInt32BE(i); }, u16 = (p) => { const [b, i] = mem(p); return b.readUInt16BE(i); };
    const str = (p) => { const [b, i] = mem(p); return b.toString('latin1', i, b.indexOf(0, i)); }, plain = (x) => x.replace(/hz|db|\s|:/gi, '').replace(/^normal$/i, 'norm').replace(/^1sec$/i, '1s').toLowerCase();
    // of formats that show a table by steps: how many values share a text
    const STEP = { 4: 64, 14: 8, 15: 8, 16: 8, 17: 8, 18: 8, 21: 4 }, LISTS = { 14: [fx.steps, fx.steps + 0xc0], 15: [fx.steps + 0x40], 16: [fx.steps + 0x80], 17: [fx.steps + 0xc0] };
    let read = 0;
    for (const [e, E] of EFFECTS.entries()) {
      const p = u32(fx.table + 8 * e), n = u16(fx.table + 4 + 8 * e), own = Array.from({ length: n }, (_, i) => p + 16 * i).map((a) => ({ label: str(u32(a)), n: u16(a + 4) - 0xa5, format: u16(a + 6), texts: u32(a + 8), min: u16(a + 12), max: u16(a + 14) })).filter((x) => x.n <= 20);
      assert.equal(own.length, E.params.length, E.name);
      for (const [k, label, texts, ctl, top] of E.params) {
        const x = own.find((y) => y.n === k), T = EFX_TEXTS[texts], lo = T[0] ?? 0, hi = top || (T.length ? lo + T.length - 2 : T), what = `${E.name} ${k} ${label}`;
        assert.ok(x, what);
        if (what !== '2PitchShifter 5 Coarse 2') assert.equal({ '+': 1, '#': 2 }[x.label[0]] ?? 0, ctl, `${what}: controller`); // marked + there, # in the manual and on the SC-88Pro
        assert.equal(plain(x.label.slice(1)).replace('hfdump', 'hfdamp').replace(/fil$/, 'filter'), plain(label).replace(/fil$/, 'filter'), what);
        if (STEP[x.format]) assert.ok(x.min === 0 && Math.floor(hi / STEP[x.format]) - x.max < 3, `${what}: ${x.max} steps`);
        else if (what !== 'OD -> Delay 2 OD Pan') assert.deepEqual([x.min, x.max], [lo, hi], what); // 1-127 there, 0 is the same place
        if (x.format === 5) for (let i = 1; i < T.length; i++, read++) assert.equal(plain(str(u32(x.texts + 4 * (lo + i - 1)))), plain(T[i]), `${what}: ${lo + i - 1}`);
        if (LISTS[x.format]) assert.ok(LISTS[x.format].some((a) => T.slice(1).every((v, i) => plain(str(u32(a + 4 * Math.floor((lo + i) / 8)))).replace(/^3\.15$/, '3.15k') === plain(v))), `${what}: the steps`);
      }
    }
    assert.ok(read > 5000, `${read} texts`);
  });

  await t.test('names', () => {
    for (const o of def.objects) for (const f of [o.nameField ?? []].flat()) { const d = f.set(data(o.key), 'A name ~{}|'); send(f.send(d, ctx)); settle(f.label ?? o.key); assert.equal(f.get(data(o.key)), 'A name ~{}|'); }
  });

  await t.test('kits, tone maps, part modes', async () => {
    send(SC.reset(ctx), 400); settle('GS reset');
    const S = (what, a, d) => { send(dt(a, d)); settle(what); };
    S('A10 kit 9', [0x40, 0x10, 0], [0, 8]);
    S('A1 joins Drum 1', [0x40, 0x11, 0x15], [1]);
    S('A1 kit 25 for both', [0x40, 0x11, 0], [0, 24]);
    S('a kit there is not', [0x40, 0x10, 0], [0, 3]);
    S('A2 alone on Drum 2', [0x40, 0x12, 0x15], [2]);
    S('A2 user drum set 1', [0x40, 0x12, 0], [0, 64]);
    for (const map of [1, 2, 3, 4]) { S(`A10 map ${map}, waits for a tone`, [0x40, 0x40, 0], [map]); S(`A10 kit of map ${map}`, [0x40, 0x10, 0], [0, 0]); S(`user set, map ${map}`, [0x40, 0x10, 0], [0, 65]); }
    S('A1 normal', [0x40, 0x11, 0x15], [0]);
    S('B10 on input A', [0, 1, 0x10], [0]);
    S('B10 kit', [0x50, 0x10, 0], [0, 16]);
    for (const map of [2, 3, 4]) { S(`A3 map ${map}`, [0x40, 0x43, 0], [map]); S('user instrument', [0x40, 0x13, 0], [64, 5]); S('another tone', [0x40, 0x13, 0], [0, 5]); }
    S('a delay send, then a kit', [0x41, 0x09, 36], [90]);
    S('kit after a delay send', [0x40, 0x10, 0], [0, 40]);
    const last = 'abcd'[G - 1];
    edit(obj('gsParts'), obj('gsParts').params.find((p) => p.section === `${last}1` && p.label === 'Part mode'), 2, `${last}1 on Drum 2`);
    const o = obj('gsDrums'), store = o.kit.actions.find((a) => /^Store/.test(a.label));
    for (const [m, s] of [[0, 0], [1, 1], [2, 0], [2 * G - 1, 1]]) {
      await store.run({ ...api, g: { ...api.g, objectData: Object.fromEntries(['gsParts', 'gsDrums', 'gsUserKits'].map((k) => [k, data(k)])) }, form: async () => ({ to: s }), send: (l) => list(l).forEach((x) => send(x, 40)) }, m);
      settle(`map ${m} into user set ${s + 1}`);
      const kit = data('gsUserKits').slice(s * KIT, (s + 1) * KIT), map = o.params.find((p) => p.map === m && !p.k && p.note === 36);
      assert.equal(kit[36], data('gsDrums')[map.offset]);
    }
    for (const [map, l] of SC.KITS.entries()) for (const k of l) if (FULL || !(k.pc % 5)) { send(dt([0x40, 0x40, 0], [map + 1])); S(`${k.name}, map ${map + 1}`, [0x40, 0x10, 0], [0, k.pc]); }
  });

  await t.test('tones: each one is there, others are not', () => {
    send(SC.reset(ctx), 400);
    send(dt([0x40, 0x11, 0x25], [1])); // a tone there is not: keep the last
    for (const [i, tones] of TONES.entries()) for (const [pc, all] of tones.entries()) {
      if (!FULL && pc % 16) continue;
      send(dt([0x40, 0x41, 0], [i + 1]), 5);
      for (const [bank] of all) { send(dt([0x40, 0x11, 0], [bank, pc]), 5); settle(`map ${i + 1}, ${bank} / ${pc}`); }
      const none = Array.from({ length: 64 }, (_, b) => b).filter((b) => !all.some(([x]) => x === b));
      for (const bank of FULL ? none : none.slice(0, 3)) { send(dt([0x40, 0x11, 0], [bank, pc]), 5); settle(`no tone: map ${i + 1}, ${bank} / ${pc}`); }
    }
  });

  await t.test('whole sends and reads', async () => {
    send(SC.reset(ctx), 400);
    SC.cur.tone = 130;
    for (const key of ['gsUserKits', 'gsDrums', 'gsSystem', 'gsParts', 'gsUserTone']) {
      const o = obj(key), d = data(key), type = o.params.find((p) => p.key === 'fx0');
      if (type) { writeParam(d, type, 0x0402); type.after(d, 0x0402, ctx); }
      for (const p of o.params) {
        if (p.readOnly || /^(Tone|Tone map|Default map|Part mode|MIDI input|From|Effect$)/.test(p.label)) continue;
        const q = shown(p, d);
        if (q.hidden) continue;
        const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1);
        writeParam(d, p, v); if (key === 'gsDrums') p.after?.(d, v, ctx);
      }
      if (key === 'gsParts') for (const m of GROUPS) for (let b = 1; b < 16; b++) { d[SC.P(m, b) + 1] = 3 * b; d[SC.X(m, b)] = 1 + (b % 4); d[SC.PORT + 16 * m + b] = b & (G - 1); }
      // the drum parts of C and D but part 10 take the Assign mode of their kit
      if (key === 'gsParts') for (const m of GROUPS.slice(2)) for (let b = 1; b < 16; b++) if (d[SC.P(m, b) + 5] & 0x10) d[SC.P(m, b) + 5] = (d[SC.P(m, b) + 5] & 0xfc) | 1;
      for (const m of o.sendAll.build(d, full())) send(m, 40); // as def.minGap
      settle(`whole ${key}`);
      assert.equal(hex(data(key)), hex(d), key);
      { const got = await o.fetch(api); assert.deepEqual([...d.keys()].filter((i) => got[i] !== d[i]).map((i) => `${i.toString(16)}: ${got[i]}, not ${d[i]}`).slice(0, 8), [], `${key} read`); }
    }
    SC.cur.tone = 0;
    assert.equal(u.dropped, 0);
    for (const s of def.fullDump) {
      const raw = s.bytes(ctx), got = ask(raw), want = sim.handle(u8(raw));
      assert.equal(got.filter((m) => s.accept(m)).length, s.expect, s.label);
      assert.deepEqual(got.map(hex), want.map(hex), s.label);
    }
    // the whole dump goes back in as it came
    const all = def.fullDump.flatMap((s) => ask(s.bytes(ctx)));
    send(SC.reset(ctx), 400);
    for (const m of all) send(m, 40);
    settle('the dump sent back');
  });

  await t.test('who it is', () => {
    assert.deepEqual(ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).map(hex), [hex(sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])]);
    assert.equal(ask(rq1([0x42], 0x10, [0x40, 0x30, 0], 32)).length, 0);
  });
}

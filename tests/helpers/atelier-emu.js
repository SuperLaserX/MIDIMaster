// The Atelier editors against the organs' own OS (tools/roland/atelier): what an editor sends goes in at MIDI IN, the memory of the sound
// source is compared. Used by tests/roland-at300-emu.test.js and tests/roland-at900-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeParam } from '../../js/core/model/memmap.js';
import { partOfBlock } from '../../js/devices/defs/roland-gs.js';
import { wrongHeaders } from './roland-header.js';

const GS_RESET = (T) => (ctx) => T.GS.reset(ctx);
/** @param o { file: in tools/roland/atelier, def, T, EFFECTS, MIDI_TONES, at: addresses, named: tones that must have a name record, model: in the answer of the part that runs, start: (ctx) => its first messages } */
export async function atelierTests({ file, def, T, EFFECTS, MIDI_TONES, at: { PART, SYS, RESERVE, FX, DRUM_MAPS, EFFECT, NAMES }, named, model = def.identity.model, start = GS_RESET(T) }) {
  const TOOL = new URL(`../../tools/roland/atelier/${file}`, import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null, opts = tool?.haveFiles() ? {} : { skip: 'the organ\'s OS files or tools/ are not here' };
  const { GS } = T, ctx = { deviceId: 0x10 }, list = (x) => (typeof x[0] === 'number' ? [x] : x), hex = (x) => Buffer.from(x).toString('hex');
  const obj = (key) => def.objects.find((o) => o.key === key), KEYS = ['gsSystem', 'gsParts', 'gsDrums', 'gsEffect'];
  let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const some = (p, d) => { const x = { ...p, ...(p.dynamic?.(d) ?? {}) }; return x.options ? x.options[rnd(x.options.length)][0] : x.min + rnd(x.max - x.min + 1); };
  const FAST = 4e5, AFTER = 2e7;

  const PART_BYTES = 0xa0;
  const DRUM_AT = [1, 0, 2, 3, 4, 5, 7, 7]; // tables of 128: level, pitch, group, pan, reverb, chorus, delay, switches
  const SINGLE = { 2: 0x0a, 0x13: 0x0e, 0x14: 0x0f, 0x15: 0x10, 0x16: 0x11, 0x19: 0x13, 0x1a: 0x14, 0x1b: 0x15, 0x1c: 0x16, 0x1d: 0x17, 0x1e: 0x18, 0x1f: 0x19, 0x20: 0x1a, 0x21: 0x1b, 0x22: 0x1c };
  function unit() {
    const u = tool.unit(), r8 = (a) => u.c.r8(a) & 255, many = (a, n) => Array.from({ length: n }, (_, i) => r8(a + i));
    const send = (msgs, after = AFTER) => { const all = list(msgs), out = []; all.forEach((m, i) => out.push(...u.send(Array.from(m), i < all.length - 1 || after === FAST ? Math.max(FAST, def.gapAfter?.(m) * 2e5 || 0) + m.length * 2560 : after))); return out; };
    const partWire = (b, mid, a) => {
      const at = PART + PART_BYTES * partOfBlock(b);
      if (mid === 0x20) return [r8(at + 0x35 + 11 * (a >> 4) + (a & 15))];
      if (a === 0) return many(at + 8, 2);
      if (a >= 3 && a <= 0x12) return [((r8(at + 0x0c) << 8 | r8(at + 0x0d)) >> (0x12 - a)) & 1];
      if (a === 0x17) return [r8(at + 0x12) >> 4, r8(at + 0x12) & 15];
      if (a === 0x23 || a === 0x24) return [r8(at + 0x1d) >> (a === 0x23 ? 7 : 6) & 1];
      if (a >= 0x30 && a < 0x38) return [r8(at + 0x21 + a - 0x30)];
      return a >= 0x40 ? many(at + 0x29, 12) : [r8(at + SINGLE[a])];
    };
    const sysWire = ([, mm, ll], n) => (mm === 0 ? (ll ? [r8(SYS[ll])] : many(SYS[0], 2).flatMap((x) => [x >> 4, x & 15])) : ll === 0x10 ? many(RESERVE, 16) : many(FX + ll - 0x30 - (ll > 0x37 ? 1 : 0), n));
    const drumWire = (m, k, n) => { const v = r8(DRUM_MAPS[m] + 128 * DRUM_AT[k] + n); return k < 6 ? v : v >> (k === 6 ? 0 : 4) & 1; };
    /** The unit's memory against the data of a page. */
    function same(key, d, what) {
      const bad = [], check = (p, got, want) => { if (hex(got) !== hex(want)) bad.push(`${p.key} ${p.label}: unit ${hex(got)} editor ${hex(want)}`); };
      if (key === 'gsParts') for (const p of GS.PARTS) { if (p.wire && !p.hidden) check(p, partWire(p.block, p.mid, p.a), p.wire.get(d)); }
      if (key === 'gsSystem') for (const p of GS.SYSTEM) if (p.wire && !p.hidden) check(p, sysWire(p.wire.addr, p.wire.len), p.wire.get(d));
      if (key === 'gsDrums') for (const p of GS.DRUMS) if (p.wire) check(p, [drumWire(p.map, p.k, p.note)], p.wire.get(d));
      if (key === 'gsEffect') {
        check({ key, label: 'effect' }, many(EFFECT, 29), [...d.subarray(0, 2), ...d.subarray(3, 0x19), 0, ...d.subarray(0x1b, 0x1f)].slice(0, 29));
        for (let b = 0; b < 16; b++) check({ key, label: `part of block ${b}` }, many(PART + PART_BYTES * partOfBlock(b) + 0x8c, 2), d[32 + b] ? d.subarray(0, 2) : [0, 0]);
      }
      if (process.env.SHOW) { console.log(key, what, bad.length, bad.slice(0, Number(process.env.SHOW)).join('\n')); return; }
      assert.deepEqual(bad.slice(0, 8), [], `${key} ${what}`);
    }
    send(start(ctx), 6e7);
    return { u, send, same, r8, many };
  }

  test('starting values, single settings and whole sends land in the organ\'s memory', opts, () => {
    const { send, same } = unit(), now = Object.fromEntries(def.objects.map((o) => [o.key, o.init()]));
    for (const k of KEYS) same(k, now[k], 'after a GS reset');
    for (const [key, use] of [['gsSystem', () => true], ['gsParts', (p) => [0, 1, 10].includes(p.block)], ['gsDrums', (p) => (p.note * 5 + p.k) % 23 === 0], ['gsEffect', () => true]]) {
      const o = obj(key), d = now[key];
      for (const p of o.params) {
        if (p.readOnly || !use(p) || ['Tone', 'Drum part'].includes(p.label) || p.dynamic?.(d).hidden || p.group === 'Voice reserve') continue;
        const v = some(p, d); writeParam(d, p, v); send(p.send ? p.send(v, ctx, d) : o.sendParam(p, v, d, ctx), FAST); p.after?.(d, v, ctx);
      }
      send([[0xfe]]); same(key, d, 'one by one');
    }
    for (const key of KEYS) {
      const o = obj(key), d = o.init();
      for (const p of o.params) if (!p.readOnly && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !p.dynamic?.(d).hidden) { const v = some(p, d); writeParam(d, p, v); p.after?.(d, v, ctx); }
      if (key === 'gsSystem') for (let b = 0; b < 16; b++) d[0x18 + b] = 8;
      if (key === 'gsParts') for (let b = 0; b < 16; b++) if (b && b !== 5) { d[b * 112] = 0; d[b * 112 + 1] = rnd(120); }
      send(o.sendAll.build(d, ctx)); same(key, d, 'whole send'); now[key] = d;
    }
    // the GS reset button sets all four pages back
    send(T.resetMessages(ctx), 6e7); for (const k of KEYS) same(k, obj(k).init(), 'after another GS reset');
    // a kit brings its own values into the map
    for (const [pc] of [[8], [27], [56]]) { const d = obj('gsDrums').init(); send(obj('gsParts').sendParam(GS.PARTS.find((p) => !p.block && !p.a && p.mid === 0x10), pc, obj('gsParts').init(), ctx), 4e7); d.set(GS.kitValues(pc)); same('gsDrums', d, `kit ${pc}`); }
  });

  test('tones by program change and by SysEx, starting values of every effect, messages of a wrong header (it takes a wrong checksum)', opts, () => {
    const { u, send, r8, many } = unit(), P1 = PART + PART_BYTES, LSB = P1 + 0x82, tone = GS.PARTS.find((p) => p.block === 1 && !p.a && p.mid === 0x10);
    // every 60th tone: the sound the OS looks up has the name of the list (organs and pianos of the OS have no such record)
    let seen = []; const read = u.c.r32; u.c.r32 = function (a) { const v = read.call(this, a), x = a >>> 0; if (x >= NAMES[0] && x < NAMES[1]) seen.push(v >>> 0); return v; };
    let checked = 0; for (let i = 7; i < MIDI_TONES.length; i += 60) {
      const [pc, msb, lsb, name] = MIDI_TONES[i]; seen = []; send([[0xb0, 0, msb], [0xb0, 32, lsb], [0xc0, pc]], 1.2e7); assert.deepEqual([...many(P1 + 8, 2), r8(LSB)], [msb, pc, lsb]);
      if (seen.length) { assert.equal(String.fromCharCode(...many(seen.at(-1), 12)).trim(), name, `${pc} ${msb} ${lsb}`); checked++; }
    }
    assert.ok(checked > named, `${checked} names`); delete u.c.r32;
    const bright = () => { send([[0xb0, 0, 24], [0xb0, 32, 119], [0xc0, 48]], 4e7); assert.equal(r8(LSB), 119); };
    bright(); send(obj('gsParts').sendParam(tone, 48, obj('gsParts').init(), ctx), 4e7); assert.deepEqual([r8(LSB), ...many(P1 + 8, 2)], [0, 0, 48]);
    bright(); send(T.partsMessages(obj('gsParts').init()), 4e7); assert.equal(r8(LSB), 0);
    for (const e of EFFECTS) { send([[0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 3, 0, ...e.type, (128 - (0x43 + e.type[0] + e.type[1]) % 128) % 128, 0xf7]], 8e6); assert.equal(hex(many(EFFECT, 22)), hex([...e.type, ...e.start]), e.name); }
    const who = send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 4e7)[0]; assert.deepEqual([...who.slice(4, 10)], [2, 0x41, ...def.identity.family, ...model]);
    const level = P1 + 0x13, good = list(GS.sendParam(GS.PARTS.find((p) => p.block === 1 && p.a === 0x19), 33, obj('gsParts').init(), ctx))[0], before = r8(level), back = list(GS.sendParam(GS.PARTS.find((p) => p.block === 1 && p.a === 0x19), before, obj('gsParts').init(), ctx))[0];
    for (const [what, m] of wrongHeaders(good, [0x42])) { send(m); if (what === 'a wrong checksum') { assert.equal(r8(level), 33, what); send(back); } else assert.equal(r8(level), before, what); } send(good); assert.equal(r8(level), 33);
  });
}

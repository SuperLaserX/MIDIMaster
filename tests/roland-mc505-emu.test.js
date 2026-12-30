// The MC-505 and JX-305 editors against those units' own message routines, run in an emulator (tools/roland/mc505/unit.mjs): what
// the editor sends is taken without a refusal and given back the same. Skipped without the OS images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/roland-mc505-pattern.js';
import { asList } from '../js/devices/generic/objects.js';
import { writeParam, readParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { addrToInt } from '../js/core/midi/roland.js';
import { efxLook } from '../js/devices/defs/roland-mc505-common.js';
import { changeMessages } from '../js/devices/generic/generator.js';
import { change } from './helpers/app-order.js';
import { EFX, EFX_LISTS } from '../js/devices/defs/roland-mc505-fw.js';
import { step as nextSeed } from './helpers/random.js';

const emu = await import('../tools/roland/mc505/unit.mjs').catch(() => null);
const ctx = { deviceId: 0x10, channel: 0, names: {} };
let seed = 7; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const view = (q, d) => ({ ...q, ...(q.dynamic?.(d, ctx) ?? {}) });
const valueOf = (q, d) => { const v = view(q, d), { min, max } = paramRange(v); return v.options ? v.options[rnd(v.options.length)][0] : min + rnd(max - min + 1); };
/** An object with chance settings; the display's kept values too. */
function chance(o) {
  const d = o.init();
  for (let turn = 0; turn < 2; turn++) for (const q of o.params) if (!q.readOnly && !(view(q, d).hidden && /EFX param|Transmit|Local|Octave/.test(q.label))) { writeParam(d, q, valueOf(q, d)); q.after?.(d, readParam(d, q), ctx); }
  return d;
}

for (const id of ['mc505', 'jx305']) {
  const skip = !emu?.haveRom(id), { default: def, _test: T } = await import(`../js/devices/defs/roland-${id}.js`);
  const obj = Object.fromEntries(def.objects.map((o) => [o.key, o]));

  test(`${id}: every setting is taken at both ends of its range, as one message`, { skip }, () => {
    const u = new emu.Unit(id);
    for (const key of ['system', 'setup', 'patch', 'rhythm']) {
      const o = obj[key], d = o.init();
      for (const q of o.params) {
        if (q.section && /^k(4|5|6|7|8|9)\d$/.test(q.section) || /^Transmit volume/.test(q.label)) continue; // the same block again
        const v = view(q, d), { min, max } = paramRange(v);
        for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [min, max]) {
          const e = Uint8Array.from(d); writeParam(e, q, x); q.after?.(e, x, ctx);
          for (const m of asList(q.send(x, ctx, e))) { assert.deepEqual(u.rx(m), [], `${key} ${q.section} ${q.label} ${x}`); assert.ok(u.sets.length, `${key} ${q.label}: nothing reached`); }
        }
      }
    }
  });

  test(`${id}: whole objects go in and come back`, { skip }, () => {
    const u = new emu.Unit(id), step = (label) => def.fullDump.find((x) => x.label === label);
    for (const [key, label] of [['system', 'System'], ['setup', 'Setup'], ['patch', 'Patch of Part 1'], ['rhythm', 'Rhythm set']]) for (let n = 0; n < 3; n++) {
      const o = obj[key], d = chance(o);
      for (const m of asList(o.sendAll.build(d, ctx))) assert.deepEqual(u.rx(m), [], key);
      const back = asList(step(label).bytes(ctx)).flatMap((m) => u.request(m)).map((m) => Uint8Array.from(m));
      assert.equal(back.length, step(label).expect, label);
      assert.ok(back.every(step(label).accept));
      const got = o.fromSyx(back), wrong = [...got].flatMap((v, i) => (v !== d[i] ? [i] : []));
      assert.deepEqual(wrong, [], `${key}: bytes that came back different`);
      assert.deepEqual(new Set(back.map((m) => def.libraryItems([m])[0].object)), new Set([key]));
    }
    T.edit.part = 6; // another part's patch
    const d = chance(obj.patch);
    for (const m of asList(obj.patch.sendAll.build(d, ctx))) assert.deepEqual(u.rx(m), []);
    assert.deepEqual(obj.patch.fromSyx(u.request(def.fullDump.find((s) => s.label === 'Patch of Part 7').bytes(ctx)).map((m) => Uint8Array.from(m))), d);
    T.edit.part = 0;
  });

  test(`${id}: a choice that brings other values with it leaves the unit as the page shows it, and so does its undo`, { skip }, () => {
    const u = new emu.Unit(id), step = (label) => def.fullDump.find((x) => x.label === label), take = (m) => assert.deepEqual(u.rx(m), []);
    let n = 0;
    for (const [key, label] of [['setup', 'Setup'], ['patch', 'Patch of Part 1'], ['rhythm', 'Rhythm set']]) {
      const o = obj[key], d = chance(o), read = () => o.fromSyx(asList(step(label).bytes(ctx)).flatMap((m) => u.request(m)).map((m) => Uint8Array.from(m)));
      for (const m of asList(o.sendAll.build(d, ctx))) take(m);
      const seen = new Set();
      for (const p of o.params) {
        if (!['EFX type', 'Wave group ID', 'Patch group type'].includes(p.label) || view(p, d).hidden) continue;
        const kind = p.label + p.section; if (seen.has(kind) || seen.size > 6) continue; seen.add(kind);
        for (const [v] of view(p, d).options) {
          const was = Uint8Array.from(d);
          if (!change(o, p, v, d, ctx, take)) continue;
          assert.deepEqual(read(), d, `${key} ${p.section} ${p.label} ${v}`);
          if (n++ % 4) continue;
          const rep = {}, back = changeMessages(o, d, was, ctx, { report: rep });
          for (const m of rep.complete ? back.flatMap((c) => asList(c.out)) : asList(o.sendAll.build(was, ctx))) take(m); // (as tell.js)
          assert.deepEqual(read(), was, `${key} ${p.section} ${p.label} ${v}: undone`); d.set(was);
        }
      }
    }
    assert.ok(n > 40, String(n));
  });

  test(`${id}: the tone delay mode has eight values, named as the JV-1080's display names the first seven`, { skip }, () => {
    const u = new emu.Unit(id), o = obj.patch, p = o.params.find((q) => q.section === 't0' && q.label === 'Delay mode'), d = o.init();
    assert.deepEqual(p.options, ['NORMAL', 'HOLD', 'PLAYMATE', 'CLOCK-SYNC', 'TAP-SYNC', 'KEY-OFF-N', 'KEY-OFF-D', 'TEMPO-SYNC'].map((s, v) => [v, s]));
    const ask = def.fullDump.find((x) => x.label === 'Patch of Part 1');
    for (let v = 0; v <= 8; v++) {
      const m = Array.from(asList(p.send(0, ctx, d))[0]), at = m.length - 3;
      m[at] = v; m[at + 1] = -m.slice(6, at + 1).reduce((a, b) => a + b, 0) & 127;
      assert.equal(u.rx(m).length, v > 7 ? 1 : 0);
      assert.equal(o.fromSyx(asList(ask.bytes(ctx)).flatMap((x) => u.request(x)).map((x) => Uint8Array.from(x)))[p.offset], Math.min(v, 7));
    }
  });

  test(`${id}: names on the display and in the file`, { skip }, () => {
    const u = new emu.Unit(id), o = obj.patch, d = o.init(), e = Uint8Array.from(d);
    o.nameField.set(e, 'Acid 303 {|}');
    for (const m of asList(o.nameField.send(e, ctx, d))) assert.deepEqual(u.rx(m), []);
    assert.equal(o.name(e), 'Acid 303 {|}');
  });

  test(`${id}: the pattern in use is read as the unit sends it, and taken back on its BULK page`, { skip }, () => {
    const u = new emu.Unit(id), head = id === 'mc505' ? 119 : 143, value = (code, part) => (code === 16 || code === 17 ? 4 : code === 18 ? 1 : code === 19 ? 13850 : code < 16 ? 65 + code : (code * 7 + part * 3) % 3);
    const events = Array.from({ length: 40 }, (_, i) => [i === 39 ? 768 - 39 * 19 : 19, 36 + i, i % 3 ? 9 : 0xc1, 0, 100 - i, 64, i === 7 ? 1 : 0, 12]);
    events[5] = [19, 0x8e, 2, 0, 0, 74, 99, 0xff]; events[6] = [19, 0x93, 14, 0, 3, 0, 0x2e, 0xe0]; events[7] = [19, 0x93, 14, 0, 1, 9, 0, 1];
    const out = u.sendPattern(value, events).map((m) => Uint8Array.from(m)), c = P.collector(head);
    for (const m of out) assert.ok(c.take(m));
    assert.ok(c.ready());
    const d = c.data(), p = P.patternModel(d, head);
    assert.deepEqual([p.tempo, p.length, p.events.length], [138.5, 768, 40]);
    assert.deepEqual([p.events[5].ctl, p.events[5].value, p.events[6].ctl, p.events[6].value, p.events[7].ctl, p.events[7].value], [74, 99, 'tempo', 12000, 'muteR', 1]);
    assert.equal(p.events[8].gate, 12);
    assert.deepEqual(P.patternBytes(p, d, head), d, 'the pages give the same bytes back');
    const mine = P.patternMessages(d, head, 0x10);
    assert.deepEqual(mine.map((m) => Array.from(m)), out.map((m) => Array.from(m)), 'the same messages as the unit\'s');
    const first = u.takePattern(out), second = u.takePattern(mine);
    assert.deepEqual([second.refused, second.values, second.events], [[], first.values, events]);
    assert.deepEqual(u.takePattern(mine, false).events, [], 'not taken on another page');
  });

  test(`${id}: a pattern made here is taken whole`, { skip }, () => {
    const u = new emu.Unit(id), head = id === 'mc505' ? 119 : 143, o = obj.pattern, g = { ctx, emit() {} };
    const p = def.groove.patterns.empty(); p.length = 384 * 2; p.name = 'MINE';
    p.events.push({ part: 'R', tick: 0, note: 36, vel: 127, gate: 24 }, { part: '1', tick: 400, note: 60, vel: 1, gate: 700 }, { part: '7', tick: 500, ctl: 74, value: 64 }, { part: '2', tick: 510, ctl: 'bend', value: 16383 }, { part: 'M', tick: 384, ctl: 'mute3', value: 1 });
    def.groove.patterns.keep({ g }, 0, 0, p);
    const d = T.stateOf(g).data, got = u.takePattern(P.patternMessages(d, head, 0x10));
    assert.deepEqual(got.refused, []);
    assert.equal(got.events.reduce((n, e) => n + e[0], 0), 768);
    assert.deepEqual(got.events.filter((e) => e[1] !== 0x80).map((e) => e.slice(1)), [[36, 9, 0, 127, 64, 0, 24], [0x93, 14, 0, 1, 2, 0, 1], [60, 0, 0, 1, 64, 2, 188], [0x8e, 6, 0, 0, 74, 64, 255], [0x91, 1, 0, 0, 127, 127, 0]]);
    // the unit's own words for the settings: the value it stores for each one of the page
    const at = (label, section = 'common', group) => o.params.find((q) => q.label === label && q.section === section && (!group || q.group === group));
    for (const [q, v, code, want] of [[at('Tempo'), 17405, 19, 17405], [at('Part R', 'common', 'Part mute'), 1, 25, 2], [at('HH', 'common', 'Rhythm mute'), 1, 32, 4], [at('Part 2', 'common', 'Plays on'), 1, 37, 1], ...(id === 'jx305' ? [[at('Split point'), 72, 69, 72]] : [])]) {
      const e = Uint8Array.from(d); writeParam(e, q, v);
      const set = u.takePattern(P.patternMessages(e, head, 0x10)).values.find(([c]) => c === code);
      assert.equal(set?.[1], want, q.label);
    }
  });
}

// ------------------------------------------------------------------ what the display says
// four tones side by side have three characters a value: the unit draws the sign and the first digits of a long number as one character
const JOINED = { '\x02': '-1', '\x03': '+1', '\x04': '+2', '\x05': '10', '\x06': '11', '\x07': '12' };
/** The editor's text and the unit's: units (dB, ms) and explanations in brackets are the editor's own, and the units differ in capitals. */
const sameText = (mine, unit, width) => {
  const a = mine.replace(/ dB$| ms$| \(.*\)$/, '').replace(/\s+/g, '').toLowerCase();
  const b = (width & 0x80 ? unit.replace(/[\x02-\x07]/g, (x) => JOINED[x]).replace('--', '-').replace('++', '+') : unit).replace(/\s+/g, '').toLowerCase();
  return a === b || (a === `-${b.slice(1)}` && b[0] === '+'); // the lower bend range: + on the unit
};
// a note value is drawn as one of the display's own signs, with T or a dot after it
const SIGNS = { '1/16': '\x05', '1/8T': '\x07\x04', '1/16.': '\x05\x06', '1/8': '\x07', '1/4T': '\x03\x04', '1/8.': '\x02\x06', '1/4': '\x03', '1/2T': '\x05\x04', '1/4.': '\x03\x06', '1/2': '\x05', '1/1T': '\x07\x04', '1/2.': '\x05\x06', '1/1': '\x07' };

for (const id of ['mc505', 'jx305']) test(`${id}: every value of a sound reads as on the unit's edit screens`, { skip: !emu?.haveRom(id) }, async () => {
  const u = new emu.Unit(id), rows = u.screens(), { default: def } = await import(`../js/devices/defs/roland-${id}.js`), wrong = [];
  let params = 0, values = 0;
  const check = (key, block, address, size) => {
    const o = def.objects.find((x) => x.key === key), d = o.init();
    u.params(address, size).forEach((pid, i) => {
      const q = o.params.find((x) => x.key === `${block}_${i}`), row = pid >= 0xe9 ? rows.get(pid)?.find((r) => key !== 'setup' || /^(DELAY|REVERB):/.test(r.name)) : null;
      if (!q || q.hidden || !row || /^OUT ASSIGN/.test(row.name)) return; // OUT ASSIGN: on a page without rows, see the doc
      params++;
      const on = u.range(pid), time = q.label === 'Delay time';
      for (const type of time ? [0, 1] : [0]) {
      if (time) writeParam(d, o.params.find((x) => x.key === `${block}_${i - 2}`), type);
      const look = view(q, d), { min, max } = paramRange(look);
      for (let v = min; v <= Math.min(max, on.max - on.shift); v++) {
        const shift = on.shift + (/PITCH:CoarseTune/.test(row.name) && key === 'rhythm' ? 4 : 0); // added by the rhythm page itself
        const mine = look.options && !look.options.some((x) => x[0] === v) ? 'ON' : formatParam(look, v), unit = u.show(row.width, row.fmt, v + shift, { 0xea: type });
        values++;
        if (!sameText(mine, unit, row.width) && !(time && SIGNS[mine] === unit.trim()) && !(q.label === 'Key assign mode' && unit.trim() === ['OFF', 'ON'][v])) wrong.push(`${block} ${q.label} ${v}: ${mine} | ${unit.trim()}`);
      }
      }
    });
  };
  check('patch', 'c', addrToInt([2, 0, 0, 0]), 74); check('patch', 't0', addrToInt([2, 0, 0x10, 0]), 129); check('rhythm', 'k35', addrToInt([2, 9, 35, 0]), 58); check('setup', 'c', addrToInt([1, 0, 0, 0]), 68);
  assert.deepEqual(wrong, []);
  assert.ok(params >= 180 && values > 14000, `${params} settings, ${values} values`);
});

for (const id of ['mc505', 'jx305']) test(`${id}: every value of all 24 EFX types reads as on the unit's EFX screens`, { skip: !emu?.haveRom(id) }, () => {
  const u = new emu.Unit(id), wrong = [], steps = id === 'mc505' ? 34 : 35;
  let values = 0;
  EFX.forEach((e, t) => {
    const rows = u.efxScreens(t);
    assert.equal(rows.length - 1, e.params.length, e.name);
    e.params.forEach((_x, i) => {
      const look = efxLook(t, i), { width, fmt } = rows[i];
      if (fmt === steps || fmt === steps + 1) return; // drawn as steps, from tables compared below
      for (let v = 0; v <= look.max; v++) { const mine = formatParam(look, v), unit = u.show(width, fmt, v); values++; if (!sameText(mine, unit, width) && SIGNS[mine] !== unit.trim()) wrong.push(`${e.name} ${look.label} ${v}: ${mine} | ${unit.trim()}`); }
    });
  });
  assert.deepEqual(wrong, []);
  assert.ok(values > 12000, `${values} values`);
  const bits = EFX_LISTS[34].map((s) => [...s].reduce((n, x) => n * 2 + (x === 'o' ? 1 : 0), 0)), rom = Buffer.from(u.rom);
  assert.ok(rom.includes(Buffer.from(bits.flatMap((n) => [n >> 8, n & 255]))), 'beat patterns');
  assert.ok(rom.includes(Buffer.from(EFX_LISTS[35].flat())), 'accent patterns');
});

for (const id of ['mc505', 'jx305']) test(`${id}: what the unit does with the values at the head of a pattern`, { skip: !emu?.haveRom(id) }, async () => {
  const u = new emu.Unit(id), h = u.head(), { default: def } = await import(`../js/devices/defs/roland-${id}.js`);
  const passed = []; for (let code = 20; code < h.codes; code++) if (!h.set(code, 1).stored) passed.push(code);
  assert.deepEqual(passed, [20, 21, 22, 23, 28, 29, 30, 31], 'worked out by the unit, not taken');
  assert.deepEqual(Array.from({ length: 32 }, (_, i) => i).filter((n) => h.isPart(n)), [0, 1, 2, 3, 4, 5, 6, 9, 14]);
  // the marks of what a pattern contains, from its events
  const p = def.groove.patterns.empty();
  p.events.push({ part: 'R', tick: 0, note: 36, vel: 100, gate: 24 }, { part: 'R', tick: 10, note: 42, vel: 100, gate: 24 }, { part: '3', tick: 20, note: 60, vel: 90, gate: 10 }, { part: '7', tick: 30, ctl: 74, value: 64 });
  const size = id === 'mc505' ? 119 : 143, d = P.patternBytes(p, P.initPattern(size), size), v = new emu.Unit(id), w = v.head();
  for (let i = P.layout(size).events; i + 8 <= d.length; i += 8) if (d[i + 1] < 0x80 || d[i + 1] > 0x80) w.event(Array.from(d.slice(i, i + 8)));
  const [parts, groups] = P.contents(d, size), long = (at) => [0, 1, 2, 3].reduce((n, k) => n + (w.get(at + k) & 255) * 256 ** k, 0);
  assert.deepEqual([parts, groups], [long(20), long(28)]);
});

for (const id of ['mc505', 'jx305']) test(`${id}: the banks a bank select chooses, and how many rhythm sets they have`, { skip: !emu?.haveRom(id) }, async () => {
  const u = new emu.Unit(id), { _test: T } = await import(`../js/devices/defs/roland-${id}.js`);
  for (const [part, banks] of [[0, T.BANKS], [9, T.RHYTHM_BANKS]]) {
    const found = [];
    for (let msb = 80; msb < 88; msb++) for (let lsb = 0; lsb < 8; lsb++) { const b = u.bank(msb, lsb, part); if (b?.type === 0 || b?.type === 3) found.push(`${msb}/${lsb} ${b.type} ${b.id}`); }
    const more = id === 'mc505' ? (part === 9 ? null : ['80/0 0 1', '81/4 0 7']) : []; // banks its routine knows and its own lists leave out; it has no list by part
    const ours = banks.map((b) => `${b.msb}/${b.lsb} ${b.type} ${b.id}`);
    if (more) assert.deepEqual(found.filter((x) => !more.includes(x)), ours); else assert.ok(ours.every((x) => found.includes(x)));
  }
  assert.deepEqual(u.rhythmSets(), T.RHYTHM_BANKS.map((b) => b.count));
});

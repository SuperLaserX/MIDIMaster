// The MP4 and MP5 editors against the units' own operating systems (2.12, 1.15), run in an emulator (tools/kawai/mp_machine.mjs). Skipped without
// the unpacked updates (re/kawai/mp/fw). Messages go in at the unit's MIDI IN; the expected values are what it keeps, shows and sends.
// The checks are here; the files tests/kawai-mp4*-emu.test.js and kawai-mp5*-emu.test.js each run some, so that none takes long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import mp4 from '../../js/devices/defs/kawai-mp4.js';
import mp5 from '../../js/devices/defs/kawai-mp5.js';
import mp8 from '../../js/devices/defs/kawai-mp8.js';
import mp8ii from '../../js/devices/defs/kawai-mp8ii.js';
import * as F from '../../js/devices/defs/kawai-mp-data.js';
import { readParam, writeParam } from '../../js/core/model/memmap.js';

const tool = await import('../../tools/kawai/mp_machine.mjs').catch(() => null), UNIT = { mp4: { def: mp4, file: 'mp4_v212', boot: 2300, edit: 0x42af75, out: 2 }, mp5: { def: mp5, file: 'mp5_v115', boot: 4200, edit: 0xe15586, out: 1 },
  // one program for the MP8 (2.15) and the MP8II (1.15)
  mp8: { def: mp8, file: 'mp8_v215', boot: 4500, edit: 0xe15586, out: 1 }, mp8ii: { def: mp8ii, file: 'mp8_v215', boot: 4500, edit: 0xe15586, out: 1 } };
const path = (k) => new URL(`../../re/kawai/mp/fw/${UNIT[k].file}.mid`, import.meta.url), skip = (!tool || !Object.keys(UNIT).every((k) => existsSync(path(k)))) && 'no firmware';
const load = (kind) => { const m = new tool.MpMachine(kind, tool.unpackUpdate(readFileSync(path(kind)))); m.run(UNIT[kind].boot); m.uart.forEach((u) => { u.out.length = 0; }); return m; };
const upTo = (n) => Array.from({ length: n }, (_, i) => i), ctx = () => ({ channel: 0, data: {} }), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) });
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const now = (m, kind) => { const a = UNIT[kind].edit - m.k.ram; return Uint8Array.from(m.mem.subarray(a, a + 432)); };
/** The bytes that differ, as offset: got / wanted. */
const same = (got, want, what = '', but = () => false) => assert.deepEqual(upTo(want.length).filter((i) => got[i] !== want[i] && !but(i, want[i])).map((i) => `${i}: ${got[i]} / ${want[i]}`), [], what);
/** At the speed of a MIDI cable, or `fast` for a whole memory. No byte may be lost: that would be the emulator's haste, not the unit. */
const FAST = 60 * 32, send = (m, msgs, ms = 400, fast = 0) => { m.fast = fast; for (const x of typeof msgs[0] === 'number' ? [msgs] : msgs) m.midi(Array.from(x)); m.settle(150); m.run(ms); m.fast = 0; assert.ok(!m.overruns, 'a byte was lost'); };
const key = (m, k, ms = 60) => { m.press(...k.split('/').map(Number), ms); m.run(60); }, NEXT = '3/5', UP = '5/4', DOWN = '5/5', SYSTEM = '3/4';
const text = (m) => m.screen().map((l) => l.replace(/[^ -~]/g, ' ')), plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9+-]/g, '');
const dump = (m, kind, page) => { for (let i = 0; i < 4 && !/ SYSTEM /.test(m.screen()[0]); i++) key(m, SYSTEM); for (let i = 0; i < 30 && !text(m).join('|').includes(page); i++) key(m, NEXT); m.uart.forEach((u) => { u.out.length = 0; }); m.fast = FAST; key(m, UP); key(m, UP); m.settle(300); m.fast = 0; const b = m.uart[UNIT[kind].out].out.splice(0), out = []; let c = null; for (const x of b) { if (x >= 0xf8) continue; if (x === 0xf0) c = []; c?.push(x); if (x === 0xf7) { out.push(c); c = null; } } m.run(2500); for (let i = 0; i < 4 && / SYSTEM /.test(m.screen()[0]); i++) key(m, SYSTEM); return out; };

/** What the unit fills in itself: the value of a knob on CC 72-75; on the MP5 bytes 34 and 35 (reserved), and an effect type above 21 or a key-off
 *  effect above 10, as zones that were never used have them; SW as Rotary speed (`rotary`). */
const own = (kind, d) => (i, v) => upTo(4).some((z) => upTo(4).some((k) => d[38 + 4 * z + k] >= 72 && d[38 + 4 * z + k] <= 75 && (i === F.INT(z) + 33 + k || i === F.EXT(z) + 36 + k)))
  || (kind !== 'mp4' && i === 59 && d[58] === 2)
  || (kind !== 'mp4' && (i === 34 || i === 35 || upTo(4).some((z) => (i === F.INT(z) + 42 && v > 10) || ((i === F.INT(z) + 40 || i === F.INT(z) + 41) && d[F.INT(z) + 40] > 21))));
const ROTARY = look(by(mp5.objects[0], 'z1.effectType'), mp5.objects[0].init()).options.filter((o) => /Rotary/.test(o[1])).map((o) => o[0]);
/** SW as Rotary speed: on when the first zone with a Rotary effect has a rate of 64 or more. */
const rotary = (d) => { const z = upTo(4).find((k) => ROTARY.includes(d[F.INT(k) + 40])); return z !== undefined && d[F.INT(z) + 41] >= 64 ? 1 : 0; };
const CHECKS = {};
/** Runs some of the checks for one unit: setups, shows, names, stores, zones, bank2. */
export const check = (kind, ...names) => { for (const n of names) CHECKS[n](kind); };
const parts = (kind) => { const { def } = UNIT[kind], [setup, sound] = def.objects; return { def, setup, sound }; };
CHECKS.setups = (kind) => { const { def, setup, sound } = parts(kind); test(`${kind}: setups go in byte for byte and come back the same from the panel; wrong ones change nothing`, { skip, timeout: 170000 }, () => {
    const m = load(kind), r = dice(7); let d;
    for (let i = 0; i < 6; i++) { d = any(setup, r); send(m, setup.sendAll.build(d, ctx())); same(now(m, kind), d, `setup ${i}`, own(kind, d)); }
    if (kind !== 'mp4') for (const zs of [[], [[0, 63]], [[2, 64]], [[1, 10], [3, 100]], [[1, 100], [3, 10]]]) for (const on of [0, 1]) { const x = setup.init(); x[58] = 2; x[59] = on; for (const [z, v] of zs) { x[F.INT(z) + 40] = ROTARY[0]; x[F.INT(z) + 41] = v; } send(m, setup.sendAll.build(x, ctx())); assert.equal(now(m, kind)[59], rotary(x), `rotary ${JSON.stringify(zs)}`); }
    // a knob of zone 4 on CC 72-75: the unit's own dump then has a byte above 127, which is no SysEx, and the editor refuses it
    const bad = setup.init(); bad[50] = 72; send(m, setup.sendAll.build(bad, ctx())); const sent = dump(m, kind, 'Dump Current'); assert.ok(sent[0].slice(1, -1).some((x) => x > 127)); assert.equal(setup.fromSyx(sent), null);
    for (let i = 38; i < 54; i++) if (d[i] >= 72 && d[i] <= 75) d[i] = 20;
    send(m, setup.sendAll.build(d, ctx()));
    const back = dump(m, kind, 'Dump Current'); assert.equal(back.length, 1); same(setup.fromSyx(back), d, 'read back', own(kind, d)); assert.ok(def.recognise(back[0]));
    const e = any(setup, r), good = setup.sendAll.build(e, ctx())[0], was = now(m, kind);
    for (const [at, v] of [[1, 0x41], [2, 3], [3, 0x30], [5, 0x33]]) { const x = good.slice(); x[at] = v; send(m, [x]); same(now(m, kind), was, `byte ${at} = ${v}`); } send(m, [[...good.slice(0, 300), 0xf7]]); same(now(m, kind), was, 'cut'); send(m, [good]); same(now(m, kind), e, 'and the right one', own(kind, e));
  }); };

CHECKS.shows = (kind) => { const { def, setup, sound } = parts(kind); test(`${kind}: the unit shows what the editor shows`, { skip, timeout: 170000 }, () => {
    const m = load(kind), r = dice(3), show = (k, d) => { const p = look(by(setup, k), d), v = readParam(d, p); return p.options ? p.options.find((o) => o[0] === v)[1] : p.format ? p.format(v) : String(v); };
    const word = { 'On, wide': 'On_W', 'Piano, wide': 'Piano_W', 'Pure major': 'Pure Maj', 'Pure minor': 'Pure min', Pythagorean: 'Pythagor', Werckmeister: 'Werkmeis', Kirnberger: 'Kirnberg', Highest: 'Hi', Lowest: 'Lo', Normal: 'Normal', Sostenuto: 'Sost', 'SW button': 'SW', Aftertouch: 'AFT', 'Rotary slow / fast': 'RTR' };
    const both = [['K.Range Hi', 'high'], ['K.Range Lo', 'low'], ['Vel SW', 'velType'], ['Vel SW val', 'velValue'], ['Vel Comp', 'velComp'], ['Zone Trans', 'transpose'], ['Volume', 'volume'], ['Pan', 'pan'], ['Fine Tune', 'fine'], ['Damper', 'damper'], ['Foot SW', 'footSwitch'], ['Exp Pedal', 'expression'], ['Modulation', 'modulation'], ['Bender', 'bender'], ['Bendr Rng', 'bendRange'], ['Solo Mode', 'soloMode']];
    let seen = 0; const missing = new Set(), names = new Set(), check = (list, d) => { const pages = new Map(); let first = ''; for (let i = 0; i < 64; i++) { key(m, NEXT, 40); m.run(80); const t = text(m)[1], at = t.indexOf('='); if (at < 0) continue; const n = t.slice(0, at).trim(); names.add(n); if (n === first && i > 34) break; first ||= n; pages.set(n, t.slice(at + 1).trim()); }
      for (const [page, k] of list) { const p = look(by(setup, k), d); if (p.hidden) continue; const n = [...pages.keys()].find((x) => x === page) ?? [...pages.keys()].find((x) => x.startsWith(page)); if (!n) { missing.add(page); continue; } let want = show(k, d); want = word[want] ?? want; want = want.replace(/^(Soft|Loud): .*/, '$1').replace(/^CC \d+ Modulation$/, 'MOD').replace(/^CC \d+ Volume$/, 'VOL').replace(/^CC \d+ Pan$/, 'PAN').replace(/^CC \d+ Expression$/, 'EXP').replace(/^CC \d+ Hold$/, 'HLD').replace(/^CC \d+ Sostenuto$/, 'SST').replace(/^CC \d+ Soft$/, 'SFT').replace(/^CC (\d+)$/, '$1').replace(/^64$|^66$|^67$|^10$|^11$|^7$|^1$/, (x) => (k === 'wheelCC' ? { 64: 'HLD', 66: 'SST', 67: 'SFT', 10: 'PAN', 11: 'EXP', 7: 'VOL', 1: 'MOD' }[x] : x)); if (k === 'z1.damper' && want === 'Normal') want = 'Norm'; if (kind !== 'mp4' && want === '0' && /damperReso|stringReso|keyOff/.test(k)) want = 'Off'; if (k === 'z1.pedalEffect') want = String(readParam(d, by(setup, k))); assert.equal(plain(pages.get(n)), plain(want), `${page} (${k}): ${pages.get(n)} / ${want}`); seen++; } };
    for (let i = 0; i < 5; i++) {
      const d = any(setup, r); writeParam(d, by(setup, 'z1.on'), 1); writeParam(d, by(setup, 'z1.mode'), i & 1 ? 2 : 1); d[16] = 0; if (!(i & 1)) { writeParam(d, by(setup, 'z1.tone'), kind !== 'mp4' ? 4 : 0); d[F.INT(0) + 12] = 1; } d[F.INT(0) + 11] = 5; d[F.INT(0) + 21] = 1; d[59] = 0; if (kind !== 'mp4') writeParam(d, by(setup, 'z1.out.keyboard'), 1); if (i & 1) { for (const o of [4, 5, 6, 7, 8]) d[F.EXT(0) + o] = 1; d[F.EXT(0) + 9 + 6] = 1; d[F.EXT(0) + 9 + 15] = 1; }
      send(m, setup.sendAll.build(d, ctx()));
      check([...both.map(([p, k]) => [p, `z1.${i & 1 ? 'out.' : ''}${k}`]), ...(i & 1 ? [['TX Channel', 'z1.out.channel'], ['TX Volume', 'z1.out.sendVolume'], ['TX Cntrl', 'z1.out.sendControls'], ...(kind !== 'mp4' ? [['Keyboard', 'z1.out.keyboard']] : [])] : [['Voicing', 'z1.voicing'], ...(kind === 'mp4' ? [['PedalEffect', 'z1.pedalEffect']] : [...(kind === 'mp8' ? [['DamperEffect', 'z1.damperReso']] : [['Damper Reso', 'z1.damperReso'], ['KeyOffEffect', 'z1.keyOff']]), ['String Reso', 'z1.stringReso']])]),
        ['Strtch', 'stretch'], ['Tempr', 'temperament'], ['TemprKey', 'temperKey'], ['FootSW CC', 'footCC'], ['ExpPdl CC', 'expCC'], ['Master Vol', 'volume'], ...(kind !== 'mp4' ? [['M.WheelCC', 'wheelCC'], ['Left Pedal', 'leftPedal']] : [])], d);
    }
    assert.ok(seen > 80, `${seen} values`); assert.deepEqual([...missing], [], [...names].join(' '));
  }); };

CHECKS.names = (kind) => { const { def, setup, sound } = parts(kind); test(`${kind}: sounds, effects, reverbs and SW functions by their names on the display`, { skip, timeout: 170000 }, () => {
    const m = load(kind), hold = (k) => { const [a, b] = k.split('/').map(Number); m.keys[a] |= 1 << b; m.run(1400); const t = text(m)[1]; m.keys[a] = 0; m.run(200); return t; }, base = setup.init(); base[F.INT(0) + 15] = 1;
    const put = (k, v) => { const d = base.slice(); writeParam(d, by(setup, k), v); send(m, setup.sendAll.build(d, ctx()), 0); for (let i = 0; i < 60 && /Dump/.test(m.screen()[0]); i++) m.run(50); m.run(120); };
    const list = by(setup, 'z1.tone').options; for (const [v, n] of list.filter((_x, i) => i % (kind === 'mp4' ? 4 : 28) === 0 || i === list.length - 1)) { put('z1.tone', v); assert.equal(text(m)[0].slice(1).trim(), n.replace(/^\S+ /, '')); }
    const fx = kind !== 'mp4' ? 'z1.effectType' : 'effectType', num = (t) => { const x = /^\s*(\d+): *(.*)/.exec(t); return [+x[1], plain(x[2])]; };
    for (const [k, button] of [[fx, '1/5'], ['reverbType', '2/5'], ['swType', '0/5']]) for (const [v, n] of by(setup, k).options) { put(k, v); const [i, name] = num(hold(button)); if (k === fx) assert.deepEqual([i, name], [parseInt(n), plain(n.replace(/^\d+ /, ''))]); else { assert.equal(i, v + 1); assert.equal(name, plain(n).replace('sequencer', 'seq')); } }
  }); };

CHECKS.stores = (kind) => { const { def, setup, sound } = parts(kind); test(`${kind}: a store writes all, and the place chosen here plays it`, { skip, timeout: 170000 }, () => {
    const m = load(kind), c = ctx(), T = def._test;
    for (const [o, what, page] of [[sound, 'sounds', 'Dump All Sound'], [setup, 'setups', kind !== 'mp4' ? 'Dump All Setup' : 'Dump All']].filter((x) => x[0])) {
      const [got] = F.dumpsOf(kind, dump(m, kind, page)); assert.equal(got?.what, what); assert.equal(got.list.length, F.COUNT[kind]); T.keep(c, what, got.list); const r = dice(4), per = o.slots.count, bank = o.slots.banks.length - 1, d = any(o, r), i = 9; if (o === sound) d.set(got.list[bank * per + i].slice(8, 10), 8); if (o === setup) F.putName(d, 'Stored here');
      send(m, o.slots.store(bank, i, c, d), 6000, FAST); const [after] = F.dumpsOf(kind, dump(m, kind, page)); after.list.forEach((x, n) => same(x, n === bank * per + i ? d : got.list[n], `${what} ${n}`));
      for (const n of [i, 0, per - 1]) { send(m, o.slots.recall(bank, n, c)); const want = after.list[bank * per + n]; if (o === setup) { same(now(m, kind).slice(2, 16), want.slice(2, 16), 'name'); same(now(m, kind).slice(84), want.slice(84), `setup ${n}`, (k, v) => own(kind, want)(k + 84, v)); } else same(now(m, kind).slice(F.INT(0), F.INT(0) + 6), want.slice(8, 14), `sound ${n}`); }
    }
  }); };

CHECKS.zones = (kind) => { const { def, setup, sound } = parts(kind); test(`${kind}: zone switch, mode, pan and transpose write what the panel writes`, { skip, timeout: 170000 }, () => {
    const m = load(kind), d = setup.init(), put = () => send(m, setup.sendAll.build(d, ctx())), set = (k, v) => writeParam(d, by(setup, k), v), page = (t) => { for (let i = 0; i < 40 && !text(m)[1].includes(t); i++) key(m, NEXT); }; set('z1.mode', 0); put();
    key(m, '0/6'); set('z1.on', 0); same(now(m, kind), d, 'zone off', own(kind, d)); set('z1.on', 1); put(); for (const v of [2, 1]) { page('Zone Mode'); for (let i = 0; i < 3 && now(m, kind)[21] !== v; i++) key(m, UP); set('z1.mode', v); same(now(m, kind).slice(18), d.slice(18), `mode ${v}`); }
    put(); page('Pan'); key(m, DOWN); set('z1.pan', 63); same(now(m, kind).slice(18), d.slice(18), 'pan');
  }); };
CHECKS.bank2 = () => test('mp4: 64 setups with Setup Bank on 2: nothing is stored (why the page asks for bank 1)', { skip, timeout: 170000 }, () => {
  const m = load('mp4'), [got] = F.dumpsOf('mp4', dump(m, 'mp4', 'Dump All')), list = got.list.map((d) => Uint8Array.from(d)); F.putName(list[0], 'Other'); for (let i = 0; i < 4 && !/ SYSTEM /.test(m.screen()[0]); i++) key(m, SYSTEM); for (let i = 0; i < 30 && !text(m).join('|').includes('Setup Bank'); i++) key(m, NEXT); assert.match(text(m).join('|'), /Setup Bank/); key(m, UP); key(m, SYSTEM);
  send(m, F.buildAll('mp4', list), 6000, FAST); const [after] = F.dumpsOf('mp4', dump(m, 'mp4', 'Dump All')); after.list.forEach((x, i) => same(x, got.list[i], `setup ${i}`));
});

// The checks of an arranger editor against the unit's own program in our SH-3 or SH-4 board (tools/yamaha/arranger_sh3_emu.mjs, arranger_sh4_emu.mjs), for
// every unit that the boards run: arrangerTests(def, unit, facts). Skipped without the image, which is not in git. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { formatParam, paramRange, readParam, writeParam } from '../../js/core/model/memmap.js';

const board = async (n) => { const tool = new URL(`../../tools/yamaha/arranger_${n}_emu.mjs`, import.meta.url); return existsSync(tool) ? import(tool) : null; }, SH3 = await board('sh3'), SH4 = await board('sh4');
const list = (m) => (!m?.length ? [] : typeof m[0] === 'number' ? [m] : m), hex = (m) => Buffer.from(m).toString('hex'), own = (s) => Buffer.from(s.replace(/ /g, ''), 'hex');
const same = (a, b, what) => { const i = Array.from(a).findIndex((x, k) => x !== b[k]); assert.ok(i < 0, `${what}: byte ${i.toString(16)} is ${a[i]}, not ${b[i]}`); };

/** facts: { identity: its answer, blocks: how many insertion blocks, held: how many it answers for (the ones past blocks take no part), types: how many effect types the four kinds of blocks have together, harmonies: how many harmony types,
 *  unlike: { page: the labels that XG On leaves as the panel has them }, leds: the number of the lamp of Right 1, Right 2, Left (null: a part that is always on; no list: a unit without lamps, see at.parts),
 *  at: where the program keeps what the messages set: { organ, tempo (microseconds), chord, pitch, pitchPart, harmony, octave, parts: [addresses] (127 for a part that is on), section: the number of the section that plays, depths: { label: address } },
 *  setting: the routine (id, what) that gives a setting or its text, organSwap: true for a program that keeps the attack mode before the response, eqTaken: true for one that takes its master EQ, kits: two kits whose notes start with other values, kitStays: true for one whose kits all start alike,
 *  styles: the routines that find the file of a style number: { set (record, number), find (drive, record, path), end (record, result), path (record, path), buf: the record, dev: where the address of the drive is },
 *  screen: the tables of its microphone page: { text: the routine (format, value) that writes a value, names: the names of the settings with their formats, harmony: the routine (MSB, LSB) that finds the settings of a harmony type, records: the settings of the effect types, list: [address, how many, size, place of the MSB] of the vocal effects, table: which record each has, effects: the same list of all the other effects; the records of its five uses follow it } } */
export function arrangerTests(def, unit, facts, part) {
  const E = SH4?.UNITS[unit] ? SH4 : SH3, opt = { skip: E?.haveArranger(unit) ? false : 'the flash image is not here' }, X = def._test.X, name = def._test.name ?? unit;
  const obj = (k) => def.objects.find((o) => o.key === k), ctx = { deviceId: 0, channel: 0, names: {}, data: {} };
  let u = null;
  /** part: which groups of the tests, of 'settings effects panel setup', so that the files of a slow unit run side by side; none: all of them. */
  const group = (name) => (!part || part.split(' ').includes(name) ? test : () => {}), settingsTest = group('settings'), effectsTest = group('effects'); if (part && !facts.screen) throw new Error('only the late units have parts');
  const ask = (a) => { u.sent.length = 0; u.midiIn.push(0xf0, 0x43, 0x20, 0x4c, ...a, 0xf7); u.run(6e6, () => u.sent.at(-1) === 0xf7); const r = E.messages(u.sent).find((m) => m[2] === 0); return r ? r.slice(9, -2) : null; };
  /** One boot serves every test; each starts with XG On. */
  function open() {
    if (u === false) throw new Error('the program did not start'); if (!u) { u = false; u = new E.Arranger(unit).boot(); }
    const send = (o, ms = 4) => { for (const m of list(o)) { assert.equal(def.neverSend(m), null, hex(m)); u.talk(m, ms); } };
    const request = async (m, match, get) => { u.sent.length = 0; u.midiIn.push(...m); let r; u.run(1.5e7, () => u.sent.at(-1) === 0xf7 && (r = E.messages(u.sent).map((x) => Uint8Array.from(x)).find((x) => match(x)))); if (!r) throw new Error(`no answer to ${hex(m)}`); return get(r); };
    const g = { ctx, objectData: ctx.data, emit() {}, client: { request: async (m, { match }) => ({ raw: await request(m, (r) => match(null, r), (r) => r) }) } };
    u.talk(own('f0 43 10 4c 00 00 7e 00 f7'), 500);
    return { send, read: (k) => obj(k).fetch({ g, ctx, send, toast() {}, request, obj: obj(k), data: obj(k).init() }) };
  }

  settingsTest(`${unit}: the unit names itself, and has the insertion blocks of the editor`, opt, () => {
    open(); assert.equal(hex(E.messages(u.talk(own('f0 7e 7f 06 01 f7'), 60))[0]), facts.identity); assert.equal(X.INSERTIONS, facts.blocks);
    const all = facts.held ?? facts.blocks; for (let i = 0; i <= all; i++) assert.equal(!!ask([3, i, 0]), i < all, `block ${i}`);
    for (let i = facts.blocks; i < all; i++) { u.talk([0xf0, 0x43, 0x10, 0x4c, 3, i, 0x0c, 0, 0xf7], 20); assert.equal(ask([3, i, 0])[12], 127, `block ${i} takes no part`); }
  });

  settingsTest(`${unit}: after XG On the pages are as the editor shows them`, opt, async () => {
    const { read } = open();
    for (const k of ['system', 'parts']) { // the microphone keeps the settings of the panel; the values of the drum kits are in the ROM that is not there
      const real = await read(k), d = obj(k).init(), bad = obj(k).params.filter((p) => !{ ...p, ...p.dynamic?.(d, ctx) }.hidden && !((k === 'parts' && p.label === 'Volume') || facts.unlike?.[k]?.test(p.label)) && readParam(real, p) !== readParam(d, p));
      assert.deepEqual(bad.slice(0, 8).map((p) => `${k} ${p.section ?? ''} ${p.label}: ${readParam(real, p)}, not ${readParam(d, p)}`), []);
    }
  });

  settingsTest(`${unit}: every setting sent live reads back`, opt, async () => {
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

  settingsTest(`${unit}: the unit ${facts.eqTaken ? 'takes' : 'keeps'} its master EQ ${facts.eqTaken ? 'over' : 'against'} MIDI, as the editor says`, opt, async () => {
    const { send, read } = open(), was = await read('effects'), o = obj('effects'), p = o.params.find((x) => x.section === 'eq' && /Gain/.test(x.label)), d = Uint8Array.from(was);
    writeParam(d, p, readParam(was, p) === 70 ? 71 : 70); send(o.sendParam(p, readParam(d, p), d, ctx), 20);
    if (facts.eqTaken) { assert.equal(readParam(await read('effects'), p), readParam(d, p)); assert.doesNotMatch(o.note, /master EQ/); return; }
    assert.equal(readParam(await read('effects'), p), readParam(was, p)); assert.match(o.note, /master EQ/);
  });

  effectsTest(`${unit}: every effect type is kept, and starts with the values the editor knows`, opt, () => {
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

  settingsTest(`${unit}: the harmony types are kept`, opt, () => {
    open(); const type = obj('mic').params.find((p) => p.kind === 'harmonyType'); assert.equal(type.options.length, facts.harmonies);
    for (const [v, label] of type.options) { u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, 0, v >> 7, v & 127, 0xf7], 12); assert.deepEqual(ask([4, 0, 0]).slice(0, 2), [v >> 7, v & 127], label); }
  });

  // ---- the settings of the harmony and of the vocal effect: ranges as the program keeps them, names and texts as its screen has them
  const words = { freq: 'frequency', fb: 'feedback', dump: 'damp', rev: 'reverb', diff: 'difference', harm: 'harmony', trans: 'transpose', tbl: 'table', sft: 'shift', form: 'formant', formantshift: 'formant shift', speaker: 'speaker type', spd: 'speed', sp: 'speaker', init: 'initial', inputlevel: 'input level', conect: 'connect', course: 'coarse', mod: 'modulation', rotr: 'rotor', rot: 'rotor', hrn: 'horn', wah: 'wah', osc: '', sus: 'sustain', 'dist+': 'dist', dyna: '', cmp: 'comp', of: '', time: '', control: '', 'depth(am)': 'depth(am)' };
  const alike = { 'er/rev balance': 'er/reverb balance', 'speaker type type': 'speaker type', 'phase offset': 'phase shift offset' };
  /** Short names of the screens that the words above do not cover: "the screen = the reference". */
  const NAMES = new Set('output level1 = output level 1|output level2 = output level 2|feedback delay1 = feedback delay 1|feedback delay2 = feedback delay 2|cutoff offset = cutoff frequency offset|dist output = dist output level|lfo pitch depth = lfo pmod depth|lfo amp depth = lfo amod depth|wah cutoff freq = wah cutoff frequency offset|hpf cutoff = hpf cutoff frequency|lpf cutoff = lpf cutoff frequency|s-f time of r = slow-fast time of rotor|s-f time of h = slow-fast time of horn|low/high = low/high balance|vibrate speed = rotor speed|vibrate depth(am) = am depth|vibrate depth(pm) = pm depth|vibrate sw = rotor sw|fb delay1 = feedback delay 1|fb delay2 = feedback delay 2|delay ctl = delay ctrl|sp air = speaker air|master = master volume|edge(clip curve) = edge (clip curve)|eq low (dist) = dist eq low gain|eq mid (dist) = dist eq mid gain|dist eq low = dist eq low gain|dist eq mid = dist eq mid gain|ambiance = ambience'.split('|'));
  const plain = (s) => { const t = s.toLowerCase().replace(/[.]/g, ' ').replace(/(harm(?:ony)?) ?([123])/g, '$1 $2').split(/ +/).filter(Boolean).map((w) => words[w] ?? w).filter(Boolean).join(' '); return alike[t] ?? t; };
  const value = (s) => s.toLowerCase().replace(/[\s()]/g, '').replace(/oct\.$/, 'oct').replace(/cent$/, 'c').replace(/(\.\d*?)0+(?=[a-z]|$)/, '$1').replace(/\.(?=[a-z]|$)/, '').replace(/^\+0(?=\D|$)/, '0').replace('*', 'x').replace(/^([\d.]+)s$/, (m, a) => (a.length > 4 ? `${Math.round(a * 10000) / 10}ms` : m)).replace(/^\+(?=\d)/, '').replace('min', '-\u221edb').replace(/^32th/, '32nd').replace(/^invers$/, 'inverse');
  const SHORT = { transis: 'transistor', vintage: 'vintagetube', megaphn: 'megaphone', pwrbass: 'powerbass', '4.5khz': '4.4khz', higain: 'hi-gain' }, seen = new Set(), unlike = new Set();
  // facts.screen.slip: settings whose list has a mistake in the program (docs/devices/yamaha-psr-s950.md)
  /** Settings of the harmony that the screen shows with a list of its own (place of the first text in facts.screen.lists), not with the text routine. */
  const lists = new Map([['vhn1', 0], ['vhn9', 171], ['vhn11', 178], ['vhn12', 190], ['vhn17', 3], ['vhn18', 163], ['vhn19', 193]]);
  /** One setting as the editor has it (s) against record i of the program's names: its name, and the text of every value. */
  function asOnScreen(s, i, what) {
    const S = facts.screen, r = paramRange(s), key = `${i}/${s.label}/${r.min}/${r.max}/${formatParam(s, r.min)}/${formatParam(s, r.max)}`; assert.ok(i > 0, `${what} ${s.label}`); if (seen.has(key)) return; seen.add(key);
    const f = u.rd(S.names + 8 * i + 4, 1) & 255, name = u.text(u.rd(S.names + 8 * i, 4) >>> 0); if (plain(name) !== plain(s.label) && !NAMES.has(`${name} = ${s.label}`.toLowerCase())) unlike.add(`${name}, not ${s.label}`);
    if (S.slip?.includes(s.key)) return;
    for (let v = r.min; v <= r.max; v += r.max > 999 ? 211 : 1) { const t = value(u.text(lists.has(s.key) ? u.rd(S.lists + 4 * (lists.get(s.key) + v), 4) >>> 0 : u.call(S.text, f, v))), e = value(formatParam(s, v)); if (t !== e && SHORT[t] !== e && `${t}ms` !== e) { unlike.add(`${what} ${s.label} ${v}: ${t}, not ${e}`); break; } }
  }
  /** Every setting that a type shows: its lowest and highest value sent and read back, its name and texts against the program. */
  function settings(send, rows, show, back, unitRow, what) {
    const used = rows.map((p) => ({ p, s: show(p), i: unitRow(p) })).filter(({ s }) => !s.hidden);
    for (const end of ['min', 'max']) {
      const d = back(); for (const { p, s } of used) { const v = paramRange(s)[end]; writeParam(d, s, v); send(obj('mic').sendParam(p, v, d, ctx), 6); }
      const real = back(); for (const { p, s } of used) assert.equal(readParam(real, p), paramRange(s)[end], `${what} ${s.label}`);
    }
    for (const { p, s, i } of used) asOnScreen({ ...p, ...s }, i, what);
    return used.length;
  }
  if (facts.screen) effectsTest(`${unit}: the settings of every effect type have the names and texts of the program`, opt, () => {
    open(); const S = facts.screen, o = obj('effects'), [at, n, size, msb] = S.effects, row = new Map(Array.from({ length: n }, (_, i) => [(u.rd(at + size * i + msb, 1) & 255) * 128 + (u.rd(at + size * i + msb + 1, 1) & 255), i])); let count = 0; seen.clear(); unlike.clear();
    for (const [col, p] of o.params.filter((x) => x.kind === 'fxType' || x.kind === 'insType').slice(0, 4).entries()) for (const [v, label] of p.options) {
      if (!v || v >> 7 === 64) continue;
      const d = o.init(); writeParam(d, p, v); p.after(d, v); const rec = S.records + 156 * (u.rd(at + size * n + 10 * row.get(v) + 2 * col, 2) & 0xffff), of = (k) => ((u.rd(rec + 4 + 4 * k, 4) >>> 0) - S.names) / 8, shown = new Set();
      assert.ok(row.has(v), label);
      for (const q of o.params.filter((x) => x.section === p.section && x !== p && x.dynamic && /parameter \d+$/.test(x.label))) { const k = Number(/ (\d+)$/.exec(q.label)[1]) - 1, s = { ...q, ...q.dynamic(d) }; if (s.hidden || k > 15) continue; s.label = s.help && !/parameter/.test(s.help) && /parameter \d+$/.test(s.label) ? s.help : s.label; shown.add(k); if (!of(k) && s.label === 'Dry/Wet' && col < 2) continue; asOnScreen(s, of(k), `${p.section} ${label}`); count++; }
      for (let k = 0; k < 16; k++) assert.ok(!of(k) || shown.has(k), `${p.section} ${label}: parameter ${k + 1} is not in the editor`);
    }
    assert.deepEqual([...unlike].slice(0, 60), []); assert.ok(count > 7000, String(count));
  });
  const micData = () => { const d = obj('mic').init(); for (const [a, n] of [[0, 13], [0x20, 6], [0x26, 32], [0x60, 24], [0x7a, 6]]) d.set(ask([4, 0, a]), 0x20 + a); return d; };
  const late = { skip: opt.skip || (facts.screen ? false : 'not in this unit') };
  if (facts.screen) settingsTest(`${unit}: the settings of the harmony types have the ranges, names and texts of the program`, late, () => {
    const { send } = open(), S = facts.screen, o = obj('mic'), rows = o.params.filter((p) => /^vhn\d+$/.test(p.key)); let count = 0;
    for (const [m, l] of [[12, 1], [12, 33], [89, 0], [90, 0], [91, 0], [92, 0], [64, 0]]) {
      u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, 0, m, l, 0xf7], 20); const own = u.call(S.harmony, 12, 1), d = micData(), show = (p) => ({ ...p, ...p.dynamic(d) });
      count += settings(send, rows, show, micData, (p) => u.rd(own + 2 * Number(p.key.slice(3)), 2) & 0xffff, `${m}/${l}`);
      const shown = new Set(rows.filter((p) => !show(p).hidden).map((p) => p.addr[2]));
      const rest = Array.from({ length: 0x46 }, (_, a) => a).filter((a) => a >= 2 && (a < 12 || a >= 0x20) && !shown.has(a)), all = (v) => { for (const a of rest) u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, a, v, 0xf7], 4); return micData(); };
      const [high, one] = [all(127), all(1)]; if (m !== 64) for (const a of rest) assert.equal(one[0x20 + a], high[0x20 + a], `${m}/${l}: ${a.toString(16)} has no setting`);
    }
    assert.deepEqual([...unlike], []); assert.ok(count > 150, String(count));
  });
  if (facts.screen) settingsTest(`${unit}: the vocal effects are those of the program, with its settings and texts`, late, () => {
    const { send } = open(), S = facts.screen, o = obj('mic'), type = o.params.find((p) => p.kind === 'vocalType'), rows = o.params.filter((p) => /^vhFxP\d+$/.test(p.key)), [at, n, size, msb] = S.list; let count = 0;
    assert.deepEqual(type.options.slice(0, n).map(([v]) => v), Array.from({ length: n }, (_, i) => (u.rd(at + size * i + msb, 1) & 255) * 128 + (u.rd(at + size * i + msb + 1, 1) & 255)));
    if (size > 40) assert.deepEqual(type.options.slice(0, n).map(([, t]) => t), Array.from({ length: n }, (_, i) => u.text(at + size * i)));
    for (const [i, [v, label]] of type.options.entries()) {
      const d = o.init(); writeParam(d, type, v); type.after(d, v); u.talk([0xf0, 0x43, 0x10, 0x4c, 4, 0, 0x60, v >> 7, v & 127, 0xf7], 20); const real = micData(), show = (p) => ({ ...p, ...p.dynamic(real) });
      assert.equal(readParam(real, type), v, label); if (v) same(real.slice(0x80, 0xa0), Uint8Array.from([...d.slice(0x80, 0x94), ...real.slice(0x94, 0x9a), ...d.slice(0x9a, 0xa0)]), label);
      const rec = S.records + 156 * (i < n ? u.rd(S.table + 2 * i, 2) & 0xffff : -1), unitRow = (p) => (i < n ? ((u.rd(rec + 4 * Number(p.key.slice(5)), 4) >>> 0) - S.names) / 8 : 0);
      if (i >= n) continue;
      count += settings(send, rows, show, micData, unitRow, label); assert.equal(rows.filter((p) => !show(p).hidden).length, rows.filter((p) => unitRow(p) > 0).length, label);
    }
    assert.deepEqual([...unlike], []); assert.ok(count > 200, String(count));
  });

  const panelTest = group('panel'), setupTest = group('setup');
  panelTest(`${unit}: the program takes the messages of the pages Organ Flutes and Panel`, opt, () => {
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
  if (facts.at.section) panelTest(`${unit}: a style plays the sections of the page Panel, at its tempo and chord`, opt, () => {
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

  /** The program's routine for a setting (id, 0 = its value, 7 = the text of its value), called between two of its instructions. */
  const call = (id, op, w = op ? -1 : 0) => { const c = u.cpu, k = Object.entries(c).filter(([, v]) => typeof v !== 'object' && typeof v !== 'function').map(([n, v]) => [n, v]), r = c.r.slice(), end = 0x8c00fff0; c.r[15] -= 0x400; c.r[4] = id; c.r[5] = op; c.r[6] = op ? -1 : 0; c.r[7] = w; c.pr = end | 0; c.pc = facts.setting | 0; c.sleeping = false; c.sr |= 0x10000000; let n = 0; while ((c.pc >>> 0) !== end && n++ < 400000) c.step(); assert.ok(n < 400000); const v = c.r[0]; for (const [q, x] of k) c[q] = x; c.r.set(r); return v; };
  const text = (id) => { let s = ''; for (let p = call(id, 7) >>> 0; s.length < 40; p++) { const x = u.rd(p, 1) & 255; if (!x) break; s += String.fromCharCode(x); } return s; };
  if (facts.setting) setupTest(`${unit}: Harmony/Echo, every setting with the unit's own texts`, opt, () => {
    const { send } = open(), P = (key) => obj('panel').params.find((x) => x.key === key); const d = obj('panel').init();
    const put = (key, v) => { P(key).set ? P(key).set(d, v) : writeParam(d, P(key), v); send(P(key).send(v, ctx, d), 120); };
    put('heon', 127); assert.equal(call(0xf04, 0), 127); put('heon', 0); assert.equal(call(0xf04, 0), 0);
    for (const [i, name] of P('hetype').options) { put('hetype', i); assert.equal(text(0xf0b), name); const s = P('hespeed').dynamic(d).options ?? []; assert.equal(s.length, i > 13 ? 4 : 0); for (const [v, t] of s) { put('hespeed', v); assert.equal(text(0xf07), t, `${name} ${t}`); assert.equal(text(0xf0b), name); } }
    put('hetype', 0); for (const [v, t] of P('heassign').options) { put('heassign', v); assert.equal(text(0xf08), t); } for (const v of [127, 0]) { put('hechordOnly', v); assert.equal(call(0xf09, 0), v); }
    for (const v of [0, 33, 127]) { put('hevolume', v); assert.equal(call(0xf06, 0), v); put('hetouch', 127 - v); assert.equal(call(0xf0a, 0), 127 - v); }
  });

  if (facts.styleChannels) setupTest(`${unit}: split points, tap, style channels, pads, speaker and Master Compressor, with the unit's own values and texts`, opt, () => {
    const { send } = open(), P = (key) => obj('panel').params.find((x) => x.key === key), d = obj('panel').init(), put = (key, v) => { writeParam(d, P(key), v); send(P(key).send(v, ctx, d), 200); }, flat = (t) => t.replace(/[^\x20-\x7e]/g, 'b');
    const bytes = (at, n) => Array.from({ length: n }, (_, i) => u.rd(at + i, 1) & 255), check = (key, id, vals) => { for (const v of vals) { put(key, v); assert.equal(call(id, 0), v, `${key} ${v}`); assert.equal(flat(text(id)), formatParam(P(key), v), key); } };
    check('splitLeft', 0xe, [60, 44, 80]); check('splitStyle', 0xd, [55, 90, 46]); assert.equal(call(0xe, 0), readParam(d, P('splitLeft'))); put('splitLeft', 40); assert.equal(call(0xd, 0), 40); put('splitLeft', 54);
    for (const [v, t] of P('tapSound').options) { put('tapSound', v); assert.equal(call(0xf25, 0), v); assert.equal(text(0xf25), t); } for (const v of [0, 127, 50]) { put('tapVelocity', v); assert.equal(call(0xf26, 0), v); } put('tapSound', 42);
    for (const i of [0, 7, 3]) { put(`styleChannel${i}`, 0); assert.deepEqual(bytes(facts.styleChannels, 8), [...d.slice(54, 62)]); } for (const i of [0, 7, 3]) put(`styleChannel${i}`, 127); assert.deepEqual(bytes(facts.styleChannels, 8), Array(8).fill(127));
    if (P('padBank')) for (const [v, t] of P('padBank').options.slice(1)) { put('padBank', v); assert.equal(call(0xfa3, 0), v - 1); assert.ok(u.text(facts.pads).startsWith(`${t.slice(4)}.`), `${t}: ${u.text(facts.pads)}`); }
    if (!facts.comp) return;
    const [C, D] = facts.comp, ids = { 6: C, 0: C + 1, 1: C + 2, 2: C + 3, 3: C + 4, 4: C + 5, 5: C + 6, 7: D, 8: D + 1, 9: D + 2 };
    /** The text of any value of a setting: the routine with the value as its fourth argument. */
    const shown = (id, v) => { let s = ''; for (let p = call(id, 7, v) >>> 0; s.length < 40; p++) { const x = u.rd(p, 1) & 255; if (!x) break; s += String.fromCharCode(x); } return s; };
    for (const [v, t] of P('speaker').options) { put('speaker', v); assert.equal(call(0xffd, 0), v); assert.equal(text(0xffd), t); } put('speaker', 0);
    for (const v of [127, 0, 127]) { put('comp6', v); assert.equal(call(C, 0), v); }
    for (const n of [2, 3, 4, 5, 7, 8, 9]) { const p = P(`comp${n}`); for (const v of [p.min, p.max, 64, 60]) { put(p.key, v); assert.equal(call(ids[n], 0), v, p.label); const t = shown(ids[n], v); assert.equal(t.replace('+0', '0'), formatParam(p, v).replace('+0', '0'), p.label); } }
    for (const [v, t] of P('comp0').options) { put('comp2', 70); put('comp0', v); assert.equal(call(ids[0], 0), v); assert.equal(shown(ids[0], v).toUpperCase(), t); for (const n of [1, 2, 3, 4, 5, 7, 8, 9]) assert.equal(call(ids[n], 0), readParam(d, P(`comp${n}`)), `${t}: ${n}`); }
    for (const [v, t] of P('comp1').options) { put('comp1', v); assert.equal(call(ids[1], 0), v); assert.equal(shown(ids[1], v), t); } put('comp0', 0);
  });

  if (facts.styles) panelTest(`${unit}: the list of styles is the one of the program, and the message selects one`, opt, () => {
    const { send } = open(), S = facts.styles, p = obj('panel').params.find((x) => x.key === 'style'), path = S.buf + 0x60, dev = u.rd(S.dev, 4) >>> 0, was = Array.from({ length: 0x200 }, (_, i) => u.ram[(S.buf + i) & (u.ram.length - 1)]), fill = (get) => { for (let i = 0; i < 0x200; i++) u.ram[(S.buf + i) & (u.ram.length - 1)] = get(i); };
    const file = (id) => { fill(() => 0); u.call(S.set, S.buf, id); u.call(S.end, S.buf, (u.call(S.find, dev, S.buf, path) << 24) >> 24); u.call(S.path, S.buf, path); return u.text(path) ? { folder: u.text(path).split('/').slice(2).filter((x, i, a) => x && a.indexOf(x) === i).join(' / '), name: u.text(S.buf).replace(/\.[^.]*\.[^.]*$/, '') } : null; };
    const folders = obj('panel').params.find((x) => x.key === 'styleGroup').options.map(([, n]) => n), wrong = [];
    for (const [v, label] of p.options.slice(1)) { const d = obj('panel').init(); p.set(d, v); const f = file((v - 1) * 2); if (!f || `${String(v).padStart(3, '0')} ${f.name}` !== label || f.folder !== folders[d[28]]) wrong.push(`${label} (${folders[d[28]]}): ${f?.name} (${f?.folder})`); }
    const past = file((p.options.length - 1) * 2); fill((i) => was[i]); assert.deepEqual(wrong.slice(0, 5), []); assert.equal(past, null, 'one more number');
    const names = () => { const s = u.ram.toString('latin1'); return (n) => s.split(`${n}.`).length - 1; };
    for (const v of [3, 40, p.options.length - 3]) { const n = p.options.find(([x]) => x === v)[1].slice(4), d = obj('panel').init(), before = names()(n); p.set(d, v); send(p.send(v, ctx, d), 900); assert.ok(names()(n) > before, `${n}: its file is not in use`); }
  });

  if (facts.kits || facts.kitStays) panelTest(`${unit}: the drum setup shows the values that the unit's kits start with`, opt, async () => {
    const { send, read } = open(), kit = async ([m, p]) => { send([0xb9, 0, m, 0x20, 0, 0xc9, p], 300); return read('drums'); };
    if (facts.kitStays) { const first = await read('drums'); same(first, obj('drums').init(), 'drums'); same(await kit([127, 24]), first, 'another kit'); return; }
    const [a, b] = [await kit(facts.kits[0]), await kit(facts.kits[1])]; assert.ok(a.filter((x, i) => x !== b[i]).length > 8);
    for (const note of [36, 42]) assert.deepEqual(ask([0x30, note, 0]), Array.from(b.slice((note - 13) * 16, (note - 12) * 16)), `note ${note}`);
  });
}

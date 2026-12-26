// The GR-1 editor against the unit's own control program (v1.04), run in an emulator (tools/roland/gr/gr1.mjs). Skipped without the firmware
// (z:/firmwares/Roland) or the tool. The expected values are what the program keeps and shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/devices/defs/roland-gr1-params.js';
import def from '../js/devices/defs/roland-gr1.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = await import('../tools/roland/gr/gr1.mjs').catch(() => null), rom = tool?.firmware?.() ?? null, skip = !rom && 'no firmware';
const upTo = (n) => Array.from({ length: n }, (_, i) => i), [patch, system, song] = def.objects, ctx = { channel: 10, deviceId: 16, data: {} };
const PATCHES = 0xa000, TONES = 0xb000, SYSTEM = 0xb100, EDIT = 0xb498, EDIT_TONES = 0xb47c, SONG = 0xc400, KEPT = 0x3aca;
const dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const any = (obj, roll) => { const d = obj.init(); for (const p0 of obj.params) { const p = { ...p0, ...(p0.dynamic?.(d, ctx) ?? {}) }; writeParam(d, p0, p.options ? p.options[roll(p.options.length)][0] : p.min + roll(p.max - p.min + 1)); } if (obj === patch) P.putName(d, `T ${roll(999)}`); return d; };
const at = (m, a, n) => Uint8Array.from(m.ram.slice(a, a + n));
const stored = (m, n) => Uint8Array.from([...at(m, PATCHES + 64 * n, 64), ...at(m, TONES + 4 * n, 4)]);
const same = (got, want, what = '') => assert.deepEqual(upTo(want.length).filter((i) => got[i] !== want[i]).map((i) => `${i}: ${got[i]} / ${want[i]}`), [], what);
/** A unit whose memory the editor filled: started with our system settings (an empty memory leaves its Device ID at 1), then sent a system, 64 patches and a song. */
let filled = null; const roll = dice(11), bank = upTo(64).map(() => any(patch, roll)), sys = P.initSystem(), own = any(song, roll);
const start = (nvram) => new tool.Gr1({ rom, nvram }).boot(7000);
/** To an item of the BLK DUMP page: 0 SONG, 1 PATCHALL, 3 RECV. */
const page = (m, item) => { m.key(6, 2, 1300); for (const _ of upTo(3)) m.key(1, 0, 120); m.key(5, 2, 200); for (const _ of upTo(item)) m.key(1, 0, 120); return m.lcd(); };
const send = (m, msgs) => { for (const x of msgs) m.midi([x], { gap: 0, quiet: def.gapAfter(x) }); m.ms(300); };
const unit = () => { if (!filled) { const first = start(null).nvram; first.set(P.initSystem(), SYSTEM - 0xa000); const m = start(first); assert.equal(page(m, 3).trim(), 'RECV'); send(m, def.tidySend([...P.systemMessages(sys, 16), ...bank.flatMap((d, i) => P.patchMessages(d, i)), ...song.sendAll.build(own, ctx)], ctx)); filled = m.nvram; } return start(filled); };

test('a send is kept as sent: system, 64 patches, the song', { skip, timeout: 170000 }, () => {
  const m = unit(); same(at(m, SYSTEM, 30), sys, 'system'); bank.forEach((d, i) => same(stored(m, i), d, `patch ${i}`)); same(at(m, SONG, KEPT), own.slice(0, KEPT), 'song');
});

test('the unit\'s own dumps are read, and built again byte for byte', { skip, timeout: 170000 }, () => {
  for (const [item, count, build] of [[1, 129, () => [...bank.flatMap((d, i) => P.patchMessages(d, i)), ...P.systemMessages(sys)]], [0, 236, null]]) {
    const m = unit(); page(m, item); m.key(5, 2, 900); m.out = []; m.key(5, 2, 200); let n = -1; for (let i = 0; i < 40 && m.out.length !== n; i++) { n = m.out.length; m.ms(1500); }
    const msgs = []; let c = null; for (const b of m.out.filter((x) => x < 0xf8)) { if (b === 0xf0) c = []; c?.push(b); if (b === 0xf7) { msgs.push(c); c = null; } }
    assert.equal(msgs.length, count); assert.ok(msgs.every(def.recognise)); if (build) assert.deepEqual(msgs, build()); else { const got = P.collect(msgs).song; same(got.slice(0, KEPT), own.slice(0, KEPT)); assert.deepEqual(P.songMessages(got), msgs); }
  }
});

test('Send and Live to the patch that plays are heard at once; Program Change selects', { skip, timeout: 170000 }, () => {
  const m = unit(); m.midi([patch.slots.recall(0, 63, ctx)], { quiet: 400 }); same(at(m, EDIT, 64), bank[63].slice(0, 64), 'selected'); assert.equal(page(m, 3).trim(), 'RECV');
  for (const _ of upTo(3)) { const d = any(patch, roll); send(m, patch.sendAll.build(d, ctx)); same(stored(m, 63), d, 'stored'); same(at(m, EDIT, 64), d.slice(0, 64), 'plays'); same(at(m, EDIT_TONES, 4), d.slice(64), 'tones'); }
  for (const _ of upTo(2)) m.key(1, 2, 300); m.midi([patch.slots.recall(0, 9, ctx)], { quiet: 400 }); same(at(m, EDIT, 64), bank[9].slice(0, 64), 'after RECV');
});

// ------------------------------------------------------------------ the display
const num = (v, w) => String(v).padStart(w), PAN = (v) => (v === 0 ? 'PAN RNDM' : null), onOff = (t) => (v) => `${t}${num(v ? 'ON' : 'OFF', 8 - t.length)}`, value = (t) => (v) => `${t}${num(v, 8 - t.length)}`, pick = (t, l) => (v) => `${t}${l[v]}`;
/** Walks one page: every item with INC to its end, then DEC through all its values. The display must show what `texts` says for the bytes. */
function walk(m, from, base, items) {
  for (let i = 0; i < items.length; i++) {
    const [p, text] = items[i], size = p.params.length; if (text) {
      const q = p.q, all = q.options ? q.options.map(([v]) => v) : upTo(q.max - q.min + 1).map((v) => v + q.min);
      for (const _ of all) m.key(1, 1, 12); m.key(1, 1, 200); const seen = [];
      for (const v of all.toReversed()) { const got = readParam(at(m, base, size), q); assert.equal(got, v, `${q.key}: ${got} / ${v}`); const want = text(v), lcd = m.lcd(); if (want !== null) assert.equal(lcd.replace(/ /g, ''), want.replace(/ /g, ''), `${q.key} ${v}`); seen.push(lcd); m.key(0, 2, 30); }
      assert.equal(new Set(seen).size, all.length, q.key);
    }
    m.key(1, 0, 120);
  }
}
const openPage = (row, n) => { const m = unit(); m.midi([patch.slots.recall(0, 2, ctx)], { quiet: 400 }); m.key(row, 2, 1300); for (const _ of upTo(n)) m.key(1, 0, 120); m.key(5, 2, 200); return m; };
const items = (params, list) => list.map(([k, text]) => [{ params, q: params.find((p) => p.key === k) }, text]);

test('the display shows what the editor shows: the patch', { skip, timeout: 170000 }, () => {
  const size = { length: 64 }, tone = (t) => [[`detune${t}`, value('DTUN')], [`vibratoRateChange${t}`, value('R-CHNG')], [`pan${t}`, PAN], ...[['attack', 'ATAK'], ['decay', 'DECY'], ['release', 'RELS'], ['cutoff', 'COFF'], ['resonance', 'RESO'], ['vibratoDepth', 'VBDP'], ['vibratoRate', 'VBRT']].map(([k, n]) => [`${k}${t}`, value(n)])];
  const pages = [[1, [['chromatic', onOff('CRMT')], ['sensitivity', (v) => null], ['combination', pick('1/2 ', ['LAYR', 'V-SW', 'V-MX'])]]], [2, tone(1)], [3, tone(2)],
    [4, [['shift1.1', null], ...upTo(6).map((i) => [`shift1.${i + 1}`, value(`STR${i + 1}`)])]], [5, [['shift2.1', null], ...upTo(6).map((i) => [`shift2.${i + 1}`, value(`STR${i + 1}`)])]], [6, [['pc1', null], ...upTo(6).map((i) => [`pc${i + 1}`, (v) => `STR${i + 1}${num(v + 1, 4)}`])]],
    [7, [['reverbType', pick('TYPE ', ['RM1', 'RM2', 'RM3', 'HL1', 'HL2', 'PLT', 'DLY', 'P-D'])]]], [8, [['chorusType', pick('TYPE ', ['CR1', 'CR2', 'CR3', 'CR4', 'FBC', 'FLN', 'SD1', 'SD2'])], ['chorusFeedback', value('FBAK')], ['chorusToReverb', value('C->R')], ['chorusLevel', value('LEVL')], ['chorusDepth', value('DPTH')], ['chorusRate', value('RATE')]]]];
  for (const [n, list] of pages) walk(openPage(2, n), n, EDIT, items(P.PATCH_PARAMS, list).map(([p, t]) => [{ ...p, params: size }, t]));
});

test('the display shows what the editor shows: the system', { skip, timeout: 170000 }, () => {
  const size = { length: 30 }, FOOT = ['CUTOFF', '1ST/2ND', 'MODULATE', 'BENDER', 'GROUPUP', 'LOCALOFF', 'CNT_N,16'], shift = (k) => [[`${k}.range`, value('RANGE')], [`${k}.raise`, value('RISE')], [`${k}.return`, value('RETRN')], [`${k}.latch`, onOff('LATCH')]];
  const pages = [[0, [['tune', (v) => `A>${(427.2 + v / 5).toFixed(1).replace('.', '_')}`], ['song', pick('SONG ', ['INT', 'CRD'])], ['change', pick('CHANGE ', ['1', '2'])]]], [2, [['channel', (v) => (v > 10 ? 'BASICOFF' : value('BASIC')(v + 1))], ['midiMode', pick('MD  ', ['MONO', 'POLY'])], ['bend', value('BEND')], ['local', onOff('LOCAL')], ['octave', pick('OCT ', ['NORM', 'DOWN'])]]],
    [4, [['expression', (v) => (v === 1 || v === 4 ? null : FOOT[v])]]], [5, shift('a')], [6, shift('b')], [7, [['playReset', onOff('RESET')]]], [8, [['fatType', pick('TYPE ', ['FAT', 'MOD'])], ['fatLatch', onOff('LATCH')]]], [9, [['holdType', (v) => `H-TYPE ${v + 1}`], ['holdLatch', onOff('LATCH')]]]];
  for (const [n, list] of pages) walk(openPage(6, n), n, SYSTEM, items(P.SYSTEM_PARAMS, list).map(([p, t]) => [{ ...p, params: size }, t]));
});

test('the display shows what the editor shows: the recorder', { skip, timeout: 170000 }, () => {
  const Q = ['OFF', '1/24', '1/16', '1/12', '1/08', '1/06', '1/04', '1/03', '1/02'], params = { length: 0x200 };
  const list = [['tempo', value('TEMPO')], ['merge', onOff('MERGE')], ['quantize', (v) => (v && v < 4 ? null : `QTZ ${Q[v]}`)], ['offset', value('OFSET')], ['beats', null], ['velocity', value('VELO')], ['click', onOff('CLICK')], ['countIn', pick('COUNT ', ['M0', 'M1', 'M2', 'M4'])], ['recordBend', onOff('BEND')], ['repeat', onOff('REPT')], ['loop', (v) => `LOOP ${v || 'OFF'}`]];
  walk(openPage(4, 4), 4, SONG, items(P.SONG_PARAMS, list).map(([p, t]) => [{ ...p, params }, t]));
  walk(openPage(4, 9), 9, SONG, items(P.SONG_PARAMS, upTo(3).map((i) => [`part${i + 1}.tone`, value(`PRT${i + 1}`)])).map(([p, t]) => [{ ...p, params }, t]));
});

test('whole messages with a wrong header are not received', { skip, timeout: 170000 }, () => {
  const m = unit(); assert.equal(page(m, 3).trim(), 'RECV'); const was = stored(m, 5), next = any(patch, roll), msgs = P.patchMessages(next, 5);
  for (let k = 0; k < 6; k++) { let what; send(m, msgs.map((x) => { const [name, bad] = wrongHeaders(x, [P.MODEL])[k]; what = name; return bad; })); if (what !== 'another device ID') same(stored(m, 5), was, `with ${what}`); }
  send(m, msgs); same(stored(m, 5), next);
});

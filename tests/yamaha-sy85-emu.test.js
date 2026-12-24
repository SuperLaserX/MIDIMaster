// Yamaha SY85: the editor against the unit's own program. The ROM inside its CPU is missing, so the OS does not start: single routines of the main
// EPROM (IC8, 1.10S) run in the project's emulator (tools/yamaha/sy85_code.mjs with the EPROM in re/; skipped without it): what the unit
// writes on its display for every setting, how it sends its dumps, which requests it answers, what a bank number means to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-sy85.js';
import * as F from '../js/devices/defs/yamaha-sy85-format.js';
import * as D from '../js/devices/defs/yamaha-tg500-data.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/sy85_code.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, skip = T?.haveRom() ? false : 'no SY85 EPROM or emulator here';
const [V, R, P, M, S, Q] = def.objects, by = (o, k) => o.params.find((p) => p.key === k), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
const AT = { voice: 0x60336, drum: 0x603d8, performance: 0x600c6, multi: 0x60000, system: 0x4000a, sequencer: 0x4012a }, SEND = { voice: 0x81045, drum: 0x810ba, performance: 0x8112c, multi: 0x81171, system: 0x8100b, sequencer: 0x81028 };
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i));

// the display: two lines of 40 characters at 5:701E; which page's routine is at which address, and what the program keeps about the page
const FX = 'd2f71 d319c d4926 d67a9 d67fc d6832 d691c d68fe d6a11 d6ba3 d6d08 d9fcc da0a2 da2ee da6c9 da72c da7fb da9d3 dab04 dad7d d706a da2be dae96 d7136 dac40';
const PAGES = {
  voice: `d4aee d4cfd d4f35 d4fef d511b d59ae d5a68 d5bb2 d5cb9 d5e37 d5f65 d60f5 d620b d62bf d6388 d6451 d6544 d663e d6738 ${FX}`, drum: `d8b0a d8cf8 d8ed7 da3cb da5f6 ${FX}`, performance: `d7260 d74d4 d7761 d7617 d784d d79d7 d7b39 d7d4c d7ec4 d8066 d8227 d8418 da1ba da593 ${FX}`,
  multi: `dd196 dd2eb dd389 dd483 dd552 dd610 da05d da51a ${FX}`, system: 'd9428 d9544 d9682 d9881 d979b', sequencer: 'd9949 d9abe d9b9f d9c4d',
};
const STATE = { voice: { 0x139a: 4, 0x4acc: 3, 0x4acd: 0x36 }, drum: { 0x139a: 5, 0x657b: 36, 0x4acc: 3, 0x4acd: 0xd8 }, performance: { 0x01c2: 1, 0x139a: 0, 0x13a0: 1, 0x4acc: 0, 0x4acd: 0xc6 }, multi: { 0x139a: 1, 0x13a0: 2, 0x4acc: 0, 0x4acd: 0 }, system: {}, sequencer: {} };
// 6:01C2: the filter type of layer A's voice, which the unit copies there
const list = (kind) => PAGES[kind].split(' ').map((x) => parseInt(x, 16));
/** The voices and performances in the unit's memories: a name for each, a filter in every voice. */
const MEMORIES = () => {
  const m = new T.Sy85Code(), v = F.setName(F.INIT.voice(), 'x');
  v[0x84] = 1;
  [0x42bea, 0x455f0, 0x4abea, 0x4d5f0].forEach((a, b) => { for (let n = 0; n < 63; n++) m.put(a + n * 162, ...F.setName(v, `V${b} ${F.bankText(n)}`)); m.put(a + 63 * 162, ...F.setName(F.INIT.drum(), `DR${b}`)); });
  [0x4014a, 0x4814a].forEach((a, b) => { for (let n = 0; n < 64; n++) m.put(a + n * 168, ...F.setName(F.INIT.performance(), `P${b} ${F.bankText(n)}`)); });
  m.ram.fill(0x20, 0x5701e - 0x10000, 0x5706e - 0x10000);
  return m;
};
const M0 = skip ? null : MEMORIES(), RAM = M0?.ram.slice();
/** What a page writes with these contents: 80 characters, the signs of the display's own set as {number}. */
function show(kind, a, d, vars = {}) {
  M0.ram.set(RAM);
  for (const [k, v] of Object.entries({ 0x13a4: 3, 0x5fee: 6, ...STATE[kind], ...vars })) M0.put(0x60000 + Number(k), v);
  M0.put(0x4000f, 1); M0.put(AT[kind], ...d);
  try { M0.far(a, {}, 1e5); } catch { return []; } // a page that needs what the CPU's ROM prepares
  return Array.from(M0.bytes(0x6701e, 80), (c) => (c > 31 && c < 127 ? String.fromCharCode(c) : `{${c}}`));
}
const line = (kind, a, d, vars) => show(kind, a, d, vars).join('');

test('how it sends its dumps: byte for byte the editor\'s', { skip }, () => {
  const m = new T.Sy85Code();
  for (const kind of Object.keys(SEND)) for (const seed of [37, 91, 255]) {
    // what fits a dump: a dump taken apart
    const d = F.parseDump(F.dumpMsg({}, kind, 0, 0, Uint8Array.from({ length: F.SIZE[kind] }, (_, i) => (seed === 255 ? 255 : i * seed + seed)))).data;
    if (kind === 'system') d[F.DEVICE_AT] = 3;
    m.put(0x4000f, 3); m.put(AT[kind], ...d); m.sent = [];
    m.far(SEND[kind], { 5: 0x7f });
    assert.deepEqual(m.sent, F.dumpMsg({ deviceId: 2 }, kind, m.sent[30], m.sent[31], d), `${kind} ${seed}`);
    assert.deepEqual(F.parseDump(m.sent).data, d, kind);
  }
});

test('which requests it answers', { skip }, () => {
  const ROUTINE = { voice: 0x80cd6, drum: 0x80d1a, performance: 0x80d5e, multi: 0x80d96 };
  for (const [kind, a] of Object.entries(ROUTINE)) {
    const got = [];
    for (const type of [...seq(0, 13), 0x7f]) for (const no of [0, 9, 10, 62, 63, 64]) { const m = new T.Sy85Code(); m.put(0x4000f, 1); m.put(0x66daa, type, no); m.far(a); if (m.sent.length) { got.push(`${type}:${no}`); assert.deepEqual([F.parseDump(m.sent).kind, m.sent[30], m.sent[31]], [kind, type, type === 127 ? 0 : no]); } }
    const types = { voice: [0, 3, 6, 9, 127], drum: [0, 3, 6, 9, 127], performance: [0, 3, 127], multi: [0, 127] }[kind], numbers = { voice: [0, 9, 10, 62], drum: [63], performance: [0, 9, 10, 62, 63], multi: [0, 9] }[kind];
    assert.deepEqual(got, types.flatMap((t) => numbers.map((n) => `${t}:${n}`)), kind);
  }
});

test('what a bank select chooses', { skip }, () => {
  const bank = (a, v) => { const m = new T.Sy85Code(); m.near(a, { 0: v }); return m.cpu.r[4] & 255; };
  for (const [name, code, inner] of F.BANKS) assert.equal(bank(0x84fa0, code), inner, name);
  for (const [name, code, inner] of F.PERFORMANCE_BANKS) assert.equal(bank(0x84fec, code), inner, name);
  assert.equal(bank(0x84fa0, 2), 255);
});

test('every setting of the editor is on a page of the unit', { skip }, () => {
  const VARS = [{}, { 0x13a7: 8 }, { 0x13a4: 6 }, { 0x13a4: 0 }, { 0x6577: 1, 0x6578: 1, 0x6579: 1, 0x657a: 1 }]; // the cursor; the page; the second effect controller
  const left = {};
  for (const o of def.objects) {
    const kind = o.key, hidden = [];
    const start = (type, mode) => { const d = o.init(); if (o !== S && o !== Q) d.set([mode, type, type], 1); if (o === V) { d[0x84] = 1; d[0x7a] = 20; } if (o === P) d[F.layerAt(0) + 1] = 128; return d; };
    for (const p of o.params) {
      if (p.setting !== undefined || (o === R && /\d\d$/.test(p.key) && !/\D36$/.test(p.key)) || (o === P && /^[BCD]/.test(p.key)) || (o === M && /^p([2-9]|1\d)_/.test(p.key)) || (o === S && /^t\d/.test(p.key) && !/^t0\D/.test(p.key))) continue;
      // 60: an effect with two inputs and outputs, where all levels and inserts have a meaning
      const shown = [[1, 1], [60, 1], [60, 2]].some(([type, mode]) => {
        const d = start(type, mode);
        if (p.key === 'band') d[0x84] = 3;
        if (p.key === 'Afnote') d[F.layerAt(0) + 0x19] |= 128;
        const x = view(p, d), was = readParam(d, p), values = x.options ? x.options.map((y) => y[0]) : [paramRange(x).min, paramRange(x).max];
        return [...new Set([values.find((v) => v !== was), values.at(-1)])].some((v) => { const e = Uint8Array.from(d); writeShown(e, p, v, {}); return list(kind).some((a) => VARS.some((w) => { const q = line(kind, a, d, w); return q && q !== line(kind, a, e, w); })); });
      });
      if (!shown) hidden.push(p.key);
    }
    if (hidden.length) left[kind] = hidden;
  }
  assert.deepEqual(left, { voice: ['atmode'] }, 'Aftertouch (channel, poly) is in its list of settings, but on none of its pages');
});

test('its texts for the effects, waves, sounds and the system', { skip }, () => {
  const WORDS = { both: 'L,R', speed: 'Freq', 'saw down': 'dwn', 'saw up': 'up' }, plain = (s) => String(WORDS[s] ?? s).toLowerCase().replace(/ (khz|hz|ms|s|m|db|%)$/, '').replace(/[\s+]/g, ''), equal = (a, b) => plain(a) === plain(b) || parseFloat(plain(a)) === parseFloat(plain(b)) || (/^[a-z]/.test(plain(a)) && plain(a)[0] === plain(b)[0]); // words: the unit shortens them
  const v = F.INIT.voice(), at = (a, from, to, vars) => show('voice', a, v, vars).slice(from, to).join('').replace(/\{\d+\}/g, '').trim();
  let texts = 0;
  const kinds = new Set();
  v[1] = 2;
  for (let t = 1; t <= 90; t++) {
    v[2] = t; F.effectStart(v, 0);
    assert.ok(line('voice', 0xda9d3, v, { 0x13a7: 0 }).replace(/\{\d+\}| /g, '').includes(`<${D.EFFECTS[t][0].replace('→', '->').replaceAll(' ', '')}>`), D.EFFECTS[t][0]);
    for (let i = 0; i < 8; i++) {
      const s = F.settingOf(v, 0, i);
      if (!s || kinds.has(s.kind)) continue;
      kinds.add(s.kind);
      const p = by(V, `fx1_${i + 1}`), x = view(p, v), from = 40 + 5 * i - (i ? 1 : 0);
      // the unit writes -256, -512 and -768 with a plus: a fault of its display, between -769 and -767
      for (let n = 0; n <= F.settingMax(v, 0, i); n++) { F.writeSetting(v, 0, i, n); const has = at(0xda9d3, from, 44 + 5 * i, { 0x13a7: i }), mine = formatParam(x, n); assert.ok(equal(mine, has) || (/^-(256|512|768)$/.test(plain(mine)) && plain(has) === plain(mine).slice(1)), `${D.EFFECTS[t][0]} ${s.label} ${n}: ${mine} / ${has}`); texts++; }
      F.effectStart(v, 0);
    }
  }
  assert.ok(texts > 9000, String(texts));
  D.WAVES[0].forEach((name, i) => { v[0x58] = i + 1; assert.ok(line('voice', 0xd4aee, v).includes(`P${String(i + 1).padStart(3, '0')}`) && line('voice', 0xd4aee, v).replace(/\{\d+\}/g, '').includes(name.trim()), name); });
  v[0x58] = 5; const first = line('voice', 0xd4aee, v); v[0x57] = 1; assert.equal(line('voice', 0xd4aee, v), first, 'wave bank 1 is the same as 0'); v[0x57] = 0;
  // the sounds of layers (a sign of its own for each bank) and of parts (by the names in the memories)
  for (let b = 0; b < 4; b++) {
    const p = P.init(), m = M.init();
    writeShown(p, by(P, 'Abank'), b, {}); writeShown(p, by(P, 'Avoice'), 12, {}); assert.ok(line('performance', 0xd7260, p).includes(`A={${[7, 2, 3, 4][b]}}B5`), `layer ${b}`);
    writeShown(m, by(M, 'p1_plays'), 2, {}); writeShown(m, by(M, 'p1_bank'), b, {}); writeShown(m, by(M, 'p1_sound'), 63, {}); assert.ok(line('multi', 0xdd196, m).includes(`<DR${b}`), `drum set ${b}`);
    if (b > 1) continue;
    writeShown(m, by(M, 'p1_plays'), 1, {}); writeShown(m, by(M, 'p1_bank'), b, {}); writeShown(m, by(M, 'p1_sound'), 20, {}); assert.ok(line('multi', 0xdd196, m).includes(`<P${b} C5`), `performance ${b}`);
  }
  const s = S.init(), q = Q.init(), says = (o, d, key, value, a) => { const e = Uint8Array.from(d); writeShown(e, by(o, key), value, {}); return line(o.key, a, e, { 0x13a4: 0 }).replaceAll('{0}', ' '); };
  ['off', 'norm', 'drct', 'tbl'].forEach((x, i) => assert.match(says(S, s, 'prog', i, 0xd9682), new RegExp(` ${x}`)));
  ['normal', 'soft1', 'soft2', 'easy', 'wide', 'hard', 'cross1', 'cross2'].forEach((x, i) => assert.ok(says(S, s, 'velcrv', i, 0xd9881).includes(x)));
  by(Q, 'beat').options.forEach(([i, x]) => assert.ok(says(Q, q, 'beat', i, 0xd9949).includes(` ${x} `), `${x}: ${says(Q, q, 'beat', i, 0xd9949)}`));
  assert.match(says(Q, q, 'rch', 16, 0xd9abe), /omni/); assert.match(says(Q, q, 'rch', 17, 0xd9abe), /kbd/); assert.match(says(Q, q, 'fix', 128, 0xd9b9f), /kbd/); assert.match(says(Q, q, 'acc2', 77, 0xd9b9f), / 77 /);
});
